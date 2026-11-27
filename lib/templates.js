// Starter documents for the editor. Each one is linked to the lock setup in playbooks.js that
// fits it, so "Lock this document" picks the right recipients and unlock rule automatically.
// [Square brackets] mark what the writer must fill in.

const today = () => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

export const TEMPLATES = [
  { id: 'blank', sector: 'any', title: 'Blank document', playbook: null, html: () => '<h1>Untitled document</h1><p></p>' },

  { id: 'board-minutes', sector: 'business', title: 'Board resolution', playbook: 'board', html: () => `
<h1>Resolution of the Board of Directors</h1>
<p><b>Company:</b> [Company name] &nbsp; <b>Date:</b> ${today()} &nbsp; <b>Meeting no.:</b> [00]</p>
<h2>Present</h2><ul><li>[Chair]</li><li>[Chief executive]</li><li>[Finance director]</li></ul>
<h2>Resolutions</h2>
<ol><li>RESOLVED that [describe the decision].</li><li>RESOLVED that [the officer] is authorised to [action].</li></ol>
<h2>Votes</h2>
<table><tr><th>Director</th><th>For</th><th>Against</th><th>Abstain</th></tr><tr><td>[Name]</td><td>✓</td><td></td><td></td></tr></table>
<p>Signed: ____________________ &nbsp; Chair</p>` },

  { id: 'results', sector: 'business', title: 'Quarterly results announcement', playbook: 'results', html: () => `
<h1>[Company] — Results for the quarter ended [date]</h1>
<p><i>Embargoed until [time, date]. Price-sensitive information.</i></p>
<h2>Highlights</h2><ul><li>Revenue of [amount], up [x]% year on year</li><li>Operating profit of [amount]</li><li>[Key event]</li></ul>
<h2>Chief executive's statement</h2><p>[Statement]</p>
<h2>Financial summary</h2>
<table><tr><th>Measure</th><th>This quarter</th><th>Same quarter last year</th></tr><tr><td>Revenue</td><td></td><td></td></tr><tr><td>Operating profit</td><td></td><td></td></tr></table>` },

  { id: 'office-order', sector: 'government', title: 'Office order / circular', playbook: 'order', html: () => `
<p style="text-align:center"><b>[NAME OF DEPARTMENT]</b><br>[Address]</p>
<p><b>No.:</b> [Ref/2026/00] &nbsp;&nbsp; <b>Dated:</b> ${today()}</p>
<h1 style="text-align:center">OFFICE ORDER</h1>
<p><b>Subject:</b> [Subject of the order]</p>
<ol><li>[First direction.]</li><li>[Second direction.]</li><li>This order comes into force with effect from [date].</li></ol>
<p style="text-align:right">([Name])<br>[Designation]</p>
<p><b>Copy to:</b></p><ul><li>[Office 1]</li><li>[Office 2]</li></ul>` },

  { id: 'tender', sector: 'government', title: 'Tender bid', playbook: 'tender', html: () => `
<h1>Bid for Tender No. [000/2026]</h1>
<p><b>Bidder:</b> [Company name] &nbsp; <b>Submitted:</b> ${today()}</p>
<h2>1. Technical proposal</h2><p>[Scope, method and timeline.]</p>
<h2>2. Price schedule</h2>
<table><tr><th>Item</th><th>Qty</th><th>Unit price</th><th>Total</th></tr><tr><td>[Item]</td><td></td><td></td><td></td></tr></table>
<h2>3. Declarations</h2><p>We confirm this bid is valid for [90] days from the closing date.</p>
<p>Authorised signatory: ____________________</p>` },

  { id: 'will', sector: 'legal', title: 'Last will and testament', playbook: 'will', html: () => `
<h1 style="text-align:center">Last Will and Testament</h1>
<p>I, [full name], of [address], declare this to be my last will, and revoke all earlier wills.</p>
<h2>1. Executors</h2><p>I appoint [name] and [name] as my executors.</p>
<h2>2. Gifts</h2><ol><li>I give [item or sum] to [beneficiary].</li><li>I give the rest of my estate to [beneficiary].</li></ol>
<h2>3. Guardians</h2><p>[If applicable.]</p>
<p>Signed on ${today()}: ____________________</p>
<p>Witness 1: ____________________ &nbsp; Witness 2: ____________________</p>` },

  { id: 'nda', sector: 'legal', title: 'Settlement / confidentiality agreement', playbook: 'settlement', html: () => `
<h1>Settlement Agreement</h1>
<p>This agreement is made on ${today()} between <b>[Party A]</b> and <b>[Party B]</b>.</p>
<h2>1. Background</h2><p>[Short description of the dispute.]</p>
<h2>2. Terms</h2><ol><li>[Party A] shall pay [amount] by [date].</li><li>Both parties release all claims relating to [matter].</li><li>The terms of this agreement are confidential.</li></ol>
<table><tr><th>For [Party A]</th><th>For [Party B]</th></tr><tr><td>Signature:<br><br></td><td>Signature:<br><br></td></tr></table>` },

  { id: 'offer', sector: 'hr', title: 'Salary / offer letter', playbook: 'salary', html: () => `
<p>${today()}</p><p>Dear [Employee name],</p>
<h1>Your salary review</h1>
<p>Following this year's review, your annual salary will change from <b>[old amount]</b> to <b>[new amount]</b>, effective [date].</p>
<ul><li>Bonus: [details]</li><li>Other changes: [details]</li></ul>
<p>Please treat this letter as confidential.</p>
<p>Yours sincerely,<br>[Name]<br>[HR Manager]</p>` },

  { id: 'policy', sector: 'hr', title: 'HR policy', playbook: 'restructure', html: () => `
<h1>[Policy name]</h1>
<p><b>Version:</b> 1.0 &nbsp; <b>Effective:</b> [date] &nbsp; <b>Owner:</b> [HR]</p>
<h2>1. Purpose</h2><p>[Why this policy exists.]</p>
<h2>2. Scope</h2><p>[Who it applies to.]</p>
<h2>3. Policy</h2><ol><li>[Rule]</li><li>[Rule]</li></ol>
<h2>4. Responsibilities</h2><ul><li>Managers: [ ]</li><li>Employees: [ ]</li></ul>` },

  { id: 'exam', sector: 'education', title: 'Question paper', playbook: 'exam', html: () => `
<p style="text-align:center"><b>[School / Board name]</b></p>
<h1 style="text-align:center">[Subject] — [Class]</h1>
<p><b>Time:</b> [3 hours] &nbsp;&nbsp; <b>Maximum marks:</b> [80]</p>
<p><i>All questions are compulsory.</i></p>
<ol><li>[Question] <b>(2)</b><br>A) [ ] &nbsp; B) [ ] &nbsp; C) [ ] &nbsp; D) [ ]</li><li>[Question] <b>(5)</b></li></ol>` },

  { id: 'lesson', sector: 'education', title: 'Results notice', playbook: 'results-school', html: () => `
<h1>Results — [Examination, Term]</h1>
<p>Published ${today()}.</p>
<table><tr><th>Roll no.</th><th>Name</th><th>Marks</th><th>Grade</th></tr><tr><td></td><td></td><td></td><td></td></tr></table>
<p>Queries to [contact] by [date].</p>` },

  { id: 'press', sector: 'media', title: 'Press release (embargoed)', playbook: 'embargo', html: () => `
<p><b>EMBARGOED UNTIL [00:00, date]</b></p>
<h1>[Headline]</h1>
<p><i>[City], ${today()}</i> — [Opening paragraph: who, what, when, why.]</p>
<p>[Supporting detail.]</p>
<blockquote>"[Quote]," said [name, title].</blockquote>
<p><b>Media contact:</b> [name, email, phone]</p>` },

  { id: 'research', sector: 'media', title: 'Research paper (embargoed)', playbook: 'thesis', html: () => `
<h1>[Title]</h1><p>[Authors] — [Affiliation]</p>
<h2>Abstract</h2><p>[150–250 words.]</p>
<h2>1. Introduction</h2><p></p><h2>2. Method</h2><p></p><h2>3. Results</h2><p></p><h2>4. Conclusion</h2><p></p>
<h2>References</h2><ol><li></li></ol>` },

  { id: 'letter', sector: 'personal', title: 'Letter for a future date', playbook: 'letter', html: () => `
<p>${today()}</p><p>Dear [name],</p>
<p>By the time you read this, [ ].</p>
<p>[Your message.]</p>
<p>With love,<br>[Your name]</p>` },

  { id: 'access', sector: 'personal', title: 'Emergency access notes', playbook: 'credentials', html: () => `
<h1>If something happens to me</h1>
<p>Written ${today()}.</p>
<h2>Who to call first</h2><ul><li>[Name, phone]</li></ul>
<h2>Accounts and documents</h2>
<table><tr><th>What</th><th>Where / how to access</th></tr><tr><td>[Bank]</td><td></td></tr><tr><td>[Insurance]</td><td></td></tr></table>
<h2>Wishes</h2><p>[ ]</p>` },
];

export const template = (id) => TEMPLATES.find((t) => t.id === id);
