// Solana wallets for people who use their own address: key holders sign ReleasePart, viewers on an
// allow-list sign a one-time message, and Premium buyers send the Subscribe instruction.
// The person chooses the wallet: several extensions can be installed at once, and none is picked
// for them just because it loaded first.
import { Connection, PublicKey, Transaction } from '@solana/web3.js';
import { instructions, sendAndConfirm, statusFromTx } from '../lib/sealedSolana.js';

const CHOICE = 'sealed:wallet';
const registered = []; // wallets announced through the Wallet Standard
if (typeof window !== 'undefined') {
  const api = Object.freeze({ register: (...wallets) => { registered.push(...wallets); return () => {}; } });
  window.addEventListener('wallet-standard:register-wallet', (e) => e.detail(api));
  window.dispatchEvent(new CustomEvent('wallet-standard:app-ready', { detail: api }));
}

/** Present a Wallet Standard wallet with the same small interface as an injected provider. */
function adapt(wallet) {
  let account = null;
  const feature = (name) => { const f = wallet.features[name]; if (!f) throw new Error(`${wallet.name} cannot do this (${name})`); return f; };
  return {
    get publicKey() { return account ? new PublicKey(account.address) : null; },
    async connect({ onlyIfTrusted = false } = {}) {
      const { accounts } = await feature('standard:connect').connect(onlyIfTrusted ? { silent: true } : undefined);
      account = (accounts?.length ? accounts : wallet.accounts)[0];
      if (!account) throw new Error(`${wallet.name} shared no account`);
      return { publicKey: new PublicKey(account.address) };
    },
    async disconnect() { account = null; await wallet.features['standard:disconnect']?.disconnect(); },
    async signTransaction(tx) {
      const [out] = await feature('solana:signTransaction').signTransaction({ account, chain: 'solana:devnet', transaction: tx.serialize({ requireAllSignatures: false, verifySignatures: false }) });
      return Transaction.from(out.signedTransaction);
    },
    async signMessage(message) { const [out] = await feature('solana:signMessage').signMessage({ account, message }); return { signature: out.signature }; },
  };
}

const adapted = new Map();
/** Every Solana wallet available in this browser, one entry per name. */
export function listWallets() {
  const found = new Map();
  const add = (name, provider) => { const key = name.toLowerCase().replace(/\s*wallet$/, ''); if (provider && !found.has(key)) found.set(key, { key, name, provider }); };
  for (const w of registered) {
    if (!w.features?.['standard:connect'] || !w.features?.['solana:signTransaction']) continue;
    if (!adapted.has(w)) adapted.set(w, adapt(w));
    add(w.name, adapted.get(w));
  }
  // Extensions that only inject a global. Some wallets also pose as Phantom, so check who it is.
  const ph = window.phantom?.solana;
  if (ph?.isPhantom && !ph.isOkxWallet && !ph.isOKExWallet) add('Phantom', ph);
  if (window.solflare?.isSolflare) add('Solflare', window.solflare);
  add('Backpack', window.backpack);
  add('OKX Wallet', window.okxwallet?.solana);
  if (!found.size) add('Browser wallet', window.solana);
  return [...found.values()];
}

const remembered = () => { try { return localStorage.getItem(CHOICE); } catch { return null; } };
const remember = (key) => { try { if (key) localStorage.setItem(CHOICE, key); else localStorage.removeItem(CHOICE); } catch { /* asked again next time */ } };
let chosen = null;
const current = () => chosen || listWallets().find((w) => w.key === remembered()) || null;

/** A small dialog listing the installed wallets. */
function pick(wallets) {
  return new Promise((resolve, reject) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'wallet-pick';
    dialog.setAttribute('aria-label', 'Choose a wallet');
    const title = document.createElement('h2'); title.textContent = 'Choose a wallet';
    const note = document.createElement('p'); note.textContent = 'Set it to Solana Devnet. Only test SOL is used.';
    const done = (wallet) => { dialog.close(); dialog.remove(); if (wallet) resolve(wallet); else reject(new Error('No wallet was chosen')); };
    const button = (text, className, onclick) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.className = className; b.onclick = onclick; return b; };
    dialog.append(title, note, ...wallets.map((w) => button(w.name, 'secondary', () => done(w))), button('Cancel', 'secondary wallet-cancel', () => done(null)));
    dialog.addEventListener('cancel', (e) => { e.preventDefault(); done(null); });
    document.body.append(dialog);
    dialog.showModal();
  });
}

export const hasWallet = () => listWallets().length > 0;
/** The chosen wallet's address. A wallet chosen earlier is reconnected quietly if it still trusts this site. */
export async function connectedAccount() {
  const wallet = current();
  if (wallet && !wallet.provider.publicKey) await wallet.provider.connect({ onlyIfTrusted: true }).then(() => { chosen = wallet; }, () => {});
  return wallet?.provider.publicKey?.toBase58() ?? null;
}
export async function connect() {
  const wallets = listWallets();
  if (!wallets.length) throw new Error('No Solana wallet found. Install Phantom or Solflare, switch it to Devnet, then try again.');
  const wallet = wallets.length === 1 ? wallets[0] : await pick(wallets);
  const r = await wallet.provider.connect();
  chosen = wallet; remember(wallet.key);
  return (r?.publicKey || wallet.provider.publicKey).toBase58();
}
export async function disconnect() { await current()?.provider.disconnect?.(); chosen = null; remember(null); }

/** The chosen, connected wallet; asks first if there is none. */
async function need() {
  const wallet = current();
  if (!wallet) await connect();
  else if (!wallet.provider.publicKey) { await wallet.provider.connect(); chosen = wallet; }
  return current().provider;
}

async function signSendConfirm(rpcUrl, p, instruction) {
  const conn = new Connection(rpcUrl, 'confirmed'), tx = new Transaction().add(instruction);
  tx.feePayer = p.publicKey;
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash('confirmed');
  tx.recentBlockhash = blockhash;
  const signed = await p.signTransaction(tx);
  const sig = await sendAndConfirm(conn, signed.serialize());
  const done = await conn.getTransaction(sig, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
  if (done?.meta?.err) throw new Error('The transaction failed on Solana');
  return { sig, done };
}

/** Holder signs ReleasePart with their own wallet. */
export async function walletRelease(programId, sealId, commitment, rpcUrl) {
  const p = await need();
  const { sig, done } = await signSendConfirm(rpcUrl, p, instructions.releasePart(programId, p.publicKey, sealId, commitment));
  return { status: statusFromTx(done) || 'unknown', txHash: sig };
}

/** Same text the server verifies (server/walletAuth.js challengeText). */
const challengeText = ({ message, nonce, recipient }) => `${message}\n\nApp: ${recipient}\nNonce: ${nonce}`;

/** Signed message proving control of the address; no transaction, no fee. */
export async function proveAccount(challenge) {
  const p = await need();
  const out = await p.signMessage(new TextEncoder().encode(challengeText(challenge)), 'utf8');
  const sig = out?.signature || out;
  return { accountId: p.publicKey.toBase58(), nonce: challenge.nonce, signature: btoa(String.fromCharCode(...sig)) };
}

/** Pay for Premium: Subscribe(months); the program moves price × months SOL to its config account. */
export async function walletSubscribe(programId, months, rpcUrl) {
  const p = await need();
  const { sig } = await signSendConfirm(rpcUrl, p, instructions.subscribe(programId, p.publicKey, months));
  return { txHash: sig };
}
