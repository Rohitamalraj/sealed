// Proof of wallet ownership. A viewer on a seal's allow-list (or a Premium buyer) proves
// control of a Solana address by signing a one-time challenge with their wallet.
import { createPublicKey, randomBytes, verify } from 'node:crypto';
import bs58 from 'bs58';
import { signInText, validAddress } from '../lib/solana.js';

export { validAddress };
const SPKI_ED25519 = Buffer.from('302a300506032b6570032100', 'hex'); // DER header before a raw ed25519 key

/** One-time challenges, kept in the shared KV store so any server instance can verify them. */
export function createChallenges({ kv, ttlMs = 5 * 60_000, now = Date.now }) {
  return {
    async issue(sealId, recipient) {
      const nonce = randomBytes(32).toString('base64');
      const message = `Open Sealed seal ${sealId}`;
      await kv.set(`ch:${nonce}`, { sealId, message, recipient, expires: now() + ttlMs }, Math.ceil(ttlMs / 1000));
      return { nonce, message, recipient };
    },
    /** One-time use: a challenge is consumed whether or not the proof verifies. */
    async take(nonce, sealId) {
      if (typeof nonce !== 'string' || !nonce) return null;
      const c = await kv.take(`ch:${nonce}`);
      if (!c || c.sealId !== sealId || c.expires < now()) return null;
      return { ...c, nonce };
    },
  };
}

/** Verify a wallet's signature over the challenge text. */
export function verifyProof(proof, challenge) {
  if (!proof || !validAddress(proof.accountId) || typeof proof.signature !== 'string') return { ok: false, reason: 'Malformed proof' };
  const signature = Buffer.from(proof.signature, 'base64');
  if (signature.length !== 64) return { ok: false, reason: 'Malformed signature' };
  const key = createPublicKey({ key: Buffer.concat([SPKI_ED25519, Buffer.from(bs58.decode(proof.accountId))]), format: 'der', type: 'spki' });
  if (!verify(null, Buffer.from(signInText(challenge), 'utf8'), key, signature)) return { ok: false, reason: 'Signature does not verify' };
  return { ok: true, accountId: proof.accountId };
}
