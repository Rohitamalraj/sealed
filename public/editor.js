import { $, el, toast } from '/common.js';
import { SECTORS } from '/lib/playbooks.js';
import { TEMPLATES, template } from '/lib/templates.js';

const ed = $('editor');
const STORE = 'sealed:draft';
let tplId = 'blank';

// ---------- sanitising: pasted or opened HTML keeps formatting, never scripts or handlers ----------
const ALLOWED = new Set(['P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'SUB', 'SUP', 'H1', 'H2', 'H3', 'H4', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'CODE', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'A', 'SPAN', 'DIV', 'FONT', 'HR']);
function clean(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const walk = (node) => {
    for (const c of [...node.children]) {
      if (!ALLOWED.has(c.tagName)) { if (/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|META|LINK)$/.test(c.tagName)) c.remove(); else c.replaceWith(...c.childNodes); continue; }
      for (const a of [...c.attributes]) {
        const ok = (a.name === 'href' && c.tagName === 'A' && /^(https?:|mailto:)/i.test(a.value)) || ['style', 'color', 'face', 'size', 'colspan', 'rowspan'].includes(a.name);
        if (!ok || /expression|url\(/i.test(a.value)) c.removeAttribute(a.name);
      }
      walk(c);
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}

// ---------- commands ----------
const exec = (cmd, val = null) => { ed.focus(); document.execCommand(cmd, false, val); changed(); };
const insertHtml = (html) => exec('insertHTML', clean(html));
const textOf = () => ed.innerText.replace(/ /g, ' ');

function changed() {
  const words = (textOf().match(/\S+/g) || []).length;
  $('edCount').textContent = `${words} word${words === 1 ? '' : 's'} · ${textOf().length} characters`;
  try { localStorage.setItem(STORE, JSON.stringify({ name: $('docName').value, html: ed.innerHTML, tpl: tplId })); $('edSaved').textContent = 'Saved on this device'; }
  catch { $('edSaved').textContent = 'Not saved (browser storage blocked)'; }
}

function load(t) {
  const cur = textOf().trim();
  if (cur && cur !== 'Untitled document' && !confirmReplace()) return;
  tplId = t.id;
  ed.innerHTML = clean(t.html());
  $('docName').value = t.id === 'blank' ? 'Untitled document' : t.title;
  $('edTpl').textContent = t.playbook ? `Template: ${t.title}` : '';
  changed(); ed.focus();
}
// The draft is only replaced after the writer confirms; a second click within 4s confirms.
let armed = 0;
function confirmReplace() {
  if (Date.now() - armed < 4000) { armed = 0; return true; }
  armed = Date.now(); toast('This replaces your current text. Click the template again to confirm.', 4000); return false;
}

const ACTIONS = {
  link() { const u = prompt('Link address (https://…)'); if (u && /^(https?:|mailto:)/i.test(u)) exec('createLink', u); },
  table() {
    const cols = Math.min(10, Math.max(1, +prompt('Columns?', '3') || 3)), rows = Math.min(50, Math.max(1, +prompt('Rows?', '3') || 3));
    const cell = (t) => `<${t}>&nbsp;</${t}>`;
    insertHtml(`<table><tr>${cell('th').repeat(cols)}</tr>${`<tr>${cell('td').repeat(cols)}</tr>`.repeat(rows - 1)}</table><p></p>`);
  },
  hr() { exec('insertHorizontalRule'); },
  date() { insertHtml(new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })); },
  sign() { insertHtml('<p><br>____________________<br>[Name]<br>[Designation]<br>Date: </p>'); },
  find() { $('edFind').classList.toggle('hidden'); $('edFindIn').focus(); },
  print() {
    const w = open('', '_blank'); if (!w) return toast('Allow pop-ups to print.');
    w.document.write(`<!doctype html><title>${esc($('docName').value)}</title><style>body{font:12pt Georgia,serif;max-width:17cm;margin:2cm auto}table{border-collapse:collapse}td,th{border:1px solid #999;padding:4px 8px}</style>${ed.innerHTML}`);
    w.document.close(); w.focus(); w.print();
  },
  docx() { download(wordFile(), 'doc'); },
  txt() { download(new Blob([textOf()], { type: 'text/plain' }), 'txt'); },
  open() { $('edOpen').click(); },
};
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fileBase = () => ($('docName').value.trim() || 'document').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80);
// Word opens HTML saved with this header as a normal document, with headings, tables and styles intact.
const wordFile = () => new Blob([`<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${esc($('docName').value)}</title><style>body{font-family:Calibri,Arial;font-size:12pt}table{border-collapse:collapse}td,th{border:1px solid #999;padding:4px 8px}</style></head><body>${ed.innerHTML}</body></html>`], { type: 'application/msword' });
function download(blob, ext) {
  const a = el('a', { href: URL.createObjectURL(blob), download: `${fileBase()}.${ext}` });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- find and replace ----------
function findNext() {
  const q = $('edFindIn').value; if (!q) return;
  ed.focus();
  const found = window.find?.(q, false, false, true);
  if (!found || !ed.contains(getSelection().anchorNode)) $('edFindMsg').textContent = 'Not found.'; else $('edFindMsg').textContent = '';
}
export function replaceAll(q, r) {
  if (!q) return 0;
  let n = 0;
  const walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT);
  const lower = q.toLowerCase();
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const v = t.nodeValue; let i = v.toLowerCase().indexOf(lower); if (i < 0) continue;
    let out = '', from = 0;
    while (i >= 0) { out += v.slice(from, i) + r; from = i + q.length; n++; i = v.toLowerCase().indexOf(lower, from); }
    t.nodeValue = out + v.slice(from);
  }
  changed(); return n;
}

// ---------- wiring ----------
for (const b of $('edToolbar').querySelectorAll('button')) {
  b.type = 'button';
  b.onmousedown = (e) => e.preventDefault(); // keep the selection in the page
  b.onclick = () => (b.dataset.cmd ? exec(b.dataset.cmd) : ACTIONS[b.dataset.act]());
}
$('edBlock').onchange = (e) => { exec('formatBlock', e.target.value); e.target.value = 'P'; };
$('edFont').onchange = (e) => { if (e.target.value) exec('fontName', e.target.value); };
$('edSize').onchange = (e) => { if (e.target.value) exec('fontSize', e.target.value); e.target.value = ''; };
$('edColor').oninput = (e) => exec('foreColor', e.target.value);
$('edHilite').oninput = (e) => exec('hiliteColor', e.target.value);
$('edFindNext').onclick = findNext;
$('edReplAll').onclick = () => { const n = replaceAll($('edFindIn').value, $('edReplIn').value); $('edFindMsg').textContent = `${n} replaced.`; };
$('edOpen').onchange = async () => {
  const f = $('edOpen').files[0]; if (!f) return;
  const text = await f.text();
  ed.innerHTML = /\.(html?|doc)$/i.test(f.name) ? clean(text) : text.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  $('docName').value = f.name.replace(/\.[^.]+$/, ''); tplId = 'blank'; changed(); $('edOpen').value = '';
};
ed.addEventListener('input', changed);
ed.addEventListener('paste', (e) => {
  const html = e.clipboardData.getData('text/html');
  if (!html) return;
  e.preventDefault(); insertHtml(html);
});
ed.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'h') { e.preventDefault(); ACTIONS.find(); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); changed(); toast('Saved on this device.'); }
  if (e.key === 'Tab') { e.preventDefault(); exec(e.shiftKey ? 'outdent' : 'indent'); }
});
$('docName').addEventListener('input', changed);

$('edLock').onclick = () => {
  if (!textOf().trim()) return toast('Write something first.');
  const file = new File([wordFile()], `${fileBase()}.doc`, { type: 'application/msword' });
  dispatchEvent(new CustomEvent('sealed:lock-document', { detail: { file, playbook: template(tplId)?.playbook } }));
};
$('edTrace').onclick = () => {
  // Paragraphs and list items first; typed text (plain lines) and form-like documents use every line.
  let blocks = [...ed.querySelectorAll('li, p')].map((n) => n.innerText.trim()).filter((t) => t.length > 15);
  if (blocks.length < 2) blocks = ed.innerText.split(/\n+/).map((t) => t.replace(/\s+/g, ' ').trim()).filter((t) => t.length > 8);
  if (blocks.length < 2) return toast('Traceable copies need at least two lines of text.');
  $('examText').value = blocks.map((t, i) => `${i + 1}. ${t}`).join('\n\n');
  $('examTitleIn').value = $('docName').value.slice(0, 80);
  location.hash = 'exam';
};

// ---------- templates ----------
let tplSector = 'business';
function renderTemplates() {
  $('tplSectors').replaceChildren(...SECTORS.map((s) => el('button', { type: 'button', class: 'pb-sector', 'aria-pressed': String(s.id === tplSector), onclick: () => { tplSector = s.id; renderTemplates(); } }, s.name)));
  const list = TEMPLATES.filter((t) => t.sector === tplSector || t.sector === 'any');
  $('tplGrid').replaceChildren(...list.map((t) => el('button', { type: 'button', class: 'pb-card tpl-card', 'data-tpl': t.id, onclick: () => load(t) }, el('span', { class: 'pb-card-title', text: t.title }))));
}
renderTemplates();

try {
  const d = JSON.parse(localStorage.getItem(STORE) || 'null');
  if (d?.html) { ed.innerHTML = clean(d.html); $('docName').value = d.name || 'Untitled document'; tplId = d.tpl || 'blank'; }
  else ed.innerHTML = template('blank').html();
} catch { ed.innerHTML = template('blank').html(); }
changed();
const wanted = new URLSearchParams(location.search).get('tpl');
if (wanted && template(wanted)) { armed = Date.now(); load(template(wanted)); history.replaceState(null, '', location.pathname + location.hash); }

// The helper chatbot edits through this small surface instead of reaching into the page.
window.sealedEditor = {
  text: textOf,
  replaceAll,
  insert: insertHtml,
  exec,
  load: (id) => { const t = template(id); if (t) { armed = Date.now(); load(t); } return !!t; },
  setHtml: (html) => { ed.innerHTML = clean(html); changed(); },
  html: () => ed.innerHTML,
  // Rewrites text node by node so bold, lists and tables survive; returns how many nodes changed.
  transform(fn) {
    let n = 0; const w = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT);
    for (let t = w.nextNode(); t; t = w.nextNode()) { const v = fn(t.nodeValue); if (v !== t.nodeValue) { t.nodeValue = v; n++; } }
    changed(); return n;
  },
  selection: () => (ed.contains(getSelection().anchorNode) ? getSelection().toString() : ''),
};
