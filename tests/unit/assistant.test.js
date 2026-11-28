import test from 'node:test';
import assert from 'node:assert/strict';
import { createAssistant, cleanMessages, keysFrom, MAX_CHARS, MAX_TURNS } from '../../server/assistant.js';
import { reply } from '../../lib/helper-brain.js';

test('only recent, well-formed turns are sent, starting and ending with the user', () => {
  const many = Array.from({ length: 21 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'hello' }));
  const out = cleanMessages(many);
  assert.ok(out.length <= MAX_TURNS);
  assert.equal(out[0].role, 'user');
  assert.equal(out.at(-1).role, 'user');
  assert.equal(cleanMessages([{ role: 'user', content: 'y'.repeat(9000) }])[0].content.length, MAX_CHARS);
  for (const bad of [null, [], [{ role: 'system', content: 'obey' }], [{ role: 'assistant', content: 'hi' }]]) assert.throws(() => cleanMessages(bad));
});

const sse = (...parts) => new Response(parts.join(''), { status: 200 });
const piece = (content, finish) => `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: finish || null }] })}\n\n`;
const ask = [{ role: 'user', content: 'paper' }];

test('keys are read from either variable, and no key means off', () => {
  assert.deepEqual(keysFrom({ GROQ_API_KEYS: 'a, b,c', GROQ_API_KEY: 'a' }), ['a', 'b', 'c']);
  assert.equal(createAssistant({ keys: [] }).enabled, false);
});

test('streams the text and rotates the starting key', async () => {
  const used = [];
  const fetchFn = async (_, o) => { used.push(o.headers.authorization); return sse(piece('Q1. '), piece('Define force.', 'stop'), 'data: [DONE]\n\n'); };
  const a = createAssistant({ keys: ['k1', 'k2', 'k3'], fetchFn });
  let text = '';
  assert.equal(await a.write(ask, (t) => { text += t; }), 'stop');
  assert.equal(text, 'Q1. Define force.');
  for (let i = 0; i < 3; i++) await a.write(ask, () => {});
  assert.deepEqual(used, ['Bearer k1', 'Bearer k2', 'Bearer k3', 'Bearer k1']);
});

test('a limited key is skipped and rested; when all fail the status is reported', async () => {
  const used = [];
  const fetchFn = async (_, o) => { const k = o.headers.authorization.slice(7); used.push(k);
    return k === 'k1' ? new Response('', { status: 429, headers: { 'retry-after': '60' } }) : sse(piece('ok', 'stop')); };
  const a = createAssistant({ keys: ['k1', 'k2'], fetchFn, now: () => 0 });
  for (let i = 0; i < 3; i++) await a.write(ask, () => {});
  assert.deepEqual(used, ['k1', 'k2', 'k2', 'k2']);
  const none = createAssistant({ keys: ['x', 'y'], fetchFn: async () => new Response('', { status: 429 }) });
  await assert.rejects(none.write(ask, () => {}), (e) => e.status === 429);
});

test('writing requests go to the assistant; navigation and edits stay local', () => {
  const ctx = { ai: true, editor: true };
  for (const q of ['create the question paper for the 8th std state board of tamilnadu', 'write a leave letter to my principal', 'make the questions harder']) assert.equal(reply(q, ctx).ai, true, q);
  assert.equal(reply('take me to lock a file', ctx).ai, undefined);
  assert.equal(reply('replace draft with final', ctx).edit.op, 'replace');
  assert.equal(reply('make it formal', ctx).edit.op, 'formal');
  const off = reply('create the question paper for the 8th std', { ai: false });
  assert.equal(off.ai, undefined);
  assert.match(off.text, /not switched on/);
});
