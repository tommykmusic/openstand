// Makes OpenSheetMusicDisplay 1.9.9 time TAB notes the way it times staff notes, so a bouzouki TAB
// (tablature.js) stays under the notes of the staff above it. ScoreView calls it after every import of OSMD,
// next to guardUnbeamableBeams.
//
// Why (read from opensheetmusicdisplay/build/opensheetmusicdisplay.min.js, 1.9.9):
//   - VexFlowConverter.StaveNote takes a note's VexFlow duration from its written <type> and dots
//     (Note.TypeLength, Note.DotsXml), and VexFlowMeasure then gives every tuplet note exactly its real
//     length in ticks.
//   - VexFlowConverter.CreateTabNote works from the real length instead (graphicalNoteLength): a tuplet note
//     is rounded up to the next plain value (a duplet eighth becomes a quarter), tuplet notes lose their
//     dots, and a rounded MusicXML duration (divisions not divisible by 3) gets a value different from the
//     staff note's. VexFlowTabMeasure never sets the real length of tuplet notes.
//   - Without this patch TAB numbers drift 18-30 px off their notes after rounded triplets, by up to a whole
//     measure after duplets, and a TAB beam that starts on a duplet eighth throws "Beams can only be applied
//     to notes shorter than a quarter note".
// Only TAB measures are affected: staff measures keep OSMD's own code path.

export const VEXFLOW_RESOLUTION = 16384 // Vex.Flow.RESOLUTION of the VexFlow bundled with OSMD 1.9.9

const expandedNumerator = fraction =>
  typeof fraction.GetExpandedNumerator === 'function' ? fraction.GetExpandedNumerator() : fraction.Numerator

// module: what `await import('opensheetmusicdisplay')` gives, or its default export (the bundler may put
// the CommonJS exports on either). Returns 'patched', 'already patched' or 'missing exports' (another OSMD
// build: the TAB is then drawn with OSMD's own timing). Safe to call on every draw.
export function patchOsmdTabTuplets(module, { resolution = VEXFLOW_RESOLUTION } = {}) {
  const lib = module && (module.VexFlowConverter ? module : module.default)
  const VexFlowConverter = lib && lib.VexFlowConverter
  const VexFlowTabMeasure = lib && lib.VexFlowTabMeasure
  if (!VexFlowConverter || !VexFlowTabMeasure || typeof VexFlowConverter.CreateTabNote !== 'function') return 'missing exports'
  if (VexFlowConverter.CreateTabNote.openstandTabPatch) return 'already patched'

  const createTabNote = VexFlowConverter.CreateTabNote
  const patchedCreateTabNote = function (gve) {
    const notes = [...gve.notes]
    const first = notes[0]
    const source = first && first.sourceNote
    if (!source || !source.TypeLength || source.TypeLength.RealValue === 0) return createTabNote.call(this, gve)
    // StaveNote's rule: the written type and dots of the first note. CreateTabNote reverses gve.notes in
    // place before it reads notes[0], so every chord note carries the written length while it runs.
    const saved = notes.map(note => [note, note.graphicalNoteLength, note.numberOfDots])
    for (const note of notes) note.graphicalNoteLength = source.TypeLength
    first.numberOfDots = source.DotsXml || 0
    try {
      return createTabNote.call(this, gve)
    } finally {
      for (const [note, length, dots] of saved) {
        note.graphicalNoteLength = length
        note.numberOfDots = dots
      }
    }
  }
  patchedCreateTabNote.openstandTabPatch = true
  VexFlowConverter.CreateTabNote = patchedCreateTabNote

  const finalizeTuplets = VexFlowTabMeasure.prototype.finalizeTuplets
  VexFlowTabMeasure.prototype.finalizeTuplets = function () {
    finalizeTuplets.call(this)
    // VexFlowMeasure's rule for staff notes: a tuplet note takes exactly its real length in ticks.
    for (const entry of this.staffEntries) {
      for (const gve of entry.graphicalVoiceEntries) {
        const first = gve.notes[0]
        if (!first || !first.sourceNote || !first.sourceNote.NoteTuplet || !gve.vfStaveNote) continue
        const rest = first.sourceNote.isRest()
        const length = rest ? first.sourceNote.Length : first.graphicalNoteLength
        let numerator = expandedNumerator(length) * resolution
        const denominator = length.Denominator
        if (rest && gve.vfGhostNotes && gve.vfGhostNotes.length > 1) {
          // A TAB rest is a chain of ghost notes and only the first one was scaled by the tuplet: it takes the rest.
          const others = gve.vfGhostNotes.slice(1).reduce((sum, ghost) => sum + ghost.getTicks().value(), 0)
          numerator -= Math.round(others * denominator)
        }
        const ticks = gve.vfStaveNote.getTicks()
        ticks.numerator = numerator
        ticks.denominator = denominator
        ticks.simplify()
      }
    }
  }
  return 'patched'
}
