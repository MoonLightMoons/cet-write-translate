export const DEFAULT_TIMER_MINUTES = 30;

type TimerMode = 'countdown' | 'stopwatch';
type TimerPhase = 'ready' | 'running' | 'paused' | 'finished';

export interface TimerState {
  mode: TimerMode;
  minutes: number;
  phase: TimerPhase;
  elapsedMs: number;
  startedAt: number;
}

export function createTimer(mode: TimerMode = 'countdown', minutes = DEFAULT_TIMER_MINUTES): TimerState {
  return { mode, minutes, phase: 'ready', elapsedMs: 0, startedAt: 0 };
}

function elapsedAt(state: TimerState, now: number): number {
  return state.elapsedMs + (state.phase === 'running' ? Math.max(0, now - state.startedAt) : 0);
}

export function startTimer(state: TimerState, now: number): TimerState {
  if (state.phase !== 'ready' && state.phase !== 'paused') return state;
  return { ...state, phase: 'running', startedAt: now };
}

export function advanceTimer(state: TimerState, now: number): TimerState {
  const limitMs = state.minutes * 60_000;
  if (state.phase !== 'running' || state.mode !== 'countdown' || elapsedAt(state, now) < limitMs) return state;
  return { ...state, phase: 'finished', elapsedMs: limitMs };
}

export function pauseTimer(state: TimerState, now: number): TimerState {
  const updated = advanceTimer(state, now);
  if (updated.phase !== 'running') return updated;
  return { ...updated, phase: 'paused', elapsedMs: elapsedAt(updated, now) };
}

export function timerSeconds(state: TimerState, now: number): number {
  const elapsed = elapsedAt(state, now);
  return state.mode === 'countdown' ? Math.max(0, Math.ceil((state.minutes * 60_000 - elapsed) / 1000)) :
    Math.floor(elapsed / 1000);
}
