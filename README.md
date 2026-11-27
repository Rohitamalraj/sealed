<p align="center"><img src="docs/brand/banner.png" alt="Sealed: files that open on time. Contracts, government orders, company results and more, locked until the right moment on Solana." width="100%"></p>

<h1 align="center"><img src="public/logo.svg" alt="" width="44" align="top"> Sealed</h1>

<p align="center"><b>Files that open on time, enforced on Solana.</b></p>

<p align="center">
  <a href="#solana-proof"><img src="https://img.shields.io/badge/Solana-devnet-FF6B1A?style=for-the-badge&logo=solana&logoColor=white" alt="Solana devnet"></a>
  <a href="solana/programs/sealed/src/lib.rs"><img src="https://img.shields.io/badge/Anchor-1.1.2-D14B1F?style=for-the-badge&logoColor=black" alt="Anchor 1.1.2"></a>
  <a href="#more-detail"><img src="https://img.shields.io/badge/Rust-program-111111?style=for-the-badge&logo=rust&logoColor=white" alt="Rust program"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-111111?style=for-the-badge" alt="MIT licence"></a>
</p>

**Sealed locks exam papers (or any file) until exam time, records every early attempt through the app on Solana, and helps trace a leaked copy to its likely centre.**

<p align="center">
  <a href="#demo">Demo</a> ·
  <a href="#run-it-locally">Run it</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#solana-proof">Solana proof</a> ·
  <a href="#trust-model-and-honest-limits">Trust model</a> ·
  <a href="#roadmap">Roadmap</a>
</p>

## The problem

A leaked paper can cancel an exam for everyone who sat it. With Sealed an exam authority:

1. **Makes one version per centre:** same questions and answers, different order and wording.
2. **Locks each version** until exam time. Early attempts through the app are refused, recorded on Solana, and the owner is alerted.
3. **Traces a leak:** paste the leaked text and Sealed reports the likely centre with a confidence score. It is an indication, not proof, and photographs must be retyped.

The same lock works for contracts, government orders, company results, tender bids and wills.

## Demo

| | |
|---|---|
| Live app (Solana devnet) | **https://sealedfiles.vercel.app** |
| Proof page | https://sealedfiles.vercel.app/proof |
| Video | Not recorded yet |

## Screenshots

<p align="center"><img src="docs/screenshots/leak-trace.png" alt="A retyped leaked question traced to Centre 2 with a confidence score" width="100%"></p>

<p align="center"><img src="docs/screenshots/proof.png" alt="The Proof page with live counts from the program on Solana devnet" width="100%"></p>

## Run it locally

Needs Node 22+. The tests need no keys or wallet:

```sh
git clone https://github.com/Rohitamalraj/sealed.git
cd sealed
npm ci
npm test
```

To run the full app you deploy your own copy of the program, which also needs the [Solana CLI and Rust](https://solana.com/docs/intro/installation) (inside WSL on Windows):

```sh
cp .env.example .env
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"   # paste into SEAL_ESCROW_SECRET in .env
npm run program:build
npm run program:deploy                  # shows the deployer address; fund it at https://faucet.solana.com
npm run program:deploy -- --broadcast   # deploys and writes the program id and operator key to .env
npm run dev:all                         # http://localhost:8787
```

## Tech stack

| Layer | Used |
|---|---|
| On-chain program | Rust, Anchor 1.1.2, Solana devnet |
| Client and server | JavaScript, Node.js, @solana/web3.js; Phantom or Solflare for own wallets |
| Encryption | AES-256-GCM, SHA-256, Ed25519 (WebCrypto), Shamir secret sharing |
| Storage | Local disk; Vercel Blob and Upstash Redis supported for hosting |
| Tests | node:test, Rust unit tests, Playwright |

## Architecture

Plaintext exists only in the owner's and the receiver's browsers.

<p align="center"><a href="docs/diagrams/architecture.svg"><img src="docs/diagrams/architecture.svg" alt="architecture diagram" width="100%"></a></p>

| Component | Responsibility | Source |
|---|---|---|
| Browser crypto | Encrypt, hash, split, wrap, combine, decrypt | [`lib/sealcrypto.js`](lib/sealcrypto.js) |
| Program client | Instructions, account decoding, transactions (server and browser) | [`lib/solana.js`](lib/solana.js) |
| Wallets | Phantom / Solflare signing | [`client/wallet.js`](client/wallet.js) |
| Release service | Requests, uploads, escrow, alerts, rate limits, plan limits, chat relay | [`server/index.js`](server/index.js) |
| Chain access | Operator wallet, RPC failover | [`server/sealChain.js`](server/sealChain.js) |
| Wallet proof | One-time challenges signed with Ed25519 | [`server/solanaAuth.js`](server/solanaAuth.js) |
| Storage | Disk locally; Vercel Blob and Upstash Redis when hosted | [`server/sealStore.js`](server/sealStore.js), [`server/kv.js`](server/kv.js) |

## Solana proof

<!-- proof:start -->
Every row is a real devnet transaction made by [`scripts/proof.js`](scripts/proof.js) on 2026-11-27 (file `proof-mwzetc4j`). The status column is what the program wrote in the transaction log.

| | Account | Explorer |
|---|---|---|
| Program | `7FYbVgXy7t3ghPWKYTY9wFZjWtMfPuwMbAHKPtRdS3ax` | [view](https://explorer.solana.com/address/7FYbVgXy7t3ghPWKYTY9wFZjWtMfPuwMbAHKPtRdS3ax?cluster=devnet) |
| This file's seal account | `3nd7SWTFdRVtG5UXJdrmUqg5kgaaZmep4jEUmEfA25S4` | [view](https://explorer.solana.com/address/3nd7SWTFdRVtG5UXJdrmUqg5kgaaZmep4jEUmEfA25S4?cluster=devnet) |
| Deploy transaction | | [`4yQjSwrS…tMWCW2`](https://explorer.solana.com/tx/4yQjSwrSXQ1qzS4ikEzWAokHMXy2nE1nRnXA49iMrpNNgMnQwPZ13a6v2eFuzqqxzcXNQhQU3ewCiLfFbNtMWCW2?cluster=devnet) |
| Initialize transaction | | [`23sSqoca…BYRfXx`](https://explorer.solana.com/tx/23sSqocaCrCbRfSJnhNsD7d97AY9scm59eHA3JJs8uepH9QXLYrLGHYTnaYkxgLmufjqwWWX69EtniDyu4BYRfXx?cluster=devnet) |

| Step | What happened | Program status | Transaction |
|---|---|---|---|
| 1 | File locked (hash, 3 trusted people, 2 needed, unlock time) | `created` | [`5eifNZnb…9rh2NB`](https://explorer.solana.com/tx/5eifNZnbPLxaj6afKomR7HcqvbkHV87j5KkhWwTWXn5TibtG2RKKQk8TJoXL8ZSkvhkyguMe9BiFkqyzoY9rh2NB?cluster=devnet) |
| 2 | A trusted person said yes **too early** | `early` | [`4wc5kfq1…zbBPSp`](https://explorer.solana.com/tx/4wc5kfq1UdrRr8fqMZXUPhSjRxeKCtGtoerF8pha6MDCzmE1Wsr6SfWr7gsgeTE7sSbkFV2tXaXxMEYEMUzbBPSp?cluster=devnet) |
| 3 | A stranger tried to release a part | `not_holder` | [`2T9gMYu7…Y9Rgz6`](https://explorer.solana.com/tx/2T9gMYu77hFaVLiJKSUL5S41pcT2K51Ku7nZ3vCmt2o4tivBNckdTZqXdCH9QPomwjHuheeRPfnXncRsb5Y9Rgz6?cluster=devnet) |
| 4 | Someone tried to open it **too early** | `early` | [`24qEqwZJ…oUaT2D`](https://explorer.solana.com/tx/24qEqwZJjjT7WPm8QBeWVeLXMC6cuWYQpBA6FSZ2Bny4UmpoS3rv8Z9S12p8odtbGw8Trp15AuNRs87GBwoUaT2D?cluster=devnet) |
| 5 | Alert about that attempt recorded (fingerprint only) | `recorded` | [`2W8ZnGkf…o1mZXc`](https://explorer.solana.com/tx/2W8ZnGkfigvnp4bxZquL9fo2WS5d6fpxdM9M1bkPVZZG4kvf8a3FQZUdh4ZUjbJmMdFaCT6fzoYDW69kpwo1mZXc?cluster=devnet) |
| 6 | After the time, person 1 said yes | `released` | [`2Yg8a4vw…JF2S4g`](https://explorer.solana.com/tx/2Yg8a4vwhyRZbkDcHkXGKV3pQxWBmx3fgFs2athHdeNTv7xyGD8PkJKqSv52qJw8zwQzQp9bYK68QxbCPRJF2S4g?cluster=devnet) |
| 7 | One yes is not enough | `awaiting_parts` | [`547b5sbr…2412BC`](https://explorer.solana.com/tx/547b5sbrtHT2WAmE8PxRWrBPnU5JHfHpv35oi6KEYT78JAg6x5ZwrH3gTFuTKs8Qz8oLEfwUsEuxX5A5Sv2412BC?cluster=devnet) |
| 8 | Person 3 said yes | `released` | [`45M7qTUm…uzUsz9`](https://explorer.solana.com/tx/45M7qTUmVsRpG8a7JPyUveG3ue2WJx1Dk439BxUtGY4WwAairipydzYJT72HE7BdHo3hQhDqqbhquH6yuLuzUsz9?cluster=devnet) |
| 9 | Opened with 2 of 3 | `open` | [`5Co4sv3M…BAcxmL`](https://explorer.solana.com/tx/5Co4sv3MwrdqwhKmLbeABwjgqekui5se2XRaHyYKpRhGYgRSaVWGQDG8BoFz3KEShSCrADLxWm5KjkfH1ZBAcxmL?cluster=devnet) |
| 10 | The owner cancelled a file (cancellation recorded) | `recorded` | [`5VC51rNx…SLu5su`](https://explorer.solana.com/tx/5VC51rNxtDLsgcFy8hCwsXMzRcF2nv4w8SsvavnCx8sk6z7rQh1TCgxseyPYpxsFxF9LS35GrES8Pc7RG3SLu5su?cluster=devnet) |
| 11 | Premium bought: `subscribe(1)` paying 0.1 SOL | `subscribed` | [`5AC2kEUo…NGBtnD`](https://explorer.solana.com/tx/5AC2kEUoa4sGLk8YMBpsMVyVpexmFEaBi45LccC5uKQbmpemivGtnms3xgDkhrbfmGc7zYjjyVJkjS6tK1NGBtnD?cluster=devnet) |
<!-- proof:end -->

## Trust model and honest limits

> **Today:** the Solana program makes the unlock rules and every attempt through the app publicly checkable, but the Sealed server still holds key material (for time-only exam papers, the file key itself). It does not yet stop a dishonest operator from decrypting early.

<p align="center"><a href="docs/diagrams/threat-model.svg"><img src="docs/diagrams/threat-model.svg" alt="threat model diagram" width="100%"></a></p>

| Guarantee | Provided by |
|---|---|
| The program refuses any release before exam time, using the cluster's clock | Solana program. It also reports an opening as `early`; neither stops the server misusing keys it holds |
| Only listed people, once each, with their committed piece | Solana program |
| Every attempt through the app, including refusals, is public | Seal account log (64 entries; extra attempts are counted) |
| A changed file is caught before decryption | The SHA-256 is stored on-chain and checked in the browser before decryption (the opening page and **Check a file** read it directly from Solana), plus AES-GCM. This relies on the app code and settings the server delivers |
| Fewer than K pieces reveal nothing | Shamir secret sharing |
| Only allow-listed wallets can open | Release service (wallet signature), not the program |

| Limit | Detail |
|---|---|
| Not trustless | The release service holds the key for time-only files and receives released parts. A dishonest operator could decrypt early |
| Upgradeable program | The upgrade authority is not frozen, so whoever holds the deployer key can change the program. It stays upgradeable on devnet to allow fixes; whether to freeze it will be decided after an audit, before any real use |
| The owner | The person who locks the file already has the original |
| After opening | Nothing stops a photo of the file |
| App-created wallets | That person's private link contains their key |
| Chat | Two people per chat; "sealed until" and view once are enforced by the server; chat is not written on-chain |
| Merge only | The program needs a future time, so these accept parts about 45 seconds after locking |
| Network | Devnet only; the code has not been audited and mainnet is refused |

Leak tracing compares the wording and order of a leaked text with each centre's version. It is an indication with a confidence score, not proof, and photographs must be retyped.

## Judges' questions

**Why a blockchain?** It makes the unlock time, the approvers and the attempt record publicly checkable, instead of resting on our word. It does not hide the keys.

**How do exam staff without crypto knowledge use it?** They open a private link. A time-only paper needs no wallet, and for approvals the app creates and funds a devnet wallet inside each person's link. Using Phantom or Solflare is optional.

**What if the paper's owner loses their keys?** The app gives the owner no complete decryption key to manage: an owner token saved in their browser lets them cancel files and read alerts. If that browser data is lost they lose those controls, but recipients with the link can still open the file on schedule. If the server loses its escrow secret or stored records, files cannot be opened, so the owner should keep the original. For split files, losing more than N − K approver links makes the file unopenable.

**Who are the users, and how does it make money?** The first target is exam boards, universities and coaching institutes, where a leak means cancellations and retests. The app has a Premium subscription paid in devnet SOL; pricing per exam is an idea to test with institutions. There are no paying users yet.

## Who pays, and why

This is the plan to test; there are no paying users yet.

| Who would pay | Why | What exists today |
|---|---|---|
| Exam boards, universities, coaching institutes | A leak means cancellations, retests and lost trust | Per-centre versions, time lock, alerts, leak tracing |
| Legal and company teams (later) | Documents with an embargo time | Time lock and K-of-N approval |

Today's model is a Premium subscription paid in devnet SOL (0.1 SOL a month by default). Pricing per exam is an idea to validate with institutions, which may prefer ordinary invoicing to crypto payments.

## Roadmap

None of these is built yet.

| Step | What it changes |
|---|---|
| Demo video | A short walkthrough for judges |
| drand timelock for time-only papers | The server holds no usable key before exam time; relies on drand, and cancelling can no longer be guaranteed |
| Key pieces encrypted to the exam centre | The server never receives the key in normal operation; K approvers acting early could still open it |
| Print watermarking | Tiny per-centre variations in the printed page, to help trace photographed leaks beyond today's wording and order clues; needs testing on real photos |
| Independent security audit | Required before any use with real exams or mainnet |

## Team and contact

[@Rohitamalraj](https://github.com/Rohitamalraj). Questions and feedback: [open an issue](https://github.com/Rohitamalraj/sealed/issues).

## More detail

<details>
<summary><b>How it works</b></summary>

<p align="center"><a href="docs/diagrams/how-it-works.svg"><img src="docs/diagrams/how-it-works.svg" alt="how it works diagram" width="100%"></a></p>

1. **Encrypt.** The browser encrypts the file (AES-256-GCM, 1 MB chunks bound to their position). The server only ever holds ciphertext. Its SHA-256 goes on-chain.
2. **Split.** In "trusted people" mode, the key is split into N Shamir pieces with threshold K. Each piece is wrapped with a per-file key held by the release service and bound to that person's wallet, so people cannot pool pieces early.
3. **Lock.** `create_seal` stores the file hash, unlock time, people, piece commitments and K.
4. **Say yes.** Each person signs `release_part` with their own key. The program refuses it if the wallet is not on the list, the time has not come, or the piece doesn't match. Every call is logged. Only after the chain records a release does the service unwrap that piece.
5. **Open.** Each attempt is a `request_open` transaction, refused and logged before the time. After the time (and K yeses), the viewer gets the pieces, checks the file against the on-chain hash, rebuilds the key and decrypts in the browser.

**Alerts** are raised for opening too early, saying yes too early, attempts by someone not on the list, wrong key, changed file, and 5 failures in 2 minutes. Each records the time, device, rough location if `GEOIP_URL` is set, and GPS only if the visitor agrees. The record stays off-chain; its SHA-256 goes on-chain.

**Exam papers** (`lib/exam.js`, runs in the browser, no AI service): one version per centre with a different question order, option order and wording but identical questions and answers. A pasted or retyped leak is matched to its centre. Photographed pages (OCR) are not supported.

</details>

<details>
<summary><b>Everything the app does, and plans</b></summary>

**Lock a file so it cannot be opened before the time you choose, and every early attempt is recorded on Solana.** A Solana program enforces the time; the release service hands out the key only after the program reports `open`.

Contracts, government orders, company results, tender bids, merger plans, court rulings, wills, exam papers: pick any document and the exact second it may open, or require that enough people merge their key parts. Before that, the program **blocks every attempt, records it in public, and the owner gets an alert**. Two people can also chat privately, end-to-end encrypted, with messages sealed until a time or seen only once.

**What you can do:** lock any photo, video, audio or document · send it to **one person** or **split it between N people** · unlock it **on a date and time** or **only when the parts are merged** · cancel or replace a locked file · **live private chat** between two people · send one-time **secret links** · make one exam paper per centre and trace a leak · pay for **Premium in SOL** · check any file and see every transaction on the **Proof** page.

| | Free | Premium (0.1 SOL / month by default) |
|---|---|---|
| Locked files | 5 per day | Unlimited |
| File size | 10 MB | 100 MB |
| Trusted people | up to 3 | up to 20 |
| Secret messages, alerts, exam papers, proof | ✓ | ✓ |

Payment is `subscribe(months)` on the program: exactly price × months goes to the program owner, and renewals stack. The buyer proves their wallet once with a signature, the server reads their plan account, and the browser gets a signed 24-hour pass. Limits are enforced by the server (`server/plans.js`).

</details>

<details>
<summary><b>Why Solana</b></summary>

| Solana feature | What it does here |
|---|---|
| Program-enforced time | `release_part` and `request_open` compare the cluster clock with the unlock time; no admin instruction can open early |
| Wallets as identities | Each trusted person signs with their own key (an app-created wallet, or Phantom / Solflare) |
| Public log in accounts | Every attempt, **including refusals**, is written to the file's seal account; refusals report a status instead of failing, so they stay recorded |
| Ed25519 signatures | "Only these wallets can open it" is proven with a signed one-time message |
| Program-derived accounts | Each file, and each buyer's plan, has its own address that anyone can look up |
| Low fees | Recording every attempt is affordable |

</details>

<details>
<summary><b>The program: instructions and accounts</b></summary>

Source: [`solana/programs/sealed/src/lib.rs`](solana/programs/sealed/src/lib.rs) (instructions and accounts) and [`rules.rs`](solana/programs/sealed/src/rules.rs) (decision rules, unit-tested).

| Instruction | Who | Checks | Result |
|---|---|---|---|
| `initialize` | Upgrade authority, once | Signer is the program's upgrade authority | Config account: owner, operator, price |
| `create_seal`, `add_holders` | Operator | Seal id (6–32 characters), future unlock time, `single` (no holders) or `split` (2 ≤ N ≤ 20, 1 ≤ K ≤ N), unique holders | Seal account created; more than 8 holders take extra transactions |
| `release_part` | Any wallet | Split mode, all holders added, wallet is a holder, time reached, not already released, commitment matches | `released`, `single_mode`, `incomplete`, `not_holder`, `early`, `already_released` or `bad_commitment`; always logged |
| `request_open` | Any wallet (the service in practice) | Time reached; in split mode at least K releases | `early`, `incomplete`, `awaiting_parts` or `open`; always logged |
| `record_alert` | Operator | Known alert kind | Log entry with the alert's SHA-256 |
| `subscribe` | Buyer | 1–12 months, expected total equals price × months | SOL sent to the owner; Premium extended |
| `add_operator`, `remove_operator`, `set_price` | Owner | Signer is the owner | Config updated |

| Account | Seeds | Holds |
|---|---|---|
| `Config` | `"config"` | Owner, up to 8 operators, price, counters |
| `Seal` | `"seal"`, seal id | File hash, unlock time, K and N, holders, commitments, releases, access log |
| `Plan` | `"plan"`, wallet | Premium end time |

**Design notes.** The log keeps 64 entries per file; later attempts still get an answer and are counted in `dropped_logs`. The caller pays the small rent for the entry they add. Unlock times are whole seconds on the cluster clock, which can differ from wall-clock time by a few seconds; the app waits for the chain clock instead of recording a false early attempt.

</details>

<details>
<summary><b>Program interaction, data flow, encryption and keys</b></summary>

#### Program interaction

<p align="center"><a href="docs/diagrams/contract-flow.svg"><img src="docs/diagrams/contract-flow.svg" alt="program interaction sequence" width="100%"></a></p>

#### Plaintext vs ciphertext

<p align="center"><a href="docs/diagrams/data-flow.svg"><img src="docs/diagrams/data-flow.svg" alt="data flow diagram" width="100%"></a></p>

Only hashes, times, wallet addresses and statuses are stored on-chain, because account data is public.

<p align="center"><a href="docs/diagrams/encryption-lifecycle.svg"><img src="docs/diagrams/encryption-lifecycle.svg" alt="encryption lifecycle diagram" width="100%"></a></p>

- **Container.** `SEALPAP1` magic, chunk size and count; chunk 0 holds encrypted metadata; each chunk has its own IV. Reordering, dropping, truncating or appending chunks fails authentication.
- **Fingerprint.** The on-chain value is the SHA-256 of the encrypted container.
- **Escrow.** Keys held by the service are AES-256-GCM boxes under a key derived from `SEAL_ESCROW_SECRET`.
- **Wrapped parts.** Each part is encrypted with the per-file wrap key and the holder's wallet as additional data; the program stores its SHA-256 as the commitment.

<p align="center"><a href="docs/diagrams/shamir.svg"><img src="docs/diagrams/shamir.svg" alt="Shamir K-of-N diagram" width="100%"></a></p>

</details>

<details>
<summary><b>Tests</b></summary>

Results from 28 November 2026. "Local validator" is `solana-test-validator`, a real Solana node on the development machine.

| Suite | Command | Result | Runs on |
|---|---|---|---|
| Unit | `npm test` | 34 passed | no chain |
| Program rules | `npm run program:test` | 6 passed | no chain |
| Program behaviour | `npm run test:chain` | 15 / 15 on the local validator (with `--fill-log`); 14 / 14 on devnet | local validator, devnet |
| Access, cancel, Premium over HTTP | `npm run test:access` | 22 / 22 passed | local validator, devnet |
| Browser, offline | `npm run test:browser` | 3 passed | no chain |
| Browser, end to end | `npm run test:e2e` | passed: lock 2-of-3, refuse early, release, open, auto-open, tamper | local validator, devnet (desktop and emulated Pixel 7) |

On the hosted app, locking, an early refusal, automatic opening and a 2-of-3 release were checked in a desktop browser on 28 November 2026. Nine pages were also checked for fit on emulated Pixel 7 and iPhone SE screens. Not tested: real phones, and signing with the Phantom and Solflare wallets (the tests sign the same messages and transactions with generated keys).

</details>

<details>
<summary><b>Deploying, keys and hosting</b></summary>

```sh
npm run program:build                       # tests and compiles the program
npm run program:deploy                      # prints the plan and the deployer address
# fund the deployer with about 3 devnet SOL at https://faucet.solana.com
npm run program:deploy -- --broadcast       # deploys, initializes, writes .env and docs/SEALED-DEPLOYMENT.json
npm run test:chain                          # live check on devnet
node --env-file=.env scripts/proof.js       # writes the Solana proof section above
```

**Keys.** The deployer key lives in `~/.config/solana/sealed-deployer.json` and the program keypair in the build cache (`~/.cache/sealed-target/deploy/`). Back both up and never commit them.

**Hosting.** `vercel.json` sends every route through one function. Connect a Blob store and Upstash Redis, then add the `.env` values as environment variables.

</details>

<details>
<summary><b>Repository structure and libraries</b></summary>

```
solana/programs/sealed/    Anchor program (Rust) and rule tests
lib/solana.js              Program client shared by server and browser
lib/sealcrypto.js          Encryption, Shamir split and combine, wrapped key pieces
lib/exam.js                Exam papers: per-centre versions, fairness check, leak tracing
server/                    Release service, chain access, wallet proof, storage, alerts, plans, chat
client/                    Browser bundles: crypto + QR (sealed.js), wallets (wallet.js)
public/                    Pages: landing, app, chat, open, trusted person, check, proof
scripts/                   Build and deploy, proof, price, live checks, recorders
tests/                     Unit tests and Playwright browser suites
docs/                      Project report, diagrams, brand images
```

Anchor 1.1.2 · @solana/web3.js 1.98.4 · bs58 · shamir-secret-sharing 0.0.4 (audited by Cure53 and Zellic) · @vercel/blob · qrcode-generator · esbuild and Playwright (development) · WebCrypto.

</details>

## AI assistance and licence

Most code was written with an AI coding assistant (Claude Code) under the author's direction. Released under the [MIT License](LICENSE). Not legal or exam-board advice.
