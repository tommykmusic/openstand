// OpenSheetMusicDisplay 1.9.9 leaves out a beam that spans a note sounding a quarter or longer, but beamed
// quarter-note tuplets get past that check (a 3:2 quarter sounds 1/6, a 7:4 quarter 1/7). VexFlow still
// draws those notes as quarters, and its Beam constructor throws "Beams can only be applied to notes
// shorter than a quarter note" from osmd.load(), so scores with such tuplets could not be opened
// (or printed). The guard extends OSMD's own check: a beam group with a note drawn as a quarter or longer
// is left unbeamed, as OSMD already does for ordinary quarters. The MusicXML is not touched, so playback,
// transposition and every other beam stay exactly as they were.

// Intrinsic ticks of a quarter note in VexFlow (RESOLUTION 16384 / 4), the bound its Beam enforces.
export const QUARTER_TICKS = 4096

const ticksOf = (entry) => entry?.vfStaveNote?.getIntrinsicTicks?.()

// One of OSMD's beam groups, a [beam, voiceEntries] tuple: true when VexFlow can draw the beam.
export function beamable(group) {
  const entries = Array.isArray(group) ? group[1] : null
  return !(entries || []).some((entry) => ticksOf(entry) >= QUARTER_TICKS)
}

// VexFlowMeasure.beams: { [voiceId]: [beam, voiceEntries][] }. Drops the groups VexFlow cannot beam.
export function dropUnbeamableBeams(beams) {
  if (!beams || typeof beams !== 'object') return beams
  for (const voice of Object.keys(beams)) {
    if (Array.isArray(beams[voice])) beams[voice] = beams[voice].filter(beamable)
  }
  return beams
}

// Patches VexFlowMeasure.prototype.finalizeBeams of the loaded OSMD module, once. Every OSMD instance
// shares the prototype: the on-screen score, transpositions, opened files and the print copy.
export function guardUnbeamableBeams(module) {
  const measure = module?.VexFlowMeasure || module?.default?.VexFlowMeasure
  const proto = measure?.prototype
  if (typeof proto?.finalizeBeams !== 'function' || proto.finalizeBeams.openstandGuard) return false
  const finalizeBeams = proto.finalizeBeams
  const guarded = function finalizeBeamsGuarded(...args) {
    dropUnbeamableBeams(this.beams)
    return finalizeBeams.apply(this, args)
  }
  guarded.openstandGuard = true
  proto.finalizeBeams = guarded
  return true
}
