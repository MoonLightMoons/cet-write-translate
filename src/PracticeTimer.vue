<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue';

const emit = defineEmits<{ finished: [] }>();
const EXAM_SECONDS = 30 * 60;

const mode = ref<'stopwatch' | 'countdown'>('stopwatch');
const running = ref(false);
const elapsed = ref(0);
const finished = ref(false);
let interval: number | undefined;
let startedAt = 0;
let baseElapsed = 0;

const displaySeconds = computed(() => mode.value === 'countdown'
  ? Math.max(0, EXAM_SECONDS - elapsed.value)
  : elapsed.value);

const formatted = computed(() => {
  const total = displaySeconds.value;
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
});

const active = computed(() => running.value || elapsed.value > 0 || mode.value === 'countdown');

function stopTick() {
  if (interval !== undefined) {
    window.clearInterval(interval);
    interval = undefined;
  }
}

function tick() {
  const next = baseElapsed + Math.floor((Date.now() - startedAt) / 1000);
  if (mode.value === 'countdown' && next >= EXAM_SECONDS) {
    elapsed.value = EXAM_SECONDS;
    running.value = false;
    finished.value = true;
    stopTick();
    emit('finished');
    return;
  }
  elapsed.value = next;
}

function toggle() {
  if (running.value) {
    tick();
    running.value = false;
    stopTick();
    return;
  }
  if (finished.value) {
    elapsed.value = 0;
    finished.value = false;
  }
  baseElapsed = elapsed.value;
  startedAt = Date.now();
  running.value = true;
  interval = window.setInterval(tick, 250);
}

function reset() {
  stopTick();
  running.value = false;
  elapsed.value = 0;
  baseElapsed = 0;
  finished.value = false;
}

function switchMode() {
  reset();
  mode.value = mode.value === 'stopwatch' ? 'countdown' : 'stopwatch';
}

onUnmounted(stopTick);
</script>

<template>
  <div class="timer-pill" :class="{ 'is-running': running, 'is-finished': finished }" role="group" aria-label="练习计时器">
    <button type="button" class="timer-main"
      :title="running ? '暂停计时' : '开始计时'"
      :aria-label="running ? '暂停计时，当前 ' + formatted : '开始计时，当前 ' + formatted"
      @click="toggle">
      <svg class="timer-icon" viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="9" r="5.5"/>
        <path d="M8 6.2V9l1.9 1.2M6.3 2h3.4"/>
      </svg>
      <span class="timer-text">{{ active ? formatted : '计时' }}</span>
    </button>
    <template v-if="active">
      <button type="button" class="timer-sub"
        :title="mode === 'countdown' ? '切换为正计时' : '切换为 30 分钟考场倒计时'"
        @click="switchMode">{{ mode === 'countdown' ? '30m' : '正计' }}</button>
      <button v-if="elapsed > 0 || running" type="button" class="timer-sub" title="重置计时器" aria-label="重置计时器" @click="reset">↺</button>
    </template>
  </div>
</template>
