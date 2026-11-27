// Phantom or Solflare for people who use their own Solana wallet: trusted people sign
// release_part, allow-listed viewers sign a message, and buyers pay for Premium.
import { createClient, signInText } from '../lib/solana.js';

const provider = () => {
  const p = window.phantom?.solana || (window.solflare?.isSolflare ? window.solflare : null) || window.solana;
  if (!p) throw new Error('No Solana wallet found. Install Phantom or Solflare, then reload this page.');
  return p;
};
const address = (p) => (p.isConnected && p.publicKey ? p.publicKey.toString() : null);

export async function connectedAccount() {
  const p = provider();
  if (!address(p)) await p.connect({ onlyIfTrusted: true }).catch(() => {});
  return address(p);
}
export async function connect() { const p = provider(); await p.connect(); return address(p); }
export async function disconnect() { await provider().disconnect(); }

function signer() {
  const p = provider();
  if (!address(p)) throw new Error('Connect your wallet first');
  return { publicKey: p.publicKey, sign: (tx) => p.signTransaction(tx) };
}
/** Trusted person signs release_part with their own wallet. */
export async function walletRelease({ rpcUrls, programId, sealId, commitment }) {
  return createClient({ rpcUrls, programId }).releasePart(signer(), sealId, commitment);
}
/** Signed message proving control of the address: no transaction, no fee. */
export async function proveAccount(challenge) {
  const p = provider(), accountId = address(p);
  if (!accountId) throw new Error('Connect your wallet first');
  const { signature } = await p.signMessage(new TextEncoder().encode(signInText(challenge)), 'utf8');
  return { accountId, signature: btoa(String.fromCharCode(...signature)) };
}
/** Pay for Premium: subscribe(months) with exactly price x months. */
export async function walletSubscribe({ rpcUrls, programId, months, totalLamports }) {
  return createClient({ rpcUrls, programId }).subscribe(signer(), months, totalLamports);
}
