<script setup lang="ts">
import {
  DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger,
} from 'reka-ui';

defineProps<{ title: string; disabled: boolean }>();
const emit = defineEmits<{ remove: [] }>();
</script>

<template>
  <DropdownMenuRoot>
    <DropdownMenuTrigger class="question-actions-trigger" :disabled="disabled" :aria-label="`题目操作：${title}`" title="题目操作">
      <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="3" cy="8" r="1"/><circle cx="8" cy="8" r="1"/><circle cx="13" cy="8" r="1"/></svg>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent class="question-menu" align="end" :side-offset="4" :collision-padding="8">
        <DropdownMenuItem class="question-menu-item danger" @select="emit('remove')">删除题目</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
