// Proof that a viewer (or Premium buyer) controls a Solana address. They sign a one-time
// challenge with their wallet's signMessage (Phantom, Solflare, Backpack...). On Solana the
// address IS the ed25519 public key, so a valid signature is the whole proof.
import { createPublicKey, randomBytes, verify } from 'node:crypto';
import { PublicKey } from '@solana/web3.js';
import { isPubkey } from '../lib/sealedSolana.js';

export const validAccountId = isPubkey;

/** The exact text the wallet shows and signs. */
export const challengeText = ({ message, nonce, recipient }) => `${message}\n\nApp: ${recipient}\nNonce: ${nonce}`;

/** One-time challenges, kept in the shared KV store so any server instance can verify them. */
export function createChallenges({ kv, ttlMs = 5 * 60_000, now = Date.now }) {
  return {
    async issue(sealId, recipient) {
      const nonce = randomBytes(32).toString('base64');
      const message = sealId === 'plan-pass' ? 'Confirm my Sealed Premium plan' : `Open Sealed file ${sealId}`;
      await kv.set(`ch:${nonce}`, { sealId, message, recipient, expires: now() + ttlMs }, Math.ceil(ttlMs / 1000));
      return { nonce, message, recipient, text: challengeText({ message, nonce, recipient }) };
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

const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

/** Verify { accountId, signature (base64) } against the challenge. */
export async function verifyProof(proof, challenge) {
  if (!proof || !validAccountId(proof.accountId) || typeof proof.signature !== 'string') return { ok: false, reason: 'Malformed proof' };
  let sig, key;
  try {
    sig = Buffer.from(proof.signature, 'base64');
    key = createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(new PublicKey(proof.accountId).toBytes())]), format: 'der', type: 'spki' });
  } catch { return { ok: false, reason: 'Malformed key or signature' }; }
  if (sig.length !== 64) return { ok: false, reason: 'Malformed signature' };
  if (!verify(null, Buffer.from(challengeText(challenge), 'utf8'), key, sig)) return { ok: false, reason: 'Signature does not verify' };
  return { ok: true, accountId: proof.accountId };
}
