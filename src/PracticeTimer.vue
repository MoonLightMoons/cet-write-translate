<script setup lang="ts">
import { autoUpdate, computePosition, flip, offset, shift } from '@floating-ui/dom';
import { computed, nextTick, onUnmounted, ref, shallowRef, useId, watchPostEffect } from 'vue';
import { advanceTimer, createTimer, DEFAULT_TIMER_MINUTES, pauseTimer, startTimer, timerSeconds } from './timer.ts';
import type { TimerState } from './timer.ts';

const emit = defineEmits<{ finished: [] }>();
const state = shallowRef(createTimer());
const clock = ref(performance.now());
const rounds = new Map<string, TimerState>();
let roundKey: string | undefined;
let interval: number | undefined;

const trigger = ref<HTMLButtonElement>();
const settings = ref<HTMLElement>();
const settingsId = useId();
const settingsOpen = ref(false);
const menuPosition = shallowRef<{ left: string; top: string; visibility: 'visible' }>();
const customOpen = ref(false);
const customInput = ref<HTMLInputElement>();
const customMinutes = ref<number | string>(DEFAULT_TIMER_MINUTES);
const choices = [
  { id: 'default', label: `${DEFAULT_TIMER_MINUTES} 分钟倒计时` },
  { id: 'stopwatch', label: '正计时' },
  { id: 'custom', label: '自定义倒计时' },
] as const;
const currentChoice = computed(() => state.value.mode === 'stopwatch' ? 'stopwatch' :
  state.value.minutes === DEFAULT_TIMER_MINUTES ? 'default' : 'custom');
const formatted = computed(() => {
  const seconds = timerSeconds(state.value, clock.value);
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
});
const modeLabel = computed(() => state.value.mode === 'stopwatch' ? '正计时' : `${state.value.minutes} 分钟倒计时`);
const action = computed(() => ({ ready: '开始', running: '暂停', paused: '继续', finished: '' })[state.value.phase]);

function stopTick() {
  if (interval !== undefined) window.clearInterval(interval);
  interval = undefined;
}

function update(transition: (current: TimerState, now: number) => TimerState, now = performance.now()) {
  const previous = state.value;
  clock.value = now;
  state.value = transition(previous, now);
  if (state.value.phase !== 'running') stopTick();
  if (state.value.phase === 'finished' && previous.phase !== 'finished') emit('finished');
}

function toggle() {
  if (state.value.phase === 'running') {
    update(pauseTimer);
  } else if (state.value.phase === 'ready' || state.value.phase === 'paused') {
    settings.value?.hidePopover();
    update(startTimer);
    interval = window.setInterval(() => update(advanceTimer), 250);
  }
}

function reset() {
  state.value = createTimer(state.value.mode, state.value.minutes);
}

function onSettingsToggle(event: ToggleEvent) {
  settingsOpen.value = event.newState === 'open';
  if (settingsOpen.value) {
    customOpen.value = false;
    customMinutes.value = state.value.minutes;
  }
}

watchPostEffect((onCleanup) => {
  const anchor = trigger.value;
  const panel = settings.value;
  if (!settingsOpen.value || !anchor || !panel) return;
  let active = true;
  const cleanup = autoUpdate(anchor, panel, async () => {
    const { x, y } = await computePosition(anchor, panel, {
      strategy: 'fixed', placement: 'bottom-start', middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 })],
    });
    if (active) menuPosition.value = { left: `${x}px`, top: `${y}px`, visibility: 'visible' };
  });
  onCleanup(() => {
    active = false;
    cleanup();
    menuPosition.value = undefined;
  });
});

function applyMode(mode: TimerState['mode'], minutes?: number) {
  state.value = createTimer(mode, minutes);
  settings.value?.hidePopover();
  trigger.value?.focus({ preventScroll: true });
}

function selectMode(choice: typeof choices[number]['id']) {
  if (choice === 'custom') {
    customOpen.value = !customOpen.value;
    if (customOpen.value) void nextTick(() => customInput.value?.focus());
    return;
  }
  applyMode(choice === 'stopwatch' ? 'stopwatch' : 'countdown');
}

function applyCustom() {
  const minutes = Number(customMinutes.value);
  if (Number.isInteger(minutes) && minutes >= 1 && minutes <= 180) applyMode('countdown', minutes);
}

function switchRound(key?: string, carry = false) {
  if (key !== undefined && key === roundKey) return;
  settings.value?.hidePopover();
  const now = performance.now();
  update(carry ? advanceTimer : pauseTimer, now);
  if (roundKey) rounds.set(roundKey, pauseTimer(state.value, now));
  if (!carry) state.value = (key && rounds.get(key)) || createTimer();
  roundKey = key;
}

defineExpose({ switchRound });
onUnmounted(stopTick);
</script>

<template>
  <div class="timer-pill" :class="{ 'is-running': state.phase === 'running', 'is-finished': state.phase === 'finished' }"
    role="group" aria-label="练习计时器">
    <button v-if="state.phase === 'ready'" ref="trigger" type="button" class="timer-readout timer-settings-trigger"
      :aria-label="`选择计时模式，当前 ${modeLabel}`" title="选择计时模式" :popovertarget="settingsId" :aria-expanded="settingsOpen">
      <span class="timer-text">{{ formatted }}</span>
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>
    </button>
    <span v-else class="timer-readout" role="timer" :aria-label="modeLabel">
      <span class="timer-text">{{ formatted }}</span>
    </span>
    <span v-if="state.phase === 'finished'" class="timer-ended">时间到</span>
    <button v-else type="button" class="timer-action" :aria-label="`${action}计时`" @click="toggle">{{ action }}</button>
    <button v-if="state.phase === 'paused' || state.phase === 'finished'" type="button" class="timer-reset"
      aria-label="重置计时器" @click="reset">重置</button>
  </div>

  <div :id="settingsId" ref="settings" class="timer-menu" popover="auto" role="group" aria-label="计时模式"
    :style="menuPosition" @beforetoggle="onSettingsToggle">
    <button v-for="choice in choices" :key="choice.id" type="button" class="timer-option"
      :aria-current="choice.id === currentChoice ? 'true' : undefined"
      :aria-expanded="choice.id === 'custom' ? customOpen : undefined" @click="selectMode(choice.id)">
      <span>{{ choice.label }}</span>
      <svg v-if="choice.id === currentChoice" viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8 3 3 7-7"/></svg>
    </button>
    <form v-if="customOpen" class="timer-custom" @submit.prevent="applyCustom">
      <label>
        <input ref="customInput" v-model.number="customMinutes" type="number" min="1" max="180" step="1" required aria-label="自定义分钟数">
        <span>分钟</span>
      </label>
      <button type="submit" class="control primary">确定</button>
    </form>
  </div>
</template>
