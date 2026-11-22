<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watchPostEffect } from 'vue';
import type { Review } from '../shared/practice.ts';
import { locate, markPieces, normalizeLines, previewOption } from './annotations.ts';
import type { Located, MarkRange } from './annotations.ts';
import { renderPrompt } from './markdown.ts';
import { paintPrompt, projectPrompt } from './prompt-marks.ts';
import { judgmentLabel, kindLabel, reviewStatus } from './review-labels.ts';

const props = defineProps<{ prompt: string; answer: string; review: Review; selectedId: string }>();
const emit = defineEmits<{ select: [id: string]; close: [] }>();
const grid = ref<HTMLElement>();
let trigger: HTMLElement | undefined;

const resolved = computed(() => {
  const prompt = document.createElement('div');
  // markdown-it escapes raw HTML; the remaining markup is only the rendered prompt.
  prompt.innerHTML = renderPrompt(props.prompt);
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
  return { prompt: prompt.innerHTML, answer: markPieces(answer, answerRanges), locations, original: answer };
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

function choose(id: string, element?: HTMLElement) {
  trigger = element;
  emit('select', id);
}

function interact(event: MouseEvent | KeyboardEvent) {
  if (event instanceof KeyboardEvent && event.key !== 'Enter' && event.key !== ' ') return;
  const mark = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-annotation-ids]') : null;
  if (!mark) return;
  const ids = mark.dataset.annotationIds?.split(' ');
  if (!ids?.length) return;
  event.preventDefault();
  const current = ids.indexOf(props.selectedId);
  choose(ids[(current + 1) % ids.length], mark);
}

watchPostEffect(() => {
  // Updating the rendered Markdown replaces its mark nodes.
  void resolved.value;
  for (const mark of grid.value?.querySelectorAll<HTMLElement>('[data-annotation-ids]') ?? []) {
    const pressed = mark.dataset.annotationIds?.split(' ').includes(props.selectedId) ?? false;
    mark.classList.toggle('is-selected', pressed);
    mark.setAttribute('aria-pressed', String(pressed));
  }
});

function closeDetail() {
  emit('close');
  trigger?.focus({ preventScroll: true });
  trigger = undefined;
}

function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape' && detail.value) closeDetail();
}

onMounted(() => window.addEventListener('keydown', onKey));
onUnmounted(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <div class="report-summary">
    <div>
      <p class="review-kicker">{{ reviewStatus[review.status] }}<template v-if="review.level"> · {{ review.level }}</template></p>
      <p v-if="review.summary" class="review-summary-text">{{ review.summary }}</p>
      <p v-else-if="review.status === 'complete' && !review.annotations.length" class="review-summary-text">未发现明显问题。</p>
    </div>
    <div v-if="review.score" class="review-score">
      <strong>{{ review.score.value }} <span>/ {{ review.score.out_of }}</span></strong>
      <span>练习估分 · {{ review.score.note }}</span>
    </div>
  </div>

  <section v-if="review.questions?.length" class="review-questions" aria-label="待补充">
    <strong>待补充</strong>
    <ul><li v-for="(question, index) in review.questions" :key="index">{{ question }}</li></ul>
  </section>

  <div ref="grid" class="editor-grid review-grid" @click="interact" @keydown="interact">
    <section class="editor-pane" aria-labelledby="review-prompt-title">
      <div class="pane-head"><h2 id="review-prompt-title">题面</h2></div>
      <div class="reading-surface"><div class="markdown-content reviewed-prompt" v-html="resolved.prompt"></div></div>
    </section>
    <section class="editor-pane" aria-labelledby="review-answer-title">
      <div class="pane-head">
        <h2 id="review-answer-title">我的英文原稿</h2>
      </div>
      <div class="reading-surface english-text" lang="en"><template v-for="(piece, index) in resolved.answer" :key="index"><mark
          v-if="piece.ids.length" class="inline-mark" :class="'tone-' + piece.judgment" :data-annotation-ids="piece.ids.join(' ')"
          role="button" tabindex="0" :aria-label="'查看批注：' + piece.text">{{ piece.text }}</mark><template v-else>{{ piece.text }}</template></template></div>
    </section>
  </div>

  <aside v-if="detail" class="annotation-detail" aria-label="当前批注" aria-live="polite">
    <div class="annotation-head">
      <span class="judgment" :class="'tone-' + detail.annotation.judgment">
        {{ judgmentLabel[detail.annotation.judgment] }} · {{ kindLabel[detail.annotation.kind] }}
      </span>
      <button class="close-detail" type="button" aria-label="关闭批注" @click="closeDetail">×</button>
    </div>
    <p class="annotation-note">{{ detail.annotation.note }}</p>
    <p v-if="detail.missed" class="review-small">有 {{ detail.missed }} 处引文无法唯一定位。</p>
    <section v-for="(option, index) in detail.options" :key="index" class="edit-option">
      <h3>{{ option.label || (detail.options.length > 1 ? '改法 ' + (index + 1) : '修改预览') }}</h3>
      <template v-if="option.preview">
        <div v-for="(window, part) in option.preview" :key="part" class="edit-part">
          <p class="edit-line">
            <span class="edit-label">原文</span><span class="edit-text" lang="en"><template v-for="(piece, i) in window.before" :key="i"><del
              v-if="piece.changed">{{ piece.text }}</del><template v-else>{{ piece.text }}</template></template></span>
          </p>
          <p class="edit-line">
            <span class="edit-label">建议</span><span class="edit-text" lang="en"><template v-for="(piece, i) in window.after" :key="i"><ins
              v-if="piece.changed">{{ piece.text }}</ins><template v-else>{{ piece.text }}</template></template></span>
          </p>
        </div>
      </template>
      <p v-else class="review-small">这组修改无法准确定位，请参考上面的说明。</p>
    </section>
  </aside>
</template>
