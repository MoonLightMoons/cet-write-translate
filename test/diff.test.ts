import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diffAnswers } from '../src/diff.ts';

test('diffAnswers reports identical answers without changes', () => {
  const result = diffAnswers('Line one.\r\nLine two.', 'Line one.\nLine two.');
  assert.equal(result.changed, false);
  assert.equal(result.additions, 0);
  assert.equal(result.deletions, 0);
  assert.deepEqual(result.segments, [{ type: 'equal', text: 'Line one.\nLine two.' }]);
});

test('diffAnswers highlights word-level replacements and preserves full text', () => {
  const before = 'volunteers puts a card next to each book.';
  const after = 'volunteers put a card next to every book.';
  const result = diffAnswers(before, after);
  assert.equal(result.changed, true);
  assert.equal(result.deletions, 2);
  assert.equal(result.additions, 2);
  const reconstructedBefore = result.segments.filter((s) => s.type !== 'insert').map((s) => s.text).join('');
  const reconstructedAfter = result.segments.filter((s) => s.type !== 'delete').map((s) => s.text).join('');
  assert.equal(reconstructedBefore, before);
  assert.equal(reconstructedAfter, after);
  assert.deepEqual(result.segments.filter((s) => s.type === 'delete').map((s) => s.text), ['puts', 'each']);
  assert.deepEqual(result.segments.filter((s) => s.type === 'insert').map((s) => s.text), ['put', 'every']);
});

test('whitespace changes are counted when they appear in the diff', () => {
  const result = diffAnswers('We go.', 'We  go.');
  assert.equal(result.changed, true);
  assert.equal(result.deletions, 1);
  assert.equal(result.additions, 1);
  assert.deepEqual(result.segments.filter((s) => s.type !== 'equal'), [
    { type: 'delete', text: ' ' },
    { type: 'insert', text: '  ' },
  ]);
});
