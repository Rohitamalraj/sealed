import { $, api, el, toast, utcText, istText, countdown, bytesText, short, explorer, plainLog, describeSeal, chainConfig } from '/common.js';
import { decryptFile, combineKey, unwrapPart, fromB64url, sha256Hex, AuthFailure, readSeal } from '/assets/sealed.js';

const sealId = location.pathname.split('/').pop();
// Split seals carry their wrap key in this link's fragment. Browsers never send a fragment
// to the server, so the key stays on this device: the server holds only encrypted parts.
const wrapKey = (() => {
  const m = /[#&]k=([A-Za-z0-9_-]+)/.exec(location.hash);
  try { return m ? fromB64url(m[1]) : null; } catch { return null; }
})();
const EXPLORER = await explorer();
let seal, skew = 0, localCopy = null, opening = false, readyShown = false;
$('verifyLink').href = `/verify?id=${sealId}`;

async function load() {
  const r = await api(`/api/seals/${sealId}`);
  if (!r.ok) {
    $('title').textContent = 'We could not find this file. Check the link.';
    $('kind').textContent = 'Link not recognised';
    $('state').textContent = 'Unknown'; $('state').className = 'badge warn';
    $('count').textContent = '--:--:--';
    $('until').textContent = 'No locked file matches this link. Links are long and easy to cut short when copied, so ask the sender to send the whole one again.';
    $('openBtn').textContent = 'Nothing to open'; $('openBtn').disabled = true;
    $('log').replaceChildren(el('li', { class: 'muted', text: 'Nothing to show for this link.' }));
    seal = null; return;
  }
  seal = r.body; skew = seal.now - Date.now();
  if (seal.viewed) {
    $('title').textContent = seal.label; $('count').textContent = 'OPENED';
    $('result').className = 'result tampered';
    $('result').replaceChildren(el('h2', { text: 'Already opened' }), el('p', { text: 'This was a view-once message. It was opened once and its key was destroyed, so nobody can open it again.' }));
    $('openBtn').textContent = 'Already opened'; $('openBtn').disabled = true; $('state').textContent = 'Opened'; $('state').className = 'badge bad'; seal.cancelled = true; return;
  }
  if (seal.kind === 'message') {
    if (seal.viewOnce) $('statusLine').textContent = 'You can open this only once. Read it carefully: after that it is destroyed.';
  }
  if (seal.cancelled) {
    $('title').textContent = seal.label; $('count').textContent = 'CANCELLED';
    $('result').className = 'result tampered';
    $('result').replaceChildren(el('h2', { text: 'Cancelled by the owner' }), el('p', { text: 'This file can no longer be opened. Its key was destroyed. Ask the sender for the new link.' }));
    for (const id of ['openBtn', 'releaseBtn']) if ($(id)) $(id).disabled = true;
    $('openBtn').textContent = 'Cancelled'; $('state').textContent = 'Cancelled'; $('state').className = 'badge bad';
    return;
  }
  $('openBtn').textContent = seal.kind === 'message' ? 'Open message' : 'Open file'; $('openBtn').disabled = false;
  document.title = `${seal.label} · Sealed`;
  $('title').textContent = seal.label;
  $('kind').textContent = seal.kind === 'message' ? (seal.viewOnce ? 'Secret message · view once' : 'Secret message') : seal.unlockBy === 'merge' ? `Locked file · opens when ${seal.k} of ${seal.n} parts are merged` : seal.mode === 'split' ? `Locked file · ${seal.k} of ${seal.n} trusted people must agree` : 'Locked file · opens by itself on time';
  $('until').textContent = seal.unlockBy === 'merge'
    ? `No time limit. Opens when ${seal.k} of ${seal.n} parts are merged.`
    : `Opens on ${istText(seal.unlockAtMs)}`;
  if (seal.restricted) { $('accessBox').classList.remove('hidden'); $('viewerCount').textContent = seal.viewerCount; void refreshWallet(); }
  describeSeal(seal);
  renderProgress(); renderLog();
}

// ---------- allow-listed seals: prove the viewer's Solana wallet ----------
let walletMod;
const wallet = async () => (walletMod ||= await import('/assets/wallet.js'));
async function refreshWallet() {
  try { const who = await (await wallet()).connectedAccount(); $('walletState').textContent = who ? `Connected as ${who}` : 'Not connected'; return who; }
  catch { $('walletState').textContent = 'Wallet unavailable'; return null; }
}
$('connectBtn').onclick = async () => {
  try { const w = await wallet(); if (await w.connectedAccount()) await w.disconnect(); await w.connect(); await refreshWallet(); }
  catch (e) { toast('Wallet: ' + e.message, 6000); }
};
async function accountProof() {
  if (!seal.restricted) return null;
  if (!(await refreshWallet())) await $('connectBtn').onclick();
  if (!(await refreshWallet())) throw new Error('Please connect your Solana wallet first');
  const c = await api(`/api/seals/${sealId}/challenge`);
  $('statusLine').textContent = 'Please confirm in your Solana wallet…';
  const signed = await (await wallet()).proveAccount(c.body);
  return { ...signed, nonce: c.body.nonce };
}
function renderProgress() {
  if (seal.mode !== 'split') return $('progress').replaceChildren();
  // More holders may act than the threshold needs, so the count shown is capped at the threshold.
  const released = Math.min(seal.chain?.released || 0, seal.k);
  $('progress').replaceChildren(...Array.from({ length: seal.n }, (_, i) => el('span', { class: 'pip' + (i < released ? ' on' : '') })), el('small', { text: seal.unlockBy === 'merge' ? ` ${released} of ${seal.k} parts merged` : ` ${released} of ${seal.k} people have said yes` }));
}
async function renderLog() {
  const r = await api(`/api/seals/${sealId}/log`);
  $('log').replaceChildren(...(r.ok && r.body.log.length ? r.body.log.slice().reverse().map((e) => el('li', {}, el('time', { text: `${istText(Number(e.at_ms))}` }),
    el('p', {}, el('span', { class: 'accent', text: plainLog(e.kind) })))) : [el('li', { class: 'muted', text: 'Nothing recorded yet.' })]));
}
function tick() {
  if (!seal || seal.cancelled) return;
  const left = seal.unlockAtMs - (Date.now() + skew);
  if (seal.unlockBy === 'merge') {
    const got = Math.min(seal.chain?.released || 0, seal.k);
    $('count').textContent = `${got} / ${seal.k}`;
    $('until').textContent = `No time limit. Opens when ${seal.k} of ${seal.n} parts are merged.`;
  } else {
    $('count').textContent = left > 0 ? countdown(left) : '00:00:00';
    $('until').textContent = `${left > 0 ? 'Opens on' : 'Opening time was'} ${istText(seal.unlockAtMs)}`;
  }
  const locked = left > 0;
  $('state').textContent = locked ? 'Locked' : seal.mode === 'split' && (seal.chain?.released || 0) < seal.k ? (seal.unlockBy === 'merge' ? 'Waiting for parts' : 'Waiting for people') : 'Ready';
  $('state').className = 'badge ' + (locked ? 'warn' : 'ok');
  // Nothing is opened without someone pressing the button. Opening writes a transaction to
  // Solana and, for a view-once message, destroys the key, so it is never done by a timer.
  if (!locked && !readyShown && !(seal.mode === 'split' && (seal.chain?.released || 0) < seal.k)) {
    readyShown = true;
    $('openBtn').classList.add('ready');
    $('statusLine').textContent = seal.kind === 'message'
      ? 'The time has come. Press the button to open the message.'
      : 'The time has come. Press the button to open the file.';
  }
}
setInterval(tick, 250);
setInterval(async () => { if (!seal || document.hidden) return; const r = await api(`/api/seals/${sealId}`); if (r.ok) { seal = r.body; renderProgress(); } }, 6000);

function gps() {
  if (!$('shareGps').checked || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }), () => resolve(null), { timeout: 8000 }));
}
async function report(kind, detail) {
  await api(`/api/seals/${sealId}/alerts`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, detail, gps: await gps() }) });
}
function showResult(kind, ...children) { $('result').className = 'result ' + kind; $('result').replaceChildren(...children); }

async function openFile() {
  if (opening || !seal) return; opening = true; $('openBtn').disabled = true;
  try {
    $('statusLine').textContent = 'Checking…';
    const proof = await accountProof();
    // The fingerprint comes straight from Solana, never from the Sealed server's answer. It is read
    // before asking to open, so an unreadable chain cannot use up a view-once message.
    const { program, rpcUrls } = await chainConfig();
    const record = await readSeal(rpcUrls, program, sealId).catch(() => null);
    if (!record?.file_hash) throw new Error('Could not read the record on Solana, so nothing was opened. Please try again.');
    const r = await api(`/api/seals/${sealId}/open`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ gps: await gps(), proof }) });
    if (r.status === 410) {
      showResult('tampered', el('h2', { text: r.body.status === 'viewed' ? 'Already opened' : 'Cancelled by the owner' }), el('p', { text: r.body.error }));
      $('statusLine').textContent = ''; return renderLog();
    }
    if (r.status === 401 || r.status === 403) {
      showResult('tampered', el('h2', { text: r.status === 403 ? 'Not allowed' : 'Please confirm who you are' }), el('p', { text: r.body.message || r.body.error }));
      $('statusLine').textContent = ''; return renderLog();
    }
    const txLink = r.body.tx ? el('a', { href: `${EXPLORER}/tx/${r.body.tx}?cluster=devnet`, target: '_blank', rel: 'noopener' }, 'See the public record →') : null;
    if (r.status === 423) {
      showResult('locked', el('h2', { text: 'Still locked' }), el('p', { text: `It is too early. This file opens on ${istText(seal.unlockAtMs)}. Your attempt has been recorded and the owner has been told.` }), txLink);
      $('statusLine').textContent = ''; return renderLog();
    }
    if (r.status === 409) {
      showResult('waiting', el('h2', { text: 'Almost ready' }), el('p', { text: seal.unlockBy === 'merge' ? `${r.body.k} parts must be merged to open it. So far ${r.body.released} have been merged. Ask the other people to open their links and tap "Merge my part".` : `The time has come. Now ${r.body.k} trusted people must say yes. So far ${r.body.released} have. Please check again in a little while.` }));
      $('statusLine').textContent = ''; return renderLog();
    }
    if (!r.ok) throw new Error(r.body.error || 'Open failed');

    $('statusLine').textContent = 'Making sure nobody changed the file…';
    const bytes = localCopy || new Uint8Array((await api(`/api/seals/${sealId}/file`)).body);
    const chainHash = record.file_hash;
    const actual = await sha256Hex(bytes);
    if (!chainHash || actual !== chainHash) {
      await report('file_tampered', `Viewer computed ${actual.slice(0, 16)}…, chain has ${String(chainHash).slice(0, 16)}…`);
      showResult('tampered', el('h2', { text: 'FILE TAMPERED' }), el('p', { text: 'Someone changed this file after it was locked, so we did not open it. The owner has been told.' }),
        el('details', {}, el('summary', { text: 'Technical details' }), el('p', { class: 'mono', text: `Recorded fingerprint: ${chainHash}` }), el('p', { class: 'mono', text: `This copy: ${actual}` })));
      $('statusLine').textContent = ''; return renderLog();
    }
    $('statusLine').textContent = 'Opening…';
    let key;
    if (r.body.mode === 'single') key = fromB64url(r.body.key);
    else {
      if (!wrapKey) {
        // The countdown is pointless now: the time is not what is stopping this device.
        showResult('tampered', el('h2', { text: 'This link is not complete' }),
          el('p', { text: `The part of the link after "#" is missing, and it holds the key this device needs to put the ${seal.k} parts back together. Nothing is wrong with the file, and the time is not the problem — this copy of the link was cut short, which happens when it is pasted through chat apps or email.` }),
          el('p', { text: 'Ask the sender for the whole link again, in one piece.' }));
        $('count').textContent = 'LINK CUT SHORT';
        $('state').textContent = 'Incomplete link'; $('state').className = 'badge warn';
        $('until').textContent = '';
        seal.cancelled = true; // stops the countdown from ticking over a link that cannot work
        $('statusLine').textContent = ''; return;
      }
      // Each part is unwrapped here, in this browser. The server never had the wrap key.
      const parts = await Promise.all(r.body.wrappedParts.map((w) => unwrapPart(wrapKey, w.part, w.account)));
      key = await combineKey(parts);
    }
    let out;
    try { out = await decryptFile(bytes, key); }
    catch (e) {
      if (e instanceof AuthFailure) { await report('wrong_key', e.message); showResult('tampered', el('h2', { text: 'Wrong key' }), el('p', { text: 'The key did not fit, so nothing was opened. The owner has been told.' })); $('statusLine').textContent = ''; return; }
      throw e;
    }
    $('statusLine').textContent = '';
    if (out.meta.type === 'application/vnd.sealed.message+json') await renderMessage(out, r.body.viewOnce);
    else await renderFile(out, actual);
    renderLog();
  } catch (e) { $('statusLine').textContent = ''; toast(e.message, 6000); }
  finally { opening = false; $('openBtn').disabled = false; }
}
$('openBtn').onclick = () => openFile();

async function renderMessage({ bytes }, viewOnce) {
  const msg = JSON.parse(new TextDecoder().decode(bytes));
  const parts = [el('p', { class: 'eyebrow', text: 'Secret message' }), el('h2', { text: 'Your secret message' })];
  if (msg.text) parts.push(el('div', { class: 'message-bubble', text: msg.text }));
  if (msg.attachment) {
    const raw = Uint8Array.from(atob(msg.attachment.data.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - msg.attachment.data.length % 4) % 4)), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([raw], { type: msg.attachment.type }));
    if (msg.attachment.type.startsWith('image/')) parts.push(el('img', { src: url, alt: msg.attachment.name, class: 'message-photo' }));
    parts.push(el('div', { class: 'row' }, el('a', { class: 'btn', href: url, download: msg.attachment.name }, `Download ${msg.attachment.name}`)));
  }
  parts.push(el('p', { class: 'verified', text: '✓ Checked: this is exactly what was sent' }));
  if (viewOnce) parts.push(el('p', { class: 'warn-note', text: 'This was a view-once message. Its key has now been destroyed; this link will not open again.' }));
  showResult('open', ...parts);
}

async function renderFile({ bytes, meta }, hash) {
  const blob = new Blob([bytes], { type: meta.type || 'application/octet-stream' }), url = URL.createObjectURL(blob);
  const t = meta.type || '';
  const head = [el('p', { class: 'eyebrow', text: 'Opened' }), el('h2', { text: meta.name }),
    el('p', { class: 'verified', text: `✓ Checked: this is the same file that was locked (${bytesText(meta.size)})` })];
  const dl = el('a', { class: 'btn', href: url, download: meta.name }, 'Download');
  let view;
  if (t.startsWith('image/')) view = el('img', { src: url, alt: meta.name, class: 'media-view' });
  else if (t === 'application/pdf') view = el('iframe', { class: 'pdf-view', src: url, title: meta.name });
  else if (t.startsWith('video/')) view = el('video', { src: url, controls: true, class: 'media-view' });
  else if (t.startsWith('audio/')) view = el('audio', { src: url, controls: true });
  else if (t.startsWith('text/') || /\.(txt|md|csv|json)$/i.test(meta.name)) view = el('pre', { class: 'text-view', text: new TextDecoder().decode(bytes.subarray(0, 200_000)) });
  else view = el('p', { class: 'muted', text: 'We cannot show this type of file here. Tap Download to open it.' });
  showResult('open', ...head, view, el('div', { class: 'row' }, dl));
}

$('sealedDoc').onchange = async () => {
  const f = $('sealedDoc').files[0]; if (!f) return;
  try {
    const doc = JSON.parse(await f.text());
    if (!['sealed/1', 'sealed-paper/1'].includes(doc.format) || doc.sealId !== sealId) throw new Error('This .sealed file belongs to a different seal');
    localCopy = Uint8Array.from(atob(doc.encrypted), (c) => c.charCodeAt(0));
    $('docNote').textContent = `Using your copy: ${f.name}. It is still checked before opening.`;
  } catch (e) { toast(e.message); }
};
await load(); tick();
