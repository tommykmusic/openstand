// The large waveform of a Recording session without sheet music, where the score would be
// (#session-wave): the file's peaks, the A–B loop shaded, and the play head. A click or tap moves the
// play head; a drag across it marks a loop from A to B and starts it. It keeps no app state: main.js
// passes what to draw (draw) and hears the gestures (onSeek(seconds), onLoop(a, b)). The deck's
// timeline stays the accessible control, so the canvas is hidden from screen readers; the note under
// it says what to do, or why there is nothing to draw yet.
//
//   const wave = createSessionWave(element, { onSeek, onLoop });
//   wave.draw({ peaks: (count) => Float32Array, duration, current, loop: { a, b, on } | null, note, colors });

import { WAVE_COLORS } from "./timeline-canvas.js";

// A press that moves less than this is a click; more is a drag that marks a loop.
const DRAG_PX = 6;
const BAR = 4; // px per bar: 3 px of bar, 1 px of gap

export function createSessionWave(element, { onSeek, onLoop }) {
  const canvas = element.querySelector("canvas");
  const note = element.querySelector(".session-wave-note");
  // colors: a set of WAVE_COLORS, the deck's timeline's own.
  let state = { peaks: null, duration: 0, current: 0, loop: null, note: "", colors: WAVE_COLORS.dark };
  let drag = null; // { id, x0, x1, moved }

  const box = () => canvas.getBoundingClientRect();
  const ready = () => state.duration > 0;
  const timeAt = (clientX) => {
    const rect = box();
    const x = Math.min(rect.width, Math.max(0, clientX - rect.left));
    return rect.width > 0 ? (x / rect.width) * state.duration : 0;
  };

  function render() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const scale = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const { colors, duration: length } = state;
    const x = (t) => (length > 0 ? Math.min(w, Math.max(0, (t / length) * w)) : 0);
    // The loop being dragged, else the loop that plays.
    const dragged = drag?.moved ? [Math.min(drag.x0, drag.x1), Math.max(drag.x0, drag.x1)] : null;
    const loop = state.loop;
    const bounds = dragged || (length > 0 && loop?.on && Number.isFinite(loop.b) ? [x(loop.a), x(loop.b)] : null);
    if (bounds) {
      ctx.fillStyle = colors.loop;
      ctx.fillRect(bounds[0], 0, bounds[1] - bounds[0], h);
    }
    const cursor = length > 0 ? x(state.current) : -1;
    const count = Math.ceil(w / BAR);
    const peaks = length > 0 && state.peaks ? state.peaks(count) : null;
    const middle = h / 2;
    for (let i = 0; i < count; i++) {
      const left = i * BAR;
      const value = peaks ? peaks[Math.min(peaks.length - 1, i)] || 0 : 0;
      const height = Math.max(2, value * (h - 8));
      ctx.fillStyle =
        left <= cursor ? colors.played : bounds && left >= bounds[0] && left < bounds[1] ? colors.inLoop : colors.rest;
      ctx.fillRect(left, middle - height / 2, BAR - 1, height);
    }
    if (bounds) {
      // A and B as thin lines at the loop's edges.
      ctx.fillStyle = colors.cursor;
      ctx.fillRect(bounds[0], 0, 1, h);
      ctx.fillRect(Math.max(0, bounds[1] - 1), 0, 1, h);
    }
    if (cursor >= 0) {
      ctx.fillStyle = colors.cursor;
      ctx.fillRect(Math.min(w - 2, cursor), 0, 2, h);
    }
  }

  function draw(next) {
    if (next) state = { ...state, ...next };
    if (note && note.textContent !== (state.note || "")) note.textContent = state.note || "";
    element.classList.toggle("session-wave-ready", ready());
    render();
  }

  canvas.addEventListener("pointerdown", (event) => {
    if (!ready() || (event.pointerType === "mouse" && event.button !== 0)) return;
    event.preventDefault();
    const x = event.clientX - box().left;
    drag = { id: event.pointerId, x0: x, x1: x, moved: false, start: event.clientX };
    canvas.setPointerCapture?.(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    drag.x1 = Math.min(box().width, Math.max(0, event.clientX - box().left));
    if (Math.abs(event.clientX - drag.start) > DRAG_PX) drag.moved = true;
    if (drag.moved) render();
  });
  const finish = (event, cancelled) => {
    if (!drag || event.pointerId !== drag.id) return;
    const { moved, start } = drag;
    drag = null;
    canvas.releasePointerCapture?.(event.pointerId);
    if (cancelled || !ready()) return void render();
    if (moved) {
      const a = timeAt(Math.min(start, event.clientX));
      const b = timeAt(Math.max(start, event.clientX));
      onLoop?.(a, b);
    } else onSeek?.(timeAt(event.clientX));
    render();
  };
  canvas.addEventListener("pointerup", (event) => finish(event, false));
  canvas.addEventListener("pointercancel", (event) => finish(event, true));
  new ResizeObserver(() => render()).observe(canvas);

  return { element, draw };
}
