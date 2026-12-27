const utf16 = new TextDecoder('utf-16be', { fatal: true });
const qpm = { w: 4, h: 2, q: 1, e: 0.5, x: 0.25, '♩': 1, '♪': 0.5, '𝅘𝅥': 1, '𝅗𝅥': 2, '𝅘𝅥𝅮': 0.5 };

// In 7.1 and 8.2 a bar opens with record 05 after a 13-byte separator.
// The entry table has two 32-bit values per entry; the object count follows
// the table. Empty measures use exactly the same header as populated ones.
function earlyBarGroups(bytes, view, major = 0x39) {
  const groups = [];
  const legacy = major === 0x36;
  let current = [];
  for (let pos = 0; pos + 33 <= bytes.length; pos++) {
    let next = -1;
    if (legacy) {
      if (!current.length && bytes[pos] === 0x41 && bytes[pos + 1] === 5) next = pos + 1;
      else if (bytes[pos] === 0x10 && !view.getUint32(pos + 1) && !view.getUint32(pos + 5)) next = pos + 9;
      else continue;
    } else {
      if (bytes[pos] !== 0x18 || view.getUint32(pos + 1) || view.getUint32(pos + 5) || view.getUint32(pos + 9)) continue;
      next = pos + 13;
    }
    const endOfSystem = !view.getUint32(next) && bytes[next + 5] === 0x52;
    const endOfStaff = (bytes[next + 1] === 1 && !view.getUint32(next + 2)) ||
      (bytes[next + 1] >= 1 && bytes[next + 1] <= 16 && bytes[next + 2] === 1 && !view.getUint32(next + 3));
    if (current.length && (endOfSystem || endOfStaff)) {
      current.push(pos);
      groups.push(current);
      current = [];
      continue;
    }
    const words = view.getUint32(next + 5);
    const fields = next + 9 + words * 4;
    if (bytes[next] === 5 && words <= 512 && words % 2 === 0 &&
        fields + 11 < bytes.length && bytes[fields] <= 1 && view.getUint32(fields + 7) < 4096) {
      current.push(next);
    }
  }
  if (current.length || groups.length < 2 || groups.some(g => g.length !== groups[0].length)) {
    throw new Error('OpenStand could not verify the measures in this older Sibelius score.');
  }
  return groups;
}

function barGroups(bytes, view, revision) {
  const groups = [];
  const preamble = revision === 1 ? 0xb4 : 0xbe;
  const suffix = revision === 1 ? 73 : 78;
  let group = [];
  for (let i = 18; i + 80 < bytes.length; i++) {
    if (bytes[i] !== 0x28 || bytes[i + 20] !== 0x48 ||
        view.getUint32(i + 49) !== 0xffffffff || view.getUint16(i + 57) !== 0x0179) continue;
    // A staff can carry part-specific layout entries. Each occupies thirteen
    // bytes in the preamble, and the stored byte length grows by 26.
    let matched = false;
    for (let entries = 0; entries < 64; entries++) {
      const prefix = i - 18 - 13 * entries;
      if (prefix < 0) break;
      if (bytes[prefix] === ((preamble + 26 * entries) & 255) &&
          view.getUint32(prefix + 14) === entries * 2) { matched = true; break; }
    }
    if (!matched) continue;
    const kind = bytes[i + suffix];
    group.push(i);
    const partFooter = revision === 1 && bytes[i + suffix + 1] === 6 && bytes[i + suffix + 2] <= 1;
    if (kind !== 5 || partFooter) {
      groups.push(group);
      group = [];
    }
  }
  if (group.length || groups.length < 2 || groups[0].length < 2 ||
      groups.some(g => g.length !== groups[0].length)) {
    throw new Error('OpenStand could not verify the measure and staff layout in this Sibelius score.');
  }
  return groups;
}

function readString(bytes, view, pos, maxBytes = 8192) {
  if (pos < 0 || pos + 4 > bytes.length) return null;
  const size = view.getUint32(pos);
  if (size % 2 || size > maxBytes || pos + 4 + size > bytes.length) return null;
  const end = pos + 4 + size;
  try {
    const value = utf16.decode(bytes.subarray(pos + 4, end));
    if (/[\u0000-\u0008\u000b-\u001f]/.test(value)) return null;
    return { value, end };
  } catch { return null; }
}

function documentInfo(bytes, view, limit) {
  for (let pos = 6; pos < Math.min(limit, 128 * 1024); pos++) {
    if (bytes[pos - 1] !== 0x3f || bytes[pos - 2] !== 1 || view.getUint32(pos - 6) !== 0) continue;
    const fields = [];
    let next = pos;
    for (let i = 0; i < 10; i++) {
      const field = readString(bytes, view, next);
      if (!field) break;
      fields.push(field.value);
      next = field.end;
    }
    if (fields.length === 10) return { title: fields[0], composer: fields[2] };
  }
  return { title: '', composer: '' };
}

function styledText(bytes, view, pos) {
  if (bytes[pos] !== 0x20) return null;
  const size = view.getUint32(pos + 1);
  const stylePos = pos + 5 + size;
  if (size > 8192 || size % 2 || stylePos + 15 > bytes.length ||
      bytes[stylePos + 4] !== 0 || bytes[stylePos + 5] !== 116) return null;
  const style = readString(bytes, view, stylePos, 512);
  if (!style?.value.startsWith('text.') || bytes[style.end] !== 0x34) return null;
  const content = readString(bytes, view, pos + 1);
  if (!content) return null;
  const value = content.value.replace(/\\n\\/g, ' ').replace(/\\[^\\]*\\/g, '').trim();
  return { value, style: style.value, offset: pos };
}

export function readVerse(bytes, view, pos) {
  if (pos + 5 > bytes.length) return null;
  const text = styledText(bytes, view, pos);
  const verse = text?.style.match(/\.lyrics\.verse(\d+)$/);
  if (!verse || !text.value) return null;
  return { number: Number(verse[1]), text: text.value };
}

function metronome(value) {
  const match = value.match(/([whqex♩♪𝅘𝅥𝅗𝅥𝅘𝅥𝅮])([.·]?)\s*[=≈]\s*(\d+(?:\.\d+)?)/iu);
  if (!match) return null;
  const tempo = Number(match[3]) * qpm[match[1].toLowerCase()] * (match[2] ? 1.5 : 1);
  return tempo > 0 && tempo <= 1500 ? tempo : null;
}

function instrumentFor(label) {
  const text = label.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  if (/bouzouk|μπουζουκ|baglama|μπαγλαμ|tzoura|τζουρ/.test(text)) return 'bouzouki';
  if (/accord|ακορντ|harmonium/.test(text)) return 'accordion';
  if (/soprano|alto|tenor|baritone|voice|vocal|choir|φωνη|τραγουδ/.test(text)) return 'vocal';
  if (/drum|percussion|τυμπαν|κρουστ/.test(text)) return 'drums';
  if (/contrabass|double.?bass|upright.?bass|electric.?bass|bass.?guitar|μπασ[σο]|κοντραμπασ|(^|[. ])bass($|[. ])/.test(text)) return 'bass';
  if (/violin|violon|violoncello|cello|fiddle|viola|βιολ|strings\.ensemble/.test(text)) return 'violin';
  if (/guitar|lute|laouto|κιθαρ|λαουτ/.test(text)) return 'guitar';
  return 'piano';
}

function measureAt(group, offset) {
  let low = 0, high = group.length - 1;
  while (low + 1 < high) {
    const middle = (low + high) >>> 1;
    if (group[middle] <= offset) low = middle;
    else high = middle;
  }
  return low;
}

export function readMetadata(bytes, filename = 'Score', revision = 0x13, major = 0x45) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const groups = major === 0x45 ? barGroups(bytes, view, revision) : earlyBarGroups(bytes, view, major);
  const system = groups[0];
  const systemEnd = system.at(-1);
  const info = documentInfo(bytes, view, system[0]);
  const meters = new Map();
  const tempos = [];
  const parts = [];
  const keys = [];
  // A default time signature precedes the first system bar. Explicit changes
  // within that bar replace it. The denominator is also printed in the record.
  for (let i = Math.max(0, system[0] - 4096); i < systemEnd; i++) {
    if (bytes[i] === 0x48 && view.getUint32(i + 29) === 0xffffffff) {
      const beats = bytes[i + 37], power = bytes[i + 38];
      if (beats < 1 || power < 3 || power > 10) continue;
      const beatType = 2 ** (10 - power);
      const label = readString(bytes, view, i + 43, 64)?.value;
      if (label === String(beats) + '\\n\\' + beatType) {
        const measure = measureAt(system, i);
        meters.set(measure, { measure, beats, beatType, offset: i });
      }
    }
    if (i < system[0] || bytes[i] !== 0x20) continue;
    const text = styledText(bytes, view, i);
    if (!text?.value) continue;
    if (text.style.startsWith('text.system.tempo') || text.style.includes('metronome')) {
      const bpm = metronome(text.value);
      if (bpm) {
        // The common object payload starts 37 bytes after its anchor. Extra
        // part-layout coordinates, where present, precede the anchor.
        const anchor = i - 37;
        let ticks = 0;
        for (let n = 20; n <= 20 + 16 * 12; n += 16) {
          const start = anchor - n;
          if (bytes[start] === 0x21 && view.getUint16(start + 1) < 0x7000) {
            ticks = view.getUint16(start + 1);
            break;
          }
        }
        tempos.push({ measure: measureAt(system, i), ticks, bpm, offset: i });
      }
    } else if (!info.title && text.style === 'text.system.page_aligned.title') info.title = text.value;
    else if (!info.composer && text.style === 'text.system.page_aligned.composer') info.composer = text.value;
  }
  for (let g = 1; g < groups.length; g++) {
    const group = groups[g], header = groups[g - 1].at(-1);
    const names = [];
    let style = '', clefId = '';
    const keyMap = new Map();
    for (let i = header; i < group.at(-1); i++) {
      if (i < group[0]) {
        if (bytes[i] === 0x20) {
          const item = styledText(bytes, view, i);
          if (item?.style === 'text.instrumentname') names.push(item.value);
        }
        if (bytes[i] === 0 && (bytes[i + 5] === 99 || bytes[i + 5] === 105)) {
          const id = readString(bytes, view, i, 512)?.value;
          if (id?.startsWith('instrument.')) style = id;
          if (id?.startsWith('clef.')) clefId = id;
        }
      }
      if (bytes[i] !== 0x48 || view.getUint32(i + 29) !== 0xffffffff ||
          bytes[i + 39] !== 0x20 || (bytes[i + 38] !== 2 && bytes[i + 38] !== 3)) continue;
      const fifths = view.getInt8(i + 37);
      if (Math.abs(fifths) > 7 || bytes[i + 37] !== bytes[i + 51]) continue;
      for (let extra = 0; extra <= 12 * 16; extra += 16) {
        const start = i - 20 - extra;
        if (start < header || bytes[start] !== 0x0a) continue;
        let measure = measureAt(group, i);
        // Key changes on the right barline belong to the following measure.
        if (i >= group[0] && view.getUint16(start + 1) === 0x7f00) measure++;
        if (measure < group.length - 1) {
          keyMap.set(measure, { part: g - 1, measure, fifths, mode: bytes[i + 38] === 2 ? 'minor' : 'major', offset: i });
        }
        break;
      }
    }
    const name = names[0] || style.split('.').at(-1) || ('Staff ' + g);
    const clef = /bass/.test(clefId) ? 'F' : /alto|tenor|soprano/.test(clefId) ? 'C' : /percussion/.test(clefId) ? 'percussion' : 'G';
    let clefLine = clef === 'F' ? 4 : 2;
    if (clef === 'C') {
      clefLine = /tenor/.test(clefId) ? 4 : /mezzo/.test(clefId) ? 2 : /soprano/.test(clefId) ? 1 : 3;
    }
    parts.push({ name, shortName: names[1] || '', instrument: instrumentFor(name + ' ' + style), clef, clefLine, offset: header });
    keys.push(...keyMap.values());
  }
  return {
    ...info, title: info.title || filename.replace(/\.[^.]+$/, ''), filename,
    parts, meters: [...meters.values()], keys, tempos, barGroups: groups, revision, major,
  };
}
