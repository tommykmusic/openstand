// tabXmlFor, the MusicXML ScoreView engraves: a file's own TAB shown as it is until the
// score is transposed and worked out again after; OpenStand's TAB under the lead, or under the first staff
// with notes when the lead has none; the popover status line and the remembered options.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  tabXmlFor, tabStatus, normalizeTabOptions, detectExistingTab, BOUZOUKI_TUNINGS, DEFAULT_TAB_OPTIONS,
} from '../src/score/tablature.js';
import { transposeMusicXML } from '../src/score/transpose.js';
import {
  INSTRUMENTS, loadFixture, loadDemoXml, loadSongXml, openstandParts, openstandLeadPartId, partBody,
  bodyPartIds, tabNotes, measuresOf, timeline, assertWellFormed, assertValidPositions, assertBeamsBalanced,
  assertDurationsMatch, scoreXml, n, r,
} from './fixtures/tab/helpers.mjs';

const tetraFile = loadFixture('tetrachordo-tab.musicxml');
const triFile = loadFixture('trichordo-tab.musicxml');
const demo = loadDemoXml();

// The file with its TAB marks taken out: what a re-fret must leave exactly as it was.
const withoutFrets = xml => xml.replace(/<technical>[\s\S]*?<\/technical>/g, '').replace(/<notehead>x<\/notehead>/g, '');
const fretted = notes => notes.filter(x => !x.rest && x.string);

test('the fixtures carry a standard MusicXML TAB that OpenStand and detectExistingTab read as intended', () => {
  for (const xml of [tetraFile, triFile]) assertWellFormed(xml);
  // A file's own TAB repeats its notation staff, so it plays in no part of its own (import.js, companion-tab.js).
  assert.deepEqual(openstandParts(tetraFile).parts.map(p => p.id), ['P1', 'P2'], 'the TAB staff does not split the bouzouki part');
  assert.equal(openstandLeadPartId(tetraFile), 'P1');
  assert.deepEqual(openstandParts(triFile).parts.map(p => p.id), ['P1'], 'the TAB part plays in no part');
  assert.equal(openstandLeadPartId(triFile), 'P1');
  const [tetra] = detectExistingTab(tetraFile).staves;
  assert.deepEqual([tetra.partId, tetra.staff, tetra.clef, tetra.lines, tetra.instrument, tetra.tuning], ['P1', 2, 'TAB', 4, 'tetrachordo', [48, 53, 57, 62]]);
  const [tri] = detectExistingTab(triFile).staves;
  assert.deepEqual([tri.partId, tri.staff, tri.clef, tri.lines, tri.instrument, tri.tuning], ['P2', 1, 'TAB', 3, 'trichordo', [50, 57, 62]]);
  // Their frets are right for their own tuning.
  assertValidPositions(tabNotes(partBody(tetraFile, 'P1')).filter(x => x.staff === 2), 'tetrachordo', { label: 'tetrachordo fixture' });
  assertValidPositions(tabNotes(partBody(triFile, 'P2')), 'trichordo', { label: 'trichordo fixture' });
});

test('TAB off: the score as it is, except that a transposed file gets frets for the new key', () => {
  for (const xml of [demo, tetraFile, triFile]) {
    const off = tabXmlFor(xml, null);
    assert.equal(off.xml, xml);
    assert.deepEqual([off.report, off.usedExisting, off.regenerated, off.sourcePartId], [null, false, false, null]);
    assert.equal(tabXmlFor(xml, { instrument: null, partId: 'P1' }).xml, xml, 'an options object without an instrument is off too');
  }
  const transposedDemo = transposeMusicXML(demo, 3);
  assert.equal(tabXmlFor(transposedDemo, null, { transposed: true }).xml, transposedDemo, 'no TAB in the file: nothing to re-fret');
  const up = transposeMusicXML(triFile, 2);
  const off = tabXmlFor(up, null, { transposed: true });
  assert.equal(off.report, null);
  assert.notEqual(off.xml, up);
  assert.equal(withoutFrets(off.xml), withoutFrets(up));
  assertValidPositions(tabNotes(partBody(off.xml, 'P2')), 'trichordo');
});

test("the file's own TAB for the chosen tuning is shown as it is while the score is untransposed", () => {
  const tetra = tabXmlFor(tetraFile, { instrument: 'tetrachordo', partId: 'P1' });
  assert.equal(tetra.xml, tetraFile);
  assert.deepEqual([tetra.usedExisting, tetra.regenerated, tetra.sourcePartId], [true, false, 'P1']);
  assert.deepEqual([tetra.report.placement, tetra.report.tabPartId, tetra.report.staff, tetra.report.leadPartId], ['existing', 'P1', 2, 'P1']);
  assert.equal(tabStatus(tetra), 'TAB from the file');
  assert.equal(tabXmlFor(tetraFile, { instrument: 'tetrachordo', partId: 'P1', partIds: ['P1', 'P2'] }).sourcePartId, 'P1');
  const tri = tabXmlFor(triFile, { instrument: 'trichordo', partId: 'P1' });
  assert.equal(tri.xml, triFile);
  assert.deepEqual([tri.usedExisting, tri.regenerated, tri.sourcePartId], [true, false, 'P2']);
  // The TAB part plays in no score part: it keeps its MusicXML id.
  assert.equal(tabXmlFor(triFile, { instrument: 'trichordo', partId: 'P1', partIds: ['P1'] }).sourcePartId, 'P2');
});

test("the file's own TAB is worked out again once the score is transposed: same layout, new frets, x out of range", () => {
  const cases = [
    { xml: tetraFile, instrument: 'tetrachordo', lead: 'P1', tab: body => tabNotes(body).filter(x => x.staff === 2), partId: 'P1', source: 'P1' },
    { xml: triFile, instrument: 'trichordo', lead: 'P1', tab: body => tabNotes(body), partId: 'P2', source: 'P2' },
  ];
  for (const { xml, instrument, lead, tab, partId, source } of cases) {
    for (const semitones of [-5, -2, 1, 2, 7, 12]) {
      const label = `${instrument} ${semitones}`;
      const moved = transposeMusicXML(xml, semitones);
      const result = tabXmlFor(moved, { instrument, partId: lead }, { transposed: true });
      assert.deepEqual([result.usedExisting, result.regenerated, result.sourcePartId], [false, true, source], label);
      assert.equal(result.report.placement, 'existing', label);
      assert.equal(result.report.leadPartId, lead, label);
      assertWellFormed(result.xml);
      assert.equal(withoutFrets(result.xml), withoutFrets(moved), `${label}: only string, fret and x noteheads change`);
      const notes = fretted(tab(partBody(result.xml, partId)));
      assert.equal(notes.length, result.report.notes, label);
      assertValidPositions(notes, instrument, { label });
      assert.equal(notes.filter(x => x.x).length, result.report.unplayable.length + result.report.dropped.length, label);
      // A tie keeps its string and fret.
      const start = notes.find(x => x.tieStart);
      const stop = notes.find(x => x.tieStop);
      assert.deepEqual([stop.string, stop.fret], [start.string, start.fret], label);
      assert.match(tabStatus(result), /^TAB regenerated for the new key/, label);
    }
  }
  // Two semitones down, the trichordo chord D3-A3-D4 becomes C3-G3-C4: C3 is below the D3 course and is
  // written as an x on the course the chord leaves free.
  const down = tabXmlFor(transposeMusicXML(triFile, -2), { instrument: 'trichordo', partId: 'P1' }, { transposed: true });
  assert.deepEqual(down.report.unplayable.map(u => [u.pitch, u.reason]), [['C3', 'below-range']]);
  const chord = tabNotes(measuresOf(partBody(down.xml, 'P2'))[1].content).filter(x => !x.rest);
  assert.deepEqual(chord.map(x => [x.midi, x.string, x.fret, x.x]), [[48, 1, 0, true], [55, 3, 5, false], [60, 2, 3, false]]);
  assert.equal(tabStatus(down), 'TAB regenerated for the new key · 1 note out of range (x)');
  // Back in the written key the file's own frets come back.
  assert.equal(tabXmlFor(triFile, { instrument: 'trichordo', partId: 'P1' }, { transposed: false }).xml, triFile);
});

test("a file with a TAB for the other tuning gets OpenStand's TAB under its lead as well", () => {
  // Tetrachordo file, trichordo chosen: the new TAB becomes staff 2 of the bouzouki part, the file's TAB staff 3.
  const tri = tabXmlFor(tetraFile, { instrument: 'trichordo', partId: 'P1' });
  assert.deepEqual([tri.usedExisting, tri.regenerated, tri.sourcePartId], [false, false, 'P1']);
  assert.doesNotMatch(tabStatus(tri), /follows/, 'the TAB follows the lead itself');
  assert.deepEqual([tri.report.placement, tri.report.staff], ['staff', 1]);
  const body = partBody(tri.xml, 'P1');
  assert.deepEqual([...body.matchAll(/<clef number="(\d)"><sign>([A-Z]+)<\/sign>/g)].map(m => m[1] + m[2]), ['1G', '2TAB', '3TAB']);
  assert.match(body, /<staves>3<\/staves>/);
  assert.deepEqual(detectExistingTab(tri.xml).staves.map(s => [s.staff, s.instrument]), [[2, 'trichordo'], [3, 'tetrachordo']]);
  assertValidPositions(tabNotes(body).filter(x => x.staff === 2), 'trichordo');
  assertValidPositions(tabNotes(body).filter(x => x.staff === 3), 'tetrachordo');
  assert.deepEqual(tri.report.unplayable.map(u => u.pitch), ['C3'], 'C3 is below the trichordo');
  for (const m of measuresOf(body)) for (const staff of [1, 2, 3]) assert.equal(timeline(m.content, { staff }).max, 8, `m${m.number} staff ${staff}`);
  // Trichordo file, tetrachordo chosen: a new TAB part directly under the notation part, before the file's TAB part.
  const tetra = tabXmlFor(triFile, { instrument: 'tetrachordo', partId: 'P1' });
  assert.deepEqual(bodyPartIds(tetra.xml), ['P1', 'P1-TAB4', 'P2']);
  assert.equal(partBody(tetra.xml, 'P2'), partBody(triFile, 'P2'));
  assert.equal(tabStatus(tetra), 'Every note fits');
  // Transposed, both are right for the new key: the file's TAB re-fretted, OpenStand's TAB generated.
  const moved = transposeMusicXML(triFile, 3);
  const both = tabXmlFor(moved, { instrument: 'tetrachordo', partId: 'P1' }, { transposed: true });
  assert.equal(both.regenerated, false, "regenerated is about the file's TAB for the chosen tuning");
  assertValidPositions(tabNotes(partBody(both.xml, 'P1-TAB4')), 'tetrachordo');
  assertValidPositions(tabNotes(partBody(both.xml, 'P2')), 'trichordo');
});

test('a TAB tuned for another instrument gets frets for its own tuning once the score is transposed', () => {
  const guitar = [['E', 2], ['A', 2], ['D', 3], ['G', 3], ['B', 3], ['E', 4]];
  const xml = tetraFile.replace(/<staff-details number="2">[\s\S]*?<\/staff-details>/, '<staff-details number="2"><staff-lines>6</staff-lines>' +
    guitar.map(([step, octave], i) => `<staff-tuning line="${i + 1}"><tuning-step>${step}</tuning-step><tuning-octave>${octave}</tuning-octave></staff-tuning>`).join('') +
    '</staff-details>');
  assert.equal(detectExistingTab(xml).staves[0].instrument, 'guitar');
  const open = [64, 59, 55, 50, 45, 40]; // string 1, the top line, first
  const count = fretted(tabNotes(partBody(xml, 'P1')).filter(x => x.staff === 2)).length;
  for (const shift of [-7, 2, 12]) {
    for (const options of [null, { instrument: 'trichordo', partId: 'P1' }]) {
      const out = tabXmlFor(transposeMusicXML(xml, shift), options, { transposed: true });
      const staff = detectExistingTab(out.xml).staves.find(s => s.instrument === 'guitar').staff;
      const notes = fretted(tabNotes(partBody(out.xml, 'P1')).filter(x => x.staff === staff));
      assert.equal(notes.length, count, `${shift}: every note of the guitar TAB keeps a position`);
      for (const note of notes) {
        assert.ok(!note.x && note.fret <= 24, `${shift}: ${note.midi} is in the guitar's range`);
        assert.equal(open[note.string - 1] + note.fret, note.midi, `${shift}: string ${note.string} fret ${note.fret}`);
      }
    }
  }
});

test("a notation staff with string and fret marks is not a TAB OSMD draws: OpenStand's TAB goes under it", () => {
  // A bouzouki track the way TuxGuitar writes one: a treble clef, no TAB clef, the tuning in staff-details and
  // string and fret marks on most notes. OSMD draws a TAB only for a TAB clef, so this staff shows as notation.
  const marked = (step, octave, string, fret) => n(step, octave, 2).replace('</note>', `<notations><technical><string>${string}</string><fret>${fret}</fret></technical></notations></note>`);
  const tuning = [['C', 3], ['F', 3], ['A', 3], ['D', 4]].map(([step, octave], i) => `<staff-tuning line="${i + 1}"><tuning-step>${step}</tuning-step><tuning-octave>${octave}</tuning-octave></staff-tuning>`).join('');
  const xml = scoreXml({
    divisions: 2,
    parts: [{
      id: 'P1', name: 'Bouzouki',
      attributes: `<clef><sign>G</sign><line>2</line></clef><staff-details><staff-lines>4</staff-lines>${tuning}</staff-details>`,
      measures: [marked('D', 5, 1, 12) + n('A', 4, 2) + marked('F', 3, 3, 0) + marked('C', 3, 4, 0)],
    }],
  });
  const [found] = detectExistingTab(xml).staves;
  assert.deepEqual([found.partId, found.staff, found.clef, found.lines, found.instrument], ['P1', 1, 'G', 4, 'tetrachordo']);
  const marks = body => tabNotes(body).map(x => [x.midi, x.string, x.fret, x.x]);
  const results = {};
  for (const semitones of [0, 2, -2]) {
    const label = `${semitones}`;
    const source = semitones ? transposeMusicXML(xml, semitones) : xml;
    const result = results[semitones] = tabXmlFor(source, { instrument: 'tetrachordo', partId: 'P1' }, { transposed: Boolean(semitones) });
    assertWellFormed(result.xml);
    assert.deepEqual([result.usedExisting, result.regenerated, result.sourcePartId], [false, false, 'P1'], label);
    assert.deepEqual([result.report.placement, result.report.tabPartId], ['part', 'P1-TAB4'], label);
    assert.deepEqual(bodyPartIds(result.xml), ['P1', 'P1-TAB4'], label);
    const tab = tabNotes(partBody(result.xml, 'P1-TAB4'));
    assert.deepEqual(tab.map(x => x.midi), tabNotes(partBody(source, 'P1')).map(x => x.midi), label);
    assertValidPositions(tab, 'tetrachordo', { label });
    // The notation staff keeps its look: only string and fret marks change, and never to an x notehead.
    assert.equal(withoutFrets(partBody(result.xml, 'P1')), withoutFrets(partBody(source, 'P1')), label);
    assert.doesNotMatch(partBody(result.xml, 'P1'), /<notehead>x<\/notehead>/, label);
  }
  assert.equal(partBody(results[0].xml, 'P1'), partBody(xml, 'P1'));
  assert.equal(tabStatus(results[0]), 'Every note fits');
  // Transposed, the notes that had marks get marks for the new key; the A4 without any stays without.
  assert.deepEqual(marks(partBody(results[2].xml, 'P1')), [[76, 1, 14, false], [71, null, null, false], [55, 3, 2, false], [50, 4, 2, false]]);
  // Two semitones down the C3 becomes a B flat 2, below the C3 course: it loses its marks on the notation
  // staff, and OpenStand's TAB writes it as an x.
  assert.deepEqual(marks(partBody(results[-2].xml, 'P1')), [[72, 1, 10, false], [67, null, null, false], [51, 4, 3, false], [46, null, null, false]]);
  assert.deepEqual(tabNotes(partBody(results[-2].xml, 'P1-TAB4')).map(x => x.x), [false, false, false, true]);
  assert.equal(tabStatus(results[-2]), '1 note out of range (x)');
  // With the TAB off the marks are moved all the same.
  const off = tabXmlFor(transposeMusicXML(xml, 2), null, { transposed: true });
  assert.equal(off.report, null);
  assert.equal(off.xml, results[2].xml.replace(/<score-part id="P1-TAB4">[\s\S]*?<\/score-part>|<part id="P1-TAB4">[\s\S]*?<\/part>/g, ''));
});

test('an empty bar written <measure number="2"/>, as XMLSerializer writes score.xml, keeps every TAB bar under its own', () => {
  const empty = (xml, part, number) => xml.replace(new RegExp(`(<part id="${part}">[\\s\\S]*?)<measure number="${number}">[\\s\\S]*?</measure>`), `$1<measure number="${number}"/>`);
  const sounding = notes => notes.map(x => (x.rest ? 'rest' : x.midi));
  // One-staff lead: a TAB part with a measure rest in bar 2 and the notes of bar 3 in bar 3.
  const one = empty(scoreXml({
    parts: [
      { id: 'P1', name: 'Piano', measures: [n('A', 4, 4) + n('B', 4, 4) + n('C', 5, 4) + n('D', 5, 4), '', n('E', 5, 8, { type: 'half' }) + n('F', 5, 8, { type: 'half' })] },
      { id: 'P2', name: 'Bass', attributes: '<clef><sign>F</sign><line>4</line></clef>', measures: [n('A', 2, 16, { type: 'whole' }), n('B', 2, 16, { type: 'whole' }), n('C', 3, 16, { type: 'whole' })] },
    ],
  }), 'P1', 2);
  assert.match(partBody(one, 'P1'), /<measure number="2"\/>/);
  for (const instrument of INSTRUMENTS) {
    const result = tabXmlFor(one, { instrument, partId: 'P1' });
    assertWellFormed(result.xml);
    const tabId = result.report.tabPartId;
    assert.deepEqual(bodyPartIds(result.xml), ['P1', tabId, 'P2'], instrument);
    const bars = measuresOf(partBody(result.xml, tabId));
    assert.deepEqual(bars.map(m => m.number), ['1', '2', '3'], `${instrument}: one TAB bar per bar`);
    assert.deepEqual(bars.map(m => sounding(tabNotes(m.content))), [[69, 71, 72, 74], ['rest'], [76, 77]], instrument);
    assert.match(bars[1].content, /^<note><rest measure="yes"\/><duration>16<\/duration><voice>1<\/voice><\/note>$/, instrument);
    assertValidPositions(tabNotes(partBody(result.xml, tabId)), instrument, { label: instrument });
    assert.equal(partBody(result.xml, 'P1'), partBody(one, 'P1'), instrument);
  }

  // Grand-staff lead: the TAB is staff 2 of the part, with its measure rest in bar 2.
  const bar = ([step, octave], [bassStep, bassOctave]) =>
    n(step, octave, 16, { staff: 1, type: 'whole' }) + '<backup><duration>16</duration></backup>' + n(bassStep, bassOctave, 16, { voice: 5, staff: 2, type: 'whole' });
  const grand = empty(scoreXml({
    parts: [{
      id: 'P1', name: 'Piano',
      attributes: '<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef>',
      measures: [bar(['A', 4], ['D', 3]), '', bar(['C', 5], ['A', 2])],
    }],
  }), 'P1', 2);
  assert.equal(openstandLeadPartId(grand), 'P1/1');
  const staffed = tabXmlFor(grand, { instrument: 'tetrachordo', partId: 'P1/1' });
  assertWellFormed(staffed.xml);
  assert.deepEqual([staffed.report.placement, staffed.report.staff, staffed.sourcePartId], ['staff', 1, 'P1/1']);
  const bars = measuresOf(partBody(staffed.xml, 'P1'));
  assert.deepEqual(bars.map(m => m.number), ['1', '2', '3']);
  const onStaff = (m, staff) => tabNotes(m.content).filter(x => x.staff === staff);
  assert.deepEqual(bars.map(m => sounding(onStaff(m, 1))), [[69], [], [72]]);
  assert.deepEqual(bars.map(m => sounding(onStaff(m, 2))), [[69], ['rest'], [72]], 'the TAB, staff 2');
  assert.deepEqual(bars.map(m => sounding(onStaff(m, 3))), [[50], [], [45]], 'the bass, now staff 3');
  assert.deepEqual(bars.map(m => timeline(m.content, { staff: 2 }).max), [16, 16, 16]);
  assertValidPositions(onStaff({ content: partBody(staffed.xml, 'P1') }, 2), 'tetrachordo');

  // A file's own TAB re-fretted for a new key, bar 2 empty in both parts: bar 2 stays empty, and the tie of
  // bars 3 and 4 keeps one string and fret.
  const moved = empty(empty(transposeMusicXML(triFile, 2), 'P1', 2), 'P2', 2);
  const refret = tabXmlFor(moved, { instrument: 'trichordo', partId: 'P1' }, { transposed: true });
  assertWellFormed(refret.xml);
  assert.deepEqual([refret.usedExisting, refret.regenerated, refret.sourcePartId], [false, true, 'P2']);
  assert.deepEqual(measuresOf(partBody(refret.xml, 'P2')).map(m => m.number), ['1', '2', '3', '4']);
  assert.match(partBody(refret.xml, 'P2'), /<measure number="2"\/>/);
  assert.equal(withoutFrets(refret.xml), withoutFrets(moved));
  const notes = fretted(tabNotes(partBody(refret.xml, 'P2')));
  assert.equal(notes.length, refret.report.notes);
  assertValidPositions(notes, 'trichordo');
  const start = notes.find(x => x.tieStart);
  const stop = notes.find(x => x.tieStop);
  assert.deepEqual([stop.string, stop.fret], [start.string, start.fret]);
  assert.equal(tabXmlFor(moved, null, { transposed: true }).xml, refret.xml, 'TAB off: the same frets');

  // Other childless elements are written self-closing too: a <staff-details/> before the TAB staff's own
  // does not take its tuning, and an empty <part/> is passed over for the next part with notes.
  const detailed = tetraFile.replace('<staff-details number="2">', '<staff-details number="1"/><staff-details number="2">');
  assert.deepEqual(detectExistingTab(detailed).staves.map(s => [s.staff, s.clef, s.lines, s.instrument, s.tuning]), [[2, 'TAB', 4, 'tetrachordo', [48, 53, 57, 62]]]);
  assert.deepEqual(tabXmlFor(detailed, { instrument: 'tetrachordo', partId: 'P1' }).sourcePartId, 'P1');
  const placeholder = scoreXml({
    parts: [{ id: 'P1', name: 'Voice', measures: [''] }, { id: 'P2', name: 'Piano', measures: [n('D', 5, 8, { type: 'half' }) + n('A', 4, 8, { type: 'half' })] }],
  }).replace(/<part id="P1">[\s\S]*?<\/part>/, '<part id="P1"/>');
  const followed = tabXmlFor(placeholder, { instrument: 'trichordo', partId: 'P1' });
  assert.equal(followed.sourcePartId, 'P2');
  assert.match(followed.xml, /<part id="P1"\/><part id="P2">[\s\S]*?<\/part><part id="P2-TAB3">/);
  assert.deepEqual(tabNotes(partBody(followed.xml, 'P2-TAB3')).map(x => x.midi), [74, 69]);
});

test('generated TAB: under the lead, for every key the score is transposed to', () => {
  for (const instrument of INSTRUMENTS) {
    for (let semitones = -6; semitones <= 6; semitones++) {
      const label = `demo ${instrument} ${semitones}`;
      const xml = semitones ? transposeMusicXML(demo, semitones) : demo;
      const result = tabXmlFor(xml, { instrument, partId: 'P1' }, { transposed: Boolean(semitones) });
      assert.deepEqual([result.usedExisting, result.regenerated, result.sourcePartId], [false, false, 'P1'], label);
      assert.equal(result.report.skipped, null, label);
      const tabId = result.report.tabPartId;
      assert.deepEqual(bodyPartIds(result.xml), ['P1', tabId, 'P2'], label);
      const notes = tabNotes(partBody(result.xml, tabId));
      assertValidPositions(notes, instrument, { label });
      assert.equal(notes.filter(x => !x.rest && !x.x).length, result.report.assigned, label);
      assertDurationsMatch(partBody(xml, 'P1'), partBody(result.xml, tabId), { label });
      assertBeamsBalanced(partBody(result.xml, tabId), { label });
    }
  }
  // Options reach the generator: maxFret, melodyOnly and the octave choice.
  const high = scoreXml({ parts: [{ id: 'P1', name: 'Piano', measures: [n('E', 6, 8, { type: 'half' }) + n('F', 6, 8, { type: 'half' })] }] });
  assert.equal(tabXmlFor(high, { instrument: 'trichordo', partId: 'P1' }).report.unplayable.length, 2);
  assert.equal(tabXmlFor(high, { instrument: 'trichordo', partId: 'P1', maxFret: 26 }).report.unplayable.length, 1);
  const lower = tabXmlFor(high, { instrument: 'trichordo', partId: 'P1', octaveShift: 'auto' });
  assert.equal(lower.report.octaveShift, -1);
  assert.equal(tabStatus(lower), 'An octave lower');
  const chord = scoreXml({ parts: [{ id: 'P1', name: 'Piano', measures: [n('D', 5, 16, { type: 'whole' }) + n('A', 4, 16, { chord: true, type: 'whole' })] }] });
  assert.equal(tabXmlFor(chord, { instrument: 'trichordo', partId: 'P1', melodyOnly: true }).report.notes, 1);
  // A chord of four notes, which a trichordo has to reduce.
  const four = scoreXml({ parts: [{ id: 'P1', name: 'Piano', measures: [n('D', 5, 16, { type: 'whole' }) + n('A', 4, 16, { chord: true, type: 'whole' }) + n('F', 4, 16, { chord: true, type: 'whole' }) + n('D', 4, 16, { chord: true, type: 'whole' })] }] });
  assert.equal(tabStatus(tabXmlFor(four, { instrument: 'trichordo', partId: 'P1' })), '1 chord note left out');
});

test("split grand staves: the lead 'P1/1' gets the TAB as the staff under it", () => {
  const piano = {
    id: 'P1', name: 'Piano',
    attributes: '<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef>',
    measures: [n('A', 4, 16, { staff: 1, type: 'whole' }) + '<backup><duration>16</duration></backup>' + n('D', 3, 16, { voice: 5, staff: 2, type: 'whole' })],
  };
  const xml = scoreXml({ parts: [piano] });
  assert.equal(openstandLeadPartId(xml), 'P1/1');
  const treble = tabXmlFor(xml, { instrument: 'tetrachordo', partId: 'P1/1' });
  assert.deepEqual([treble.sourcePartId, treble.report.placement, treble.report.staff], ['P1/1', 'staff', 1]);
  assert.deepEqual(tabNotes(partBody(treble.xml, 'P1')).filter(x => x.staff === 2).map(x => x.midi), [69]);
  const bass = tabXmlFor(xml, { instrument: 'tetrachordo', partId: 'P1/2' });
  assert.deepEqual([bass.sourcePartId, bass.report.staff], ['P1/2', 2]);
  assert.deepEqual(tabNotes(partBody(bass.xml, 'P1')).filter(x => x.staff === 3).map(x => x.midi), [50]);
  // A grand staff whose bass staff is empty is one score part, 'P1'.
  const single = scoreXml({ parts: [{ ...piano, measures: [n('A', 4, 16, { staff: 1, type: 'whole' }) + '<backup><duration>16</duration></backup>' + r(16, { voice: 5, staff: 2, type: 'whole' })] }] });
  assert.equal(openstandLeadPartId(single), 'P1');
  assert.equal(tabXmlFor(single, { instrument: 'tetrachordo', partId: 'P1' }).sourcePartId, 'P1');
});

test('sourcePartId names a part the score has: notes on staff 2 without <staves>, and the ids ScoreView passes', () => {
  // Notes that say <staff>2</staff> in a part that declares no <staves>: parseMusicXML keeps one part, 'P1'
  // (splitMultiStaffParts goes by <staves>), so the TAB follows the lead itself, not "another part".
  const loose = scoreXml({
    parts: [{ id: 'P1', name: 'Bouzouki', measures: [n('A', 4, 16, { staff: 1, type: 'whole' }) + '<backup><duration>16</duration></backup>' + n('D', 4, 16, { voice: 5, staff: 2, type: 'whole' })] }],
  });
  assert.deepEqual(openstandParts(loose).parts.map(p => p.id), ['P1']);
  for (const partIds of [undefined, ['P1']]) {
    const result = tabXmlFor(loose, { instrument: 'tetrachordo', partId: 'P1', partIds });
    assert.equal(result.sourcePartId, 'P1', String(partIds));
    assert.equal(tabStatus(result), 'Every note fits', String(partIds));
  }
  // A split grand staff: the ids given are the score's own.
  const grand = scoreXml({
    parts: [{
      id: 'P1', name: 'Piano',
      attributes: '<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef>',
      measures: [n('A', 4, 16, { staff: 1, type: 'whole' }) + '<backup><duration>16</duration></backup>' + n('D', 3, 16, { voice: 5, staff: 2, type: 'whole' })],
    }],
  });
  const ids = openstandParts(grand).parts.map(p => p.id);
  assert.deepEqual(ids, ['P1/1', 'P1/2']);
  assert.equal(tabXmlFor(grand, { instrument: 'tetrachordo', partId: 'P1/1', partIds: ids }).sourcePartId, 'P1/1');
  assert.equal(tabXmlFor(grand, { instrument: 'tetrachordo', partId: 'P1/2', partIds: ids }).sourcePartId, 'P1/2');
});

test('an empty lead falls back to the first staff with pitched notes, never drums or a TAB', () => {
  const xml = scoreXml({
    parts: [
      { id: 'P1', name: 'Drum Set', channel: 10, attributes: '<clef><sign>percussion</sign></clef>', measures: ['<note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>16</duration><voice>1</voice><type>whole</type></note>'] },
      { id: 'P2', name: 'Piano', measures: [r(16, { type: 'whole' })] },
      { id: 'P3', name: 'Voice', measures: [n('D', 5, 8, { type: 'half' }) + n('A', 4, 8, { type: 'half' })] },
      { id: 'P4', name: 'Bass', attributes: '<clef><sign>F</sign><line>4</line></clef>', measures: [n('D', 3, 16, { type: 'whole' })] },
    ],
  });
  for (const lead of ['P2', 'P9', null]) {
    const result = tabXmlFor(xml, { instrument: 'trichordo', partId: lead });
    assert.equal(result.sourcePartId, 'P3', `lead ${lead}`);
    assert.equal(result.report.leadPartId, lead);
    assert.deepEqual(bodyPartIds(result.xml), ['P1', 'P2', 'P3', 'P3-TAB3', 'P4']);
    assert.deepEqual(tabNotes(partBody(result.xml, 'P3-TAB3')).map(x => x.midi), [74, 69]);
  }
  const fallback = tabXmlFor(xml, { instrument: 'trichordo', partId: 'P2' });
  assert.equal(tabStatus(fallback, 'Voice'), 'TAB follows Voice');
  assert.equal(tabStatus(fallback), 'TAB follows another part');
  // A lead made only of hidden notes has nothing to show either.
  const hidden = xml.replace(r(16, { type: 'whole' }), '<note print-object="no"><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type></note>');
  assert.equal(tabXmlFor(hidden, { instrument: 'trichordo', partId: 'P2' }).sourcePartId, 'P3');
  // A TAB staff of the file is not followed.
  const tabbed = tabXmlFor(triFile.replace(/<part id="P1">[\s\S]*?<\/part>/, '<part id="P1"><measure number="1"><note><rest measure="yes"/><duration>12</duration><voice>1</voice></note></measure></part>'), { instrument: 'tetrachordo', partId: 'P1' });
  assert.equal(tabbed.report.skipped, 'no-notes');
  // Nothing to put in TAB: the score is left as it is.
  const silent = scoreXml({ parts: [{ id: 'P1', name: 'Piano', measures: [r(16, { type: 'whole' })] }] });
  const none = tabXmlFor(silent, { instrument: 'tetrachordo', partId: 'P1' });
  assert.equal(none.xml, silent);
  assert.deepEqual([none.report.skipped, none.sourcePartId, none.usedExisting, none.regenerated], ['no-notes', null, false, false]);
  assert.equal(tabStatus(none), 'No notes to write as TAB');
});

test('demo songs: the TAB follows OpenStand\'s lead, transposed or not', () => {
  // The lead is the second part, the first with chords, the first with triplets and grace notes.
  for (const title of ['letter-from-the-island', 'harbour-steps', 'copper-street']) {
    const xml = loadSongXml(title);
    const lead = openstandLeadPartId(xml);
    for (const instrument of INSTRUMENTS) {
      for (const semitones of [0, -3, 4]) {
        const label = `${title} ${instrument} ${semitones}`;
        const source = semitones ? transposeMusicXML(xml, semitones) : xml;
        const result = tabXmlFor(source, { instrument, partId: lead }, { transposed: Boolean(semitones) });
        assert.equal(result.sourcePartId, lead, label);
        const ids = bodyPartIds(result.xml);
        assert.equal(ids[ids.indexOf(lead) + 1], result.report.tabPartId, `${label}: the TAB is directly under the lead`);
        const notes = tabNotes(partBody(result.xml, result.report.tabPartId));
        assertValidPositions(notes, instrument, { label });
        assertDurationsMatch(partBody(source, lead), partBody(result.xml, result.report.tabPartId), { label });
        assertBeamsBalanced(partBody(result.xml, result.report.tabPartId), { label });
      }
    }
  }
});

test('tabStatus: the popover status line', () => {
  const report = (fields = {}) => ({ skipped: null, leadPartId: 'P1', octaveShift: 0, unplayable: [], dropped: [], ...fields });
  const result = (fields = {}, reportFields = {}) => ({ usedExisting: false, regenerated: false, sourcePartId: 'P1', report: report(reportFields), ...fields });
  assert.equal(tabStatus(null), '');
  assert.equal(tabStatus({ report: null }), '', 'TAB off');
  assert.equal(tabStatus({ error: new Error('VexFlow'), report: null }), 'TAB could not be drawn for this score');
  assert.equal(tabStatus(result({ error: new Error('VexFlow') })), 'TAB could not be drawn for this score');
  assert.equal(tabStatus(result()), 'Every note fits');
  assert.equal(tabStatus(result({ usedExisting: true })), 'TAB from the file');
  assert.equal(tabStatus(result({}, { skipped: 'no-notes' })), 'No notes to write as TAB');
  assert.equal(tabStatus(result({ regenerated: true })), 'TAB regenerated for the new key');
  assert.equal(tabStatus(result({ sourcePartId: 'P3' }), 'Voice'), 'TAB follows Voice');
  const unplayable = [{ pitch: 'C3' }, { pitch: 'B2' }, { pitch: 'A2' }];
  assert.equal(tabStatus(result({}, { octaveShift: -1, unplayable, dropped: [{ pitch: 'D4' }] })), 'An octave lower · 3 notes out of range (x) · 1 chord note left out');
  assert.equal(tabStatus(result({}, { unplayable: unplayable.slice(0, 1), dropped: [{}, {}] })), '1 note out of range (x) · 2 chord notes left out');
});

test('normalizeTabOptions: a remembered choice made safe', () => {
  assert.deepEqual(normalizeTabOptions(undefined), { ...DEFAULT_TAB_OPTIONS });
  assert.deepEqual(DEFAULT_TAB_OPTIONS, { instrument: null, melodyOnly: false, octaveShift: 0, maxFret: 24 });
  for (const value of [null, 'trichordo', 42, [], { instrument: 'baglamas' }, { instrument: 'toString' }, { instrument: 'Trichordo' }]) {
    assert.equal(normalizeTabOptions(value).instrument, null, JSON.stringify(value));
  }
  assert.deepEqual(normalizeTabOptions({ instrument: 'trichordo', melodyOnly: true, octaveShift: 'auto', maxFret: 26, partId: 'P2' }),
    { instrument: 'trichordo', melodyOnly: true, octaveShift: 'auto', maxFret: 26 });
  assert.deepEqual(normalizeTabOptions({ instrument: 'tetrachordo', melodyOnly: 'yes', octaveShift: -1, maxFret: 30 }),
    { instrument: 'tetrachordo', melodyOnly: false, octaveShift: 0, maxFret: 24 });
  for (const instrument of Object.keys(BOUZOUKI_TUNINGS)) assert.equal(normalizeTabOptions({ instrument }).instrument, instrument);
});
