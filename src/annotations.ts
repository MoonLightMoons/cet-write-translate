import type { Judgment, ReviewAnchor, ReviewOption } from '../shared/practice.ts';

export interface Bounds { start: number; end: number }
export interface Located extends Bounds { file: ReviewAnchor['file'] }
export interface MarkRange extends Bounds { id: string; judgment: Judgment }
export interface TextPiece {
  text: string;
  ids: string[];
  judgment?: Judgment;
  removed?: true;
  changeTarget?: true;
}

export const normalizeLines = (text: string) => text.replace(/\r\n?/g, '\n');

function uniqueIndex(text: string, needle: string): number {
  if (!needle.length) return -1;
  const first = text.indexOf(needle);
  return first >= 0 && text.indexOf(needle, first + 1) === -1 ? first : -1;
}

export function locate(text: string, anchor: ReviewAnchor): Located | null {
  const quote = normalizeLines(anchor.quote);
  const context = anchor.context ? normalizeLines(anchor.context) : '';
  const origin = context ? uniqueIndex(text, context) : 0;
  if (origin === -1) return null;
  const offset = uniqueIndex(context || text, quote);
  if (offset === -1) return null;
  return { file: anchor.file, start: origin + offset, end: origin + offset + quote.length };
}

const priority: Record<Judgment, number> = { error: 0, suggestion: 1, uncertain: 2, strength: 3 };

export function markPieces(text: string, ranges: MarkRange[], change?: Pick<OptionPreview, 'removed' | 'target'>): TextPiece[] {
  const boundaries = change ? [...ranges, ...change.removed, change.target] : ranges;
  const edges = [...new Set([0, text.length, ...boundaries.flatMap(({ start, end }) => [start, end])])].sort((a, b) => a - b);
  const output: TextPiece[] = [];
  for (let index = 1; index < edges.length; index++) {
    const start = edges[index - 1];
    const end = edges[index];
    const matches = ranges.filter((range) => range.start <= start && range.end >= end)
      .sort((a, b) => priority[a.judgment] - priority[b.judgment]);
    const ids = [...new Set(matches.map(({ id }) => id))];
    const removed = change?.removed.some((range) => range.start <= start && range.end >= end) ? true : undefined;
    const changeTarget = change && change.target.start <= start && change.target.end >= end ? true : undefined;
    const previous = output.at(-1);
    if (previous && previous.ids.join(' ') === ids.join(' ') &&
        previous.removed === removed && previous.changeTarget === changeTarget) {
      previous.text += text.slice(start, end);
    } else {
      output.push({
        text: text.slice(start, end), ids, judgment: matches[0]?.judgment,
        ...(removed && { removed }), ...(changeTarget && { changeTarget }),
      });
    }
  }
  return output;
}

type Patch = Bounds & { text: string };
export interface DiffPiece { text: string; changed?: true }
export interface PreviewWindow { before: DiffPiece[]; after: DiffPiece[] }
export interface OptionPreview { windows: PreviewWindow[]; removed: Bounds[]; target: Bounds; suggestion: string }

const wordChar = /[\p{Script=Latin}\p{N}'’\u2010-]/u;

function snapWindowStart(text: string, lineStart: number, rawStart: number, first: number): number {
  if (rawStart <= lineStart) return lineStart;
  let start = rawStart;
  if (wordChar.test(text[start - 1]) && wordChar.test(text[start])) {
    while (start < first && wordChar.test(text[start])) start++;
  }
  while (start < first && text[start] === ' ') start++;
  return start;
}

function snapWindowEnd(text: string, lineEnd: number, rawEnd: number, last: number): number {
  if (rawEnd >= lineEnd) return lineEnd;
  let end = rawEnd;
  if (wordChar.test(text[end - 1]) && wordChar.test(text[end])) {
    while (end > last && wordChar.test(text[end - 1])) end--;
  }
  while (end > last && text[end - 1] === ' ') end--;
  return end;
}

function patchWindows(text: string, patches: Patch[]): PreviewWindow[] {
  const clusters: Patch[][] = [];
  for (const patch of patches) {
    const group = clusters.at(-1);
    if (group && patch.start - group.at(-1)!.end <= 50 && !text.slice(group.at(-1)!.end, patch.start).includes('\n')) {
      group.push(patch);
    } else {
      clusters.push([patch]);
    }
  }
  return clusters.map((group) => {
    const first = group[0].start;
    const last = group.at(-1)!.end;
    const lineStart = first === 0 ? 0 : text.lastIndexOf('\n', first - 1) + 1;
    const newline = text.indexOf('\n', last);
    const lineEnd = newline === -1 ? text.length : newline;
    const start = snapWindowStart(text, lineStart, Math.max(lineStart, first - 54), first);
    const end = snapWindowEnd(text, lineEnd, Math.min(lineEnd, last + 54), last);
    const before: DiffPiece[] = [];
    const after: DiffPiece[] = [];
    const both = (value: string) => {
      if (value) {
        before.push({ text: value });
        after.push({ text: value });
      }
    };
    if (start > lineStart) both('…');
    let cursor = start;
    for (const patch of group) {
      both(text.slice(cursor, patch.start));
      if (patch.end > patch.start) before.push({ text: text.slice(patch.start, patch.end), changed: true });
      if (patch.text) after.push({ text: patch.text, changed: true });
      cursor = patch.end;
    }
    both(text.slice(cursor, end));
    if (end < lineEnd) {
      const endsWithStop = /[.!?。！？]$/.test(text.slice(cursor, end));
      both(endsWithStop ? ' …' : '…');
    }
    return { before, after };
  });
}

function buildSuggestion(text: string, patches: Patch[]): string {
  if (!patches.length) return '';
  const start = patches[0].start;
  const end = patches.at(-1)!.end;
  let cursor = start;
  let out = '';
  for (const patch of patches) {
    out += text.slice(cursor, patch.start);
    out += patch.text;
    cursor = patch.end;
  }
  out += text.slice(cursor, end);
  return out.trim();
}

export function previewOption(
  option: ReviewOption, locations: Map<string, Located>, answer: string,
): OptionPreview | null {
  const patches: Patch[] = [];
  let target: Bounds | undefined;
  for (const edit of option.edits) {
    const anchor = locations.get(edit.anchor);
    if (!anchor || anchor.file !== 'answer.txt') return null;
    const { start, end } = anchor;
    target ??= { start, end };
    const text = normalizeLines(edit.text ?? '');
    if (edit.op === 'insert_before') patches.push({ start, end: start, text });
    else if (edit.op === 'insert_after') patches.push({ start: end, end, text });
    else patches.push({ start, end, text: edit.op === 'delete' ? '' : text });
  }
  patches.sort((a, b) => a.start - b.start || a.end - b.end);
  for (let index = 1; index < patches.length; index++) {
    const previous = patches[index - 1];
    if (patches[index].start < previous.end || patches[index].start === previous.start) return null;
  }
  if (!target) return null;
  const removed = patches.filter(({ start, end }) => start < end).map(({ start, end }) => ({ start, end }));
  return { windows: patchWindows(answer, patches), removed, target, suggestion: buildSuggestion(answer, patches) };
}
