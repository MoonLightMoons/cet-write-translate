<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import type { Judgment, ReviewReport } from '../shared/practice.ts';
import { judgmentLabel, kindLabel, reviewStatus } from './review-labels.ts';

const props = defineProps<{
  reports: ReviewReport[];
  activeReport?: Extract<ReviewReport, { state: 'ready' }>;
  unavailable: boolean;
  selectedId: string;
  activeFilter: Judgment | 'all';
  hoveredId: string;
  busy: boolean;
  dirty: boolean;
  checking: boolean;
  folder: string;
}>();
const emit = defineEmits<{
  selectReport: [file: string];
  returnToAnswer: [];
  select: [id: string];
  filter: [value: Judgment | 'all'];
  hover: [id: string];
  refresh: [];
  copyFolder: [];
  modelReview: [];
}>();

const listContainer = ref<HTMLElement>();
const compactListOpen = ref(false);
const annotations = computed(() => props.activeReport?.review.annotations ?? []);
const categories = computed(() => (Object.keys(judgmentLabel) as Judgment[]).map((judgment) => ({
  judgment,
  count: annotations.value.filter((annotation) => annotation.judgment === judgment).length,
})).filter(({ judgment, count }) => count || judgment === 'error' || judgment === 'suggestion'));
const listed = computed(() => props.activeFilter === 'all' ? annotations.value :
  annotations.value.filter((annotation) => annotation.judgment === props.activeFilter));

watch(() => props.activeReport?.file, () => {
  compactListOpen.value = false;
});
watch(() => props.selectedId, (id) => {
  if (!id) return;
  if (!listed.value.some((annotation) => annotation.id === id)) {
    emit('filter', 'all');
  }
  void nextTick(() => {
    const item = listContainer.value?.querySelector<HTMLElement>(`[data-review-item="${CSS.escape(id)}"]`);
    item?.scrollIntoView({ block: 'nearest' });
  });
});

function toggleSelect(id: string) {
  emit('select', props.selectedId === id ? '' : id);
}
</script>

<template>
  <aside class="review-sidebar" aria-label="批改侧栏">
    <section class="rail-card report-card" aria-labelledby="rail-title">
      <div class="rail-heading">
        <h2 id="rail-title">批改报告</h2>
        <div class="rail-heading-end">
          <button type="button" class="icon-mini" :class="{ 'is-spinning': checking }"
            :disabled="busy || checking" title="立即检查新的批改报告" aria-label="刷新批改报告"
            @click="emit('refresh')">
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M13.5 8a5.5 5.5 0 1 1-1.4-3.7M13.5 2.5v2.7h-2.7"/>
            </svg>
          </button>
          <button v-if="activeReport" type="button" class="text-button rail-action rail-return"
            :class="{ 'has-draft': dirty }" :disabled="busy" @click="emit('returnToAnswer')">
            <span v-if="dirty" class="draft-dot" aria-hidden="true"></span>
            {{ dirty ? '返回修改' : '返回作答' }}
          </button>
        </div>
      </div>
      <button type="button" class="control rail-model-button" :disabled="busy" @click="emit('modelReview')">模型批改</button>
      <ul v-if="reports.length" class="questions review-reports">
        <li v-for="report in reports" :key="report.file">
          <button v-if="report.state === 'ready'" type="button" class="question-link"
            :aria-current="activeReport?.file === report.file ? 'true' : undefined"
            :title="report.review.title ?? report.file" :disabled="busy" @click="emit('selectReport', report.file)">
            <span>{{ report.title }}</span>
            <span v-if="report.review.score" class="rail-score">
              {{ report.review.score.value }} / {{ report.review.score.out_of }}
            </span>
            <span v-else class="rail-status">{{ reviewStatus[report.review.status] }}</span>
          </button>
          <div v-else class="review-file-error" :title="report.file">
            <span>{{ report.title }}</span><p class="rail-note rail-error">{{ report.message }}</p>
          </div>
        </li>
      </ul>
      <p v-if="unavailable" class="rail-note" role="status">暂时无法检查批改文件。</p>
      <div v-else-if="!reports.length" class="waiting-review" role="status">
        <p class="waiting-status"><span class="pulse-dot" aria-hidden="true"></span> 等待 Agent 批改</p>
        <p class="rail-note">将本轮目录交给本地 Agent，批改完成后会自动出现。</p>
        <button type="button" class="copy-path-card" :title="folder" @click="emit('copyFolder')">
          <span class="copy-path-label">复制本轮目录路径</span>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <rect x="5.5" y="5.5" width="7.5" height="8" rx="1.5"/>
            <path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5"/>
          </svg>
        </button>
      </div>
    </section>

    <section v-if="activeReport && annotations.length" class="rail-card category-card" aria-labelledby="category-title">
      <div class="rail-heading">
        <h2 id="category-title">批注类型</h2>
        <button type="button" class="text-button rail-action all-filter" :aria-pressed="activeFilter === 'all'"
          @click="emit('filter', 'all')">全部</button>
      </div>
      <div class="category-grid">
        <button v-for="{ judgment, count } in categories" :key="judgment" type="button" class="category-tile"
          :class="'tone-' + judgment" :aria-pressed="activeFilter === judgment"
          @click="emit('filter', activeFilter === judgment ? 'all' : judgment)">
          <span>{{ judgmentLabel[judgment] }}</span><strong>{{ count }}</strong>
        </button>
      </div>
    </section>

    <section v-if="activeReport && annotations.length" class="rail-card annotation-list"
      :class="{ 'is-compact-open': compactListOpen }" aria-labelledby="annotation-list-title">
      <div class="rail-heading">
        <h2 id="annotation-list-title">批注清单</h2>
        <div class="rail-heading-end">
          <span class="rail-count">{{ listed.length }} 条</span>
          <button type="button" class="text-button rail-action list-toggle" :aria-expanded="compactListOpen"
            @click="compactListOpen = !compactListOpen">{{ compactListOpen ? '收起' : '展开' }}</button>
        </div>
      </div>
      <div class="annotation-content">
        <div id="review-fallback"></div>
        <div ref="listContainer" class="annotation-list-body">
          <p v-if="!listed.length" class="rail-note">暂无此类批注。</p>
          <ul v-else @pointerleave="emit('hover', '')">
            <li v-for="annotation in listed" :key="annotation.id">
              <button type="button" class="annotation-list-button"
                :class="{ 'is-hovered': hoveredId === annotation.id && selectedId !== annotation.id }"
                :aria-pressed="selectedId === annotation.id"
                :data-review-item="annotation.id" :disabled="busy"
                @click="toggleSelect(annotation.id)"
                @pointerenter="emit('hover', annotation.id)"
                @focus="emit('hover', annotation.id)"
                @blur="emit('hover', '')">
                <span class="judgment" :class="'tone-' + annotation.judgment">{{ kindLabel[annotation.kind] }}</span>
                <span class="annotation-excerpt">{{ annotation.note }}</span>
              </button>
            </li>
          </ul>
        </div>
      </div>
    </section>
  </aside>
</template>
