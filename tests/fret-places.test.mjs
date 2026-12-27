// The bouzouki neck lights the places of the TAB (src/score/fret-places.js, src/instrument-view.js): every
// note of the lead at the string and fret written in the TAB, with the TAB on, off or on for the other
// bouzouki, through repeats, grace notes, ties, keys and every TAB option. The TAB is read back from the
// MusicXML it writes, with the test-side reader in tests/fixtures/tab/helpers.mjs. parseMusicXML needs
// DOMParser, so the events are made here as it makes them (measure, nth, at and grace say where each is
// written); tests/e2e/tab.e2e.mjs checks the real import, neck and TAB together.
import assert from 'node:assert/strict';
import test from 'node:test';
import { InstrumentVisualizer, INSTRUMENT_VIEWS, assignFretPositions } from '../src/instrument-view.js';
import { fretPlaces, neckPlaces } from '../src/score/fret-places.js';
import { BOUZOUKI_TUNINGS, DEFAULT_TAB_OPTIONS, leadTabOptions, tabXmlFor } from '../src/score/tablature.js';
import { transposeMusicXML } from '../src/score/transpose.js';
import {
  INSTRUMENTS, loadDemoXml, loadFixture, rawParts, openstandParts, partBody, measuresOf, tabNotes, scoreXml, n, r,
} from './fixtures/tab/helpers.mjs';
import { splitMultiStaffParts } from '../src/score/import.js';
import { dropCompanionTab } from '../src/score/companion-tab.js';

// A score with events as parseMusicXML makes them, the measures in `order` (default: once each) and a grace
// note just before the note it leads into; only ties stay notes of their own here. semitones: its key was moved.
function scoreOf(xml, { semitones = 0, order = null } = {}) {
  const text = semitones ? transposeMusicXML(xml, semitones) : xml;
  const { parts, leadPartId, vocalPartIds } = openstandParts(text);
  const events = [];
  for (const part of splitMultiStaffParts(dropCompanionTab(rawParts(text)))) {
    let start = 0;
    (order || part.measures.map((_, i) => i)).forEach((measure) => {
      const bar = part.measures[measure];
      for (const note of bar.notes) {
        events.push({
          beat: start + note.offset - (note.grace ? 0.1 : 0), duration: note.grace ? 0.1 : 0.4, midi: note.midi, partId: part.id,
          instrument: note.instrument, measure, nth: note.nth, at: note.at, grace: note.grace,
        });
      }
      start += 4;
    });
  }
  return { xml: text, semitones, parts, leadPartId, vocalPartIds, events: events.sort((a, b) => a.beat - b.beat) };
}

// The TAB notes written in a MusicXML part (or one staff of it): { measure, at, midi, grace, string, fret, x }.
function writtenTab(xml, { tabPartId, placement, staff }) {
  const own = placement === 'staff' ? staff + 1 : placement === 'existing' ? staff : null;
  let divisions = 1;
  return measuresOf(partBody(xml, tabPartId)).flatMap(({ content }, measure) => {
    let position = 0, onset = 0;
    return [...content.matchAll(/<(note|backup|forward|attributes)\b[^>]*>([\s\S]*?)<\/\1>/g)].flatMap(([block, tag, inner]) => {
      if (tag === 'attributes') divisions = Number(inner.match(/<divisions>(\d+)<\/divisions>/)?.[1] || divisions);
      const duration = Number(inner.match(/<duration>(\d+)<\/duration>/)?.[1] || 0);
      if (tag === 'backup') position -= duration;
      if (tag === 'forward') position += duration;
      if (tag !== 'note') return [];
      const [note] = tabNotes(block);
      if (!note.chord) {
        onset = position;
        if (!note.grace) position += duration;
      }
      if (note.rest || (own && note.staff !== own)) return [];
      return [{ measure, at: onset / divisions, midi: note.midi, grace: note.grace, string: note.string, fret: note.fret, x: note.x }];
    });
  });
}

const optionsFor = (instrument, more = {}) => ({ ...DEFAULT_TAB_OPTIONS, instrument, ...more });
const sheetOf = (score, options) => ({
  ...tabXmlFor(score.xml, leadTabOptions(score, options), { transposed: Boolean(score.semitones) }), options: leadTabOptions(score, options),
});
const near = (a, b) => Math.abs(a - b) < 0.01;

// Every note of the lead against the TAB as written: its place there, or none (an x, or left out). shown: the
// TAB is on screen, so a note it leaves out is not for the neck either; else the neck places it by itself. For
// scores where no pitch is struck twice at once.
function assertAsWritten(score, places, sheet, { shift = sheet.report.octaveShift * 12, shown = true, label = '' } = {}) {
  const written = writtenTab(sheet.xml, sheet.report);
  const lead = score.events.filter((event) => event.partId === score.leadPartId);
  let placed = 0, open = 0, left = 0;
  for (const event of lead) {
    const here = written.filter((note) => note.measure === event.measure && near(note.at, event.at) && note.grace === event.grace && Math.round(note.midi) === Math.round(event.midi) + shift);
    const place = places.of(event);
    const where = `${label} measure ${event.measure + 1}, onset ${event.at}, midi ${event.midi}`;
    if (!here.length) {
      assert.deepEqual(place, shown ? null : [], `${where}: not in the TAB`);
      left++;
    } else if (here[0].x) {
      assert.deepEqual(place, [], `${where}: an x has no place`);
      open++;
    } else {
      assert.deepEqual(place, [{ string: here[0].string, fret: here[0].fret }], where);
      placed++;
    }
  }
  return { placed, open, left };
}

test('every lead note is on the neck where the TAB has it, for both bouzoukis, in every key', () => {
  for (const instrument of INSTRUMENTS) {
    for (const semitones of [0, 3, -5, 12]) {
      const score = scoreOf(loadDemoXml(), { semitones });
      const sheet = sheetOf(score, optionsFor(instrument));
      const drawn = assertAsWritten(score, neckPlaces(score, instrument, sheet.options, sheet), sheet, { label: `${instrument} ${semitones}, TAB on` });
      assert.deepEqual([drawn.placed + drawn.open, drawn.left], [73, 0], 'every note of the tune compared');
      if (semitones < 12) assert.equal(drawn.open, 0, 'all in range, but for the octave up');
      // With the TAB off, or on for the other bouzouki, the neck has the same places.
      const off = neckPlaces(score, instrument, DEFAULT_TAB_OPTIONS, { options: null, places: null });
      const other = sheetOf(score, optionsFor(INSTRUMENTS.find((id) => id !== instrument)));
      const beside = neckPlaces(score, instrument, other.options, other);
      for (const places of [off, beside]) assert.deepEqual(assertAsWritten(score, places, sheet, { shown: false, label: `${instrument} ${semitones}` }), drawn);
    }
  }
  // The lead need not be the file's first part: here a singer is.
  const song = scoreOf(scoreXml({ parts: [
    { id: 'P1', name: 'Voice', measures: [n('A', 4, 16)] },
    { id: 'P2', name: 'Bouzouki', measures: [n('E', 3, 4) + n('G', 3, 4) + n('C', 4, 4) + n('B', 3, 4)] },
  ] }));
  assert.equal(song.leadPartId, 'P2');
  for (const instrument of INSTRUMENTS) {
    const sheet = sheetOf(song, optionsFor(instrument));
    for (const drawn of [sheet, null]) {
      const places = neckPlaces(song, instrument, sheet.options, drawn);
      assert.deepEqual(assertAsWritten(song, places, sheet, { shown: Boolean(drawn), label: `second part, ${instrument}` }), { placed: 4, open: 0, left: 0 });
    }
  }
});

test('each neck keeps its own TAB while the TAB of the other bouzouki is on the page', () => {
  // Low down the two bouzoukis play the same notes in different places (all of the tune above is the same on both).
  const score = scoreOf(scoreXml({ parts: [{ id: 'P1', name: 'Bouzouki', measures: [
    n('E', 3, 4) + n('G', 3, 4) + n('C', 4, 4) + n('B', 3, 4), n('A', 3, 4) + n('E', 4, 4) + n('G', 3, 4) + n('F', 3, 4),
  ] }] }));
  const sheets = INSTRUMENTS.map((instrument) => sheetOf(score, optionsFor(instrument)));
  const cells = sheets.map((sheet) => writtenTab(sheet.xml, sheet.report).map((note) => `${note.string}:${note.fret}`));
  assert.ok(cells[0].filter((cell, i) => cell !== cells[1][i]).length >= 4, cells.join(' | '));
  INSTRUMENTS.forEach((instrument, i) => {
    const [own, other] = [sheets[i], sheets[1 - i]];
    for (const drawn of [own, other, null]) {
      assertAsWritten(score, neckPlaces(score, instrument, drawn?.options ?? DEFAULT_TAB_OPTIONS, drawn), own, { shown: drawn === own, label: `${instrument}, ${drawn?.options.instrument ?? 'no'} TAB on the page` });
    }
  });
});

test('a measure played again has the same places, and a tie keeps the place it began on', () => {
  const xml = scoreXml({ parts: [{ id: 'P1', name: 'Bouzouki', measures: [
    n('D', 5, 4) + n('F', 5, 4) + n('A', 5, 4) + n('A', 4, 4, { tie: 'start' }),
    n('A', 4, 8, { tie: 'stop' }) + n('C', 5, 8),
  ] }] });
  const score = scoreOf(xml, { order: [0, 1, 0, 1] });
  const places = neckPlaces(score, 'tetrachordo', DEFAULT_TAB_OPTIONS);
  const at = (event) => JSON.stringify(places.of(event));
  const passes = [0, 1].map((pass) => score.events.filter((event) => Math.floor(event.beat / 8) === pass).map(at));
  assert.equal(passes[0].length, 6);
  assert.deepEqual(passes[0], passes[1]);
  assert.equal(passes[0][3], passes[0][4], 'both notes of the tie');
  const sheet = sheetOf(score, optionsFor('tetrachordo'));
  assert.deepEqual(assertAsWritten(score, places, sheet, { shown: false }), { placed: 12, open: 0, left: 0 });
});

test('the options move the neck with the TAB: Melody only, an octave lower, 26 frets', () => {
  // A melody (voice 1) in thirds over a held bass (voice 2), running from C3 up to E♭6 and E6.
  const xml = scoreXml({ parts: [{ id: 'P1', name: 'Bouzouki', measures: [
    n('D', 5, 4) + n('B', 4, 4, { chord: true }) + n('E', 5, 4) + n('C', 5, 4, { chord: true }) + n('F', 5, 8) +
      '<backup><duration>16</duration></backup>' + n('D', 4, 16, { voice: 2, type: 'whole' }),
    n('E', 6, 4, { alter: -1 }) + n('E', 6, 4) + n('D', 6, 4) + n('C', 3, 4),
    n('G', 6, 4) + n('A', 5, 4) + n('B', 2, 8),
  ] }] });
  const score = scoreOf(xml);
  for (const instrument of INSTRUMENTS) {
    const seen = {};
    for (const [name, more] of Object.entries({ all: {}, melody: { melodyOnly: true }, long: { maxFret: 26 }, both: { melodyOnly: true, maxFret: 26 } })) {
      const sheet = sheetOf(score, optionsFor(instrument, more));
      seen[name] = assertAsWritten(score, neckPlaces(score, instrument, sheet.options, sheet), sheet, { label: `${instrument} ${name}` });
      const off = neckPlaces(score, instrument, { ...sheet.options, instrument: null });
      assert.deepEqual(assertAsWritten(score, off, sheet, { shown: false, label: `${instrument} ${name}, off` }), seen[name]);
    }
    assert.equal(seen.all.left, 0);
    assert.equal(seen.melody.left, 3, 'the thirds and the bass are left out');
    assert.equal(seen.all.open - seen.long.open, 2, 'E♭6 and E6 need frets 25 and 26');
  }
  // High up, "Lower where it fits better" writes the TAB an octave down: the neck goes there too.
  const high = scoreOf(scoreXml({ parts: [{ id: 'P1', name: 'Violin', measures: [n('E', 6, 4) + n('G', 6, 4) + n('A', 6, 4) + n('G', 6, 4)] }] }));
  const lower = sheetOf(high, optionsFor('tetrachordo', { octaveShift: 'auto' }));
  assert.equal(lower.report.octaveShift, -1);
  assert.deepEqual(assertAsWritten(high, neckPlaces(high, 'tetrachordo', lower.options, lower), lower), { placed: 4, open: 0, left: 0 });
  assert.deepEqual(assertAsWritten(high, neckPlaces(high, 'tetrachordo', { ...lower.options, instrument: null }), lower, { shown: false }), { placed: 4, open: 0, left: 0 });
  const { courses } = BOUZOUKI_TUNINGS.tetrachordo;
  const [first] = high.events;
  const [place] = neckPlaces(high, 'tetrachordo', lower.options, lower).of(first);
  assert.equal(courses[place.string - 1].midi + place.fret, first.midi - 12);
  // The chord notes Melody only leaves out: with that TAB off, the neck shows them beside the lowered melody,
  // in its octave. A note of another part keeps its own.
  const thirds = scoreOf(scoreXml({ parts: [{ id: 'P1', name: 'Violin', measures: [
    n('E', 6, 4) + n('C', 6, 4, { chord: true }) + n('F', 6, 4) + n('D', 6, 4, { chord: true }) + n('G', 6, 8) + n('E', 6, 8, { chord: true }),
  ] }] }));
  const melody = { ...DEFAULT_TAB_OPTIONS, melodyOnly: true, octaveShift: 'auto' };
  const viz = neckOf('tetrachordo');
  for (const beat of [0, 1, 2]) {
    const chord = thirds.events.filter((event) => event.beat === beat);
    viz.updateActiveNotes(chord, thirds.leadPartId, [], neckPlaces(thirds, 'tetrachordo', melody));
    const pitches = viz.lit().map((cell) => cell.match(/^(\d):(\d+) lead$/).slice(1).map(Number)).map(([string, fret]) => courses[string - 1].midi + fret);
    assert.deepEqual(pitches.sort((a, b) => b - a), chord.map((event) => event.midi - 12), `beat ${beat}`);
  }
  assert.equal(neckPlaces(thirds, 'tetrachordo', melody).pitch({ midi: 60, partId: 'P2' }), 60);
});

test('grace notes, chords too big for the hand and a grand staff', () => {
  const grace = scoreOf(scoreXml({ parts: [{ id: 'P1', name: 'Bouzouki', measures: [
    n('A', 4, 0, { grace: true }) + n('A', 4, 8) + n('B', 4, 0, { grace: true }) + n('C', 5, 8),
  ] }] }));
  const chord = scoreOf(scoreXml({ parts: [{ id: 'P1', name: 'Bouzouki', measures: [
    ['C', 'E', 'G', 'B'].map((step, i) => n(step, 4, 8, { chord: i > 0 })).join('') + n('D', 5, 8, { chord: true }) + r(8),
  ] }] }));
  const piano = scoreOf(scoreXml({ parts: [{ id: 'P1', name: 'Piano', attributes: '<staves>2</staves><clef number="1"><sign>G</sign></clef><clef number="2"><sign>F</sign></clef>', measures: [
    n('D', 5, 8, { staff: 1 }) + n('A', 4, 8, { staff: 1 }) + '<backup><duration>16</duration></backup>' + n('D', 3, 16, { staff: 2, voice: 5, type: 'whole' }),
  ] }] }));
  assert.equal(piano.leadPartId, 'P1/1');
  for (const instrument of INSTRUMENTS) {
    for (const [name, score] of Object.entries({ grace, chord, piano })) {
      const sheet = sheetOf(score, optionsFor(instrument));
      const seen = assertAsWritten(score, neckPlaces(score, instrument, sheet.options, sheet), sheet, { label: `${instrument} ${name}` });
      if (name === 'chord') assert.ok(seen.left >= 1 && seen.placed >= 2, 'a five-note chord loses notes');
      else assert.equal(seen.left, 0);
    }
  }
  // The left hand is another part: the TAB does not have it, so the neck places it by itself.
  assert.deepEqual(neckPlaces(piano, 'tetrachordo', DEFAULT_TAB_OPTIONS).of(piano.events.find((event) => event.partId === 'P1/2')), []);
});

test('a note of another part has no place in the TAB, also in unison with the lead', () => {
  const score = scoreOf(scoreXml({ parts: [
    { id: 'P1', name: 'Bouzouki', measures: [n('E', 6, 4) + n('G', 6, 4) + n('A', 6, 4) + n('G', 6, 4), n('E', 5, 4) + r(4) + n('G', 6, 8)] },
    { id: 'P2', name: 'Accordion', measures: [r(16), n('E', 5, 8) + n('C', 5, 8)] },
  ] }));
  assert.equal(score.leadPartId, 'P1');
  const [lead, other] = ['P1', 'P2'].map((id) => score.events.find((event) => event.partId === id && event.measure === 1));
  assert.deepEqual([lead.midi, lead.at], [other.midi, other.at]);
  for (const octaveShift of [0, 'auto']) {
    const places = neckPlaces(score, 'tetrachordo', { ...DEFAULT_TAB_OPTIONS, octaveShift });
    assert.equal(places.of(lead).length, 1, 'the lead has its place');
    assert.deepEqual(places.of(other), []);
    assert.equal(places.pitch(other), other.midi);
  }
});

test('a pitch struck in two voices at once: each voice has its own place, or its own gap, in the TAB', () => {
  // 3 courses: the chord F4 A4 C5, held on in its F4, over D4 and then F4 in the second voice. The TAB has the
  // F4 of the second voice only: four notes are too many.
  const chord = ['F', 'A', 'C'].map((step, i) => [step, step === 'C' ? 5 : 4, i > 0]);
  const held = scoreOf(scoreXml({ parts: [{ id: 'P1', name: 'Bouzouki', measures: [
    [{ tie: 'start' }, { tie: 'stop' }].map((tie) => chord.map(([step, octave, more]) => n(step, octave, 8, { chord: more, ...(step === 'F' ? tie : {}) })).join('')).join('') +
      '<backup><duration>16</duration></backup>' + n('D', 4, 8, { voice: 2 }) + n('F', 4, 8, { voice: 2 }),
  ] }] }));
  // Melody only, the second voice written first: both strike A4, and the second one holds it.
  const melody = scoreOf(scoreXml({ parts: [{ id: 'P1', name: 'Bouzouki', measures: [
    n('A', 4, 16, { voice: 2 }) + '<backup><duration>16</duration></backup>' + n('A', 4, 4) + n('D', 5, 4) + n('E', 5, 4) + n('F', 5, 4),
  ] }] }));
  for (const [score, instrument, more] of [[held, 'trichordo', {}], [melody, 'tetrachordo', { melodyOnly: true }], [melody, 'trichordo', { melodyOnly: true }]]) {
    const sheet = sheetOf(score, optionsFor(instrument, more));
    const places = neckPlaces(score, instrument, sheet.options, sheet);
    const written = writtenTab(sheet.xml, sheet.report);
    for (const at of new Set(score.events.map((event) => event.at))) {
      const cells = (list) => [...new Set(list.map(({ string, fret }) => `${string}:${fret}`))].sort().join(' ');
      const struck = score.events.filter((event) => event.at === at);
      assert.equal(cells(struck.flatMap((event) => places.of(event) ?? [])), cells(written.filter((note) => note.at === at)), `${instrument}, onset ${at}`);
    }
  }
  const [second] = melody.events.filter((event) => event.nth === 0);
  const sheet = sheetOf(melody, optionsFor('tetrachordo', { melodyOnly: true }));
  assert.equal(neckPlaces(melody, 'tetrachordo', sheet.options, sheet).of(second), null, 'the held A4 is not lit on beside the melody');
  assert.deepEqual(neckPlaces(melody, 'tetrachordo', { ...sheet.options, instrument: null }).of(second), [], 'with the TAB off it shows, where the neck puts it');
});

test("a file's own TAB: the neck lights the places the file writes, and in a new key the ones worked out again", () => {
  for (const [file, instrument] of [['tetrachordo-tab.musicxml', 'tetrachordo'], ['trichordo-tab.musicxml', 'trichordo']]) {
    for (const semitones of [0, 2, -5]) {
      const score = scoreOf(loadFixture(file), { semitones });
      const sheet = sheetOf(score, optionsFor(instrument));
      assert.equal(sheet.usedExisting, semitones === 0);
      const seen = assertAsWritten(score, neckPlaces(score, instrument, sheet.options, sheet), sheet, { label: `${file} ${semitones}`, shift: 0 });
      assert.ok(seen.placed > 10 && !seen.left, JSON.stringify(seen));
      const off = neckPlaces(score, instrument, DEFAULT_TAB_OPTIONS);
      assert.deepEqual(assertAsWritten(score, off, sheet, { label: `${file} ${semitones}, off`, shift: 0, shown: false }), seen);
    }
  }
  // A TAB staff the file writes an octave below its notation still names the places to play.
  const octave = scoreOf(loadFixture('tetrachordo-tab.musicxml'));
  const sheet = sheetOf(octave, optionsFor('tetrachordo'));
  const lower = { ...sheet, places: sheet.places.map((place) => ({ ...place, midi: place.midi - 12 })) };
  const lead = octave.events.filter((event) => event.partId === octave.leadPartId);
  assert.deepEqual(lead.map((event) => fretPlaces(lower, octave).of(event)), lead.map((event) => fretPlaces(sheet, octave).of(event)));
});

// A note as a file's TAB writes it, and the TAB staff's clef and tuning (from the lowest string up).
const fretted = (step, octave, duration, string, fret, more = {}) =>
  n(step, octave, duration, more).replace('</note>', `<notations><technical><string>${string}</string><fret>${fret}</fret></technical></notations></note>`);
const tabStaff = (tuning, number = '') => `<clef${number && ` number="${number}"`}><sign>TAB</sign></clef><staff-details${number && ` number="${number}"`}><staff-lines>${tuning.length}</staff-lines>${
  tuning.map(([step, octave, alter], i) => `<staff-tuning line="${i + 1}"><tuning-step>${step}</tuning-step>${alter ? `<tuning-alter>${alter}</tuning-alter>` : ''}<tuning-octave>${octave}</tuning-octave></staff-tuning>`).join('')}</staff-details>`;
const FOUR = [['C', 3], ['F', 3], ['A', 3], ['D', 4]];
const withTabPart = (name, tuning, measures, tab, first = []) => scoreOf(scoreXml({ parts: [
  ...first, { id: 'P1', name, measures }, { id: 'P2', name: `${name} TAB`, attributes: tabStaff(tuning), measures: tab },
] }));

test("a file's own TAB in unusual ways: a note doubled on two strings, a TAB an octave off its notation, one of another part", () => {
  const placesOf = (score, instrument = 'tetrachordo') => {
    const sheet = sheetOf(score, optionsFor(instrument));
    assert.equal(sheet.usedExisting, true);
    const places = neckPlaces(score, instrument, sheet.options, sheet);
    return (events) => events.map((event) => places.of(event).map(({ string, fret }) => `${string}:${fret}`).join(' '));
  };
  // D4 on the open first string and on the second: both light.
  const double = withTabPart('Bouzouki', FOUR, [n('D', 4, 8) + n('D', 4, 8, { chord: true }) + n('E', 4, 8)],
    [fretted('D', 4, 8, 1, 0) + fretted('D', 4, 8, 2, 5, { chord: true }) + fretted('E', 4, 8, 1, 2)]);
  assert.deepEqual(placesOf(double)(double.events), ['1:0 2:5', '1:0 2:5', '1:2']);
  // A TAB staff under its notation, an octave below it: D5 with D4, then a grace note D5 before D4, then A4.
  // Another part plays that A4 too: the TAB in the bouzouki's part is not for it.
  const low = (step, octave, duration, string, fret, more) => fretted(step, octave, duration, string, fret, { staff: 2, voice: 5, ...more });
  const withTabStaff = (notes, tab, more = []) => scoreOf(scoreXml({ parts: [
    { id: 'P1', name: 'Bouzouki', attributes: `<staves>2</staves><clef number="1"><sign>G</sign></clef>${tabStaff(FOUR, 2)}`, measures: [`${notes}<backup><duration>16</duration></backup>${tab}`] }, ...more,
  ] }));
  const below = withTabStaff(
    n('D', 5, 4, { staff: 1 }) + n('D', 4, 4, { staff: 1, chord: true }) + n('D', 5, 0, { staff: 1, grace: true }) + n('D', 4, 4, { staff: 1 }) + n('A', 4, 8, { staff: 1 }),
    low('D', 4, 4, 1, 0) + low('D', 3, 4, 4, 2, { chord: true }) + low('D', 4, 0, 1, 0, { grace: true }) + low('D', 3, 4, 4, 2) + low('A', 3, 8, 2, 0));
  const inOrder = (score) => [...score.events].sort((a, b) => a.nth - b.nth);
  assert.deepEqual(placesOf(below)(inOrder(below)), ['1:0', '4:2', '1:0', '4:2', '2:0']);
  // And one an octave above it.
  const above = withTabStaff(n('D', 4, 8, { staff: 1 }) + n('A', 3, 8, { staff: 1 }), low('D', 5, 8, 1, 12) + low('A', 4, 8, 2, 12));
  assert.deepEqual(placesOf(above)(inOrder(above)), ['1:12', '2:12']);
  const together = withTabStaff(n('A', 4, 16, { staff: 1 }), low('A', 4, 16, 2, 12), [{ id: 'P9', name: 'Violin', measures: [n('A', 4, 16)] }]);
  assert.deepEqual(together.events.map((event) => [event.partId, ...placesOf(together)([event])]), [['P1', '2:12'], ['P9', '']]);
  // A grace note A4 before A4, each on a string of its own; then such a pair where the TAB leaves the grace out.
  const graced = withTabStaff(n('A', 4, 0, { staff: 1, grace: true }) + n('A', 4, 8, { staff: 1 }) + n('G', 4, 0, { staff: 1, grace: true }) + n('G', 4, 8, { staff: 1 }),
    low('A', 4, 0, 2, 12, { grace: true }) + low('A', 4, 8, 1, 7) + low('G', 4, 8, 2, 10));
  assert.deepEqual(placesOf(graced)(inOrder(graced)), ['2:12', '1:7', '2:10', '2:10']);
  // The TAB of the bouzouki, which the lead doubles an octave above: the lead's notes are not in it.
  const doubled = withTabPart('Bouzouki', FOUR, [n('D', 4, 8) + n('F', 4, 8)], [fretted('D', 4, 8, 1, 0) + fretted('F', 4, 8, 1, 3)],
    [{ id: 'P0', name: 'Baglamas', measures: [n('D', 5, 8) + n('F', 5, 8)] }]);
  assert.equal(doubled.leadPartId, 'P0');
  const part = (id) => doubled.events.filter((event) => event.partId === id);
  assert.deepEqual(placesOf(doubled)([...part('P0'), ...part('P1')]), ['', '', '1:0', '1:3']);
});

test("a file with several bouzoukis or staves: each part keeps to its own TAB", () => {
  const cells = (score, id) => {
    const sheet = sheetOf(score, optionsFor('tetrachordo'));
    assert.equal(sheet.usedExisting, true);
    const places = neckPlaces(score, 'tetrachordo', sheet.options, sheet);
    return score.events.filter((event) => event.partId === id).sort((a, b) => a.measure - b.measure || a.nth - b.nth)
      .map((event) => places.of(event).map(({ string, fret }) => `${string}:${fret}`).join(' '));
  };
  // Two bouzoukis, each with a TAB part, play A4 together on different strings, the first with a G4 under it;
  // then each plays a note of its own. The second one's TAB comes first in the file: the order decides nothing.
  const first = [n('A', 4, 8) + n('G', 4, 8, { chord: true }) + n('D', 4, 8)];
  const second = [n('A', 4, 8) + n('F', 4, 8)];
  const firstTab = { id: 'T1', name: 'Bouzouki 1 TAB', attributes: tabStaff(FOUR), measures: [fretted('A', 4, 8, 1, 7) + fretted('G', 4, 8, 2, 10, { chord: true }) + fretted('D', 4, 8, 1, 0)] };
  const secondTab = { id: 'T2', name: 'Bouzouki 2 TAB', attributes: tabStaff(FOUR), measures: [fretted('A', 4, 8, 2, 12) + fretted('F', 4, 8, 2, 8)] };
  const duet = scoreOf(scoreXml({ parts: [secondTab, { id: 'P1', name: 'Bouzouki 1', measures: first }, firstTab, { id: 'P2', name: 'Bouzouki 2', measures: second }] }));
  assert.deepEqual([duet.parts.map((part) => part.id), duet.leadPartId], [['P1', 'P2'], 'P1']);
  assert.deepEqual([cells(duet, 'P1'), cells(duet, 'P2')], [['1:7', '2:10', '1:0'], ['2:12', '2:8']]);
  // On the neck: the chord's two places, with nothing of the other bouzouki's over them.
  const viz = neckOf('tetrachordo');
  const sheet = sheetOf(duet, optionsFor('tetrachordo'));
  viz.updateActiveNotes(duet.events.filter((event) => event.at === 0), 'P1', [], neckPlaces(duet, 'tetrachordo', sheet.options, sheet));
  assert.deepEqual(viz.lit(), ['1:7 lead', '2:10 lead']);
  // The first has its TAB beside its notation, an octave below it, with only the first of the two notes that
  // both play: that TAB comes first for it, though the other has more of its notes, and then the other one.
  const beside = scoreOf(scoreXml({ parts: [
    { id: 'P1', name: 'Bouzouki 1', attributes: `<staves>2</staves><clef number="1"><sign>G</sign></clef>${tabStaff(FOUR, 2)}`, measures: [
      n('A', 4, 8, { staff: 1 }) + n('G', 4, 8, { staff: 1 }) + '<backup><duration>16</duration></backup>' + fretted('A', 3, 8, 2, 0, { staff: 2, voice: 5 })] },
    { id: 'P2', name: 'Bouzouki 2', measures: [n('A', 4, 8) + n('G', 4, 8)] },
    { ...secondTab, measures: [fretted('A', 4, 8, 2, 12) + fretted('G', 4, 8, 2, 10)] },
  ] }));
  assert.deepEqual([cells(beside, 'P1'), cells(beside, 'P2')], [['2:0', '2:10'], ['2:12', '2:10']]);
  // A treble and a bass staff with a TAB staff under them, an octave below the treble it repeats.
  const grand = scoreOf(scoreXml({ parts: [{ id: 'P1', name: 'Bouzouki', attributes: `<staves>3</staves><clef number="1"><sign>G</sign></clef><clef number="2"><sign>F</sign></clef>${tabStaff(FOUR, 3)}`, measures: [
    n('D', 5, 8, { staff: 1 }) + n('A', 4, 8, { staff: 1 }) + '<backup><duration>16</duration></backup>' + n('B', 2, 16, { staff: 2, voice: 5 }) +
    '<backup><duration>16</duration></backup>' + fretted('D', 4, 8, 2, 5, { staff: 3, voice: 9 }) + fretted('A', 3, 8, 3, 4, { staff: 3, voice: 9 })] }] }));
  assert.deepEqual([grand.parts.map((part) => part.id), grand.leadPartId], [['P1/1', 'P1/2'], 'P1/1']);
  assert.deepEqual([cells(grand, 'P1/1'), cells(grand, 'P1/2')], [['2:5', '3:4'], ['']]);
  // The same with the TAB at the pitch of the treble, which the left hand doubles an octave below: not its TAB.
  const hands = scoreOf(scoreXml({ parts: [{ id: 'P1', name: 'Bouzouki', attributes: `<staves>3</staves><clef number="1"><sign>G</sign></clef><clef number="2"><sign>F</sign></clef>${tabStaff(FOUR, 3)}`, measures: [
    n('D', 4, 8, { staff: 1 }) + n('A', 4, 8, { staff: 1 }) + '<backup><duration>16</duration></backup>' + n('D', 3, 16, { staff: 2, voice: 5 }) +
    '<backup><duration>16</duration></backup>' + fretted('D', 4, 8, 2, 5, { staff: 3, voice: 9 }) + fretted('A', 4, 8, 2, 12, { staff: 3, voice: 9 })] }] }));
  assert.deepEqual([cells(hands, 'P1/1'), cells(hands, 'P1/2')], [['2:5', '2:12'], ['']]);
});

test("a file's TAB for another tuning, or with a capo, never lights a wrong note", () => {
  // String and fret as written there: C G C (a tone below D A D), and D A D with the capo on 2.
  const retuned = withTabPart('Bouzouki', [['C', 3], ['G', 3], ['C', 4]], [n('D', 4, 8) + n('G', 4, 8)], [fretted('D', 4, 8, 1, 2) + fretted('G', 4, 8, 1, 7)]);
  const capo = withTabPart('Bouzouki', [['D', 3], ['A', 3], ['D', 4]], [n('E', 4, 8) + n('A', 4, 8)], [fretted('E', 4, 8, 1, 0) + fretted('A', 4, 8, 1, 5)]);
  for (const score of [retuned, capo]) {
    const sheet = sheetOf(score, optionsFor('trichordo'));
    assert.equal(sheet.usedExisting, true);
    const places = neckPlaces(score, 'trichordo', sheet.options, sheet);
    for (const event of score.events) assert.deepEqual([places.of(event), places.pitch(event)], [[], event.midi]);
  }
});

test('views that are no bouzouki, events without a written place and a TAB that cannot be worked out leave the neck to itself', () => {
  const score = scoreOf(loadDemoXml());
  for (const view of ['off', 'guitar', 'piano', 'constructor']) assert.equal(neckPlaces(score, view, DEFAULT_TAB_OPTIONS), null);
  assert.equal(neckPlaces(null, 'tetrachordo', DEFAULT_TAB_OPTIONS), null);
  assert.equal(neckPlaces({ xml: '<score-timewise/>', parts: [], leadPartId: 'P1' }, 'tetrachordo', DEFAULT_TAB_OPTIONS), null);
  assert.equal(neckPlaces({ get xml() { throw new Error('unreadable'); }, parts: [], leadPartId: 'P1' }, 'tetrachordo', DEFAULT_TAB_OPTIONS), null);
  const places = neckPlaces(score, 'tetrachordo', DEFAULT_TAB_OPTIONS);
  assert.deepEqual(places.of({ midi: 62, beat: 0, partId: score.leadPartId }), []);
  assert.equal(neckPlaces(score, 'tetrachordo', DEFAULT_TAB_OPTIONS), places, 'worked out once for a score and its options');
});

// ---------- what the neck lights ----------

// A neck without a document: its cells record their classes.
function neckOf(mode, frets = 24) {
  const viz = new InstrumentVisualizer({ replaceChildren() {}, append() {} });
  viz.mode = mode;
  viz.bouzoukiFrets = frets;
  INSTRUMENT_VIEWS[mode].strings.forEach((string, s) => {
    for (let f = 0; f <= frets; f++) {
      const classes = new Set();
      const cell = {
        name: `${s + 1}:${f}`, classes, tabIndex: -1, setAttribute() {}, removeAttribute() {},
        classList: { add: (...names) => names.forEach((name) => classes.add(name)), remove: (...names) => names.forEach((name) => classes.delete(name)) },
      };
      viz.cellMap.set(`${s}:${f}`, { cell, midi: string.midi + f });
    }
  });
  viz.lit = () => [...viz.activeRoles].map(([cell, role]) => `${cell.name} ${role.replace('role-', '')}`).sort();
  return viz;
}
const placesBy = (table) => ({ of: (event) => (event.id in table ? table[event.id] && [table[event.id]].flat() : []), pitch: (event) => event.midi });
const lead = (id, midi, beat = 0) => ({ id, midi, beat, partId: 'lead' });

test('the neck lights the TAB places, moves with a repeated pitch, and leaves out what the TAB leaves out', () => {
  const viz = neckOf('tetrachordo');
  const places = placesBy({ a: { string: 2, fret: 14 }, b: { string: 1, fret: 9 }, c: null });
  viz.updateActiveNotes([lead('a', 71)], 'lead', [], places);
  assert.deepEqual(viz.lit(), ['2:14 lead']);
  viz.updateActiveNotes([lead('b', 71, 1)], 'lead', [], places);
  assert.deepEqual(viz.lit(), ['1:9 lead'], 'the same pitch at its new place');
  viz.updateActiveNotes([lead('b', 71, 1), lead('c', 67, 1)], 'lead', [], places);
  assert.deepEqual(viz.lit(), ['1:9 lead'], 'a note left out of the TAB is not lit');
  // The lead's only note is left out: as in the TAB it rests, so the voice shows, as in any rest.
  viz.updateActiveNotes([lead('c', 67, 2), { id: 'v', midi: 62, beat: 2, partId: 'voice' }], 'lead', ['voice'], places);
  assert.equal(viz.lit().length, 1);
  assert.match(viz.lit()[0], /vocal$/);
  viz.updateActiveNotes([lead('c', 67, 2)], 'lead', [], places);
  assert.deepEqual(viz.lit(), []);
  // The same note before and after a rest lights again.
  const around = [[lead('b', 71, 3)], [], [lead('b', 71, 5)]].map((notes) => { viz.updateActiveNotes(notes, 'lead', [], places); return viz.lit(); });
  assert.deepEqual(around, [['1:9 lead'], [], ['1:9 lead']]);
  // A file's TAB may double a note on two strings.
  viz.updateActiveNotes([lead('d', 62, 3)], 'lead', [], placesBy({ d: [{ string: 1, fret: 0 }, { string: 2, fret: 5 }] }));
  assert.deepEqual(viz.lit(), ['1:0 lead', '2:5 lead']);
});

test('a note without a place goes beside the TAB places; a string sounds the last note played on it', () => {
  const viz = neckOf('tetrachordo');
  // B2 is below the neck (an x in the TAB): it shows an octave up, on a string of its own, near the hand.
  viz.updateActiveNotes([lead('a', 69), lead('x', 47)], 'lead', [], placesBy({ a: { string: 1, fret: 7 } }));
  assert.deepEqual(viz.lit(), ['1:7 lead', '3:6 lead']);
  // A held D4 on string 2, then E4 played on the same string.
  viz.updateActiveNotes([lead('held', 62, 0), lead('new', 64, 1)], 'lead', [], placesBy({ held: { string: 2, fret: 5 }, new: { string: 2, fret: 7 } }));
  assert.deepEqual(viz.lit(), ['2:7 lead']);
  // A fret the neck does not have (a file's own TAB): the note is placed as before.
  viz.updateActiveNotes([lead('far', 74, 2)], 'lead', [], placesBy({ far: { string: 2, fret: 29 } }));
  assert.equal(viz.lit().length, 1);
});

test('without a TAB the neck places the notes by itself, near where the hand is: the cells it lit before it followed the TAB', () => {
  const played = {
    guitar: [[64, '1:0'], [67, '1:3'], [60, '2:1'], [59, '2:0'], [[69, 64, 60], '1:5 2:5 3:5'], [[76, 72], '1:12 2:13'], [[52, 59, 64], '1:0 2:0 6:12']],
    tetrachordo: [[62, '1:0'], [74, '1:12'], [[69, 64, 60], '2:12 3:11 4:12'], [71, '1:9'], [47, '4:11'], [89, '1:15'], [[67, 62], '1:0 3:14']],
    trichordo: [[62, '1:0'], [74, '1:12'], [[69, 64, 60], '2:12 3:14'], [71, '2:14'], [47, '3:9'], [89, '1:15'], [[67, 62], '1:0 3:17']],
  };
  for (const [mode, steps] of Object.entries(played)) {
    const viz = neckOf(mode);
    steps.forEach(([notes, cells], beat) => {
      viz.updateActiveNotes([notes].flat().map((midi) => lead(`${beat} ${midi}`, midi, beat)), 'lead', []);
      assert.deepEqual(viz.lit().map((cell) => cell.replace(' lead', '')).join(' '), cells, `${mode}, step ${beat}`);
    });
  }
  // The frets are the TAB's on the bouzoukis only.
  const long = neckOf('guitar', 26);
  assert.deepEqual(['guitar', 'tetrachordo', 'trichordo'].map((mode) => long.fretCount(INSTRUMENT_VIEWS[mode])), [22, 26, 26]);
  const viz = neckOf('tetrachordo', 26);
  viz.updateActiveNotes([lead('top', 88)], 'lead', []);
  assert.deepEqual(viz.lit(), ['1:26 lead'], 'with 26 frets the neck uses them');
});

test('assignFretPositions keeps settled positions and puts the other notes on free strings near them', () => {
  const { strings } = INSTRUMENT_VIEWS.tetrachordo;
  const placed = [{ stringIndex: 0, fret: 12, midi: 74, note: 'D' }];
  const { positions, nextAnchor } = assignFretPositions([74, 69], strings, 24, 2, placed);
  assert.deepEqual(positions.map((p) => [p.stringIndex, p.fret]), [[0, 12], [1, 12]], 'a pitch already placed is not lit twice');
  assert.equal(nextAnchor, 12);
  // The other note takes a string the TAB does not use, near the TAB's place (not the hand's last one).
  const low = [{ stringIndex: 0, fret: 7, midi: 69, note: 'A' }];
  const at = (midi) => assignFretPositions([midi], strings, 24, 2, low);
  assert.deepEqual(at(67).positions.map((p) => [p.stringIndex, p.fret]), [[0, 7], [1, 10]]);
  assert.deepEqual(at(59).positions.map((p) => [p.stringIndex, p.fret]), [[0, 7], [2, 6]]);
  assert.equal(at(59).nextAnchor, 6.5);
  assert.deepEqual(assignFretPositions([], strings, 24, 2, placed).positions, placed);
  assert.deepEqual(assignFretPositions([], strings, 24, 2), { positions: [], nextAnchor: 2 });
});
