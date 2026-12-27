// Repeats and endings (src/score/repeats.js): the order a score's measures play in, the positions
// that come with it, and Sounds and Sync score following it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  alignToPlayOrder,
  barlineMarks,
  endingNumbers,
  hasRepeats,
  loopSpan,
  measureStartBeat,
  mergeMarks,
  notatedPosition,
  playOrder,
  playOrderOf,
} from '../src/score/repeats.js';
import { Transport } from '../src/transport.js';
import { SyncSession, parseSyncSession } from '../src/practice/quick-sync.js';
import { measureTime } from '../src/practice/timeline.js';

const blank = () => ({ forward: false, backward: false, times: 0, starts: [], stops: [] });
const marksFor = (count, given = {}) => Array.from({ length: count }, (_, i) => ({ ...blank(), ...given[i] }));
// "1 2 3 1·2 2·2 4·2 5": measures as the score numbers them, with the pass after a dot.
const orderText = (order) => order.map((entry) => entry.measure + 1 + (entry.pass > 1 ? '·' + entry.pass : '')).join(' ');
const play = (count, given) => orderText(playOrder(marksFor(count, given), count));

// A score of 4/4 measures with these marks, as parseMusicXML builds it: measures in the score's own
// beats, playOrder (and totalBeats) in performance beats.
function scoreWith(count, given = {}) {
  const measures = Array.from({ length: count }, (_, index) => ({
    index, label: String(index + 1), startBeat: index * 4, beats: 4, nominalBeats: 4, pickup: false, timeSignature: '4/4',
  }));
  let at = 0;
  const order = playOrder(marksFor(count, given), count).map(({ measure, pass }, index) => {
    const entry = { ...measures[measure], index, measure, pass, startBeat: at };
    at += 4;
    return entry;
  });
  return { measures, playOrder: order, totalBeats: at, notatedBeats: count * 4, parts: [{ id: 'P1', instrument: 'piano' }], tempos: [{ beat: 0, bpm: 120 }], events: [] };
}
// Nine Lanterns: a start repeat at bar 9, an end repeat at bar 32, a final bar 33.
const lanterns = () => scoreWith(33, { 8: { forward: true }, 31: { backward: true } });
const withEndings = () => scoreWith(6, {
  0: { forward: true },
  2: { starts: [[1]], stops: [[1]], backward: true },
  3: { starts: [[2]], stops: [[2]] },
});

test('a score without a backward repeat plays straight through', () => {
  assert.equal(play(4), '1 2 3 4');
  assert.equal(play(4, { 1: { forward: true } }), '1 2 3 4');
  // Endings with no repeat to go with them: every measure plays, so no music is lost.
  assert.equal(play(4, { 1: { starts: [[1]], stops: [[1]] }, 2: { starts: [[2]], stops: [[2]] } }), '1 2 3 4');
});

test('a repeat plays twice and then goes on (Nine Lanterns: bars 9 to 32 twice, then 33)', () => {
  const score = lanterns();
  assert.equal(score.playOrder.length, 8 + 24 + 24 + 1);
  const text = orderText(score.playOrder);
  assert.ok(text.startsWith('1 2 3 4 5 6 7 8 9 10'));
  assert.ok(text.includes(' 31 32 9·2 10·2 '));
  assert.ok(text.endsWith(' 31·2 32·2 33'));
  assert.equal(score.totalBeats, 57 * 4);
  assert.ok(hasRepeats(score));
  assert.ok(!hasRepeats(scoreWith(4)));
});

test('1st and 2nd endings play on their own passes', () => {
  assert.equal(orderText(withEndings().playOrder), '1 2 3 1·2 2·2 4·2 5 6');
  // Endings that name three passes make the repeat play three times.
  assert.equal(play(3, { 0: { forward: true }, 1: { starts: [[1, 2]], stops: [[1, 2]], backward: true }, 2: { starts: [[3]], stops: [[3]] } }), '1 2 1·2 2·2 1·3 3·3');
  // 1st and 2nd endings that both repeat, then a 3rd.
  assert.equal(play(5, {
    0: { forward: true },
    1: { starts: [[1]], stops: [[1]], backward: true },
    2: { starts: [[2]], stops: [[2]], backward: true },
    3: { starts: [[3]], stops: [[3]] },
  }), '1 2 1·2 3·2 1·3 4·3 5');
  // An ending without a stop runs to its backward repeat.
  assert.equal(play(4, { 0: { forward: true }, 1: { starts: [[1]] }, 2: { backward: true }, 3: { starts: [[2]] } }), '1 2 3 1·2 4·2');
});

test('times, and a backward repeat without its forward one', () => {
  assert.equal(play(3, { 0: { forward: true }, 1: { backward: true, times: 3 } }), '1 2 1·2 2·2 1·3 2·3 3');
  // Back to the start of the score...
  assert.equal(play(4, { 2: { backward: true } }), '1 2 3 1·2 2·2 3·2 4');
  // ...or, after another repeat, to the measure after it.
  assert.equal(play(5, { 0: { forward: true }, 1: { backward: true }, 3: { backward: true } }), '1 2 1·2 2·2 3 4 3·2 4·2 5');
  // A second forward repeat before the backward one is where the repeat goes back to.
  assert.equal(play(4, { 0: { forward: true }, 1: { forward: true }, 2: { backward: true } }), '1 2 3 2·2 3·2 4');
});

test('barlineMarks reads repeats and endings, wherever an exporter put them', () => {
  const el = (localName, attributes = {}, children = []) => ({ localName, children, getAttribute: (name) => attributes[name] ?? null });
  const measure = el('measure', {}, [
    el('barline', { location: 'left' }, [el('repeat', { direction: 'forward' }), el('ending', { number: '1, 2', type: 'start' })]),
    el('note'),
    el('barline', { location: 'right' }, [el('bar-style'), el('ending', { number: '1,2', type: 'stop' }), el('repeat', { direction: 'backward', times: '3' })]),
  ]);
  assert.deepEqual(barlineMarks(measure), { forward: true, backward: true, times: 3, starts: [[1, 2]], stops: [[1, 2]], forwardAfter: false, backwardBefore: false, timesBefore: 0 });
  const misplaced = el('measure', {}, [
    el('barline', { location: 'right' }, [el('repeat', { direction: 'forward' })]),
    el('barline', { location: 'left' }, [el('repeat', { direction: 'backward', times: '3' })]),
  ]);
  const read = barlineMarks(misplaced);
  assert.equal(read.forwardAfter, true);
  assert.equal(read.backwardBefore, true);
  assert.equal(read.timesBefore, 3);
  assert.equal(read.backward, false);
  // A barline without a location is a right one, as MusicXML has it.
  const plain = barlineMarks(el('measure', {}, [el('note'), el('barline', {}, [el('repeat', { direction: 'backward' })])]));
  assert.equal(plain.backward, true);
  assert.equal(plain.backwardBefore, false);
  assert.deepEqual(endingNumbers('1. 2.'), [1, 2]);
  assert.deepEqual(endingNumbers(''), []);
  // Every part's marks together: a repeat any part has, each ending once, misplaced ones moved.
  const merged = mergeMarks([
    [{ ...blank(), starts: [[1]] }, { ...blank(), forwardAfter: true }, blank()],
    [{ ...blank(), starts: [[1]] }, blank(), { ...blank(), backwardBefore: true }],
  ], 3);
  assert.deepEqual(merged[0].starts, [[1]]);
  assert.equal(merged[1].backward, true);
  assert.equal(merged[2].forward, true);
});

test('a loop plays its measures as the music does', () => {
  const score = lanterns();
  // Bars 9 to 32: the repeated passage once.
  assert.deepEqual(loopSpan(score, 8, 31), [32, 128]);
  // Bars 10 to 12: in the first pass (both are the same music).
  assert.deepEqual(loopSpan(score, 9, 11), [36, 48]);
  // Bars 30 to 33: the end of the second pass and the last bar, not both passes.
  assert.deepEqual(loopSpan(score, 29, 32), [53 * 4, 57 * 4]);
  const endings = withEndings();
  // Bars 1 to 4: through the 1st ending and back to the 2nd.
  assert.deepEqual(loopSpan(endings, 0, 3), [0, 24]);
  // Bars 2 to 4: the 1st ending, the repeat, the 2nd.
  assert.deepEqual(loopSpan(endings, 1, 3), [4, 24]);
  assert.deepEqual(loopSpan(endings, 3, 4), [20, 28]);
  assert.deepEqual(loopSpan(scoreWith(4), 1, 2), [4, 12]);
});

test('a jump to a measure that plays twice lands in the pass nearest the cursor, or in the loop', () => {
  const score = lanterns();
  assert.equal(measureStartBeat(score, 11, 0), 44);
  // From bar 20 of the second pass, bar 12 is the second pass's.
  assert.equal(measureStartBeat(score, 11, (8 + 24 + 11) * 4), (8 + 24 + 3) * 4);
  assert.equal(measureStartBeat(score, 11, (8 + 24 + 11) * 4, [32, 128]), 44);
  assert.equal(measureStartBeat(score, 32, 0), 56 * 4);
});

test('a measure tapped ahead in the pass that plays stays in that pass, however far ahead', () => {
  const score = lanterns();
  const start = (measure, pass = 1) => score.playOrder.find((entry) => entry.measure === measure && entry.pass === pass).startBeat;
  assert.equal(measureStartBeat(score, 31, start(19, 2)), start(31, 2)); // as near in pass 1, back in time
  assert.equal(measureStartBeat(score, 29, start(9, 2)), start(29, 2));
  assert.equal(measureStartBeat(score, 31, start(8, 2) + 1), start(31, 2));
  assert.equal(measureStartBeat(score, 19, start(32)), start(19, 2));
  assert.equal(measureStartBeat(score, 19, start(4)), start(19));
  assert.equal(measureStartBeat(score, 9, start(29)), start(9, 2)); // a tap behind keeps the nearest pass
  assert.equal(measureStartBeat(score, 29, start(9, 2), [32, 128]), start(29)); // the loop's pass first
  // |: 1 2 3 4 [1. 5 :|] [2. 6] 7: from bar 1 of the second pass, bar 4 is that pass's, which goes on to
  // the 2nd ending (the nearest, the first pass's, would play the 1st ending and the repeat again).
  const endings = scoreWith(7, { 0: { forward: true }, 4: { starts: [[1]], stops: [[1]], backward: true }, 5: { starts: [[2]], stops: [[2]] } });
  assert.equal(orderText(endings.playOrder), '1 2 3 4 5 1·2 2·2 3·2 4·2 6·2 7');
  assert.equal(measureStartBeat(endings, 3, 5 * 4), 8 * 4);
});

test('a measure tapped behind in the pass that plays goes to its nearest pass, not on to a later one', () => {
  const score = lanterns();
  const start = (measure, pass = 1) => score.playOrder.find((entry) => entry.measure === measure && entry.pass === pass).startBeat;
  // From bar 20 of the first pass, the pass that plays runs on to bar 32, where the music goes back:
  // bar 10 is behind it, so its nearest pass is taken, the first (10 bars back), not the second (14 on).
  assert.equal(measureStartBeat(score, 9, start(19)), start(9));
});

test('a performance beat shows as the printed measure and the beat in it', () => {
  const score = lanterns();
  assert.deepEqual(notatedPosition(score, 128 + 2.5), { index: 8, pass: 2, beat: 34.5, offset: 2.5 });
  assert.deepEqual(notatedPosition(score, 0), { index: 0, pass: 1, beat: 0, offset: 0 });
  assert.equal(notatedPosition(score, 57 * 4).index, 32);
  // A score made without a play order plays straight.
  const plain = { measures: [{ startBeat: 0, beats: 4 }, { startBeat: 4, beats: 3 }] };
  assert.equal(playOrderOf(plain).length, 2);
  assert.deepEqual(notatedPosition(plain, 5), { index: 1, pass: 1, beat: 5, offset: 1 });
});

test('marks numbered as printed go into the play order in time order', () => {
  const order = lanterns().playOrder;
  const printed = [...Array.from({ length: 32 }, (_, bar) => bar), 8, 9, 32];
  const aligned = alignToPlayOrder(printed.map((bar, i) => ({ t: i, bar })), order);
  assert.deepEqual(aligned.slice(30).map((mark) => mark.bar), [30, 31, 32, 33, 56]);
  // The tune played again from the top: the first pass again.
  assert.deepEqual(alignToPlayOrder([{ t: 0, bar: 32 }, { t: 1, bar: 0 }], order).map((mark) => mark.bar), [56, 0]);
});

test('Sounds plays a repeat: its clicks, bar, beat and loop follow the play order', () => {
  const audio = { now: 0, start: async () => {}, stop() {}, note() {}, click() {} };
  const player = new Transport(audio, () => {});
  player.setScore(scoreWith(4, { 0: { forward: true }, 1: { backward: true } })); // 1 2 1·2 2·2 3 4
  assert.equal(player.clicks.length, 6 * 4);
  player.seek(9);
  assert.equal(player.playIndex(), 2);
  assert.equal(player.measureIndex(), 0);
  assert.deepEqual(player.beatInMeasure(), { pulse: 2, total: 4 });
  player.first = 1;
  player.last = 2;
  player.loop = true;
  // Bars 2 and 3: from the second pass of bar 2 into bar 3.
  assert.deepEqual(player.bounds(), [12, 20]);
  player.loop = false;
  assert.deepEqual(player.bounds(), [0, 24]);
});

test('Sync score on a score with repeats: taps follow the play order and keep their passes', () => {
  const order = scoreWith(4, { 0: { forward: true }, 1: { backward: true } }).playOrder; // 1 2 1·2 2·2 3 4
  const session = new SyncSession(order);
  for (const t of [1, 3, 5, 7, 9]) session.tap(t);
  assert.deepEqual(session.marks.map((mark) => mark.bar), [0, 1, 2, 3, 4]);
  assert.equal(session.measureCount, 3);
  // Bar 1 tapped on the score at 7.5 s: the pass whose start is nearest, its second (at 5 s).
  session.pickMeasure(0, 7.5);
  assert.equal(session.picked, 2);
  session.pickMeasure(1, 1.5);
  assert.equal(session.picked, 1);
  // A tap on bar 1 at 4 s (bar 2's first pass): its second pass, at 5 s, the nearest (seekBar in
  // main.js: measureTime over the bar lines numbered as printed).
  const printedLines = session.barLines().map((line) => (line.bar === null ? line : { ...line, bar: order[line.bar].measure }));
  assert.equal(measureTime(printedLines, 0, 4), 5);
  // Stored by pass (v 2); a sync stored before (v 1, measures as printed) is placed in the order.
  const stored = JSON.parse(session.serialize());
  assert.equal(stored.v, 2);
  assert.deepEqual(stored.marks.map(([, bar]) => bar), [0, 1, 2, 3, 4]);
  const old = JSON.stringify({ v: 1, marks: [[1, 0], [3, 1], [5, 0], [7, 1], [9, 2]] });
  assert.deepEqual(parseSyncSession(old, order.length, order).anchors.map((mark) => mark.bar), [0, 1, 2, 3, 4]);
  // A score that plays straight keeps version 1.
  const plain = new SyncSession(scoreWith(3).playOrder);
  plain.tap(1);
  plain.tap(3);
  assert.equal(JSON.parse(plain.serialize()).v, 1);
});
