# Dev3pack submission form

| Field | Answer |
|---|---|
| **Project name** | Sealed |
| **One-liner** | Documents nobody can open early: a Solana program enforces the unlock time or K-of-N approval and records every refused attempt. |
| **Category (optional)** | Security / productivity (pick the closest offered) |
| **Contract address (devnet)** | `GiERaEA1caXKPVfqJAh8XEHd4zQE12UhDvqiZfSQiwoZ` |
| **Team** | Rohitamalraj and Lakshmi Kanth S (2 members) |
| **Hub** | Your build station, or online |
| **Live link** | https://sealed-solana.vercel.app |
| **2-of-3 demo** | https://sealed-solana.vercel.app/demo |
| **Repo** | https://github.com/Rohitamalraj/sealed |
| **Demo video** | https://youtu.be/EIxRjMTjQDg |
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

## Demo video (2 minutes 56 seconds)

<https://youtu.be/EIxRjMTjQDg>
