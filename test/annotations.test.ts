import assert from 'node:assert/strict';
import { test } from 'node:test';
import { locate, markPieces, normalizeLines, previewOption } from '../src/annotations.ts';
import type { Located } from '../src/annotations.ts';

test('a repeated quote must have unique context and an exact match', () => {
  const file = 'answer.txt';
  const text = normalizeLines('I go there.\r\nShe go home.');
  assert.equal(locate(text, { id: 'a', file, quote: 'go' }), null);
  assert.equal(locate(text, { id: 'a', file, quote: 'go', context: 'She go HOME.' }), null);
  assert.equal(locate('go go', { id: 'a', file, quote: 'go', context: 'go go' }), null);
  const located = locate(text, { id: 'a', file, quote: 'go', context: 'She go home.' });
  assert.deepEqual(located, { file, start: 16, end: 18 });
});

test('overlapping annotations retain both IDs and preserve the original text', () => {
  const text = 'She go home.';
  const pieces = markPieces(text, [
    { start: 4, end: 11, id: 'wording', judgment: 'suggestion' },
    { start: 4, end: 6, id: 'grammar', judgment: 'error' },
  ]);
  assert.equal(pieces.map((piece) => piece.text).join(''), text);
  assert.deepEqual(pieces.find((piece) => piece.text === 'go'), {
    text: 'go', ids: ['grammar', 'wording'], judgment: 'error',
  });
});

test('a preview combines one option against the original and preserves insertion spaces', () => {
  const answer = 'This book was really published.';
  const file = 'answer.txt';
  const positions = new Map<string, Located>([
    ['extra', locate(answer, { id: 'extra', file, quote: 'really ' })!],
    ['verb', locate(answer, { id: 'verb', file, quote: 'published' })!],
  ]);
  const option = { edits: [
    { op: 'insert_after', anchor: 'verb', text: ' in 2019' },
    { op: 'delete', anchor: 'extra' },
  ] } as const;
  const preview = previewOption({ edits: [...option.edits] }, positions, answer);
  assert.equal(preview?.windows[0].before.map((piece) => piece.text).join(''), answer);
  assert.equal(preview?.windows[0].after.map((piece) => piece.text).join(''), 'This book was published in 2019.');
  assert.equal(preview?.windows[0].after.find((piece) => piece.changed)?.text, ' in 2019');
  assert.equal(previewOption({ edits: [...option.edits, { op: 'delete', anchor: 'missing' }] }, positions, answer), null);
  assert.equal(previewOption({ edits: [{ op: 'replace', anchor: 'verb', text: 'printed' }, { op: 'delete', anchor: 'verb' }] }, positions, answer), null);
  positions.set('source', { file: 'prompt.md', start: 0, end: 3 });
  assert.equal(previewOption({ edits: [{ op: 'delete', anchor: 'source' }] }, positions, answer), null);
});

test('a copied insertion preserves the spacing needed at the paste point', () => {
  const answer = 'The book was published.';
  const file = 'answer.txt';
  const anchor = locate(answer, { id: 'verb', file, quote: 'published' })!;
  const positions = new Map([['verb', anchor]]);
  const after = previewOption({ edits: [{ op: 'insert_after', anchor: 'verb', text: ' in 2019' }] }, positions, answer)!;
  assert.equal(answer.slice(0, anchor.end) + after.suggestion + answer.slice(anchor.end), 'The book was published in 2019.');
  const before = previewOption({ edits: [{ op: 'insert_before', anchor: 'verb', text: 'first ' }] }, positions, answer)!;
  assert.equal(answer.slice(0, anchor.start) + before.suggestion + answer.slice(anchor.start), 'The book was first published.');
});

test('only deleted or replaced characters from the open option are struck in the original', () => {
  const answer = 'We can really try now.';
  const file = 'answer.txt';
  const locations = new Map<string, Located>([
    ['excess', locate(answer, { id: 'excess', file, quote: 'really ' })!],
    ['verb', locate(answer, { id: 'verb', file, quote: 'try' })!],
  ]);
  const ranges = [...locations.values()].map((range) => ({ ...range, id: 'issue', judgment: 'suggestion' as const }));
  const select = (option: NonNullable<ReturnType<typeof previewOption>>) => markPieces(answer, ranges, option);
  const mixed = previewOption({ edits: [
    { op: 'insert_after', anchor: 'verb', text: ' again' },
    { op: 'delete', anchor: 'excess' },
  ] }, locations, answer)!;
  assert.deepEqual(select(mixed).filter((piece) => piece.removed).map((piece) => piece.text), ['really ']);
  assert.deepEqual(select(mixed).filter((piece) => piece.changeTarget).map((piece) => piece.text), ['try']);
  assert.equal(select(mixed).map((piece) => piece.text).join(''), answer);
  const other = previewOption({ edits: [{ op: 'replace', anchor: 'verb', text: 'attempt it' }] }, locations, answer)!;
  assert.deepEqual(select(other).filter((piece) => piece.removed).map((piece) => piece.text), ['try']);
  assert.equal(markPieces(answer, ranges).some((piece) => piece.removed), false);
});

test('preview windows snap long context to whole words and expose the suggested snippet', () => {
  const answer = 'More than thirty books have found new readers through the exchange corner. The program not only reduced waste but also gave students a chance.';
  const file = 'answer.txt';
  const locations = new Map<string, Located>([
    ['opening', locate(answer, { id: 'opening', file, quote: 'More than' })!],
    ['verb', locate(answer, { id: 'verb', file, quote: 'have found new readers' })!],
  ]);
  const preview = previewOption({
    edits: [
      { op: 'replace', anchor: 'opening', text: 'By the end of May this year, more than' },
      { op: 'replace', anchor: 'verb', text: 'had found new readers' },
    ],
  }, locations, answer)!;
  const before = preview.windows[0].before.map((piece) => piece.text).join('');
  assert.equal(before.endsWith('not only…'), true);
  assert.equal(preview.suggestion, 'By the end of May this year, more than thirty books had found new readers');
});

test('preview windows separate trailing ellipsis from sentence-ending punctuation', () => {
  const answer = 'More than thirty books have found new readers through the exchange corner. The program not only reduced waste.';
  const file = 'answer.txt';
  const locations = new Map<string, Located>([
    ['target', locate(answer, { id: 'target', file, quote: 'thirty books' })!],
  ]);
  const preview = previewOption({
    edits: [{ op: 'replace', anchor: 'target', text: 'three hundred books' }],
  }, locations, answer)!;
  const before = preview.windows[0].before.map((piece) => piece.text).join('');
  assert.equal(before.endsWith('corner. …'), true);
});
