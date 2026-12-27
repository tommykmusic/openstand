// Recording playback: an audio file from the device, practised with an exact A–B loop, speed from 25 to 200 %
// with the pitch kept, and key change (±12 semitones plus ±50 cents) independent of the speed.
//
// The engine is Signalsmith Stretch (signalsmith-stretch 1.3.2, MIT; WebAssembly) in an AudioWorklet, driven
// by OpenStand's own processor (src/audio/worklet/stretch-window.js says what it changes and why) and shipped
// as one file, public/worklets/stretch/stretch-worklet.js (npm run build:worklet). Where that engine cannot
// start (no AudioWorklet; WebAssembly refused under the page's CSP, as on a WebView older than Chromium 97,
// which predates 'wasm-unsafe-eval'), createRecordingPlayer returns the <audio> element player of
// recording-fallback.js instead. Both have the same API; `capabilities` says what works.
//
// Players share OpenStand's AudioContext (PracticeAudio.ensureContext()), so a recording and the synth run on
// one clock, but each connects its own gain straight to context.destination: a mastered recording must not
// go through the synth's compressor and ceiling.
//
//   const recording = await createRecordingPlayer(audio.ensureContext(), { volume: audio.volume });
//   const info = await recording.load(file, { onProgress: ({ stage, fraction }) => ... }); // null if superseded
//   drawWave(recording.peaks(600));                    // or peaks(n, fromSec, toSec) for a zoomed view
//   recording.setLoop(12.5, 18.25, true);
//   recording.setRate(0.75); recording.setSemitones(-2); recording.setCents(15); recording.setFocus("bouzouki");
//   recording.setEq({ bass: 3, mid: 0, treble: -2 });  // the Tone popover's EQ, on the focus chain
//   recording.setRate(0.8, { atWrap: true });          // the speed trainer: from the loop's next wrap
//   recording.addEventListener("timeupdate", (e) => e.detail.time); // ~20 Hz; poll .currentTime in rAF for a cursor
//   await recording.play();
//   recording.dispose();                               // on a source switch, before making another player

import { ToneChain } from "../youtube-pitch/frame/tone-chain.js";

export const RATE_MIN = 0.25;
export const RATE_MAX = 2;
export const SEMITONES_MAX = 12;
export const CENTS_MAX = 50;
export const MIN_LOOP_SECONDS = 0.05;
// Longer recordings are mixed down to mono, which halves the memory the engine keeps.
export const MONO_AFTER_SECONDS = 8 * 60;
// The longest recording OpenStand opens. A file is decoded in one piece: 30 minutes of 48 kHz stereo take
// 0.69 GB while decoding, and the engine keeps 0.35 GB of it after the mono mix-down.
export const MAX_RECORDING_SECONDS = 30 * 60;

// Bytes of decoded audio: decodeAudioData resamples a file to the AudioContext's rate, which follows the
// output device (88.2 to 192 kHz on some audio interfaces), and keeps every channel, as 32-bit floats.
export const decodedBytes = (seconds, sampleRate, channels) => seconds * sampleRate * channels * 4;
// The most decoded audio OpenStand takes on: what 30 minutes of 48 kHz stereo need (0.69 GB). A faster device
// or a file with more channels reaches it sooner.
export const MAX_DECODED_BYTES = decodedBytes(MAX_RECORDING_SECONDS, 48000, 2);
// The stereo copy the engine keeps is mixed down to mono beyond what 8 minutes of 48 kHz stereo need.
const MONO_AFTER_BYTES = decodedBytes(MONO_AFTER_SECONDS, 48000, 2);
// 'wasm-unsafe-eval', which lets OpenStand's CSP allow WebAssembly without allowing eval, came in Chromium 97.
export const MIN_CHROMIUM = 97;

const PEAK_HOP = 256; // frames per stored peak (5.3 ms at 48 kHz): fine enough for a zoomed waveform
const CHUNK_FRAMES = 1 << 18; // ~5.5 s at 48 kHz per transfer to the worklet
const START_MARGIN = 0.02; // s added to the engine latency when scheduling a change
const FADE = 0.008; // s: click-free start, stop and jumps
const JUMP_GAP = 0.02; // s of silence after a jump while the stretcher settles on the new audio
const ENGINE_TIMEOUT_MS = 8000;
const RELEASE_WAIT_MS = 1000; // a released processor that does not answer by then is let go anyway
const UPDATE_INTERVAL = 0.05; // s between 'time' messages from the worklet
const GLIDE = 0.015; // s: time constant of volume and focus changes
// The default preset's block and interval (120 and 30 ms), with the stretcher's work spread evenly over the
// interval: 30 ms more latency, but much lower peaks of work per render quantum, which phones need.
const SPLIT_CONFIG = { blockMs: 120, intervalMs: 30, splitComputation: true };
const NODE_OPTIONS = { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] };

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const errorText = (error) => String(error?.message || error);

export function isAndroid() {
  return Boolean(globalThis.openstandAndroid) || /\bAndroid\b/.test(globalThis.navigator?.userAgent || "");
}

// The Chromium major version (Chrome, Edge, Electron, Android WebView), or null for other engines.
export function chromiumVersion() {
  const match = /\bChrom(?:e|ium)\/(\d+)/.exec(globalThis.navigator?.userAgent || "");
  return match ? Number(match[1]) : null;
}

// ── Errors ───────────────────────────────────────────────────────────────────

// Why load() failed, in words the page can show as they are. code: "unreadable", "empty", "too-long" or
// "engine" (the audio engine stopped; make a new player).
export class RecordingError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "RecordingError";
    this.code = code;
  }
}

export const ENGINE_STOPPED_MESSAGE = "The audio engine stopped. Open the recording again.";

const fileLabel = (name) => (name ? `“${name}”` : "This recording");

export function readError(name) {
  return new RecordingError("unreadable", `${fileLabel(name)} could not be read. Choose the file again.`);
}

export function unreadableError(name) {
  return new RecordingError("unreadable", `${fileLabel(name)} could not be played. Try an MP3, M4A, WAV, FLAC or OGG file.`);
}

export function emptyError(name) {
  return new RecordingError("empty", `${fileLabel(name)} has no audio in it.`);
}

// The longest recording OpenStand opens with `channels` on an AudioContext running at `sampleRate`: 30 minutes,
// or less where that would decode to more than MAX_DECODED_BYTES. An unknown rate (0) leaves the 30 minutes.
export function maxRecordingSeconds(sampleRate, channels = 2) {
  const perSecond = decodedBytes(1, sampleRate, channels);
  return perSecond > 0 ? Math.min(MAX_RECORDING_SECONDS, MAX_DECODED_BYTES / perSecond) : MAX_RECORDING_SECONDS;
}

// How long a recording can be before the engine keeps it in mono, at `sampleRate`.
export function monoAfterSeconds(sampleRate) {
  const perSecond = decodedBytes(1, sampleRate, 2);
  return perSecond > 0 ? Math.min(MONO_AFTER_SECONDS, MONO_AFTER_BYTES / perSecond) : MONO_AFTER_SECONDS;
}

const minutes = (count) => (count === 1 ? "1 minute" : `${count} minutes`);
// A limit in words, rounded down: "15 minutes", or "40 seconds" below a minute.
const upTo = (seconds) => (seconds >= 60 ? minutes(Math.floor(seconds / 60)) : `${Math.floor(seconds)} seconds`);

// Refuses a recording longer than maxRecordingSeconds(sampleRate, channels). Before decoding the channels are
// not known, so the caller leaves the default: a stereo file. An unknown length (NaN, Infinity) passes.
export function refuseOverlong(seconds, name, sampleRate = 0, channels = 2) {
  const limit = maxRecordingSeconds(sampleRate, channels);
  if (!Number.isFinite(seconds) || seconds <= limit) return;
  const length = `${fileLabel(name)} is ${minutes(Math.ceil(seconds / 60))} long.`;
  if (limit === MAX_RECORDING_SECONDS) {
    throw new RecordingError("too-long", `${length} OpenStand opens recordings of up to ${upTo(MAX_RECORDING_SECONDS)}.`);
  }
  // The memory limit is the shorter one: a device running above 48 kHz, or a file with more channels.
  const kind = channels > 2 ? `recordings with ${channels} channels` : "recordings";
  throw new RecordingError("too-long", `${length} On this device, ${kind} can be up to ${upTo(limit)} long.`);
}

// How long an audio file is, read from its headers by an <audio> element, so that an overlong recording is
// refused before decoding fills the memory. NaN when it cannot be told (no DOM, a format the element does
// not know, a stream without a length, a timeout).
export function probeDuration(blob, { timeoutMs = 5000 } = {}) {
  if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") return Promise.resolve(NaN);
  return new Promise((resolve) => {
    const media = document.createElement("audio");
    const url = URL.createObjectURL(blob);
    const onMetadata = () => finish(media.duration);
    const onError = () => finish(NaN);
    const finish = (seconds) => {
      clearTimeout(timer);
      media.removeEventListener("loadedmetadata", onMetadata);
      media.removeEventListener("error", onError);
      media.removeAttribute("src");
      media.load();
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(seconds) ? seconds : NaN);
    };
    const timer = setTimeout(onError, timeoutMs);
    media.preload = "metadata";
    media.addEventListener("loadedmetadata", onMetadata);
    media.addEventListener("error", onError);
    media.src = url;
  });
}

// The bytes of a File, Blob or ArrayBuffer.
export async function readBytes(source, name) {
  if (source instanceof ArrayBuffer) return source;
  try {
    return await source.arrayBuffer();
  } catch {
    throw readError(name);
  }
}

export async function decodeRecording(context, bytes, name) {
  let audio;
  try {
    audio = await context.decodeAudioData(bytes);
  } catch {
    throw unreadableError(name);
  }
  if (!(audio?.length > 0)) throw emptyError(name);
  // Now with the channels the file really has. The decoded audio is let go when this throws.
  refuseOverlong(audio.duration, name, audio.sampleRate, audio.numberOfChannels);
  return audio;
}

// ── Time map and loop maths ──────────────────────────────────────────────────

export function foldIntoLoop(t, start, end) {
  const length = end - start;
  if (!(length > 0) || t < end) return t;
  return start + ((t - start) % length);
}

// File position of segment s at context time t. A segment is { output, input, rate, loopStart, loopEnd }:
// from context time `output` on, the file plays from `input` at `rate`, wrapping inside a loop if it has one.
export function positionIn(s, t, fallback, duration) {
  if (!s) return fallback;
  const raw = t <= s.output ? s.input : s.input + (t - s.output) * s.rate;
  return s.loopEnd > s.loopStart ? foldIntoLoop(raw, s.loopStart, s.loopEnd) : Math.min(raw, duration);
}

// How many times segment s has wrapped from loopEnd back to loopStart by context time t.
export function loopIteration(s, t) {
  if (!s || !(s.loopEnd > s.loopStart) || t <= s.output) return 0;
  const raw = s.input + (t - s.output) * s.rate;
  return raw < s.loopEnd ? 0 : Math.floor((raw - s.loopStart) / (s.loopEnd - s.loopStart));
}

// The first wrap of segment s after context time `after`: the context time it happens (`output`) and how many
// times s has wrapped before it (`wraps`). Null for a segment without a loop.
export function nextWrap(s, after) {
  const length = s.loopEnd - s.loopStart;
  if (!(length > 0)) return null;
  const raw = s.input + Math.max(0, after - s.output) * s.rate;
  const wraps = raw < s.loopEnd ? 0 : Math.floor((raw - s.loopStart) / length);
  return { output: s.output + (s.loopStart + (wraps + 1) * length - s.input) / s.rate, wraps };
}

// A loop inside [0, duration], in order and at least MIN_LOOP_SECONDS long; null without a recording or
// for non-numbers.
export function normaliseLoop(start, end, duration) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || !(duration > 0)) return null;
  let a = clamp(Math.min(start, end), 0, duration);
  let b = clamp(Math.max(start, end), 0, duration);
  if (b - a < MIN_LOOP_SECONDS) b = Math.min(duration, a + MIN_LOOP_SECONDS);
  if (b - a < MIN_LOOP_SECONDS) a = Math.max(0, b - MIN_LOOP_SECONDS);
  return { start: a, end: b };
}

// ── Waveform ─────────────────────────────────────────────────────────────────

// The largest |sample| of all channels in each run of `hop` frames.
export function computePeaks(audio, hop = PEAK_HOP) {
  const bins = Math.ceil(audio.length / hop);
  const peaks = new Float32Array(bins);
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const data = audio.getChannelData(c);
    for (let b = 0; b < bins; b++) {
      let m = peaks[b];
      const end = Math.min(audio.length, (b + 1) * hop);
      for (let i = b * hop; i < end; i++) {
        const v = data[i] < 0 ? -data[i] : data[i];
        if (v > m) m = v;
      }
      peaks[b] = m;
    }
  }
  return peaks;
}

// `count` bins over [fromSec, toSec), each the largest stored peak it covers (0..1).
export function binPeaks(peaks, peaksPerSecond, count, fromSec, toSec) {
  const out = new Float32Array(Math.max(0, Math.floor(count) || 0));
  if (!peaks || !(peaksPerSecond > 0) || !(toSec > fromSec)) return out;
  const span = toSec - fromSec;
  for (let i = 0; i < out.length; i++) {
    const a = Math.floor((fromSec + (span * i) / out.length) * peaksPerSecond);
    const b = Math.max(a + 1, Math.floor((fromSec + (span * (i + 1)) / out.length) * peaksPerSecond));
    let m = 0;
    for (let k = Math.max(0, a); k < Math.min(peaks.length, b); k++) if (peaks[k] > m) m = peaks[k];
    out[i] = m;
  }
  return out;
}

// ── Tone: EQ and focus ───────────────────────────────────────────────────────────────────────

// Every player sends its sound through one tone chain: the EQ (setEq) with the focus presets (setFocus) on
// top, the same chain YouTube's key change uses (src/youtube-pitch/frame/tone-chain.js has the values).
// FocusChain is its old name.
export { FOCUS_PRESETS, EQ_BANDS, ToneChain, ToneChain as FocusChain } from "../youtube-pitch/frame/tone-chain.js";

// ── What both players share ──────────────────────────────────────────────────

// Settings, the recording's facts, waveform, focus, volume and events. Events are CustomEvents with their
// data in `detail`:
//   loaded {duration, sampleRate, channels, sourceChannels} · play {time} · pause {time}
//   timeupdate {time, seeked?} · loop {count} · loopchange {start, end, enabled} · ended {time}
//   error {message}: the player stopped working after loading (load() failures reject instead).
export class RecordingPlayerBase extends EventTarget {
  constructor(context, { destination, volume = 1 } = {}) {
    super();
    this.context = context || null;
    this.disposed = false;
    this.fallbackCause = null;
    this.fallbackReason = "";
    this._duration = 0;
    this._sampleRate = context?.sampleRate || 0;
    this._channels = 0;
    this._peaks = null;
    this._peaksPerSecond = 0;
    this._rate = 1;
    this._semitones = 0;
    this._cents = 0;
    this._volume = clamp(Number(volume) || 0, 0, 1);
    this._loop = { start: 0, end: 0, enabled: false };
    this._loopCount = 0;
    this._loadToken = 0;
    this._playToken = 0;
    this.focusChain = null; // the tone chain: EQ and focus
    this.output = null;
    if (context) {
      this.focusChain = new ToneChain(context);
      this.output = context.createGain();
      this.output.gain.value = this._volume;
      this.focusChain.output.connect(this.output);
      this.output.connect(destination || context.destination);
    }
  }

  get duration() {
    return this._duration;
  }
  get sampleRate() {
    return this._sampleRate;
  }
  get channels() {
    return this._channels;
  }
  get playing() {
    return !this.paused;
  }
  get rate() {
    return this._rate;
  }
  get semitones() {
    return this._semitones;
  }
  get cents() {
    return this._cents;
  }
  get volume() {
    return this._volume;
  }
  get focus() {
    return this.focusChain?.preset ?? "off";
  }
  // The EQ in dB: { bass, mid, treble }.
  get eq() {
    return { ...(this.focusChain?.eq ?? { bass: 0, mid: 0, treble: 0 }) };
  }
  get loop() {
    return { ...this._loop };
  }

  // Waveform envelope over [fromSec, toSec): `count` values from 0 to 1.
  peaks(count = 300, fromSec = 0, toSec = this._duration) {
    return binPeaks(this._peaks, this._peaksPerSecond, count, fromSec, toSec);
  }

  // 'off', 'bouzouki' or 'lessbass'. False when the name is unknown, the player has no filters or it is disposed.
  setFocus(name) {
    return !this.disposed && Boolean(this.focusChain?.setFocus(name));
  }

  // { bass, mid, treble } in dB, −12 to +12 each (whole dB; missing bands are 0), on the same chain as the
  // focus. False when the player has no filters or it is disposed.
  setEq(eq) {
    return !this.disposed && Boolean(this.focusChain?.setEq(eq));
  }

  // A disposed player ignores this and every other setting, and emits nothing more.
  setVolume(volume) {
    if (this.disposed || !Number.isFinite(volume)) return;
    this._volume = clamp(volume, 0, 1);
    if (this.output) this.output.gain.setTargetAtTime(this._volume, this.context.currentTime, GLIDE);
  }

  // 0.25 to 2 (1 is the original speed). With { atWrap: true } while a loop plays, the new speed starts
  // exactly where the loop next wraps, so no pass changes speed halfway (the speed trainer's steps). Without
  // a loop, or when the player cannot wait for the wrap (see the player), it is applied like any change.
  setRate(rate, { atWrap = false } = {}) {
    if (this.disposed) return;
    this._rate = clamp(Number(rate) || 1, RATE_MIN, RATE_MAX);
    this._applySettings(atWrap);
  }

  setSemitones(semitones) {
    if (this.disposed) return;
    this._semitones = clamp(Number(semitones) || 0, -SEMITONES_MAX, SEMITONES_MAX);
    this._applySettings();
  }

  setCents(cents) {
    if (this.disposed) return;
    this._cents = clamp(Number(cents) || 0, -CENTS_MAX, CENTS_MAX);
    this._applySettings();
  }

  // source: a File, Blob or ArrayBuffer (an ArrayBuffer is detached). options: name (for error texts; a File's
  // own name otherwise), onProgress({stage, fraction}) with stage "reading", "decoding" or "preparing"
  // (fraction 0..1, worklet player only), and mono ('auto': longer than monoAfterSeconds(sampleRate); true;
  // false; worklet player only). Resolves {duration, sampleRate, channels, sourceChannels}, or null when a
  // newer load() or dispose() took over. Rejects with a RecordingError whose message can be shown as it is.
  async load(source, options = {}) {
    if (this.disposed) return null;
    const token = ++this._loadToken;
    const current = () => token === this._loadToken && !this.disposed;
    this.pause();
    this._duration = 0;
    this._channels = 0;
    this._loop = { start: 0, end: 0, enabled: false };
    this._setPeaks(null, 0);
    this._clearSource();
    const progress = (stage, fraction) => {
      if (current()) options.onProgress?.({ stage, fraction });
    };
    try {
      const loaded = await this._load(source, options, { current, label: options.name ?? source?.name, progress });
      return loaded && current() ? this._finishLoad(loaded) : null;
    } catch (error) {
      if (!current()) return null;
      this._clearSource();
      throw error;
    }
  }

  _finishLoad({ duration, sampleRate, channels, sourceChannels, peaks }) {
    this._setPeaks(peaks, sampleRate);
    this._duration = duration;
    this._sampleRate = sampleRate;
    this._channels = channels;
    this._loop = { start: 0, end: duration, enabled: false };
    const info = { duration, sampleRate, channels, sourceChannels };
    this._emit("loaded", info);
    return info;
  }

  _setPeaks(peaks, sampleRate) {
    this._peaks = peaks;
    this._peaksPerSecond = peaks ? sampleRate / PEAK_HOP : 0;
  }

  _disconnectOutput() {
    this.focusChain?.disconnect();
    this.output?.disconnect();
  }

  _emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }
}

// ── The worklet engine ───────────────────────────────────────────────────────

export function stretchWorkletUrl() {
  return new URL("worklets/stretch/stretch-worklet.js", document.baseURI).href;
}

// Why the worklet engine could not start. code: "unsupported" (no AudioWorklet), "blocked" (WebAssembly
// refused, or a Chromium older than MIN_CHROMIUM, where OpenStand's CSP refuses it) or "failed" (anything else).
// A fallback player keeps it as fallbackCause.
export class EngineStartError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "EngineStartError";
    this.code = code;
  }
}

// The page's half of the worklet engine. It speaks the message protocol of signalsmith-stretch 1.3.2's
// processor, which OpenStand's subclass keeps: calls go out as [id, method, ...args] and come back as
// [id, result]; the processor also sends ["time", seconds] while playing, ["ready", methods] once its
// WebAssembly runs and, OpenStand's addition, ["error", message] when WebAssembly is refused. The package's
// own main-thread factory is not used: it would add a second copy of the WebAssembly to the page's bundle,
// and it waits for "ready" with no way out, so a refused or crashed engine could only be timed out.
export class StretchEngine {
  constructor(context, node) {
    this.context = context;
    this.node = node;
    this.latency = 0;
    this.failed = false;
    this.closed = false;
    this.ontime = null;
    this.onfailure = null;
    this._nextId = 0;
    this._pending = new Map();
    this._starting = null;
    node.port.onmessage = (event) => this._receive(event.data);
    node.onprocessorerror = () => this._fail(new EngineStartError("failed", "The audio processor stopped."));
  }

  // Resolves once the processor's WebAssembly runs; rejects with an EngineStartError.
  ready(timeoutMs) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this._fail(new EngineStartError("failed", "The audio engine did not start in time.")), timeoutMs);
      const settle = (fn) => (value) => {
        clearTimeout(timer);
        this._starting = null;
        fn(value);
      };
      this._starting = { resolve: settle(resolve), reject: settle(reject) };
    });
  }

  // A call whose answer is not needed.
  send(method, ...args) {
    if (!this.failed && !this.closed) this.node.port.postMessage([this._nextId++, method, ...args]);
  }

  call(method, args = [], transfer = []) {
    if (this.failed || this.closed) return Promise.reject(new Error(ENGINE_STOPPED_MESSAGE));
    return new Promise((resolve, reject) => {
      const id = this._nextId++;
      this._pending.set(id, { resolve, reject });
      this.node.port.postMessage([id, method, ...args], transfer);
    });
  }

  // Ends the processor once context time `at` is heard (process() then returns false, so the node can be
  // collected with its WebAssembly memory, which cannot shrink while it lives). dropBuffers hands the stored
  // audio back at once; its answer also shows that the release arrived, so the port can close.
  release(at) {
    this.send("schedule", { active: false, release: true, output: at, outputTime: this.context.currentTime });
    const timer = setTimeout(() => this.close(), RELEASE_WAIT_MS);
    const done = () => {
      clearTimeout(timer);
      this.close();
    };
    this.call("dropBuffers").then(done, done);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.ontime = this.onfailure = null;
    this.node.port.onmessage = null;
    this.node.onprocessorerror = null;
    this.node.port.close();
    this._rejectPending(new Error(ENGINE_STOPPED_MESSAGE));
  }

  _receive(data) {
    if (!Array.isArray(data)) return;
    const [id, value] = data;
    if (id === "time") this.ontime?.(value);
    else if (id === "ready") this._starting?.resolve();
    else if (id === "error") this._fail(new EngineStartError("blocked", errorText(value)));
    else {
      const call = this._pending.get(id);
      if (!call) return;
      this._pending.delete(id);
      call.resolve(value);
    }
  }

  _rejectPending(error) {
    for (const call of this._pending.values()) call.reject(error);
    this._pending.clear();
  }

  _fail(error) {
    if (this.failed || this.closed) return;
    this.failed = true;
    this._rejectPending(error);
    if (this._starting) {
      this._starting.reject(error);
      this.close();
    } else {
      this.onfailure?.(error);
    }
  }
}

const workletModules = new WeakMap(); // AudioContext → Map(url → addModule promise), failures included

// Starts the worklet engine on `context`, or rejects with an EngineStartError saying why it cannot run here.
export async function startStretchEngine(context, { workletUrl, splitComputation = false, timeoutMs = ENGINE_TIMEOUT_MS } = {}) {
  if (!context?.audioWorklet || typeof globalThis.AudioWorkletNode !== "function") {
    throw new EngineStartError("unsupported", "This browser has no AudioWorklet.");
  }
  const chromium = chromiumVersion();
  if (chromium !== null && chromium < MIN_CHROMIUM) {
    throw new EngineStartError("blocked", `WebAssembly needs Chromium ${MIN_CHROMIUM} or later here; this is Chromium ${chromium}.`);
  }
  const url = workletUrl || stretchWorkletUrl();
  let modules = workletModules.get(context);
  if (!modules) workletModules.set(context, (modules = new Map()));
  if (!modules.has(url)) modules.set(url, context.audioWorklet.addModule(url));
  let node;
  try {
    await modules.get(url);
    node = new globalThis.AudioWorkletNode(context, "signalsmith-stretch", NODE_OPTIONS);
  } catch (error) {
    throw new EngineStartError("failed", errorText(error));
  }
  const engine = new StretchEngine(context, node);
  await engine.ready(timeoutMs);
  try {
    if (splitComputation) await engine.call("configure", [SPLIT_CONFIG]);
    engine.latency = await engine.call("latency");
    await engine.call("setUpdateInterval", [UPDATE_INTERVAL]);
  } catch (error) {
    engine.close();
    throw error instanceof EngineStartError ? error : new EngineStartError("failed", errorText(error));
  }
  return engine;
}

// Why key change is missing, for the Tone popover or the key control's title.
export function fallbackReason(cause) {
  if (cause === "failed") return "The key-change engine didn't start. Speed and loops still work.";
  return isAndroid()
    ? "Update Android System WebView to change the key. Speed and loops still work."
    : "Key change isn't available in this browser. Speed and loops still work.";
}

// A Recording player on `context` (OpenStand's shared AudioContext): the worklet engine when it starts here,
// else the <audio> element player. options: destination (default context.destination), volume (0..1),
// workletUrl (default worklets/stretch/stretch-worklet.js beside the page), splitComputation (default: on
// Android), timeoutMs (engine start, default 8 s). It does not reject for want of an engine: the fallback
// player says why in fallbackCause and fallbackReason.
export async function createRecordingPlayer(context, options = {}) {
  const { workletUrl, splitComputation = isAndroid(), timeoutMs, ...playerOptions } = options;
  let engine;
  try {
    engine = await startStretchEngine(context, { workletUrl, splitComputation, timeoutMs });
  } catch (error) {
    const cause = error instanceof EngineStartError ? error.code : "failed";
    const { MediaElementRecordingPlayer } = await import("./recording-fallback.js");
    return new MediaElementRecordingPlayer(context, { ...playerOptions, fallbackCause: cause, fallbackReason: fallbackReason(cause) });
  }
  return new RecordingPlayer(context, engine, playerOptions);
}

// ── The worklet player ───────────────────────────────────────────────────────

export class RecordingPlayer extends RecordingPlayerBase {
  constructor(context, engine, options = {}) {
    super(context, options);
    this.engine = "worklet";
    this.capabilities = Object.freeze({ key: true, cents: true, exactLoop: true, focus: true, eq: true });
    this.latency = engine.latency; // stretcher input + output latency (s)
    this._stretch = engine;
    this.fade = context.createGain(); // click-free start, stop and jumps
    this.fade.gain.value = 0;
    this.fade.connect(this.focusChain.input);
    engine.node.connect(this.fade);
    engine.ontime = () => this._onEngineTime();
    engine.onfailure = () => this._onEngineFailure();
    this._paused = true;
    this._failed = false;
    this._position = 0; // file seconds while paused
    this._seg = null; // mirror of the worklet time map: the latest scheduled segment
    this._prev = null; // the segment in effect before _seg.output
    this._loopMark = { seg: null, k: 0 }; // loop iteration last seen, per time-map segment
  }

  get paused() {
    return this._paused;
  }

  // The file position being heard now, in seconds. Exact, and cheap enough to poll from requestAnimationFrame.
  get currentTime() {
    if (this._paused || !this._seg) return this._position;
    return this._positionAt(this.context.currentTime);
  }

  async play() {
    if (this.disposed || this._failed || !this._duration || !this._paused) return;
    const token = ++this._playToken;
    if (this.context.state === "suspended") await this.context.resume();
    if (token !== this._playToken || this.disposed || this._failed || !this._paused || !this._duration) return;
    if (this._loop.enabled && (this._position < this._loop.start || this._position >= this._loop.end)) this._position = this._loop.start;
    if (!this._loop.enabled && this._position >= this._duration - 0.05) this._position = 0;
    this._paused = false;
    this._loopCount = 0;
    this._loopMark = { seg: null, k: 0 };
    this._prev = null;
    this._seg = null;
    this._land("start", this._schedule(this._position));
    this._emit("play", { time: this._position });
  }

  pause() {
    this._playToken++;
    if (this._paused) return;
    this._stop();
    this._emit("pause", { time: this._position });
  }

  seek(seconds) {
    if (this.disposed || !this._duration || !Number.isFinite(seconds)) return;
    const t = clamp(seconds, 0, this._duration);
    if (this._loop.enabled && (t < this._loop.start || t >= this._loop.end)) {
      this._loop = { ...this._loop, enabled: false };
      this._emit("loopchange", this.loop);
    }
    if (this._paused) this._position = t;
    else this._land("jump", this._schedule(t));
    this._emit("timeupdate", { time: t, seeked: true });
  }

  setLoop(start, end, enabled = true) {
    if (this.disposed) return;
    const range = normaliseLoop(start, end, this._duration);
    if (!range) return;
    const here = this._headAt(this.context.currentTime);
    this._loop = { ...range, enabled: Boolean(enabled) };
    this._loopCount = 0;
    const outside = this._loop.enabled && (here < range.start || here >= range.end);
    if (this._paused) {
      if (outside) this._position = range.start;
    } else if (outside) {
      this._land("jump", this._schedule(range.start));
    } else {
      this._schedule();
    }
    this._emit("loopchange", this.loop);
  }

  setLoopEnabled(enabled) {
    if (this.disposed || this._loop.enabled === Boolean(enabled) || !this._duration) return;
    if (enabled) return this.setLoop(this._loop.start, this._loop.end, true);
    this._loop = { ...this._loop, enabled: false };
    if (!this._paused) this._schedule(); // continue from where the looping segment will be
    this._emit("loopchange", this.loop);
  }

  dispose() {
    if (this.disposed) return;
    const fading = !this._paused;
    this.pause();
    this.disposed = true;
    this._loadToken++;
    this._stretch.release(this.context.currentTime + (fading ? FADE : 0));
    const disconnect = () => {
      this._stretch.node.disconnect();
      this.fade.disconnect();
      this._disconnectOutput();
    };
    // A playing recording fades out first (pause() started the fade): cutting it off would click.
    if (fading) setTimeout(disconnect, (FADE + 0.05) * 1000);
    else disconnect();
    this._setPeaks(null, 0);
  }

  // ── internals

  async _load(source, { mono = "auto" }, { current, label, progress }) {
    if (this._failed) throw new RecordingError("engine", ENGINE_STOPPED_MESSAGE);
    progress("reading");
    if (typeof Blob !== "undefined" && source instanceof Blob) refuseOverlong(await probeDuration(source), label, this.context.sampleRate);
    if (!current()) return null;
    const bytes = await readBytes(source, label);
    if (!current()) return null;
    progress("decoding");
    const audio = await decodeRecording(this.context, bytes, label);
    if (!current()) return null;
    const toMono = mono === "auto" ? audio.duration > monoAfterSeconds(audio.sampleRate) : Boolean(mono);
    const channels = toMono ? 1 : Math.min(2, audio.numberOfChannels);
    const peaks = computePeaks(audio);
    try {
      await this._sendAudio(audio, channels, current, progress);
    } catch {
      throw new RecordingError("engine", ENGINE_STOPPED_MESSAGE);
    }
    return { duration: audio.duration, sampleRate: audio.sampleRate, channels, sourceChannels: audio.numberOfChannels, peaks };
  }

  // Forgets the loaded audio: the worklet stops reading it and hands it back, before a new file is decoded.
  _clearSource() {
    this._position = 0;
    const now = this.context.currentTime;
    this._stretch.send("schedule", { active: false, output: now, outputTime: now });
    this._stretch.send("dropBuffers");
  }

  // Copies the decoded audio out in chunks and transfers each to the worklet, so no second full copy stays
  // on this thread. With `channels` 1 it mixes the recording down to mono.
  async _sendAudio(audio, channels, current, progress) {
    const engine = this._stretch;
    const sources = Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c));
    const mix = channels === 1 && sources.length > 1;
    progress("preparing", 0);
    for (let offset = 0; offset < audio.length; offset += CHUNK_FRAMES) {
      if (!current()) return;
      const frames = Math.min(CHUNK_FRAMES, audio.length - offset);
      const chunk = [];
      for (let c = 0; c < channels; c++) {
        const data = new Float32Array(frames);
        if (mix) {
          for (const channel of sources) {
            const part = channel.subarray(offset, offset + frames);
            for (let i = 0; i < frames; i++) data[i] += part[i];
          }
          const scale = 1 / sources.length;
          for (let i = 0; i < frames; i++) data[i] *= scale;
        } else {
          data.set(sources[c].subarray(offset, offset + frames));
        }
        chunk.push(data);
      }
      await engine.call("addBuffers", [chunk], chunk.map((data) => data.buffer));
      progress("preparing", (offset + frames) / audio.length);
    }
  }

  _applySettings(atWrap = false) {
    if (this._paused) return;
    if (!atWrap || !this._scheduleAtWrap()) this._schedule();
  }

  _segmentAt(t) {
    if (this._seg && t >= this._seg.output) return this._seg;
    return this._prev || this._seg;
  }

  _positionAt(t) {
    return positionIn(this._segmentAt(t), t, this._position, this._duration);
  }

  // The latest segment while it has not started: the next change replaces it rather than following it.
  _pendingAt(now) {
    return this._seg && this._seg.output >= now ? this._seg : null;
  }

  // Where the play head is going: the target of a start or jump that has not landed yet (the old audio plays
  // until then), else the position being heard.
  _headAt(now) {
    const pending = this._pendingAt(now);
    return pending?.landing ? pending.input : this._positionAt(now);
  }

  // Every change becomes a new time-map segment that starts once the stretcher latency has passed, so audio
  // already in flight is not cut. A segment that has not started yet is replaced: the worklet drops scheduled
  // segments that start at or after outputTime, and the one before plays on until the new one starts. So a
  // replaced start or jump keeps its target and its fade (a seek followed at once by a speed change still
  // lands where the seek asked), and any other change carries on from the audio still playing. With `input`
  // omitted the new segment carries on from where the play head will be when it starts.
  _schedule(input) {
    const now = this.context.currentTime;
    const output = now + this.latency + START_MARGIN;
    const pending = this._pendingAt(now);
    if (this._seg && !pending) this._prev = this._seg;
    const from = input ?? (pending?.landing ? pending.input : positionIn(this._prev, output, this._position, this._duration));
    this._addSegment(now, output, from);
    if (pending?.landing) this._land(pending.landing, output);
    return output;
  }

  // setRate's atWrap: schedules the current settings from the loop's next wrap that is far enough ahead,
  // starting at loopEnd, which plays as loopStart, so the worklet reads the loop as wrapped, as at any wrap.
  // False when there is no loop, or when a start, a jump or another change is still to be heard: the worklet
  // holds one scheduled segment, so waiting would cancel that change, and the caller applies everything now.
  _scheduleAtWrap() {
    const now = this.context.currentTime;
    const earliest = now + this.latency + START_MARGIN;
    const pending = this._pendingAt(now);
    // An earlier wrap change can be replaced while its wrap is still beyond the latency; no other change can.
    if (pending && !(pending.wrapsBefore !== undefined && pending.output >= earliest)) return false;
    const base = pending ? this._prev : this._seg;
    const wrap = this._loop.enabled && base ? nextWrap(base, earliest) : null;
    if (!wrap) return false;
    if (!pending) this._prev = this._seg;
    this._addSegment(now, wrap.output, this._loop.end, wrap.wraps);
    return true;
  }

  // Sends a segment with the current settings to the worklet and keeps its mirror as the latest segment.
  // wrapsBefore: for a segment that starts on a wrap, the times the one before it wrapped until then.
  _addSegment(now, output, input, wrapsBefore) {
    const loopStart = this._loop.enabled ? this._loop.start : 0;
    const loopEnd = this._loop.enabled ? this._loop.end : 0;
    const semitones = this._semitones + this._cents / 100;
    this._stretch.send("schedule", { active: true, output, outputTime: now, input, rate: this._rate, semitones, loopStart, loopEnd });
    this._seg = { output, input, rate: this._rate, loopStart, loopEnd, landing: null, wrapsBefore };
  }

  // The fade for a segment that starts the sound ("start") or moves the play head ("jump") at time `at`.
  _land(kind, at) {
    this._seg.landing = kind;
    if (kind === "start") this._fadeIn(at);
    else this._jump(at);
  }

  _fadeIn(at) {
    const g = this.fade.gain;
    const now = this.context.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, Math.min(at, now + FADE));
    g.setValueAtTime(0, at);
    g.linearRampToValueAtTime(1, at + FADE);
  }

  _fadeOut(now) {
    const g = this.fade.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + FADE);
  }

  // A short gap around a jump of the play head: the old audio fades out just before `at`, the new audio fades
  // in once the stretcher has settled on it.
  _jump(at) {
    const g = this.fade.gain;
    const now = this.context.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.setValueAtTime(g.value, Math.max(now, at - FADE));
    g.linearRampToValueAtTime(0, at);
    g.setValueAtTime(0, at + JUMP_GAP);
    g.linearRampToValueAtTime(1, at + JUMP_GAP + FADE);
  }

  // Stops the sound, keeping where the play head is to resume from: the position being heard now, or the
  // target of a seek (or a loop's jump) that has not landed yet, which the stop cancels in the worklet.
  _stop() {
    const now = this.context.currentTime;
    this._position = this._headAt(now);
    this._paused = true;
    this._fadeOut(now);
    // The stretcher (~60 ms) rings out under the fade; then the worklet stops calling the WebAssembly.
    this._stretch.send("schedule", { active: false, output: now + FADE, outputTime: now });
    this._seg = this._prev = null;
  }

  _onEngineTime() {
    if (this._paused || this.disposed) return;
    const now = this.context.currentTime;
    const seg = this._segmentAt(now);
    const t = positionIn(seg, now, this._position, this._duration);
    // Count wraps from the time map, not from backward steps of the position (a seek or a jump into a new
    // loop would look like a wrap). When a new segment (rate, key or loop change) has taken over since the last
    // message, the wraps are the old segment's until the new one started plus the new one's own. A segment
    // that starts on a wrap (setRate's atWrap) counts that wrap itself and carries the old segment's count.
    const k = loopIteration(seg, now);
    const mark = this._loopMark;
    const before = seg?.wrapsBefore ?? loopIteration(mark.seg, seg?.output);
    const wraps = seg === mark.seg ? k - mark.k : Math.max(0, before - mark.k) + k;
    if (wraps > 0) {
      this._loopCount += wraps;
      this._emit("loop", { count: this._loopCount });
    }
    this._loopMark = { seg, k };
    // The old audio can run out while a seek is still to land; the seek, not the end, decides.
    if (!this._loop.enabled && t >= this._duration && !this._pendingAt(now)?.landing) {
      this.pause();
      this._position = this._duration;
      this._emit("ended", { time: this._duration });
      return;
    }
    this._emit("timeupdate", { time: t });
  }

  _onEngineFailure() {
    if (this.disposed) return;
    this._failed = true;
    this._playToken++;
    if (!this._paused) {
      this._stop();
      this._emit("pause", { time: this._position });
    }
    this._emit("error", { message: ENGINE_STOPPED_MESSAGE });
  }
}
