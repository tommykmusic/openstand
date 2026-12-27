// Offline regression through the real Recording engine. The committed worklet bundle
// (public/worklets/stretch/stretch-worklet.js) runs in an emulated AudioWorkletGlobalScope and is driven by
// the page code (startStretchEngine, RecordingPlayer) over a real MessageChannel, one 128-frame render
// quantum at a time on a deterministic clock. It checks the pitch of a 440 Hz tone and a plucked D4 to
// 0.05 cent, where the audio sits against the position the player reports, the loop length, the loop's seam,
// a speed change at the loop's wrap, Android's split computation, the end of a disposed player's processor,
// and the report when WebAssembly is refused.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { EngineStartError, RecordingPlayer, startStretchEngine } from "../src/audio/recording.js";

const SR = 48000;
const QUANTUM = 128;
const WORKLET_URL = new URL("../public/worklets/stretch/stretch-worklet.js", import.meta.url).href;

// ── AudioWorkletGlobalScope, as far as the processor uses it ─────────────────

const clock = { frame: 0 };
for (const [name, get] of Object.entries({
  sampleRate: () => SR,
  currentTime: () => clock.frame / SR,
  currentFrame: () => clock.frame,
})) {
  Object.defineProperty(globalThis, name, { get, configurable: true });
}
let processorPort = null;
globalThis.AudioWorkletProcessor = class {
  constructor() {
    this.port = processorPort;
  }
};
const processors = new Map();
globalThis.registerProcessor = (name, Processor) => processors.set(name, Processor);

// ── The page side: an AudioContext whose worklet nodes keep their processor here ──

const ports = [];
const nodes = [];
globalThis.AudioWorkletNode = class {
  constructor(context, name, options) {
    const { port1, port2 } = new MessageChannel();
    ports.push(port1, port2);
    processorPort = port2;
    try {
      this.processor = new (processors.get(name))(options);
    } finally {
      processorPort = null;
    }
    this.port = port1;
    nodes.push(this);
  }
  connect() {}
  disconnect() {}
};

const param = () => ({ value: 0, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {} });
const audioNode = () => ({ connect() {}, disconnect() {}, gain: param(), frequency: param(), Q: param() });
const decoded = new Map();
const context = {
  sampleRate: SR,
  state: "running",
  get currentTime() {
    return clock.frame / SR;
  },
  destination: audioNode(),
  audioWorklet: { addModule: (url) => import(url) },
  createGain: audioNode,
  createBiquadFilter: audioNode,
  decodeAudioData: async (bytes) => decoded.get(bytes),
};

after(() => {
  for (const port of ports) port.close();
});

// A mono recording that decodeAudioData will return for the bytes this gives.
function recordingOf(data) {
  const bytes = new ArrayBuffer(8);
  decoded.set(bytes, { sampleRate: SR, length: data.length, duration: data.length / SR, numberOfChannels: 1, getChannelData: () => data });
  return bytes;
}

// A loaded player on a new engine, and the engine's processor.
async function session(signal, { splitComputation = false } = {}) {
  const engine = await startStretchEngine(context, { workletUrl: WORKLET_URL, splitComputation });
  const { processor } = nodes.at(-1);
  const player = new RecordingPlayer(context, engine);
  await player.load(recordingOf(signal));
  return { engine, processor, player };
}

// Calls are answered in order, so once this resolves the processor has every message sent before it.
const delivered = (engine) => engine.call("latency");

// Renders `seconds`, keeping what the player reports as its position at the start of every quantum.
function render(processor, player, seconds) {
  const quanta = Math.ceil((seconds * SR) / QUANTUM);
  const audio = new Float32Array(quanta * QUANTUM);
  const reported = new Float64Array(quanta);
  const outputs = [[new Float32Array(QUANTUM), new Float32Array(QUANTUM)]];
  const start = clock.frame / SR;
  for (let q = 0; q < quanta; q++) {
    reported[q] = player.currentTime;
    processor.process([[]], outputs, {});
    audio.set(outputs[0][0], q * QUANTUM);
    clock.frame += QUANTUM;
  }
  return { audio, reported, start };
}

// The context times at which the player reported file position x, once per pass of a loop (linear between
// quanta), and the first of them.
function whenReportedEach({ reported, start }, x) {
  const times = [];
  for (let q = 1; q < reported.length; q++) {
    const a = reported[q - 1];
    if (a < x && reported[q] >= x) times.push(start + (q - 1 + (x - a) / (reported[q] - a)) * (QUANTUM / SR));
  }
  return times;
}
const whenReported = (rendered, x) => whenReportedEach(rendered, x)[0] ?? NaN;

// ── Signals (as in the engine prototype's checks) ────────────────────────────

// 440 Hz from 0.5 s to 2.5 s, with 2 ms raised-cosine edges.
function sineBurst() {
  const out = new Float32Array(3 * SR);
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    const edge = Math.min(1, Math.max(0, (t - 0.499) / 0.002), Math.max(0, (2.501 - t) / 0.002));
    out[i] = 0.5 * (0.5 - 0.5 * Math.cos(Math.PI * edge)) * Math.sin(2 * Math.PI * 440 * t);
  }
  return out;
}

const PLUCK_F0 = 293.66;
const PLUCK_ONSETS = [0.3, 1.3];

// Two plucked D4 notes, 10 partials with the brighter ones dying faster, as a bouzouki string.
function plucks() {
  const out = new Float32Array(Math.ceil(2.85 * SR));
  for (const onset of PLUCK_ONSETS) {
    const i0 = Math.round(onset * SR);
    for (let i = 0; i < Math.round(0.95 * SR); i++) {
      const t = i / SR;
      let s = 0;
      for (let k = 1; k <= 10; k++) s += (Math.exp(-t * (1.6 + 0.9 * k)) / k ** 1.1) * Math.sin(2 * Math.PI * PLUCK_F0 * k * t + 0.37 * k);
      out[i0 + i] += 0.25 * Math.min(1, t / 0.004) * Math.min(1, (0.95 - t) / 0.02) * s;
    }
  }
  return out;
}

// ── Measurements ─────────────────────────────────────────────────────────────

const cents = (hz, expected) => 1200 * Math.log2(hz / expected);

// The frequency of the strongest component within 2 % of `guess` in seconds [t0, t1) of a render: the peak of
// the Hann-windowed spectrum, found on a coarse grid and refined by golden-section search.
function peakHz({ audio, start }, t0, t1, guess) {
  const i0 = Math.round((t0 - start) * SR);
  const n = Math.round((t1 - t0) * SR);
  const segment = new Float64Array(n);
  for (let i = 0; i < n; i++) segment[i] = audio[i0 + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
  const magnitude = (f) => {
    const w = (2 * Math.PI * f) / SR;
    const [c, s] = [Math.cos(w), Math.sin(w)];
    let [pr, pi, re, im] = [1, 0, 0, 0];
    for (let i = 0; i < n; i++) {
      re += segment[i] * pr;
      im -= segment[i] * pi;
      [pr, pi] = [pr * c - pi * s, pr * s + pi * c];
    }
    return Math.hypot(re, im);
  };
  const step = SR / n / 4;
  let best = guess;
  let most = -1;
  for (let f = guess * 0.98; f <= guess * 1.02; f += step) {
    const m = magnitude(f);
    if (m > most) [best, most] = [f, m];
  }
  const golden = (Math.sqrt(5) - 1) / 2;
  let [a, b] = [best - step, best + step];
  let [c, d] = [b - golden * (b - a), a + golden * (b - a)];
  let [fc, fd] = [magnitude(c), magnitude(d)];
  for (let k = 0; k < 40; k++) {
    if (fc > fd) {
      [b, d, fd] = [d, c, fc];
      c = b - golden * (b - a);
      fc = magnitude(c);
    } else {
      [a, c, fc] = [c, d, fd];
      d = a + golden * (b - a);
      fd = magnitude(d);
    }
  }
  return (a + b) / 2;
}

// Onset times (s, on the render's clock): where the 10 ms energy envelope first rises through half its peak,
// searched within ±searchSec of each guess. Being the same measure on input and output, its own lag cancels.
function onsetTimes({ audio, start }, guesses, searchSec = 0.25) {
  const win = Math.round(0.01 * SR);
  const hop = 12; // 0.25 ms
  const energy = (k) => {
    let sum = 0;
    for (let i = k * hop; i < k * hop + win; i++) sum += audio[i] * audio[i];
    return sum;
  };
  const centre = win / 2 / SR;
  return guesses.map((guess) => {
    const k0 = Math.max(0, Math.floor((guess - start - centre - searchSec) / (hop / SR)));
    const k1 = Math.min(Math.floor((audio.length - win) / hop), Math.ceil((guess - start - centre + searchSec) / (hop / SR)));
    const env = Array.from({ length: k1 - k0 + 1 }, (_, j) => energy(k0 + j));
    const peak = env.indexOf(Math.max(...env));
    const half = env[peak] / 2;
    let j = peak;
    while (j > 0 && env[j - 1] >= half) j--;
    const frac = j > 0 ? (half - env[j - 1]) / (env[j] - env[j - 1]) : 0;
    return start + centre + (k0 + j - 1 + frac) * (hop / SR);
  });
}

// ── The regression ───────────────────────────────────────────────────────────

const CASES = [
  { label: "75 % speed", rate: 0.75, semitones: 0 },
  { label: "125 % speed", rate: 1.25, semitones: 0 },
  { label: "−5 semitones", rate: 1, semitones: -5 },
  { label: "+7 semitones", rate: 1, semitones: 7 },
];
const PITCH_CENTS = 0.05; // measured: within 0.01 cent in every case
// A note's attack against the position the player reports. The stretcher smears an attack by a few
// milliseconds (up to 5.7 ms here, at +7 st); the faults this guards against, such as the latency or the
// start margin left out of the time map, are 20 ms or more.
const ALIGN_MS = 8;
// The time between two plucks (1 s apart in the file) against the speed. Where an attack falls between the
// stretcher's analysis frames moves it by up to 1.8 ms; a speed 0.3 % off would add about 3 ms.
const GAP_MS = 3;

const sine = sineBurst();
const pluck = plucks();
const pluckInput = { audio: pluck, start: 0 };
const inputOnsets = onsetTimes(pluckInput, PLUCK_ONSETS);

async function playCase(signal, { rate, semitones }, seconds, options) {
  const { engine, processor, player } = await session(signal, options);
  player.setRate(rate);
  player.setSemitones(semitones);
  await player.play();
  await delivered(engine);
  const rendered = render(processor, player, seconds / rate + 0.5);
  return { engine, processor, player, rendered };
}

for (const c of CASES) {
  test(`440 Hz at ${c.label} keeps its pitch to ${PITCH_CENTS} cent`, async () => {
    const { player, rendered } = await playCase(sine, c, 3);
    const expected = 440 * 2 ** (c.semitones / 12);
    const t0 = whenReported(rendered, 0.75);
    const hz = peakHz(rendered, t0, t0 + Math.min(1, 1.5 / c.rate), expected);
    assert.ok(Math.abs(cents(hz, expected)) <= PITCH_CENTS, `${hz.toFixed(4)} Hz is ${cents(hz, expected).toFixed(4)} c from ${expected.toFixed(4)} Hz`);
    player.dispose();
  });

  test(`a plucked D4 at ${c.label} keeps its pitch, and its notes land where the player says`, async () => {
    const { player, rendered } = await playCase(pluck, c, 2.85);
    const expected = PLUCK_F0 * 2 ** (c.semitones / 12);
    const due = inputOnsets.map((onset) => whenReported(rendered, onset));
    const heard = onsetTimes(rendered, due);
    const t0 = heard[0] + 0.05;
    const hz = peakHz(rendered, t0, t0 + Math.max(0.12, 0.3 / c.rate), expected);
    assert.ok(Math.abs(cents(hz, expected)) <= PITCH_CENTS, `${hz.toFixed(4)} Hz is ${cents(hz, expected).toFixed(4)} c from ${expected.toFixed(4)} Hz`);
    for (let k = 0; k < 2; k++) {
      const lateMs = (heard[k] - due[k]) * 1000;
      assert.ok(Math.abs(lateMs) <= ALIGN_MS, `pluck ${k + 1} is heard ${lateMs.toFixed(2)} ms from where the player puts it`);
    }
    const gapMs = (heard[1] - heard[0] - (inputOnsets[1] - inputOnsets[0]) / c.rate) * 1000;
    assert.ok(Math.abs(gapMs) <= GAP_MS, `the plucks are ${gapMs.toFixed(2)} ms off their spacing`);
    player.dispose();
  });
}

test("Android's split computation keeps the pitch exact, at 30 ms more latency", async () => {
  const { engine, player, rendered } = await playCase(sine, { rate: 1, semitones: 7 }, 3, { splitComputation: true });
  assert.equal(engine.latency, 0.15);
  const expected = 440 * 2 ** (7 / 12);
  const t0 = whenReported(rendered, 0.75);
  const hz = peakHz(rendered, t0, t0 + 1, expected);
  assert.ok(Math.abs(cents(hz, expected)) <= PITCH_CENTS, `${cents(hz, expected).toFixed(4)} c`);
  player.dispose();
});

test("a loop repeats exactly its own length, and the reported position stays inside it", async () => {
  const { engine, processor, player } = await session(pluck);
  player.setRate(0.75);
  player.setLoop(0.25, 1.25);
  await player.play();
  await delivered(engine);
  const rendered = render(processor, player, 5);
  const period = 1 / 0.75;
  const first = whenReported(rendered, inputOnsets[0]);
  const heard = onsetTimes(rendered, [0, 1, 2].map((k) => first + k * period));
  for (let k = 1; k < 3; k++) {
    const errorMs = (heard[k] - heard[k - 1] - period) * 1000;
    assert.ok(Math.abs(errorMs) <= GAP_MS, `pass ${k} is ${errorMs.toFixed(2)} ms off the loop's length`);
  }
  assert.ok(Math.abs(heard[0] - first) * 1000 <= ALIGN_MS);
  assert.ok(rendered.reported.every((t) => t >= 0.25 && t < 1.25));
  player.dispose();
});

// The high-passed peak at a wrap against the same measure mid-pass. Measured: up to 2.8 dB. Without the seam's
// cross-fade it is 39 to 48 dB, and with one of 32 samples instead of 256, 8 to 13 dB.
const SEAM_DB = 6;
// The pass a speed for the wrap is set in: its attack is smeared at the old speed and the next pass's at the
// new, which moves the time between them by up to 3.4 ms; the speed changed mid-pass would be 55 ms or more off.
const SPEED_CHANGE_MS = 5;

test("a loop's seam is cross-faded: no click where it wraps, at any speed or key", async () => {
  const db = (x) => 20 * Math.log10(x);
  for (const { rate, semitones } of [
    { rate: 1, semitones: 0 },
    { rate: 0.75, semitones: 0 },
    { rate: 1, semitones: 3 },
  ]) {
    const { engine, processor, player } = await session(sine);
    player.setRate(rate);
    player.setSemitones(semitones);
    player.setLoop(1, 1.7003); // 308.13 periods of the tone: a plain splice would jump in phase at every wrap
    await player.play();
    await delivered(engine);
    const { audio, reported } = render(processor, player, 3.5);
    const edge = new Float32Array(audio.length); // second difference: a step or a kink stands out of the tone
    for (let i = 2; i < audio.length; i++) edge[i] = audio[i] - 2 * audio[i - 1] + audio[i - 2];
    const peak = (i0, i1) => {
      let m = 0;
      for (let i = i0; i < i1; i++) m = Math.max(m, Math.abs(edge[i]));
      return m;
    };
    const half = Math.round(0.006 * SR);
    const later = Math.round(0.2 * SR);
    const seams = [];
    for (let q = 1; q < reported.length; q++) {
      const at = q * QUANTUM;
      if (reported[q] < reported[q - 1] && at + later + 2 * half <= audio.length) seams.push(at);
    }
    assert.ok(seams.length >= 3, `${seams.length} wraps`);
    for (const at of seams) {
      const louder = db(peak(at - half, at + half)) - db(peak(at + later, at + later + 2 * half));
      assert.ok(louder <= SEAM_DB, `${rate}x, ${semitones} st: the wrap at ${(at / SR).toFixed(3)} s stands ${louder.toFixed(1)} dB out`);
    }
    player.dispose();
  }
});

test("a speed set for the wrap starts exactly there: the pass it is set in ends at the old speed", async () => {
  const [before, after] = [0.8, 0.9];
  const { engine, processor, player } = await session(pluck);
  let loops = 0;
  player.addEventListener("loop", (event) => (loops = event.detail.count));
  player.setRate(before);
  player.setLoop(0.25, 1.25); // one pluck a pass, 0.05 s after A
  await player.play();
  await delivered(engine);
  const first = render(processor, player, 1.4);
  const at = player.currentTime;
  assert.ok(at > 0.25 && at < PLUCK_ONSETS[0], `set at ${at.toFixed(3)} s: in the second pass, before its pluck`);
  player.setRate(after, { atWrap: true });
  await delivered(engine);
  const rendered = render(processor, player, 4.2);
  await delivered(engine);
  const due = whenReportedEach(rendered, inputOnsets[0]);
  const heard = onsetTimes(rendered, due);
  assert.equal(heard.length, 4);
  for (let k = 0; k < heard.length; k++) {
    const lateMs = (heard[k] - due[k]) * 1000;
    assert.ok(Math.abs(lateMs) <= ALIGN_MS, `pluck ${k + 1} is heard ${lateMs.toFixed(2)} ms from where the player puts it`);
  }
  // From the pluck to B at the old speed, then from A to the next pass's pluck at the new.
  const span = (1.25 - inputOnsets[0]) / before + (inputOnsets[0] - 0.25) / after;
  const changeMs = (heard[1] - heard[0] - span) * 1000;
  assert.ok(Math.abs(changeMs) <= SPEED_CHANGE_MS, `the pass the speed was set in is ${changeMs.toFixed(2)} ms off`);
  for (let k = 2; k < heard.length; k++) {
    const errorMs = (heard[k] - heard[k - 1] - 1 / after) * 1000;
    assert.ok(Math.abs(errorMs) <= GAP_MS, `pass ${k + 1} is ${errorMs.toFixed(2)} ms off the new speed's loop length`);
  }
  assert.equal(loops, 4, "every wrap counted once, the one the speed changed at included");
  assert.ok([...first.reported, ...rendered.reported].every((t) => t >= 0.25 && t < 1.25));
  player.dispose();
});

test("a disposed player's processor plays out its fade, then ends", async () => {
  const { engine, processor, player } = await playCase(sine, { rate: 1, semitones: 2 }, 0.5);
  player.dispose();
  while (!engine.closed) await new Promise((resolve) => setImmediate(resolve));
  const outputs = [[new Float32Array(QUANTUM), new Float32Array(QUANTUM)]];
  const alive = [];
  for (let q = 0; q < 6; q++) {
    alive.push(processor.process([[]], outputs, {}));
    clock.frame += QUANTUM;
  }
  assert.equal(alive[0], true, "still sounding under the 8 ms fade");
  assert.ok(alive.slice(4).every((running) => running === false), `process() kept returning true: ${alive}`);
});

test("where WebAssembly is refused, the worklet says so at once and the page reports it as blocked", async () => {
  const { Module, instantiate } = WebAssembly;
  const registered = processors.get("signalsmith-stretch");
  const refusal = "Refused to compile or instantiate WebAssembly module because 'wasm-unsafe-eval' is not an allowed source of script";
  let instantiated = 0;
  WebAssembly.Module = function () {
    throw new WebAssembly.CompileError(refusal);
  };
  WebAssembly.instantiate = (...args) => {
    instantiated++;
    return instantiate(...args);
  };
  try {
    // Another page's context: the worklet module loads afresh into its scope, under the refusing CSP.
    await assert.rejects(
      startStretchEngine(Object.create(context), { workletUrl: `${WORKLET_URL}?refused`, timeoutMs: 5000 }),
      (error) => error instanceof EngineStartError && error.code === "blocked" && error.message === refusal,
    );
  } finally {
    Object.assign(WebAssembly, { Module, instantiate });
    processors.set("signalsmith-stretch", registered);
  }
  assert.equal(instantiated, 0, "the stretcher's WebAssembly is never started");
  const outputs = [[new Float32Array(QUANTUM), new Float32Array(QUANTUM)]];
  assert.equal(nodes.at(-1).processor.process([[]], outputs, {}), false, "it never runs");
});
