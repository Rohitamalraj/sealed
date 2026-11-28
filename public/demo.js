// One-button 2-of-3 demo. It does exactly what the real pages do (encrypt, split, lock, release,
// open) with three sample holder keys made in this browser, so every step is a real devnet request.
import { $, api, config, el, istText, countdown } from '/common.js';
import { encryptFile, decryptFile, splitKey, combineKey, wrapPart, unwrapPart, randomBytes, toB64url, sha256Hex, newHolderKey, releasePart, readSeal, uploadToBlob, Connection, PublicKey } from '/assets/sealed.js';

const WAIT_MS = 60_000;
const NAMES = ['Director Asha', 'Director Bala', 'Director Chitra'];
const DOCUMENT = 'BOARD RESOLUTION (sample)\n\nThe board approves the quarterly results for announcement.\nThis text stayed locked until the unlock time and two of three directors approved.\n';
const run = { holders: [] };
let cfg, step = 0, busy = false;

const txLink = (tx) => (tx ? el('a', { href: `${cfg.explorer}/tx/${tx}?cluster=devnet`, target: '_blank', rel: 'noopener' }, 'See it on Solana →') : null);
function note(title, detail, tx) {
  if (step === 0 && $('steps').querySelector('.muted')) $('steps').replaceChildren();
  $('steps').append(el('li', {}, el('p', {}, el('span', { class: 'accent', text: title })), el('p', { class: 'muted' }, detail, tx ? ' ' : '', txLink(tx))));
}
const json = (body) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const fail = (r, fallback) => new Error(r.body?.error || r.body?.message || fallback);

async function lock() {
  cfg = await config();
  if (cfg.storageReady === false) throw new Error('The service is still being set up.');
  const { sealed, key, hash } = await encryptFile(new TextEncoder().encode(DOCUMENT), { name: 'board-resolution.txt', type: 'text/plain' });
  const parts = await splitKey(key, 3, 2);
  key.fill(0);
  run.wrapKey = randomBytes(32); // stays in this browser, as it would in the receiver's link
  run.holders = await Promise.all(parts.map(async (p, i) => {
    const holder = newHolderKey();
    const wrapped = await wrapPart(run.wrapKey, p.part, holder.account);
    return { ...holder, wrapped, label: NAMES[i], commitment: await sha256Hex(new TextEncoder().encode(wrapped)) };
  }));
  run.unlockAtMs = Math.ceil((Date.now() + WAIT_MS) / 1000) * 1000;
  const meta = { label: 'Demo: board resolution', unlockAtMs: run.unlockAtMs, mode: 'split', unlockBy: 'time', n: 3, k: 2, fileHash: hash, viewers: [], owner: {},
    holders: run.holders.map((h) => ({ account: h.account, own: false, commitment: h.commitment, label: h.label, contact: {} })) };
  const headers = { 'content-type': 'application/octet-stream', 'x-seal-meta': toB64url(new TextEncoder().encode(JSON.stringify(meta))) };
  try { const pass = localStorage.getItem('sealed:plan-pass'); if (pass) headers['x-plan-pass'] = pass; } catch { /* Free plan */ }
  let r;
  if (cfg.upload === 'blob') {
    const blobUrl = await uploadToBlob(sealed, toB64url(randomBytes(18)));
    r = await api('/api/seals', { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ blobUrl }) });
  } else r = await api('/api/seals', { method: 'POST', headers, body: sealed });
  if (!r.ok) throw fail(r, 'Could not lock the sample');
  run.sealId = r.body.sealId;
  try { // list it under "My files", like any other lock made in this browser
    const mine = JSON.parse(localStorage.getItem('sealed-paper:mine') || '[]');
    mine.unshift({ sealId: run.sealId, ownerToken: r.body.ownerToken, label: meta.label, unlockAtMs: run.unlockAtMs, mode: 'split', unlock: 'time', k: 2, n: 3,
      createTx: r.body.createTx, fileName: 'board-resolution.txt', size: sealed.length, createdAt: Date.now(), viewers: [], secret: toB64url(run.wrapKey) });
    localStorage.setItem('sealed-paper:mine', JSON.stringify(mine));
  } catch { /* the list is a convenience */ }
  note('Locked', 'The document was encrypted here, and its key split into 3 parts. Any 2 can release it after the time.', r.body.createTx);
}

/** The holder signs ReleasePart with their own key; a released part is then handed over, still encrypted. */
async function approve(i) {
  const h = run.holders[i];
  const { status, txHash } = await releasePart({ rpcUrls: cfg.rpcUrls, contract: cfg.contract, sealId: run.sealId, account: h.account, secretKey: h.secretKey, commitment: h.commitment });
  if (status === 'released' || status === 'already_released') {
    let posted;
    for (let t = 0; t < 6; t++) {
      posted = await api(`/api/seals/${run.sealId}/parts`, json({ account: h.account, part: h.wrapped, txHash }));
      if (posted.status !== 409) break;
      await new Promise((r) => setTimeout(r, 1500));
    }
    if (!posted.ok) throw fail(posted, 'Could not hand over the part');
  }
  return { status, txHash };
}
async function earlyApproval() {
  const { status, txHash } = await approve(0);
  if (status !== 'early') throw new Error(`Expected a refusal, but Solana answered "${status}".`);
  await api(`/api/seals/${run.sealId}/alerts`, json({ kind: 'early_release', account: run.holders[0].account, detail: `ReleasePart returned early in ${txHash}` }));
  note(`${NAMES[0]} said yes too early: refused`, 'The Solana program refused it and recorded the attempt.', txHash);
}
/** The program compares the unlock time with Solana's own clock, which can trail this device by a few seconds. */
async function waitForChainClock() {
  const connection = new Connection(cfg.rpcUrls[0], 'confirmed');
  for (let i = 0; i < 40; i++) {
    const info = await connection.getAccountInfo(new PublicKey('SysvarC1ock11111111111111111111111111111111'), 'confirmed').catch(() => undefined);
    if (info === undefined) return; // clock unreadable: carry on and let the program answer
    const seconds = new DataView(info.data.buffer, info.data.byteOffset).getBigInt64(32, true);
    if (Number(seconds) * 1000 >= run.unlockAtMs) return;
    $('status').textContent = 'Waiting a few seconds for the Solana clock…';
    await new Promise((r) => setTimeout(r, 1500));
  }
}
const requestOpen = () => api(`/api/seals/${run.sealId}/open`, json({}));
async function earlyOpen() {
  const r = await requestOpen();
  if (r.status !== 423) throw fail(r, 'Expected the file to stay locked');
  note('Opening too early: refused', 'The file stays locked, and this attempt is on the record too.', r.body.tx);
}
async function yes(i) {
  const { status, txHash } = await approve(i);
  if (status === 'early') throw new Error('The Solana clock is a few seconds behind. Press the button again.');
  if (status !== 'released' && status !== 'already_released') throw new Error(`Solana answered "${status}".`);
  note(`${NAMES[i]} approved`, `${i === 0 ? '1' : '2'} of 2 approvals.`, txHash);
}
async function notEnough() {
  const r = await requestOpen();
  if (r.status === 423) throw new Error('The Solana clock is a few seconds behind. Press the button again.');
  if (r.status !== 409) throw fail(r, 'Expected the file to wait for a second approval');
  note('One approval is not enough', 'Opening was refused: a second director must agree.', r.body.tx);
}
async function open() {
  const r = await requestOpen();
  if (!r.ok) throw fail(r, 'Not open yet. Press the button again.');
  const bytes = new Uint8Array((await api(`/api/seals/${run.sealId}/file`)).body);
  const record = await readSeal(cfg.rpcUrls, cfg.contract, run.sealId); // the fingerprint comes from Solana itself
  const chainHash = record?.file_hash;
  if (!chainHash || (await sha256Hex(bytes)) !== chainHash) throw new Error('The file does not match its fingerprint on Solana, so it was not opened.');
  const opened = await Promise.all(r.body.wrappedParts.map((w) => unwrapPart(run.wrapKey, w.part, w.account)));
  const out = await decryptFile(bytes, await combineKey(opened));
  note('Opened', 'Two approvals, after the unlock time. The file matches its fingerprint on Solana.', r.body.tx);
  $('result').className = 'result open';
  $('result').replaceChildren(el('h2', { text: 'The sample document is open' }), el('pre', { class: 'text-view', text: new TextDecoder().decode(out.bytes) }),
    el('div', { class: 'row' }, el('a', { class: 'btn', href: `/verify?id=${run.sealId}` }, 'Check the record on Solana'), el('a', { class: 'btn ghost', href: '/app#seal' }, 'Lock your own file')));
}

const STEPS = [
  { label: 'Lock the sample document', doing: 'Encrypting and locking on Solana… about 20 seconds', run: lock },
  { label: `${NAMES[0]}: say yes now (too early)`, doing: 'Asking Solana…', run: earlyApproval },
  { label: 'Try to open it now (too early)', doing: 'Asking Solana…', run: earlyOpen },
  { label: `${NAMES[0]}: say yes`, doing: 'Recording the approval…', run: () => yes(0), afterTime: true },
  { label: 'Try to open with one approval', doing: 'Asking Solana…', run: notEnough, afterTime: true },
  { label: `${NAMES[1]}: say yes`, doing: 'Recording the approval…', run: () => yes(1), afterTime: true },
  { label: 'Open the document', doing: 'Opening and checking the fingerprint…', run: open, afterTime: true },
];

function paint() {
  const next = STEPS[step], left = run.unlockAtMs ? run.unlockAtMs - Date.now() : null;
  if (left !== null) {
    $('count').textContent = left > 0 ? countdown(left) : '00:00:00';
    $('until').textContent = left > 0 ? `Unlock time: ${istText(run.unlockAtMs)}` : 'The unlock time has passed.';
  }
  if (!next) { $('next').textContent = 'Run the demo again'; $('next').disabled = false; return; }
  const waiting = next.afterTime && left > 0;
  $('next').disabled = busy || waiting;
  $('next').textContent = waiting ? `Wait for the unlock time (${countdown(left)})` : `Step ${step + 1} of ${STEPS.length}: ${next.label}`;
  if (step === 0 && !busy) $('next').textContent = STEPS[0].label;
}
$('next').onclick = async () => {
  if (!STEPS[step]) return location.reload();
  if (busy) return;
  busy = true; paint(); $('status').textContent = STEPS[step].doing;
  try {
    if (STEPS[step].afterTime) { await waitForChainClock(); $('status').textContent = STEPS[step].doing; }
    await STEPS[step].run(); step++; $('status').textContent = '';
  }
  catch (e) { $('status').textContent = e.message; }
  finally { busy = false; paint(); }
};
setInterval(paint, 250);
