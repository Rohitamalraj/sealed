// Seal explorer: every number here is read from the Solana program by this browser.
// The Sealed API is never called, so the page shows what the chain says, not what the service says.
import { $, el, chainConfig, istText, short, bytesText } from '/common.js';
import { Connection, createReader } from '/assets/sealed.js';

const cfg = await chainConfig();
const EXPLORER = cfg.explorer;
const link = (path, text, cls) => el('a', { href: `${EXPLORER}/${path}?cluster=${cfg.cluster}`, target: '_blank', rel: 'noopener', class: cls || '' }, text);

$('programId').textContent = cfg.program || 'not configured';
$('programLink').href = `${EXPLORER}/address/${cfg.program}?cluster=${cfg.cluster}`;
$('rpcUrl').textContent = cfg.rpcUrls[0];

const reader = createReader(new Connection(cfg.rpcUrls[0], 'confirmed'), cfg.program);

const WORDS = {
  'create:created': 'File locked', 'open:open': 'Opened', 'open:early': 'Open refused: too early',
  'open:awaiting_parts': 'Open refused: parts still missing', 'release:released': 'Key part merged',
  'release:early': 'Merge refused: too early', 'release:not_holder': 'Merge refused: not a key holder',
  'release:bad_commitment': 'Merge refused: wrong key part', 'release:already_released': 'Merge refused: already merged',
  'release:single_mode': 'Merge refused: this file has no key holders', 'subscribe': 'Premium bought', 'subscribe_token': 'Premium bought with USDC',
};
const describe = (e) => !e ? 'Program call' : WORDS[`${e.event}:${e.status}`] || WORDS[e.event] || `${e.event} ${e.status || ''}`.trim();
const refused = (e) => Boolean(e && /early|not_holder|bad_commitment|already_released|awaiting_parts|single_mode/.test(e.status || ''));

async function loadStats() {
  const c = await reader.config();
  if (!c) return;
  $('nSeals').textContent = c.seal_count;
  $('nSubs').textContent = c.subscriptions;
  $('nFree').textContent = c.free_daily_locks || '—';
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const seenEvents = new Map();

async function loadActivity() {
  const rows = await reader.activity(18);
  if (!rows.length) return void $('activity').replaceChildren(el('li', { class: 'muted', text: 'No activity yet.' }));
  const labels = new Map();
  $('activity').replaceChildren(...rows.map((a) => {
    const label = el('span', { class: 'accent', text: seenEvents.has(a.signature) ? describe(seenEvents.get(a.signature)) : 'Reading…' });
    if (seenEvents.has(a.signature) && refused(seenEvents.get(a.signature))) label.classList.add('bad');
    labels.set(a.signature, label);
    return el('li', {}, el('time', { text: a.at ? istText(a.at) : 'just now' }),
      el('p', {}, label, ' ', link(`tx/${a.signature}`, 'transaction →')));
  }));
  // Fill in what each transaction recorded, one at a time, so a public node does not refuse us.
  for (const a of rows) {
    if (seenEvents.has(a.signature)) continue;
    try {
      const e = await reader.event(a.signature);
      seenEvents.set(a.signature, e);
      const label = labels.get(a.signature);
      if (label) { label.textContent = describe(e); label.classList.toggle('bad', refused(e)); }
    } catch { labels.get(a.signature)?.replaceChildren('Program call'); }
    await sleep(140);
  }
}

async function loadSeals() {
  const seals = await reader.seals(24);
  if (!seals.length) return void $('seals').replaceChildren(el('p', { class: 'muted', text: 'No seals on this program yet.' }));
  $('seals').replaceChildren(el('div', { class: 'seal-grid' }, ...seals.map((s) => {
    const open = Date.now() >= s.unlock_at_ms && (s.mode === 'single' || s.released.length >= s.threshold_k);
    const refusals = s.recent.filter((r) => refused({ status: r.kind.split(':')[1] })).length;
    return el('article', { class: 'panel seal-card' },
      el('h3', { text: s.owner || s.seal_id }),
      el('p', { class: 'muted', text: s.mode === 'split' ? `Needs ${s.threshold_k} of ${s.total_n} key holders · ${s.released.length} merged` : 'Opens on time alone' }),
      el('dl', { class: 'seal-facts' },
        el('div', {}, el('dt', { text: 'Opens' }), el('dd', { text: istText(s.unlock_at_ms) })),
        el('div', {}, el('dt', { text: 'State' }), el('dd', { class: open ? 'ok-ink' : '', text: open ? 'Can be opened' : 'Locked' })),
        el('div', {}, el('dt', { text: 'Attempts recorded' }), el('dd', { text: String(s.log_count) })),
        el('div', {}, el('dt', { text: 'Refused' }), el('dd', { text: String(refusals) }))),
      el('p', { class: 'mono muted', text: `fingerprint ${short(s.file_hash, 8)}` }),
      el('p', {}, link(`address/${s.address}`, 'seal account →'), ' ', el('a', { href: `/verify?id=${encodeURIComponent(s.seal_id)}` }, 'check this file →')));
  })));
}

const fail = (id, e) => $(id).replaceChildren(el('p', { class: 'muted', text: `Could not read from Solana: ${e.message}` }));
await Promise.all([
  loadStats().catch(() => {}),
  loadActivity().catch((e) => fail('activity', e)),
  loadSeals().catch((e) => fail('seals', e)),
]);
setInterval(() => { if (!document.hidden) { void loadStats().catch(() => {}); void loadActivity().catch(() => {}); } }, 30000);
