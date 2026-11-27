<p align="center"><img src="brand/banner.png" alt="Sealed banner" width="100%"></p>

# Sealed: Complete Project Report

**Files that open on time.** Lock any important document (a contract, a government order, company results, a tender bid, a will or an exam paper) so that nobody can open it before the right moment, not even the person who locked it. Every rule runs in a Solana program, and every attempt is recorded in public.

| | |
|---|---|
| Source code | https://github.com/Rohitamalraj/sealed |
| Network | Solana devnet |
| Program | see [`SEALED-DEPLOYMENT.json`](SEALED-DEPLOYMENT.json) and the [README](../README.md#solana-proof) |
| Hosting | Runs locally; Vercel (functions), Vercel Blob and Upstash Redis are supported |

---

## 1. The problem

Important documents must often stay closed until a fixed moment, in every field:

| Field | Documents |
|---|---|
| Companies | Quarterly results, merger and acquisition plans, board papers, salary letters, product launches |
| Government | Orders, budget reports, policy papers, tender bids |
| Legal | Contracts, court rulings, settlement terms |
| Families | Wills, time capsules |
| Education and hiring | Exam papers, recruitment tests, results |
 Today, whoever holds the file can open it early, and afterwards nobody can prove who did what, or when.

Real cases of documents opened or leaked early:

| Event | What happened |
|---|---|
| NEET-UG 2026, India | The exam for about 22.79 lakh students was cancelled after the paper leaked on WhatsApp and Telegram |
| UGC-NET 2024, India | Cancelled a day later after reports the paper was sold online |
| UK Budget report, 2025 | Could be opened about 40 minutes early by changing a web address; opened over 24,000 times |
| US Supreme Court, 2022 | A draft ruling leaked; nearly 100 staff questioned, the leaker never found |

## 2. The solution in one paragraph

The file is encrypted in the owner's browser (AES-256-GCM), so the server only ever stores scrambled bytes. The owner chooses **who it is for** (one person, or split between several people) and **how it unlocks** (on a date and time, or only when enough key parts are merged). A Solana program enforces the rule: it refuses every early or unauthorised attempt and writes each attempt to a public log that cannot be deleted. When the rule is met, the key is released and the file is decrypted on the receiver's device. A fingerprint (SHA-256) recorded at locking time proves the opened file is the original.

---

## 3. Features

### 3.1 Lock a file

The flow follows three questions:

1. **Choose any file:** photo, video, audio, document or anything else, up to 100 MB (10 MB on Free).
2. **Who is it for?**
   - **One person:** a private link.
   - **Split between several people:** the key is split into parts with Shamir secret sharing, one part per person (2 to 20). The owner picks how many must agree, for example 2 of 3.
3. **How does it unlock?**
   - **On a date and time:** nobody can open it before then.
   - **Only when the parts are merged:** no time limit; it opens as soon as enough parts are merged.

| Who | Unlock | How it is enforced |
|---|---|---|
| One person | Date and time | `single` mode: opens by itself at the time |
| One person | Merge | 2-of-2 split: the sender keeps part 1, the receiver gets part 2 |
| Several people | Date and time | K-of-N split: after the time, K people must say yes |
| Several people | Merge | K-of-N split: opens as soon as K parts are merged |

Optional settings: alerts by email or WhatsApp number, and an allow-list of Solana wallets that may open the file.

After locking, the owner gets the share link (copy, WhatsApp, email, QR code), one private link per trusted person, and a link to the real Solana transaction.

### 3.2 Opening page (`/s/<id>`)

- A live countdown, or for merge-only files a parts counter ("0 / 2").
- **Open file** asks the program. Too early: refused, recorded on Solana, and the owner is alerted with the time, device and rough location (exact location only if the visitor ticks a box).
- Time-only files open by themselves when the time comes.
- After opening, the file is checked against its fingerprint ("this is the same file that was locked") and shown in the page (text, image, PDF, video, audio) or downloaded.
- A tampered stored file is refused and an alert is recorded.
- Public record of every attempt for that file.

### 3.3 Trusted person page (`/h/<id>#secret`)

- The person's encrypted key part travels in the link fragment (never sent to the server).
- **Say yes** (time mode) or **Merge my part** (merge mode). The part is checked against its commitment stored on Solana.
- People can use their own Solana wallet, or a wallet the app creates and funds for them inside the link.
- Early or wrong attempts are refused and recorded.

### 3.4 My files: cancel or replace

- Every file locked on this device, with countdowns, progress and alerts.
- **Cancel:** the escrowed key is destroyed and the cancellation is recorded on Solana; the file can never be opened.
- **Replace with a new version:** locks the new file, then cancels the old one.

### 3.5 Live chat (two people, like WhatsApp)

- Start a chat with a name and get an invite link. Only the first person who opens it can join; a third person is refused.
- **End-to-end encrypted:** the AES-256 key lives only in the invite link fragment. The server stores ciphertext it cannot read.
- WhatsApp-style interface: ✓ sent, ✓✓ delivered, blue ✓✓ read, "typing…", "online", "last seen".
- Send text, photos, videos, audio, documents (up to 25 MB, encrypted before upload) and **voice notes** (tap the mic).
- **⏱ Sealed until a time:** the receiver sees a locked bubble with a countdown; the server withholds the message until then.
- **① View once:** opened a single time, then deleted from the server; the sender sees "Opened".
- Updates arrive every 1.5 s (Vercel has no WebSockets).

### 3.6 One-time secret links

A one-way message or file that opens at a time, optionally view once and limited to one wallet. Recorded on Solana. Found under the chat tab.

### 3.7 Question papers and leak tracing (one use case among many)

- Paste questions; Sealed makes one version per exam centre (same questions, different order and wording) plus a fairness check.
- Each version is locked to open at the exam time in its own centre.
- If a paper leaks (retyped or pasted), **Find which centre** compares order and wording: for example "Centre 2, 86% confidence, based on 29 clues". With too little text it says so instead of guessing.
- The report can be downloaded and its fingerprint recorded on Solana. Works offline, with no AI service.

### 3.8 Plans (Free and Premium, paid in SOL)

| | Free | Premium |
|---|---|---|
| Locked files | 5 per day | Unlimited |
| File size | 10 MB | 100 MB |
| Trusted people | up to 3 | up to 20 |
| Chat, secret links, alerts, proof page | Yes | Yes |

Premium is the program's `subscribe(months)` instruction with exactly price x months; renewals stack. One wallet signature proves the address, the server reads the plan account on Solana, and the browser gets a signed 24-hour pass. Wallets: Phantom or Solflare. The price is stored in the program's config account (0.1 SOL per month by default).

### 3.9 Check a file and Proof

- **Check a file (`/verify`):** paste a link (and optionally a downloaded copy) to see the public record and confirm the file was not changed. It reads Solana directly.
- **Proof (`/proof`):** live counts from the program, the deployment transactions, and the most recent real transactions, each linked to Solana Explorer.

### 3.10 Landing page

An editorial design (off-white, large light headlines, mono labels, black pill buttons), inspired by the layout and type of a reference template, with no copied branding:

- **Hero:** a 3D paper animation in six steps (written → sealed → encrypted → split into 3 → merged → decrypted and opened), with mouse parallax and a rotating headline ("Sealed until the signing / the tender / the launch / the hearing / the results").
- **Watch how it works:** an 8-chapter 3D story with captions and chain "blocks". A person writes a paper, it is sealed, path A opens by time (with an early attempt refused), path B splits and merges, and two phones exchange encrypted chat messages and files.
- The page leads with every field (contracts, government orders, company results, tender bids, merger plans, court rulings, wills, exam papers); the chat illustration shows a legal team sending a merger agreement.
- Live numbers ticker, capabilities, a dark "how it works" section with a chat animation, a live public-record panel, big live numbers, security cards, real leak events, a use-case marquee, guarantees and honest limits, and a call to action.

---

## 4. Architecture

```
Browser (the only place files and keys are readable)
  ├─ AES-256-GCM encryption, SHA-256 fingerprint, Shamir split  (lib/sealcrypto.js)
  ├─ Trusted people sign with their own key or an app-made one   (Ed25519 / @solana/web3.js)
  └─ Chat: AES-256-GCM with a key that exists only in the link   (public/chat-store.js)
        │
        ▼  ciphertext only
Server (Node.js; Vercel functions in production)   server/index.js
  ├─ Stores ciphertext: local disk, or Vercel Blob (browser uploads directly)
  ├─ Records: local files, or Upstash Redis (kv)
  ├─ Escrows the key for time-only files (encrypted with SEAL_ESCROW_SECRET)
  ├─ Rate limits, Free/Premium limits, alerts, chat relay
  └─ Operator wallet signs program instructions
        │
        ▼
Solana devnet
  └─ Sealed program   create_seal · release_part · request_open · record_alert · subscribe
```

### 4.1 The program (`solana/programs/sealed`, Rust, Anchor 1.1)

| Instruction | What it does |
|---|---|
| `initialize` | Upgrade authority only, once. Sets the owner, first operator and Premium price |
| `create_seal`, `add_holders` | Operator only. Stores file hash, unlock time, mode (`single` / `split`), holders, part commitments, K and N |
| `release_part` | A holder releases their part. Status `released`, `early`, `not_holder`, `already_released`, `bad_commitment`, `single_mode` or `incomplete` |
| `request_open` | Status `early`, `awaiting_parts`, `open` or `incomplete` |
| `record_alert` | Operator only. Stores an alert fingerprint (no personal data) |
| `subscribe` | Pays exactly price x months to the owner; 1 to 12 months; renewals stack |
| `add_operator`, `remove_operator`, `set_price` | Owner only |

Accounts (program-derived): `Config` (`"config"`), one `Seal` per file (`"seal"`, id), one `Plan` per buyer (`"plan"`, wallet).

Refusals are logged instead of failing the transaction, so every attempt leaves a public record. The log lives in the seal account (64 entries per file; later attempts are counted in `dropped_logs`), and the caller pays the small rent for the entry they add.

### 4.3 Server API (main routes)

| Route | Purpose |
|---|---|
| `POST /api/seals` | Lock a file (direct body, or a Blob URL on Vercel) |
| `GET /api/seals/:id` | Public details plus on-chain state |
| `POST /api/seals/:id/open` | Ask the program; returns the key when open |
| `POST /api/seals/:id/parts` | Store a released part |
| `POST /api/seals/:id/alerts`, `GET …/alerts` | Record and read alerts |
| `POST /api/seals/:id/cancel` | Owner cancels |
| `GET /api/seals/:id/log`, `…/file`, `…/challenge` | Public log, ciphertext, wallet sign-in challenge |
| `POST /api/upload` | Vercel Blob client-upload token |
| `/api/chat`, `/api/chat/:id/{join,messages,state,files}` | Live chat |
| `/api/plan`, `/api/plan/challenge`, `/api/plan/pass` | Plans and the Premium pass |
| `/api/config`, `/api/chain`, `/api/activity`, `/api/accounts/:id` | Settings, program status, public activity, wallet lookup |

Pages: `/`, `/app`, `/s/:id`, `/h/:id`, `/c/:id`, `/verify`, `/proof`.

### 4.4 Security choices

- Files and chat messages are encrypted in the browser; the server never sees plaintext.
- Key parts and chat keys travel in URL fragments (`#…`), which browsers never send to servers.
- Strict Content-Security-Policy (no inline scripts; connections only to our origin, the Solana RPC endpoints and Blob storage), `frame-ancestors 'none'`, no referrer.
- Wallet-signed proofs with one-time challenges for allow-listed opening and Premium.
- Rate limits shared across serverless instances through Redis.

---

## 5. Technology

| Area | Used |
|---|---|
| On-chain program | Rust, Anchor 1.1.2, Solana CLI 3.1 |
| Server | Node.js 22+, plain `http` (no framework) |
| Solana client | @solana/web3.js 1.98.4 with a small shared decoder (`lib/solana.js`); Phantom or Solflare |
| Crypto | WebCrypto AES-256-GCM, SHA-256, Ed25519, shamir-secret-sharing 0.0.4 |
| Storage | Disk and memory locally; Vercel Blob and Upstash Redis when hosted |
| Front end | Plain HTML, CSS and JavaScript modules; canvas and CSS 3D animations |
| Tests | node:test, Rust unit tests, Playwright |

---

## 6. Test results

Run on 28 November 2026. "Local validator" means `solana-test-validator`: a real Solana node on the development machine.

| Suite | Command | Result | Where |
|---|---|---|---|
| Unit | `npm test` | **34 passed** | no chain |
| Program rules | `npm run program:test` | **6 passed** | no chain |
| Program behaviour | `npm run test:chain -- --fill-log` | **15 / 15** local validator, **14 / 14** devnet | local validator, devnet |
| HTTP access and Premium | `npm run test:access` | **22 / 22 passed** | local validator, devnet |
| Browser, offline | `npm run test:browser` | **3 passed** | no chain |
| Browser, end to end | `npm run test:e2e` | **passed**: lock 2-of-3, refuse early, release, open, auto-open, tamper | local validator |

---

## 7. Proof: real transactions

Devnet transactions are listed in the [README](../README.md#solana-proof).

## 8. Honest limits

| Area | Limit |
|---|---|
| Trust | If our service and enough trusted people collude, they could open a file early. For time-only files the service holds the key until the time |
| Original | The person who locks a file already has the original. Once opened, someone can still photograph it |
| Merge only | The program needs a future time, so merge-only files accept parts about 45 seconds after locking |
| Chat | Two people per chat; anyone given the invite link before the second person joins could join instead. "Sealed until" and view once in chat are enforced by the server, not on chain; chat messages are not written to Solana |
| Chat files | View once deletes the message; the encrypted file stays in storage but cannot be read without the chat key |
| Location | Rough location comes from the internet connection and can be wrong |
| Network | Devnet only; payments are in devnet SOL |
| Not built | Leak tracing from photos (OCR), AI features, mainnet, payment with other tokens |

---

## 9. Open items

| Item | What to do |
|---|---|
| Demo video | Not recorded yet (`npm run demo:video`) |
| Hosted copy | Set the Solana variables on the host and redeploy |

---

## 10. Brand

| File | What it is |
|---|---|
| `public/logo.svg` | The logo (also the browser icon): a document wrapped in a orange seal band, a padlock with a clock face, and a record bar of linked blocks |
| `docs/brand/banner.png` | 1280 × 640 banner (README header and GitHub social preview) |
| `docs/brand/banner.html` | Banner source; re-render with `node scripts/render-brand.js` |
| `docs/brand/logo-512.png` | 512 px PNG of the logo |

## 11. Repository structure

```
solana/programs/sealed/      The Anchor program + rule unit tests
lib/solana.js                Program client shared by server and browser
server/index.js              HTTP server, routes, security headers
server/sealChain.js          Operator wallet, Solana reads and writes
server/sealStore.js          Disk or cloud storage, activity log
server/chat.js               Two-person encrypted chat rules
server/plans.js              Free / Premium limits and pass
server/solanaAuth.js, kv.js, alerts.js
lib/sealcrypto.js, lib/exam.js   Shared crypto and exam logic
client/                      Bundled browser code (sealed.js, wallet.js)
public/                      Pages: landing, app, open, trusted person, chat, check, proof
                             hero-anim.js (3D hero), story.js (3D story), chat-ui.js, ...
scripts/                     Deploy, upgrade, price, live tests, demo recorder
tests/                       Unit tests and Playwright browser tests
docs/SEALED-DEPLOYMENT.json  Deployment record
api/index.js, vercel.json    Vercel entry
```

---

## 12. How to run

```
npm install
npm run build
npm start                    # http://localhost:8787 (needs .env)
npm test                     # unit tests
npm run test:browser         # offline browser tests
npm run test:e2e             # live end to end on the configured cluster
npm run test:chat <url>      # two-person chat on a running site
npm run demo:video           # narrated demo + full UI check
```

`.env` holds the program id, operator key, RPC URLs, storage tokens and limits. It is never committed.
