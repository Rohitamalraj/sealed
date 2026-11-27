// Shared by the server and the browser: Borsh encoding of the Sealed program's instructions,
// decoding of its accounts, and PDA derivation. Mirrors program/src/lib.rs and state.rs.
import { PublicKey, SystemProgram, TransactionInstruction } from '@solana/web3.js';
import { sha256 } from '@noble/hashes/sha256';

const te = new TextEncoder(), td = new TextDecoder();

class W {
  constructor() { this.parts = []; }
  u8(v) { this.parts.push(Uint8Array.of(v)); return this; }
  u32(v) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v, true); this.parts.push(b); return this; }
  u64(v) { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(v), true); this.parts.push(b); return this; }
  i64(v) { const b = new Uint8Array(8); new DataView(b.buffer).setBigInt64(0, BigInt(v), true); this.parts.push(b); return this; }
  bytes32(v) { const b = toBytes32(v); this.parts.push(b); return this; }
  str(s) { const b = te.encode(s); this.u32(b.length); this.parts.push(b); return this; }
  optKey(v) { if (!v) { this.u8(0); return this; } this.u8(1); this.parts.push(new PublicKey(v).toBytes()); return this; }
  u16(v) { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, v, true); this.parts.push(b); return this; }
  keys(list) { this.u32(list.length); for (const k of list) this.parts.push(new PublicKey(k).toBytes()); return this; }
  hashes(list) { this.u32(list.length); for (const h of list) this.bytes32(h); return this; }
  done() { const n = this.parts.reduce((a, p) => a + p.length, 0), out = new Uint8Array(n); let o = 0; for (const p of this.parts) { out.set(p, o); o += p.length; } return out; }
}

class R {
  constructor(data) { this.b = data instanceof Uint8Array ? data : new Uint8Array(data); this.v = new DataView(this.b.buffer, this.b.byteOffset, this.b.byteLength); this.o = 0; }
  u8() { return this.b[this.o++]; }
  u32() { const x = this.v.getUint32(this.o, true); this.o += 4; return x; }
  u64() { const x = this.v.getBigUint64(this.o, true); this.o += 8; return x; }
  i64() { const x = this.v.getBigInt64(this.o, true); this.o += 8; return Number(x); }
  raw(n) { const x = this.b.slice(this.o, this.o + n); this.o += n; return x; }
  hex32() { return toHex(this.raw(32)); }
  key() { return new PublicKey(this.raw(32)).toBase58(); }
  u16() { const x = this.v.getUint16(this.o, true); this.o += 2; return x; }
  optKey() { return this.u8() ? this.key() : null; }
  str() { return td.decode(this.raw(this.u32())); }
  vec(fn) { const n = this.u32(); return Array.from({ length: n }, () => fn()); }
}

export const toHex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
export function toBytes32(v) {
  if (v instanceof Uint8Array && v.length === 32) return v;
  if (typeof v === 'string' && /^[0-9a-f]{64}$/.test(v)) return Uint8Array.from(v.match(/../g), (h) => parseInt(h, 16));
  throw new Error('Expected 32 bytes or 64 lowercase hex characters');
}
export function isPubkey(s) {
  if (typeof s !== 'string' || s.length < 32 || s.length > 44) return false;
  try { return new PublicKey(s).toBase58() === s; } catch { return false; }
}

export const seeds = {
  config: (programId) => PublicKey.findProgramAddressSync([te.encode('config')], new PublicKey(programId))[0],
  seal: (programId, sealId) => PublicKey.findProgramAddressSync([te.encode('seal'), sha256(te.encode(sealId))], new PublicKey(programId))[0],
  plan: (programId, account) => PublicKey.findProgramAddressSync([te.encode('plan'), new PublicKey(account).toBytes()], new PublicKey(programId))[0],
  quota: (programId, account) => PublicKey.findProgramAddressSync([te.encode('quota'), new PublicKey(account).toBytes()], new PublicKey(programId))[0],
};

export const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');

/** The associated token account that holds `mint` for `owner`. */
export const associatedTokenAddress = (owner, mint) =>
  PublicKey.findProgramAddressSync([new PublicKey(owner).toBytes(), TOKEN_PROGRAM_ID.toBytes(), new PublicKey(mint).toBytes()], ASSOCIATED_TOKEN_PROGRAM_ID)[0];

/** Create that account if it does not exist yet (idempotent instruction 1); `payer` pays the rent. */
export const createAssociatedTokenAccount = (payer, owner, mint) => new TransactionInstruction({
  programId: ASSOCIATED_TOKEN_PROGRAM_ID,
  keys: [meta(payer, true, true), meta(associatedTokenAddress(owner, mint), false, true), meta(owner, false, false), meta(mint, false, false),
    meta(SystemProgram.programId, false, false), meta(TOKEN_PROGRAM_ID, false, false)],
  data: Buffer.from([1]),
});

const meta = (pubkey, isSigner, isWritable) => ({ pubkey: new PublicKey(pubkey), isSigner, isWritable });
const ix = (programId, keys, data) => new TransactionInstruction({ programId: new PublicKey(programId), keys, data: Buffer.from(data) });

export const instructions = {
  initialize: (programId, owner, operators, priceLamports) => ix(programId,
    [meta(owner, true, true), meta(seeds.config(programId), false, true), meta(SystemProgram.programId, false, false)],
    new W().u8(0).keys(operators).u64(priceLamports).done()),
  setOperators: (programId, owner, operators) => ix(programId,
    [meta(owner, true, false), meta(seeds.config(programId), false, true)], new W().u8(1).keys(operators).done()),
  createSeal: (programId, operator, a) => ix(programId,
    [meta(operator, true, true), meta(seeds.config(programId), false, true), meta(seeds.seal(programId, a.sealId), false, true), meta(SystemProgram.programId, false, false),
      // When the owner identifies a wallet, the program checks that wallet's plan and daily quota.
      ...(a.ownerWallet ? [meta(seeds.plan(programId, a.ownerWallet), false, false), meta(seeds.quota(programId, a.ownerWallet), false, true)] : [])],
    new W().u8(2).str(a.sealId).str(a.ownerLabel || '').bytes32(a.fileHash).i64(a.unlockAtMs).u8(a.mode === 'split' ? 1 : 0)
      .u8(a.k || 0).u8(a.n || 0).keys(a.holders || []).hashes(a.commitments || []).optKey(a.ownerWallet).done()),
  releasePart: (programId, holder, sealId, commitment) => ix(programId,
    [meta(holder, true, false), meta(seeds.seal(programId, sealId), false, true)], new W().u8(3).bytes32(commitment).done()),
  requestOpen: (programId, caller, sealId) => ix(programId,
    [meta(caller, true, false), meta(seeds.seal(programId, sealId), false, true)], new W().u8(4).done()),
  recordAlert: (programId, operator, sealId, alertHash, kind) => ix(programId,
    [meta(operator, true, false), meta(seeds.config(programId), false, false), meta(seeds.seal(programId, sealId), false, true)],
    new W().u8(5).bytes32(alertHash).str(kind).done()),
  subscribe: (programId, buyer, months) => ix(programId,
    [meta(buyer, true, true), meta(seeds.config(programId), false, true), meta(seeds.plan(programId, buyer), false, true), meta(SystemProgram.programId, false, false)],
    new W().u8(6).u8(months).done()),
  setPrice: (programId, owner, priceLamports) => ix(programId,
    [meta(owner, true, false), meta(seeds.config(programId), false, true)], new W().u8(7).u64(priceLamports).done()),
  withdraw: (programId, owner, lamports) => ix(programId,
    [meta(owner, true, true), meta(seeds.config(programId), false, true)], new W().u8(8).u64(lamports).done()),
  setFreeDailyLocks: (programId, owner, locks) => ix(programId,
    [meta(owner, true, false), meta(seeds.config(programId), false, true)], new W().u8(9).u16(locks).done()),
  setTokenPayment: (programId, owner, { mint, treasury, pricePerMonth }) => ix(programId,
    [meta(owner, true, false), meta(seeds.config(programId), false, true)],
    new W().u8(10).optKey(mint).optKey(treasury).u64(pricePerMonth).done()),
  /** Premium paid in an SPL token (for example USDC). */
  subscribeWithToken: (programId, buyer, months, { from, treasury, mint }) => ix(programId,
    [meta(buyer, true, true), meta(seeds.config(programId), false, true), meta(seeds.plan(programId, buyer), false, true), meta(SystemProgram.programId, false, false),
      meta(from, false, true), meta(treasury, false, true), meta(mint, false, false), meta(TOKEN_PROGRAM_ID, false, false)],
    new W().u8(11).u8(months).done()),
};

export function decodeConfig(data) {
  const r = new R(data);
  const c = { owner: r.key(), operators: r.vec(() => r.key()), seal_count: Number(r.u64()), price_lamports_per_month: r.u64().toString(), subscriptions: Number(r.u64()) };
  r.u8(); // bump
  // Fields added in the upgrade; an account written before it reads them back as zeros.
  return { ...c, free_daily_locks: r.u16(), token_mint: r.optKey(), token_treasury: r.optKey(), token_price_per_month: r.u64().toString() };
}

export function decodeQuota(data) {
  const r = new R(data);
  return { wallet: r.key(), day: r.i64(), used: r.u16() };
}

/** Decoded accounts use the same field names as the JSON the rest of the app reads. */
export function decodeSeal(data) {
  const r = new R(data);
  const seal_id = r.str(), owner = r.str(), file_hash = r.hex32(), unlock_at_ms = r.i64(), mode = r.u8() === 1 ? 'split' : 'single';
  const threshold_k = r.u8(), total_n = r.u8();
  const holders = r.vec(() => r.key()), commitments = r.vec(() => r.hex32()), released = r.vec(() => r.key());
  const created_at_ms = r.i64(), log_count = r.u32();
  const recent = r.vec(() => ({ index: r.u32(), at_ms: r.i64(), kind: r.str(), account: r.key(), detail: r.hex32() }));
  return { seal_id, owner, file_hash, unlock_at_ms, mode, threshold_k, total_n, holders, commitments, released, created_at_ms, log_count, recent };
}

export function decodePlan(data) {
  const r = new R(data);
  return { account: r.key(), premium_until_ms: r.i64(), months_bought: r.u32() };
}

/** Status a Sealed instruction returned: from return data, else from the SEALED_EVENT log line. */
export function statusFromTx(tx) {
  const rd = tx?.meta?.returnData?.data;
  if (rd?.[0]) return td.decode(Uint8Array.from(atob(rd[0]), (c) => c.charCodeAt(0)));
  for (const line of tx?.meta?.logMessages || []) {
    const m = /(?:SEALED_EVENT|EVENT_JSON):(\{.*\})/.exec(line);
    if (m) { try { return JSON.parse(m[1]).status; } catch { /* keep looking */ } }
  }
  return null;
}

/**
 * Wait for a signature by polling getSignatureStatuses.
 * The public devnet RPC rate-limits WebSocket subscriptions (HTTP 429), which is what
 * Connection.confirmTransaction uses, so polling is what keeps a hosted demo working.
 */
export async function confirmSignature(connection, signature, { timeoutMs = 60_000, intervalMs = 1200 } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const st = (await connection.getSignatureStatuses([signature])).value[0];
    if (st?.err) throw new Error(`Transaction failed on Solana: ${JSON.stringify(st.err).slice(0, 200)}`);
    if (st && (st.confirmationStatus === 'confirmed' || st.confirmationStatus === 'finalized')) return st;
    if (Date.now() > deadline) throw new Error('Solana did not confirm the transaction in time; please try again');
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

/** Send a signed transaction and wait for confirmation, without WebSockets. */
export async function sendAndConfirm(connection, rawTransaction) {
  const signature = await connection.sendRawTransaction(rawTransaction, { preflightCommitment: 'confirmed', maxRetries: 5 });
  await confirmSignature(connection, signature);
  return signature;
}

/** Rough account kinds, told apart by size: only seals are large. */
export const SEAL_MIN_BYTES = 2000;

/**
 * Everything the explorer and the verifier need, read straight from Solana.
 * No Sealed server is involved in any of these calls.
 */
export function createReader(connection, programId) {
  const pid = new PublicKey(programId);
  return {
    programId: pid.toBase58(),
    sealAddress: (sealId) => seeds.seal(pid, sealId),
    async config() {
      const info = await connection.getAccountInfo(seeds.config(pid), 'confirmed');
      return info ? decodeConfig(info.data) : null;
    },
    async seal(sealId) {
      const info = await connection.getAccountInfo(seeds.seal(pid, sealId), 'confirmed');
      return info ? decodeSeal(info.data) : null;
    },
    /** Every seal account this program owns, newest first. */
    async seals(limit = 24) {
      const accounts = await connection.getProgramAccounts(pid, { commitment: 'confirmed' });
      return accounts
        .filter((a) => a.account.data.length >= SEAL_MIN_BYTES)
        .map((a) => ({ address: a.pubkey.toBase58(), ...decodeSeal(a.account.data) }))
        .sort((a, b) => b.created_at_ms - a.created_at_ms)
        .slice(0, limit);
    },
    /**
     * Recent program transactions, newest first. One cheap call: it does not fetch the
     * transactions themselves, because public RPC nodes rate-limit that heavily. Use
     * `event(signature)` to fill in what each one recorded, a few at a time.
     */
    async activity(limit = 20) {
      const sigs = await connection.getSignaturesForAddress(pid, { limit }, 'confirmed');
      return sigs.map((s) => ({ signature: s.signature, at: s.blockTime ? s.blockTime * 1000 : null, failed: Boolean(s.err) }));
    },
    /** What one transaction recorded, from its SEALED_EVENT log line. */
    async event(signature) {
      const tx = await connection.getTransaction(signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
      return parseEvent(tx?.meta?.logMessages || []).event;
    },
    /** Details for a batch of signatures. Public RPC nodes may refuse large batches; prefer `event`. */
    async events(signatures) {
      const txs = await connection.getTransactions(signatures, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
      return txs.map((tx, i) => ({ signature: signatures[i], at: tx?.blockTime ? tx.blockTime * 1000 : null,
        failed: Boolean(tx?.meta?.err), ...parseEvent(tx?.meta?.logMessages || []) }));
    },
  };
}

/** Pull the Sealed SEALED_EVENT line (EVENT_JSON is the older prefix, still on devnet history) out of a transaction's logs. */
export function parseEvent(logMessages) {
  for (const line of logMessages) {
    const m = /(?:SEALED_EVENT|EVENT_JSON):(\{.*\})/.exec(line);
    if (m) { try { return { event: JSON.parse(m[1]) }; } catch { /* keep looking */ } }
  }
  return { event: null };
}
