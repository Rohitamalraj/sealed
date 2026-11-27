import { $, api, el, istText, short, plainLog, chainConfig } from '/common.js';

const WHAT = { fund: 'A trusted person got a free account to say yes with', 'release:released': 'A trusted person said yes' };
const describe = (e) => (e.kind === 'create' ? (e.mode === 'split' ? `A file was locked (${e.k} of ${e.n} people must agree)` : 'A file was locked (opens by time)') : WHAT[e.kind] || plainLog(e.kind));

async function load() {
  const [a, c] = await Promise.all([api('/api/activity'), api('/api/chain')]);
  if (!a.ok) { $('rows').replaceChildren(el('tr', {}, el('td', { colspan: 4, class: 'muted', text: 'Could not load the list right now.' }))); return; }
  const { deployment, activity } = a.body;
  // Solana explorer paths are /tx/<signature> and /address/<key>, and devnet must be named or the
  // explorer looks on mainnet and reports the transaction does not exist.
  const chain = await chainConfig();
  const explorer = a.body.explorer || chain.explorer;
  const q = chain.cluster && chain.cluster !== 'mainnet-beta' ? `?cluster=${chain.cluster}` : '';
  if (c.ok) $('pSeals').textContent = c.body.config.seal_count;
  $('pCount').textContent = activity.length;
  $('pBlocked').textContent = activity.filter((e) => /early|not_holder|not_allowed/.test(e.kind)).length;
  const link = (path, text) => el('a', { href: `${explorer}/${path}${q}`, target: '_blank', rel: 'noopener' }, text);
  if (deployment) {
    const items = [['Program (smart contract)', `address/${deployment.contract}`, deployment.contract], ['Put online (deploy transaction)', `tx/${deployment.deployTx}`, deployment.deployTx],
      ...(deployment.upgrades || []).map((u) => ['Updated (upgrade transaction)', `tx/${u.tx}`, u.tx]), ['Service account', `address/${deployment.operator}`, deployment.operator]];
    $('deploy').replaceChildren(...items.map(([k, p, v]) => el('a', { href: `${explorer}/${p}${q}`, target: '_blank', rel: 'noopener' }, el('span', { class: 'stat-label', text: k }), el('code', { text: v }))));
  }
  $('rows').replaceChildren(...(activity.length ? activity.map((e) => el('tr', {},
    el('td', { text: istText(Date.parse(e.at)) }), el('td', { text: describe(e) }),
    el('td', {}, el('a', { href: `/verify?id=${e.sealId}` }, short(e.sealId, 5))),
    el('td', {}, link(`tx/${e.tx}`, short(e.tx, 8) + ' ↗')))) : [el('tr', {}, el('td', { colspan: 4, class: 'muted', text: 'No transactions yet.' }))]));
}
load(); setInterval(() => !document.hidden && load(), 15000);

// The program's full instruction set, taken from lib/sealedSolana.js. A native Rust program has no
// Anchor IDL, so this table plus `solana confirm -v` is how anyone decodes a Sealed transaction.
const IX = [
  [0, 'Initialize', 'u32 count + count x 32-byte operator keys, u64 price_lamports_per_month', 'Creates the config account. Owner only, once.'],
  [1, 'SetOperators', 'u32 count + count x 32-byte keys', 'Replaces the list of accounts allowed to create seals.'],
  [2, 'CreateSeal', 'str seal_id, str owner_label, 32-byte file_hash, i64 unlock_at_ms, u8 mode (0 time, 1 split), u8 k, u8 n, u32+keys holders, u32+32-byte commitments, optional 32-byte owner_wallet', 'Records a seal: its fingerprint, unlock time and key holders. Checks the daily free limit when a wallet is named.'],
  [3, 'ReleasePart', '32-byte commitment', 'A key holder adds their part. Refusals (too early, not a holder, wrong part, repeat) are logged, not reverted.'],
  [4, 'RequestOpen', 'no further data', 'Asks whether the seal may open. Returns early, awaiting_parts or open.'],
  [5, 'RecordAlert', '32-byte alert_hash, str kind', 'Stores the fingerprint of an alert or leak report against the seal.'],
  [6, 'Subscribe', 'u8 months', 'Pays for Premium in SOL and extends the buyer plan account.'],
  [7, 'SetPrice', 'u64 lamports_per_month', 'Owner only.'],
  [8, 'Withdraw', 'u64 lamports', 'Owner only.'],
  [9, 'SetFreeDailyLocks', 'u16 locks_per_day', 'Owner only. The free limit the program itself enforces.'],
  [10, 'SetTokenPayment', 'optional 32-byte mint, optional 32-byte treasury, u64 price_per_month', 'Owner only. Turns on Premium paid in an SPL token such as USDC.'],
  [11, 'SubscribeWithToken', 'u8 months', 'Pays for Premium in that SPL token, by CPI to the SPL Token program.'],
];
if ($('ixRows')) $('ixRows').replaceChildren(...IX.map(([n, name, data, what]) => el('tr', {},
  el('td', { class: 'mono', text: String(n) }), el('td', {}, el('code', { text: name })),
  el('td', { class: 'mono small-ink', text: data }), el('td', { text: what }))));
if ($('copyCmd')) $('copyCmd').onclick = async () => {
  try { await navigator.clipboard.writeText($('verifyCmd').textContent.trim()); $('copyCmd').textContent = 'Copied'; }
  catch { $('copyCmd').textContent = 'Select it and copy'; }
};
