// Change the Premium price. Only the program owner (the deployer key) can.
// Usage: node --env-file=.env scripts/set-plan-price.js 0.5              (prints the plan)
//        node --env-file=.env scripts/set-plan-price.js 0.5 --broadcast  (signs)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LAMPORTS_PER_SOL } from '@solana/web3.js';
import { createClient, keypairSigner } from '../lib/solana.js';
import { createSealChain, parseSecretKey, sealChainConfig } from '../server/sealChain.js';

const sol = process.argv[2];
if (!sol || !(Number(sol) > 0)) throw new Error('Give the new price in SOL per month, e.g. 0.5');
const config = sealChainConfig(), chain = createSealChain(config);
const lamports = Math.round(Number(sol) * LAMPORTS_PER_SOL);
const current = await chain.getConfig();
console.log(JSON.stringify({ program: config.programId, owner: current.owner, currentPriceLamports: current.price_per_month_lamports, newPriceSol: sol, newPriceLamports: lamports }, null, 2));
if (!process.argv.includes('--broadcast')) { console.log('Plan only. Run with --broadcast to sign.'); process.exit(0); }
const keyFile = process.env.DEPLOYER_KEYPAIR || path.join(os.homedir(), '.config', 'solana', 'sealed-deployer.json');
const owner = parseSecretKey(fs.readFileSync(keyFile, 'utf8'));
const r = await createClient({ rpcUrls: config.rpcUrls, programId: config.programId }).setPrice(keypairSigner(owner), lamports);
console.log(`Price set to ${sol} SOL / month: ${chain.explorerTx(r.txHash)}`);
