<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { usePanelLayout } from './panel-layout.ts';
import type { PanelSize } from './panel-layout.ts';

const props = defineProps<{
  panel: PanelSize;
  label: string;
  axis: 'x' | 'y';
  target: 'previous' | 'next' | 'parent';
  min: number;
  max: number;
  minOther?: number;
}>();
const layout = usePanelLayout();
const handle = ref<HTMLElement>();
const measured = ref({ size: 0, available: 0, min: props.min, max: props.max });
const dragging = ref(false);
let observer: ResizeObserver | undefined;
let drag: { pointer: number; start: number; size: number; available: number; min: number; max: number } | undefined;

function elements() {
  const element = handle.value;
  if (!element) return {};
  if (props.target === 'parent') return { target: element.parentElement };
  return props.target === 'previous'
    ? { target: element.previousElementSibling, other: element.nextElementSibling }
    : { target: element.nextElementSibling, other: element.previousElementSibling };
}

function dimension(element: Element) {
  const rect = element.getBoundingClientRect();
  return props.axis === 'x' ? rect.width : rect.height;
}

function measure() {
  const { target, other } = elements();
  if (!target) return measured.value;
  const size = dimension(target);
  const available = size + (other ? dimension(other) : 0);
  const cssMax = parseFloat(getComputedStyle(target)[props.axis === 'x' ? 'maxWidth' : 'maxHeight']);
  const max = Math.max(props.min, Math.min(props.max,
    other && props.minOther !== undefined ? available - props.minOther : Infinity,
    Number.isFinite(cssMax) ? cssMax : Infinity));
  measured.value = { size: Math.round(size), available, min: props.min, max: Math.floor(max) };
  return measured.value;
}

const coordinate = (event: PointerEvent) => props.axis === 'x' ? event.clientX : event.clientY;
const sign = () => props.target === 'next' ? -1 : 1;
function resize(size: number, bounds = measure()) {
  layout.resize(props.panel, Math.max(bounds.min, Math.min(bounds.max, size)), bounds.available);
}

function start(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0 || !handle.value) return;
  event.preventDefault();
  const bounds = measure();
  drag = { ...bounds, pointer: event.pointerId, start: coordinate(event) };
  dragging.value = true;
  handle.value.focus({ preventScroll: true });
  handle.value.setPointerCapture(event.pointerId);
  document.documentElement.dataset.panelResizing = props.axis;
}

function move(event: PointerEvent) {
  if (!drag || drag.pointer !== event.pointerId) return;
  resize(drag.size + sign() * (coordinate(event) - drag.start), drag);
}

function stop(event?: PointerEvent) {
  if (!drag || (event && drag.pointer !== event.pointerId)) return;
  const pointer = drag.pointer;
  drag = undefined;
  dragging.value = false;
  if (handle.value?.hasPointerCapture(pointer)) handle.value.releasePointerCapture(pointer);
  delete document.documentElement.dataset.panelResizing;
}

function reset() {
  stop();
  layout.reset(props.panel);
}

function keyboard(event: KeyboardEvent) {
  const back = props.axis === 'x' ? 'ArrowLeft' : 'ArrowUp';
  const forward = props.axis === 'x' ? 'ArrowRight' : 'ArrowDown';
  if (!['Home', 'End', back, forward, 'Enter'].includes(event.key)) return;
  event.preventDefault();
  if (event.key === 'Enter') { reset(); return; }
  const bounds = measure();
  const delta = (event.key === back ? -1 : 1) * sign() * (event.shiftKey ? 48 : 16);
  resize(event.key === 'Home' ? bounds.min : event.key === 'End' ? bounds.max : bounds.size + delta, bounds);
}

onMounted(() => {
  observer = new ResizeObserver(measure);
  const { target, other } = elements();
  if (target) observer.observe(target);
  if (other) observer.observe(other);
  measure();
});
onUnmounted(() => {
  stop();
  observer?.disconnect();
});
</script>

<template>
  <div ref="handle" class="panel-resize-handle" :class="['axis-' + axis, { 'is-resizing': dragging }]"
    role="separator" tabindex="0" :aria-orientation="axis === 'x' ? 'vertical' : 'horizontal'"
    :aria-label="label" :aria-valuemin="measured.min" :aria-valuemax="measured.max"
    :aria-valuenow="Math.max(measured.min, Math.min(measured.max, measured.size))"
    :aria-valuetext="`${measured.size} 像素`" :title="`${label}（拖动；双击复位）`"
    @pointerdown.stop="start" @pointermove.stop="move" @pointerup.stop="stop" @pointercancel.stop="stop"
    @lostpointercapture.stop="stop" @keydown.stop="keyboard" @dblclick.stop="reset" @click.stop />
</template>
