// The Sealed helper's rules, run in the browser: pages, setups and editing commands are matched
// here. Requests to write new text are marked { ai: true } when the site has AI writing switched on. Each reply is { text, actions: [{label, go|tpl|edit}] }.

const PAGES = [
  { re: /\b(write|editor|draft|create|compose|word|new doc)/, go: '/app#write', label: 'Write a document' },
  { re: /\b(lock|seal|upload|time.?lock|protect)/, go: '/app#seal', label: 'Lock a file' },
  { re: /\b(my files|my seals|locked files|dashboard|history)/, go: '/app#seals', label: 'My files' },
  { re: /\b(leak|trace|copies|version|who leaked)/, go: '/app#exam', label: 'Trace a leak' },
  { re: /\b(live chat|chat room|message|talk to)/, go: '/app#message', label: 'Live chat' },
  { re: /\b(plan|price|pricing|premium|pay|cost|upgrade)/, go: '/app#plans', label: 'Plans' },
  { re: /\b(verify|check a|fingerprint|authentic)/, go: '/verify', label: 'Check a locked file' },
  { re: /\b(proof|blockchain record|on.?chain|transactions?)/, go: '/proof', label: 'Proof on Solana' },
  { re: /\b(explorer|all seals|public list)/, go: '/explorer', label: 'Explorer' },
  { re: /\b(home|start|beginning|landing)/, go: '/', label: 'Home page' },
];

// Who you are -> the template and lock setup that fit your work.
const ROLES = [
  { re: /\b(teacher|school|exam|principal|lecturer|professor|college|universit|student|class)/, who: 'teachers and exam officers', tpls: [['exam', 'Question paper'], ['lesson', 'Results notice']], note: 'A question paper locks until the exam starts with 2 of 3 officials, and Trace a leak gives each centre a different copy.' },
  { re: /\b(company|business|employee|corporate|board|director|finance|investor|startup|manager|ceo)/, who: 'company staff', tpls: [['board-minutes', 'Board resolution'], ['results', 'Quarterly results']], note: 'Board papers open only when 3 of 5 directors merge their parts; results open at market time.' },
  { re: /\b(government|officer|ministry|department|civil serv|public body|municipal|procurement|tender)/, who: 'government officers', tpls: [['office-order', 'Office order'], ['tender', 'Tender bid']], note: 'Tender bids stay sealed until the opening time and need 2 of 3 officials — the sealed-bid rule, enforced by the program.' },
  { re: /\b(lawyer|solicitor|legal|advocate|notary|court|will|contract|settlement|attorney)/, who: 'legal professionals', tpls: [['will', 'Last will'], ['nda', 'Settlement agreement']], note: 'A will opens when 2 of 3 executors agree, with no date anyone can bring forward.' },
  { re: /\b(hr|human resources|recruit|salary|payroll|people team|hiring|offer letter)/, who: 'HR teams', tpls: [['offer', 'Salary letter'], ['policy', 'HR policy']], note: 'Salary letters all open at the same moment; any early attempt is on the record.' },
  { re: /\b(journalist|press|media|pr\b|research|scientist|embargo|reporter)/, who: 'media and research', tpls: [['press', 'Press release'], ['research', 'Research paper']], note: 'An embargoed release opens at the embargo time; each journalist can get a traceable copy.' },
  { re: /\b(personal|family|friend|birthday|myself|future me|letter|emergency|password)/, who: 'personal use', tpls: [['letter', 'Letter for a future date'], ['access', 'Emergency access notes']], note: 'Emergency notes are split between people you trust; 2 of 3 must agree to open them.' },
];

const FAQ = [
  { re: /\b(lose|lost|losing|forgot|missing|deleted)\b.*\b(link|key|file|browser|phone)/, text: 'Open "My files" on the device you used and copy the share link again. Keys inside links are not held by the server: if every copy of a split file\'s link is lost, or too many trusted people lose theirs, it cannot be opened. Keep your original file.' },
  { re: /\b\d+\s*(of|out of)\s*\d+\b/, text: 'In "2 of 3", the key is split into 3 parts, one for each trusted person, and any 2 of them together can open the file. One part alone reveals nothing.' },
  { re: /\b(k.?of.?n|threshold|split|holders?|key parts?)/, text: 'Split mode divides the key into N parts and gives one to each person. Any K of them together can open the file; fewer than K learn nothing. The program checks the parts, not a server.' },
  { re: /\bmerge/, text: '"Opens when merged" means there is no clock: the file opens only once enough holders merge their parts. Good for wills, settlements and board papers.' },
  { re: /\b(time|clock|date|when.*open|schedule)/, text: 'A time lock opens at the moment you choose. The Solana program reads the network clock and refuses any release before it, and records each refused attempt publicly.' },
  { re: /\b(safe|secure|privacy|private|encrypt|who can see)/, text: 'Your file is encrypted on your device before it leaves. The server stores only scrambled bytes; the key is released by the Solana program at the right time, to the right people.' },
  { re: /\b(wallet|phantom|solflare|sign in|login|account)/, text: 'You do not need a wallet to lock a file. Holders can use a key the app creates for them, or their own Solana wallet (Phantom, Solflare, Backpack).' },
  { re: /\b(solana|blockchain|devnet|program)/, text: 'Sealed runs on Solana devnet. The program enforces unlock times and K-of-N rules, and every attempt to open early is written to the chain where anyone can see it.' },
  { re: /\b(record|attempt|log|audit)/, text: 'Every open attempt — allowed or refused — is a signed transaction. "My files" shows them, and anyone can check them on the proof page.' },
];

const EDIT_HELP = 'In the editor I can: "replace X with Y", "insert date", "add signature", "add table", "add heading Budget", "bold", "italic", "make it formal", "fix spacing", "capitalise sentences", "find placeholders", "word count", "uppercase" or "lowercase" (selected text), "undo", or "use the will template".';

const CONTRACTIONS = { "don't": 'do not', "doesn't": 'does not', "can't": 'cannot', "won't": 'will not', "isn't": 'is not', "aren't": 'are not', "it's": 'it is', "we're": 'we are', "you're": 'you are', "they're": 'they are', "i'm": 'I am', "we'll": 'we will', "shouldn't": 'should not', "wouldn't": 'would not', "couldn't": 'could not', "didn't": 'did not', "hasn't": 'has not', "haven't": 'have not', "let's": 'let us', 'gonna': 'going to', 'wanna': 'want to', 'asap': 'as soon as possible', 'thanks': 'thank you', 'pls': 'please', 'plz': 'please' };

export const formalise = (text) => {
  let out = text;
  for (const [k, v] of Object.entries(CONTRACTIONS)) out = out.replace(new RegExp(`\\b${k.replace("'", "['’]")}\\b`, 'gi'), (m) => (m[0] === m[0].toUpperCase() ? v[0].toUpperCase() + v.slice(1) : v));
  return out;
};
export const fixSpacing = (t) => t.replace(/[ \t]{2,}/g, ' ').replace(/ +([,.;:!?])/g, '$1').replace(/([,.;:!?])(?=[A-Za-z])/g, '$1 ');
export const capitaliseSentences = (t) => t.replace(/(^|[.!?]\s+)([a-z])/g, (m, a, b) => a + b.toUpperCase());
export const placeholders = (t) => [...new Set(t.match(/\[[^\]\n]{1,60}\]/g) || [])];

// A request to produce new text, as opposed to moving around or editing what is already there.
export const wantsWriting = (t) => {
  const q = String(t).toLowerCase().trim();
  return q.split(/\s+/).length >= 4 && !/\b(go to|take me|where|how do i)\b/.test(q) && !/^(add|insert|replace|change)\b/.test(q) &&
    /\b(create|creaste|generate|write|draft|prepare|compose|give me|make (me )?(a|an|the)|translate|explain|summari[sz]e|rewrite|question ?paper|questions? for|questation)\b/.test(q);
};

/**
 * ctx: { page: 'app'|'verify'|..., view: 'write'|..., editor: bool }
 * Edit actions are returned as { edit: { op, ... } } and applied by the widget.
 */
export function reply(input, ctx = {}) {
  const q = ` ${String(input).toLowerCase().trim()} `;
  if (!q.trim()) return { text: 'Ask me where to go, what fits your work, or how to edit your document.', actions: [] };
  if (ctx.ai && wantsWriting(input)) return { ai: true, text: '', actions: [] };

  // ---- editing commands (only meaningful in the editor) ----
  const editing = ctx.editor;
  const rep = String(input).match(/^\s*(?:replace|change)\s+["“]?(.+?)["”]?\s+(?:with|to|by)\s+["“]?(.*?)["”]?\s*$/i);
  if (rep) return needEditor(editing, { text: `Replacing "${rep[1]}" with "${rep[2]}".`, edit: { op: 'replace', from: rep[1], to: rep[2] } });
  const heading = String(input).match(/^\s*(?:add|insert)\s+(?:a\s+)?(?:heading|title|section)\s+(.+)$/i);
  if (heading) return needEditor(editing, { text: `Adding the heading "${heading[1]}".`, edit: { op: 'heading', text: heading[1] } });
  const useTpl = q.match(/\b(?:use|open|load|start)\b.*\b(will|settlement|nda|board|results|order|circular|tender|offer|salary|policy|exam|question paper|press|research|letter|emergency|blank)\b/);
  if (useTpl) {
    const map = { will: 'will', settlement: 'nda', nda: 'nda', board: 'board-minutes', results: 'results', order: 'office-order', circular: 'office-order', tender: 'tender', offer: 'offer', salary: 'offer', policy: 'policy', exam: 'exam', 'question paper': 'exam', press: 'press', research: 'research', letter: 'letter', emergency: 'access', blank: 'blank' };
    const id = map[useTpl[1]];
    return { text: `Opening the ${useTpl[1]} template in the editor.`, actions: [{ label: 'Open it', tpl: id }], auto: { tpl: id } };
  }
  const simple = [
    [/\b(insert|add)\b.*\bdate\b/, 'date', 'Inserted today\'s date at the cursor.'],
    [/\b(insert|add)\b.*\bsignature\b/, 'sign', 'Added a signature block.'],
    [/\b(insert|add)\b.*\btable\b/, 'table', 'Added a 3×3 table.'],
    [/\b(make it )?formal\b|\bprofessional tone\b/, 'formal', ''],
    [/\b(fix|clean)\b.*\b(spac|punctuation)/, 'spacing', ''],
    [/\bcapitali[sz]e\b/, 'capitalise', ''],
    [/\b(placeholders?|blanks?|unfilled|missing fields?|what.*fill)\b/, 'placeholders', ''],
    [/\b(word count|how many words|count words|length)\b/, 'count', ''],
    [/\b(upper ?case|all caps)\b/, 'upper', 'Made the selection upper case.'],
    [/\blower ?case\b/, 'lower', 'Made the selection lower case.'],
    [/\bbold\b/, 'bold', 'Toggled bold on the selection.'],
    [/\bitalic/, 'italic', 'Toggled italic on the selection.'],
    [/\bunderline\b/, 'underline', 'Toggled underline on the selection.'],
    [/\b(bullet|bulleted list)\b/, 'bullets', 'Toggled bullets.'],
    [/\b(numbered list|numbering)\b/, 'numbers', 'Toggled numbering.'],
    [/\bcent(er|re)\b/, 'center', 'Centred the paragraph.'],
    [/\bundo\b/, 'undo', 'Undone.'],
    [/\bredo\b/, 'redo', 'Redone.'],
    [/\b(download|export|save as)\b.*\b(word|docx?)\b/, 'docx', 'Downloading a Word file.'],
    [/\b(print|pdf)\b/, 'print', 'Opening the print dialog — choose "Save as PDF" to get a PDF.'],
  ];
  if (editing || /\b(insert|add|replace|formal|spacing|placeholder|word count|bold|italic|uppercase|lowercase|undo)\b/.test(q)) {
    for (const [re, op, text] of simple) if (re.test(q)) return needEditor(editing, { text, edit: { op } });
  }
  if (/\b(edit|editing|format|help me write|what can you do)\b/.test(q) && editing) return { text: EDIT_HELP, actions: [] };

  if (!ctx.ai && wantsWriting(input)) return { text: 'AI writing is not switched on for this site yet. I can open a template you can fill in.', actions: [{ label: 'Open the editor', go: '/app#write' }, { label: 'Question paper template', tpl: 'exam' }] };

  // ---- who you are ----
  for (const r of ROLES) if (r.re.test(q)) {
    return { text: `For ${r.who}: ${r.note} Start from a template, write it, then lock it in one click.`, actions: r.tpls.map(([id, label]) => ({ label: `Write: ${label}`, tpl: id })) };
  }
  // ---- navigation ----
  const wantsGo = /\b(go|open|take me|show|where|navigate|how do i|how to|find)\b/.test(q);
  const pages = PAGES.filter((p) => p.re.test(q));
  if (pages.length && (wantsGo || !FAQ.some((f) => f.re.test(q)))) {
    return { text: pages.length === 1 ? `Here is ${pages[0].label}.` : 'These pages match:', actions: pages.slice(0, 3).map((p) => ({ label: p.label, go: p.go })) };
  }
  for (const f of FAQ) if (f.re.test(q)) return { text: f.text, actions: [] };
  if (/\b(hi|hello|hey|namaste|vanakkam)\b/.test(q)) return greeting(ctx);
  if (/\b(help|what can|menu|options)\b/.test(q)) return greeting(ctx);
  if (ctx.ai) return { ai: true, text: '', actions: [] };
  return { text: 'I did not catch that. Try "I am a teacher", "take me to lock a file", "how does split work", or, in the editor, "replace draft with final".', actions: [{ label: 'Write a document', go: '/app#write' }, { label: 'Lock a file', go: '/app#seal' }] };
}

function needEditor(editing, r) {
  if (editing) return { text: r.text, actions: [], edit: r.edit };
  return { text: 'That is an editing command. Open the editor first, then ask again.', actions: [{ label: 'Open the editor', go: '/app#write' }] };
}

export function greeting(ctx = {}) {
  const base = 'Hi — I can take you anywhere in Sealed, suggest the right setup for your work, and edit your document.';
  return {
    text: ctx.editor ? `${base} ${EDIT_HELP}` : `${base} Tell me what you do, e.g. "I work in HR" or "I am a lawyer".`,
    actions: ctx.editor
      ? [{ label: 'Find placeholders', say: 'find placeholders' }, { label: 'Make it formal', say: 'make it formal' }, { label: 'Word count', say: 'word count' }]
      : [{ label: 'I am a teacher', say: 'I am a teacher' }, { label: 'I work at a company', say: 'I work at a company' }, { label: 'I am a lawyer', say: 'I am a lawyer' }, { label: 'Write a document', go: '/app#write' }],
  };
}
