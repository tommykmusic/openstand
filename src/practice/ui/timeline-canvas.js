// What the YouTube and Recording timeline draws besides the Recording's peaks (main.js drawWave):
// YouTube's plain time track, the measure ticks once the score is synced, and the loop's A and B
// lines (the grips sit beside them, loop-grips.js). ctx: the timeline canvas's 2D context, in CSS
// pixels; view: the seconds it shows (src/practice/timeline.js timelineView).

import { barTicks, rulerTicks, timeToX } from "../timeline.js";

// The colours of what is drawn on canvases, in each look (src/look.js): here, on the rest of the timeline
// (main.js drawWave) and on the large waveform (session-wave.js). The stylesheets' colours do not reach it.
export const WAVE_COLORS = {
  dark: {
    played: "#83b3ff",
    inLoop: "#5379b8",
    rest: "#68707b",
    loop: "#2c405f", // behind the loop
    cursor: "#c1d9ff", // the play head
    track: "#575e69",
    tick: "rgba(214, 226, 236, 0.26)",
    tickNumbered: "rgba(214, 226, 236, 0.55)",
    number: "#d3dfe8",
    numberEdge: "rgba(38, 44, 53, 0.92)", // the deck's own colour, so a number reads over the peaks
    lineOn: "#83b3ff",
    lineOff: "#5181cf",
    lineWaiting: "#f5b95f",
  },
  light: {
    played: "#0047ab",
    inLoop: "#4b76bd",
    rest: "#949aa3",
    loop: "#e4edfc",
    cursor: "#003687",
    track: "#b4b9c1",
    tick: "rgba(34, 40, 49, 0.26)",
    tickNumbered: "rgba(34, 40, 49, 0.55)",
    number: "#222831",
    numberEdge: "rgba(255, 255, 255, 0.92)",
    lineOn: "#0047ab",
    lineOff: "#6089cb",
    lineWaiting: "#be7800",
  },
};
const BAR_FONT = '700 9px Manrope, "Segoe UI", system-ui, sans-serif';
const NUMBER_ROOM = 16; // the timeline's least height for numbers (px)

// YouTube has no peaks to draw: a track across the middle with a tick every few seconds (taller on
// whole minutes, or on 10 s when zoomed in), what has played in cobalt, and the ticks in the loop (from
// bounds[0] to bounds[1] px, or null) shaded like the Recording's bars. played: px played (-1: none).
// colors, here and below: a set of WAVE_COLORS.
export function drawRuler(ctx, { view, width, height, played = -1, bounds = null, colors = WAVE_COLORS.dark }) {
  const middle = Math.round(height / 2);
  ctx.fillStyle = colors.track;
  ctx.fillRect(0, middle - 1, width, 2);
  if (played > 0) {
    ctx.fillStyle = colors.played;
    ctx.fillRect(0, middle - 1, Math.min(width, played), 2);
  }
  for (const tick of rulerTicks(view, width)) {
    const x = Math.round(timeToX(tick.t, view, width));
    const size = Math.round(height * (tick.major ? 0.72 : 0.36));
    ctx.fillStyle = x <= played ? colors.played : bounds && x >= bounds[0] && x < bounds[1] ? colors.inLoop : colors.rest;
    ctx.fillRect(Math.min(width - 1, x), Math.round((height - size) / 2), 1, size);
  }
}

// Once synced: a thin line at each bar line the ticks keep (timeline.js barTicks), brighter where the
// measure's number sits beside it at the top, on every measure or every 2nd, 4th... as the width
// allows. lines: the source's bar lines ({ time, bar }, sync.js barLines); label(bar): the measure's
// number in the score. Returns the ticks drawn (for tests and styling).
export function drawBarTicks(ctx, { lines, view, width, height, label = (bar) => String(bar + 1), colors = WAVE_COLORS.dark }) {
  if (!Array.isArray(lines) || !lines.length) return [];
  ctx.save();
  ctx.font = BAR_FONT;
  let labelWidth = 0;
  if (height >= NUMBER_ROOM) {
    // Room for the longest number in the score, and a few px before the next.
    let longest = "";
    for (const line of lines) {
      if (!Number.isInteger(line.bar)) continue;
      const text = String(label(line.bar) ?? "");
      if (text.length > longest.length) longest = text;
    }
    if (longest) labelWidth = Math.ceil(ctx.measureText("8".repeat(longest.length)).width) + 7;
  }
  const ticks = barTicks(lines, view, width, { labelWidth });
  ctx.textBaseline = "top";
  ctx.lineJoin = "round";
  ctx.lineWidth = 3;
  ctx.strokeStyle = colors.numberEdge;
  for (const tick of ticks) {
    const x = Math.min(width - 1, Math.max(0, Math.round(tick.x)));
    ctx.fillStyle = tick.labelled ? colors.tickNumbered : colors.tick;
    ctx.fillRect(x, 0, 1, height);
    if (!tick.labelled) continue;
    const text = String(label(tick.bar) ?? "");
    if (!text) continue;
    ctx.strokeText(text, x + 3, 1);
    ctx.fillStyle = colors.number;
    ctx.fillText(text, x + 3, 1);
  }
  ctx.restore();
  return ticks;
}

// The loop's A and B lines, 2px each just inside the loop: cobalt while it plays, dim while it is off,
// an amber A while it waits for B. loop: { a, b, on } or { a, b: null } in seconds, or null.
export function drawLoopLines(ctx, { loop, view, width, height, colors = WAVE_COLORS.dark }) {
  if (!loop || typeof loop.a !== "number") return;
  ctx.fillStyle = loop.b === null ? colors.lineWaiting : loop.on ? colors.lineOn : colors.lineOff;
  for (const [t, inside] of [
    [loop.a, 0],
    [loop.b, -2],
  ]) {
    if (typeof t !== "number") continue;
    const x = timeToX(t, view, width);
    if (x >= -1 && x <= width + 1) ctx.fillRect(Math.min(width - 2, Math.max(0, Math.round(x) + inside)), 0, 2, height);
  }
}
