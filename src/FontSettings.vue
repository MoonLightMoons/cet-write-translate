<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui';
import { computed, ref, shallowRef } from 'vue';
import { api } from './api.ts';
import { fontRegions } from './font-preferences.ts';
import type { FontLanguage, FontPreferences, FontRegion } from './font-preferences.ts';
import type { SystemFont } from '../shared/fonts.ts';
import FontSelect from './FontSelect.vue';

defineProps<{ fonts: FontPreferences }>();
const emit = defineEmits<{
  change: [region: FontRegion, lang: FontLanguage, value: string];
  reset: [];
}>();

const languages = [
  { id: 'zh', label: '中文' },
  { id: 'en', label: '英文' },
] as const;
const commonChinese = [
  ['Microsoft YaHei UI', '微软雅黑 UI'], ['Microsoft YaHei', '微软雅黑'],
  ['SimSun', '宋体'], ['SimHei', '黑体'], ['KaiTi', '楷体'], ['FangSong', '仿宋'],
  ['PingFang SC', '苹方'], ['Noto Sans CJK SC', '思源黑体'],
  ['Noto Serif CJK SC', '思源宋体'], ['LXGW WenKai', '霞鹜文楷'],
];
const commonEnglish = ['Segoe UI', 'Arial', 'Calibri', 'Aptos', 'Verdana', 'Georgia', 'Times New Roman', 'Cambria', 'Consolas'];
const fallback: SystemFont[] = [
  ...commonChinese.map(([name, label]) => ({ name, aliases: [label] })),
  ...commonEnglish.map((name) => ({ name, aliases: [] })),
].sort((a, b) => a.name.localeCompare(b.name));
const installed = shallowRef<SystemFont[]>();
const loading = ref(false);
const failed = ref(false);
const options = computed(() => installed.value ?? fallback);

async function loadFonts() {
  if (loading.value) return;
  loading.value = true;
  failed.value = false;
  try {
    installed.value = await api.fonts();
  } catch {
    failed.value = true;
  } finally {
    loading.value = false;
  }
}

function onOpen(open: boolean) {
  if (open && !installed.value) void loadFonts();
}
</script>

<template>
  <PopoverRoot @update:open="onOpen">
    <PopoverTrigger class="icon-button font-settings-trigger" aria-label="字体设置" title="字体设置">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3.5 17 5-12 5 12M5.2 13h6.6M16 12a3 3 0 0 1 4.5 2.5V19m0-2.5a3 3 0 0 1-5 0c0-2 3-2.5 5-2.5"/></svg>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent class="font-settings-menu" aria-label="字体设置" align="end" :side-offset="8" :collision-padding="8">
        <div class="font-settings-heading">
          <strong>字体设置</strong>
          <div class="font-settings-actions">
            <button type="button" class="icon-mini" aria-label="刷新系统字体" title="刷新系统字体" :disabled="loading" @click="loadFonts">
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13 8a5 5 0 1 1-1.5-3.5M13 2.5v3H10"/></svg>
            </button>
            <button type="button" class="text-button" @click="emit('reset')">恢复默认</button>
          </div>
        </div>
        <div class="font-settings-grid">
          <span></span>
          <span v-for="lang in languages" :key="lang.id" class="font-column-label">{{ lang.label }}</span>
          <template v-for="region in fontRegions" :key="region.id">
            <span class="font-region-label">{{ region.label }}</span>
            <FontSelect v-for="lang in languages" :key="lang.id" :model-value="fonts[region.id][lang.id]"
              :label="`${region.label}${lang.label}字体`" :options="options"
              @update:model-value="emit('change', region.id, lang.id, $event)" />
          </template>
        </div>
        <p class="font-settings-note" role="status">
          {{ loading ? '正在读取系统字体…' : failed ? '无法读取系统字体，可输入本机字体名。' :
            installed ? `已读取 ${installed.length} 个系统字体 · 可搜索或输入名称` : '可搜索或输入本机字体名。' }}
        </p>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
