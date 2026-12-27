import { unzipSync } from 'fflate'
import { dropCompanionTab } from './companion-tab.js'
import { barlineMarks, mergeMarks, playOrder } from './repeats.js'

const pitchClasses = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const beatUnits = { whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25, '32nd': 0.125 }
const dynamics = { ppp: 0.27, pp: 0.36, p: 0.45, mp: 0.57, mf: 0.72, f: 0.82, ff: 0.92, fff: 1 }
const majorKeys = ['C♭', 'G♭', 'D♭', 'A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯']
const minorKeys = ['A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯', 'G♯', 'D♯', 'A♯']
const maxXmlBytes = 32 * 1024 * 1024
const timingError = () => new Error('This score contains an invalid tempo, duration, or time signature.')
const bounded = (value, min, max) => {
  if (!Number.isFinite(value) || value < min || value > max) throw timingError()
  return value
}
function decodeXml(bytes) {
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0x3c && bytes[1] === 0)) return new TextDecoder('utf-16le').decode(bytes)
  if ((bytes[0] === 0xfe && bytes[1] === 0xff) || (bytes[0] === 0 && bytes[1] === 0x3c)) return new TextDecoder('utf-16be').decode(bytes)
  const declaration = new TextDecoder().decode(bytes.subarray(0, 180))
  const encoding = declaration.match(/<\?xml[^>]*\bencoding\s*=\s*["']([^"']+)["']/i)?.[1]
  return new TextDecoder(encoding || 'utf-8').decode(bytes)
}
const named = (element, tag) => Array.from(element.children).filter(child => child.localName === tag)
const value = (element, selector) => element?.querySelector(selector)?.textContent?.trim() || ''
const number = (element, selector, fallback = 0) => {
  const content = value(element, selector)
  return content && Number.isFinite(Number(content)) ? Number(content) : fallback
}

function xmlDocument(text) {
  const document = new DOMParser().parseFromString(text, 'application/xml')
  if (document.getElementsByTagName('parsererror').length) throw new Error('This file contains incomplete or invalid XML.')
  return document
}

function asPartwise(document) {
  const root = document.documentElement
  if (root.localName === 'score-partwise') return document
  if (root.localName !== 'score-timewise') throw new Error('This file does not contain a MusicXML score.')
  const converted = document.implementation.createDocument(null, 'score-partwise')
  const score = converted.documentElement
  score.setAttribute('version', root.getAttribute('version') || '4.0')
  for (const child of root.children) {
    if (child.localName !== 'measure') score.append(converted.importNode(child, true))
  }
  for (const definition of root.querySelectorAll('part-list > score-part')) {
    const part = converted.createElement('part')
    part.setAttribute('id', definition.getAttribute('id'))
    for (const source of named(root, 'measure')) {
      const measure = converted.createElement('measure')
      for (const attribute of source.attributes) measure.setAttribute(attribute.name, attribute.value)
      const content = named(source, 'part').find(item => item.getAttribute('id') === part.getAttribute('id'))
      if (content) for (const child of content.children) measure.append(converted.importNode(child, true))
      part.append(measure)
    }
    score.append(part)
  }
  return converted
}

// Instrument families a part name can mention. They are checked before the voice-range words, because
// "Alto Saxophone", "Tenor Guitar", "Bass Clarinet" or "Σαξόφωνο" (which contains φων) are instruments.
const instrumentWords = {
  drums: /drum|percussion|\bkit\b|cymbal|τυμπαν|κρουστ/i,
  bouzouki: /bouzouki|bouzouk|baglama|tzoura|μπουζ|μπαγλαμ|τζουρ/i,
  accordion: /accord|harmonium|bandoneon|ακορντ/i,
  wind: /sax|flute|flöte|flauto|piccolo|clarinet|klarinet|clarino|oboe|hautbois|bassoon|fagott|horn|corno|cornet|trump|tromp|tromb|tuba|euphonium|flugel|recorder|ocarina|whistle|harmonica|melodica|kaval|zurna|duduk|gaida|bagpipe|κλαρ|φλάουτ|φλαουτ|φλογέρ|φλογερ|σαξ|τρομπ|ζουρν|γκάιντ|γκαιντ|καβάλ|καβαλ|όμποε|ομποε/i,
  bass: /contrabass|double bass|string bass|upright bass|acoustic bass|bass guitar|electric bass|fretless|slap bass|synth(?:esizer)? bass|κοντραμπάσ|κοντραμπασ/i,
  violin: /violin|viola|cello|fiddle|strings|βιολ/i,
  guitar: /guitar|kithar|kitar|lute|mandolin|banjo|ukulele|laouto|κιθάρ|κιθαρ|λαούτ|λαουτ|μαντολ/i,
  piano: /piano|keyboard|organ|πιάνο|πιανο/i,
}
const namesInstrument = (name) => Object.values(instrumentWords).some((words) => words.test(name))

function namedSound(name) {
  if (!name) return null
  if (instrumentWords.drums.test(name)) return 'drums'
  if (instrumentWords.bouzouki.test(name)) return 'bouzouki'
  if (instrumentWords.accordion.test(name)) return 'accordion'
  // The banks have no wind sound: woodwinds and brass get the accordion's sustained reed.
  if (instrumentWords.wind.test(name)) return 'accordion'
  if (instrumentWords.bass.test(name)) return 'bass'
  if (instrumentWords.violin.test(name)) return 'violin'
  if (instrumentWords.guitar.test(name)) return 'guitar'
  if (instrumentWords.piano.test(name)) return 'piano'
  if (/soprano|alto|mezzo|tenor|baritone|contralto|voice|vocal|choir|singer|φωνη|φωνή|τραγουδ|τραγούδ/i.test(name)) return 'vocal'
  if (/\bbass\b|μπάσ|μπασ/i.test(name)) return 'bass'
  return null
}

const rangeWords = /\b(soprano|alto|mezzo|tenor|baritone|contralto)\b/i
const singerWords = /\b(voice|voices|vocal|vocals|choir|singer|singers)\b|φων|τραγουδ|τραγούδ/i

// The sound a part starts with: from its name, else its instrument name (often a generic "piano" or
// "guitar" in converted files), else its General MIDI program. A name that is only a voice range
// ("Alto 1", "Tenor", "Baritone") also names wind parts (alto saxophone, baritone horn): there an
// instrument name that names another instrument, or a wind or brass program (57-80), decides. A generic
// piano or keyboard instrument name, which converters give every part, does not.
export function stockInstrument(name, program, channel, instrumentName = '') {
  if (channel === 10) return 'drums'
  const fromName = namedSound(name)
  if (fromName === 'vocal' && rangeWords.test(name) && !singerWords.test(name)) {
    const fromInstrument = namedSound(instrumentName)
    if (fromInstrument && fromInstrument !== 'piano' && fromInstrument !== 'vocal') return fromInstrument
    if (program >= 57 && program <= 80) return 'accordion'
  }
  const named = fromName || namedSound(instrumentName)
  if (named) return named
  if (program >= 21 && program <= 24) return 'accordion'
  if (program >= 25 && program <= 32) return 'guitar'
  if ((program >= 33 && program <= 40) || program === 44) return 'bass'
  if (program >= 41 && program <= 52) return 'violin'
  if (program >= 53 && program <= 55) return 'vocal'
  if (program >= 57 && program <= 80) return 'accordion'
  return 'piano'
}

// Keyboard parts often arrive as one MusicXML part with two staves (a grand staff). Split such
// parts into one playable part per staff ("Piano · Treble (Lead)", "Piano · Bass clef") so the
// Lead sound can be routed to the treble staff alone, as in scores with one part per staff.
export function splitMultiStaffParts(parts) {
  const result = []
  for (const part of parts) {
    const staves = part.staves || 1
    const used = new Set()
    for (const bar of part.measures) for (const note of bar.notes) used.add(note.staff || 1)
    if (staves < 2 || used.size < 2 || part.instrument === 'drums') {
      result.push(part)
      continue
    }
    for (let staff = 1; staff <= staves; staff++) {
      if (!used.has(staff)) continue
      const id = `${part.id}/${staff}`
      result.push({
        ...part,
        id,
        sourceId: part.id,
        staff,
        staves: 1,
        clef: part.staffClefs?.[staff] || (staff === 1 ? 'G' : 'F'),
        measures: part.measures.map((bar) => ({
          ...bar,
          notes: bar.notes
            .filter((note) => (note.staff || 1) === staff)
            .map((note) => ({ ...note, partId: id })),
        })),
      })
    }
  }
  return result
}

const partNameKey = (name) => String(name || '').trim().toLowerCase()
const voiceRegex = /\b(soprano|alto|mezzo|tenor|baritone|contralto|voice|vocal|vocals|choir|singer)\b|φων|τραγουδ|τραγούδ/i
const choirRangeRegex = /\b(soprano|alto|mezzo|tenor|baritone|contralto)\b/i
const choirBassRegex = /^(bass|basses|basso|bassi)(\s*\d+)?$/i
const leadNameRegex = /bouzouk|baglama|tzoura|μπουζ|μπαγλαμ|τζουρ|\blead\b|\bsolo\b/i
// A voice name that does not also name an instrument ("Alto", not "Alto Saxophone").
const isVoiceName = (name) => voiceRegex.test(name) && !namesInstrument(name)

// Pitched, non-grace notes of a part read from the file: how many, their average pitch, and the share
// of onsets that sound two or more notes at once. Null when the part carries no note data.
function noteStats(part) {
  if (!Array.isArray(part.measures)) return null
  let count = 0, sum = 0, onsets = 0, chords = 0
  for (const bar of part.measures) {
    const perOnset = new Map()
    for (const note of bar.notes || []) {
      if (note.grace || note.instrument === 'drums' || !Number.isFinite(note.midi)) continue
      count++
      sum += note.midi
      const key = Math.round(note.offset * 1000)
      perOnset.set(key, (perOnset.get(key) || 0) + 1)
    }
    onsets += perOnset.size
    for (const n of perOnset.values()) if (n > 1) chords++
  }
  return { count, average: count ? sum / count : null, chordRatio: onsets ? chords / onsets : 0 }
}

export function classifyScoreParts(rawParts) {
  const multiPart = rawParts.length > 1
  const stats = new Map(rawParts.map((p) => [p.id, noteStats(p)]))
  // A voice name makes a vocal staff. A name that is only a voice range ("Alto 1") does so unless the
  // part is known to be another instrument (an alto saxophone, see stockInstrument): its sound must be
  // the voice, or the generic piano converters assign. A name with a singer word ("Voice") always does.
  const namedVoice = (p) => isVoiceName(p.name) &&
    (p.instrument === 'vocal' || p.instrument === 'piano' || singerWords.test(p.name))
  // In a choir (two or more of soprano/alto/tenor/baritone), a part called just "Bass" is a singer,
  // unless its instrument name names a bass instrument ("Acoustic Bass", "Contrabass"). The MIDI program
  // does not decide: some converters give a sung Bass program 33, as any part called Bass.
  const choirVoices = rawParts.filter((p) => choirRangeRegex.test(p.name) && namedVoice(p)).length
  const isChoirBass = (p) => choirVoices >= 2 && choirBassRegex.test(String(p.name || '').trim()) &&
    !instrumentWords.bass.test(p.instrumentName || '')

  const parts = rawParts.map((p) => {
    const isDrum = p.instrument === 'drums' || p.clef === 'percussion'
    const isVocal = !isDrum && multiPart && (p.instrument === 'vocal' || namedVoice(p) || isChoirBass(p))
    return {
      id: p.id,
      name: p.name,
      displayName: p.name,
      clef: p.clef || 'G',
      instrument: isVocal ? 'vocal' : p.instrument,
      role: isDrum ? 'drums' : isVocal ? 'vocal' : p.clef === 'F' || p.instrument === 'bass' ? 'bass' : 'melody',
    }
  })

  // The Lead (Bouzouki) part is the one that carries the tune and actually has notes: 1) a part named
  // bouzouki/lead/solo, 2) the first non-vocal treble part (the piano's right hand under a vocal staff),
  // unless it is a guitar accompaniment under a sung line, 3) the vocal line itself, 4) any pitched part.
  // A part known to hold only rests is skipped. So is an instrument staff that plays only a few notes
  // beside a sung line (fewer than 16 and under a tenth of the voice's: a closing chord, one fill), which
  // would leave the Lead silent nearly all song long; an intro or interlude of 16 notes or more keeps it.
  const noteCount = (p) => stats.get(p.id)?.count ?? null
  const hasNotes = (p) => (noteCount(p) ?? 1) > 0
  const voice = parts.find((p) => p.role === 'vocal' && hasNotes(p))
  const voiceNotes = voice ? noteCount(voice) : null
  const nearlySilent = (p) => p.role !== 'vocal' && voiceNotes != null && noteCount(p) != null &&
    noteCount(p) < 16 && noteCount(p) < 0.1 * voiceNotes
  const sounding = (p) => hasNotes(p) && !nearlySilent(p)
  const voiceAverage = voice ? stats.get(voice.id)?.average : null
  const accompaniment = (p) => {
    const s = stats.get(p.id)
    return p.instrument === 'guitar' && voiceAverage != null && s?.average != null &&
      (s.chordRatio >= 0.3 || s.average <= voiceAverage - 2)
  }
  const pitched = parts.filter((p) => p.role !== 'drums' && sounding(p))
  const leadPart =
    pitched.find((p) => p.role !== 'vocal' && leadNameRegex.test(p.name)) ||
    pitched.find((p) => p.role === 'melody' && !accompaniment(p)) ||
    voice ||
    pitched[0] ||
    parts.find((p) => p.role !== 'drums') ||
    parts[0]
  if (leadPart) leadPart.isLead = true

  // Mixer labels: parts sharing a name (any letter case) are told apart by clef ("Piano · Treble (Lead)",
  // "Piano · Bass clef"), or by number when the clefs do not separate them ("Soprano 1 (Vocal)").
  // Vocal staves say "(Vocal)" and, in a score with several parts, the Lead says "(Lead)".
  const groups = new Map()
  for (const p of parts) {
    const key = partNameKey(p.name)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(p)
  }
  for (const group of groups.values()) {
    const first = String(group[0].name || '').trim() || group[0].id
    const base = first.charAt(0).toLocaleUpperCase() + first.slice(1)
    const label = (p, index) => {
      const tags = []
      if (p.role === 'vocal' && !/vocal|voice|φων/i.test(p.name)) tags.push('Vocal')
      if (p.isLead && multiPart && !/\blead\b/i.test(p.name)) tags.push('Lead')
      const clef = group.length > 1 && p.role !== 'vocal'
        ? { F: 'Bass clef', C: 'Alto/Tenor', G: p.isLead ? 'Treble' : 'Treble clef' }[p.clef] || ''
        : ''
      return base + (index ? ' ' + index : '') + (clef ? ' · ' + clef : '') + (tags.length ? ` (${tags.join(' · ')})` : '')
    }
    let labels = group.map((p) => label(p))
    if (new Set(labels.map((l) => l.toLowerCase())).size < labels.length) labels = group.map((p, i) => label(p, i + 1))
    group.forEach((p, i) => { p.displayName = labels[i] })
  }
  const seen = new Map()
  for (const p of parts) {
    const key = p.displayName.toLowerCase()
    seen.set(key, (seen.get(key) || 0) + 1)
    if (seen.get(key) > 1) p.displayName += ' ' + seen.get(key)
  }

  return {
    parts,
    leadPartId: leadPart?.id || parts[0]?.id || 'P1',
    vocalPartIds: parts.filter((p) => p.role === 'vocal').map((p) => p.id),
  }
}

// The part sounds a score opens with, from the player's saved choices (instrument keys, '' = muted):
// every vocal staff of a score with several parts gets the vocal-staff sound, and the Lead gets the
// saved Lead sound (null = keep the score's own instrument). A Lead that is itself a vocal staff
// (voice over a bass-clef piano) keeps the vocal-staff sound; a Lead sound picked while that song is
// open is applied to it directly and lasts until the next song (see leadSoundPick).
export function preferredPartSounds(score, vocalSound, leadSound) {
  const sounds = {}
  const vocalIds = score.vocalPartIds || []
  if (score.parts.length > 1) for (const id of vocalIds) sounds[id] = vocalSound
  if (leadSound != null && score.leadPartId && !vocalIds.includes(score.leadPartId)) sounds[score.leadPartId] = leadSound
  return sounds
}

// A Lead-sound pick (the deck's Lead sound, or the Lead row of the part settings): the part it changes
// and whether it becomes the saved Lead sound for later songs. When the Lead is itself the vocal staff,
// the pick is for this song only: saved, it would give every instrument Lead the sound picked for a
// singer, and a Muted pick (to silence the singer) would erase the saved Lead sound.
export function leadSoundPick(score, sound) {
  const partId = score.leadPartId || score.parts[0]?.id
  return { partId, sound, remember: !(score.vocalPartIds || []).includes(partId) }
}

function playGraceNotes(notes) {
  const onsets = new Map()
  for (const note of notes) {
    const key = note.lane + '/' + note.offset
    if (!onsets.has(key)) onsets.set(key, { grace: [], principal: [] })
    onsets.get(key)[note.grace ? 'grace' : 'principal'].push(note)
  }
  for (const { grace, principal } of onsets.values()) {
    if (!grace.length) continue
    const first = grace[0]
    const preceding = notes.filter(note => !note.grace && note.lane === first.lane &&
      Math.abs(note.offset + note.duration - first.offset) < 0.001)
    const fromPrevious = preceding.length && (first.stealPrevious > 0 || !principal.length)
    const donors = fromPrevious ? preceding : principal
    if (!donors.length) continue
    const length = Math.min(...donors.map(note => note.duration))
    const chords = []
    for (const note of grace) {
      if (!note.chord || !chords.length) chords.push([])
      chords.at(-1).push(note)
    }
    const percent = fromPrevious ? first.stealPrevious : first.stealFollowing
    const desired = percent > 0 ? length * percent / 100 : Math.min(0.5, 0.1 * chords.length)
    const reserve = Math.min(length * 0.75, desired)
    const begin = first.offset - (fromPrevious ? reserve : 0)
    for (const donor of donors) {
      if (!fromPrevious) donor.offset += reserve
      donor.duration -= reserve
    }
    chords.forEach((chord, index) => {
      for (const note of chord) {
        note.offset = begin + index * reserve / chords.length
        note.duration = reserve / chords.length
      }
    })
  }
}

function readPart(part, definition) {
  const id = part.getAttribute('id')
  const name = value(definition, 'part-name') || value(definition, 'instrument-name') || id
  const program = number(definition, 'midi-program')
  const instrumentName = value(definition, 'instrument-name')
  const instrument = stockInstrument(name, program, number(definition, 'midi-channel'), instrumentName)
  const drums = new Map(Array.from(definition?.querySelectorAll('midi-instrument') || [], item => [item.getAttribute('id'), number(item, 'midi-unpitched', 39) - 1]))
  const measures = []
  let divisions = 1, beats = '4', unit = 4, transpose = 0, velocity = 0.72, clef = '', staves = 1
  const staffClefs = {}
  const clefInForce = {} // per staff: its notes are marked tab while it has a TAB clef (see companion-tab.js)
  for (const source of named(part, 'measure')) {
    const notes = [], tempos = []
    let offset = 0, maxOffset = 0, lastOnset = 0, noteCount = 0
    for (const item of source.children) {
      if (item.localName === 'attributes') {
        if (!clef && item.querySelector('clef > sign')) clef = value(item, 'clef > sign')
        const staffCount = number(item, 'staves', 1)
        if (Number.isInteger(staffCount) && staffCount > staves) staves = Math.min(staffCount, 8)
        for (const sign of named(item, 'clef')) {
          const staffNumber = Number(sign.getAttribute('number')) || 1
          if (!staffClefs[staffNumber] && value(sign, 'sign')) staffClefs[staffNumber] = value(sign, 'sign')
          clefInForce[staffNumber] = value(sign, 'sign')
        }
        if (item.querySelector('divisions')) divisions = bounded(Number(value(item, 'divisions')), 0.000001, 1e9)
        const time = item.querySelector('time')
        if (time) {
          if (time.querySelector('beats')) {
            beats = value(time, 'beats')
            if (!/^\d{1,3}(?:\s*\+\s*\d{1,3}){0,31}$/.test(beats)) throw timingError()
            const counts = beats.split('+').map(Number)
            if (counts.includes(0) || counts.reduce((a,b) => a+b, 0) > 256) throw timingError()
          }
          if (time.querySelector('beat-type')) {
            unit = bounded(Number(value(time, 'beat-type')), 1, 1024)
            if (!Number.isInteger(unit)) throw timingError()
          }
        }
        const transposition = item.querySelector('transpose')
        if (transposition) transpose = number(transposition, 'chromatic') + 12 * number(transposition, 'octave-change')
      }
      if (item.localName === 'backup' || item.localName === 'forward') {
        const length = bounded(Number(value(item, 'duration')) / divisions, Number.EPSILON, 1024)
        offset = Math.max(0, offset + (item.localName === 'backup' ? -length : length))
        maxOffset = Math.max(offset, maxOffset)
      }
      if (item.localName === 'sound' || item.localName === 'direction') {
        const sound = item.localName === 'sound' ? item : item.querySelector('sound')
        const mark = item.querySelector('metronome')
        const bpm = sound?.hasAttribute('tempo') ? bounded(Number(sound.getAttribute('tempo')), 0.1, 2000) : number(mark, 'per-minute') *
          (beatUnits[value(mark, 'beat-unit')] || 1) * (mark?.querySelector('beat-unit-dot') ? 1.5 : 1)
        if (bpm || (value(mark, 'per-minute') && Number(value(mark, 'per-minute')) === 0)) {
          bounded(bpm, 0.1, 2000)
          const position = Math.max(0, offset + number(item, 'offset') / divisions)
          tempos.push({ offset: bounded(position, 0, 1024), bpm })
        }
        const indication = item.querySelector('dynamics')?.firstElementChild?.localName
        if (dynamics[indication]) velocity = dynamics[indication]
        else if (sound?.hasAttribute('dynamics')) velocity = Math.max(0, Math.min(1, Number(sound.getAttribute('dynamics')) * 0.009))
      }
      if (item.localName !== 'note') continue
      const nth = noteCount++
      const grace = item.querySelector('grace')
      const duration = grace ? 0 : bounded(Number(value(item, 'duration')) / divisions, Number.EPSILON, 1024)
      const chord = Boolean(item.querySelector('chord'))
      const onset = chord ? lastOnset : offset
      if (!chord) { lastOnset = onset; offset += duration }
      maxOffset = Math.max(maxOffset, onset + duration)
      const pitch = item.querySelector('pitch')
      const unpitched = item.querySelector('unpitched')
      if ((!pitch && !unpitched) || (!grace && duration <= 0) || item.querySelector('cue')) continue
      const midi = pitch
        ? 12 * (number(pitch, 'octave', 4) + 1) + pitchClasses[value(pitch, 'step')] + number(pitch, 'alter') + transpose
        : drums.get(item.querySelector('instrument')?.getAttribute('id')) ?? 38
      if (!Number.isFinite(midi)) continue
      const ties = Array.from(item.querySelectorAll('tie, tied'), tie => tie.getAttribute('type'))
      notes.push({
        offset: onset, duration, midi, velocity, partId: id, instrument: unpitched ? 'drums' : instrument,
        staff: Number(value(item, 'staff')) || 1,
        voiceId: [value(item, 'staff'), value(item, 'voice'), midi].join('/'),
        lane: [value(item, 'staff'), value(item, 'voice')].join('/'), grace: Boolean(grace), chord,
        stealPrevious: Number(grace?.getAttribute('steal-time-previous')), stealFollowing: Number(grace?.getAttribute('steal-time-following')),
        tieStart: ties.includes('start'), tieStop: ties.includes('stop'),
        staccato: Boolean(item.querySelector('staccato, staccatissimo')),
        tab: /^tab$/i.test(clefInForce[Number(value(item, 'staff')) || 1] || ''), at: onset, nth,
      })
    }
    playGraceNotes(notes)
    bounded(maxOffset, 0, 1024)
    const nominal = beats.split('+').reduce((sum, n) => sum + parseInt(n, 10), 0) * 4 / unit
    const implicit = source.getAttribute('implicit') === 'yes' || source.getAttribute('number') === '0'
    measures.push({
      label: source.getAttribute('number') || String(measures.length + 1),
      beats: implicit && maxOffset > 0 ? maxOffset : Math.max(maxOffset, nominal || 4),
      nominal: nominal || 4,
      notes, tempos, timeSignature: beats + '/' + unit, repeat: barlineMarks(source),
    })
  }
  return { id, name, clef: clef || 'G', instrument, program, instrumentName, measures, staves, staffClefs }
}

// The tempo changes as they play, in performance beats: printedTempos ({ beat, bpm } in the score's
// own beats, one at beat 0) through performed (score.playOrder). Each measure's changes play where it
// does. Playback starts at the tempo marked before the measure it starts on. A jump back (a repeat)
// goes on at the tempo the measure it lands on last started at (else the one marked before it), and
// a skip past brackets for other passes keeps the tempo playing: a mark in a bracket the music
// skipped is never heard.
export function performanceTempos(printedTempos, measures, performed) {
  const tempoAt = (beat) => printedTempos.reduce((bpm, change) => (change.beat <= beat + 1e-9 ? change.bpm : bpm), printedTempos[0].bpm)
  const tempos = []
  const heard = new Map() // measure → the tempo it last started at
  performed.forEach((entry, i) => {
    const from = measures[entry.measure].startBeat
    const to = from + entry.beats
    if (!i) tempos.push({ beat: entry.startBeat, bpm: tempoAt(from) })
    else if (entry.measure <= performed[i - 1].measure) tempos.push({ beat: entry.startBeat, bpm: heard.get(entry.measure) ?? tempoAt(from) })
    for (const change of printedTempos) {
      const last = entry.measure === measures.length - 1
      if (change.beat >= from - 1e-9 && (change.beat < to - 1e-9 || last)) tempos.push({ beat: entry.startBeat + change.beat - from, bpm: change.bpm })
    }
    // The tempos go in beat order, so the last one at or before its start is the one it starts at.
    let k = tempos.length - 1
    while (k > 0 && tempos[k].beat > entry.startBeat + 1e-9) k--
    heard.set(entry.measure, tempos[k].bpm)
  })
  tempos.sort((a, b) => a.beat - b.beat)
  // One tempo a beat: where playback starts or a jump back lands on a measure that marks its own, that one.
  for (let i = tempos.length - 1; i > 0; i--) if (Math.abs(tempos[i].beat - tempos[i - 1].beat) < 1e-9) tempos.splice(i - 1, 1)
  return tempos
}

export function parseMusicXML(xml, filename = '') {
  const document = asPartwise(xmlDocument(xml))
  const root = document.documentElement
  const definitions = new Map(Array.from(root.querySelectorAll('part-list > score-part'), part => [part.getAttribute('id'), part]))
  // A file's own TAB staff repeats the notes of a notation staff: it is drawn, never played.
  const read = named(root, 'part').map(part => readPart(part, definitions.get(part.getAttribute('id'))))
  const parsed = splitMultiStaffParts(dropCompanionTab(read))
  const measureCount = Math.max(0, ...parsed.map(part => part.measures.length))
  if (!measureCount) throw new Error('This score contains no measures.')
  const { parts, leadPartId, vocalPartIds } = classifyScoreParts(parsed)
  const partMap = new Map(parts.map(p => [p.id, p]))
  const events = [], measures = [], tempoChanges = new Map()
  let startBeat = 0
  for (let index = 0; index < measureCount; index++) {
    const bars = parsed.map(part => part.measures[index]).filter(Boolean)
    const beats = Math.max(...bars.map(bar => bar.beats))
    const nominalBeats = bars[0].nominal || beats
    // A short first bar is a pickup: its notes are the end of a full bar (counted, say, "6, 7, 8" into beat 9).
    const pickup = index === 0 && measureCount > 1 && beats < nominalBeats - 1e-6
    measures.push({ index, label: bars[0].label, startBeat, beats, nominalBeats, pickup, timeSignature: bars[0].timeSignature })
    for (const bar of bars) for (const tempo of bar.tempos) tempoChanges.set(startBeat + tempo.offset, tempo.bpm)
    startBeat += beats
  }
  // The measures as they play, through repeats and endings (repeats.js): measures keep the score's
  // own order and beats (the cursor's), playOrder and everything Sounds plays count performance beats.
  // Every part's barlines count, a TAB part that is drawn but not played included: it may hold the only ones.
  const order = playOrder(mergeMarks(read.map(part => part.measures.map(bar => bar.repeat)), measureCount), measureCount)
  const performed = []
  let performanceBeats = 0, metronomeTicks = 0
  for (const [index, { measure, pass }] of order.entries()) {
    const bar = measures[measure]
    metronomeTicks += Math.ceil(bar.beats * Number(bar.timeSignature.split('/')[1]) / 4)
    if (metronomeTicks > 1_000_000) throw new Error('This score is too long for the practice transport.')
    performed.push({ ...bar, index, measure, pass, startBeat: performanceBeats })
    performanceBeats += bar.beats
  }
  for (const part of parsed) {
    const held = new Map()
    for (const { measure, startBeat: barStart } of performed) {
      const bar = part.measures[measure]
      if (!bar) continue
      for (const note of bar.notes) {
        if (note.duration <= 0) continue
        const beat = barStart + note.offset
        const prior = held.get(note.voiceId)
        const duration = note.duration * (note.staccato && !note.tieStart ? 0.5 : 1)
        if (note.tieStop && prior && Math.abs(prior.beat + prior.duration - beat) < 0.001) {
          prior.duration += duration
          if (!note.tieStart) held.delete(note.voiceId)
        } else {
          const { midi, velocity, partId, instrument } = note
          const resolvedInstrument = note.instrument === 'drums' ? 'drums' : (partMap.get(partId)?.instrument || instrument)
          // measure, nth, at and grace: where the note is written (its first note, of a tie), so the bouzouki
          // neck finds it in the TAB (fret-places.js) through repeats and grace notes, which move beat. nth: its
          // number among the <note>s of the measure in its part.
          const event = { beat, duration, midi, velocity, partId, instrument: resolvedInstrument, measure, nth: note.nth, at: note.at, grace: note.grace }
          events.push(event)
          if (note.tieStart) held.set(note.voiceId, event)
          else held.delete(note.voiceId)
        }
      }
    }
  }
  if (!tempoChanges.has(0)) tempoChanges.set(0, 120)
  const printedTempos = Array.from(tempoChanges, ([beat, bpm]) => ({ beat, bpm })).sort((a, b) => a.beat - b.beat)
  const tempos = performanceTempos(printedTempos, measures, performed)
  const key = root.querySelector('part > measure > attributes > key')
  const fifths = number(key, 'fifths')
  const mode = value(key, 'mode')
  const tonic = mode === 'major' ? majorKeys[fifths + 7] : mode === 'minor' ? minorKeys[fifths + 7] : null
  const signType = fifths > 0 ? 'sharp' : 'flat'
  const signature = fifths ? Math.abs(fifths) + ' ' + signType + (Math.abs(fifths) === 1 ? '' : 's') : 'No sharps or flats'
  const credit = kind => Array.from(root.querySelectorAll('credit')).find(item => value(item, 'credit-type') === kind)
  return {
    title: value(root, 'work > work-title') || value(root, 'movement-title') || value(credit('title'), 'credit-words') || filename.replace(/\.[^.]+$/, '') || 'Untitled score',
    subtitle: value(credit('subtitle'), 'credit-words'),
    composer: value(root, 'creator[type="composer"]') || value(credit('composer'), 'credit-words'),
    tempo: tempos[0].bpm, key: key ? tonic ? tonic + ' ' + mode : signature : '',
    timeSignature: measures[0].timeSignature, parts, leadPartId, vocalPartIds, measures, playOrder: performed,
    events: events.sort((a, b) => a.beat - b.beat), tempos, totalBeats: performanceBeats, notatedBeats: startBeat,
    xml: new XMLSerializer().serializeToString(document),
  }
}

function extractScore(zip) {
  const containerName = 'META-INF/container.xml'
  const unpack = filter => unzipSync(zip, { filter: entry => {
    if (!filter(entry.name)) return false
    if (entry.originalSize > maxXmlBytes) throw new Error('This score exceeds the 32 MB import limit.')
    return true
  } })
  const container = unpack(name => name === containerName)[containerName]
  if (!container) throw new Error('This compressed score is missing its MusicXML container.')
  const manifest = xmlDocument(decodeXml(container))
  const files = Array.from(manifest.querySelectorAll('rootfile'))
  const source = files.find(file => file.getAttribute('media-type') === 'application/vnd.recordare.musicxml+xml') || files[0]
  const path = source?.getAttribute('full-path')
  const file = path && unpack(name => name === path)[path]
  if (!file) throw new Error('The MusicXML score could not be found in this archive.')
  return decodeXml(file)
}

export async function importScore(file) {
  if (file.size > maxXmlBytes) throw new Error('This score exceeds the 32 MB import limit.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const xml = bytes[0] === 0x50 && bytes[1] === 0x4b ? extractScore(bytes) : decodeXml(bytes)
  return parseMusicXML(xml, file.name)
}
