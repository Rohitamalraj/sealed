import test from 'node:test';
import assert from 'node:assert/strict';
import { Keypair } from '@solana/web3.js';
import { sign } from 'node:crypto';
import { createPrivateKey } from 'node:crypto';
import { createChallenges, verifyProof, validAccountId, challengeText } from '../../server/walletAuth.js';
import { memoryKv } from '../../server/kv.js';

// Sign exactly as a wallet's signMessage does: raw ed25519 over the UTF-8 text.
function walletSign(kp, text) {
  const pkcs8 = Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.from(kp.secretKey.slice(0, 32))]);
  return sign(null, Buffer.from(text, 'utf8'), createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' })).toString('base64');
}

test('a wallet signature over the challenge proves the address', async () => {
  const challenges = createChallenges({ kv: memoryKv() });
  const kp = Keypair.generate(), accountId = kp.publicKey.toBase58();
  const c = await challenges.issue('seal-abc123', 'sealed.app');
  assert.equal(c.text, challengeText(c));
  const taken = await challenges.take(c.nonce, 'seal-abc123');
  assert.deepEqual(await verifyProof({ accountId, signature: walletSign(kp, c.text), nonce: c.nonce }, taken), { ok: true, accountId });
});

test('wrong signer, wrong text and reused challenges are refused', async () => {
  const challenges = createChallenges({ kv: memoryKv() });
  const kp = Keypair.generate(), other = Keypair.generate();
  const c = await challenges.issue('seal-abc123', 'sealed.app');
  const taken = await challenges.take(c.nonce, 'seal-abc123');
  assert.equal((await verifyProof({ accountId: kp.publicKey.toBase58(), signature: walletSign(other, c.text) }, taken)).ok, false);
  assert.equal((await verifyProof({ accountId: kp.publicKey.toBase58(), signature: walletSign(kp, c.text + 'x') }, taken)).ok, false);
  assert.equal(await challenges.take(c.nonce, 'seal-abc123'), null, 'one-time use');
  assert.equal((await verifyProof({ accountId: 'not-an-address', signature: 'AA==' }, taken)).ok, false);
});

test('only real Solana addresses are valid account ids', () => {
  assert.equal(validAccountId(Keypair.generate().publicKey.toBase58()), true);
  for (const bad of ['alice.example', '', '0OIl0OIl0OIl0OIl0OIl0OIl0OIl0OIl', 'x'.repeat(50)]) assert.equal(validAccountId(bad), false, bad);
});
