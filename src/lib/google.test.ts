import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanClientId, isValidClientId } from './util.ts';

test('client ID cleanup handles pasted whitespace and quotes', () => {
  const id = '1234567890-abcdef123.apps.googleusercontent.com';
  assert.equal(cleanClientId(` "${id}"\n`), id);
  assert.ok(isValidClientId(cleanClientId(` "${id}"\n`)));
  assert.ok(!isValidClientId('GOCSPX-secretvalue'));
  assert.ok(!isValidClientId('poditor-123456'));
  assert.ok(!isValidClientId(''));
});
