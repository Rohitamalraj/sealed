// Client for the Sealed program (solana/programs/sealed), shared by the server and the browser:
// instruction encoding, account decoding, transaction sending and the wallet sign-in message.
import { Connection, PublicKey, Transaction, TransactionInstruction, SystemProgram, ComputeBudgetProgram, SYSVAR_CLOCK_PUBKEY, LAMPORTS_PER_SOL } from '@solana/web3.js';

export { PublicKey, SystemProgram, LAMPORTS_PER_SOL };

// Log codes. The order matches the enums in the program (rules.rs).
export const RELEASE_STATUS = ['released', 'single_mode', 'not_holder', 'early', 'already_released', 'bad_commitment', 'incomplete'];
export const OPEN_STATUS = ['open', 'early', 'awaiting_parts', 'incomplete'];
export const ALERT_CODES = ['early_open', 'early_release', 'not_holder', 'wrong_key', 'file_tampered', 'repeated_failures', 'not_allowed', 'cancelled', 'viewed_once', 'leak_report', 'exam_audit'];
const HOLDERS_PER_TX = 8; // keeps each transaction under Solana's 1232-byte limit
const BPF_LOADER_UPGRADEABLE = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');

const utf8 = new TextEncoder();
const toHex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
export function fromHex(text) {
  if (!/^[0-9a-f]{64}$/.test(text || '')) throw new Error('Expected 32 bytes as lowercase hex');
  return Uint8Array.from(text.match(/../g), (h) => parseInt(h, 16));
}
/** A wallet address: 32 base58 bytes on the ed25519 curve (so someone can hold its key). */
export function validAddress(id) {
  if (typeof id !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(id)) return false;
  try { return PublicKey.isOnCurve(new PublicKey(id).toBytes()); } catch { return false; }
}
/** The exact text a wallet signs to prove it controls an address. No transaction, no fee. */
export const signInText = ({ message, nonce, recipient }) => `Sealed sign-in\n${message}\nProgram: ${recipient}\nNonce: ${nonce}`;

// ---------- borsh ----------
const concat = (parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const int = (size, write) => (v) => { const b = new Uint8Array(size); write(new DataView(b.buffer), v); return b; };
const u8 = (v) => Uint8Array.of(Number(v));
const u32 = int(4, (d, v) => d.setUint32(0, v, true));
const i64 = int(8, (d, v) => d.setBigInt64(0, BigInt(v), true));
const u64 = int(8, (d, v) => d.setBigUint64(0, BigInt(v), true));
const str = (s) => { const b = utf8.encode(s); return concat([u32(b.length), b]); };
const vec = (items) => concat([u32(items.length), ...items]);

function reader(data) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength); let at = 8; // skip the discriminator
  const take = (n) => { if (at + n > data.length) throw new Error('Account data is shorter than expected'); const out = data.subarray(at, at + n); at += n; return out; };
  const num = (n, read) => () => { const o = at; take(n); return read(o); };
  const r = {
    u8: num(1, (o) => view.getUint8(o)), u32: num(4, (o) => view.getUint32(o, true)),
    i64: num(8, (o) => Number(view.getBigInt64(o, true))), u64: num(8, (o) => view.getBigUint64(o, true)),
    key: () => new PublicKey(take(32)).toBase58(), hex: () => toHex(take(32)),
    str: () => new TextDecoder().decode(take(r.u32())),
    vec: (item) => Array.from({ length: r.u32() }, item),
  };
  return r;
}
const discriminators = new Map();
async function discriminator(name) {
  if (!discriminators.has(name)) discriminators.set(name, new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', utf8.encode(name))).slice(0, 8));
  return discriminators.get(name);
}

export function decodeSeal(data) {
  const r = reader(data);
  const seal_id = r.str(), file_hash = r.hex(), unlockAt = r.i64(), createdAt = r.i64(), split = r.u8() === 1, threshold_k = r.u8(), total_n = r.u8(), mask = r.u32(), dropped_logs = r.u32();
  r.u8(); // bump
  const holders = r.vec(r.key), commitments = r.vec(r.hex);
  const log = r.vec(() => ({ at: r.i64(), kind: r.u8(), status: r.u8(), account: r.key(), detail: r.hex() })).map((e, index) => {
    const names = [null, RELEASE_STATUS, OPEN_STATUS, ALERT_CODES], prefix = ['create', 'release', 'open', 'alert'][e.kind];
    return { index, at_ms: String(e.at * 1000), kind: e.kind === 0 ? 'create' : `${prefix}:${names[e.kind]?.[e.status] ?? e.status}`, account: e.account, detail: /^0+$/.test(e.detail) ? '' : e.detail };
  });
  return { seal_id, file_hash, unlock_at_ms: String(unlockAt * 1000), created_at_ms: String(createdAt * 1000), mode: split ? 'split' : 'single', threshold_k, total_n,
    holders, commitments, released: holders.filter((_, i) => mask & (1 << i)), dropped_logs, log, log_count: log.length };
}

/** `signer` is { publicKey, sign(transaction) }: a Keypair wrapper or a browser wallet. */
export const keypairSigner = (keypair) => ({ publicKey: keypair.publicKey, sign: async (tx) => { tx.sign(keypair); return tx; } });

export function createClient({ rpcUrls, programId, timeoutMs = 45_000 }) {
  if (!rpcUrls?.length) throw new Error('No Solana RPC endpoint configured');
  const program = programId ? new PublicKey(programId) : null;
  const connections = rpcUrls.map((url) => new Connection(url, { commitment: 'confirmed', disableRetryOnRateLimit: false }));
  /** Run a read against each endpoint in order until one answers. */
  async function rpc(fn) {
    let last;
    for (const c of connections) { try { return await fn(c); } catch (e) { last = e; } }
    throw last;
  }
  const requireProgram = () => { if (!program) throw new Error('SEAL_PROGRAM_ID is not configured'); return program; };
  const pda = (...seeds) => PublicKey.findProgramAddressSync(seeds, requireProgram())[0];
  const configAddress = () => pda(utf8.encode('config'));
  const sealAddress = (sealId) => pda(utf8.encode('seal'), utf8.encode(sealId));
  const planAddress = (account) => pda(utf8.encode('plan'), new PublicKey(account).toBytes());
  const meta = (pubkey, isWritable = false, isSigner = false) => ({ pubkey: new PublicKey(pubkey), isWritable, isSigner });
  const instruction = async (name, keys, ...args) => new TransactionInstruction({ programId: requireProgram(), keys,
    data: Buffer.from(concat([await discriminator(`global:${name}`), ...args])) });

  async function account(address, name) {
    const info = await rpc((c) => c.getAccountInfo(address, 'confirmed'));
    if (!info) return null;
    if (!info.owner.equals(requireProgram())) throw new Error('Account is not owned by the Sealed program');
    const data = new Uint8Array(info.data), want = await discriminator(`account:${name}`);
    if (!want.every((b, i) => data[i] === b)) throw new Error(`Account is not a ${name}`);
    return data;
  }

  /** Sign, send and confirm by polling (no websocket). Returns { txHash, status }. */
  async function send(instructions, signer) {
    const connection = await rpc(async (c) => { await c.getSlot('confirmed'); return c; });
    const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
    const tx = new Transaction({ feePayer: signer.publicKey, blockhash, lastValidBlockHeight });
    // A slightly random unit limit keeps two identical calls in one block from sharing a signature.
    tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 300_000 + Math.floor(Math.random() * 50_000) }), ...instructions);
    const raw = (await signer.sign(tx)).serialize();
    const txHash = await connection.sendRawTransaction(raw, { preflightCommitment: 'confirmed', maxRetries: 3 });
    const deadline = Date.now() + timeoutMs;
    let resent = Date.now();
    for (;;) {
      const { value: [state] } = await connection.getSignatureStatuses([txHash]);
      if (state?.err) throw new Error(`Transaction failed on-chain: ${JSON.stringify(state.err)} (${txHash})`);
      if (state && ['confirmed', 'finalized'].includes(state.confirmationStatus)) break;
      if (Date.now() > deadline) throw new Error('Solana is responding slowly; please wait a moment and try again');
      if (Date.now() - resent > 4000) { resent = Date.now(); await connection.sendRawTransaction(raw, { skipPreflight: true }).catch(() => {}); }
      await new Promise((r) => setTimeout(r, 700));
    }
    for (let i = 0; i < 12; i++) { // the transaction record can lag its confirmation briefly
      const record = await connection.getTransaction(txHash, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 }).catch(() => null);
      if (record) return { txHash, status: record.meta?.logMessages?.map((l) => l.match(/^Program log: sealed-status:([a-z_]+)$/)?.[1]).find(Boolean) || null };
      await new Promise((r) => setTimeout(r, 700));
    }
    return { txHash, status: null };
  }

  const holderArgs = (holders, commitments) => [vec(holders.map((h) => new PublicKey(h).toBytes())), vec(commitments.map(fromHex))];
  const accessKeys = (sealId, caller) => [meta(sealAddress(sealId), true), meta(caller, true, true), meta(SystemProgram.programId)];

  return {
    program, rpc, send, configAddress, sealAddress, planAddress,
    /** The chain's clock, which is what the program compares unlock times with. */
    async clockMs() {
      const info = await rpc((c) => c.getAccountInfo(SYSVAR_CLOCK_PUBKEY, 'confirmed'));
      return Number(new DataView(new Uint8Array(info.data).buffer).getBigInt64(32, true)) * 1000;
    },
    async getConfig() {
      const data = await account(configAddress(), 'Config');
      if (!data) throw new Error('The Sealed program is not initialized on this cluster');
      const r = reader(data);
      const owner = r.key(), operators = r.vec(r.key), price = r.u64(), seals = r.u64(), subscriptions = r.u64();
      return { owner, operators, price_per_month_lamports: String(price), seal_count: Number(seals), subscriptions: Number(subscriptions) };
    },
    async getSeal(sealId) {
      if (!/^[A-Za-z0-9_-]{6,32}$/.test(sealId)) return null;
      const data = await account(sealAddress(sealId), 'Seal');
      return data ? decodeSeal(data) : null;
    },
    async getPlan(owner) {
      const data = await account(planAddress(owner), 'Plan');
      if (!data) return { account: owner, premiumUntilMs: 0, active: false };
      const r = reader(data); r.key(); const until = r.i64() * 1000;
      return { account: owner, premiumUntilMs: until, active: until > Date.now() };
    },
    // ---------- instructions ----------
    async initialize(owner, operator, price) {
      const programData = PublicKey.findProgramAddressSync([requireProgram().toBytes()], BPF_LOADER_UPGRADEABLE)[0];
      return send([await instruction('initialize', [meta(configAddress(), true), meta(owner.publicKey, true, true), meta(program), meta(programData), meta(SystemProgram.programId)],
        new PublicKey(operator).toBytes(), u64(price))], owner);
    },
    async addOperator(owner, operator) {
      return send([await instruction('add_operator', [meta(configAddress(), true), meta(owner.publicKey, false, true)], new PublicKey(operator).toBytes())], owner);
    },
    async setPrice(owner, price) {
      return send([await instruction('set_price', [meta(configAddress(), true), meta(owner.publicKey, false, true)], u64(price))], owner);
    },
    async createSeal(operator, a) {
      const create = await instruction('create_seal', [meta(configAddress(), true), meta(sealAddress(a.seal_id), true), meta(operator.publicKey, true, true), meta(SystemProgram.programId)],
        str(a.seal_id), fromHex(a.file_hash), i64(Math.ceil(Number(a.unlock_at_ms) / 1000)), u8(a.mode === 'split'), u8(a.threshold_k), u8(a.total_n),
        ...holderArgs(a.holders.slice(0, HOLDERS_PER_TX), a.commitments.slice(0, HOLDERS_PER_TX)));
      const first = await send([create], operator);
      for (let i = HOLDERS_PER_TX; i < a.holders.length; i += HOLDERS_PER_TX) {
        await send([await instruction('add_holders', [meta(configAddress()), meta(sealAddress(a.seal_id), true), meta(operator.publicKey, false, true)],
          ...holderArgs(a.holders.slice(i, i + HOLDERS_PER_TX), a.commitments.slice(i, i + HOLDERS_PER_TX)))], operator);
      }
      return first;
    },
    async releasePart(holder, sealId, commitment) {
      return send([await instruction('release_part', accessKeys(sealId, holder.publicKey), fromHex(commitment))], holder);
    },
    async requestOpen(caller, sealId) { return send([await instruction('request_open', accessKeys(sealId, caller.publicKey))], caller); },
    async recordAlert(operator, sealId, alertHash, kind) {
      const code = ALERT_CODES.indexOf(kind);
      if (code < 0) throw new Error(`Unknown alert kind: ${kind}`);
      return send([await instruction('record_alert', [meta(configAddress()), ...accessKeys(sealId, operator.publicKey)], fromHex(alertHash), u8(code))], operator);
    },
    async subscribe(buyer, months, totalLamports) {
      const { owner } = await this.getConfig();
      return send([await instruction('subscribe', [meta(configAddress(), true), meta(planAddress(buyer.publicKey), true), meta(buyer.publicKey, true, true), meta(owner, true), meta(SystemProgram.programId)],
        u8(months), u64(totalLamports))], buyer);
    },
    /** Send SOL to several accounts, a few transfers per transaction. */
    async transferEach(from, accounts, lamports) {
      const hashes = [];
      for (let i = 0; i < accounts.length; i += 10) {
        hashes.push((await send(accounts.slice(i, i + 10).map((to) => SystemProgram.transfer({ fromPubkey: from.publicKey, toPubkey: new PublicKey(to), lamports })), from)).txHash);
      }
      return hashes;
    },
  };
}
