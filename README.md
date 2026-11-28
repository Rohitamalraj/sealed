<p align="center"><img src="docs/brand/banner.png" alt="Sealed: files that open on time. Contracts, government orders, company results and more, locked until the right moment on Solana." width="100%"></p>

# <img src="public/logo.svg" alt="" width="40" align="top"> Sealed

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE) ![Solana devnet](https://img.shields.io/badge/Solana-devnet-9945FF) ![Program: native Rust](https://img.shields.io/badge/program-native%20Rust-orange)

**Sealed locks any file until the moment you choose, or until K of N trusted people merge their key parts. A Solana program enforces the time with the on-chain clock and keeps a public record of every attempt to open it early.**

Built for the **Best App Overall on Solana** track.

<p align="center"><img src="docs/brand/story-3d.gif" alt="How Sealed works: write, seal, choose time or merge, refused early on Solana, opened on time" width="80%"></p>

| | |
|---|---|
| **Live demo** | **<https://sealed-solana.vercel.app>** (Solana devnet) |
| **Demo video (under 3 minutes)** | Not recorded yet |
| **Try the 2-of-3 demo** | <https://sealed-solana.vercel.app/demo> (about 90 seconds, no wallet) |
| **Source code** | <https://github.com/Rohitamalraj/sealed> |
| **Program ID (devnet)** | `GiERaEA1caXKPVfqJAh8XEHd4zQE12UhDvqiZfSQiwoZ` · [explorer](https://explorer.solana.com/address/GiERaEA1caXKPVfqJAh8XEHd4zQE12UhDvqiZfSQiwoZ?cluster=devnet) |
| **Config account (PDA)** | `CnjTgnEhg1fPStdeBTthQrr1jXwsyGr12AcD4eq32QAZ` |
| **Program code** | [`program/src/lib.rs`](program/src/lib.rs) (instructions) · [`program/src/state.rs`](program/src/state.rs) (accounts and rules) |

## Limits in short

- **Split files:** the server stores the released key pieces encrypted and does not receive the key that unlocks them, so it cannot rebuild the file key on its own. You still have to trust the code the site serves.
- **Time-only files:** the server holds the file key, so a dishonest operator could open such a file early.
- **Public labels:** the name you give a file is stored publicly on-chain, so don't put secrets in it.
- **Upgradeable program:** the upgrade authority can change the program.
- **Devnet only and unaudited.** Sealed is not trustless.

Details: [Security and limits](#security-and-limits).

The full deployment record (program, config account, operator, deploy and init transactions) is in [`docs/SEALED-DEPLOYMENT.json`](docs/SEALED-DEPLOYMENT.json), written by `npm run solana:init`.

## The problem

Contracts, quarterly results, tender bids, government orders, wills and exam papers all have one thing in common: they must stay unread until a set moment, or until several people agree. Today they travel as email attachments and shared-drive links. Anyone who holds the file can open it early and forward it, and nobody can prove who looked.

## Screenshots

| Start from your situation | Write, then lock |
|---|---|
| <img src="docs/submission/1-start-from-your-situation.png" alt="Choosing a ready-made lock setup for a legal team" width="100%"> | <img src="docs/submission/2-write-a-document.png" alt="The document editor with an office order template" width="100%"> |

<img src="docs/submission/3-proof-on-solana.png" alt="The Proof page listing real transactions on Solana devnet" width="100%">

## What Sealed does

1. **Start from your situation, not a blank form.** `lib/playbooks.js` has 20+ working setups across seven sectors (company and finance, government, legal, HR, education, media, personal) — a reserved judgment, a tender bid, board papers, a will, salary letters, a budget announcement. Pick one and the whole form fills itself in: label, mode, K-of-N, who the key holders are, and the unlock time.
2. **Write the document here.** A word-processor style editor with templates for each sector (board resolution, office order, tender bid, will, salary letter, question paper, press release and more), formatting, tables, find and replace, and Word, PDF and text export. "Lock this document" opens the lock form already set up for that kind of document. Drafts stay in your browser until you lock them.
3. **Encrypt in the browser.** Pick any photo, video, audio file or document. It is encrypted on your device (AES-256-GCM). The server only ever receives ciphertext.
4. **Choose who gets it.** One person, or split the key between 2 to 20 people with Shamir secret sharing (any K of N can rebuild it).
5. **Choose how it unlocks.**
   - **On a date and time.** The Solana program compares the request with the `Clock` sysvar. Before the time it answers `early`, and the attempt is written to the seal account.
   - **Only when merged.** Nobody can open it until K people sign a `ReleasePart` transaction with their own key, and the program checks each part against the SHA-256 commitment stored at creation.
6. **Every attempt is public.** Early opens, non-holders, wrong parts and duplicates are not reverted. They succeed as transactions with a refusal status, so the refusal itself is a permanent record on the seal account.
7. **Private live chat.** A two-person, end-to-end encrypted chat. You can send files, voice notes, view-once messages and messages sealed until a time. A chat message's timer is held by the Sealed server, not by the Solana program — only locked *files* are enforced on-chain.
8. **One copy per recipient, with leak tracing.** The same document is issued to each recipient in a different item order and wording, all on your device and with no AI. If a copy leaks, paste the leaked text in and Sealed ranks which recipient it came from, and the report's SHA-256 can be written to the seal with `RecordAlert`. Works for a government order going to several departments, a policy draft out for comment, tender documents per bidder, board papers per director, or an exam paper per centre.
9. **Premium in SOL.** The `Subscribe` instruction moves `price × months` SOL to the program's config account and extends a per-wallet plan account.

A chat helper on every page takes you to the right screen and applies simple edits in the editor using fixed rules in the browser. When the site has `GROQ_API_KEYS`, it also writes new text (a question paper, a letter, an office order) with an open model on Groq, with Copy and Insert buttons. Only what is typed into the chat is sent to Groq, never documents, files or keys, so do not paste confidential material into it. Requests are limited per visitor and per day (`AI_PER_HOUR`, `AI_PER_DAY`). If several keys are listed, requests rotate between them and skip one that is limited or rejected. Groq's limits apply per organization, so keys from one account share one allowance.

## See the program say no

Both transactions are the same file on devnet, locked through the live site:

1. [**Opened too early: refused**](https://explorer.solana.com/tx/kWszwQ3cVnHdC6atuQCv3oB2yTkHwahGW5S5twxNnkM7DPEwMbCo9Vz54jNzzT4B9a4JjN4YX68mLhCybxBFCfp?cluster=devnet). The program logs the refusal and keeps it on the seal account.
2. [**Opened after the unlock time: allowed**](https://explorer.solana.com/tx/3fRAHo5TB3QPPwe151Vnc2L4b9LRagtuZU6c8oLGctnGFoVZx5zCjpRCjheKoVWZAuTCD1AFqNSvGLzjfS5HaNYk?cluster=devnet).

## For judges: read in this order

| Step | Open | What it shows |
|---|---|---|
| 1 | [One-button 2-of-3 demo](https://sealed-solana.vercel.app/demo) | Early refusals, then two approvals open the file |
| 2 | [See the program say no](#see-the-program-say-no) | A real refusal and a real open on devnet |
| 3 | [`program/src/lib.rs`](program/src/lib.rs) | The instructions the Solana program accepts |
| 4 | [`program/src/state.rs`](program/src/state.rs) | Account layouts, unlock rules and their unit tests |
| 5 | [`lib/sealedSolana.js`](lib/sealedSolana.js) | How the app encodes instructions and reads accounts |
| 6 | [`lib/sealcrypto.js`](lib/sealcrypto.js) | Encryption and K-of-N key splitting |
| 7 | [`server/index.js`](server/index.js) and [`server/sealChain.js`](server/sealChain.js) | The release service and its Solana client |
| 8 | [`public/app.js`](public/app.js) and [`public/editor.js`](public/editor.js) | The lock form and the document editor |
| 9 | [`tests/`](tests/) | Unit and browser tests |
| 10 | [Security and limits](#security-and-limits) | What is enforced on-chain and what is still trusted |

## Check it without trusting us

Two pages talk to Solana directly and never call the Sealed API. Their browser tests fail if they do.

| Page | What it shows |
|---|---|
| `/explorer` | Every seal the program holds and every recent transaction, including the refused ones, in plain English. Read with `getProgramAccounts` and `getSignaturesForAddress`. |
| `/verify` | Paste a link: the seal's own account on Solana answers whether the file is real, whether it can be opened yet, and how many attempts were refused. It also names the exact account and node it read, so anyone can repeat the check. |

The opening page also reads each file's SHA-256 fingerprint straight from Solana before decrypting, and opens nothing if it cannot. You still rely on the code and settings the site delivers.

A receiver does not have to take the app's word for anything: the "Check this yourself on Solana" button on the open page leads to the verifier.

`/proof` lists every transaction with a working devnet explorer link, and, because this is a native Rust program with no Anchor IDL, it also publishes the full instruction set and the exact bytes each instruction carries. Any signature can be decoded from the command line without the app:

```bash
solana confirm -v <signature> --url devnet
```

Each call the program handled logs one `SEALED_EVENT:` JSON line with its result, and returns the same status in its return data.

## Run it

### Prerequisites

- Node.js 22 or newer, and Rust (stable).
- The Solana CLI (Agave), which provides `solana`, `solana-keygen` and `cargo build-sbf`: <https://solana.com/docs/intro/installation>
- A devnet wallet with a little SOL: `solana config set --url devnet`, `solana-keygen new`, then `solana airdrop 2` (or <https://faucet.solana.com>).

### 1. Build, test and deploy the program

```bash
npm install
npm test                      # JavaScript unit tests (no keys or network needed)
npm run program:test          # program rules, run on the host
npm run program:build         # cargo build-sbf -> program/target/deploy/sealed_solana.so
npm run program:deploy        # prints the Program Id
```

### 2. Configure and initialize

```bash
cp .env.example .env
# put the Program Id in SEAL_PROGRAM_ID, keep SOLANA_RPC_URLS=https://api.devnet.solana.com
npm run solana:operator       # makes .keys/operator.json; copy the printed SEAL_OPS_SECRET_KEY line into .env
# generate SEAL_ESCROW_SECRET as shown in .env.example
npm run solana:init           # Initialize (your CLI wallet is the owner), register the operator, fund it, write docs/SEALED-DEPLOYMENT.json
npm run test:chain            # live devnet check: time lock early/open, 2-of-3 merge, refusals
```

### 3. Start the app

```bash
npm start                     # http://localhost:8787
```

Open it, choose **Lock a file**, and lock any small file with **One person** and **On a date and time** two minutes ahead. The summary links to the `CreateSeal` transaction on the Solana explorer. Open the receiver link early and press **Open**: the program answers `early` and the attempt appears on the seal account.

### 4. Deploy it (optional)

The live demo runs on Vercel. A serverless host has no durable disk, so the app keeps ciphertext in Vercel Blob and records in Upstash Redis, and refuses to lock anything until both are connected (`storageReady` in `/api/config`).

```bash
vercel link
vercel blob create-store <name> --access public --yes   # sets BLOB_READ_WRITE_TOKEN
vercel integration add upstash/upstash-kv               # sets KV_REST_API_URL and KV_REST_API_TOKEN
# then the variables from .env, as Production environment variables:
#   SOLANA_CLUSTER SOLANA_RPC_URLS SEAL_PROGRAM_ID SEAL_OPS_SECRET_KEY SEAL_ESCROW_SECRET
#   SEAL_HOLDER_FUNDING_SOL FREE_DAILY_LOCKS FREE_MAX_FILE_MB FREE_MAX_PEOPLE
#   SEAL_CREATE_PER_HOUR TRUST_PROXY=1 PUBLIC_ORIGIN=https://<your-app>.vercel.app
vercel deploy --prod
```

Two notes if you host it yourself:

- **`KV_PREFIX`** namespaces every Redis key, so several deployments can share one Redis without seeing each other's seals. The live demo uses `sol:`.
- **`uuid` is pinned** by an `overrides` entry in `package.json`. Vercel bundles the function as CommonJS, and `@solana/web3.js` reaches `rpc-websockets`, whose CommonJS build `require()`s an ESM-only `uuid@14` and crashes the function on every request. `uuid@9` ships both module formats.

`npm run test:prod` runs the whole lock, early-refusal and open journey against the hosted site.

## Architecture

<p align="center"><a href="docs/diagrams/architecture.svg"><img src="docs/diagrams/architecture.svg" alt="Architecture: browser encrypts, release service stores ciphertext and calls the Sealed program on Solana devnet" width="100%"></a></p>

| Part | Where | Role |
|---|---|---|
| Browser | [`public/`](public/), [`client/`](client/) | Encrypts and decrypts files, splits keys, creates holder keypairs, signs `ReleasePart`, lets you choose an installed Solana wallet |
| Release service | [`server/`](server/) | Stores ciphertext (Vercel Blob or disk). Sends `CreateSeal`, `RequestOpen` and `RecordAlert` as the operator. Hands out key material only after the program answers `open` |
| Sealed program | [`program/`](program/) | Time and K-of-N rules, part commitments, public log, Premium payments |
| Shared codec | [`lib/sealedSolana.js`](lib/sealedSolana.js) | Borsh encoding of every instruction, account decoding and PDA derivation, used by both the server and the browser |

## Why Solana

| Solana feature | How Sealed uses it |
|---|---|
| Program Derived Addresses | Each seal lives at `["seal", sha256(seal_id)]`. The config is at `["config"]` and each plan at `["plan", wallet]`. The address is derived from the seal ID alone, so anyone can find and read a seal without asking the server. |
| `Clock` sysvar | The unlock time is checked by the validator's clock inside `RequestOpen` and `ReleasePart`, not by the server. |
| Signer checks | A key part counts only if the holder's own keypair signs `ReleasePart`. Holders without a wallet get an app-made Solana keypair inside their private link. |
| Low fees and fast confirmation | Every attempt, including refused ones, is its own transaction. On Solana that costs a fraction of a cent and confirms in seconds. |
| Return data and program logs | The status (`early`, `open`, `not_holder`, ...) is returned with `set_return_data` and also logged as a `SEALED_EVENT:` JSON line, so explorers and indexers can read it. |
| Ed25519 wallet signatures | Viewers on an allow-list and Premium buyers prove their wallet with `signMessage` (Phantom, Solflare, Backpack). A Solana address is its own public key, so the server checks the signature with nothing else to look up. |
| Native SOL payments | Premium is paid in SOL through a system-program transfer inside the program (CPI), so the plan and the payment are recorded in the same transaction. |

## The Solana program

A native Rust program (`solana-program` 2.x + Borsh, no framework): [`program/`](program/).

### Instructions

| # | Instruction | Signer | What it does |
|---|---|---|---|
| 0 | `Initialize { operators, price_lamports_per_month }` | owner | Creates the config PDA |
| 1 | `SetOperators { operators }` | owner | Replaces the operator list (up to 8) |
| 2 | `CreateSeal { seal_id, owner_label, file_hash, unlock_at_ms, mode, threshold_k, total_n, holders, commitments }` | operator | Validates and creates the seal PDA (rent paid by the operator) |
| 3 | `ReleasePart { commitment }` | holder | `released`, or `early` / `not_holder` / `bad_commitment` / `already_released` / `single_mode`, always logged |
| 4 | `RequestOpen` | anyone | `open`, `early` or `awaiting_parts`, always logged |
| 5 | `RecordAlert { alert_hash, kind }` | operator | Records the SHA-256 of an off-chain alert (early-open alert, leak report, cancellation, view-once opened) |
| 6 | `Subscribe { months }` | buyer | Pays `price × months` SOL to the config PDA and extends the buyer's plan PDA |
| 7 | `SetPrice { price_lamports_per_month }` | owner | Changes the Premium price |
| 8 | `Withdraw { lamports }` | owner | Withdraws Premium payments, always keeping the config account rent-exempt |
| 9 | `SetFreeDailyLocks { free_daily_locks }` | owner | How many Free locks a wallet gets per day, enforced by the program |
| 10 | `SetTokenPayment { mint, treasury, price_per_month }` | owner | Turns on paying Premium in an SPL token such as USDC |
| 11 | `SubscribeWithToken { months }` | buyer | Pays Premium in that token, by CPI to the SPL Token program, and extends the plan |

### Accounts

| Account | Seeds | Holds |
|---|---|---|
| Config | `["config"]` | owner, operators, seal count, Premium price, number of subscriptions |
| Seal | `["seal", sha256(seal_id)]` | file hash, unlock time, mode, K and N, holders, part commitments, released holders, log count, the latest 16 log entries |
| Plan | `["plan", wallet]` | Premium end time, months bought |
| Quota | `["quota", wallet]` | The day and how many Free locks that wallet has used, so the program can enforce the limit |

The seal account keeps the latest 16 log entries so pages can show them in one read. The full history is the seal account's transaction list (`getSignaturesForAddress`), where every attempt is a transaction with a `SEALED_EVENT:` log line.

<p align="center"><a href="docs/diagrams/program-flow.svg"><img src="docs/diagrams/program-flow.svg" alt="Program flow: CreateSeal, early RequestOpen refused and logged, holders ReleasePart, RequestOpen returns open" width="100%"></a></p>

## Solana libraries used

| Where | What it uses |
|---|---|
| [`program/src/`](program/src/) (Rust) | `solana-program`: entrypoint, account info, PDAs, `invoke` / `invoke_signed` CPI, `Clock` and `Rent` sysvars, `set_return_data`, `msg!`; `borsh` |
| [`lib/sealedSolana.js`](lib/sealedSolana.js) | `PublicKey`, `SystemProgram`, `TransactionInstruction`, PDA derivation, hand-written instruction and account codec |
| [`server/sealChain.js`](server/sealChain.js) | `Connection`, `Keypair`, `Transaction`, operator signing and account reads |
| [`client/sealed.js`](client/sealed.js) | Holder keypairs signing in the browser, direct reads from devnet |
| [`client/wallet.js`](client/wallet.js) | Wallet Standard and injected wallets: `connect`, `signTransaction`, `signMessage` |
| [`server/walletAuth.js`](server/walletAuth.js) | Checks a wallet's signed message against its Solana address |

- **JavaScript:** `@solana/web3.js` (including `findProgramAddressSync`, `sendAndConfirmTransaction`, `getSignaturesForAddress` and return data) and `@noble/hashes` (SHA-256 for PDA seeds in the browser).
- **Solana Pay:** the transaction-request spec, served from `/api/pay/premium`, so a phone wallet can buy Premium by scanning a QR code.
- **SPL Token:** `TransferChecked` built by hand and invoked by CPI, plus associated-token-account derivation and idempotent creation, with no extra crate.

## Plans and payments

Free is 5 locked files a day; Premium is unlimited. During judging the hosted site allows 30 a day for visitors without a wallet (the on-chain limit for wallet users stays 5). Premium can be paid two ways, and the plan is recorded in a per-wallet account on Solana either way:

- **In SOL** (0.1 per month), with the `Subscribe` instruction.
- **In USDC** (1 per month on devnet), with `SubscribeWithToken`, which transfers the token by CPI to the SPL Token program.
- **By QR, from a phone.** `/api/pay/premium` implements the Solana Pay transaction-request spec: the wallet asks for the purchase, Sealed returns an unsigned transaction, and the wallet signs it. The service never signs for the buyer.

The Free daily limit is enforced by the program, not the service, for anyone who identifies a wallet: `CreateSeal` carries that wallet's plan and quota accounts, and the program refuses the lock that goes past the limit.

## Tests

| Suite | Command | What it covers |
|---|---|---|
| Program rules | `npm run program:test` | Early release refused and logged, non-holder, wrong commitment, duplicate, K-of-N unlock, time-only mode, bad threshold, past unlock, invalid id, log ring, account size, plan extension |
| JavaScript | `npm test` | Encryption container, Shamir split and rebuild, Borsh instruction layout, account decoding, PDA seeds, wallet-signature proofs, plans, chat, alerts, KV |
| Live devnet | `npm run test:chain` | 16 checks against the deployed program, each with an explorer link |
| Chain-only pages | `npm run test:chain-ui` | Proves the explorer and the verifier answer from Solana: the tests fail if either page calls the Sealed API |
| Live browser flow | `npm run test:e2e` | The whole journey in a real browser, including proof that the server cannot rebuild a split key |
| Hosted site | `npm run test:prod` | The same journey against the deployed Vercel app, proving Blob and Redis storage work and every explorer link names the cluster |

## Security and limits

- **Enforced on-chain:** the unlock time (the validator clock), holder identity (signer checks), each part's SHA-256 commitment, K of N, the public log of attempts, the Free plan's daily limit, and Premium payments.
- **Split mode is end-to-end.** The key that unwraps the holders' parts never reaches the server. It travels only in the receiver link's fragment, which browsers never send in a request. Holders post their parts still encrypted, the server stores them exactly as received, and the receiver's browser unwraps and combines them. **For a split seal the service does not hold enough to open the file**, and `npm run test:e2e` asserts that the stored parts cannot be combined.
- **Time-only mode is still trusted.** For a seal that opens on time with no key holders, the service escrows the file key and releases it once the program answers `open`. A dishonest operator could decrypt such a file early. Every official attempt is still public on Solana. **Sealed is not trustless.**
- **Chat timers are not on-chain.** A delayed message in the private chat is held by the Sealed server until its time. Only locked files go through the program's `Clock` check.
- **Nothing opens on a timer.** A viewer's press is what sends `RequestOpen`, so the on-chain record is of a real attempt by a real person, never of a browser tab left open.
- **Roadmap to remove the rest:** time-only keys encrypted to a future drand round (timelock encryption), and several independent operators holding shares of the escrow.
- **What is public.** A seal's address is derived from its ID, and the label you give the file is stored on-chain (`owner_label`, up to 120 characters), so don't put secrets in it. The contents and the keys never go on-chain.
- `Initialize` can be called once. Run `npm run solana:init` right after deploying.

## How it is different

Locking something until a date is not new. [tlock](https://github.com/drand/tlock-js) encrypts data so it can be decrypted only after a future round of the drand network, with no server holding a key. [TimeCapsule on Solana](https://github.com/jiushi506/TimeCapsule-Sol), another hackathon project, publishes time-locked **text** memories that use drand and are stored on-chain.

Sealed is aimed at a different job: **files that need people's approval and a record of attempts.** It combines a time lock or K-of-N approval checked by a Solana program, on-chain records of refused requests, and encrypted files up to 100 MB. The trade-off: for time-only files tlock needs no trusted server, and Sealed today does. This is a short comparison from a brief search, not a full survey.

## Common questions

**Why Solana?** The approval and unlock rules run in a program, and requests sent to it, including refused ones, are recorded where anyone can check them without asking the Sealed server. It does not hide the file: encryption does. The program is upgradeable.

**Do people need a crypto wallet?** No. The app makes a devnet key for each trusted person inside their private link. Using Phantom or Solflare is optional.

**What if a link or key is lost?** Copy the share link again from **My files** on the device that locked the file. Keys carried in links are not held by the server: if every copy of a split file's share link is lost, or more than N − K trusted people lose their links, the file cannot be opened. Keep the original.

**Who is it for, and who pays?** Teams that must keep a document closed until a set moment or until several people agree: company boards, legal and government teams, exam boards, and families. The plan to test is a Premium subscription (today paid in devnet SOL or USDC). There are no paying users yet.

## Roadmap

None of these is built yet.

| Step | What it would change |
|---|---|
| Timelock encryption (drand) for time-only files | The server would hold no usable key before the time; cancelling a shared file could no longer be guaranteed |
| Several independent operators | No single server would hold the whole escrowed key |
| Multisig or frozen upgrade authority, after an audit | The program could not be changed by one key |
| Print watermarking for traced copies | Help trace a photographed leak, beyond today's wording and order clues; needs testing on real photos |
| Interviews with likely users | Check the problem and pricing before building more |

## Repository structure

Listed in reading order: the on-chain program first, then the code around it.

```text
program/                  1. Solana program (native Rust)
  src/lib.rs                 entrypoint, instructions, PDA creation, CPI, events
  src/state.rs               account layouts and the pure rules, with host unit tests
lib/                      2. shared logic (server and browser)
  sealedSolana.js            Borsh codec, PDAs and account decoders
  sealcrypto.js              AES-256-GCM container, Shamir parts, part wrapping
  playbooks.js               ready-made lock setups by job
  templates.js               document templates for the editor
  exam.js                    per-recipient copies and leak tracing
  helper-brain.js            chat helper rules: navigation and edit commands
server/                   3. release service (Node, no framework)
  index.js                   HTTP API and static pages
  sealChain.js               Solana client for the operator
  sealStore.js, kv.js        encrypted files and metadata storage
  walletAuth.js              one-time challenges and wallet signature checks
  plans.js, alerts.js        Premium plans and early-open alerts
  chat.js, assistant.js      private chat and AI writing
api/index.js                 Vercel entry point for the same server
client/                   4. browser bundle sources (holder signing, wallet)
public/                   5. pages and their scripts: landing, app, demo, open, holder,
                             verify, explorer, proof, chat, page not found
  chain.json                 program ID and RPC, so chain-only pages need no API
tests/                    6. node:test unit tests
  browser/                   Playwright browser suites
  playwright/                their configs: offline, chain, live, prod
scripts/                     build, Solana setup, smoke tests and renderers
docs/                        deployment record, diagrams, brand, submission kit
```

## Built before and during the hackathon

Dev3pack Global Hackathon, 27–29 November 2026.

| When | What |
|---|---|
| **Before: 12–15 November** | An earlier version of our idea, on another blockchain. |
| **Before: 25–26 November** | The Solana version: native Rust program, deployed to devnet, with the server, browser client, wallet sign-in, payments and tests ported. Then the situation playbooks, the document editor with templates, the chat helper with AI writing, and leak tracing for any numbered document. |
| **During: 27–29 November** | A reading order for reviewers, a fuller file map and clearer code comments. **28 November:** fixes from full UI testing (the explorer and check pages no longer call the server, cancelled files, traceable copies, phone menus and layout, a page-not-found screen, helper answers, consistent Solana wording) and keeping local key files out of deployments. **New feature:** a one-button 2-of-3 demo at `/demo`. Test configs tidied into `tests/playwright/`. The opening page now reads the file fingerprint directly from Solana. A wallet chooser, and a fix so own-wallet approval and wallet-only files accept real (case-sensitive) addresses. |

The git history carries the real dates. It has two lines, which can look confusing:

- One line starts on 27 November, when the earlier version was committed to this repository file by file. Those commits are not new work from the event. On 28 November that line began moving the copy to Solana.
- The other line holds the work of 12–15 and 25–26 November, including the native Rust program.

A merge on 28 November joined them and kept the files of the second line.

## Team

Solo builder. Questions and feedback: [open an issue](https://github.com/Rohitamalraj/sealed/issues).

## Licence and history

Released under the [MIT License](LICENSE). Sealed was ported to Solana from an earlier version of ours on another blockchain: the on-chain part was rewritten as a native Rust Solana program, and the server, browser client, wallet sign-in, payments and tests were moved to Solana. Most of the code was written with an AI coding assistant (Claude Code) under the author's direction.
