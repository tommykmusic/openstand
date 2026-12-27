import { TunerInput } from './tuner-input.js'
import { attachStrobe } from './strobe.js'

const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']

// Concert A in tenths of a hertz, from far below Baroque pitch to far above modern orchestras.
export const TUNER_A4_RANGE = [340, 540]
export const TUNER_OCTAVE_RANGE = [1, 6]
// Semitones the instrument sounds above the notes the tuner names: +2 with a capo at the second fret
// (or for an instrument in D), −2 for one in B♭. Strings and names follow it; Concert A does not.
export const TUNER_TRANSPOSE_RANGE = [-12, 12]
// Cents the device's clock is off, as measured against a trusted reference tone (true = measured).
export const TUNER_CALIBRATION_RANGE = [-5, 5]
// Cents a string may be tuned away from its note, each preset string on its own.
export const TUNER_OFFSET_RANGE = [-50, 50]
// The meter keeps the note it names until the note heard is this many cents from it, so a note a
// quarter tone off does not flick between two names. Wider than half a semitone on purpose.
export const NOTE_HOLD_CENTS = 65
// The notes the tuner names, as sounding MIDI notes: E♭0 (19.4 Hz at A4 = 440) to E♭8 (4978 Hz).
export const TUNER_NOTE_RANGE = [15, 111]
export const TUNER_MODES = ['needle', 'strobe']
// What the strobe's number says: cents off, the frequency heard, or the note as a MIDI number with
// its fraction (A4 = 69.00).
export const TUNER_READOUTS = ['cents', 'hz', 'midi']

// Preset labels stay short so the menu fits a phone-width dialog without being cut off.
// `octaveOf` marks the octave string of a paired course: it is tuned on its own, and its peg sits
// under the course's main string. `alsoOctaveOf` notes a string that doubles as another course's
// octave string (same pitch), so no extra peg is needed.
export const TUNING_PRESETS = {
  chromatic: {
    label: 'Chromatic',
    sound: 'piano',
    strings: [],
  },
  tetrachordo: {
    label: 'Bouzouki 4-ch · CFAD',
    sound: 'bouzouki',
    strings: [
      { label: 'C3', greek: 'Ντο', midi: 48 },
      { label: 'F3', greek: 'Φα', midi: 53 },
      { label: 'A3', greek: 'Λα', midi: 57 },
      { label: 'D4', greek: 'Ρε', midi: 62 },
      { label: 'C4', greek: 'Ντο', midi: 60, octaveOf: 'C3' },
      { label: 'F4', greek: 'Φα', midi: 65, octaveOf: 'F3' },
    ],
  },
  trichordo: {
    label: 'Bouzouki 3-ch · DAD',
    sound: 'bouzouki',
    strings: [
      { label: 'D3', greek: 'Ρε', midi: 50 },
      { label: 'A3', greek: 'Λα', midi: 57 },
      { label: 'D4', greek: 'Ρε', midi: 62, alsoOctaveOf: 'D3' },
    ],
  },
  baglamas: {
    label: 'Baglamas · DAD',
    sound: 'bouzouki',
    strings: [
      { label: 'D4', greek: 'Ρε', midi: 62 },
      { label: 'A4', greek: 'Λα', midi: 69 },
      { label: 'D5', greek: 'Ρε', midi: 74, alsoOctaveOf: 'D4' },
    ],
  },
  guitar: {
    label: 'Guitar · EADGBE',
    sound: 'guitar',
    strings: [
      { label: 'E2', greek: 'Μι', midi: 40 },
      { label: 'A2', greek: 'Λα', midi: 45 },
      { label: 'D3', greek: 'Ρε', midi: 50 },
      { label: 'G3', greek: 'Σολ', midi: 55 },
      { label: 'B3', greek: 'Σι', midi: 59 },
      { label: 'E4', greek: 'Μι', midi: 64 },
    ],
  },
  violin: {
    label: 'Violin · GDAE',
    sound: 'violin',
    strings: [
      { label: 'G3', greek: 'Σολ', midi: 55 },
      { label: 'D4', greek: 'Ρε', midi: 62 },
      { label: 'A4', greek: 'Λα', midi: 69 },
      { label: 'E5', greek: 'Μι', midi: 76 },
    ],
  },
  bass: {
    label: 'Bass · EADG',
    sound: 'bass',
    strings: [
      { label: 'E1', greek: 'Μι', midi: 28 },
      { label: 'A1', greek: 'Λα', midi: 33 },
      { label: 'D2', greek: 'Ρε', midi: 38 },
      { label: 'G2', greek: 'Σολ', midi: 43 },
    ],
  },
}

export function midiToFrequency(midi, a4 = 440) {
  return a4 * 2 ** ((midi - 69) / 12)
}

export function noteLabel(midi) {
  const m = Math.round(midi)
  return NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1)
}

// Validates stored tuner settings; anything unknown or out of range falls back to the default.
export function tunerSettings({ preset, a4, octave } = {}) {
  const hz = Number(a4)
  const oct = Number(octave)
  return {
    preset: typeof preset === 'string' && Object.hasOwn(TUNING_PRESETS, preset) ? preset : 'tetrachordo',
    a4: Number.isFinite(hz) && hz >= TUNER_A4_RANGE[0] && hz <= TUNER_A4_RANGE[1] ? Math.round(hz * 10) / 10 : 440,
    octave: Number.isInteger(oct) && oct >= TUNER_OCTAVE_RANGE[0] && oct <= TUNER_OCTAVE_RANGE[1] ? oct : 4,
  }
}

const inRange = (value, [low, high]) => Number.isFinite(value) && value >= low && value <= high
const storedNumber = (value) => (value === null || value === undefined || value === '' ? NaN : Number(value))

// Validates the stored display and tuning options the same way (values as localStorage gives them):
// - mode: the Needle or the Strobe display;
// - transpose: semitones, TUNER_TRANSPOSE_RANGE;
// - temperament and root (0 = C … 11 = B): `isTemperament` says which ids exist;
// - calibration: cents, TUNER_CALIBRATION_RANGE, in hundredths;
// - boost: the input boost on or off;
// - readout: what the strobe's number says, TUNER_READOUTS, and wholeCents: cents without tenths.
export function tunerOptions(
  { mode, transpose, temperament, root, calibration, boost, readout, wholeCents } = {},
  { isTemperament = () => false } = {},
) {
  const shift = storedNumber(transpose)
  const tonic = storedNumber(root)
  const cal = storedNumber(calibration)
  return {
    mode: TUNER_MODES.includes(mode) ? mode : 'needle',
    transpose: Number.isInteger(shift) && inRange(shift, TUNER_TRANSPOSE_RANGE) ? shift : 0,
    temperament: typeof temperament === 'string' && isTemperament(temperament) ? temperament : 'equal',
    root: Number.isInteger(tonic) && inRange(tonic, [0, 11]) ? tonic : 0,
    calibration: inRange(cal, TUNER_CALIBRATION_RANGE) ? Math.round(cal * 100) / 100 || 0 : 0,
    boost: boost === true || boost === 'true',
    readout: TUNER_READOUTS.includes(readout) ? readout : 'cents',
    wholeCents: wholeCents === true || wholeCents === 'true',
  }
}

// Each preset's own string offsets, from their stored JSON: { [preset]: { [string label]: cents } },
// in tenths of a cent within TUNER_OFFSET_RANGE. Unknown presets and strings, zeros and anything
// malformed are dropped.
export function stringOffsets(text) {
  let stored
  try {
    stored = JSON.parse(text)
  } catch {
    return {}
  }
  const offsets = {}
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return offsets
  for (const [key, strings] of Object.entries(stored)) {
    const preset = Object.hasOwn(TUNING_PRESETS, key) ? TUNING_PRESETS[key] : null
    if (!preset?.strings.length || !strings || typeof strings !== 'object') continue
    for (const { label } of preset.strings) {
      if (typeof strings[label] !== 'number') continue // what the app stores; true, [5] or "5" is not
      const cents = Math.round(strings[label] * 10) / 10
      if (!inRange(cents, TUNER_OFFSET_RANGE) || cents === 0) continue
      ;(offsets[key] ||= {})[label] = cents
    }
  }
  return offsets
}

// The twelve notes of one octave, used as reference-tone pegs in Chromatic mode.
export function chromaticNotes(octave = 4) {
  return NOTE_NAMES.map((name, pc) => ({ label: name + octave, midi: 12 * (octave + 1) + pc }))
}

// Peg layout for a preset. Presets with octave strings get one column per course, with each
// octave string in a second row under its main string. Up to four strings share one row; six
// (guitar) make two rows of three. `lockable`: tapping a string's peg also makes it the meter's
// target. Chromatic note pegs only play their pitch; the meter keeps naming the nearest note.
export function tunerPegs(presetKey, octave = 4) {
  const preset = TUNING_PRESETS[presetKey] || TUNING_PRESETS.chromatic
  if (!preset.strings.length) return { kind: 'chromatic', columns: 6, lockable: false, pegs: chromaticNotes(octave) }
  const main = preset.strings.filter((s) => !s.octaveOf)
  if (main.length === preset.strings.length) {
    const count = preset.strings.length
    return { kind: 'strings', columns: count > 4 ? 3 : count, lockable: true, pegs: preset.strings.map((s) => ({ ...s })) }
  }
  const pegs = preset.strings.map((s) => {
    const column = s.octaveOf ? main.findIndex((m) => m.label === s.octaveOf) + 1 : main.indexOf(s) + 1
    return { ...s, column: Math.max(1, column), row: s.octaveOf ? 2 : 1 }
  })
  return { kind: 'courses', columns: main.length, lockable: true, pegs }
}

// The status line under the meter for a reading from analyzeFrequency, and a hint for when the
// meter may be judging the wrong string:
// - locked (Manual) and more than a semitone away: the line still says which way to turn the peg
//   (that is what the lock is for) and reminds the player that the meter is locked, and how to
//   unlock it: a string's peg does that, but Chromatic's pegs only play their note, so a note kept
//   there (it has no string) is let go by switching to Auto;
// - unlocked, matched to a string and a quarter tone or more away from it: a string far out of
//   tune can read as its neighbour (a D4 150 cents flat reads as a sharp C4 octave string), so
//   it suggests tapping the string being tuned. Chromatic readings never match a string.
export function tunerStatus(reading, { locked = false } = {}) {
  if (!reading) return { status: '', hint: '' }
  const off = Math.abs(reading.rawCents)
  const status = reading.inTune ? 'In tune ✓' : reading.rawCents < 0 ? 'Flat (tune up ↑)' : 'Sharp (tune down ↓)'
  let hint = ''
  if (locked) {
    const unlock = reading.targetString ? `tap ${reading.label}` : 'switch to Auto'
    if (off > 100) hint = `Locked to ${reading.label} · ${unlock} to unlock`
  } else if (reading.targetString && off >= 50) {
    hint = 'Not this string? Tap the one you’re tuning.'
  }
  return { status, hint }
}

// The pitch (Hz) a note is tuned to: what its reference tone plays and what the meter aims at. `midi`
// is in the instrument's names (see analyzeFrequency); `cents` adds a string's own offset.
export function targetFrequency(midi, a4 = 440, { offsets = null, transpose = 0, cents = 0 } = {}) {
  const sounding = midi + transpose
  const tempered = offsets ? offsets[((sounding % 12) + 12) % 12] || 0 : 0
  return a4 * 2 ** ((sounding - 69 + (tempered + cents) / 100) / 12)
}

// The note a frequency is tuned against and how far off it is. Options:
// - offsets: twelve cents by pitch class (C … B) from equal temperament (temperamentOffsets()); each
//   note's pitch moves by its own, by the pitch class that sounds.
// - transpose: semitones the instrument sounds above its names (TUNER_TRANSPOSE_RANGE). The preset's
//   strings, `lockedMidi`, `prefer` and the reading's midi, label and heard are all in those names;
//   hz and targetHz are what sounds.
// - stringOffsets: { [string label]: cents } added to the preset's strings.
// - prefer: the note the meter names now, kept while the note heard is within NOTE_HOLD_CENTS of it.
// `cents` drives the ±50 needle, `rawCents` is the whole-cent distance for the text and centsExact
// the distance itself.
export function analyzeFrequency(hz, a4 = 440, presetKey = 'chromatic', lockedMidi = null, options = {}) {
  if (!Number.isFinite(hz) || hz <= 0) return null
  const { offsets = null, transpose = 0, stringOffsets = null, prefer = null } = options || {}
  const shift = Number.isInteger(transpose) ? transpose : 0
  const preset = TUNING_PRESETS[presetKey] || TUNING_PRESETS.chromatic
  const sounding = 69 + 12 * Math.log2(hz / a4)
  // Beyond E♭0 to E♭8 (and half a semitone) there is no note to name.
  if (sounding < TUNER_NOTE_RANGE[0] - 0.5 || sounding > TUNER_NOTE_RANGE[1] + 0.5) return null
  const heard = sounding - shift // in the instrument's names, fractional
  const ownCents = (s) => (s && stringOffsets && Number.isFinite(stringOffsets[s.label]) ? stringOffsets[s.label] : 0)
  // Where a note's target sits, in semitones of the instrument's names.
  const aim = (midi, s = null) => {
    const sounding = midi + shift
    const tempered = offsets ? offsets[((sounding % 12) + 12) % 12] || 0 : 0
    return midi + (tempered + ownCents(s)) / 100
  }
  const holds = (midi, s = null) => Math.abs(aim(midi, s) - heard) * 100 <= NOTE_HOLD_CENTS
  const held = prefer !== null && Number.isInteger(prefer) ? prefer : null
  // The note nearest to what is heard (a temperament can move a neighbour nearer), or the one named
  // now while it holds.
  const nearestNote = () => {
    if (held !== null && holds(held)) return held
    const round = Math.round(heard)
    let best = round
    for (const midi of [round - 1, round + 1]) if (Math.abs(aim(midi) - heard) < Math.abs(aim(best) - heard)) best = midi
    return best
  }

  let targetMidi
  let targetString = null
  if (lockedMidi !== null && Number.isFinite(lockedMidi)) {
    targetMidi = Math.round(lockedMidi)
    targetString = preset.strings.find((s) => s.midi === targetMidi) || null
  } else if (preset.strings.length) {
    const kept = held !== null ? preset.strings.find((s) => s.midi === held) : null
    if (kept && holds(kept.midi, kept)) targetString = kept
    // A note named off the strings (none was within reach) is held like any other, so its name does
    // not flick to a string as the note heard crosses the ±3.5 semitone edge and back.
    else if (held !== null && !kept && holds(held)) targetString = null
    else {
      targetString = preset.strings.reduce((best, s) =>
        Math.abs(aim(s.midi, s) - heard) < Math.abs(aim(best.midi, best) - heard) ? s : best,
      )
      // Snap to the closest string within ±3.5 semitones; otherwise name the chromatic note.
      if (Math.abs(aim(targetString.midi, targetString) - heard) > 3.5) targetString = null
    }
    targetMidi = targetString ? targetString.midi : nearestNote()
  } else {
    targetMidi = nearestNote()
  }

  const target = aim(targetMidi, targetString)
  const centsExact = (heard - target) * 100
  const rawCents = Math.round(centsExact) || 0
  const cents = Math.max(-50, Math.min(50, rawCents))
  const pc = ((targetMidi % 12) + 12) % 12
  const octave = Math.floor(targetMidi / 12) - 1
  return {
    hz,
    midi: targetMidi,
    note: NOTE_NAMES[pc],
    octave,
    label: NOTE_NAMES[pc] + octave,
    cents,
    rawCents,
    centsExact,
    targetHz: a4 * 2 ** ((target + shift - 69) / 12),
    heard: noteLabel(heard),
    inTune: Math.abs(cents) <= 4,
    targetString,
  }
}

// The strobe turns at the note named and listens at its first four partials, little further than this
// (cents) to either side of each.
const STROBE_REACH_CENTS = 120
const STROBE_PARTIALS = 4

// Whether the strobe can measure what is heard `cents` from the note named: that note, a harmonic played
// on its string, or the octave string of its course. Of another string's note it catches at most a
// partial that falls near one of its own.
function strobeReaches(cents) {
  const ratio = 2 ** (Math.abs(cents) / 1200)
  const nearest = Math.round(ratio)
  return nearest <= STROBE_PARTIALS && Math.abs(1200 * Math.log2(ratio / nearest)) <= STROBE_REACH_CENTS
}

// The reading for a strobe's report (cents from `reading`'s target, tenths and better): the same
// note, with centsExact, rawCents, cents, inTune and hz from the strobe. What the strobe cannot measure
// keeps the detector's numbers.
export function refineReading(reading, strobeCents) {
  if (!reading || !Number.isFinite(strobeCents) || !strobeReaches(reading.centsExact)) return reading
  const rawCents = Math.round(strobeCents) || 0
  const cents = Math.max(-50, Math.min(50, rawCents))
  return {
    ...reading,
    hz: reading.targetHz * 2 ** (strobeCents / 1200),
    centsExact: strobeCents,
    rawCents,
    cents,
    inTune: Math.abs(cents) <= 4,
  }
}

// ── Pitch detection ──────────────────────────────────────────────────────────
// Work buffers are reused between calls: the tuner analyses ~30 frames a second. `signal` holds the
// frame being analysed, averaged down and without its DC offset, grown to the longest frame seen.
let signal = new Float64Array(0)
// The FFT's tables and buffers, one set for each transform size: the tuner's looks take two (8192
// and 16384 points at 44.1 or 48 kHz), and a single set for both would be rebuilt twice in every
// analysis that takes the low look.
const workspaces = new Map()

function workspace(n, maxLag) {
  let size = 2
  while (size < n + maxLag + 1) size <<= 1 // zero padding keeps the circular correlation exact up to maxLag
  let w = workspaces.get(size)
  if (!w) {
    let bits = 0
    while (1 << bits < size) bits++
    const rev = new Uint32Array(size)
    for (let i = 0; i < size; i++) {
      let r = 0
      for (let b = 0, v = i; b < bits; b++, v >>>= 1) r = (r << 1) | (v & 1)
      rev[i] = r
    }
    const cos = new Float64Array(size >> 1)
    const sin = new Float64Array(size >> 1)
    for (let i = 0; i < size >> 1; i++) {
      cos[i] = Math.cos((2 * Math.PI * i) / size)
      sin[i] = Math.sin((2 * Math.PI * i) / size)
    }
    // How far a delay of half a sample turns each bin, up to size / 2 (see nsdfInto).
    const halfCos = new Float64Array((size >> 1) + 1)
    const halfSin = new Float64Array((size >> 1) + 1)
    for (let k = 0; k <= size >> 1; k++) {
      halfCos[k] = Math.cos((Math.PI * k) / size)
      halfSin[k] = Math.sin((Math.PI * k) / size)
    }
    const re = new Float64Array(size)
    const im = new Float64Array(size)
    w = { size, rev, cos, sin, halfCos, halfSin, re, im, nsdf: null, peakLag: null, peakVal: null }
    workspaces.set(size, w)
  }
  if (!w.nsdf || w.nsdf.length < 2 * maxLag + 1) {
    w.nsdf = new Float64Array(2 * maxLag + 1)
    w.peakLag = new Int32Array(maxLag + 2)
    w.peakVal = new Float64Array(maxLag + 2)
  }
  return w
}

// In-place iterative radix-2 FFT (forward transform).
function fft(re, im, w) {
  const { size, rev, cos, sin } = w
  for (let i = 0; i < size; i++) {
    const j = rev[i]
    if (j > i) {
      let t = re[i]
      re[i] = re[j]
      re[j] = t
      t = im[i]
      im[i] = im[j]
      im[j] = t
    }
  }
  for (let len = 2; len <= size; len <<= 1) {
    const half = len >> 1
    const step = size / len
    for (let start = 0; start < size; start += len) {
      for (let k = 0, t = 0; k < half; k++, t += step) {
        const wr = cos[t]
        const wi = -sin[t]
        const a = start + k
        const b = a + half
        const xr = re[b] * wr - im[b] * wi
        const xi = re[b] * wi + im[b] * wr
        re[b] = re[a] - xr
        im[b] = im[a] - xi
        re[a] += xr
        im[a] += xi
      }
    }
  }
}

// McLeod's normalised square difference at every half lag: nsdf[j] = 2·r(j/2) / m(j/2) for
// j = 0..2·maxLag. r comes from the autocorrelation via FFT (O(N log N)); m from running energy sums.
// Whole lags alone are too coarse for the short periods of high notes (7 to 22 samples above 2100 Hz):
// a peak that falls between two of them reads well under its height.
function nsdfInto(x, n, maxLag, w) {
  const { size, re, im, halfCos, halfSin, nsdf } = w
  re.fill(0)
  im.fill(0)
  let energy = 0
  for (let i = 0; i < n; i++) {
    re[i] = x[i]
    energy += x[i] * x[i]
  }
  fft(re, im, w)
  // The power spectrum P is real and even, so a forward FFT yields size × the autocorrelation. P with
  // each bin turned by half a sample (P·e^(iπk/size), mirrored for the bins above size / 2) yields
  // size × the autocorrelation half a lag earlier, also real. So P + i × (P turned) yields both from
  // one transform: the whole lags as its real part, the half lags as its imaginary part.
  const half = size >> 1
  for (let k = 0; k < size; k++) {
    const p = re[k] * re[k] + im[k] * im[k]
    if (k < half) {
      re[k] = p * (1 - halfSin[k])
      im[k] = p * halfCos[k]
    } else if (k > half) {
      re[k] = p * (1 + halfSin[size - k])
      im[k] = p * halfCos[size - k]
    } else {
      re[k] = p
      im[k] = 0
    }
  }
  fft(re, im, w)
  let m = 2 * energy
  nsdf[0] = m > 1e-12 ? (2 * re[0]) / size / m : 0
  for (let tau = 1; tau <= maxLag; tau++) {
    const before = m
    m -= x[n - tau] * x[n - tau] + x[tau - 1] * x[tau - 1]
    const between = (before + m) / 2 // m half a lag earlier: it changes little from one lag to the next
    nsdf[2 * tau - 1] = between > 1e-12 ? (2 * im[tau]) / size / between : 0
    nsdf[2 * tau] = m > 1e-12 ? (2 * re[tau]) / size / m : 0
  }
  return nsdf
}

// NSDF of a frame after removing its mean, at whole lags (exported for tests).
export function normalizedSquareDifference(buffer, maxLag) {
  const n = buffer.length
  if (signal.length < n) signal = new Float64Array(n)
  let mean = 0
  for (let i = 0; i < n; i++) mean += buffer[i]
  mean /= n
  for (let i = 0; i < n; i++) signal[i] = buffer[i] - mean
  const nsdf = nsdfInto(signal, n, maxLag, workspace(n, maxLag))
  return Float64Array.from({ length: maxLag + 1 }, (_, tau) => nsdf[2 * tau])
}

// The analyser frame for a device sample rate: at least ~85 ms whatever the rate (4096 samples
// at 44.1/48 kHz, 8192 at 88.2/96 kHz, 16384 at 176.4/192 kHz), so the detector always sees two
// periods of a bass E1 (41.2 Hz). A fixed 4096 frame is only 21 ms at 192 kHz.
export function tunerFrameSize(sampleRate) {
  if (!(sampleRate > 0)) return 4096
  return Math.min(32768, Math.max(32, 2 ** Math.ceil(Math.log2((4096 * sampleRate) / 48000))))
}

// High-rate frames are averaged down to ~44.1/48 kHz before analysis: pitch needs nothing above a
// few kHz, and a 96 or 192 kHz frame then costs what a 48 kHz one does.
function decimationFactor(sampleRate) {
  return Math.max(1, Math.round(sampleRate / 48000))
}

// A look at a frame: the frame averaged down to the analysis rate, its DC offset removed, and its
// NSDF up to the period of minHz, kept in the workspace of its transform size until the next look of
// that size. Null for an empty, too short or silent frame; silence is found before any workspace is
// needed.
function lookAt(buffer, sampleRate, minHz) {
  const length = buffer?.length || 0
  if (!length || !sampleRate) return null
  const factor = decimationFactor(sampleRate)
  const n = Math.floor(length / factor)
  const rate = sampleRate / factor
  const maxLag = Math.min(Math.floor(n / 2), Math.ceil(rate / minHz))
  if (maxLag < 3) return null // too short: every look's shortest period (2 lags or more) must be under maxLag

  // Remove any DC offset: it would keep the lag-0 lobe positive and hide the period.
  if (signal.length < n) signal = new Float64Array(n)
  const x = signal
  let mean = 0
  for (let i = 0, j = 0; i < n; i++) {
    let s = buffer[j++]
    for (let k = 1; k < factor; k++) s += buffer[j++]
    s /= factor
    x[i] = s
    mean += s
  }
  mean /= n
  let sumSq = 0
  for (let i = 0; i < n; i++) {
    const v = x[i] - mean
    x[i] = v
    sumSq += v * v
  }
  if (Math.sqrt(sumSq / n) < 0.008) return null // silence: skip the analysis

  const w = workspace(n, maxLag)
  nsdfInto(x, n, maxLag, w)
  return { n, rate, w }
}

// The top of the parabola through nsdf[j] and its two neighbours.
function parabolaTop(nsdf, j) {
  const y1 = nsdf[j - 1]
  const y2 = nsdf[j]
  const y3 = nsdf[j + 1]
  const denom = y1 + y3 - 2 * y2
  return Math.abs(denom) > 1e-9 ? y2 - ((y1 - y3) * (y1 - y3)) / (8 * denom) : y2
}

// The pitch a look shows between minHz and maxHz, or null (McLeod Pitch Method). The look's NSDF must
// reach the period of minHz.
function pitchIn(look, minHz, maxHz) {
  if (!look) return null
  const { n, rate, w } = look
  const minLag = Math.max(2, Math.floor(rate / maxHz))
  const maxLag = Math.min(Math.floor(n / 2), Math.ceil(rate / minHz))
  if (minLag >= maxLag) return null
  const { nsdf, peakLag, peakVal } = w
  // From here on lags are counted in half lags, as the NSDF is.
  const first = 2 * minLag
  const last = 2 * maxLag

  // Skip the lobe around lag 0 (it starts at 1 and ends at the first negative crossing). Starting
  // the scan at minLag instead would count its tail as a period, which turned every note below
  // ~118 Hz into ~1333 Hz.
  let tau = 1
  while (tau <= last && nsdf[tau] > 0) tau++

  // Key maxima: the highest point of each positive lobe after that, each valued at the top of the
  // parabola through it, as McLeod's method does: a lobe's highest point can sit well under its top.
  let count = 0
  let positive = false
  let bestLag = -1
  let bestVal = -Infinity
  for (; tau <= last; tau++) {
    const val = nsdf[tau]
    if (val > 0) {
      positive = true
      if (val > bestVal) {
        bestVal = val
        bestLag = tau
      }
    } else if (positive) {
      peakLag[count] = bestLag
      peakVal[count++] = parabolaTop(nsdf, bestLag)
      positive = false
      bestLag = -1
      bestVal = -Infinity
    }
  }
  // A lobe still rising at maxLag is cut off, so its top is unknown.
  if (positive && bestLag > 0 && bestLag < last) {
    peakLag[count] = bestLag
    peakVal[count++] = parabolaTop(nsdf, bestLag)
  }

  // The maxHz ceiling applies to the candidate periods, not to where the scan starts.
  let globalMax = -Infinity
  for (let i = 0; i < count; i++) if (peakLag[i] >= first && peakVal[i] > globalMax) globalMax = peakVal[i]
  if (!(globalMax >= 0.45)) return null
  let lag = -1
  for (let i = 0; i < count; i++) {
    if (peakLag[i] >= first && peakVal[i] >= globalMax * 0.85) {
      lag = peakLag[i]
      break
    }
  }

  // Parabolic interpolation around the chosen lag
  let refinedLag = lag
  if (lag > 1 && lag < last) {
    const y1 = nsdf[lag - 1]
    const y2 = nsdf[lag]
    const y3 = nsdf[lag + 1]
    const denom = y1 + y3 - 2 * y2
    if (Math.abs(denom) > 1e-9) {
      refinedLag = lag + (y1 - y3) / (2 * denom)
    }
  }
  return (2 * rate) / refinedLag
}

// McLeod Pitch Method (Normalized Square Difference Function) with parabolic interpolation.
// Reports 36–2100 Hz by default: every reference note up to B6 (1975.5 Hz) reads in its own octave.
export function detectPitchHz(buffer, sampleRate, { minHz = 36, maxHz = 2100 } = {}) {
  return pitchIn(lookAt(buffer, sampleRate, minHz), minHz, maxHz)
}

// What the detector looks for: E♭0 to E♭8 (TUNER_NOTE_RANGE) wherever Concert A is set, 340 to 540 Hz.
export const TUNER_RANGE_HZ = [15, 6200]
const HIGH_LOOK_HZ = 1000 // the usual range reads a note above 2100 Hz as half or less of it
const LOW_LOOK_HZ = 90 // and one under 36 Hz as two or more times it

// `a` is n × `b` (n = 2, 3 or 4) within 30 cents.
function multipleOf(a, b) {
  for (let n = 2; n <= 4; n++) if (Math.abs(1200 * Math.log2(a / (n * b))) < 30) return true
  return false
}

// The tuner's reading over its whole range. The usual 36–2100 Hz look (detectPitchHz) comes first;
// what it cannot see it reads as a multiple or a fraction of the note, so two more looks check:
// - a reading of 1000 Hz or more (or none): a look up to 6200 Hz, taken when it finds a note above
//   2100 Hz that the usual reading is a half, a third or a quarter of. Its periods are the shortest
//   of those the usual look measured, so it reads them from the same NSDF;
// - a reading under 90 Hz (or none): a look at `low`, a frame twice as long (a Float32Array, or a
//   function that fills and returns one), down to 15 Hz, taken when it finds a note under 36 Hz
//   whose double, triple or quadruple is the usual reading.
export function detectTunerPitch(buffer, sampleRate, { low = null } = {}) {
  const usual = lookAt(buffer, sampleRate, 36)
  const hz = pitchIn(usual, 36, 2100)
  if (hz === null || hz >= HIGH_LOOK_HZ) {
    const high = pitchIn(usual, HIGH_LOOK_HZ, TUNER_RANGE_HZ[1])
    if (high > 2100 && (hz === null || multipleOf(high, hz))) return high
  }
  if (low && (hz === null || hz < LOW_LOOK_HZ)) {
    const frame = typeof low === 'function' ? low() : low
    const deep = frame ? detectPitchHz(frame, sampleRate, { minHz: TUNER_RANGE_HZ[0], maxHz: 80 }) : null
    if (deep && deep < 36 && (hz === null || multipleOf(hz, deep))) return deep
  }
  return hz
}

// ── Microphone tuner ─────────────────────────────────────────────────────────
// Analysis rate: ~30 readings a second is smooth for the needle and a fraction of the old
// every-frame cost (60–165 Hz displays).
export const TUNER_ANALYSIS_INTERVAL_MS = 1000 / 30
// A live microphone is never exactly silent: nothing but zeros this long after it opened means the
// system silences it (Android 12 and later, with Microphone access switched off for all apps, or
// during a call; a muted input on Windows).
export const SILENT_MICROPHONE_MS = 3000

// A peak this close to full scale is clipping (the level meter's last light).
export const CLIP_LEVEL = 0.98
// After the last peak that clipped, the meter goes on showing it this long: a single frame of clipping
// is gone in a thirtieth of a second, too soon to be seen.
export const CLIP_HOLD_MS = 1000

// The microphone tuner. onReading(hz, { level, clipped }) about 30 times a second: hz is null while no
// note is heard; level is the frame's peak (0–1, above 1 when the boost overdrives it); clipped says a
// peak clipped in the last CLIP_HOLD_MS. With onStrobe, the strobe runs beside it (src/audio/strobe.js):
// onStrobe(report) about 60 times a second, aimed by setStrobeTarget(); onStrobeState('on' |
// 'unavailable') says whether it could start; a processor that stops later makes it 'unavailable' too,
// said once. The readings go on either way.
export class ChromaticTuner {
  constructor(onReading, { onEnded, onSilent, onSound, onStrobe, onStrobeState, boost = false, notches = null, calibration = 0 } = {}) {
    this.onReading = onReading
    this.onEnded = onEnded // the microphone went away (unplugged, permission revoked)
    this.onSilent = onSilent // the microphone gave nothing but digital silence since it opened
    // Sound came after the silence was reported: the system let the microphone through (Android's own
    // Unblock, a call that ended, an input unmuted). The microphone stays open after the report for this.
    this.onSound = onSound
    this.onStrobe = onStrobe
    this.onStrobeState = onStrobeState
    this.checkSilence = false // until a sample other than zero arrives, or the silence is reported
    this.silentSince = null // the first all-zero analysis, while checking
    this.silent = false // the silence was reported, and nothing but zeros has come since
    this.clippedAt = -Infinity // when a peak last clipped, in this opening
    this.active = false
    this.stream = null
    this.context = null
    this.analyser = null
    this.buffer = null
    this.lowAnalyser = null // a frame twice as long, for notes under the usual range
    this.lowBuffer = null
    this.input = null // TunerInput: the boost and the noise filter, where the context can make them
    this.boost = Boolean(boost)
    this.notches = notches
    this.strobe = null // the strobe's link, once its worklet runs
    this.strobeState = 'off' // 'loading', 'on' or 'unavailable' while listening
    this.strobeTarget = { hz: 0, listening: false } // in true Hz
    this.setCalibration(calibration)
    this.raf = 0
    this.smoothedHz = 0
    this.starting = null // the in-flight start() promise, shared by re-entrant callers
    this.session = 0 // bumped by stop(); a start() from an older session must not go live
    this.analyses = 0
  }

  // Cents the device's clock is off (TUNER_CALIBRATION_RANGE): readings and the strobe's target are
  // corrected by it from now on.
  setCalibration(cents) {
    const c = Number.isFinite(cents) ? Math.max(TUNER_CALIBRATION_RANGE[0], Math.min(TUNER_CALIBRATION_RANGE[1], cents)) : 0
    this.calibration = 2 ** (c / 1200) // true Hz = measured Hz × calibration
    this.smoothedHz = 0
    this.setStrobeTarget(this.strobeTarget.hz, this.strobeTarget.listening, { force: true })
  }

  setBoost(on) {
    this.boost = Boolean(on)
    this.input?.setBoost(this.boost)
  }

  // [{ hz, q }] from the noise filter's learning (src/audio/tuner-input.js), or null for none.
  setNotches(notches) {
    this.notches = notches
    this.input?.setNotches(notches)
  }

  // Listens to the room for the noise filter; resolves its learning, or null if the tuner stops
  // first or has no input chain. See TunerInput.learnNoise.
  async learnNoise(options = {}) {
    const input = this.input
    const session = this.session
    if (!this.active || !input) return null
    const result = await input.learnNoise({ ...options, isCancelled: () => session !== this.session || options.isCancelled?.() })
    return session === this.session ? result : null
  }

  // The pitch the strobe turns against (true Hz; 0 for none) and whether a note is being played.
  setStrobeTarget(hz, listening, { force = false } = {}) {
    const target = Number.isFinite(hz) && hz > 0 ? hz : 0
    const on = Boolean(listening) && target > 0
    if (!force && target === this.strobeTarget.hz && on === this.strobeTarget.listening) return
    this.strobeTarget = { hz: target, listening: on }
    this.strobe?.setTarget(target / this.calibration, on)
  }

  // Whether a strobe report measures against the target set now (one for the last target may still be
  // on its way).
  strobeCurrent(report) {
    const hz = this.strobeTarget.hz
    return Boolean(report) && hz > 0 && report.target > 0 && Math.abs(report.target * this.calibration - hz) <= 1e-9 * hz
  }

  // Started as the microphone opens, and not waited for: the readings never wait on the strobe. It
  // cannot run where AudioWorklet is missing, its module does not load or its node cannot be made
  // ('unavailable'), and a processor that throws later (processorerror) has let go of its nodes: then it
  // is 'unavailable', said once, and no report of it is passed on. Only this opening's strobe counts: a
  // later error from one of an earlier opening, or after stop(), changes nothing.
  async attachStrobe(session, context, source) {
    this.strobeState = 'loading'
    let link = null
    let failed = false
    const onReport = (report) => {
      if (!failed && session === this.session && this.active) this.onStrobe(report)
    }
    const onError = () => {
      failed = true
      if (!link || session !== this.session || this.strobe !== link) return // not handed over yet: below
      this.strobe = null
      this.strobeState = 'unavailable'
      this.onStrobeState?.(this.strobeState)
    }
    try {
      link = await attachStrobe(context, source, onReport, { onError })
    } catch {
      link = null
    }
    if (session !== this.session) {
      link?.detach()
      return
    }
    if (failed) link = null // it stopped before it was handed over
    this.strobe = link
    this.strobeState = link ? 'on' : 'unavailable'
    if (link) link.setTarget(this.strobeTarget.hz / this.calibration, this.strobeTarget.listening)
    this.onStrobeState?.(this.strobeState)
  }

  // Resolves true once listening, false if stop() ran before the microphone opened.
  start() {
    if (this.active) return Promise.resolve(true)
    if (this.starting) return this.starting
    const session = ++this.session
    const run = this.open(session)
    this.starting = run
    const clear = () => {
      if (this.starting === run) this.starting = null
    }
    run.then(clear, clear)
    return run
  }

  async open(session) {
    if (!globalThis.navigator?.mediaDevices?.getUserMedia) {
      throw new Error('Microphone access is not supported here. Tune by ear with the reference tones below.')
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    })
    if (session !== this.session) {
      // stop() ran (dialog closed, app hidden, Stop pressed) while the request was pending.
      for (const track of stream.getTracks()) track.stop()
      return false
    }
    // Own the stream before the next await so stop() can release it.
    this.stream = stream
    try {
      const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext
      const context = (this.context = new AudioCtx())
      if (context.state !== 'running') await context.resume()
      if (session !== this.session) return false // stop() already released the stream and context
      const analyser = context.createAnalyser()
      analyser.fftSize = tunerFrameSize(context.sampleRate)
      const source = context.createMediaStreamSource(stream)
      // The boost and the noise filter sit between the microphone and everything that listens, where
      // the context can make them.
      const input = typeof context.createGain === 'function' ? new TunerInput(context, source, { boost: this.boost, notches: this.notches }) : null
      const head = input ? input.output : source
      head.connect(analyser)
      const lowAnalyser = context.createAnalyser()
      lowAnalyser.fftSize = Math.min(32768, 2 * analyser.fftSize)
      head.connect(lowAnalyser)
      for (const track of stream.getTracks()) {
        track.addEventListener?.('ended', () => {
          if (session !== this.session) return
          this.stop()
          this.onEnded?.()
        })
      }
      this.analyser = analyser
      this.buffer = new Float32Array(analyser.fftSize)
      this.lowAnalyser = lowAnalyser
      this.lowBuffer = new Float32Array(lowAnalyser.fftSize)
      this.input = input
      this.active = true
      this.smoothedHz = 0
      this.checkSilence = true
      this.silentSince = null
      this.silent = false
      this.clippedAt = -Infinity
      if (this.onStrobe) void this.attachStrobe(session, context, head)
      let last = -Infinity
      const loop = (now) => {
        if (!this.active || session !== this.session) return
        this.raf = requestAnimationFrame(loop)
        // rAF pauses with the page and paints in step; the gate keeps analysis near 30 Hz.
        if (now - last < TUNER_ANALYSIS_INTERVAL_MS - 4) return
        last = now
        this.analyse(context.sampleRate, now)
      }
      this.raf = requestAnimationFrame(loop)
      return true
    } catch (err) {
      if (session === this.session) this.stop()
      throw err
    }
  }

  analyse(sampleRate, now = globalThis.performance?.now?.() ?? Date.now()) {
    this.analyser.getFloatTimeDomainData(this.buffer)
    this.analyses++
    if (this.silent) {
      // Reported silent: no reading may overwrite what the app says until sound comes.
      if (!this.buffer.some((v) => v !== 0)) return
      this.silent = false
      this.onSound?.()
    } else if (this.checkSilence) {
      if (this.buffer.some((v) => v !== 0)) this.checkSilence = false
      else if (this.silentSince === null) this.silentSince = now
      else if (now - this.silentSince >= SILENT_MICROPHONE_MS && this.onSilent) {
        this.checkSilence = false // said once per opening
        this.silent = true
        this.onSilent()
        return
      }
    }
    let level = 0
    for (let i = 0; i < this.buffer.length; i++) {
      const v = Math.abs(this.buffer[i])
      if (v > level) level = v
    }
    if (level >= CLIP_LEVEL) this.clippedAt = now
    const info = { level, clipped: now - this.clippedAt < CLIP_HOLD_MS }
    const low = this.lowAnalyser
      ? () => {
          this.lowAnalyser.getFloatTimeDomainData(this.lowBuffer)
          return this.lowBuffer
        }
      : null
    const measured = detectTunerPitch(this.buffer, sampleRate, { low })
    if (measured) {
      const rawHz = measured * this.calibration
      if (!this.smoothedHz || Math.abs(Math.log2(rawHz / this.smoothedHz)) > 0.06) {
        this.smoothedHz = rawHz
      } else {
        this.smoothedHz = this.smoothedHz * 0.45 + rawHz * 0.55
      }
      this.onReading(this.smoothedHz, info)
    } else {
      this.onReading(null, info)
    }
  }

  stop() {
    this.session++
    this.starting = null
    this.active = false
    this.silent = false
    if (this.raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.raf)
    this.raf = 0
    this.strobe?.detach()
    this.strobe = null
    this.strobeState = 'off'
    this.strobeTarget = { hz: 0, listening: false }
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop()
      this.stream = null
    }
    if (this.context) {
      this.context.close().catch(() => {})
      this.context = null
    }
    this.analyser = null
    this.lowAnalyser = null
    this.input = null
  }
}

// ── Reference tones ──────────────────────────────────────────────────────────
// Synthesised at exactly the target frequency. The instrument samples are up to ~12 cents off
// pitch, which is fine for playback but not for tuning by ear. Low notes get more harmonics so
// they stay audible on small speakers; partials are kept under ~4 kHz so high notes stay soft.
const referenceWaves = new WeakMap()

export function referenceHarmonics(hz) {
  const count = Math.max(1, Math.min(12, Math.floor(4000 / hz)))
  return Array.from({ length: count }, (_, i) => 1 / (i + 1) ** 1.1)
}

function referenceWave(context, hz) {
  const amplitudes = referenceHarmonics(hz)
  let waves = referenceWaves.get(context)
  if (!waves) referenceWaves.set(context, (waves = new Map()))
  let wave = waves.get(amplitudes.length)
  if (!wave) {
    const real = new Float32Array(amplitudes.length + 1)
    const imag = new Float32Array(amplitudes.length + 1)
    amplitudes.forEach((a, i) => {
      imag[i + 1] = a
    })
    wave = context.createPeriodicWave(real, imag)
    waves.set(amplitudes.length, wave)
  }
  return wave
}

// Plays a steady tone with a soft attack and release; stop() fades it out early.
export function scheduleReferenceTone(context, destination, hz, { duration = 2.4, level = 0.26 } = {}) {
  const start = context.currentTime + 0.01
  const end = start + Math.max(0.5, duration)
  const osc = context.createOscillator()
  osc.setPeriodicWave(referenceWave(context, hz))
  osc.frequency.value = hz
  const gain = context.createGain()
  const g = gain.gain
  g.setValueAtTime(0, start)
  g.linearRampToValueAtTime(level, start + 0.03)
  g.setValueAtTime(level, end - 0.35)
  g.linearRampToValueAtTime(0, end)
  osc.connect(gain)
  gain.connect(destination)
  osc.onended = () => {
    osc.disconnect()
    gain.disconnect()
  }
  osc.start(start)
  osc.stop(end + 0.02)
  let stopped = false
  return {
    hz,
    start,
    end,
    stop() {
      if (stopped) return
      stopped = true
      const now = Math.max(context.currentTime, start)
      if (typeof g.cancelAndHoldAtTime === 'function') g.cancelAndHoldAtTime(now)
      else {
        g.cancelScheduledValues(now)
        g.setValueAtTime(g.value, now)
      }
      g.linearRampToValueAtTime(0, now + 0.04)
      try {
        osc.stop(now + 0.05)
      } catch {}
    },
  }
}
