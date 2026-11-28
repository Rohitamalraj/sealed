// Browser bundle for Sealed: file encryption, Shamir parts, holder signing, QR codes.
import { Connection, Keypair, Transaction } from '@solana/web3.js';
import qrcode from 'qrcode-generator';
import { decodeSeal, instructions, seeds, sendAndConfirm, statusFromTx } from '../lib/sealedSolana.js';
export * from '../lib/sealcrypto.js';
// Chain reading for pages that talk to Solana directly, with no Sealed server in between.
export { createReader, parseEvent, seeds, decodeSeal, decodeConfig } from '../lib/sealedSolana.js';
export { Connection, PublicKey } from '@solana/web3.js';

const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** A fresh holder key, made in the owner's browser; the account is its Solana address. */
export function newHolderKey() {
  const kp = Keypair.generate();
  return { account: kp.publicKey.toBase58(), secretKey: b64(kp.secretKey) };
}

/** Holder signs ReleasePart with their own key (funded with a little devnet SOL for the fee). Returns { status, txHash }. */
export async function releasePart({ rpcUrls, contract, sealId, account, secretKey, commitment }) {
  const kp = Keypair.fromSecretKey(unb64(secretKey));
  if (kp.publicKey.toBase58() !== account) throw new Error('The key in this link does not match its holder address');
  let last;
  for (const url of rpcUrls) {
    try {
      const conn = new Connection(url, 'confirmed');
      const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash('confirmed');
      const tx = new Transaction({ feePayer: kp.publicKey, blockhash, lastValidBlockHeight }).add(instructions.releasePart(contract, kp.publicKey, sealId, commitment));
      tx.sign(kp);
      const sig = await sendAndConfirm(conn, tx.serialize());
      const done = await conn.getTransaction(sig, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
      if (done?.meta?.err) throw new Error('Release transaction failed on-chain');
      return { status: statusFromTx(done), txHash: sig };
    } catch (e) { last = e; }
  }
  throw last;
}

/** QR code as an SVG string (no external service). */
export function qrSvg(text, cell = 4) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  return q.createSvgTag({ cellSize: cell, margin: 2, scalable: true });
}

/** Vercel Blob client upload of ciphertext (one-time token issued by /api/upload). */
export async function uploadToBlob(bytes, sealName, onProgress) {
  const { upload } = await import('@vercel/blob/client');
  const blob = await upload(`seals/${sealName}.sealedfile`, new Blob([bytes], { type: 'application/octet-stream' }),
    { access: 'public', handleUploadUrl: '/api/upload', contentType: 'application/octet-stream', multipart: bytes.length > 8 * 1024 * 1024,
      onUploadProgress: onProgress ? (e) => onProgress(e.percentage) : undefined });
  return blob.url;
}

/** Read a seal account straight from Solana (no server in between). Returns the decoded seal or null. */
export async function readSeal(rpcUrls, programId, sealId) {
  let last;
  for (const url of rpcUrls) {
    try {
      const info = await new Connection(url, 'confirmed').getAccountInfo(seeds.seal(programId, sealId), 'confirmed');
      return info ? decodeSeal(info.data) : null;
    } catch (e) { last = e; }
  }
  throw last;
}
