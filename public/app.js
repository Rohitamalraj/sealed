import { $, api, config, el, toast, utcText, istText, localText, countdown, bytesText, short, shareButtons, whatsappUrl, mailtoUrl, copy, plainLog, plainAlert } from '/common.js';
import { encryptFile, splitKey, wrapPart, randomBytes, toB64url, newHolderKey, qrSvg, MAX_FILE_BYTES } from '/assets/sealed.js';
import { SECTORS, PLAYBOOKS, bySector, formValues } from '/lib/playbooks.js';

// ---------- navigation ----------
const VIEWS = { overview: 'HOME', write: 'WRITE A DOCUMENT', seal: 'LOCK A FILE', seals: 'MY LOCKED FILES', exam: 'TRACE A LEAK', message: 'LIVE CHAT', plans: 'PLANS' };
const EXPLORER = (await config()).explorer;
function showView(view, focus = false) {
  if (!VIEWS[view]) view = 'overview';
  for (const name of Object.keys(VIEWS)) $('view-' + name).classList.toggle('hidden', name !== view);
  for (const b of document.querySelectorAll('[data-view]')) b.toggleAttribute('aria-current', b.dataset.view === view), b.dataset.view === view && b.setAttribute('aria-current', 'page');
  $('crumb').textContent = VIEWS[view];
  if (view === 'seals') renderSeals();
  if (focus) { scrollTo(0, 0); $('view-' + view).querySelector('h1')?.focus({ preventScroll: true }); }
}
for (const b of document.querySelectorAll('[data-view]')) b.onclick = () => { location.hash = b.dataset.view; };
addEventListener('hashchange', () => showView(location.hash.slice(1), true));

// ---------- local seal list (owner tokens never leave this browser) ----------
const KEY = 'sealed-paper:mine';
const mine = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
const saveMine = (list) => { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { toast('Browser storage is blocked; keep the share link safe.'); } };

// ---------- live chain status ----------
let cfg;
async function chainTick() {
  try {
    cfg ||= await config();
    $('sideContract').textContent = cfg.contract || 'not configured'; $('sideOps').textContent = cfg.operator || '—';
    const r = await api('/api/chain');
    if (!r.ok) throw new Error(r.body.error);
    $('sideSeals').textContent = r.body.config.seal_count; $('lastSync').textContent = utcText(Date.parse(r.body.at));
    $('chainState').textContent = 'SOLANA DEVNET: CONNECTED'; $('chainDot').className = 'dot ok';
    $('net').textContent = 'Online'; $('net').className = 'badge ok';
  } catch { $('chainState').textContent = 'SOLANA DEVNET: SLOW'; $('chainDot').className = 'dot warn'; $('net').textContent = 'Slow connection'; $('net').className = 'badge warn'; }
}
chainTick(); setInterval(() => !document.hidden && chainTick(), 10000);

// ---------- Solana address lookup ----------
const ACCOUNT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const validAccount = (id) => ACCOUNT_RE.test(id);
const lookups = new Map();
function lookup(id) {
  if (!lookups.has(id)) lookups.set(id, api(`/api/accounts/${encodeURIComponent(id)}`).then((r) => (r.ok ? r.body : { accountId: id, error: r.body.error })).catch(() => ({ accountId: id, error: 'lookup failed' })));
  return lookups.get(id);
}
function describe(info) {
  if (info.error) return { ok: false, text: `${info.accountId}: ${info.error}` };
  if (!info.exists) return { ok: true, empty: true, text: `✓ Valid address (no devnet SOL yet)` };
  return { ok: true, text: `✓ Found on devnet (${info.balanceSol} SOL)` };
}
function debounce(fn, ms = 400) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
async function showLookup(target, id) {
  if (!id) { target.textContent = ''; target.className = 'resolve'; return; }
  if (!validAccount(id)) { target.textContent = `✕ "${id}" does not look like a Solana address`; target.className = 'resolve bad'; return; }
  target.textContent = `Checking ${id}…`; target.className = 'resolve';
  const d = describe(await lookup(id)); target.textContent = d.text; target.className = 'resolve ' + (d.ok ? 'ok' : 'bad');
}
const viewerList = () => [...new Set($('viewers').value.split(/[\s,;]+/).map((v) => v.trim()).filter(Boolean))];
$('viewers').oninput = debounce(async () => {
  const ids = viewerList();
  $('viewerCheck').replaceChildren(...ids.map((id) => { const p = el('p', { class: 'resolve' }); void showLookup(p, id); return p; }));
});

// ---------- seal form ----------
let mode = 'single', unlock = 'time';
// One person + merge = 2 parts: the sender keeps one, the receiver gets the other.
const pairMerge = () => mode === 'single' && unlock === 'merge';
const realMode = () => (pairMerge() ? 'split' : mode);
const pad = (n) => String(n).padStart(2, '0');
function setUnlockIn(minutes) {
  const d = new Date(Date.now() + minutes * 60000); d.setMilliseconds(0);
  $('tz').value = 'local';
  $('unlockAt').value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  previewUnlock();
}
/** Interpret the datetime-local value in the chosen zone. */
function unlockMs() {
  const v = $('unlockAt').value; if (!v) return NaN;
  const [date, time] = v.split('T'); const [y, mo, d] = date.split('-').map(Number); const [h, mi, s = 0] = time.split(':').map(Number);
  if ($('tz').value === 'local') return new Date(y, mo - 1, d, h, mi, s).getTime();
  const offset = $('tz').value === 'Asia/Kolkata' ? 330 : 0;
  return Date.UTC(y, mo - 1, d, h, mi, s) - offset * 60000;
}
function previewUnlock() {
  const ms = unlockMs();
  $('unlockPreview').textContent = Number.isFinite(ms) ? `It will open on ${istText(ms)} (in ${countdown(ms - Date.now())}).` : '';
}
for (const b of document.querySelectorAll('.quick')) b.onclick = () => setUnlockIn(Number(b.dataset.min));
$('unlockAt').oninput = previewUnlock; $('tz').onchange = previewUnlock;
setUnlockIn(10);

function renderHolders() {
  const n = pairMerge() ? 2 : Math.min(Math.max(Number($('n').value) || 2, 2), 20);
  const k = pairMerge() ? 2 : Math.min(Math.max(Number($('k').value) || 1, 1), n);
  $('kHint').textContent = pairMerge() ? 'You keep part 1 and they get part 2. It opens only when both parts are merged.'
    : unlock === 'merge' ? `The key is split into ${n} parts, one per person. It opens as soon as ${k} of them merge their parts. Fewer than ${k} can never open it.`
    : `${n} trusted people get one key piece each. After the time, ${k} of them must say yes to open it. Fewer than ${k} can never open it.`;
  const rows = [...$('holders').children];
  while (rows.length < n) {
    const i = rows.length;
    const row = el('fieldset', { class: 'holder-row' }, el('legend', { text: `Person ${i + 1}` }),
      el('input', { 'aria-label': `Holder ${i + 1} name`, placeholder: 'Their name', class: 'h-label', maxlength: 80, value: '' }),
      el('input', { 'aria-label': `Holder ${i + 1} email`, placeholder: 'Their email (optional)', type: 'email', class: 'h-email' }),
      el('input', { 'aria-label': `Holder ${i + 1} phone`, placeholder: 'Their WhatsApp (optional)', type: 'tel', class: 'h-phone' }),
      el('input', { 'aria-label': `Holder ${i + 1} own Solana wallet`, placeholder: 'Their Solana wallet address, if they have one', class: 'h-wallet', autocomplete: 'off', spellcheck: 'false' }),
      el('p', { class: 'resolve', text: 'No wallet needed. We make a key for them inside their link.' }));
    const walletInput = row.querySelector('.h-wallet'), note = row.querySelector('.resolve');
    walletInput.oninput = debounce(() => {
      const id = walletInput.value.trim();
      if (!id) { note.className = 'resolve'; note.textContent = 'No wallet needed. We make a key for them inside their link.'; return; }
      void showLookup(note, id);
    });
    $('holders').append(row); rows.push(row);
  }
  rows.forEach((r, i) => r.classList.toggle('hidden', i >= n));
  if (pairMerge()) { const [r1, r2] = rows; r1.querySelector('legend').textContent = 'Part 1: you'; if (!r1.querySelector('.h-label').value) r1.querySelector('.h-label').value = 'Me'; r2.querySelector('legend').textContent = 'Part 2: the person you send it to'; }
  else rows.forEach((r, i) => { r.querySelector('legend').textContent = `Person ${i + 1}`; });
  $('mergeNote').textContent = unlock !== 'merge' ? '' : pairMerge() ? 'Opens only when you and the other person both merge your parts. No time limit.' : `Opens as soon as ${k} of the ${n} people merge their parts. No time limit.`;
}
for (const b of document.querySelectorAll('.preset')) b.onclick = () => { $('n').value = b.dataset.n; $('k').value = b.dataset.k; renderHolders(); };
$('n').oninput = $('k').oninput = renderHolders; renderHolders();
function syncFlow() {
  $('splitBox').classList.toggle('hidden', realMode() !== 'split');
  $('splitBox').classList.toggle('pair', pairMerge());
  $('timeBox').classList.toggle('hidden', unlock === 'merge');
  $('mergeNote').classList.toggle('hidden', unlock !== 'merge');
  renderHolders();
}
for (const r of document.querySelectorAll('input[name=mode]')) r.onchange = () => { mode = r.value; syncFlow(); };
for (const r of document.querySelectorAll('input[name=unlock]')) r.onchange = () => { unlock = r.value; syncFlow(); };
$('file').onchange = () => {
  const f = $('file').files[0];
  $('fileInfo').textContent = f ? `${f.name} · ${f.type || 'unknown type'} · ${bytesText(f.size)}${f.size > MAX_FILE_BYTES ? ' · too large (100 MB max)' : ''}` : 'Nothing chosen.';
  if (f && !$('label').value) $('label').value = f.name.replace(/\.[^.]+$/, '').slice(0, 120);
};

// ---------- start from a real situation ----------
// A blank form makes everyone reach for the one example in their head (usually an exam), so the
// picker below offers the working scenarios that company staff, officials, solicitors, HR and
// teachers actually have, and fills the whole form for whichever one is picked.
let pbSector = SECTORS[0].id, pbSelected = null;
function applyPlaybook(p) {
  pbSelected = p;
  const v = formValues(p);
  $('label').value = v.label;
  document.querySelector(`input[name=mode][value="${v.mode}"]`).checked = true; mode = v.mode;
  document.querySelector(`input[name=unlock][value="${v.unlock}"]`).checked = true; unlock = v.unlock;
  if (v.mode === 'split') { $('n').value = v.n; $('k').value = v.k; }
  syncFlow();
  if (v.mode === 'split' && v.holders.length) {
    const rows = [...$('holders').children];
    v.holders.forEach((name, i) => { if (rows[i]) rows[i].querySelector('.h-label').value = name; });
  }
  if (v.unlock === 'time' && v.leadMinutes) setUnlockIn(v.leadMinutes);
  renderPlaybookDetail(p);
  $('sealTitle').scrollIntoView({ behavior: 'smooth', block: 'start' });
  $('fileInfo').scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function renderPlaybookDetail(p) {
  const box = $('pbDetail');
  if (!p) { box.classList.add('hidden'); box.replaceChildren(); return; }
  box.classList.remove('hidden');
  const setup = p.mode === 'split'
    ? (p.unlock === 'merge' ? `Key split ${p.k} of ${p.n} · opens when enough parts are merged` : `Key split ${p.k} of ${p.n} · opens after the time, once enough agree`)
    : 'One recipient · opens on time';
  box.replaceChildren(
    el('p', { class: 'pb-role', text: p.role }),
    el('h3', { text: p.title }),
    el('p', { class: 'pb-setup mono', text: setup }),
    el('p', { class: 'pb-why', text: p.why }),
    el('p', { class: 'field-note', text: 'Filled in below. Change anything you like before you lock it.' }),
  );
}
function renderPlaybookGrid() {
  $('pbGrid').replaceChildren(...bySector(pbSector).map((p) => {
    const btn = el('button', { type: 'button', class: 'pb-card' + (pbSelected?.id === p.id ? ' on' : '') },
      el('span', { class: 'pb-card-role', text: p.role }),
      el('span', { class: 'pb-card-title', text: p.title }));
    btn.onclick = () => { applyPlaybook(p); renderPlaybookGrid(); };
    return btn;
  }));
}
$('pbSectors').replaceChildren(...SECTORS.map((s) => {
  const btn = el('button', { type: 'button', class: 'pb-sector' + (s.id === pbSector ? ' on' : ''), role: 'tab', 'aria-selected': String(s.id === pbSector) });
  btn.textContent = s.name;
  btn.onclick = () => {
    pbSector = s.id;
    for (const b of $('pbSectors').children) { b.classList.toggle('on', b.textContent === s.name); b.setAttribute('aria-selected', String(b.textContent === s.name)); }
    renderPlaybookGrid();
  };
  return btn;
}));
renderPlaybookGrid();
config().then((c) => { if (c.createTokenRequired) { $('createToken').classList.remove('hidden'); $('createTokenLabel').classList.remove('hidden'); } });

$('sealForm').onsubmit = async (e) => {
  e.preventDefault();
  const btn = $('sealBtn'), status = (t) => { $('sealStatus').textContent = t; };
  btn.disabled = true;
  try {
    const f = $('file').files[0];
    if (!f) throw new Error('Please choose a file first (step 1)');
    cfg ||= await config();
    if (cfg.storageReady === false) throw new Error('The service is still being set up. Please come back later.');
    const limitMb = cfg.maxFileMb || 100;
    if (f.size > Math.min(MAX_FILE_BYTES, limitMb * 1048576)) throw new Error(`File is too large: ${(f.size / 1048576).toFixed(1)} MB. The limit is ${limitMb} MB.`);
    // Merge-only: the earliest time the program accepts, so in practice only the merged parts matter.
    const unlockAtMs = unlock === 'merge' ? Math.ceil((Date.now() + 45_000) / 1000) * 1000 : unlockMs();
    if (!Number.isFinite(unlockAtMs) || unlockAtMs < Date.now() + 30_000) throw new Error('Please pick a time at least 1 minute from now (step 3)');
    const mode = realMode();
    const label = $('label').value.trim() || f.name;
    status('Scrambling your file on this device…');
    const { sealed, key, hash } = await encryptFile(new Uint8Array(await f.arrayBuffer()), { name: f.name, type: f.type });
    const viewers = viewerList();
    for (const id of viewers) { const d = describe(await lookup(id)); if (!d.ok) throw new Error(`Who can open it: ${d.text.replace(/^✕ /, '')}`); }
    const meta = { label, unlockAtMs, mode, unlockBy: unlock, fileHash: hash, viewers, owner: { email: $('ownerEmail').value, phone: $('ownerPhone').value } };
    let holderSecrets = [], shareSecret = null;
    if (mode === 'single') meta.fileKey = toB64url(key);
    else {
      const n = pairMerge() ? 2 : Number($('n').value), k = pairMerge() ? 2 : Number($('k').value);
      if (!(n >= 2 && n <= 20 && k >= 1 && k <= n)) throw new Error('Choose between 2 and 20 people, and how many must agree');
      status(`Making ${n} key pieces…`);
      const parts = await splitKey(key, n, k), wrapKey = randomBytes(32);
      const rows = [...$('holders').children].slice(0, n);
      const own = rows.map((r) => r.querySelector('.h-wallet').value.trim());
      for (const id of own.filter(Boolean)) { const d = describe(await lookup(id)); if (!d.ok || d.empty) throw new Error(`Trusted person ${id}: ${d.ok ? 'this wallet needs a little devnet SOL to sign its release' : d.text.replace(/^✕ /, '')}`); }
      if (new Set(own.filter(Boolean)).size !== own.filter(Boolean).length) throw new Error('Each trusted person needs a different Solana wallet');
      holderSecrets = await Promise.all(parts.map(async (p, i) => {
        // Own account: the holder signs with their wallet. Otherwise the app creates a devnet key for them.
        const hk = own[i] ? { account: own[i], secretKey: null, own: true } : { ...newHolderKey(), own: false };
        const wrapped = await wrapPart(wrapKey, p.part, hk.account);
        const r = rows[i];
        return { ...hk, wrapped, label: r.querySelector('.h-label').value.trim() || `Holder ${i + 1}`, email: r.querySelector('.h-email').value.trim(), phone: r.querySelector('.h-phone').value.trim() };
      }));
      const { sha256Hex } = await import('/assets/sealed.js');
      // End-to-end: the wrap key is NEVER sent to the server. It travels only in the
      // receiver link's fragment, which browsers do not send in HTTP requests.
      meta.n = n; meta.k = k; shareSecret = toB64url(wrapKey);
      meta.holders = await Promise.all(holderSecrets.map(async (h) => ({ account: h.account, own: h.own, commitment: await sha256Hex(new TextEncoder().encode(h.wrapped)), label: h.label, contact: { email: h.email, phone: h.phone } })));
    }
    key.fill(0);
    status('Locking your file… (takes about 10 seconds)');
    const headers = { 'content-type': 'application/octet-stream', 'x-seal-meta': toB64url(new TextEncoder().encode(JSON.stringify(meta))) };
    try { const pass = localStorage.getItem('sealed:plan-pass'); if (pass) headers['x-plan-pass'] = pass; } catch { /* Free plan */ }
    if ($('createToken').value) headers['x-create-token'] = $('createToken').value;
    let r;
    if (cfg?.upload === 'blob') {
      // Vercel: the ciphertext goes straight to Blob storage; the server only gets its address.
      const { uploadToBlob } = await import('/assets/sealed.js');
      const name = toB64url(randomBytes(18));
      const blobUrl = await uploadToBlob(sealed, name, (pct) => status(`Uploading… ${Math.round(pct)}%`));
      status('Locking your file… (takes about 10 seconds)');
      r = await api('/api/seals', { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ blobUrl }) });
    } else r = await api('/api/seals', { method: 'POST', headers, body: sealed });
    if (!r.ok) throw new Error(r.body.error || 'Sealing failed');
    const seal = { sealId: r.body.sealId, ownerToken: r.body.ownerToken, label, unlockAtMs, mode, unlock, k: meta.k || 0, n: meta.n || 0, createTx: r.body.createTx, fileName: f.name, size: f.size, createdAt: Date.now(), viewers, secret: shareSecret };
    saveMine([seal, ...mine()]);
    if (replacing) { const old = replacing; replacing = null; if (await cancelSeal(old, { quiet: true, replacedBy: seal.sealId })) toast(`New version locked. The old "${old.label}" is cancelled; send the new link.`, 7000); }
    showSealed(seal, holderSecrets);
    status(''); renderOverview();
  } catch (err) { status(''); toast('Could not lock the file: ' + err.message, 7000); }
  finally { btn.disabled = false; }
};

function holderLink(seal, h) {
  const secret = toB64url(new TextEncoder().encode(JSON.stringify(h.own ? { a: h.account, w: h.wrapped, l: h.label, o: 1 } : { a: h.account, s: h.secretKey, w: h.wrapped, l: h.label })));
  return `${location.origin}/h/${seal.sealId}#${secret}`;
}
function showSealed(seal, holders) {
  $('sealForm').classList.add('hidden'); $('sealed').classList.remove('hidden');
  $('sealedTitle').textContent = seal.label;
  $('sealedSummary').replaceChildren(el('b', { text: seal.unlock === 'merge' ? `Opens only when ${seal.k} of ${seal.n} parts are merged. ` : `Opens at ${istText(seal.unlockAtMs)}. ` }),
    seal.unlock === 'merge' ? 'There is no time limit. ' : seal.mode === 'split' ? `After that, ${seal.k} of your ${seal.n} trusted people must say yes. ` : 'It opens by itself at that time. ',
    seal.viewers?.length ? `Only ${seal.viewers.join(', ')} can open it. ` : 'Anyone you send the link to can open it then. ',
    el('a', { href: `${EXPLORER}/tx/${seal.createTx}?cluster=devnet`, target: '_blank', rel: 'noopener' }, 'See the public record →'));
  $('shareBox').replaceChildren(shareButtons(seal, { qr: qrSvg }));
  $('holderLinks').classList.toggle('hidden', !holders.length);
  $('holderList').replaceChildren(...holders.map((h) => {
    const link = holderLink(seal, h);
    const msg = `You are one of the trusted people for "${seal.label}". After ${istText(seal.unlockAtMs)}, open this link and tap "Say yes". Keep it private: ${link}`;
    return el('li', {}, el('b', { text: h.label }), el('p', { class: 'muted', text: h.own ? `Will confirm with their Solana wallet (${h.account})` : 'Just needs this link' }), el('code', { class: 'link-preview', text: link.slice(0, 64) + '…' }),
      el('div', { class: 'share-row' }, el('button', { type: 'button', class: 'secondary', onclick: () => copy(link, 'Link') }, 'Copy link'),
        el('a', { class: 'btn ghost', target: '_blank', rel: 'noopener', href: whatsappUrl(msg, h.phone) }, 'WhatsApp'),
        el('a', { class: 'btn ghost', href: mailtoUrl(h.email, `Your key piece for: ${seal.label}`, msg) }, 'Email'),
        el('a', { class: 'btn ghost', href: link, target: '_blank', rel: 'noopener' }, 'Open link')));
  }));
  $('sealed').append(el('div', { class: 'row' }, el('button', { type: 'button', onclick: () => { $('sealed').classList.add('hidden'); $('sealForm').classList.remove('hidden'); $('sealForm').reset(); renderHolders(); setUnlockIn(10); $('sealed').querySelector('.row:last-child')?.remove(); } }, 'Lock another file'),
    el('button', { type: 'button', class: 'secondary', onclick: () => { location.hash = 'seals'; } }, 'See my locked files')));
}

// ---------- my seals ----------
async function renderSeals() {
  const list = mine();
  if (!list.length) return $('sealCards').replaceChildren(el('div', { class: 'card empty' }, el('h2', { text: 'No locked files yet' }),
    el('p', { class: 'muted', text: 'Files you lock on this device show up here with their countdown, share buttons and alerts.' }),
    el('a', { class: 'btn big-btn', href: '#seal', text: '＋ Lock your first file' })));
  $('sealCards').replaceChildren(...list.map((seal) => {
    const card = el('section', { class: 'card seal-card', 'data-id': seal.sealId },
      el('div', { class: 'day-head' }, el('h2', { text: seal.label }), el('span', { class: 'badge', 'data-badge': '' }, '…')),
      el('p', { class: 'countdown-sm', 'data-count': '' }),
      el('p', { class: 'muted', text: `${seal.unlock === 'merge' ? `Opens when ${seal.k} of ${seal.n} parts are merged` : `Opens ${istText(seal.unlockAtMs)} · ${seal.mode === 'split' ? `${seal.k} of ${seal.n} people must agree` : 'opens by itself'}`} · ${seal.fileName || ''} (${bytesText(seal.size || 0)})` }),
      el('div', { class: 'progress', 'data-progress': '' }),
      shareButtons(seal, { qr: qrSvg }),
      el('div', { class: 'row' }, el('a', { class: 'btn', href: `/s/${seal.sealId}`, target: '_blank', rel: 'noopener' }, 'Open the share page'), el('a', { class: 'btn ghost', href: `/verify?id=${seal.sealId}`, target: '_blank', rel: 'noopener' }, 'Check it'),
        el('a', { class: 'btn ghost', href: `${EXPLORER}/tx/${seal.createTx}?cluster=devnet`, target: '_blank', rel: 'noopener' }, 'Public record')),
      el('div', { class: 'row danger-row', 'data-actions': '' },
        el('button', { type: 'button', class: 'secondary', onclick: () => replaceSeal(seal) }, 'Replace with a new version'),
        el('button', { type: 'button', class: 'secondary danger', onclick: () => cancelSeal(seal) }, 'Cancel this file')),
      el('details', {}, el('summary', { text: 'Alerts (who attempted to open it)' }), el('ol', { class: 'activity', 'data-alerts': '' }, el('li', { class: 'muted', text: 'Loading…' }))),
      el('details', {}, el('summary', { text: 'Public record of every attempt' }), el('ol', { class: 'activity', 'data-log': '' }, el('li', { class: 'muted', text: 'Loading…' }))));
    void fillSeal(card, seal);
    return card;
  }));
}
// Cancel: the service destroys the key material and records the cancellation on Solana.
async function cancelSeal(seal, { quiet = false, replacedBy = null } = {}) {
  if (!quiet && !confirm(`Cancel "${seal.label}"? Nobody will ever be able to open it, including you. This cannot be undone.`)) return false;
  const r = await api(`/api/seals/${seal.sealId}/cancel`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: seal.ownerToken, replacedBy }) });
  if (!r.ok) { toast('Could not cancel: ' + (r.body.error || 'unknown error'), 7000); return false; }
  if (!quiet) toast('Cancelled. The key was destroyed and the cancellation is in the public record.', 6000);
  renderSeals(); return true;
}
// Replace: open the Lock form with the same name and time; the old file is cancelled once the new one is locked.
let replacing = null;
function replaceSeal(seal) {
  replacing = seal;
  location.hash = 'seal';
  $('label').value = seal.label;
  const d = new Date(seal.unlockAtMs), pad = (n) => String(n).padStart(2, '0');
  $('tz').value = 'local';
  $('unlockAt').value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  $('unlockAt').dispatchEvent(new Event('input'));
  toast(`Choose the corrected file. When you lock it, "${seal.label}" will be cancelled.`, 7000);
}

async function fillSeal(card, seal) {
  const [s, a, l] = await Promise.all([api(`/api/seals/${seal.sealId}`), api(`/api/seals/${seal.sealId}/alerts?token=${encodeURIComponent(seal.ownerToken)}`), api(`/api/seals/${seal.sealId}/log`)]);
  if (s.ok && s.body.cancelled) { card.classList.add('cancelled'); card.querySelector('[data-badge]').textContent = 'Cancelled'; card.querySelector('[data-actions]')?.remove(); }
  if (s.ok && seal.mode === 'split') card.querySelector('[data-progress]').replaceChildren(...Array.from({ length: seal.n }, (_, i) => el('span', { class: 'pip' + (i < (s.body.chain?.released || 0) ? ' on' : ''), title: `part ${i + 1}` })), el('small', { text: ` ${s.body.chain?.released || 0} of ${seal.k} people have said yes` }));
  card.querySelector('[data-alerts]').replaceChildren(...(a.ok && a.body.alerts.length ? a.body.alerts.map(alertItem) : [el('li', { class: 'muted', text: 'No alerts. Nobody has attempted to open it early.' })]));
  card.querySelector('[data-log]').replaceChildren(...(l.ok && l.body.log.length ? l.body.log.slice().reverse().map((e) => el('li', {}, el('time', { text: utcText(Number(e.at_ms)) }), el('p', {}, el('span', { class: 'accent', text: plainLog(e.kind) })))) : [el('li', { class: 'muted', text: 'Nothing recorded yet.' })]));
}
function alertItem(a) {
  const loc = a.location?.city ? `${a.location.city}, ${a.location.region || ''} ${a.location.country || ''}` : a.location?.source === 'gps-consented' ? `GPS ${a.location.lat}, ${a.location.lon} (shared by visitor)` : a.location?.note || a.location?.source || 'unknown';
  return el('li', { class: 'alert-item' }, el('time', { text: `${a.atIst} · ${utcText(Date.parse(a.at))}` }),
    el('p', {}, el('span', { class: 'accent', text: plainAlert(a.kind) })),
    el('p', { class: 'muted', text: `${a.device.browser} on ${a.device.os} · approx. location: ${loc}` }),
    el('p', { class: 'muted' }, a.chain?.status === 'recorded' ? el('a', { href: `${EXPLORER}/tx/${a.chain.tx}?cluster=devnet`, target: '_blank', rel: 'noopener' }, 'Saved in the public record →') : 'Saving to the public record…'));
}
setInterval(() => {
  for (const card of document.querySelectorAll('.seal-card')) {
    const seal = mine().find((s) => s.sealId === card.dataset.id); if (!seal) continue;
    if (card.classList.contains('cancelled')) {
      card.querySelector('[data-count]').textContent = 'CANCELLED · cannot be opened';
      const bc = card.querySelector('[data-badge]'); bc.textContent = 'Cancelled'; bc.className = 'badge bad';
      continue;
    }
    // A merge lock has no deadline, so a countdown would invent one.
    if (seal.unlock === 'merge') {
      card.querySelector('[data-count]').textContent = `WAITING FOR PARTS · NEEDS ${seal.k} OF ${seal.n}`;
      const bm = card.querySelector('[data-badge]'); bm.textContent = 'Waiting for parts'; bm.className = 'badge warn';
      continue;
    }
    const left = seal.unlockAtMs - Date.now();
    card.querySelector('[data-count]').textContent = left > 0 ? `LOCKED · opens in ${countdown(left)}` : 'TIME REACHED · CAN BE OPENED';
    const b = card.querySelector('[data-badge]'); b.textContent = left > 0 ? 'Locked' : 'Can open'; b.className = 'badge ' + (left > 0 ? 'warn' : 'ok');
  }
}, 1000);

// ---------- command center ----------
async function renderOverview() {
  const list = mine(), now = Date.now();
  // A merge lock stays shut until its parts are merged, whatever the clock says.
  const waiting = (s) => s.unlock === 'merge' || s.unlockAtMs > now;
  const locked = list.filter(waiting);
  $('oTotal').textContent = list.length; $('oLocked').textContent = locked.length; $('oOpen').textContent = list.length - locked.length;
  const state = (s) => s.unlock === 'merge' ? `Waiting for parts · needs ${s.k} of ${s.n}` : `${s.unlockAtMs > now ? 'Locked' : 'Time reached'} · opens ${localText(s.unlockAtMs)}`;
  $('oList').replaceChildren(...(list.length ? list.slice(0, 5).map((s) => el('li', {}, el('span', { class: 'dot ' + (waiting(s) ? 'warn' : 'ok') }),
    el('span', {}, el('b', { text: s.label }), el('small', { text: state(s) })))) : [el('li', { class: 'muted', text: 'You have not locked any files yet.' })]));
  const alerts = (await Promise.all(list.slice(0, 10).map((s) => api(`/api/seals/${s.sealId}/alerts?token=${encodeURIComponent(s.ownerToken)}`).then((r) => r.ok ? r.body.alerts.map((a) => ({ ...a, label: s.label })) : [])))).flat()
    .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12);
  $('oAlerts').replaceChildren(...(alerts.length ? alerts.map((a) => el('li', {}, el('time', { text: a.atIst }), el('p', {}, el('span', { class: 'accent', text: plainAlert(a.kind) }), ` · ${a.label}`))) : [el('li', { class: 'muted', text: 'No alerts yet.' })]));
  const kinds = (k) => alerts.filter((a) => a.kind === k).length;
  $('oInfo').replaceChildren(...[['Blocked attempts', 'head'], ['Attempted to open too early', kinds('early_open')], ['Trusted person attempted too early', kinds('early_release')], ['Stranger attempted to unlock', kinds('not_holder') + kinds('not_allowed')],
    ['Warnings', 'bad'], ['Wrong key used', kinds('wrong_key')], ['File was changed', kinds('file_tampered')], ['Many attempts in a row', kinds('repeated_failures')]].map(([k, v]) => {
    if (v === 'head' || v === 'bad') return el('p', { class: 'info-head' + (v === 'bad' ? ' bad' : '') }, el('span', { class: 'dot' }), ' ' + k);
    return el('p', {}, el('span', { text: k }), el('b', { text: String(v) }));
  }));
}
function tickNext() {
  const next = mine().filter((s) => s.unlock !== 'merge' && s.unlockAtMs > Date.now()).sort((a, b) => a.unlockAtMs - b.unlockAtMs)[0];
  $('oNext').textContent = next ? countdown(next.unlockAtMs - Date.now()) : '—';
  $('oNextLabel').textContent = next ? `${next.label} · ${istText(next.unlockAtMs)}` : 'Nothing waiting';
}
renderOverview(); tickNext(); setInterval(tickNext, 1000); setInterval(() => !document.hidden && renderOverview(), 15000);

// Initial view last, after every module-level binding above exists.
showView(location.hash.slice(1));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

// A document written in the editor arrives as a file, with the lock setup its template suggests.
addEventListener('sealed:lock-document', (e) => {
  const { file, playbook } = e.detail;
  const dt = new DataTransfer(); dt.items.add(file); $('file').files = dt.files;
  location.hash = 'seal';
  const p = PLAYBOOKS.find((x) => x.id === playbook);
  if (p) applyPlaybook(p);
  $('label').value = file.name.replace(/\.[^.]+$/, '').slice(0, 120);
  $('file').onchange();
  toast(`"${file.name}" is ready to lock. Check the recipients and tap Lock.`, 6000);
});
