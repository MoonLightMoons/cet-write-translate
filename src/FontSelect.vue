<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  ComboboxAnchor, ComboboxContent, ComboboxInput, ComboboxItem, ComboboxItemIndicator,
  ComboboxPortal, ComboboxRoot, ComboboxTrigger, ComboboxViewport,
} from 'reka-ui';
import type { SystemFont } from '../shared/fonts.ts';
import { maxFontNameLength } from './font-preferences.ts';

const props = defineProps<{ modelValue: string; label: string; options: SystemFont[] }>();
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
const defaultValue = '\u0000default';
const input = ref(props.modelValue);
const filter = ref('');
const query = computed(() => filter.value.trim().toLocaleLowerCase());
const filtered = computed(() => props.options.filter(({ name, aliases }) =>
  !query.value || [name, ...aliases].some((text) => text.toLocaleLowerCase().includes(query.value))));
const custom = computed(() => query.value && !filtered.value.some(({ name, aliases }) =>
  [name, ...aliases].some((text) => text.toLocaleLowerCase() === query.value)) ? filter.value.trim() : '');

function display(value: string) {
  return value === defaultValue ? '' : value;
}

function select(value: string) {
  emit('update:modelValue', display(value));
}

function onInput(event: Event) {
  filter.value = (event.target as HTMLInputElement).value;
}

function onOpen(open: boolean) {
  if (!open) filter.value = '';
}
</script>

<template>
  <ComboboxRoot class="font-picker" :model-value="modelValue || defaultValue"
    :ignore-filter="true" :open-on-click="true" @update:model-value="select" @update:open="onOpen">
    <ComboboxAnchor class="font-picker-anchor">
      <ComboboxInput v-model="input" class="font-name-input" :display-value="display" :aria-label="label"
        :maxlength="maxFontNameLength" placeholder="默认" spellcheck="false" @input="onInput"
        @focus="($event.target as HTMLInputElement).select()" />
      <ComboboxTrigger class="font-picker-toggle" :aria-label="`${label}列表`">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>
      </ComboboxTrigger>
    </ComboboxAnchor>
    <ComboboxPortal>
      <ComboboxContent class="font-dropdown" position="popper" align="start" :side-offset="4" :collision-padding="8">
        <ComboboxViewport class="font-dropdown-list">
          <ComboboxItem v-if="!query" class="font-option" :value="defaultValue">默认<ComboboxItemIndicator>✓</ComboboxItemIndicator></ComboboxItem>
          <ComboboxItem v-for="font in filtered" :key="font.name" class="font-option" :value="font.name">
            <span class="font-option-label">{{ font.name }}<small v-if="font.aliases.length">{{ font.aliases.join(' · ') }}</small></span>
            <ComboboxItemIndicator>✓</ComboboxItemIndicator>
          </ComboboxItem>
          <ComboboxItem v-if="custom" :key="custom" class="font-option" :value="custom">使用「{{ custom }}」</ComboboxItem>
        </ComboboxViewport>
      </ComboboxContent>
    </ComboboxPortal>
  </ComboboxRoot>
</template>
