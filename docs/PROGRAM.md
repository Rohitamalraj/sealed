# The Sealed program

Back to the [README](../README.md).

A native Rust program (`solana-program` 2.x + Borsh, no framework): [`program/`](../program/).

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

<p align="center"><a href="diagrams/program-flow.svg"><img src="diagrams/program-flow.svg" alt="Program flow: CreateSeal, early RequestOpen refused and logged, holders ReleasePart, RequestOpen returns open" width="100%"></a></p>

## Solana features used

| Solana feature | How Sealed uses it |
|---|---|
| Program Derived Addresses | Each seal lives at `["seal", sha256(seal_id)]`. The config is at `["config"]` and each plan at `["plan", wallet]`. The address is derived from the seal ID alone, so anyone can find and read a seal without asking the server. |
| `Clock` sysvar | The unlock time is checked by the validator's clock inside `RequestOpen` and `ReleasePart`, not by the server. |
| Signer checks | A key part counts only if the holder's own keypair signs `ReleasePart`. Holders without a wallet get an app-made Solana keypair inside their private link. |
| Low fees and fast confirmation | Every attempt, including refused ones, is its own transaction. On Solana that costs a fraction of a cent and confirms in seconds. |
| Return data and program logs | The status (`early`, `open`, `not_holder`, ...) is returned with `set_return_data` and also logged as a `SEALED_EVENT:` JSON line, so explorers and indexers can read it. |
| Ed25519 wallet signatures | Viewers on an allow-list and Premium buyers prove their wallet with `signMessage` (Phantom, Solflare, Backpack). A Solana address is its own public key, so the server checks the signature with nothing else to look up. |
| Native SOL payments | Premium is paid in SOL through a system-program transfer inside the program (CPI), so the plan and the payment are recorded in the same transaction. |

## Reading transactions

`/proof` lists every transaction with a working devnet explorer link, and, because this is a native Rust program with no Anchor IDL, it also publishes the full instruction set and the exact bytes each instruction carries. Any signature can be decoded from the command line without the app:

```bash
solana confirm -v <signature> --url devnet
```

Each call the program handled logs one `SEALED_EVENT:` JSON line with its result, and returns the same status in its return data.
