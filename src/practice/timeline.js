// The timeline on YouTube and Recording, in seconds: what part of the media it shows (all of it, or
// the zoom window), where a time is across it, the A and B grips' moves and limits, the ruler drawn
// for YouTube, and the words for a time loop. Pure maths and words: the grips' DOM is in
// ui/loop-grips.js and the canvas in main.js (drawWave).
//
// A loop is loop.js's { a, b, on } in seconds; an armed loop, { a, b: null }, has only its start.
// Bar lines, once the score is synced, are sync.js's barLines(): [{ time, bar }] in time order, the
// last one { time, bar: null } at the end of the score.

import { MIN_LOOP_SECONDS, clockTime } from "./loop.js";
import { TRAINER_LIMITS } from "./speed.js";
import { STEP_LEAD_SECONDS } from "./sync.js";

const finite = (value) => typeof value === "number" && Number.isFinite(value);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const ms = (seconds) => Math.round(seconds * 1000) / 1000;

// ── What the timeline shows ─────────────────────────────────────────────────────────────────────
// The seconds across the timeline: the zoom window ({ start, end } from loop.js zoomWindow) while
// zoomed, else the whole media (0 to 0 while its length is unknown).
export function timelineView(duration, zoom = null) {
  if (zoom && finite(zoom.start) && finite(zoom.end) && zoom.end > zoom.start) return { start: zoom.start, end: zoom.end };
  return { start: 0, end: finite(duration) && duration > 0 ? duration : 0 };
}

// Where time t is across a timeline `width` px wide showing `view`; outside the view it is outside
// 0 to width. NaN when the view is empty.
export function timeToX(t, view, width) {
  const span = view.end - view.start;
  return span > 0 ? ((t - view.start) / span) * width : NaN;
}

// The time at x px across the timeline, x kept inside it.
export function xToTime(x, view, width) {
  if (!(width > 0)) return view.start;
  return view.start + (clamp(x, 0, width) / width) * (view.end - view.start);
}

// ── The A and B grips ───────────────────────────────────────────────────────────────────────────
// A focused grip's keys: the arrows move it 0.1 s, with Shift 1 s; Page Up
// and Page Down 5 s; Home and End to its limits. Up and Right move it later. Once synced, the arrows
// move one bar and Page Up and Page Down four.
export const GRIP_STEP = 0.1;
export const GRIP_STEP_COARSE = 1;
export const GRIP_PAGE = 5;

// The move a key on a focused grip stands for: { by: seconds, bars } (bars: how many bar lines
// once synced), { to: "min" | "max" }, or null when the key is not the grip's.
export function gripKeyMove(key, { shift = false } = {}) {
  switch (key) {
    case "ArrowLeft":
    case "ArrowDown":
      return { by: -(shift ? GRIP_STEP_COARSE : GRIP_STEP), bars: -1 };
    case "ArrowRight":
    case "ArrowUp":
      return { by: shift ? GRIP_STEP_COARSE : GRIP_STEP, bars: 1 };
    case "PageDown":
      return { by: -GRIP_PAGE, bars: -4 };
    case "PageUp":
      return { by: GRIP_PAGE, bars: 4 };
    case "Home":
      return { to: "min" };
    case "End":
      return { to: "max" };
    default:
      return null;
  }
}

// How far a grip may go: A from the start of the media to MIN_LOOP_SECONDS before B; B from
// MIN_LOOP_SECONDS after A to the end. An armed A has the whole media. bounds: { start, end } to
// keep it inside as well (the zoom window while a grip is dragged there).
export function gripRange(loop, which, duration, bounds = null) {
  const end = finite(duration) && duration > 0 ? duration : Infinity;
  let min = 0;
  let max = end;
  if (which === "a" && finite(loop?.b)) max = loop.b - MIN_LOOP_SECONDS;
  if (which === "b" && finite(loop?.a)) min = loop.a + MIN_LOOP_SECONDS;
  if (bounds) {
    min = Math.max(min, Math.min(bounds.start, max));
    max = Math.min(max, Math.max(bounds.end, min));
  }
  return { min: ms(Math.max(0, min)), max: ms(Math.max(min, max)) };
}

// The loop with grip `which` ("a" or "b") at time t, kept inside gripRange. The loop keeps
// playing or not, as it was; an armed loop stays armed.
export function moveGrip(loop, which, t, duration, bounds = null) {
  if (!loop || !finite(loop.a) || !finite(t)) return loop;
  const { min, max } = gripRange(loop, which, duration, bounds);
  const at = ms(clamp(t, min, max));
  if (!finite(loop.b)) return which === "a" ? { a: at, b: null, on: false } : loop;
  return which === "a" ? { a: at, b: loop.b, on: Boolean(loop.on) } : { a: loop.a, b: at, on: Boolean(loop.on) };
}

// Where the grips go (ui/loop-grips.js), in px across a timeline `width` px wide. a, b: the lines'
// x, or null for a grip that is not there; flag: the width of a grip's flag (its letter); box: the
// width of a grip's box (its touch area). A's flag sits left of its line and B's right of it, each
// turned inwards (flip) where it would leave the timeline. A flag that a turned partner would cover
// moves aside, by less than its own width: every flag stays beside its line. Each box reaches
// outwards from its flag's inner edge (A's box ends where A's flag ends, B's box starts where B's
// flag starts), so neither box covers the other grip, and at an end of the timeline a box may reach
// past it. Returns { a, b }: null, or { flag, box, flip, shifted } (flag, box: their left edges;
// shifted: the flag moved aside).
export function gripLayout(a, b, { width, flag, box }) {
  const hasA = finite(a);
  const hasB = finite(b);
  const flipA = hasA && a < flag - 0.5;
  const flipB = hasB && b > width - flag + 0.5;
  let flagA = hasA ? (flipA ? a : a - flag) : null;
  let flagB = hasB ? (flipB ? b - flag : b) : null;
  let shiftedA = false;
  let shiftedB = false;
  if (hasA && hasB && flagA + flag > flagB + 0.5) {
    if (flipB && !flipA) {
      flagA = flagB - flag;
      shiftedA = true;
    } else {
      flagB = flagA + flag;
      shiftedB = true;
    }
  }
  const tenth = (x) => Math.round(x * 10) / 10;
  return {
    a: hasA ? { flag: tenth(flagA), box: tenth(flagA + flag - box), flip: flipA, shifted: shiftedA } : null,
    b: hasB ? { flag: tenth(flagB), box: tenth(flagB), flip: flipB, shifted: shiftedB } : null,
  };
}

// Synced: the bar line `count` lines on from t (back when negative), or null when there is none
// that way. A line within a millisecond of t counts as t's own.
export function barLineFrom(lines, t, count) {
  if (!Array.isArray(lines) || !lines.length || !finite(t) || !count) return null;
  const times = lines.map((line) => line.time);
  let here = -1;
  for (let i = 0; i < times.length; i++) if (times[i] <= t + 0.001) here = i;
  const exact = here >= 0 && Math.abs(times[here] - t) <= 0.001;
  const index = count > 0 ? here + count : (exact ? here : here + 1) + count;
  return times[index] ?? null;
}

// Synced: the bar line nearest to t that grip `which` may take (gripRange, the zoom window's bounds
// too), or null when none is in its range (or there are no lines). So a grip stepped or dragged onto
// its partner stops at the line before it, and the loop stays on its bar lines, a bar long at least.
export function snapGrip(lines, loop, which, t, duration, bounds = null) {
  if (!Array.isArray(lines) || !lines.length || !finite(t)) return null;
  const { min, max } = gripRange(loop, which, duration, bounds);
  let best = null;
  for (const line of lines) {
    const time = line?.time;
    if (!finite(time) || time < min - 0.001 || time > max + 0.001) continue;
    if (best === null || Math.abs(time - t) < Math.abs(best - t)) best = time;
  }
  return best;
}

// Synced and paused, Loop loops the bar under the play head and the next (loop.js newLoop, given the
// bar lines' times): the time it goes by. A play head a hair before a bar line (a seek that landed
// early, a time rounded to the millisecond) is on that line, as the bar readout counts it
// (quick-sync.js displayPosition).
export function pausedLoopTime(t, bars = []) {
  if (!finite(t) || !Array.isArray(bars)) return t;
  for (const time of bars) if (finite(time) && time > t && time - t <= STEP_LEAD_SECONDS) return time;
  return t;
}

// ── The ruler (YouTube has no peaks: a plain time track) ───────────────────────────────────────
// Tick spacings in seconds; the ruler takes the smallest that leaves minGap px between ticks.
export const RULER_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];

// The ticks across a view `width` px wide: [{ t, major }]. Major ticks fall on whole minutes
// (whole ten minutes once the ticks are a minute or more apart), and on 10 s while the view is
// shorter than a minute (zoomed to a loop).
export function rulerTicks(view, width, { minGap = 36 } = {}) {
  const span = view.end - view.start;
  if (!(span > 0) || !(width > 0)) return [];
  const step = RULER_STEPS.find((s) => (s / span) * width >= minGap) ?? RULER_STEPS[RULER_STEPS.length - 1];
  const majorEvery = step >= 60 ? 600 : span < 60 ? 10 : 60;
  const ticks = [];
  for (let t = Math.ceil(view.start / step - 1e-9) * step; t <= view.end + 1e-9; t += step) {
    const whole = Math.round(t * 1000) / 1000 + 0; // never -0
    ticks.push({ t: whole, major: Math.abs(whole / majorEvery - Math.round(whole / majorEvery)) < 1e-9 });
  }
  return ticks;
}

// ── Synced: measure ticks and measure loops ─────────────────────────────────────────────────────
// How many measures apart the ticks and their numbers go: every measure, or every 2nd, 4th, 8th...
export const BAR_TICK_STEPS = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512];

// The measure ticks across a view `width` px wide once synced: [{ x, bar, labelled }] in time order,
// one for each bar line inside the view (bar null: the end of the score, a tick without a number).
// A measure is as wide as the median one (all the lines, so a zoomed view keeps the same steps as
// it moves). Every measure gets a tick while they are minGap px apart, else every 2nd, 4th...; the
// numbers go on every measure, or every 2nd, 4th... (measures 1, 5, 9 in steps of 4), on the
// smallest step that leaves labelWidth px for each, and never on one that would touch the number
// before it or run past the right edge. labelWidth 0: no numbers.
export function barTicks(lines, view, width, { minGap = 3, labelWidth = 0 } = {}) {
  const span = view?.end - view?.start;
  if (!Array.isArray(lines) || !lines.length || !(span > 0) || !(width > 0)) return [];
  const pxPerSecond = width / span;
  const gaps = [];
  for (let i = 1; i < lines.length; i++) {
    const gap = (lines[i].time - lines[i - 1].time) * pxPerSecond;
    if (gap > 0) gaps.push(gap);
  }
  gaps.sort((x, y) => x - y);
  const measure = gaps.length ? gaps[Math.floor(gaps.length / 2)] : width;
  const stepFor = (room) => BAR_TICK_STEPS.find((step) => measure * step >= room) ?? null;
  const tickStep = stepFor(minGap) ?? BAR_TICK_STEPS[BAR_TICK_STEPS.length - 1];
  const labelStep = labelWidth > 0 ? stepFor(labelWidth) : null;
  const numberStep = labelStep === null ? null : Math.max(tickStep, labelStep);
  const ticks = [];
  let free = -Infinity; // where the last number ends
  for (const line of lines) {
    if (line.time < view.start - 1e-6 || line.time > view.end + 1e-6) continue;
    const x = (line.time - view.start) * pxPerSecond;
    const bar = Number.isInteger(line.bar) ? line.bar : null;
    if (bar !== null && bar % tickStep !== 0) continue;
    const labelled = bar !== null && numberStep !== null && bar % numberStep === 0 && x >= free && x + labelWidth <= width;
    if (labelled) free = x + labelWidth;
    ticks.push({ x, bar, labelled });
  }
  return ticks;
}

// A measure loop drawn on the score, once synced: the seconds it covers in the recording, { a, b },
// from the bar line of measure `first` to the line after measure `last` (or the end of the media,
// duration, where the lines stop first). It plays them as Sounds does (repeats.js loopSpan): with
// every measure from first to last that the recording plays, through a jump back between them, so a
// loop around a repeat loops it as played and one over a 1st and a 2nd ending loops the repeat between
// them. A measure the recording plays more than once (repeats, a tune played twice) is taken in the
// shortest such run (in measures), then in the pass that starts nearest to `near` (seconds). null
// when the recording never plays those measures from first to last.
export function measureLoopTimes(lines, first, last, { near = 0, duration = null } = {}) {
  let best = null;
  for (const run of loopRuns(lines, first, last)) {
    const a = lines[run.from].time;
    const b = lines[run.to + 1]?.time ?? (finite(duration) ? duration : null);
    if (!finite(b) || b - a < MIN_LOOP_SECONDS) continue;
    const size = run.to - run.from;
    if (!best || size < best.size || (size === best.size && Math.abs(a - near) < Math.abs(best.a - near))) best = { a, b, size };
  }
  return best && { a: best.a, b: best.b };
}

// The runs of bar lines ({ from, to }, indexes into lines) a loop over measures first to last can
// play: from a line of `first` to the first line of `last` by which every measure from first to last
// that the recording plays at all has come. A run ends at the end of the score.
function loopRuns(lines, first, last) {
  if (!Array.isArray(lines) || !Number.isInteger(first) || !Number.isInteger(last) || last < first) return [];
  const wanted = new Set();
  for (const line of lines) if (Number.isInteger(line.bar) && line.bar >= first && line.bar <= last) wanted.add(line.bar);
  if (!wanted.has(first) || !wanted.has(last)) return [];
  const runs = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].bar !== first) continue;
    const seen = new Set();
    for (let j = i; j < lines.length && Number.isInteger(lines[j].bar); j++) {
      const bar = lines[j].bar;
      if (bar >= first && bar <= last) seen.add(bar);
      if (bar === last && seen.size === wanted.size) {
        runs.push({ from: i, to: j });
        break;
      }
    }
  }
  return runs;
}

// Where a jump to measure `bar` (as the score numbers it) lands once synced: the start of one of its
// passes in the recording (lines), picked as Sounds picks one (repeats.js nearestOccurrence): inside
// the loop that is on, if one is there; then its pass ahead of `near` seconds before the recording
// next goes back, however far; else the one nearest `near`, the earlier on a tie (0 gives its first
// pass, Infinity its last). null when the recording never plays it.
export function measureTime(lines, bar, near = 0, loop = null) {
  if (!Array.isArray(lines) || !Number.isInteger(bar)) return null;
  let found = lines.flatMap((line, i) => (line.bar === bar ? [i] : []));
  if (loop?.on && finite(loop.a) && finite(loop.b)) {
    const inside = found.filter((i) => lines[i].time >= loop.a - 0.001 && lines[i].time < loop.b - 0.001);
    if (inside.length) found = inside;
  }
  if (!found.length) return null;
  // Ahead in the pass that plays, however far: from the bar line at `near` (one a hair ahead counts
  // as reached, as for a step) up to where the recording next goes back.
  let at = -1;
  lines.forEach((line, i) => {
    if (line.time <= near + STEP_LEAD_SECONDS && Number.isInteger(line.bar)) at = i;
  });
  let end = at;
  while (end >= 0 && Number.isInteger(lines[end + 1]?.bar) && lines[end + 1].bar > lines[end].bar) end++;
  const ahead = found.find((i) => i >= at && i <= end);
  if (ahead !== undefined) return lines[ahead].time;
  const times = found.map((i) => lines[i].time);
  if (near >= times[times.length - 1]) return times[times.length - 1];
  return times.reduce((best, time) => (Math.abs(time - near) < Math.abs(best - near) ? time : best));
}

// The measures a time loop plays once synced, as the score numbers them, each once: those of its bar
// lines from the one at or before A to the last one before B. Through a repeat these can be more than
// its first to last (a loop over a 1st and a 2nd ending plays the repeat between them). Empty until
// synced.
export function loopBars(loop, lines) {
  const bars = new Set();
  if (!loop || !finite(loop.a) || !finite(loop.b) || !Array.isArray(lines)) return bars;
  let from = 0;
  lines.forEach((line, i) => {
    if (line.time <= loop.a + 0.001) from = i;
  });
  for (let i = from; i < lines.length && lines[i].time < loop.b - 0.001; i++) {
    if (Number.isInteger(lines[i].bar)) bars.add(lines[i].bar);
  }
  return bars;
}

// ── Words ───────────────────────────────────────────────────────────────────────────────────────
// The measures a time loop spans once synced: { first, last } measure indices (the bar line at or
// before A, the last one before B), or null when it is not synced or the loop is outside the bars. A
// loop is named and drawn by its measures only when it plays them as a measure loop over them does
// (measureLoopTimes' runs): one that runs on through a jump back into another pass of them (from bar
// 9 of the first pass to bar 12 of the second) is not "measures 9–12", and keeps its times.
export function loopMeasures(loop, lines) {
  if (!loop || !finite(loop.a) || !finite(loop.b) || !Array.isArray(lines) || lines.length < 2) return null;
  let from = -1;
  let to = -1;
  lines.forEach((line, i) => {
    if (line.time <= loop.a + 0.001) from = i;
    if (line.time < loop.b - 0.001) to = i;
  });
  const first = lines[from]?.bar;
  const last = lines[to]?.bar;
  if (!Number.isInteger(first) || !Number.isInteger(last) || last < first) return null;
  const runs = loopRuns(lines, first, last);
  const fewest = Math.min(...runs.map((run) => run.to - run.from));
  return runs.some((run) => run.from === from && run.to === to && run.to - run.from === fewest) ? { first, last } : null;
}

// "0:12.4–0:19.8" for an unsynced time loop; with measures (loopMeasures) and their labels,
// "measures 5–8" or "measure 5".
export function timeLoopSpan(loop, measures = null, label = (index) => String(index + 1)) {
  if (measures) {
    const a = label(measures.first);
    const b = label(measures.last);
    return a === b ? `measure ${a}` : `measures ${a}–${b}`;
  }
  return `${clockTime(loop.a)}–${clockTime(loop.b)}`;
}

// The Loop button's label: "Set B" while armed, "A–B 11.5s" while a
// time loop plays ("Loop 5–8" once synced), else "Loop".
export function timeLoopButtonLabel(loop, measures = null, label = (index) => String(index + 1)) {
  if (loop && finite(loop.a) && loop.b === null) return "Set B";
  if (!loop?.on || !finite(loop.b)) return "Loop";
  if (measures) {
    const a = label(measures.first);
    const b = label(measures.last);
    return a === b ? `Loop ${a}` : `Loop ${a}–${b}`;
  }
  return `A–B ${(loop.b - loop.a).toFixed(1)}s`;
}

// The invisible text that reserves the bar readout's width while a time loop is there, so the
// timeline does not move when the readout changes between the clock and "A–B 0:12.4–0:19.8":
// as many minute digits as the media's length needs.
export function readoutSizer(duration) {
  const minutes = Math.floor((finite(duration) && duration > 0 ? duration : 0) / 60);
  const m = "8".repeat(Math.max(1, String(minutes).length));
  return `A–B ${m}:88.8–${m}:88.8`;
}

// ── Speed trainer ───────────────────────────────────────────────────────────────────────────────
// The speed ratio the trainer (speed.js SpeedTrainer) sets at the next wrap, without counting a
// wrap: what its wrap() would return then, or null when the next wrap changes nothing.
export function trainerRatioAtNextWrap(trainer) {
  if (!trainer?.on || trainer.done) return null;
  if (trainer.wraps + 1 < trainer.settings.every) return null;
  const next = trainer.next;
  return next === null ? null : next / 100;
}

// "70% to 100%, +5% every 2 loops": what the trainer will do (speed.js trainerSettings).
export function trainerPlan({ start, target, step, every }) {
  const sign = start <= target ? "+" : "−";
  return `${start}% to ${target}%, ${sign}${step}% every ${every === 1 ? "loop" : `${every} loops`}`;
}

// YouTube plays speeds in 5% steps (speed.js playedRate), so there the trainer runs on that grid and
// the speed it names is the speed that plays: start and stop at the nearest 5%, a step of a whole
// number of 5% (at least one). The settings as chosen elsewhere (grid 1).
export const YOUTUBE_SPEED_GRID = 5;
export function trainerOnGrid(settings, grid = 1) {
  const { start, target, step, every } = settings;
  if (!(grid > 1)) return { start, target, step, every };
  const near = (value, [min, max]) =>
    clamp(Math.round(value / grid) * grid, Math.ceil(min / grid) * grid, Math.floor(max / grid) * grid);
  return {
    start: near(start, TRAINER_LIMITS.start),
    target: near(target, TRAINER_LIMITS.target),
    step: near(Math.max(step, grid), TRAINER_LIMITS.step),
    every,
  };
}

// Recording: the trainer's next speed is handed to the engine this long before the wrap that brings
// it (seconds of playing time), so the engine starts it exactly there (setRate atWrap): late enough
// that the play head is surely in its last pass, early enough for the engine's latency.
export const TRAINER_LEAD = Object.freeze({ min: 0.25, max: 0.8 });

// Whether the play head at `time`, playing at `rate`, is within TRAINER_LEAD of the loop's wrap.
export function trainerLeadDue(loop, time, rate) {
  if (!loop?.on || !finite(loop.b) || !finite(time) || !(rate > 0)) return false;
  const ahead = (loop.b - time) / rate;
  return ahead >= TRAINER_LEAD.min && ahead <= TRAINER_LEAD.max;
}

// A measure tapped on the score while syncing: the bar the next tap marks (picked, an index in the
// order the score plays, named by played), or, when nothing could be picked because the score's
// repeats reach neither the tapped measure nor any after it, that measure (named by printed).
export function syncPickText(picked, measure, { played = (bar) => String(bar + 1), printed = (bar) => String(bar + 1) } = {}) {
  return Number.isInteger(picked) ? `Next tap marks bar ${played(picked)}` : `The score’s repeats skip bar ${printed(measure)}.`;
}

// ── The status line ─────────────────────────────────────────────────────────────────────────────
// A start waiting for its end: "Loop starts at 0:12.4 · Press Loop again to set its end", on phones
// "A at 0:12.4 · Tap Loop for B". where: "0:12.4", or "measure 5" on Sounds.
export function armedStatus(where, phone = false) {
  return phone ? `A at ${where} · Tap Loop for B` : `Loop starts at ${where} · Press Loop again to set its end`;
}

// The status line for a time loop, or null to let it say what plays or what to do: the armed start,
// the trainer's own words (trainer: its status() while on), "Looping 0:12.4–0:19.8" while it plays,
// and while paused "Loop 0:12.4–0:19.8 · Drag A and B on the timeline to adjust" ("Loop 0:12.4–0:19.8"
// on phones). span: timeLoopSpan's words for the loop; start: the armed start's ("measure 5" once
// synced), else its time. A loop that is off says nothing.
export function timeLoopStatus(loop, { playing = false, phone = false, span = "", start = "", trainer = "" } = {}) {
  if (!loop || !finite(loop.a)) return null;
  if (loop.b === null) return armedStatus(start || clockTime(loop.a), phone);
  if (!loop.on) return null;
  if (trainer) return trainer;
  if (playing) return `Looping ${span}`;
  return phone ? `Loop ${span}` : `Loop ${span} · Drag A and B on the timeline to adjust`;
}
