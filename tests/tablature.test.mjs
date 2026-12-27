// The TAB generator (src/score/tablature.js) on the demo songs and on made-up scores, large and small: valid
// strings and frets, the TAB's measures and voices in step with the staff it follows, beams OSMD can draw, and the
// fingering choices.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  generateBouzoukiTab, detectExistingTab, optimizeFingering, chordVoicings, fretCandidates, BOUZOUKI_TUNINGS, DEFAULT_MAX_FRET,
} from '../src/score/tablature.js';
import {
  INSTRUMENTS, loadDemoXml, loadSongXml, songIds, rawParts, openstandLeadPartId, partBody, bodyPartIds, listPartIds,
  measuresOf, tabNotes, notesAt, timeline, assertWellFormed, assertValidPositions, assertBeamsBalanced,
  assertDurationsMatch, scoreXml, n, r,
} from './fixtures/tab/helpers.mjs';
import { randomScore, features } from './helpers/random-scores.mjs';
import { classifyScoreParts } from '../src/score/import.js';

const demo = loadDemoXml();
const randomScores = Array.from({ length: 200 }, (_, i) => ({ title: `made-up score ${i + 1}`, xml: randomScore(i + 1) }));

// The notes of the source part that its TAB leaves out, and those it writes as an x (at the same place, in the same
// voice). A tie counts once: without the notes that only continue one before them.
function lostNotes(source, tab) {
  const written = measuresOf(tab);
  const lost = { left: 0, flagged: 0, notes: 0 };
  measuresOf(source).forEach(({ content }, i) => {
    const inTab = notesAt(written[i].content);
    for (const { at, tieStop } of notesAt(content)) {
      const found = inTab.findIndex(x => x.at === at);
      const [match] = found < 0 ? [] : inTab.splice(found, 1);
      if (!match) lost.notes++;
      if (!match && !tieStop) lost.left++;
      if (match?.x && !tieStop) lost.flagged++;
    }
  });
  return lost;
}

// Generates a TAB part after partId and checks it against the source part.
function checkGenerated(xml, partId, instrument, { melodyOnly = false, label = '' } = {}) {
  const { xml: out, report } = generateBouzoukiTab(xml, { partId, instrument, melodyOnly });
  assert.equal(report.skipped, null, `${label} skipped: ${report.skipped}`);
  assertWellFormed(out);
  // Directly after the lead part, in the part list and in the body; the other parts untouched.
  const tabId = report.tabPartId;
  const ids = bodyPartIds(out);
  assert.equal(ids[ids.indexOf(partId) + 1], tabId, `${label} TAB part is not directly after ${partId}`);
  const listed = listPartIds(out);
  assert.equal(listed[listed.indexOf(partId) + 1], tabId, `${label} score-part not directly after ${partId}`);
  assert.deepEqual(ids.filter(id => id !== tabId), bodyPartIds(xml), `${label} other parts changed order`);
  for (const id of bodyPartIds(xml)) assert.equal(partBody(out, id), partBody(xml, id), `${label} part ${id} was modified`);
  const tab = partBody(out, tabId);
  assert.match(tab, /<clef><sign>TAB<\/sign><\/clef>/);
  assert.match(tab, new RegExp(`<staff-lines>${BOUZOUKI_TUNINGS[instrument].courses.length}</staff-lines>`));
  const notes = tabNotes(tab);
  assertValidPositions(notes, instrument, { label });
  const sounding = notes.filter(x => !x.rest);
  const flagged = sounding.filter(x => x.x);
  // Every note taken into the TAB is written with a string and fret, flagged x, or left out of a chord. A note
  // out of range or left out is reported once, not again for the notes it is tied to.
  const lost = lostNotes(partBody(xml, partId), tab);
  assert.equal(sounding.length - flagged.length, report.assigned, `${label} assigned count`);
  assert.equal(lost.flagged, report.unplayable.length, `${label} flagged count`);
  assert.equal(melodyOnly ? 0 : lost.left, report.dropped.length, `${label} left out of chords`);
  assert.equal(sounding.length + (melodyOnly ? 0 : lost.notes), report.notes, `${label} note accounting`);
  assertDurationsMatch(partBody(xml, partId), tab, { staff: 1, melodyOnly, label });
  assertBeamsBalanced(tab, { label });
  return { out, report, notes };
}

test('OpenStand picks the piano treble as the lead of a song for voice and piano (classifyScoreParts)', () => {
  const parts = rawParts(loadSongXml('letter-from-the-island'));
  assert.deepEqual(parts.map(p => [p.id, p.name, p.clef]), [['P1', 'Voice', 'G'], ['P2', 'Piano', 'G'], ['P3', 'Piano', 'F']]);
  assert.equal(classifyScoreParts(parts).leadPartId, 'P2');
  assert.equal(openstandLeadPartId(demo), 'P1');
});

test('detectExistingTab: none in the demo songs or the made-up scores; finds TAB clefs, tunings, frets and named staves that are not 5 lines', () => {
  assert.deepEqual(detectExistingTab(demo), { hasTab: false, staves: [] });
  for (const id of songIds) assert.equal(detectExistingTab(loadSongXml(id)).hasTab, false, id);
  for (const { title, xml } of randomScores.slice(0, 40)) assert.equal(detectExistingTab(xml).hasTab, false, title);

  // One bouzouki part with a notation staff and a TAB staff.
  const linked = `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Bouzouki</part-name></score-part></part-list>
    <part id="P1"><measure number="1"><attributes><divisions>1</divisions><staves>2</staves>
      <clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>TAB</sign><line>5</line></clef>
      <staff-details number="2"><staff-lines>4</staff-lines>
        <staff-tuning line="1"><tuning-step>C</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
        <staff-tuning line="2"><tuning-step>F</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
        <staff-tuning line="3"><tuning-step>A</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
        <staff-tuning line="4"><tuning-step>D</tuning-step><tuning-octave>4</tuning-octave></staff-tuning></staff-details></attributes>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><staff>1</staff></note>
      <backup><duration>4</duration></backup>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>5</voice><staff>2</staff><notations><technical><string>1</string><fret>0</fret></technical></notations></note>
    </measure></part></score-partwise>`;
  const found = detectExistingTab(linked);
  assert.equal(found.hasTab, true);
  assert.equal(found.staves.length, 1);
  const [staff] = found.staves;
  assert.deepEqual([staff.partId, staff.staff, staff.clef, staff.lines, staff.instrument], ['P1', 2, 'TAB', 4, 'tetrachordo']);
  assert.deepEqual(staff.tuning, [48, 53, 57, 62]);
  assert.deepEqual(staff.reasons, ['clef TAB', 'staff-tuning', 'technical string/fret on 1 note', 'name "Bouzouki" on a 4-line staff']);

  // A guitar tuning and an unknown one are told apart from the bouzouki.
  const tuned = (steps, lines) => linked.replace(/<staff-details number="2">[\s\S]*?<\/staff-details>/,
    `<staff-details number="2"><staff-lines>${lines}</staff-lines>${steps.map(([s, o], i) => `<staff-tuning line="${i + 1}"><tuning-step>${s}</tuning-step><tuning-octave>${o}</tuning-octave></staff-tuning>`).join('')}</staff-details>`);
  assert.equal(detectExistingTab(tuned([['E', 2], ['A', 2], ['D', 3], ['G', 3], ['B', 3], ['E', 4]], 6)).staves[0].instrument, 'guitar');
  assert.equal(detectExistingTab(tuned([['D', 3], ['A', 3], ['D', 4]], 3)).staves[0].instrument, 'trichordo');
  assert.equal(detectExistingTab(tuned([['C', 3], ['G', 3], ['D', 4]], 3)).staves[0].instrument, 'unknown');

  // A name counts only on a staff that is not 5 lines, never on a normal notation staff.
  const named = lines => `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Μπουζούκι</part-name></score-part></part-list>
    <part id="P1"><measure number="1"><attributes><divisions>1</divisions><clef><sign>G</sign><line>2</line></clef>${lines !== null ? `<staff-details><staff-lines>${lines}</staff-lines></staff-details>` : ''}</attributes>
    <note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice></note></measure></part></score-partwise>`;
  assert.equal(detectExistingTab(named(3)).staves[0]?.instrument, 'trichordo');
  assert.equal(detectExistingTab(named(4)).staves[0]?.instrument, 'tetrachordo');
  assert.equal(detectExistingTab(named(4)).staves[0]?.clef, 'G', 'a notation staff: OSMD does not draw it as TAB');
  assert.equal(detectExistingTab(named(5)).hasTab, false);
  assert.equal(detectExistingTab(named(null)).hasTab, false);
  // Violin-style string numbers without frets are not tablature.
  const fingered = demo.replace('<type>eighth</type><beam number="1">begin</beam><notations>', '<type>eighth</type><beam number="1">begin</beam><notations><technical><string>2</string></technical>');
  assert.notEqual(fingered, demo);
  assert.equal(detectExistingTab(fingered).hasTab, false);
  // What generateBouzoukiTab writes is found again as this instrument's TAB.
  for (const instrument of INSTRUMENTS) {
    const { xml } = generateBouzoukiTab(demo, { partId: 'P1', instrument });
    assert.deepEqual(detectExistingTab(xml).staves.map(s => [s.partId, s.instrument]), [[`P1-TAB${BOUZOUKI_TUNINGS[instrument].courses.length}`, instrument]]);
  }
});

test('demo score Aegean Morning: a TAB part directly under the bouzouki staff for both instruments', () => {
  for (const instrument of INSTRUMENTS) {
    const { out, report, notes } = checkGenerated(demo, 'P1', instrument, { label: `demo/${instrument}` });
    assert.deepEqual(bodyPartIds(out), ['P1', report.tabPartId, 'P2']);
    assert.equal(report.placement, 'part');
    assert.equal(report.notes, 73);
    assert.equal(report.assigned, 73);
    assert.equal(notes.filter(x => !x.rest).length, 73);
    assert.match(out, new RegExp(`<score-part id="${report.tabPartId}"><part-name>${BOUZOUKI_TUNINGS[instrument].partName.replace(/[()]/g, '\\$&')}</part-name>`));
  }
});

test('the demo songs: a valid string and fret for every playable note and the same durations per measure', () => {
  assert.ok(songIds.length >= 7);
  for (const id of songIds) {
    const xml = loadSongXml(id);
    const partId = openstandLeadPartId(xml);
    for (const instrument of INSTRUMENTS) {
      for (const melodyOnly of [false, true]) {
        const { report } = checkGenerated(xml, partId, instrument, { melodyOnly, label: `${id}/${instrument}${melodyOnly ? '/melody' : ''}` });
        assert.ok(report.notes > (melodyOnly ? 20 : 50), `${id}: only ${report.notes} notes`);
        if (melodyOnly) {
          assert.equal(report.chordEvents, 0);
          assert.equal(report.reducedChords, 0);
        }
      }
    }
  }
});

test('200 made-up scores: no failures, every playable note valid, durations match', () => {
  const held = features(randomScores.map(({ xml }) => xml));
  for (const [name, count] of Object.entries(held)) assert.ok(count >= 100, `the scores hold only ${count} ${name}`);
  let checked = 0, unplayable = 0, dropped = 0;
  for (const { title, xml } of randomScores) {
    const partId = openstandLeadPartId(xml);
    for (const instrument of INSTRUMENTS) {
      const { report } = checkGenerated(xml, partId, instrument, { label: `${title}/${instrument}` });
      unplayable += report.unplayable.length;
      dropped += report.dropped.length;
      checked++;
    }
  }
  assert.equal(checked, 400);
  assert.ok(unplayable > 100 && dropped > 100, `${unplayable} notes out of range, ${dropped} left out of chords`);
});

test('trichordo and tetrachordo differ where expected', () => {
  // C3 and C#3 exist only on tetrachordo (open C course, fret 1); D3 is playable on both.
  const low = scoreXml({ parts: [{ id: 'P1', name: 'Piano', measures: [n('C', 3, 4) + n('C', 3, 4, { alter: 1 }) + n('D', 3, 4) + n('E', 3, 4)] }] });
  const tetra = generateBouzoukiTab(low, { partId: 'P1', instrument: 'tetrachordo' });
  const tri = generateBouzoukiTab(low, { partId: 'P1', instrument: 'trichordo' });
  assert.equal(tetra.report.unplayable.length, 0);
  assert.deepEqual(tabNotes(partBody(tetra.xml, 'P1-TAB4')).slice(0, 2).map(x => [x.string, x.fret]), [[4, 0], [4, 1]]);
  assert.deepEqual(tri.report.unplayable.map(u => [u.pitch, u.reason]), [['C3', 'below-range'], ['C#3', 'below-range']]);
  const triNotes = tabNotes(partBody(tri.xml, 'P1-TAB3'));
  assert.deepEqual(triNotes.map(x => x.x), [true, true, false, false]);
  assert.deepEqual(triNotes.slice(2).map(x => [x.string, x.fret]), [[3, 0], [3, 2]]);
  // In a chord the x of an unplayable note moves to a course no other note of the chord uses.
  const clash = scoreXml({ parts: [{ id: 'P1', name: 'Piano', measures: [n('D', 3, 16, { type: 'whole' }) + n('C', 3, 16, { chord: true, type: 'whole' })] }] });
  const clashNotes = tabNotes(partBody(generateBouzoukiTab(clash, { partId: 'P1', instrument: 'trichordo' }).xml, 'P1-TAB3'));
  assert.deepEqual(clashNotes.map(x => [x.x, x.string, x.fret]), [[false, 3, 0], [true, 2, 0]]);

  // Close C major triad C4-E4-G4: tetrachordo has a shape (F, A, D courses), trichordo none within the hand.
  const triad = scoreXml({ parts: [{ id: 'P1', name: 'Piano', measures: [n('G', 4, 16, { type: 'whole' }) + n('E', 4, 16, { chord: true, type: 'whole' }) + n('C', 4, 16, { chord: true, type: 'whole' })] }] });
  const t4 = generateBouzoukiTab(triad, { partId: 'P1', instrument: 'tetrachordo' });
  const t3 = generateBouzoukiTab(triad, { partId: 'P1', instrument: 'trichordo' });
  assert.equal(t4.report.reducedChords, 0);
  assert.equal(tabNotes(partBody(t4.xml, 'P1-TAB4')).length, 3);
  assert.equal(t3.report.reducedChords, 1);
  assert.equal(t3.report.dropped.length, 1);
  assert.equal(tabNotes(partBody(t3.xml, 'P1-TAB3')).length, 2);
  assert.ok(tabNotes(partBody(t3.xml, 'P1-TAB3')).some(x => x.midi === 67), 'the melody (top) note is kept');

  // Four-note chord: tetrachordo keeps all four, trichordo drops one (more notes than courses).
  const four = scoreXml({ parts: [{ id: 'P1', name: 'Piano', measures: [n('D', 5, 16, { type: 'whole' }) + n('A', 4, 16, { chord: true, type: 'whole' }) + n('F', 4, 16, { chord: true, type: 'whole' }) + n('D', 4, 16, { chord: true, type: 'whole' })] }] });
  const f4 = generateBouzoukiTab(four, { partId: 'P1', instrument: 'tetrachordo' });
  const f3 = generateBouzoukiTab(four, { partId: 'P1', instrument: 'trichordo' });
  assert.equal(f4.report.dropped.length, 0);
  assert.equal(new Set(tabNotes(partBody(f4.xml, 'P1-TAB4')).map(x => x.string)).size, 4, 'one note per course');
  assert.equal(f3.report.dropped.length, 1);
  assert.equal(f3.report.dropped[0].reason, 'more notes than courses');
  assert.equal(f3.report.dropped[0].pitch, 'D4', 'the octave doubling goes first, the third F4 stays');

  // Over many scores trichordo has to reduce chords more often.
  let tetraReduced = 0, triReduced = 0;
  for (const { xml } of randomScores.slice(0, 40)) {
    const partId = openstandLeadPartId(xml);
    tetraReduced += generateBouzoukiTab(xml, { partId, instrument: 'tetrachordo' }).report.reducedChords;
    triReduced += generateBouzoukiTab(xml, { partId, instrument: 'trichordo' }).report.reducedChords;
  }
  assert.ok(triReduced > tetraReduced, `trichordo reduced ${triReduced}, tetrachordo ${tetraReduced}`);
});

test('ties keep one string and fret across the barline; a note held in another voice is not cut off', () => {
  const xml = scoreXml({
    parts: [{
      id: 'P1', name: 'Piano',
      measures: [
        n('A', 4, 4) + n('B', 4, 4) + n('C', 5, 4) + n('E', 5, 4, { tie: 'start' }),
        n('E', 5, 8, { tie: 'stop', type: 'half' }) + n('D', 5, 8, { type: 'half' }) + '<backup><duration>16</duration></backup>' + n('A', 4, 16, { voice: 2, type: 'whole' }),
      ],
    }],
  });
  for (const instrument of INSTRUMENTS) {
    const { xml: out, report } = generateBouzoukiTab(xml, { partId: 'P1', instrument });
    assertWellFormed(out);
    assert.equal(report.tieContinuations, 1);
    const notes = tabNotes(partBody(out, report.tabPartId));
    const start = notes.find(x => x.tieStart);
    const stop = notes.find(x => x.tieStop);
    assert.ok(start && stop, 'tie written on both notes');
    assert.deepEqual([stop.string, stop.fret], [start.string, start.fret]);
    // In bar 2 the held A4 (voice 2) and the moving E5 and D5 (voice 1) are on different courses.
    const held = notes.find(x => x.voice === '2');
    for (const moving of notes.filter(x => x.voice === '1').slice(4)) assert.notEqual(moving.string, held.string, `${instrument}: A4 is cut off`);
    assertDurationsMatch(partBody(xml, 'P1'), partBody(out, report.tabPartId), { staff: 1 });
  }
});

test('a grace note is put on the string of the note it leads into when it can be', () => {
  const xml = scoreXml({ parts: [{ id: 'P1', name: 'Piano', measures: [n('E', 5, 0, { grace: true, type: 'eighth' }) + n('F', 5, 8, { type: 'half' }) + n('A', 4, 8, { type: 'half' })] }] });
  const { xml: out, report } = generateBouzoukiTab(xml, { partId: 'P1', instrument: 'tetrachordo' });
  assert.equal(report.graceNotes, 1);
  const notes = tabNotes(partBody(out, report.tabPartId));
  assert.equal(notes[0].grace, true);
  assert.equal(notes[0].string, notes[1].string);
  assertValidPositions(notes, 'tetrachordo');
});

test('TAB beams are rebuilt around rests, dropped chords and beamed grace notes', () => {
  const b = (note, value) => note.replace('</type>', `</type><beam number="1">${value}</beam>`);
  const e = (step, octave, opts = {}) => n(step, octave, 2, { type: 'eighth', ...opts });
  const restBeam = '<note><rest/><duration>2</duration><voice>1</voice><type>eighth</type><beam number="1">continue</beam></note>';
  // The first group is closed by a grace note (as in some exports), the second has a beamed rest inside.
  const v1 = b(e('D', 5), 'begin') + b(e('C', 5), 'continue') + b(n('B', 4, 0, { grace: true, type: 'eighth' }), 'end') +
    b(e('A', 4), 'begin') + restBeam + b(e('G', 4), 'continue') + b(e('F', 4), 'end') + n('E', 4, 4);
  const xml = scoreXml({ parts: [{ id: 'P1', name: 'Piano', measures: [v1] }] });
  for (const instrument of INSTRUMENTS) {
    const { xml: out, report } = generateBouzoukiTab(xml, { partId: 'P1', instrument });
    const tab = partBody(out, report.tabPartId);
    assertBeamsBalanced(tab, { label: instrument });
    const beams = [...tab.matchAll(/<note>([\s\S]*?)<\/note>/g)].filter(m => !/<grace/.test(m[1]))
      .map(m => m[1].match(/<beam number="1">([^<]+)<\/beam>/)?.[1] ?? '-');
    // D5 C5 | A4 (alone: the rest breaks its group) rest | G4 F4 | E4
    assert.deepEqual(beams, ['begin', 'end', '-', '-', 'begin', 'end', '-'], instrument);
  }
  // Trichordo drops the voice-2 E4 under a C major chord: that eighth becomes a rest without its beam.
  const chord = b(n('E', 5, 2, { type: 'eighth' }), 'begin') + n('C', 5, 2, { chord: true, type: 'eighth' }) + n('G', 4, 2, { chord: true, type: 'eighth' }) +
    b(e('D', 5), 'end') + r(12, { type: 'half' }) +
    '<backup><duration>16</duration></backup>' + b(e('E', 4, { voice: 2 }), 'begin') + b(e('F', 4, { voice: 2 }), 'end') + r(12, { voice: 2, type: 'half' });
  const dropped = generateBouzoukiTab(scoreXml({ parts: [{ id: 'P1', name: 'Piano', measures: [chord] }] }), { partId: 'P1', instrument: 'trichordo' });
  assert.deepEqual(dropped.report.dropped.map(d => [d.pitch, d.voice]), [['E4', '2']]);
  const tab = partBody(dropped.xml, 'P1-TAB3');
  assertBeamsBalanced(tab, { label: 'dropped' });
  assert.doesNotMatch(tab, /<rest\/><duration>2<\/duration><voice>2<\/voice><type>eighth<\/type><beam/);
});

test('TAB beams follow what OSMD draws on the notation staff: no group without a begin, no group with a quarter-length note', () => {
  const b = (note, value) => note.replace('</type>', `</type><beam number="1">${value}</beam>`);
  const beamValues = tab => [...tab.matchAll(/<note>([\s\S]*?)<\/note>/g)].filter(m => !/<grace/.test(m[1]))
    .map(m => m[1].match(/<beam number="1">([^<]+)<\/beam>/)?.[1] ?? '-');
  // A group that opens with "continue" (seen in some exports) is drawn unbeamed by OSMD, so the TAB leaves it unbeamed too.
  const e = (step, octave) => n(step, octave, 2, { type: 'eighth' });
  const orphan = b(e('D', 5), 'continue') + b(e('C', 5), 'end') + b(e('A', 4), 'begin') + b(e('G', 4), 'end') + n('F', 4, 8, { type: 'half' });
  // A beamed quarter-note triplet: VexFlow throws "Beams can only be applied to notes shorter than a quarter
  // note", so the TAB writes that group without beams and keeps the following eighths beamed.
  const tm = note => note.replace('</type>', '</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>');
  const q3 = (step, octave, value) => tm(b(n(step, octave, 4, { type: 'quarter' }), value));
  const e6 = (step, octave, value) => b(n(step, octave, 3, { type: 'eighth' }), value);
  const triplet = q3('D', 5, 'begin') + q3('C', 5, 'continue') + q3('A', 4, 'end') + e6('G', 4, 'begin') + e6('F', 4, 'end') + n('E', 4, 6);
  for (const instrument of INSTRUMENTS) {
    const first = generateBouzoukiTab(scoreXml({ parts: [{ id: 'P1', name: 'Piano', measures: [orphan] }] }), { partId: 'P1', instrument });
    const tab1 = partBody(first.xml, first.report.tabPartId);
    assertBeamsBalanced(tab1, { label: instrument });
    assert.deepEqual(beamValues(tab1), ['-', '-', 'begin', 'end', '-'], instrument);
    const source = scoreXml({ parts: [{ id: 'P1', name: 'Piano', measures: [triplet] }], divisions: 6 });
    const second = generateBouzoukiTab(source, { partId: 'P1', instrument });
    const tab2 = partBody(second.xml, second.report.tabPartId);
    assertBeamsBalanced(tab2, { label: instrument });
    assert.deepEqual(beamValues(tab2), ['-', '-', '-', 'begin', 'end', '-'], instrument);
    assert.equal(tab2.match(/<time-modification>/g)?.length, 3, 'the triplet itself is kept');
    assertDurationsMatch(partBody(source, 'P1'), tab2, { staff: 1, label: instrument });
    // Duplet eighths in 6/8: OSMD turns a TAB tuplet note longer than a plain eighth into a VexFlow quarter,
    // so that group stays unbeamed in the TAB; the plain eighths after it keep their beam.
    const duplet = (step, value) => b(n(step, 5, 3, { type: 'eighth' }), value).replace('</type>', '</type><time-modification><actual-notes>2</actual-notes><normal-notes>3</normal-notes></time-modification>');
    const plain = (step, value) => b(n(step, 4, 2, { type: 'eighth' }), value);
    const sixEight = scoreXml({ parts: [{ id: 'P1', name: 'Piano', measures: [duplet('D', 'begin') + duplet('C', 'end') + plain('A', 'begin') + plain('G', 'continue') + plain('F', 'end')] }], time: [6, 8] });
    const third = generateBouzoukiTab(sixEight, { partId: 'P1', instrument });
    const tab3 = partBody(third.xml, third.report.tabPartId);
    assertBeamsBalanced(tab3, { label: instrument });
    assert.deepEqual(beamValues(tab3), ['-', '-', 'begin', 'continue', 'end'], instrument);
    assertDurationsMatch(partBody(sixEight, 'P1'), tab3, { staff: 1, label: instrument });
  }
});

test('fingering: the melody stays on the unison courses, a long note leaves time to shift, held notes stay under the hand', () => {
  // D4 E4 F4 G4 from the open D course, then A4 and a D minor chord at the 12th fret: the scale is played on
  // the D and A courses, not high up the octave-paired F course.
  const phrase = scoreXml({
    parts: [{
      id: 'P1', name: 'Piano', measures: [
        n('D', 4, 4) + n('E', 4, 4) + n('F', 4, 4) + n('G', 4, 4),
        n('A', 4, 8, { type: 'half' }) + n('D', 5, 8, { type: 'half' }) + n('A', 4, 8, { chord: true, type: 'half' }) + n('F', 4, 8, { chord: true, type: 'half' }),
      ],
    }],
  });
  for (const instrument of INSTRUMENTS) {
    const { xml: out, report } = generateBouzoukiTab(phrase, { partId: 'P1', instrument });
    const notes = tabNotes(measuresOf(partBody(out, report.tabPartId))[0].content);
    assert.ok(notes.every(x => x.string <= 2), `${instrument}: ${notes.map(x => `${x.string}:${x.fret}`)}`);
  }
  // A dotted-quarter D5+B4 before thirds up the neck is fingered 12/14 on the D and A courses: it lasts long
  // enough to shift after it, so it does not go up to 17/18 on the A and F courses, next to the thirds.
  const third = (top, low, duration, type) => n(...top, duration, { type }) + n(...low, duration, { chord: true, type });
  const thirds = scoreXml({
    parts: [{
      id: 'P1', name: 'Piano', measures: [
        third(['D', 5], ['B', 4], 6, 'quarter').replaceAll('</type>', '</type><dot/>') + third(['G', 5], ['E', 5], 2, 'eighth') +
        third(['F', 5], ['D', 5], 4, 'quarter') + third(['G', 5], ['E', 5], 2, 'eighth') + third(['A', 5], ['F', 5], 2, 'eighth'),
      ],
    }],
  }).replaceAll('<step>F</step>', '<step>F</step><alter>1</alter>');
  const { xml: out, report } = generateBouzoukiTab(thirds, { partId: 'P1', instrument: 'tetrachordo' });
  assert.deepEqual(tabNotes(partBody(out, report.tabPartId)).map(x => `${x.string}:${x.fret}`),
    ['1:12', '2:14', '1:17', '2:19', '1:16', '2:17', '1:17', '2:19', '1:19', '2:21']);
  // A note held in voice 2 is not left behind when the melody in voice 1 moves.
  const held = scoreXml({
    parts: [{ id: 'P1', name: 'Piano', measures: [n('D', 5, 4) + n('C', 5, 4) + n('B', 4, 4, { alter: -1 }) + n('A', 4, 4) + '<backup><duration>16</duration></backup>' + n('D', 4, 16, { voice: 2, type: 'whole' })] }],
  });
  for (const instrument of INSTRUMENTS) {
    const { xml: heldOut, report: heldReport } = generateBouzoukiTab(held, { partId: 'P1', instrument });
    const notes = tabNotes(partBody(heldOut, heldReport.tabPartId)).filter(x => !x.rest);
    const bass = notes.find(x => x.voice === '2');
    for (const x of notes.filter(y => y.voice === '1' && y.fret > 0)) {
      assert.ok(bass.fret === 0 || Math.abs(x.fret - bass.fret) <= 4, `${instrument}: held D4 at ${bass.string}:${bass.fret}, melody at ${x.string}:${x.fret}`);
      assert.notEqual(x.string, bass.string, `${instrument}: held D4 is cut off`);
    }
  }
});

test('grand-staff piano part: the TAB becomes staff 2, the bass staff 3, clefs in staff order', () => {
  const piano = {
    id: 'P1', name: 'Piano',
    attributes: '<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef>',
    measures: [
      n('A', 4, 8, { staff: 1, type: 'half' }) + n('C', 5, 8, { chord: true, staff: 1, type: 'half' }) + n('D', 5, 8, { staff: 1, type: 'half' }) +
        '<backup><duration>16</duration></backup>' + n('D', 3, 16, { voice: 5, staff: 2, type: 'whole' }),
      r(16, { staff: 1, type: 'whole' }) + '<backup><duration>16</duration></backup>' + n('A', 2, 16, { voice: 5, staff: 2, type: 'whole' }),
    ],
  };
  const xml = scoreXml({ parts: [piano] });
  const { xml: out, report } = generateBouzoukiTab(xml, { partId: 'P1', instrument: 'tetrachordo' });
  assertWellFormed(out);
  assert.equal(report.placement, 'staff');
  assert.equal(report.staff, 1, 'the treble staff is chosen');
  const body = partBody(out, 'P1');
  assert.match(body, /<staves>3<\/staves>/);
  assert.deepEqual([...body.matchAll(/<clef number="(\d)"><sign>([A-Z]+)<\/sign>/g)].map(m => m[1] + m[2]), ['1G', '2TAB', '3F']);
  assert.match(body, /<staff-details number="2"><staff-lines>4<\/staff-lines>/);
  assert.match(body, /<step>D<\/step><octave>3<\/octave><\/pitch><duration>16<\/duration><voice>5<\/voice><type>whole<\/type><staff>3<\/staff>/, 'bass notes moved to staff 3');
  assert.match(body, /<step>A<\/step><octave>2<\/octave><\/pitch><duration>16<\/duration><voice>5<\/voice><type>whole<\/type><staff>3<\/staff>/);
  const tabOnly = tabNotes(body).filter(x => x.staff === 2);
  assert.equal(tabOnly.filter(x => !x.rest).length, 3);
  assertValidPositions(tabOnly, 'tetrachordo');
  assertBeamsBalanced(body, { staff: 2, label: 'grand staff' });
  for (const m of measuresOf(body)) {
    for (const staff of [1, 2, 3]) assert.equal(timeline(m.content, { staff }).max, 16, `m${m.number} staff ${staff}`);
  }
  // Asked for the bass staff, the TAB goes under it as staff 3.
  const under = generateBouzoukiTab(xml, { partId: 'P1', staff: 2, instrument: 'tetrachordo' });
  assert.deepEqual([...partBody(under.xml, 'P1').matchAll(/<clef number="(\d)"><sign>([A-Z]+)<\/sign>/g)].map(m => m[1] + m[2]), ['1G', '2F', '3TAB']);
  assert.deepEqual(tabNotes(partBody(under.xml, 'P1')).filter(x => x.staff === 3 && !x.rest).map(x => x.midi), [50, 45]);
});

test('the optimizer stays in position for a scale and keeps chord shapes inside the hand', () => {
  const scale = [62, 64, 65, 67, 69, 70, 72, 74].map((midi, i) => ({ time: i, notes: [{ midi, end: i + 1 }] }));
  for (const instrument of INSTRUMENTS) {
    const { assignments } = optimizeFingering(scale, { instrument });
    const hands = assignments.filter(a => a.positions[0].fret > 0).map(a => a.hand);
    assert.ok(new Set(hands).size <= 2, `${instrument}: too many hand positions ${hands}`);
    for (const a of assignments) {
      const { fret } = a.positions[0];
      assert.ok(fret === 0 || (fret >= a.hand && fret <= a.hand + 3), `${instrument}: fret ${fret} outside hand ${a.hand}`);
    }
  }
  for (const { positions } of chordVoicings([67, 64, 60], 'tetrachordo').voicings) {
    assert.equal(new Set(positions.map(p => p.course)).size, positions.length);
    const fretted = positions.filter(p => p.fret > 0).map(p => p.fret);
    assert.ok(Math.max(...fretted) - Math.min(...fretted) <= 4);
  }
  assert.deepEqual(fretCandidates(62, 'trichordo').map(c => [c.string, c.fret]), [[1, 0], [2, 5], [3, 12]]);
  assert.deepEqual(optimizeFingering([], { instrument: 'trichordo' }), { assignments: [], cost: 0 });
  assert.throws(() => fretCandidates(62, 'baglamas'), /Unknown bouzouki instrument/);
});

test('options: maxFret, melodyOnly and the reasons a TAB is not written', () => {
  const high = scoreXml({ parts: [{ id: 'P1', name: 'Piano', measures: [n('E', 6, 8, { type: 'half' }) + n('A', 2, 8, { type: 'half' })] }] });
  assert.deepEqual(generateBouzoukiTab(high, { partId: 'P1', instrument: 'tetrachordo' }).report.unplayable.map(u => u.reason), ['above-range', 'below-range']);
  const wider = generateBouzoukiTab(high, { partId: 'P1', instrument: 'tetrachordo', maxFret: 26 });
  assert.deepEqual(wider.report.unplayable.map(u => u.reason), ['below-range']);
  assertValidPositions(tabNotes(partBody(wider.xml, 'P1-TAB4')), 'tetrachordo', { maxFret: 26 });
  assert.equal(DEFAULT_MAX_FRET, 24);

  const melody = scoreXml({ parts: [{ id: 'P1', name: 'Piano', measures: [n('D', 5, 16, { type: 'whole' }) + n('A', 4, 16, { chord: true, type: 'whole' })] }] });
  const only = generateBouzoukiTab(melody, { partId: 'P1', instrument: 'trichordo', melodyOnly: true });
  assert.deepEqual(tabNotes(partBody(only.xml, 'P1-TAB3')).map(x => x.midi), [74]);
  assert.equal(only.report.melodyFiltered, 1);

  assert.equal(generateBouzoukiTab(melody, { partId: 'P9', instrument: 'trichordo' }).report.skipped, 'part-not-found');
  assert.equal(generateBouzoukiTab('<score-timewise version="4.0"></score-timewise>', { instrument: 'trichordo' }).report.skipped, 'not-partwise');
  const rests = scoreXml({ parts: [{ id: 'P1', name: 'Piano', measures: [r(16, { type: 'whole' })] }] });
  const silent = generateBouzoukiTab(rests, { partId: 'P1', instrument: 'trichordo' });
  assert.equal(silent.report.skipped, 'no-notes');
  assert.equal(silent.xml, rests);
  // Without a partId the first part is used.
  assert.equal(generateBouzoukiTab(melody, { instrument: 'trichordo' }).report.partId, 'P1');
});

test('options: melodyOnly follows the tune from bar to bar, into another voice where the first one plays nothing', () => {
  // Bar 1: the tune in voice 1 over a held F4 in voice 2. Bar 2: voice 1 rests, the tune is in voice 2. Bar 3:
  // only voice 2 is written. Bar 4: rests only, in voice 2. Bar 5: voice 1 rests, then plays; the repeated F4
  // of voice 2 is accompaniment and stays out, as in bar 1.
  const moving = scoreXml({
    parts: [{
      id: 'P1', name: 'Piano', measures: [
        n('D', 5, 8, { type: 'half' }) + n('C', 5, 8, { type: 'half' }) + '<backup><duration>16</duration></backup>' + n('F', 4, 16, { voice: 2, type: 'whole' }),
        r(16, { type: 'whole' }) + '<backup><duration>16</duration></backup>' + n('A', 4, 8, { voice: 2, type: 'half' }) + n('B', 4, 8, { voice: 2, alter: -1, type: 'half' }),
        n('G', 4, 16, { voice: 2, type: 'whole' }),
        r(16, { voice: 2, type: 'whole' }),
        r(8, { type: 'half' }) + n('E', 5, 8, { type: 'half' }) + '<backup><duration>16</duration></backup>' + [1, 2, 3, 4].map(() => n('F', 4, 4, { voice: 2 })).join(''),
      ],
    }],
  });
  for (const instrument of INSTRUMENTS) {
    const { out, report } = checkGenerated(moving, 'P1', instrument, { melodyOnly: true, label: instrument });
    const written = measuresOf(partBody(out, report.tabPartId)).map(m => tabNotes(m.content).map(x => `${x.rest ? 'rest' : x.midi}/${x.voice}`));
    assert.deepEqual(written, [['74/1', '72/1'], ['69/2', '70/2'], ['67/2'], ['rest/2'], ['rest/1', '76/1']], instrument);
    assert.deepEqual([report.notes, report.melodyFiltered], [6, 5], instrument);
    assert.equal(generateBouzoukiTab(moving, { partId: 'P1', instrument }).report.notes, 11, `${instrument}: every voice without melody only`);
  }
});

test("options: octaveShift 'auto' drops an octave only when that loses fewer notes (out of range or left out of a chord) or, losing as many, costs less", () => {
  // E6 and F6 are above fret 24 of the D4 course; an octave lower both fit.
  const high = scoreXml({ parts: [{ id: 'P1', name: 'Piano', measures: [n('E', 6, 8, { type: 'half' }) + n('F', 6, 8, { type: 'half' })] }] });
  assert.equal(generateBouzoukiTab(high, { partId: 'P1', instrument: 'trichordo' }).report.unplayable.length, 2);
  const autoHigh = generateBouzoukiTab(high, { partId: 'P1', instrument: 'trichordo', octaveShift: 'auto' });
  assert.equal(autoHigh.report.octaveShift, -1);
  assert.equal(autoHigh.report.unplayable.length, 0);
  assert.deepEqual(tabNotes(partBody(autoHigh.xml, 'P1-TAB3')).map(x => x.midi), [76, 77], 'the TAB pitches are an octave lower');
  // D3 and A3 are open courses as written; an octave lower they would be below the instrument.
  const low = scoreXml({ parts: [{ id: 'P1', name: 'Piano', measures: [n('D', 3, 8, { type: 'half' }) + n('A', 3, 8, { type: 'half' })] }] });
  const autoLow = generateBouzoukiTab(low, { partId: 'P1', instrument: 'trichordo', octaveShift: 'auto' });
  assert.equal(autoLow.report.octaveShift, 0);
  assert.equal(autoLow.xml, generateBouzoukiTab(low, { partId: 'P1', instrument: 'trichordo' }).xml);
  // A melody high on the neck is cheaper to finger an octave lower, but there the E4+G4 under it becomes
  // E3+G3, which only the D3 course can play: one of them would be left out, so the octave stays as written.
  const dyad = scoreXml({
    parts: [{
      id: 'P1', name: 'Piano', measures: [
        n('D', 5, 4) + n('E', 5, 4) + n('F', 5, 4) + n('G', 5, 4),
        n('A', 5, 4) + n('G', 5, 4) + n('G', 4, 8, { type: 'half' }) + n('E', 4, 8, { chord: true, type: 'half' }),
      ],
    }],
  });
  const written = generateBouzoukiTab(dyad, { partId: 'P1', instrument: 'trichordo' }).report;
  const lowered = generateBouzoukiTab(dyad, { partId: 'P1', instrument: 'trichordo', octaveShift: -1 }).report;
  assert.deepEqual([written.unplayable.length, written.dropped.length, lowered.unplayable.length, lowered.dropped.length], [0, 0, 0, 1]);
  assert.ok(lowered.cost / lowered.notes < written.cost / written.notes, 'lower is cheaper per note');
  const autoDyad = generateBouzoukiTab(dyad, { partId: 'P1', instrument: 'trichordo', octaveShift: 'auto' });
  assert.equal(autoDyad.report.octaveShift, 0);
  assert.deepEqual(autoDyad.report.dropped, []);
  // Lowering still wins when it saves more notes than it leaves out: E6, F6 and E6 are above the neck as written.
  const both = scoreXml({
    parts: [{
      id: 'P1', name: 'Piano', measures: [
        n('E', 6, 4) + n('F', 6, 4) + n('E', 6, 4) + n('D', 5, 4),
        n('G', 4, 8, { type: 'half' }) + n('E', 4, 8, { chord: true, type: 'half' }) + n('A', 5, 8, { type: 'half' }),
      ],
    }],
  });
  assert.equal(generateBouzoukiTab(both, { partId: 'P1', instrument: 'trichordo' }).report.unplayable.length, 3);
  const autoBoth = generateBouzoukiTab(both, { partId: 'P1', instrument: 'trichordo', octaveShift: 'auto' }).report;
  assert.deepEqual([autoBoth.octaveShift, autoBoth.unplayable.length, autoBoth.dropped.length], [-1, 0, 1]);
});
