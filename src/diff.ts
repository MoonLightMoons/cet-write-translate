import { normalizeLines } from './annotations.ts';

export interface WordDiffSegment {
  type: 'equal' | 'insert' | 'delete';
  text: string;
}

export interface WordDiffResult {
  segments: WordDiffSegment[];
  changed: boolean;
  additions: number;
  deletions: number;
}

const TOKEN_RE = /\s+|[\p{Script=Latin}\p{N}]+(?:['’\u2010-][\p{Script=Latin}\p{N}]+)*|./gu;

function tokenize(text: string): string[] {
  return text.match(TOKEN_RE) ?? [];
}

function lcsDiff(a: string[], b: string[]): WordDiffSegment[] {
  const n = a.length;
  const m = b.length;
  const width = m + 1;
  const dp = new Uint32Array((n + 1) * width);

  for (let i = n - 1; i >= 0; i--) {
    const row = i * width;
    const nextRow = (i + 1) * width;
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[row + j] = dp[nextRow + j + 1] + 1;
      } else {
        const down = dp[nextRow + j];
        const right = dp[row + j + 1];
        dp[row + j] = down >= right ? down : right;
      }
    }
  }

  const out: WordDiffSegment[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ type: 'equal', text: a[i] });
      i++;
      j++;
    } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
      out.push({ type: 'delete', text: a[i] });
      i++;
    } else {
      out.push({ type: 'insert', text: b[j] });
      j++;
    }
  }
  while (i < n) out.push({ type: 'delete', text: a[i++] });
  while (j < m) out.push({ type: 'insert', text: b[j++] });
  return out;
}

function mergeSegments(raw: WordDiffSegment[]): WordDiffSegment[] {
  const merged: WordDiffSegment[] = [];
  for (const item of raw) {
    if (!item.text) continue;
    const prev = merged.at(-1);
    if (prev && prev.type === item.type) {
      prev.text += item.text;
    } else {
      merged.push({ ...item });
    }
  }
  return merged;
}

export function diffAnswers(beforeRaw: string, afterRaw: string): WordDiffResult {
  const before = normalizeLines(beforeRaw);
  const after = normalizeLines(afterRaw);
  if (before === after) {
    return {
      segments: before ? [{ type: 'equal', text: before }] : [],
      changed: false,
      additions: 0,
      deletions: 0,
    };
  }

  const a = tokenize(before);
  const b = tokenize(after);

  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++;
  }

  const midA = a.slice(prefix, a.length - suffix);
  const midB = b.slice(prefix, b.length - suffix);

  let middle: WordDiffSegment[];
  if (midA.length * midB.length > 600_000) {
    // Fallback cleanly for extreme inputs to guarantee instant rendering.
    middle = [
      ...(midA.length ? [{ type: 'delete' as const, text: midA.join('') }] : []),
      ...(midB.length ? [{ type: 'insert' as const, text: midB.join('') }] : []),
    ];
  } else {
    middle = lcsDiff(midA, midB);
  }

  const raw: WordDiffSegment[] = [];
  if (prefix) raw.push({ type: 'equal', text: a.slice(0, prefix).join('') });
  raw.push(...middle);
  if (suffix) raw.push({ type: 'equal', text: a.slice(a.length - suffix).join('') });

  const segments = mergeSegments(raw);
  let additions = 0;
  let deletions = 0;
  for (const segment of segments) {
    if (segment.type === 'insert' && segment.text.trim()) additions++;
    if (segment.type === 'delete' && segment.text.trim()) deletions++;
  }
  return {
    segments,
    changed: additions > 0 || deletions > 0 || before !== after,
    additions,
    deletions,
  };
}
