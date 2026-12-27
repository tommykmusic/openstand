import { loopSpan, playOrderOf } from "./score/repeats.js";

function lastAt(items, value, field) {
  let left = 0,
    right = items.length - 1;
  while (left < right) {
    const middle = Math.ceil((left + right) / 2);
    if (items[middle][field] <= value) left = middle;
    else right = middle - 1;
  }
  return left;
}

export function parseMeter(timeSignature = "4/4") {
  const [numPart = "4", denPart = "4"] = String(timeSignature).split("/");
  const counts = numPart
    .split("+")
    .map((n) => parseInt(n.trim(), 10))
    .filter((n) => Number.isFinite(n) && n > 0);
  const numerator = counts.length ? counts.reduce((a, b) => a + b, 0) : 4;
  const denominator = parseInt(denPart, 10) || 4;
  return { numerator, denominator, counts, pulseBeats: 4 / denominator };
}

// 6/8 and 12/8 are felt (and clicked) in dotted quarters; every other meter in its written pulse.
export function meterPulse(timeSignature = "4/4") {
  const { numerator, denominator, pulseBeats, counts } = parseMeter(timeSignature);
  const compound = denominator === 8 && (numerator === 6 || numerator === 12);
  return {
    numerator,
    denominator,
    counts,
    pulses: compound ? numerator / 3 : numerator,
    step: compound ? pulseBeats * 3 : pulseBeats,
  };
}

// Conventional groupings of Greek asymmetric meters when the signature doesn't spell them out.
const defaultGroups = { 5: [2, 3], 7: [3, 2, 2] };

// Pulse numbers (1-based) that open a group inside the bar, besides the downbeat.
function groupStarts({ numerator, denominator, counts }) {
  const groups = counts.length > 1 ? counts : denominator === 8 ? defaultGroups[numerator] : null;
  const starts = new Set();
  let pulse = 1;
  for (const size of groups?.slice(0, -1) || []) starts.add((pulse += size));
  return starts;
}

// Beats of a pickup (anacrusis) bar missing before its first note, so its pulses keep their real numbers.
const pickupLead = (bar) =>
  bar?.pickup ? Math.max(0, (bar.nominalBeats || bar.beats) - bar.beats) : 0;

// The count-in leading into pulse `startPulse` of a bar (1 = the downbeat, more for a pickup).
export function countInSequence(timeSignature = "4/4", startPulse = 1) {
  const { pulses, step } = meterPulse(timeSignature);
  const numbers = (from, to) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => String(from + i));
  // In 9-beat Greek meters (9/8 Zeibekiko / Karsilamas, 9/4), musicians count in "7, 8, 9":
  // the three pulses before the first note (so "6, 7, 8" before a pickup on 9).
  if (pulses === 9) {
    const labels = [3, 2, 1].map((back) => String(((startPulse - 1 - back + 18) % 9) + 1));
    return { labels, pulseBeats: step };
  }
  const full = Math.max(1, Math.min(24, pulses));
  const before = Math.max(0, Math.min(full, startPulse) - 1);
  // A pickup is counted from the bar's start; short bars (2/4, 6/8) get two bars of count.
  let labels = before >= 3 ? numbers(1, before) : [...numbers(1, full), ...numbers(1, before)];
  if (labels.length < 3 && !before) labels = [...labels, ...labels];
  return { labels, pulseBeats: step };
}

export class Transport {
  constructor(audio, onTick) {
    this.audio = audio;
    this.onTick = onTick;
    this.token = 0;
    this.playing = false;
    this.countingIn = false;
    this.countLabel = "";
    this.countIn = false;
    this.metro = false;
    this.loop = false;
    this.first = 0;
    this.last = 0;
    this.rate = 1;
    this.voices = {};
    this.beat = 0;
    // Called each time a loop wraps (the scheduler starts the loop again), with { at }: the audio
    // time the new pass starts. A speed ratio it returns plays from that pass on (the speed trainer);
    // anything else changes nothing.
    this.onLoopWrap = null;
    // Called once that pass is heard (the audio got to `at`), with { at, rate }. The scheduler works
    // up to 140 ms ahead: a pause, seek or change before then drops the wrap and its speed, and the
    // pass that was ending plays on at its own speed when the music starts again.
    this.onLoopPass = null;
    this.previous = null; // the timing of the pass that plays until a speed change at a wrap
    this.pending = null; // { at, rate }: a wrap scheduled but not heard yet, and the speed before it
  }
  setScore(score) {
    this.pause();
    this.score = score;
    this.beat = 0;
    this.rate = 1;
    this.loop = false;
    this.first = 0;
    this.last = Math.min(3, score.measures.length - 1);
    this.metro = false;
    this.voices = Object.fromEntries(
      score.parts.map((p) => [p.id, p.instrument]),
    );
    this.tempos = [];
    for (const change of score.tempos) {
      const time = this.tempos.length ? this.seconds(change.beat) : 0;
      this.tempos.push({ ...change, time });
    }
    this.events = score.events.map((n) => ({
      ...n,
      time: this.seconds(n.beat),
      end: this.seconds(n.beat + n.duration),
    }));
    this.clicks = [];
    // Bars as they play, through repeats (score.playOrder): the transport's beats are performance beats.
    for (const bar of playOrderOf(score)) {
      // Every eighth-note pulse in asymmetric & 9/8 Greek meters (5/8, 7/8, 9/8, 11/8);
      // 6/8 and 12/8 click in dotted quarters. Accent 2 = bar line (and the "7" of 9-beat bars),
      // 1 = the start of a written or customary group (7/8 as 3+2+2, 5/8 as 2+3).
      const meter = meterPulse(bar.timeSignature);
      const groups = groupStarts(meter);
      const lead = pickupLead(bar);
      for (let offset = 0; offset < bar.beats - 0.0001; offset += meter.step) {
        const position = offset + lead;
        const pulse = Math.round(position / meter.step) + 1;
        const downbeat = position < 1e-6;
        this.clicks.push({
          time: this.seconds(bar.startBeat + offset),
          accent: downbeat || (meter.pulses === 9 && pulse === 7) ? 2 : groups.has(pulse) ? 1 : 0,
          downbeat,
        });
      }
    }
  }
  seconds(beat) {
    const point = this.tempos[lastAt(this.tempos, beat, "beat")];
    return point.time + ((beat - point.beat) * 60) / point.bpm;
  }
  beatAt(seconds) {
    const point = this.tempos[lastAt(this.tempos, seconds, "time")];
    return point.beat + ((seconds - point.time) * point.bpm) / 60;
  }
  // The measure playing, as the score numbers it (an index into score.measures).
  measureIndex() {
    return playOrderOf(this.score)[this.playIndex()]?.measure ?? 0;
  }
  // The measure playing in the play order (an index into score.playOrder): a repeated measure has one
  // index per pass.
  playIndex() {
    return lastAt(playOrderOf(this.score), this.beat, "startBeat");
  }
  // Where Previous (delta -1) and Next (+1) go: the start of the measure before or after the one
  // playing, in the order they play. On from the end of a repeat is its next pass; back from a 1st
  // ending is the measure before it in the same pass.
  stepStart(delta) {
    const order = playOrderOf(this.score);
    if (!order.length) return 0;
    return order[Math.max(0, Math.min(order.length - 1, this.playIndex() + delta))].startBeat;
  }
  beatInMeasure() {
    if (!this.score?.measures?.length) return { pulse: 1, total: 4 };
    const bar = playOrderOf(this.score)[this.playIndex()];
    const { numerator, pulseBeats } = parseMeter(bar.timeSignature);
    const offset = Math.max(0, this.beat - bar.startBeat) + pickupLead(bar);
    const pulse = Math.min(numerator, Math.floor(offset / pulseBeats + 1e-5) + 1);
    return { pulse, total: numerator };
  }
  activeEvents(beat = this.beat) {
    if (!this.score?.events?.length) return [];
    const list = this.score.events;
    // Scan events starting up to beat (notes rarely exceed 32 beats in length)
    let endIdx = lastAt(list, beat + 1e-4, "beat");
    while (endIdx + 1 < list.length && list[endIdx + 1].beat <= beat + 1e-4) endIdx++;
    const active = [];
    for (let i = endIdx; i >= 0; i--) {
      const ev = list[i];
      if (beat - ev.beat > 32) break;
      if (ev.beat <= beat + 1e-4 && ev.beat + ev.duration > beat + 1e-4) {
        active.push(ev);
      }
    }
    return active;
  }
  // The beats that play: the whole score, or the loop. first and last are measures as the score
  // numbers them; the loop plays them as the music does, through any repeat between (loopSpan).
  bounds() {
    return this.loop ? loopSpan(this.score, this.first, this.last) : [0, this.score.totalBeats];
  }
  // Whether play started at `beat` starts there: inside the bounds, their end excluded. From anywhere
  // else it starts at the loop's start, or the score's (restart).
  playsFrom(beat = this.beat) {
    const [first, last] = this.bounds();
    return beat >= first && beat < last - 1e-6;
  }
  // The measures the loop plays, as the score numbers them, each once: first to last, and the
  // measures of a repeat between them (a loop over a 1st and a 2nd ending plays the repeat again).
  // timeline.js loopBars gives the same for a synced recording's time loop.
  loopBars() {
    const [from, to] = this.bounds();
    const measures = new Set();
    for (const entry of playOrderOf(this.score)) {
      if (entry.startBeat >= from - 1e-9 && entry.startBeat < to - 1e-9) measures.add(entry.measure);
    }
    return measures;
  }
  position() {
    if (!this.playing) return this.beat;
    if (this.audio.now < this.anchor) {
      // Before a speed change at a wrap, the pass that is ending still plays at its own speed.
      const pass = this.previous;
      if (!pass || this.audio.now < pass.anchor) return this.beat;
      let time = pass.startTime + (this.audio.now - pass.anchor) * pass.rate;
      if (this.loop && time >= this.to) time = this.from + ((time - this.to) % (this.to - this.from));
      return this.beatAt(Math.min(time, this.to));
    }
    const elapsed = Math.max(0, this.audio.now - this.anchor) * this.rate;
    let time = this.startTime + elapsed;
    if (this.loop && time >= this.to)
      time = this.from + ((time - this.to) % (this.to - this.from));
    return this.beatAt(Math.min(time, this.to));
  }
  pause() {
    this.token++;
    if (this.playing) this.passHeard();
    if (this.playing && (this.audio.now >= this.anchor || this.previous)) this.beat = this.position();
    this.playing = false;
    this.countingIn = false;
    this.countLabel = "";
    this.countPoints = null;
    this.dropWrap();
    clearInterval(this.timer);
    this.audio.stop();
  }
  async play() {
    const ticket = ++this.token;
    await this.audio.start();
    if (this.token !== ticket) return;
    this.restart(this.countIn);
  }
  restart(withCountIn = false) {
    if (this.playing) this.passHeard();
    this.dropWrap();
    clearInterval(this.timer);
    this.audio.stop();
    const [first, last] = this.bounds();
    if (!this.playsFrom(this.beat)) this.beat = first;
    this.from = this.seconds(first);
    this.to = this.seconds(last);
    this.startTime = this.seconds(this.beat);

    const baseNow = this.audio.now + 0.035;
    if (withCountIn && this.score?.measures?.length) {
      // A count-in always leads into a bar line (or into a pickup), never into the middle of a bar.
      const order = playOrderOf(this.score);
      const bar = order[lastAt(order, this.beat, "startBeat")];
      this.beat = Math.max(first, bar.startBeat);
      this.startTime = this.seconds(this.beat);
      const lead = pickupLead(bar);
      const startPulse = lead ? Math.round(lead / meterPulse(bar.timeSignature).step) + 1 : 1;
      const { labels, pulseBeats } = countInSequence(bar.timeSignature, startPulse);
      const tempoPoint = this.tempos[lastAt(this.tempos, this.beat, "beat")];
      const effectiveBpm = Math.max(5, tempoPoint.bpm * this.rate);
      const stepSec = (pulseBeats * 60) / effectiveBpm;
      this.countPoints = labels.map((label, i) => ({
        time: baseNow + i * stepSec,
        label,
        accent: i === 0,
        scheduled: false,
      }));
      this.countingIn = true;
      this.countLabel = labels[0];
      this.anchor = baseNow + labels.length * stepSec;
    } else {
      this.countPoints = null;
      this.countingIn = false;
      this.countLabel = "";
      this.anchor = baseNow;
    }

    this.scheduled = this.anchor;
    this.segment = this.startTime;
    this.attack = true;
    this.playing = true;
    this.pump();
    this.timer = setInterval(() => this.pump(), 25);
  }
  // True while the count-in clicks are still sounding before the music starts.
  inCountIn() {
    return Boolean(this.playing && this.countPoints && this.audio.now < this.anchor);
  }
  seek(beat) {
    const counting = this.inCountIn();
    this.beat = Math.max(0, Math.min(beat, this.score.totalBeats));
    if (this.playing) this.restart(counting);
    this.onTick();
  }
  change(fn) {
    const counting = this.inCountIn();
    if (this.playing) this.passHeard();
    if (this.playing && (this.audio.now >= this.anchor || this.previous)) this.beat = this.position();
    this.dropWrap(); // before fn: a speed it sets stays
    fn();
    // A change during the count-in starts the count again instead of cutting it short.
    if (this.playing) this.restart(counting);
    this.onTick();
  }
  // Switch the metronome without restarting playback, so sounding notes are not cut and re-struck.
  setMetronome(on) {
    this.metro = Boolean(on);
    if (!this.metro || !this.playing || this.audio.now < this.anchor) return;
    // Clicks for the stretch the scheduler has already queued (about 140 ms) start right away.
    const queued = (this.scheduled - this.audio.now) * this.rate;
    const from = Math.max(this.from ?? 0, this.segment - queued);
    this.scheduleSlice(this.clicks, from, this.segment, (event) => {
      const when = this.scheduled - (this.segment - event.time) / this.rate;
      if (when >= this.audio.now) this.audio.click(when, event.accent, false);
    });
  }
  // A new speed from the pass that starts at this.scheduled (onLoopWrap): the timing starts again
  // there, from the loop's start, and until then position() follows the pass that is ending.
  wrapRate(rate) {
    if (typeof rate !== "number" || !(rate > 0) || !Number.isFinite(rate) || rate === this.rate) return;
    this.previous = { anchor: this.anchor, startTime: this.startTime, rate: this.rate };
    this.anchor = this.scheduled;
    this.startTime = this.from;
    this.rate = rate;
  }
  // The loop starts again at this.scheduled (pump): onLoopWrap may give the new pass its speed, and the
  // wrap waits to be heard. A wrap still waiting is heard by now (a pass shorter than 140 ms).
  scheduleWrap() {
    this.passHeard(Infinity);
    const rate = this.rate;
    this.wrapRate(this.onLoopWrap?.({ at: this.scheduled }));
    this.pending = { at: this.scheduled, rate };
  }
  // The wrap waiting is heard once the audio reaches it: onLoopPass.
  passHeard(now = this.audio.now) {
    const wrap = this.pending;
    if (!wrap || now < wrap.at) return;
    this.pending = null;
    this.onLoopPass?.({ at: wrap.at, rate: this.rate });
  }
  // A pause, seek or change before the wrap is heard: it is dropped, with the speed it brought.
  dropWrap() {
    if (this.pending) this.rate = this.pending.rate;
    this.pending = null;
    this.previous = null;
  }
  scheduleSlice(events, start, end, callback) {
    if (!events.length) return;
    let i = lastAt(events, start, "time");
    while (i > 0 && events[i - 1].time >= start) i--;
    for (; i < events.length && events[i].time < end; i++) {
      if (events[i].time >= start) callback(events[i], events[i].time);
    }
  }
  pump() {
    if (!this.playing) return;
    const now = this.audio.now;
    const horizon = now + 0.14;

    if (this.countPoints) {
      for (const pt of this.countPoints) {
        if (!pt.scheduled && pt.time < horizon) {
          this.audio.click(pt.time, pt.accent, true);
          pt.scheduled = true;
        }
      }
      if (now < this.anchor - 1e-4) {
        let activeLabel = this.countPoints[0].label;
        for (const pt of this.countPoints) {
          if (now + 0.02 >= pt.time) activeLabel = pt.label;
        }
        this.countingIn = true;
        this.countLabel = activeLabel;
        this.onTick();
        if (horizon <= this.anchor) return;
      } else {
        this.countingIn = false;
        this.countLabel = "";
        this.countPoints = null;
      }
    }

    this.passHeard(now);
    this.beat = this.position();
    if (!this.loop && now >= this.anchor && this.beat >= this.score.totalBeats - 1e-6) {
      this.pause();
      this.beat = this.score.totalBeats;
      this.onTick();
      return;
    }
    if (now >= this.anchor && this.scheduled < now - 0.15) {
      this.restart(false);
      return;
    }
    while (this.scheduled < horizon) {
      if (this.segment >= this.to - 1e-7) {
        if (!this.loop) break;
        this.segment = this.from;
        this.attack = true;
        this.scheduleWrap();
      }
      const end = Math.min(
        this.to,
        this.segment + (horizon - this.scheduled) * this.rate,
      );
      const at = (time) => this.scheduled + (time - this.segment) / this.rate;
      const note = (event, time) => {
        const kind = this.voices[event.partId];
        if (kind)
          this.audio.note(
            kind,
            event.midi,
            at(time),
            (Math.min(this.to, event.end) - time) / this.rate,
            event.velocity,
          );
      };
      if (this.attack) {
        for (const event of this.events) {
          if (event.time >= this.segment) break;
          if (event.end > this.segment) note(event, this.segment);
        }
        this.attack = false;
      }
      this.scheduleSlice(this.events, this.segment, end, note);
      if (this.metro)
        this.scheduleSlice(this.clicks, this.segment, end, (event) =>
          this.audio.click(at(event.time), event.accent, false),
        );
      this.scheduled = at(end);
      this.segment = end;
      if (horizon - this.scheduled < 1e-7) break;
    }
    this.onTick();
  }
}
