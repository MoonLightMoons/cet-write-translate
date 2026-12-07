import { computed, inject, provide, reactive, watch } from 'vue';
import type { CSSProperties, InjectionKey } from 'vue';

export type PanelSize = 'questionWidth' | 'reviewWidth' | 'promptRatio' | 'promptHeight' | 'answerHeight' | 'reviewHeight';
type Sizes = Record<PanelSize, number | null>;

const storageKey = 'cet-panel-layout-v1';
const limits: Record<PanelSize, readonly [number, number]> = {
  questionWidth: [190, 480],
  reviewWidth: [210, 520],
  promptRatio: [.15, .85],
  promptHeight: [180, 1600],
  answerHeight: [220, 1600],
  reviewHeight: [160, 1600],
};

function clampSize(key: PanelSize, value: number): number {
  const [min, max] = limits[key];
  return Math.max(min, Math.min(max, value));
}

function initialSizes(): Sizes {
  const sizes: Sizes = {
    questionWidth: null, reviewWidth: null, promptRatio: null,
    promptHeight: null, answerHeight: null, reviewHeight: null,
  };
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}');
    for (const key of Object.keys(sizes) as PanelSize[]) {
      if (typeof saved?.[key] === 'number' && Number.isFinite(saved[key])) sizes[key] = clampSize(key, saved[key]);
    }
  } catch {
    // Layout preferences are optional, including when storage is disabled.
  }
  return sizes;
}

interface PanelLayout {
  resize: (key: PanelSize, size: number, available: number) => void;
  reset: (key: PanelSize) => void;
}
const layoutKey: InjectionKey<PanelLayout> = Symbol('panel layout');

export function providePanelLayout() {
  const sizes = reactive(initialSizes());
  const pixels = (value: number | null) => value === null ? undefined : `${value}px`;
  const style = computed<CSSProperties>(() => ({
    '--question-width': pixels(sizes.questionWidth),
    '--review-width': pixels(sizes.reviewWidth),
    '--prompt-fr': sizes.promptRatio === null ? undefined : `${sizes.promptRatio}fr`,
    '--answer-fr': sizes.promptRatio === null ? undefined : `${1 - sizes.promptRatio}fr`,
    '--prompt-height': pixels(sizes.promptHeight),
    '--answer-height': pixels(sizes.answerHeight),
    '--review-height': pixels(sizes.reviewHeight),
  }));
  const classes = computed(() => ({
    'resized-prompt': sizes.promptHeight !== null,
    'resized-answer': sizes.answerHeight !== null,
    'resized-review': sizes.reviewHeight !== null,
  }));

  function resize(key: PanelSize, size: number, available: number) {
    const value = key === 'promptRatio' ? size / available : Math.round(size);
    if (Number.isFinite(value)) sizes[key] = clampSize(key, value);
  }

  function reset(key: PanelSize) {
    sizes[key] = null;
  }

  watch(sizes, () => {
    try { localStorage.setItem(storageKey, JSON.stringify(sizes)); } catch { /* preferences are optional */ }
  });
  provide(layoutKey, { resize, reset });
  return { sizes, style, classes };
}

export function usePanelLayout(): PanelLayout {
  const layout = inject(layoutKey);
  if (!layout) throw new Error('Panel layout provider is missing.');
  return layout;
}
