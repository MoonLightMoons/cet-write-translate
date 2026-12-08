<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import { MAX_ANSWER_LENGTH, MAX_PROMPT_LENGTH } from '../shared/practice.ts';
import type { Judgment, PracticeDetail, PracticeSummary, QuestionOrder, QuestionSortMode, ReviewReport } from '../shared/practice.ts';
import { api } from './api.ts';
import { copyText } from './clipboard.ts';
import { diffAnswers } from './diff.ts';
import { useFontPreferences } from './font-preferences.ts';
import { renderMarkdown } from './markdown.ts';
import { providePanelLayout } from './panel-layout.ts';
import ExamplePanel from './ExamplePanel.vue';
import FontSettings from './FontSettings.vue';
import ModelReviewDialog from './ModelReviewDialog.vue';
import PanelResizeHandle from './PanelResizeHandle.vue';
import PracticeTimer from './PracticeTimer.vue';
import QuestionActions from './QuestionActions.vue';
import QuestionSort from './QuestionSort.vue';
import ReviewPanel from './ReviewPanel.vue';
import ReviewSidebar from './ReviewSidebar.vue';
import RoundSelect from './RoundSelect.vue';

const drawerQuery = () => window.matchMedia('(max-width: 820px)');
const { sizes: panelSizes, style: panelStyle, classes: panelClasses } = providePanelLayout();
const { fonts, setFont, resetFonts } = useFontPreferences();
const isDrawerMode = ref(drawerQuery().matches);
const sidebar = ref(!isDrawerMode.value);
const practices = ref<PracticeSummary[]>([]);
const questionOrder = ref<QuestionOrder>({ mode: 'recent', ids: [] });
const searchQuery = ref('');
const draggingId = ref('');
const dropTarget = ref<{ id: string; after: boolean }>();
const current = shallowRef<PracticeDetail | null>(null);
const prompt = ref('');
const answer = ref('');
const promptMode = ref<'edit' | 'preview'>('edit');
const answerMode = ref<'edit' | 'diff'>('edit');
const previousAnswer = ref<string | null>(null);
const loadingPrevious = ref(false);
const previousError = ref('');
const busy = ref(false);
const error = ref('');
const reports = shallowRef<ReviewReport[]>([]);
const reviewUnavailable = ref(false);
const checkingReview = ref(false);
const selectedReportFile = ref('');
const selectedAnnotationId = ref('');
const reviewFilter = ref<Judgment | 'all'>('all');
const hoveredAnnotationId = ref('');
const toast = ref('');
let toastTimer: number | undefined;
let reviewLoadedFor = '';
let reportsRevision = 0;
let fetchingReview: PracticeDetail | undefined;
let reviewTimer: number | undefined;
let mediaQuery: MediaQueryList | undefined;
const promptInput = ref<HTMLTextAreaElement>();
const answerInput = ref<HTMLTextAreaElement>();
const importInput = ref<HTMLInputElement>();
const confirmDialog = ref<HTMLDialogElement>();
const confirmingExample = ref(false);
const deleteDialog = ref<HTMLDialogElement>();
const pendingDelete = shallowRef<PracticeSummary>();
const modelDialog = ref<InstanceType<typeof ModelReviewDialog>>();
const practiceTimer = ref<InstanceType<typeof PracticeTimer>>();
const examplePanel = ref<InstanceType<typeof ExamplePanel>>();
let resolveConfirm: ((choice: 'save' | 'discard' | 'cancel') => void) | undefined;

const dirty = computed(() => current.value
  ? prompt.value !== current.value.attempt.prompt || answer.value !== current.value.attempt.answer
  : Boolean(prompt.value || answer.value));
const exampleDirty = computed(() => examplePanel.value?.dirty ?? false);
const hasSavedAnswer = computed(() => Boolean(current.value?.attempt.answer.trim()));
const canSave = computed(() => !busy.value && dirty.value && Boolean(prompt.value.trim()) &&
  (!hasSavedAnswer.value || Boolean(answer.value.trim())));
const title = computed(() => current.value?.title ?? '新建练习');
const preview = computed(() => renderMarkdown(prompt.value));
const words = computed(() => answer.value.match(/[\p{Script=Latin}\p{N}]+(?:['’\u2010-][\p{Script=Latin}\p{N}]+)*/gu)?.length ?? 0);
const sentences = computed(() => {
  const trimmed = answer.value.trim();
  if (!trimmed) return 0;
  return trimmed.split(/[.!?]+(?:\s+|$)/).filter((part) => /[\p{Script=Latin}\p{N}]/u.test(part)).length;
});
const filteredPractices = computed(() => {
  const query = searchQuery.value.trim().toLowerCase();
  if (!query) return practices.value;
  return practices.value.filter((item) => item.title.toLowerCase().includes(query));
});
const canReorder = computed(() => questionOrder.value.mode === 'manual' && !searchQuery.value.trim() &&
  !busy.value && practices.value.length > 1);
const round = (id: string) => `第 ${Number(id)} 轮`;
const previousAttemptId = computed(() => {
  const detail = current.value;
  if (!detail) return undefined;
  const index = detail.attempts.indexOf(detail.attempt.id);
  return index > 0 ? detail.attempts[index - 1] : undefined;
});
const revisionDiff = computed(() => previousAnswer.value === null ? null : diffAnswers(previousAnswer.value, answer.value));
const describe = (value: unknown) => value instanceof Error ? value.message : '无法访问本地练习室。';
const activeReport = computed(() => {
  const report = reports.value.find(({ file }) => file === selectedReportFile.value);
  return report?.state === 'ready' ? report : undefined;
});

function notify(message: string) {
  toast.value = message;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { toast.value = ''; }, 2600);
}

function resizeTextarea(el?: HTMLTextAreaElement) {
  if (!el) return;
  const { scrollX, scrollY } = window;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
  if (window.scrollY !== scrollY) window.scrollTo(scrollX, scrollY);
}

function resizeVisibleEditors() {
  if (activeReport.value) return;
  if (panelSizes.promptHeight === null) resizeTextarea(promptInput.value);
  if (panelSizes.answerHeight === null) resizeTextarea(answerInput.value);
}

watch(fonts, () => {
  resizeVisibleEditors();
  void document.fonts.ready.then(resizeVisibleEditors);
}, { flush: 'post' });

const editorWidthSources = [
  () => panelSizes.questionWidth, () => panelSizes.reviewWidth, () => panelSizes.promptRatio,
  sidebar, hasSavedAnswer,
];
watch([prompt, promptMode, activeReport, () => panelSizes.promptHeight, ...editorWidthSources], () => {
  if (!activeReport.value && promptMode.value === 'edit' && panelSizes.promptHeight === null) {
    void nextTick(() => resizeTextarea(promptInput.value));
  }
}, { flush: 'post' });

watch([answer, answerMode, activeReport, () => panelSizes.answerHeight, ...editorWidthSources], () => {
  if (!activeReport.value && answerMode.value === 'edit' && panelSizes.answerHeight === null) {
    void nextTick(() => resizeTextarea(answerInput.value));
  }
}, { flush: 'post' });

async function refreshList() {
  const [items, order] = await Promise.all([api.list(), api.order()]);
  practices.value = items;
  questionOrder.value = order;
}

async function persistOrder(order: QuestionOrder) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    questionOrder.value = await api.setOrder(order);
    await refreshList();
  } catch (value) {
    error.value = describe(value);
  } finally {
    busy.value = false;
  }
}

function changeSort(mode: QuestionSortMode) {
  if (mode === questionOrder.value.mode) return;
  const previous = questionOrder.value.ids;
  const ids = mode === 'manual' && !previous.length ? practices.value.map(({ id }) => id) : previous;
  void persistOrder({ mode, ids });
}

function moveQuestion(source: string, target: string, after: boolean) {
  if (!canReorder.value || source === target) return;
  const original = practices.value.map(({ id }) => id);
  const ids = original.filter((id) => id !== source);
  const targetIndex = ids.indexOf(target);
  if (!original.includes(source) || targetIndex < 0) return;
  ids.splice(targetIndex + (after ? 1 : 0), 0, source);
  if (ids.some((id, index) => id !== original[index])) void persistOrder({ mode: 'manual', ids });
}

function moveBy(id: string, direction: -1 | 1) {
  const index = practices.value.findIndex((item) => item.id === id);
  const target = practices.value[index + direction];
  if (index >= 0 && target) moveQuestion(id, target.id, direction === 1);
}

function startDrag(event: DragEvent, id: string) {
  if (!canReorder.value || !event.dataTransfer) {
    event.preventDefault();
    return;
  }
  draggingId.value = id;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', id);
}

function dragOver(event: DragEvent, id: string) {
  if (!canReorder.value || !draggingId.value || draggingId.value === id) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  dropTarget.value = { id, after: event.clientY >= rect.top + rect.height / 2 };
}

function leaveDrag(event: DragEvent, id: string) {
  if (dropTarget.value?.id === id &&
      !(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) dropTarget.value = undefined;
}

function endDrag() {
  draggingId.value = '';
  dropTarget.value = undefined;
}

function dropQuestion(event: DragEvent, id: string) {
  if (!canReorder.value || !draggingId.value) return;
  event.preventDefault();
  const source = draggingId.value;
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  const after = event.clientY >= rect.top + rect.height / 2;
  endDrag();
  moveQuestion(source, id, after);
}

function settleConfirm(choice: 'save' | 'discard' | 'cancel') {
  confirmDialog.value?.close();
  const resolve = resolveConfirm;
  resolveConfirm = undefined;
  resolve?.(choice);
}

function onDialogClick(event: MouseEvent) {
  if (event.target === confirmDialog.value) settleConfirm('cancel');
}

async function guard(changesQuestion: boolean): Promise<boolean> {
  if (changesQuestion && examplePanel.value?.saving) return false;
  const exampleChanged = changesQuestion && exampleDirty.value;
  if (!dirty.value && !exampleChanged) return true;
  const dialog = confirmDialog.value;
  if (!dialog) return window.confirm('放弃未保存的编辑？');
  confirmingExample.value = exampleChanged;
  const choice = await new Promise<'save' | 'discard' | 'cancel'>((resolve) => {
    resolveConfirm = resolve;
    dialog.showModal();
  });
  if (choice === 'discard') return true;
  if (choice !== 'save') return false;
  if (exampleChanged && !(await examplePanel.value?.save())) return false;
  return !dirty.value || await save();
}

function beforeUnload(event: BeforeUnloadEvent) {
  if (dirty.value || exampleDirty.value) event.preventDefault();
}

function resetPreviousDiff() {
  answerMode.value = 'edit';
  previousAnswer.value = null;
  loadingPrevious.value = false;
  previousError.value = '';
}

async function showPreviousDiff() {
  const detail = current.value;
  const prevId = previousAttemptId.value;
  if (!detail || !prevId) return;
  answerMode.value = 'diff';
  if (previousAnswer.value !== null || loadingPrevious.value) return;
  loadingPrevious.value = true;
  previousError.value = '';
  try {
    const previous = await api.load(detail.id, prevId);
    if (current.value === detail) previousAnswer.value = previous.attempt.answer;
  } catch (value) {
    if (current.value === detail) previousError.value = describe(value);
  } finally {
    if (current.value === detail) loadingPrevious.value = false;
  }
}

function setPractice(detail: PracticeDetail) {
  current.value = detail;
  prompt.value = detail.attempt.prompt;
  answer.value = detail.attempt.answer;
  promptMode.value = 'preview';
  resetPreviousDiff();
  resetReview();
  void refreshReview();
}

function resetReview() {
  reports.value = [];
  reviewLoadedFor = '';
  reviewUnavailable.value = false;
  returnToAnswer();
}

function returnToAnswer() {
  selectedReportFile.value = '';
  selectedAnnotationId.value = '';
  reviewFilter.value = 'all';
  hoveredAnnotationId.value = '';
}

function selectReport(file: string) {
  if (busy.value || file === selectedReportFile.value) return;
  selectedReportFile.value = file;
  selectedAnnotationId.value = '';
  reviewFilter.value = 'all';
  hoveredAnnotationId.value = '';
}

function onModelReport(practice: PracticeDetail, report: ReviewReport, open: boolean) {
  if (current.value === practice) {
    reportsRevision++;
    if (!reports.value.some(({ file }) => file === report.file)) reports.value = [...reports.value, report];
    if (open) selectReport(report.file);
  }
  notify(`${round(practice.attempt.id)}的模型批改已保存`);
}

async function refreshReview(manual = false) {
  const detail = current.value;
  if (!detail?.attempt.answer.trim() || fetchingReview === detail) return;
  fetchingReview = detail;
  if (manual) checkingReview.value = true;
  const folder = detail.attempt.folder;
  const revision = reportsRevision;
  const previousFiles = new Set(reports.value.filter((r) => r.state === 'ready').map((r) => r.file));
  const alreadyLoaded = reviewLoadedFor === folder;
  try {
    const next = await api.reviews(detail.id, detail.attempt.id);
    if (current.value !== detail || revision !== reportsRevision) return;
    reviewUnavailable.value = false;
    const changed = JSON.stringify(next) !== JSON.stringify(reports.value);
    if (changed) reports.value = next;
    reviewLoadedFor = folder;
    if (alreadyLoaded) {
      const added = next.find((r) => r.state === 'ready' && !previousFiles.has(r.file));
      if (added) notify(`收到新的批改报告：${added.title}`);
      else if (manual) notify(changed ? '批改报告已更新' : '暂时没有新的批改报告');
    } else if (manual) {
      notify(next.length ? `已加载 ${next.length} 份批改报告` : '尚未检测到批改文件');
    }
    if (!activeReport.value) {
      returnToAnswer();
    } else if (!activeReport.value.review.annotations.some(({ id }) => id === selectedAnnotationId.value)) {
      selectedAnnotationId.value = '';
    }
  } catch {
    if (current.value === detail && revision === reportsRevision) {
      reviewUnavailable.value = true;
      if (manual) notify('暂时无法检查批改文件');
    }
  } finally {
    if (fetchingReview === detail) fetchingReview = undefined;
    if (manual) checkingReview.value = false;
  }
}

function checkVisible() {
  if (!document.hidden) void refreshReview();
}

async function importQuestions(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = '';
  if (busy.value || !files.length) return;
  error.value = '';
  busy.value = true;
  const failures: string[] = [];
  let imported = 0;
  let first: PracticeDetail | undefined;
  try {
    for (const file of files) {
      try {
        if (!/\.(md|txt)$/i.test(file.name)) throw new Error('仅支持 .md 和 .txt 文件');
        if (file.size > MAX_PROMPT_LENGTH * 4 + 3) throw new Error('题面太长');
        let text: string;
        try {
          text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
        } catch {
          throw new Error('请使用 UTF-8 编码的文本文件');
        }
        if (!text.trim()) throw new Error('题面为空');
        if (text.length > MAX_PROMPT_LENGTH) throw new Error('题面太长');
        const detail = await api.save({ prompt: text, answer: '' });
        first ??= detail;
        imported++;
      } catch (value) {
        failures.push(`${file.name}：${describe(value)}`);
      }
    }
    if (imported) {
      searchQuery.value = '';
      await refreshList();
      if (first && !current.value && !dirty.value) {
        practiceTimer.value?.switchRound(first.attempt.folder);
        setPractice(first);
      }
      notify(`已导入 ${imported} 道题目`);
    }
  } catch (value) {
    failures.push(describe(value));
  } finally {
    error.value = failures.length ? `导入失败：${failures.join('；')}` : '';
    busy.value = false;
  }
}

function clearWorkspace() {
  practiceTimer.value?.switchRound();
  current.value = null;
  prompt.value = '';
  answer.value = '';
  promptMode.value = 'edit';
  resetPreviousDiff();
  resetReview();
  error.value = '';
}

async function newPractice() {
  if (busy.value || !(await guard(true))) return;
  clearWorkspace();
  if (isDrawerMode.value) sidebar.value = false;
  await nextTick();
  promptInput.value?.focus();
}

function requestDelete(item: PracticeSummary) {
  if (busy.value || (current.value?.id === item.id && examplePanel.value?.saving)) return;
  pendingDelete.value = item;
  deleteDialog.value?.showModal();
}

function cancelDelete() {
  deleteDialog.value?.close();
  pendingDelete.value = undefined;
}

async function removeQuestion() {
  const item = pendingDelete.value;
  if (!item || busy.value) return;
  cancelDelete();
  busy.value = true;
  error.value = '';
  try {
    await api.remove(item.id);
    practices.value = practices.value.filter(({ id }) => id !== item.id);
    if (current.value?.id === item.id) clearWorkspace();
    notify('题目已移入回收目录');
  } catch (value) {
    error.value = describe(value);
  } finally {
    busy.value = false;
  }
}

async function load(id: string, attempt?: string) {
  if (busy.value || (id === current.value?.id && (!attempt || attempt === current.value.attempt.id))) return;
  if (!(await guard(id !== current.value?.id))) return;
  error.value = '';
  busy.value = true;
  try {
    const detail = await api.load(id, attempt);
    practiceTimer.value?.switchRound(detail.attempt.folder);
    setPractice(detail);
    if (isDrawerMode.value) sidebar.value = false;
  } catch (value) {
    error.value = describe(value);
  } finally {
    busy.value = false;
  }
}

function changeRound(next: string) {
  const detail = current.value;
  if (!detail) return;
  void load(detail.id, next);
}

async function save(): Promise<boolean> {
  if (!canSave.value) return false;
  error.value = '';
  busy.value = true;
  const input = { practiceId: current.value?.id, prompt: prompt.value, answer: answer.value };
  try {
    const saved = await api.save(input);
    practiceTimer.value?.switchRound(saved.attempt.folder, true);
    setPractice(saved);
    await refreshList();
    notify(saved.attempt.answer.trim() ? `已保存为${round(saved.attempt.id)}` : '题目已保存');
    return true;
  } catch (value) {
    error.value = describe(value);
    return false;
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
    notify('已打开本轮练习目录');
  } catch (value) {
    error.value = describe(value);
  }
}

async function copyFolderPath() {
  const folder = current.value?.attempt.folder;
  if (!folder) return;
  const ok = await copyText(folder);
  notify(ok ? '已复制本轮目录路径' : '复制失败，请手动复制路径');
}

async function copyAnswerText() {
  if (!answer.value.trim()) return;
  const ok = await copyText(answer.value);
  notify(ok ? '已复制英文答案' : '复制失败');
}

function syncDrawer(event: MediaQueryListEvent) {
  isDrawerMode.value = event.matches;
  sidebar.value = !event.matches;
}

function onGlobalKey(event: KeyboardEvent) {
  if (event.key === 'Escape' && isDrawerMode.value && sidebar.value) {
    sidebar.value = false;
    return;
  }
  const mod = event.ctrlKey || event.metaKey;
  if (mod && event.key.toLowerCase() === 's') {
    event.preventDefault();
    if (activeReport.value) {
      notify('正在查看批改报告，点「返回作答」后可继续编辑并保存');
    } else if (canSave.value) {
      void save();
    } else if (!dirty.value) {
      notify('当前内容已保存，没有新的修改');
    } else {
      notify(!prompt.value.trim() ? '请先填写题面' : '请先填写英文答案');
    }
    return;
  }
  if ((mod && event.shiftKey || event.altKey) && event.key.toLowerCase() === 'p' && !activeReport.value) {
    event.preventDefault();
    promptMode.value = promptMode.value === 'edit' ? 'preview' : 'edit';
  }
}

onMounted(() => {
  mediaQuery = drawerQuery();
  mediaQuery.addEventListener('change', syncDrawer);
  window.addEventListener('keydown', onGlobalKey);
  window.addEventListener('beforeunload', beforeUnload);
  document.addEventListener('visibilitychange', checkVisible);
  document.fonts.addEventListener('loadingdone', resizeVisibleEditors);
  window.addEventListener('focus', checkVisible);
  reviewTimer = window.setInterval(checkVisible, 2500);
  void refreshList().catch((value: unknown) => { error.value = describe(value); });
});
onUnmounted(() => {
  mediaQuery?.removeEventListener('change', syncDrawer);
  window.removeEventListener('keydown', onGlobalKey);
  window.removeEventListener('beforeunload', beforeUnload);
  document.removeEventListener('visibilitychange', checkVisible);
  document.fonts.removeEventListener('loadingdone', resizeVisibleEditors);
  window.removeEventListener('focus', checkVisible);
  window.clearInterval(reviewTimer);
  window.clearTimeout(toastTimer);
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
    <FontSettings :fonts="fonts" @change="setFont" @reset="resetFonts" />
  </header>

  <div class="shell" :class="[{ 'sidebar-closed': !sidebar, 'is-drawer': isDrawerMode }, panelClasses]" :style="panelStyle">
    <div v-if="isDrawerMode && sidebar" class="sidebar-backdrop" aria-hidden="true" @click="sidebar = false"></div>
    <aside v-show="sidebar" id="question-list" class="sidebar" :class="{ 'as-drawer': isDrawerMode }" aria-label="题目列表">
      <div class="sidebar-head">
        <h2>题目</h2>
        <div class="sidebar-head-actions">
          <QuestionSort :mode="questionOrder.mode" :disabled="busy" @select="changeSort" />
          <input ref="importInput" type="file" accept=".md,.txt" multiple hidden @change="importQuestions">
          <button class="icon-button" type="button" title="导入题目 (.md, .txt)" aria-label="导入题目" :disabled="busy"
            @click="importInput?.click()">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M4 15v5h16v-5"/></svg>
          </button>
          <button class="icon-button" type="button" title="新建练习" aria-label="新建练习" :disabled="busy" @click="newPractice">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
          </button>
          <button v-if="isDrawerMode" class="icon-button drawer-close" type="button" aria-label="关闭题目列表"
            @click="sidebar = false">×</button>
        </div>
      </div>
      <div v-if="practices.length >= 2" class="sidebar-search">
        <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/></svg>
        <input v-model="searchQuery" type="search" placeholder="筛选题目…" aria-label="筛选题目">
      </div>
      <p v-if="practices.length === 0" class="sidebar-empty">暂无题目</p>
      <p v-else-if="filteredPractices.length === 0" class="sidebar-empty">没有匹配的题目</p>
      <ul v-else class="questions">
        <li v-for="(item, index) in filteredPractices" :key="item.id" class="question-row"
          :draggable="canReorder"
          :class="{ 'is-dragging': draggingId === item.id, 'drop-before': dropTarget?.id === item.id && !dropTarget.after,
            'drop-after': dropTarget?.id === item.id && dropTarget.after }"
          @dragstart="startDrag($event, item.id)" @dragover="dragOver($event, item.id)" @dragleave="leaveDrag($event, item.id)"
          @drop="dropQuestion($event, item.id)" @dragend="endDrag">
          <button type="button" class="question-link" :aria-current="current?.id === item.id ? 'true' : undefined"
            :disabled="busy" :title="item.title" @click="load(item.id)">
            <span>{{ item.title }}</span>
            <span v-if="item.attemptCount === 0" class="question-count">待作答</span>
            <span v-else-if="item.attemptCount > 1" class="question-count">{{ item.attemptCount }} 轮</span>
          </button>
          <QuestionActions :title="item.title" :disabled="busy" :manual="questionOrder.mode === 'manual'"
            :can-move-up="canReorder && index > 0" :can-move-down="canReorder && index < filteredPractices.length - 1"
            @remove="requestDelete(item)" @move="moveBy(item.id, $event)" />
        </li>
      </ul>
    </aside>
    <PanelResizeHandle v-if="sidebar && !isDrawerMode" class="question-width-handle"
      panel="questionWidth" label="调整题目栏宽度" axis="x" target="previous" :min="190" :max="480" :min-other="420" />

    <main class="workspace">
      <header class="workspace-head">
        <div class="page-title">
          <h1>{{ title }}</h1>
        </div>
        <div class="toolbar">
          <PracticeTimer ref="practiceTimer" @finished="notify('练习时间到')" />
          <RoundSelect v-if="current && current.attempts.length > 1" :attempts="current.attempts"
            :model-value="current.attempt.id" :disabled="busy" @select="changeRound" />
          <button v-if="current" class="control" type="button" :disabled="busy"
            :title="'复制路径：' + current.attempt.folder" @click="copyFolderPath">复制路径</button>
          <button v-if="current" class="control" type="button" :disabled="busy"
            :title="current.attempt.folder" @click="openFolder">打开文件夹</button>
          <button v-if="activeReport" class="control primary" type="button" :disabled="busy" @click="returnToAnswer">
            <span v-if="dirty" class="draft-dot light" aria-hidden="true"></span>
            {{ dirty ? '返回继续修改' : '返回作答' }}
          </button>
          <button v-else class="control primary" type="button" :disabled="!canSave" title="保存本次练习 (Ctrl+S)" @click="save">
            保存
          </button>
        </div>
      </header>

      <p v-if="error" class="message error" role="alert">{{ error }}</p>
      <div class="work-layout-container">
        <div class="work-layout" :class="{ 'has-review-sidebar': hasSavedAnswer }">
          <div class="editor-region">
            <ExamplePanel v-if="current" ref="examplePanel" :key="current.id" :practice-id="current.id"
              :disabled="busy" @notify="notify" />
            <ReviewPanel v-if="current && activeReport" :key="current.attempt.folder + '/' + activeReport.file"
              :prompt="current.attempt.prompt" :answer="current.attempt.answer" :review="activeReport.review"
              :selected-id="selectedAnnotationId" :active-filter="reviewFilter" :hovered-id="hoveredAnnotationId"
              @select="selectedAnnotationId = $event" @close="selectedAnnotationId = ''"
              @hover="hoveredAnnotationId = $event" @notify="notify" />
            <div v-else class="editor-grid">
              <section class="editor-pane prompt-pane" aria-labelledby="prompt-title">
                <div class="pane-head">
                  <h2 id="prompt-title">题面</h2>
                  <div class="segmented" role="group" aria-label="题面显示方式">
                    <button type="button" :aria-pressed="promptMode === 'edit'" @click="promptMode = 'edit'">编辑</button>
                    <button type="button" :aria-pressed="promptMode === 'preview'" @click="promptMode = 'preview'">预览</button>
                  </div>
                </div>
                <textarea v-if="promptMode === 'edit'" ref="promptInput" v-model="prompt" class="text-input prompt-input" aria-label="Markdown 题面"
                  :maxlength="MAX_PROMPT_LENGTH" :disabled="busy" spellcheck="false"
                  placeholder="粘贴题目和要求，支持 Markdown"></textarea>
                <div v-else class="reading-surface">
                  <div v-if="prompt.trim()" class="markdown-content" v-html="preview"></div>
                  <p v-else class="placeholder">暂无题面</p>
                </div>
                <PanelResizeHandle panel="promptHeight" label="调整题面高度" axis="y" target="parent" :min="180" :max="1600" />
              </section>
              <PanelResizeHandle class="editor-width-handle" panel="promptRatio" label="调整题面与答题区宽度"
                axis="x" target="previous" :min="180" :max="1600" :min-other="200" />
              <section class="editor-pane answer-pane" aria-labelledby="answer-title">
                <div class="pane-head">
                  <h2 id="answer-title">我的英文答案</h2>
                  <div class="pane-head-meta">
                    <div v-if="previousAttemptId" class="segmented" role="group" aria-label="答案显示方式">
                      <button type="button" :aria-pressed="answerMode === 'edit'" @click="answerMode = 'edit'">编辑</button>
                      <button type="button" :aria-pressed="answerMode === 'diff'" @click="showPreviousDiff">
                        对照{{ round(previousAttemptId) }}
                      </button>
                    </div>
                    <span class="word-count" title="四级作文建议 120–180 词，六级建议 150–200 词">
                      {{ words }} 词<template v-if="sentences"> · {{ sentences }} 句</template>
                    </span>
                    <button v-if="answer.trim()" type="button" class="icon-mini" title="复制英文答案" aria-label="复制英文答案"
                      @click="copyAnswerText">
                      <svg viewBox="0 0 16 16" aria-hidden="true">
                        <rect x="5.5" y="5.5" width="7.5" height="8" rx="1.5"/>
                        <path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5"/>
                      </svg>
                    </button>
                  </div>
                </div>
                <textarea v-if="answerMode === 'edit'" ref="answerInput" v-model="answer" class="text-input answer-input" aria-labelledby="answer-title"
                  :maxlength="MAX_ANSWER_LENGTH" :disabled="busy" spellcheck="false"></textarea>
                <div v-else class="diff-pane">
                  <div class="diff-banner">
                    <span v-if="loadingPrevious">正在加载{{ previousAttemptId ? round(previousAttemptId) : '上一轮' }}…</span>
                    <span v-else-if="previousError" class="rail-error">{{ previousError }}</span>
                    <span v-else-if="revisionDiff && !revisionDiff.changed">
                      与{{ previousAttemptId ? round(previousAttemptId) : '上一轮' }}内容一致，暂无变动。
                    </span>
                    <span v-else-if="revisionDiff" class="diff-stats">
                      较{{ previousAttemptId ? round(previousAttemptId) : '上一轮' }}：
                      <strong class="diff-stat-add">+{{ revisionDiff.additions }} 处新增</strong>
                      <strong class="diff-stat-del">-{{ revisionDiff.deletions }} 处删改</strong>
                    </span>
                    <button type="button" class="text-button diff-back-btn" @click="answerMode = 'edit'">返回编辑</button>
                  </div>
                  <div v-if="revisionDiff" class="reading-surface english-text diff-surface" lang="en"><template
                      v-for="(segment, index) in revisionDiff.segments" :key="index"><del
                        v-if="segment.type === 'delete'" class="diff-del">{{ segment.text }}</del><ins
                        v-else-if="segment.type === 'insert'" class="diff-ins">{{ segment.text }}</ins><template
                        v-else>{{ segment.text }}</template></template></div>
                </div>
                <PanelResizeHandle panel="answerHeight" label="调整答题区高度" axis="y" target="parent" :min="220" :max="1600" />
              </section>
            </div>
            <footer role="status">
              <span v-if="busy || dirty || current" class="foot-status">
                <span class="status-dot" :class="{ 'is-dirty': dirty, 'is-saved': !dirty && current }" aria-hidden="true"></span>
                {{ busy ? '处理中…' : dirty ? '未保存' : '已保存' }}
              </span>
            </footer>
          </div>
          <template v-if="current && hasSavedAnswer">
            <PanelResizeHandle class="review-width-handle" panel="reviewWidth" label="调整批改栏宽度"
              axis="x" target="next" :min="210" :max="520" :min-other="360" />
            <div class="review-region">
              <ReviewSidebar :key="current.attempt.folder" :reports="reports" :active-report="activeReport"
                :unavailable="reviewUnavailable" :selected-id="selectedAnnotationId" :active-filter="reviewFilter"
                :hovered-id="hoveredAnnotationId" :busy="busy"
                :dirty="dirty" :checking="checkingReview" :folder="current.attempt.folder"
                @select-report="selectReport" @return-to-answer="returnToAnswer" @select="selectedAnnotationId = $event"
                @filter="reviewFilter = $event" @hover="hoveredAnnotationId = $event"
                @refresh="refreshReview(true)" @copy-folder="copyFolderPath" @model-review="modelDialog?.show()" />
              <PanelResizeHandle panel="reviewHeight" label="调整批改栏高度" axis="y" target="parent" :min="160" :max="1600" />
            </div>
          </template>
        </div>
      </div>
    </main>
  </div>

  <dialog ref="confirmDialog" class="confirm-dialog" aria-labelledby="confirm-title"
    @cancel.prevent="settleConfirm('cancel')" @click="onDialogClick">
    <div class="confirm-box">
      <h2 id="confirm-title">有未保存的编辑</h2>
      <p>{{ confirmingExample ? '切换题目会丢失未保存的编辑。' : '当前作答还没有保存，切换后会丢失未保存的修改。' }}</p>
      <div class="confirm-actions">
        <button type="button" class="control" @click="settleConfirm('cancel')">继续编辑</button>
        <button type="button" class="control danger-outline" @click="settleConfirm('discard')">放弃修改</button>
        <button v-if="canSave || (confirmingExample && !dirty)" type="button" class="control primary"
          @click="settleConfirm('save')">保存并继续</button>
      </div>
    </div>
  </dialog>

  <dialog ref="deleteDialog" class="confirm-dialog" aria-labelledby="delete-title"
    @cancel.prevent="cancelDelete" @click.self="cancelDelete" @keydown.stop>
    <div class="confirm-box">
      <h2 id="delete-title">删除题目？</h2>
      <p>「{{ pendingDelete?.title }}」及其范文、作答和批改将移入回收目录。</p>
      <p v-if="pendingDelete?.id === current?.id && (dirty || exampleDirty)">当前未保存的修改将丢失。</p>
      <div class="confirm-actions">
        <button class="control" type="button" autofocus @click="cancelDelete">取消</button>
        <button class="control danger-outline" type="button" @click="removeQuestion">删除</button>
      </div>
    </div>
  </dialog>

  <ModelReviewDialog ref="modelDialog" :practice="current" :dirty="dirty" @generated="onModelReport" @notify="notify" />

  <Transition name="toast">
    <div v-if="toast" class="toast" role="status" aria-live="polite">{{ toast }}</div>
  </Transition>
</template>
