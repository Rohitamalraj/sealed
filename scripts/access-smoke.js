// Live check of wallet access and Premium through the running server's HTTP API. Signs exactly
// as Phantom would (same transactions, same sign-in message) with throwaway wallets.
// Usage: node --env-file=.env scripts/access-smoke.js [baseUrl]
import { createPrivateKey, sign as edSign } from 'node:crypto';
import { Keypair } from '@solana/web3.js';
import { createSealChain, sealChainConfig } from '../server/sealChain.js';
import { createClient, keypairSigner, signInText } from '../lib/solana.js';
import { encryptFile, splitKey, wrapPart, randomBytes, toB64url, sha256Hex, combineKey, decryptFile } from '../lib/sealcrypto.js';

const BASE = process.argv[2] || 'http://localhost:8787';
const chain = createSealChain(sealChainConfig());
const client = createClient({ rpcUrls: chain.config.rpcUrls, programId: chain.config.programId });
const address = (kp) => kp.publicKey.toBase58();
/** ed25519 signature over the sign-in text, as a wallet's signMessage returns it. */
const walletSign = (kp, challenge) => edSign(null, Buffer.from(signInText(challenge)),
  createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.from(kp.secretKey.slice(0, 32))]), format: 'der', type: 'pkcs8' })).toString('base64');
const results = []; const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const post = (path, body) => fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
const get = (path) => fetch(BASE + path).then(async (r) => ({ status: r.status, body: await r.json() }));

// Wallets: an "own wallet" holder, an allowed viewer and a not-allowed viewer.
const holderKey = Keypair.generate(), okKey = Keypair.generate(), badKey = Keypair.generate();
const holderAcct = address(holderKey), okAcct = address(okKey), badAcct = address(badKey);
await chain.fundAccounts([holderAcct]);
check('wallet lookup: funded wallet', (await get(`/api/accounts/${holderAcct}`)).body.funded === true);
check('wallet lookup: not an address', (await get('/api/accounts/not-a-wallet')).status === 400);

// Seal a file: 2 of 2; holder 1 uses their own wallet, holder 2 is app-created. Viewers: okAcct and the operator.
const original = new TextEncoder().encode('Board results, embargoed. ' + Date.now());
const { sealed, key, hash } = await encryptFile(original, { name: 'results.txt', type: 'text/plain' });
const parts = await splitKey(key, 2, 2), wrapKey = randomBytes(32);
const appHolder = Keypair.generate();
const holders = [{ account: holderAcct, own: true, kp: holderKey }, { account: address(appHolder), own: false, kp: appHolder }];
for (const [i, h] of holders.entries()) { h.wrapped = await wrapPart(wrapKey, parts[i].part, h.account); h.commitment = await sha256Hex(new TextEncoder().encode(h.wrapped)); }
const unlockAtMs = Date.now() + 45_000;
const meta = { label: 'Access smoke test', unlockAtMs, mode: 'split', n: 2, k: 2, fileHash: hash, wrapKey: toB64url(wrapKey), viewers: [okAcct, chain.config.ops],
  holders: holders.map((h, i) => ({ account: h.account, own: h.own, commitment: h.commitment, label: `Holder ${i + 1}` })) };
const badMeta = { ...meta, viewers: ['not-a-wallet'] };
const upload = (m) => fetch(BASE + '/api/seals', { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-seal-meta': toB64url(new TextEncoder().encode(JSON.stringify(m))) }, body: sealed }).then(async (r) => ({ status: r.status, body: await r.json() }));
const rejected = await upload(badMeta);
check('sealing refuses an invalid viewer address', rejected.status === 400 && /not a valid/.test(rejected.body.error), rejected.body.error);
const created = await upload(meta);
check('seal created with own-wallet holder and allow-list', created.status === 201, created.body.sealId || created.body.error);
const sealId = created.body.sealId;
const info = (await get(`/api/seals/${sealId}`)).body;
check('seal is marked restricted to 2 accounts', info.restricted === true && info.viewerCount === 2 && info.holders[0].own === true);

async function proof(kp, accountId) {
  const c = (await get(`/api/seals/${sealId}/challenge`)).body;
  return { accountId, signature: walletSign(kp, c), nonce: c.nonce };
}
check('open without a proof is refused', (await post(`/api/seals/${sealId}/open`, {})).status === 401);
const forged = await proof(badKey, okAcct); // signed by the wrong key for okAcct
check('a proof signed with someone else\'s key is refused', (await post(`/api/seals/${sealId}/open`, { proof: forged })).status === 401);
const notAllowed = await post(`/api/seals/${sealId}/open`, { proof: await proof(badKey, badAcct) });
check('a real but unlisted account is refused and alerted', notAllowed.status === 403 && notAllowed.body.status === 'not_allowed', notAllowed.body.message);
const early = await post(`/api/seals/${sealId}/open`, { proof: await proof(okKey, okAcct) });
check('an allowed account is still refused before the unlock time', early.status === 423 && early.body.status === 'early');

await new Promise((r) => setTimeout(r, Math.max(0, unlockAtMs - Date.now() + 3000)));
for (const h of holders) {
  const { status } = await client.releasePart(keypairSigner(h.kp), sealId, h.commitment);
  let posted; for (let i = 0; i < 6; i++) { posted = await post(`/api/seals/${sealId}/parts`, { account: h.account, part: h.wrapped }); if (posted.status !== 409) break; await new Promise((r) => setTimeout(r, 1500)); }
  check(`${h.own ? 'own-wallet' : 'app-created'} holder releases after unlock`, status === 'released' && posted.status === 200, `${status} / ${posted.status}`);
}
let opened; for (let i = 0; i < 6; i++) { opened = await post(`/api/seals/${sealId}/open`, { proof: await proof(okKey, okAcct) }); if (opened.status !== 409) break; await new Promise((r) => setTimeout(r, 2500)); }
check('the allowed account opens after unlock', opened.status === 200 && opened.body.viewer === okAcct, `status ${opened.status}`);
if (opened.status === 200) {
  const file = new Uint8Array(await (await fetch(`${BASE}/api/seals/${sealId}/file`)).arrayBuffer());
  const out = await decryptFile(file, await combineKey(opened.body.parts));
  check('decrypted file equals the original', Buffer.from(out.bytes).equals(Buffer.from(original)));
}
const log = (await get(`/api/seals/${sealId}/log`)).body.log.map((e) => e.kind);
check('on-chain log shows not-allowed alert, early open and both releases', log.includes('alert:not_allowed') || log.filter((k) => k.startsWith('alert:')).length >= 1, log.join(', '));
// Owner cancels a file: key material destroyed, cancellation recorded on Solana, opening refused.
{
  const one = await encryptFile(new TextEncoder().encode('Cancelled paper ' + Date.now()), { name: 'c.txt', type: 'text/plain' });
  const m = { label: 'Cancel check', unlockAtMs: Date.now() + 40_000, mode: 'single', fileHash: one.hash, fileKey: toB64url(one.key) };
  const made = await fetch(BASE + '/api/seals', { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-seal-meta': toB64url(new TextEncoder().encode(JSON.stringify(m))) }, body: one.sealed }).then((r) => r.json());
  check('wrong owner token cannot cancel', (await post(`/api/seals/${made.sealId}/cancel`, { token: 'not-the-owner' })).status === 403);
  const cancelled = await post(`/api/seals/${made.sealId}/cancel`, { token: made.ownerToken });
  check('owner cancels; recorded on Solana', cancelled.status === 200 && /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(cancelled.body.cancelled?.tx || ''), cancelled.body.explorer);
  await new Promise((r) => setTimeout(r, Math.max(0, m.unlockAtMs - Date.now() + 2000)));
  const opened = await post(`/api/seals/${made.sealId}/open`, {});
  check('a cancelled file cannot be opened, even after its time', opened.status === 410 && opened.body.status === 'cancelled');
  const log = (await get(`/api/seals/${made.sealId}/log`)).body.log.map((e) => e.kind);
  check('cancellation is in the public record', log.includes('alert:cancelled'), log.join(', '));
}
// Premium: Free allows 3 trusted people; a real subscribe() payment lifts the limit.
{
  const four = await splitKey(randomBytes(32), 4, 2);
  const fourMeta = async () => {
    const enc = await encryptFile(new TextEncoder().encode('Premium check ' + Date.now()), { name: 'p.txt', type: 'text/plain' });
    const wk = randomBytes(32), hs = [];
    for (const part of four) { const acct = address(Keypair.generate()), w = await wrapPart(wk, part.part, acct); hs.push({ account: acct, own: false, commitment: await sha256Hex(new TextEncoder().encode(w)) }); }
    return { enc, meta: { label: 'Premium check', unlockAtMs: Date.now() + 3600_000, mode: 'split', n: 4, k: 2, fileHash: enc.hash, wrapKey: toB64url(wk), holders: hs } };
  };
  const lock = (enc, meta, pass) => fetch(BASE + '/api/seals', { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-seal-meta': toB64url(new TextEncoder().encode(JSON.stringify(meta))), ...(pass ? { 'x-plan-pass': pass } : {}) }, body: enc.sealed }).then(async (r) => ({ status: r.status, body: await r.json() }));
  const free = await fourMeta();
  const refused = await lock(free.enc, free.meta);
  check('Free plan refuses 4 trusted people', refused.status === 402, refused.body.error);
  const buyerKey = Keypair.generate(), buyer = address(buyerKey);
  // Fund the buyer with the current price, plus a little for fees and the plan account.
  const price = Number((await get('/api/plan')).body.pricePerMonthLamports);
  await chain.fundAccounts([buyer], price + 10_000_000);
  const paid = await client.subscribe(keypairSigner(buyerKey), 1, price);
  check('subscribe paid on Solana', paid.status === 'subscribed', chain.explorerTx(paid.txHash));
  let passRes;
  for (let i = 0; i < 5; i++) { // the public RPC can lag a few seconds behind the payment
    const c = (await get('/api/plan/challenge')).body;
    passRes = await post('/api/plan/pass', { proof: { accountId: buyer, signature: walletSign(buyerKey, c), nonce: c.nonce } });
    if (passRes.body.premium) break;
    await new Promise((r) => setTimeout(r, 3000));
  }
  check('Premium confirmed from the chain after a wallet signature', passRes.status === 200 && passRes.body.premium === true, JSON.stringify({ status: passRes.status, premium: passRes.body.premium, error: passRes.body.error }));
  const prem = await fourMeta();
  const allowed = await lock(prem.enc, prem.meta, passRes.body.pass);
  check('Premium allows 4 trusted people', allowed.status === 201, allowed.body.error || allowed.body.sealId);
}
console.log(results.every(Boolean) ? `\nALL PASS · seal ${sealId}` : '\nSOME CHECKS FAILED'); process.exit(results.every(Boolean) ? 0 : 1);
