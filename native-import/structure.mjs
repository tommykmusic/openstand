// Repeat structure of a Sibelius score: special barlines and repeat-ending lines on the system staff.
//
// In the 0036, 0039 and 003e revisions a system bar is a record 05 with an entry table, then a
// 32-bit object count, then the objects back to back, then the separator before the next bar: 10
// and eight zero bytes in 0036, 18 and twelve zero bytes later. Every object opens with its type
// byte and a 16-bit position (FFFF at the start of the bar, 7F00 on its right barline, otherwise a
// tick offset), a list of 8-byte layout entries and the byte 0F, then the common anchor byte 48
// whose bytes +29..+32 are FFFFFFFF.
//
// - Type 08 is a special barline. Its last two bytes are the barline kind and 00. The kinds follow
//   Sibelius's numbering: 0 start repeat, 1 end repeat, 2 dashed, 3 double, 4 final, 5 invisible,
//   6 normal, 7 tick, 8 short.
// - Type 13 is a line. A repeat ending has a style id "line.system.repeat.*" at anchor+61, after
//   its 16-bit byte length, and its length in ticks, minus one, as a 32-bit value at anchor+37.
//   Some lines sit on the last tick of the bar before their bracket, and some store a tick or two
//   more than their bars.
//
// The passes of an ending come from the label its style draws ("1.", "1.2.", "1.-3."), which the
// style definition stores after the word RepeatTimeLine.

const utf16 = new TextDecoder('utf-16be');
const BARLINE = 0x08;
const LINE = 0x13;
export const barlineKinds = ['start-repeat', 'end-repeat', 'dashed', 'double', 'final', 'invisible', 'normal', 'tick', 'short'];

function isAnchor(bytes, view, i) {
  return bytes[i] === 0x48 && bytes[i - 1] === 0x0f && i + 33 <= bytes.length && view.getUint32(i + 29) === 0xffffffff;
}

// The bar's object count and first object follow its entry table.
function barHead(bytes, view, bar, end) {
  if (bytes[bar] !== 5 || bar + 9 > end) return null;
  const words = view.getUint32(bar + 5);
  const fields = bar + 9 + words * 4;
  if (words > 512 || fields + 11 > end) return null;
  return { count: view.getUint32(fields + 7), start: fields + 11 };
}

// The bar's objects in order: type, start, anchor, position and end (the next object's start).
export function barObjects(bytes, view, bar, end) {
  const head = barHead(bytes, view, bar, end);
  if (!head || !head.count || head.count > 256) return [];
  const objects = [];
  let from = head.start;
  for (let i = head.start + 20; i < end && objects.length < head.count; i++) {
    if (!isAnchor(bytes, view, i)) continue;
    let start = -1;
    if (!objects.length) {
      if ((i - head.start - 4) % 8 === 0) start = head.start;
    } else {
      // 20 bytes before the anchor, plus 8 for each extra layout entry. Entries hold 32-bit
      // values whose first byte is 00 or FF, so they can't pass for an object's type byte.
      for (let k = 2; k <= 64; k++) {
        const s = i - 4 - 8 * k;
        if (s < from) break;
        if (bytes[s] && bytes[s] !== 0xff && (bytes[s + 1] === 0xff || bytes[s + 1] === 0x7f || bytes[s + 1] < 0x70)) { start = s; break; }
      }
    }
    if (start < 0) continue;
    objects.push({ type: bytes[start], start, anchor: i, position: view.getUint16(start + 1) });
    from = i + 33;
    i += 32;
  }
  objects.forEach((object, n) => { object.end = objects[n + 1]?.start ?? end; });
  return objects;
}

function styleIdAt(bytes, view, pos) {
  if (pos < 2 || pos + 2 > bytes.length) return null;
  const size = view.getUint16(pos - 2);
  if (size < 4 || size > 160 || size % 2 || pos + size > bytes.length) return null;
  try { return utf16.decode(bytes.subarray(pos, pos + size)); } catch { return null; }
}

function findUtf16(bytes, text, from = 0, to = bytes.length) {
  const first = text.charCodeAt(0);
  outer: for (let p = Math.max(0, from); p + text.length * 2 <= to; p++) {
    if (bytes[p] !== first >> 8 || bytes[p + 1] !== (first & 255)) continue;
    for (let i = 1; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (bytes[p + 2 * i] !== code >> 8 || bytes[p + 2 * i + 1] !== (code & 255)) continue outer;
    }
    return p;
  }
  return -1;
}

// "1." → [1], "1.2." → [1, 2], "1.-3." → [1, 2, 3]. Codes between backslashes are formatting.
export function endingNumbers(label, styleId = '') {
  const text = String(label || '').replace(/\\[^\\]*\\/g, ' ');
  const numbers = new Set();
  for (const [, a, b] of text.matchAll(/(\d+)\s*\.?\s*(?:[-–—]\s*(\d+))?/g)) {
    const from = Number(a), to = b ? Number(b) : from;
    if (from >= 1 && to >= from && to <= 16) for (let n = from; n <= to; n++) numbers.add(n);
  }
  if (numbers.size) return [...numbers].sort((x, y) => x - y);
  const name = styleId.replace(/^line\.system\.repeat\./, '');
  if (/^1st_n_2nd/.test(name)) return [1, 2];
  const ordinal = name.match(/^(\d+)(?:st|nd|rd|th)/);
  return [ordinal ? Number(ordinal[1]) : 1];
}

// The label a repeat-ending style draws, from its definition before the score data.
function endingLabel(bytes, view, styleId, limit) {
  let at = 0;
  for (let tries = 0; tries < 8; tries++) {
    const p = findUtf16(bytes, styleId, at, limit);
    if (p < 0) return '';
    at = p + 2;
    if (view.getUint16(p - 2) !== styleId.length * 2) continue;
    const kind = findUtf16(bytes, 'RepeatTimeLine', p + styleId.length * 2, Math.min(limit, p + 900));
    if (kind < 0) continue;
    for (let i = kind + 28; i < Math.min(limit, kind + 120); i++) {
      if (bytes[i] !== 0x20) continue;
      const size = view.getUint32(i + 1);
      if (size > 64 || size % 2 || i + 5 + size > bytes.length) continue;
      try { return utf16.decode(bytes.subarray(i + 5, i + 5 + size)); } catch { return ''; }
    }
  }
  return '';
}

// The default "1st" and "1st and 2nd" styles end with a hook, like any ".closed" variant.
const closedEnding = (styleId) => /^line\.system\.repeat\.(?:1st|1st_n_2nd)(?:\.user\.\d+)?$/.test(styleId) || /\.closed(?:\.|$)/.test(styleId);

// The bars an ending line spans with one reading of the bar lengths. Its stored length runs to the
// last tick of its final bar or to the next barline; a tick or two more still stops at that
// barline, and a line on its bar's last tick starts at the next one. `exact` says the line stops
// on a barline, `over` that it passes one by a tick or two, `fits` that it ends inside the score.
function lineSpan(line, sizes, count) {
  const size = (m) => sizes[m] || 1;
  let first = line.measure;
  let rest = (line.position < 0x7000 ? line.position : 0) + line.length;
  if (line.position < 0x7000 && first < count - 1 && line.position >= size(first) - 1) { rest -= size(first); first++; }
  let last = first;
  while (last < count - 1 && rest > size(last) + 2) { rest -= size(last); last++; }
  const end = size(last);
  return { first, last, exact: rest === end - 1 || rest === end, over: rest > end && rest <= end + 2 && last < count - 1, fits: rest <= end + 2 };
}

// A run of brackets, each from the bar after the one before, that a source numbered wrongly (a
// second "1." after the one with the end repeat, or "2." and "3." with no "1.") would leave a
// bracket that no pass plays. Such a run is numbered by position: a bracket holding an end repeat
// moves to the next pass, and the brackets after the last one play on the final pass.
function renumberRun(run, backs) {
  const holds = (ending) => backs.some((back) => ending.measure <= back && back <= ending.last);
  if (!run.some(holds)) return;
  const twin = run.some((ending, i) => i && holds(run[i - 1]) && ending.numbers.join() === run[i - 1].numbers.join());
  if (!twin && run.some((ending) => ending.numbers.includes(1))) return;
  let pass = 1;
  for (const ending of run) {
    if (ending.numbers.join() !== String(pass)) Object.assign(ending, { numbers: [pass], label: '' });
    if (holds(ending)) pass++;
  }
}

// Where each ending starts and stops, from its line. The bar lengths come from the notes, which
// can miss a bar's own length (an irregular bar, a time signature not read, a misread grace note),
// so each line is measured with every reading of the bars, and the first where it stops on a
// barline is taken.
function placeEndings(lines, readings, barlines, count) {
  const backs = [...new Set(barlines.filter((b) => b.kind === 'end-repeat').map((b) => b.location === 'left' ? b.measure - 1 : b.measure))];
  const placed = lines.map((line) => {
    const spans = readings.map((sizes) => lineSpan(line, sizes, count));
    const span = spans.find((s) => s.exact) || spans.find((s) => s.over) || spans.at(-1);
    const { numbers, label, open } = line;
    return { measure: span.first, last: span.last, over: span.over, fits: span.fits, numbers, label, open };
  });
  // A line just past its barline takes in the next bar when that bar's end repeat closes it.
  const starts = new Set(placed.map((ending) => ending.measure));
  for (const ending of placed) {
    if (ending.over && !backs.includes(ending.last) && backs.includes(ending.last + 1) && !starts.has(ending.last + 1)) ending.last++;
  }
  // Two lines from one bar draw one bracket: the one that ends inside the score, else the longer.
  // It plays on the passes of both.
  const byStart = new Map();
  for (const ending of placed) {
    const other = byStart.get(ending.measure);
    if (!other) { byStart.set(ending.measure, ending); continue; }
    const keep = ending.fits !== other.fits ? (ending.fits ? ending : other) : ending.last > other.last ? ending : other;
    const numbers = [...new Set([...ending.numbers, ...other.numbers])].sort((a, b) => a - b);
    byStart.set(ending.measure, { ...keep, numbers, label: numbers.join() === keep.numbers.join() ? keep.label : '' });
  }
  const endings = [...byStart.values()].sort((a, b) => a.measure - b.measure);
  // A bracket drawn past its barline still ends where the next ending begins.
  endings.forEach((ending, i) => {
    const next = endings[i + 1];
    if (next && next.measure <= ending.last) ending.last = next.measure - 1;
    delete ending.over;
    delete ending.fits;
  });
  let run = [];
  for (const ending of endings) {
    if (run.length && run.at(-1).last + 1 !== ending.measure) { renumberRun(run, backs); run = []; }
    run.push(ending);
  }
  renumberRun(run, backs);
  return endings;
}

/**
 * Special barlines and repeat endings of an early-format (0036/0039/003e) score. `system` is the
 * system staff's bar list from earlyBarGroups, `major` the format (0x36, 0x39 or 0x3e).
 * `lengths[m]` is measure m's length in ticks (256 per quarter), used to find the measure where an
 * ending stops; `lengths` can also be a list of such readings, tried in turn.
 * Returns { barlines: [{ measure, location, kind }], endings: [{ measure, last, numbers, label, open }] }.
 */
export function readRepeatStructure(bytes, system, lengths, major = 0x39) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = system.length - 1;
  const readings = Array.isArray(lengths[0]) ? lengths : [lengths];
  // A bar's objects end where the separator before the next bar starts.
  const separator = major === 0x36 ? 9 : 13;
  const barlines = [], lines = [];
  const labels = new Map();
  for (let m = 0; m < count; m++) {
    const end = m + 1 < count ? system[m + 1] - separator : system[m + 1];
    for (const object of barObjects(bytes, view, system[m], end)) {
      if (object.type === BARLINE) {
        const kind = bytes[object.end - 2];
        if (bytes[object.end - 1] !== 0 || kind >= barlineKinds.length) continue;
        const location = object.position === 0x7f00 ? 'right' : object.position === 0xffff || object.position === 0 ? 'left' : null;
        if (location) barlines.push({ measure: m, location, kind: barlineKinds[kind] });
      } else if (object.type === LINE) {
        const styleId = styleIdAt(bytes, view, object.anchor + 61);
        if (!styleId?.startsWith('line.system.repeat')) continue;
        if (!labels.has(styleId)) labels.set(styleId, endingLabel(bytes, view, styleId, system[0]));
        const label = labels.get(styleId);
        lines.push({ measure: m, position: object.position, length: view.getUint32(object.anchor + 37),
          numbers: endingNumbers(label, styleId), label: label.trim(), open: !closedEnding(styleId) });
      }
    }
  }
  return { barlines, endings: placeEndings(lines, readings, barlines, count) };
}
