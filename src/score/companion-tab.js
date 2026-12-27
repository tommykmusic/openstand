// A file's own TAB never plays. MuseScore, Guitar Pro and similar programs write a TAB staff
// linked to a notation staff, in the same part (a second staff) or as a part of its own, holding the same
// notes again with their strings and frets. Played, that staff doubles the melody, and as a part of its own
// it shows up in the part sounds. The TAB is still drawn: only what plays changes.
//
// parts: the parts readPart (src/score/import.js) reads, before splitMultiStaffParts. Each note carries
// `tab` (it sits on a staff whose clef is TAB), `at` (its written onset in the bar, before grace notes are
// timed) and `midi` (its sounding pitch, the part's transposition included). Returns the parts without the
// notes of every TAB staff that repeats music written on a staff that is not TAB: at least half of its
// notes sound at the same place as a note there, at the same pitch, or with the same pitch class (an
// octave apart) on a staff of its own part. So a part that is only TAB and doubles another part an octave
// apart (a bass doubling the piano's left hand) is music of its own: it keeps playing and keeps its part
// sound. A part left with no notes by that is left out. A TAB staff with music of its own (a guitar part
// written only as TAB) keeps playing, and so does a file that is only TAB: it has nothing else to play.

const isTabSign = (sign) => /^tab$/i.test(String(sign || '').trim())
const pitched = (note) => !note.grace && note.instrument !== 'drums' && Number.isFinite(note.midi)
const onsetOf = (index, note) => `${index}|${Math.round((note.at ?? note.offset) * 1000)}`
const pitchClassOf = (note) => ((Math.round(note.midi) % 12) + 12) % 12

export function dropCompanionTab(parts) {
  const ownPart = parts.map(() => new Set()) // per part: 'bar|onset|pitch class' of its notation notes
  const anyPart = new Set() // 'bar|onset|pitch' of every notation note
  parts.forEach((part, p) => part.measures.forEach((bar, index) => {
    for (const note of bar.notes) {
      if (note.tab || !pitched(note)) continue
      ownPart[p].add(`${onsetOf(index, note)}|${pitchClassOf(note)}`)
      anyPart.add(`${onsetOf(index, note)}|${Math.round(note.midi)}`)
    }
  }))
  if (!anyPart.size) return parts
  const tabStaves = new Map() // 'part index/staff' => { notes, twinned }
  parts.forEach((part, p) => part.measures.forEach((bar, index) => {
    for (const note of bar.notes) {
      if (!note.tab || !pitched(note)) continue
      const key = `${p}/${note.staff || 1}`
      const counts = tabStaves.get(key) || { notes: 0, twinned: 0 }
      counts.notes++
      const twinned = anyPart.has(`${onsetOf(index, note)}|${Math.round(note.midi)}`) ||
        ownPart[p].has(`${onsetOf(index, note)}|${pitchClassOf(note)}`)
      if (twinned) counts.twinned++
      tabStaves.set(key, counts)
    }
  }))
  const companions = new Set([...tabStaves].filter(([, c]) => c.twinned * 2 >= c.notes).map(([key]) => key))
  if (!companions.size) return parts
  return parts.flatMap((part, p) => {
    const silent = (note) => note.tab && companions.has(`${p}/${note.staff || 1}`)
    if (!part.measures.some((bar) => bar.notes.some(silent))) return [part]
    const measures = part.measures.map((bar) => ({ ...bar, notes: bar.notes.filter((note) => !silent(note)) }))
    if (!measures.some((bar) => bar.notes.length)) return []
    // A part whose first staff was the TAB takes the clef of a staff that still plays.
    const clef = isTabSign(part.clef)
      ? Object.values(part.staffClefs || {}).find((sign) => sign && !isTabSign(sign)) || 'G'
      : part.clef
    return [{ ...part, clef, measures }]
  })
}
