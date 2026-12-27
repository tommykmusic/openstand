// OpenStand's processor for the Signalsmith Stretch WASM core (signalsmith-stretch 1.3.2, MIT,
// Signalsmith Audio). Runs in AudioWorkletGlobalScope, bundled into
// public/worklets/stretch/stretch-worklet.js by scripts/build-stretch-worklet.mjs.
//
// The package's own processor plays stored audio by re-seeking the stretcher on every 128-frame render
// quantum: it copies the input that ends at the look-ahead edge into the WASM input buffer, then calls
// seek(window, rate) + process(0, 128). That suits a practice player (no stream state, so seeks, loops and
// rate changes land exactly on the time map), but its window is inputLatency + outputLatency = one STFT
// block (5760 samples at 48 kHz), while the C++ seek() keeps blockSamples + intervalSamples of history and,
// after every seek, re-analyses the previous block one interval earlier. The first interval of that
// analysis read zeros. Offline this measured as a sharp pitch bias on plain time-stretch (+1.4 c at 1.25x,
// +2.6 c at 0.5x, up to +10 c at 0.25x) and about +1 c on top of every pitch shift. With the longer window
// the bias is 0.00 c.
//
// Exact pitch. The stretcher's own transposition (setTransposeSemitones) is off by a frequency-dependent
// amount: measured on steady tones, up to 44 c on E2 at -12 st and 15-27 c on bass notes at -5..+5 st (RMS
// 6-15 c over E2..B5), because its phase prediction does not scale a partial's offset from the analysis
// bin. Plain time-stretch has no such error (0.00 c). So in "exact" mode the processor asks the stretcher
// for time-stretch only, at rate r/m (m = 2^(semitones/12)), and resamples its output by m with a
// Kaiser-windowed sinc: every frequency is multiplied by exactly m (measured error <= 0.03 c) and the
// timeline still advances r input seconds per second. The cost is a stretch factor of m/r instead of 1/r.
// Signalsmith Stretch randomises phases when it stretches more than 2x, which roughens the sound, so the
// default "auto" mode uses exact pitch only when that does not push the stretcher further outside its
// clean 0.5x-2x range than native transposition would; otherwise native.
//
// Changes against the package processor (its RPC methods and time map are unchanged):
//   1. window = max(inputLatency + outputLatency, blockSamples + intervalSamples)   (updateBuffers override);
//   2. the window is read from the looped stream: look-ahead past loopEnd continues at loopStart and, once the
//      loop has wrapped, audio before loopStart is the end of the loop. The last min(256 samples, loop/4)
//      before each seam are cross-faded (equal power) into the audio that leads into loopStart, so the seam
//      is continuous. That faded-in lead-in (at most 5.3 ms at 48 kHz) is the only audio from outside
//      [loopStart, loopEnd) that is heard: offline, 0.6-0.9 ms beep-equivalent per seam, against 2-7 ms for
//      the package processor, whose look-ahead reads past loopEnd;
//   3. a loop set behind the play head wraps in one step instead of one loop length per quantum;
//   4. 'time' messages report the input position being heard now (the package reports its look-ahead edge);
//   5. while paused it rings out for two windows, then stops calling the WASM (no CPU while paused);
//   6. fixes the package's bare configure() call when the output channel count changes;
//   7. exact-pitch mode (above). Choose per node with processorOptions.pitchMode or per schedule() with a
//      pitchMode field: 'auto' (default), 'exact' or 'native';
//   8. where WebAssembly is refused, stretch-worklet.js registers a stand-in (defineRefusedProcessor) that
//      reports the refusal at once as ["error", message], so the page can fall back instead of timing out;
//   9. a scheduled segment with release: true ends the processor (process() returns false once its output
//      time is heard), so a disposed player's node can be collected with its WebAssembly memory.

export const LOOP_XFADE_MAX = 256; // samples; the fade is min(256, loop length / 4)
const RING_OUT_WINDOWS = 2;

// Resampler: windowed sinc, RS_HALF zero crossings each side at full band (wider when it low-passes for m > 1).
export const RS_HALF = 16;
const RS_PHASES = 256; // kernel table resolution per zero crossing (linear interpolation in between)
const RS_BETA = 8.5; // Kaiser window
const RS_CUTOFF = 0.92; // fraction of the (lower) Nyquist frequency kept
const RING = 4096; // intermediate samples kept per channel (power of two)
const RING_MASK = RING - 1;

// The smallest valid WebAssembly module ("\0asm", version 1).
const EMPTY_WASM = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);

function besselI0(x) {
  let s = 1;
  let t = 1;
  for (let k = 1; k < 50; k++) {
    t *= (x / (2 * k)) ** 2;
    s += t;
    if (t < 1e-12 * s) break;
  }
  return s;
}
const KERNEL = (() => {
  const n = RS_HALF * RS_PHASES;
  const table = new Float32Array(n + 2);
  const i0b = besselI0(RS_BETA);
  for (let i = 0; i <= n; i++) {
    const x = i / RS_PHASES;
    const sinc = i === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
    const r = x / RS_HALF;
    table[i] = (sinc * besselI0(RS_BETA * Math.sqrt(Math.max(0, 1 - r * r)))) / i0b;
  }
  return table;
})();

// How far a stretcher rate lies outside Signalsmith Stretch's clean range [0.5, 2], in octaves.
const stretchBadness = (rate) => Math.max(0, Math.log2(0.5 / rate)) + Math.max(0, Math.log2(rate / 2));

export function useExactPitch(mode, rate, factor) {
  if (Math.abs(factor - 1) < 1e-7) return false; // no transposition: nothing to correct
  if (mode === "exact") return true;
  if (mode === "native") return false;
  return stretchBadness(rate / factor) <= stretchBadness(rate) + 1e-9;
}

// Why WebAssembly cannot be compiled here (a CSP without 'wasm-unsafe-eval'), or null when it can.
export function wasmRefusal() {
  try {
    new WebAssembly.Module(EMPTY_WASM);
    return null;
  } catch (error) {
    return String(error?.message || error);
  }
}

// Registered in place of the stretcher where WebAssembly is refused. It says why at once and never runs:
// the package's processor would start its WASM anyway, leave the failure as an unhandled rejection and never
// answer, so the page could only time out.
export function defineRefusedProcessor(refusal) {
  return class RefusedStretchProcessor extends AudioWorkletProcessor {
    constructor() {
      super();
      this.port.postMessage(["error", refusal]);
    }

    process() {
      return false;
    }
  };
}

export function defineWindowStretch(Base) {
  return class WindowStretchProcessor extends Base {
    constructor(options) {
      super(options);
      this.pitchMode = options?.processorOptions?.pitchMode || "auto";
    }

    updateBuffers() {
      const wasm = this.wasmModule;
      this.bufferLength = Math.max(wasm._inputLatency() + wasm._outputLatency(), wasm._blockSamples() + wasm._intervalSamples());
      const bytes = this.bufferLength * 4;
      const ptr = wasm._setBuffers(this.channels, this.bufferLength);
      this.buffersIn = [];
      this.buffersOut = [];
      for (let c = 0; c < this.channels; c++) {
        this.buffersIn.push(ptr + bytes * c);
        this.buffersOut.push(ptr + bytes * (c + this.channels));
      }
      this.rs = null; // resampler state is per channel layout
    }

    // Copy `count` samples of channel c, starting at absolute input sample `pos`, into dst[offset...].
    // Positions outside the stored audio read as silence.
    copyLinear(c, dst, offset, pos, count) {
      const start = this.audioBuffersStart;
      let i = 0;
      while (i < count) {
        const p = pos + i;
        if (p < start) {
          const zeros = Math.min(count - i, start - p);
          dst.fill(0, offset + i, offset + i + zeros);
          i += zeros;
          continue;
        }
        let bufStart = start;
        let found = null;
        for (const buffer of this.audioBuffers) {
          const len = buffer[0].length;
          if (p < bufStart + len) {
            found = buffer;
            break;
          }
          bufStart += len;
        }
        if (!found) {
          dst.fill(0, offset + i, offset + count);
          return;
        }
        const channel = found[c % found.length];
        const from = p - bufStart;
        const n = Math.min(count - i, channel.length - from);
        dst.set(channel.subarray(from, from + n), offset + i);
        i += n;
      }
    }

    // dst[0..count) = looped stream at stream positions [start, start + count).
    // loop: {A, B, L, wrapped} in samples, or null.
    fillWindow(c, dst, start, count, loop) {
      if (!loop) {
        this.copyLinear(c, dst, 0, start, count);
        return;
      }
      const { A, B, L, wrapped } = loop;
      for (let i = 0; i < count; ) {
        const q = start + i;
        let n;
        if (q >= B || (wrapped && q < A)) {
          const off = (((q - A) % L) + L) % L;
          n = Math.min(count - i, L - off);
          this.copyLinear(c, dst, i, A + off, n);
        } else {
          n = Math.min(count - i, B - q);
          this.copyLinear(c, dst, i, q, n);
        }
        i += n;
      }
      // Seams (the stream jumps from B back to A) sit at s_k = B + k L; k < 0 only once the loop has wrapped.
      const x = Math.min(LOOP_XFADE_MAX, Math.floor(L / 4));
      if (x <= 0) return;
      const tmp = this.xfadeTmp || (this.xfadeTmp = new Float32Array(LOOP_XFADE_MAX));
      const end = start + count;
      let k = Math.floor((start - B) / L) + 1; // first seam after `start`
      if (!wrapped && k < 0) k = 0;
      for (let s = B + k * L; s - x < end; s += L) {
        const z0 = Math.max(s - x, start);
        const z1 = Math.min(s, end);
        if (z1 <= z0) continue;
        this.copyLinear(c, tmp, 0, A - (s - z0), z1 - z0); // the audio that leads into A
        for (let q = z0; q < z1; q++) {
          const t = (q - (s - x) + 0.5) / x;
          const j = q - start;
          dst[j] = dst[j] * Math.cos(0.5 * Math.PI * t) + tmp[q - z0] * Math.sin(0.5 * Math.PI * t);
        }
      }
    }

    // Position the stretcher on the window of the (looped) stream that ends at input sample `end`.
    seekWindow(end, rate, loop) {
      const wasm = this.wasmModule;
      const memory = wasm.exports ? wasm.exports.memory.buffer : wasm.HEAP8.buffer;
      const W = this.bufferLength;
      for (let c = 0; c < this.channels; c++) this.fillWindow(c, new Float32Array(memory, this.buffersIn[c], W), end - W, W, loop);
      wasm._seek(W, rate);
    }

    // Append `count` stretcher output samples to the intermediate ring (exact-pitch mode).
    pushIntermediate(count) {
      const wasm = this.wasmModule;
      const memory = wasm.exports ? wasm.exports.memory.buffer : wasm.HEAP8.buffer;
      const st = this.rs;
      for (let c = 0; c < this.channels; c++) {
        const src = new Float32Array(memory, this.buffersOut[c], count);
        const ring = st.ring[c];
        for (let i = 0; i < count; i++) ring[(st.genU + i) & RING_MASK] = src[i];
      }
      st.genU += count;
    }

    // Exact-pitch mode: resample the intermediate stream by `m` into the n output samples.
    resampleInto(outs, n, m) {
      const st = this.rs;
      const fc = Math.min(1, 1 / m) * RS_CUTOFF;
      const half = RS_HALF / fc; // kernel half-width in intermediate samples
      const scale = fc * RS_PHASES;
      for (let c = 0; c < outs.length; c++) {
        const ring = st.ring[c % this.channels];
        const out = outs[c];
        for (let k = 0; k < n; k++) {
          const u = st.uNext + k * m;
          const j0 = Math.ceil(u - half);
          const j1 = Math.floor(u + half);
          let acc = 0;
          for (let j = j0; j <= j1; j++) {
            const d = Math.abs(u - j) * scale;
            const i = d | 0;
            if (i >= RS_HALF * RS_PHASES) continue;
            acc += ring[j & RING_MASK] * (KERNEL[i] + (KERNEL[i + 1] - KERNEL[i]) * (d - i));
          }
          out[k] = acc * fc;
        }
      }
      st.uNext += n * m;
    }

    // Number of intermediate samples still needed for the next n outputs at factor m.
    intermediateNeeded(n, m) {
      const st = this.rs;
      const half = RS_HALF / (Math.min(1, 1 / m) * RS_CUTOFF);
      return Math.min(this.bufferLength, Math.max(0, Math.ceil(st.uNext + (n - 1) * m + half) + 1 - st.genU));
    }

    resetResampler(m) {
      const half = RS_HALF / (Math.min(1, 1 / m) * RS_CUTOFF);
      this.rs = {
        ring: Array.from({ length: this.channels }, () => new Float32Array(RING)),
        uNext: 0,
        genU: -Math.ceil(half) - 1, // the first call also generates the kernel's history
      };
    }

    process(inputList, outputList, parameters) {
      if (!this.wasmReady) {
        for (const output of outputList) for (const channel of output) channel.fill(0);
        return true;
      }
      const outs = outputList[0];
      if (!outs?.length) return false;
      if (inputList[0]?.length) return super.process(inputList, outputList, parameters); // live input: unchanged
      if (outs.length !== this.channels) {
        this.channels = outs.length;
        this.configure();
      }

      const sr = sampleRate;
      const n = outs[0].length;
      const wasm = this.wasmModule;
      const ws =
        this.windowState ||
        (this.windowState = { idleSamples: 0, wrapA: NaN, wrapB: NaN, exact: false, factor: 1, loop: { A: 0, B: 0, L: 0, wrapped: false } });
      // The stretcher output lags its input positioning by outputLatency (in stretcher samples, which the
      // exact-pitch resampler consumes m per output sample).
      const lookahead = this.outputLatencySeconds / (ws.exact ? ws.factor : 1);
      const outputTime = currentTime + lookahead;
      while (this.timeMap.length > 1 && this.timeMap[1].output <= outputTime) this.timeMap.shift();
      const seg = this.timeMap[0];
      // A release segment ends the processor once it is heard; until then it is a pause, so the sound
      // still in the stretcher plays out under the page's fade.
      if (seg.release && currentTime >= seg.output) {
        for (const channel of outs) channel.fill(0);
        return false;
      }
      const m = 2 ** (seg.semitones / 12);
      const exact = seg.active && useExactPitch(seg.pitchMode || this.pitchMode, seg.rate, m);
      const ringingOutExact = !seg.active && ws.exact && this.rs; // tail keeps going through the resampler
      wasm._setTransposeSemitones(exact || ringingOutExact ? 0 : seg.semitones, seg.tonalityHz / sr);
      wasm._setFormantSemitones(seg.formantSemitones, seg.formantCompensation);
      wasm._setFormantBase(seg.formantBaseHz / sr);

      let memory = wasm.exports ? wasm.exports.memory.buffer : wasm.HEAP8.buffer;
      if (!seg.active) {
        if (ws.idleSamples >= RING_OUT_WINDOWS * this.bufferLength) {
          for (const channel of outs) channel.fill(0);
          ws.exact = false;
          return true; // paused: no WASM work
        }
        ws.idleSamples += n;
        if (ringingOutExact) {
          // ring out through the resampler, so the tail keeps its pitch
          const count = this.intermediateNeeded(n, ws.factor);
          for (let c = 0; c < this.channels; c++) new Float32Array(memory, this.buffersIn[c], count).fill(0);
          wasm._process(count, count);
          this.pushIntermediate(count);
          this.resampleInto(outs, n, ws.factor);
          return true;
        }
        for (let c = 0; c < this.channels; c++) new Float32Array(memory, this.buffersIn[c], n).fill(0);
        wasm._process(n, n); // ring out the tail
      } else {
        ws.idleSamples = 0;
        const loopSec = seg.loopEnd - seg.loopStart;
        let inputTime = seg.input + (outputTime - seg.output) * seg.rate; // input at the look-ahead edge
        let loop = null;
        if (loopSec > 0) {
          const A = Math.round(seg.loopStart * sr);
          const B = Math.round(seg.loopEnd * sr);
          if (B - A >= 4) {
            if (inputTime >= seg.loopEnd) {
              const wraps = Math.floor((inputTime - seg.loopStart) / loopSec);
              seg.input -= wraps * loopSec;
              inputTime -= wraps * loopSec;
              ws.wrapA = A;
              ws.wrapB = B;
            } else if (inputTime < seg.loopStart) {
              ws.wrapA = NaN; // before the loop (first pass, or the user sought outside it)
            }
            loop = ws.loop;
            loop.A = A;
            loop.B = B;
            loop.L = B - A;
            loop.wrapped = ws.wrapA === A && ws.wrapB === B;
          }
        }
        if (exact) {
          if (!ws.exact || !this.rs) this.resetResampler(m);
          const rs = seg.rate / m; // the stretcher only time-stretches
          const heardX = (inputTime - lookahead * seg.rate) * sr; // input sample heard at this quantum's first frame
          const count = this.intermediateNeeded(n, m);
          if (count > 0) {
            const st = this.rs;
            const contentX = heardX + (st.genU - st.uNext) * rs; // input position of intermediate sample genU
            const end = Math.round(contentX + this.outputLatencySeconds * sr * rs + this.inputLatencySeconds * sr);
            this.seekWindow(end, rs, loop);
            wasm._process(0, count);
            this.pushIntermediate(count);
          }
          this.resampleInto(outs, n, m);
          ws.exact = true;
          ws.factor = m;
        } else {
          // Window = the bufferLength samples of the (looped) stream that end at the look-ahead edge.
          this.seekWindow(Math.round((inputTime + this.inputLatencySeconds) * sr), seg.rate, loop);
          wasm._process(0, n);
          ws.exact = false;
          ws.factor = 1;
        }

        this.timeIntervalCounter -= n;
        if (this.timeIntervalCounter <= 0) {
          this.timeIntervalCounter = this.timeIntervalSamples;
          let heard = seg.input + (currentTime - seg.output) * seg.rate; // input position being heard now
          if (loop && loop.wrapped && heard < seg.loopStart) heard = seg.loopStart + ((((heard - seg.loopStart) % loopSec) + loopSec) % loopSec);
          this.port.postMessage(["time", heard]);
        }
        if (exact) return true;
      }

      memory = wasm.exports ? wasm.exports.memory.buffer : wasm.HEAP8.buffer;
      for (let c = 0; c < outs.length; c++) outs[c].set(new Float32Array(memory, this.buffersOut[c % this.channels], n));
      return true;
    }
  };
}
