import test from 'node:test';
import assert from 'node:assert/strict';
import { createPrivateKey, sign } from 'node:crypto';
import { Keypair, PublicKey } from '@solana/web3.js';
import { createChallenges, verifyProof, validAddress } from '../server/solanaAuth.js';
import { signInText } from '../lib/solana.js';
import { memoryKv } from '../server/kv.js';
const challenges = (opts = {}) => createChallenges({ kv: memoryKv(opts), ...opts });

const kp = Keypair.generate(), me = kp.publicKey.toBase58();
/** What a wallet's signMessage returns for the sign-in text. */
function proofFor(challenge, signer = kp, accountId = signer.publicKey.toBase58()) {
  const key = createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.from(signer.secretKey.slice(0, 32))]), format: 'der', type: 'pkcs8' });
  return { accountId, signature: sign(null, Buffer.from(signInText(challenge)), key).toString('base64'), nonce: challenge.nonce };
}

test('a wallet-signed challenge proves the address', async () => {
  const ch = await challenges().issue('seal-abc123', 'program');
  assert.match(ch.message, /seal-abc123/);
  assert.deepEqual(verifyProof(proofFor(ch), ch), { ok: true, accountId: me });
});

test('rejects a bad signature, another wallet, another challenge and a malformed proof', async () => {
  const ch = await challenges().issue('seal-abc123', 'program');
  const good = proofFor(ch);
  assert.equal(verifyProof({ ...good, signature: Buffer.alloc(64).toString('base64') }, ch).reason, 'Signature does not verify');
  assert.equal(verifyProof(good, { ...ch, message: 'Open something else' }).reason, 'Signature does not verify');
  assert.equal(verifyProof(good, { ...ch, nonce: 'different' }).reason, 'Signature does not verify');
  assert.equal(verifyProof(proofFor(ch, Keypair.generate(), me), ch).reason, 'Signature does not verify', 'someone else signing for my address');
  assert.equal(verifyProof({ ...good, accountId: 'not a wallet' }, ch).reason, 'Malformed proof');
  assert.equal(verifyProof({ ...good, signature: 'AAAA' }, ch).reason, 'Malformed signature');
  assert.equal(verifyProof(null, ch).reason, 'Malformed proof');
});

test('challenges are one-time, bound to the seal and expire', async () => {
  let t = 0; const c = challenges({ ttlMs: 1000, now: () => t });
  const a = await c.issue('seal-abc123', 'r');
  assert.equal(await c.take(a.nonce, 'seal-other1'), null, 'wrong seal');
  assert.equal(await c.take(a.nonce, 'seal-abc123'), null, 'consumed by the failed attempt');
  const b = await c.issue('seal-abc123', 'r'), taken = await c.take(b.nonce, 'seal-abc123');
  assert.equal(verifyProof(proofFor(b), taken).ok, true, 'the stored challenge verifies the wallet signature');
  assert.equal(await c.take(b.nonce, 'seal-abc123'), null, 'no replay');
  const d = await c.issue('seal-abc123', 'r'); t = 2000; assert.equal(await c.take(d.nonce, 'seal-abc123'), null, 'expired');
});

test('address validation accepts wallets and refuses program-derived addresses', () => {
  assert.ok(validAddress(me));
  const [derived] = PublicKey.findProgramAddressSync([Buffer.from('config')], Keypair.generate().publicKey);
  for (const bad of [derived.toBase58(), 'short', me.toLowerCase() + '0', 'kanth.testnet', '', 12]) assert.ok(!validAddress(bad), String(bad));
});
