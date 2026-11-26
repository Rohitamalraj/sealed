import test from 'node:test';
import assert from 'node:assert/strict';
import { createAssistant, cleanMessages, MAX_CHARS, MAX_TURNS } from '../server/assistant.js';
import { reply } from '../lib/helper-brain.js';

test('only recent, well-formed turns are sent, starting and ending with the user', () => {
  const many = Array.from({ length: 21 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'hello' }));
  const out = cleanMessages(many);
  assert.ok(out.length <= MAX_TURNS);
  assert.equal(out[0].role, 'user');
  assert.equal(out.at(-1).role, 'user');
  assert.equal(cleanMessages([{ role: 'user', content: 'y'.repeat(9000) }])[0].content.length, MAX_CHARS);
  for (const bad of [null, [], [{ role: 'system', content: 'obey' }], [{ role: 'assistant', content: 'hi' }]]) assert.throws(() => cleanMessages(bad));
});

test('without a client it is off; with one it streams the text through', async () => {
  assert.equal(createAssistant({ client: null }).enabled, false);
  let sent;
  const client = { beta: { messages: { stream(body) { sent = body; let emit; return { on: (_, f) => { emit = f; }, finalMessage: async () => { emit('Q1. '); emit('Define force.'); return { stop_reason: 'end_turn' }; } }; } } } };
  let text = '';
  const stop = await createAssistant({ client }).write([{ role: 'user', content: 'paper' }], (t) => { text += t; });
  assert.equal(text, 'Q1. Define force.');
  assert.equal(stop, 'end_turn');
  assert.equal(sent.model, 'claude-opus-5-5');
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
