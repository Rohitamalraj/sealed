// Live check of the program on the configured cluster: a 2-of-3 seal unlocking in ~30 s, early
// release and stranger refused and logged, two releases after unlock, opening, a 20-person seal
// and a full access log. Spends a little SOL from the operator. Usage: npm run test:chain
import { Keypair } from '@solana/web3.js';
import { createSealChain, sealChainConfig } from '../server/sealChain.js';
import { createClient, keypairSigner } from '../lib/solana.js';
import { splitKey, randomBytes, sha256Hex } from '../lib/sealcrypto.js';

const chain = createSealChain(sealChainConfig());
const client = createClient({ rpcUrls: chain.config.rpcUrls, programId: chain.config.programId });
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const wallets = (n) => Array.from({ length: n }, () => Keypair.generate());
const address = (kp) => kp.publicKey.toBase58();
const until = async (ms) => { while ((await chain.clockMs()) < ms) await new Promise((r) => setTimeout(r, 1000)); };

const holders = wallets(3), outsider = wallets(1)[0];
const parts = await splitKey(randomBytes(32), 3, 2);
const sealId = 'smoke-' + Date.now().toString(36);
const unlockAt = Math.ceil((Date.now() + 30_000) / 1000) * 1000;
await chain.fundAccounts([...holders, outsider].map(address));
const fileHash = await sha256Hex(randomBytes(64));
const created = await chain.createSeal({ seal_id: sealId, file_hash: fileHash, unlock_at_ms: String(unlockAt), mode: 'split',
  holders: holders.map(address), commitments: parts.map((p) => p.commitment), threshold_k: 2, total_n: 3 });
check('seal created', Boolean(created.txHash), chain.explorerTx(created.txHash));
const stored = await chain.getSeal(sealId);
check('account decodes to what was sent', stored.file_hash === fileHash && stored.holders.join() === holders.map(address).join() && Number(stored.unlock_at_ms) === unlockAt && stored.threshold_k === 2);

const release = (kp, part) => client.releasePart(keypairSigner(kp), sealId, part.commitment);
const early = await release(holders[0], parts[0]);
check('early release refused', early.status === 'early', `${early.status} ${chain.explorerTx(early.txHash)}`);
check('stranger refused', (await release(outsider, parts[0])).status === 'not_holder');
check('early opening refused', (await chain.requestOpen(sealId)).value === 'early');
await until(unlockAt + 1000);
check('wrong commitment refused', (await release(holders[1], parts[0])).status === 'bad_commitment');
check('holder 1 releases', (await release(holders[0], parts[0])).status === 'released');
check('same holder again', (await release(holders[0], parts[0])).status === 'already_released');
check('one of two is not enough', (await chain.requestOpen(sealId)).value === 'awaiting_parts');
const third = await release(holders[2], parts[2]);
check('holder 3 releases', third.status === 'released', chain.explorerTx(third.txHash));
const opened = await chain.requestOpen(sealId);
check('opens with two of three', opened.value === 'open', chain.explorerTx(opened.txHash));
const alert = await chain.recordAlert(sealId, await sha256Hex(randomBytes(16)), 'early_open');
check('operator records an alert', Boolean(alert.txHash), chain.explorerTx(alert.txHash));
let refused = false;
try { await client.recordAlert(keypairSigner(holders[0]), sealId, fileHash, 'early_open'); } catch { refused = true; }
check('only operators record alerts', refused);
const log = (await chain.getLog(sealId)).map((e) => e.kind);
check('access log is complete', log.join() === ['create', 'release:early', 'release:not_holder', 'open:early', 'release:bad_commitment', 'release:released',
  'release:already_released', 'open:awaiting_parts', 'release:released', 'open:open', 'alert:early_open'].join(), log.join(', '));

// 20 trusted people need several transactions.
const crowd = wallets(20), bigId = 'crowd-' + Date.now().toString(36);
await chain.createSeal({ seal_id: bigId, file_hash: fileHash, unlock_at_ms: String(Date.now() + 3600_000), mode: 'split', holders: crowd.map(address),
  commitments: await Promise.all(crowd.map((_, i) => sha256Hex(Uint8Array.of(i)))), threshold_k: 11, total_n: 20 });
check('20-person seal is complete', (await chain.getSeal(bigId)).holders.length === 20);

if (process.argv.includes('--fill-log')) { // 64 entries fit; later calls still answer and are counted
  for (let i = (await chain.getLog(bigId)).length; i < 66; i++) await chain.requestOpen(bigId);
  const full = await chain.getSeal(bigId);
  check('log is capped and later calls still answer', full.log_count === 64 && full.dropped_logs === 2, `${full.log_count} stored, ${full.dropped_logs} counted`);
}
console.log(results.every(Boolean) ? `\nALL PASS · seal ${sealId}` : '\nSOME CHECKS FAILED'); process.exit(results.every(Boolean) ? 0 : 1);
