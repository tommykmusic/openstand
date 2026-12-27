// The OSMD TAB timing patch, with stand-ins for the OSMD objects it touches. Its effect on real OSMD
// drawings (TAB numbers under their notes, no beam crash on duplets) is measured in a hidden Electron run.
import assert from 'node:assert/strict';
import test from 'node:test';
import { patchOsmdTabTuplets, VEXFLOW_RESOLUTION } from '../src/score/osmd-tab-patch.js';

const fraction = (numerator, denominator, whole = 0) => ({
  Numerator: numerator,
  Denominator: denominator,
  RealValue: whole + numerator / denominator,
  GetExpandedNumerator: () => whole * denominator + numerator,
});

const ticks = (numerator, denominator = 1) => ({
  numerator,
  denominator,
  simplify() {
    const gcd = (a, b) => (b ? gcd(b, a % b) : a);
    const d = gcd(this.numerator, this.denominator);
    this.numerator /= d;
    this.denominator /= d;
    return this;
  },
  value() {
    return this.numerator / this.denominator;
  },
});

function fakeOsmd() {
  const seen = [];
  const VexFlowConverter = {
    // Like OSMD 1.9.9: reverses gve.notes in place, then reads notes[0].graphicalNoteLength and the dots of all notes.
    CreateTabNote(gve) {
      const notes = gve.notes.reverse();
      seen.push({ length: gve.notes[0].graphicalNoteLength, dots: Math.max(...notes.map(n => n.numberOfDots)) });
      return { kind: 'TabNote' };
    },
  };
  class VexFlowTabMeasure {
    constructor(staffEntries) {
      this.staffEntries = staffEntries;
      this.finalized = 0;
    }
    finalizeTuplets() {
      this.finalized++;
    }
  }
  return { lib: { VexFlowConverter, VexFlowTabMeasure }, seen };
}

const note = ({ length, typeLength, dots = 0, dotsXml = 0, tuplet = false, rest = false }) => ({
  graphicalNoteLength: length,
  numberOfDots: dots,
  sourceNote: { TypeLength: typeLength, DotsXml: dotsXml, NoteTuplet: tuplet ? {} : undefined, Length: length, isRest: () => rest },
});

test('patchOsmdTabTuplets reports missing exports and patches once, through the module or its default export', () => {
  assert.equal(patchOsmdTabTuplets(null), 'missing exports');
  assert.equal(patchOsmdTabTuplets({}), 'missing exports');
  assert.equal(patchOsmdTabTuplets({ default: { VexFlowConverter: {}, VexFlowTabMeasure: class {} } }), 'missing exports');
  const { lib } = fakeOsmd();
  assert.equal(patchOsmdTabTuplets({ default: lib }), 'patched', 'the bundler puts the CommonJS exports on default');
  assert.equal(patchOsmdTabTuplets(lib), 'already patched');
  assert.equal(patchOsmdTabTuplets({ default: lib }), 'already patched');
});

test('patched CreateTabNote uses the written type and dots, then restores the notes', () => {
  const { lib, seen } = fakeOsmd();
  patchOsmdTabTuplets(lib);
  // A duplet eighth chord: real length 3/16, written eighth; the second chord note has a computed dot.
  const eighth = fraction(1, 8);
  const a = note({ length: fraction(3, 16), typeLength: eighth, tuplet: true });
  const b = note({ length: fraction(3, 16), typeLength: eighth, dots: 1, tuplet: true });
  lib.VexFlowConverter.CreateTabNote({ notes: [a, b] });
  assert.equal(seen[0].length, eighth, 'the written eighth reaches VexFlowConverter.durations, also after the reverse');
  assert.equal(seen[0].dots, 1, 'like StaveNote: the first note takes DotsXml, the others keep their own dots');
  assert.deepEqual([a.graphicalNoteLength.RealValue, b.graphicalNoteLength.RealValue, a.numberOfDots, b.numberOfDots], [3 / 16, 3 / 16, 0, 1], 'restored');

  // A dotted written quarter keeps its dot.
  const dotted = note({ length: fraction(3, 8), typeLength: fraction(1, 4), dotsXml: 1 });
  lib.VexFlowConverter.CreateTabNote({ notes: [dotted] });
  assert.deepEqual([seen[1].length.RealValue, seen[1].dots], [1 / 4, 1]);
  assert.equal(dotted.numberOfDots, 0, 'restored');

  // Notes without a written type keep OSMD's behaviour.
  const plain = note({ length: fraction(1, 4), typeLength: undefined });
  lib.VexFlowConverter.CreateTabNote({ notes: [plain] });
  assert.equal(seen[2].length.RealValue, 1 / 4);
});

test('patched CreateTabNote restores the notes when OSMD throws', () => {
  const { lib } = fakeOsmd();
  lib.VexFlowConverter.CreateTabNote = () => {
    throw new Error('VexFlow failure');
  };
  patchOsmdTabTuplets(lib);
  const a = note({ length: fraction(3, 16), typeLength: fraction(1, 8), dots: 1, tuplet: true });
  assert.throws(() => lib.VexFlowConverter.CreateTabNote({ notes: [a] }), /VexFlow failure/);
  assert.deepEqual([a.graphicalNoteLength.RealValue, a.numberOfDots], [3 / 16, 1]);
});

test('TAB tuplet notes and tuplet rests get their real length in ticks; other notes are left alone', () => {
  const { lib } = fakeOsmd();
  patchOsmdTabTuplets(lib);
  // A rounded triplet sixteenth (43/1024 of a whole, as in scores with 256 divisions per quarter).
  const tupletTicks = ticks(2048, 3);
  const tuplet = { notes: [note({ length: fraction(43, 1024), typeLength: fraction(1, 16), tuplet: true })], vfStaveNote: { getTicks: () => tupletTicks } };
  // A tuplet rest drawn as ghost notes 1/16 + 1/64: the first ghost takes what the others leave.
  const ghostTicks = [ticks(1024), ticks(256)];
  const ghosts = ghostTicks.map(t => ({ getTicks: () => t }));
  const rest = { notes: [note({ length: fraction(1, 12), typeLength: fraction(1, 16), tuplet: true, rest: true })], vfStaveNote: ghosts[0], vfGhostNotes: ghosts };
  const plainTicks = ticks(4096);
  const plain = { notes: [note({ length: fraction(1, 4), typeLength: fraction(1, 4) })], vfStaveNote: { getTicks: () => plainTicks } };
  const empty = { notes: [] };
  const measure = new lib.VexFlowTabMeasure([{ graphicalVoiceEntries: [tuplet, rest, plain, empty] }]);
  measure.finalizeTuplets();
  assert.equal(measure.finalized, 1, 'the original finalizeTuplets still runs first');
  assert.equal(tupletTicks.value(), (43 / 1024) * VEXFLOW_RESOLUTION);
  assert.ok(Math.abs(ghostTicks[0].value() + ghostTicks[1].value() - VEXFLOW_RESOLUTION / 12) < 1e-9);
  assert.equal(plainTicks.value(), 4096);
});
