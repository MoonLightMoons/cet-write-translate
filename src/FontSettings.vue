<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui';
import { fontRegions, maxFontNameLength } from './font-preferences.ts';
import type { FontLanguage, FontPreferences, FontRegion } from './font-preferences.ts';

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

function change(region: FontRegion, lang: FontLanguage, event: Event) {
  const input = event.target as HTMLInputElement;
  input.value = input.value.trim();
  emit('change', region, lang, input.value);
}
</script>

<template>
  <PopoverRoot>
    <PopoverTrigger class="icon-button font-settings-trigger" aria-label="字体设置" title="字体设置">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3.5 17 5-12 5 12M5.2 13h6.6M16 12a3 3 0 0 1 4.5 2.5V19m0-2.5a3 3 0 0 1-5 0c0-2 3-2.5 5-2.5"/></svg>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent class="font-settings-menu" aria-label="字体设置" align="end" :side-offset="8" :collision-padding="8">
        <div class="font-settings-heading">
          <strong>字体设置</strong>
          <button type="button" class="text-button" @click="emit('reset')">恢复默认</button>
        </div>
        <div class="font-settings-grid">
          <span></span>
          <span v-for="lang in languages" :key="lang.id" class="font-column-label">{{ lang.label }}</span>
          <template v-for="region in fontRegions" :key="region.id">
            <span class="font-region-label">{{ region.label }}</span>
            <input v-for="lang in languages" :key="lang.id" type="text" class="font-name-input"
              :value="fonts[region.id][lang.id]" :list="`cet-fonts-${lang.id}`"
              :aria-label="`${region.label}${lang.label}字体`" :maxlength="maxFontNameLength"
              placeholder="默认" autocomplete="off" spellcheck="false"
              @change="change(region.id, lang.id, $event)">
          </template>
        </div>
        <datalist id="cet-fonts-zh">
          <option v-for="[name, label] in commonChinese" :key="name" :value="name">{{ label }}</option>
        </datalist>
        <datalist id="cet-fonts-en">
          <option v-for="name in commonEnglish" :key="name" :value="name"></option>
        </datalist>
        <p class="font-settings-note">可选常用字体，或输入本机已安装的字体名。</p>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
