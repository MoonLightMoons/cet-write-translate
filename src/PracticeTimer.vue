<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui';
import { computed, onUnmounted, ref, shallowRef } from 'vue';
import { advanceTimer, createTimer, DEFAULT_TIMER_MINUTES, pauseTimer, startTimer, timerSeconds } from './timer.ts';
import type { TimerState } from './timer.ts';

const emit = defineEmits<{ finished: [] }>();
const state = shallowRef(createTimer());
const clock = ref(performance.now());
const rounds = new Map<string, TimerState>();
let roundKey: string | undefined;
let interval: number | undefined;

const settingsOpen = ref(false);
const countdownMinutes = ref<number | string>(DEFAULT_TIMER_MINUTES);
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
    settingsOpen.value = false;
    update(startTimer);
    interval = window.setInterval(() => update(advanceTimer), 250);
  }
}

function reset() {
  state.value = createTimer(state.value.mode, state.value.minutes);
}

function setSettingsOpen(open: boolean) {
  if (open) countdownMinutes.value = state.value.minutes;
  settingsOpen.value = open;
}

function applyMode(mode: TimerState['mode'], minutes = state.value.minutes) {
  state.value = createTimer(mode, minutes);
  settingsOpen.value = false;
}

function applyCountdown() {
  const minutes = Number(countdownMinutes.value);
  if (Number.isInteger(minutes) && minutes >= 1 && minutes <= 180) applyMode('countdown', minutes);
}

function switchRound(key?: string, carry = false) {
  if (key !== undefined && key === roundKey) return;
  settingsOpen.value = false;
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
  <PopoverRoot :open="settingsOpen" @update:open="setSettingsOpen">
    <div class="timer-pill" :class="{ 'is-running': state.phase === 'running', 'is-finished': state.phase === 'finished' }"
      role="group" aria-label="练习计时器">
      <PopoverTrigger v-if="state.phase === 'ready'" class="timer-readout timer-settings-trigger"
        :aria-label="`计时设置：${modeLabel}`" title="计时设置">
        <span class="timer-text">{{ formatted }}</span>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>
      </PopoverTrigger>
      <span v-else class="timer-readout" role="timer" :aria-label="modeLabel">
        <span class="timer-text">{{ formatted }}</span>
      </span>
      <span v-if="state.phase === 'finished'" class="timer-ended">时间到</span>
      <button v-else type="button" class="timer-action" :aria-label="`${action}计时`" @click="toggle">{{ action }}</button>
      <button v-if="state.phase === 'paused' || state.phase === 'finished'" type="button" class="timer-reset"
        aria-label="重置计时器" @click="reset">重置</button>
    </div>

    <PopoverPortal>
      <PopoverContent class="timer-menu" aria-label="计时设置" align="start" :side-offset="6" :collision-padding="8">
        <form class="timer-countdown" aria-label="倒计时" :aria-current="state.mode === 'countdown' ? 'true' : undefined"
          @submit.prevent="applyCountdown">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12M6 21h12M8 3v4l4 5-4 5v4M16 3v4l-4 5 4 5v4"/></svg>
          <label>
            <input v-model.number="countdownMinutes" type="number" inputmode="numeric" min="1" max="180" step="1" required aria-label="倒计时分钟数">
            <span aria-hidden="true">分</span>
          </label>
          <button type="submit" class="control primary timer-apply" aria-label="应用倒计时" title="应用倒计时">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>
          </button>
        </form>
        <button type="button" class="timer-stopwatch" :aria-current="state.mode === 'stopwatch' ? 'true' : undefined"
          @click="applyMode('stopwatch')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="14" r="7"/><path d="M9 3h6m-3 0v4m0 4v3m5-5 2-2"/></svg>
          正计时
        </button>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
