// Solana wallet (Phantom, Solflare, Backpack or any injected wallet) for people who use their own
// address: key holders sign ReleasePart, viewers on an allow-list sign a one-time message, and
// Premium buyers send the Subscribe instruction.
import { Connection, PublicKey, Transaction } from '@solana/web3.js';
import { instructions, statusFromTx } from '../lib/sealedSolana.js';

const provider = () => window.phantom?.solana || window.solflare || window.backpack || window.solana || null;
function need() {
  const p = provider();
  if (!p) throw new Error('No Solana wallet found. Install Phantom or Solflare, switch it to Devnet, then try again.');
  return p;
}
export const hasWallet = () => Boolean(provider());
export async function connectedAccount() { const p = provider(); return p?.publicKey ? p.publicKey.toBase58() : null; }
export async function connect() { const p = need(); const r = await p.connect(); return (r?.publicKey || p.publicKey).toBase58(); }
export async function disconnect() { await provider()?.disconnect?.(); }

async function signSendConfirm(rpcUrl, tx) {
  const p = need(), conn = new Connection(rpcUrl, 'confirmed');
  tx.feePayer = p.publicKey;
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash('confirmed');
  tx.recentBlockhash = blockhash;
  const signed = await p.signTransaction(tx);
  const sig = await conn.sendRawTransaction(signed.serialize());
  await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed');
  const done = await conn.getTransaction(sig, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
  if (done?.meta?.err) throw new Error('The transaction failed on Solana');
  return { sig, done };
}

/** Holder signs ReleasePart with their own wallet. */
export async function walletRelease(programId, sealId, commitment, rpcUrl) {
  const p = need(); if (!p.publicKey) await connect();
  const { sig, done } = await signSendConfirm(rpcUrl, new Transaction().add(instructions.releasePart(programId, p.publicKey, sealId, commitment)));
  return { status: statusFromTx(done) || 'unknown', txHash: sig };
}

/** Same text the server verifies (server/walletAuth.js challengeText). */
const challengeText = ({ message, nonce, recipient }) => `${message}\n\nApp: ${recipient}\nNonce: ${nonce}`;

/** Signed message proving control of the address; no transaction, no fee. */
export async function proveAccount(challenge) {
  const p = need(); if (!p.publicKey) await connect();
  const out = await p.signMessage(new TextEncoder().encode(challengeText(challenge)), 'utf8');
  const sig = out?.signature || out;
  return { accountId: p.publicKey.toBase58(), nonce: challenge.nonce, signature: btoa(String.fromCharCode(...sig)) };
}

/** Pay for Premium: Subscribe(months); the program moves price × months SOL to its config account. */
export async function walletSubscribe(programId, months, rpcUrl) {
  const p = need(); if (!p.publicKey) await connect();
  const { sig } = await signSendConfirm(rpcUrl, new Transaction().add(instructions.subscribe(programId, p.publicKey, months)));
  return { txHash: sig };
}
