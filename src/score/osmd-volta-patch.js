// Makes OpenSheetMusicDisplay 1.9.9 write every pass an ending names above its bracket ("1, 2"), the
// passes Sounds plays it on (repeats.js endingNumbers). ScoreView calls it after every import of OSMD,
// next to patchOsmdTabTuplets, and gives each sheet it loads its labels (labelEndings).
//
// Why (read from opensheetmusicdisplay/build/opensheetmusicdisplay.min.js, 1.9.9):
//   - Its MusicXML reader takes an <ending>'s text, else its number, splits that on the literal
//     string "[,+]" and keeps the first digit in it: <ending number="1, 2">1., 2.</ending> and the
//     Sibelius reader's <ending number="1,2">1.2.</ending> get endingIndices [1].
//   - VexFlowMeasure.addVolta draws endingIndices[0] over the bracket (stave.setVoltaType).
// An ending for one pass keeps OSMD's own drawing.

import { endingNumbers } from './repeats.js'

// The labels of the endings that name more than one pass: measure index → "1, 2", from every part's
// <ending type="start"> (doc: the MusicXML document OSMD loads, partwise).
export function endingLabels(doc) {
  const labels = new Map()
  for (const part of doc?.getElementsByTagName?.('part') || []) {
    let index = 0
    for (const measure of part.children) {
      if (measure.localName !== 'measure') continue
      for (const ending of measure.getElementsByTagName('ending')) {
        if (ending.getAttribute('type') !== 'start' || labels.has(index)) continue
        const numbers = endingNumbers(ending.getAttribute('number'))
        if (numbers.length > 1) labels.set(index, numbers.join(', '))
      }
      index++
    }
  }
  return labels
}

// Puts the labels on a loaded sheet's measures (osmd.Sheet), where the patched addVolta reads them.
export function labelEndings(sheet, labels) {
  const measures = sheet?.SourceMeasures || []
  measures.forEach((measure, index) => {
    if (labels.has(index)) measure.openstandEndingLabel = labels.get(index)
    else delete measure.openstandEndingLabel
  })
}

// module: what `await import('opensheetmusicdisplay')` gives, or its default export. Returns 'patched',
// 'already patched' or 'missing exports' (another OSMD build: brackets keep OSMD's numbers). Safe to
// call on every draw.
export function patchOsmdVoltaLabels(module) {
  const lib = module && (module.VexFlowMeasure ? module : module.default)
  const VexFlowMeasure = lib && lib.VexFlowMeasure
  const addVolta = VexFlowMeasure?.prototype?.addVolta
  if (typeof addVolta !== 'function') return 'missing exports'
  if (addVolta.openstandVoltaPatch) return 'already patched'

  const patchedAddVolta = function (instruction) {
    const label = this.parentSourceMeasure?.openstandEndingLabel
    const stave = this.stave
    if (!label || !stave || typeof stave.setVoltaType !== 'function') return addVolta.call(this, instruction)
    // VexFlow writes the number it is given as it is: the whole label instead of endingIndices[0].
    const own = Object.prototype.hasOwnProperty.call(stave, 'setVoltaType')
    const setVoltaType = stave.setVoltaType
    stave.setVoltaType = function (type, number, y) {
      return setVoltaType.call(this, type, label, y)
    }
    try {
      return addVolta.call(this, instruction)
    } finally {
      if (own) stave.setVoltaType = setVoltaType
      else delete stave.setVoltaType
    }
  }
  patchedAddVolta.openstandVoltaPatch = true
  VexFlowMeasure.prototype.addVolta = patchedAddVolta
  return 'patched'
}
