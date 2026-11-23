import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advanceTimer, createTimer, pauseTimer, startTimer, timerSeconds } from '../src/timer.ts';

test('countdown starts at thirty minutes and preserves subsecond time across a pause', () => {
  const initial = createTimer();
  assert.equal(timerSeconds(initial, 0), 1800);
  const running = startTimer(initial, 100);
  const paused = pauseTimer(running, 850);
  assert.equal(paused.phase, 'paused');
  assert.equal(timerSeconds(paused, 5000), 1800);
  const resumed = startTimer(paused, 5000);
  assert.equal(timerSeconds(resumed, 5249), 1800);
  assert.equal(timerSeconds(resumed, 5250), 1799);
});

test('a custom countdown finishes even if a background tab misses intermediate ticks', () => {
  const running = startTimer(createTimer('countdown', 2), 0);
  assert.equal(advanceTimer(running, 119_999).phase, 'running');
  const finished = advanceTimer(running, 180_000);
  assert.equal(finished.phase, 'finished');
  assert.equal(timerSeconds(finished, 180_000), 0);
  assert.equal(advanceTimer(finished, 200_000), finished);
  assert.equal(startTimer(finished, 200_000), finished);
});

test('a stopwatch counts past thirty minutes without finishing', () => {
  const running = startTimer(createTimer('stopwatch'), 1000);
  const later = 186_000 + 30 * 60_000;
  assert.equal(advanceTimer(running, later).phase, 'running');
  assert.equal(timerSeconds(running, later), 1985);
});
