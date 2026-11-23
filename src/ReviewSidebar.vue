<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { Judgment, ReviewReport } from '../shared/practice.ts';
import { judgmentLabel, kindLabel, reviewStatus } from './review-labels.ts';

const props = defineProps<{
  reports: ReviewReport[];
  activeReport?: Extract<ReviewReport, { state: 'ready' }>;
  unavailable: boolean;
  selectedId: string;
  busy: boolean;
}>();
const emit = defineEmits<{ selectReport: [file: string]; returnToAnswer: []; select: [id: string] }>();
const filter = ref<Judgment | 'all'>('all');
const compactListOpen = ref(false);
const annotations = computed(() => props.activeReport?.review.annotations ?? []);
const categories = computed(() => (Object.keys(judgmentLabel) as Judgment[]).map((judgment) => ({
  judgment,
  count: annotations.value.filter((annotation) => annotation.judgment === judgment).length,
})).filter(({ judgment, count }) => count || judgment === 'error' || judgment === 'suggestion'));
const listed = computed(() => filter.value === 'all' ? annotations.value :
  annotations.value.filter((annotation) => annotation.judgment === filter.value));

watch(() => props.activeReport?.file, () => {
  filter.value = 'all';
  compactListOpen.value = false;
});
watch(() => props.selectedId, (id) => {
  if (id && !listed.value.some((annotation) => annotation.id === id)) filter.value = 'all';
});
</script>

<template>
  <aside class="review-sidebar" aria-label="批改侧栏">
    <section class="rail-card" aria-labelledby="rail-title">
      <div class="rail-heading">
        <h2 id="rail-title">批改报告</h2>
        <button v-if="activeReport" type="button" class="text-button rail-action" :disabled="busy"
          @click="emit('returnToAnswer')">返回作答</button>
      </div>
      <ul v-if="reports.length" class="questions review-reports">
        <li v-for="report in reports" :key="report.file">
          <button v-if="report.state === 'ready'" type="button" class="question-link"
            :aria-current="activeReport?.file === report.file ? 'true' : undefined"
            :title="report.file" :disabled="busy" @click="emit('selectReport', report.file)">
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
      <p v-else-if="!reports.length" class="rail-note" role="status">等待 Agent 批改</p>
    </section>

    <section v-if="activeReport && annotations.length" class="rail-card category-card" aria-labelledby="category-title">
      <div class="rail-heading">
        <h2 id="category-title">批注类型</h2>
        <button type="button" class="text-button rail-action all-filter" :aria-pressed="filter === 'all'"
          @click="filter = 'all'">全部</button>
      </div>
      <div class="category-grid">
        <button v-for="{ judgment, count } in categories" :key="judgment" type="button" class="category-tile"
          :class="'tone-' + judgment" :aria-pressed="filter === judgment"
          @click="filter = filter === judgment ? 'all' : judgment">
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
      <div id="review-fallback"></div>
      <div class="annotation-list-body">
        <p v-if="!listed.length" class="rail-note">暂无此类批注。</p>
        <ul v-else>
          <li v-for="annotation in listed" :key="annotation.id">
            <button type="button" class="annotation-list-button" :aria-pressed="selectedId === annotation.id"
              :data-review-item="annotation.id" :disabled="busy" @click="emit('select', annotation.id)">
              <span class="judgment" :class="'tone-' + annotation.judgment">{{ kindLabel[annotation.kind] }}</span>
              <span class="annotation-excerpt">{{ annotation.note }}</span>
            </button>
          </li>
        </ul>
      </div>
    </section>
  </aside>
</template>
