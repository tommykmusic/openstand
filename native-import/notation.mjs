import { readVerse } from './metadata.mjs';
import { readRepeatStructure } from './structure.mjs';

// Sibelius stores rhythmic positions in 256 ticks per quarter note. The
// modern desktop score record has a common layout header followed by each
// object's payload. Extra part-specific layout entries occupy 16 bytes.
const quarter = 256;
const steps = 'CDEFGAB';
const semitones = [0, 2, 4, 5, 7, 9, 11];
const noteTypes = ['1024th', '512th', '256th', '128th', '64th', '32nd', '16th', 'eighth', 'quarter', 'half', 'whole', 'breve', 'long', 'maxima'];
const programs = { piano: 1, accordion: 22, vocal: 53, violin: 41, guitar: 25, bouzouki: 26, bass: 33, drums: 1 };
const u16 = (bytes, offset) => bytes[offset] * 256 + bytes[offset + 1];
const escape = value => String(value ?? '').replace(/[<>&"']/g, char => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[char]);
const formatError = () => new Error('This Sibelius score uses a notation record that OpenStand cannot read yet.');
const textDecoder = new TextDecoder('utf-16be');

function objectHeader(bytes, start, end) {
  for (let marker = start + 20; marker + 45 < end && marker <= start + 276; marker += 16) {
    if (bytes[marker] === 0x48 && bytes[marker + 29] === 0xff && bytes[marker + 30] === 0xff &&
        bytes[marker + 31] === 0xff && bytes[marker + 32] === 0xff) {
      return { marker, onset: u16(bytes, start + 1), voice: bytes[marker - 1] };
    }
  }
  return null;
}

function pitchStart(bytes, offset, end, pitchTag) {
  // Each optional outgoing line (tie, glissando, etc.) precedes the pitch.
  // Validate the duplicated staff step and the two pitch/accidental markers.
  for (let p = offset; p + 10 < end; p++) {
    // The earlier revision can carry another part-layout entry in the pitch.
    const pitchMarker = bytes[p + 3];
    const customHead = pitchTag === 0x08 && pitchMarker === 0x0c;
    if (pitchMarker !== pitchTag && !customHead && !(pitchTag === 0xad && (pitchMarker === 0xc7 || pitchMarker === 0xe1))) continue;
    if (customHead) {
      if (bytes[p + 4] !== 0x20 || bytes[p + 5] !== 0 || bytes[p + 6] !== 0 || bytes[p + 9] !== 0xff) continue;
    } else if (pitchTag === 0x08 || pitchTag === 0x12) {
      if ((bytes[p + 4] & 0x7f) !== 0 || bytes[p + 5] !== 0 || bytes[p + 6] !== 0) continue;
    } else if (bytes[p + 4] !== 0x02 || bytes[p + 8] !== 0xff || bytes[p] !== bytes[p + 9]) continue;
    const step = bytes[p] % 7, octave = Math.floor(bytes[p] / 7) - 1, midi = bytes[p + 1] / 2;
    const alter = midi - ((octave + 1) * 12 + semitones[step]);
    if (octave >= -1 && octave <= 9 && Math.abs(alter) <= 3) {
      return { p, len: pitchTag === 0x08 && !customHead ? 8 : 10, step: steps[step], octave, alter, midi };
    }
  }
  throw formatError();
}

function readNoteGroup(bytes, header, end, pitchTag) {
  const { marker, onset } = header;
  const code = bytes[marker + 37], exponent = code & 15, dots = (code >> 4) & 3;
  const grace = Boolean(code & 64);
  const voice = { 1: 1, 2: 2, 4: 3, 8: 4 }[header.voice];
  const count = bytes[marker + 44];
  if (!voice || !noteTypes[exponent] || count > 32) throw formatError();
  const pitches = [];
  let child = marker + 45;
  for (let index = 0; index < count; index++) {
    if (bytes[child] !== 0x4b) throw formatError();
    const data = pitchStart(bytes, child + 2, end, pitchTag);
    let tie = false;
    if (data.p > child + 2) {
      // Length-prefixed, UTF-16BE line style embedded in the outgoing line.
      for (let cursor = child + 2; cursor + 32 <= data.p; cursor++) {
        if (bytes[cursor] === 0 && bytes[cursor + 1] === 28 &&
            textDecoder.decode(bytes.subarray(cursor + 2, cursor + 30)) === 'line.staff.tie') { tie = true; break; }
      }
    }
    pitches.push({ ...data, tie });
    if (index + 1 < count) {
      // Each pitch is followed by its engraving and default line settings.
      // The next child starts with tag 4B, and a separate pitch/layout flag.
      child = data.p + data.len;
      while (child < end) {
        const flag = bytes[child + 1];
        const validFlag = (flag & 0x7f) === 0 || (pitchTag === 0xad && (flag & 0x7f) === 2) ||
          ((pitchTag === 0x08 || pitchTag === 0x12) && (flag & 0x7f) === 1);
        if (bytes[child] === 0x4b && validFlag) break;
        child++;
      }
    }
  }
  const written = 2 ** exponent * (2 - 2 ** -dots);
  const lastPitch = pitches.at(-1);
  const endOffset = lastPitch ? lastPitch.p + lastPitch.len : marker + 47;
  return { onset, voice, grace, pitches, dots, type: noteTypes[exponent], written,
    beamCode: bytes[marker + 38], duration: grace ? 0 : written, endOffset };
}

function readTuplet(bytes, header, end) {
  const label = 'text.staff.tuplets';
  for (let p = header.marker + 40; p + 70 < end; p++) {
    if (bytes[p] !== 0 || bytes[p + 1] !== 116 || u16(bytes, p - 2) !== label.length * 2) continue;
    if (textDecoder.decode(bytes.subarray(p, p + label.length * 2)) !== label) continue;
    const actual = bytes[p + 65], normal = bytes[p + 66], span = u16(bytes, p + 68);
    if (actual && normal && span) return { onset: header.onset, voice: header.voice, actual, normal, end: header.onset + span };
  }
  return null;
}

function barNotes(bytes, start, end, pitchTag, view) {
  const objects = [];
  const verses = [];
  for (let pos = start; pos + 65 < end; pos++) {
    const type = bytes[pos];
    if (type !== 0x29 && type !== 0x18 && !(pitchTag === 0xcd && type === 0x19)) continue;
    const header = objectHeader(bytes, pos, end);
    if (!header) continue;
    if (type === 0x19) {
      const line = header.marker + 61;
      if (line + 63 < end && u16(bytes, line - 2) === 32 &&
          textDecoder.decode(bytes.subarray(line, line + 32)) === 'line.staff.lyric') {
        const verse = readVerse(bytes, view, line + 63);
        if (verse) verses.push({ ...verse, onset: header.onset, voice: header.voice });
      }
      continue;
    }
    const child = header.marker + 45;
    if (bytes[pos] === 0x29 && (bytes[child - 1] ? bytes[child] !== 0x4b : (bytes[child] !== 0x1d && bytes[child] !== 0x05))) continue;
    if (bytes[pos] === 0x18 && (u16(bytes, header.marker + 59) !== 34 ||
        textDecoder.decode(bytes.subarray(header.marker + 61, header.marker + 95)) !== 'line.staff.tuplet')) continue;
    if (type === 0x29) {
      const group = readNoteGroup(bytes, header, end, pitchTag);
      objects.push({ pos, header, type, group });
      pos = group.endOffset - 1;
    } else {
      objects.push({ pos, header, type });
      pos = header.marker + 60;
    }
  }
  const groups = [], tuplets = [];
  objects.forEach((object, i) => {
    const limit = objects[i + 1]?.pos || end;
    if (object.type === 0x29) groups.push(object.group);
    else {
      const tuplet = readTuplet(bytes, object.header, limit);
      if (tuplet) tuplets.push(tuplet);
    }
  });
  const voices = new Map();
  for (const group of groups) {
    if (!voices.has(group.voice)) voices.set(group.voice, []);
    voices.get(group.voice).push(group);
  }
  for (const verse of verses) {
    const voice = { 1: 1, 2: 2, 4: 3, 8: 4 }[verse.voice];
    const group = voices.get(voice)?.find(item => !item.grace && item.onset === verse.onset);
    if (group) (group.lyrics ??= []).push(verse);
  }
  let extent = 0, content = 0;
  for (const groups of voices.values()) {
    groups.sort((a,b) => a.onset - b.onset || Number(b.grace) - Number(a.grace));
    groups.forEach((group, i) => {
      const nextBeamCode = groups[i + 1]?.beamCode;
      if (group.beamCode === 1 && nextBeamCode >= 2) group.beam = 'begin';
      if (group.beamCode >= 2 && groups[i - 1]?.beamCode) group.beam = nextBeamCode >= 2 ? 'continue' : 'end';
      const tuplet = tuplets.find(t => t.voice === 2 ** (group.voice - 1) && group.onset >= t.onset && group.onset < t.end);
      if (tuplet && !group.grace) {
        const next = groups.slice(i + 1).find(n => !n.grace);
        const writtenSpan = group.written * tuplet.normal / tuplet.actual;
        const available = Math.min(next?.onset ?? Infinity, tuplet.end) - group.onset;
        group.duration = Math.abs(available - writtenSpan) <= 1.01 ? available : Math.round(writtenSpan);
        group.tuplet = tuplet;
      }
      extent = Math.max(extent, group.onset + group.duration);
      // Grace notes take no time, and a misread one can sit far past its bar.
      if (!group.grace) content = Math.max(content, group.onset + group.duration);
    });
  }
  return { voices, extent, content };
}

function groupXML(group, pending, absolute) {
  const pitches = group.pitches.length ? group.pitches : [null];
  const ties = new Map();
  const output = pitches.map((pitch, i) => {
    const tag = pitch ? '<pitch><step>' + pitch.step + '</step>' + (pitch.alter ? '<alter>' + pitch.alter + '</alter>' : '') + '<octave>' + pitch.octave + '</octave></pitch>' : '<rest/>';
    const stop = pitch && pending.get(pitch.midi) === absolute + group.onset;
    if (pitch?.tie) ties.set(pitch.midi, absolute + group.onset + group.duration);
    const marks = (stop ? '<tie type="stop"/>' : '') + (pitch?.tie ? '<tie type="start"/>' : '');
    const tuplet = group.tuplet;
    let notation = marks.replaceAll('<tie ', '<tied ');
    if (tuplet && !i) {
      if (group.onset === tuplet.onset) notation += '<tuplet type="start"/>';
      if (group.onset + group.duration === tuplet.end) notation += '<tuplet type="stop"/>';
    }
    const ratio = tuplet ? '<time-modification><actual-notes>' + tuplet.actual + '</actual-notes><normal-notes>' + tuplet.normal + '</normal-notes></time-modification>' : '';
    const beam = group.beam && !i ? '<beam number="1">' + group.beam + '</beam>' : '';
    const lyrics = !i && group.lyrics ? group.lyrics.map(lyric =>
      '<lyric number="' + lyric.number + '"><text>' + escape(lyric.text) + '</text></lyric>').join('') : '';
    return '<note>' + (group.grace ? '<grace slash="yes"/>' : '') + (i ? '<chord/>' : '') + tag +
      (group.grace ? '' : '<duration>' + group.duration + '</duration>') + marks + '<voice>' + group.voice + '</voice><type>' +
      group.type + '</type>' + '<dot/>'.repeat(group.dots) + ratio + beam + (notation ? '<notations>' + notation + '</notations>' : '') + lyrics + '</note>';
  });
  if (!group.grace) {
    pending.clear();
    for (const [midi, end] of ties) pending.set(midi, end);
  }
  return output.join('');
}

const barStyles = {
  'start-repeat': 'heavy-light', 'end-repeat': 'light-heavy', final: 'light-heavy', double: 'light-light',
  dashed: 'dashed', invisible: 'none', tick: 'tick', short: 'short',
};
const barlineRank = ['end-repeat', 'start-repeat', 'final', 'double', 'dashed', 'tick', 'short', 'invisible'];

/**
 * MusicXML barlines for each measure from the score's special barlines and repeat endings:
 * { left: [{ all, first }], right: [{ all, first }] }. `first` (for the top part) also carries
 * the ending brackets; `all` serves the other parts. Element order follows the MusicXML schema:
 * bar-style, ending, repeat.
 */
export function repeatBarlines({ barlines = [], endings = [] }, count) {
  const blank = () => Array.from({ length: count }, () => new Set());
  const kinds = { left: blank(), right: blank() };
  for (const { measure, location, kind } of barlines) {
    if (kind === 'normal') continue;
    // A start repeat belongs to the left of the bar it opens, any other special barline to the
    // right of the bar it closes.
    let m = measure, side = location;
    if (kind === 'start-repeat' && side === 'right') { m++; side = 'left'; }
    else if (kind !== 'start-repeat' && side === 'left') { m--; side = 'right'; }
    if (m >= 0 && m < count) kinds[side][m].add(kind);
  }
  const brackets = { left: Array.from({ length: count }, () => []), right: Array.from({ length: count }, () => []) };
  for (const ending of endings) {
    if (ending.measure < 0 || ending.measure >= count || !ending.numbers?.length) continue;
    const last = Math.min(Math.max(ending.last, ending.measure), count - 1);
    // A barline holds one bracket.
    if (brackets.left[ending.measure].length || brackets.right[last].length) continue;
    const number = ending.numbers.join(',');
    // OSMD reads the bracket's number from its text, so a label without a digit ("Last time") gives way.
    const label = String(ending.label || '').replace(/\\[^\\]*\\/g, '').trim();
    const text = /\d/.test(label) ? label : ending.numbers.join('.') + '.';
    brackets.left[ending.measure].push('<ending number="' + number + '" type="start">' + escape(text) + '</ending>');
    brackets.right[last].push('<ending number="' + number + '" type="' + (ending.open ? 'discontinue' : 'stop') + '"/>');
  }
  const build = (side) => kinds[side].map((set, m) => {
    const kind = barlineRank.find((k) => set.has(k));
    const style = kind ? '<bar-style>' + barStyles[kind] + '</bar-style>' : '';
    const repeat = kind === 'start-repeat' ? '<repeat direction="forward"/>' : kind === 'end-repeat' ? '<repeat direction="backward"/>' : '';
    const wrap = (inner) => inner ? '<barline location="' + side + '">' + inner + '</barline>' : '';
    return { all: wrap(style + repeat), first: wrap(style + brackets[side][m].join('') + repeat) };
  });
  return { left: build('left'), right: build('right') };
}

export function transcribeSib(records, metadata) {
  const { barGroups, parts, meters = [], keys = [], tempos = [] } = metadata;
  if (!barGroups?.length || !parts?.length || barGroups.length !== parts.length + 1) throw formatError();
  const count = barGroups[0].length - 1;
  if (count < 1 || barGroups.some(group => group.length !== count + 1)) throw formatError();
  const pitchTag = (metadata.major === 0x36 || metadata.major === 0x39 || (metadata.major === 0x3e && metadata.revision === 0)) ? 0x08 :
    metadata.major === 0x3e ? 0x12 : metadata.revision === 1 ? 0xad : 0xcd;
  const view = new DataView(records.buffer, records.byteOffset, records.byteLength);
  const staffs = barGroups.slice(1).map(bounds => Array.from({ length: count }, (_, i) => barNotes(records, bounds[i], bounds[i + 1], pitchTag, view)));
  const lengths = [], pickups = [], unpadded = [], padded = [];
  let nominal = 4 * quarter;
  for (let m = 0; m < count; m++) {
    const signature = meters.find(time => time.measure === m);
    if (signature) nominal = Number(signature.beats) * 4 * quarter / Number(signature.beatType);
    const extent = Math.max(...staffs.map(staff => staff[m].extent));
    pickups[m] = m === 0 && extent > 0 && extent < nominal;
    lengths[m] = pickups[m] ? extent : Math.max(nominal, extent);
    // Ending lines are measured by the bar's notes and rests without grace notes: as they stand (an
    // irregular bar, a time signature the reader misses) or padded to the time signature.
    const content = Math.max(...staffs.map(staff => staff[m].content));
    unpadded[m] = pickups[m] ? extent : content || nominal;
    padded[m] = pickups[m] ? extent : Math.max(nominal, content);
  }
  // Repeats and endings sit on the system staff, which the 0036, 0039 and 003e layouts share.
  const structure = metadata.major === 0x45 ? {} : readRepeatStructure(records, barGroups[0], [unpadded, padded], metadata.major);
  const barlines = repeatBarlines(structure, count);
  const score = ['<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><work><work-title>' +
    escape(metadata.title || metadata.filename?.replace(/\.sib$/i, '') || 'Untitled score') + '</work-title></work>'];
  if (metadata.composer) score.push('<identification><creator type="composer">' + escape(metadata.composer) + '</creator></identification>');
  score.push('<part-list>');
  for (const [i, part] of parts.entries()) {
    const id = 'P' + (i + 1), name = part.name || 'Staff ' + (i + 1);
    let channel = i % 15 + 1;
    if (channel >= 10) channel++;
    score.push('<score-part id="' + id + '"><part-name>' + escape(name) + '</part-name><part-abbreviation>' + escape(part.shortName || name) +
      '</part-abbreviation><score-instrument id="' + id + '-I"><instrument-name>' + escape(part.instrument) + '</instrument-name></score-instrument><midi-instrument id="' + id +
      '-I"><midi-channel>' + (part.instrument === 'drums' ? 10 : channel) + '</midi-channel><midi-program>' + (programs[part.instrument] || 1) + '</midi-program></midi-instrument></score-part>');
  }
  score.push('</part-list>');
  staffs.forEach((staff, index) => {
    const part = parts[index], pendingByVoice = new Map();
    let absolute = 0;
    score.push('<part id="P' + (index + 1) + '">');
    staff.forEach((bar, m) => {
      score.push('<measure number="' + (m + 1) + '"' + (pickups[m] ? ' implicit="yes"' : '') + '>');
      score.push(index ? barlines.left[m].all : barlines.left[m].first);
      const key = keys.find(item => item.measure === m && item.part === index);
      const meter = meters.find(item => item.measure === m);
      if (!m || meter || key) {
        score.push('<attributes>');
        if (!m) score.push('<divisions>256</divisions>');
        if (key || !m) score.push('<key><fifths>' + (key?.fifths || 0) + '</fifths>' + (key?.mode ? '<mode>' + escape(key.mode) + '</mode>' : '') + '</key>');
        if (meter || !m) score.push('<time><beats>' + (meter?.beats || 4) + '</beats><beat-type>' + (meter?.beatType || 4) + '</beat-type></time>');
        if (!m) score.push('<clef><sign>' + escape(part.clef || 'G') + '</sign><line>' + (part.clefLine || (part.clef === 'F' ? 4 : 2)) + '</line></clef>');
        score.push('</attributes>');
      }
      if (!index) for (const tempo of tempos.filter(t => t.measure === m)) {
        score.push('<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>' + tempo.bpm +
          '</per-minute></metronome></direction-type>' + (tempo.ticks ? '<offset>' + tempo.ticks + '</offset>' : '') + '<sound tempo="' + tempo.bpm + '"/></direction>');
      }
      if (!bar.voices.size) score.push('<note><rest measure="yes"/><duration>' + lengths[m] + '</duration><voice>1</voice></note>');
      let cursor = 0;
      for (const [voice, groups] of [...bar.voices].sort((a,b) => a[0] - b[0])) {
        if (!pendingByVoice.has(voice)) pendingByVoice.set(voice, new Map());
        for (const group of groups) {
          const delta = group.onset - cursor;
          if (delta) {
            const move = delta < 0 ? 'backup' : 'forward';
            score.push('<' + move + '><duration>' + Math.abs(delta) + '</duration></' + move + '>');
          }
          score.push(groupXML(group, pendingByVoice.get(voice), absolute));
          cursor = group.onset + group.duration;
        }
      }
      absolute += lengths[m];
      score.push(index ? barlines.right[m].all : barlines.right[m].first);
      score.push('</measure>');
    });
    score.push('</part>');
  });
  score.push('</score-partwise>');
  return score.join('');
}
