// The OSMD ending-label patch (src/score/osmd-volta-patch.js), with stand-ins for the MusicXML
// document and the OSMD objects it touches. Its effect on a real OSMD drawing (an ending for passes 1
// and 2 reads "1, 2" over its bracket) is checked in the built app by tests/e2e/repeats.e2e.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { endingLabels, labelEndings, patchOsmdVoltaLabels } from '../src/score/osmd-volta-patch.js';

// A partwise document: parts of measures, each measure the endings on its barlines ([type, number]).
function documentOf(parts) {
  const node = (localName, attributes = {}, children = []) => ({
    localName,
    children,
    getAttribute: (name) => attributes[name] ?? null,
    getElementsByTagName: (tag) => children.flatMap((child) => [...(child.localName === tag ? [child] : []), ...child.getElementsByTagName(tag)]),
  });
  const measure = (endings) =>
    node('measure', {}, [node('barline', { location: 'left' }, endings.map(([type, number]) => node('ending', { type, number })))]);
  const root = node('score-partwise', {}, parts.map((measures) => node('part', {}, [node('print'), ...measures.map(measure)])));
  return { getElementsByTagName: root.getElementsByTagName };
}

test('an ending for several passes gets a label with each of them; one for one pass keeps OSMD’s', () => {
  const doc = documentOf([
    [[], [['start', '1']], [['stop', '1'], ['start', '2']], [['start', '1,2']], [['start', '3, 4 ']], [['stop', '1, 2']]],
    [[], [], [], [['start', '1,2']], [], [['start', '2 3']]],
  ]);
  assert.deepEqual([...endingLabels(doc)], [[3, '1, 2'], [4, '3, 4'], [5, '2, 3']]);
  assert.deepEqual([...endingLabels(null)], []);
});

test('the labels go on the loaded sheet’s measures, and a sheet loaded again loses old ones', () => {
  const sheet = { SourceMeasures: [{}, { openstandEndingLabel: 'old' }, {}] };
  labelEndings(sheet, new Map([[2, '1, 2']]));
  assert.deepEqual(sheet.SourceMeasures, [{}, {}, { openstandEndingLabel: '1, 2' }]);
  labelEndings(null, new Map([[0, '1, 2']])); // nothing loaded: nothing to label
});

// Like OSMD 1.9.9: addVolta draws the first ending index it read over the bracket.
function fakeOsmd() {
  const drawn = [];
  class Stave {
    setVoltaType(type, number, y) {
      drawn.push({ type, number, y });
      return this;
    }
  }
  class VexFlowMeasure {
    constructor(label) {
      this.stave = new Stave();
      this.parentSourceMeasure = label ? { openstandEndingLabel: label } : {};
    }
    addVolta(instruction) {
      this.stave.setVoltaType(2, instruction.endingIndices[0], -10);
    }
  }
  return { module: { default: { VexFlowMeasure } }, VexFlowMeasure, drawn };
}

test('a patched OSMD draws the label over the bracket of a measure that has one, its own number elsewhere', () => {
  const { module, VexFlowMeasure, drawn } = fakeOsmd();
  assert.equal(patchOsmdVoltaLabels(module), 'patched');
  assert.equal(patchOsmdVoltaLabels(module), 'already patched');
  const labelled = new VexFlowMeasure('1, 2');
  labelled.addVolta({ endingIndices: [1] });
  new VexFlowMeasure(null).addVolta({ endingIndices: [2] });
  assert.deepEqual(drawn, [
    { type: 2, number: '1, 2', y: -10 },
    { type: 2, number: 2, y: -10 },
  ]);
  // The stave is left as it was: the next bracket on it is drawn by VexFlow's own method.
  assert.equal(Object.hasOwn(labelled.stave, 'setVoltaType'), false);
});

test('another OSMD build is left alone', () => {
  assert.equal(patchOsmdVoltaLabels({}), 'missing exports');
  assert.equal(patchOsmdVoltaLabels(null), 'missing exports');
  assert.equal(patchOsmdVoltaLabels({ VexFlowMeasure: class {} }), 'missing exports');
});
