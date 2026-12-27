const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B']
const STEP_SEMITONES = [0, 2, 4, 5, 7, 9, 11]
const SHARP_SPELLING = [
  [0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [3, 0],
  [3, 1], [4, 0], [4, 1], [5, 0], [5, 1], [6, 0],
]
const FLAT_SPELLING = [
  [0, 0], [1, -1], [1, 0], [2, -1], [2, 0], [3, 0],
  [4, -1], [4, 0], [5, -1], [5, 0], [6, -1], [6, 0],
]
const MAJOR_TONICS = ['C♭', 'G♭', 'D♭', 'A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯']
const MINOR_TONICS = ['A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯', 'G♯', 'D♯', 'A♯']

export function fifthsAfterShift(fifths, semitones, mode = '') {
  const pcShift = ((semitones % 12) + 12) % 12
  const rawDf = (7 * pcShift) % 12
  let next = fifths + rawDf
  while (next > 6) next -= 12
  while (next < -6) next += 12
  if (next === 6 && mode === 'minor') next = -6
  if (next === -6 && mode === 'major') next = 6
  return next
}

export function keyNameForFifths(fifths, mode = '') {
  if (mode === 'major') return (MAJOR_TONICS[fifths + 7] || 'C') + ' major'
  if (mode === 'minor') return (MINOR_TONICS[fifths + 7] || 'A') + ' minor'
  if (!fifths) return 'No sharps or flats'
  const count = Math.abs(fifths)
  return count + ' ' + (fifths > 0 ? 'sharp' : 'flat') + (count === 1 ? '' : 's')
}

export function transposePitchValues(step, alter, octave, semitones, df, targetFifths = 0) {
  const stepIndex = STEPS.indexOf(step)
  if (stepIndex < 0) return { step, alter, octave }
  const hasOctave = octave !== null && octave !== undefined && Number.isFinite(octave)
  const baseOctave = hasOctave ? octave : 4
  const origMidi = 12 * (baseOctave + 1) + STEP_SEMITONES[stepIndex] + (alter || 0)
  const targetMidi = origMidi + semitones
  const stepDelta = (((4 * df) % 7) + 7) % 7
  let newStepIndex = (stepIndex + stepDelta) % 7
  let naturalBase = STEP_SEMITONES[newStepIndex]
  let newOctave = Math.round((targetMidi - naturalBase) / 12) - 1
  let newAlter = targetMidi - (12 * (newOctave + 1) + naturalBase)

  // Avoid double-sharps and double-flats so transposed scores stay easy to sight-read.
  if (Math.abs(newAlter) >= 2) {
    const pc = ((targetMidi % 12) + 12) % 12
    const table = targetFifths < 0 ? FLAT_SPELLING : SHARP_SPELLING
    ;[newStepIndex, newAlter] = table[pc]
    naturalBase = STEP_SEMITONES[newStepIndex]
    newOctave = Math.round((targetMidi - naturalBase - newAlter) / 12) - 1
  }

  return {
    step: STEPS[newStepIndex],
    alter: newAlter,
    octave: hasOctave ? newOctave : null,
  }
}

function replacePitchBlock(block, stepTag, alterTag, octaveTag, semitones, df, targetFifths) {
  const stepMatch = block.match(new RegExp(`<${stepTag}>\\s*([A-G])\\s*</${stepTag}>`))
  if (!stepMatch) return block
  const alterMatch = block.match(new RegExp(`<${alterTag}>\\s*(-?\\d+(?:\\.\\d+)?)\\s*</${alterTag}>`))
  const octMatch = octaveTag ? block.match(new RegExp(`<${octaveTag}>\\s*(-?\\d+)\\s*</${octaveTag}>`)) : null
  const alter = alterMatch ? Number(alterMatch[1]) : 0
  const octave = octMatch ? Number(octMatch[1]) : null
  if (!Number.isInteger(alter)) return block

  const next = transposePitchValues(stepMatch[1], alter, octave, semitones, df, targetFifths)
  let updated = block.replace(
    new RegExp(`<${stepTag}>\\s*[A-G]\\s*</${stepTag}>`),
    `<${stepTag}>${next.step}</${stepTag}>`,
  )
  if (next.alter) {
    if (alterMatch) {
      updated = updated.replace(
        new RegExp(`<${alterTag}>\\s*-?\\d+(?:\\.\\d+)?\\s*</${alterTag}>`),
        `<${alterTag}>${next.alter}</${alterTag}>`,
      )
    } else {
      updated = updated.replace(
        new RegExp(`(</${stepTag}>)`),
        `$1<${alterTag}>${next.alter}</${alterTag}>`,
      )
    }
  } else if (alterMatch) {
    updated = updated.replace(new RegExp(`\\s*<${alterTag}>\\s*-?\\d+(?:\\.\\d+)?\\s*</${alterTag}>`), '')
  }
  if (octaveTag && octMatch && next.octave !== null) {
    updated = updated.replace(
      new RegExp(`<${octaveTag}>\\s*-?\\d+\\s*</${octaveTag}>`),
      `<${octaveTag}>${next.octave}</${octaveTag}>`,
    )
  }
  return updated
}

export function transposeMusicXML(xml, semitones) {
  const shift = Math.trunc(Number(semitones) || 0)
  if (!shift) return xml

  // Identify percussion / drum parts from <part-list> so we never transpose unpitched kits.
  const drumParts = new Set()
  for (const match of xml.matchAll(/<score-part\b[^>]*\bid=["']([^"']+)["'][^>]*>([\s\S]*?)<\/score-part>/g)) {
    const [, id, body] = match
    if (/<midi-channel>\s*10\s*<\/midi-channel>/.test(body) || /drum|percussion|kit|τυμπαν|κρουστ/i.test(body)) {
      drumParts.add(id)
    }
  }

  return xml.replace(/<part\b([^>]*\bid=["']([^"']+)["'][^>]*)>([\s\S]*?)<\/part>/g, (full, attrs, partId, body) => {
    if (drumParts.has(partId) || /<sign>\s*percussion\s*<\/sign>/i.test(body)) return full

    let currentFifths = 0
    let currentMode = ''
    let targetFifths = fifthsAfterShift(0, shift, '')
    let df = targetFifths

    const transposedBody = body
      .replace(/<accidental(?:\s[^>]*)?>[\s\S]*?<\/accidental>/g, '')
      .replace(
        /<key(?:\s[^>]*)?>[\s\S]*?<\/key>|<pitch>[\s\S]*?<\/pitch>|<root>[\s\S]*?<\/root>|<bass>[\s\S]*?<\/bass>/g,
      token => {
        if (token.startsWith('<key')) {
          const fMatch = token.match(/<fifths>\s*(-?\d+)\s*<\/fifths>/)
          const mMatch = token.match(/<mode>\s*([a-zA-Z]+)\s*<\/mode>/)
          currentFifths = fMatch ? Number(fMatch[1]) : 0
          currentMode = mMatch ? mMatch[1].toLowerCase() : ''
          targetFifths = fifthsAfterShift(currentFifths, shift, currentMode)
          df = targetFifths - currentFifths
          if (fMatch) {
            return token.replace(/<fifths>\s*-?\d+\s*<\/fifths>/, `<fifths>${targetFifths}</fifths>`)
          }
          return token
        }
        if (token.startsWith('<pitch>')) {
          return replacePitchBlock(token, 'step', 'alter', 'octave', shift, df, targetFifths)
        }
        if (token.startsWith('<root>')) {
          return replacePitchBlock(token, 'root-step', 'root-alter', null, shift, df, targetFifths)
        }
        if (token.startsWith('<bass>')) {
          return replacePitchBlock(token, 'bass-step', 'bass-alter', null, shift, df, targetFifths)
        }
        return token
      },
    )
    return `<part${attrs}>${transposedBody}</part>`
  })
}

export function scoreBaseKey(xml) {
  const keyMatch = xml.match(/<part\b[\s\S]*?<key(?:\s[^>]*)?>([\s\S]*?)<\/key>/)
  if (!keyMatch) return null
  const fMatch = keyMatch[1].match(/<fifths>\s*(-?\d+)\s*<\/fifths>/)
  const mMatch = keyMatch[1].match(/<mode>\s*([a-zA-Z]+)\s*<\/mode>/)
  if (!fMatch) return null
  return {
    fifths: Number(fMatch[1]),
    mode: mMatch ? mMatch[1].toLowerCase() : '',
  }
}
