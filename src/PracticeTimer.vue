<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef } from 'vue';
import { advanceTimer, createTimer, DEFAULT_TIMER_MINUTES, pauseTimer, startTimer, timerSeconds } from './timer.ts';
import type { TimerState } from './timer.ts';

const emit = defineEmits<{ finished: [] }>();
const state = shallowRef(createTimer());
const clock = ref(performance.now());
const rounds = new Map<string, TimerState>();
let roundKey: string | undefined;
let interval: number | undefined;

const settings = ref<HTMLDialogElement>();
const choice = ref<'default' | 'stopwatch' | 'custom'>('default');
const customMinutes = ref<number | string>(DEFAULT_TIMER_MINUTES);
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
    update(startTimer);
    interval = window.setInterval(() => update(advanceTimer), 250);
  }
}

function reset() {
  state.value = createTimer(state.value.mode, state.value.minutes);
}

function openSettings() {
  choice.value = state.value.mode === 'stopwatch' ? 'stopwatch' : state.value.minutes === DEFAULT_TIMER_MINUTES ? 'default' : 'custom';
  customMinutes.value = state.value.minutes;
  settings.value?.showModal();
}

function applySettings() {
  if (choice.value === 'custom') {
    const minutes = Number(customMinutes.value);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 180) return;
    state.value = createTimer('countdown', minutes);
  } else {
    state.value = createTimer(choice.value === 'stopwatch' ? 'stopwatch' : 'countdown');
  }
  settings.value?.close();
}

function switchRound(key?: string, carry = false) {
  if (key !== undefined && key === roundKey) return;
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
    <button v-if="state.phase === 'ready'" type="button" class="timer-readout timer-settings-trigger"
      :aria-label="`选择计时模式，当前 ${modeLabel}`" title="选择计时模式" aria-haspopup="dialog" @click="openSettings">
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

  <Teleport to="body">
    <dialog ref="settings" class="confirm-dialog" aria-labelledby="timer-settings-title" @keydown.stop>
      <form class="confirm-box" @submit.prevent="applySettings">
        <h2 id="timer-settings-title">计时模式</h2>
        <div class="timer-modes" role="radiogroup" aria-label="计时模式">
          <label><input v-model="choice" type="radio" name="timer-mode" value="default"> 30 分钟倒计时</label>
          <label><input v-model="choice" type="radio" name="timer-mode" value="stopwatch"> 正计时</label>
          <label><input v-model="choice" type="radio" name="timer-mode" value="custom"> 自定义倒计时</label>
        </div>
        <label v-if="choice === 'custom'" class="timer-custom">
          <span>分钟</span>
          <input v-model.number="customMinutes" type="number" min="1" max="180" step="1" required>
        </label>
        <div class="confirm-actions">
          <button type="button" class="control" @click="settings?.close()">取消</button>
          <button type="submit" class="control primary">确定</button>
        </div>
      </form>
    </dialog>
  </Teleport>
</template>
