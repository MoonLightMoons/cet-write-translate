<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from 'reka-ui';
import { MAX_EXAMPLE_LENGTH } from '../shared/practice.ts';
import { api } from './api.ts';
import { renderMarkdown } from './markdown.ts';

const props = defineProps<{ practiceId: string; disabled: boolean }>();
const emit = defineEmits<{ notify: [message: string] }>();
const open = ref(false);
const text = ref<string>();
const draft = ref('');
const editing = ref(false);
const loading = ref(false);
const saving = ref(false);
const error = ref('');
const editor = ref<HTMLTextAreaElement>();
const trigger = ref<HTMLButtonElement>();
const dirty = computed(() => editing.value && draft.value !== text.value);
const preview = computed(() => renderMarkdown(text.value ?? ''));

async function load() {
  if (editing.value || loading.value) return;
  loading.value = true;
  error.value = '';
  try {
    text.value = (await api.example(props.practiceId)).text;
  } catch (value) {
    text.value = undefined;
    error.value = value instanceof Error ? value.message : '无法读取范文。';
  } finally {
    loading.value = false;
  }
}

watch(open, (expanded) => { if (expanded) void load(); });

async function edit() {
  if (text.value === undefined) return;
  draft.value = text.value;
  editing.value = true;
  await nextTick();
  editor.value?.focus();
}

async function finishEditing() {
  editing.value = false;
  error.value = '';
  await nextTick();
  trigger.value?.focus();
}

async function save(): Promise<boolean> {
  if (!dirty.value) return true;
  if (saving.value || props.disabled) return false;
  saving.value = true;
  error.value = '';
  try {
    text.value = (await api.saveExample(props.practiceId, draft.value)).text;
    await finishEditing();
    emit('notify', '范文已保存');
    return true;
  } catch (value) {
    error.value = value instanceof Error ? value.message : '无法保存范文。';
    return false;
  } finally {
    saving.value = false;
  }
}

function onEditorKey(event: KeyboardEvent) {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return;
  event.preventDefault();
  event.stopPropagation();
  void save();
}

defineExpose({ dirty, saving, save });
</script>

<template>
  <CollapsibleRoot v-model:open="open" class="example-panel">
    <div class="example-head">
      <CollapsibleTrigger as-child>
        <button ref="trigger" class="example-toggle" type="button">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m5 3 5 5-5 5"/></svg>
          范文
          <span v-if="dirty" class="draft-dot" role="img" aria-label="有未保存的范文修改"></span>
        </button>
      </CollapsibleTrigger>
      <button v-if="open && !loading && !editing && text !== undefined" class="text-button" type="button"
        :disabled="disabled" @click="edit">{{ text.trim() ? '编辑范文' : '添加范文' }}</button>
    </div>
    <CollapsibleContent class="example-content">
      <p v-if="loading" class="placeholder" role="status">正在读取范文…</p>
      <template v-else>
        <p v-if="error" class="message error" role="alert">{{ error }}</p>
        <button v-if="text === undefined" class="text-button" type="button" @click="load">重试</button>
        <form v-else-if="editing" class="example-form" @submit.prevent="save" @keydown="onEditorKey">
          <textarea ref="editor" v-model="draft" class="text-input example-input" aria-label="范文 Markdown"
            :maxlength="MAX_EXAMPLE_LENGTH" :disabled="saving || disabled" spellcheck="false"
            placeholder="粘贴范文或参考译文，支持 Markdown"></textarea>
          <div class="example-actions">
            <button class="text-button" type="button" :disabled="saving" @click="finishEditing">取消</button>
            <button class="control primary" type="submit" :disabled="saving || disabled || !dirty">保存范文</button>
          </div>
        </form>
        <div v-else-if="text.trim()" class="markdown-content example-preview" v-html="preview"></div>
        <p v-else class="placeholder">暂无范文</p>
      </template>
    </CollapsibleContent>
  </CollapsibleRoot>
</template>
