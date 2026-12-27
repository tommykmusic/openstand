// The tone of the sound: a three-band EQ with the focus presets on top, as one row of Web
// Audio biquads. The Recording engine sends its sound through it (src/audio/recording.js), and so does the
// key change inside YouTube's player (controller.js), after the shifter. It lives with the frame's files
// because scripts/build-yt-pitch.mjs inlines this folder into the script injected into YouTube's player:
// so it imports nothing, and keeps to plain Web Audio calls (controller.js says why).
//
//   const chain = new ToneChain(context);              // input → … → output, the sound unchanged
//   source.connect(chain.input); chain.output.connect(destination);
//   chain.setEq({ bass: 3, mid: 0, treble: -2 });      // whole dB, −12 to +12 each
//   chain.setFocus("bouzouki");                         // "off", "bouzouki" or "lessbass"
//
// EQ: bass is a low shelf at 150 Hz, middle a peaking filter at 1 kHz (Q 0.7), treble a high shelf at
// 4 kHz. Focus (starting values, to be tuned by ear): bouzouki is a high-pass at
// 110 Hz (12 dB/octave), +4 dB at 2.2 kHz (Q 0.8) and a low-pass at 7.5 kHz; lessbass is a low shelf −12 dB
// below 200 Hz.
//
// Headroom: a boost lowers the chain's level by the highest point of the whole tone (the EQ with the focus
// preset on top, tonePeakDb), so a boosted band comes out as loud as it went in and the rest is quieter. No
// frequency is ever lifted above its original level, so the tone never makes a recording clip: clipping would
// add harmonics that are not in the music. Cuts alone keep the level at 1. (The price: a boost is heard as the
// rest getting quieter, as with players whose EQ keeps headroom; the volume can make up for it.)
//
// Every stage stays connected and a change only moves its settings, gliding instead of clicking. Each one
// passes the sound unchanged at its "off" setting: Chromium makes a high-pass at 0 Hz and a low-pass at
// Nyquist exact identities, a peaking or shelving filter at 0 dB is one by its formula, and the level is 1.

export const EQ_LIMIT_DB = 12;
export const EQ_BANDS = Object.freeze({
  bass: Object.freeze({ type: "lowshelf", frequency: 150 }),
  mid: Object.freeze({ type: "peaking", frequency: 1000, Q: 0.7 }),
  treble: Object.freeze({ type: "highshelf", frequency: 4000 }),
});
const BAND_NAMES = ["bass", "mid", "treble"];

export const FOCUS_PRESETS = Object.freeze({
  off: Object.freeze({ highpass: 0, presence: 0, lowpass: Infinity, bass: 0 }),
  bouzouki: Object.freeze({ highpass: 110, presence: 4, lowpass: 7500, bass: 0 }),
  lessbass: Object.freeze({ highpass: 0, presence: 0, lowpass: Infinity, bass: -12 }),
});

const TONE_GLIDE = 0.015; // s: the time constant of every change
// Web Audio takes the Q of low- and high-pass filters in dB: −3.01 dB is the Butterworth response
// (12 dB/octave with no bump at the corner).
const BUTTERWORTH_Q_DB = 20 * Math.log10(Math.SQRT1_2);
// The focus presets' four filters: a preset moves the high- and low-pass frequencies and the other two gains.
const FOCUS_FILTERS = Object.freeze({
  highpass: Object.freeze({ type: "highpass", Q: BUTTERWORTH_Q_DB }),
  presence: Object.freeze({ type: "peaking", frequency: 2200, Q: 0.8 }),
  lowpass: Object.freeze({ type: "lowpass", Q: BUTTERWORTH_Q_DB }),
  bass: Object.freeze({ type: "lowshelf", frequency: 200 }),
});

// The EQ from anything: whole dB within ±12 for each band, and 0 for anything else.
export function toneEq(value) {
  const band = (raw) => {
    const number = Math.round(Number(raw));
    return Number.isFinite(number) ? Math.min(EQ_LIMIT_DB, Math.max(-EQ_LIMIT_DB, number)) || 0 : 0;
  };
  return { bass: band(value?.bass), mid: band(value?.mid), treble: band(value?.treble) };
}

export function isFlatEq(value) {
  const eq = toneEq(value);
  return eq.bass === 0 && eq.mid === 0 && eq.treble === 0;
}

// A focus preset's settings by name; "off" for any other name.
const focusPreset = (name) =>
  typeof name === "string" && Object.hasOwn(FOCUS_PRESETS, name) ? FOCUS_PRESETS[name] : FOCUS_PRESETS.off;

// A biquad's coefficients [b, a] as Web Audio's BiquadFilterNode computes them (the Audio EQ Cookbook's,
// with shelves of slope 1 and the Q of high- and low-pass filters in dB), or null at its "off" setting,
// where it passes the sound unchanged: 0 dB, a high-pass at 0 Hz, a low-pass at Nyquist.
function biquadCoefficients({ type, frequency, Q = 1, gain = 0 }, sampleRate) {
  const pass = type === "highpass" || type === "lowpass";
  if (pass ? frequency <= 0 || frequency >= sampleRate / 2 : !gain) return null;
  const w0 = (2 * Math.PI * frequency) / sampleRate;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  if (pass) {
    const alpha = sin / (2 * 10 ** (Q / 20));
    const a = [1 + alpha, -2 * cos, 1 - alpha];
    const edge = type === "lowpass" ? (1 - cos) / 2 : (1 + cos) / 2;
    return [type === "lowpass" ? [edge, 2 * edge, edge] : [edge, -2 * edge, edge], a];
  }
  const A = 10 ** (gain / 40);
  if (type === "peaking") {
    const alpha = sin / (2 * Q);
    return [
      [1 + alpha * A, -2 * cos, 1 - alpha * A],
      [1 + alpha / A, -2 * cos, 1 - alpha / A],
    ];
  }
  const k = 2 * Math.sqrt(A) * (sin / 2) * Math.SQRT2;
  const s = type === "lowshelf" ? 1 : -1;
  return [
    [A * (A + 1 - s * (A - 1) * cos + k), 2 * s * A * (A - 1 - s * (A + 1) * cos), A * (A + 1 - s * (A - 1) * cos - k)],
    [A + 1 + s * (A - 1) * cos + k, -2 * s * (A - 1 + s * (A + 1) * cos), A + 1 + s * (A - 1) * cos - k],
  ];
}

// The whole tone as biquad coefficients, in the chain's order: the EQ's three bands, then the focus preset's
// four filters; the ones at their "off" setting are left out.
function toneFilters(eq, focus, sampleRate) {
  const preset = focusPreset(focus);
  const stages = [
    { ...EQ_BANDS.bass, gain: eq.bass },
    { ...EQ_BANDS.mid, gain: eq.mid },
    { ...EQ_BANDS.treble, gain: eq.treble },
    { ...FOCUS_FILTERS.highpass, frequency: preset.highpass },
    { ...FOCUS_FILTERS.presence, gain: preset.presence },
    { ...FOCUS_FILTERS.lowpass, frequency: preset.lowpass },
    { ...FOCUS_FILTERS.bass, gain: preset.bass },
  ];
  return stages.map((stage) => biquadCoefficients(stage, sampleRate)).filter(Boolean);
}

// The gain in dB at `hz` of biquads in a row (biquadCoefficients).
function rowDb(filters, hz, sampleRate) {
  const w = (2 * Math.PI * hz) / sampleRate;
  const c1 = Math.cos(w);
  const c2 = Math.cos(2 * w);
  const power = ([x0, x1, x2]) => x0 * x0 + x1 * x1 + x2 * x2 + 2 * (x0 * x1 + x1 * x2) * c1 + 2 * x0 * x2 * c2;
  let db = 0;
  for (const [b, a] of filters) db += 10 * Math.log10(power(b) / power(a));
  return db;
}

// The gain in dB at `hz` of the whole tone: the EQ with the focus preset on top.
export function toneDb(value, focus, hz, sampleRate = 48000) {
  return rowDb(toneFilters(toneEq(value), focus, sampleRate), hz, sampleRate);
}

// The gain in dB of the EQ's three bands alone at `hz`.
export const eqDb = (value, hz, sampleRate = 48000) => toneDb(value, "off", hz, sampleRate);

// The whole tone's highest point in dB over what is heard (20 Hz to 20 kHz, or Nyquist): the headroom the
// chain keeps. 0 when nothing lifts the sound (a flat EQ or cuts only, with focus Off or Less bass).
export function tonePeakDb(value, focus = "off", sampleRate = 48000) {
  const eq = toneEq(value);
  if (eq.bass <= 0 && eq.mid <= 0 && eq.treble <= 0 && focusPreset(focus).presence <= 0) return 0;
  const filters = toneFilters(eq, focus, sampleRate);
  const top = Math.min(20000, sampleRate / 2);
  const steps = 240;
  let peak = 0;
  for (let i = 0; i <= steps; i++) peak = Math.max(peak, rowDb(filters, 20 * (top / 20) ** (i / steps), sampleRate));
  return peak;
}

// The EQ's highest point alone (focus Off).
export const eqPeakDb = (value, sampleRate = 48000) => tonePeakDb(value, "off", sampleRate);

function glide(param, value, now) {
  param.cancelScheduledValues(now);
  param.setValueAtTime(param.value, now);
  param.setTargetAtTime(value, now, TONE_GLIDE);
  // Land exactly on the target: the "off" settings pass the sound unchanged only at their exact values.
  param.setValueAtTime(value, now + 8 * TONE_GLIDE);
}

export class ToneChain {
  constructor(context) {
    this.context = context;
    this.nyquist = context.sampleRate / 2;
    const biquad = (type, frequency, Q) => {
      const filter = context.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = frequency;
      if (Q !== undefined) filter.Q.value = Q;
      filter.gain.value = 0;
      return filter;
    };
    // The EQ's three bands.
    this.bands = {
      bass: biquad(EQ_BANDS.bass.type, EQ_BANDS.bass.frequency),
      mid: biquad(EQ_BANDS.mid.type, EQ_BANDS.mid.frequency, EQ_BANDS.mid.Q),
      treble: biquad(EQ_BANDS.treble.type, EQ_BANDS.treble.frequency),
    };
    // The focus presets' four filters.
    const { highpass, presence, lowpass, bass } = FOCUS_FILTERS;
    this.highpass = biquad(highpass.type, 0, highpass.Q);
    this.presence = biquad(presence.type, presence.frequency, presence.Q);
    this.lowpass = biquad(lowpass.type, this.nyquist, lowpass.Q);
    this.bass = biquad(bass.type, bass.frequency);
    // The headroom a boost needs (applyHeadroom).
    this.level = context.createGain();
    this.nodes = [this.bands.bass, this.bands.mid, this.bands.treble, this.highpass, this.presence, this.lowpass, this.bass, this.level];
    for (let i = 1; i < this.nodes.length; i++) this.nodes[i - 1].connect(this.nodes[i]);
    this.input = this.nodes[0];
    this.output = this.level;
    this.preset = "off";
    this.eq = { bass: 0, mid: 0, treble: 0 };
  }

  // "off", "bouzouki" or "lessbass"; false (and nothing changes) for any other name.
  setFocus(name) {
    const preset = typeof name === "string" && Object.hasOwn(FOCUS_PRESETS, name) ? FOCUS_PRESETS[name] : null;
    if (!preset) return false;
    const now = this.context.currentTime;
    glide(this.highpass.frequency, preset.highpass, now);
    glide(this.presence.gain, preset.presence, now);
    glide(this.lowpass.frequency, Math.min(preset.lowpass, this.nyquist), now);
    glide(this.bass.gain, preset.bass, now);
    this.preset = name;
    this.applyHeadroom(now);
    return true;
  }

  // { bass, mid, treble } in dB, each made whole and kept within ±12.
  setEq(value) {
    const eq = toneEq(value);
    const now = this.context.currentTime;
    for (const name of BAND_NAMES) glide(this.bands[name].gain, eq[name], now);
    this.eq = eq;
    this.applyHeadroom(now);
    return true;
  }

  // The level drops by the whole tone's highest point (the EQ with the focus preset on top), so nothing comes
  // out louder than it went in; exactly 1 when nothing is lifted.
  applyHeadroom(now) {
    glide(this.level.gain, 10 ** (-tonePeakDb(this.eq, this.preset, this.context.sampleRate) / 20), now);
  }

  disconnect() {
    for (const node of this.nodes) node.disconnect();
  }
}
