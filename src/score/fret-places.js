// The bouzouki neck and the TAB agree: where the TAB has each note that plays, so that the neck
// (src/instrument-view.js) lights the same string and fret. With the TAB on for the neck's bouzouki these are
// the places of the TAB on screen; else (the TAB off, or on for the other bouzouki) the ones it would have
// with the same options, so turning it on never moves a note the TAB has a place for. DOM-free.
import { BOUZOUKI_TUNINGS, leadTabOptions, normalizeTabOptions, tabXmlFor } from './tablature.js'

// Two onsets of a measure this close, in quarter notes, are the same: import.js adds up fractions of a
// quarter, tablature.js whole divisions.
const SAME_ONSET = 0.002
const pitchClass = midi => ((Math.round(midi) % 12) + 12) % 12

// sheet: what tabXmlFor returns, with places; shown: this TAB is on screen. Returns { of(event), pitch(event) }
// for the events of the score, or null without a TAB. of(event) is where the TAB has the note:
//   - its places, each { string (1 is the highest course), fret }: one, or more where a file's TAB doubles it;
//   - none, []: the neck then finds one by itself, for the pitch pitch(event) gives. So for a note of another
//     part, one out of range (an x in the TAB), one whose place sounds another note on this neck (a file's TAB
//     for another tuning, or with a capo), and one that sounds though a TAB not on screen, or a file's own,
//     leaves it out;
//   - null: not for the neck, since the TAB on screen leaves the note out (a chord too big for the hand, or not
//     the melody with Melody only).
export function fretPlaces(sheet, score, shown = false) {
  if (!sheet?.places) return null
  // Read out here: the functions returned are kept, and would keep the sheet, a long text, with them.
  const { sourcePartId, usedExisting, regenerated, report } = sheet
  const { courses } = BOUZOUKI_TUNINGS[report.instrument]
  const measures = new Map()
  for (const place of sheet.places) {
    if (!measures.has(place.measure)) measures.set(place.measure, [])
    measures.get(place.measure).push(place)
  }
  const inMeasure = event => measures.get(event.measure) || []
  const partIds = new Set(score.parts?.map(part => part.id))
  // The part the TAB follows. A file's own TAB part that repeats another one plays in no part: it is the lead's.
  const partId = partIds.has(sourcePartId) ? sourcePartId : score.leadPartId
  const shift = 12 * (report.octaveShift || 0) // Lower where it fits better: the whole part an octave down

  // The app's TAB takes over the notes of the part it follows, so each is known by its number in its measure.
  const taken = event => (event.partId === partId ? inMeasure(event).filter(place => place.nth === event.nth) : [])

  // A file's own TAB has notes of its own, which don't play. They are found by when they come and how they
  // sound: a part has the TAB staff beside its notation, at that pitch or an octave from it (as
  // companion-tab.js takes it), and any TAB part of its own at the very pitch. Of several it follows the one
  // beside it, then the one with the most of its notes, so two bouzoukis in unison each keep to their own.
  const meets = (event, { tab, octave }) => inMeasure(event).filter(place =>
    place.tab === tab && Math.abs(place.at - event.at) < SAME_ONSET && place.midi === Math.round(event.midi) + octave)
  const notesIn = (staff, ids) => score.events.filter(event => ids.includes(event.partId) && meets(event, staff).length).length
  const ownTabs = usedExisting || regenerated ? [...new Set(sheet.places.map(place => place.tab))] : []
  const staves = ownTabs.map(tab => {
    // The parts of the score written beside it: several when their MusicXML part was split, one octave for all.
    const beside = partIds.has(tab.partId) ? [tab.partId] : [...partIds].filter(id => id.startsWith(`${tab.xmlPartId}/`))
    const [{ octave }] = (beside.length ? [0, -12, 12] : [0])
      .map(octave => ({ octave, notes: notesIn({ tab, octave }, beside) })).sort((a, b) => b.notes - a.notes)
    return { tab, octave, beside }
  })
  const followed = new Map() // a part → the TAB staves that have notes of it, the one to follow first
  const stavesOf = id => {
    if (!followed.has(id)) {
      followed.set(id, staves.filter(({ beside }) => !beside.length || beside.includes(id))
        .map(staff => ({ ...staff, own: staff.beside.length > 0, notes: notesIn(staff, [id]) }))
        .filter(({ notes }) => notes).sort((a, b) => b.own - a.own || b.notes - a.notes))
    }
    return followed.get(id)
  }
  const repeated = event => {
    for (const staff of stavesOf(event.partId)) {
      const same = meets(event, staff)
      if (!same.length) continue
      const alike = same.filter(place => place.grace === Boolean(event.grace))
      return alike.length ? alike : same
    }
    return []
  }

  const written = usedExisting || regenerated ? repeated : taken
  return {
    of(event) {
      const notes = written(event)
      const cells = notes.filter(({ string, fret }) => courses[string - 1] && pitchClass(courses[string - 1].midi + fret) === pitchClass(event.midi))
      return !cells.length && shown && notes.some(place => place.left) ? null : cells.map(({ string, fret }) => ({ string, fret }))
    },
    // The TAB's part keeps together: a note of it without a place moves by the octave the others moved.
    pitch: event => (event.partId === partId ? event.midi + shift : event.midi),
  }
}

const computed = new WeakMap() // a score, or the drawn TAB, → its places (by options)
function remembered(owner, key, make) {
  if (!computed.has(owner)) computed.set(owner, new Map())
  const known = computed.get(owner)
  if (!known.has(key)) known.set(key, make())
  return known.get(key)
}

// The places for the neck on show: instrument, its view's name; tab, the remembered TAB choice, on or off;
// drawn, the TAB on screen (ScoreView.tabInfo), when it is this score's. null for the views that are no
// bouzouki, and for a score the TAB cannot be worked out for: the neck then places its notes by itself.
export function neckPlaces(score, instrument, tab, drawn = null) {
  if (!score || !Object.hasOwn(BOUZOUKI_TUNINGS, instrument)) return null
  if (drawn?.places && drawn.options?.instrument === instrument) return remembered(drawn, '', () => fretPlaces(drawn, score, true))
  const options = { ...normalizeTabOptions(tab), instrument }
  return remembered(score, JSON.stringify(options), () => {
    try {
      return fretPlaces(tabXmlFor(score.xml, leadTabOptions(score, options), { transposed: Boolean(score.semitones) }), score)
    } catch {
      return null
    }
  })
}
