// Sync score for one score and recording (a YouTube video or an audio file): the downbeats the
// player tapped and, with quick sync, the tempo that fills in every other measure. The marks this
// gives go to ScoreSync (./sync.js), which turns them into the score's position, the bar lines and
// the jumps to a measure.
//
// Plain sync: every tap is a mark, with ScoreSync's rules (the measure after the previous mark; a
// tap near a mark corrects it).
// Quick sync: tap the first downbeat, then tap the tempo (four taps or more on the beat) or type
// the BPM. Every measure then gets a mark from the score's meters and that tempo: between two
// tapped downbeats the measures are spread over their beats, and after the last one they follow
// the tempo (a pickup before the first downbeat too). More downbeat taps refine them: a tap
// corrects the mark nearest to it (a measure picked on the score first marks that one), and the
// tempo after the last tapped downbeat becomes the one the taps measure, over at least
// WINDOW_SECONDS of the recording.
//
// Tap tempo reads the taps in the meter (tapMeter): on its beat (7 to a bar in 7/8), on its felt
// beats where they are unequal (3+2+2), or once a bar, and says which.
//
// Times are the recording's own seconds; the tempo is the score's BPM (quarter notes a minute, as
// the Sounds speed box and the score's metronome mark have it).

import { ScoreSync, cleanMarks, TAP_REPLACE_SECONDS, STEP_LEAD_SECONDS } from "./sync.js";
import { meterPulse } from "../transport.js";
import { alignToPlayOrder } from "../score/repeats.js";

export const TEMPO_LIMITS = Object.freeze({ min: 10, max: 600 });
// Taps on the beat for a tapped tempo, and the pause after which the next tap starts again.
export const TEMPO_TAPS = 4;
export const TEMPO_TAP_RESET_SECONDS = 2.5;
const TEMPO_TAPS_KEPT = 16; // the tempo follows the latest taps
// Even taps that would make the tempo slower than this (quarter notes a minute) on the meter's
// beat stand for a bigger unit: a bar (7/8 tapped once a bar), or 6/8's dotted quarter in a score
// counted in eighths.
export const SLOWEST_TAPPED_BPM = 30;
// Taps are read as the felt beats (3+2+2) when the gaps between them are this close to them (rms,
// over their mean), half as far as from even taps or less, over two cycles of them and at least
// FELT_GAPS gaps. One cycle alone may be chance: the reading waits for the second.
const GROUP_FIT = 0.12;
const GROUP_MARGIN = 0.5;
const FELT_GAPS = 6;
// A tempo measured from tapped downbeats spans at least this much of the recording (a tap is off
// by a few hundredths of a second; over four seconds that is about 1%).
export const WINDOW_SECONDS = 4;
// A measure picked on the score and tapped is a jump (the recording left out a repeat, or played it
// once more) when the play order from the last tapped downbeat to it goes over a repeat or an ending
// and the sync has the music elsewhere then: JUMP_MEASURES measures away or more, at least half of
// each pass or 1st ending the recording could have left out or played again there (shortestJump),
// and its tempo would get there JUMP_TEMPO_RATIO sooner or later. Nearer, the pick corrects marks
// that drifted (a quick sync's tempo off) or follows taps left out.
export const JUMP_TEMPO_RATIO = 1.15;
export const JUMP_MEASURES = 2;
// Undo keeps this many steps.
const HISTORY_LIMIT = 100;

export const SYNC_GUIDE = "Tap on the first beat of each measure";

const ms = (seconds) => Math.round(seconds * 1000) / 1000;
const finite = (value) => typeof value === "number" && Number.isFinite(value);
const near = (x, y) => Math.round(Math.abs(x - y) * 1000) <= Math.round(TAP_REPLACE_SECONDS * 1000);

// A tempo within TEMPO_LIMITS (to 0.01 BPM), or null for anything that is not one.
export function cleanTempo(value) {
  const bpm = typeof value === "string" && value.trim() ? Number(value) : value;
  if (!finite(bpm) || bpm <= 0) return null;
  return Math.round(Math.min(TEMPO_LIMITS.max, Math.max(TEMPO_LIMITS.min, bpm)) * 100) / 100;
}

// The name of a measure, as the score numbers it.
export function barName(measures, bar) {
  const label = measures?.[bar]?.label;
  return label !== undefined && label !== null && String(label) !== "" ? String(label) : String(bar + 1);
}

// The measure a new pass of the music starts on: the first full one (a pickup is no downbeat).
export function firstDownbeat(measures) {
  return measures?.length > 1 && measures[0].pickup ? 1 : 0;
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

const startOf = (measures, bar) => measures[bar].startBeat;

// The tapped downbeats split where the music jumps back (a measure at or before the one tapped
// before it) or jumps (a downbeat marked jump: the measures between were not played): runs in which
// the measures rise.
export function anchorRuns(anchors) {
  const runs = [];
  for (const anchor of anchors) {
    const run = runs[runs.length - 1];
    if (run && !anchor.jump && anchor.bar > run[run.length - 1].bar) run.push(anchor);
    else runs.push([anchor]);
  }
  return runs;
}

// Beats a second at the end of a run: from its last downbeat back to the latest one at least
// WINDOW_SECONDS before it. null when the run is shorter than that.
export function runTempo(measures, run) {
  const last = run?.[run.length - 1];
  if (!last) return null;
  for (let i = run.length - 2; i >= 0; i--) {
    const seconds = last.t - run[i].t;
    if (seconds < WINDOW_SECONDS) continue;
    const beats = startOf(measures, last.bar) - startOf(measures, run[i].bar);
    return beats > 0 ? beats / seconds : null;
  }
  return null;
}

// Beats a second of a run that a jump ends (jump: the next run's first downbeat, flagged jump), from
// the measure the music jumped from ending on the jump's downbeat. That measure is, as printed, the
// one before the jump's in the play order (32 before 33; before a 2nd ending, the one before the
// 1st), in a pass at or after the run's last downbeat: the one whose tempo is nearest perSecond (the
// tempo the run would go on at). null when none is within JUMP_TEMPO_RATIO of it (the music jumped
// from elsewhere), or the run's last downbeat is less than WINDOW_SECONDS before the jump.
export function jumpTempo(measures, run, jump, perSecond) {
  const last = run?.[run.length - 1];
  if (!last || !jump?.jump || !(jump.bar > 0) || !(perSecond > 0)) return null;
  const seconds = jump.t - last.t;
  if (!(seconds >= WINDOW_SECONDS)) return null;
  const from = printed(measures, jump.bar - 1);
  let best = null;
  for (let p = last.bar; p < measures.length; p++) {
    if (p === jump.bar || printed(measures, p) !== from) continue;
    const tempo = (startOf(measures, p) + (measures[p].beats || 0) - startOf(measures, last.bar)) / seconds;
    const off = tempo > 0 ? Math.max(tempo / perSecond, perSecond / tempo) : Infinity;
    if (off <= JUMP_TEMPO_RATIO && (!best || off < best.off)) best = { tempo, off };
  }
  return best ? best.tempo : null;
}

// Quick sync's mark for a pickup (a first measure shorter than its meter, before the first full
// one): when the first tapped downbeat is that first full measure, the pickup starts its length
// earlier, at the tempo the music starts at (up to the next tapped downbeat, else bpm). null
// without one, or when it would start before the recording or within TAP_REPLACE_SECONDS of the
// downbeat. anchors: the tapped downbeats, in time order.
export function pickupMark(measures, anchors, bpm) {
  const tempo = cleanTempo(bpm);
  const first = anchors?.[0];
  if (tempo === null || !first || first.bar !== 1 || firstDownbeat(measures) !== 1) return null;
  const second = anchors[1];
  // Not across a jump: the measures between were not played.
  const perSecond =
    second && second.bar > first.bar && !second.jump
      ? (startOf(measures, second.bar) - startOf(measures, first.bar)) / (second.t - first.t)
      : tempo / 60;
  const t = ms(first.t - (startOf(measures, 1) - startOf(measures, 0)) / perSecond);
  return finite(t) && t >= 0 && first.t - t > TAP_REPLACE_SECONDS + 0.002 ? { t, bar: 0 } : null;
}

// Every measure's mark from the tapped downbeats (anchors) and a tempo (bpm): between two tapped
// downbeats the measures are spread over their beats; after a run of them (anchorRuns) the measures
// go on at that run's tempo (the last run: at bpm; a run a jump ends, with no tempo of its own: the
// one that ends it on the jump, jumpTempo, else bpm) until the next run, the end of the recording
// (duration) or the end of the score; a pickup before the first one gets its mark too (pickupMark;
// pickup: false leaves it out). A jump's downbeat keeps its flag on its mark. Without a tempo the
// tapped downbeats are the marks.
export function fillMarks(measures, anchors, bpm, duration = Infinity, { pickup = true } = {}) {
  const count = measures?.length ?? 0;
  const taps = cleanMarks(anchors, count);
  const tempo = cleanTempo(bpm);
  if (tempo === null || !taps.length) return taps;
  const end = finite(duration) && duration > 0 ? duration : Infinity;
  const runs = anchorRuns(taps);
  const marks = [];
  runs.forEach((run, r) => {
    run.forEach((a, i) => {
      marks.push(a);
      const b = run[i + 1];
      if (!b) return;
      const from = startOf(measures, a.bar);
      const span = startOf(measures, b.bar) - from;
      for (let k = a.bar + 1; k < b.bar; k++) {
        marks.push({ t: a.t + ((startOf(measures, k) - from) / span) * (b.t - a.t), bar: k });
      }
    });
    const last = run[run.length - 1];
    const next = runs[r + 1]?.[0];
    const perSecond = (next && (runTempo(measures, run) || jumpTempo(measures, run, next, tempo / 60))) || tempo / 60;
    const from = startOf(measures, last.bar);
    for (let k = last.bar + 1; k < count; k++) {
      const t = last.t + (startOf(measures, k) - from) / perSecond;
      if (t > end) break;
      // The next run's first downbeat stands for the downbeat nearest it, tapped a little late: a
      // measure that would start less than half its length before it never starts. Nor does one
      // this close to it, whose mark would replace the downbeat's.
      const half = (measures[k].beats || 0) / perSecond / 2;
      if (next && t > next.t - Math.max(TAP_REPLACE_SECONDS + 0.002, half)) break;
      marks.push({ t, bar: k });
    }
  });
  // A pickup a repeat plays again is no downbeat: too close to the downbeat after it to keep both
  // (cleanMarks keeps the earlier), its filled mark gives way, as pickupMark's does.
  const kept = marks.filter((mark, i) => {
    const next = marks[i + 1];
    if (taps.includes(mark) || !measures[mark.bar]?.pickup || next?.bar !== mark.bar + 1) return true;
    return next.t - mark.t > TAP_REPLACE_SECONDS + 0.002;
  });
  const lead = pickup ? pickupMark(measures, taps, tempo) : null;
  if (lead) kept.unshift(lead);
  return cleanMarks(kept, count);
}

// The groups of eighth notes felt in the Greek asymmetric meters where the time signature does not
// spell them out, as transport.js clicks them: 5/8 as 2+3, 7/8 as 3+2+2, 9/8 as 2+2+2+3.
const FELT_GROUPS = { 5: [2, 3], 7: [3, 2, 2], 9: [2, 2, 2, 3] };

// Whether a score counts in eighth notes: it has a meter whose beat is the eighth (5/8, 7/8, 9/8:
// any x/8 but 6/8 and 12/8).
export function countsEighths(measures) {
  const seen = new Set();
  for (const measure of measures || []) {
    const signature = measure?.timeSignature;
    if (!signature || seen.has(signature)) continue;
    seen.add(signature);
    const { denominator, step } = meterPulse(signature);
    if (denominator === 8 && Math.abs(step - 0.5) < 1e-9) return true;
  }
  return false;
}

// What a tapped tempo counts in a meter (TempoTapper.read). Lengths in quarter notes:
// - unit: the written note (an eighth in 7/8); pulse: the beat to tap, as the metronome clicks it
//   (the written note; a dotted quarter in 6/8 and 12/8); bar: a measure; perBar: beats a measure.
// - groups: the felt beats, in written notes, where they are unequal ([3, 2, 2] in 7/8); else null.
// - units: what even taps slower than SLOWEST_TAPPED_BPM stand for instead, smallest first (equal
//   felt beats, then the bar).
// eighths: the score counts in eighths elsewhere (countsEighths), so its 6/8 measures are tapped
// in eighths too.
export function tapMeter(timeSignature = "4/4", { eighths = false } = {}) {
  const { numerator, denominator, counts, step } = meterPulse(timeSignature);
  const unit = 4 / denominator;
  const compound = step > unit + 1e-9;
  const pulse = compound && eighths ? unit : step;
  const bar = numerator * unit;
  const felt = counts.length > 1 ? counts : denominator === 8 && !compound ? FELT_GROUPS[numerator] || null : null;
  const unequal = Boolean(felt) && felt.some((size) => size !== felt[0]);
  const units = [];
  for (const size of [felt && !unequal ? felt[0] * unit : 0, compound ? step : 0, bar]) {
    if (size > pulse + 1e-9 && size <= bar + 1e-9 && !units.some((u) => Math.abs(u - size) < 1e-9)) units.push(size);
  }
  units.sort((x, y) => x - y);
  return {
    timeSignature: String(timeSignature),
    unit,
    pulse,
    bar,
    perBar: Math.round((bar / pulse) * 100) / 100,
    groups: unequal ? [...felt] : null,
    units,
  };
}

const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const amount = (value) => String(Math.round(value * 10) / 10);

// Tap tempo's guide line while its taps run: "Tap tempo: 7 to a bar, or 3+2+2".
export function tempoGuide(meter) {
  return `Tap tempo: ${amount(meter.perBar)} to a bar${meter.groups ? `, or ${meter.groups.join("+")}` : ""}`;
}

// Taps a run needs before it gives a tempo in a meter (tapMeter): TEMPO_TAPS, or a whole cycle of
// its felt beats and one more (five in 9/8's 2+2+2+3). Felt beats take two cycles (read).
export function tapsNeeded(meter = null) {
  return Math.max(TEMPO_TAPS, meter?.groups ? meter.groups.length + 1 : 0);
}

// Tap tempo's title: "Tap the beat four times or more: 7 to a bar, or 3+2+2".
export function tempoHint(meter) {
  const taps = tapsNeeded(meter);
  return `Tap the beat ${NUMBER_WORDS[taps] || taps} times or more: ${tempoGuide(meter).replace(/^Tap tempo: /, "")}`;
}

// What a run of taps was read as (TempoTapper.read): "3+2+2", "once a bar", "7 to a bar".
export function readingWords(reading) {
  if (reading?.how === "groups") return reading.groups.join("+");
  if (reading?.how === "bars") return "once a bar";
  return `${amount(reading?.perBar ?? 0)} to a bar`;
}

// Tap tempo's line in the sync bar while a run of taps goes (tapper: a TempoTapper; now: on its
// clock; meter: tapMeter): the taps to come ("Tap tempo · 2 more", and "Tap tempo · 3+2+2 · 3 more"
// while one cycle of felt beats waits for a second), then what they were read as ("Tap tempo ·
// 120 BPM · tapped 3+2+2"). "" when no run is going.
export function tempoStatus(tapper, now, meter = null) {
  const remaining = tapper.remaining(now, meter);
  if (remaining) return `Tap tempo · ${tapper.waiting && meter?.groups ? `${meter.groups.join("+")} · ` : ""}${remaining} more`;
  const reading = tapper.active(now) ? tapper.reading : null;
  return reading ? `Tap tempo · ${Math.round(reading.bpm)} BPM · tapped ${readingWords(reading)}` : "";
}

// How uneven gaps are: their rms spread over their mean.
function spread(gaps) {
  const mean = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
  return Math.sqrt(gaps.reduce((sum, gap) => sum + (gap - mean) ** 2, 0) / gaps.length) / mean;
}

// Seconds per written note when the gaps keep to a cycle of groups (in written notes), starting on
// any of them: the gaps' total over the groups', when the gaps are within GROUP_FIT of it and far
// nearer to it than to even taps. Else null.
function fitGroups(gaps, groups) {
  const total = gaps.reduce((sum, gap) => sum + gap, 0);
  const mean = total / gaps.length;
  let best = null;
  for (let start = 0; start < groups.length; start++) {
    const sizes = gaps.map((_, i) => groups[(start + i) % groups.length]);
    const unit = total / sizes.reduce((sum, size) => sum + size, 0);
    const error = Math.sqrt(gaps.reduce((sum, gap, i) => sum + (gap - unit * sizes[i]) ** 2, 0) / gaps.length) / mean;
    if (!best || error < best.error) best = { unit, error };
  }
  return best.error <= GROUP_FIT && best.error < GROUP_MARGIN * spread(gaps) ? best.unit : null;
}

// Tap tempo: taps on the beat (seconds on any clock), the latest run of them; a pause longer than
// TEMPO_TAP_RESET_SECONDS starts again.
export class TempoTapper {
  constructor() {
    this.times = [];
    this.run = 0; // counts the runs: a new one starts after a pause
    this.reading = null; // what read() made of this run last
    this.waiting = 0; // taps read() waits for (one cycle of felt beats so far), else 0
  }

  get count() {
    return this.times.length;
  }

  reset() {
    this.times = [];
    this.run += 1;
    this.reading = null;
    this.waiting = 0;
  }

  // Returns how many taps the run has now.
  tap(seconds) {
    if (!finite(seconds)) return this.count;
    const last = this.times[this.times.length - 1];
    if (last === undefined || seconds <= last || seconds - last > TEMPO_TAP_RESET_SECONDS) this.reset();
    this.times.push(seconds);
    if (this.times.length > TEMPO_TAPS_KEPT) this.times.shift();
    return this.count;
  }

  // Whether a run is going at time now: its last tap is at most TEMPO_TAP_RESET_SECONDS old.
  active(now) {
    const last = this.times[this.times.length - 1];
    return last !== undefined && finite(now) && now - last <= TEMPO_TAP_RESET_SECONDS;
  }

  gaps() {
    return this.times.slice(1).map((t, i) => t - this.times[i]);
  }

  // Taps the run needs before it gives a tempo in a meter (tapsNeeded).
  needed(meter = null) {
    return tapsNeeded(meter);
  }

  // Seconds between taps: the mean of the gaps near their median (a missed or doubled tap is left
  // out), or null before TEMPO_TAPS taps.
  interval() {
    if (this.times.length < TEMPO_TAPS) return null;
    const gaps = this.gaps();
    const median = [...gaps].sort((x, y) => x - y)[gaps.length >> 1];
    const kept = gaps.filter((gap) => gap >= median * 0.7 && gap <= median * 1.4);
    return kept.length >= 2 ? kept.reduce((sum, gap) => sum + gap, 0) / kept.length : null;
  }

  // The recording's tempo in the score's BPM: rate is the speed it plays at (at half speed the
  // taps come half as often) and pulse the length of the beat tapped, in quarter notes (see
  // tapPulse). null before TEMPO_TAPS taps.
  bpm(rate = 1, pulse = 1) {
    const gap = this.interval();
    if (!gap || !(rate > 0) || !(pulse > 0)) return null;
    return cleanTempo((60 / (gap * rate)) * pulse);
  }

  // The felt beats (groups, in written notes) in the latest taps: { unit } (seconds per written
  // note) when the latest two cycles of them or more keep to them (and FELT_GAPS gaps); { wait }
  // (the taps that takes) when every tap so far does, but they are fewer; else null.
  feltBeats(groups) {
    const gaps = this.gaps();
    const least = Math.max(2 * groups.length, FELT_GAPS);
    for (let size = gaps.length; size >= least; size--) {
      const unit = fitGroups(gaps.slice(-size), groups);
      if (unit) return { unit };
    }
    return gaps.length < least && fitGroups(gaps, groups) ? { wait: least + 1 } : null;
  }

  // The run's tempo in a meter (tapMeter), at the speed the recording plays (rate):
  // { bpm, how, perBar, groups }, or null before needed(meter) taps, while one cycle of felt beats
  // waits for a second (waiting), or for taps with no steady gap. how: "groups" (the felt beats:
  // 3+2+2), "beats" (perBar of them a measure: the meter's beat, or 6/8's dotted quarter among
  // eighths) or "bars" (once a measure). A run read as felt beats stays so: a slip keeps the tempo
  // it had instead of reading the short gaps as the beat.
  read(rate = 1, meter = tapMeter()) {
    this.waiting = 0;
    if (!(rate > 0) || this.times.length < this.needed(meter)) return null;
    const tempo = (seconds, quarters) => cleanTempo((60 / (seconds * rate)) * quarters);
    let reading = null;
    if (meter.groups) {
      const felt = this.feltBeats(meter.groups);
      if (felt?.unit) reading = { bpm: tempo(felt.unit, meter.unit), how: "groups", perBar: meter.groups.length, groups: [...meter.groups] };
      else if (this.reading?.how === "groups") reading = this.reading;
      else if (felt?.wait) {
        this.waiting = felt.wait;
        return null;
      }
    }
    if (!reading) {
      const gap = this.interval();
      if (!gap) return null;
      let quarters = meter.pulse;
      if (tempo(gap, quarters) < SLOWEST_TAPPED_BPM) quarters = meter.units.find((size) => tempo(gap, size) >= SLOWEST_TAPPED_BPM) ?? quarters;
      const bars = quarters !== meter.pulse && Math.abs(quarters - meter.bar) < 1e-9;
      reading = { bpm: tempo(gap, quarters), how: bars ? "bars" : "beats", perBar: Math.round((meter.bar / quarters) * 100) / 100, groups: null };
    }
    this.reading = reading;
    return reading;
  }

  // Taps still to come before the run gives a tempo, at time now (same clock as tap): 0 once it
  // has one, and when no run is going (the last tap is older than TEMPO_TAP_RESET_SECONDS). meter:
  // as for read (its felt beats may need more taps).
  remaining(now, meter = null) {
    if (!this.active(now)) return 0;
    if (this.reading || (!meter && this.interval() !== null)) return 0;
    return Math.max(1, Math.max(this.waiting, this.needed(meter)) - this.times.length);
  }
}

// The beat a tapped tempo counts in a meter: { pulse (quarter notes), perBar }. The written pulse,
// and dotted quarters in 6/8 and 12/8 (transport.js's meterPulse). See tapMeter for the rest.
export function tapPulse(timeSignature) {
  const { pulses, step } = meterPulse(timeSignature);
  return { pulse: step, perBar: pulses };
}

// The measure as the score numbers it of a measure in the play order (score.playOrder's measure; a
// list without one is the score's own measures).
const printed = (measures, bar) => measures[bar]?.measure ?? bar;
// Whether measures (a play order) play a measure twice or out of order.
const repeats = (measures) => measures.some((entry, i) => printed(measures, i) !== i);
// Whether the play order goes from measure `from` to `to` in the score's own order, with no repeat
// or ending between them.
const straight = (measures, from, to) => {
  for (let k = from + 1; k <= to; k++) if (printed(measures, k) !== printed(measures, k - 1) + 1) return false;
  return true;
};
// The fewest measures a recording could leave out or play again where the play order from measure
// `from` to `to` does not go on to the next measure as printed: a whole pass there (back to the
// measure's pass before; for a 2nd ending, never played before, the pass of the measure before it),
// or the 1st ending the pass from there leaves out, of JUMP_MEASURES measures or more. 0 if none.
const shortestJump = (measures, from, to) => {
  const at = (k) => printed(measures, k);
  const link = (k) => at(k) !== at(k - 1) + 1;
  const passBefore = (k) => {
    for (let j = k - 1; j >= 0; j--) if (at(j) === at(k)) return k - j;
    return 0;
  };
  let shortest = 0;
  for (let k = from + 1; k <= to; k++) {
    if (!link(k)) continue;
    let skip = k; // a step back: the pass from k leaves the 1st ending out at its next link
    if (at(k) <= at(k - 1)) for (skip = k + 1; skip < measures.length && !link(skip); skip++);
    const ending = skip < measures.length ? at(skip) - at(skip - 1) - 1 : 0;
    for (const length of [passBefore(k) || passBefore(k - 1), ending >= JUMP_MEASURES ? ending : 0]) {
      if (length > 0 && (!shortest || length < shortest)) shortest = length;
    }
  }
  return shortest;
};

// "1st", "2nd", "3rd", "4th" ("11th" to "13th").
const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"}`;

// The name of a measure of the play order (barName) with, for a measure the music plays more than
// once, the time it is: "22, 2nd time" (what the next tap marks while syncing).
export function passName(measures, bar) {
  const name = barName(measures, bar);
  const entry = measures?.[bar];
  if (!entry) return name;
  const measure = printed(measures, bar);
  let count = 0;
  let time = 0;
  measures.forEach((_, i) => {
    if (printed(measures, i) !== measure) return;
    count++;
    if (i <= bar) time++;
  });
  return count > 1 ? `${name}, ${ordinal(entry.pass ?? time)} time` : name;
}

export class SyncSession {
  // measures: the measures as the music plays them, through repeats (score.playOrder: { startBeat,
  // beats, pickup, label, timeSignature, measure }); marks and anchors count them. anchors: the tapped
  // downbeats ({ t, bar } or [t, bar]); bpm: quick sync's tempo, or null for plain sync. duration:
  // the recording's length in seconds, when known.
  constructor(measures, { anchors = [], bpm = null, duration = Infinity } = {}) {
    this.measures = measures;
    this.duration = finite(duration) && duration > 0 ? duration : Infinity;
    this.anchors = cleanMarks(anchors, measures.length);
    this.bpm = cleanTempo(bpm);
    this.history = []; // earlier { anchors, bpm }, for undo
    this.lastChange = null; // "tap" or "tempo"
    this.picked = null; // the measure the next tap marks, picked on the score
    this.rebuild();
  }

  // From storage (see serialize); anything unreadable gives an empty session.
  static fromStorage(raw, measures, options = {}) {
    return new SyncSession(measures, { ...parseSyncSession(raw, measures.length, measures), ...options });
  }

  // The marks (sync follows them) and the ones taps go by (tapSync): the same, but without quick
  // sync's mark for a pickup, so that a tap a little before the first downbeat still corrects it
  // (tapTarget) instead of marking the pickup.
  rebuild() {
    const marks = fillMarks(this.measures, this.anchors, this.bpm, this.duration, { pickup: false });
    const lead = pickupMark(this.measures, this.anchors, this.bpm);
    this.tapSync = new ScoreSync(this.measures, marks);
    this.sync = lead ? new ScoreSync(this.measures, [lead, ...marks]) : this.tapSync;
    this.marks = this.sync.marks;
  }

  // The same score engraved again (another key): its measures are new objects with the same beats.
  setMeasures(measures) {
    if (measures === this.measures) return;
    this.measures = measures;
    this.anchors = cleanMarks(this.anchors, measures.length);
    if (this.picked !== null && this.picked >= measures.length) this.picked = null;
    this.rebuild();
  }

  // The recording's length became known (or changed): no marks after it.
  setDuration(duration) {
    const next = finite(duration) && duration > 0 ? duration : Infinity;
    if (next === this.duration || Math.abs(next - this.duration) < 0.05) return;
    this.duration = next;
    this.rebuild();
  }

  get synced() {
    return this.sync.synced;
  }

  // Quick sync: a tempo fills in the measures.
  get quick() {
    return this.bpm !== null;
  }

  get empty() {
    return !this.anchors.length && this.bpm === null;
  }

  // Measures with a mark, each counted once however many times the recording plays it.
  get measureCount() {
    return new Set(this.marks.map((mark) => printed(this.measures, mark.bar))).size;
  }

  // ── Following ──
  position(t) {
    return this.sync.position(t);
  }

  // Where the score is shown at t. Paused a hair before a bar line (a seek that landed early, or
  // a time rounded to the millisecond) counts as on it.
  displayPosition(t, paused = false) {
    const where = this.sync.position(t);
    if (!where || !paused) return where;
    const ahead = this.sync.position(t + STEP_LEAD_SECONDS);
    if (!ahead) return where;
    const crosses = ahead.bar !== where.bar || (where.state === "intro" && ahead.state !== "intro");
    return crosses ? { ...ahead, beat: this.sync.start(ahead.bar) } : where;
  }

  timeForBar(bar, playhead = 0, duration = this.duration) {
    return this.sync.timeForBar(bar, playhead, duration);
  }

  timeForStep(playhead, direction, duration = this.duration) {
    return this.sync.timeForStep(playhead, direction, duration);
  }

  barLines(duration = this.duration) {
    return this.sync.barLines(duration);
  }

  // The bar lines' times, in order (for the timeline's loops and ticks).
  barTimes(duration = this.duration) {
    const times = [];
    for (const line of this.barLines(duration)) if (times[times.length - 1] !== line.time) times.push(line.time);
    return times;
  }

  // The bar line nearest to t, or t itself until synced.
  snap(t, duration = this.duration) {
    if (!finite(t)) return t;
    const times = this.barTimes(duration);
    if (!times.length) return t;
    const i = lastAtOrBefore(times, t, (time) => time);
    if (i < 0) return times[0];
    if (i === times.length - 1) return times[i];
    return t - times[i] <= times[i + 1] - t ? times[i] : times[i + 1];
  }

  // The score's tempo the marks give (BPM), or null.
  measuredBpm() {
    return this.sync.bpm();
  }

  // ── Tapping ──
  // A measure tapped on the score while syncing is the one the next tap marks (for repeats, or a
  // measure the marks got wrong). Anything else clears the pick.
  pickNext(bar) {
    this.picked = Number.isInteger(bar) && bar >= 0 && bar < this.measures.length ? bar : null;
  }

  // A measure tapped on the score (as the score numbers it): the next tap marks it, in the pass the
  // music is in. Once synced that is the pass that starts nearest t, so marks a measure or two off
  // and a jump back stay in the pass that plays; before that, its pass after the mark at or before
  // t (the music jumped back to it), else its first. Tapped again, its next pass (a sync started in
  // a later verse). A measure that never plays: the next one that does.
  pickMeasure(measure, t = 0) {
    const passes = [];
    this.measures.forEach((_, bar) => {
      if (printed(this.measures, bar) === measure) passes.push(bar);
    });
    if (!passes.length) {
      const later = this.measures.findIndex((_, i) => printed(this.measures, i) > measure);
      this.pickNext(later < 0 ? null : later);
      return;
    }
    const again = passes.indexOf(this.picked);
    if (again >= 0) {
      this.pickNext(passes[(again + 1) % passes.length]);
      return;
    }
    const time = finite(t) ? t : 0;
    let bar = null;
    let distance = Infinity;
    for (const pass of passes) {
      for (const start of this.sync.passes(pass, this.duration)) {
        if (Math.abs(start - time) < distance) {
          distance = Math.abs(start - time);
          bar = pass;
        }
      }
    }
    if (bar === null) {
      const marks = this.tapSync.marks;
      const previous = lastAtOrBefore(marks, time, (mark) => mark.t);
      const after = previous >= 0 ? marks[previous].bar : -1;
      bar = passes.find((pass) => pass > after) ?? passes[0];
    }
    this.pickNext(bar);
  }

  // What a tap at t does: { bar, replace }, the measure it marks and the index of the mark it
  // replaces in tapSync.marks (-1: a new one). ScoreSync's rules, with a new pass of the music
  // starting on the first full measure: a pickup is no downbeat, the score's first measure or the
  // first one a repeat plays again.
  tapTarget(t) {
    const marks = this.tapSync.marks;
    if (this.picked !== null) return { bar: this.picked, replace: this.tapSync.markNear(t) };
    const target = this.tapSync.tapTarget(t);
    const first = target.bar + 1;
    if (!this.measures[target.bar]?.pickup || first >= this.measures.length) return target;
    if (target.replace >= 0) {
      // A pickup tapped on purpose is corrected; a quick sync's filled one stands for the downbeat
      // after it, tapped early.
      const corrected = marks[target.replace];
      if (this.anchors.some((a) => a.t === corrected.t && a.bar === corrected.bar)) return target;
      return { bar: first, replace: marks[target.replace + 1]?.bar === first ? target.replace + 1 : -1 };
    }
    const previous = lastAtOrBefore(marks, t, (mark) => mark.t);
    const next = marks[previous + 1];
    if (next?.bar !== first) return { bar: first, replace: -1 };
    const before = marks[previous];
    const replace = before && t - before.t <= next.t - t ? previous : previous + 1;
    return { bar: marks[replace].bar, replace };
  }

  nextBar(t) {
    return this.tapTarget(finite(t) ? t : 0).bar;
  }

  // Whether a downbeat tapped at t on measure `bar` is a jump; kept: the tapped downbeats that stay
  // beside it, corrected: the mark it corrects, if any. A measure picked on the score is one when the
  // play order from the last downbeat tapped before t to it goes over a repeat or an ending, and the
  // sync the kept downbeats give has the music elsewhere at t (JUMP_MEASURES, JUMP_TEMPO_RATIO). A
  // correction of a jump's mark stays a jump.
  isJump(bar, t, kept, corrected = null) {
    if (this.picked === null) return Boolean(corrected?.jump && corrected.bar === bar);
    const before = kept.filter((a) => a.t <= t);
    const from = before[before.length - 1];
    if (!from || bar <= from.bar + 1 || straight(this.measures, from.bar, bar)) return false;
    // Unsynced there is no tempo to tell a jump from taps left out: the measures between play.
    const marks = fillMarks(this.measures, kept, this.bpm, this.duration, { pickup: false });
    const now = new ScoreSync(this.measures, marks).position(t);
    if (!now || Math.abs(bar - now.bar) < JUMP_MEASURES) return false;
    // A jump leaves out, or plays again, a whole pass or a 1st ending: a pick less than half of each
    // away from the music corrects a drift (a quick sync's tempo well off, put right late).
    if (2 * Math.abs(bar - now.bar) < shortestJump(this.measures, from.bar, Math.max(bar, now.bar))) return false;
    const played = now.beat - startOf(this.measures, from.bar);
    const ratio = played > 0 ? (startOf(this.measures, bar) - startOf(this.measures, from.bar)) / played : Infinity;
    return ratio > JUMP_TEMPO_RATIO || ratio < 1 / JUMP_TEMPO_RATIO;
  }

  // A downbeat tapped at t (seconds in the recording). Returns the mark { t, bar } ({ t, bar, jump }
  // for a jump: isJump), or null.
  tap(t) {
    if (!finite(t) || t < 0 || !this.measures.length) return null;
    const { bar, replace } = this.tapTarget(t);
    const replaced = replace >= 0 ? this.tapSync.marks[replace] : null;
    const at = ms(t);
    // The tapped downbeats that stay: not the one corrected, nor any within TAP_REPLACE_SECONDS.
    const kept = this.anchors.filter(
      (a) => !near(a.t, at) && !(replaced && a.t === replaced.t && a.bar === replaced.bar),
    );
    const mark = this.isJump(bar, at, kept, replaced) ? { t: at, bar, jump: true } : { t: at, bar };
    this.remember("tap");
    this.anchors = cleanMarks([...kept, mark], this.measures.length);
    this.picked = null;
    if (this.bpm !== null) {
      // Quick sync: after the last tapped downbeat the measures go on at the tempo the taps measure;
      // after a jump alone, at the one that took the run before it there (jumpTempo), when that run
      // has none of its own.
      const runs = anchorRuns(this.anchors);
      const last = runs[runs.length - 1];
      const before = runs[runs.length - 2];
      const measured =
        runTempo(this.measures, last) ||
        (before && last.length === 1 && !runTempo(this.measures, before) ? jumpTempo(this.measures, before, last[0], this.bpm / 60) : null);
      if (measured) this.bpm = cleanTempo(measured * 60);
    }
    this.rebuild();
    return mark;
  }

  // Quick sync's tempo, typed or tapped. merge: a tap tempo still being tapped replaces the tempo
  // it set a moment ago (one undo step for the run of taps). Returns whether it was a tempo.
  setTempo(value, { merge = false } = {}) {
    const bpm = cleanTempo(value);
    if (bpm === null) return false;
    if (!(merge && this.lastChange === "tempo")) this.remember("tempo");
    this.bpm = bpm;
    this.rebuild();
    return true;
  }

  // Backspace: takes back the last tap or tempo; with nothing to take back (after a restart, or a
  // clear), removes the last tapped downbeat, then the tempo.
  undo() {
    if (this.history.length) {
      const last = this.history.pop();
      this.anchors = last.anchors;
      this.bpm = last.bpm;
    } else if (this.anchors.length) this.anchors = this.anchors.slice(0, -1);
    else if (this.bpm !== null) this.bpm = null;
    else return false;
    this.lastChange = null;
    this.picked = null;
    this.rebuild();
    return true;
  }

  // Clear sync: every tap and the tempo go, for good (the dialog says the marks are deleted), so
  // undo has nothing to bring back.
  clear() {
    if (this.empty) return false;
    this.anchors = [];
    this.bpm = null;
    this.picked = null;
    this.history = [];
    this.lastChange = null;
    this.rebuild();
    return true;
  }

  remember(change) {
    this.history.push({ anchors: this.anchors, bpm: this.bpm });
    if (this.history.length > HISTORY_LIMIT) this.history.shift();
    this.lastChange = change;
  }

  get canUndo() {
    return this.history.length > 0 || !this.empty;
  }

  // ── Words ──
  // The docks' button once synced: "Synced (49 measures)"; "Sync score" before.
  syncLabel() {
    if (!this.synced) return "Sync score";
    const count = this.measureCount;
    return `Synced (${count} ${count === 1 ? "measure" : "measures"})`;
  }

  // The sync bar's second line, under the guide ("Tap on the first beat of each measure"); short
  // enough for a phone's bar (about 44 characters).
  progressLabel() {
    const taps = this.anchors.length;
    const tempo = this.bpm !== null ? `${Math.round(this.bpm)} BPM` : "";
    if (this.quick) {
      if (!taps) return `${tempo} · Tap the first beat of a measure`;
      if (this.synced) return `${this.syncLabel()} · ${tempo}`;
      return `${taps === 1 ? "1 mark" : `${taps} marks`} · ${tempo}`;
    }
    if (!taps) return "Or tap the first one, then set the tempo";
    if (taps === 1) return "1 mark · Keep tapping, or set the tempo";
    return `${taps} marks · ≈ ${Math.round(this.measuredBpm())} BPM`;
  }

  // The meter whose beat a tapped tempo counts: the measure the tempo goes on from.
  tempoMeter() {
    const last = this.anchors[this.anchors.length - 1];
    const bar = last ? last.bar : firstDownbeat(this.measures);
    return this.measures[bar]?.timeSignature || "4/4";
  }

  // What a tapped tempo counts there (tapMeter): in eighths where the score counts in them (a 6/8
  // measure among 7/8 and 9/8 ones).
  tapMeter() {
    if (this.eighths?.measures !== this.measures) this.eighths = { measures: this.measures, value: countsEighths(this.measures) };
    return tapMeter(this.tempoMeter(), { eighths: this.eighths.value });
  }

  // ── Storage ──
  serialize() {
    return serializeSyncSession(this);
  }
}

// Stored as { v, marks, anchors, bpm }: every measure's marks [t, bar] ([t, bar, 1] for a jump)
// and, after quick sync, the tapped downbeats and the tempo, to refine them later; parseSyncSession
// reads them. Measures count as the music plays them: v 2 for a score with repeats (a repeated
// measure has a number per pass), with order, the measure as printed of each, v 1 where that is
// the score's own numbering.
export function serializeSyncSession(session) {
  const pairs = (list) => list.map((mark) => (mark.jump ? [mark.t, mark.bar, 1] : [mark.t, mark.bar]));
  const measures = session.measures || [];
  const value = { v: repeats(measures) ? 2 : 1, marks: pairs(session.marks) };
  // So that marks read against another play order (the score's repeats read differently) are placed
  // in it again rather than counted in it.
  if (value.v === 2) value.order = measures.map((_, i) => printed(measures, i));
  if (session.bpm !== null) {
    value.anchors = pairs(session.anchors);
    value.bpm = session.bpm;
  }
  return JSON.stringify(value);
}

// { anchors, bpm } from storage. Marks without anchors (plain sync) are the tapped downbeats.
// measures: the play order the marks count (see SyncSession). Marks numbered otherwise are placed in
// it by their measures as printed (alignToPlayOrder): version 1's, numbered as printed, on a score
// with repeats, and version 2's of another play order (its order: the score's repeats read
// differently since). Placed again, a jump stays one while it leaves measures out, and a quick
// sync keeps the form its marks had (below).
export function parseSyncSession(raw, barCount, measures = null) {
  let value = null;
  try {
    value = typeof raw === "string" && raw.trim() ? JSON.parse(raw) : null;
  } catch {
    value = null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value) || (value.v !== 1 && value.v !== 2)) return { anchors: [], bpm: null };
  const current = measures ? measures.map((_, i) => printed(measures, i)) : null;
  const order = value.order;
  const stored = Array.isArray(order) && order.every((m) => Number.isInteger(m) && m >= 0) ? order : null;
  const moved =
    value.v === 2 && current && stored && (stored.length !== current.length || stored.some((m, i) => m !== current[i]));
  const aligned = moved || (value.v === 1 && current !== null && repeats(measures));
  // The measures the stored marks count: the old play order's, the score's as printed (version 1),
  // or this play order's.
  const count = moved ? stored.length : aligned ? current.reduce((most, m) => Math.max(most, m + 1), 0) : barCount;
  const read = (list) => {
    const marks = cleanMarks(list, count);
    if (!aligned) return marks;
    const jumps = new Set(marks.filter((mark) => mark.jump).map((mark) => mark.t));
    // A v 2 sync of another order counted the measures as played: two marks next to each other there
    // had nothing between them, however far apart their measures are as printed. A jump left out
    // what its old order had between: its printed step says what it leaves out (a cut, a 1st ending).
    const gap = (i) => (!moved || i === 0 || marks[i].jump ? undefined : marks[i].bar > marks[i - 1].bar ? marks[i].bar - marks[i - 1].bar - 1 : undefined);
    const placed = alignToPlayOrder(marks.map(({ t, bar }, i) => ({ t, bar: moved ? stored[bar] : bar, gap: gap(i) })), measures);
    // A stored jump stays one unless its measure now follows the mark before it: nothing between.
    const jumped = (mark, i) => jumps.has(mark.t) && (i === 0 || mark.bar !== placed[i - 1].bar + 1);
    return cleanMarks(placed.map((mark, i) => (jumped(mark, i) ? { ...mark, jump: true } : mark)), barCount);
  };
  const bpm = cleanTempo(value.bpm);
  if (bpm === null || !Array.isArray(value.anchors)) return { anchors: read(value.marks), bpm: null };
  if (!aligned) return { anchors: read(value.anchors), bpm };
  // Quick sync's tapped downbeats go where its marks of the same times go: every measure has one, so
  // the passes follow from the whole recording, where a few tapped downbeats alone could be taken
  // for an earlier pass (a sync begun in the second verse). Placed alone when the marks miss one.
  const marks = read(value.marks);
  const placed = new Map(marks.map((mark) => [mark.t, mark]));
  const tapped = cleanMarks(value.anchors, count);
  if (!tapped.length || !tapped.every((a) => placed.has(a.t))) return { anchors: read(value.anchors), bpm };
  const anchors = new Map(tapped.map(({ t }) => [t, placed.get(t)]));
  // So does each mark the one before it does not lead to (a jump, or the music going back): the
  // stored marks have it where a fill along this play order would go straight on (a recording that
  // left a repeat out, synced from bar 1 and the tempo before scores played their repeats).
  marks.forEach((mark, i) => {
    if (i === 0 || mark.bar === marks[i - 1].bar + 1) return;
    // Both sides of the step: the run before it ends on its last mark (as the marks have it), and
    // the music goes on from the mark after it.
    if (!anchors.has(marks[i - 1].t)) anchors.set(marks[i - 1].t, marks[i - 1]);
    if (!anchors.has(mark.t)) anchors.set(mark.t, mark);
  });
  // Where the fill along this play order from these downbeats would still not give the stored marks
  // again, every mark is a downbeat, so every measure keeps the time it had. This order can go straight
  // on where the stored one went back or jumped, joining two of its runs, which the stored order filled
  // each at its own run's tempo (a sync stored before scores played their repeats); or a tempo was set
  // after the last tapped downbeat (typed, or Tap tempo) that is not the one its run's taps measure.
  const sorted = () => [...anchors.values()].sort((x, y) => x.t - y.t);
  const keeps = (list) => {
    const from = list[0].t - 0.001;
    const want = marks.filter((mark) => mark.t >= from);
    const until = want[want.length - 1].t + 0.001;
    const got = fillMarks(measures, list, bpm, Infinity, { pickup: false }).filter((mark) => mark.t >= from && mark.t <= until);
    return got.length === want.length && got.every((mark, i) => mark.bar === want[i].bar && Math.abs(mark.t - want[i].t) <= 0.002);
  };
  if (!keeps(sorted())) for (const mark of marks) if (!anchors.has(mark.t)) anchors.set(mark.t, mark);
  return { anchors: sorted(), bpm };
}
