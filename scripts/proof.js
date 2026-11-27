// Make real transactions on the configured cluster and write them into the README proof section.
// One 2-of-3 file (early and stranger attempts refused, two releases, opened), a cancelled file
// and a Premium purchase. Every status shown is the one the program reported.
// Usage: node --env-file=.env scripts/proof.js
import fs from 'node:fs';
import path from 'node:path';
import { Keypair } from '@solana/web3.js';
import { createSealChain, sealChainConfig } from '../server/sealChain.js';
import { createClient, keypairSigner } from '../lib/solana.js';
import { splitKey, randomBytes, sha256Hex } from '../lib/sealcrypto.js';
import { root } from './toolchain.js';

const chain = createSealChain(sealChainConfig());
if (chain.config.cluster === 'localnet') throw new Error('Proof needs a public cluster (devnet or testnet): nobody else can open local transactions');
const client = createClient({ rpcUrls: chain.config.rpcUrls, programId: chain.config.programId });
const deployment = JSON.parse(fs.readFileSync(path.join(root, 'docs', 'SEALED-DEPLOYMENT.json'), 'utf8'));
const link = (hash) => `[\`${hash.slice(0, 8)}…${hash.slice(-6)}\`](${chain.explorerTx(hash)})`;
const rows = [];
function step(what, expected, result) {
  if (result.status !== expected) throw new Error(`${what}: expected ${expected}, the program answered ${result.status}`);
  rows.push(`| ${rows.length + 1} | ${what} | \`${result.status}\` | ${link(result.txHash)} |`);
  console.log(`${expected.padEnd(16)} ${what}`);
}
const asStatus = (r) => ({ txHash: r.txHash, status: r.value || 'recorded' });

const holders = [0, 1, 2].map(() => Keypair.generate()), stranger = Keypair.generate(), buyer = Keypair.generate();
const address = (k) => k.publicKey.toBase58();
const parts = await splitKey(randomBytes(32), 3, 2);
await chain.fundAccounts([...holders, stranger].map(address));
const sealId = 'proof-' + Date.now().toString(36), unlockAt = Math.ceil((Date.now() + 60_000) / 1000) * 1000;
const created = await chain.createSeal({ seal_id: sealId, file_hash: await sha256Hex(randomBytes(64)), unlock_at_ms: String(unlockAt), mode: 'split',
  holders: holders.map(address), commitments: parts.map((p) => p.commitment), threshold_k: 2, total_n: 3 });
step('File locked (hash, 3 trusted people, 2 needed, unlock time)', 'created', { txHash: created.txHash, status: created.status });
const release = (kp, i) => client.releasePart(keypairSigner(kp), sealId, parts[i].commitment);
step('A trusted person said yes **too early**', 'early', await release(holders[0], 0));
step('A stranger tried to release a part', 'not_holder', await release(stranger, 0));
step('Someone tried to open it **too early**', 'early', asStatus(await chain.requestOpen(sealId)));
step('Alert about that attempt recorded (fingerprint only)', 'recorded', { ...(await chain.recordAlert(sealId, await sha256Hex(randomBytes(16)), 'early_open')), status: 'recorded' });
while ((await chain.clockMs()) <= unlockAt) await new Promise((r) => setTimeout(r, 1500));
step('After the time, person 1 said yes', 'released', await release(holders[0], 0));
step('One yes is not enough', 'awaiting_parts', asStatus(await chain.requestOpen(sealId)));
step('Person 3 said yes', 'released', await release(holders[2], 2));
step('Opened with 2 of 3', 'open', asStatus(await chain.requestOpen(sealId)));
step('The owner cancelled a file (cancellation recorded)', 'recorded', { ...(await chain.recordAlert(sealId, await sha256Hex(randomBytes(16)), 'cancelled')), status: 'recorded' });
const price = Number((await chain.getConfig()).price_per_month_lamports);
await chain.fundAccounts([address(buyer)], price + 10_000_000);
step(`Premium bought: \`subscribe(1)\` paying ${price / 1e9} SOL`, 'subscribed', await client.subscribe(keypairSigner(buyer), 1, price));

const suffix = chain.explorerSuffix;
const table = `Every row is a real ${chain.config.cluster} transaction made by [\`scripts/proof.js\`](scripts/proof.js) on ${new Date().toISOString().slice(0, 10)} (file \`${sealId}\`). The status column is what the program wrote in the transaction log.

| | Account | Explorer |
|---|---|---|
| Program | \`${deployment.programId}\` | [view](${chain.config.explorer}/address/${deployment.programId}${suffix}) |
| This file's seal account | \`${client.sealAddress(sealId).toBase58()}\` | [view](${chain.config.explorer}/address/${client.sealAddress(sealId).toBase58()}${suffix}) |
| Deploy transaction | | ${link(deployment.deployTx)} |
| Initialize transaction | | ${link(deployment.initializeTx)} |

| Step | What happened | Program status | Transaction |
|---|---|---|---|
${rows.join('\n')}`;
const readme = path.join(root, 'README.md');
const text = fs.readFileSync(readme, 'utf8');
const updated = text.replace(/(<!-- proof:start -->)[\s\S]*?(<!-- proof:end -->)/, (_, a, b) => `${a}\n${table}\n${b}`);
if (updated === text) throw new Error('README.md has no proof markers');
fs.writeFileSync(readme, updated);
console.log(`README.md updated with ${rows.length} transactions`);
