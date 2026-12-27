// Sync score across play orders, as property tests over random scores (src/practice/quick-sync.js,
// src/score/repeats.js): serializeSyncSession then parseSyncSession gives the session back, and a
// v 2 sync read against another play order (the score's repeats read differently since) shows, at
// every bar of the recording it was tapped along, the measure that bar plays. The random scores come
// from a seeded generator (mulberry32), so a failure repeats.
import test from "node:test";
import assert from "node:assert/strict";
import { SyncSession, serializeSyncSession } from "../src/practice/quick-sync.js";
import { playOrder } from "../src/score/repeats.js";

function generator(seed) {
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = (list) => list[Math.floor(random() * list.length)];
  const order = (count) => {
    const marks = Array.from({ length: count }, () => ({ forward: random() < 0.2, backward: random() < 0.25, times: random() < 0.1 ? pick([2, 3, 4]) : 0, starts: [], stops: [] }));
    for (let i = 0; i < count; i++) {
      if (random() > 0.3) continue;
      const numbers = pick([[1], [2], [3], [1, 2], [1], [2]]);
      marks[i].starts.push(numbers);
      if (random() < 0.8) marks[Math.min(count - 1, i + Math.floor(random() * 3))].stops.push(numbers);
    }
    return playOrder(marks, count);
  };
  return { random, pick, order };
}
const entries = (order, lengths = () => 4, pickup = false) => {
  let at = 0;
  return order.map((e, index) => {
    const beats = lengths(e.measure);
    const entry = { index, measure: e.measure, pass: e.pass, label: String(e.measure + 1), startBeat: at, beats, nominalBeats: 4, pickup: pickup && e.measure === 0, timeSignature: "4/4" };
    at += beats;
    return entry;
  });
};
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);

test("round trip: serialize then parse gives the same anchors, tempo and marks (3000 random sessions)", () => {
  const { random, pick, order } = generator(7);
  const bad = [];
  for (let n = 0; n < 3000; n++) {
    const count = 2 + Math.floor(random() * 14);
    const pickup = random() < 0.2;
    const lengths = Array.from({ length: count }, (_, i) => (pickup && i === 0 ? pick([1, 2, 3]) : pick([4, 4, 4, 3, 2, 4.5])));
    const measures = entries(order(count), (m) => lengths[m], pickup);
    const duration = random() < 0.3 ? 20 + random() * 200 : Infinity;
    const s = new SyncSession(measures, { duration });
    let t = random() * 3;
    for (let i = 0, steps = 3 + Math.floor(random() * 25); i < steps; i++) {
      const r = random();
      if (r < 0.15) s.setTempo(40 + random() * 200);
      else if (r < 0.3) s.pickMeasure(Math.floor(random() * count), t);
      else if (r < 0.35) s.undo();
      else if (r < 0.4) s.tap(Math.max(0, t - random() * 6));
      else s.tap(t);
      t += 0.4 + random() * 3;
    }
    const back = SyncSession.fromStorage(serializeSyncSession(s), measures, { duration });
    if (!(same(back.anchors, s.anchors) && back.bpm === s.bpm && same(back.marks, s.marks)) && bad.length < 3) bad.push(serializeSyncSession(s));
  }
  assert.deepEqual(bad, []);
});

// A recording that plays order A, 2 s a bar from 1 s. Plain: every downbeat tapped (a pick where the
// next tap would mark another entry). Quick: bar 1 and 120 BPM. Read against order B: the printed
// measure shown mid-bar at each bar of the recording.
function wrongBars(A, B, quick) {
  const s = quick ? new SyncSession(A, { anchors: [[1, 0]], bpm: 120 }) : new SyncSession(A);
  if (!quick) A.forEach((_, k) => { s.pickNext(k); s.tap(1 + 2 * k); });
  const read = SyncSession.fromStorage(s.serialize(), B);
  return A.filter((e, k) => { const w = read.position(2 + 2 * k); return !w || B[w.bar].measure !== e.measure; }).length;
}

test("a v:2 plain sync read against another play order still shows the measures the recording plays", () => {
  const { random, order } = generator(3);
  let pairs = 0, wrong = 0, bars = 0;
  for (let n = 0; n < 2500; n++) {
    const count = 2 + Math.floor(random() * 12);
    const A = entries(order(count));
    const B = entries(order(count));
    if (same(A.map((e) => e.measure), B.map((e) => e.measure))) continue;
    pairs++;
    const w = wrongBars(A, B, false);
    if (w) { wrong++; bars += w; }
  }
  assert.equal(wrong, 0, `${wrong} of ${pairs} order pairs show a wrong bar (${bars} bars)`);
});

test("a v:2 quick sync read against another play order still shows the measures the recording plays", () => {
  const { random, order } = generator(5);
  let pairs = 0, wrong = 0, bars = 0;
  for (let n = 0; n < 2500; n++) {
    const count = 2 + Math.floor(random() * 12);
    const A = entries(order(count));
    const B = entries(order(count));
    if (same(A.map((e) => e.measure), B.map((e) => e.measure))) continue;
    pairs++;
    const w = wrongBars(A, B, true);
    if (w) { wrong++; bars += w; }
  }
  assert.equal(wrong, 0, `${wrong} of ${pairs} order pairs show a wrong bar (${bars} bars)`);
});

test("Nine Lanterns quick-synced, then bar 32 made a 1st ending and 33 a 2nd: the recording's bars still show", () => {
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const ord = (printed) => { const seen = new Map(); return printed.map((measure) => { const pass = (seen.get(measure) ?? 0) + 1; seen.set(measure, pass); return { measure, pass }; }); };
  const before = entries(ord([...range(0, 31), ...range(8, 31), 32]), () => 4.5);
  const after = entries(ord([...range(0, 31), ...range(8, 30), 32]), () => 4.5);
  const bar = (4.5 * 60) / 92;
  const q = new SyncSession(before, { anchors: [[3, 0]], bpm: 92 });
  const read = SyncSession.fromStorage(q.serialize(), after);
  const shown = before.map((_, k) => after[read.position(3 + (k + 0.5) * bar)?.bar]?.measure);
  const wrong = before.map((e, k) => [k + 1, e.measure + 1, (shown[k] ?? -2) + 1]).filter(([, x, y]) => x !== y);
  assert.deepEqual(wrong.slice(0, 6), [], `${wrong.length} of 57 bars wrong`);
});

test("a v:2 plain sync tapped on a few bars, read where its repeat now plays three times, still shows the bars the recording plays", () => {
  // |: 1 2 :| 3 played 1 2 1 2 3, 2 s a bar from 1 s: bar 1 tapped on both passes and bar 3, bar 2 never.
  // Read where the repeat plays three times (1 2 1·2 2·2 1·3 2·3 3): one bar was played between each two
  // taps, so they go on bar 1's second and third passes and bar 3, and each bar 2 between shows as bar 2.
  const marks = (times) => [
    { forward: true, backward: false, times: 0, starts: [], stops: [] },
    { forward: false, backward: true, times, starts: [], stops: [] },
    { forward: false, backward: false, times: 0, starts: [], stops: [] },
  ];
  const A = entries(playOrder(marks(0), 3));
  const B = entries(playOrder(marks(3), 3));
  const s = new SyncSession(A);
  for (const k of [0, 2, 4]) {
    s.pickNext(k);
    s.tap(1 + 2 * k);
  }
  const read = SyncSession.fromStorage(s.serialize(), B);
  const shown = A.map((_, k) => B[read.position(2 + 2 * k).bar].measure + 1);
  assert.deepEqual(shown, A.map((e) => e.measure + 1)); // 1 2 1 2 3
});
