import assert from 'node:assert/strict';
import test from 'node:test';
import { QUARTER_TICKS, beamable, dropUnbeamableBeams, guardUnbeamableBeams } from '../src/score/beam-guard.js';
import {
  PRINT_PAGE_MM,
  PAGE_ASPECT,
  UNITS_STEPS,
  firstUnitsStep,
  unitsNeeded,
  nextUnitsStep,
  folioText,
  transpositionNote,
  regionOf,
  paperForLocale,
  PRINT_DONE_EVENTS,
  untilPrintDone,
} from '../src/score/print-format.js';
import { FUSE_SENTINEL, readFuses, disableFuses } from '../scripts/electron-fuses.mjs';
import { readFileSync } from 'node:fs';

// A VexFlowVoiceEntry as OSMD keeps it: only vfStaveNote.getIntrinsicTicks() matters to the guard.
const entry = (ticks) => ({ vfStaveNote: { getIntrinsicTicks: () => ticks } });
const EIGHTH = QUARTER_TICKS / 2;
const SIXTEENTH = QUARTER_TICKS / 4;

test('beam guard keeps beams over eighths and shorter, drops any group with a note drawn as a quarter or longer', () => {
  assert.equal(QUARTER_TICKS, 16384 / 4);
  assert.equal(beamable(['beam', [entry(EIGHTH), entry(EIGHTH)]]), true);
  assert.equal(beamable(['beam', [entry(EIGHTH * 1.5), entry(SIXTEENTH)]]), true, 'dotted eighth + sixteenth');
  // A beamed quarter-note tuplet (7:4, or 3:2 triplets): VexFlow draws quarters and throws.
  assert.equal(beamable(['beam', [entry(QUARTER_TICKS), entry(QUARTER_TICKS), entry(QUARTER_TICKS)]]), false);
  // Not only the first note: an eighth-quarter-eighth group would draw its quarter as an eighth.
  assert.equal(beamable(['beam', [entry(EIGHTH), entry(QUARTER_TICKS), entry(EIGHTH)]]), false);
  assert.equal(beamable(['beam', [entry(EIGHTH), entry(QUARTER_TICKS * 2)]]), false, 'half note');
  // Entries without a VexFlow note (not drawn) do not count.
  assert.equal(beamable(['beam', [entry(EIGHTH), {}, { vfStaveNote: null }, entry(EIGHTH)]]), true);
  assert.equal(beamable(['beam', []]), true);
  assert.equal(beamable(undefined), true);
});

test('dropUnbeamableBeams filters every voice in place and leaves other data alone', () => {
  const ok = ['b1', [entry(EIGHTH), entry(EIGHTH)]];
  const bad = ['b2', [entry(QUARTER_TICKS), entry(QUARTER_TICKS)]];
  const ok2 = ['b3', [entry(SIXTEENTH), entry(SIXTEENTH)]];
  const beams = { 1: [ok, bad, ok2], 2: [bad], 5: [ok2] };
  const same = dropUnbeamableBeams(beams);
  assert.equal(same, beams);
  assert.deepEqual(beams[1], [ok, ok2]);
  assert.deepEqual(beams[2], []);
  assert.deepEqual(beams[5], [ok2]);
  assert.equal(dropUnbeamableBeams(undefined), undefined);
  assert.deepEqual(dropUnbeamableBeams({ 1: 'not a list' }), { 1: 'not a list' });
});

test('guardUnbeamableBeams patches VexFlowMeasure.finalizeBeams once, filtering before OSMD draws the beams', () => {
  const calls = [];
  class VexFlowMeasure {
    constructor(beams) { this.beams = beams; }
    finalizeBeams(flag) {
      calls.push({ flag, voices: Object.fromEntries(Object.entries(this.beams).map(([v, groups]) => [v, groups.map((g) => g[0])])) });
      return 'drawn';
    }
  }
  const module = { VexFlowMeasure };
  assert.equal(guardUnbeamableBeams(module), true);
  assert.equal(guardUnbeamableBeams(module), false, 'a second call does not wrap again');
  assert.equal(guardUnbeamableBeams({ default: module }), false, 'the same class through module.default');
  const measure = new VexFlowMeasure({
    0: [['triplet', [entry(QUARTER_TICKS), entry(QUARTER_TICKS), entry(QUARTER_TICKS)]], ['eighths', [entry(EIGHTH), entry(EIGHTH)]]],
  });
  assert.equal(measure.finalizeBeams('arg'), 'drawn');
  assert.deepEqual(calls, [{ flag: 'arg', voices: { 0: ['eighths'] } }]);
  // A measure without beams still reaches OSMD's own method.
  const empty = new VexFlowMeasure(undefined);
  empty.beams = undefined;
  assert.throws(() => empty.finalizeBeams(), TypeError, 'the original runs (and fails on its own) unchanged');
  // Modules without the class (or a different OSMD) are left alone.
  assert.equal(guardUnbeamableBeams({}), false);
  assert.equal(guardUnbeamableBeams({ default: {} }), false);
  assert.equal(guardUnbeamableBeams(undefined), false);
  class Other { finalizeBeams() {} }
  assert.equal(guardUnbeamableBeams({ default: { VexFlowMeasure: Other } }), true);
  assert.equal(Other.prototype.finalizeBeams.openstandGuard, true);
});

test('print pages: 186 x 255 mm fits inside 10 mm margins on A4 and US Letter in portrait', () => {
  const inside = (paperW, paperH) => PRINT_PAGE_MM.w <= paperW - 20 && PRINT_PAGE_MM.h <= paperH - 20;
  assert.ok(inside(210, 297), 'A4');
  assert.ok(inside(215.9, 279.4), 'US Letter');
  assert.equal(PAGE_ASPECT, 255 / 186);
});

test('print staff size: big ensembles start at a step that can hold one system, overflow jumps to the covering step', () => {
  assert.deepEqual(UNITS_STEPS, [108, 150, 210, 300]);
  // Most scores (2-3 staves), 9 and 13 parts, start at the default size.
  for (const staves of [0, 1, 3, 6, 9, 13, 14]) assert.equal(firstUnitsStep(staves), 108, `${staves} staves`);
  // 15 staves need at least 144 units of height: a 108-unit page has 140.
  assert.equal(firstUnitsStep(15), 150);
  assert.equal(firstUnitsStep(20), 150);
  assert.equal(firstUnitsStep(31), 300, '31 parts');
  assert.equal(firstUnitsStep(80), 300, 'never beyond the largest step');
  // Ink 1 unit past the right edge of a 108-unit page needs 112 units: the next step.
  assert.equal(unitsNeeded(109, 50), 112);
  assert.equal(nextUnitsStep(108, unitsNeeded(109, 50)), 150);
  // A system 300 units tall needs a 300-unit-tall page plus the margin: 300 units across at most.
  assert.equal(nextUnitsStep(108, unitsNeeded(80, 300)), 300);
  assert.equal(nextUnitsStep(150, 0), 210, 'always at least one step up');
  assert.equal(nextUnitsStep(300, 999), 300);
});

test('print labels: folios and the transposition note with both keys', () => {
  assert.equal(folioText('Άναψε το φανάρι', 1, 3), 'Άναψε το φανάρι — 2 / 3');
  assert.equal(folioText('', 0, 2), '1 / 2');
  assert.equal(transpositionNote(2, 'A minor', 'B minor'), 'Transposed +2 semitones (A minor → B minor)');
  assert.equal(transpositionNote(-1, 'D major', 'C♯ major'), 'Transposed −1 semitone (D major → C♯ major)');
  assert.equal(transpositionNote(3, '', '2 sharps'), 'Transposed +3 semitones');
  assert.equal(transpositionNote(-12, 'E minor', ''), 'Transposed −12 semitones');
  assert.equal(transpositionNote(0, 'A minor', 'A minor'), '');
  assert.equal(transpositionNote(undefined), '');
});

test('default paper: US Letter in the US, Canada, Mexico, the Philippines, Chile, Colombia, Venezuela and Puerto Rico', () => {
  for (const locale of ['US', 'CA', 'MX', 'PH', 'CL', 'CO', 'VE', 'PR', 'en-US', 'en-CA', 'fr-CA', 'es-MX', 'es_CO', 'en-PH', 'es-us', 'zh-Hant-US'])
    assert.equal(paperForLocale(locale), 'Letter', locale);
  for (const locale of ['GR', 'GB', 'DE', 'el', 'el-GR', 'en', 'en-GB', 'es-ES', 'es-419', 'zh-Hant-TW', 'de-u-ca-buddhist', '', undefined, null])
    assert.equal(paperForLocale(locale), 'A4', String(locale));
  assert.equal(regionOf('sr-Latn-RS'), 'RS');
  assert.equal(regionOf('ca'), '', 'a bare lower-case tag is a language (Catalan), not Canada');
});

// An EventTarget that counts its listeners, standing in for window.
class Page extends EventTarget {
  listeners = 0;
  addEventListener(...args) { this.listeners++; super.addEventListener(...args); }
  removeEventListener(...args) { this.listeners--; super.removeEventListener(...args); }
}
const settled = (promise, ms = 40) =>
  Promise.race([promise.then(() => 'resolved', (e) => 'rejected: ' + e.message), new Promise((r) => setTimeout(() => r('pending'), ms))]);

test('print lock: a print job is over on afterprint, on the Android app’s signal, or at the timeout', async () => {
  assert.deepEqual(PRINT_DONE_EVENTS, ['afterprint', 'openstand-print-finished']);
  // Android: the bridge call returns at once; the job ends later with the app's signal.
  let page = new Page();
  let job = untilPrintDone(page, () => {}, 5000);
  assert.equal(await settled(job), 'pending', 'still printing after the bridge call returned');
  assert.equal(page.listeners, 2);
  page.dispatchEvent(new Event('openstand-print-finished'));
  assert.equal(await settled(job), 'resolved');
  assert.equal(page.listeners, 0, 'stops listening');
  // A browser: afterprint ends it, also one fired while print() itself runs (a blocking print()).
  page = new Page();
  job = untilPrintDone(page, () => page.dispatchEvent(new Event('afterprint')), 5000);
  assert.equal(await settled(job), 'resolved');
  assert.equal(page.listeners, 0);
  page = new Page();
  job = untilPrintDone(page, () => {}, 5000);
  page.dispatchEvent(new Event('beforeprint'));
  assert.equal(await settled(job), 'pending', 'beforeprint does not end it');
  page.dispatchEvent(new Event('afterprint'));
  assert.equal(await settled(job), 'resolved');
  // No signal at all: the timeout ends it.
  page = new Page();
  job = untilPrintDone(page, () => {}, 30);
  assert.equal(await settled(job, 200), 'resolved');
  assert.equal(page.listeners, 0);
  // A print call that throws rejects at once and leaves no listener behind.
  page = new Page();
  job = untilPrintDone(page, () => { throw new Error('No print service'); }, 5000);
  assert.equal(await settled(job), 'rejected: No print service');
  assert.equal(page.listeners, 0);
});

// A minimal executable image with a fuse wire: sentinel, version 1, 9 fuses.
function image(wire, { version = 1, copies = 1 } = {}) {
  const part = Buffer.concat([Buffer.from(FUSE_SENTINEL, 'latin1'), Buffer.from([version, wire.length]), Buffer.from(wire, 'latin1')]);
  return Buffer.concat([Buffer.from('MZ header....'), ...Array(copies).fill(part), Buffer.from('...trailer')]);
}

test('Electron fuses: RunAsNode, NODE_OPTIONS and --inspect are switched off in place, nothing else changes', () => {
  const exe = image('101100011');
  assert.deepEqual(readFuses(exe).states, {
    RunAsNode: '1', EnableCookieEncryption: '0', EnableNodeOptionsEnvironmentVariable: '1', EnableNodeCliInspectArguments: '1',
    EnableEmbeddedAsarIntegrityValidation: '0', OnlyLoadAppFromAsar: '0', LoadBrowserProcessSpecificV8Snapshot: '0',
    GrantFileProtocolExtraPrivileges: '1', WasmTrapHandlers: '1',
  });
  const names = ['RunAsNode', 'EnableNodeOptionsEnvironmentVariable', 'EnableNodeCliInspectArguments'];
  const patched = disableFuses(exe, names);
  assert.equal(readFuses(patched).wire, '000000011');
  assert.equal(readFuses(exe).wire, '101100011', 'the input buffer is not modified');
  assert.equal(patched.length, exe.length);
  let changed = 0;
  for (let i = 0; i < exe.length; i++) if (exe[i] !== patched[i]) changed++;
  assert.equal(changed, 3);
  assert.equal(readFuses(disableFuses(patched, names)).wire, '000000011', 'idempotent');
});

// The packaged OpenStand.exe: no plain Node runtime (RunAsNode, NODE_OPTIONS, --inspect), and no extra
// privileges for file:// pages (OpenStand serves its page through openstand://).
test('Electron fuses: the Windows package turns off RunAsNode, NODE_OPTIONS, --inspect and the file:// extra privileges', () => {
  const script = readFileSync(new URL('../scripts/package-windows.mjs', import.meta.url), 'utf8');
  const list = script.match(/disableFuses\(await readFile\(exe\), \[([^\]]*)\]\)/)?.[1] ?? '';
  const names = [...list.matchAll(/"(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(names, ['RunAsNode', 'EnableNodeOptionsEnvironmentVariable', 'EnableNodeCliInspectArguments', 'GrantFileProtocolExtraPrivileges']);
  assert.equal(readFuses(disableFuses(image('101100011'), names)).wire, '000000001');
});

test('Electron fuses: refuses unknown wire versions, duplicate or missing wires, short wires and removed fuses', () => {
  const names = ['RunAsNode', 'EnableNodeCliInspectArguments'];
  assert.throws(() => disableFuses(image('101100011', { version: 2 }), names), /version 2/);
  assert.throws(() => disableFuses(image('101100011', { copies: 2 }), names), /More than one/);
  assert.throws(() => disableFuses(Buffer.from('no wire here'), names), /No Electron fuse wire/);
  assert.throws(() => disableFuses(image('10'), names), /no EnableNodeCliInspectArguments fuse/);
  assert.throws(() => disableFuses(image('r01100011'), names), /RunAsNode fuse cannot be switched \(r\)/);
  const truncated = Buffer.concat([Buffer.from(FUSE_SENTINEL, 'latin1'), Buffer.from([1, 9]), Buffer.from('101')]);
  assert.throws(() => readFuses(truncated), /truncated/);
});
