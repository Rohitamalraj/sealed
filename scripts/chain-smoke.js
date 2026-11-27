// Live devnet check of the core loop on the deployed program:
//   1. time lock: create a single-mode seal unlocking in ~20 s, RequestOpen early -> "early", after unlock -> "open"
//   2. merge: create a 2-of-3 split seal, an early release is refused and logged, a non-holder is refused,
//      a wrong commitment is refused, two holders release, RequestOpen -> "open"
// Spends a little devnet SOL from the operator. Prints explorer links for every transaction.
import { Connection, Keypair, Transaction } from '@solana/web3.js';
import { createSealChain, sealChainConfig } from '../server/sealChain.js';
import { decodeQuota, instructions, seeds, sendAndConfirm, statusFromTx } from '../lib/sealedSolana.js';
import { splitKey, randomBytes, sha256Hex } from '../lib/sealcrypto.js';

const chain = createSealChain(sealChainConfig());
const conn = new Connection(chain.config.rpcUrls[0], 'confirmed');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (label, got, want, tx) => {
  const ok = got === want; if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label.padEnd(40)} ${got}${ok ? '' : ` (wanted ${want})`}${tx ? '  ' + chain.explorerTx(tx) : ''}`);
};

async function holderRelease(kp, sealId, commitment) {
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash('confirmed');
  const tx = new Transaction({ feePayer: kp.publicKey, blockhash, lastValidBlockHeight }).add(instructions.releasePart(chain.config.program, kp.publicKey, sealId, commitment));
  tx.sign(kp);
  const sig = await sendAndConfirm(conn, tx.serialize());
  return { status: statusFromTx(await conn.getTransaction(sig, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 })), tx: sig };
}

console.log(`Program ${chain.config.program} · operator ${chain.config.ops}`);
console.log('Config:', await chain.getConfig());

// 1. Time lock
const timeId = 'smoke-t-' + Date.now().toString(36);
const created = await chain.createSeal({ seal_id: timeId, file_hash: await sha256Hex(randomBytes(64)), unlock_at_ms: Date.now() + 20_000, mode: 'single', holders: [], commitments: [], threshold_k: 0, total_n: 0, owner: 'chain-smoke' });
check('CreateSeal (time lock)', created.value, 'created', created.txHash);
let r = await chain.requestOpen(timeId);
check('RequestOpen before the time', r.value, 'early', r.txHash);
await sleep(Math.max(0, (await chain.getSeal(timeId)).unlock_at_ms - Date.now()) + 3000);
r = await chain.requestOpen(timeId);
check('RequestOpen after the time', r.value, 'open', r.txHash);

// 2. Merge (2 of 3)
const holders = [0, 1, 2].map(() => Keypair.generate()), outsider = Keypair.generate();
const parts = await splitKey(randomBytes(32), 3, 2);
const mergeId = 'smoke-m-' + Date.now().toString(36);
const fund = await chain.fundAccounts([...holders, outsider].map((k) => k.publicKey.toBase58()));
console.log(`     funded 3 holders + 1 outsider            ${chain.explorerTx(fund[0])}`);
const m = await chain.createSeal({ seal_id: mergeId, file_hash: await sha256Hex(randomBytes(64)), unlock_at_ms: Date.now() + 15_000, mode: 'split',
  holders: holders.map((k) => k.publicKey.toBase58()), commitments: parts.map((p) => p.commitment), threshold_k: 2, total_n: 3, owner: 'chain-smoke' });
check('CreateSeal (2 of 3)', m.value, 'created', m.txHash);
let x = await holderRelease(holders[0], mergeId, parts[0].commitment);
check('ReleasePart too early', x.status, 'early', x.tx);
x = await holderRelease(outsider, mergeId, parts[0].commitment);
check('ReleasePart by a non-holder', x.status, 'not_holder', x.tx);
await sleep(Math.max(0, (await chain.getSeal(mergeId)).unlock_at_ms - Date.now()) + 3000);
x = await holderRelease(holders[1], mergeId, parts[0].commitment);
check('ReleasePart with a wrong commitment', x.status, 'bad_commitment', x.tx);
r = await chain.requestOpen(mergeId);
check('RequestOpen with 0 of 2 parts', r.value, 'awaiting_parts', r.txHash);
for (const i of [0, 2]) { x = await holderRelease(holders[i], mergeId, parts[i].commitment); check(`ReleasePart holder ${i + 1}`, x.status, 'released', x.tx); }
r = await chain.requestOpen(mergeId);
check('RequestOpen with 2 of 2 parts', r.value, 'open', r.txHash);
// 3. The Free plan limit is counted by the program itself, in a per-wallet quota account.
const freshWallet = Keypair.generate().publicKey.toBase58();
const quotaId = 'smoke-q-' + Date.now().toString(36);
const q = await chain.createSeal({ seal_id: quotaId, file_hash: await sha256Hex(randomBytes(64)), unlock_at_ms: Date.now() + 90_000, mode: 'single',
  holders: [], commitments: [], threshold_k: 0, total_n: 0, owner: 'chain-smoke', owner_wallet: freshWallet });
check('CreateSeal counted against a wallet', q.value, 'created', q.txHash);
const quotaInfo = await conn.getAccountInfo(seeds.quota(chain.config.program, freshWallet), 'confirmed');
check('Free quota recorded on-chain', quotaInfo ? decodeQuota(quotaInfo.data).used : 0, 1);

// 4. Solana Pay: the transaction a phone wallet would be asked to sign.
const payTx = await chain.buildSubscribeTx({ account: freshWallet, months: 1 });
check('Solana Pay builds a Premium purchase', typeof payTx === 'string' && payTx.length > 100, true);

const seal = await chain.getSeal(mergeId);
check('Released parts on the account', seal.released.length, 2);
check('Log entries on the account', seal.log_count, 8);
console.log(`\n${failures ? `${failures} FAILED` : 'All checks passed'} · seal account: ${chain.explorerAddress(seeds.seal(chain.config.program, mergeId).toBase58())}`);
process.exit(failures ? 1 : 0);
