# Development

Setup commands are in the [README](../README.md#run-it-locally).

## Tests

| Suite | Command | What it covers |
|---|---|---|
| Program rules | `npm run program:test` | Early release refused and logged, non-holder, wrong commitment, duplicate, K-of-N unlock, time-only mode, bad threshold, past unlock, invalid id, log ring, account size, plan extension |
| JavaScript | `npm test` | Encryption container, Shamir split and rebuild, Borsh instruction layout, account decoding, PDA seeds, wallet-signature proofs, plans, chat, alerts, KV |
| Live devnet | `npm run test:chain` | 16 checks against the deployed program, each with an explorer link |
| Chain-only pages | `npm run test:chain-ui` | Proves the explorer and the verifier answer from Solana: the tests fail if either page calls the Sealed API |
| Live browser flow | `npm run test:e2e` | The whole journey in a real browser, including proof that the server cannot rebuild a split key |
| Hosted site | `npm run test:prod` | The same journey against the deployed Vercel app, proving Blob and Redis storage work and every explorer link names the cluster |

## Host it on Vercel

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

## Plans and payments

Free is 5 locked files a day; Premium is unlimited. During judging the hosted site allows 30 a day for visitors without a wallet (the on-chain limit for wallet users stays 5). Premium can be paid two ways, and the plan is recorded in a per-wallet account on Solana either way:

- **In SOL** (0.1 per month), with the `Subscribe` instruction.
- **In USDC** (1 per month on devnet), with `SubscribeWithToken`, which transfers the token by CPI to the SPL Token program.
- **By QR, from a phone.** `/api/pay/premium` implements the Solana Pay transaction-request spec: the wallet asks for the purchase, Sealed returns an unsigned transaction, and the wallet signs it. The service never signs for the buyer.

The Free daily limit is enforced by the program, not the service, for anyone who identifies a wallet: `CreateSeal` carries that wallet's plan and quota accounts, and the program refuses the lock that goes past the limit.

## AI writing in the helper

The helper moves around the site and applies simple edits using fixed rules in the browser. When the site has `GROQ_API_KEYS`, it also writes new text with an open model on Groq. Only what is typed into the chat is sent to Groq, never documents, files or keys, so do not paste confidential material into it. Requests are limited per visitor and per day (`AI_PER_HOUR`, `AI_PER_DAY`). Several keys are rotated; Groq limits apply per organization.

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
tests/                    6. tests
  unit/                      node:test unit tests
  browser/                   Playwright browser suites
  playwright/                their configs: offline, chain, live, prod
scripts/                     build, Solana setup, smoke tests and renderers
docs/                        deployment record, diagrams, brand, submission kit
```
