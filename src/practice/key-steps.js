// Steps the keyboard takes on Sounds that no control takes: Shift+← and Shift+→ go to
// the previous or next beat, "," and "." to the previous or next note. Pure: main.js seeks to the
// beat they return.
import { parseMeter } from "../transport.js";

const EPS = 1e-6;

// The measure a beat is in: the last one starting at or before it.
function measureAt(measures, beat) {
  let index = 0;
  for (let i = 0; i < measures.length; i++) {
    if (measures[i].startBeat <= beat + EPS) index = i;
    else break;
  }
  return index;
}

// Where a measure's pulses start, in beats, counted as the bar readout counts them ("Beat 2/4";
// a 6/8 bar has six): from the downbeat, or for a pickup bar from where its missing beats would
// have started, so it has only its last pulses.
function pulseStarts(bar) {
  const { numerator, pulseBeats } = parseMeter(bar.timeSignature);
  const lead = bar.pickup ? Math.max(0, (bar.nominalBeats || bar.beats) - bar.beats) : 0;
  const starts = [];
  for (let k = 0; k < numerator; k++) {
    const at = bar.startBeat - lead + k * pulseBeats;
    if (at >= bar.startBeat - EPS && at < bar.startBeat + bar.beats - EPS) starts.push(at);
  }
  return starts.length ? starts : [bar.startBeat];
}

// The beat of the next pulse (direction 1) or the previous one (-1) from beat: across a bar line
// the next bar's downbeat, or the previous bar's last pulse. measures: { startBeat, beats,
// timeSignature, pickup?, nominalBeats? } in order. null when there is none that way.
export function pulseStep(measures, beat, direction, totalBeats = Infinity) {
  const way = Math.sign(Number(direction) || 0);
  if (!measures?.length || !way || !Number.isFinite(beat)) return null;
  const here = measureAt(measures, beat);
  if (way > 0) {
    for (let i = here; i < measures.length; i++) {
      const next = pulseStarts(measures[i]).find((at) => at > beat + EPS);
      if (next !== undefined) return next < totalBeats - EPS ? next : null;
    }
    return null;
  }
  for (let i = here; i >= 0; i--) {
    const starts = pulseStarts(measures[i]);
    for (let k = starts.length - 1; k >= 0; k--) {
      if (starts[k] < beat - EPS) return Math.max(0, starts[k]);
    }
  }
  return null;
}

// The beat of the next note (direction 1) or the previous one (-1) from beat: where a note of the
// part starts (the lead part, partId; every part when that one has no notes). events: the score's
// { beat, partId, midi? } in beat order. null when there is none that way.
export function noteStep(events, beat, direction, partId = null) {
  const way = Math.sign(Number(direction) || 0);
  if (!events?.length || !way || !Number.isFinite(beat)) return null;
  const own = partId == null ? [] : events.filter((event) => event.partId === partId);
  const notes = own.length ? own : events;
  let found = null;
  for (const event of notes) {
    const at = Number(event.beat);
    if (!Number.isFinite(at)) continue;
    if (way > 0 && at > beat + EPS && (found === null || at < found)) found = at;
    if (way < 0 && at < beat - EPS && (found === null || at > found)) found = at;
  }
  return found;
}
