import test from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, PublicKey } from '@solana/web3.js';
import { createHash } from 'node:crypto';
import { instructions, seeds, decodeSeal, decodeConfig, statusFromTx, toBytes32 } from '../lib/sealedSolana.js';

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
  assert.equal(d.length, 60 + (4 + 64) + (4 + 64));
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

test('config decodes and the program status is read from return data or logs', () => {
  const owner = Keypair.generate().publicKey, op = Keypair.generate().publicKey;
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; }, u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
  const cfg = decodeConfig(Buffer.concat([owner.toBuffer(), u32(1), op.toBuffer(), u64(42), u64(100_000_000), u64(3), Buffer.from([255])]));
  assert.deepEqual(cfg, { owner: owner.toBase58(), operators: [op.toBase58()], seal_count: 42, price_lamports_per_month: '100000000', subscriptions: 3 });
  assert.equal(statusFromTx({ meta: { returnData: { data: [Buffer.from('early').toString('base64'), 'base64'] } } }), 'early');
  assert.equal(statusFromTx({ meta: { logMessages: ['Program log: EVENT_JSON:{"event":"open","status":"open"}'] } }), 'open');
});
