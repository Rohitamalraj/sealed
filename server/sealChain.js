// Solana access for the release service. The operator keypair (SEAL_OPS_SECRET_KEY) creates
// seals, logs open attempts and alert hashes, and funds app-created holder keys so they can
// sign their own release. Reads use "confirmed" state. Nothing here handles file content or key parts.
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import { associatedTokenAddress, createAssociatedTokenAccount, decodeConfig, decodePlan, decodeSeal, instructions, isPubkey, seeds, sendAndConfirm, statusFromTx } from '../lib/sealedSolana.js';

const COMMITMENT = 'confirmed';

export function parseSecretKey(value) {
  if (!value) return null;
  const s = String(value).trim();
  if (s.startsWith('[')) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(s)));
  throw new Error('SEAL_OPS_SECRET_KEY must be the JSON byte array from solana-keygen (e.g. [12,34,...])');
}

export function sealChainConfig(env = process.env) {
  const network = env.SOLANA_CLUSTER || 'devnet';
  if (network !== 'devnet') throw new Error('Sealed runs on Solana devnet only');
  // SOLANA_RPC_URLS: comma-separated HTTPS endpoints, used in order.
  const rpcUrls = [...new Set(String(env.SOLANA_RPC_URLS || '').split(',').map((u) => u.trim()).filter((u) => /^https:\/\/\S+$/.test(u)))];
  if (!rpcUrls.length) throw new Error('Set SOLANA_RPC_URLS (comma-separated HTTPS RPC endpoints) in .env');
  const funding = Number(env.SEAL_HOLDER_FUNDING_SOL || 0.001);
  let opsKeypair = null;
  try { opsKeypair = parseSecretKey(env.SEAL_OPS_SECRET_KEY); } catch (e) { console.error(e.message); }
  const program = env.SEAL_PROGRAM_ID && isPubkey(env.SEAL_PROGRAM_ID) ? env.SEAL_PROGRAM_ID : null;
  return { network, contract: program, program, ops: opsKeypair ? opsKeypair.publicKey.toBase58() : null, opsKeypair, rpcUrls,
    explorer: 'https://explorer.solana.com', holderFundingLamports: Math.round(funding * LAMPORTS_PER_SOL) };
}

export function createSealChain(config = sealChainConfig()) {
  const connections = config.rpcUrls.map((url) => new Connection(url, COMMITMENT));
  const requireWrite = () => {
    if (!config.program) throw new Error('SEAL_PROGRAM_ID is not configured');
    if (!config.opsKeypair) throw new Error('SEAL_OPS_SECRET_KEY is not configured');
  };
  /** Try each endpoint in order until one answers. */
  async function rpc(fn) {
    let last;
    for (const c of connections) { try { return await fn(c); } catch (e) { last = e; } }
    throw last;
  }
  const account = (address) => rpc((c) => c.getAccountInfo(new PublicKey(address), COMMITMENT));
  const account_ = account;

  // One write at a time keeps the operator's transactions in order; each has a deadline.
  let queue = Promise.resolve();
  const WRITE_TIMEOUT_MS = Number(process.env.SEAL_WRITE_TIMEOUT_MS || 45_000);
  const withDeadline = (fn) => () => Promise.race([fn(), new Promise((_, reject) => setTimeout(() => reject(new Error('Solana is responding slowly; please wait a moment and tap again')), WRITE_TIMEOUT_MS))]);
  const serial = (fn) => { const run = queue.then(withDeadline(fn), withDeadline(fn)); queue = run.catch(() => {}); return run; };

  /** Send instructions signed by the operator; returns the signature, the program's status and its last event. */
  function send(...ixs) {
    requireWrite();
    return serial(async () => {
      const c = connections[0];
      const { blockhash, lastValidBlockHeight } = await c.getLatestBlockhash(COMMITMENT);
      const tx = new Transaction({ feePayer: config.opsKeypair.publicKey, blockhash, lastValidBlockHeight }).add(...ixs);
      tx.sign(config.opsKeypair);
      const sig = await sendAndConfirm(c, tx.serialize());
      const done = await rpc((x) => x.getTransaction(sig, { commitment: COMMITMENT, maxSupportedTransactionVersion: 0 }));
      const event = (done?.meta?.logMessages || []).map((l) => /EVENT_JSON:(\{.*\})/.exec(l)?.[1]).filter(Boolean)
        .map((j) => { try { return JSON.parse(j); } catch { return null; } }).filter(Boolean).pop() || null;
      return { txHash: sig, status: statusFromTx(done), event };
    });
  }

  async function getSeal(sealId) {
    if (!config.program) throw new Error('SEAL_PROGRAM_ID is not configured');
    const info = await account(seeds.seal(config.program, sealId));
    return info ? decodeSeal(info.data) : null;
  }

  return {
    config,
    explorerTx: (sig) => `${config.explorer}/tx/${sig}?cluster=devnet`,
    explorerAddress: (addr) => `${config.explorer}/address/${addr}?cluster=devnet`,
    /** Resolve a Solana address: whether it exists on devnet and its balance. */
    async lookupAccount(address) {
      if (!isPubkey(address)) return { accountId: address, exists: false };
      const info = await account(address);
      return info ? { accountId: address, exists: true, balanceSol: info.lamports / LAMPORTS_PER_SOL, executable: info.executable } : { accountId: address, exists: false };
    },
    async getConfig() {
      if (!config.program) throw new Error('SEAL_PROGRAM_ID is not configured');
      const info = await account(seeds.config(config.program));
      if (!info) throw new Error('The Sealed program is not initialized on devnet');
      return { app: 'sealed', chain: 'solana-devnet', program: config.program, config_account: seeds.config(config.program).toBase58(), ...decodeConfig(info.data), log_kept_on_account: 16 };
    },
    async getPlan(address) {
      if (!config.program || !isPubkey(address)) return { account: address, active: false, premium_until_ms: 0 };
      const info = await account(seeds.plan(config.program, address));
      const p = info ? decodePlan(info.data) : { premium_until_ms: 0 };
      return { account: address, premium_until_ms: p.premium_until_ms, active: p.premium_until_ms > Date.now() };
    },
    getSeal,
    /** Entries kept on the seal account (the latest 16); older ones are in the account's transaction history. */
    async getLog(sealId, from = 0, limit = 100) {
      const s = await getSeal(sealId);
      return s ? s.recent.filter((e) => e.index >= from).slice(0, limit) : [];
    },
    async isUnlocked(sealId) {
      const s = await getSeal(sealId);
      return Boolean(s) && Date.now() >= s.unlock_at_ms && (s.mode === 'single' || s.released.length >= s.threshold_k);
    },
    /** Every transaction that touched a seal account, newest first. */
    sealSignatures: (sealId, limit = 50) => rpc((c) => c.getSignaturesForAddress(seeds.seal(config.program, sealId), { limit }, COMMITMENT)),
    /** Same argument names as the NEAR version, so the server code barely changes. */
    createSeal: (a) => send(instructions.createSeal(config.program, config.opsKeypair.publicKey, {
      sealId: a.seal_id, ownerLabel: a.owner, fileHash: a.file_hash, unlockAtMs: Number(a.unlock_at_ms), mode: a.mode,
      k: a.threshold_k, n: a.total_n, holders: a.holders, commitments: a.commitments, ownerWallet: a.owner_wallet || null })).then((r) => ({ txHash: r.txHash, value: r.status })),
    requestOpen: (sealId) => send(instructions.requestOpen(config.program, config.opsKeypair.publicKey, sealId)).then((r) => ({ txHash: r.txHash, value: r.status })),
    recordAlert: (sealId, alertHash, kind) => send(instructions.recordAlert(config.program, config.opsKeypair.publicKey, sealId, alertHash, kind))
      .then((r) => ({ txHash: r.txHash, value: r.event?.index ?? null })),
    /**
     * Build the Premium purchase transaction for a buyer's wallet to sign. Used by the
     * Solana Pay transaction-request endpoint, so a phone wallet can pay by scanning a QR.
     * Nothing here is signed by the service: the buyer is the only signer.
     */
    async buildSubscribeTx({ account, months, token = false }) {
      if (!config.program) throw new Error('SEAL_PROGRAM_ID is not configured');
      const buyer = new PublicKey(account);
      const cfg = decodeConfig((await account_(seeds.config(config.program))).data);
      const ixs = [];
      if (token) {
        if (!cfg.token_mint || !cfg.token_treasury) throw new Error('Token payment is not configured for this deployment');
        ixs.push(createAssociatedTokenAccount(buyer, buyer, cfg.token_mint)); // idempotent: fine if it already exists
        ixs.push(instructions.subscribeWithToken(config.program, buyer, months, { from: associatedTokenAddress(buyer, cfg.token_mint), treasury: cfg.token_treasury, mint: cfg.token_mint }));
      } else ixs.push(instructions.subscribe(config.program, buyer, months));
      const { blockhash } = await rpc((c) => c.getLatestBlockhash(COMMITMENT));
      const tx = new Transaction({ feePayer: buyer, recentBlockhash: blockhash }).add(...ixs);
      return tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString('base64');
    },
    /** Give app-created holder keys enough SOL to pay for their own release transaction. */
    async fundAccounts(addresses, lamports = config.holderFundingLamports) {
      requireWrite();
      if (!addresses.length) return [];
      const r = await send(...addresses.map((to) => SystemProgram.transfer({ fromPubkey: config.opsKeypair.publicKey, toPubkey: new PublicKey(to), lamports })));
      return [r.txHash];
    },
  };
}
