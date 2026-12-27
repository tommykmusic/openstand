// A–B loop maths. YouTube and Recording loop seconds: a loop is { a, b, on } with
// 0 ≤ a < b ≤ the length of the media, b − a ≥ MIN_LOOP_SECONDS, and on telling whether it plays.
// An armed loop, { a, b: null, on: false }, has its start and waits for B.
//
// The A and B rules also serve Sounds, which loops whole measures: pass measure indices with
// { max: lastIndex, minLength: 0 } and [a, b] reads as the inclusive range of measures.

export const MIN_LOOP_SECONDS = 0.3;
// The Loop button on a paused, unsynced recording loops this long from the playhead.
export const NEW_LOOP_SECONDS = 5;
// Zooming the timeline to the loop shows this much more on each side, and at least
// ZOOM_MIN_SECONDS.
export const ZOOM_PADDING = 0.15;
export const ZOOM_MIN_SECONDS = 4;
// YouTube jumps back to A on a timer set this long before B, since its seek takes a moment.
export const WRAP_LEAD_SECONDS = 0.04;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
// Times are kept to the millisecond, so stored loops and labels carry no float noise.
const ms = (seconds) => Math.round(seconds * 1000) / 1000;
const finite = (value) => typeof value === "number" && Number.isFinite(value);

// options: { duration } for time loops, or { max } (the last measure's index) for measure loops;
// minLength defaults to MIN_LOOP_SECONDS.
function limits({ duration, max, min = 0, minLength = MIN_LOOP_SECONDS } = {}) {
  // An unknown length (YouTube reports 0 before the video's metadata) leaves the end open.
  const end = finite(max) ? max : finite(duration) && duration > 0 ? duration : Infinity;
  return { min, max: Math.max(min, end), minLength };
}

export const isArmed = (loop) => Boolean(loop) && finite(loop.a) && loop.b === null;

// A valid loop from any { a, b, on }: ends swapped if inverted, kept inside the media, and grown to
// the minimum length (towards B, or back from the end of the media). null when the ends are not
// numbers or the media is shorter than a loop.
export function normalizeLoop(loop, options) {
  if (!loop || !finite(loop.a) || !finite(loop.b)) return null;
  const { min, max, minLength } = limits(options);
  if (max - min < minLength) return null;
  let a = clamp(Math.min(loop.a, loop.b), min, max);
  let b = clamp(Math.max(loop.a, loop.b), min, max);
  if (b - a < minLength) {
    b = Math.min(max, a + minLength);
    a = Math.min(a, b - minLength);
  }
  return { a: ms(a), b: ms(b), on: Boolean(loop.on) };
}

// A: the loop starts at `at`. With no loop yet it arms one. If A lands on or after B, B moves with
// it to keep the loop's length. The loop keeps playing or not, as it was.
export function setLoopStart(loop, at, options) {
  const { min, max, minLength } = limits(options);
  const a = clamp(at, min, max);
  if (!loop || !finite(loop.a) || !finite(loop.b)) return { a: ms(a), b: null, on: false };
  const length = loop.b - loop.a;
  const b = a > loop.b - minLength ? a + Math.max(length, minLength) : loop.b;
  return normalizeLoop({ a, b, on: loop.on }, options);
}

// B: the loop ends at `at` and starts playing. Without a start the loop runs from the beginning.
// Returns null (refused) when B would land before A.
export function setLoopEnd(loop, at, options) {
  const { min, max } = limits(options);
  const a = loop && finite(loop.a) ? loop.a : min;
  const b = clamp(at, min, max);
  if (b < a) return null;
  return normalizeLoop({ a, b, on: true }, options);
}

// The Loop button (R) when there is no loop. Playing: A at the playhead, armed (the next press sets
// B). Paused: the bar under the playhead and the next once synced (bars: the synced bar lines,
// sorted), else NEW_LOOP_SECONDS from the playhead.
export function newLoop(at, { playing = false, duration, bars = [] } = {}) {
  const { max } = limits({ duration });
  const start = clamp(at, 0, max);
  if (playing) return { a: ms(start), b: null, on: false };
  // Past the last synced bar line (or with none) the loop is in seconds.
  const here = Math.max(0, lastAtOrBefore(bars, start));
  if (here < bars.length - 1) {
    const next = Math.min(here + 2, bars.length - 1);
    return normalizeLoop({ a: bars[here], b: bars[next], on: true }, { duration });
  }
  const a = Math.max(0, Math.min(start, max - NEW_LOOP_SECONDS));
  return normalizeLoop({ a, b: a + NEW_LOOP_SECONDS, on: true }, { duration });
}

// Whether jumping to t leaves the loop: that switches it off (R resumes it).
export const outsideLoop = (loop, t) =>
  Boolean(loop) && finite(loop.b) && (t < loop.a || t >= loop.b);

// Index of the last bar line at or before t (a millisecond of slack), or -1.
function lastAtOrBefore(bars, t) {
  let low = 0;
  let high = bars.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (bars[middle] <= t + 0.001) {
      found = middle;
      low = middle + 1;
    } else high = middle - 1;
  }
  return found;
}

function nearestIndex(bars, t) {
  const before = lastAtOrBefore(bars, t);
  if (before < 0) return 0;
  if (before === bars.length - 1) return before;
  return t - bars[before] <= bars[before + 1] - t ? before : before + 1;
}

// The bar line nearest to t (bars: the synced bar lines, sorted), or t when there are none.
export function snapTime(t, bars = []) {
  return bars.length ? bars[nearestIndex(bars, t)] : t;
}

// A loop moved onto the nearest bar lines, at least one bar long.
export function snapLoop(loop, bars = []) {
  if (!loop || !finite(loop.b) || bars.length < 2) return loop;
  let first = nearestIndex(bars, loop.a);
  let last = nearestIndex(bars, loop.b);
  if (last <= first) {
    if (first < bars.length - 1) last = first + 1;
    else first = last - 1;
  }
  return { a: bars[first], b: bars[last], on: Boolean(loop.on) };
}

// The part of the timeline shown when it is zoomed to the loop: the loop plus 15% on each side, at
// least ZOOM_MIN_SECONDS, moved (not shrunk) to stay inside the media. null without a whole loop
// (none yet, or armed and waiting for B): there is nothing to zoom to.
export function zoomWindow(loop, duration) {
  if (!loop || !finite(loop.a) || !finite(loop.b)) return null;
  const length = loop.b - loop.a;
  const span = Math.max(length * (1 + 2 * ZOOM_PADDING), ZOOM_MIN_SECONDS);
  let start = (loop.a + loop.b) / 2 - span / 2;
  let end = start + span;
  if (finite(duration) && duration > 0) {
    if (span >= duration) return { start: 0, end: ms(duration) };
    if (start < 0) [start, end] = [0, span];
    if (end > duration) [start, end] = [duration - span, duration];
  } else if (start < 0) [start, end] = [0, span];
  return { start: ms(start), end: ms(end) };
}

// Seconds until YouTube's wrap timer should seek back to A, from the playhead t at the playback
// rate: (B − t) / rate, less the seek's lead. 0 means wrap now; null when nothing plays.
export function wrapDelay(loop, t, rate) {
  if (!loop || !finite(loop.b) || !finite(t) || !(rate > 0)) return null;
  return Math.max(0, (loop.b - t) / rate - WRAP_LEAD_SECONDS);
}

// "0:58.4": minutes, seconds and tenths (or as many decimals as asked).
export function clockTime(seconds, decimals = 1) {
  const scale = 10 ** decimals;
  const total = Math.round(Math.max(0, Number(seconds) || 0) * scale) / scale;
  const minutes = Math.floor(total / 60);
  const rest = (total - minutes * 60).toFixed(decimals);
  return `${minutes}:${rest.padStart(decimals ? decimals + 3 : 2, "0")}`;
}

// The Loop button's label for a time loop: "Set B" while armed, else "A–B 11.5s".
export function loopLabel(loop) {
  if (isArmed(loop)) return "Set B";
  if (!loop || !finite(loop.b)) return "Loop";
  return `A–B ${(loop.b - loop.a).toFixed(1)}s`;
}

// The bar readout of an unsynced time loop: "A–B 0:58.4–1:09.9".
export const loopRangeLabel = (loop) => `A–B ${clockTime(loop.a)}–${clockTime(loop.b)}`;
