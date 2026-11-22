import { markPieces } from './annotations.ts';
import type { MarkRange } from './annotations.ts';

interface Position { node: Text; offset: number }
interface Projection { text: string; positions: Array<Position | null> }
const blocks = new Set([
  'ADDRESS', 'BLOCKQUOTE', 'DIV', 'DL', 'DT', 'DD', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'HR', 'LI', 'OL', 'P', 'PRE', 'TABLE', 'TBODY', 'TD', 'TH', 'THEAD', 'TR', 'UL',
]);

// Project the rendered Markdown into visible text, retaining a DOM location for
// each UTF-16 unit. Formatting does not split the text used to find an anchor.
export function projectPrompt(root: HTMLElement): Projection {
  const chars: string[] = [];
  const positions: Array<Position | null> = [];
  function append(value: string, position: Position | null) {
    chars.push(value);
    positions.push(position);
  }
  function newline() {
    if (chars.at(-1) === ' ') {
      chars.pop();
      positions.pop();
    }
    if (chars.length && chars.at(-1) !== '\n') append('\n', null);
  }
  function walk(node: Node, preformatted: boolean) {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node as Text;
      for (let offset = 0; offset < text.length; offset++) {
        const char = text.data[offset];
        if (!preformatted && /[\t\n\f\r ]/.test(char)) {
          if (chars.length && chars.at(-1) !== ' ' && chars.at(-1) !== '\n') append(' ', { node: text, offset });
        } else {
          append(char, { node: text, offset });
        }
      }
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    if (node.tagName === 'BR') {
      newline();
      return;
    }
    const block = blocks.has(node.tagName);
    if (block) newline();
    for (const child of node.childNodes) walk(child, preformatted || node.tagName === 'PRE');
    if (block) newline();
  }
  for (const child of root.childNodes) walk(child, false);
  if (positions.at(-1) === null && chars.at(-1) === '\n') {
    positions.pop();
    chars.pop();
  }
  return { text: chars.join(''), positions };
}

export function paintPrompt(projection: Projection, ranges: MarkRange[]) {
  const local = new Map<Text, MarkRange[]>();
  for (const range of ranges) {
    let current: { node: Text; range: MarkRange } | undefined;
    for (let index = range.start; index < range.end; index++) {
      const position = projection.positions[index];
      if (!position) {
        current = undefined;
        continue;
      }
      if (current?.node === position.node) {
        current.range.end = position.offset + 1;
      } else {
        const piece = { ...range, start: position.offset, end: position.offset + 1 };
        const list = local.get(position.node) ?? [];
        list.push(piece);
        local.set(position.node, list);
        current = { node: position.node, range: piece };
      }
    }
  }
  for (const [node, ranges] of local) {
    const fragment = document.createDocumentFragment();
    for (const piece of markPieces(node.data, ranges)) {
      if (!piece.ids.length) {
        fragment.append(piece.text);
        continue;
      }
      const mark = document.createElement('mark');
      mark.className = `inline-mark tone-${piece.judgment}`;
      mark.dataset.annotationIds = piece.ids.join(' ');
      mark.setAttribute('role', 'button');
      mark.setAttribute('tabindex', '0');
      mark.setAttribute('aria-label', `查看批注：${piece.text}`);
      mark.textContent = piece.text;
      fragment.append(mark);
    }
    node.replaceWith(fragment);
  }
}
