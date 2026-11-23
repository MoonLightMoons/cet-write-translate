<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref, useId } from 'vue';

const props = defineProps<{
  attempts: string[];
  modelValue: string;
  disabled?: boolean;
}>();
const emit = defineEmits<{ select: [id: string] }>();

const root = ref<HTMLElement>();
const trigger = ref<HTMLButtonElement>();
const menu = ref<HTMLUListElement>();
const open = ref(false);
const menuId = useId();
const roundLabel = (id: string) => `第 ${Number(id)} 轮`;

function closeMenu(restoreFocus = false) {
  open.value = false;
  if (restoreFocus) trigger.value?.focus();
}

function openMenu() {
  open.value = true;
  void nextTick(() => {
    const option = menu.value?.querySelector<HTMLButtonElement>('[aria-selected="true"]') ??
      menu.value?.querySelector<HTMLButtonElement>('[role="option"]');
    option?.focus();
  });
}

function toggle() {
  if (props.disabled) return;
  if (open.value) closeMenu();
  else openMenu();
}

function choose(id: string) {
  closeMenu(true);
  if (id !== props.modelValue) emit('select', id);
}

function onPointerDown(event: PointerEvent) {
  if (open.value && !root.value?.contains(event.target as Node)) closeMenu();
}

function onFocusOut(event: FocusEvent) {
  if (open.value && !root.value?.contains(event.relatedTarget as Node | null)) closeMenu();
}

function onKeyDown(event: KeyboardEvent) {
  if (event.key === 'Escape' && open.value) {
    event.preventDefault();
    event.stopPropagation();
    closeMenu(true);
    return;
  }
  const arrow = event.key === 'ArrowDown' || event.key === 'ArrowUp';
  if (props.disabled || (!arrow && (!open.value || (event.key !== 'Home' && event.key !== 'End')))) return;
  event.preventDefault();
  if (!open.value) {
    openMenu();
    return;
  }
  const options = [...menu.value?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? []];
  const current = options.indexOf(document.activeElement as HTMLButtonElement);
  const index = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 :
    current + (event.key === 'ArrowDown' ? 1 : -1);
  options[Math.max(0, Math.min(options.length - 1, index))]?.focus();
}

onMounted(() => window.addEventListener('pointerdown', onPointerDown));
onUnmounted(() => window.removeEventListener('pointerdown', onPointerDown));
</script>

<template>
  <div ref="root" class="round-select" @focusout="onFocusOut" @keydown="onKeyDown">
    <button ref="trigger" type="button" class="control round-trigger" :disabled="disabled"
      :aria-label="'作答轮次：' + roundLabel(modelValue)" aria-haspopup="listbox" :aria-controls="open ? menuId : undefined"
      :aria-expanded="open" @click="toggle">
      <span>{{ roundLabel(modelValue) }}</span>
      <svg class="round-chevron" :class="{ 'is-open': open }" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M4.2 6.2 8 10l3.8-3.8"/>
      </svg>
    </button>
    <ul v-if="open" :id="menuId" ref="menu" class="round-menu" role="listbox" aria-label="选择作答轮次">
      <li v-for="id in [...attempts].reverse()" :key="id" role="presentation">
        <button type="button" class="round-option" role="option" tabindex="-1" :aria-selected="id === modelValue"
          @click="choose(id)">
          <span>{{ roundLabel(id) }}</span>
          <span v-if="id === attempts[attempts.length - 1]" class="round-latest">最新</span>
        </button>
      </li>
    </ul>
  </div>
</template>
