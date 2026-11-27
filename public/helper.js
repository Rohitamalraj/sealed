import { reply, greeting, formalise, fixSpacing, capitaliseSentences, placeholders } from '/lib/helper-brain.js';

const h = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k === 'text' ? (n.textContent = v) : k.startsWith('on') ? (n[k] = v) : n.setAttribute(k, v);
  n.append(...kids); return n;
};
const inApp = () => !!document.getElementById('view-write');
const view = () => (inApp() ? location.hash.slice(1) || 'overview' : location.pathname.replace(/^\//, '') || 'home');
let ai = false;
const history = [];
const ctx = () => ({ ai, page: inApp() ? 'app' : view(), view: view(), editor: inApp() && view() === 'write' && !!window.sealedEditor });

const fab = h('button', { class: 'helper-fab', type: 'button', 'aria-label': 'Chat help: open the Sealed helper', 'aria-expanded': 'false', text: '💬 Chat help' });
const note = h('span', { text: 'Runs on this page · no AI service' });
// The server is asked whether AI writing is on only after the helper is used, and never on the
// pages that promise to read Solana alone.
const CHAIN_ONLY = ['/explorer', '/verify'].includes(location.pathname);
let aiAsked;
const askAi = () => (aiAsked ||= CHAIN_ONLY ? Promise.resolve() : fetch('/api/config').then((r) => r.json())
  .then((c) => { ai = c.ai === true; if (ai) note.textContent = 'AI writing on · requests go to Groq'; }).catch(() => {}));
const log = h('div', { class: 'helper-log', role: 'log', 'aria-live': 'polite' });
const input = h('input', { class: 'helper-in', placeholder: 'Ask, write, or edit…', 'aria-label': 'Message the helper', maxlength: '4000' });
const form = h('form', { class: 'helper-form' }, input, h('button', { type: 'submit', text: 'Send' }));
const panel = h('section', { class: 'helper-panel hidden', role: 'dialog', 'aria-label': 'Sealed helper' },
  h('header', { class: 'helper-head' }, h('b', { text: 'Sealed helper' }), note, h('button', { type: 'button', class: 'helper-x', 'aria-label': 'Close', text: '×', onclick: () => toggle(false) })),
  log, form);
document.body.append(fab, panel);

function say(who, text, actions = []) {
  const msg = h('div', { class: `helper-msg ${who}` }, h('p', { text }));
  if (actions.length) msg.append(h('div', { class: 'helper-acts' }, ...actions.map((a) => h('button', { type: 'button', text: a.label, onclick: () => act(a) }))));
  log.append(msg); log.scrollTop = log.scrollHeight;
}

function go(url) {
  const [path, hash] = url.split('#');
  if (inApp() && path === '/app') { location.hash = hash; return; }
  location.href = url;
}
function openTemplate(id) {
  if (inApp()) { location.hash = 'write'; setTimeout(() => window.sealedEditor?.load(id), 50); }
  else location.href = `/app?tpl=${encodeURIComponent(id)}#write`;
}
function act(a) {
  if (a.go) go(a.go);
  else if (a.tpl) openTemplate(a.tpl);
  else if (a.say) send(a.say);
}

function applyEdit(e) {
  const ed = window.sealedEditor;
  switch (e.op) {
    case 'replace': { const n = ed.replaceAll(e.from, e.to); return n ? `Replaced ${n} time${n === 1 ? '' : 's'}.` : `"${e.from}" is not in the document.`; }
    case 'heading': ed.insert(`<h2>${escape(e.text)}</h2><p></p>`); return null;
    case 'date': ed.insert(new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })); return null;
    case 'sign': ed.insert('<p><br>____________________<br>[Name]<br>[Designation]<br>Date: </p>'); return null;
    case 'table': ed.insert('<table><tr><th>&nbsp;</th><th>&nbsp;</th><th>&nbsp;</th></tr><tr><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr><tr><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr></table><p></p>'); return null;
    case 'formal': { const n = ed.transform(formalise); return n ? `Rewrote ${n} passage${n === 1 ? '' : 's'} in a formal tone (no contractions or slang).` : 'It already reads formally — nothing to change.'; }
    case 'spacing': { const n = ed.transform(fixSpacing); return n ? `Fixed spacing in ${n} place${n === 1 ? '' : 's'}.` : 'Spacing already looks clean.'; }
    case 'capitalise': { const n = ed.transform(capitaliseSentences); return n ? `Capitalised sentence starts in ${n} place${n === 1 ? '' : 's'}.` : 'Every sentence already starts with a capital.'; }
    case 'placeholders': { const p = placeholders(ed.text()); return p.length ? `Still to fill in (${p.length}): ${p.slice(0, 12).join(', ')}${p.length > 12 ? '…' : ''}` : 'No [placeholders] left — it looks complete.'; }
    case 'count': { const t = ed.text(); const w = (t.match(/\S+/g) || []).length; return `${w} words, ${t.length} characters, about ${Math.max(1, Math.round(w / 200))} min to read.`; }
    case 'upper': case 'lower': {
      const s = ed.selection(); if (!s) return 'Select some text in the document first, then ask again.';
      ed.exec('insertText', e.op === 'upper' ? s.toUpperCase() : s.toLowerCase()); return null;
    }
    case 'bold': case 'italic': case 'underline': case 'undo': case 'redo': ed.exec(e.op); return null;
    case 'bullets': ed.exec('insertUnorderedList'); return null;
    case 'numbers': ed.exec('insertOrderedList'); return null;
    case 'center': ed.exec('justifyCenter'); return null;
    case 'docx': document.querySelector('[data-act=docx]')?.click(); return null;
    case 'print': document.querySelector('[data-act=print]')?.click(); return null;
  }
  return null;
}
const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

let busy = false;
const toHtml = (t) => t.trim().split(/\n{2,}/).map((p) => `<p>${escape(p).replace(/\n/g, '<br>')}</p>`).join('');

function resultButtons(msg, text) {
  const copy = h('button', { type: 'button', text: 'Copy', onclick: async () => { try { await navigator.clipboard.writeText(text); copy.textContent = 'Copied'; } catch { copy.textContent = 'Select the text to copy'; } } });
  const insert = h('button', { type: 'button', text: 'Insert into document', onclick: () => {
    if (inApp() && window.sealedEditor) { location.hash = 'write'; setTimeout(() => { window.sealedEditor.insert(toHtml(text)); insert.textContent = 'Inserted'; }, 80); }
    else { try { sessionStorage.setItem('sealed:insert', text); } catch { return; } location.href = '/app#write'; }
  } });
  msg.append(h('div', { class: 'helper-acts' }, copy, insert));
}

async function write(text) {
  busy = true;
  history.push({ role: 'user', content: text });
  say('bot', 'Writing…');
  const msg = log.lastElementChild, p = msg.firstElementChild;
  let out = '';
  try {
    const r = await fetch('/api/assistant', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: history.slice(-8) }) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'The assistant is unavailable.');
    const reader = r.body.getReader(), dec = new TextDecoder();
    for (;;) { const { done, value } = await reader.read(); if (done) break; out += dec.decode(value, { stream: true }); p.textContent = out; log.scrollTop = log.scrollHeight; }
    if (!out.trim()) throw new Error('No answer came back. Please try again.');
    history.push({ role: 'assistant', content: out });
    resultButtons(msg, out); log.scrollTop = log.scrollHeight;
  } catch (e) { history.pop(); p.textContent = e.message; }
  finally { busy = false; }
}

async function send(text) {
  if (busy) return;
  await askAi();
  say('me', text);
  const r = reply(text, ctx());
  if (r.ai) return void write(text);
  const done = r.edit ? applyEdit(r.edit) : null;
  if (r.auto?.tpl) openTemplate(r.auto.tpl);
  say('bot', done || r.text || 'Done.', r.auto ? [] : r.actions);
}

function toggle(open = panel.classList.contains('hidden')) {
  panel.classList.toggle('hidden', !open);
  fab.setAttribute('aria-expanded', String(open));
  if (open) {
    void askAi();
    if (!log.childElementCount) { const g = greeting(ctx()); say('bot', g.text, g.actions); }
    input.focus();
  }
}
fab.onclick = () => toggle();
form.onsubmit = (e) => { e.preventDefault(); const t = input.value.trim(); if (t && !busy) { input.value = ''; send(t); } };
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.classList.contains('hidden')) toggle(false); });

// Text chosen with "Insert into document" on another page is added once the editor is ready.
if (inApp()) addEventListener('load', () => { try { const t = sessionStorage.getItem('sealed:insert'); if (t && window.sealedEditor) { sessionStorage.removeItem('sealed:insert'); window.sealedEditor.insert(toHtml(t)); } } catch {} });
document.head.append(h('link', { rel: 'stylesheet', href: '/helper.css' }));
