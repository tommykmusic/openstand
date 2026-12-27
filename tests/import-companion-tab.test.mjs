// A file's own TAB staff is drawn, never played (src/score/companion-tab.js, used by
// parseMusicXML in src/score/import.js). parseMusicXML needs DOMParser, so the fixtures go through the
// test-side reader in tests/fixtures/tab/helpers.mjs, which reads parts the way readPart does; the
// hidden-Electron E2E (tests/e2e/tab.e2e.mjs) checks the real import on the same files.
import assert from 'node:assert/strict';
import test from 'node:test';
import { dropCompanionTab } from '../src/score/companion-tab.js';
import { splitMultiStaffParts, classifyScoreParts } from '../src/score/import.js';
import { loadFixture, rawParts } from './fixtures/tab/helpers.mjs';

// A part as readPart returns it: bars of notes { offset, at, midi, staff, tab, grace, instrument }.
const note = (offset, midi, { staff = 1, tab = false, grace = false, instrument = 'bouzouki' } = {}) =>
  ({ offset, at: offset, midi, staff, tab, grace, instrument, duration: grace ? 0 : 1 });
const part = (id, bars, { staves = 1, clef = 'G', staffClefs = { 1: clef }, name = id, instrument = 'bouzouki' } = {}) =>
  ({ id, name, instrument, clef, staffClefs, staves, measures: bars.map((notes) => ({ notes })) });
const tune = [[62, 60, 57, 53], [55, 57, 62, 62]];
const notation = (staff = 1) => tune.map((bar) => bar.map((midi, i) => note(i, midi, { staff })));
const tabOf = (staff, shift = 0) => tune.map((bar) => bar.map((midi, i) => note(i, midi + shift, { staff, tab: true })));
const notes = (p) => p.measures.flatMap((bar) => bar.notes);

test('a TAB staff linked to the notation staff of its part plays nothing; the part stays one part', () => {
  const bouzouki = part('P1', notation(1).map((bar, i) => [...bar, ...tabOf(2)[i]]), { staves: 2, staffClefs: { 1: 'G', 2: 'TAB' } });
  const bass = part('P2', [[note(0, 41)], [note(0, 43)]], { clef: 'F', instrument: 'bass' });
  const kept = dropCompanionTab([bouzouki, bass]);
  assert.deepEqual(kept.map((p) => p.id), ['P1', 'P2']);
  assert.deepEqual(notes(kept[0]).map((n) => n.staff), Array(8).fill(1));
  assert.equal(kept[1], bass, 'a part without TAB is passed on as it is');
  assert.deepEqual(splitMultiStaffParts(kept).map((p) => p.id), ['P1', 'P2'], 'no TAB part split off');
});

test('a TAB part of its own that repeats the notation part plays in no part', () => {
  const kept = dropCompanionTab([part('P1', notation()), part('P2', tabOf(1), { clef: 'TAB' })]);
  assert.deepEqual(kept.map((p) => p.id), ['P1']);
  // An octave apart it is a part of its own (a bass doubling the piano's left hand): it keeps playing.
  const octave = [part('P1', notation()), part('P2', tabOf(1, -12), { clef: 'TAB' })];
  assert.equal(dropCompanionTab(octave), octave);
});

test('a TAB staff beside notation in one part repeats it an octave apart too, and any part at the same pitch', () => {
  // Written an octave lower than its notation staff, as a TAB for a lower tuning may be: still the tune.
  const bouzouki = part('P1', notation(1).map((bar, i) => [...bar, ...tabOf(2, -12)[i]]), { staves: 2, staffClefs: { 1: 'G', 2: 'TAB' } });
  assert.deepEqual(notes(dropCompanionTab([bouzouki])[0]).map((n) => n.staff), Array(8).fill(1));
  // Its notation staff plays something else, and the TAB repeats the voice part note for note.
  const own = [[note(0, 40), note(2, 47)], [note(0, 45), note(2, 52)]];
  const guitar = part('P1', own.map((bar, i) => [...bar, ...tabOf(2)[i]]), { staves: 2, staffClefs: { 1: 'G', 2: 'TAB' } });
  const [kept] = dropCompanionTab([guitar, part('P2', notation(), { instrument: 'vocal' })]);
  assert.deepEqual(notes(kept).map((n) => n.midi), [40, 47, 45, 52]);
  // The same TAB an octave below the voice part is music of its own beside that notation staff.
  const lower = part('P1', own.map((bar, i) => [...bar, ...tabOf(2, -12)[i]]), { staves: 2, staffClefs: { 1: 'G', 2: 'TAB' } });
  const parts = [lower, part('P2', notation(), { instrument: 'vocal' })];
  assert.equal(dropCompanionTab(parts), parts);
});

test('a TAB with music of its own keeps playing, and so does a file that is only TAB', () => {
  const only = [part('P1', tabOf(1), { clef: 'TAB' })];
  assert.equal(dropCompanionTab(only), only);
  const guitar = part('P2', [[note(0, 40, { tab: true }), note(2, 47, { tab: true })], [note(0, 45, { tab: true }), note(2, 52, { tab: true })]], { clef: 'TAB' });
  const parts = [part('P1', notation()), guitar];
  assert.equal(dropCompanionTab(parts), parts, 'none of the guitar notes sounds with the tune');
  // Under half of the TAB notes repeat the tune: it is music of its own.
  const some = part('P2', tune.map((bar, b) => bar.map((midi, i) => note(i, b === 0 && i === 0 ? midi : midi + 1, { tab: true }))), { clef: 'TAB' });
  assert.deepEqual(dropCompanionTab([part('P1', notation()), some]).map((p) => p.id), ['P1', 'P2']);
  // Half or more is enough: a TAB that leaves out a few notes of the tune, or adds a few, still repeats it.
  const most = part('P2', tune.map((bar, b) => bar.map((midi, i) => note(i, b === 1 && i === 3 ? midi + 1 : midi, { tab: true }))), { clef: 'TAB' });
  assert.deepEqual(dropCompanionTab([part('P1', notation()), most]).map((p) => p.id), ['P1']);
});

test('grace notes, drums and rests do not decide; the grace notes of a silent TAB go with it', () => {
  const tabBars = tabOf(2).map((bar, i) => (i === 0 ? [note(0, 64, { staff: 2, tab: true, grace: true }), ...bar] : bar));
  const bouzouki = part('P1', notation(1).map((bar, i) => [...bar, ...tabBars[i]]), { staves: 2, staffClefs: { 1: 'G', 2: 'TAB' } });
  const drums = part('P3', [[note(0, 35, { instrument: 'drums' })], []], { clef: 'percussion', instrument: 'drums' });
  const kept = dropCompanionTab([bouzouki, drums]);
  assert.deepEqual(notes(kept[0]).filter((n) => n.tab), []);
  assert.equal(kept[1], drums);
  // A part that holds only rests (no notes at all) stays, as before.
  const empty = part('P4', [[], []]);
  assert.ok(dropCompanionTab([part('P1', notation()), part('P2', tabOf(1), { clef: 'TAB' }), empty]).includes(empty));
});

test('a part whose first staff is the TAB takes the clef of the staff that still plays', () => {
  const bars = notation(2).map((bar, i) => [...tabOf(1)[i], ...bar]);
  const [kept] = dropCompanionTab([part('P1', bars, { staves: 2, clef: 'TAB', staffClefs: { 1: 'TAB', 2: 'G' } })]);
  assert.equal(kept.clef, 'G');
  assert.deepEqual(notes(kept).map((n) => n.staff), Array(8).fill(2));
});

test('the TAB fixtures: the TAB staff and the TAB part play nothing and have no part sound of their own', () => {
  const tetra = classifyScoreParts(splitMultiStaffParts(dropCompanionTab(rawParts(loadFixture('tetrachordo-tab.musicxml')))));
  assert.deepEqual(tetra.parts.map((p) => [p.id, p.displayName]), [['P1', 'Bouzouki (Lead)'], ['P2', 'Bass']]);
  assert.equal(tetra.leadPartId, 'P1');
  const tri = classifyScoreParts(splitMultiStaffParts(dropCompanionTab(rawParts(loadFixture('trichordo-tab.musicxml')))));
  assert.deepEqual(tri.parts.map((p) => [p.id, p.displayName]), [['P1', 'Bouzouki']]);
  // Before the fix these were ['P1/1', 'P1/2', 'P2'] and ['P1', 'P2']: the TAB doubled the melody.
  const raw = rawParts(loadFixture('tetrachordo-tab.musicxml'));
  assert.ok(notes(raw[0]).some((n) => n.tab), 'the reader marks the notes of the TAB staff');
  assert.ok(notes(dropCompanionTab(raw)[0]).every((n) => !n.tab));
  // As readPart does, the reader takes the clef sign in any case: <sign>tab</sign> is a TAB staff too.
  const lower = rawParts(loadFixture('tetrachordo-tab.musicxml').replace(/<sign>TAB<\/sign>/g, '<sign>tab</sign>'));
  assert.deepEqual(notes(lower[0]).map((n) => n.tab), notes(raw[0]).map((n) => n.tab));
});
