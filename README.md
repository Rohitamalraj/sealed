<p align="center"><img src="docs/brand/banner.png" alt="Sealed: files that open on time. Contracts, government orders, company results and more, locked until the right moment on Solana." width="100%"></p>

# <img src="public/logo.svg" alt="" width="40" align="top"> Sealed

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE) ![Solana devnet](https://img.shields.io/badge/Solana-devnet-9945FF) ![Program: native Rust](https://img.shields.io/badge/program-native%20Rust-orange)

**Contracts, results, bids and wills must stay unread until a set moment or until several people agree: Sealed locks any file until the time you choose, or until K of N trusted people approve, and a Solana program checks the rules and records every refused attempt.**

**The problem.** Today such files travel as email attachments and shared-drive links. Anyone holding one can open it early and forward it, and nobody can prove who looked.

Built for the **Best App Overall on Solana** track.

## Live demo and video

<p align="center"><a href="https://youtu.be/EIxRjMTjQDg"><img src="https://img.youtube.com/vi/EIxRjMTjQDg/hqdefault.jpg" alt="Watch the Sealed demo video" width="420"></a><br><b><a href="https://youtu.be/EIxRjMTjQDg">▶ Watch the demo video (under 3 minutes)</a></b></p>

| | |
|---|---|
| **Demo video** | **<https://youtu.be/EIxRjMTjQDg>** |
| **Live app** | **<https://sealed-solana.vercel.app>** (Solana devnet) |
| **2-of-3 demo** | **<https://sealed-solana.vercel.app/demo>** (about 90 seconds, no wallet) |
| **Program ID (devnet)** | [`GiERaEA1caXKPVfqJAh8XEHd4zQE12UhDvqiZfSQiwoZ`](https://explorer.solana.com/address/GiERaEA1caXKPVfqJAh8XEHd4zQE12UhDvqiZfSQiwoZ?cluster=devnet) |

### Verify it in one minute

| Check | Link |
|---|---|
| The program is deployed and executable | [Program on Solana Explorer](https://explorer.solana.com/address/GiERaEA1caXKPVfqJAh8XEHd4zQE12UhDvqiZfSQiwoZ?cluster=devnet) |
| One real file: refused early, then opened by 2 of 3 | [Seven transactions](#proof-one-real-2-of-3-file-start-to-finish) |
| The same file, checked from the chain | [Verify page](https://sealed-solana.vercel.app/verify?id=_p8yK6z6pUlUifie) |
| Every seal and every refusal | [Explorer page](https://sealed-solana.vercel.app/explorer) |
| Transactions and instruction bytes | [Proof page](https://sealed-solana.vercel.app/proof) |

## Screenshots

<p align="center"><img src="docs/screenshots/home.png" alt="Sealed home page: Sealed until the right time" width="100%"></p>

<p align="center"><img src="docs/screenshots/lock-a-file.png" alt="Lock a file: choose the file, who it is for, and how it unlocks" width="100%"></p>

<p align="center"><img src="docs/brand/story-3d.gif" alt="How Sealed works: write, seal, choose time or merge, refused early on Solana, opened on time" width="80%"></p>

Everything the app does is listed in [`docs/FEATURES.md`](docs/FEATURES.md).

## Run it locally

You need Node.js 22 or newer, Rust (stable), the [Solana CLI](https://solana.com/docs/intro/installation) and a devnet wallet with a little SOL (`solana airdrop 2` or <https://faucet.solana.com>). Only operators registered in the program can create seals, so a local copy deploys its own program.

```bash
git clone https://github.com/Rohitamalraj/sealed.git && cd sealed
npm install
npm test                      # unit tests, no keys or network needed
npm run program:test          # program rules
npm run program:build
npm run program:deploy        # prints the Program Id

cp .env.example .env          # set SEAL_PROGRAM_ID to that Program Id
npm run solana:operator       # copy the printed SEAL_OPS_SECRET_KEY line into .env
                              # set SEAL_ESCROW_SECRET as shown in .env.example
npm run solana:init           # initializes the program and funds the operator

npm start                     # http://localhost:8787
```

Then choose **Lock a file**, set a time two minutes ahead, and press **Open** early: the program answers `early`. Tests and hosting are covered in [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md).

## Tech stack

| Layer | Technology |
|---|---|
| On-chain | Native Rust, `solana-program` 2.x, Borsh |
| Solana client | `@solana/web3.js`, Wallet Standard, Solana Pay, SPL Token |
| Encryption | AES-256-GCM, Shamir secret sharing |
| Server | Node.js (no framework) on Vercel, with Vercel Blob and Upstash Redis |
| Browser | Plain HTML, CSS and JavaScript |

### Solana libraries, file by file

| Where | What it uses |
|---|---|
| [`program/src/`](program/src/) (Rust) | `solana-program`: entrypoint, account info, PDAs, `invoke` / `invoke_signed` CPI, `Clock` and `Rent` sysvars, `set_return_data`, `msg!`; `borsh` |
| [`lib/sealedSolana.js`](lib/sealedSolana.js) | `PublicKey`, `SystemProgram`, `TransactionInstruction`, PDA derivation, hand-written instruction and account codec |
| [`server/sealChain.js`](server/sealChain.js) | `Connection`, `Keypair`, `Transaction`, operator signing and account reads |
| [`client/sealed.js`](client/sealed.js) | Holder keypairs signing in the browser, direct reads from devnet |
| [`client/wallet.js`](client/wallet.js) | Wallet Standard and injected wallets: `connect`, `signTransaction`, `signMessage` |
| [`server/walletAuth.js`](server/walletAuth.js) | Checks a wallet's signed message against its Solana address |

Also used: `@noble/hashes`, a Solana Pay transaction request (`/api/pay/premium`) and an SPL Token `TransferChecked` by CPI.

### Why Solana

The approval and unlock rules run in a program, and requests sent to it, including refused ones, are recorded where anyone can check them without asking our server. Each attempt is its own transaction, which stays practical because Solana is fast and cheap. Solana does not hide the file: encryption does.

## Architecture

### How it works

<p align="center"><a href="docs/diagrams/workflow.svg"><img src="docs/diagrams/workflow.svg" alt="Workflow: encrypt in the browser, record the rules on Solana, refuse early or unapproved requests, then release and decrypt" width="520"></a></p>

### The parts

<p align="center"><a href="docs/diagrams/architecture.svg"><img src="docs/diagrams/architecture.svg" alt="Architecture: browser encrypts, release service stores ciphertext and calls the Sealed program on Solana devnet" width="100%"></a></p>

| Part | Where | Role |
|---|---|---|
| Browser | [`public/`](public/), [`client/`](client/) | Encrypts and decrypts files, splits keys, creates holder keypairs, signs `ReleasePart`, lets you choose an installed Solana wallet |
| Release service | [`server/`](server/) | Stores ciphertext (Vercel Blob or disk). Sends `CreateSeal`, `RequestOpen` and `RecordAlert` as the operator. Hands out key material only after the program answers `open` |
| Sealed program | [`program/`](program/) | Time and K-of-N rules, part commitments, public log, Premium payments |
| Shared codec | [`lib/sealedSolana.js`](lib/sealedSolana.js) | Borsh encoding of every instruction, account decoding and PDA derivation, used by both the server and the browser |

## Program address and transactions

| | |
|---|---|
| **Program ID (devnet)** | `GiERaEA1caXKPVfqJAh8XEHd4zQE12UhDvqiZfSQiwoZ` ([explorer](https://explorer.solana.com/address/GiERaEA1caXKPVfqJAh8XEHd4zQE12UhDvqiZfSQiwoZ?cluster=devnet)) |
| **Config account (PDA)** | `CnjTgnEhg1fPStdeBTthQrr1jXwsyGr12AcD4eq32QAZ` |
| **Program code** | [`program/src/lib.rs`](program/src/lib.rs) (instructions), [`program/src/state.rs`](program/src/state.rs) (accounts and rules) |
| **Deployment record** | [`docs/SEALED-DEPLOYMENT.json`](docs/SEALED-DEPLOYMENT.json) |
| **Instructions and accounts** | [`docs/PROGRAM.md`](docs/PROGRAM.md) |

### Proof: one real 2-of-3 file, start to finish

Locked through the live site. Seal account: [`13sLzQDA…bqUJd`](https://explorer.solana.com/address/13sLzQDAivW1V6Xzf7cYZqDx54rD9MvdfPDcvQybqUJd?cluster=devnet) · [check it on the verify page](https://sealed-solana.vercel.app/verify?id=_p8yK6z6pUlUifie). Each transaction logs a `SEALED_EVENT:` line with the result.

| # | What happened | Program result | Transaction |
|---|---|---|---|
| 1 | The file is locked | `CreateSeal`: `created` | [View](https://explorer.solana.com/tx/5ciLCbhyZj6DFjaihkwkvBrGo1pFfqNeu3Hwn4oc2GiHUFbLMUvcjBD9pZQs7piajy7ob9tgoKtM3PSnP7D7qjdQ?cluster=devnet) |
| 2 | Someone opens it too early | `RequestOpen`: **`early`** | [View](https://explorer.solana.com/tx/2dxKJZuQdTVMuFzn6BeppHqYT6iaqMAn9rvGiTUhU9YbbNFqJDeoe2vdakkKkQDn1KUbSFwKZVPG2gAG1Y76bLnB?cluster=devnet) |
| 3 | The early attempt is flagged | `RecordAlert`: `early_open` | [View](https://explorer.solana.com/tx/pzhUePAwpdbpU7yUGLzUxUrcm8wfNPSxHyKaXDMkqN47PH8cQGLsMZr81UrwGjTd6nKtBEXzTTXJtqHpjv4gHV7?cluster=devnet) |
| 4 | First director approves | `ReleasePart`: `released` | [View](https://explorer.solana.com/tx/5zzdBMPA1eywpguwDAHVXyLBK5psW2GKRLDKZpjmybYUzfFPj6zK8sMg6axifEaZ88qJgr5vnpFXVMhkx5MoZZRq?cluster=devnet) |
| 5 | One approval is not enough | `RequestOpen`: **`awaiting_parts`** | [View](https://explorer.solana.com/tx/4d2YotLfQ82BnYe4GF2GNTWaDbc4G81PAtpDYTjVrkH2zgSRDRpeU2JTM6hWBvgojy9XWgjrt9CX6b9HTjn2Qe7x?cluster=devnet) |
| 6 | Second director approves | `ReleasePart`: `released` | [View](https://explorer.solana.com/tx/3h5huSdSKuqmrmNTwDQRWko4ZwBvrdLE7h2eDRxiFwkwDt7XrUutXEMeSYeyr4h6eXpP2jQ9DaUZqgdqRJ53FhiA?cluster=devnet) |
| 7 | It opens | `RequestOpen`: **`open`** | [View](https://explorer.solana.com/tx/2QiJ9jQhemLeENowe4Vda6sHLabL3RrUrV1FFjVbUrhMUzvmE2djUqWdakaRr3M11B1zBLZab23J4CLYFiJnoTBv?cluster=devnet) |

### Proof: a time lock

| What happened | Transaction |
|---|---|
| Opened too early: refused | [View](https://explorer.solana.com/tx/kWszwQ3cVnHdC6atuQCv3oB2yTkHwahGW5S5twxNnkM7DPEwMbCo9Vz54jNzzT4B9a4JjN4YX68mLhCybxBFCfp?cluster=devnet) |
| Opened after the unlock time: allowed | [View](https://explorer.solana.com/tx/3fRAHo5TB3QPPwe151Vnc2L4b9LRagtuZU6c8oLGctnGFoVZx5zCjpRCjheKoVWZAuTCD1AFqNSvGLzjfS5HaNYk?cluster=devnet) |

### Proof: deployment

| Step | Transaction |
|---|---|
| Program deployed (25 November) | [View](https://explorer.solana.com/tx/2FtwiqiBQ1oykGA4boQxnFnDB8EnChoHAtfFHKodh2yqn8pdLDveqT6F49xKi2wNjFnLuYJL3PB9kBWS7P2mJug?cluster=devnet) |
| Program initialized | [View](https://explorer.solana.com/tx/2Zypdf8LRo8ZS68bh8tvnmiyyVpY2zbexnQCfBhAnyC1Eu2TPubJ843qSZH4P5xZFRq2Vy7rSHwvceMZxdzEoBeV?cluster=devnet) |

### Check it without trusting us

[`/explorer`](https://sealed-solana.vercel.app/explorer) and [`/verify`](https://sealed-solana.vercel.app/verify) read Solana directly and never call our API. The opening page also checks each file's fingerprint against Solana before decrypting.

## Trust model and honest limits

**Enforced by the Solana program:** the unlock time (validator clock), holder signatures, each part's SHA-256 commitment, K of N, the public log of attempts, the Free plan's daily limit and Premium payments.

**Still trusted:**

- **Split files:** the server stores the released key pieces encrypted and does not receive the key that unlocks them (it travels only in the share link's fragment), so it cannot rebuild the file key on its own. You still have to trust the code the site serves.
- **Time-only files:** the server holds the file key, so a dishonest operator could open such a file early.
- **Chat timers:** held by the server, not by the program.
- **Public labels:** the name you give a file is stored publicly on-chain, so don't put secrets in it. Contents and keys never go on-chain.
- **Upgradeable program:** the upgrade authority can change it.
- **Nothing opens by itself:** a person's request is what the program checks and records.
- **Devnet only and unaudited.** Sealed is not trustless.

### How it is different

Locking something until a date is not new. [tlock](https://github.com/drand/tlock-js) encrypts data so it can be decrypted only after a future round of the drand network, with no server holding a key. [TimeCapsule on Solana](https://github.com/jiushi506/TimeCapsule-Sol), another hackathon project, publishes time-locked **text** memories that use drand and are stored on-chain.

Sealed is aimed at a different job: **files that need people's approval and a record of attempts.** It combines a time lock or K-of-N approval checked by a Solana program, on-chain records of refused requests, and encrypted files up to 100 MB. The trade-off: for time-only files tlock needs no trusted server, and Sealed today does. This is a short comparison from a brief search, not a full survey.

### Common questions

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

## Team and contact

| Member | GitHub |
|---|---|
| Rohitamalraj | [Rohitamalraj](https://github.com/Rohitamalraj) |
| Lakshmi Kanth S | [lakshmikanth-3](https://github.com/lakshmikanth-3) |

Questions and feedback: [open an issue](https://github.com/Rohitamalraj/sealed/issues).

## Built before and during the hackathon

Dev3pack Global Hackathon, 27–29 November 2026.

| When | What |
|---|---|
| **Before: 12–15 November** | An earlier version of our idea |
| **Before: 25–26 November** | The Solana version: native Rust program, deployed to devnet, with the server, browser client, wallet sign-in, payments and tests ported. Then the situation playbooks, the document editor with templates, the chat helper with AI writing, and leak tracing for any numbered document. |
| **During: 27–29 November** | A reading order for reviewers, a fuller file map and clearer code comments. **28 November:** fixes from full UI testing (the explorer and check pages no longer call the server, cancelled files, traceable copies, phone menus and layout, a page-not-found screen, helper answers, consistent Solana wording) and keeping local key files out of deployments. **New feature:** a one-button 2-of-3 demo at `/demo`. Test configs tidied into `tests/playwright/`. The opening page now reads the file fingerprint directly from Solana. A wallet chooser, and a fix so own-wallet approval and wallet-only files accept real (case-sensitive) addresses. |

The git history carries the real dates. It has two lines, which can look confusing:

- One line starts on 27 November, when the earlier version was committed to this repository file by file. Those commits are not new work from the event. On 28 November that line began moving the copy to Solana.
- The other line holds the work of 12–15 and 25–26 November, including the native Rust program.

A merge on 28 November joined them and kept the files of the second line.

### Licence and history

Released under the [MIT License](LICENSE). Sealed was ported to Solana from an earlier version of ours on another blockchain: the on-chain part was rewritten as a native Rust Solana program, and the server, browser client, wallet sign-in, payments and tests were moved to Solana. Most of the code was written with an AI coding assistant (Claude Code) under the team's direction.
