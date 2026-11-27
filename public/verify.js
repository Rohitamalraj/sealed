import { $, config, el, toast, utcText, istText, short, plainLog, addressUrl } from '/common.js';
import { sha256Hex, createClient } from '/assets/sealed.js';

// Reads go straight from this browser to the Solana RPC endpoints the deployment publishes.
const row = (k, v) => el('p', {}, el('span', { text: k }), el('b', { text: v }));

async function check() {
  const raw = $('sealId').value.trim();
  const sealId = (raw.match(/\/s\/([A-Za-z0-9_-]{6,64})/) || raw.match(/^([A-Za-z0-9_-]{6,64})$/) || [])[1];
  const doc = $('doc').files[0] ? JSON.parse(await $('doc').files[0].text()) : null;
  const id = sealId || doc?.sealId;
  if (!id) return toast('Please paste the link you were sent');
  $('check').disabled = true;
  try {
    const cfg = await config();
    const client = createClient({ rpcUrls: cfg.rpcUrls, programId: cfg.programId });
    const [seal, clock] = await Promise.all([client.getSeal(id), client.clockMs()]);
    if (!seal) { $('verdict').className = 'verdict bad'; $('verdict').textContent = 'We could not find this file in the public record. Check the link.'; return; }
    const log = seal.log;
    const unlocked = clock >= Number(seal.unlock_at_ms) && (seal.mode === 'single' || seal.released.length >= seal.threshold_k);
    let fileLine = 'Not checked (no copy chosen)', bad = false;
    if (doc) {
      if (doc.sealId !== id) throw new Error('This downloaded copy belongs to a different file');
      const actual = await sha256Hex(Uint8Array.from(atob(doc.encrypted), (c) => c.charCodeAt(0)));
      bad = actual !== seal.file_hash;
      fileLine = bad ? 'NO: it was changed' : 'Yes, unchanged';
    }
    const early = log.filter((e) => /early|not_holder/.test(e.kind)).length;
    $('verdict').className = 'verdict ' + (bad ? 'bad' : 'ok');
    $('verdict').textContent = bad ? 'FILE TAMPERED: this copy was changed after it was locked' : `✓ Real locked file · ${unlocked ? 'open now' : 'still locked'} · ${early} early attempt${early === 1 ? '' : 's'} blocked`;
    $('fields').replaceChildren(row('Opens on', istText(Number(seal.unlock_at_ms))), row('Locked on', istText(Number(seal.created_at_ms))),
      row('Who must agree', seal.mode === 'split' ? `${seal.threshold_k} of ${seal.total_n} trusted people` : 'Nobody, it opens on time'),
      row('People who said yes', seal.mode === 'split' ? `${seal.released.length} of ${seal.threshold_k} needed` : '—'), row('Can it be opened now?', unlocked ? 'Yes' : 'No'),
      row('Downloaded copy unchanged?', fileLine), row('Attempts recorded', String(seal.log_count + seal.dropped_logs)));
    $('fields').append(el('details', { class: 'tech' }, el('summary', { text: 'Technical details' }), row('Program', cfg.programId), row('File ID', id), row('File fingerprint (SHA-256)', short(seal.file_hash, 12))));
    $('log').replaceChildren(...log.slice().reverse().map((e) => el('li', {}, el('time', { text: `${istText(Number(e.at_ms))} · ${utcText(Number(e.at_ms))}` }),
      el('p', {}, el('span', { class: 'accent', text: plainLog(e.kind) })))));
    $('record').classList.remove('hidden'); $('logBox').classList.remove('hidden');
    $('fields').append(el('p', {}, el('a', { href: addressUrl(cfg, client.sealAddress(id).toBase58()), target: '_blank', rel: 'noopener' }, 'See it on the public explorer →')));
  } catch (e) { toast('Could not check: ' + e.message, 6000); }
  finally { $('check').disabled = false; }
}
$('check').onclick = check;
const q = new URLSearchParams(location.search).get('id');
if (q) { $('sealId').value = q; check(); }
