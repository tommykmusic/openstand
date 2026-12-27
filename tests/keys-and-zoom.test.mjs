import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  actionFor,
  CONTROL_KEYS,
  FocusOrigin,
  keyHint,
  platformKeys,
  SHORTCUT_SHEET,
  sheetNote,
  spaceBelongsTo,
  ownsKeys,
  systemNeighbour,
} from '../src/keyboard.js';
import { noteStep, pulseStep } from '../src/practice/key-steps.js';
import { titleWithKey } from '../src/practice/ui/key-hints.js';
import {
  ZOOM,
  clampZoom,
  stepZoom,
  practiceDefaults,
  restorePracticeDefaults,
  cursorScrollTarget,
  cursorShows,
} from '../src/score-defaults.js';
import { Transport } from '../src/transport.js';

// Just enough of a DOM element for the keyboard helpers: closest() and matches() understand the
// selectors they ask about.
function node(tagName, { role = null, href = null, parent = null, className = '', ...rest } = {}) {
  const element = {
    nodeType: 1,
    tagName,
    className,
    isContentEditable: false,
    parentElement: parent,
    ...rest,
    getAttribute: (name) => ({ role, href })[name] ?? null,
    matches(selector) {
      return selector.split(',').some((part) => {
        const wanted = part.trim();
        const roleMatch = /^\[role="([a-z]+)"\]$/.exec(wanted);
        if (roleMatch) return role === roleMatch[1];
        if (wanted === 'a[href]') return tagName === 'A' && href !== null;
        if (wanted.startsWith('.')) return className.split(' ').includes(wanted.slice(1));
        return tagName === wanted.toUpperCase();
      });
    },
    closest(selector) {
      for (let at = element; at; at = at.parentElement) if (at.matches(selector)) return at;
      return null;
    },
  };
  return element;
}

const body = node('BODY');
// A keydown as browsers report it, sent to the page unless it says where.
const press = (key, code = '', more = {}) => ({ key, code, target: body, ...more });
const letter = (key, more = {}) => press(key, `Key${key.toUpperCase()}`, more);
const ctrl = (key, code, more = {}) => press(key, code, { ctrlKey: true, ...more });
const id = (event, context) => actionFor(event, context)?.id ?? null;
const label = (event) => `${event.key} ${event.code}${event.shiftKey ? ' +Shift' : ''}${event.ctrlKey ? ' +Ctrl' : ''}`;

const left = press('ArrowLeft', 'ArrowLeft');
const right = press('ArrowRight', 'ArrowRight');
const up = press('ArrowUp', 'ArrowUp');
const down = press('ArrowDown', 'ArrowDown');
const space = press(' ', 'Space');
const withShift = (event) => ({ ...event, shiftKey: true });
const withCtrl = (event) => ({ ...event, ctrlKey: true });

// Every key the map could care about, plain and with Shift, Ctrl, Cmd and Ctrl+Shift.
function everyPress() {
  const presses = [];
  const add = (key, code) => {
    for (const mods of [{}, { shiftKey: true }, { ctrlKey: true }, { metaKey: true }, { ctrlKey: true, shiftKey: true }]) {
      presses.push(press(key, code, mods));
    }
  };
  for (const char of 'abcdefghijklmnopqrstuvwxyz') add(char, `Key${char.toUpperCase()}`);
  for (let n = 0; n < 10; n++) add(String(n), `Digit${n}`);
  const symbols = [
    [' ', 'Space'], ['-', 'Minus'], ['=', 'Equal'], ['+', 'Equal'], ['[', 'BracketLeft'], [']', 'BracketRight'],
    ['{', 'BracketLeft'], ['}', 'BracketRight'], ['\\', 'Backslash'], [',', 'Comma'], ['.', 'Period'],
    ['<', 'Comma'], ['>', 'Period'], ['/', 'Slash'], ['?', 'Slash'],
  ];
  for (const [key, code] of symbols) add(key, code);
  for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Escape', 'Enter', 'Backspace', 'Tab', 'F1']) {
    add(key, key);
  }
  return presses;
}

// Every context the handler can pass: source, Sync score, focus and loop.
function everyContext() {
  const contexts = [];
  for (const source of ['synth', 'youtube', 'recording']) {
    for (const hasScore of [true, false]) {
      for (const synced of [false, true]) {
        for (const syncing of [false, true]) {
          for (const focus of [{}, { onMeasure: true }, { onTimeline: true }]) {
            for (const loopOn of [false, true]) contexts.push({ source, hasScore, synced, syncing, loopOn, ...focus });
          }
        }
      }
    }
  }
  return contexts;
}

test('shortcuts: main.js runs every action a key can give, each with a named function', () => {
  // main.js's table: "id": (action, e, ctx) => name(…), one entry per action, and one handler.
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const table = /\nconst KEY_ACTIONS = \{\n([\s\S]*?)\n\};\n/.exec(main);
  assert.ok(table, 'KEY_ACTIONS in main.js');
  const entries = new Map();
  const entry = /"([a-z0-9-]+)":\s*\(([^)]*)\)\s*=>\s*(?:void\s+)?([A-Za-z_$][\w$]*)\(/g;
  for (const [, action, , name] of table[1].matchAll(entry)) {
    assert.ok(!entries.has(action), `${action} is in the table twice`);
    entries.set(action, name);
  }
  // Every line of the table is an entry or a comment.
  const lines = table[1].split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('//'));
  assert.equal(lines.length, entries.size, 'one entry per line');
  const given = new Set();
  for (const event of everyPress()) {
    for (const context of everyContext()) {
      const action = actionFor(event, context);
      if (action) given.add(action.id);
    }
  }
  assert.deepEqual([...entries.keys()].sort(), [...given].sort());
  // Each one calls a function of main.js, by name.
  for (const [action, name] of entries) {
    assert.match(main, new RegExp(`\\n(?:async )?function ${name}\\(`), `${action}: ${name}`);
  }
  // One keydown handler for the keys, which runs the table (Sync score's own listener is folded in).
  assert.equal(main.split('window.addEventListener("keydown"').length - 1, 1);
  assert.match(main, /KEY_ACTIONS\[action\.id\]\(action, e, ctx\)/);
  assert.doesNotMatch(main, /\$\(id\)\.click\(\)/);
});

test('shortcuts: while syncing a dropdown keeps none of the sync keys, reached with Tab or not', () => {
  const select = node('SELECT');
  const syncing = { source: 'youtube', syncing: true };
  const keys = [
    [letter('t'), 'sync-tap'],
    [press('Enter', 'Enter'), 'sync-tap'],
    [press('Backspace', 'Backspace'), 'sync-undo'],
    [press('Escape', 'Escape'), 'sync-done'],
  ];
  for (const [event, action] of keys) {
    assert.equal(id({ ...event, target: select }, syncing), action, label(event));
    assert.equal(id({ ...event, target: select }, { ...syncing, strayDropdown: true }), action, label(event));
  }
  // Its own keys stay its own, and the map's other keys too unless it kept focus after a press.
  assert.equal(actionFor({ ...down, target: select }, syncing), null);
  assert.equal(actionFor({ ...letter('j'), target: select }, syncing), null);
  assert.equal(id({ ...letter('j'), target: select }, { ...syncing, strayDropdown: true }), 'seek-back-10');
  // Outside Sync score a dropdown keeps T and Esc.
  assert.equal(actionFor({ ...letter('t'), target: select }), null);
  assert.equal(actionFor({ ...press('Escape', 'Escape'), target: select }), null);
});

test('the ? sheet says in a few words why a row does not work on the source that plays', () => {
  assert.equal(sheetNote(undefined), '');
  assert.equal(sheetNote('score'), '');
  assert.equal(sheetNote('score', { hasScore: false }), 'Needs sheet music');
  assert.equal(sheetNote('sounds'), '');
  assert.equal(sheetNote('sounds', { source: 'youtube' }), 'Sounds only');
  assert.equal(sheetNote('sounds', { source: 'recording', hasScore: false }), 'Needs sheet music');
  assert.equal(sheetNote('time'), 'YouTube and Recording only');
  assert.equal(sheetNote('time', { source: 'recording', hasScore: false }), '');
  assert.equal(sheetNote('video', { source: 'youtube' }), '');
  assert.equal(sheetNote('video', { source: 'recording' }), 'YouTube only');
  assert.equal(sheetNote('video', { source: 'youtube', hasScore: false }), 'Needs sheet music');
  assert.equal(sheetNote('measures'), '');
  assert.equal(sheetNote('measures', { source: 'youtube' }), '5 s until Sync score');
  assert.equal(sheetNote('measures', { source: 'recording', synced: true }), '');
  assert.equal(sheetNote('measures', { source: 'youtube', hasScore: false }), '5 s without sheet music');
  assert.equal(sheetNote('sync'), 'YouTube and Recording only');
  assert.equal(sheetNote('sync', { source: 'recording' }), '');
  assert.equal(sheetNote('sync', { source: 'youtube', hasScore: false }), 'Needs sheet music');
  assert.equal(sheetNote('tab'), '');
  assert.equal(sheetNote('tab', { tab: false }), 'Needs sheet music');
  assert.equal(sheetNote('key'), '');
  assert.equal(sheetNote('key', { source: 'youtube', hasScore: false, key: false }), 'Not available here');
  assert.equal(sheetNote('cents'), 'YouTube and Recording only');
  assert.equal(sheetNote('cents', { source: 'recording' }), '');
  assert.equal(sheetNote('cents', { source: 'youtube', cents: false }), 'Not available here');
  // Where the app knows why (keysContext's keyWhy and centsWhy, as the keys' toasts say it), the note
  // is that reason's first sentence.
  const browser = "Key change isn't available in this browser. Speed and loops still work.";
  assert.equal(sheetNote('key', { source: 'recording', hasScore: false, key: false, keyWhy: browser }), "Key change isn't available in this browser");
  assert.equal(sheetNote('key', { source: 'youtube', hasScore: false, key: false, keyWhy: 'Key change for YouTube is switched off.' }), 'Key change for YouTube is switched off');
  assert.equal(sheetNote('key', { key: true, keyWhy: 'stale' }), '');
  assert.equal(sheetNote('cents', { source: 'youtube', cents: false, centsWhy: 'Choose a YouTube recording first.' }), 'Choose a YouTube recording first');
  assert.equal(sheetNote('cents', { cents: false, centsWhy: 'Fine tune works with YouTube and Recording.' }), 'YouTube and Recording only');
  // While syncing T taps a downbeat and Esc finishes: the Tuner's and Esc's rows say so.
  assert.equal(sheetNote('tuner'), '');
  assert.equal(sheetNote('tuner', { source: 'recording', syncing: true }), 'Taps a downbeat');
  assert.equal(sheetNote('stop'), '');
  assert.equal(sheetNote('stop', { source: 'youtube', syncing: true }), 'Finishes syncing');
  // Every row's needs is one sheetNote knows, and in a session without sheet music what needs a
  // score is marked: I, V, X, M, C, Shift+T, the zoom and print keys, the source switches.
  const needs = new Set(['score', 'sounds', 'time', 'video', 'measures', 'sync', 'tab', 'key', 'cents', 'tuner', 'stop']);
  const marked = new Set();
  for (const { rows } of SHORTCUT_SHEET) {
    for (const row of rows) {
      if (row.needs !== undefined) assert.ok(needs.has(row.needs), row.label);
      for (const source of ['synth', 'youtube', 'recording']) {
        for (const hasScore of [true, false]) {
          if (!hasScore && source === 'synth') continue; // a session is a video or a file
          for (const synced of [false, true]) {
            const note = sheetNote(row.needs, { source, hasScore, synced, tab: hasScore });
            assert.ok(note.length <= 26, note);
            if (!hasScore && note === 'Needs sheet music') for (const action of row.actions) marked.add(action);
          }
        }
      }
    }
  }
  for (const action of ['instrument-view-toggle', 'video-toggle', 'mixer', 'metronome-toggle', 'count-in-toggle',
    'tab-cycle', 'zoom-in', 'zoom-out', 'zoom-reset', 'print', 'source-synth', 'source-youtube', 'source-recording']) {
    assert.ok(marked.has(action), action);
  }
});

test('key hints: each control names the key that works there, in its tooltip and aria-keyshortcuts', () => {
  // The controls are in the page: the layout's markup, the sync bar's and the trainer panel's.
  const markup = ['../src/layout.js', '../src/practice/ui/sync-bar.js', '../src/practice/ui/trainer-panel.js']
    .map((file) => readFileSync(new URL(file, import.meta.url), 'utf8'))
    .join('\n');
  // An aria-keyshortcuts key as a keydown ("Control+ArrowLeft", "Shift+M", "Plus", "[").
  const CODES = { '-': 'Minus', '=': 'Equal', '+': 'Equal', '[': 'BracketLeft', ']': 'BracketRight', '\\': 'Backslash', '/': 'Slash' };
  const keydown = (shortcut) => {
    const parts = shortcut.split('+');
    let key = parts.pop();
    if (key === '') key = '+'; // "Control++" would end in an empty part
    const mods = new Set(parts);
    if (key === 'Plus') key = '+';
    if (key === 'Space') key = ' ';
    const code = /^[A-Z]$/i.test(key) ? `Key${key.toUpperCase()}` : /^[0-9]$/.test(key) ? `Digit${key}` : CODES[key] || (key === ' ' ? 'Space' : key);
    return press(/^[A-Z]$/.test(key) && !mods.has('Shift') ? key.toLowerCase() : key, code, {
      ctrlKey: mods.has('Control'),
      metaKey: mods.has('Meta'),
      shiftKey: mods.has('Shift') || key === '+',
    });
  };
  // A key may stand for the control's action by another name: Esc leaves focus mode (close-or-stop).
  const same = { 'focus-toggle': ['close-or-stop'] };
  let hints = 0;
  for (const entry of CONTROL_KEYS) {
    if (/^[\w-]+$/.test(entry.control)) {
      const markedUp = new RegExp(`id="${entry.control}"|\\.id = "${entry.control}"|button\\("${entry.control}"`);
      assert.ok(markedUp.test(markup), entry.control);
    }
    for (const context of everyContext()) {
      if (!context.hasScore && context.source === 'synth') continue; // a session is a video or a file
      for (const extra of [{}, { tab: false, cents: false, narrowTop: true }]) {
        const ctx = { ...context, ...extra, syncing: false, onMeasure: false, onTimeline: false };
        const hint = keyHint(entry, ctx);
        if (!hint) continue;
        hints++;
        assert.ok(hint.keys.trim(), entry.control);
        for (const shortcut of hint.aria ? hint.aria.split(' ') : []) {
          const syncKey = hint.action.startsWith('sync-');
          const action = actionFor(keydown(shortcut), { ...ctx, syncing: syncKey })?.id;
          assert.ok(action === hint.action || same[hint.action]?.includes(action), `${entry.control} ${shortcut}: ${action}`);
        }
      }
    }
  }
  assert.ok(hints > 0);
  const control = (name) => CONTROL_KEYS.find((entry) => entry.control === name);
  // Previous and Next: ← and → on Sounds and without sheet music, Ctrl+← and Ctrl+→ on a synced
  // YouTube or Recording (← and → jump 5 s there), and none before Sync score.
  assert.deepEqual(keyHint(control('previous')), { keys: '←', aria: 'ArrowLeft', action: 'measure-prev' });
  assert.deepEqual(keyHint(control('next'), { source: 'youtube', synced: true }), { keys: 'Ctrl+→', aria: 'Control+ArrowRight', action: 'measure-next' });
  assert.equal(keyHint(control('next'), { source: 'youtube' }), null);
  assert.deepEqual(keyHint(control('next'), { source: 'recording', hasScore: false }), { keys: '→', aria: 'ArrowRight', action: 'seek-forward-5' });
  // Sounds-only, score-only and place-bound keys are named only where they work.
  assert.equal(keyHint(control('metro-toggle'), { source: 'youtube' }), null);
  assert.equal(keyHint(control('countin-toggle'), { source: 'synth' }).keys, 'C');
  assert.equal(keyHint(control('mixer'), { source: 'recording', hasScore: false }), null);
  assert.equal(keyHint(control('tab-toggle'), { tab: false }), null);
  assert.equal(keyHint(control('tone-btn'), { source: 'synth' }), null);
  assert.deepEqual(keyHint(control('tone-btn'), { source: 'recording' }), { keys: 'Shift+[ / ]', aria: '', action: 'cents-up' });
  assert.equal(keyHint(control('tone-btn'), { source: 'youtube', cents: false }), null);
  assert.equal(keyHint(control('open'), { narrowTop: true }), null);
  // While syncing T taps a downbeat (the sync bar's Tap names it): the Tuner names no key then.
  assert.deepEqual(keyHint(control('tuner-btn')), { keys: 'T', aria: 'T', action: 'tuner' });
  assert.equal(keyHint(control('tuner-btn'), { source: 'recording', syncing: true }), null);
  // \ does more than the key's 0 (it sets the fine tune to 0 too): the tooltip names it, but it is
  // not the 0's own shortcut; with a fine tune that \ would set to 0, the 0 names no key.
  assert.deepEqual(keyHint(control('transpose-reset')), { keys: '\\', aria: '', action: 'key-reset' });
  assert.deepEqual(keyHint(control('transpose-reset'), { source: 'recording' }), { keys: '\\', aria: '', action: 'key-reset' });
  assert.equal(keyHint(control('transpose-reset'), { source: 'recording', fineTuned: true }), null);
  // A Mac keyboard says Cmd, and its aria-keyshortcuts Meta.
  assert.deepEqual(keyHint(control('source-youtube'), { mac: true }), { keys: 'Cmd+2', aria: 'Meta+2', action: 'source-youtube' });
  assert.equal(platformKeys('Ctrl + ← / →', true), 'Cmd + ← / →');
  assert.equal(platformKeys('Ctrl + ← / →'), 'Ctrl + ← / →');
});

test('key hints: a tooltip names its key once, before a remark in brackets', () => {
  assert.equal(titleWithKey('Clear the loop', 'Shift+R'), 'Clear the loop (Shift+R)');
  assert.equal(titleWithKey('Play (Space)', 'Space'), 'Play (Space)');
  assert.equal(titleWithKey('Loop measures (R) — drag handles to adjust', 'R'), 'Loop measures (R) — drag handles to adjust');
  // Not "… (counts 7, 8, 9 in 9/8) (C)": the key comes first, as Loop's does.
  assert.equal(titleWithKey('Count-in before playback (counts 7, 8, 9 in 9/8)', 'C'), 'Count-in before playback (C) — counts 7, 8, 9 in 9/8');
  // With a colon, the key goes with the name before it.
  assert.equal(titleWithKey('Bouzouki TAB on: 4-course (C F A D)', 'Shift+T'), 'Bouzouki TAB on (Shift+T): 4-course (C F A D)');
  assert.equal(titleWithKey('Browse score library', '/'), 'Browse score library (/)');
});

test('key steps: Shift+arrows step beats as the bar readout counts them, , and . the lead part\'s notes', () => {
  const measures = [
    { startBeat: 0, beats: 1, timeSignature: '4/4', pickup: true, nominalBeats: 4 }, // a pickup: beat 4 only
    { startBeat: 1, beats: 4, timeSignature: '4/4' },
    { startBeat: 5, beats: 3, timeSignature: '6/8' }, // six eighth-note pulses
    { startBeat: 8, beats: 3.5, timeSignature: '7/8' },
  ];
  const total = 11.5;
  assert.equal(pulseStep(measures, 0, 1, total), 1);
  assert.equal(pulseStep(measures, 1, 1, total), 2);
  assert.equal(pulseStep(measures, 1.5, 1, total), 2);
  assert.equal(pulseStep(measures, 4, 1, total), 5);
  assert.equal(pulseStep(measures, 5, 1, total), 5.5);
  assert.equal(pulseStep(measures, 10.9, 1, total), 11);
  assert.equal(pulseStep(measures, 11, 1, total), null); // nothing after the last pulse
  assert.equal(pulseStep(measures, 1, -1, total), 0); // back into the pickup
  assert.equal(pulseStep(measures, 1.5, -1, total), 1); // within a beat: its start
  assert.equal(pulseStep(measures, 5, -1, total), 4); // the bar before's last pulse
  assert.equal(pulseStep(measures, 8.2, -1, total), 8);
  assert.equal(pulseStep(measures, 0, -1, total), null);
  assert.equal(pulseStep([], 0, 1), null);
  assert.equal(pulseStep(measures, 2, 0), null);

  const events = [
    { beat: 0, partId: 'P1' },
    { beat: 1, partId: 'P2' },
    { beat: 1.5, partId: 'P1' },
    { beat: 3, partId: 'P1' },
  ];
  assert.equal(noteStep(events, 0, 1, 'P1'), 1.5); // the lead part's notes
  assert.equal(noteStep(events, 0, 1), 1); // every part's
  assert.equal(noteStep(events, 0, 1, 'P9'), 1); // a lead part without notes: every part's
  assert.equal(noteStep(events, 1.2, -1, 'P1'), 0);
  assert.equal(noteStep(events, 3, -1, 'P1'), 1.5);
  assert.equal(noteStep(events, 3, 1, 'P1'), null);
  assert.equal(noteStep(events, 0, -1, 'P1'), null);
  assert.equal(noteStep([], 0, 1), null);
});

test('shortcuts: the map, key by key (L is forward 10 s, R the loop, M the metronome, C the count-in)', () => {
  const map = [
    [space, 'play-pause'],
    [letter('k'), 'play-pause'],
    [letter('p'), 'play-from-start'],
    [press('Escape', 'Escape'), 'close-or-stop'],
    [letter('j'), 'seek-back-10'],
    [letter('l'), 'seek-forward-10'],
    [press('Home', 'Home'), 'go-start'],
    [press('End', 'End'), 'go-end'],
    [letter('a'), 'loop-start-here'],
    [letter('b'), 'loop-end-here'],
    [letter('r'), 'loop-toggle'],
    [letter('R', { shiftKey: true }), 'loop-clear'],
    [letter('z'), 'loop-zoom-toggle'],
    [letter('s'), 'trainer-toggle'],
    [press('-', 'Minus'), 'slower'],
    [press('+', 'Equal', { shiftKey: true }), 'faster'],
    [press('=', 'Equal'), 'faster'],
    [press('<', 'Comma', { shiftKey: true }), 'slower-5pct'],
    [press('>', 'Period', { shiftKey: true }), 'faster-5pct'],
    [letter('n'), 'speed-normal'],
    [press('[', 'BracketLeft'), 'key-down'],
    [press(']', 'BracketRight'), 'key-up'],
    [press('{', 'BracketLeft', { shiftKey: true }), 'cents-down'],
    [press('}', 'BracketRight', { shiftKey: true }), 'cents-up'],
    [press('\\', 'Backslash'), 'key-reset'],
    [up, 'volume-up'],
    [down, 'volume-down'],
    [letter('m'), 'metronome-toggle'],
    [letter('c'), 'count-in-toggle'],
    [letter('M', { shiftKey: true }), 'mute-toggle'],
    [letter('f'), 'focus-toggle'],
    [letter('i'), 'instrument-view-toggle'],
    [letter('v'), 'video-toggle'],
    [letter('t'), 'tuner'],
    [letter('T', { shiftKey: true }), 'tab-cycle'],
    [letter('x'), 'mixer'],
    [press('/', 'Slash'), 'library-search'],
    [letter('y'), 'youtube-find'],
    [press('?', 'Slash', { shiftKey: true }), 'shortcuts-help'],
    [press('F1', 'F1'), 'shortcuts-help'],
  ];
  for (const [event, expected] of map) assert.equal(id(event), expected, label(event));
  for (let n = 0; n < 10; n++) {
    assert.deepEqual(actionFor(press(String(n), `Digit${n}`)), { id: 'jump-to-percent', value: n * 10, repeat: false });
  }
  // Not in the map: other letters, Shift with letters that have no Shift action (Shift+C included),
  // and Tab, Enter and Backspace outside Sync score.
  const unmapped = [
    ...'qwedghou'.split('').map((char) => letter(char)),
    ...'clkjpa'.split('').map((char) => letter(char.toUpperCase(), { shiftKey: true })),
    press('Tab', 'Tab'),
    press('Enter', 'Enter'),
    press('Backspace', 'Backspace'),
    press('Shift', 'ShiftLeft', { shiftKey: true }),
    press('F2', 'F2'),
    press(';', 'Semicolon'),
    press("'", 'Quote'),
  ];
  for (const event of unmapped) assert.equal(actionFor(event), null, label(event));
});

test('shortcuts: Caps Lock never matters; Shift is read from shiftKey', () => {
  // Caps Lock on: capitals without Shift.
  assert.equal(id(letter('R')), 'loop-toggle');
  assert.equal(id(letter('M')), 'metronome-toggle');
  assert.equal(id(letter('C')), 'count-in-toggle');
  assert.equal(id(letter('L')), 'seek-forward-10');
  assert.equal(id(letter('T')), 'tuner');
  // Caps Lock with Shift types small letters on some systems: Shift still counts.
  assert.equal(id(letter('r', { shiftKey: true })), 'loop-clear');
  assert.equal(id(letter('m', { shiftKey: true })), 'mute-toggle');
  assert.equal(id(letter('t', { shiftKey: true })), 'tab-cycle');
  assert.equal(id(letter('c', { shiftKey: true })), null);
});

test('shortcuts: letters follow the physical key on a Greek or Cyrillic layout, and the printed letter on Latin ones', () => {
  const greek = [
    ['λ', 'KeyL', 'seek-forward-10'],
    ['Λ', 'KeyL', 'seek-forward-10'],
    ['ρ', 'KeyR', 'loop-toggle'],
    ['μ', 'KeyM', 'metronome-toggle'],
    ['Μ', 'KeyM', 'metronome-toggle'],
    ['ψ', 'KeyC', 'count-in-toggle'],
    ['κ', 'KeyK', 'play-pause'],
    ['τ', 'KeyT', 'tuner'],
    ['ζ', 'KeyZ', 'loop-zoom-toggle'],
    ['α', 'KeyA', 'loop-start-here'],
    ['β', 'KeyB', 'loop-end-here'],
    ['σ', 'KeyS', 'trainer-toggle'],
    ['φ', 'KeyF', 'focus-toggle'],
    ['ς', 'KeyW', null],
  ];
  for (const [key, code, expected] of greek) assert.equal(id(press(key, code)), expected, key);
  assert.equal(id(press('Ρ', 'KeyR', { shiftKey: true })), 'loop-clear');
  assert.equal(id(press('Μ', 'KeyM', { shiftKey: true })), 'mute-toggle');
  assert.equal(id(ctrl('π', 'KeyP')), 'print');
  assert.equal(id(ctrl('ο', 'KeyO')), 'open-file');
  // Russian: the R key types к.
  assert.equal(id(press('к', 'KeyR')), 'loop-toggle');
  // AZERTY has A where QWERTY has Q and M where it has ';'; QWERTZ swaps Y and Z.
  assert.equal(id(press('a', 'KeyQ')), 'loop-start-here');
  assert.equal(id(press('q', 'KeyA')), null);
  assert.equal(id(press('m', 'Semicolon')), 'metronome-toggle');
  assert.equal(id(press(',', 'KeyM')), 'note-prev');
  assert.equal(id(press('z', 'KeyY')), 'loop-zoom-toggle');
  assert.equal(id(press('y', 'KeyZ')), 'youtube-find');
  // Ctrl/Cmd+P prints on every layout, with Caps Lock on or not.
  assert.equal(id(ctrl('P', 'KeyP')), 'print');
  assert.equal(id(ctrl('Π', 'KeyP')), 'print');
  assert.equal(id(press('p', 'KeyP', { metaKey: true })), 'print');
});

test('shortcuts: digits go by the character typed, so AZERTY Shift digits and the numpad work', () => {
  // AZERTY types & é " ' without Shift and the digits with it.
  assert.deepEqual(actionFor(press('1', 'Digit1', { shiftKey: true })), { id: 'jump-to-percent', value: 10, repeat: false });
  assert.deepEqual(actionFor(press('0', 'Digit0', { shiftKey: true })), { id: 'jump-to-percent', value: 0, repeat: false });
  assert.equal(actionFor(press('&', 'Digit1')), null);
  assert.equal(actionFor(press('é', 'Digit2')), null);
  // The numpad, with Num Lock on and off.
  assert.equal(actionFor(press('5', 'Numpad5')).value, 50);
  assert.equal(actionFor(press('9', 'Numpad9')).value, 90);
  assert.equal(id(press('ArrowLeft', 'Numpad4')), 'measure-prev');
  assert.equal(id(press('Home', 'Numpad7')), 'go-start');
  assert.equal(id(press('-', 'NumpadSubtract')), 'slower');
  assert.equal(id(press('+', 'NumpadAdd')), 'faster');
  assert.equal(id(press('/', 'NumpadDivide')), 'library-search');
  assert.equal(id(press('Enter', 'NumpadEnter'), { syncing: true }), 'sync-tap');
});

test('shortcuts: symbols go by the character typed, then by the US symbol of the key', () => {
  // < and > on the key beside the left Shift of most European keyboards; ? on French keyboards.
  assert.equal(id(press('<', 'IntlBackslash')), 'slower-5pct');
  assert.equal(id(press('>', 'IntlBackslash', { shiftKey: true })), 'faster-5pct');
  assert.equal(id(press('?', 'KeyM', { shiftKey: true })), 'shortcuts-help');
  // German: + has its own key, and AltGr (reported as Ctrl+Alt) types [ ] { } \.
  assert.equal(id(press('+', 'BracketRight')), 'faster');
  const altGr = { ctrlKey: true, altKey: true };
  assert.equal(id(press('[', 'Digit8', altGr)), 'key-down');
  assert.equal(id(press(']', 'Digit9', altGr)), 'key-up');
  assert.equal(id(press('{', 'Digit7', altGr)), 'cents-down');
  assert.equal(id(press('}', 'Digit0', altGr)), 'cents-up');
  assert.equal(id(press('\\', 'Minus', altGr)), 'key-reset');
  // Browsers that report AltGr as its own modifier, with or without Ctrl.
  const altGraph = { getModifierState: (name) => name === 'AltGraph' };
  assert.equal(id(press('[', 'Digit8', { ...altGraph, ctrlKey: true })), 'key-down');
  assert.equal(id(press('[', 'Digit8', altGraph)), 'key-down');
  assert.equal(id(press('r', 'KeyR', { getModifierState: () => { throw new TypeError('no modifiers'); } })), 'loop-toggle');
  // Letters and digits typed with AltGr, Alt or Option are characters, not shortcuts: Polish
  // AltGr+L types ł, not L.
  assert.equal(id(press('ł', 'KeyL', altGraph)), null);
  assert.equal(id(press('ł', 'KeyL', altGr)), null);
  assert.equal(id(press('€', 'KeyE', altGr)), null);
  assert.equal(id(press('@', 'KeyQ', altGr)), null);
  assert.equal(id(press('r', 'KeyR', { altKey: true })), null);
  assert.equal(id(press('1', 'Digit1', { altKey: true })), null);
  assert.equal(id(press('å', 'KeyA', { altKey: true })), null);
  assert.equal(id(press('ArrowLeft', 'ArrowLeft', { altKey: true })), null);
  // A key that types no ASCII character counts as the US symbol of that key: ü is [ and Ü is {.
  assert.equal(id(press('ü', 'BracketLeft')), 'key-down');
  assert.equal(id(press('Ü', 'BracketLeft', { shiftKey: true })), 'cents-down');
  assert.equal(id(press('ß', 'Minus')), 'slower');
  assert.equal(id(press('Dead', 'Equal')), 'faster');
  assert.equal(id(press('Dead', 'BracketRight', { shiftKey: true })), 'cents-up');
  assert.equal(id(press('Unidentified', 'Slash')), 'library-search');
  assert.equal(id(press('Dead', 'Quote')), null);
  // So does a key typing a symbol the map does not use, with Shift as pressed. French AZERTY: ^ $ *
  // sit where US keyboards have [ ] \, and Shift gives ¨ £ µ.
  assert.equal(id(press('Dead', 'BracketLeft')), 'key-down');
  assert.equal(id(press('$', 'BracketRight')), 'key-up');
  assert.equal(id(press('*', 'Backslash')), 'key-reset');
  assert.equal(id(press('Dead', 'BracketLeft', { shiftKey: true })), 'cents-down');
  assert.equal(id(press('£', 'BracketRight', { shiftKey: true })), 'cents-up');
  assert.equal(id(press('µ', 'Backslash', { shiftKey: true })), null); // US Shift+\ is |, unused
  assert.equal(id(press(')', 'Minus')), 'slower');
  // German QWERTZ: ü + # where US keyboards have [ ] \; Shift gives Ü * '.
  assert.equal(id(press('#', 'Backslash')), 'key-reset');
  assert.equal(id(press('*', 'BracketRight', { shiftKey: true })), 'cents-up');
  assert.equal(id(press("'", 'Backslash', { shiftKey: true })), null);
  // Swedish ' and British # sit on the US \ key.
  assert.equal(id(press("'", 'Backslash')), 'key-reset');
  assert.equal(id(press('#', 'Backslash')), 'key-reset');
  // The character typed comes first: QWERTZ's + (the US ] key) is faster, and AZERTY's - (the US 6
  // key) is slower, while the ) key gives the US - only because ) is not in the map.
  assert.equal(id(press('+', 'BracketRight')), 'faster');
  assert.equal(id(press('-', 'Digit6')), 'slower');
  assert.equal(id(ctrl('+', 'BracketRight')), 'zoom-in');
  // A digit keeps its own rule: it is never read as a symbol.
  assert.equal(id(press('(', 'Digit5')), null);
  // Ctrl does the same, for the listed combinations: AZERTY's Ctrl+$ is Ctrl+] (end).
  assert.equal(id(ctrl('$', 'BracketRight')), 'go-end');
  assert.equal(id(ctrl('*', 'Backslash')), null);
});

test('shortcuts: Ctrl (or Cmd) works for the listed combinations only', () => {
  const cmd = (key, code, more = {}) => press(key, code, { metaKey: true, ...more });
  const combos = [
    [ctrl('ArrowLeft', 'ArrowLeft'), 'measure-prev'],
    [ctrl('ArrowRight', 'ArrowRight'), 'measure-next'],
    [ctrl('[', 'BracketLeft'), 'go-start'],
    [ctrl(']', 'BracketRight'), 'go-end'],
    [ctrl('1', 'Digit1'), 'source-synth'],
    [ctrl('2', 'Digit2'), 'source-youtube'],
    [ctrl('3', 'Digit3'), 'source-recording'],
    [ctrl('1', 'Numpad1'), 'source-synth'],
    // AZERTY: Ctrl with the 1, 2, 3 keys arrives as Ctrl+&, Ctrl+é, Ctrl+".
    [ctrl('&', 'Digit1'), 'source-synth'],
    [ctrl('é', 'Digit2'), 'source-youtube'],
    [ctrl('"', 'Digit3'), 'source-recording'],
    [ctrl('=', 'Equal'), 'zoom-in'],
    [ctrl('+', 'Equal', { shiftKey: true }), 'zoom-in'],
    [ctrl('+', 'NumpadAdd'), 'zoom-in'],
    [ctrl('-', 'Minus'), 'zoom-out'],
    [ctrl('-', 'NumpadSubtract'), 'zoom-out'],
    [ctrl('0', 'Digit0'), 'zoom-reset'],
    [ctrl('0', 'Numpad0'), 'zoom-reset'],
    [ctrl('o', 'KeyO'), 'open-file'],
    [ctrl('O', 'KeyO'), 'open-file'],
    [ctrl('p', 'KeyP'), 'print'],
    [cmd('o', 'KeyO'), 'open-file'],
    [cmd('p', 'KeyP'), 'print'],
    [cmd('=', 'Equal'), 'zoom-in'],
    [cmd('ArrowRight', 'ArrowRight'), 'measure-next'],
  ];
  for (const [event, expected] of combos) assert.equal(id(event), expected, label(event));
  assert.equal(id(ctrl('[', 'BracketLeft'), { loopOn: true }), 'go-loop-start');
  // Every other combination is left to the browser and the system.
  const others = [
    ...'rsacvxzklmftbnjy'.split('').map((char) => ctrl(char, `Key${char.toUpperCase()}`)),
    ctrl('O', 'KeyO', { shiftKey: true }),
    ctrl('P', 'KeyP', { shiftKey: true }),
    ctrl('4', 'Digit4'),
    ctrl('9', 'Digit9'),
    ctrl(' ', 'Space'),
    ctrl('Home', 'Home'),
    ctrl('End', 'End'),
    ctrl('ArrowUp', 'ArrowUp'),
    ctrl('ArrowLeft', 'ArrowLeft', { shiftKey: true }),
    ctrl('{', 'BracketLeft', { shiftKey: true }),
    ctrl('\\', 'Backslash'),
    ctrl('/', 'Slash'),
    ctrl(',', 'Comma'),
    ctrl('Escape', 'Escape'),
    ctrl('Enter', 'Enter', {}),
    ctrl('F1', 'F1'),
  ];
  for (const event of others) assert.equal(actionFor(event), null, label(event));
});

test('shortcuts: arrows depend on the source and on Sync score', () => {
  // Sounds: measures, beats and notes.
  assert.equal(id(left), 'measure-prev');
  assert.equal(id(right), 'measure-next');
  assert.equal(id(withShift(left)), 'beat-prev');
  assert.equal(id(withShift(right)), 'beat-next');
  assert.equal(id(withCtrl(left)), 'measure-prev');
  assert.equal(id(press(',', 'Comma')), 'note-prev');
  assert.equal(id(press('.', 'Period')), 'note-next');
  for (const source of ['youtube', 'recording']) {
    // Before Sync score: 5 s, 1 s and frames.
    assert.equal(id(left, { source }), 'seek-back-5');
    assert.equal(id(right, { source }), 'seek-forward-5');
    assert.equal(id(withShift(left), { source }), 'seek-back-1');
    assert.equal(id(withShift(right), { source }), 'seek-forward-1');
    assert.equal(id(press(',', 'Comma'), { source }), 'frame-prev');
    assert.equal(id(press('.', 'Period'), { source }), 'frame-next');
    // Ctrl+arrows move 5 s too, and the handler says once that Sync score makes them measures.
    assert.deepEqual(actionFor(withCtrl(left), { source }), { id: 'seek-back-5', hint: 'sync-score', repeat: true });
    assert.deepEqual(actionFor(withCtrl(right), { source }), { id: 'seek-forward-5', hint: 'sync-score', repeat: true });
    // Without a score there is nothing to sync, so no hint.
    assert.deepEqual(actionFor(withCtrl(right), { source, hasScore: false }), { id: 'seek-forward-5', repeat: true });
    // Synced: Ctrl+arrows step measures; the arrows stay 5 s, Shift+arrows 1 s.
    const synced = { source, synced: true };
    assert.deepEqual(actionFor(withCtrl(left), synced), { id: 'measure-prev', repeat: true });
    assert.deepEqual(actionFor(withCtrl(right), synced), { id: 'measure-next', repeat: true });
    assert.equal(id(left, synced), 'seek-back-5');
    assert.equal(id(right, synced), 'seek-forward-5');
    assert.equal(id(withShift(right), synced), 'seek-forward-1');
    assert.equal(id(press('.', 'Period'), synced), 'frame-next');
  }
  // Sounds steps measures with or without Ctrl, synced or not.
  assert.equal(id(right, { synced: true }), 'measure-next');
  assert.equal(id(withCtrl(right), { synced: true }), 'measure-next');
  // Home goes to the loop start while a loop is on.
  assert.equal(id(press('Home', 'Home'), { loopOn: true }), 'go-loop-start');
  assert.equal(id(press('End', 'End'), { loopOn: true }), 'go-end');
});

test('shortcuts: a focused measure and the timeline keep their own arrows', () => {
  const measure = node('BUTTON');
  const onMeasure = { onMeasure: true };
  const at = (event, target) => ({ ...event, target });
  assert.equal(id(at(up, measure), onMeasure), 'measure-above');
  assert.equal(id(at(down, measure), onMeasure), 'measure-below');
  assert.equal(id(at(press('Home', 'Home'), measure), onMeasure), 'measure-first');
  assert.equal(id(at(press('End', 'End'), measure), onMeasure), 'measure-last');
  // Left and Right step measures with the focus following, on any source.
  assert.equal(id(at(left, measure), { ...onMeasure, source: 'youtube' }), 'measure-prev');
  assert.equal(id(at(right, measure), { ...onMeasure, source: 'recording' }), 'measure-next');

  // The timeline: Up steps forward like Right and Down back like Left; it keeps Home and End.
  // Measures on Sounds, 5 s on YouTube and Recording (synced too), where Ctrl gives measures.
  const seek = node('INPUT', { type: 'range' });
  const onTimeline = { onTimeline: true };
  assert.equal(id(at(up, seek), onTimeline), 'measure-next');
  assert.equal(id(at(down, seek), onTimeline), 'measure-prev');
  assert.equal(id(at(left, seek), onTimeline), 'measure-prev');
  assert.equal(id(at(up, seek), { ...onTimeline, source: 'youtube' }), 'seek-forward-5');
  assert.equal(id(at(down, seek), { ...onTimeline, source: 'recording' }), 'seek-back-5');
  const syncedTimeline = { ...onTimeline, source: 'youtube', synced: true };
  assert.equal(id(at(up, seek), syncedTimeline), 'seek-forward-5');
  assert.equal(id(at(left, seek), syncedTimeline), 'seek-back-5');
  assert.equal(id(at(withCtrl(up), seek), syncedTimeline), 'measure-next');
  assert.equal(id(at(withShift(up), seek), onTimeline), 'beat-next');
  assert.equal(id(at(withCtrl(down), seek), onTimeline), 'measure-prev');
  assert.equal(actionFor(at(press('Home', 'Home'), seek), onTimeline), null);
  assert.equal(actionFor(at(press('PageUp', 'PageUp'), seek), onTimeline), null);
});

test('shortcuts: a held key repeats steps, seeks, speed, key, cents, volume and zoom, never a toggle', () => {
  const repeats = (event, context) => actionFor(event, context).repeat;
  const repeating = [
    left, right, withShift(left), withShift(right), up, down, letter('j'), letter('l'),
    press(',', 'Comma'), press('.', 'Period'), press('-', 'Minus'), press('=', 'Equal'),
    press('<', 'Comma', { shiftKey: true }), press('>', 'Period', { shiftKey: true }),
    press('[', 'BracketLeft'), press(']', 'BracketRight'),
    press('{', 'BracketLeft', { shiftKey: true }), press('}', 'BracketRight', { shiftKey: true }),
    ctrl('=', 'Equal'), ctrl('-', 'Minus'), withCtrl(left),
  ];
  for (const event of repeating) {
    assert.equal(repeats(event), true, label(event));
    assert.equal(repeats(event, { source: 'youtube' }), true, `${label(event)} on YouTube`);
  }
  assert.equal(repeats(up, { onMeasure: true }), true);
  const once = [
    space, letter('k'), letter('p'), letter('r'), letter('R', { shiftKey: true }), letter('m'), letter('c'),
    letter('M', { shiftKey: true }), letter('f'), letter('i'), letter('v'), letter('t'), letter('T', { shiftKey: true }),
    letter('x'), letter('s'), letter('z'), letter('a'), letter('b'), letter('n'), letter('y'),
    press('\\', 'Backslash'), press('Home', 'Home'), press('End', 'End'), press('5', 'Digit5'), press('/', 'Slash'),
    press('?', 'Slash', { shiftKey: true }), press('Escape', 'Escape'), ctrl('o', 'KeyO'), ctrl('p', 'KeyP'),
    ctrl('1', 'Digit1'), ctrl('0', 'Digit0'), ctrl('[', 'BracketLeft'),
  ];
  for (const event of once) assert.equal(repeats(event), false, label(event));
  assert.equal(repeats(letter('t'), { syncing: true }), false);
  assert.equal(repeats(press('Backspace', 'Backspace'), { syncing: true }), false);
});

test('shortcuts: while syncing, T and Enter tap a downbeat, Backspace undoes it and Esc finishes', () => {
  const syncing = { source: 'recording', syncing: true };
  assert.equal(id(letter('t'), syncing), 'sync-tap');
  assert.equal(id(letter('T'), syncing), 'sync-tap');
  assert.equal(id(press('τ', 'KeyT'), syncing), 'sync-tap');
  assert.equal(id(press('Enter', 'Enter'), syncing), 'sync-tap');
  assert.equal(id(press('Backspace', 'Backspace'), syncing), 'sync-undo');
  assert.equal(id(press('Escape', 'Escape'), syncing), 'sync-done');
  // Space still plays and pauses, Shift+T is still TAB, and the rest of the map works.
  assert.equal(id(space, syncing), 'play-pause');
  assert.equal(id(letter('T', { shiftKey: true }), syncing), 'tab-cycle');
  assert.equal(id(letter('j'), syncing), 'seek-back-10');
  // Enter on a button or a link presses it instead.
  assert.equal(actionFor(press('Enter', 'Enter', { target: node('BUTTON') }), syncing), null);
  const link = node('A', { href: '#help' });
  assert.equal(actionFor(press('Enter', 'Enter', { target: node('SPAN', { parent: link }) }), syncing), null);
  // A loop handle has nothing to press: Enter taps there.
  const handle = node('BUTTON', { className: 'loop-handle loop-handle-end' });
  assert.equal(id(press('Enter', 'Enter', { target: handle }), syncing), 'sync-tap');
  // Outside Sync score T is the tuner, and Enter and Backspace are not shortcuts.
  assert.equal(id(letter('t')), 'tuner');
  assert.equal(actionFor(press('Enter', 'Enter')), null);
  assert.equal(actionFor(press('Backspace', 'Backspace')), null);
});

test('shortcuts: fields, dropdowns, dialogs, the library and IME composition keep their keys', () => {
  const keys = [
    letter('r'), space, left, up, press('Home', 'Home'), press('-', 'Minus'), press('[', 'BracketLeft'),
    press('Escape', 'Escape'), press('5', 'Digit5'), ctrl('=', 'Equal'), ctrl('1', 'Digit1'), letter('t'),
  ];
  const fields = [
    node('INPUT', { type: 'text' }),
    node('INPUT', { type: 'number' }),
    node('INPUT', { type: 'search' }),
    node('SELECT'),
    node('TEXTAREA'),
    node('DIV', { isContentEditable: true }),
  ];
  for (const target of fields) {
    for (const event of keys) assert.equal(actionFor({ ...event, target }), null, `${target.tagName} ${label(event)}`);
    // Open and Print come back even there, so that the browser's own never run.
    assert.equal(id({ ...ctrl('o', 'KeyO'), target }), 'open-file');
    assert.equal(id({ ...ctrl('p', 'KeyP'), target }), 'print');
  }
  for (const context of [{ dialogOpen: true }, { libraryOpen: true }]) {
    for (const event of keys) assert.equal(actionFor(event, context), null, label(event));
    assert.equal(id(ctrl('o', 'KeyO'), context), 'open-file');
    assert.equal(id(ctrl('p', 'KeyP'), context), 'print');
  }
  // The Practice guide names ? and F1 beside its link to the sheet: there (only) they open it.
  const question = press('?', 'Slash', { shiftKey: true });
  const f1 = press('F1', 'F1');
  assert.equal(actionFor(question, { dialogOpen: true }), null);
  assert.equal(actionFor(f1, { dialogOpen: true }), null);
  assert.equal(id(question, { dialogOpen: true, guideOpen: true }), 'shortcuts-help');
  assert.equal(id(f1, { dialogOpen: true, guideOpen: true }), 'shortcuts-help');
  for (const event of keys) assert.equal(actionFor(event, { dialogOpen: true, guideOpen: true }), null, label(event));
  // IME composition.
  assert.equal(actionFor({ ...letter('r'), isComposing: true }), null);
  assert.equal(actionFor(press('Process', 'KeyR')), null);
  assert.equal(actionFor({ ...letter('r'), keyCode: 229 }), null);
  assert.equal(actionFor(null), null);
  // A dropdown that kept focus after a mouse press: letters and Space are shortcuts again, while
  // Up, Down, Home and End still choose.
  const select = node('SELECT');
  const stray = { strayDropdown: true };
  assert.equal(id({ ...letter('r'), target: select }, stray), 'loop-toggle');
  assert.equal(id({ ...space, target: select }, stray), 'play-pause');
  assert.equal(id({ ...left, target: select }, stray), 'measure-prev');
  for (const event of [up, down, press('Home', 'Home'), press('End', 'End')]) {
    assert.equal(actionFor({ ...event, target: select }, stray), null, label(event));
  }
  // Sliders keep their navigation keys only.
  const volume = node('INPUT', { type: 'range' });
  assert.equal(id({ ...letter('r'), target: volume }), 'loop-toggle');
  assert.equal(id({ ...space, target: volume }), 'play-pause');
  assert.equal(actionFor({ ...left, target: volume }), null);
  const handle = node('BUTTON', { role: 'slider' });
  assert.equal(actionFor({ ...left, target: handle }), null);
  assert.equal(id({ ...space, target: handle }), 'play-pause');
  assert.equal(id({ ...letter('b'), target: handle }), 'loop-end-here');
});

test('shortcuts: Space presses a control reached with the keyboard, and plays after a mouse click', () => {
  const button = node('BUTTON');
  assert.equal(spaceBelongsTo(button, true), true);
  assert.equal(spaceBelongsTo(button, false), false);
  assert.equal(actionFor(press(' ', 'Space', { target: button }), { keyboardFocus: true }), null);
  assert.equal(id(press(' ', 'Space', { target: button }), { keyboardFocus: false }), 'play-pause');
  // Told nothing, a focused control keeps Space, as browsers do.
  assert.equal(spaceBelongsTo(button), true);
  assert.equal(actionFor(press(' ', 'Space', { target: button })), null);
  // K is not Space: it plays on a focused button too.
  assert.equal(id(press('k', 'KeyK', { target: button }), { keyboardFocus: true }), 'play-pause');
  // The icon inside a button, and the other controls Space presses.
  assert.equal(spaceBelongsTo(node('SPAN', { parent: button }), true), true);
  for (const role of ['button', 'switch', 'checkbox', 'radio', 'menuitem', 'tab', 'option']) {
    assert.equal(spaceBelongsTo(node('DIV', { role }), true), true, role);
  }
  assert.equal(spaceBelongsTo(node('SUMMARY'), true), true);
  // Nothing to press: the page, a slider, a loop handle or a measure of the score.
  assert.equal(spaceBelongsTo(body, true), false);
  assert.equal(spaceBelongsTo(node('DIV', { role: 'slider' }), true), false);
  assert.equal(spaceBelongsTo(null, true), false);
  const handle = node('BUTTON', { className: 'loop-handle loop-handle-start' });
  assert.equal(spaceBelongsTo(handle, true), false);
  assert.equal(spaceBelongsTo(node('SPAN', { parent: handle }), true), false);
  assert.equal(id(press(' ', 'Space', { target: handle }), { keyboardFocus: true }), 'play-pause');
  assert.equal(id(press(' ', 'Space', { target: button }), { onMeasure: true, keyboardFocus: true }), 'play-pause');
});

test('focus origin: decided when focus moves, by the input that came last', () => {
  const origin = new FocusOrigin();
  const [a, b, opener] = [node('BUTTON'), node('BUTTON'), node('BUTTON')];
  // Before any input a focused control counts as reached with the keyboard, as browsers have it.
  assert.equal(origin.keyboardFocus(a), true);
  // A click focuses A: Space plays, even after other keys (R) were pressed on it.
  origin.pointerDown();
  origin.focusIn(a);
  assert.equal(origin.keyboardFocus(a), false);
  origin.keyDown();
  assert.equal(origin.keyboardFocus(a), false);
  // Tab to B: Space presses B; Shift+Tab back to A: A too, now.
  origin.keyDown();
  origin.focusIn(b);
  assert.equal(origin.keyboardFocus(b), true);
  origin.keyDown();
  origin.focusIn(a);
  assert.equal(origin.keyboardFocus(a), true);
  // A click on the focused A moves no focus, but Space plays after it.
  origin.pointerDown();
  assert.equal(origin.keyboardFocus(a), false);
  // A popover closed with the mouse hands focus back to its opener: Space plays there.
  origin.pointerDown();
  origin.focusIn(opener);
  assert.equal(origin.keyboardFocus(opener), false);
  // Opened again, focus goes into the popover (B); closed with Esc, the opener is reached with the
  // keyboard: Space presses it.
  origin.focusIn(b);
  origin.keyDown();
  origin.focusIn(opener);
  assert.equal(origin.keyboardFocus(opener), true);
  // The window coming back to the front focuses the same element again: nothing changes.
  origin.pointerDown();
  origin.focusIn(a);
  origin.keyDown(); // Alt+Tab to another window, and back
  origin.focusIn(a);
  assert.equal(origin.keyboardFocus(a), false);
  // An element focus never moved to (the page itself) goes by the last input.
  assert.equal(origin.keyboardFocus(body), true);
  origin.pointerDown();
  assert.equal(origin.keyboardFocus(body), false);
});

test('focus origin: follows a document in the capture phase, and stops when told', () => {
  const listeners = new Map();
  const document = {
    addEventListener(type, listener, capture) {
      assert.equal(capture, true, type);
      listeners.set(type, listener);
    },
    removeEventListener(type, listener, capture) {
      assert.equal(capture, true, type);
      if (listeners.get(type) === listener) listeners.delete(type);
    },
  };
  const origin = new FocusOrigin();
  const stop = origin.watch(document);
  assert.deepEqual([...listeners.keys()].sort(), ['focusin', 'keydown', 'pointerdown']);
  const button = node('BUTTON');
  listeners.get('pointerdown')({ type: 'pointerdown' });
  listeners.get('focusin')({ type: 'focusin', target: button });
  assert.equal(origin.keyboardFocus(button), false);
  assert.equal(id(press(' ', 'Space', { target: button }), { keyboardFocus: origin.keyboardFocus(button) }), 'play-pause');
  const next = node('BUTTON');
  listeners.get('keydown')({ type: 'keydown', key: 'Tab' });
  listeners.get('focusin')({ type: 'focusin', target: next });
  assert.equal(origin.keyboardFocus(next), true);
  assert.equal(actionFor(press(' ', 'Space', { target: next }), { keyboardFocus: origin.keyboardFocus(next) }), null);
  stop();
  assert.equal(listeners.size, 0);
});

test('shortcuts: the ? sheet has a row for every action a key can give, and none for any other', () => {
  assert.deepEqual(
    SHORTCUT_SHEET.map((group) => group.group),
    ['Playback', 'Moving around', 'Loop', 'Speed and key', 'Sound', 'View and tools', 'Files', 'While syncing'],
  );
  const listed = new Set();
  for (const { rows } of SHORTCUT_SHEET) {
    for (const row of rows) {
      assert.ok(row.keys.length > 0 && row.keys.every((keys) => typeof keys === 'string' && keys.trim()), row.label);
      assert.ok(row.label.length > 0 && row.label.length <= 80, row.label);
      assert.ok(row.actions.length > 0, row.label);
      for (const action of row.actions) listed.add(action);
    }
  }
  const given = new Set();
  for (const event of everyPress()) {
    for (const context of everyContext()) {
      const action = actionFor(event, context);
      if (action) given.add(action.id);
    }
  }
  assert.deepEqual([...given].sort(), [...listed].sort());
});

test('typing targets: text fields and dropdowns keep their keys, sliders and buttons do not', () => {
  const el = (tagName, extra = {}) => ({ nodeType: 1, tagName, isContentEditable: false, ...extra });
  assert.equal(ownsKeys(el('INPUT', { type: 'range' })), false);
  assert.equal(ownsKeys(el('INPUT', { type: 'RANGE' })), false);
  for (const type of ['number', 'search', 'text', 'checkbox', 'file']) {
    assert.equal(ownsKeys(el('INPUT', { type })), true, type);
    assert.equal(ownsKeys(el('INPUT', { type }), ' '), true, type + ' + Space');
  }
  assert.equal(ownsKeys(el('SELECT', { type: 'select-one' })), true);
  assert.equal(ownsKeys(el('SELECT', { type: 'select-one' }), 'ArrowLeft'), true);
  assert.equal(ownsKeys(el('TEXTAREA')), true);
  assert.equal(ownsKeys(el('DIV', { isContentEditable: true })), true);
  assert.equal(ownsKeys(el('BUTTON', { type: 'button' })), false);
  assert.equal(ownsKeys(el('BUTTON', { type: 'button' }), 'ArrowLeft'), false);
  assert.equal(ownsKeys(el('BODY')), false);
  assert.equal(ownsKeys(null), false);
  assert.equal(ownsKeys({ nodeType: 9 }), false); // the document itself
});

test('sliders: Space and letters stay shortcuts; the timeline steps measures with every arrow', () => {
  const el = (tagName, extra = {}) => ({ nodeType: 1, tagName, isContentEditable: false, ...extra });
  const timeline = el('INPUT', { type: 'range', id: 'seek' });
  const volume = el('INPUT', { type: 'range', id: 'volume' });
  // Space and the letter keys go to the shortcuts on any slider.
  for (const key of [' ', 'l', 'm', '-', '[']) {
    assert.equal(ownsKeys(volume, key, timeline), false, 'volume ' + key);
    assert.equal(ownsKeys(timeline, key, timeline), false, 'timeline ' + key);
  }
  // The volume slider keeps every navigation key, so a keyboard user can still set the level.
  for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']) {
    assert.equal(ownsKeys(volume, key, timeline), true, 'volume ' + key);
  }
  // The timeline gives its arrows to the measure steps (a 0.01-beat step is invisible) and keeps
  // Home/End/PageUp/PageDown.
  for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) {
    assert.equal(ownsKeys(timeline, key, timeline), false, 'timeline ' + key);
  }
  for (const key of ['Home', 'End', 'PageUp', 'PageDown']) {
    assert.equal(ownsKeys(timeline, key, timeline), true, 'timeline ' + key);
  }
  // A role=slider control (the loop handles on the score) keeps its navigation keys too.
  const handle = el('BUTTON', { getAttribute: (name) => (name === 'role' ? 'slider' : null) });
  assert.equal(ownsKeys(handle, 'ArrowLeft'), true);
  assert.equal(ownsKeys(handle, 'End'), true);
  assert.equal(ownsKeys(handle, ' '), false);
  assert.equal(ownsKeys(handle, 'r'), false);
  // On the timeline every arrow steps (Up as Right, Down as Left): measures on Sounds, 5 s on YouTube
  // and Recording. Space plays there, and Home and End stay the slider's.
  const onTimeline = (key, context = {}) => id({ key, code: key, target: timeline }, { onTimeline: true, ...context });
  assert.equal(onTimeline('ArrowRight'), 'measure-next');
  assert.equal(onTimeline('ArrowUp'), 'measure-next');
  assert.equal(onTimeline('ArrowLeft'), 'measure-prev');
  assert.equal(onTimeline('ArrowDown'), 'measure-prev');
  assert.equal(onTimeline('ArrowUp', { source: 'youtube' }), 'seek-forward-5');
  assert.equal(onTimeline('ArrowDown', { source: 'recording', synced: true }), 'seek-back-5');
  assert.equal(id({ key: ' ', code: 'Space', target: timeline }, { onTimeline: true }), 'play-pause');
  assert.equal(onTimeline('Home'), null);
  assert.equal(onTimeline('End'), null);
  // Away from the timeline Up and Down are the volume; on the volume slider they are its own.
  assert.equal(id(up), 'volume-up');
  assert.equal(id(down), 'volume-down');
  assert.equal(actionFor({ ...up, target: volume }), null);
});

test('zoom: − and + move along the 10% grid between 60% and 160%, so 100% is always reachable', () => {
  const walk = (from, direction) => {
    const seen = [from];
    for (let i = 0; i < 20; i++) {
      const next = stepZoom(seen.at(-1), direction);
      if (next === seen.at(-1)) break;
      seen.push(next);
    }
    return seen;
  };
  assert.deepEqual(walk(1, -1), [1, 0.9, 0.8, 0.7, 0.6]);
  assert.deepEqual(walk(0.6, 1), [0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6]);
  assert.deepEqual(walk(1.6, -1).slice(0, 7), [1.6, 1.5, 1.4, 1.3, 1.2, 1.1, 1]);
  // The old 65% floor and its 75/85/95% steps snap back onto the grid.
  assert.equal(stepZoom(0.65, 1), 0.7);
  assert.equal(stepZoom(0.65, -1), 0.6);
  assert.equal(stepZoom(0.95, 1), 1);
  assert.equal(stepZoom(1.15, -1), 1.1);
  assert.equal(stepZoom(ZOOM.min, -1), ZOOM.min);
  assert.equal(stepZoom(ZOOM.max, 1), ZOOM.max);
  assert.equal(clampZoom(5), ZOOM.max);
  assert.equal(clampZoom(0.2), ZOOM.min);
  assert.equal(clampZoom(1.2000000000000002), 1.2);
  assert.equal(clampZoom(NaN), 1);
});

test('reveal cursor: scrolls only when the cursor is off screen, to 36px below the top or to the title', () => {
  // A phone score view 76..639 (563px) and a 157px tall system.
  const view = { viewTop: 76, viewBottom: 639 };
  const at = (scrollTop, contentTop, height = 157) =>
    cursorScrollTarget({ ...view, scrollTop, cursorTop: 76 + contentTop - scrollTop, cursorBottom: 76 + contentTop + height - scrollTop });
  // Already on screen (with 12px / 24px margins): no scroll.
  assert.equal(at(0, 120), null);
  assert.equal(at(0, 382), null); // bottom at 539 + 76 = 615 = viewBottom - 24
  assert.equal(at(454, 490), null);
  // Cut by the bottom edge or below it: the system moves up to 36px under the top edge.
  assert.equal(at(0, 489), 453);
  assert.equal(at(0, 2124), 2088);
  // Above the view: the same alignment...
  assert.equal(at(5969, 1613), 1577);
  // ...except in the opening systems, which show with the score at the top, title included.
  assert.equal(at(5969, 130), 0);
  assert.equal(at(1411, 382), 0);
  assert.equal(at(1411, 383), 347);
  // A system taller than the view still gets its top shown.
  assert.equal(at(0, 700, 900), 664);
  assert.equal(at(664, 700, 900), null);
});

test('measure navigation: up and down land on the closest measure of the neighbouring system', () => {
  // Three systems: 0-3 (top 0), 4-6 (top 120), 7-8 (top 240); measure 5 has no drawing.
  const region = (index, x, width, top) => ({ index, x, width, top, height: 100 });
  const regions = [
    region(0, 0, 100, 0), region(1, 100, 100, 0), region(2, 200, 100, 0), region(3, 300, 100, 0),
    region(4, 0, 180, 120), undefined, region(6, 260, 140, 120),
    region(7, 0, 250, 240), region(8, 250, 150, 240),
  ];
  assert.equal(systemNeighbour(regions, 1, 1), 4); // centre 150 → measure 4 (0-180)
  assert.equal(systemNeighbour(regions, 3, 1), 6);
  assert.equal(systemNeighbour(regions, 6, 1), 8);
  assert.equal(systemNeighbour(regions, 4, 1), 7);
  assert.equal(systemNeighbour(regions, 8, -1), 6);
  assert.equal(systemNeighbour(regions, 4, -1), 0);
  assert.equal(systemNeighbour(regions, 6, -1), 3);
  // The first and last systems stay put; a measure without a drawing too.
  assert.equal(systemNeighbour(regions, 2, -1), 2);
  assert.equal(systemNeighbour(regions, 7, 1), 7);
  assert.equal(systemNeighbour(regions, 5, 1), 5);
  // A system whose first staff starts lower still counts as one row.
  const ragged = [region(0, 0, 100, 0), { index: 1, x: 0, width: 200, top: 140, height: 80 }, region(2, 200, 200, 120)];
  assert.equal(systemNeighbour(ragged, 0, 1), 1);
  assert.equal(systemNeighbour(ragged, 2, -1), 0);
});

test('Restore score defaults puts the transport back exactly as a freshly opened score', () => {
  const measures = [4, 4, 4, 4, 4, 4].map((beats, index) => ({ index, label: String(index + 1), startBeat: index * 4, beats, timeSignature: '4/4' }));
  const score = {
    parts: [{ id: 'P1', instrument: 'vocal' }, { id: 'P2', instrument: 'piano' }, { id: 'P3', instrument: 'piano' }],
    measures,
    tempos: [{ beat: 0, bpm: 96 }],
    events: [],
    totalBeats: 24,
  };
  const audio = { now: 0, start: async () => {}, stop() {}, note() {}, click() {} };
  const fresh = new Transport(audio, () => {});
  fresh.setScore(score);
  const defaults = practiceDefaults(score);
  for (const key of ['rate', 'loop', 'first', 'last', 'metro', 'countIn']) {
    assert.equal(defaults[key], fresh[key], key);
  }
  assert.deepEqual(defaults.voices, fresh.voices);

  // A practised-on transport goes back to the same state.
  const used = new Transport(audio, () => {});
  used.setScore(score);
  Object.assign(used, { rate: 0.5, loop: true, first: 2, last: 4, metro: true, countIn: true });
  used.voices.P2 = 'bouzouki';
  Object.assign(used, practiceDefaults(score));
  for (const key of ['rate', 'loop', 'first', 'last', 'metro', 'countIn']) assert.equal(used[key], fresh[key], key);
  assert.deepEqual(used.voices, fresh.voices);
  // Defaults are a fresh object every time, so editing one never leaks into the next reset.
  assert.notEqual(practiceDefaults(score).voices, practiceDefaults(score).voices);

  const short = { ...score, measures: measures.slice(0, 2) };
  assert.equal(practiceDefaults(short).last, 1);
});

test('zoom keeps the cursor in view only when part of it was showing', () => {
  const view = { viewTop: 76, viewBottom: 639 };
  const shows = (cursorTop, cursorBottom) => cursorShows({ ...view, cursorTop, cursorBottom });
  assert.equal(shows(100, 257), true);
  assert.equal(shows(600, 757), true); // cut by the bottom edge
  assert.equal(shows(-60, 97), true); // cut by the top edge
  assert.equal(shows(-2000, 2000), true); // a system taller than the view
  // Scrolled away from it (or reading along with a recording the cursor does not follow).
  assert.equal(shows(639, 796), false);
  assert.equal(shows(-81, 76), false);
  assert.equal(shows(3000, 3157), false);
});

test('Restore score defaults during a count-in goes straight into the music; playback otherwise carries on', () => {
  const measures = [4, 4, 4, 4, 4, 4].map((beats, index) => ({ index, label: String(index + 1), startBeat: index * 4, beats, timeSignature: '4/4' }));
  const score = {
    parts: [{ id: 'P1', instrument: 'vocal' }, { id: 'P2', instrument: 'piano' }],
    measures,
    tempos: [{ beat: 0, bpm: 96 }],
    events: [],
    totalBeats: 24,
  };
  const audio = { now: 10, start: async () => {}, stop() {}, note() {}, click() {} };
  const player = new Transport(audio, () => {});
  const paused = new Transport(audio, () => {});
  try {
    player.setScore(score);
    // Play pressed in the middle of bar 2 at 50% with a loop and count-in on: the count leads into bar 2.
    Object.assign(player, { rate: 0.5, loop: true, first: 1, last: 2, countIn: true, metro: true });
    player.beat = 5;
    player.restart(true);
    audio.now = 11.5; // the second of four counts (1.25 s each at 48 BPM)
    player.pump(); // a scheduler tick
    assert.equal(player.inCountIn(), true);
    assert.equal(player.countLabel, '2');
    let restarts = 0;
    const restart = player.restart.bind(player);
    player.restart = (withCountIn) => {
      restarts += 1;
      return restart(withCountIn);
    };

    restorePracticeDefaults(player, score, (p) => {
      p.voices.P1 = 'accordion'; // runs inside the same change, as main.js's vocal-staff preference does
    });
    assert.equal(player.playing, true);
    assert.equal(player.countIn, false);
    assert.equal(player.inCountIn(), false);
    assert.equal(player.countingIn, false);
    assert.equal(player.countPoints, null);
    assert.equal(player.beat, 4, 'the music starts at the bar the count led into');
    assert.ok(player.anchor - audio.now < 0.05, 'without a new count');
    assert.deepEqual(
      { rate: player.rate, loop: player.loop, first: player.first, last: player.last, metro: player.metro },
      { rate: 1, loop: false, first: 0, last: 3, metro: false },
    );
    assert.deepEqual(player.voices, { P1: 'accordion', P2: 'piano' });

    // During the music (count-in switched on again meanwhile) a reset restarts once, with no count.
    audio.now = 13;
    player.countIn = true;
    restarts = 0;
    restorePracticeDefaults(player, score);
    assert.equal(restarts, 1);
    assert.equal(player.playing, true);
    assert.equal(player.countingIn, false);
    assert.equal(player.countIn, false);
    assert.ok(player.beat > 4, 'playback carries on from where it was');

    // Paused, nothing starts.
    paused.setScore(score);
    paused.countIn = true;
    restorePracticeDefaults(paused, score);
    assert.equal(paused.playing, false);
    assert.equal(paused.countIn, false);
  } finally {
    player.pause();
    paused.pause();
  }
});
