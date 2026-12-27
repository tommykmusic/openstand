// The repeat model (src/score/repeats.js) on the structures real scores write, written well and
// written wrongly: every measure plays at least once, each repeat is taken where its marks say,
// and the tempo map (performanceTempos in src/score/import.js) follows the measures that play.
import test from 'node:test';
import assert from 'node:assert/strict';
import { alignToPlayOrder, barlineMarks, mergeMarks, playOrder } from '../src/score/repeats.js';
import { performanceTempos } from '../src/score/import.js';

const blank = () => ({ forward: false, backward: false, times: 0, starts: [], stops: [] });
const marksFor = (count, given = {}) => Array.from({ length: count }, (_, i) => ({ ...blank(), ...given[i] }));
// "1 2 3 1·2 2·2 4·2 5": measures as the score numbers them, with the pass after a dot.
const orderText = (order) => order.map((entry) => entry.measure + 1 + (entry.pass > 1 ? '·' + entry.pass : '')).join(' ');
const play = (count, given) => orderText(playOrder(marksFor(count, given), count));
// An ending on one measure, and one from a measure to a later one.
const ending = (numbers, more = {}) => ({ starts: [numbers], stops: [numbers], ...more });

// Measures from MusicXML-like elements, read as import.js reads them.
const el = (localName, attributes = {}, children = []) => ({ localName, children, getAttribute: (name) => attributes[name] ?? null });
const fromBarlines = (measures) => orderText(playOrder(mergeMarks([measures.map((children) => barlineMarks(el('measure', {}, children)))], measures.length), measures.length));
const forward = (location = 'left') => el('barline', { location }, [el('repeat', { direction: 'forward' })]);
const backward = (attributes = {}, times = null) => el('barline', attributes, [el('bar-style'), el('repeat', times ? { direction: 'backward', times } : { direction: 'backward' })]);

test('a barline without a location is a right one: its backward repeat closes its own measure', () => {
  // |: 1 2 3 :| 4, the end repeat written <barline> with no location, as MusicXML allows.
  assert.equal(fromBarlines([[forward(), el('note')], [el('note')], [el('note'), backward()], [el('note')]]), '1 2 3 1·2 2·2 3·2 4');
  // A left one closes the measure before.
  assert.equal(fromBarlines([[forward(), el('note')], [el('note')], [el('note')], [backward({ location: 'left' }), el('note')]]), '1 2 3 1·2 2·2 3·2 4');
});

test('a backward repeat on a left barline keeps its times', () => {
  assert.equal(fromBarlines([[forward()], [], [], [backward({ location: 'left' }, '3')]]), '1 2 3 1·2 2·2 3·2 1·3 2·3 3·3 4');
});

test('a repeat that starts on the previous repeat\'s 2nd ending is taken', () => {
  // |:1 [1. 2 :|] [2. |:3] 4 :| 5 6
  assert.equal(play(6, { 0: { forward: true }, 1: ending([1], { backward: true }), 2: ending([2], { forward: true }), 3: { backward: true } }), '1 2 1·2 3 4 3·2 4·2 5 6');
  // ...with three passes.
  assert.equal(play(5, { 0: { forward: true }, 1: ending([1], { backward: true }), 2: ending([2], { forward: true }), 3: { backward: true, times: 3 } }), '1 2 1·2 3 4 3·2 4·2 3·3 4·3 5');
  // ...with endings of its own.
  assert.equal(play(5, { 0: { forward: true }, 1: ending([1], { backward: true }), 2: ending([2], { forward: true }), 3: ending([1], { backward: true }), 4: ending([2]) }), '1 2 1·2 3 4 3·2 5·2');
  // Without a forward repeat: back to the measure after the previous backward repeat, the 2nd ending.
  assert.equal(play(5, { 0: { forward: true }, 1: ending([1], { backward: true }), 2: ending([2]), 3: { backward: true } }), '1 2 1·2 3 4 3·2 4·2 5');
  // ...and ending inside it, its |: written on the 2nd ending: |:1 [1. 2 :|] [2. |:3 :|] 4. The :| goes
  // back to that |:, not to bar 1 for a third time.
  assert.equal(play(4, { 0: { forward: true }, 1: ending([1], { backward: true }), 2: ending([2], { forward: true, backward: true }) }), '1 2 1·2 3 3·2 4');
  // |:1 [1. 2 :|] [2. |:3 4 :|] 5
  assert.equal(play(5, { 0: { forward: true }, 1: ending([1], { backward: true }), 2: { starts: [[2]], forward: true }, 3: { stops: [[2]], backward: true } }), '1 2 1·2 3 4 3·2 4·2 5');
  // With a 3rd ending after it, the music can only go back with the first repeat: |:1 [1. 2 :|] [2. |:3 :|] [3. 4] 5
  assert.equal(play(5, { 0: { forward: true }, 1: ending([1], { backward: true }), 2: ending([2], { forward: true, backward: true }), 3: ending([3]) }), '1 2 1·2 3·2 1·3 4·3 5');
  // Opening inside a 2nd ending two measures long: |: 1 [1. 2 :|] [2. 3 |: 4] 5 6 :| 7
  assert.equal(play(7, { 0: { forward: true }, 1: ending([1], { backward: true }), 2: { starts: [[2]] }, 3: { forward: true, stops: [[2]] }, 5: { backward: true } }), '1 2 1·2 3·2 4 5 6 4·2 5·2 6·2 7');
  // |:5 [1. 8 :|] |:[2. 9] ... [1. 11 :|] [2. 12] 13
  assert.equal(play(13, { 4: { forward: true }, 7: ending([1], { backward: true }), 8: ending([2], { forward: true }), 10: ending([1], { backward: true }), 11: ending([2]) }),
    '1 2 3 4 5 6 7 8 5·2 6·2 7·2 9 10 11 9·2 10·2 12·2 13');
  // |:4 [1. 10 11 :|] |:[2. 12] [1. 13 :|] [2. 14] |:15 [1. 16 :|] [2. 17]. Each ending goes
  // with one repeat, so the second repeat's 1st ending (13) plays.
  assert.equal(play(17, {
    3: { forward: true }, 9: { starts: [[1]] }, 10: { backward: true, stops: [[1]] },
    11: ending([2], { forward: true }), 12: ending([1], { backward: true }), 13: ending([2]),
    14: { forward: true }, 15: ending([1], { backward: true }), 16: ending([2]),
  }), '1 2 3 4 5 6 7 8 9 10 11 4·2 5·2 6·2 7·2 8·2 9·2 12 13 12·2 14·2 15 16 15·2 17·2');
});

test('a repeat opened on a 2nd ending keeps its own :| when the bracket after it names no later pass', () => {
  // |:1 [1. 2 :|] [2. |:3 :|] [2. 4] 5: the 2nd ending drawn as two brackets. The second names no later
  // pass than the first, so it is no 3rd ending: the :| goes back to its own |: on bar 3, not to bar 1
  // for a third time.
  assert.equal(play(5, { 0: { forward: true }, 1: ending([1], { backward: true }), 2: ending([2], { forward: true, backward: true }), 3: ending([2]) }), '1 2 1·2 3 3·2 4·2 5');
  // ...the repeat two measures long: |:1 [1. 2 :|] [2. |:3 4 :|] [2. 5] 6
  assert.equal(play(6, { 0: { forward: true }, 1: ending([1], { backward: true }), 2: { starts: [[2]], forward: true }, 3: { stops: [[2]], backward: true }, 4: ending([2]) }), '1 2 1·2 3 4 3·2 4·2 5·2 6');
});

test('a repeat whose first measure is its 1st ending keeps that ending', () => {
  // |: 1 [1. 2 :|] [2. 3] |:[1. 4 :|] [2. 5] 6
  assert.equal(play(6, { 0: { forward: true }, 1: ending([1], { backward: true }), 2: ending([2]), 3: ending([1], { forward: true, backward: true }), 4: ending([2]) }),
    '1 2 1·2 3·2 4 5·2 6');
  // |: 1 :| [1. 2 :|] [2. 3]: without a forward repeat, the second goes back to the measure after the first.
  assert.equal(play(3, { 0: { forward: true, backward: true }, 1: ending([1], { backward: true }), 2: ending([2]) }), '1 1·2 2 3·2');
});

test('a bracket on a repeat\'s first measure that the repeat before never reaches is the new repeat\'s', () => {
  // |:1 [1. 2 :|] [2. 3 :|] [3. 4] |:[2. 5] 6 :| 7: pass 2 of the first repeat goes back in bar 3.
  assert.equal(play(7, { 0: { forward: true }, 1: ending([1], { backward: true }), 2: ending([2], { backward: true }), 3: ending([3]), 4: ending([2], { forward: true }), 5: { backward: true } }), '1 2 1·2 3·2 1·3 4·3 6 5·2 6·2 7');
  // |:1 [1,2. 2 :|] [3. 3] |:[2. 4] 5 :| 6
  assert.equal(play(6, { 0: { forward: true }, 1: ending([1, 2], { backward: true }), 2: ending([3]), 3: ending([2], { forward: true }), 4: { backward: true } }), '1 2 1·2 2·2 1·3 3·3 5 4·2 5·2 6');
});

test('a bracket on a repeat\'s first measure that the repeat before reaches stays with it, as MuseScore plays it', () => {
  // |:1 [1. 2 :|] [2. 3] |:[2. 4] 5 :| 6: the "2." goes on from the first repeat's 2nd ending.
  assert.equal(play(6, { 0: { forward: true }, 1: ending([1], { backward: true }), 2: ending([2]), 3: ending([2], { forward: true }), 4: { backward: true } }), '1 2 1·2 3·2 4 5 4·2 5·2 6');
  assert.equal(play(8, { 0: { forward: true }, 1: ending([1, 2], { backward: true }), 2: ending([3]), 3: ending([3], { forward: true }), 5: ending([1], { backward: true }), 6: ending([2]) }), '1 2 1·2 2·2 1·3 3·3 4 5 6 4·2 5·2 7·2 8');
});

test('a repeat that cannot be taken plays straight: its endings are not lost', () => {
  // |: 1 [1. 2] [2. 3 :|] 4: pass 1 never reaches the backward repeat in the 2nd ending.
  assert.equal(play(4, { 0: { forward: true }, 1: ending([1]), 2: ending([2], { backward: true }) }), '1 2 3 4');
  // The 2nd ending runs to the end of the score.
  assert.equal(play(4, { 0: { forward: true }, 1: ending([1]), 2: { starts: [[2]], backward: true }, 3: { stops: [[2]] } }), '1 2 3 4');
});

test('endings numbered wrongly play in printed order', () => {
  // Two "1." brackets: the second is the 2nd ending.
  assert.equal(play(5, { 0: { forward: true }, 2: ending([1], { backward: true }), 3: ending([1]) }), '1 2 3 1·2 2·2 4·2 5');
  // "2." and "3." with no "1.".
  assert.equal(play(4, { 0: { forward: true }, 1: ending([2], { backward: true }), 2: ending([3]) }), '1 2 1·2 3·2 4');
  // Left as written where every measure plays: a 1st ending drawn as two brackets, a lone 2nd.
  assert.equal(play(5, { 0: { forward: true }, 1: ending([1]), 2: ending([1], { backward: true }), 3: ending([2]) }), '1 2 3 1·2 4·2 5');
  assert.equal(play(3, { 0: { forward: true }, 1: { backward: true }, 2: ending([2]) }), '1 2 1·2 2·2 3·2');
});

test('times does not cut off endings that name more passes', () => {
  // |: 1 [1. 2 :|x2] [2. 3 :|x2] [3. 4] 5
  assert.equal(play(5, { 0: { forward: true }, 1: ending([1], { backward: true, times: 2 }), 2: ending([2], { backward: true, times: 2 }), 3: ending([3]) }), '1 2 1·2 3·2 1·3 4·3 5');
  // MuseScore's handbook: endings 1, 3, 4 (play count 4) / 2, 5 (play count 3) / 6.
  assert.equal(play(8, {
    0: { forward: true }, 2: ending([1, 3, 4], { backward: true, times: 4 }), 3: { starts: [[2, 5]] }, 4: { stops: [[2, 5]], backward: true, times: 3 }, 5: ending([6]),
  }), '1 2 3 1·2 2·2 4·2 5·2 1·3 2·3 3·3 1·4 2·4 3·4 1·5 2·5 4·5 5·5 1·6 2·6 6·6 7 8');
});

test('a 1st and a 2nd ending that both go back, with no 3rd, play a third time past both', () => {
  // |:1 [1. 2 :|] [2. 3 :|] 4
  assert.equal(play(4, { 0: { forward: true }, 1: ending([1], { backward: true }), 2: ending([2], { backward: true }) }), '1 2 1·2 3·2 1·3 4');
  // |:1 ... |:4 [1. 5 :|] [2. 6 :|] 7
  assert.equal(play(7, { 0: { forward: true }, 3: { forward: true }, 4: ending([1], { backward: true }), 5: ending([2], { backward: true }) }), '1 2 3 4 5 4·2 6·2 4·3 7');
});

test('every measure plays at least once, however the marks are written', () => {
  // Marks drawn at random from a fixed seed: repeats, times and endings, well and badly formed.
  let seed = 20261209;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pick = (list) => list[Math.floor(random() * list.length)];
  for (let n = 0; n < 4000; n++) {
    const count = 1 + Math.floor(random() * 12);
    const marks = marksFor(count);
    for (const mark of marks) {
      mark.forward = random() < 0.2;
      mark.backward = random() < 0.25;
      if (random() < 0.1) mark.times = pick([2, 3, 4]);
    }
    for (let i = 0; i < count; i++) {
      if (random() > 0.3) continue;
      const numbers = pick([[1], [2], [3], [1, 2], [1], [2]]);
      marks[i].starts.push(numbers);
      if (random() < 0.8) marks[Math.min(count - 1, i + Math.floor(random() * 3))].stops.push(numbers);
    }
    const order = playOrder(marks, count);
    const played = new Set(order.map((entry) => entry.measure));
    const lost = Array.from({ length: count }, (_, i) => i).filter((i) => !played.has(i));
    assert.deepEqual(lost, [], JSON.stringify(marks));
    assert.ok(order.length <= count * 16);
  }
});

test('performance tempos: a mark in a skipped bracket is not heard, and playback starts with a tempo', () => {
  const measures = Array.from({ length: 6 }, (_, index) => ({ index, startBeat: index * 4, beats: 4 }));
  const performed = (list) => {
    let at = 0;
    return list.map((measure, index) => ({ ...measures[measure], index, measure, startBeat: (at += 4) - 4 }));
  };
  // 1 |: 2 3 [1. 4 (♩=60) :|] [2. 5] 6 at ♩=120: the 2nd ending goes on at 120, as the repeat did.
  assert.deepEqual(performanceTempos([{ beat: 0, bpm: 120 }, { beat: 12, bpm: 60 }], measures, performed([0, 1, 2, 3, 1, 2, 4, 5])),
    [{ beat: 0, bpm: 120 }, { beat: 12, bpm: 60 }, { beat: 16, bpm: 120 }]);
  // A 2nd ending with a mark of its own takes it.
  assert.deepEqual(performanceTempos([{ beat: 0, bpm: 120 }, { beat: 12, bpm: 60 }, { beat: 16, bpm: 90 }], measures, performed([0, 1, 2, 3, 1, 2, 4, 5])),
    [{ beat: 0, bpm: 120 }, { beat: 12, bpm: 60 }, { beat: 16, bpm: 120 }, { beat: 24, bpm: 90 }]);
  // Playback that starts after the first measure starts at the tempo in force there, at beat 0.
  assert.deepEqual(performanceTempos([{ beat: 0, bpm: 120 }, { beat: 2, bpm: 80 }], measures, performed([1, 2])), [{ beat: 0, bpm: 80 }]);
  assert.deepEqual(performanceTempos([{ beat: 0, bpm: 120 }], measures, performed([1, 1, 2])), [{ beat: 0, bpm: 120 }, { beat: 4, bpm: 120 }]);
});

test('performance tempos: a jump back goes on at the tempo its measure was played at', () => {
  const measures = Array.from({ length: 6 }, (_, index) => ({ index, startBeat: index * 4, beats: 4 }));
  const performed = (list) => {
    let at = 0;
    return list.map((measure, index) => ({ ...measures[measure], index, measure, startBeat: (at += 4) - 4 }));
  };
  // ♩=120 |: 1 [1. 2 (♩=60) :|] [2. 3] |: 4 5 :| 6: bar 4 was first played at 120, past the skipped
  // 1st ending, so the repeat back to it goes on at 120, not at the 60 printed before it.
  assert.deepEqual(performanceTempos([{ beat: 0, bpm: 120 }, { beat: 4, bpm: 60 }], measures, performed([0, 1, 0, 2, 3, 4, 3, 4, 5])),
    [{ beat: 0, bpm: 120 }, { beat: 4, bpm: 60 }, { beat: 8, bpm: 120 }, { beat: 24, bpm: 120 }]);
  // A measure that marks its own tempo takes it again.
  assert.deepEqual(performanceTempos([{ beat: 0, bpm: 120 }, { beat: 4, bpm: 60 }, { beat: 12, bpm: 90 }], measures, performed([0, 1, 0, 2, 3, 4, 3, 4, 5])),
    [{ beat: 0, bpm: 120 }, { beat: 4, bpm: 60 }, { beat: 8, bpm: 120 }, { beat: 16, bpm: 90 }, { beat: 24, bpm: 90 }]);
  // A tempo changed inside the repeat comes back to the one its first measure started at.
  assert.deepEqual(performanceTempos([{ beat: 0, bpm: 100 }, { beat: 8, bpm: 140 }], measures, performed([0, 1, 2, 1, 2, 3])),
    [{ beat: 0, bpm: 100 }, { beat: 8, bpm: 140 }, { beat: 12, bpm: 100 }, { beat: 16, bpm: 140 }]);
});

// Nine Lanterns's play order: bars 1 to 32, 9 to 32 again, 33 (indices 0-31, 32-55, 56).
const lanterns = playOrder(marksFor(33, { 8: { forward: true }, 31: { backward: true } }), 33);
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, k) => from + k);
const align = (bars) => alignToPlayOrder(bars.map((bar, t) => ({ t, bar })), lanterns);
const jumps = (aligned) => aligned.flatMap((mark, k) => (mark.jump ? [k] : []));

test('old syncs go into the play order as a whole: a later pass, a passage played again, a skipped repeat', () => {
  // Started in the second verse (bars 20 to 33): the second pass, so bar 33 follows.
  const late = align(range(19, 32));
  assert.deepEqual(late.map((mark) => mark.bar), [...range(43, 55), 56]);
  assert.deepEqual(jumps(late), []);
  // The recording plays bars 21 to 23 twice before the score's repeat: that jump back stays in pass 1.
  const vamp = align([...range(0, 22), ...range(20, 31), ...range(8, 31), 32]);
  assert.deepEqual(vamp.map((mark) => mark.bar), [...range(0, 22), ...range(20, 31), ...range(32, 55), 56]);
  assert.deepEqual(jumps(vamp), []);
  // The repeated passage played three times: no measure passed over.
  const thrice = align([...range(0, 31), ...range(8, 31), ...range(8, 31), 32]);
  assert.deepEqual(thrice.map((mark) => mark.bar), [...range(0, 31), ...range(8, 31), ...range(32, 55), 56]);
  assert.deepEqual(jumps(thrice), []);
  // Played once through, the repeat left out: bar 33 is reached by a jump over the second pass.
  const once = align(range(0, 32));
  assert.deepEqual(once.map((mark) => mark.bar), [...range(0, 31), 56]);
  assert.deepEqual(jumps(once), [32]);
  // Only bars 21 to 32 played again: the jump is where the recording went back.
  const short = align([...range(0, 31), ...range(20, 31), 32]);
  assert.deepEqual(short.map((mark) => mark.bar), [...range(0, 31), ...range(44, 55), 56]);
  assert.deepEqual(jumps(short), [32]);
  // A measure that never plays is left out.
  assert.deepEqual(alignToPlayOrder([{ t: 0, bar: 40 }, { t: 1, bar: 0 }], lanterns), [{ t: 1, bar: 0 }]);
});

test('old syncs follow the play order rather than go back in it when either fits', () => {
  // Tapped through the repeat and stopped at bar 20 of the second pass: that pass, not a jump back.
  const stopped = align([...range(0, 31), ...range(8, 19)]);
  assert.deepEqual(stopped.map((mark) => mark.bar), [...range(0, 31), ...range(32, 43)]);
  assert.deepEqual(jumps(stopped), []);
  // Downbeats tapped now and then (bars 1, 32, 9 at the repeat, 20): bar 20 is the second pass's.
  const sparse = align([0, 31, 8, 19]);
  assert.deepEqual(sparse.map((mark) => mark.bar), [0, 31, 32, 43]);
  assert.deepEqual(jumps(sparse), []);
  // Nothing to tell the passes apart: the first.
  assert.deepEqual(align(range(11, 19)).map((mark) => mark.bar), range(11, 19));
});

test('a mark\'s gap (a v 2 sync of another play order) counts instead of the printed step', () => {
  const at = (marks) => alignToPlayOrder(marks, lanterns).map(({ t, bar }) => ({ t, bar }));
  // Bar 33 straight after bar 32, as printed: bar 32's second pass.
  assert.deepEqual(at([{ t: 0, bar: 31 }, { t: 1, bar: 32 }]), [{ t: 0, bar: 55 }, { t: 1, bar: 56 }]);
  // Its sync had 24 measures between them (bars 9 to 32 again): bar 32's first pass.
  assert.deepEqual(at([{ t: 0, bar: 31 }, { t: 1, bar: 32, gap: 24 }]), [{ t: 0, bar: 31 }, { t: 1, bar: 56 }]);
});
