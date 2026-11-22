<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { Judgment, ReviewState } from '../shared/practice.ts';
import { judgmentLabel, kindLabel, reviewStatus } from './review-labels.ts';

const props = defineProps<{ state: ReviewState; unavailable: boolean; active: boolean; selectedId: string; busy: boolean }>();
const emit = defineEmits<{ toggle: []; select: [id: string] }>();
const filter = ref<Judgment | 'all'>('all');
const review = computed(() => props.state.state === 'ready' ? props.state.review : null);
const annotations = computed(() => review.value?.annotations ?? []);
const categories = computed(() => (Object.keys(judgmentLabel) as Judgment[]).map((judgment) => ({
  judgment,
  count: annotations.value.filter((annotation) => annotation.judgment === judgment).length,
})).filter(({ judgment, count }) => count || judgment === 'error' || judgment === 'suggestion'));
const listed = computed(() => filter.value === 'all' ? annotations.value :
  annotations.value.filter((annotation) => annotation.judgment === filter.value));

watch(() => props.selectedId, (id) => {
  if (id && !listed.value.some((annotation) => annotation.id === id)) filter.value = 'all';
});
</script>

<template>
  <aside class="review-sidebar" aria-label="批改侧栏">
    <section class="rail-card review-actions" aria-labelledby="rail-title">
      <div class="rail-heading">
        <h2 id="rail-title">批改</h2>
        <span v-if="review" class="rail-status">{{ reviewStatus[review.status] }}</span>
      </div>
      <button v-if="review" class="control review-toggle" :class="{ primary: !active }" type="button"
        :disabled="busy" @click="emit('toggle')">{{ active ? '返回作答' : '查看批改' }}</button>
      <p v-if="unavailable" class="rail-note" role="status">暂时无法检查批改文件。</p>
      <p v-else-if="state.state === 'invalid'" class="rail-note rail-error" role="status">{{ state.message }}</p>
      <p v-else-if="state.state === 'pending'" class="rail-note" role="status">等待 Agent 批改</p>
    </section>

    <section v-if="review && annotations.length" class="rail-card category-card" aria-labelledby="category-title">
      <div class="rail-heading">
        <h2 id="category-title">批注类型</h2>
        <button type="button" class="text-button all-filter" :aria-pressed="filter === 'all'"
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

    <section v-if="review && annotations.length" class="rail-card annotation-list" aria-labelledby="annotation-list-title">
      <div class="rail-heading">
        <h2 id="annotation-list-title">批注清单</h2>
        <span class="rail-count">{{ listed.length }} 条</span>
      </div>
      <div id="review-fallback"></div>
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
    </section>
  </aside>
</template>
