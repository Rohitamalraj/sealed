import test from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, PublicKey } from '@solana/web3.js';
import { createHash } from 'node:crypto';
import { instructions, seeds, decodeSeal, decodeConfig, decodeQuota, statusFromTx, toBytes32 } from '../../lib/sealedSolana.js';

const PROGRAM = Keypair.generate().publicKey.toBase58();
const hex = (n) => n.toString(16).padStart(2, '0').repeat(32);

test('seal address is the PDA of ["seal", sha256(seal id)]', () => {
  const want = PublicKey.findProgramAddressSync([Buffer.from('seal'), createHash('sha256').update('exam-paper-1').digest()], new PublicKey(PROGRAM))[0];
  assert.equal(seeds.seal(PROGRAM, 'exam-paper-1').toBase58(), want.toBase58());
});

test('CreateSeal is Borsh-encoded in program field order', () => {
  const ops = Keypair.generate().publicKey, h = [Keypair.generate().publicKey.toBase58(), Keypair.generate().publicKey.toBase58()];
  const ix = instructions.createSeal(PROGRAM, ops, { sealId: 'abcdef', ownerLabel: 'me', fileHash: hex(1), unlockAtMs: 5000, mode: 'split', k: 2, n: 2, holders: h, commitments: [hex(2), hex(3)] });
  const d = ix.data;
  assert.equal(d[0], 2, 'variant');
  assert.equal(d.readUInt32LE(1), 6); assert.equal(d.subarray(5, 11).toString(), 'abcdef');
  assert.equal(d.readUInt32LE(11), 2); assert.equal(d.subarray(15, 17).toString(), 'me');
  assert.equal(d.subarray(17, 49).toString('hex'), hex(1));
  assert.equal(d.readBigInt64LE(49), 5000n);
  assert.deepEqual([...d.subarray(57, 60)], [1, 2, 2], 'mode split, K, N');
  assert.equal(d.length, 60 + (4 + 64) + (4 + 64) + 1, 'ends with owner_wallet = None');
  assert.equal(d[d.length - 1], 0, 'None');
  assert.deepEqual(ix.keys.map((k) => [k.isSigner, k.isWritable]), [[true, true], [false, true], [false, true], [false, false]]);
});

test('a seal account decodes into the same field names the app uses', () => {
  // Hand-built Borsh bytes for: single-mode seal with one log entry.
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const i64 = (n) => { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(n)); return b; };
  const str = (s) => Buffer.concat([u32(Buffer.byteLength(s)), Buffer.from(s)]);
  const who = Keypair.generate().publicKey;
  const data = Buffer.concat([str('capsule-01'), str('me'), toBytes32(hex(7)), i64(9000), Buffer.from([0, 0, 0]), u32(0), u32(0), u32(0), i64(1000), u32(1),
    u32(1), u32(0), i64(1000), str('create'), who.toBuffer(), Buffer.alloc(32), Buffer.from([254]), Buffer.alloc(100)]);
  const s = decodeSeal(data);
  assert.equal(s.seal_id, 'capsule-01'); assert.equal(s.mode, 'single'); assert.equal(s.unlock_at_ms, 9000); assert.equal(s.file_hash, hex(7));
  assert.equal(s.log_count, 1); assert.equal(s.recent[0].kind, 'create'); assert.equal(s.recent[0].account, who.toBase58());
});

test('naming a wallet adds its plan and quota accounts, and the owner_wallet field', () => {
  const ops = Keypair.generate().publicKey, wallet = Keypair.generate().publicKey.toBase58();
  const ix = instructions.createSeal(PROGRAM, ops, { sealId: 'abcdef', ownerLabel: '', fileHash: hex(1), unlockAtMs: 1, mode: 'single', k: 0, n: 0, holders: [], commitments: [], ownerWallet: wallet });
  assert.equal(ix.keys.length, 6);
  assert.equal(ix.keys[4].pubkey.toBase58(), seeds.plan(PROGRAM, wallet).toBase58());
  assert.equal(ix.keys[5].pubkey.toBase58(), seeds.quota(PROGRAM, wallet).toBase58());
  assert.equal(ix.keys[5].isWritable, true, 'the quota account is updated');
  const d = ix.data;
  assert.equal(d[d.length - 33], 1, 'owner_wallet = Some');
  assert.equal(new PublicKey(d.subarray(d.length - 32)).toBase58(), wallet);
});

test('config decodes and the program status is read from return data or logs', () => {
  const owner = Keypair.generate().publicKey, op = Keypair.generate().publicKey;
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; }, u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
  // An account written before the upgrade: the new fields read back as zeros.
  const old = decodeConfig(Buffer.concat([owner.toBuffer(), u32(1), op.toBuffer(), u64(42), u64(100_000_000), u64(3), Buffer.from([255]), Buffer.alloc(80)]));
  assert.deepEqual(old, { owner: owner.toBase58(), operators: [op.toBase58()], seal_count: 42, price_lamports_per_month: '100000000', subscriptions: 3,
    free_daily_locks: 0, token_mint: null, token_treasury: null, token_price_per_month: '0' });
  const mint = Keypair.generate().publicKey, treasury = Keypair.generate().publicKey;
  const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
  const now = decodeConfig(Buffer.concat([owner.toBuffer(), u32(0), u64(1), u64(5), u64(0), Buffer.from([255]), u16(5),
    Buffer.from([1]), mint.toBuffer(), Buffer.from([1]), treasury.toBuffer(), u64(1_000_000)]));
  assert.equal(now.free_daily_locks, 5);
  assert.equal(now.token_mint, mint.toBase58());
  assert.equal(now.token_treasury, treasury.toBase58());
  assert.equal(now.token_price_per_month, '1000000');
  assert.equal(statusFromTx({ meta: { returnData: { data: [Buffer.from('early').toString('base64'), 'base64'] } } }), 'early');
  assert.equal(statusFromTx({ meta: { logMessages: ['Program log: EVENT_JSON:{"event":"open","status":"open"}'] } }), 'open');
});
