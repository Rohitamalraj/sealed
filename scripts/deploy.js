// Deploy (or upgrade) the Sealed program and initialize it. Prints the plan by default; --broadcast signs.
//   deployer  upgrade authority and program owner; receives Premium payments. Kept in
//             ~/.config/solana/sealed-deployer.json (DEPLOYER_KEYPAIR overrides), outside the repository.
//   operator  the release service wallet (creates seals, logs attempts and alerts, funds holders).
//             Generated on first run and appended to the env file. Private keys are never printed.
// Usage: node --env-file=.env scripts/deploy.js [--broadcast]
//   On a local validator set SOLANA_CLUSTER=localnet and SOLANA_RPC_URLS=http://127.0.0.1:8899.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Connection, Keypair, PublicKey, SystemProgram, LAMPORTS_PER_SOL } from '@solana/web3.js';
import { createClient, keypairSigner } from '../lib/solana.js';
import { parseSecretKey } from '../server/sealChain.js';
import { bash, quote, root, shellPath } from './toolchain.js';

const cluster = process.env.SOLANA_CLUSTER || 'devnet';
if (!['devnet', 'testnet', 'localnet'].includes(cluster)) throw new Error('Deploy to devnet, testnet or localnet only');
const rpc = String(process.env.SOLANA_RPC_URLS || '').split(',')[0].trim();
if (!rpc) throw new Error('Set SOLANA_RPC_URLS in .env');
const explorer = String(process.env.SOLANA_EXPLORER_URL || 'https://explorer.solana.com').replace(/\/+$/, '');
const envFile = process.env.DEPLOY_ENV_FILE || path.join(root, '.env');
const price = Math.round(Number(process.env.SEAL_PRICE_SOL || 0.1) * LAMPORTS_PER_SOL);
const operatorFunds = Math.round(Number(process.env.SEAL_OPS_FUNDING_SOL || 1) * LAMPORTS_PER_SOL);
const program = path.join(root, 'solana', 'build', 'sealed.so');
if (!fs.existsSync(program)) throw new Error('Build first: npm run program:build');
const bytes = fs.readFileSync(program);
const programId = fs.readFileSync(path.join(root, 'solana', 'programs', 'sealed', 'src', 'lib.rs'), 'utf8').match(/declare_id!\("([1-9A-HJ-NP-Za-km-z]+)"\)/)[1];

const keyFile = process.env.DEPLOYER_KEYPAIR || path.join(os.homedir(), '.config', 'solana', 'sealed-deployer.json');
if (!fs.existsSync(keyFile)) {
  fs.mkdirSync(path.dirname(keyFile), { recursive: true });
  fs.writeFileSync(keyFile, JSON.stringify([...Keypair.generate().secretKey]), { mode: 0o600 });
  console.log(`Created a new deployer key at ${keyFile}. Back it up: it controls program upgrades.`);
}
const deployer = parseSecretKey(fs.readFileSync(keyFile, 'utf8'));
const connection = new Connection(rpc, 'confirmed');
const existing = await connection.getAccountInfo(new PublicKey(programId));
const balance = await connection.getBalance(deployer.publicKey);
const rent = await connection.getMinimumBalanceForRentExemption(bytes.length + 45);
const needed = (existing ? Math.ceil(rent * 1.05) : rent + operatorFunds) + 0.05 * LAMPORTS_PER_SOL;
const sol = (n) => (n / LAMPORTS_PER_SOL).toFixed(3);
console.log(JSON.stringify({ cluster, programId, action: existing ? 'upgrade' : 'deploy', programBytes: bytes.length, programSha256: createHash('sha256').update(bytes).digest('hex'),
  deployer: deployer.publicKey.toBase58(), deployerBalanceSol: sol(balance), neededSol: sol(needed) }, null, 2));
if (!process.argv.includes('--broadcast')) { console.log('Plan only. Run with --broadcast to sign.'); process.exit(0); }

if (balance < needed) {
  try {
    const signature = await connection.requestAirdrop(deployer.publicKey, Math.min(5 * LAMPORTS_PER_SOL, needed - balance));
    await connection.confirmTransaction({ signature, ...(await connection.getLatestBlockhash()) }, 'confirmed');
  } catch (e) { console.log(`Airdrop refused: ${e.message.slice(0, 120)}`); }
  const now = await connection.getBalance(deployer.publicKey);
  if (now < needed) {
    console.error(`\nThe deployer wallet needs ${sol(needed)} SOL and has ${sol(now)}.\nSend ${cluster} SOL to ${deployer.publicKey.toBase58()} (https://faucet.solana.com), then run this again.`);
    process.exit(1);
  }
}

// The program keypair was created by the build and lives with the build cache. The upload goes
// through a buffer account with a saved key, so running again resumes an interrupted deploy.
const build = '"$HOME/.cache/sealed-target/deploy';
bash(`[ -f ${build}/sealed-buffer.json" ] || solana-keygen new --no-bip39-passphrase -s -o ${build}/sealed-buffer.json" >/dev/null
solana program deploy ${quote(shellPath(program))} --program-id ${build}/sealed-keypair.json" --buffer ${build}/sealed-buffer.json" --keypair ${quote(shellPath(keyFile))} --fee-payer ${quote(shellPath(keyFile))} --upgrade-authority ${quote(shellPath(keyFile))} --url ${quote(rpc)} --commitment confirmed --max-sign-attempts 1000 --with-compute-unit-price 50000
rm -f ${build}/sealed-buffer.json"`);
const signatures = await connection.getSignaturesForAddress(new PublicKey(programId), { limit: 1 }, 'confirmed');
const deployTx = signatures[0]?.signature || null;

let operator;
if (process.env.SEAL_OPS_SECRET_KEY) operator = parseSecretKey(process.env.SEAL_OPS_SECRET_KEY);
else {
  operator = Keypair.generate();
  fs.appendFileSync(envFile, ['', `# Sealed on Solana ${cluster}, generated by scripts/deploy.js`, `SEAL_PROGRAM_ID=${programId}`,
    `SEAL_OPS_SECRET_KEY=${JSON.stringify([...operator.secretKey])}`, ''].join('\n'));
  console.log(`Operator key saved to ${envFile}`);
}
const client = createClient({ rpcUrls: [rpc], programId }), owner = keypairSigner(deployer);
if ((await connection.getBalance(operator.publicKey)) < operatorFunds / 2) {
  await client.send([SystemProgram.transfer({ fromPubkey: deployer.publicKey, toPubkey: operator.publicKey, lamports: operatorFunds })], owner);
}
const recordFile = path.join(root, 'docs', cluster === 'localnet' ? 'localnet-deployment.json' : 'SEALED-DEPLOYMENT.json');
const previous = (() => { try { return JSON.parse(fs.readFileSync(recordFile, 'utf8')); } catch { return null; } })();
const same = previous?.programId === programId ? previous : null;
let initializeTx = same?.initializeTx || null;
const config = await client.getConfig().catch(() => null);
if (!config) initializeTx = (await client.initialize(owner, operator.publicKey.toBase58(), price)).txHash;
else if (!config.operators.includes(operator.publicKey.toBase58())) await client.addOperator(owner, operator.publicKey.toBase58());

const suffix = `?cluster=${cluster === 'localnet' ? 'custom' : cluster}`;
const record = {
  cluster, programId, owner: deployer.publicKey.toBase58(), operator: operator.publicKey.toBase58(),
  programSha256: createHash('sha256').update(bytes).digest('hex'),
  deployTx: same?.deployTx || deployTx, initializeTx, deployedAt: same?.deployedAt || new Date().toISOString(),
  upgrades: same ? [...(same.upgrades || []), { tx: deployTx, at: new Date().toISOString() }] : [],
  explorer: { program: `${explorer}/address/${programId}${suffix}`, deployTx: `${explorer}/tx/${same?.deployTx || deployTx}${suffix}` },
};
fs.writeFileSync(recordFile, JSON.stringify(record, null, 2) + '\n');
console.log(JSON.stringify(record, null, 2));
