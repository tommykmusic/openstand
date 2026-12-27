// The tuner's input chain, built inside the tuner's AudioContext (ChromaticTuner.open):
//
//   microphone → boost (+24 dB when on) → noise filter (when on) → output
//
// The pitch detector and the strobe listen to `output`. The noise filter is what the tuner learnt
// from a few seconds of the room with nothing playing: a high-pass under the lowest note (rumble,
// handling) and a narrow notch on each steady tone it heard (mains hum and its harmonics, a fan's
// whine). noiseNotches() is the learning, as a plain function of the looks it took at the room.

export const BOOST_DB = 24;
export const NOISE_LEARN_SECONDS = 4;
export const MAX_NOTCHES = 8;
const HIGH_PASS_HZ = 15; // under E♭0 (19.4 Hz), the lowest note the tuner reads
// A BiquadFilterNode reads a high-pass's Q in dB: 20·log10(1/√2), about -3.01 dB, makes it a
// Butterworth, 3 dB down at HIGH_PASS_HZ with no bump above it, where the lowest notes are.
const HIGH_PASS_Q_DB = 20 * Math.log10(Math.SQRT1_2);
const LOOK_MS = 100; // the learning looks at the room this often
const NOTCH_RANGE = [20, 5000]; // Hz: where a steady noise is worth a notch
const PROMINENCE_DB = 12; // a notch needs a peak at least this far above the spectrum around it
const PRESENT_DB = 6; // in a single look, a tone standing this far out is there (one look is noisier than the average)
const STEADY_SHARE = 0.9; // a steady tone is there in at least nine looks in ten
const STEADY_DB = 3; // and holds its level within this from the first third of the looks to the last
const LOUDEST_NOISE_DB = -35; // a peak louder than this at the microphone (before any boost) is an instrument
const QUIETEST_NOISE_DB = -110; // a peak quieter than this, as the tuner hears it, is below anything it would hear

export const boostGain = (on) => (on ? 10 ** (BOOST_DB / 20) : 1);

export class TunerInput {
  constructor(context, source, { boost = false, notches = null } = {}) {
    this.context = context;
    this.gain = context.createGain();
    this.output = context.createGain();
    source.connect(this.gain);
    this.filters = [];
    this.boostSwitchedAt = -Infinity; // the audio time the boost was last switched on or off
    this.setBoost(boost);
    this.setNotches(notches);
  }

  setBoost(on) {
    if (this.boost !== undefined && Boolean(on) !== this.boost) this.boostSwitchedAt = this.context.currentTime;
    this.boost = Boolean(on);
    this.gain.gain.value = boostGain(this.boost);
  }

  // `notches`: [{ hz, q }] from noiseNotches(), or null for no noise filter.
  setNotches(notches) {
    this.gain.disconnect();
    for (const filter of this.filters) filter.disconnect();
    this.filters = [];
    this.notches = Array.isArray(notches) ? notches : null;
    if (this.notches) {
      const highPass = this.context.createBiquadFilter();
      highPass.type = "highpass";
      highPass.frequency.value = HIGH_PASS_HZ;
      highPass.Q.value = HIGH_PASS_Q_DB;
      this.filters.push(highPass);
      for (const { hz, q } of this.notches) {
        if (!(hz > 0 && hz < this.context.sampleRate / 2)) continue;
        const notch = this.context.createBiquadFilter();
        notch.type = "notch";
        notch.frequency.value = hz;
        notch.Q.value = q;
        this.filters.push(notch);
      }
    }
    let head = this.gain;
    for (const filter of this.filters) {
      head.connect(filter);
      head = filter;
    }
    head.connect(this.output);
  }

  // Listens to the room (after the boost, before any notch) for `seconds` and resolves the notches
  // to filter it with, or { notches: null, loud } when an instrument was heard (`loud`: its Hz).
  // `isCancelled()` is asked between looks; a cancelled learning resolves null, as does one that
  // kept no look (the boost switched again and again).
  async learnNoise({ seconds = NOISE_LEARN_SECONDS, isCancelled = () => false, wait = defaultWait } = {}) {
    const analyser = this.context.createAnalyser();
    analyser.fftSize = 32768;
    analyser.smoothingTimeConstant = 0;
    this.gain.connect(analyser);
    const looks = [];
    try {
      const end = this.context.currentTime + seconds;
      const frame = analyser.fftSize / this.context.sampleRate; // s: how far back each look hears
      // A new analyser's frame starts out silent: the first look waits until the frame is all room
      // (about 0.7 s), so that every look hears as much of it as the others.
      let pause = Math.max(LOOK_MS, Math.ceil(1000 * frame));
      while (this.context.currentTime < end) {
        await wait(pause);
        pause = LOOK_MS;
        if (isCancelled() || this.context.state === "closed") return null;
        const db = new Float32Array(analyser.frequencyBinCount);
        analyser.getFloatFrequencyData(db);
        // A look whose frame reaches back past a switch of the boost heard the room at two levels,
        // and could not be judged at the microphone: it is left out.
        if (this.context.currentTime - this.boostSwitchedAt < frame) continue;
        looks.push({ db, boostDb: this.boost ? BOOST_DB : 0 });
      }
    } finally {
      try {
        this.gain.disconnect(analyser);
      } catch {}
    }
    return looks.length ? noiseNotches(looks, this.context.sampleRate, analyser.fftSize) : null;
  }
}

const defaultWait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The learning, from the looks at the room: each look is { db, boostDb }, a spectrum as the analyser
// gives it (dB per bin, bin i at i × sampleRate / fftSize Hz) and the boost it was heard with.
// A peak louder than LOUDEST_NOISE_DB at the microphone in any one look is an instrument played
// while the tuner was listening: then nothing is learnt, and `loud` says where. Otherwise the notches
// go to the steady tones between 20 Hz and 5 kHz: there in nearly every look (STEADY_SHARE) and
// holding their level (a ringing string fades; hum does not), and standing PROMINENCE_DB above the
// median of the looks' average spectrum around them. The most prominent come first, at most
// MAX_NOTCHES, each with a Q that makes it about 2 Hz wide (0.4% of its frequency above 500 Hz).
export function noiseNotches(looks, sampleRate, fftSize) {
  const binHz = sampleRate / fftSize;
  const bins = fftSize / 2;
  const range = {
    first: Math.max(2, Math.floor(NOTCH_RANGE[0] / binHz)),
    last: Math.min(bins - 3, Math.ceil(NOTCH_RANGE[1] / binHz)),
    half: Math.max(8, Math.round(30 / binHz)), // the floor is the median over ±30 Hz
  };
  const seen = new Uint16Array(bins); // in how many looks a tone was there, in each bin or beside it
  const power = new Float64Array(bins);
  let loud = null;
  for (const { db, boostDb = 0 } of looks) {
    for (let i = 0; i < bins; i++) power[i] += Number.isFinite(db[i]) ? 10 ** (db[i] / 10) : 0;
    for (const i of peaksOf(db, range, PRESENT_DB)) {
      // A tone between two bins can peak in either from one look to the next. (Peaks are at least
      // three bins apart, so no look counts twice.)
      seen[i - 1]++;
      seen[i]++;
      seen[i + 1]++;
      const atMicrophone = db[i] - boostDb;
      if (atMicrophone > LOUDEST_NOISE_DB && !(loud?.db >= atMicrophone) && standsOut(db, i, range.half, PROMINENCE_DB)) {
        loud = { hz: peakHz(db, i, binHz), db: atMicrophone };
      }
    }
  }
  if (loud) return { notches: null, loud: loud.hz };
  const average = Array.from(power, (p) => (p > 0 ? 10 * Math.log10(p / looks.length) : -200));
  const steady = [];
  for (const i of peaksOf(average, range, PROMINENCE_DB)) {
    if (seen[i] < Math.ceil(STEADY_SHARE * looks.length) || !holdsLevel(looks, i)) continue;
    const window = average.slice(Math.max(0, i - range.half), i + range.half + 1).sort((a, b) => a - b);
    steady.push({ hz: peakHz(average, i, binHz), prominence: average[i] - window[window.length >> 1] });
  }
  const chosen = [];
  for (const peak of steady.sort((a, b) => b.prominence - a.prominence)) {
    if (chosen.length >= MAX_NOTCHES) break;
    if (chosen.some((c) => Math.abs(c.hz - peak.hz) < 4 * binHz)) continue;
    const width = Math.max(2, 0.004 * peak.hz);
    chosen.push({ hz: Math.round(peak.hz * 100) / 100, q: Math.round((peak.hz / width) * 10) / 10 });
  }
  return { notches: chosen.sort((a, b) => a.hz - b.hz), loud: null };
}

// The bins in the range where a spectrum (dB per bin) peaks over the two bins either side, at
// QUIETEST_NOISE_DB or louder and `by` dB or more above the median of the spectrum around it.
function peaksOf(db, { first, last, half }, by) {
  const peaks = [];
  for (let i = first; i <= last; i++) {
    const v = db[i];
    if (!(v >= QUIETEST_NOISE_DB && v >= db[i - 1] && v > db[i + 1] && v >= db[i - 2] && v > db[i + 2])) continue;
    if (standsOut(db, i, half, by)) peaks.push(i);
  }
  return peaks;
}

// Whether bin i stands `by` dB or more above the median of the bins within `half` of it: more than
// half of them lie `by` dB or more under it. (Counting is cheaper than sorting, look after look.)
function standsOut(db, i, half, by) {
  const line = db[i] - by;
  const lo = Math.max(0, i - half);
  const hi = Math.min(db.length - 1, i + half);
  let under = 0;
  for (let j = lo; j <= hi; j++) if (db[j] <= line) under++;
  return under > (hi - lo + 1) >> 1;
}

// A peak's frequency between bins, from a parabola through its bin and the two beside it (left on
// its bin when one beside it is digitally silent, -Infinity dB).
function peakHz(db, i, binHz) {
  const denom = db[i - 1] - 2 * db[i] + db[i + 1];
  const shift = denom < 0 && denom > -Infinity ? (0.5 * (db[i - 1] - db[i + 1])) / denom : 0;
  return (i + shift) * binHz;
}

// Whether the tone at bin i holds its level from the first third of the looks to the last: its
// middle level over each (at the microphone, the loudest of its bin and the two beside it in each
// look) within STEADY_DB. The middle, not the mean, so that a cough or a door in a few looks does
// not count. With fewer than three looks there is nothing to compare.
function holdsLevel(looks, i) {
  const third = Math.floor(looks.length / 3);
  if (!third) return true;
  const middle = (part) => {
    const levels = part.map(({ db, boostDb = 0 }) => Math.max(db[i - 1], db[i], db[i + 1]) - boostDb).sort((a, b) => a - b);
    return levels[levels.length >> 1];
  };
  return Math.abs(middle(looks.slice(-third)) - middle(looks.slice(0, third))) <= STEADY_DB;
}

// Stored notches back from JSON; anything malformed means no noise filter.
export function parseNotches(text) {
  try {
    const value = JSON.parse(text);
    if (!Array.isArray(value) || value.length > MAX_NOTCHES) return null;
    const notches = value.filter((n) => Number.isFinite(n?.hz) && n.hz > 0 && n.hz < 24000 && Number.isFinite(n?.q) && n.q > 0 && n.q < 10000);
    return notches.length === value.length ? notches.map(({ hz, q }) => ({ hz, q })) : null;
  } catch {
    return null;
  }
}
