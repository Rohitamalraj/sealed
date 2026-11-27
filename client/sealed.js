// Browser bundle for Sealed: file encryption, Shamir parts, holder signing, public reads, QR codes.
import { Keypair } from '@solana/web3.js';
import bs58 from 'bs58';
import qrcode from 'qrcode-generator';
import { createClient, keypairSigner } from '../lib/solana.js';
export * from '../lib/sealcrypto.js';
export { createClient, validAddress } from '../lib/solana.js';

/** A fresh holder wallet. The secret travels only inside the holder's private link. */
export function newHolderKey() {
  const kp = Keypair.generate();
  return { account: kp.publicKey.toBase58(), secretKey: bs58.encode(kp.secretKey) };
}

/** Holder signs release_part with their own key. Returns { status, txHash }. */
export async function releasePart({ rpcUrls, programId, sealId, account, secretKey, commitment }) {
  const keypair = Keypair.fromSecretKey(bs58.decode(secretKey));
  if (keypair.publicKey.toBase58() !== account) throw new Error('This link is damaged: its key does not match its wallet');
  return createClient({ rpcUrls, programId }).releasePart(keypairSigner(keypair), sealId, commitment);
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
