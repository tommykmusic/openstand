// Made-up scores from a seeded random generator, so that code that reads scores meets many of them without
// anyone's music in the repository: the same seed always gives the same score. They are not meant to sound good.
// Between them they hold what real scores do: several parts, two voices on a staff, chords of up to five notes,
// notes no bouzouki reaches, dotted notes, tuplets (rounded to whole ticks, as Sibelius exports them), grace
// notes, ties across barlines, beams over rests and over quarter-note tuplets, pickups, changes of key, time and
// clef, repeats, lyrics and chord symbols.

const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const SEMITONES = [0, 2, 4, 5, 7, 9, 11];
// Note values in quarters, with their dots and the number of beams.
const VALUES = [
  [4, 'whole', 0, 0], [3, 'half', 1, 0], [2, 'half', 0, 0], [1.5, 'quarter', 1, 0], [1, 'quarter', 0, 0], [0.75, 'eighth', 1, 1],
  [0.5, 'eighth', 0, 1], [0.375, '16th', 1, 2], [0.25, '16th', 0, 2], [0.125, '32nd', 0, 3],
];
// Notes in a tuplet, the notes they stand for, and the length of one of those.
const TUPLETS = [[3, 2, 0.5], [3, 2, 0.5], [3, 2, 0.25], [3, 2, 1], [5, 4, 0.25], [6, 4, 0.25], [7, 4, 0.25], [2, 3, 0.5]];
const TIMES = [[4, 4], [4, 4], [2, 4], [3, 4], [6, 8], [7, 8], [9, 8], [5, 8]];
const ENSEMBLES = [
  [['Voice', 'G', 53], ['Piano', 'G', 1], ['Piano', 'F', 1]],
  [['Bouzouki', 'G', 106], ['Guitar', 'G', 26], ['Bass', 'F', 34]],
  [['Voice', 'G', 53], ['Bouzouki 1', 'G', 106], ['Bouzouki 2', 'G', 106], ['Bass', 'F', 34], ['Drums', 'percussion', 1]],
  [['Violin', 'G', 41], ['Piano', 'G', 1], ['Piano', 'F', 1]],
  [['Voice', 'G', 53], ['Piano', 'F', 1]],
];

// mulberry32: numbers from 0 up to 1.
export function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The MusicXML of one score, `measures` measures long (16 to 40 of them unless given).
export function randomScore(seed, { measures = null } = {}) {
  const random = seededRandom(seed);
  const chance = p => random() < p;
  const pick = list => list[Math.floor(random() * list.length)];
  const between = (low, high) => low + Math.floor(random() * (high - low + 1));

  const divisions = pick([8, 24, 256, 256, 480]);
  const ticks = quarters => Math.round(quarters * divisions);
  const ensemble = pick(ENSEMBLES);
  const count = measures ?? between(16, 40);
  const busy = random(); // how much chords, voices and ornaments there are in this score

  // Every part has the same meters and keys.
  const plan = [];
  let time = pick(TIMES), fifths = between(-5, 5);
  for (let i = 0; i < count; i++) {
    const change = i > 0 && chance(0.04);
    if (change) [time, fifths] = [pick(TIMES), between(-5, 5)];
    plan.push({ time, fifths, attributes: i === 0 || change, length: (time[0] * 4) / time[1] });
  }
  const pickup = chance(0.3);
  if (pickup) plan[0].length = pick([0.5, 1]);
  const repeat = count >= 12 && chance(0.4) ? [between(2, 4), between(8, 11)] : null;

  const parts = ensemble.map(([name, clef, program], p) => {
    const center = clef === 'F' ? 22 : between(33, 39); // in steps from C0
    const makeVoice = (length, simple) => {
      const events = [];
      let left = length;
      while (left > 0) {
        const tuplet = !simple && chance(0.08) && pick(TUPLETS);
        if (tuplet && tuplet[1] * tuplet[2] <= left) {
          const [actual, normal, unit] = tuplet;
          const value = VALUES.find(([quarters, , dots]) => quarters === unit && !dots);
          // Rounded where the tuplet does not divide the quarter: the notes still fill its length exactly.
          const at = i => ticks((i * normal * unit) / actual);
          const beamed = unit === 1 && chance(0.5); // some programs beam the quarter notes of a tuplet
          for (let i = 0; i < actual; i++) {
            events.push({ value, duration: at(i + 1) - at(i), rest: chance(0.1), beamed, tuplet: [actual, normal, i === 0 ? 'start' : i === actual - 1 ? 'stop' : ''] });
          }
          left -= normal * unit;
          continue;
        }
        const fitting = VALUES.filter(([quarters]) => quarters <= left && Number.isInteger(quarters * divisions));
        const value = simple ? fitting[0] : pick(fitting);
        events.push({ value, duration: ticks(value[0]), rest: chance(simple ? 0.1 : 0.15) });
        left -= value[0];
      }
      return events;
    };

    // Pitches: a walk around the part's own middle, now and then a leap out of a bouzouki's range.
    let step = center;
    const pitches = simple => {
      step += between(-3, 3);
      if (Math.abs(step - center) > 9) step = center;
      const top = chance(0.01) ? step + pick([-21, 14]) : step;
      const alter = () => (chance(0.12) ? pick([-1, 1]) : 0);
      const notes = [{ step: top, alter: alter() }];
      const size = !simple && chance(0.15 + busy * 0.25) ? between(1, 4) : 0;
      for (let i = 0, low = top; i < size; i++) {
        low -= between(1, 4);
        notes.push({ step: low, alter: alter() });
      }
      const sound = note => 12 * Math.floor(note.step / 7) + SEMITONES[note.step % 7] + note.alter;
      return notes.filter((note, i) => notes.findIndex(other => sound(other) === sound(note)) === i);
    };

    const simple = clef !== 'G';
    const bars = plan.map(({ length }, i) => {
      const voices = [{ start: 0, events: makeVoice(length, simple) }];
      if (!simple && chance(busy * 0.35)) {
        const start = length > 1 && chance(0.3) ? 1 : 0; // the second voice can start late or end early
        voices.push({ start, events: makeVoice(length - start - (length - start > 1 && chance(0.2) ? 1 : 0), false) });
      }
      return { voices, i };
    });
    // Notes, grace notes and ties, voice by voice through the whole part.
    for (const v of [0, 1]) {
      let previous = null;
      for (const { voices } of bars) {
        if (!voices[v] || v) previous = null; // the second voice has gaps between measures, which no tie spans
        for (const event of voices[v]?.events ?? []) {
          if (event.rest) { previous = null; continue; }
          event.notes = pitches(simple);
          if (!simple && chance(0.05)) event.graces = Array.from({ length: between(1, 3) }, () => pitches(true));
          if (previous && chance(0.08)) {
            event.notes = previous.notes.map(note => ({ ...note }));
            event.graces = undefined;
            for (const note of previous.notes) note.tieStart = true;
            for (const note of event.notes) [note.tieStop, note.tieStart] = [true, false];
          }
          previous = event;
        }
      }
    }
    if (!simple) for (const { voices } of bars) for (const { events } of voices) beam(events, chance);

    const id = `P${p + 1}`;
    const definition = `<score-part id="${id}"><part-name>${name}</part-name><score-instrument id="${id}-I1"><instrument-name>${name}</instrument-name></score-instrument>` +
      `<midi-instrument id="${id}-I1"><midi-channel>${name === 'Drums' ? 10 : p + 1}</midi-channel><midi-program>${program}</midi-program></midi-instrument></score-part>`;
    const body = bars.map(({ voices, i }) => {
      const { time: [beats, beatType], fifths: key, attributes, length } = plan[i];
      const clefXml = sign => `<clef><sign>${sign}</sign>${sign === 'percussion' ? '' : `<line>${sign === 'F' ? 4 : 2}</line>`}</clef>`;
      let xml = attributes ? `<attributes>${i ? '' : `<divisions>${divisions}</divisions>`}<key><fifths>${key}</fifths></key><time><beats>${beats}</beats><beat-type>${beatType}</beat-type></time>${i ? '' : clefXml(clef)}</attributes>`
        : !simple && chance(0.02) ? `<attributes>${clefXml('G')}</attributes>` : '';
      if (repeat?.[0] === i) xml += '<barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>';
      if (p === 0 && i === 0) xml += `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${between(60, 180)}</per-minute></metronome></direction-type></direction>`;
      let at = 0;
      voices.forEach(({ start, events }, v) => {
        if (v) xml += `<backup><duration>${at}</duration></backup>${start ? `<forward><duration>${ticks(start)}</duration></forward>` : ''}`;
        at = ticks(start);
        for (const event of events) {
          if (p === 0 && !v && chance(0.1)) xml += `<harmony><root><root-step>${pick(STEPS)}</root-step></root><kind>${pick(['major', 'minor', 'dominant'])}</kind></harmony>`;
          for (const grace of event.graces ?? []) grace.forEach((note, k) => { xml += noteXml({ value: [0, 'eighth', 0, 0], grace: true }, note, k, v + 1); });
          if (event.rest) xml += noteXml(event, null, 0, v + 1);
          else event.notes.forEach((note, k) => { xml += noteXml(event, note, k, v + 1, name === 'Voice' && !k && chance(0.5)); });
          at += event.duration;
        }
      });
      if (at < ticks(length)) xml += `<forward><duration>${ticks(length) - at}</duration></forward>`;
      if (repeat?.[1] === i) xml += '<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>';
      return `<measure number="${pickup ? i : i + 1}"${pickup && !i ? ' implicit="yes"' : ''}>${xml}</measure>`;
    }).join('');
    return { definition, body: `<part id="${id}">${body}</part>` };
  });
  return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><work><work-title>Made-up score ${seed}</work-title></work>` +
    `<part-list>${parts.map(part => part.definition).join('')}</part-list>${parts.map(part => part.body).join('')}</score-partwise>`;
}

// Beams the notes shorter than a quarter within each beat, over the rests between them now and then.
function beam(events, chance) {
  const groups = [];
  let group = null, beat = 0;
  for (const event of events) {
    const levels = event.value[3] || (event.beamed ? 1 : 0);
    const startsBeat = Number.isInteger(Math.round(beat * 1000) / 1000) && !(event.tuplet && event.tuplet[2] !== 'start');
    if (startsBeat || !levels) group = null;
    if (levels && event.rest) {
      if (chance(0.5)) group = null;
    } else if (levels) {
      if (group) group.push(event);
      else groups.push(group = [event]);
    }
    beat += event.tuplet ? (event.value[0] * event.tuplet[1]) / event.tuplet[0] : event.value[0];
  }
  for (const notes of groups.filter(list => list.length > 1)) {
    const depth = event => event.value[3] || 1;
    notes.forEach((event, i) => {
      event.beams = Array.from({ length: depth(event) }, (_, level) => {
        const before = i > 0 && depth(notes[i - 1]) > level, after = i < notes.length - 1 && depth(notes[i + 1]) > level;
        return before && after ? 'continue' : before ? 'end' : after ? 'begin' : i ? 'backward hook' : 'forward hook';
      });
    });
  }
}

function noteXml({ value: [, type, dots], duration, tuplet, grace, beams }, note, k, voice, lyric = false) {
  const pitch = note && `<pitch><step>${STEPS[note.step % 7]}</step>${note.alter ? `<alter>${note.alter}</alter>` : ''}<octave>${Math.floor(note.step / 7)}</octave></pitch>`;
  const ties = note ? [note.tieStop && 'stop', note.tieStart && 'start'].filter(Boolean) : [];
  const notations = ties.map(tie => `<tied type="${tie}"/>`).join('') + (tuplet?.[2] && !k ? `<tuplet type="${tuplet[2]}"/>` : '');
  return `<note>${grace ? '<grace slash="yes"/>' : ''}${k ? '<chord/>' : ''}${pitch || '<rest/>'}${grace ? '' : `<duration>${duration}</duration>`}` +
    `${ties.map(tie => `<tie type="${tie}"/>`).join('')}<voice>${voice}</voice><type>${type}</type>${'<dot/>'.repeat(dots)}` +
    `${tuplet ? `<time-modification><actual-notes>${tuplet[0]}</actual-notes><normal-notes>${tuplet[1]}</normal-notes></time-modification>` : ''}` +
    `${(!k && beams || []).map((state, i) => `<beam number="${i + 1}">${state}</beam>`).join('')}` +
    `${notations ? `<notations>${notations}</notations>` : ''}${lyric ? '<lyric number="1"><syllabic>single</syllabic><text>la</text></lyric>' : ''}</note>`;
}

// What the scores of these seeds hold between them, for a test that they cover what it is about.
export function features(scores) {
  const count = pattern => scores.reduce((sum, xml) => sum + (xml.match(pattern)?.length ?? 0), 0);
  return {
    chordNotes: count(/<chord\/>/g), graceNotes: count(/<grace\b/g), tuplets: count(/<tuplet type="start"/g), ties: count(/<tie type="start"/g),
    secondVoices: count(/<backup>/g), rests: count(/<rest\/>/g), beams: count(/<beam number="1">begin/g), pickups: count(/implicit="yes"/g),
  };
}
