import { $, api, el, toast, download } from '/common.js';
import { parseExam, setVersions, renderVersion, answerKey, audit, investigate } from '/lib/exam.js';
import { sha256Hex } from '/assets/sealed.js';

let questions, versions, lastReport;

$('genVersions').onclick = () => {
  try {
    questions = parseExam($('examText').value);
    const centres = Number($('centres').value), title = $('examTitleIn').value.trim();
    if (!title) throw new Error('Please type the document name');
    versions = setVersions(questions, centres, title);
    $('versions').replaceChildren(...versions.map((v) => {
      const text = renderVersion(v, title);
      const key = answerKey(v);
      return el('article', {}, el('b', { text: `Copy ${v.centre}` }), ...(key ? [el('p', { class: 'muted', text: `Answer key: ${key}` })] : []), el('pre', { text }),
        el('div', { class: 'share-row' },
          el('button', { type: 'button', class: 'secondary', onclick: () => download(`${title} - copy ${v.centre}.txt`, text, 'text/plain') }, 'Download'),
          el('button', { type: 'button', onclick: () => sealVersion(title, v, text) }, 'Lock this copy')));
    }));
    const report = audit(questions, versions);
    $('auditCard').classList.remove('hidden'); $('investCard').classList.remove('hidden');
    $('auditVerdict').textContent = report.ok ? `Passed: all ${versions.length} copies carry the same ${questions.length} items${questions.some((q) => q.options.length) ? ', the same options and the same preferred answers' : ''}. Only the order and the wording differ, so no recipient is advantaged.` : 'Not the same: some copies differ in substance, not just in wording. See below.';
    $('auditVerdict').className = report.ok ? 'verified' : 'resolve bad';
    $('auditRows').replaceChildren(...report.rows.map((r) => el('li', {}, el('p', {}, el('span', { class: 'accent', text: `Copy ${r.centre}` }), ` · ${r.ok ? 'fair' : r.problems.join('; ')}`))));
  } catch (e) { toast(e.message, 6000); }
};

// Put the version into the Seal form so it can be time-locked like any other file.
function sealVersion(title, v, text) {
  const file = new File([text], `${title} - copy ${v.centre}.txt`, { type: 'text/plain' });
  const dt = new DataTransfer(); dt.items.add(file);
  $('file').files = dt.files; $('file').dispatchEvent(new Event('change'));
  $('label').value = `${title} · Copy ${v.centre}`;
  location.hash = 'seal';
  toast(`Copy ${v.centre} is ready to lock. Pick a time and tap Lock my file.`);
}

$('trace').onclick = async () => {
  if (!versions) return toast('First make the papers (step 1)');
  try {
    const r = investigate($('leakText').value, questions, versions);
    lastReport = { kind: 'leak_report', exam: $('examTitleIn').value, centres: versions.length, result: r, at: new Date().toISOString(), leakSha256: await sha256Hex(new TextEncoder().encode($('leakText').value)) };
    $('traceResult').className = 'result ' + (r.confidence >= 60 ? 'open' : 'waiting');
    const enough = r.evidence >= 3;
    $('traceResult').replaceChildren(el('p', { class: 'eyebrow', text: 'Result' }), el('p', { class: 'trace-big', text: r.verdict }),
      el('p', { class: 'muted', text: enough ? `Based on ${r.evidence} clue${r.evidence === 1 ? '' : 's'} found in the leaked text.` : `Only ${r.evidence} clue${r.evidence === 1 ? '' : 's'} found. At least 3 are needed for a reliable answer.` }),
      ...(enough ? [el('ol', { class: 'activity' }, ...r.ranking.map((x) => el('li', {}, el('p', {}, el('span', { class: 'accent', text: `Copy ${x.centre}` }), ` · ${x.score}% match`))))] : []),
      el('div', { class: 'row' }, el('button', { type: 'button', class: 'secondary', onclick: () => download('leak-report.json', JSON.stringify(lastReport, null, 2), 'application/json') }, 'Download this result')));
    const mine = (() => { try { return JSON.parse(localStorage.getItem('sealed-paper:mine') || '[]'); } catch { return []; } })();
    $('anchorBox').classList.toggle('hidden', !mine.length);
    $('anchorSeal').replaceChildren(...mine.map((s) => el('option', { value: s.sealId, text: s.label })));
    $('anchorStatus').textContent = '';
  } catch (e) { toast(e.message, 6000); }
};

$('anchorReport').onclick = async () => {
  const mine = JSON.parse(localStorage.getItem('sealed-paper:mine') || '[]');
  const seal = mine.find((s) => s.sealId === $('anchorSeal').value);
  if (!seal || !lastReport) return;
  $('anchorReport').disabled = true;
  try {
    const reportHash = await sha256Hex(new TextEncoder().encode(JSON.stringify(lastReport)));
    const r = await api(`/api/seals/${seal.sealId}/exam-report`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: seal.ownerToken, reportHash, kind: 'leak_report' }) });
    if (!r.ok) throw new Error(r.body.error);
    $('anchorStatus').replaceChildren('Saved in the public record. ', el('a', { href: r.body.explorer, target: '_blank', rel: 'noopener' }, 'See it →'));
  } catch (e) { toast(e.message, 6000); }
  finally { $('anchorReport').disabled = false; }
};

// Worked examples, one per kind of person who needs this. They are loaded into the box so a
// first-time visitor sees their own domain rather than having to invent a document.
const EXAMPLES = {
  order: { title: 'Transfer policy 2026/14', text: [
    '1. All field offices shall apply the revised transfer policy from the first day of the next quarter.',
    '2. Officers with more than three years in the present posting shall be considered first for reassignment.',
    '3. Each office shall submit a compliance report to the regional directorate within thirty days.',
    '4. Requests for exemption shall be made in writing and shall state the grounds relied upon.',
    '5. The regional directorate shall decide every exemption request within fifteen working days.',
  ].join('\n\n') },
  tender: { title: 'Tender 2026/14 requirements', text: [
    '1. The bidder shall have completed at least three projects of comparable scope in the last five years.',
    '2. The bidder shall hold a valid registration certificate on the date the bid is submitted.',
    '3. Audited accounts for the last three financial years shall accompany the bid.',
    '4. Preferred contract duration:\nA) Eighteen months from the award date *\nB) Twenty-four months from the award date\nC) Thirty-six months from the award date',
    '5. Any bid received after the closing time shall be rejected without being opened.',
  ].join('\n\n') },
  board: { title: 'Board resolution, Q3 results', text: [
    '1. The board notes the unaudited results for the quarter ended 30 September.',
    '2. The results shall not be disclosed to any person outside the company before the announcement.',
    '3. The company secretary shall file the results with the exchange at the appointed hour.',
    '4. The dividend recommended by the audit committee shall be placed before the shareholders.',
    '5. Each director present confirms they hold no undisclosed interest in the matters above.',
  ].join('\n\n') },
  hr: { title: 'Remote working policy', text: [
    '1. An employee may work remotely for up to two days in each calendar week.',
    '2. A request to work remotely shall be approved by the reporting manager before the week begins.',
    '3. The employee shall remain reachable during the hours agreed with their team.',
    '4. Equipment issued by the company shall be used only for work connected with the company.',
    '5. This policy shall be reviewed by the people team at the end of the financial year.',
  ].join('\n\n') },
  exam: { title: 'Maths, Class 10', text: [
    'Q: A train travels 120 km in 2 hours. What is its average speed?\nA) 40 km/h\nB) 60 km/h *\nC) 80 km/h\nD) 120 km/h',
    'Q: Which of the following is a prime number?\nA) 21\nB) 29 *\nC) 33\nD) 39',
    'Q: What is the value of 7 squared?\nA) 14\nB) 42\nC) 49 *\nD) 77',
    'Q: Calculate the total cost of 3 pens at Rs 15 each.\nA) Rs 30\nB) Rs 45 *\nC) Rs 50\nD) Rs 18',
  ].join('\n\n') },
};
for (const btn of document.querySelectorAll('[data-ex]')) {
  btn.onclick = () => {
    const ex = EXAMPLES[btn.dataset.ex];
    if (!ex) return;
    $('examText').value = ex.text;
    $('examTitleIn').value = ex.title;
    for (const b of document.querySelectorAll('[data-ex]')) b.classList.toggle('on', b === btn);
    $('examText').focus();
  };
}
