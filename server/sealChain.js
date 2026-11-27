// Solana access for the release service. The operator wallet (SEAL_OPS_SECRET_KEY) creates
// seals, logs open attempts and alert hashes, and funds app-created holder wallets.
// Nothing here ever handles file content or key parts.
import { Keypair } from '@solana/web3.js';
import bs58 from 'bs58';
import { createClient, keypairSigner, validAddress, PublicKey, LAMPORTS_PER_SOL } from '../lib/solana.js';

const CLUSTERS = ['devnet', 'testnet', 'localnet']; // never mainnet: this is not audited for real funds

/** Accepts the JSON byte array written by solana-keygen, or a base58 string. */
export function parseSecretKey(text) {
  const t = String(text || '').trim();
  return Keypair.fromSecretKey(t.startsWith('[') ? Uint8Array.from(JSON.parse(t)) : bs58.decode(t));
}

export function sealChainConfig(env = process.env) {
  const cluster = env.SOLANA_CLUSTER || 'devnet';
  if (!CLUSTERS.includes(cluster)) throw new Error('Sealed runs on Solana devnet, testnet or localnet only');
  // SOLANA_RPC_URLS: comma-separated endpoints, used in order. Plain HTTP only for a local validator.
  const allowed = cluster === 'localnet' ? /^https?:\/\/\S+$/ : /^https:\/\/\S+$/;
  const rpcUrls = [...new Set(String(env.SOLANA_RPC_URLS || '').split(',').map((u) => u.trim()).filter((u) => allowed.test(u)))];
  if (!rpcUrls.length) throw new Error('Set SOLANA_RPC_URLS (comma-separated HTTPS RPC endpoints) in .env');
  const explorer = String(env.SOLANA_EXPLORER_URL || '').replace(/\/+$/, '');
  if (!/^https:\/\/\S+$/.test(explorer)) throw new Error('Set SOLANA_EXPLORER_URL in .env');
  const operator = env.SEAL_OPS_SECRET_KEY ? parseSecretKey(env.SEAL_OPS_SECRET_KEY) : null;
  const funding = Number(env.SEAL_HOLDER_FUNDING_SOL);
  return { cluster, programId: env.SEAL_PROGRAM_ID || null, operator, ops: operator?.publicKey.toBase58() || null, rpcUrls, explorer,
    holderFundingLamports: Number.isFinite(funding) && funding > 0 ? Math.round(funding * LAMPORTS_PER_SOL) : null };
}

export function createSealChain(config = sealChainConfig()) {
  const client = createClient({ rpcUrls: config.rpcUrls, programId: config.programId, timeoutMs: Number(process.env.SEAL_WRITE_TIMEOUT_MS || 45_000) });
  const operator = () => {
    if (!config.programId) throw new Error('SEAL_PROGRAM_ID is not configured');
    if (!config.operator) throw new Error('SEAL_OPS_SECRET_KEY is not configured');
    return keypairSigner(config.operator);
  };
  const suffix = `?cluster=${config.cluster === 'localnet' ? 'custom' : config.cluster}`;
  return {
    config,
    explorerTx: (hash) => `${config.explorer}/tx/${hash}${suffix}`,
    explorerSuffix: suffix,
    /** A wallet address: whether it is usable, and its balance. */
    async lookupAccount(accountId) {
      if (!validAddress(accountId)) return { accountId, exists: false };
      const info = await client.rpc((c) => c.getAccountInfo(new PublicKey(accountId), 'confirmed'));
      return { accountId, exists: !info?.executable, funded: Boolean(info?.lamports), balanceSol: (info?.lamports || 0) / LAMPORTS_PER_SOL };
    },
    clockMs: () => client.clockMs(),
    getConfig: () => client.getConfig(),
    getSeal: async (sealId) => {
      const seal = await client.getSeal(sealId);
      if (!seal) return null;
      const { log, ...rest } = seal;
      return rest;
    },
    getLog: async (sealId, from = 0, limit = 100) => ((await client.getSeal(sealId))?.log || []).slice(Math.max(0, from), Math.max(0, from) + Math.min(limit, 100)),
    getPlan: (account) => client.getPlan(account),
    createSeal: async (args) => client.createSeal(operator(), args),
    async requestOpen(sealId) {
      const r = await client.requestOpen(operator(), sealId);
      return { txHash: r.txHash, value: r.status };
    },
    async recordAlert(sealId, alertHash, kind) {
      const r = await client.recordAlert(operator(), sealId, alertHash, kind);
      return { txHash: r.txHash };
    },
    /** Give app-created holder wallets enough SOL to pay for their own release. */
    async fundAccounts(accounts, lamports = config.holderFundingLamports) {
      const signer = operator();
      if (!accounts.length) return [];
      if (!lamports) throw new Error('Set SEAL_HOLDER_FUNDING_SOL in .env to fund app-created holder wallets');
      return client.transferEach(signer, accounts, lamports);
    },
  };
}
