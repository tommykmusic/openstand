// Streaming pitch shifter for the YouTube key change: it changes pitch without changing speed.
// It runs on the main thread of YouTube's player frame, whose CSP blocks AudioWorklet modules, and
// in Node for the tests. scripts/build-yt-pitch.mjs inlines it into the injected bundle, so it must
// stay self-contained: no imports, no globals, nothing that turns strings into code.
//
// Method: a peak-region phase vocoder (after Laroche & Dolson, 1999). A short-time Fourier
// transform with a periodic Hann window and `overlap` frames per window length. Each spectral
// peak's true frequency comes from its phase advance from one frame to the next. The bins around a
// peak (its region) move together by a whole number of bins to the shifted frequency and are
// rotated by a phase that accumulates the frequency change from frame to frame, tracked per peak.
// Moving whole regions keeps each partial's window shape and the phase relations inside it, which
// avoids the holes and the smeared "phasiness" of shifting every bin on its own. The frames are
// windowed again and overlap-added.
//
// The delay is constant: fftSize samples (2048 = 42.7 ms at 48 kHz). At ratio 1 the output is the
// input, exactly, delayed by the same amount, so switching to and from the original key does not
// jump in time. Ratio changes crossfade over 30 ms.

export function createPitchShifter(options = {}) {
  const sampleRate = options.sampleRate || 48000;
  const N = options.fftSize || 2048;
  const overlap = options.overlap || 4;
  const channels = options.channels || 2;
  // Runs the vocoder even at ratio 1, so a test can check that its path reproduces the input.
  const alwaysWet = Boolean(options.alwaysWet);
  const log2N = Math.round(Math.log2(N));
  if (1 << log2N !== N) throw new Error("fftSize must be a power of two");
  if (N % overlap) throw new Error("overlap must divide fftSize");
  const hop = N / overlap;
  const half = N >> 1;
  // Samples kept in the input FIFO between frames. A sample leaves only after the last frame that
  // covers it has been added, so the delay of the shifted path is N samples, not this.
  const fifoLatency = N - hop;
  const latency = N;
  const TWO_PI = 2 * Math.PI;
  const binAdvance = (TWO_PI * hop) / N; // phase advance of bin 1 over one hop
  const fadeStep = 1 / Math.max(1, Math.round(sampleRate * 0.03)); // wet/dry mix change per sample
  const wrap = (phase) => phase - TWO_PI * Math.round(phase / TWO_PI);

  // Tables for an iterative radix-2 complex FFT.
  const cosTable = new Float64Array(half);
  const sinTable = new Float64Array(half);
  for (let i = 0; i < half; i++) {
    cosTable[i] = Math.cos((TWO_PI * i) / N);
    sinTable[i] = Math.sin((TWO_PI * i) / N);
  }
  const bitReversed = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    let r = 0;
    for (let b = 0; b < log2N; b++) r |= ((i >> b) & 1) << (log2N - 1 - b);
    bitReversed[i] = r;
  }
  const hann = new Float64Array(N);
  for (let i = 0; i < N; i++) hann[i] = 0.5 - 0.5 * Math.cos((TWO_PI * i) / N);
  // The squared periodic Hann windows of the frames covering one sample add up to overlap × 3/8,
  // and the inverse FFT below is unnormalised, hence the extra 1/N.
  const overlapAddScale = 1 / ((overlap * 3) / 8) / N;

  function fft(re, im, inverse) {
    for (let i = 0; i < N; i++) {
      const j = bitReversed[i];
      if (j > i) {
        let t = re[i];
        re[i] = re[j];
        re[j] = t;
        t = im[i];
        im[i] = im[j];
        im[j] = t;
      }
    }
    const sign = inverse ? -1 : 1;
    for (let size = 2; size <= N; size <<= 1) {
      const halfSize = size >> 1;
      const step = N / size;
      for (let start = 0; start < N; start += size) {
        for (let j = 0, k = 0; j < halfSize; j++, k += step) {
          const a = start + j;
          const b = a + halfSize;
          const c = cosTable[k];
          const s = sign * sinTable[k];
          const tr = re[b] * c + im[b] * s;
          const ti = im[b] * c - re[b] * s;
          re[b] = re[a] - tr;
          im[b] = im[a] - ti;
          re[a] += tr;
          im[a] += ti;
        }
      }
    }
  }

  function makeChannel() {
    return {
      inFifo: new Float64Array(N),
      outFifo: new Float64Array(hop),
      accum: new Float64Array(N + hop),
      dry: new Float64Array(latency),
      dryPos: 0,
      lastPhase: new Float64Array(half + 1),
      mag: new Float64Array(half + 1),
      freq: new Float64Array(half + 1),
      re: new Float64Array(N),
      im: new Float64Array(N),
      yre: new Float64Array(half + 1),
      yim: new Float64Array(half + 1),
      // Peaks of the previous frame (bins and accumulated rotations) and of this one.
      prevPeakBin: new Int32Array(half + 1),
      prevPeakRot: new Float64Array(half + 1),
      prevCount: 0,
      peakBin: new Int32Array(half + 1),
      peakRot: new Float64Array(half + 1),
      bound: new Int32Array(half + 1),
    };
  }
  const state = [];
  for (let c = 0; c < channels; c++) state.push(makeChannel());
  let rover = fifoLatency;
  let ratio = 1; // the ratio the vocoder works with
  let wet = alwaysWet ? 1 : 0; // 0 = the dry path, 1 = the shifted path, between them while fading
  let wetTarget = wet;

  function processFrame(s) {
    const { re, im, mag, freq, lastPhase, yre, yim } = s;
    for (let k = 0; k < N; k++) {
      re[k] = s.inFifo[k] * hann[k];
      im[k] = 0;
    }
    fft(re, im, false);
    let maxMag = 0;
    for (let k = 0; k <= half; k++) {
      const phase = Math.atan2(im[k], re[k]);
      const deviation = wrap(phase - lastPhase[k] - k * binAdvance);
      lastPhase[k] = phase;
      mag[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
      freq[k] = k + (deviation * overlap) / TWO_PI; // true frequency, in bins
      if (mag[k] > maxMag) maxMag = mag[k];
    }
    yre.fill(0);
    yim.fill(0);
    // Peaks: local maxima over 3 bins, above -90 dB of the frame's maximum. (A 5-bin rule merged
    // partials 2 or 3 bins apart, such as the notes of a low chord, and moved them by the wrong
    // amount.)
    const floor = maxMag * 3e-5;
    let count = 0;
    const peakBin = s.peakBin;
    for (let k = 1; k < half; k++) {
      const m = mag[k];
      if (m <= floor) continue;
      if (m > mag[k - 1] && m >= mag[k + 1]) peakBin[count++] = k;
    }
    // Region boundaries: the lowest bin between two neighbouring peaks closes the lower region.
    const bound = s.bound;
    for (let p = 0; p < count - 1; p++) {
      let b = peakBin[p] + 1;
      for (let k = b + 1; k < peakBin[p + 1]; k++) if (mag[k] < mag[b]) b = k;
      bound[p] = b;
    }
    let previous = 0; // index into the previous frame's peaks; both lists are sorted
    for (let p = 0; p < count; p++) {
      const peak = peakBin[p];
      const lo = p === 0 ? 0 : bound[p - 1] + 1;
      const hi = p === count - 1 ? half : bound[p];
      const f = freq[peak];
      const shiftBins = f * ratio - f;
      const binShift = Math.round(shiftBins);
      // Continue the rotation of the nearest peak of the previous frame (within 2 bins), else start
      // afresh.
      while (
        previous < s.prevCount - 1 &&
        Math.abs(s.prevPeakBin[previous + 1] - peak) <= Math.abs(s.prevPeakBin[previous] - peak)
      ) {
        previous++;
      }
      const continues = s.prevCount > 0 && Math.abs(s.prevPeakBin[previous] - peak) <= 2;
      const rotation = wrap((continues ? s.prevPeakRot[previous] : 0) + (shiftBins * TWO_PI) / overlap);
      s.peakRot[p] = rotation;
      const c = Math.cos(rotation);
      const sn = Math.sin(rotation);
      for (let k = lo; k <= hi; k++) {
        const j = k + binShift;
        if (j < 0 || j > half) continue;
        yre[j] += re[k] * c - im[k] * sn;
        yim[j] += re[k] * sn + im[k] * c;
      }
    }
    for (let p = 0; p < count; p++) {
      s.prevPeakBin[p] = peakBin[p];
      s.prevPeakRot[p] = s.peakRot[p];
    }
    s.prevCount = count;
    for (let k = 0; k <= half; k++) {
      re[k] = yre[k];
      im[k] = yim[k];
    }
    im[0] = 0;
    im[half] = 0;
    for (let k = 1; k < half; k++) {
      re[N - k] = re[k];
      im[N - k] = -im[k];
    }
    fft(re, im, true);
    const accum = s.accum;
    for (let k = 0; k < N; k++) accum[k] += re[k] * hann[k] * overlapAddScale;
    for (let k = 0; k < hop; k++) s.outFifo[k] = accum[k];
    accum.copyWithin(0, hop);
    accum.fill(0, N);
    s.inFifo.copyWithin(0, hop);
  }

  // inputs and outputs: arrays of Float32Array, one per channel. A missing input channel reuses
  // input 0 (a mono source into a stereo shifter); a missing output channel is skipped. Every
  // channel advances the same shared position and fade, so they stay in step.
  function process(inputs, outputs, frames) {
    const startRover = rover;
    const startWet = wet;
    let r = startRover;
    let w = startWet;
    for (let c = 0; c < channels; c++) {
      const s = state[c];
      const x = inputs[c] || inputs[0];
      const y = outputs[c];
      r = startRover;
      w = startWet;
      for (let i = 0; i < frames; i++) {
        const v = x ? x[i] : 0;
        s.inFifo[r] = v;
        const dryOut = s.dry[s.dryPos];
        s.dry[s.dryPos] = v;
        if (++s.dryPos === latency) s.dryPos = 0;
        const wetOut = s.outFifo[r - fifoLatency];
        if (w < wetTarget) w = Math.min(wetTarget, w + fadeStep);
        else if (w > wetTarget) w = Math.max(wetTarget, w - fadeStep);
        if (y) y[i] = w === 0 ? dryOut : w === 1 ? wetOut : dryOut * (1 - w) + wetOut * w;
        if (++r === N) {
          r = fifoLatency;
          processFrame(s);
        }
      }
    }
    rover = r;
    wet = w;
  }

  function setRatio(next) {
    const r = Math.min(4, Math.max(0.25, Number(next) || 1));
    if (r === 1 && !alwaysWet) {
      // Fade to the exact dry path; the vocoder keeps its old ratio while it fades out.
      wetTarget = 0;
    } else {
      ratio = r;
      wetTarget = 1;
    }
  }

  return {
    // Delay of the output behind the input, in samples, on both paths.
    latencySamples: latency,
    process,
    setSemitones(semitones, cents) {
      setRatio(Math.pow(2, ((Number(semitones) || 0) + (Number(cents) || 0) / 100) / 12));
    },
    // For seeks and loop jumps: audio from before the jump must not smear into the new position.
    reset() {
      for (const s of state) {
        s.inFifo.fill(0);
        s.outFifo.fill(0);
        s.accum.fill(0);
        s.dry.fill(0);
        s.lastPhase.fill(0);
        s.dryPos = 0;
        s.prevCount = 0;
      }
      rover = fifoLatency;
    },
  };
}
