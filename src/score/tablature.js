// Bouzouki tablature (TAB) for the score view: a staff for tetrachordo (C3 F3 A3 D4) or trichordo
// (D3 A3 D4) worked out from the notes of the lead staff. It is drawn under that staff and never played.
//
// Like transpose.js it reads and writes partwise MusicXML text with regular expressions, without
// DOMParser, so it runs the same in Node (tests), Electron and the Android WebView.
//
//   tabXmlFor(xml, options, { transposed })  the MusicXML ScoreView engraves
//   leadTabOptions(score, tab)               those options for a parsed score
//   generateBouzoukiTab(xml, options)        a TAB part or staff after one staff: { xml, report, places }
//   detectExistingTab(xml)                   the TAB staves a file brings with it
//   optimizeFingering(events, options)       strings and frets for a whole sequence of onsets
//   tabStatus(result, partName)              the status line of the TAB popover
//   normalizeTabOptions(value)               a TAB choice (the remembered one, say) made safe
//
// String numbers follow MusicXML <technical><string>: string 1 is the highest course, the top line of
// the TAB, in the order of INSTRUMENT_VIEWS[*].strings (src/instrument-view.js).

const STEP_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const SHARP_SPELLING = [['C', 0], ['C', 1], ['D', 0], ['D', 1], ['E', 0], ['F', 0], ['F', 1], ['G', 0], ['G', 1], ['A', 0], ['A', 1], ['B', 0]]
const FLAT_SPELLING = [['C', 0], ['D', -1], ['D', 0], ['E', -1], ['E', 0], ['F', 0], ['G', -1], ['G', 0], ['A', -1], ['A', 0], ['B', -1], ['B', 0]]
const EPS = 1e-6

// The frets of both bouzouki necks in the fretboard view (INSTRUMENT_VIEWS); the TAB popover offers 26 for
// longer ones, and the view then draws 26 too (InstrumentVisualizer.setBouzoukiFrets).
export const DEFAULT_MAX_FRET = 24

// The pitches of TUNING_PRESETS (src/audio/tuner.js) and INSTRUMENT_VIEWS, string 1 (highest) first.
// paired: the course has an octave string (C3/C4 and F3/F4, or D3/D4); the fret is for the lower one.
export const BOUZOUKI_TUNINGS = Object.freeze({
  tetrachordo: Object.freeze({
    id: 'tetrachordo',
    partName: 'Bouzouki TAB (C F A D)',
    instrumentName: 'Bouzouki (4-course)',
    courses: Object.freeze([
      Object.freeze({ name: 'D4', midi: 62, paired: false }),
      Object.freeze({ name: 'A3', midi: 57, paired: false }),
      Object.freeze({ name: 'F3', midi: 53, paired: true }),
      Object.freeze({ name: 'C3', midi: 48, paired: true }),
    ]),
  }),
  trichordo: Object.freeze({
    id: 'trichordo',
    partName: 'Bouzouki TAB (D A D)',
    instrumentName: 'Bouzouki (3-course)',
    courses: Object.freeze([
      Object.freeze({ name: 'D4', midi: 62, paired: false }),
      Object.freeze({ name: 'A3', midi: 57, paired: false }),
      Object.freeze({ name: 'D3', midi: 50, paired: true }),
    ]),
  }),
})

// Cost weights of the fingering optimizer. All costs add up; lower is better.
const DEFAULT_WEIGHTS = Object.freeze({
  shiftBase: 1.0, // any change of hand position
  shiftPerFret: 0.3, // plus this per fret moved
  openShiftDiscount: 0.5, // shifting while an open string sounds is easier
  restShiftDiscount: 0.35, // shifting across a gap of a beat or more is easier still
  slowShiftDiscount: 0.6, // shifting after a note (or chord) that lasted a beat or more
  stringCross: 0.25, // per course crossed between consecutive single notes
  fret: 0.02, // gentle preference for lower frets
  highFretFrom: 14, // frets above this cost extra ...
  highFret: 0.15, // ... per fret
  openString: 0.1, // open strings cannot be shaded or given vibrato
  // The melody lives mostly on the two top (unison) courses; the octave-paired courses sound doubled
  // and are kept for low notes, bass runs and chords, rarely high up the neck.
  pairedCourse: 0.6, // a note on an octave-paired course ...
  pairedChordFactor: 0.5, // ... scaled by this inside chords
  pairedFretFrom: 7, // ... plus pairedFret per fret above this one
  pairedFret: 0.1,
  stretch: 1.5, // per fret of chord span beyond 3
  innerMute: 1.0, // per unused course inside a chord (it has to be skipped or muted)
  cutoff: 2.5, // reusing a course that is still sounding (a tie or a held note in another voice)
  // Chord reduction, only when the whole chord does not fit. The top (melody) note is always kept.
  // Dropping a note whose pitch class stays in the chord (an octave doubling) is nearly free; dropping a
  // chord tone costs more than a typical hand shift, so a third is not given up to save a small shift.
  dropBottom: 4, // dropping the lowest note, when no other note keeps its pitch class
  dropInner: 3, // dropping an inner note, when no other note keeps its pitch class
  dropDoubling: 0.5, // dropping a note whose pitch class another kept note still plays
})

// ------------------------------------------------------------------------------------------------
// Small helpers

const attrValue = (attrs, name) => attrs?.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`))?.[1] ?? null
const textOf = (block, tag) => block?.match(new RegExp(`<${tag}(?:\\s[^>]*)?>\\s*([\\s\\S]*?)\\s*</${tag}>`))?.[1] ?? null
const escapeXml = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const unescapeXml = value => String(value ?? '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
const stripComments = text => text.replace(/<!--[\s\S]*?-->/g, '')
const range = (lo, hi) => {
  const out = []
  for (let i = lo; i <= hi; i++) out.push(i)
  return out
}

function midiName(midi) {
  const m = Math.round(midi)
  const [step, alter] = SHARP_SPELLING[((m % 12) + 12) % 12]
  return step + (alter ? '#' : '') + (Math.floor(m / 12) - 1)
}

function spellPitch(midi, preferFlats) {
  const m = Math.round(midi)
  const [step, alter] = (preferFlats ? FLAT_SPELLING : SHARP_SPELLING)[((m % 12) + 12) % 12]
  return { step, alter, octave: Math.floor((m - STEP_PC[step] - alter) / 12) - 1 }
}

function pitchXml({ step, alter, octave }) {
  return `<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch>`
}

function resolveTuning(instrument) {
  if (instrument && typeof instrument === 'object' && Array.isArray(instrument.courses)) return instrument
  const tuning = BOUZOUKI_TUNINGS[String(instrument || 'tetrachordo').toLowerCase()]
  if (!tuning) throw new Error(`Unknown bouzouki instrument "${instrument}". Use "tetrachordo" or "trichordo".`)
  return tuning
}

// Every (course, fret) that sounds this pitch. course is 0-based (course 0 = string 1).
export function fretCandidates(midi, instrument = 'tetrachordo', maxFret = DEFAULT_MAX_FRET) {
  const { courses } = resolveTuning(instrument)
  const m = Math.round(midi)
  const out = []
  courses.forEach((course, s) => {
    const fret = m - course.midi
    if (fret >= 0 && fret <= maxFret) out.push({ course: s, string: s + 1, fret })
  })
  return out
}

function playableRange(tuning, maxFret) {
  const midis = tuning.courses.map(course => course.midi)
  return { low: Math.min(...midis), high: Math.max(...midis) + maxFret }
}

// ------------------------------------------------------------------------------------------------
// Walking MusicXML: the part list, parts, measures and notes

// <tag ...>content</tag> or <tag .../>. XMLSerializer writes an element without children self-closing, so
// the score.xml of parseMusicXML has <measure number="2"/> for an empty bar. Groups: the attributes (without
// the slash) and the content (undefined when self-closing).
const elementRe = tag => new RegExp(`<${tag}(?=[\\s/>])([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, 'g')

// Groups: the attributes, the id and the content (undefined when self-closing).
const PART_RE = /<part(?=[\s/>])([^>]*\bid\s*=\s*["']([^"']+)["'][^>]*?)(?:\/>|>([\s\S]*?)<\/part>)/g
const SCORE_PART_RE = /<score-part\b[^>]*\bid\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/score-part>/g
const MEASURE_RE = elementRe('measure')
const STAFF_DETAILS_RE = elementRe('staff-details')
const CHILD_RE = /<(note|backup|forward|attributes|direction|barline|harmony|print|sound|figured-bass|bookmark|link|grouping|listening)(?=[\s/>])[^>]*?(?:\/>|>[\s\S]*?<\/\1>)/g

function scorePartInfo(xml) {
  const info = new Map()
  for (const [, id, body] of xml.matchAll(SCORE_PART_RE)) {
    info.set(id, {
      id,
      name: unescapeXml(textOf(body, 'part-name') || ''),
      abbreviation: unescapeXml(textOf(body, 'part-abbreviation') || ''),
      instrumentNames: [...body.matchAll(/<instrument-name>([\s\S]*?)<\/instrument-name>/g)].map(m => unescapeXml(m[1].trim())),
      percussion: /<midi-channel>\s*10\s*<\/midi-channel>/.test(body),
    })
  }
  return info
}

function parseNoteBlock(block) {
  const head = block.match(/^<note\b([^>]*)>/)
  const attrs = head ? head[1] : ''
  const inner = head ? block.slice(head[0].length, block.lastIndexOf('</note>')) : block
  const pitchBlock = inner.match(/<pitch>[\s\S]*?<\/pitch>/)?.[0] || null
  let step = null, alter = 0, octave = null, midi = null
  if (pitchBlock) {
    step = pitchBlock.match(/<step>\s*([A-G])\s*<\/step>/)?.[1] || null
    alter = Number(pitchBlock.match(/<alter>\s*(-?[\d.]+)\s*<\/alter>/)?.[1] || 0)
    octave = Number(pitchBlock.match(/<octave>\s*(-?\d+)\s*<\/octave>/)?.[1] ?? 4)
    if (step && Number.isFinite(alter) && Number.isFinite(octave)) midi = 12 * (octave + 1) + STEP_PC[step] + alter
  }
  const technical = inner.match(/<technical>([\s\S]*?)<\/technical>/)?.[1] || ''
  return {
    attrs,
    pitchBlock,
    step,
    alter,
    octave,
    midi,
    chord: /<chord\s*\/>/.test(inner),
    grace: inner.match(/<grace(?=[\s/>])[^>]*\/>|<grace(?=[\s/>])[^>]*>\s*<\/grace>/)?.[0] || null,
    cue: /<cue\s*\/>/.test(inner),
    rest: /<rest(?=[\s/>])/.test(inner),
    restMeasure: /<rest(?=[\s/>])[^>]*\bmeasure\s*=\s*["']yes["']/.test(inner),
    unpitched: /<unpitched(?=[\s/>])/.test(inner),
    hidden: /\bprint-object\s*=\s*["']no["']/.test(attrs),
    duration: Number(inner.match(/<duration>\s*([\d.]+)\s*<\/duration>/)?.[1] || 0),
    voice: inner.match(/<voice>\s*([^<\s]+)\s*<\/voice>/)?.[1] || '1',
    staff: Number(inner.match(/<staff>\s*(\d+)\s*<\/staff>/)?.[1] || 1),
    type: inner.match(/<type(?=[\s>])[^>]*>[\s\S]*?<\/type>/)?.[0] || '',
    dots: (inner.match(/<dot(?=[\s/>])[^>]*\/>/g) || []).join(''),
    timeMod: inner.match(/<time-modification>[\s\S]*?<\/time-modification>/)?.[0] || '',
    beams: (inner.match(/<beam(?=[\s>])[^>]*>[\s\S]*?<\/beam>/g) || []).join(''),
    tuplets: (inner.match(/<tuplet(?=[\s/>])[^>]*\/>|<tuplet(?=[\s/>])[^>]*>[\s\S]*?<\/tuplet>/g) || []).join(''),
    tieStart: /<tie(?=[\s/>])[^>]*\btype\s*=\s*["']start["']/.test(inner) || /<tied(?=[\s/>])[^>]*\btype\s*=\s*["']start["']/.test(inner),
    tieStop: /<tie(?=[\s/>])[^>]*\btype\s*=\s*["']stop["']/.test(inner) || /<tied(?=[\s/>])[^>]*\btype\s*=\s*["']stop["']/.test(inner),
    techString: Number(technical.match(/<string(?=[\s>])[^>]*>\s*(\d+)\s*<\/string>/)?.[1] || 0) || null,
    techFret: technical.match(/<fret(?=[\s>])[^>]*>\s*(\d+)\s*<\/fret>/)?.[1] ?? null,
  }
}

// A note that sounds a written pitch: what the TAB writes and what the lead fallback looks for.
const isPitched = note => note.midi !== null && !note.rest && !note.unpitched && !note.cue && !note.hidden

// Walks one <part> body (comments removed). Note positions are in the divisions in effect for that note;
// docIndex counts the notes in document order.
function parsePartBody(body) {
  const clean = stripComments(body)
  const measures = []
  let divisions = 1
  let transpose = 0
  let nominalQuarters = 4
  let docIndex = 0
  for (const [, measureAttrs, content = ''] of clean.matchAll(MEASURE_RE)) {
    const measure = {
      number: attrValue(measureAttrs, 'number') ?? String(measures.length + 1),
      implicit: attrValue(measureAttrs, 'implicit') === 'yes',
      attributes: [],
      barlines: [],
      notes: [],
      startDivisions: divisions,
      divisions,
      length: 0,
      endPosition: 0,
      nominal: 0,
    }
    let pos = 0
    let lastOnset = 0
    let maxPos = 0
    for (const match of content.matchAll(CHILD_RE)) {
      const [block, tag] = match
      if (tag === 'attributes') {
        const div = Number(textOf(block, 'divisions'))
        if (Number.isFinite(div) && div > 0) divisions = div
        const tr = block.match(/<transpose\b[^>]*>([\s\S]*?)<\/transpose>/)
        if (tr) transpose = Number(textOf(tr[1], 'chromatic') || 0) + 12 * Number(textOf(tr[1], 'octave-change') || 0)
        const beats = textOf(block, 'beats')
        const beatType = Number(textOf(block, 'beat-type'))
        if (beats && beatType > 0) {
          const total = beats.split('+').reduce((sum, b) => sum + (Number(b) || 0), 0)
          if (total > 0) nominalQuarters = total * 4 / beatType
        }
        measure.attributes.push(block)
      } else if (tag === 'backup' || tag === 'forward') {
        const dur = Number(textOf(block, 'duration') || 0)
        pos = tag === 'backup' ? Math.max(0, pos - dur) : pos + dur
        maxPos = Math.max(maxPos, pos)
      } else if (tag === 'barline') {
        measure.barlines.push(block)
      } else if (tag === 'note') {
        const note = parseNoteBlock(block)
        const onset = note.chord ? lastOnset : pos
        if (!note.chord) lastOnset = pos
        if (!note.chord && !note.grace) pos += note.duration
        maxPos = Math.max(maxPos, pos, onset + (note.grace ? 0 : note.duration))
        note.onset = onset
        note.divisions = divisions
        note.transpose = transpose
        note.docIndex = docIndex++
        note.nth = measure.notes.length // its number among the measure's <note>s, as readPart (import.js) counts them
        measure.notes.push(note)
      }
    }
    measure.divisions = divisions
    measure.length = maxPos
    measure.endPosition = pos
    measure.nominal = Math.round(nominalQuarters * divisions)
    measures.push(measure)
  }
  return measures
}

function findPart(xml, partId) {
  for (const match of xml.matchAll(PART_RE)) {
    if (match[2] === partId) return { full: match[0], attrs: match[1], body: match[3] ?? '', index: match.index }
  }
  return null
}

function partStaffCount(body) {
  let staves = 1
  for (const m of body.matchAll(/<staves>\s*(\d+)\s*<\/staves>/g)) staves = Math.max(staves, Number(m[1]))
  for (const m of body.matchAll(/<staff>\s*(\d+)\s*<\/staff>/g)) staves = Math.max(staves, Number(m[1]))
  return staves
}

function staffClefSigns(body) {
  const signs = new Map()
  for (const m of body.matchAll(/<clef\b([^>]*)>([\s\S]*?)<\/clef>/g)) {
    const number = Number(attrValue(m[1], 'number') || 1)
    if (!signs.has(number)) signs.set(number, (textOf(m[2], 'sign') || '').trim().toUpperCase())
  }
  return signs
}

// <staff-lines> per staff, from the first <staff-details> of that staff that gives it.
function staffLineCounts(body) {
  const lines = new Map()
  for (const [, attrs, content] of body.matchAll(STAFF_DETAILS_RE)) {
    const number = Number(attrValue(attrs, 'number') || 1)
    const count = textOf(content, 'staff-lines')
    if (count !== null && Number.isFinite(Number(count)) && !lines.has(number)) lines.set(number, Number(count))
  }
  return lines
}

// <staff-tuning> per staff: MIDI pitches from line 1 (the bottom line, the lowest string) up.
function staffTunings(body) {
  const tunings = new Map()
  for (const [, attrs, content = ''] of body.matchAll(STAFF_DETAILS_RE)) {
    const number = Number(attrValue(attrs, 'number') || 1)
    const lines = []
    for (const t of content.matchAll(/<staff-tuning\b([^>]*)>([\s\S]*?)<\/staff-tuning>/g)) {
      const step = textOf(t[2], 'tuning-step')
      const octave = Number(textOf(t[2], 'tuning-octave'))
      const alter = Number(textOf(t[2], 'tuning-alter') || 0)
      if (step && STEP_PC[step] !== undefined && Number.isFinite(octave)) {
        lines.push({ line: Number(attrValue(t[1], 'line') || lines.length + 1), midi: 12 * (octave + 1) + STEP_PC[step] + alter })
      }
    }
    if (lines.length && !tunings.has(number)) tunings.set(number, lines.sort((a, b) => a.line - b.line).map(l => l.midi))
  }
  return tunings
}

// ------------------------------------------------------------------------------------------------
// detectExistingTab: the TAB staves a file brings with it

const TAB_NAME_RE = /bouzouk|buzuk|μπουζ|\btab\b|tablature|tabulatur|ταμπλατ|τάμπλατ/i
const BOUZOUKI_NAME_RE = /bouzouk|buzuk|μπουζ/i

function classifyTuning(midis, lines, names) {
  const sorted = midis ? [...midis].sort((a, b) => a - b) : null
  const same = (a, b) => a && a.length === b.length && a.every((m, i) => m === b[i])
  const shape = list => list && list.map(m => m - list[0])
  if (sorted) {
    if (same(sorted, [48, 53, 57, 62])) return 'tetrachordo'
    if (same(sorted, [50, 57, 62])) return 'trichordo'
    if (same(shape(sorted), [0, 5, 9, 14])) return 'tetrachordo' // C-F-A-D written an octave off
    if (same(shape(sorted), [0, 7, 12])) return /baglam|μπαγλαμ/i.test(names) ? 'baglamas' : 'trichordo'
    if (same(shape(sorted), [0, 5, 10, 15, 19, 24])) return 'guitar'
    if (same(shape(sorted), [0, 5, 10, 15])) return 'bass'
    return 'unknown'
  }
  if (BOUZOUKI_NAME_RE.test(names)) return lines === 4 ? 'tetrachordo' : lines === 3 ? 'trichordo' : 'bouzouki'
  if (lines === 6) return 'guitar'
  return 'unknown'
}

// Every staff that is written as TAB: a TAB clef, a <staff-tuning>, fret marks, or a TAB or bouzouki
// name on a staff that does not have five lines. One entry per staff, in score order:
// { partId, partName, staff, clef, lines, tuning (MIDI from the lowest string up, or null), instrument,
// reasons }. clef is the sign of the staff's first clef ('TAB', 'G', ... or null). Only a staff with a TAB
// clef is drawn as TAB (OSMD decides by the clef); the others are notation with string and fret marks.
export function detectExistingTab(xml) {
  const text = String(xml ?? '')
  const info = scorePartInfo(text)
  const staves = []
  for (const match of text.matchAll(PART_RE)) {
    const id = match[2]
    const body = stripComments(match[3] ?? '')
    const meta = info.get(id) || { name: id, abbreviation: '', instrumentNames: [] }
    const names = [meta.name, meta.abbreviation, ...meta.instrumentNames].join(' ')
    const clefs = staffClefSigns(body)
    const tunings = staffTunings(body)
    const lines = staffLineCounts(body)
    const reasons = new Map()
    const add = (staff, reason) => {
      if (!reasons.has(staff)) reasons.set(staff, [])
      reasons.get(staff).push(reason)
    }
    for (const [staff, sign] of clefs) if (sign === 'TAB') add(staff, 'clef TAB')
    for (const staff of tunings.keys()) add(staff, 'staff-tuning')
    const fretted = new Map()
    for (const [note] of body.matchAll(/<note\b[\s\S]*?<\/note>/g)) {
      if (!/<technical(?:\s[^>]*)?>[\s\S]*?<fret(?=[\s>])/.test(note)) continue
      const staff = Number(note.match(/<staff>\s*(\d+)\s*<\/staff>/)?.[1] || 1)
      fretted.set(staff, (fretted.get(staff) || 0) + 1)
    }
    for (const [staff, count] of fretted) add(staff, `technical string/fret on ${count} note${count === 1 ? '' : 's'}`)
    if (TAB_NAME_RE.test(names)) {
      for (const [staff, count] of lines) if (count !== 5) add(staff, `name "${meta.name || id}" on a ${count}-line staff`)
    }
    for (const staff of [...reasons.keys()].sort((a, b) => a - b)) {
      const tuning = tunings.get(staff) || null
      const lineCount = lines.get(staff) ?? tuning?.length ?? (clefs.get(staff) === 'TAB' ? 6 : 5)
      staves.push({
        partId: id,
        partName: meta.name || id,
        staff,
        clef: clefs.get(staff) || null,
        lines: lineCount,
        tuning,
        instrument: classifyTuning(tuning, lineCount, names),
        reasons: reasons.get(staff),
      })
    }
  }
  return { hasTab: staves.length > 0, staves }
}

// ------------------------------------------------------------------------------------------------
// Voicings: the ways to put the notes of one onset on distinct courses within a playable hand span

function maxSpanAt(minFret) {
  return minFret >= 12 ? 5 : 4
}

function voicingCost(positions, courses, W) {
  let cost = 0
  const fretted = []
  const isChord = positions.length > 1
  for (const p of positions) {
    if (p.fret === 0) cost += W.openString
    else {
      fretted.push(p.fret)
      cost += W.fret * p.fret + Math.max(0, p.fret - W.highFretFrom) * W.highFret
    }
    if (courses[p.course].paired) {
      cost += (isChord ? W.pairedCourse * W.pairedChordFactor : W.pairedCourse) + Math.max(0, p.fret - W.pairedFretFrom) * W.pairedFret
    }
  }
  if (fretted.length > 1) {
    const span = Math.max(...fretted) - Math.min(...fretted)
    if (span > 3) cost += W.stretch * (span - 3)
  }
  if (isChord) {
    const used = positions.map(p => p.course)
    cost += W.innerMute * (Math.max(...used) - Math.min(...used) + 1 - positions.length)
  }
  return cost
}

function* combinations(n, k, start = 0, prefix = []) {
  if (prefix.length === k) {
    yield prefix.slice()
    return
  }
  for (let i = start; i <= n - (k - prefix.length); i++) {
    prefix.push(i)
    yield* combinations(n, k, i + 1, prefix)
    prefix.pop()
  }
}

const pitchClass = midi => ((midi % 12) + 12) % 12

// pitches: playable MIDI numbers sounding together. Returns the voicings of the largest subset that
// fits (one note per course, span within the hand). The top (melody) note is always kept: it is playable
// on its own, so a subset with it always exists. A dropped note costs W.dropDoubling when a kept note
// still plays its pitch class, otherwise W.dropBottom (the lowest note) or W.dropInner.
export function chordVoicings(pitches, instrument = 'tetrachordo', maxFret = DEFAULT_MAX_FRET, weights = {}) {
  const W = { ...DEFAULT_WEIGHTS, ...weights }
  const { courses } = resolveTuning(instrument)
  const notes = [...new Set(pitches.map(Math.round))].sort((a, b) => b - a).slice(0, 8)
  const n = notes.length
  if (!n) return { voicings: [], reduced: false, kept: 0 }
  const options = notes.map(m => fretCandidates(m, instrument, maxFret))
  if (!options[0].length) return { voicings: [], reduced: true, kept: 0 }
  for (let k = Math.min(n, courses.length); k >= 1; k--) {
    const voicings = []
    for (const rest of combinations(n - 1, k - 1)) {
      const subset = [0, ...rest.map(i => i + 1)]
      if (subset.some(i => !options[i].length)) continue
      const keptClasses = new Set(subset.map(i => pitchClass(notes[i])))
      let dropped = 0
      const droppedNotes = []
      for (let i = 1; i < n; i++) {
        if (subset.includes(i)) continue
        dropped += keptClasses.has(pitchClass(notes[i])) ? W.dropDoubling : i === n - 1 ? W.dropBottom : W.dropInner
        droppedNotes.push(notes[i])
      }
      const used = new Array(courses.length).fill(false)
      const chosen = []
      const visit = depth => {
        if (depth === subset.length) {
          const fretted = chosen.filter(p => p.fret > 0).map(p => p.fret)
          if (fretted.length > 1 && Math.max(...fretted) - Math.min(...fretted) > maxSpanAt(Math.min(...fretted))) return
          const positions = chosen.map(p => ({ ...p }))
          voicings.push({ positions, dropped: droppedNotes, cost: voicingCost(positions, courses, W) + dropped })
          return
        }
        const midi = notes[subset[depth]]
        for (const option of options[subset[depth]]) {
          if (used[option.course]) continue
          used[option.course] = true
          chosen.push({ midi, course: option.course, fret: option.fret })
          visit(depth + 1)
          chosen.pop()
          used[option.course] = false
        }
      }
      visit(0)
    }
    if (voicings.length) {
      voicings.sort((a, b) => a.cost - b.cost)
      return { voicings: voicings.slice(0, 32), reduced: k < n, kept: k }
    }
  }
  return { voicings: [], reduced: true, kept: 0 }
}

// Index-finger fret h such that the hand covers frets h..h+3 and every fretted note of the voicing.
function handWindow(positions) {
  const fretted = positions.filter(p => p.fret > 0).map(p => p.fret)
  if (!fretted.length) return null
  const lo = Math.min(...fretted)
  const hi = Math.max(...fretted)
  if (hi - lo > 3) return { hMin: lo, hMax: lo } // a stretched shape: index finger on the lowest fret
  return { hMin: Math.max(1, hi - 3), hMax: lo }
}

// ------------------------------------------------------------------------------------------------
// optimizeFingering: Viterbi over (voicing, hand position) states for the whole sequence of onsets.
//
// events: [{ time, notes: [{ midi, end }] }] in time order (quarter notes), playable pitches only.
// Returns { assignments: [{ positions: [{ midi, course, string, fret }], dropped, reduced, hand }], cost }.

export function optimizeFingering(events, options = {}) {
  const tuning = resolveTuning(options.instrument || 'tetrachordo')
  const maxFret = options.maxFret ?? DEFAULT_MAX_FRET
  const W = { ...DEFAULT_WEIGHTS, ...(options.weights || {}) }
  const maxH = Math.max(1, maxFret - 3)

  const prepared = events.map(event => {
    const ends = new Map()
    for (const note of event.notes) {
      const m = Math.round(note.midi)
      ends.set(m, Math.max(ends.get(m) ?? -Infinity, note.end ?? event.time))
    }
    const { voicings, reduced, kept } = chordVoicings([...ends.keys()], tuning, maxFret, W)
    return {
      time: event.time,
      end: ends.size ? Math.max(...ends.values()) : event.time,
      distinct: ends.size,
      reduced,
      kept,
      voicings: voicings.map(v => {
        const positions = v.positions.map(p => ({ ...p, end: ends.get(p.midi) }))
        const window = handWindow(positions)
        return { positions, dropped: v.dropped, cost: v.cost, fretted: Boolean(window), hMin: window?.hMin ?? 1, hMax: window?.hMax ?? maxH }
      }),
    }
  })

  const transition = (prevEvent, prevVoicing, prevH, event, voicing, h) => {
    let cost = 0
    const distance = Math.abs(h - prevH)
    if (distance) {
      let shift = W.shiftBase + W.shiftPerFret * distance
      if (!voicing.fretted) shift *= W.openShiftDiscount
      if (event.time - prevEvent.end >= 1 - EPS) shift *= W.restShiftDiscount
      else if (event.time - prevEvent.time >= 1 - EPS) shift *= W.slowShiftDiscount
      cost += shift
    }
    if (prevVoicing.positions.length === 1 && voicing.positions.length === 1) {
      cost += W.stringCross * Math.abs(prevVoicing.positions[0].course - voicing.positions[0].course)
    }
    for (const held of prevVoicing.positions) {
      if (held.end <= event.time + EPS) continue
      // A note still sounding is cut off if its course is played again, or if the hand moves away from it.
      if (voicing.positions.some(p => p.course === held.course)) cost += W.cutoff
      else if (held.fret > 0 && (held.fret < h || held.fret > h + maxSpanAt(h))) cost += W.cutoff
    }
    return cost
  }

  const layers = []
  let prevStates = null
  let prevEvent = null
  for (const event of prepared) {
    const states = []
    const prevHands = prevStates ? [...new Set(prevStates.map(s => s.h))] : null
    event.voicings.forEach((voicing, vi) => {
      // An all-open voicing leaves the hand where it is, so it inherits the previous hand positions.
      const hands = voicing.fretted ? range(voicing.hMin, voicing.hMax) : prevHands || range(1, maxH)
      for (const h of hands) {
        let best = prevStates ? Infinity : 0
        let back = -1
        if (prevStates) {
          for (let j = 0; j < prevStates.length; j++) {
            const ps = prevStates[j]
            const c = ps.cost + transition(prevEvent, prevEvent.voicings[ps.vi], ps.h, event, voicing, h)
            if (c < best) {
              best = c
              back = j
            }
          }
        }
        states.push({ vi, h, cost: best + voicing.cost, back })
      }
    })
    if (!states.length) {
      layers.push(null)
      continue
    }
    layers.push(states)
    prevStates = states
    prevEvent = event
  }

  const assignments = new Array(prepared.length).fill(null)
  let index = layers.length - 1
  while (index >= 0 && !layers[index]) index--
  if (index < 0) return { assignments, cost: 0 }
  let stateIndex = 0
  layers[index].forEach((s, i) => {
    if (s.cost < layers[index][stateIndex].cost) stateIndex = i
  })
  const cost = layers[index][stateIndex].cost
  while (index >= 0) {
    const state = layers[index][stateIndex]
    const event = prepared[index]
    const voicing = event.voicings[state.vi]
    assignments[index] = {
      positions: voicing.positions.map(p => ({ midi: p.midi, course: p.course, string: p.course + 1, fret: p.fret })),
      dropped: voicing.dropped,
      reduced: event.reduced,
      distinct: event.distinct,
      hand: state.h,
    }
    stateIndex = state.back
    index--
    while (index >= 0 && !layers[index]) index--
  }
  return { assignments, cost }
}

// ------------------------------------------------------------------------------------------------
// Fingering one staff: strings and frets for its notes

function newReport(tuning, { partId = null, maxFret = DEFAULT_MAX_FRET, melodyOnly = false, octaveShift = 0 } = {}) {
  return {
    instrument: tuning.id,
    partId, // the MusicXML part the TAB follows
    tabPartId: null, // the part that holds the TAB
    placement: null, // 'part' (a new part after the source), 'staff' (a staff inside it) or 'existing'
    staff: null, // the source staff
    maxFret,
    melodyOnly,
    octaveShift, // 0 = as written, -1 = an octave lower ('auto' reports the shift it chose)
    sourceNotes: 0, // pitched notes on the source staff
    notes: 0, // notes taken into the TAB (after melodyOnly)
    assigned: 0, // notes written with a string and fret
    melodyFiltered: 0,
    unplayable: [], // below the lowest course or above maxFret: written with an x notehead
    dropped: [], // left out by chord reduction
    chordEvents: 0,
    reducedChords: 0,
    events: 0,
    graceNotes: 0,
    tieContinuations: 0,
    handShifts: 0,
    maxFretUsed: 0,
    cost: 0,
    skipped: null, // why no TAB was written: 'not-partwise', 'part-not-found' or 'no-notes'
  }
}

// Works out a position for every note of one staff and fills the report. The measures of `measures`
// (parsePartBody) get melodyVoice (the voice the TAB writes for a bar with melodyOnly, and the voice of
// a bar without notes); their notes get keep (melodyOnly), play (the MIDI pitch on the instrument), flag
// ('below-range' or 'above-range': written as an x), flagString (the string of that x), dropped (left out
// of a chord), position ({ string, fret }) and the tie links tiePrev/tieNext. Returns { pitched, considered,
// usedStrings }: the staff's pitched notes, and those of them that melodyOnly keeps.
function fingerStaff(measures, staff, tuning, { maxFret, melodyOnly, octaveShift }, report) {
  const { low, high } = playableRange(tuning, maxFret)
  let clock = 0
  for (const measure of measures) {
    measure.startTime = clock
    clock += (measure.length || measure.nominal) / measure.divisions
  }

  // 1. The notes of the staff, with absolute times in quarter notes.
  const staffNotes = []
  for (const [mi, measure] of measures.entries()) {
    for (const note of measure.notes) {
      if (note.staff !== staff) continue
      note.measureIndex = mi
      note.time = measure.startTime + note.onset / note.divisions
      note.endTime = note.time + (note.grace ? 0 : note.duration / note.divisions)
      note.pitched = isPitched(note)
      staffNotes.push(note)
    }
  }
  const pitched = staffNotes.filter(n => n.pitched)
  report.sourceNotes = pitched.length
  const voiceOrder = (a, b) => (Number(a) - Number(b)) || a.localeCompare(b)
  const melodyVoice = [...new Set(pitched.map(n => n.voice))].sort(voiceOrder)[0] ?? (staffNotes[0]?.voice || '1')
  // Melody only keeps the first voice, and in a bar where that voice plays nothing (it rests, or is not
  // there at all) the first voice that does: a tune written in voice 2 for a few bars is not left out. A
  // bar of rests keeps the first voice if it has it, else its own first voice.
  const sounding = measures.map(() => new Set())
  const present = measures.map(() => new Set())
  for (const note of staffNotes) {
    present[note.measureIndex].add(note.voice)
    if (note.pitched && !note.grace) sounding[note.measureIndex].add(note.voice)
  }
  measures.forEach((measure, mi) => {
    const voices = sounding[mi].size ? sounding[mi] : present[mi]
    measure.melodyVoice = melodyOnly && voices.size && !voices.has(melodyVoice) ? [...voices].sort(voiceOrder)[0] : melodyVoice
  })

  for (const note of staffNotes) note.keep = !melodyOnly || note.voice === measures[note.measureIndex].melodyVoice
  if (melodyOnly) {
    const groups = new Map()
    for (const note of staffNotes) {
      if (!note.keep || !note.pitched) continue
      const key = `${note.measureIndex}/${note.onset}/${note.grace ? 'g' : 'n'}`
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(note)
    }
    for (const group of groups.values()) {
      if (group.length < 2) continue
      const top = group.reduce((a, b) => (b.midi > a.midi ? b : a))
      for (const note of group) if (note !== top) note.keep = false
    }
  }
  report.melodyFiltered = staffNotes.filter(n => n.pitched && !n.keep).length

  // 2. Pitch on the instrument, range, ties.
  const considered = staffNotes.filter(n => n.pitched && n.keep)
  report.notes = considered.length
  const openTies = new Map()
  for (const note of considered) {
    const play = Math.round(note.midi + note.transpose + 12 * octaveShift)
    note.play = play
    note.flag = play < low ? 'below-range' : play > high ? 'above-range' : null
    if (note.grace) continue
    const key = `${note.voice}/${Math.round(note.midi)}`
    const prior = openTies.get(key)
    if (note.tieStop && prior && Math.abs(prior.endTime - note.time) < EPS) {
      note.tiePrev = prior
      prior.tieNext = note
      note.tieRoot = prior.tieRoot || prior
      note.tieRoot.chainEnd = note.endTime
      report.tieContinuations++
    } else {
      note.chainEnd = note.endTime
    }
    if (note.tieStart) openTies.set(key, note)
    else openTies.delete(key)
  }

  // 3. Onsets for the optimizer: principal notes only (no grace notes, tie continuations or notes out of range).
  const eventMap = new Map()
  for (const note of considered) {
    if (note.grace || note.tieRoot) continue
    if (note.flag) {
      report.unplayable.push({ measure: measures[note.measureIndex].number, voice: note.voice, pitch: midiName(note.midi), midi: note.play, reason: note.flag })
      continue
    }
    const key = Math.round(note.time * 1e6)
    if (!eventMap.has(key)) eventMap.set(key, { time: note.time, members: [] })
    eventMap.get(key).members.push(note)
  }
  const events = [...eventMap.values()].sort((a, b) => a.time - b.time)
  for (const event of events) event.notes = event.members.map(note => ({ midi: note.play, end: note.chainEnd }))
  const { assignments, cost } = optimizeFingering(events, { instrument: tuning, maxFret })
  report.cost = Number(cost.toFixed(3))
  report.events = events.length
  let lastHand = null
  events.forEach((event, i) => {
    const chosen = assignments[i]
    event.hand = chosen?.hand ?? null
    const fretted = chosen?.positions.some(p => p.fret > 0)
    if (fretted && lastHand !== null && chosen.hand !== lastHand) report.handShifts++
    if (fretted) lastHand = chosen.hand
    const distinct = new Set(event.notes.map(n => n.midi)).size
    if (distinct > 1) report.chordEvents++
    if (chosen?.reduced) report.reducedChords++
    for (const note of event.members) {
      const position = chosen?.positions.find(p => p.midi === note.play)
      if (position) note.position = { string: position.string, fret: position.fret }
      else {
        note.dropped = true
        report.dropped.push({
          measure: measures[note.measureIndex].number, voice: note.voice, pitch: midiName(note.midi),
          reason: distinct > tuning.courses.length ? 'more notes than courses' : 'no playable hand shape',
        })
      }
    }
  })

  // 4. Tie continuations take their first note's position; grace notes the position nearest the hand,
  //    preferably on the string of the note they lead into.
  for (const note of considered) {
    if (!note.tieRoot) continue
    note.position = note.tieRoot.position
    note.dropped = note.tieRoot.dropped
    note.flag = note.tieRoot.flag
  }
  // A note out of range is written as an x on the lowest course (below range) or the highest (above); in a
  // chord it moves to the nearest course no other note of that onset uses, so the x never hides a fret.
  const usedAt = new Map()
  const usedStrings = time => {
    const key = Math.round(time * 1e6)
    if (!usedAt.has(key)) usedAt.set(key, new Set())
    return usedAt.get(key)
  }
  for (const note of considered) {
    if (!note.grace && note.position && !note.dropped && !note.flag) usedStrings(note.time).add(note.position.string)
  }
  const courseCount = tuning.courses.length
  for (const note of considered) {
    if (!note.flag || note.grace) continue
    const used = usedStrings(note.time)
    const order = Array.from({ length: courseCount }, (_, i) => (note.flag === 'below-range' ? courseCount - i : i + 1))
    note.flagString = order.find(string => !used.has(string)) ?? order[0]
    used.add(note.flagString)
  }
  const eventByTime = new Map(events.map(e => [Math.round(e.time * 1e6), e]))
  const handAt = time => {
    let hand = null
    for (const event of events) {
      if (event.time > time + EPS) break
      if (event.hand !== null) hand = event.hand
    }
    return hand ?? 1
  }
  const graces = considered.filter(n => n.grace)
  report.graceNotes = graces.length
  for (const grace of graces) {
    if (grace.flag) {
      report.unplayable.push({ measure: measures[grace.measureIndex].number, voice: grace.voice, pitch: midiName(grace.midi), midi: grace.play, reason: grace.flag, grace: true })
      continue
    }
    const event = eventByTime.get(Math.round(grace.time * 1e6))
    const hand = event?.hand ?? handAt(grace.time)
    const main = event?.members.find(m => m.voice === grace.voice && m.position) || event?.members.find(m => m.position)
    let best = null
    let bestCost = Infinity
    for (const option of fretCandidates(grace.play, tuning, maxFret)) {
      const outside = option.fret === 0 ? 0 : option.fret < hand ? hand - option.fret : Math.max(0, option.fret - (hand + 3))
      const c = outside * 0.6 + (main && option.string !== main.position.string ? 0.8 : 0) + (option.fret === 0 ? 0.1 : 0) + DEFAULT_WEIGHTS.fret * option.fret
      if (c < bestCost) {
        bestCost = c
        best = option
      }
    }
    grace.position = best ? { string: best.string, fret: best.fret } : null
  }
  for (const note of considered) {
    if (note.position && !note.dropped && !note.flag) {
      report.assigned++
      report.maxFretUsed = Math.max(report.maxFretUsed, note.position.fret)
    }
  }
  return { pitched, considered, usedStrings }
}

// Where the TAB has each of these notes of its staff, for the neck (fret-places.js): the measure (its index),
// nth (its number among the <note>s of that measure of its part), `at` (its onset there, in quarter notes), the
// pitch the score plays (midi), whether it is a grace note, and its string and fret. string is null for a note
// without a place: an x (out of range), or with left: true a note the TAB does not have at all (left out of a
// chord, or by melodyOnly).
const notePlaces = (notes, positionOf) => notes.map(note => {
  const position = positionOf(note)
  return {
    measure: note.measureIndex, nth: note.nth, at: note.onset / note.divisions, midi: Math.round(note.midi + note.transpose), grace: Boolean(note.grace),
    string: position?.string ?? null, fret: position?.fret ?? null, left: !position && Boolean(!note.keep || note.dropped) && !note.flag,
  }
})
const fingeredPosition = note => (note.position && note.keep && !note.dropped && !note.flag ? note.position : null)

// ------------------------------------------------------------------------------------------------
// generateBouzoukiTab: a TAB part (or staff) after one staff of the score

// The staff to put in TAB: the one asked for, else the first treble staff with notes (the right hand of a
// grand staff), else the first other staff with notes, else the first treble staff, else staff 1.
function chooseStaff(body, measures, requested) {
  if (requested) return Number(requested)
  const signs = staffClefSigns(body)
  const withNotes = new Set()
  for (const measure of measures) for (const note of measure.notes) if (isPitched(note)) withNotes.add(note.staff)
  const ordered = [...withNotes].sort((a, b) => a - b)
  const treble = [...signs].sort((a, b) => a[0] - b[0]).filter(([, sign]) => sign === 'G').map(([number]) => number)
  return treble.find(number => withNotes.has(number)) ?? ordered.find(number => signs.get(number) !== 'TAB') ?? treble[0] ?? 1
}

function staffMatches(attrs, staff) {
  const number = attrValue(attrs, 'number')
  return number === null || Number(number) === staff
}

const withoutNumber = attrs => attrs.replace(/\s+number\s*=\s*["'][^"']*["']/, '')

function staffDetailsXml(tuning, staffNumber) {
  const lines = [...tuning.courses].reverse() // staff-tuning line 1 is the bottom line, the lowest course
    .map((course, i) => {
      const { step, alter, octave } = spellPitch(course.midi, false)
      return `<staff-tuning line="${i + 1}"><tuning-step>${step}</tuning-step>${alter ? `<tuning-alter>${alter}</tuning-alter>` : ''}<tuning-octave>${octave}</tuning-octave></staff-tuning>`
    })
    .join('')
  return `<staff-details${staffNumber ? ` number="${staffNumber}"` : ''}><staff-lines>${tuning.courses.length}</staff-lines>${lines}</staff-details>`
}

function tabAttributesXml(measure, isFirst, staff, tuning) {
  let divisions = null
  const keys = [], times = [], styles = []
  for (const block of measure.attributes) {
    const div = textOf(block, 'divisions')
    if (div !== null) divisions = div
    for (const m of block.matchAll(/<key\b([^>]*)>([\s\S]*?)<\/key>/g)) if (staffMatches(m[1], staff)) keys.push(`<key${withoutNumber(m[1])}>${m[2]}</key>`)
    for (const m of block.matchAll(/<time\b([^>]*)>([\s\S]*?)<\/time>/g)) if (staffMatches(m[1], staff)) times.push(`<time${withoutNumber(m[1])}>${m[2]}</time>`)
    for (const m of block.matchAll(/<measure-style\b([^>]*)>([\s\S]*?)<\/measure-style>/g)) if (staffMatches(m[1], staff)) styles.push(`<measure-style>${m[2]}</measure-style>`)
  }
  if (isFirst && divisions === null) divisions = String(measure.startDivisions)
  const clef = isFirst ? '<clef><sign>TAB</sign></clef>' : ''
  const details = isFirst ? staffDetailsXml(tuning, null) : ''
  const body = (divisions !== null ? `<divisions>${divisions}</divisions>` : '') + keys.join('') + times.join('') + clef + details + styles.join('')
  return body ? `<attributes>${body}</attributes>` : ''
}

// options: { partId, staff, instrument, maxFret, melodyOnly, octaveShift: 0 | -1 | 'auto' }. Without a
// partId the first part is used; without a staff, chooseStaff picks one. A part with one staff gets the
// TAB as a new part right after it; a part with several staves gets it as the staff under the chosen
// one, and the staves below are renumbered. The other parts are left exactly as they were.
export function generateBouzoukiTab(xml, options = {}) {
  // octaveShift 'auto': as written or an octave lower, whichever loses fewer notes (out of range, or left
  // out of a chord), then whichever has the lower fingering cost per note (the rule that came out best when measured).
  if (options.octaveShift === 'auto') {
    const asWritten = generateBouzoukiTab(xml, { ...options, octaveShift: 0 })
    if (asWritten.report.skipped) return asWritten
    const lower = generateBouzoukiTab(xml, { ...options, octaveShift: -1 })
    const rank = ({ report }) => [report.unplayable.length + report.dropped.length, report.cost / Math.max(1, report.notes)]
    const [u0, c0] = rank(asWritten)
    const [u1, c1] = rank(lower)
    return u1 < u0 || (u1 === u0 && c1 < c0) ? lower : asWritten
  }
  const tuning = resolveTuning(options.instrument)
  const maxFret = Number.isFinite(options.maxFret) ? options.maxFret : DEFAULT_MAX_FRET
  const melodyOnly = Boolean(options.melodyOnly)
  const octaveShift = Math.trunc(Number(options.octaveShift) || 0)
  const report = newReport(tuning, { partId: options.partId || null, maxFret, melodyOnly, octaveShift })

  if (!/<score-partwise\b/.test(xml)) {
    report.skipped = 'not-partwise'
    return { xml, report }
  }
  const info = scorePartInfo(xml)
  const partId = options.partId || info.keys().next().value
  report.partId = partId
  const part = findPart(xml, partId)
  if (!part || !info.has(partId)) {
    report.skipped = 'part-not-found'
    return { xml, report }
  }

  const measures = parsePartBody(part.body)
  const staffCount = partStaffCount(part.body)
  const staff = chooseStaff(part.body, measures, options.staff)
  const placement = staffCount > 1 ? 'staff' : 'part'
  report.placement = placement
  report.staff = staff
  const { pitched } = fingerStaff(measures, staff, tuning, { maxFret, melodyOnly, octaveShift }, report)
  if (!report.sourceNotes) {
    report.skipped = 'no-notes'
    return { xml, report }
  }

  // 5. Write the TAB.
  const existingVoices = [...part.body.matchAll(/<voice>\s*(\d+)\s*<\/voice>/g)].map(m => Number(m[1]))
  const ctx = {
    staff, tuning, melodyOnly, octaveShift, placement,
    preferFlats: /<fifths>\s*-/.test(part.body),
    voiceOffset: placement === 'staff' ? Math.max(4, ...existingVoices) : 0,
    tabStaff: placement === 'staff' ? staff + 1 : null,
  }
  const tabMeasures = measures.map((measure, mi) => buildTabMeasure(measure, mi, ctx))
  let output
  if (placement === 'part') {
    const ids = new Set(info.keys())
    let tabId = `${partId}-TAB${tuning.courses.length}`
    for (let i = 2; ids.has(tabId); i++) tabId = `${partId}-TAB${tuning.courses.length}-${i}`
    report.tabPartId = tabId
    const scorePart =
      `<score-part id="${escapeXml(tabId)}"><part-name>${escapeXml(tuning.partName)}</part-name>` +
      '<part-abbreviation>TAB</part-abbreviation>' +
      `<score-instrument id="${escapeXml(tabId)}-I1"><instrument-name>${escapeXml(tuning.instrumentName)}</instrument-name></score-instrument></score-part>`
    const tabPart = `<part id="${escapeXml(tabId)}">${tabMeasures.map(m => m.xml).join('')}</part>`
    output = insertScorePart(xml, partId, scorePart)
    const located = findPart(output, partId)
    const at = located.index + located.full.length
    output = output.slice(0, at) + tabPart + output.slice(at)
  } else {
    report.tabPartId = partId
    output = insertTabStaff(xml, part, measures, tabMeasures, { staff, staffCount, tuning })
  }
  return { xml: output, report, places: notePlaces(pitched, fingeredPosition) }
}

function insertScorePart(xml, partId, scorePartXml) {
  for (const match of xml.matchAll(SCORE_PART_RE)) {
    if (match[1] !== partId) continue
    const at = match.index + match[0].length
    return xml.slice(0, at) + scorePartXml + xml.slice(at)
  }
  return xml.replace(/<\/part-list>/, scorePartXml + '</part-list>')
}

// <beam> values of a source note by level: Map { 1 => 'begin', 2 => 'continue', ... }.
function parseBeams(beamsXml) {
  const levels = new Map()
  for (const m of String(beamsXml || '').matchAll(/<beam\b([^>]*)>\s*([^<]*?)\s*<\/beam>/g)) {
    levels.set(Number(attrValue(m[1], 'number') || 1), m[2])
  }
  return levels
}

// Rebuilds consistent TAB beams for one voice of one measure from the source beams. entries, in voice order:
//   { beams: Map, long }  a principal note that is written (long: a quarter-or-longer type or duration)
//   { beams: Map, grace } a grace note of the source (never beamed in the TAB, but it can open or close a beam)
//   null                  a break: a rest, a dropped chord written as a rest, a skipped cue or hidden note
// Level 1 is read the way OSMD 1.9.9 reads it for the notation staff above (VoiceGenerator.createBeam):
// "begin" opens a beam, "continue"/"end" only join an open one (otherwise the note keeps its flag), rests
// do not close it, and a beam with a long note is not drawn at all (VexFlowMeasure.finalizeBeams skips it,
// or VexFlow throws "Beams can only be applied to notes shorter than a quarter note" for quarter-note
// triplets and, in TAB, for duplet eighths: see isLongNote). The TAB beam then stops at every break: OSMD
// draws TAB rests as stemless VexFlow GhostNotes, and a GhostNote inside a beam crashes the beam
// (getStemExtents of null); an unterminated beam can swallow notes of a later measure (VexFlow
// NoTickContext). Higher levels are kept only inside a level-1 run and under level n-1.
// Returns one beam XML string per entry.
function normalizeBeams(entries) {
  const result = entries.map(() => new Map())
  const runs = []
  let run = null
  let group = null // the source beam that is open, or null
  const flush = () => {
    if (run && run.members.length >= 2) runs.push(run)
    run = null
  }
  entries.forEach((entry, i) => {
    if (!entry) {
      flush()
      return
    }
    const value = entry.beams.get(1)
    if (entry.grace) {
      if (value === 'begin') {
        flush()
        group = { long: false }
      } else if (value === 'end' && group) {
        flush()
        group = null
      }
      return
    }
    if (value === 'begin') {
      flush()
      group = { long: Boolean(entry.long) }
      run = { members: [i], group }
    } else if ((value === 'continue' || value === 'end' || /hook/.test(value || '')) && group) {
      if (entry.long) group.long = true
      if (!run) run = { members: [], group }
      run.members.push(i)
      if (value === 'end') {
        flush()
        group = null
      }
    } else {
      flush() // no level-1 beam, a hook, or continue/end without an open beam: the note keeps its flag
    }
  })
  flush()
  const mark = (members, level) => members.forEach((i, k) => result[i].set(level, k === 0 ? 'begin' : k === members.length - 1 ? 'end' : 'continue'))
  for (const { members, group: source } of runs) {
    if (source.long) continue
    mark(members, 1)
    for (let level = 2; level <= 8; level++) {
      let sub = []
      const flushSub = () => {
        if (sub.length >= 2) mark(sub, level)
        sub = []
      }
      for (const i of members) {
        const value = entries[i].beams.get(level)
        if (!value || !result[i].has(level - 1)) {
          flushSub()
          continue
        }
        if (/hook/.test(value)) {
          flushSub()
          result[i].set(level, value)
          continue
        }
        if (value === 'begin') {
          flushSub()
          sub.push(i)
        } else if (value === 'continue') sub.push(i)
        else if (value === 'end') {
          sub.push(i)
          flushSub()
        } else flushSub()
      }
      flushSub()
    }
  }
  return result.map(levels => [...levels].sort((a, b) => a[0] - b[0]).map(([n, v]) => `<beam number="${n}">${v}</beam>`).join(''))
}

const LONG_TYPE_RE = /<type(?:\s[^>]*)?>\s*(?:quarter|half|whole|breve|long|maxima)\s*<\/type>/
// OSMD 1.9.9 gives a TAB note the VexFlow duration of its real length (VexFlowConverter.durations in
// CreateTabNote) and rounds a tuplet note up to the next longer plain value: a duplet eighth (3/4 of a
// quarter) becomes a quarter, and a TAB beam that starts on it throws "Beams can only be applied to notes
// shorter than a quarter note". Such tuplet notes count as long, so their group is not beamed.
// (osmd-tab-patch.js corrects the TAB durations in OSMD itself; this rule keeps the TAB safe without it.)
const isLongNote = note => LONG_TYPE_RE.test(note.type) || note.duration / note.divisions >= 1 - EPS ||
  (Boolean(note.timeMod) && note.duration / note.divisions > 0.5 + EPS)

function noteXml(note, { isMain, main, ctx, forceRest = false, graceChord = false, beams = '' }) {
  const proto = main || note
  let out = '<note>'
  if (note.grace) out += note.grace
  if (!isMain || graceChord) out += '<chord/>'
  const sounding = !forceRest && note.pitched && !note.rest
  if (!sounding) {
    out += note.restMeasure && !forceRest ? '<rest measure="yes"/>' : '<rest/>'
  } else if (!note.transpose && !ctx.octaveShift && note.pitchBlock) {
    out += note.pitchBlock
  } else if (note.transpose) {
    out += pitchXml(spellPitch(note.midi + note.transpose + 12 * ctx.octaveShift, ctx.preferFlats))
  } else {
    out += pitchXml({ step: note.step, alter: note.alter, octave: note.octave + ctx.octaveShift })
  }
  if (!note.grace) out += `<duration>${proto.outDuration}</duration>`
  const linked = sounding && note.position && !note.flag && !note.dropped
  const tieStop = linked && note.tiePrev
  const tieStart = linked && note.tieNext
  if (tieStop) out += '<tie type="stop"/>'
  if (tieStart) out += '<tie type="start"/>'
  out += `<voice>${ctx.voiceOut(note.voice)}</voice>`
  out += proto.type + proto.dots + proto.timeMod
  if (sounding && note.flag) out += '<notehead>x</notehead>'
  if (ctx.tabStaff) out += `<staff>${ctx.tabStaff}</staff>`
  if (sounding && isMain && !note.grace) out += beams
  let notations = ''
  if (tieStop) notations += '<tied type="stop"/>'
  if (tieStart) notations += '<tied type="start"/>'
  if (isMain && !note.grace) notations += proto.tuplets
  if (sounding) {
    if (note.flag) notations += `<technical><string>${note.flagString ?? (note.flag === 'below-range' ? ctx.tuning.courses.length : 1)}</string><fret>0</fret></technical>`
    else if (note.position) notations += `<technical><string>${note.position.string}</string><fret>${note.position.fret}</fret></technical>`
  }
  if (notations) out += `<notations>${notations}</notations>`
  return out + '</note>'
}

function buildTabMeasure(measure, mi, ctx) {
  const scale = note => (note.divisions === measure.divisions ? 1 : measure.divisions / note.divisions)
  const voiceOut = voice => (ctx.voiceOffset && Number.isFinite(Number(voice)) ? String(Number(voice) + ctx.voiceOffset) : voice)
  const nctx = { ...ctx, voiceOut }
  const staffTag = ctx.tabStaff ? `<staff>${ctx.tabStaff}</staff>` : ''
  const voices = []
  const byVoice = new Map()
  for (const note of measure.notes) {
    if (note.staff !== ctx.staff) continue
    if (ctx.melodyOnly && note.voice !== measure.melodyVoice) continue
    if (!byVoice.has(note.voice)) {
      byVoice.set(note.voice, [])
      voices.push(note.voice)
    }
    byVoice.get(note.voice).push(note)
  }

  let xml = ''
  let cursor = 0
  let written = 0
  for (const voice of voices) {
    const list = byVoice.get(voice)
    if (!list.some(n => n.pitched && n.keep) && voice !== measure.melodyVoice && voices.length > 1) continue
    const groups = []
    let pending = []
    for (const note of list) {
      note.outDuration = Math.round(note.duration * scale(note))
      const onset = Math.round(note.onset * scale(note))
      if (note.grace) {
        // Every grace note is kept for the beam reading; only the playable ones are written.
        note.writeGrace = Boolean(note.pitched && note.keep)
        pending.push(note)
        continue
      }
      if (note.chord && groups.length && groups.at(-1).onset === onset) groups.at(-1).notes.push(note)
      else {
        groups.push({ onset, graces: pending, notes: [note] })
        pending = []
      }
    }
    if (pending.length) groups.push({ onset: null, graces: pending, notes: [] })
    if (!groups.some(g => g.notes.length || g.graces.some(n => n.writeGrace))) continue

    // Collect the voice first, then write it, so beams can be renumbered around rests and dropped chords.
    const pieces = [] // raw XML strings, or { note, opts, beamIndex }
    const beamEntries = [] // see normalizeBeams: principal notes, grace notes (beam state only) and breaks
    let position = 0
    for (const group of groups) {
      if (group.onset !== null) {
        if (group.onset > position) {
          pieces.push(`<forward><duration>${group.onset - position}</duration><voice>${voiceOut(voice)}</voice>${staffTag}</forward>`)
          beamEntries.push(null)
        } else if (group.onset < position) {
          pieces.push(`<backup><duration>${position - group.onset}</duration></backup>`)
          beamEntries.push(null)
        }
        position = group.onset
      }
      let previousGrace = null
      for (const grace of group.graces) {
        if (!grace.chord) beamEntries.push({ grace: true, beams: parseBeams(grace.beams) })
        if (!grace.writeGrace) continue
        pieces.push({ note: grace, opts: { isMain: true, ctx: nctx, graceChord: Boolean(grace.chord && previousGrace) } })
        previousGrace = grace
      }
      if (!group.notes.length) continue
      const original = group.notes[0]
      if (original.cue || original.hidden || original.unpitched) {
        pieces.push(`<forward><duration>${original.outDuration}</duration><voice>${voiceOut(voice)}</voice>${staffTag}</forward>`)
        beamEntries.push(null)
        position += original.outDuration
        continue
      }
      const kept = original.rest ? null : group.notes.filter(n => n.pitched && n.keep && !n.dropped)
      if (!kept || !kept.length) {
        // a rest of the source, or a chord whose notes were all left out: written as a rest, never beamed
        pieces.push({ note: original, opts: { isMain: true, main: original, ctx: nctx, forceRest: Boolean(kept) } })
        beamEntries.push(null)
      } else {
        kept.forEach((note, i) => {
          const piece = { note, opts: { isMain: i === 0, main: original, ctx: nctx } }
          if (i === 0) {
            piece.beamIndex = beamEntries.length
            beamEntries.push({ beams: parseBeams(original.beams), long: isLongNote(original) })
          }
          pieces.push(piece)
        })
      }
      position += original.outDuration
    }
    const beamXml = normalizeBeams(beamEntries)
    const voiceXml = pieces.map(p => (typeof p === 'string' ? p : noteXml(p.note, { ...p.opts, beams: p.beamIndex === undefined ? '' : beamXml[p.beamIndex] }))).join('')
    if (written && cursor) xml += `<backup><duration>${cursor}</duration></backup>`
    xml += voiceXml
    cursor = position
    written++
  }
  if (!written) {
    const length = measure.length || measure.nominal
    xml = `<note><rest measure="yes"/><duration>${length}</duration><voice>${voiceOut(measure.melodyVoice)}</voice>${staffTag}</note>`
    cursor = length
  }

  if (ctx.placement !== 'part') return { xml, length: cursor }
  const isLeft = b => /location\s*=\s*["']left["']/.test(b)
  const attributes = tabAttributesXml(measure, mi === 0, ctx.staff, ctx.tuning)
  const attrs = `number="${escapeXml(measure.number)}"${measure.implicit ? ' implicit="yes"' : ''}`
  return {
    xml: `<measure ${attrs}>${attributes}${measure.barlines.filter(isLeft).join('')}${xml}${measure.barlines.filter(b => !isLeft(b)).join('')}</measure>`,
    length: cursor,
  }
}

// placement 'staff': the TAB becomes staff (staff + 1) inside the part itself, so it sits directly under
// the treble staff of a grand-staff piano part. Lower staves are renumbered. OSMD clamps <clef number> to
// the next expected staff, so the TAB clef is written in staff order.
function insertTabStaff(xml, part, measures, tabMeasures, { staff, staffCount, tuning }) {
  const tabStaff = staff + 1
  const renumber = text => text
    .replace(/<staff>\s*(\d+)\s*<\/staff>/g, (all, n) => (Number(n) > staff ? `<staff>${Number(n) + 1}</staff>` : all))
    .replace(/<(clef|key|time|staff-details|transpose|measure-style|staff-layout)\b([^>]*?)\bnumber\s*=\s*(["'])(\d+)\3/g,
      (all, tag, before, quote, n) => (Number(n) > staff ? `<${tag}${before}number=${quote}${Number(n) + 1}${quote}` : all))
  const tuningXml = staffDetailsXml(tuning, tabStaff)
  const tabClef = `<clef number="${tabStaff}"><sign>TAB</sign></clef>`
  let measureIndex = 0
  const body = stripComments(part.body).replace(MEASURE_RE, (full, attrs, content = '') => {
    const measure = measures[measureIndex]
    const tab = tabMeasures[measureIndex]
    measureIndex++
    if (!measure || !tab) return full
    let next = renumber(content)
    if (measureIndex === 1) {
      next = next.replace(/<attributes>([\s\S]*?)<\/attributes>/, (all, inner) => {
        let updated = /<staves>/.test(inner)
          ? inner.replace(/<staves>\s*\d+\s*<\/staves>/, `<staves>${staffCount + 1}</staves>`)
          : inner.replace(/^((?:\s*<(?:divisions|key|time)\b[\s\S]*?<\/(?:divisions|key|time)>)*)/, `$1<staves>${staffCount + 1}</staves>`)
        const clefs = [...updated.matchAll(/<clef\b([^>]*)>[\s\S]*?<\/clef>/g)]
        const before = clefs.filter(c => Number(attrValue(c[1], 'number') || 1) <= staff).at(-1)
        const anchor = before || clefs.at(-1)
        if (anchor) {
          const at = before ? anchor.index + anchor[0].length : anchor.index
          updated = updated.slice(0, at) + tabClef + updated.slice(at)
        } else {
          updated = updated.replace(/(<staves>\s*\d+\s*<\/staves>)/, `$1${tabClef}`)
        }
        const lastClef = [...updated.matchAll(/<clef\b[^>]*>[\s\S]*?<\/clef>/g)].at(-1)
        const details = [...updated.matchAll(STAFF_DETAILS_RE)].at(-1)
        const after = details || lastClef
        const at = after.index + after[0].length
        updated = updated.slice(0, at) + tuningXml + updated.slice(at)
        return `<attributes>${updated}</attributes>`
      })
    }
    const back = measure.endPosition
    let insertion = (back ? `<backup><duration>${back}</duration></backup>` : '') + tab.xml
    if (tab.length < back) insertion += `<forward><duration>${back - tab.length}</duration></forward>`
    if (tab.length > back) insertion += `<backup><duration>${tab.length - back}</duration></backup>`
    const barlineAt = next.search(/<barline\b[^>]*location\s*=\s*["']right["']|<barline\b(?![^>]*location)/)
    next = barlineAt >= 0 ? next.slice(0, barlineAt) + insertion + next.slice(barlineAt) : next + insertion
    return `<measure${attrs}>${next}</measure>`
  })
  const newPart = `<part${part.attrs}>${body}</part>`
  return xml.slice(0, part.index) + newPart + xml.slice(part.index + part.full.length)
}

// ------------------------------------------------------------------------------------------------
// A file's own TAB in a transposed score

// The courses of a file's TAB staff, string 1 first: its <staff-tuning> when that names every line,
// else the bouzouki tuning its name and line count point to; null when the tuning cannot be known.
function existingCourses(entry) {
  const bouzouki = BOUZOUKI_TUNINGS[entry.instrument]
  if (entry.tuning && entry.tuning.length === entry.lines) {
    return [...entry.tuning].reverse().map((midi, i) => ({ midi, paired: Boolean(bouzouki?.courses.length === entry.lines && bouzouki.courses[i].paired) }))
  }
  return bouzouki ? bouzouki.courses : null
}

// Puts `piece` into a <note> before the first of the given children, or before </note>.
function insertIntoNote(block, children, piece) {
  const at = block.search(new RegExp(`<(?:${children.join('|')})(?=[\\s/>])`))
  const index = at >= 0 ? at : block.lastIndexOf('</note>')
  return block.slice(0, index) + piece + block.slice(index)
}

// A note of a file's TAB staff with a new string and fret, and an x notehead when it cannot be played;
// mark null takes its string and fret off. Other technical marks (hammer-ons, bends, slides) stay as written.
function retabNote(block, mark) {
  const marks = mark ? `<string>${mark.string}</string><fret>${mark.fret}</fret>` : ''
  let out = block
  let first = true
  if (/<technical(?:\s[^>]*)?>/.test(out)) {
    out = out.replace(/(<technical(?:\s[^>]*)?>)([\s\S]*?)(<\/technical>)/g, (all, open, inner, close) => {
      const kept = inner.replace(/<(string|fret)(?=[\s>])[^>]*>[\s\S]*?<\/\1>/g, '')
      const head = first ? marks : ''
      first = false
      return open + head + kept + close
    })
  } else if (!mark) {
    return out
  } else if (/<notations(?:\s[^>]*)?>/.test(out)) {
    out = out.replace(/<notations(?:\s[^>]*)?>/, open => `${open}<technical>${marks}</technical>`)
  } else {
    out = insertIntoNote(out, ['lyric', 'play', 'listen'], `<notations><technical>${marks}</technical></notations>`)
  }
  if (!mark?.x) return out
  if (/<notehead(?=[\s>])/.test(out)) return out.replace(/(<notehead(?:\s[^>]*)?>)[\s\S]*?(<\/notehead>)/, '$1x$2')
  return insertIntoNote(out, ['notehead-text', 'staff', 'beam', 'notations', 'lyric', 'play', 'listen'], '<notehead>x</notehead>')
}

// Works out the frets of one of the file's TAB staves again, in place: transposeMusicXML has moved its
// pitches, so the frets written in the file belong to the old key. Only <technical> string and fret change
// (plus an x notehead on a note out of range or left out of a chord; comments inside the part are dropped),
// so the file's layout, voices and timing stay exactly as they were. A file written for a longer neck keeps
// its highest fret as the limit. A notation staff with string and fret marks (no TAB clef: OSMD draws its
// notes, with <string> as I, II, ...) keeps its look: only the notes that have marks get new ones, and a
// note that cannot be played loses them instead of getting an x notehead. Returns { xml, report, places }.
function refretStaff(xml, entry, courses, chosenMaxFret) {
  const tabClef = entry.clef === 'TAB'
  const tuning = { id: entry.instrument, courses }
  const part = findPart(xml, entry.partId)
  const measures = parsePartBody(part.body)
  let maxFret = chosenMaxFret
  for (const measure of measures) {
    for (const note of measure.notes) if (note.staff === entry.staff && note.techFret !== null) maxFret = Math.max(maxFret, Number(note.techFret))
  }
  const report = newReport(tuning, { partId: entry.partId, maxFret })
  report.tabPartId = entry.partId
  report.placement = 'existing'
  report.staff = entry.staff
  const { pitched, considered, usedStrings } = fingerStaff(measures, entry.staff, tuning, { maxFret, melodyOnly: false, octaveShift: 0 }, report)
  // docIndex => { string, fret, x }, or null to take the marks off.
  const marks = new Map()
  for (const note of considered) {
    if (!tabClef && note.techString === null && note.techFret === null) continue
    if (note.position && !note.dropped && !note.flag) marks.set(note.docIndex, { ...note.position, x: false })
    else if (!tabClef) marks.set(note.docIndex, null)
    else if (note.flag) marks.set(note.docIndex, { string: note.flagString ?? note.techString ?? 1, fret: 0, x: true })
  }
  // On a TAB staff a note left out of a chord is not playable with the others: an x, on its old string when
  // that is free.
  for (const note of considered) {
    if (!tabClef || !note.dropped || note.flag || note.grace) continue
    const used = usedStrings(note.time)
    const order = [note.techString, ...courses.map((_, i) => i + 1)].filter(Boolean)
    const string = order.find(s => s <= courses.length && !used.has(s)) ?? note.techString ?? 1
    used.add(string)
    marks.set(note.docIndex, { string, fret: 0, x: true })
  }
  let index = 0
  const body = stripComments(part.body).replace(MEASURE_RE, (full, attrs, content) => (content === undefined ? full :
    `<measure${attrs}>${content.replace(CHILD_RE, (block, tag) => {
      if (tag !== 'note') return block
      const at = index++
      return marks.has(at) ? retabNote(block, marks.get(at)) : block
    })}</measure>`))
  return {
    xml: xml.slice(0, part.index) + `<part${part.attrs}>${body}</part>` + xml.slice(part.index + part.full.length),
    report,
    places: notePlaces(pitched, fingeredPosition),
  }
}

// The places of a file's own TAB staff as the file writes them.
function writtenPlaces(xml, entry) {
  const notes = parsePartBody(findPart(xml, entry.partId).body).flatMap((measure, measureIndex) =>
    measure.notes.filter(note => note.staff === entry.staff && isPitched(note)).map(note => ({ ...note, measureIndex, keep: true })))
  return notePlaces(notes, note => (note.techString !== null && note.techFret !== null ? { string: note.techString, fret: Number(note.techFret) } : null))
}

// ------------------------------------------------------------------------------------------------
// tabXmlFor: the MusicXML ScoreView engraves

// The MusicXML part and staff behind a score part id: parseMusicXML names each staff of a split grand
// staff '<part id>/<staff>' (splitMultiStaffParts). staff null: generateBouzoukiTab chooses.
function locateStaff(xml, id) {
  if (!id) return null
  if (findPart(xml, id)) return { partId: id, staff: null }
  const split = String(id).match(/^(.+)\/(\d+)$/)
  return split && findPart(xml, split[1]) ? { partId: split[1], staff: Number(split[2]) } : null
}

// The score part id parseMusicXML gives a staff: '<part id>/<staff>' when it split the part, else the part
// id. partIds, the ids of score.parts (ScoreView passes them), decide when given. Without them the split is
// worked out as parseMusicXML does it: a part split by its <staves> (not by the <staff> numbers of its
// notes) into the staves with notes, where a TAB staff counts for none (import.js plays no TAB staff that
// repeats a notation staff, see companion-tab.js). The file's own TAB part, which plays no part of its
// own, keeps its MusicXML part id.
function scorePartId(xml, partId, staff, partIds = null) {
  if (Array.isArray(partIds) && partIds.length) {
    const split = `${partId}/${staff || 1}`
    if (partIds.includes(split)) return split
    if (partIds.includes(partId)) return partId
  }
  const part = findPart(xml, partId)
  if (!part) return partId
  let staves = 1
  for (const m of part.body.matchAll(/<staves>\s*(\d+)\s*<\/staves>/g)) staves = Math.max(staves, Number(m[1]))
  if (staves < 2) return partId
  const signs = staffClefSigns(part.body)
  const used = new Set()
  for (const measure of parsePartBody(part.body)) {
    for (const note of measure.notes) {
      if (signs.get(note.staff) === 'TAB') continue
      if ((note.midi !== null || note.unpitched) && !note.rest && !note.cue && (note.grace || note.duration > 0)) used.add(note.staff)
    }
  }
  return used.size >= 2 ? `${partId}/${staff || 1}` : partId
}

// The first staff in score order with pitched notes, other than `skip`: no percussion and no TAB staff.
function firstPitchedStaff(xml, skip) {
  const info = scorePartInfo(xml)
  for (const match of xml.matchAll(PART_RE)) {
    const partId = match[2]
    const body = stripComments(match[3] ?? '')
    if (info.get(partId)?.percussion || /<sign>\s*percussion\s*<\/sign>/i.test(body)) continue
    const signs = staffClefSigns(body)
    const counts = new Map()
    for (const measure of parsePartBody(body)) {
      for (const note of measure.notes) if (isPitched(note)) counts.set(note.staff, (counts.get(note.staff) || 0) + 1)
    }
    for (const staff of [...counts.keys()].sort((a, b) => a - b)) {
      if (signs.get(staff) === 'TAB') continue
      if (skip && skip.partId === partId && (skip.staff === null || skip.staff === staff)) continue
      return { partId, staff }
    }
  }
  return null
}

// The MusicXML ScoreView engraves for one score:
//   - options null, the TAB is off: the score as it is, except that in a transposed score the file's own
//     TAB staves get frets for the new key (transposeMusicXML moves pitches, never frets);
//   - the file has its own TAB for the chosen tuning, a staff with a TAB clef: shown as it is while the
//     score is untransposed (usedExisting), with its frets worked out again once it is transposed
//     (regenerated). A notation staff with string and fret marks is not drawn as TAB, so it does not count;
//   - otherwise OpenStand's TAB goes directly under the lead staff, or under the first staff with pitched
//     notes when the lead has none.
// options: { instrument, melodyOnly, octaveShift, maxFret } as normalizeTabOptions gives them, plus partId,
// the lead's score part id (score.leadPartId: 'P2', or 'P1/1' for the treble of a split grand staff), and
// partIds, the ids of score.parts, so sourcePartId names a part the score really has (see scorePartId).
// transposed: the score's pitches were moved (main.js sets score.semitones).
// Returns { xml, report, usedExisting, regenerated, sourcePartId, places }. report is null while the TAB is
// off; report.leadPartId is the part asked for, and sourcePartId the score part the TAB shows: the lead, the
// part used instead of an empty lead, or the file's own TAB part. places: where the TAB has each note
// (notePlaces), or null without a TAB; those of a file's own TAB have tab too, one object for each TAB staff:
// { xmlPartId, partId }, the MusicXML part it is in and the score part id it would have (scorePartId).
export function tabXmlFor(xml, options, { transposed = false } = {}) {
  const text = String(xml ?? '')
  const settings = options ? normalizeTabOptions(options) : null
  const tuning = settings?.instrument ? BOUZOUKI_TUNINGS[settings.instrument] : null
  const result = { xml: text, report: null, usedExisting: false, regenerated: false, sourcePartId: null, places: null }
  if ((!tuning && !transposed) || !/<score-partwise\b/.test(text)) return result
  const leadPartId = options?.partId ?? null
  const partIds = Array.isArray(options?.partIds) ? options.partIds : null
  const existing = detectExistingTab(text).staves
  const own = tuning ? existing.filter(entry => entry.instrument === tuning.id && entry.clef === 'TAB') : []
  const partOf = entry => scorePartId(text, entry.partId, entry.staff, partIds)
  const ofStaff = (entry, places) => { const tab = { xmlPartId: entry.partId, partId: partOf(entry) }; return places.map(place => ({ ...place, tab })) }
  if (own.length && !transposed) {
    const report = newReport(tuning, { partId: own[0].partId, maxFret: settings.maxFret })
    Object.assign(report, { tabPartId: own[0].partId, placement: 'existing', staff: own[0].staff, leadPartId })
    return {
      ...result, report, usedExisting: true, sourcePartId: partOf(own[0]),
      places: own.flatMap(entry => ofStaff(entry, writtenPlaces(text, entry))),
    }
  }

  let out = text
  let regenerated = null
  const places = []
  if (transposed) {
    for (const entry of existing) {
      const courses = existingCourses(entry)
      if (!courses) continue
      const maxFret = settings?.maxFret ?? DEFAULT_MAX_FRET
      const refretted = refretStaff(out, entry, courses, maxFret)
      out = refretted.xml
      if (!own.includes(entry)) continue
      places.push(...ofStaff(entry, refretted.places))
      if (!regenerated) regenerated = refretted.report
      else {
        regenerated.unplayable.push(...refretted.report.unplayable)
        regenerated.dropped.push(...refretted.report.dropped)
        regenerated.notes += refretted.report.notes
        regenerated.assigned += refretted.report.assigned
      }
    }
  }
  if (!tuning) return { ...result, xml: out }
  if (regenerated) {
    regenerated.leadPartId = leadPartId
    return { ...result, xml: out, report: regenerated, regenerated: true, sourcePartId: partOf(own[0]), places }
  }

  const lead = locateStaff(out, leadPartId)
  let source = lead
  let generated = lead && generateBouzoukiTab(out, { ...settings, partId: lead.partId, staff: lead.staff })
  if (!generated || generated.report.skipped) {
    source = firstPitchedStaff(out, lead)
    if (source) generated = generateBouzoukiTab(out, { ...settings, partId: source.partId, staff: source.staff })
  }
  const report = generated?.report ?? newReport(tuning, { maxFret: settings.maxFret, melodyOnly: settings.melodyOnly })
  report.leadPartId = leadPartId
  if (!generated || report.skipped) {
    report.skipped = report.skipped || 'no-notes'
    return { ...result, xml: out, report }
  }
  return { ...result, xml: generated.xml, report, sourcePartId: scorePartId(out, source.partId, report.staff, partIds), places: generated.places }
}

// tabXmlFor's options for a parsed score (parseMusicXML) and a TAB choice; null while the TAB is off.
export const leadTabOptions = (score, tab) => tab && { ...tab, partId: score.leadPartId, partIds: score.parts?.map(part => part.id) }

// ------------------------------------------------------------------------------------------------
// The TAB popover: its remembered choice and its status line

export const DEFAULT_TAB_OPTIONS = Object.freeze({ instrument: null, melodyOnly: false, octaveShift: 0, maxFret: DEFAULT_MAX_FRET })

// A TAB choice made safe, for example one read back from localStorage: instrument 'tetrachordo',
// 'trichordo' or null (off); melodyOnly; octaveShift 0 (as written) or 'auto' (lower where it fits
// better); maxFret 24 or 26. Anything else falls back to the default.
export function normalizeTabOptions(value) {
  const source = value && typeof value === 'object' ? value : {}
  return {
    instrument: typeof source.instrument === 'string' && Object.hasOwn(BOUZOUKI_TUNINGS, source.instrument) ? source.instrument : null,
    melodyOnly: source.melodyOnly === true,
    octaveShift: source.octaveShift === 'auto' ? 'auto' : 0,
    maxFret: source.maxFret === 26 ? 26 : DEFAULT_MAX_FRET,
  }
}

const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`

// The status line of the TAB popover for a tabXmlFor result (with ScoreView's error when OSMD could not
// draw the TAB), for example "3 notes out of range (x) · 2 chord notes left out". partName names the part
// the TAB follows when the lead has no notes.
export function tabStatus(result, partName = '') {
  if (!result) return ''
  if (result.error) return 'TAB could not be drawn for this score'
  const { report } = result
  if (!report) return ''
  if (result.usedExisting) return 'TAB from the file'
  if (report.skipped) return 'No notes to write as TAB'
  const parts = []
  if (result.regenerated) parts.push('TAB regenerated for the new key')
  else if (report.leadPartId && result.sourcePartId && result.sourcePartId !== report.leadPartId) {
    parts.push(partName ? `TAB follows ${partName}` : 'TAB follows another part')
  }
  if (report.octaveShift === -1) parts.push('An octave lower')
  if (report.unplayable.length) parts.push(`${count(report.unplayable.length, 'note')} out of range (x)`)
  if (report.dropped.length) parts.push(`${count(report.dropped.length, 'chord note')} left out`)
  if (!parts.length) parts.push('Every note fits')
  return parts.join(' · ')
}
