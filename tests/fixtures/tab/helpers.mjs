// Shared by tests/tablature*.test.mjs: the scores the TAB is tested on, OpenStand's own lead-part choice,
// and MusicXML readers written independently of src/score/tablature.js, so the tests do not check the
// module against its own parser.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { classifyScoreParts, splitMultiStaffParts, stockInstrument } from '../../../src/score/import.js';
import { dropCompanionTab } from '../../../src/score/companion-tab.js';
import { BOUZOUKI_TUNINGS, DEFAULT_MAX_FRET } from '../../../src/score/tablature.js';

const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const songsDir = new URL('../../../public/songs/', import.meta.url);
// A measure with content, or an empty one written self-closing (<measure number="2"/>, as XMLSerializer writes
// it in parseMusicXML's score.xml). Groups: the attributes and the content (undefined when self-closing).
const MEASURE = /<measure(?=[\s/>])([^>]*?)(?:\/>|>([\s\S]*?)<\/measure>)/g;

export const INSTRUMENTS = ['tetrachordo', 'trichordo'];

// ---------- scores ----------

export const loadFixture = name => fs.readFileSync(new URL(name, import.meta.url), 'utf8');
export const loadDemoXml = () => fs.readFileSync(new URL('../../../src/score/aegean-morning.musicxml', import.meta.url), 'utf8');

// A demo song's MusicXML by its id in public/songs/songs.json, and all their ids.
export const loadSongXml = id => fs.readFileSync(new URL(`${id}.musicxml`, songsDir), 'utf8');
export const songIds = JSON.parse(fs.readFileSync(new URL('songs.json', songsDir), 'utf8')).songs.map(song => song.id);

// ---------- OpenStand's lead part, without DOMParser ----------

const text = (block, tag) => block?.match(new RegExp(`<${tag}(?:\\s[^>]*)?>\\s*([\\s\\S]*?)\\s*</${tag}>`))?.[1]?.trim() || '';

// The parts the way readPart() in src/score/import.js reads them, as far as splitMultiStaffParts and
// classifyScoreParts look at them: name, instrument, clefs, staves and the notes that sound.
export function rawParts(xml) {
  const definitions = new Map([...xml.matchAll(/<score-part\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/score-part>/g)].map(m => [m[1], m[2]]));
  return [...xml.matchAll(/<part\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/part>/g)].map(([, id, body]) => {
    const definition = definitions.get(id) || '';
    const name = text(definition, 'part-name') || text(definition, 'instrument-name') || id;
    const instrumentName = text(definition, 'instrument-name');
    const instrument = stockInstrument(name, Number(text(definition, 'midi-program')) || 0, Number(text(definition, 'midi-channel')) || 0, instrumentName);
    const staffClefs = {};
    for (const [, attrs, clef] of body.matchAll(/<clef\b([^>]*)>([\s\S]*?)<\/clef>/g)) {
      const staff = Number(attrs.match(/number="(\d+)"/)?.[1] || 1);
      staffClefs[staff] ??= text(clef, 'sign');
    }
    const staves = Math.max(1, ...[...body.matchAll(/<staves>(\d+)<\/staves>/g)].map(m => Number(m[1])));
    let divisions = 1;
    const clefInForce = {};
    const measures = [...body.matchAll(MEASURE)].map(([, , content = '']) => {
      const notes = [];
      let offset = 0, lastOnset = 0, noteCount = 0;
      for (const [, tag, inner] of content.matchAll(/<(note|backup|forward|attributes)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
        if (tag === 'attributes') {
          divisions = Number(text(inner, 'divisions')) || divisions;
          for (const [, attrs, clef] of inner.matchAll(/<clef\b([^>]*)>([\s\S]*?)<\/clef>/g)) {
            clefInForce[Number(attrs.match(/number="(\d+)"/)?.[1] || 1)] = text(clef, 'sign');
          }
          continue;
        }
        const duration = Number(text(inner, 'duration') || 0) / divisions;
        if (tag !== 'note') {
          offset = Math.max(0, offset + (tag === 'backup' ? -duration : duration));
          continue;
        }
        const nth = noteCount++;
        const grace = /<grace\b/.test(inner);
        const chord = /<chord\/>/.test(inner);
        const onset = chord ? lastOnset : offset;
        if (!chord) {
          lastOnset = onset;
          if (!grace) offset += duration;
        }
        const midi = noteMidi(inner);
        if (midi === null || (!grace && duration <= 0) || /<cue\/>/.test(inner)) continue;
        const staff = Number(text(inner, 'staff')) || 1;
        notes.push({ offset: onset, at: onset, nth, midi, grace, chord, staff, instrument, tab: /^tab$/i.test(clefInForce[staff] || '') });
      }
      return { notes };
    });
    return { id, name, instrumentName, instrument, clef: staffClefs[1] || Object.values(staffClefs)[0] || 'G', staffClefs, staves, measures };
  });
}

// What parseMusicXML gives: the score parts (split grand staves are 'P1/1', 'P1/2'; a file's own TAB staff
// that repeats a notation staff plays in no part) and score.leadPartId.
export const openstandParts = xml => classifyScoreParts(splitMultiStaffParts(dropCompanionTab(rawParts(xml))));
export const openstandLeadPartId = xml => openstandParts(xml).leadPartId;

// ---------- independent MusicXML readers ----------

export function partBody(xml, id) {
  const m = xml.match(new RegExp(`<part id="${id}">([\\s\\S]*?)</part>`));
  return m ? m[1] : null;
}
export const bodyPartIds = xml => [...xml.matchAll(/<part id="([^"]+)">/g)].map(m => m[1]);
export const listPartIds = xml => [...xml.matchAll(/<score-part id="([^"]+)">/g)].map(m => m[1]);
export const measuresOf = body =>
  [...body.matchAll(MEASURE)].map(m => ({ number: m[1].match(/number="([^"]*)"/)?.[1], content: m[2] ?? '' }));

export function noteMidi(inner) {
  const p = inner.match(/<pitch>\s*<step>([A-G])<\/step>(?:\s*<alter>(-?[\d.]+)<\/alter>)?\s*<octave>(-?\d+)<\/octave>\s*<\/pitch>/);
  return p ? 12 * (Number(p[3]) + 1) + PC[p[1]] + Number(p[2] || 0) : null;
}

// The notes of a stretch of MusicXML, with what a TAB note carries.
export function tabNotes(content) {
  return [...content.matchAll(/<note\b[^>]*>([\s\S]*?)<\/note>/g)].map(([, inner]) => ({
    midi: noteMidi(inner),
    rest: /<rest\b/.test(inner),
    grace: /<grace\b/.test(inner),
    chord: /<chord\/>/.test(inner),
    x: /<notehead>x<\/notehead>/.test(inner),
    string: Number(inner.match(/<string>(\d+)<\/string>/)?.[1] || 0) || null,
    fret: inner.match(/<fret>(\d+)<\/fret>/) ? Number(inner.match(/<fret>(\d+)<\/fret>/)[1]) : null,
    staff: Number(inner.match(/<staff>(\d+)<\/staff>/)?.[1] || 1),
    tieStart: /<tie type="start"\/>/.test(inner),
    tieStop: /<tie type="stop"\/>/.test(inner),
    voice: inner.match(/<voice>([^<]+)<\/voice>/)?.[1],
  }));
}

// The pitched notes of one measure's content with their place, as "voice/onset/pitch", whether a tie ends on them and
// whether they are written as an x.
export function notesAt(content) {
  const notes = [];
  let pos = 0, onset = 0;
  for (const [, tag, inner] of content.matchAll(/<(note|backup|forward)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
    const duration = Number(inner.match(/<duration>(\d+)<\/duration>/)?.[1] || 0);
    if (tag !== 'note') {
      pos += tag === 'backup' ? -duration : duration;
      continue;
    }
    if (!/<chord\/>/.test(inner)) {
      onset = pos;
      pos += duration;
    }
    const midi = noteMidi(inner);
    const grace = /<grace\b/.test(inner) ? 'grace' : '';
    if (midi !== null) notes.push({ at: `${inner.match(/<voice>([^<]+)<\/voice>/)?.[1]}/${onset}${grace}/${midi}`, tieStop: /<tie type="stop"\/>/.test(inner), x: /<notehead>x<\/notehead>/.test(inner) });
  }
  return notes;
}

// Per-voice end positions, onsets and the measure's furthest position, following MusicXML backup, forward and chord rules.
export function timeline(content, { staff = null, voiceMap = v => v } = {}) {
  let pos = 0, lastOnset = 0, max = 0;
  const voices = new Map();
  const onsets = new Map();
  const bump = (voice, end) => voices.set(voice, Math.max(voices.get(voice) ?? 0, end));
  for (const [, tag, inner] of content.matchAll(/<(note|backup|forward)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
    const dur = Number(inner.match(/<duration>(\d+)<\/duration>/)?.[1] || 0);
    const st = Number(inner.match(/<staff>(\d+)<\/staff>/)?.[1] || 1);
    const voice = inner.match(/<voice>([^<]+)<\/voice>/)?.[1];
    if (tag === 'backup') {
      pos -= dur;
      assert.ok(pos >= 0, 'backup before measure start');
      continue;
    }
    if (tag === 'forward') {
      pos += dur;
      if (voice && (staff === null || st === staff)) bump(voiceMap(voice), pos);
      continue;
    }
    const chord = /<chord\/>/.test(inner);
    const grace = /<grace\b/.test(inner);
    const onset = chord ? lastOnset : pos;
    if (!chord) lastOnset = pos;
    if (!chord && !grace) pos += dur;
    if ((staff !== null && st !== staff) || grace) continue;
    const v = voiceMap(voice || '1');
    bump(v, onset + dur);
    if (!chord) {
      if (!onsets.has(v)) onsets.set(v, []);
      onsets.get(v).push(onset);
    }
    max = Math.max(max, onset + dur);
  }
  return { voices, max, onsets };
}

// Every start tag is closed, in order.
export function assertWellFormed(xml) {
  const stack = [];
  const body = xml.replace(/<\?[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<!DOCTYPE[^>]*>/g, '');
  for (const [, closing, name, selfClosing] of body.matchAll(/<(\/?)([A-Za-z][\w.:-]*)\b[^>]*?(\/?)>/g)) {
    if (selfClosing) continue;
    if (closing) assert.equal(stack.pop(), name, `mismatched </${name}>`);
    else stack.push(name);
  }
  assert.equal(stack.length, 0, `unclosed tags: ${stack.slice(-3).join(',')}`);
}

// Every fretted TAB note sounds its written pitch on the instrument; an x is only on a note out of range.
export function assertValidPositions(notes, instrument, { maxFret = DEFAULT_MAX_FRET, label = '' } = {}) {
  const { courses } = BOUZOUKI_TUNINGS[instrument];
  const low = Math.min(...courses.map(c => c.midi));
  const high = Math.max(...courses.map(c => c.midi)) + maxFret;
  for (const note of notes) {
    if (note.rest) continue;
    assert.ok(note.string >= 1 && note.string <= courses.length, `${label} string ${note.string} out of 1..${courses.length}`);
    assert.ok(note.fret >= 0 && note.fret <= maxFret, `${label} fret ${note.fret}`);
    if (note.x) assert.ok(note.midi < low || note.midi > high, `${label} x-flagged note ${note.midi} is actually playable`);
    else assert.equal(courses[note.string - 1].midi + note.fret, Math.round(note.midi), `${label} string ${note.string} fret ${note.fret} does not sound midi ${note.midi}`);
  }
}

// TAB beams: never on rests, grace notes or chord members; per voice and measure every level opens,
// continues on each following note and closes before the barline. (OSMD draws TAB rests as stemless
// VexFlow GhostNotes: a rest inside a TAB beam, or a beam that never closes, throws inside VexFlow.)
export function assertBeamsBalanced(content, { staff = null, label = '' } = {}) {
  for (const { number, content: measure } of measuresOf(content)) {
    const open = new Map();
    for (const [, inner] of measure.matchAll(/<note\b[^>]*>([\s\S]*?)<\/note>/g)) {
      if (staff !== null && Number(inner.match(/<staff>(\d+)<\/staff>/)?.[1] || 1) !== staff) continue;
      const beams = [...inner.matchAll(/<beam number="(\d+)">([^<]+)<\/beam>/g)].map(m => [Number(m[1]), m[2]]);
      if (/<rest\b|<grace\b|<chord\/>/.test(inner)) {
        assert.equal(beams.length, 0, `${label} m${number}: beam on a rest, grace note or chord member`);
        continue;
      }
      const voice = inner.match(/<voice>([^<]+)<\/voice>/)?.[1];
      if (!open.has(voice)) open.set(voice, new Set());
      const levels = open.get(voice);
      for (const level of levels) assert.ok(beams.some(([l]) => l === level), `${label} m${number} voice ${voice}: level ${level} beam interrupted`);
      for (const [level, value] of beams) {
        if (level > 1) assert.ok(beams.some(([l]) => l === level - 1), `${label} m${number}: beam level ${level} without level ${level - 1}`);
        if (value === 'begin') {
          assert.ok(!levels.has(level), `${label} m${number} voice ${voice}: begin inside an open beam`);
          levels.add(level);
        } else if (value === 'continue') {
          assert.ok(levels.has(level), `${label} m${number} voice ${voice}: continue without begin`);
        } else if (value === 'end') {
          assert.ok(levels.has(level), `${label} m${number} voice ${voice}: end without begin`);
          levels.delete(level);
        }
      }
    }
    for (const [voice, levels] of open) assert.equal(levels.size, 0, `${label} m${number} voice ${voice}: beam left open at the barline`);
  }
}

// Source staff and TAB, measure by measure: same measures, same voice lengths, same onsets.
export function assertDurationsMatch(source, tab, { staff = null, tabStaff = null, voiceMap = v => v, melodyOnly = false, label = '' } = {}) {
  const src = measuresOf(source);
  const out = measuresOf(tab);
  assert.equal(out.length, src.length, `${label} measure count`);
  for (let i = 0; i < src.length; i++) {
    if (tabStaff === null) assert.equal(out[i].number, src[i].number, `${label} measure number`);
    const a = timeline(src[i].content, { staff });
    const b = timeline(out[i].content, { staff: tabStaff, voiceMap });
    assert.ok(b.voices.size >= 1, `${label} m${src[i].number}: TAB measure has no voice`);
    for (const [voice, end] of b.voices) {
      assert.ok(a.voices.has(voice), `${label} m${src[i].number}: unexpected voice ${voice}`);
      assert.equal(end, a.voices.get(voice), `${label} m${src[i].number} voice ${voice}: TAB ends at ${end}, source at ${a.voices.get(voice)}`);
      assert.deepEqual(b.onsets.get(voice) || [], a.onsets.get(voice) || [], `${label} m${src[i].number} voice ${voice}: onsets differ`);
    }
    if (melodyOnly) assert.ok(b.max <= a.max, `${label} m${src[i].number}: TAB longer than source`);
    else assert.equal(b.max, a.max, `${label} m${src[i].number}: TAB length ${b.max} vs source ${a.max}`);
  }
}

// ---------- small scores ----------

export function scoreXml({ parts, divisions = 4, time = [4, 4] }) {
  const list = parts.map(p => `<score-part id="${p.id}"><part-name>${p.name}</part-name>${p.channel ? `<midi-instrument id="${p.id}-I1"><midi-channel>${p.channel}</midi-channel></midi-instrument>` : ''}</score-part>`).join('');
  const attributes = p => `<attributes><divisions>${divisions}</divisions><key><fifths>0</fifths></key><time><beats>${time[0]}</beats><beat-type>${time[1]}</beat-type></time>${p.attributes ?? '<clef><sign>G</sign><line>2</line></clef>'}</attributes>`;
  const body = parts.map(p => `<part id="${p.id}">${p.measures.map((m, i) => `<measure number="${i + 1}">${i === 0 ? attributes(p) : ''}${m}</measure>`).join('')}</part>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list>${list}</part-list>${body}</score-partwise>`;
}

export const n = (step, octave, duration, { alter = 0, chord = false, voice = 1, type = 'quarter', tie, staff, grace = false } = {}) =>
  `<note>${grace ? '<grace/>' : ''}${chord ? '<chord/>' : ''}<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch>` +
  `${grace ? '' : `<duration>${duration}</duration>`}${tie ? `<tie type="${tie}"/>` : ''}<voice>${voice}</voice><type>${type}</type>` +
  `${staff ? `<staff>${staff}</staff>` : ''}${tie ? `<notations><tied type="${tie}"/></notations>` : ''}</note>`;

export const r = (duration, { voice = 1, type = 'quarter', staff } = {}) =>
  `<note><rest/><duration>${duration}</duration><voice>${voice}</voice><type>${type}</type>${staff ? `<staff>${staff}</staff>` : ''}</note>`;
