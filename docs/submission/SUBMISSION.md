# Dev3pack submission form

| Field | Answer |
|---|---|
| **Project name** | Sealed |
| **One-liner** | Documents nobody can open early: a Solana program enforces the unlock time or K-of-N approval and records every refused attempt. |
| **Category (optional)** | Security / productivity (pick the closest offered) |
| **Contract address (devnet)** | `GiERaEA1caXKPVfqJAh8XEHd4zQE12UhDvqiZfSQiwoZ` |
| **Team** | Solo builder |
| **Hub** | Your build station, or online |
| **Live link** | https://sealed-solana.vercel.app |
| **Repo** | https://github.com/Rohitamalraj/sealed |
| **Demo video** | _add the link (under 3 minutes)_ |
| **Images** | The three PNG files in this folder |

## Description

Tender bids, board papers, court judgments, wills and exam papers must stay unread until a set moment, or until several people agree. Today they travel as attachments, and anyone holding one can open it early.

Sealed encrypts the file in your browser and puts the opening rules in a custom native Rust program on Solana:

- **Time lock:** the program checks Solana's clock and refuses early requests.
- **Split key:** K of N people must each sign to release their part.
- **Public record:** refused attempts are written on-chain, not discarded.

Write a document from a template for your job, lock it in one click, and check the result on Solana yourself. Leak tracing gives each recipient a different copy.

A real early open being refused: https://explorer.solana.com/tx/kWszwQ3cVnHdC6atuQCv3oB2yTkHwahGW5S5twxNnkM7DPEwMbCo9Vz54jNzzT4B9a4JjN4YX68mLhCybxBFCfp?cluster=devnet

Limits: devnet only. Sealed was ported to Solana from an earlier version on another blockchain, before this event; the README says what was built when. Written with help from an AI coding assistant.

## Demo video plan (2 minutes 45 seconds)

| Time | Show |
|---|---|
| 0:00–0:20 | The problem: one leaked document, nobody can say who opened it |
| 0:20–0:50 | Write a document from a template, tap "Lock this document" |
| 0:50–1:20 | Set one minute ahead and lock it |
| 1:20–1:50 | Open too early: refused. Show that transaction on the Solana explorer |
| 1:50–2:15 | Open on time: the file comes back |
| 2:15–2:45 | Split key (2 of 3), the program code, and where to try it |
