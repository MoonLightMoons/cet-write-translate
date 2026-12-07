<script setup lang="ts">
import {
  DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuSeparator, DropdownMenuTrigger,
} from 'reka-ui';

defineProps<{ title: string; disabled: boolean; manual: boolean; canMoveUp: boolean; canMoveDown: boolean }>();
const emit = defineEmits<{ remove: []; move: [direction: -1 | 1] }>();
</script>

<template>
  <DropdownMenuRoot>
    <DropdownMenuTrigger class="question-actions-trigger" :disabled="disabled" :aria-label="`题目操作：${title}`" title="题目操作">
      <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="3" cy="8" r="1"/><circle cx="8" cy="8" r="1"/><circle cx="13" cy="8" r="1"/></svg>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent class="question-menu" align="end" :side-offset="4" :collision-padding="8">
        <template v-if="manual">
          <DropdownMenuItem class="question-menu-item" :disabled="!canMoveUp" @select="emit('move', -1)">上移</DropdownMenuItem>
          <DropdownMenuItem class="question-menu-item" :disabled="!canMoveDown" @select="emit('move', 1)">下移</DropdownMenuItem>
          <DropdownMenuSeparator class="question-menu-separator" />
        </template>
        <DropdownMenuItem class="question-menu-item danger" @select="emit('remove')">删除题目</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
