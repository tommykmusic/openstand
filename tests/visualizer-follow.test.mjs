import test from 'node:test';
import assert from 'node:assert/strict';
import { InstrumentVisualizer, INSTRUMENT_VIEWS, knownViewMode, planFollowScroll } from '../src/instrument-view.js';

test('planFollowScroll stays put when everything fits or the notes are already on screen', () => {
  // Desktop: the board fits, so following never scrolls.
  assert.equal(planFollowScroll({ all: [700, 720], scrollLeft: 0, view: 1400, scrollWidth: 1400 }), null);
  // Phone, note already visible (with padding): no jitter.
  assert.equal(planFollowScroll({ all: [100, 130], scrollLeft: 0, view: 390, scrollWidth: 836 }), null);
});

test('planFollowScroll centres off-screen notes and clamps to the board', () => {
  // Lead note at x 600-628 on a 390 px phone: centre it.
  assert.equal(planFollowScroll({ all: [600, 628], scrollLeft: 0, view: 390, scrollWidth: 836 }), 419);
  // Near the end of the board: clamp to the last scroll position.
  assert.equal(planFollowScroll({ all: [800, 830], scrollLeft: 0, view: 390, scrollWidth: 836 }), 446);
  // Back to the start.
  assert.equal(planFollowScroll({ all: [20, 40], scrollLeft: 300, view: 390, scrollWidth: 836 }), 0);
});

test('planFollowScroll follows the melody when bass and melody do not both fit', () => {
  const plan = planFollowScroll({ all: [28, 468], melody: [440, 468], scrollLeft: 0, view: 390, scrollWidth: 736 });
  assert.equal(plan, 259);
  // Both fit: show both rather than only the melody.
  assert.equal(planFollowScroll({ all: [200, 420], melody: [400, 420], scrollLeft: 0, view: 390, scrollWidth: 736 }), 115);
});

test('planFollowScroll keeps notes clear of the sticky string labels', () => {
  // A note under the 66 px label column counts as hidden.
  assert.notEqual(planFollowScroll({ all: [330, 352], scrollLeft: 300, view: 390, scrollWidth: 836, inset: 66 }), null);
  // Centred in the part of the board the labels leave free.
  assert.equal(planFollowScroll({ all: [600, 628], scrollLeft: 0, view: 390, scrollWidth: 836, inset: 66 }), 386);
});

test('an unknown stored view falls back to the default', () => {
  for (const key of Object.keys(INSTRUMENT_VIEWS)) assert.equal(knownViewMode(key), key);
  for (const bad of ['baglamas', '', null, undefined, '__proto__', 'constructor', 42]) assert.equal(knownViewMode(bad), 'off');
});

test('setMode refuses names the views object only inherits', () => {
  for (const bad of ['__proto__', 'constructor', 'toString', 'baglamas']) {
    const container = { childElementCount: 0, hidden: false, replaceChildren() {}, append() {} };
    const viz = new InstrumentVisualizer(container);
    viz.setMode(bad);
    assert.equal(viz.mode, 'off', bad);
    assert.equal(container.hidden, true, bad);
  }
});

// Minimal stand-ins for DOM elements: record every class change.
function fakeElement(x = 0, width = 20) {
  const classes = new Set();
  const attrs = new Map();
  const el = {
    x,
    width,
    changes: 0,
    tabIndex: -1,
    classes,
    classList: {
      add: (...names) => names.forEach((n) => (el.changes++, classes.add(n))),
      remove: (...names) => names.forEach((n) => (el.changes++, classes.delete(n))),
      contains: (n) => classes.has(n),
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    removeAttribute: (k) => attrs.delete(k),
    getAttribute: (k) => attrs.get(k) ?? null,
    getBoundingClientRect: () => ({ left: el.x - (el.scroller?.scrollLeft || 0), right: el.x + el.width - (el.scroller?.scrollLeft || 0) }),
  };
  return el;
}

function pianoVisualizer(keys) {
  const viz = new InstrumentVisualizer({ replaceChildren() {}, append() {} });
  viz.mode = 'piano';
  for (const [midi, el] of keys) viz.keyMap.set(midi, el);
  return viz;
}

test('the visualizer touches only the keys whose state changed', () => {
  const keys = new Map([60, 64, 67, 72].map((m, i) => [m, fakeElement(i * 40)]));
  const viz = pianoVisualizer(keys);
  const chord = [
    { partId: 'lead', midi: 72 },
    { partId: 'bass', midi: 60 },
  ];
  viz.updateActiveNotes(chord, 'lead', []);
  assert.ok(keys.get(72).classes.has('active') && keys.get(72).classes.has('role-lead'));
  assert.ok(keys.get(60).classes.has('role-accomp'));
  assert.equal(keys.get(72).getAttribute('aria-current'), 'true');

  const before = [...keys.values()].map((k) => k.changes);
  for (let tick = 0; tick < 40; tick++) viz.updateActiveNotes(chord, 'lead', []); // one second of 25 ms ticks
  assert.deepEqual([...keys.values()].map((k) => k.changes), before, 'no class churn while the same notes sound');

  // The bass moves on, the lead holds: only the two bass keys change.
  viz.updateActiveNotes([chord[0], { partId: 'bass', midi: 64 }], 'lead', []);
  assert.equal(keys.get(72).changes, before[3]);
  assert.ok(!keys.get(60).classes.has('active'));
  assert.equal(keys.get(60).getAttribute('aria-current'), null);
  assert.ok(keys.get(64).classes.has('active'));

  // A unison: the lead colour wins.
  viz.updateActiveNotes([{ partId: 'voice', midi: 67 }, { partId: 'lead', midi: 67 }], 'lead', ['voice']);
  assert.deepEqual([...keys.get(67).classes].sort(), ['active', 'role-lead']);
  viz.updateActiveNotes([], 'lead', []);
  assert.ok([...keys.values()].every((k) => k.classes.size === 0));
});

function fakeScroller({ clientWidth = 390, scrollWidth = 836 } = {}) {
  const sc = {
    isConnected: true,
    clientWidth,
    scrollWidth,
    clientLeft: 0,
    scrollLeft: 0,
    scrolls: [],
    getBoundingClientRect: () => ({ left: 0 }),
    scrollTo({ left }) {
      sc.scrolls.push(left);
      sc.scrollLeft = left;
    },
    contains: () => false,
  };
  return sc;
}

test('on a phone the board follows the lit notes, but not while the player is swiping it', () => {
  const sc = fakeScroller();
  const keys = new Map([
    [48, fakeElement(60)],
    [84, fakeElement(600)],
    [86, fakeElement(640)],
  ]);
  for (const el of keys.values()) el.scroller = sc;
  const viz = pianoVisualizer(keys);
  viz.scroller = sc;
  viz.overflowing = true;
  viz.followBusyUntil = 0;

  viz.updateActiveNotes([{ partId: 'lead', midi: 84 }], 'lead', []);
  assert.equal(sc.scrolls.length, 1, 'scrolled to the off-screen lead note');
  assert.ok(sc.scrollLeft > 0 && 600 - sc.scrollLeft > 0 && 620 - sc.scrollLeft < 390);

  // The player swipes back to the start: following pauses.
  sc.scrollLeft = 0;
  viz.holdFollow();
  viz.updateActiveNotes([{ partId: 'lead', midi: 86 }], 'lead', []);
  assert.equal(sc.scrolls.length, 1, 'no scroll during the hold');
  assert.ok(viz.followPending);

  // The hold runs out: the next tick (same notes) catches up.
  viz.userHoldUntil = 0;
  viz.followBusyUntil = 0;
  viz.updateActiveNotes([{ partId: 'lead', midi: 86 }], 'lead', []);
  assert.equal(sc.scrolls.length, 2);
  assert.ok(640 - sc.scrollLeft > 0 && 660 - sc.scrollLeft < 390);
});

test('when the board fits the screen, following does no work', () => {
  const sc = fakeScroller({ clientWidth: 1400, scrollWidth: 1400 });
  let measured = 0;
  const el = fakeElement(1200);
  el.getBoundingClientRect = () => {
    measured++;
    return { left: 1200, right: 1220 };
  };
  const viz = pianoVisualizer(new Map([[96, el]]));
  viz.scroller = sc;
  viz.overflowing = false; // what the ResizeObserver measured
  viz.updateActiveNotes([{ partId: 'lead', midi: 96 }], 'lead', []);
  assert.equal(measured, 0, 'no layout reads');
  assert.equal(sc.scrolls.length, 0);
});
