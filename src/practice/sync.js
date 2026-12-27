// Sync score: while a YouTube video or a recording plays, the player taps the first beat of every
// measure. From those marks the score cursor, the bar readout and the instrument view follow the
// recording, Ctrl+arrows (and a focused measure's arrows) move by measure and loops snap to
// measures.
//
// A mark is { t, bar }: the recording's time in seconds and the index of the measure that starts
// there. Marks are kept in time order. The music may jump back (a repeat, or the tune played
// again), so the bars need not rise. A mark with jump: true is one the music jumped to without
// playing the measures before it (a repeat the recording leaves out): up to it only the previous
// mark's measure plays, as before a jump back. measures are the score's ({ startBeat, beats }), in
// the score's own beats; S(k) below is the start of measure k and L(k) its length.

// A tap this close to a mark replaces it (a correction) instead of adding one. Marks are kept to
// the millisecond, and compared in whole milliseconds.
const REPLACE_MS = 150;
export const TAP_REPLACE_SECONDS = REPLACE_MS / 1000;
// Jumping to a measure picks its first pass at or after the playhead less this.
export const SEEK_LEAD_SECONDS = 0.5;
// Stepping by measure counts a bar line this close ahead of the playhead as reached, so a seek
// that lands a hair early (sample rounding, YouTube) does not send the next step to the same line.
export const STEP_LEAD_SECONDS = 0.05;
// Undo keeps this many steps; older ones fall back to removing the last mark.
const HISTORY_LIMIT = 100;

const ms = (seconds) => Math.round(seconds * 1000) / 1000;
const close = (x, y) => Math.round(Math.abs(x - y) * 1000) <= REPLACE_MS;

// Marks from stored or hand-made data: pairs [t, bar] ([t, bar, 1] for a jump) or { t, bar, jump }
// with a time of at least 0 and a measure of this score, in time order, and no two within
// TAP_REPLACE_SECONDS (the earlier one stays).
export function cleanMarks(list, barCount) {
  if (!Array.isArray(list) || !Number.isInteger(barCount)) return [];
  const marks = [];
  for (const item of list) {
    const [t, bar, jump] = Array.isArray(item) ? item : [item?.t, item?.bar, item?.jump];
    if (typeof t !== "number" || !Number.isFinite(t) || t < 0) continue;
    if (!Number.isInteger(bar) || bar < 0 || bar >= barCount) continue;
    marks.push(jump === true || jump === 1 ? { t: ms(t), bar, jump: true } : { t: ms(t), bar });
  }
  marks.sort((x, y) => x.t - y.t);
  const kept = [];
  for (const mark of marks) {
    if (!kept.length || !close(mark.t, kept[kept.length - 1].t)) kept.push(mark);
  }
  return kept;
}

// Index of the last item whose key is at or before value, or -1.
function lastAtOrBefore(items, value, key) {
  let low = 0;
  let high = items.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (key(items[middle]) <= value) {
      found = middle;
      low = middle + 1;
    } else high = middle - 1;
  }
  return found;
}

export class ScoreSync {
  constructor(measures, marks = []) {
    this.measures = measures;
    this.marks = cleanMarks(marks, measures.length);
    this.history = []; // earlier mark lists, for undo
    this.picked = null; // the measure the next tap marks, when picked on the score
  }

  // Following needs two marks: one tempo.
  get synced() {
    return this.marks.length >= 2;
  }

  get end() {
    const last = this.measures[this.measures.length - 1];
    return last ? last.startBeat + last.beats : 0;
  }

  start(bar) {
    return this.measures[bar].startBeat;
  }

  barAtBeat(beat) {
    return Math.max(0, lastAtOrBefore(this.measures, beat + 1e-6, (m) => m.startBeat));
  }

  // From mark i to mark i + 1 the music moves from the start of its bar to the next mark's bar, or
  // through that one bar only when the music jumped back or jumped to the next mark (jump).
  segment(i) {
    const from = this.marks[i];
    const to = this.marks[i + 1];
    const beat = this.start(from.bar);
    const span = to.bar > from.bar && !to.jump ? this.start(to.bar) - beat : this.measures[from.bar].beats;
    return { t0: from.t, t1: to.t, beat, span };
  }

  // Beats per second after the last mark: the last segment's tempo. null when unusable.
  lastTempo() {
    const { t0, t1, span } = this.segment(this.marks.length - 2);
    const rate = span / (t1 - t0);
    return Number.isFinite(rate) && rate > 0 ? rate : null;
  }

  // The nearest mark within TAP_REPLACE_SECONDS of t, or -1.
  markNear(t) {
    let best = -1;
    this.marks.forEach((mark, i) => {
      const nearer = best < 0 || Math.abs(mark.t - t) < Math.abs(this.marks[best].t - t);
      if (close(mark.t, t) && nearer) best = i;
    });
    return best;
  }

  // Tapping a measure on the score while syncing picks the measure the next tap marks (for
  // repeats). Anything but a measure of this score clears the pick.
  pickNext(bar) {
    this.picked = Number.isInteger(bar) && bar >= 0 && bar < this.measures.length ? bar : null;
  }

  // What a tap at t does: { bar, replace }, the measure it marks and the index of the mark it
  // replaces (-1: it adds one).
  // - A measure picked on the score is marked, replacing a mark within TAP_REPLACE_SECONDS.
  // - A tap within TAP_REPLACE_SECONDS of a mark corrects it.
  // - Any other marks the measure after the previous mark (after the last measure the tune starts
  //   again; before every mark, the first). Where that is the next mark's measure, no measure fits
  //   between the two: the tap is a re-tap further off than TAP_REPLACE_SECONDS and corrects the
  //   nearer of them (the earlier on a tie), rather than reading as the music jumping back.
  tapTarget(t) {
    const near = this.markNear(t);
    if (this.picked !== null) return { bar: this.picked, replace: near };
    if (near >= 0) return { bar: this.marks[near].bar, replace: near };
    const previous = lastAtOrBefore(this.marks, t, (m) => m.t);
    const bar = previous >= 0 ? (this.marks[previous].bar + 1) % this.measures.length : 0;
    const next = this.marks[previous + 1];
    if (next?.bar !== bar) return { bar, replace: -1 };
    const before = this.marks[previous];
    const replace = before && t - before.t <= next.t - t ? previous : previous + 1;
    return { bar: this.marks[replace].bar, replace };
  }

  // The measure a tap at t marks ("Next tap marks bar 5").
  nextBar(t) {
    return this.tapTarget(t).bar;
  }

  // A downbeat tapped at t (seconds in the recording), marked or corrected as tapTarget says and
  // kept in time order. A correction of a jump's mark stays a jump. Returns the mark, or null for a
  // time that is not one.
  tap(t) {
    if (typeof t !== "number" || !Number.isFinite(t) || t < 0 || !this.measures.length) return null;
    const { bar, replace } = this.tapTarget(t);
    const corrected = this.marks[replace];
    const mark = corrected?.jump && corrected.bar === bar ? { t: ms(t), bar, jump: true } : { t: ms(t), bar };
    this.remember();
    const kept = replace >= 0 ? this.marks.filter((_, i) => i !== replace) : this.marks;
    this.marks = [...kept, mark].sort((x, y) => x.t - y.t);
    this.picked = null;
    return mark;
  }

  // Backspace: takes back the last tap (or clear); with nothing to take back, removes the last
  // mark.
  undo() {
    if (this.history.length) this.marks = this.history.pop();
    else if (this.marks.length) this.marks = this.marks.slice(0, -1);
    else return false;
    return true;
  }

  clear() {
    if (!this.marks.length) return;
    this.remember();
    this.marks = [];
  }

  remember() {
    this.history.push(this.marks);
    if (this.history.length > HISTORY_LIMIT) this.history.shift();
  }

  // Where the score is at time t: { beat, bar, state }. state "intro" before the first mark (parked
  // at the first marked measure), "synced" between marks, "extrapolated" after the last mark (at
  // the last tempo) and "parked" once that passes the end of the score. null until synced.
  position(t) {
    if (!this.synced || typeof t !== "number" || !Number.isFinite(t)) return null;
    const at = (beat, state) => ({ beat, bar: this.barAtBeat(beat), state });
    const i = lastAtOrBefore(this.marks, t, (m) => m.t);
    if (i < 0) return at(this.start(this.marks[0].bar), "intro");
    if (i < this.marks.length - 1) {
      const { t0, t1, beat, span } = this.segment(i);
      return at(beat + ((t - t0) / (t1 - t0)) * span, "synced");
    }
    const last = this.marks[i];
    const tempo = this.lastTempo();
    const beat = this.start(last.bar) + (tempo ? (t - last.t) * tempo : 0);
    return beat >= this.end ? at(this.end, "parked") : at(beat, "extrapolated");
  }

  beatAt(t) {
    return this.position(t)?.beat ?? null;
  }

  // Every time measure `bar` starts in the recording (once per pass), up to duration.
  passes(bar, duration = Infinity) {
    if (!this.synced || !Number.isInteger(bar) || !this.measures[bar]) return [];
    const target = this.start(bar);
    const times = [];
    for (let i = 0; i < this.marks.length - 1; i++) {
      const { t0, t1, beat, span } = this.segment(i);
      if (target >= beat && target < beat + span) {
        times.push(t0 + ((target - beat) / span) * (t1 - t0));
      }
    }
    const last = this.marks[this.marks.length - 1];
    const tempo = this.lastTempo();
    const from = this.start(last.bar);
    if (target === from) times.push(last.t);
    else if (tempo && target > from) times.push(last.t + (target - from) / tempo);
    return times.filter((time) => time <= duration).map(ms);
  }

  // Where a tap on measure `bar` of the score jumps: its first pass at or after
  // (playhead − SEEK_LEAD_SECONDS), else its first pass. null when the recording never plays it.
  timeForBar(bar, playhead = 0, duration = Infinity) {
    const times = this.passes(bar, duration);
    return times.find((time) => time >= playhead - SEEK_LEAD_SECONDS) ?? times[0] ?? null;
  }

  // Where stepping one measure back (direction < 0) or on (> 0) from the playhead jumps: the bar
  // line before or after the measure playing, in the recording's own order, so a tune played twice
  // is stepped through both passes. Back from inside the first measure goes to its start, as on
  // Sounds; on from the last one goes to the end of the score. null when there is no line that way
  // (back from the intro, on from the end) or until synced.
  timeForStep(playhead, direction, duration = Infinity) {
    if (typeof playhead !== "number" || !Number.isFinite(playhead) || !direction) return null;
    const lines = this.barLines(duration);
    const current = lastAtOrBefore(lines, playhead + STEP_LEAD_SECONDS, (line) => line.time);
    if (direction > 0) return lines[current + 1]?.time ?? null;
    return current < 0 ? null : lines[Math.max(0, current - 1)].time;
  }

  // The bar lines in the recording, in time order: { time, bar } for each measure start, and the
  // end of the score after the last mark ({ time, bar: null }). Loops snap to these times.
  barLines(duration = Infinity) {
    if (!this.synced) return [];
    const lines = [];
    const add = (time, bar) => {
      if (time <= duration) lines.push({ time: ms(time), bar });
    };
    for (let i = 0; i < this.marks.length - 1; i++) {
      const { t0, t1, beat, span } = this.segment(i);
      for (let k = this.marks[i].bar; k < this.measures.length; k++) {
        const offset = this.start(k) - beat;
        if (offset >= span) break;
        add(t0 + (offset / span) * (t1 - t0), k);
      }
    }
    const last = this.marks[this.marks.length - 1];
    const tempo = this.lastTempo();
    const from = this.start(last.bar);
    add(last.t, last.bar);
    if (tempo) {
      for (let k = last.bar + 1; k < this.measures.length; k++) {
        add(last.t + (this.start(k) - from) / tempo, k);
      }
      add(last.t + (this.end - from) / tempo, null);
    }
    return lines;
  }

  // The tapped tempo in the score's BPM, averaged over every mark, or null.
  bpm() {
    if (!this.synced) return null;
    let beats = 0;
    let seconds = 0;
    for (let i = 0; i < this.marks.length - 1; i++) {
      const { t0, t1, span } = this.segment(i);
      beats += span;
      seconds += t1 - t0;
    }
    return seconds > 0 ? (60 * beats) / seconds : null;
  }

  // The bar readout while syncing: "No marks yet", "1 mark", "4 marks · ≈ 66 BPM".
  progressLabel() {
    const count = this.marks.length;
    if (count < 2) return count ? "1 mark" : "No marks yet";
    return `${count} marks · ≈ ${Math.round(this.bpm())} BPM`;
  }

  // The Sync button once done: "Synced (49 measures)"; "Sync score" until there are two marks.
  syncLabel() {
    return this.synced ? `Synced (${this.marks.length} measures)` : "Sync score";
  }
}
