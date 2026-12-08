<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch, watchPostEffect } from 'vue';
import { autoUpdate, computePosition, flip, hide, inline, offset, shift } from '@floating-ui/dom';
import type { Judgment, Review } from '../shared/practice.ts';
import { locate, markPieces, normalizeLines, previewOption } from './annotations.ts';
import type { Located, MarkRange } from './annotations.ts';
import { copyText } from './clipboard.ts';
import { renderMarkdown } from './markdown.ts';
import { paintPrompt, projectPrompt } from './prompt-marks.ts';
import { judgmentLabel, kindLabel, reviewStatus, taskLabel } from './review-labels.ts';
import PanelResizeHandle from './PanelResizeHandle.vue';

const props = defineProps<{
  prompt: string;
  answer: string;
  review: Review;
  selectedId: string;
  activeFilter: Judgment | 'all';
  hoveredId: string;
}>();
const emit = defineEmits<{
  select: [id: string];
  close: [];
  hover: [id: string];
  notify: [message: string];
}>();

const grid = ref<HTMLElement>();
const popover = ref<HTMLElement>();
const reference = shallowRef<HTMLElement>();
const activeOption = ref(0);
type Point = { x: number; y: number };
const anchoredPosition = shallowRef<Point & { visible: boolean }>();
const manualPosition = shallowRef<Point & { width: number }>();
const isManual = computed(() => Boolean(manualPosition.value));
const floating = computed(() => Boolean(reference.value) || isManual.value);
const dragging = ref(false);
let drag: { pointer: number; start: Point; origin: Point; width: number } | undefined;
let pressedInGrid = false;
let trigger: HTMLElement | undefined;
let seekTarget = false;
let preferChangeTarget = false;

const detailStyle = computed(() => {
  const manual = manualPosition.value;
  const position = manual ?? (reference.value ? anchoredPosition.value : undefined);
  if (!position) return;
  return {
    left: `${position.x}px`, top: `${position.y}px`,
    width: manual ? `min(${manual.width}px, calc(100% - 24px))` : undefined,
    visibility: manual || anchoredPosition.value?.visible ? 'visible' : 'hidden',
  } as const;
});

const scoreInfo = computed(() => {
  const score = props.review.score;
  if (!score || score.out_of <= 0) return null;
  const ratio = Math.max(0, Math.min(1, score.value / score.out_of));
  const tone = ratio >= 0.8 ? 'high' : ratio >= 0.6 ? 'mid' : 'low';
  return { score, percent: Math.round(ratio * 100), tone };
});

const filteredIds = computed(() => new Set(
  props.review.annotations
    .filter((annotation) => props.activeFilter === 'all' || annotation.judgment === props.activeFilter)
    .map((annotation) => annotation.id),
));

const navigableIds = computed(() => {
  const list = props.review.annotations
    .filter((annotation) => props.activeFilter === 'all' || annotation.judgment === props.activeFilter)
    .map((annotation) => annotation.id);
  if (props.selectedId && !list.includes(props.selectedId)) {
    return props.review.annotations.map((annotation) => annotation.id);
  }
  return list;
});

const currentIndex = computed(() => navigableIds.value.indexOf(props.selectedId));

const resolved = computed(() => {
  const prompt = document.createElement('div');
  // markdown-it escapes raw HTML; the remaining markup is only the rendered prompt.
  prompt.innerHTML = renderMarkdown(props.prompt);
  const projection = projectPrompt(prompt);
  const answer = normalizeLines(props.answer);
  const locations = new Map<string, Map<string, Located>>();
  const promptRanges: MarkRange[] = [];
  const answerRanges: MarkRange[] = [];
  for (const annotation of props.review.annotations) {
    const targets = new Map<string, Located>();
    for (const anchor of annotation.anchors ?? []) {
      const isPrompt = anchor.file === 'prompt.md';
      const position = locate(isPrompt ? projection.text : answer, anchor);
      if (!position) continue;
      targets.set(anchor.id, position);
      (isPrompt ? promptRanges : answerRanges).push({
        ...position, id: annotation.id, judgment: annotation.judgment,
      });
    }
    locations.set(annotation.id, targets);
  }
  paintPrompt(projection, promptRanges);
  return { prompt: prompt.innerHTML, answerRanges, locations, original: answer };
});

const detail = computed(() => {
  const annotation = props.review.annotations.find(({ id }) => id === props.selectedId);
  if (!annotation) return null;
  const targets = resolved.value.locations.get(annotation.id) ?? new Map<string, Located>();
  const missed = (annotation.anchors?.length ?? 0) - targets.size;
  return {
    annotation, missed,
    options: (annotation.options ?? []).map((option) => ({
      label: option.label,
      preview: previewOption(option, targets, resolved.value.original),
    })),
  };
});

const option = computed(() => detail.value?.options[activeOption.value] ?? detail.value?.options[0]);
const answerPieces = computed(() => {
  const { original, answerRanges } = resolved.value;
  return markPieces(original, answerRanges, option.value?.preview ?? undefined);
});

watch(() => props.selectedId, (id) => {
  endDrag();
  manualPosition.value = undefined;
  activeOption.value = 0;
  seekTarget = Boolean(id);
  if (props.hoveredId) emit('hover', '');
  const active = document.activeElement;
  if (active instanceof HTMLElement && active.dataset.reviewItem === id) {
    trigger = active;
    preferChangeTarget = true;
  } else if (!trigger?.dataset.annotationIds?.split(' ').includes(id)) {
    trigger = undefined;
    preferChangeTarget = true;
  }
}, { flush: 'sync', immediate: true });

function selectOption(index: number) {
  seekTarget = true;
  preferChangeTarget = true;
  activeOption.value = index;
}

function choose(id: string, element?: HTMLElement) {
  trigger = element;
  preferChangeTarget = !element;
  emit('select', id);
}

function stepAnnotation(delta: number) {
  const list = navigableIds.value;
  if (!list.length) return;
  const index = currentIndex.value;
  const nextIndex = index === -1
    ? (delta > 0 ? 0 : list.length - 1)
    : (index + delta + list.length) % list.length;
  trigger = undefined;
  preferChangeTarget = true;
  emit('select', list[nextIndex]);
}

function interact(event: MouseEvent | KeyboardEvent) {
  if (event instanceof KeyboardEvent && event.key !== 'Enter' && event.key !== ' ') return;
  const clickedInGrid = event instanceof MouseEvent && pressedInGrid;
  if (event instanceof MouseEvent) pressedInGrid = false;
  const mark = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-annotation-ids]') : null;
  if (!mark) {
    if (clickedInGrid && detail.value && !window.getSelection()?.toString()) {
      closeDetail();
    }
    return;
  }
  const ids = mark.dataset.annotationIds?.split(' ');
  if (!ids?.length) return;
  event.preventDefault();
  if (ids.length === 1 && ids[0] === props.selectedId) {
    closeDetail();
    return;
  }
  const current = ids.indexOf(props.selectedId);
  choose(ids[(current + 1) % ids.length], mark);
  if (event instanceof KeyboardEvent) {
    void nextTick(() => popover.value?.focus({ preventScroll: true }));
  }
}

function onGridOver(event: PointerEvent) {
  const mark = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-annotation-ids]') : null;
  const ids = mark?.dataset.annotationIds?.split(' ') ?? [];
  if (!ids.length) {
    if (props.hoveredId) emit('hover', '');
    return;
  }
  const matched = ids.find((id) => id === props.selectedId) ?? ids.find((id) => filteredIds.value.has(id)) ?? ids[0];
  if (matched && matched !== props.hoveredId) emit('hover', matched);
}

function onGridLeave() {
  if (props.hoveredId) emit('hover', '');
}

watchPostEffect(() => {
  void resolved.value;
  void answerPieces.value;
  const activeSet = filteredIds.value;
  const hasSelection = Boolean(props.selectedId);
  const selectedMarks: HTMLElement[] = [];
  for (const mark of grid.value?.querySelectorAll<HTMLElement>('[data-annotation-ids]') ?? []) {
    const ids = mark.dataset.annotationIds?.split(' ') ?? [];
    const pressed = ids.includes(props.selectedId);
    const hovered = Boolean(props.hoveredId && ids.includes(props.hoveredId));
    const matchesFilter = props.activeFilter === 'all' || ids.some((id) => activeSet.has(id));
    mark.classList.toggle('is-selected', pressed);
    mark.classList.toggle('is-hovered', hovered && !pressed);
    mark.classList.toggle('is-filtered-out', !matchesFilter && !pressed);
    mark.classList.toggle('is-muted', hasSelection && !pressed && !hovered && matchesFilter);
    mark.setAttribute('aria-pressed', String(pressed));
    if (pressed) selectedMarks.push(mark);
  }
  const clickedMark = !preferChangeTarget ? selectedMarks.find((mark) => mark === trigger) : undefined;
  const target = clickedMark ??
    selectedMarks.find((mark) => mark.hasAttribute('data-change-target')) ??
    selectedMarks.find((mark) => mark === trigger) ??
    selectedMarks[0];
  reference.value = target;
  if (seekTarget) {
    seekTarget = false;
    if (target) {
      const rect = target.getBoundingClientRect();
      if (rect.top < 74 || rect.bottom > window.innerHeight - 40) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      }
    } else if (!isManual.value) {
      void nextTick(() => popover.value?.scrollIntoView({ block: 'nearest' }));
    }
  }
});

watch([reference, popover, isManual], ([anchor, panel, manual], _old, onCleanup) => {
  anchoredPosition.value = undefined;
  if (!anchor || !panel || manual) return;
  let current = true;
  const cleanup = autoUpdate(anchor, panel, () => {
    void computePosition(anchor, panel, {
      strategy: 'fixed',
      placement: 'bottom-start',
      middleware: [
        inline(),
        offset(10),
        flip({ fallbackPlacements: ['top-start', 'right-start', 'left-start'], padding: 14 }),
        shift({ boundary: grid.value, padding: 8 }),
        shift({ padding: 12 }),
        hide(),
      ],
    }).then(({ x, y, middlewareData }) => {
      if (current) anchoredPosition.value = { x, y, visible: !middlewareData.hide?.referenceHidden };
    });
  });
  onCleanup(() => { current = false; cleanup(); });
}, { flush: 'post' });

function withinViewport(point: Point, panel: HTMLElement): Point {
  const { clientWidth, clientHeight } = document.documentElement;
  const { width, height } = panel.getBoundingClientRect();
  return {
    x: Math.max(12, Math.min(point.x, clientWidth - width - 12)),
    y: Math.max(12, Math.min(point.y, clientHeight - height - 12)),
  };
}

watch([isManual, popover], ([manual, panel], _old, onCleanup) => {
  if (!manual || !panel) return;
  const constrain = () => {
    const position = manualPosition.value;
    if (!position) return;
    const next = withinViewport(position, panel);
    if (next.x !== position.x || next.y !== position.y) manualPosition.value = { ...next, width: position.width };
  };
  constrain();
  const observer = new ResizeObserver(constrain);
  observer.observe(panel);
  window.addEventListener('resize', constrain);
  onCleanup(() => {
    observer.disconnect();
    window.removeEventListener('resize', constrain);
  });
}, { flush: 'post' });

function startDrag(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0 || drag || !grid.value || !popover.value) return;
  // A captured drag can emit a click on the grid even though the press began on the grip.
  pressedInGrid = false;
  const { x, y, width } = popover.value.getBoundingClientRect();
  drag = { pointer: event.pointerId, start: { x: event.clientX, y: event.clientY }, origin: { x, y }, width };
  event.preventDefault();
}

function moveDetail(event: PointerEvent) {
  if (!drag || drag.pointer !== event.pointerId || !popover.value) return;
  const dx = event.clientX - drag.start.x;
  const dy = event.clientY - drag.start.y;
  if (!dragging.value) {
    if (Math.abs(dx) + Math.abs(dy) < 4) return;
    // Capture only after movement so a double-click still reaches the grip.
    // The grid stays mounted when the fallback card moves to the page overlay.
    grid.value?.setPointerCapture(event.pointerId);
    dragging.value = true;
  }
  const position = withinViewport({ x: drag.origin.x + dx, y: drag.origin.y + dy }, popover.value);
  manualPosition.value = { ...position, width: drag.width };
}

function endDrag(event?: PointerEvent) {
  if (!drag || (event && event.pointerId !== drag.pointer)) return;
  const { pointer } = drag;
  drag = undefined;
  dragging.value = false;
  if (grid.value?.hasPointerCapture(pointer)) grid.value.releasePointerCapture(pointer);
}

function resetPosition() {
  manualPosition.value = undefined;
}

function cancelDrag() {
  endDrag();
}

function nudgeDetail(event: KeyboardEvent) {
  const step = 24;
  let dx = 0;
  let dy = 0;
  switch (event.key) {
    case 'ArrowLeft': dx = -step; break;
    case 'ArrowRight': dx = step; break;
    case 'ArrowUp': dy = -step; break;
    case 'ArrowDown': dy = step; break;
    default: return;
  }
  const panel = popover.value;
  if (!panel) return;
  event.preventDefault();
  const handle = event.currentTarget as HTMLElement;
  const { x, y, width } = panel.getBoundingClientRect();
  const position = withinViewport({ x: x + dx, y: y + dy }, panel);
  manualPosition.value = { ...position, width };
  void nextTick(() => handle.focus({ preventScroll: true }));
}

async function copySuggestion() {
  const text = option.value?.preview?.suggestion;
  if (!text) return;
  const ok = await copyText(text);
  emit('notify', ok ? '已复制修改建议' : '复制失败');
}

function closeDetail() {
  emit('close');
  trigger?.focus({ preventScroll: true });
  trigger = undefined;
}

function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape' && detail.value) {
    closeDetail();
    return;
  }
  const target = event.target as HTMLElement | null;
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
    return;
  }
  if ((event.key === '[' && !event.ctrlKey && !event.metaKey && !event.altKey) || (event.altKey && event.key === 'ArrowLeft')) {
    event.preventDefault();
    stepAnnotation(-1);
  } else if ((event.key === ']' && !event.ctrlKey && !event.metaKey && !event.altKey) || (event.altKey && event.key === 'ArrowRight')) {
    event.preventDefault();
    stepAnnotation(1);
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKey);
  window.addEventListener('pointermove', moveDetail);
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
  window.addEventListener('blur', cancelDrag);
});
onUnmounted(() => {
  window.removeEventListener('keydown', onKey);
  window.removeEventListener('pointermove', moveDetail);
  window.removeEventListener('pointerup', endDrag);
  window.removeEventListener('pointercancel', endDrag);
  window.removeEventListener('blur', cancelDrag);
});
</script>

<template>
  <div class="report-overview" :class="{ 'no-score': !scoreInfo }">
    <div class="report-summary">
      <div class="report-summary-head">
        <p class="review-kicker">
          {{ reviewStatus[review.status] }}<template v-if="review.level"> · {{ review.level }}</template><template v-if="review.task"> · {{ taskLabel[review.task] }}</template>
        </p>
        <span v-if="!scoreInfo" class="no-score-tag">未提供估分</span>
      </div>
      <p v-if="review.summary" class="review-summary-text">{{ review.summary }}</p>
      <p v-else-if="review.status === 'complete' && !review.annotations.length" class="review-summary-text">未发现明显问题。</p>
    </div>
    <section v-if="scoreInfo" class="review-score" :class="'score-' + scoreInfo.tone" aria-labelledby="review-score-title">
      <h2 id="review-score-title">练习估分</h2>
      <p class="review-score-value">
        <strong>{{ scoreInfo.score.value }}</strong> <span>/ {{ scoreInfo.score.out_of }}</span>
      </p>
      <div class="score-meter" aria-hidden="true">
        <span class="score-meter-fill" :style="{ width: scoreInfo.percent + '%' }"></span>
      </div>
      <p class="review-score-note"><strong>评分依据：</strong>{{ scoreInfo.score.note }}</p>
    </section>
  </div>

  <section v-if="review.questions?.length" class="review-questions" aria-label="待补充">
    <strong>待补充</strong>
    <ul><li v-for="(question, index) in review.questions" :key="index">{{ question }}</li></ul>
  </section>

  <div ref="grid" class="editor-grid review-grid" @click="interact" @keydown="interact"
    @pointerover="onGridOver" @pointerleave="onGridLeave"
    @pointerdown="pressedInGrid = $event.isPrimary && $event.button === 0" @lostpointercapture="endDrag">
    <section class="editor-pane prompt-pane" aria-labelledby="review-prompt-title">
      <div class="pane-head"><h2 id="review-prompt-title">题面</h2></div>
      <div class="reading-surface"><div class="markdown-content reviewed-prompt" v-html="resolved.prompt"></div></div>
      <PanelResizeHandle panel="promptHeight" label="调整题面高度" axis="y" target="parent" :min="180" :max="1600" />
    </section>
    <PanelResizeHandle class="editor-width-handle" panel="promptRatio" label="调整题面与答题区宽度"
      axis="x" target="previous" :min="180" :max="1600" :min-other="200" />
    <section class="editor-pane answer-pane" aria-labelledby="review-answer-title">
      <div class="pane-head">
        <h2 id="review-answer-title">我的英文原稿</h2>
        <span v-if="activeFilter !== 'all'" class="filter-pill" :class="'tone-' + activeFilter">
          仅高亮：{{ judgmentLabel[activeFilter] }}
        </span>
      </div>
      <div class="reading-surface english-text" lang="en"><template v-for="(piece, index) in answerPieces" :key="index"><mark
          v-if="piece.ids.length" class="inline-mark" :class="'tone-' + piece.judgment" :data-annotation-ids="piece.ids.join(' ')"
          :data-change-target="piece.changeTarget || undefined" role="button" tabindex="0" :aria-label="'查看批注：' + piece.text"><del
            v-if="piece.removed" class="original-removal">{{ piece.text }}</del><template v-else>{{ piece.text }}</template></mark><template
          v-else>{{ piece.text }}</template></template></div>
      <PanelResizeHandle panel="answerHeight" label="调整答题区高度" axis="y" target="parent" :min="220" :max="1600" />
    </section>
  </div>

  <Teleport v-if="detail" :to="floating ? 'body' : '#review-fallback'">
  <aside ref="popover" class="annotation-detail" :class="['tone-' + detail.annotation.judgment, { 'is-floating': floating, 'is-dragging': dragging }]"
    :style="detailStyle" tabindex="-1" aria-label="当前批注" aria-live="polite" @pointerenter="emit('hover', '')">
    <div class="annotation-head">
      <button class="detail-grip" type="button" title="拖动详情卡（双击复位）" aria-label="移动详情卡（方向键）"
        @pointerdown="startDrag" @keydown="nudgeDetail" @dblclick="resetPosition">
        <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round">
          <path d="M3 5.5h10M3 10.5h10"/>
        </svg>
        <span class="judgment" :class="'tone-' + detail.annotation.judgment">
          {{ judgmentLabel[detail.annotation.judgment] }} · {{ kindLabel[detail.annotation.kind] }}
        </span>
      </button>
      <div class="detail-head-actions">
        <div v-if="navigableIds.length > 1 && currentIndex >= 0" class="detail-stepper" role="group" aria-label="切换批注">
          <button type="button" class="step-btn" title="上一条批注 ([)" aria-label="上一条批注" @click="stepAnnotation(-1)">‹</button>
          <span class="step-count">{{ currentIndex + 1 }}/{{ navigableIds.length }}</span>
          <button type="button" class="step-btn" title="下一条批注 (])" aria-label="下一条批注" @click="stepAnnotation(1)">›</button>
        </div>
        <button v-if="isManual && reference" type="button" class="text-button reset-pos-btn" title="回到原锚点位置"
          @click="resetPosition">复位</button>
        <button class="close-detail" type="button" aria-label="关闭批注" @click="closeDetail">×</button>
      </div>
    </div>
    <p class="annotation-note">{{ detail.annotation.note }}</p>
    <p v-if="detail.missed" class="review-small">有 {{ detail.missed }} 处引文无法唯一定位。</p>
    <div v-if="detail.options.length > 1" class="edit-options segmented" role="group" aria-label="备选改法">
      <button v-for="(candidate, index) in detail.options" :key="index" type="button" :aria-pressed="activeOption === index"
        @click="selectOption(index)">{{ candidate.label || '改法 ' + (index + 1) }}</button>
    </div>
    <section v-if="option" class="edit-option">
      <div class="edit-option-head">
        <h3>{{ detail.options.length === 1 && option.label ? option.label : '修改预览' }}</h3>
        <button v-if="option.preview?.suggestion" type="button" class="text-button copy-suggestion-btn"
          @click="copySuggestion">复制建议</button>
      </div>
      <template v-if="option.preview">
        <div v-for="(window, part) in option.preview.windows" :key="part" class="edit-part">
          <p class="edit-line edit-line-before">
            <span class="edit-label">原文</span><span class="edit-text" lang="en"><template v-for="(piece, i) in window.before" :key="i"><del
              v-if="piece.changed">{{ piece.text }}</del><template v-else>{{ piece.text }}</template></template></span>
          </p>
          <p class="edit-line edit-line-after">
            <span class="edit-label">建议</span><span class="edit-text" lang="en"><template v-for="(piece, i) in window.after" :key="i"><ins
              v-if="piece.changed">{{ piece.text }}</ins><template v-else>{{ piece.text }}</template></template></span>
          </p>
        </div>
      </template>
      <p v-else class="review-small">这组修改无法准确定位，请参考上面的说明。</p>
    </section>
  </aside>
  </Teleport>
</template>
