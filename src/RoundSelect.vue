<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';

const props = defineProps<{
  attempts: string[];
  modelValue: string;
  disabled?: boolean;
}>();
const emit = defineEmits<{ select: [id: string] }>();

const root = ref<HTMLElement>();
const open = ref(false);
const roundLabel = (id: string) => `第 ${Number(id)} 轮`;

function toggle() {
  if (props.disabled) return;
  open.value = !open.value;
}

function choose(id: string) {
  open.value = false;
  if (id !== props.modelValue) emit('select', id);
}

function onPointerDown(event: PointerEvent) {
  if (open.value && root.value && !root.value.contains(event.target as Node)) {
    open.value = false;
  }
}

function onKeyDown(event: KeyboardEvent) {
  if (event.key === 'Escape' && open.value) {
    open.value = false;
  }
}

onMounted(() => {
  window.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('keydown', onKeyDown);
});
onUnmounted(() => {
  window.removeEventListener('pointerdown', onPointerDown);
  window.removeEventListener('keydown', onKeyDown);
});
</script>

<template>
  <div ref="root" class="round-select">
    <button type="button" class="control round-trigger" :disabled="disabled"
      aria-label="作答轮次" aria-haspopup="listbox" :aria-expanded="open" @click="toggle">
      <span>{{ roundLabel(modelValue) }}</span>
      <svg class="round-chevron" :class="{ 'is-open': open }" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M4.2 6.2 8 10l3.8-3.8"/>
      </svg>
    </button>
    <ul v-if="open" class="round-menu" role="listbox" aria-label="选择作答轮次">
      <li v-for="id in [...attempts].reverse()" :key="id" role="presentation">
        <button type="button" class="round-option" role="option" :aria-selected="id === modelValue"
          @click="choose(id)">
          <span>{{ roundLabel(id) }}</span>
          <span v-if="id === attempts[attempts.length - 1]" class="round-latest">最新</span>
        </button>
      </li>
    </ul>
  </div>
</template>
