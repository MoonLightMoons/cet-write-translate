<script setup lang="ts">
import {
  DropdownMenuContent, DropdownMenuItemIndicator, DropdownMenuPortal, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuRoot, DropdownMenuTrigger,
} from 'reka-ui';
import type { QuestionSortMode } from '../shared/practice.ts';

const props = defineProps<{ mode: QuestionSortMode; disabled: boolean }>();
const emit = defineEmits<{ select: [mode: QuestionSortMode] }>();
const modes = { recent: '最近更新', title: '按标题', manual: '手动排序' } as const;

function choose(value: unknown) {
  if (value === 'recent' || value === 'title' || value === 'manual') emit('select', value);
}
</script>

<template>
  <DropdownMenuRoot>
    <DropdownMenuTrigger class="icon-button" :disabled="disabled" :aria-label="`题目排序：${modes[props.mode]}`" title="题目排序">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 19V5m-3 3 3-3 3 3m5-3v14m-3-3 3 3 3-3"/></svg>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent class="question-menu" align="end" :side-offset="4" :collision-padding="8">
        <DropdownMenuRadioGroup :model-value="mode" @update:model-value="choose">
          <DropdownMenuRadioItem v-for="(label, value) in modes" :key="value" :value="value" class="question-menu-item sort-option">
            <span>{{ label }}</span>
            <DropdownMenuItemIndicator class="sort-indicator" aria-hidden="true">✓</DropdownMenuItemIndicator>
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
