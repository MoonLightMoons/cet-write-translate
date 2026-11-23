<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { PracticeDetail, ReviewReport } from '../shared/practice.ts';
import { api } from './api.ts';

const props = defineProps<{ practice: PracticeDetail | null; dirty: boolean }>();
const emit = defineEmits<{ generated: [practice: PracticeDetail, report: ReviewReport, open: boolean]; notify: [message: string] }>();
const dialog = ref<HTMLDialogElement>();
const baseUrl = ref('');
const apiKey = ref('');
const model = ref('');
const models = ref<string[]>([]);
const triedModels = ref(false);
const pending = ref<'models' | 'review'>();
const error = ref('');
const connecting = computed(() => Boolean(pending.value));
const canLoadModels = computed(() => Boolean(baseUrl.value.trim()) && !connecting.value);
const canRun = computed(() => Boolean(props.practice && model.value.trim()) && canLoadModels.value);

watch([baseUrl, apiKey], () => { models.value = []; triedModels.value = false; error.value = ''; });

function show() {
  if (props.practice && !dialog.value?.open) dialog.value?.showModal();
}

function close() {
  dialog.value?.close();
}

defineExpose({ show });

const credentials = () => ({ baseUrl: baseUrl.value.trim(), apiKey: apiKey.value.trim() });

async function loadModels() {
  if (!canLoadModels.value) return;
  pending.value = 'models';
  error.value = '';
  try {
    const list = await api.models(credentials());
    models.value = list;
    triedModels.value = true;
    if (list.length === 1 && (!model.value || !list.includes(model.value))) model.value = list[0];
  } catch (value) {
    error.value = value instanceof Error ? value.message : '无法读取模型列表。';
  } finally {
    pending.value = undefined;
  }
}

async function submit() {
  const practice = props.practice;
  if (!practice || !canRun.value) return;
  pending.value = 'review';
  error.value = '';
  try {
    const report = await api.modelReview(practice.id, practice.attempt.id, { ...credentials(), model: model.value.trim() });
    const open = dialog.value?.open ?? false;
    close();
    emit('generated', practice, report, open);
  } catch (value) {
    error.value = value instanceof Error ? value.message : '无法生成批改报告。';
    if (!dialog.value?.open) emit('notify', `模型批改失败：${error.value}`);
  } finally {
    pending.value = undefined;
  }
}
</script>

<template>
  <dialog ref="dialog" class="confirm-dialog model-dialog" aria-labelledby="model-review-title" @keydown.stop>
    <form class="confirm-box model-form" autocomplete="off" @submit.prevent="submit">
      <h2 id="model-review-title">模型批改</h2>
      <p v-if="practice" class="model-intro">会把第 {{ Number(practice.attempt.id) }} 轮已保存的题面和英文答案发送给你填写的模型服务。</p>
      <p v-if="dirty" class="model-draft-note">当前有未保存的修改。要批改新版，请先返回作答并保存。</p>

      <label class="model-field">
        <span>Base URL</span>
        <input v-model="baseUrl" type="url" placeholder="https://api.example.com/v1" maxlength="2048" required :disabled="connecting">
      </label>
      <label class="model-field">
        <span>API Key</span>
        <input v-model="apiKey" type="password" placeholder="本机服务不设密钥时可留空" maxlength="4096" :disabled="connecting">
        <small>仅在当前页面保留，刷新后需重新填写。</small>
      </label>
      <div class="model-picker">
        <label class="model-field">
          <span>模型 ID</span>
          <input v-model="model" placeholder="手动填写或读取模型" maxlength="256" required :list="models.length ? 'provider-models' : undefined"
            :disabled="connecting" spellcheck="false">
          <datalist v-if="models.length" id="provider-models">
            <option v-for="id in models" :key="id" :value="id"></option>
          </datalist>
        </label>
        <button class="control" type="button" :disabled="!canLoadModels" @click="loadModels">读取模型</button>
      </div>

      <p v-if="pending" role="status">{{ pending === 'review' ? '正在生成批改报告，关闭此窗口后仍会继续。' : '正在读取模型列表…' }}</p>
      <p v-else-if="error" class="model-error" role="alert">{{ error }}</p>
      <p v-else-if="triedModels" role="status">{{ models.length ? `已读取 ${models.length} 个模型。` : '没有读取到模型，可手动填写模型 ID。' }}</p>
      <div class="confirm-actions">
        <button type="button" class="control" @click="close">关闭</button>
        <button type="submit" class="control primary" :disabled="!canRun">{{ pending === 'review' ? '批改中…' : '开始批改' }}</button>
      </div>
    </form>
  </dialog>
</template>
