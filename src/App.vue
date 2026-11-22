<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import { MAX_ANSWER_LENGTH, MAX_PROMPT_LENGTH } from '../shared/practice.ts';
import type { PracticeDetail, PracticeSummary, ReviewReport } from '../shared/practice.ts';
import { api } from './api.ts';
import { renderPrompt } from './markdown.ts';
import ReviewPanel from './ReviewPanel.vue';
import ReviewSidebar from './ReviewSidebar.vue';

const narrow = () => window.matchMedia('(max-width: 740px)').matches;
const sidebar = ref(!narrow());
const practices = ref<PracticeSummary[]>([]);
const current = shallowRef<PracticeDetail | null>(null);
const prompt = ref('');
const answer = ref('');
const promptMode = ref<'edit' | 'preview'>('edit');
const busy = ref(false);
const error = ref('');
const reports = shallowRef<ReviewReport[]>([]);
const reviewUnavailable = ref(false);
const selectedReportFile = ref('');
const selectedAnnotationId = ref('');
let fetchingReview: PracticeDetail | undefined;
let reviewTimer: number | undefined;
const promptInput = ref<HTMLTextAreaElement>();
const dirty = computed(() => current.value
  ? prompt.value !== current.value.attempt.prompt || answer.value !== current.value.attempt.answer
  : Boolean(prompt.value || answer.value));
const canSave = computed(() => !busy.value && dirty.value && Boolean(prompt.value.trim() && answer.value.trim()));
const title = computed(() => current.value?.title ?? '新建练习');
const preview = computed(() => renderPrompt(prompt.value));
const words = computed(() => answer.value.match(/[\p{Script=Latin}\p{N}]+(?:['’\u2010-][\p{Script=Latin}\p{N}]+)*/gu)?.length ?? 0);
const round = (id: string) => `第 ${Number(id)} 轮`;
const describe = (value: unknown) => value instanceof Error ? value.message : '无法访问本地练习室。';
const activeReport = computed(() => {
  const report = reports.value.find(({ file }) => file === selectedReportFile.value);
  return report?.state === 'ready' ? report : undefined;
});

async function refreshList() {
  practices.value = await api.list();
}

function guard() {
  return !dirty.value || window.confirm('这份作答还没有保存。放弃当前编辑？');
}

function beforeUnload(event: BeforeUnloadEvent) {
  if (dirty.value) event.preventDefault();
}

function setPractice(detail: PracticeDetail) {
  current.value = detail;
  prompt.value = detail.attempt.prompt;
  answer.value = detail.attempt.answer;
  promptMode.value = 'preview';
  resetReview();
  void refreshReview();
}

function resetReview() {
  reports.value = [];
  reviewUnavailable.value = false;
  returnToAnswer();
}

function returnToAnswer() {
  selectedReportFile.value = '';
  selectedAnnotationId.value = '';
}

function selectReport(file: string) {
  if (busy.value || file === selectedReportFile.value) return;
  selectedReportFile.value = file;
  selectedAnnotationId.value = '';
}

async function refreshReview() {
  const detail = current.value;
  if (!detail || fetchingReview === detail) return;
  fetchingReview = detail;
  try {
    const next = await api.reviews(detail.id, detail.attempt.id);
    if (current.value !== detail) return;
    reviewUnavailable.value = false;
    if (JSON.stringify(next) !== JSON.stringify(reports.value)) reports.value = next;
    if (!activeReport.value) {
      returnToAnswer();
    } else if (!activeReport.value.review.annotations.some(({ id }) => id === selectedAnnotationId.value)) {
      selectedAnnotationId.value = '';
    }
  } catch {
    if (current.value === detail) reviewUnavailable.value = true;
  } finally {
    if (fetchingReview === detail) fetchingReview = undefined;
  }
}

function checkVisible() {
  if (!document.hidden) void refreshReview();
}

async function newPractice() {
  if (busy.value || !guard()) return;
  current.value = null;
  prompt.value = '';
  answer.value = '';
  promptMode.value = 'edit';
  resetReview();
  error.value = '';
  if (narrow()) sidebar.value = false;
  await nextTick();
  promptInput.value?.focus();
}

async function load(id: string, attempt?: string) {
  if (busy.value || (id === current.value?.id && (!attempt || attempt === current.value.attempt.id))) return;
  if (!guard()) return;
  error.value = '';
  busy.value = true;
  try {
    setPractice(await api.load(id, attempt));
    if (narrow()) sidebar.value = false;
  } catch (value) {
    error.value = describe(value);
  } finally {
    busy.value = false;
  }
}

function changeRound(event: Event) {
  const select = event.target as HTMLSelectElement;
  const detail = current.value;
  if (!detail) return;
  const next = select.value;
  select.value = detail.attempt.id;
  void load(detail.id, next);
}

async function save() {
  if (!canSave.value) return;
  error.value = '';
  busy.value = true;
  const input = { practiceId: current.value?.id, prompt: prompt.value, answer: answer.value };
  try {
    setPractice(await api.save(input));
    await refreshList();
  } catch (value) {
    error.value = describe(value);
  } finally {
    busy.value = false;
  }
}

async function openFolder() {
  const detail = current.value;
  if (!detail) return;
  error.value = '';
  try {
    await api.open(detail.id, detail.attempt.id);
  } catch (value) {
    error.value = describe(value);
  }
}

onMounted(() => {
  window.addEventListener('beforeunload', beforeUnload);
  document.addEventListener('visibilitychange', checkVisible);
  window.addEventListener('focus', checkVisible);
  reviewTimer = window.setInterval(checkVisible, 2500);
  void refreshList().catch((value: unknown) => { error.value = describe(value); });
});
onUnmounted(() => {
  window.removeEventListener('beforeunload', beforeUnload);
  document.removeEventListener('visibilitychange', checkVisible);
  window.removeEventListener('focus', checkVisible);
  window.clearInterval(reviewTimer);
});
</script>

<template>
  <header class="topbar">
    <div class="brand">
      <button class="icon-button" type="button" :aria-expanded="sidebar" aria-controls="question-list"
        :aria-label="sidebar ? '收起题目列表' : '展开题目列表'" @click="sidebar = !sidebar">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M9 5v14"/></svg>
      </button>
      <span class="brand-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d="M5 18.5h14M7 14.5l1-4 6.7-6.7 4 4-6.7 6.7-5 1Z"/><path d="m13 5.5 4 4"/></svg>
      </span>
      <span class="brand-title">四六级写译练习室</span>
    </div>
    <span class="brand-meta">CET-4 / CET-6</span>
  </header>

  <div class="shell" :class="{ 'sidebar-closed': !sidebar }">
    <aside v-show="sidebar" id="question-list" class="sidebar" aria-label="题目列表">
      <div class="sidebar-head">
        <h2>题目</h2>
        <button class="text-button new-button" type="button" :disabled="busy" @click="newPractice">
          <span aria-hidden="true">＋</span> 新建
        </button>
      </div>
      <p v-if="practices.length === 0" class="sidebar-empty">保存后，题目会出现在这里。</p>
      <ul v-else class="questions">
        <li v-for="item in practices" :key="item.id">
          <button type="button" class="question-link" :aria-current="current?.id === item.id ? 'true' : undefined"
            :disabled="busy" :title="item.title" @click="load(item.id)">
            <span>{{ item.title }}</span>
            <span v-if="item.attemptCount > 1" class="question-count">{{ item.attemptCount }} 轮</span>
          </button>
        </li>
      </ul>
      <p class="sidebar-foot"><span aria-hidden="true"></span> 保存在本机</p>
    </aside>

    <main class="workspace">
      <header class="workspace-head">
        <div class="page-title">
          <p class="kicker">写作 / 汉译英</p>
          <h1>{{ title }}</h1>
        </div>
        <div class="toolbar">
          <select v-if="current && current.attempts.length > 1" aria-label="作答轮次" class="control"
            :value="current.attempt.id" :disabled="busy" @change="changeRound">
            <option v-for="id in [...current.attempts].reverse()" :key="id" :value="id">{{ round(id) }}</option>
          </select>
          <button v-if="current" class="control" type="button" :disabled="busy"
            :title="current.attempt.folder" @click="openFolder">打开文件夹</button>
          <button v-if="!activeReport" class="control primary" type="button" :disabled="!canSave" @click="save">保存本次练习</button>
        </div>
      </header>

      <p v-if="error" class="message error" role="alert">{{ error }}</p>
      <div class="work-layout-container">
        <div class="work-layout" :class="{ 'has-review-sidebar': current }">
          <div class="editor-region">
            <ReviewPanel v-if="current && activeReport" :key="current.attempt.folder + '/' + activeReport.file"
              :prompt="current.attempt.prompt" :answer="current.attempt.answer" :review="activeReport.review"
              :selected-id="selectedAnnotationId" @select="selectedAnnotationId = $event" @close="selectedAnnotationId = ''" />
            <div v-else class="editor-grid">
        <section class="editor-pane" aria-labelledby="prompt-title">
          <div class="pane-head">
            <h2 id="prompt-title">题面</h2>
            <div class="segmented" role="group" aria-label="题面显示方式">
              <button type="button" :aria-pressed="promptMode === 'edit'" @click="promptMode = 'edit'">编辑</button>
              <button type="button" :aria-pressed="promptMode === 'preview'" @click="promptMode = 'preview'">预览</button>
            </div>
          </div>
          <textarea v-if="promptMode === 'edit'" ref="promptInput" v-model="prompt" class="text-input prompt-input" aria-label="Markdown 题面"
            :maxlength="MAX_PROMPT_LENGTH" :disabled="busy" spellcheck="false"
            placeholder="粘贴题目，支持 Markdown。"></textarea>
          <div v-else class="reading-surface">
            <div v-if="prompt.trim()" class="markdown-content" v-html="preview"></div>
            <p v-else class="placeholder">题面还没有内容。</p>
          </div>
        </section>
        <section class="editor-pane" aria-labelledby="answer-title">
          <div class="pane-head">
            <h2 id="answer-title">我的英文答案</h2>
            <span class="word-count">{{ words }} 词</span>
          </div>
          <textarea v-model="answer" class="text-input answer-input" aria-labelledby="answer-title"
            :maxlength="MAX_ANSWER_LENGTH" :disabled="busy" spellcheck="false" placeholder="在这里写下你的作答。"></textarea>
        </section>
            </div>
            <footer class="workspace-foot">
              <span role="status">{{ busy ? '处理中…' : dirty ? '有未保存的编辑' : current ? `已保存 · ${round(current.attempt.id)}` : '写完后保存本次练习' }}</span>
            </footer>
          </div>
          <ReviewSidebar v-if="current" :key="current.attempt.folder" :reports="reports" :active-report="activeReport"
            :unavailable="reviewUnavailable" :selected-id="selectedAnnotationId" :busy="busy"
            @select-report="selectReport" @return-to-answer="returnToAnswer" @select="selectedAnnotationId = $event" />
        </div>
      </div>
    </main>
  </div>
</template>
