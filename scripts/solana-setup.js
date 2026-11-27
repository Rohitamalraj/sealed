// One-time setup after `solana program deploy`:
//   node scripts/solana-setup.js operator        make the operator keypair (.keys/operator.json) and print the .env line
//   node scripts/solana-setup.js init            Initialize the program (owner = your Solana CLI wallet), register the
//                                                operator, set the Premium price, fund the operator, write docs/SEALED-DEPLOYMENT.json
//   node scripts/solana-setup.js price 0.1       change the Premium price (SOL per month)
//   node scripts/solana-setup.js free 5          free locks per day, enforced by the program itself
//   node scripts/solana-setup.js token <mint> 1  accept an SPL token (for example devnet USDC) at 1 per month
// Needs SEAL_PROGRAM_ID and SOLANA_RPC_URLS in .env. The owner key is read from SOLANA_OWNER_KEYPAIR
// (default: ~/.config/solana/id.json, the Solana CLI wallet that deployed the program).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import { instructions, seeds, decodeConfig, sendAndConfirm, associatedTokenAddress, createAssociatedTokenAccount } from '../lib/sealedSolana.js';

const [cmd, arg] = process.argv.slice(2);
const readKey = (file) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(file, 'utf8'))));
const opsFile = path.resolve('.keys/operator.json');

if (cmd === 'operator') {
  fs.mkdirSync(path.dirname(opsFile), { recursive: true });
  if (!fs.existsSync(opsFile)) fs.writeFileSync(opsFile, JSON.stringify([...Keypair.generate().secretKey]), { mode: 0o600 });
  const kp = readKey(opsFile);
  console.log(`Operator address: ${kp.publicKey.toBase58()}`);
  console.log(`Add to .env (keep it secret):\nSEAL_OPS_SECRET_KEY=${JSON.stringify([...kp.secretKey])}`);
  process.exit(0);
}

const program = process.env.SEAL_PROGRAM_ID;
const rpc = String(process.env.SOLANA_RPC_URLS || '').split(',')[0].trim();
if (!program || !rpc) throw new Error('Set SEAL_PROGRAM_ID and SOLANA_RPC_URLS in .env');
const conn = new Connection(rpc, 'confirmed');
const owner = readKey(process.env.SOLANA_OWNER_KEYPAIR || path.join(os.homedir(), '.config', 'solana', 'id.json'));
async function send(...ixs) {
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash('confirmed');
  const tx = new Transaction({ feePayer: owner.publicKey, blockhash, lastValidBlockHeight }).add(...ixs);
  tx.sign(owner);
  return sendAndConfirm(conn, tx.serialize());
}

if (cmd === 'init') {
  const ops = process.env.SEAL_OPS_SECRET_KEY ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(process.env.SEAL_OPS_SECRET_KEY))) : readKey(opsFile);
  const price = Math.round(Number(arg || 0.1) * LAMPORTS_PER_SOL);
  const configAddr = seeds.config(program);
  let initTx = null;
  if (!(await conn.getAccountInfo(configAddr))) {
    initTx = await send(instructions.initialize(program, owner.publicKey, [ops.publicKey.toBase58()], price));
    console.log(`Initialized: ${initTx}`);
  } else console.log('Already initialized');
  const opsBalance = await conn.getBalance(ops.publicKey);
  let fundTx = null;
  if (opsBalance < 0.5 * LAMPORTS_PER_SOL) {
    fundTx = await send(SystemProgram.transfer({ fromPubkey: owner.publicKey, toPubkey: ops.publicKey, lamports: LAMPORTS_PER_SOL }));
    console.log(`Funded operator with 1 SOL: ${fundTx}`);
  }
  const cfg = decodeConfig((await conn.getAccountInfo(configAddr)).data);
  const sigs = await conn.getSignaturesForAddress(new PublicKey(program), { limit: 1000 });
  const deployTx = sigs.length ? sigs[sigs.length - 1].signature : null; // oldest signature on the program = its deployment
  const record = { chain: 'solana', cluster: 'devnet', contract: program, program, configAccount: configAddr.toBase58(), owner: cfg.owner, operator: ops.publicKey.toBase58(),
    deployTx, initTx, fundTx, pricePerMonthLamports: cfg.price_lamports_per_month, pricePerMonthSol: Number(cfg.price_lamports_per_month) / LAMPORTS_PER_SOL,
    explorer: `https://explorer.solana.com/address/${program}?cluster=devnet`, recordedAt: new Date().toISOString() };
  fs.writeFileSync('docs/SEALED-DEPLOYMENT.json', JSON.stringify(record, null, 2) + '\n');
  // A static file, so the explorer and the verifier can reach Solana without asking the API.
  fs.writeFileSync('public/chain.json', JSON.stringify({ program, cluster: 'devnet', rpcUrls: String(process.env.SOLANA_RPC_URLS || '').split(',').map((u) => u.trim()).filter(Boolean), explorer: 'https://explorer.solana.com' }, null, 2) + '\n');
  console.log('Wrote docs/SEALED-DEPLOYMENT.json and public/chain.json'); console.log(record);
} else if (cmd === 'free') {
  const tx = await send(instructions.setFreeDailyLocks(program, owner.publicKey, Number(arg)));
  console.log(`Free daily locks set to ${arg} (enforced on-chain): ${tx}`);
} else if (cmd === 'token') {
  const [, , , mint, perMonth] = process.argv;
  const conn2 = conn;
  const info = await conn2.getAccountInfo(new PublicKey(mint));
  if (!info) throw new Error(`Mint ${mint} does not exist on devnet`);
  const decimals = info.data[44];
  const treasury = associatedTokenAddress(owner.publicKey, mint);
  const ixs = [createAssociatedTokenAccount(owner.publicKey, owner.publicKey, mint),
    instructions.setTokenPayment(program, owner.publicKey, { mint, treasury: treasury.toBase58(), pricePerMonth: Math.round(Number(perMonth) * 10 ** decimals) })];
  const tx = await send(...ixs);
  console.log(`Token payment on: ${perMonth} per month of mint ${mint} (${decimals} decimals)`);
  console.log(`Treasury token account: ${treasury.toBase58()}`);
  console.log(`Transaction: ${tx}`);
} else if (cmd === 'price') {
  const tx = await send(instructions.setPrice(program, owner.publicKey, Math.round(Number(arg) * LAMPORTS_PER_SOL)));
  console.log(`Price set to ${arg} SOL / month: ${tx}`);
} else {
  console.log('Usage: node scripts/solana-setup.js operator | init [priceSol] | price <sol>');
}
