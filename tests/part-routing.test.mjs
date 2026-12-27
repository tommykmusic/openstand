import test from 'node:test';
import assert from 'node:assert/strict';
import { Transport } from '../src/transport.js';
import {
  classifyScoreParts,
  splitMultiStaffParts,
  stockInstrument,
  preferredPartSounds,
  leadSoundPick,
} from '../src/score/import.js';

const note = (staff, midi, offset = 0) => ({ offset, duration: 1, midi, staff, partId: 'P2' });

function grandStaffScore() {
  return [
    { id: 'P1', name: 'Voice', clef: 'G', instrument: 'vocal', staves: 1, staffClefs: { 1: 'G' },
      measures: [{ notes: [{ offset: 0, duration: 1, midi: 67, staff: 1, partId: 'P1' }] }] },
    { id: 'P2', name: 'Piano', clef: 'G', instrument: 'piano', staves: 2, staffClefs: { 1: 'G', 2: 'F' },
      measures: [{ notes: [note(1, 72), note(2, 48), note(1, 74, 1)] }] },
  ];
}

// A part as readPart builds it: its sound comes from stockInstrument, its notes from `measures`.
function part(id, name, clef = 'G', measures = undefined, program = undefined, instrumentName = '') {
  return { id, name, clef, instrument: stockInstrument(name, program, 1, instrumentName), staves: 1,
    staffClefs: { 1: clef }, measures, program, instrumentName };
}
// One note per beat.
const melody = (id, pitches) => [{ notes: pitches.map((midi, i) => ({ offset: i, duration: 1, midi, staff: 1, partId: id })) }];
// `count` notes of a stepwise tune from `from`.
const tune = (count, from = 64) => Array.from({ length: count }, (_, i) => from + (i % 8));
// One chord per beat.
const chords = (id, stack) => [{ notes: stack.flatMap((chord, i) =>
  chord.map((midi) => ({ offset: i, duration: 1, midi, staff: 1, partId: id }))) }];
// A staff that only holds rests (readPart keeps no note for a rest).
const restsOnly = () => [{ notes: [] }, { notes: [] }];
const labels = (result) => result.parts.map((p) => p.displayName);

test('splits a single-part piano grand staff into one routable part per staff', () => {
  const parts = splitMultiStaffParts(grandStaffScore());
  assert.deepEqual(parts.map((p) => p.id), ['P1', 'P2/1', 'P2/2']);
  assert.deepEqual(parts.map((p) => p.clef), ['G', 'G', 'F']);
  assert.deepEqual(parts[1].measures[0].notes.map((n) => n.midi), [72, 74]);
  assert.deepEqual(parts[2].measures[0].notes.map((n) => n.midi), [48]);
  assert.ok(parts[1].measures[0].notes.every((n) => n.partId === 'P2/1'));
  assert.ok(parts[2].measures[0].notes.every((n) => n.partId === 'P2/2'));
});

test('routes the Lead sound to the treble staff of a split grand staff under a vocal line', () => {
  const result = classifyScoreParts(splitMultiStaffParts(grandStaffScore()));
  assert.equal(result.leadPartId, 'P2/1');
  assert.deepEqual(result.vocalPartIds, ['P1']);
  assert.equal(result.parts[1].displayName, 'Piano · Treble (Lead)');
  assert.equal(result.parts[2].displayName, 'Piano · Bass clef');
  assert.equal(result.parts[2].role, 'bass');
});

test('keeps a two-staff part whole when only one staff carries notes', () => {
  const [, piano] = grandStaffScore();
  piano.measures[0].notes = [note(1, 72)];
  const parts = splitMultiStaffParts([piano]);
  assert.deepEqual(parts.map((p) => p.id), ['P2']);
  assert.equal(parts[0], piano);
});

test('never splits drum kits', () => {
  const kit = { id: 'P9', name: 'Drums', clef: 'percussion', instrument: 'drums', staves: 2, staffClefs: {},
    measures: [{ notes: [note(1, 36), note(2, 42)] }] };
  assert.deepEqual(splitMultiStaffParts([kit]).map((p) => p.id), ['P9']);
});

test('matches duplicate part names regardless of case and capitalises the label', () => {
  const result = classifyScoreParts([
    { id: 'P1', name: 'Soprano', clef: 'G', instrument: 'piano' },
    { id: 'P2', name: 'piano', clef: 'G', instrument: 'piano' },
    { id: 'P3', name: 'PIANO', clef: 'F', instrument: 'piano' },
  ]);
  assert.equal(result.leadPartId, 'P2');
  assert.equal(result.parts[1].displayName, 'Piano · Treble (Lead)');
  assert.equal(result.parts[2].displayName, 'Piano · Bass clef');
  assert.equal(result.parts[0].displayName, 'Soprano (Vocal)');
});

// stockInstrument: the sound a part starts with.

test('wind and brass parts are instruments, not voices, whatever range word they carry', () => {
  for (const name of ['Alto Saxophone', 'Tenor Sax', 'Baritone Sax', 'Σαξόφωνο', 'Bass Clarinet',
    'Soprano Recorder', 'Flute', 'Alto Flute', 'Κλαρίνο', 'Trumpet in B♭', 'Horn in F', 'Trombone', 'Oboe']) {
    assert.equal(stockInstrument(name), 'accordion', name);
  }
});

test('voice-range words name other instruments when an instrument is named too', () => {
  assert.equal(stockInstrument('Tenor Guitar'), 'guitar');
  assert.equal(stockInstrument('Baritone Ukulele'), 'guitar');
  assert.equal(stockInstrument('Bass Guitar'), 'bass');
  assert.equal(stockInstrument('Double Bass'), 'bass');
  assert.equal(stockInstrument('Alto (Viola)'), 'violin');
  assert.equal(stockInstrument('Kithara'), 'guitar');
  assert.equal(stockInstrument('Drum Kit'), 'drums');
});

test('voices, plain Bass and the bouzouki family are named as before', () => {
  for (const name of ['Soprano', 'Alto', 'Mezzo-soprano', 'Tenor', 'Baritone', 'Contralto', 'Voice', 'Vocals', 'Φωνή', 'Τραγούδι']) {
    assert.equal(stockInstrument(name), 'vocal', name);
  }
  assert.equal(stockInstrument('Bass'), 'bass');
  assert.equal(stockInstrument('Μπάσο'), 'bass');
  assert.equal(stockInstrument('Bouzouki'), 'bouzouki');
  assert.equal(stockInstrument('Μπαγλαμάς'), 'bouzouki');
  assert.equal(stockInstrument('Accordion'), 'accordion');
});

test('the part name decides before a generic instrument name, which decides before the MIDI program', () => {
  // Converted files often call every instrument "Piano" or "Acoustic Guitar" whatever the part is.
  assert.equal(stockInstrument('Soprano', 1, 1, 'Piano'), 'vocal');
  assert.equal(stockInstrument('Flute', 25, 1, 'Acoustic Guitar'), 'accordion');
  assert.equal(stockInstrument('Staff 1', 1, 1, 'Violin'), 'violin');
  assert.equal(stockInstrument('Part 1', 66, 1, ''), 'accordion');
  assert.equal(stockInstrument('Part 1', 41), 'violin');
  assert.equal(stockInstrument('Part 1', 26), 'guitar');
  assert.equal(stockInstrument('Part 1', 34), 'bass');
  assert.equal(stockInstrument('Part 1', 54), 'vocal');
  assert.equal(stockInstrument('Part 1', 1), 'piano');
  assert.equal(stockInstrument('Piano', 1, 10), 'drums');
});

test('a bare voice-range name defers to an instrument name or a wind MIDI program that says otherwise', () => {
  // Wind sections are often named "Alto 1", "Tenor", "Baritone": the instrument says what plays.
  assert.equal(stockInstrument('Alto 1', 66, 1, 'Alto Saxophone'), 'accordion');
  assert.equal(stockInstrument('Tenor', 67, 1, 'Tenor Saxophone'), 'accordion');
  assert.equal(stockInstrument('Baritone', 58, 1, 'Baritone Horn'), 'accordion');
  assert.equal(stockInstrument('Soprano', 65, 1, 'Soprano Saxophone'), 'accordion');
  assert.equal(stockInstrument('Tenor 2', 66), 'accordion');
  assert.equal(stockInstrument('Alto', 42, 1, 'Viola'), 'violin');
  // A generic piano instrument (what converters give every part), a voice program or no instrument at
  // all keeps the singer, and so does a name that says voice, vocal, choir or singer.
  assert.equal(stockInstrument('Soprano', 1, 1, 'Piano'), 'vocal');
  assert.equal(stockInstrument('Alto', 53, 1, 'Alto'), 'vocal');
  assert.equal(stockInstrument('Tenor', 0, 1, ''), 'vocal');
  assert.equal(stockInstrument('Mezzo-soprano', 1, 1, 'Keyboard'), 'vocal');
  assert.equal(stockInstrument('Alto Voice', 66, 1, 'Alto Saxophone'), 'vocal');
});

test('a part with no telling name starts with the sound of its General MIDI program family', () => {
  // MusicXML midi-program numbers run 1-128; each pair is a family's first or last program.
  const expected = [
    [1, 'piano'], [20, 'piano'], [21, 'accordion'], [24, 'accordion'], [25, 'guitar'], [32, 'guitar'],
    [33, 'bass'], [40, 'bass'], [41, 'violin'], [43, 'violin'], [44, 'bass'], [45, 'violin'], [52, 'violin'],
    [53, 'vocal'], [55, 'vocal'], [56, 'piano'], [57, 'accordion'], [80, 'accordion'], [81, 'piano'], [128, 'piano'],
  ];
  for (const [program, sound] of expected) assert.equal(stockInstrument('Part 1', program), sound, `program ${program}`);
});

// classifyScoreParts: vocal staves.

test('an alto saxophone over a piano is not a vocal staff', () => {
  const result = classifyScoreParts([part('P1', 'Alto Saxophone'), part('P2', 'Piano'), part('P3', 'Piano', 'F')]);
  assert.deepEqual(result.vocalPartIds, []);
  assert.equal(result.parts[0].instrument, 'accordion');
  assert.equal(result.leadPartId, 'P1');
  assert.deepEqual(labels(result), ['Alto Saxophone (Lead)', 'Piano · Treble clef', 'Piano · Bass clef']);
  assert.deepEqual(classifyScoreParts([part('P1', 'Tenor Sax'), part('P2', 'Piano')]).vocalPartIds, []);
});

test('a sax section named only with range words is not taken for singers', () => {
  const result = classifyScoreParts([
    part('P1', 'Alto 1', 'G', melody('P1', [76, 77, 79, 81]), 66, 'Alto Saxophone'),
    part('P2', 'Tenor 1', 'G', melody('P2', [72, 74, 76, 77]), 67, 'Tenor Saxophone'),
    part('P3', 'Bass', 'F', melody('P3', [40, 43, 40, 43]), 33, 'Acoustic Bass'),
    part('P4', 'Piano', 'F', melody('P4', [48, 55, 48, 55])),
  ]);
  assert.deepEqual(result.vocalPartIds, []);
  assert.deepEqual(result.parts.map((p) => p.instrument), ['accordion', 'accordion', 'bass', 'piano']);
  assert.equal(result.leadPartId, 'P1');
  assert.deepEqual(labels(result), ['Alto 1 (Lead)', 'Tenor 1', 'Bass', 'Piano']);
  // A name with a singer word stays a voice whatever its instrument or program says.
  const greek = classifyScoreParts([part('P1', 'Φωνές', 'G', undefined, 25), part('P2', 'Κιθάρα', 'G', undefined, 25)]);
  assert.deepEqual(greek.vocalPartIds, ['P1']);
  // The same names on a converted file's generic piano instrument are a choir, Bass included.
  const choir = classifyScoreParts([
    { id: 'P1', name: 'Alto 1', clef: 'G', instrument: 'piano' },
    { id: 'P2', name: 'Tenor 1', clef: 'G', instrument: 'piano' },
    { id: 'P3', name: 'Bass', clef: 'F', instrument: 'bass' },
    part('P4', 'Piano', 'G'),
  ]);
  assert.deepEqual(choir.vocalPartIds, ['P1', 'P2', 'P3']);
});

test('a part called Bass is an instrument, even beside a choir, when its instrument name names a bass', () => {
  const band = classifyScoreParts([
    part('P1', 'Soprano', 'G', undefined, 1, 'Piano'),
    part('P2', 'Alto', 'G', undefined, 1, 'Piano'),
    part('P3', 'Bass', 'F', undefined, 33, 'Acoustic Bass'),
  ]);
  assert.deepEqual(band.vocalPartIds, ['P1', 'P2']);
  assert.equal(band.parts[2].instrument, 'bass');
  assert.equal(band.parts[2].role, 'bass');
  for (const name of ['Electric Bass', 'Bass Guitar', 'Contrabass', 'Double Bass', 'Fretless Bass']) {
    const parts = [part('P1', 'Soprano'), part('P2', 'Tenor'), part('P3', 'Bass', 'F', undefined, 0, name)];
    assert.deepEqual(classifyScoreParts(parts).vocalPartIds, ['P1', 'P2'], name);
  }
  // The bundled choirs' converter gives the sung Bass the instrument name "bass" and program 33 (as it
  // does any part called Bass), so neither of those alone makes it an instrument.
  const satb = classifyScoreParts([
    ...['Soprano', 'Alto', 'Tenor'].map((name, i) => part('P' + (i + 1), name, 'G', undefined, 1, 'piano')),
    part('P4', 'Bass', 'F', undefined, 33, 'bass'),
    part('P5', 'Piano', 'F', undefined, 1, 'piano'),
  ]);
  assert.deepEqual(satb.vocalPartIds, ['P1', 'P2', 'P3', 'P4']);
  assert.equal(satb.parts[3].instrument, 'vocal');
});

test('a part called Bass is a singer in a choir and an instrument otherwise', () => {
  const satb = classifyScoreParts(['Soprano', 'Alto', 'Tenor', 'Bass'].map((name, i) => part('P' + (i + 1), name, i > 1 ? 'F' : 'G')));
  assert.deepEqual(satb.vocalPartIds, ['P1', 'P2', 'P3', 'P4']);
  assert.equal(satb.parts[3].instrument, 'vocal');
  assert.deepEqual(labels(satb), ['Soprano (Vocal · Lead)', 'Alto (Vocal)', 'Tenor (Vocal)', 'Bass (Vocal)']);

  const duet = classifyScoreParts([part('P1', 'Soprano'), part('P2', 'Bass', 'F')]);
  assert.deepEqual(duet.vocalPartIds, ['P1']);
  assert.equal(duet.parts[1].instrument, 'bass');
  assert.equal(duet.parts[1].role, 'bass');

  const band = classifyScoreParts([part('P1', 'Voice'), part('P2', 'Guitar'), part('P3', 'Bass', 'F')]);
  assert.deepEqual(band.vocalPartIds, ['P1']);
  assert.equal(band.parts[2].instrument, 'bass');
});

test('a part with a voice MIDI program is a vocal staff even under a generic name', () => {
  // General MIDI 53-55: Choir Aahs, Voice Oohs, Synth Voice.
  const result = classifyScoreParts([part('P1', 'Staff 1', 'G', melody('P1', [67, 69]), 53), part('P2', 'Staff 2', 'G', melody('P2', [72, 76]))]);
  assert.deepEqual(result.vocalPartIds, ['P1']);
  assert.equal(result.parts[0].instrument, 'vocal');
  assert.equal(result.leadPartId, 'P2');
  assert.deepEqual(labels(result), ['Staff 1 (Vocal)', 'Staff 2 (Lead)']);
});

test('a single-part score has no vocal staff and no Lead tag', () => {
  const solo = classifyScoreParts([part('P1', 'Soprano', 'G', melody('P1', [67, 69]))]);
  assert.deepEqual(solo.vocalPartIds, []);
  assert.equal(solo.leadPartId, 'P1');
  assert.deepEqual(labels(solo), ['Soprano']);
});

// classifyScoreParts: the Lead.

test('the Lead skips a treble staff that holds only rests and falls back to the sung line', () => {
  const result = classifyScoreParts([
    part('P1', 'Voice', 'G', melody('P1', [67, 69, 71])),
    part('P2', 'Piano', 'G', restsOnly()),
    part('P3', 'Piano', 'F', melody('P3', [43, 50])),
  ]);
  assert.equal(result.leadPartId, 'P1');
  assert.deepEqual(result.vocalPartIds, ['P1']);
  assert.deepEqual(labels(result), ['Voice (Lead)', 'Piano · Treble clef', 'Piano · Bass clef']);
});

test('the Lead skips a silent instrument staff for the next one with notes', () => {
  const result = classifyScoreParts([
    part('P1', 'Violin', 'G', restsOnly()),
    part('P2', 'Accordion', 'G', melody('P2', [72, 74])),
    part('P3', 'Piano', 'F', melody('P3', [48])),
  ]);
  assert.equal(result.leadPartId, 'P2');
  assert.equal(result.parts[1].displayName, 'Accordion (Lead)');
});

test('a treble staff with only a note or two beside a sung line leaves the Lead to the voice', () => {
  // As some songs are written: one piano note in the treble staff against 123 sung ones.
  const result = classifyScoreParts([
    part('P1', 'Soprano', 'G', melody('P1', tune(123))),
    part('P2', 'Piano', 'G', melody('P2', [76])),
    part('P3', 'Piano', 'F', melody('P3', tune(123, 40))),
  ]);
  assert.equal(result.leadPartId, 'P1');
  assert.deepEqual(labels(result), ['Soprano (Vocal · Lead)', 'Piano · Treble clef', 'Piano · Bass clef']);
  // Fifteen notes against 336 sung ones are still a fill, not the tune.
  const fill = classifyScoreParts([part('P1', 'Voice', 'G', melody('P1', tune(336))), part('P2', 'Violin', 'G', melody('P2', tune(15, 72)))]);
  assert.equal(fill.leadPartId, 'P1');
});

test('an instrument intro, or a real share of a short tune, keeps the Lead', () => {
  // Thirty notes of intro in a long song.
  const intro = classifyScoreParts([
    part('P1', 'Soprano', 'G', melody('P1', tune(300))),
    part('P2', 'Piano', 'G', melody('P2', tune(30, 76))),
    part('P3', 'Piano', 'F', melody('P3', tune(300, 40))),
  ]);
  assert.equal(intro.leadPartId, 'P2');
  assert.equal(intro.parts[1].displayName, 'Piano · Treble (Lead)');
  // Sixteen notes are an intro whatever the song's length.
  assert.equal(classifyScoreParts([part('P1', 'Voice', 'G', melody('P1', tune(600))), part('P2', 'Piano', 'G', melody('P2', tune(16, 76)))]).leadPartId, 'P2');
  // Twelve notes against 40 sung ones in a short song.
  const short = classifyScoreParts([part('P1', 'Soprano', 'G', melody('P1', tune(40))), part('P2', 'Piano', 'G', melody('P2', tune(12, 76)))]);
  assert.equal(short.leadPartId, 'P2');
});

test('a near-silent instrument staff gives the Lead to the next one with the tune', () => {
  const result = classifyScoreParts([
    part('P1', 'Voice', 'G', melody('P1', tune(200))),
    part('P2', 'Violin', 'G', melody('P2', [72, 74, 76])),
    part('P3', 'Accordion', 'G', melody('P3', tune(80, 69))),
    part('P4', 'Piano', 'F', melody('P4', tune(200, 40))),
  ]);
  assert.equal(result.leadPartId, 'P3');
  assert.equal(result.parts[2].displayName, 'Accordion (Lead)');
});

test('without a sung line, any staff with notes can be the Lead', () => {
  const result = classifyScoreParts([part('P1', 'Piano', 'G', melody('P1', [76, 77])), part('P2', 'Piano', 'F', melody('P2', tune(200, 40)))]);
  assert.equal(result.leadPartId, 'P1');
  assert.deepEqual(result.vocalPartIds, []);
});

test('a voice over a bass-clef piano is the Lead, and the label says both', () => {
  const result = classifyScoreParts([part('P1', 'Soprano', 'G', melody('P1', [67, 69])), part('P2', 'Piano', 'F', melody('P2', [48]))]);
  assert.equal(result.leadPartId, 'P1');
  assert.deepEqual(result.vocalPartIds, ['P1']);
  assert.deepEqual(labels(result), ['Soprano (Vocal · Lead)', 'Piano']);
});

test('a chordal or low guitar under a sung line is accompaniment, so the Lead is the voice', () => {
  const strummed = classifyScoreParts([
    part('P1', 'Soprano', 'G', melody('P1', [69, 71, 72, 74])),
    part('P2', 'Acoustic Guitar', 'G', chords('P2', [[52, 55, 59], [50, 54, 57], [52, 55, 59], [48, 52, 55]])),
  ]);
  assert.equal(strummed.leadPartId, 'P1');
  assert.deepEqual(labels(strummed), ['Soprano (Vocal · Lead)', 'Acoustic Guitar']);

  const bassLine = classifyScoreParts([
    part('P1', 'Voice', 'G', melody('P1', [69, 71, 72, 74])),
    part('P2', 'Guitar', 'G', melody('P2', [52, 55, 57, 59])),
  ]);
  assert.equal(bassLine.leadPartId, 'P1');
});

test('a single-line guitar melody keeps the Lead over the voice', () => {
  const result = classifyScoreParts([
    part('P1', 'Voice', 'G', melody('P1', [64, 65, 67])),
    part('P2', 'Guitar', 'G', melody('P2', [67, 69, 71])),
  ]);
  assert.equal(result.leadPartId, 'P2');
  assert.equal(result.parts[1].displayName, 'Guitar (Lead)');
});

test('a flute melody under a voice stays the Lead', () => {
  const result = classifyScoreParts([part('P1', 'Voice'), part('P2', 'Flute'), part('P3', 'Piano', 'F')]);
  assert.equal(result.leadPartId, 'P2');
  assert.equal(result.parts[1].instrument, 'accordion');
  assert.deepEqual(labels(result), ['Voice', 'Flute (Lead)', 'Piano']);
});

test('drums never take the Lead while a pitched part has notes', () => {
  const kitFirst = classifyScoreParts([
    part('P1', 'Drum Set', 'percussion', melody('P1', [36, 38])),
    part('P2', 'Piano', 'F', melody('P2', [48, 50])),
  ]);
  assert.equal(kitFirst.parts[0].role, 'drums');
  assert.equal(kitFirst.leadPartId, 'P2');
  assert.deepEqual(labels(kitFirst), ['Drum Set', 'Piano (Lead)']);
});

test('when no part has notes the first pitched part is still the Lead', () => {
  const empty = classifyScoreParts([
    part('P1', 'Drums', 'percussion', restsOnly()),
    part('P2', 'Voice', 'G', restsOnly()),
    part('P3', 'Piano', 'G', restsOnly()),
  ]);
  assert.equal(empty.leadPartId, 'P2');
  assert.deepEqual(empty.vocalPartIds, ['P2']);
});

test('a part named bouzouki, lead or solo is the Lead wherever it sits', () => {
  const named = classifyScoreParts([part('P1', 'Voice'), part('P2', 'Piano'), part('P3', 'Bouzouki')]);
  assert.equal(named.leadPartId, 'P3');
  assert.equal(named.parts[2].displayName, 'Bouzouki (Lead)');
  const lead = classifyScoreParts([part('P1', 'Piano'), part('P2', 'Lead Guitar')]);
  assert.equal(lead.leadPartId, 'P2');
  assert.equal(lead.parts[1].displayName, 'Lead Guitar');
  // A sung solo is not taken for a lead instrument.
  const sung = classifyScoreParts([part('P1', 'Soprano Solo'), part('P2', 'Violin')]);
  assert.equal(sung.leadPartId, 'P2');
});

// classifyScoreParts: labels.

test('parts that share a name and a clef are numbered', () => {
  const choir = classifyScoreParts([part('P1', 'Soprano'), part('P2', 'Soprano'), part('P3', 'Piano')]);
  assert.deepEqual(labels(choir), ['Soprano 1 (Vocal)', 'Soprano 2 (Vocal)', 'Piano (Lead)']);
  const pianos = classifyScoreParts([part('P1', 'Piano'), part('P2', 'Piano'), part('P3', 'Piano', 'F'), part('P4', 'Piano', 'F')]);
  assert.deepEqual(labels(pianos), ['Piano 1 · Treble (Lead)', 'Piano 2 · Treble clef', 'Piano 3 · Bass clef', 'Piano 4 · Bass clef']);
  const trebles = classifyScoreParts([part('P1', 'Soprano', 'G'), part('P2', 'Soprano', 'G'), part('P3', 'Soprano', 'C')]);
  assert.equal(new Set(labels(trebles)).size, 3);
});

test('every mixer label is unique, even when a part name looks like another label', () => {
  const result = classifyScoreParts([part('P1', 'Violin'), part('P2', 'Violin (Lead)')]);
  const shown = labels(result).map((l) => l.toLowerCase());
  assert.equal(new Set(shown).size, shown.length, labels(result).join(' | '));
});

// preferredPartSounds: the saved vocal-staff and Lead sounds on a newly opened score.

test('the saved Lead sound goes to an instrument Lead and the vocal sound to the vocal staves', () => {
  const score = classifyScoreParts(splitMultiStaffParts(grandStaffScore()));
  assert.deepEqual(preferredPartSounds(score, 'accordion', 'bouzouki'), { P1: 'accordion', 'P2/1': 'bouzouki' });
  assert.deepEqual(preferredPartSounds(score, '', null), { P1: '' });
});

test('a Lead that is the vocal staff keeps the vocal-staff sound when the song opens', () => {
  const score = classifyScoreParts([part('P1', 'Soprano', 'G', melody('P1', [67])), part('P2', 'Piano', 'F', melody('P2', [48]))]);
  assert.deepEqual(preferredPartSounds(score, 'accordion', 'bouzouki'), { P1: 'accordion' });
  assert.deepEqual(preferredPartSounds(score, 'vocal', ''), { P1: 'vocal' });
});

test('a single-part score keeps its own sound unless a Lead sound was picked', () => {
  const score = classifyScoreParts([part('P1', 'Violin')]);
  assert.deepEqual(preferredPartSounds(score, 'accordion', null), {});
  assert.deepEqual(preferredPartSounds(score, 'accordion', 'bouzouki'), { P1: 'bouzouki' });
});

// leadSoundPick: what a Lead-sound pick (#sound or the mixer's Lead row) changes.

test('a Lead pick is saved for later songs when the Lead is an instrument staff', () => {
  const score = classifyScoreParts(splitMultiStaffParts(grandStaffScore()));
  assert.deepEqual(leadSoundPick(score, 'bouzouki'), { partId: 'P2/1', sound: 'bouzouki', remember: true });
  assert.deepEqual(leadSoundPick(score, ''), { partId: 'P2/1', sound: '', remember: true });
  const solo = classifyScoreParts([part('P1', 'Violin')]);
  assert.deepEqual(leadSoundPick(solo, 'bouzouki'), { partId: 'P1', sound: 'bouzouki', remember: true });
});

test('a Lead pick on a song whose Lead is the vocal staff lasts for that song only', () => {
  const score = classifyScoreParts([part('P1', 'Soprano', 'G', melody('P1', [67])), part('P2', 'Piano', 'F', melody('P2', [48]))]);
  assert.deepEqual(leadSoundPick(score, 'bouzouki'), { partId: 'P1', sound: 'bouzouki', remember: false });
  assert.deepEqual(leadSoundPick(score, ''), { partId: 'P1', sound: '', remember: false });
});

test('muting the singer on a vocal-Lead song keeps the saved Lead sound for the next song', () => {
  // Saved Lead = Bouzouki. A song for Soprano over a bass-clef piano: mute the singer from #sound.
  let savedLead = 'bouzouki';
  const voiceLead = classifyScoreParts([part('P1', 'Soprano', 'G', melody('P1', [67])), part('P2', 'Piano', 'F', melody('P2', [48]))]);
  const pick = leadSoundPick(voiceLead, '');
  if (pick.remember) savedLead = pick.sound;
  assert.equal(savedLead, 'bouzouki');
  // A song for Soprano and a piano's grand staff opens next: its treble staff plays Bouzouki.
  const next = classifyScoreParts(splitMultiStaffParts(grandStaffScore()));
  assert.deepEqual(preferredPartSounds(next, 'vocal', savedLead), { P1: 'vocal', 'P2/1': 'bouzouki' });
});

test('a new transport starts with loop, metronome and count-in switched off', () => {
  const player = new Transport({ now: 0, start: async () => {}, stop() {} }, () => {});
  assert.equal(player.loop, false);
  assert.equal(player.metro, false);
  assert.equal(player.countIn, false);
  assert.equal(player.rate, 1);
});
