import test from 'node:test';
import assert from 'node:assert/strict';
import { reply, formalise, fixSpacing, capitaliseSentences, placeholders } from '../../lib/helper-brain.js';
import { TEMPLATES } from '../../lib/templates.js';
import { PLAYBOOKS } from '../../lib/playbooks.js';

test('every role is pointed at templates that exist', () => {
  for (const who of ['I am a teacher', 'I work at a company', 'government officer', 'I am a lawyer', 'I work in HR', 'journalist', 'a letter for my family']) {
    const r = reply(who);
    assert.ok(r.actions.length >= 1, who);
    for (const a of r.actions) assert.ok(TEMPLATES.some((t) => t.id === a.tpl), `${who}: ${a.tpl}`);
  }
});

test('every template links to a real lock setup', () => {
  for (const t of TEMPLATES) if (t.playbook) assert.ok(PLAYBOOKS.some((p) => p.id === t.playbook), t.id);
});

test('navigation and editing commands', () => {
  assert.equal(reply('take me to lock a file').actions[0].go, '/app#seal');
  assert.equal(reply('where do I trace a leak').actions[0].go, '/app#exam');
  assert.deepEqual(reply('replace draft with final', { editor: true }).edit, { op: 'replace', from: 'draft', to: 'final' });
  assert.equal(reply('replace a with b').edit, undefined, 'outside the editor it points you to the editor');
  assert.equal(reply('use the will template').auto.tpl, 'will');
});

test('text helpers', () => {
  assert.equal(formalise("We don't think it's ready, pls wait"), 'We do not think it is ready, please wait');
  assert.equal(formalise("Don't"), 'Do not');
  assert.equal(fixSpacing('Hello  world ,ok.Next'), 'Hello world, ok. Next');
  assert.equal(capitaliseSentences('one. two! three'), 'One. Two! Three');
  assert.deepEqual(placeholders('Dear [Name], from [Company] and [Name].'), ['[Name]', '[Company]']);
});
