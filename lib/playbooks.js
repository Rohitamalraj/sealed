// Ready-made setups for the people who actually have documents that must not open early.
// Each one fills the whole form: the name, whether the key is split, how it unlocks, how many
// people must agree, and what to call them. The point is that nobody has to work out from a
// blank form whether their situation needs a time lock or K-of-N key holders -- the choice is
// already made for their job, and the reason is written next to it.
//
// mode:   'single' one recipient, or 'split' the key divided between holders
// unlock: 'time'   opens at a moment, or 'merge' opens only when enough parts are merged
// leadMinutes: how far ahead to set the clock by default (null for merge, which has no clock)

export const SECTORS = [
  { id: 'business', name: 'Company and finance' },
  { id: 'government', name: 'Government and public bodies' },
  { id: 'legal', name: 'Legal' },
  { id: 'hr', name: 'HR and people' },
  { id: 'education', name: 'Education' },
  { id: 'media', name: 'Media and research' },
  { id: 'personal', name: 'Personal and family' },
];

export const PLAYBOOKS = [
  // ---- Company and finance ----
  {
    id: 'results', sector: 'business', role: 'Company secretary / Investor relations',
    title: 'Quarterly results, until the market opens',
    label: 'Q results announcement',
    mode: 'single', unlock: 'time', leadMinutes: 60,
    why: 'Price-sensitive, and the release moment is fixed by the exchange. One recipient, one moment, and any attempt before it is on the public record — which is exactly what a regulator asks you to show.',
  },
  {
    id: 'board', sector: 'business', role: 'Board secretary',
    title: 'Board papers, released to directors together',
    label: 'Board pack',
    mode: 'split', unlock: 'merge', k: 3, n: 5,
    holders: ['Chair', 'Chief executive', 'Finance director', 'Senior independent director', 'Company secretary'],
    why: 'No single director, and no administrator, can read the pack alone. Three of the five have to act, so an early leak needs a conspiracy rather than one careless laptop.',
  },
  {
    id: 'merger', sector: 'business', role: 'Corporate development',
    title: 'Merger terms, until both sides sign off',
    label: 'Merger agreement — final terms',
    mode: 'split', unlock: 'merge', k: 2, n: 2,
    holders: ['Our side', 'Their side'],
    why: 'Neither party can open it without the other. There is no deadline to miss and nothing to trust us with: the file opens the moment both parts are merged, and not before.',
  },
  {
    id: 'audit', sector: 'business', role: 'Internal audit',
    title: 'Audit findings, until the committee meets',
    label: 'Internal audit report',
    mode: 'split', unlock: 'time', k: 2, n: 3, leadMinutes: 1440,
    holders: ['Audit committee chair', 'Chief financial officer', 'Head of internal audit'],
    why: 'The findings reach the committee, not the people they are about. After the meeting time, two of three must agree — so the subject of an audit cannot quietly open it first.',
  },

  // ---- Government and public bodies ----
  {
    id: 'order', sector: 'government', role: 'Government officer',
    title: 'Government order, effective from a stated time',
    label: 'Office order',
    mode: 'single', unlock: 'time', leadMinutes: 720,
    why: 'An order that takes effect at a stated hour should not circulate before it. Each department gets its own copy, so if one appears early you can tell which office it came from.',
  },
  {
    id: 'tender', sector: 'government', role: 'Procurement officer',
    title: 'Tender bids, until the opening ceremony',
    label: 'Tender bid',
    mode: 'split', unlock: 'time', k: 2, n: 3, leadMinutes: 2880,
    holders: ['Procurement officer', 'Finance observer', 'Independent witness'],
    why: 'The classic sealed-bid rule, enforced by a program instead of a locked cupboard. Two of three officials must be present after the closing time, and every early attempt is permanently recorded.',
  },
  {
    id: 'policy', sector: 'government', role: 'Policy adviser',
    title: 'Policy draft out for comment',
    label: 'Draft policy — for comment',
    mode: 'single', unlock: 'time', leadMinutes: 1440,
    why: 'Consultees each get a differently worded copy. If a draft reaches the press before publication, the leak-tracing tool tells you which consultee it came from.',
  },
  {
    id: 'budget', sector: 'government', role: 'Finance ministry',
    title: 'Budget papers, until the speech',
    label: 'Budget papers',
    mode: 'split', unlock: 'time', k: 3, n: 5, leadMinutes: 4320,
    holders: ['Finance secretary', 'Budget director', 'Press officer', 'Printing supervisor', 'Chief economic adviser'],
    why: 'The UK budget leaked 40 minutes early in 2025 because someone changed a web address. Here the time is checked by a validator, not a web server, and no one official can release it alone.',
  },

  // ---- Legal ----
  {
    id: 'judgment', sector: 'legal', role: 'Court registrar',
    title: 'Reserved judgment, until it is handed down',
    label: 'Reserved judgment',
    mode: 'split', unlock: 'time', k: 2, n: 3, leadMinutes: 1440,
    holders: ['Registrar', 'Presiding judge', 'Court IT officer'],
    why: 'A draft ruling leaked in 2022 and nearly 100 staff were questioned; the leaker was never found. Here each copy is traceable and each attempt is signed, so the investigation is a database query.',
  },
  {
    id: 'will', sector: 'legal', role: 'Solicitor / Notary',
    title: 'Will, read only when the executors agree',
    label: 'Last will and testament',
    mode: 'split', unlock: 'merge', k: 2, n: 3,
    holders: ['Executor', 'Solicitor', 'Second executor'],
    why: 'A will has no deadline — it opens when the executors act, which is what a death is. Two of three must merge their parts, so neither the family nor the firm can read it alone.',
  },
  {
    id: 'settlement', sector: 'legal', role: 'Litigation solicitor',
    title: 'Settlement terms, until both parties are ready',
    label: 'Settlement agreement',
    mode: 'split', unlock: 'merge', k: 2, n: 2,
    holders: ['Claimant side', 'Respondent side'],
    why: 'Confidential terms that only become readable when both sides agree to open them. If talks collapse, nobody ever sees them.',
  },

  // ---- HR and people ----
  {
    id: 'salary', sector: 'hr', role: 'HR manager',
    title: 'Salary letters, until review day',
    label: 'Salary review letter',
    mode: 'single', unlock: 'time', leadMinutes: 1440,
    why: 'Each person gets their own letter at the same moment. A manager who opens one early leaves a permanent record of having done so, which is usually enough to stop it.',
  },
  {
    id: 'restructure', sector: 'hr', role: 'HR director',
    title: 'Restructure plan, until it is announced',
    label: 'Organisational restructure plan',
    mode: 'split', unlock: 'time', k: 2, n: 3, leadMinutes: 2880,
    holders: ['HR director', 'Chief executive', 'Legal counsel'],
    why: 'The most damaging document in any company to leak early. Two of three signatories, and the attempt log shows exactly who tried and when.',
  },
  {
    id: 'grievance', sector: 'hr', role: 'HR / Compliance',
    title: 'Grievance report, for the panel only',
    label: 'Grievance investigation report',
    mode: 'split', unlock: 'merge', k: 2, n: 3,
    holders: ['Panel chair', 'HR representative', 'Employee representative'],
    why: 'Opens only when the panel convenes, never on a date someone can bring forward. The employee representative holds a real part, so the process is verifiably fair rather than just stated to be.',
  },

  // ---- Education ----
  {
    id: 'exam', sector: 'education', role: 'Examinations officer',
    title: 'Exam paper, until the exam begins',
    label: 'Question paper',
    mode: 'split', unlock: 'time', k: 2, n: 3, leadMinutes: 1440,
    holders: ['Chief invigilator', 'Centre superintendent', 'Board observer'],
    why: 'Each centre gets a differently ordered paper, so a leak points to its centre. Two of three officials must agree after the start time — a photographed paper on WhatsApp has an origin.',
  },
  {
    id: 'results-school', sector: 'education', role: 'Registrar',
    title: 'Student results, until publication',
    label: 'Examination results',
    mode: 'single', unlock: 'time', leadMinutes: 720,
    why: 'Results that must appear for everyone at once. Staff cannot preview them, and if someone tries, the attempt is on the record.',
  },
  {
    id: 'thesis', sector: 'media', role: 'Research supervisor',
    title: 'Research under embargo, until publication',
    label: 'Research paper — under embargo',
    mode: 'single', unlock: 'time', leadMinutes: 4320,
    why: 'Priority disputes turn on who had what when. The fingerprint and the time are recorded on a public chain, so the claim is checkable by anyone, years later.',
  },

  // ---- Media and research ----
  {
    id: 'embargo', sector: 'media', role: 'Press officer',
    title: 'Press release, under embargo',
    label: 'Press release — embargoed',
    mode: 'single', unlock: 'time', leadMinutes: 180,
    why: 'Every journalist gets a differently worded copy. An embargo break stops being an argument about trust and becomes a question you can answer.',
  },
  {
    id: 'trial', sector: 'media', role: 'Clinical trial coordinator',
    title: 'Trial results, until the blind is broken',
    label: 'Clinical trial results',
    mode: 'split', unlock: 'merge', k: 3, n: 4,
    holders: ['Principal investigator', 'Independent statistician', 'Ethics observer', 'Sponsor representative'],
    why: 'Unblinding should need several independent people, and should be provable afterwards. Three of four must merge their parts, and the merge itself is a signed transaction.',
  },

  // ---- Personal and family ----
  {
    id: 'letter', sector: 'personal', role: 'Anyone',
    title: 'A letter for a future date',
    label: 'A letter to open later',
    mode: 'single', unlock: 'time', leadMinutes: 1440,
    why: 'A birthday, a graduation, a message left for someone. The simplest case, and the one that explains the idea in a sentence.',
  },
  {
    id: 'credentials', sector: 'personal', role: 'Anyone',
    title: 'Emergency access, held by people you trust',
    label: 'Emergency access notes',
    mode: 'split', unlock: 'merge', k: 2, n: 3,
    holders: ['Family member', 'Close friend', 'Solicitor'],
    why: 'What your family needs if something happens to you, which no single one of them can read today. Two of the three have to agree, so it survives losing any one of them.',
  },
];

/** Playbooks for one sector, in the order they are written. */
export const bySector = (sector) => PLAYBOOKS.filter((p) => p.sector === sector);

/** The form values one playbook sets, with the defaults a split setup needs. */
export function formValues(p) {
  const split = p.mode === 'split';
  return {
    label: p.label,
    mode: p.mode,
    unlock: p.unlock,
    n: split ? (p.n ?? 3) : 0,
    k: split ? (p.k ?? 2) : 0,
    holders: split ? (p.holders || []).slice(0, p.n ?? 3) : [],
    leadMinutes: p.unlock === 'merge' ? null : (p.leadMinutes ?? 1440),
  };
}
