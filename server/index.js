// Sealed release service. It stores encrypted files, logs open attempts on Solana,
// creates alerts, and hands out key material only after the contract says the seal is open:
//   single mode: the escrowed file key, after request_open returns "open"
//   split mode:  parts that holders released on-chain and then posted here
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, timingSafeEqual, randomBytes as cryptoRandom } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createSealChain, sealChainConfig } from './sealChain.js';
import { openSealStore, openCloudStore, escrowKey, sealBox, openBox } from './sealStore.js';
import { createKv, limited as kvLimited } from './kv.js';
import { createChat } from './chat.js';
import { createPlans, planLimits } from './plans.js';
import { createAssistant, cleanMessages } from './assistant.js';
import { handleUpload } from '@vercel/blob/client';
import { createAlerts, createGeo, createNotifier } from './alerts.js';
import { createChallenges, verifyProof, validAccountId } from './walletAuth.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const ON_VERCEL = Boolean(process.env.VERCEL);
const dataDir = path.resolve(process.env.DATA_DIR || (ON_VERCEL ? '/tmp/sealed-paper' : path.join(root, 'data')));
fs.mkdirSync(dataDir, { recursive: true });

const PORT = Number(process.env.PORT || 8787);
const MAX_FILE = 100 * 1024 * 1024 + 2 * 1024 * 1024; // 100 MB plus container overhead
const MAX_JSON = 64 * 1024;
const chain = createSealChain(sealChainConfig());
const kv = createKv();
// Vercel: ciphertext in Blob, records in Redis. Locally: disk (and memory for rate limits).
const CLOUD = Boolean(process.env.BLOB_READ_WRITE_TOKEN) && kv.kind.startsWith('upstash'); // 'upstash' or 'upstash+prefix'
if (ON_VERCEL && !CLOUD) console.error('On Vercel, connect Blob and Upstash Redis storage; sealing is disabled until then.');
const store = CLOUD ? openCloudStore(kv) : openSealStore(dataDir);
const alerts = createAlerts({ store, chain, kv, geo: createGeo(), notify: createNotifier(), awaitBackground: ON_VERCEL });
const challenges = createChallenges({ kv });
const LIMITS = planLimits();
const plans = createPlans({ chain, kv, secret: process.env.SEAL_ESCROW_SECRET, contract: chain.config.program });
let escrow = null; try { escrow = escrowKey(); } catch { /* single mode disabled until configured */ }

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.ics': 'text/calendar' };

const WALLET_HOSTS = ''; // Solana wallets (Phantom, Solflare, Backpack) are browser extensions: no extra hosts
const BLOB_HOSTS = 'https://vercel.com https://*.blob.vercel-storage.com'; // browser uploads ciphertext directly to Vercel Blob
const RPC_HOSTS = chain.config.rpcUrls.flatMap((u) => [new URL(u).origin, new URL(u).origin.replace(/^https:/, 'wss:')]).join(' ');
const CSP = `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; frame-src 'self' blob:; object-src 'none'; connect-src 'self' ${RPC_HOSTS} ${WALLET_HOSTS} ${BLOB_HOSTS}; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`;

/** This deployment's public address, used for links a wallet or phone must reach. */
function origin(req) {
  if (process.env.PUBLIC_ORIGIN) return process.env.PUBLIC_ORIGIN.replace(/\/+$/, '');
  const proto = process.env.TRUST_PROXY && req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
  return `${proto}://${req.headers.host}`;
}

function send(res, code, body, type = 'application/json', extra = {}) {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
    'x-frame-options': 'DENY', 'permissions-policy': 'camera=(), microphone=(self), geolocation=(self)', 'content-security-policy': CSP, ...extra });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function readBody(req, max) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > max) { reject(Object.assign(new Error('Request too large'), { code: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
const readJson = async (req, max = MAX_JSON) => { try { return JSON.parse((await readBody(req, max)).toString('utf8') || '{}'); } catch (e) { throw e.code ? e : new Error('Invalid JSON'); } };
function serveStatic(res, rel, as) {
  const base = path.join(root, 'public');
  const file = path.resolve(base, '.' + path.posix.normalize('/' + rel));
  if (!file.startsWith(base + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(res, 404, { error: 'not found' });
  send(res, 200, fs.readFileSync(file), as || TYPES[path.extname(file)] || 'application/octet-stream');
}
const clientIp = (req) => (process.env.TRUST_PROXY ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '') || req.socket.remoteAddress || '';
const sha256 = (b) => createHash('sha256').update(b).digest('hex');

// ---------- rate limits (shared across instances when Redis is configured) ----------
const limited = (key, max, windowMs) => kvLimited(kv, key, max, windowMs);
const chat = createChat({ kv });
const assistant = createAssistant();
const AI_PER_HOUR = Number(process.env.AI_PER_HOUR || 15), AI_PER_DAY = Number(process.env.AI_PER_DAY || 200);
const MAX_UPLOAD = Number(process.env.SEAL_MAX_FILE_MB || 100) * 1024 * 1024;

// ---------- seal validation ----------
// Holders are either app-created keys (generated in the owner's browser) or the person's own Solana wallet address.
const ACCOUNT = { test: (id) => validAccountId(id) };
const MAX_VIEWERS = 50;
const HEX64 = /^[0-9a-f]{64}$/;
function cleanContact(c) {
  const out = {};
  if (typeof c?.email === 'string' && /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(c.email.trim())) out.email = c.email.trim().slice(0, 254);
  if (typeof c?.phone === 'string' && /^\+?[0-9 ]{8,18}$/.test(c.phone.trim())) out.phone = c.phone.replace(/ /g, '');
  if (typeof c?.wallet === 'string' && validAccountId(c.wallet.trim())) out.wallet = c.wallet.trim();
  return out;
}
function validateMeta(m) {
  const fail = (msg) => { throw new Error(msg); };
  if (!m || typeof m !== 'object') fail('Seal details are required');
  const label = String(m.label || '').trim().slice(0, 120) || 'Sealed file';
  if (!HEX64.test(m.fileHash || '')) fail('fileHash must be SHA-256 hex');
  const unlockAtMs = Number(m.unlockAtMs);
  if (!Number.isSafeInteger(unlockAtMs) || unlockAtMs < Date.now() + 20_000) fail('Unlock time must be at least 20 seconds in the future');
  if (unlockAtMs > Date.now() + 366 * 86400_000) fail('Unlock time must be within a year');
  const owner = cleanContact(m.owner || {});
  // Optional allow-list: only these Solana addresses may open, after proving ownership with their wallet.
  const viewers = Array.isArray(m.viewers) ? [...new Set(m.viewers.map((v) => String(v).trim().toLowerCase()).filter(Boolean))] : [];
  if (viewers.length > MAX_VIEWERS) fail(`At most ${MAX_VIEWERS} viewer accounts`);
  for (const v of viewers) if (!validAccountId(v)) fail(`"${v}" is not a valid Solana address`);
  if (m.mode === 'single') {
    if (typeof m.fileKey !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(m.fileKey)) fail('Single mode needs the 32-byte file key');
    // Secret messages: viewOnce destroys the key after the first successful opening.
    return { label, unlockAtMs, mode: 'single', k: 0, n: 0, holders: [], owner, viewers, viewOnce: m.viewOnce === true, kind: m.kind === 'message' ? 'message' : 'file' };
  }
  if (m.mode !== 'split') fail('Mode must be single or split');
  // Split mode sends no key at all: the wrap key stays in the owner's browser and the receiver's link.
  if ('wrapKey' in m) fail('Split mode must not send a wrap key to the server');
  const n = Number(m.n), k = Number(m.k);
  if (!Number.isInteger(n) || n < 2 || n > 20) fail('N must be between 2 and 20');
  if (!Number.isInteger(k) || k < 1 || k > n) fail('K must be between 1 and N');
  if (!Array.isArray(m.holders) || m.holders.length !== n) fail('Need exactly N holders');
  const holders = m.holders.map((h, i) => {
    if (!ACCOUNT.test(h?.account || '')) fail(`Holder ${i + 1}: invalid account`);
    if (!HEX64.test(h?.commitment || '')) fail(`Holder ${i + 1}: invalid commitment`);
    return { account: h.account, own: h.own === true, commitment: h.commitment, label: String(h.label || `Holder ${i + 1}`).trim().slice(0, 80), contact: cleanContact(h.contact || {}) };
  });
  if (new Set(holders.map((h) => h.account)).size !== n) fail('Holder accounts must be unique');
  for (const h of holders) if (!validAccountId(h.account)) fail(`${h.account} is not a Solana address`);
  if (m.viewOnce) fail('View once is only available when no trusted people are needed');
  return { label, unlockAtMs, mode: 'split', k, n, holders, owner, viewers, viewOnce: false, kind: m.kind === 'message' ? 'message' : 'file', unlockBy: m.unlockBy === 'merge' ? 'merge' : 'time' };
}
const publicMeta = (meta) => ({ sealId: meta.sealId, label: meta.label, mode: meta.mode, k: meta.k, n: meta.n, unlockAtMs: meta.unlockAtMs, unlockBy: meta.unlockBy || 'time',
  fileHash: meta.fileHash, size: meta.size, createdAt: meta.createdAt, createTx: meta.createTx, contract: chain.config.contract,
  holders: meta.holders.map((h) => ({ label: h.label, account: h.account, own: Boolean(h.own) })), releasedParts: Object.keys(meta.parts || {}).length,
  restricted: Boolean(meta.viewers?.length), viewerCount: meta.viewers?.length || 0, cancelled: meta.cancelled || null,
  viewOnce: Boolean(meta.viewOnce), viewed: meta.viewed || null, kind: meta.kind || 'file' });

// ---------- request handler ----------
export async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname, ip = clientIp(req), ua = String(req.headers['user-agent'] || '').slice(0, 300);
  try {
    // Live chat polls often, so it has its own, larger limit.
    if (p.startsWith('/api/chat')) {
      if (await limited('chat|' + ip, 400, 60_000)) return send(res, 429, { error: 'Too many requests. Please wait one minute.' });
      const reply = (r) => (r.error ? send(res, r.code || 400, { error: r.error }) : send(res, 200, r));
      const token = String(req.headers['x-chat-token'] || '');
      if (p === '/api/chat' && req.method === 'POST') {
        if (await limited('chatnew|' + ip, 30, 3600_000)) return send(res, 429, { error: 'Too many new chats this hour' });
        return reply(await chat.create(await readJson(req)));
      }
      // Encrypted chat attachments on this server's disk (the hosted copy uses Blob storage instead).
      const fm = p.match(/^\/api\/chat\/([A-Za-z0-9_-]{16})\/files(?:\/([A-Za-z0-9_-]{22}))?$/);
      if (fm) {
        if (!(await chat.isMember(fm[1], token))) return send(res, 403, { error: 'You are not part of this chat' });
        const dir = path.join(dataDir, 'chat-files', fm[1]);
        if (req.method === 'POST' && !fm[2]) {
          if (CLOUD) return send(res, 404, { error: 'Files go to cloud storage on this server' });
          const bytes = await readBody(req, 26 * 1048576);
          const fid = cryptoRandom(16).toString('base64url');
          fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, fid), bytes);
          return send(res, 200, { url: `/api/chat/${fm[1]}/files/${fid}` });
        }
        if (req.method === 'GET' && fm[2]) {
          try { return send(res, 200, fs.readFileSync(path.join(dir, fm[2])), 'application/octet-stream'); } catch { return send(res, 404, { error: 'File not found' }); }
        }
        return send(res, 405, { error: 'Method not allowed' });
      }
      const m = p.match(/^\/api\/chat\/([A-Za-z0-9_-]{16})\/(join|messages|state)$/);
      if (!m) return send(res, 404, { error: 'Not found' });
      const [, id, action] = m;
      if (action === 'join' && req.method === 'POST') return reply(await chat.join(id, await readJson(req)));
      if (action === 'messages' && req.method === 'GET') return reply(await chat.read(id, token, { after: Number(url.searchParams.get('after') ?? -1) }));
      if (action === 'messages' && req.method === 'POST') {
        if (await limited(`chatmsg|${id}|${ip}`, 60, 60_000)) return send(res, 429, { error: 'Slow down a little' });
        return reply(await chat.post(id, token, await readJson(req, 1_500_000)));
      }
      if (action === 'state' && req.method === 'POST') return reply(await chat.state(id, token, await readJson(req)));
      return send(res, 405, { error: 'Method not allowed' });
    }
    if (p.startsWith('/api/') && await limited('api|' + ip, 120, 60_000)) return send(res, 429, { error: 'Too many requests. Please wait one minute.' });
    // Solana Pay is cross-site by design: a wallet app fetches it. The endpoint only returns an
    // unsigned transaction for the buyer to approve; it changes nothing here, so it is exempt.
    if (['POST', 'PUT', 'DELETE'].includes(req.method) && !p.startsWith('/api/pay/')) {
      if (req.headers['sec-fetch-site'] === 'cross-site') return send(res, 403, { error: 'Cross-site writes refused' });
      if (req.headers.origin && req.headers.origin !== (process.env.PUBLIC_ORIGIN || origin(req))) return send(res, 403, { error: 'Unexpected request origin' });
    }

    if (p === '/api/assistant' && req.method === 'POST') {
      if (!assistant.enabled) return send(res, 503, { error: 'AI writing is not switched on for this site yet.' });
      const messages = cleanMessages((await readJson(req, 64_000)).messages);
      if (await limited('ai|' + ip, AI_PER_HOUR, 3600_000)) return send(res, 429, { error: `You have reached ${AI_PER_HOUR} AI requests this hour. Please try again later.` });
      if (await limited('ai-all', AI_PER_DAY, 86400_000)) return send(res, 429, { error: 'The AI writing limit for today is used up. Templates in the editor still work.' });
      const abort = new AbortController(); res.on('close', () => abort.abort());
      const start = () => { if (!res.headersSent) res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' }); };
      try {
        const stop = await assistant.write(messages, (t) => { start(); res.write(t); }, abort.signal);
        start();
                if (stop === 'length') res.write('\n[Cut off because it was too long. Ask for it in smaller parts.]');
        return res.end();
      } catch (e) {
        console.error('assistant failed', e.status || '', e.name);
        if (res.headersSent) return res.end('\n[The answer was interrupted. Please try again.]');
        if (e.status === 429) return send(res, 429, { error: 'The free AI allowance is used up for the moment. Please try again in a few minutes.' });
        return send(res, 502, { error: 'The AI service did not answer. Please try again in a moment.' });
      }
    }
    if (p === '/api/config') return send(res, 200, { ai: assistant.enabled, network: chain.config.network, contract: chain.config.contract, operator: chain.config.ops,
      rpcUrls: chain.config.rpcUrls, explorer: chain.config.explorer, singleModeAvailable: Boolean(escrow), createTokenRequired: Boolean(process.env.SEAL_CREATE_TOKEN),
      upload: CLOUD ? 'blob' : 'direct', maxFileMb: MAX_UPLOAD / 1048576, storageReady: !ON_VERCEL || CLOUD,
      plans: { contract: plans.contract, limits: LIMITS } });

    // ---------- plans ----------
    if (p === '/api/plan' && req.method === 'GET') {
      const account = plans.readPass(req.headers['x-plan-pass']);
      const info = account ? await plans.plan(account) : null;
      let price = null, token = null, freeDailyOnChain = 0;
      if (plans.contract) {
        try { const c = await chain.getConfig(); price = c.price_lamports_per_month; freeDailyOnChain = c.free_daily_locks;
          if (c.token_mint) token = { mint: c.token_mint, pricePerMonth: c.token_price_per_month, symbol: 'USDC', decimals: 6 }; } catch { /* shown as unknown */ }
      }
      return send(res, 200, { contract: plans.contract, pricePerMonthLamports: price, token, freeDailyOnChain, payUrl: `${origin(req)}/api/pay/premium`,
        limits: LIMITS, account, premium: Boolean(info?.active), premiumUntilMs: info?.premiumUntilMs || 0 });
    }
    // ---------- Solana Pay (transaction request): a phone wallet scans a QR and signs the purchase ----------
    // https://docs.solanapay.com/spec — the wallet GETs a label, then POSTs its account and signs what we return.
    if (p === '/api/pay/premium') {
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'content-type' };
      if (req.method === 'OPTIONS') return send(res, 204, '', 'text/plain', cors);
      const months = Math.min(12, Math.max(1, Number(url.searchParams.get('months') || 1)));
      const token = url.searchParams.get('token') === 'usdc';
      if (req.method === 'GET') return send(res, 200, { label: 'Sealed Premium', icon: `${origin(req)}/logo.svg` }, 'application/json', cors);
      if (req.method === 'POST') {
        const body = await readJson(req);
        if (!validAccountId(body.account || '')) return send(res, 400, { error: 'A Solana account is required' }, 'application/json', cors);
        try {
          const transaction = await chain.buildSubscribeTx({ account: body.account, months, token });
          return send(res, 200, { transaction, message: `Sealed Premium: ${months} month${months === 1 ? '' : 's'}` }, 'application/json', cors);
        } catch (e) { return send(res, 400, { error: e.message }, 'application/json', cors); }
      }
    }
    if (p === '/api/plan/challenge' && req.method === 'GET') return send(res, 200, await challenges.issue('plan-pass', plans.contract || chain.config.contract));
    if (p === '/api/plan/pass' && req.method === 'POST') {
      // The buyer proves their Solana address once; the server checks Premium on Solana and issues a 24 h pass.
      const body = await readJson(req);
      const challenge = await challenges.take(String(body.proof?.nonce || ''), 'plan-pass');
      const proof = challenge ? await verifyProof(body.proof, challenge) : { ok: false, reason: 'Missing or expired challenge' };
      if (!proof.ok) return send(res, 401, { error: `Could not confirm your Solana wallet (${proof.reason})` });
      const info = await plans.plan(proof.accountId);
      return send(res, 200, { account: proof.accountId, premium: info.active, premiumUntilMs: info.premiumUntilMs, pass: plans.issuePass(proof.accountId) });
    }

    // Vercel Blob client upload: issues a one-time token so the browser uploads ciphertext
    // straight to Blob; file bytes never pass through this function.
    if (p === '/api/upload' && req.method === 'POST') {
      if (!CLOUD) return send(res, 404, { error: 'Direct uploads are used on this server' });
      if (await limited('upload|' + ip, Number(process.env.SEAL_CREATE_PER_HOUR || 20) * 2, 3600_000)) return send(res, 429, { error: 'Upload limit reached for this hour' });
      const body = await readJson(req);
      const request = new Request(`https://${req.headers.host}${req.url}`, { method: 'POST', headers: Object.entries(req.headers).filter(([, v]) => typeof v === 'string') });
      const result = await handleUpload({ body, request,
        onBeforeGenerateToken: async (pathname) => {
          if (!/^seals\/[A-Za-z0-9_-]{16,64}\.sealedfile$/.test(pathname)) throw new Error('Invalid upload name');
          return { allowedContentTypes: ['application/octet-stream'], maximumSizeInBytes: MAX_UPLOAD + 2 * 1048576, addRandomSuffix: true };
        },
        onUploadCompleted: async () => {} });
      return send(res, 200, result);
    }
    // Public list of the most recent real transactions (no file names or personal data).
    if (p === '/api/activity' && req.method === 'GET') {
      const deployment = (() => { try { return JSON.parse(fs.readFileSync(path.join(root, 'docs', 'SEALED-DEPLOYMENT.json'), 'utf8')); } catch { return null; } })();
      return send(res, 200, { explorer: chain.config.explorer, contract: chain.config.contract, deployment, activity: await store.readActivity(150) });
    }
    if (p === '/api/chain') {
      try { return send(res, 200, { ok: true, config: await chain.getConfig(), at: new Date().toISOString() }); }
      catch (e) { return send(res, 503, { ok: false, error: e.message }); }
    }

    const acct = p.match(/^\/api\/accounts\/([^/]{2,64})$/);
    if (acct && req.method === 'GET') {
      const id = decodeURIComponent(acct[1]).toLowerCase();
      if (!validAccountId(id)) return send(res, 400, { error: 'Not a valid Solana address' });
      return send(res, 200, await chain.lookupAccount(id));
    }

    if (p === '/api/seals' && req.method === 'POST') {
      if (process.env.SEAL_CREATE_TOKEN) {
        const t = String(req.headers['x-create-token'] || ''), want = process.env.SEAL_CREATE_TOKEN;
        if (t.length !== want.length || !timingSafeEqual(Buffer.from(t), Buffer.from(want))) return send(res, 403, { error: 'Seal creation token required' });
      }
      if (await limited('create|' + ip, Number(process.env.SEAL_CREATE_PER_HOUR || 20), 3600_000)) return send(res, 429, { error: 'Seal limit reached for this hour' });
      const viaBlob = CLOUD && req.headers['content-type']?.startsWith('application/json');
      if (!viaBlob && !req.headers['content-type']?.startsWith('application/octet-stream')) return send(res, 415, { error: 'Send the encrypted file as application/octet-stream' });
      if (ON_VERCEL && !CLOUD) return send(res, 503, { error: 'Storage is not connected on this deployment yet' });
      let raw; try { raw = JSON.parse(Buffer.from(String(req.headers['x-seal-meta'] || ''), 'base64url').toString('utf8')); } catch { return send(res, 400, { error: 'Invalid x-seal-meta header' }); }
      const meta = validateMeta(raw);
      // Plan limits: Premium (valid pass + active on Solana) or Free (per visitor per day).
      const passAccount = plans.readPass(req.headers['x-plan-pass']);
      const premium = passAccount ? (await plans.plan(passAccount)).active : false;
      const limits = premium ? LIMITS.premium : LIMITS.free;
      if (meta.mode === 'split' && meta.n > limits.maxPeople) return send(res, 402, { error: `The Free plan allows up to ${limits.maxPeople} trusted people. Upgrade to Premium for up to 20.` });
      if (!escrow) return send(res, 503, { error: 'Key escrow is not configured on this server (SEAL_ESCROW_SECRET)' });
      let bytes, blobUrl = null;
      if (viaBlob) {
        // The browser already uploaded the ciphertext to Blob; fetch it once to verify magic and hash.
        const { blobUrl: url } = await readJson(req);
        if (typeof url !== 'string' || !/^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/seals\//.test(url)) return send(res, 400, { error: 'Invalid upload reference' });
        const r = await fetch(url, { cache: 'no-store' });
        if (!r.ok) return send(res, 400, { error: 'Uploaded file not found' });
        bytes = Buffer.from(await r.arrayBuffer()); blobUrl = url;
      } else bytes = await readBody(req, MAX_FILE);
      if (bytes.length > MAX_UPLOAD + 2 * 1048576) return send(res, 413, { error: `Files are limited to ${MAX_UPLOAD / 1048576} MB` });
      if (bytes.length > limits.maxFileMb * 1048576 + 2 * 1048576) return send(res, 402, { error: `The Free plan allows files up to ${limits.maxFileMb} MB. Upgrade to Premium for up to ${LIMITS.premium.maxFileMb} MB.` });
      if (!premium && !passAccount && (await plans.useFreeLock(ip, limits.dailyLocks)) < 0) return send(res, 402, { error: `The Free plan allows ${limits.dailyLocks} locked files per day. Upgrade to Premium for unlimited files, or come back tomorrow.` });
      if (bytes.length < 16 || bytes.subarray(0, 8).toString() !== 'SEALPAP1') return send(res, 400, { error: 'Body must be a Sealed encrypted file' });
      if (sha256(bytes) !== raw.fileHash) return send(res, 400, { error: 'File hash does not match the uploaded bytes' });
      // Own wallets (holders who sign with their own wallet) must exist on devnet so they can pay the release fee.
      for (const id of meta.holders.filter((h) => h.own).map((h) => h.account)) {
        const info = await chain.lookupAccount(id);
        if (!info.exists) return send(res, 400, { error: `Solana address ${id} has no devnet SOL yet; it needs a little to sign its release` });
      }
      const sealId = store.newId(), ownerToken = store.newToken();
      const fundTxs = meta.mode === 'split' ? await chain.fundAccounts(meta.holders.filter((h) => !h.own).map((h) => h.account)) : [];
      // When the owner has proved a wallet, the program itself enforces their Free daily limit
      // (the plan and quota accounts travel with the instruction). Anonymous owners are limited here.
      const created = await chain.createSeal({ seal_id: sealId, file_hash: raw.fileHash, unlock_at_ms: String(meta.unlockAtMs), mode: meta.mode,
        holders: meta.holders.map((h) => h.account), commitments: meta.holders.map((h) => h.commitment), threshold_k: meta.k, total_n: meta.n, owner: meta.label.slice(0, 120),
        owner_wallet: passAccount || null });
      if (!blobUrl) await store.saveFile(sealId, bytes);
      await store.saveMeta(sealId, { sealId, blobUrl, label: meta.label, mode: meta.mode, k: meta.k, n: meta.n, unlockAtMs: meta.unlockAtMs, fileHash: raw.fileHash,
        size: bytes.length, createdAt: new Date().toISOString(), createTx: created.txHash, fundTxs, holders: meta.holders, owner: meta.owner, viewers: meta.viewers,
        viewOnce: meta.viewOnce, kind: meta.kind, unlockBy: meta.unlockBy || 'time',
        // Split mode is end-to-end: the wrap key never reaches this server, so the stored
        // parts stay encrypted here and only the receiver's link can unwrap them.
        ownerTokenHash: store.tokenHash(ownerToken), escrowedKey: meta.mode === 'single' ? sealBox(escrow, Buffer.from(raw.fileKey, 'base64url')) : null,
        alertContacts: [meta.owner, ...meta.holders.map((h) => h.contact)].filter((c) => c.email || c.phone), parts: {} });
      await store.recordActivity({ at: new Date().toISOString(), sealId, kind: 'create', mode: meta.mode, k: meta.k, n: meta.n, tx: created.txHash });
      for (const tx of fundTxs) await store.recordActivity({ at: new Date().toISOString(), sealId, kind: 'fund', tx });
      return send(res, 201, { sealId, ownerToken, createTx: created.txHash, explorer: chain.explorerTx(created.txHash), fundTxs });
    }

    const m = p.match(/^\/api\/seals\/([A-Za-z0-9_-]{6,64})(?:\/(file|log|open|parts|alerts|challenge|exam-report|cancel))?$/);
    if (m) {
      const [, sealId, action] = m;
      const meta = await store.readMeta(sealId);
      if (!meta) return send(res, 404, { error: 'Seal not found' });
      if (!action && req.method === 'GET') {
        const onChain = await chain.getSeal(sealId).catch(() => null);
        return send(res, 200, { ...publicMeta(meta), chain: onChain && { unlockAtMs: Number(onChain.unlock_at_ms), released: onChain.released.length,
          releasedAccounts: onChain.released, threshold: onChain.threshold_k, fileHash: onChain.file_hash, logCount: onChain.log_count }, now: Date.now() });
      }
      if (action === 'file' && req.method === 'GET') {
        const bytes = await store.readFile(sealId);
        return bytes ? send(res, 200, bytes, 'application/octet-stream', { 'content-disposition': `attachment; filename="${sealId}.sealedfile"` }) : send(res, 404, { error: 'File missing' });
      }
      if (action === 'log' && req.method === 'GET') return send(res, 200, { log: await chain.getLog(sealId, Number(url.searchParams.get('from') || 0), 100) });

      if (action === 'exam-report' && req.method === 'POST') {
        // Owner records the SHA-256 of an exam audit or leak-trace report on Solana.
        const body = await readJson(req);
        if (!store.checkToken(meta, body.token)) return send(res, 403, { error: 'Owner token required' });
        if (!/^[0-9a-f]{64}$/.test(body.reportHash || '') || !['exam_audit', 'leak_report'].includes(body.kind)) return send(res, 400, { error: 'reportHash (SHA-256 hex) and kind exam_audit or leak_report are required' });
        const r = await chain.recordAlert(sealId, body.reportHash, body.kind);
        await store.recordActivity({ at: new Date().toISOString(), sealId, kind: `alert:${body.kind}`, tx: r.txHash });
        return send(res, 201, { tx: r.txHash, explorer: chain.explorerTx(r.txHash), index: r.value });
      }
      // Owner cancels: key material is destroyed (escrowed key, wrap key, received pieces), so the file
      // can never be opened, and the cancellation is recorded on Solana.
      if (action === 'cancel' && req.method === 'POST') {
        const body = await readJson(req);
        if (!store.checkToken(meta, body.token)) return send(res, 403, { error: 'Only the owner can cancel this file' });
        if (meta.cancelled) return send(res, 200, { cancelled: meta.cancelled });
        const at = new Date().toISOString();
        const r = await chain.recordAlert(sealId, sha256(`cancel:${sealId}:${at}`), 'cancelled');
        const cancelled = { at, tx: r.txHash, replacedBy: typeof body.replacedBy === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(body.replacedBy) ? body.replacedBy : null };
        await store.updateMeta(sealId, (x) => { x.cancelled = cancelled; x.escrowedKey = null; x.escrowedWrapKey = null; x.parts = {}; });
        await store.recordActivity({ at, sealId, kind: 'alert:cancelled', tx: r.txHash });
        return send(res, 200, { cancelled, explorer: chain.explorerTx(r.txHash) });
      }
      if (meta.viewed && action === 'open') return send(res, 410, { status: 'viewed', viewed: meta.viewed, error: 'This was a view-once message and it has already been opened. Its key was destroyed.' });
      if (meta.cancelled && ['open', 'parts'].includes(action)) return send(res, 410, { status: 'cancelled', cancelled: meta.cancelled, error: 'The owner cancelled this file. It can no longer be opened.' });

      if (action === 'challenge' && req.method === 'GET') return send(res, 200, await challenges.issue(sealId, chain.config.contract));

      if (action === 'open' && req.method === 'POST') {
        const body = await readJson(req);
        if (await limited(`open|${sealId}|${ip}`, 20, 60_000)) return send(res, 429, { error: 'Too many open attempts' });
        let viewer = null;
        if (meta.viewers?.length) {
          // Allow-listed seal: the viewer proves their Solana wallet with a wallet-signed, one-time challenge.
          const challenge = await challenges.take(String(body.proof?.nonce || ''), sealId);
          const proof = challenge ? await verifyProof(body.proof, challenge) : { ok: false, reason: 'Missing or expired challenge' };
          if (!proof.ok) return send(res, 401, { status: 'unverified', error: `Sign with your Solana wallet to open this file (${proof.reason})` });
          viewer = proof.accountId;
          if (!meta.viewers.includes(viewer)) {
            const alert = await alerts.createAlert({ sealId, kind: 'not_allowed', ip, userAgent: ua, gps: body.gps, account: viewer });
            return send(res, 403, { status: 'not_allowed', account: viewer, alertId: alert.id, message: `${viewer} is not allowed to open this file. The attempt was logged.` });
          }
        }
        const r = await chain.requestOpen(sealId);
        const status = r.value;
        await store.recordActivity({ at: new Date().toISOString(), sealId, kind: `open:${status}`, tx: r.txHash });
        if (status === 'early') {
          const alert = await alerts.createAlert({ sealId, kind: 'early_open', ip, userAgent: ua, gps: body.gps, account: viewer });
          return send(res, 423, { status, unlockAtMs: meta.unlockAtMs, tx: r.txHash, alertId: alert.id, message: 'Locked. This attempt was refused by the contract and logged.' });
        }
        if (status === 'awaiting_parts') return send(res, 409, { status, tx: r.txHash, released: Object.keys(meta.parts || {}).length, k: meta.k, message: `Waiting for key holders: ${meta.k} parts are needed.` });
        if (status !== 'open') return send(res, 502, { error: 'Unexpected contract status' });
        if (meta.mode === 'single') {
          const key = openBox(escrow, meta.escrowedKey).toString('base64url');
          if (meta.viewOnce) {
            // First successful opening of a view-once message: destroy the key and record it on Solana.
            const at = new Date().toISOString();
            await store.updateMeta(sealId, (x) => { x.viewed = { at }; x.escrowedKey = null; });
            const v = await chain.recordAlert(sealId, sha256(`viewed:${sealId}:${at}`), 'viewed_once').catch(() => null);
            if (v) { await store.updateMeta(sealId, (x) => { x.viewed.tx = v.txHash; }); await store.recordActivity({ at, sealId, kind: 'alert:viewed_once', tx: v.txHash }); }
          }
          return send(res, 200, { status, tx: r.txHash, mode: 'single', viewer, viewOnce: Boolean(meta.viewOnce), key });
        }
        return send(res, 200, { status, tx: r.txHash, mode: 'split', viewer, wrappedParts: Object.entries(meta.parts || {}).map(([account, part]) => ({ account, part })) });
      }

      if (action === 'parts' && req.method === 'POST') {
        const body = await readJson(req);
        if (typeof body.part !== 'string' || body.part.length > 300 || !ACCOUNT.test(body.account || '')) return send(res, 400, { error: 'account and wrapped part are required' });
        const onChain = await chain.getSeal(sealId);
        const i = onChain.holders.indexOf(body.account);
        if (i < 0) return send(res, 403, { error: 'Not a holder of this seal' });
        if (!onChain.released.includes(body.account)) return send(res, 409, { error: 'Release your part on Solana first; the program has not recorded it yet' });
        if (sha256(Buffer.from(body.part, 'utf8')) !== onChain.commitments[i]) return send(res, 400, { error: 'Part does not match the on-chain commitment' });
        // The part is stored exactly as the holder sent it: still encrypted with the wrap key,
        // which only the receiver's link holds. This server cannot read it.
        const next = await store.updateMeta(sealId, (x) => { x.parts = { ...(x.parts || {}), [body.account]: body.part }; });
        if (typeof body.txHash === 'string' && /^[1-9A-HJ-NP-Za-km-z]{43,44}$/.test(body.txHash) && !meta.parts?.[body.account]) {
          await store.recordActivity({ at: new Date().toISOString(), sealId, kind: 'release:released', tx: body.txHash });
        }
        return send(res, 200, { stored: true, released: Object.keys(next.parts).length, k: meta.k });
      }

      if (action === 'alerts' && req.method === 'POST') {
        const body = await readJson(req);
        const allowed = ['wrong_key', 'file_tampered', 'early_release', 'not_holder'];
        if (!allowed.includes(body.kind)) return send(res, 400, { error: 'Unsupported alert kind' });
        if (await limited(`alert|${sealId}|${ip}`, 15, 60_000)) return send(res, 429, { error: 'Too many alerts' });
        let detail = typeof body.detail === 'string' ? body.detail : null;
        if (body.kind === 'file_tampered') {
          const stored = await store.readFile(sealId), onChain = await chain.getSeal(sealId).catch(() => null);
          detail = `Reported by viewer. Server copy ${stored && onChain && sha256(stored) === onChain.file_hash ? 'matches' : 'does NOT match'} the on-chain hash.`;
        }
        const account = typeof body.account === 'string' && /^[a-z0-9._-]{2,64}$/.test(body.account) ? body.account : null;
        const alert = await alerts.createAlert({ sealId, kind: body.kind, ip, userAgent: ua, gps: body.gps, account, detail });
        return send(res, 201, { alertId: alert.id, hash: alert.hash });
      }
      if (action === 'alerts' && req.method === 'GET') {
        if (!store.checkToken(meta, url.searchParams.get('token'))) return send(res, 403, { error: 'Owner token required' });
        return send(res, 200, { alerts: (await store.readAlerts(sealId)).reverse() });
      }
      return send(res, 405, { error: 'Method not allowed' });
    }

    if (p === '/') return serveStatic(res, 'landing.html');
    if (p === '/app') return serveStatic(res, 'index.html');
    if (/^\/s\/[A-Za-z0-9_-]{6,64}$/.test(p)) return serveStatic(res, 'open.html');
    if (/^\/h\/[A-Za-z0-9_-]{6,64}$/.test(p)) return serveStatic(res, 'holder.html');
    if (/^\/c\/[A-Za-z0-9_-]{16}$/.test(p)) return serveStatic(res, 'chat.html');
    if (p === '/verify') return serveStatic(res, 'verify.html');
    if (p === '/demo') return serveStatic(res, 'demo.html');
    if (p === '/proof') return serveStatic(res, 'proof.html');
    if (p === '/explorer') return serveStatic(res, 'explorer.html');
    if (p === '/docs-deployment.json') {
      try { return send(res, 200, fs.readFileSync(path.join(root, 'docs', 'SEALED-DEPLOYMENT.json'))); } catch { return send(res, 404, { error: 'not found' }); }
    }
    if (p.startsWith('/lib/')) {
      const base = path.join(root, 'lib'), file = path.resolve(base, '.' + path.posix.normalize('/' + p.slice(5)));
      if (!file.startsWith(base + path.sep) || !fs.existsSync(file)) return send(res, 404, { error: 'not found' });
      return send(res, 200, fs.readFileSync(file), TYPES[path.extname(file)] || 'text/plain');
    }
    // Browsers get a readable page for a wrong address; everything else keeps the JSON answer.
    const asset = path.join(root, 'public', path.posix.normalize('/' + p));
    if (req.method === 'GET' && !p.startsWith('/api/') && String(req.headers.accept || '').includes('text/html') && !fs.existsSync(asset)) {
      return send(res, 404, fs.readFileSync(path.join(root, 'public', '404.html')), TYPES['.html']);
    }
    return serveStatic(res, p);
  } catch (e) {
    if (/custom program error: 0x8|DailyLimitReached|Free daily lock limit/i.test(`${e.name} ${e.message}`)) return send(res, 402, { error: `The Free plan allows ${LIMITS.free.dailyLocks} locked files per day, and the program refused this one. Upgrade to Premium for unlimited files, or come back tomorrow.` });
    if (/insufficient lamports|insufficient funds|no record of a prior credit/i.test(`${e.name} ${e.message}`)) return send(res, 503, { error: 'The release service account is out of devnet SOL. The operator needs to top it up before new seals can be created.' });
    if (/responding slowly|timeout|fetch failed/i.test(e.message)) return send(res, 503, { error: 'Solana devnet is responding slowly. Please wait a moment and tap again.' });
    send(res, e.code === 413 ? 413 : 400, { error: e.message });
  }
}

if (!ON_VERCEL) {
  const server = http.createServer(handler);
  server.requestTimeout = 300_000; server.headersTimeout = 15_000;
  server.listen(PORT, () => {
    console.log(`Sealed on http://localhost:${server.address().port}  (app at /app)`);
    console.log(`Solana program: ${chain.config.contract || 'not configured'} · operator: ${chain.config.ops || 'not configured'}`);
  });
}
