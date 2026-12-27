import { samples, sampleFiles, playableRange } from './samples.js';

const releaseSeconds = { piano: 0.13, violin: 0.1, accordion: 0.11, vocal: 0.14, guitar: 0.14, bouzouki: 0.13, bass: 0.07 };
// Every bank file peaks near -1.2 dBFS (accordion.flac and vocal.flac were re-levelled by +17.9 / +18.5 dB
// to match the others). Vocal and Accordion sit about 3.5 dB under the piano accompaniment on a vocal staff,
// close to where Piano itself sits on that staff, so the sung line stays clearly audible.
const levels = { piano: 0.53, violin: 0.30, accordion: 0.80, vocal: 0.80, guitar: 0.52, bouzouki: 0.55, bass: 0.45, drums: 0.48 };
const drumAliases = new Map([
  [35, 36], [39, 40], [43, 41], [45, 48], [47, 48], [50, 48],
  [52, 49], [55, 49], [57, 49], [59, 51],
]);
const drumTuning = new Map([[43, 2], [45, -4], [47, -2], [50, 2], [52, -3], [55, 5], [57, 2], [59, -2]]);

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function closestSample(bank, pitch) {
  return bank.reduce((best, sample) =>
    Math.abs(sample.midi - pitch) < Math.abs(best.midi - pitch) ? sample : best);
}

// The recording a pitched note is played from, and how far it is transposed. A note outside the
// instrument's real range (playableRange) is played one or more octaves inside it, as a player would,
// instead of stretching the nearest recording out of shape (the bouzouki bank only spans C4–C5).
export function bankNote(kind, midiPitch) {
  let pitch = midiPitch;
  const range = playableRange[kind];
  if (range) {
    if (pitch > range[1]) pitch -= 12 * Math.ceil((pitch - range[1]) / 12);
    if (pitch < range[0]) pitch += 12 * Math.ceil((range[0] - pitch) / 12);
  }
  const sample = closestSample(samples[kind], pitch);
  return { sample, pitch, shift: pitch - sample.midi };
}

const bankFile = (kind) => sampleFiles[kind] || kind + '.mp3';

// Rebuilds a sustain loop on the decoded audio so the wrap from loopEnd back to loopStart is seamless,
// whatever the decoder did: MP3 frames smear the hard cut the violin bank has at its loop ends, which
// clicked on every wrap. The end is pulled back clear of that cut (guard), moved to where the waveform
// best matches the run-in to loopStart (search, compared over `match`), and the last `fade` seconds
// before it are crossfaded into that run-in. The frames just past the new end continue the loop start,
// for the resampler's look-ahead. `channels` are the buffer's Float32Arrays (changed in place).
// Returns the loop points in seconds, on the buffer's own sample grid.
export function seamlessLoop(channels, sampleRate, sample, { guard = 0.02, search = 0.05, match = 0.03, fade = 0.1 } = {}) {
  const x = channels[0];
  const first = Math.ceil(sample.offset * sampleRate);
  const start = Math.round(sample.loopStart * sampleRate);
  const latest = Math.min(Math.round(sample.loopEnd * sampleRate), x.length - 64) - Math.round(guard * sampleRate);
  const window = Math.max(1, Math.round(match * sampleRate));
  const earliest = latest - Math.round(search * sampleRate);
  const blend = Math.min(Math.round(fade * sampleRate), start - first);
  if (!(blend > 0 && start - window >= first && earliest - blend > start)) {
    return { loopStart: sample.loopStart, loopEnd: sample.loopEnd };
  }
  let end = latest;
  let best = Infinity;
  for (let candidate = earliest; candidate <= latest; candidate++) {
    let difference = 0;
    let energy = 0;
    for (let k = 1; k <= window; k++) {
      const a = x[candidate - k];
      const b = x[start - k];
      difference += (a - b) * (a - b);
      energy += a * a + b * b;
    }
    const error = difference / (energy || 1e-12);
    if (error < best) {
      best = error;
      end = candidate;
    }
  }
  for (const data of channels) {
    for (let i = 0; i < blend; i++) {
      const weight = 0.5 - 0.5 * Math.cos((Math.PI * (i + 1)) / blend);
      data[end - blend + i] = data[end - blend + i] * (1 - weight) + data[start - blend + i] * weight;
    }
    for (let i = 0; i < 64; i++) data[end + i] = data[start + i];
  }
  return { loopStart: start / sampleRate, loopEnd: end / sampleRate };
}

// The soft ceiling after the compressor. The compressor (soft knee, ratio 5) evens out loud passages but
// lets the odd peak through above full scale, where the sound card would clip it: a choir score with its
// vocal staves on Accordion or Vocal, at full volume. The ceiling passes everything up to `threshold`
// (-1.4 dBFS) unchanged and bends the rare louder samples smoothly toward `limit`, which they never reach.
// It is a WaveShaperNode fed with the signal divided by `headroom`, so it covers peaks up to +12 dBFS.
export const outputCeiling = { threshold: 0.85, limit: 0.98, headroom: 4 };

export function ceilingCurve(length = 8193, { threshold, limit, headroom } = outputCeiling) {
  const curve = new Float32Array(length);
  const bend = limit - threshold;
  for (let i = 0; i < length; i++) {
    const x = headroom * ((2 * i) / (length - 1) - 1);
    const size = Math.abs(x);
    curve[i] = Math.sign(x) * (size <= threshold ? size : threshold + bend * Math.tanh((size - threshold) / bend));
  }
  return curve;
}

// Every sound's way out: `input` (the master volume) -> compressor -> ceiling -> `destination`.
export function connectOutput(context, input, destination) {
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.knee.value = 10;
  limiter.ratio.value = 5;
  limiter.attack.value = 0.004;
  limiter.release.value = 0.12;
  const scale = context.createGain();
  scale.gain.value = 1 / outputCeiling.headroom;
  const ceiling = context.createWaveShaper();
  ceiling.curve = ceilingCurve();
  ceiling.oversample = 'none';
  input.connect(limiter);
  limiter.connect(scale);
  scale.connect(ceiling);
  ceiling.connect(destination);
  return { limiter, ceiling };
}

export class PracticeAudio {
  constructor() {
    this.context = null;
    this.buffers = new Map();
    this.loops = new Map();
    this.voices = new Set();
    this.volume = 0.85;
  }

  // Runs once per decoded bank, before any note uses it. Lossless banks (FLAC) keep the crossfaded
  // sustain loops they were built with; a lossy bank's loops are rebuilt on the decoded audio.
  prepare(kind, buffer) {
    if (!/\.(flac|wav)$/i.test(bankFile(kind))) {
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
      for (const sample of samples[kind] || []) {
        if (sample.loopEnd !== undefined) this.loops.set(sample, seamlessLoop(channels, buffer.sampleRate, sample));
      }
    }
    this.buffers.set(kind, buffer);
  }

  get now() {
    return this.context?.currentTime ?? 0;
  }

  // The app's one AudioContext, created on first use together with the synth's output (master volume,
  // compressor, ceiling). A Recording player is made on this context, so the recording, the metronome and
  // the instruments share one clock, but it connects its own gain straight to context.destination: a mastered
  // recording must not go through the synth's compressor and ceiling. The context may still be suspended;
  // start() resumes it, from the user's gesture.
  ensureContext() {
    if (!this.context) {
      const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Audio) throw new Error('This browser does not support audio playback.');
      this.context = new Audio({ latencyHint: 'interactive' });
      this.master = this.context.createGain();
      this.master.gain.value = this.volume;
      connectOutput(this.context, this.master, this.context.destination);
    }
    return this.context;
  }

  // Call directly from the Play or audition gesture to unlock mobile audio.
  async start() {
    this.ensureContext();
    if (this.context.state !== 'running') await this.context.resume();
    if (!this.loading) {
      this.loading = Promise.all(Object.keys(samples).map(async (kind) => {
        if (this.buffers.has(kind)) return;
        const url = new URL('sounds/' + bankFile(kind), document.baseURI);
        const response = await fetch(url);
        if (!response.ok) throw new Error('Could not load the ' + kind + ' sound.');
        const buffer = await this.context.decodeAudioData(await response.arrayBuffer());
        this.prepare(kind, buffer);
      })).catch((error) => {
        this.loading = null;
        throw error;
      });
    }
    await this.loading;
  }

  setVolume(value) {
    if (!Number.isFinite(value)) return;
    this.volume = clamp(value, 0, 1);
    if (this.master) this.master.gain.setTargetAtTime(this.volume, this.now, 0.009);
  }

  track(source, envelope, when, end, isOpenHat = false) {
    // A separate gate can silence a scheduled note without disturbing its attack or release.
    const gate = this.context.createGain();
    source.connect(envelope);
    envelope.connect(gate);
    gate.connect(this.master);
    const voice = { source, gate, when, isOpenHat };
    this.voices.add(voice);
    source.onended = () => {
      source.disconnect();
      envelope.disconnect();
      gate.disconnect();
      this.voices.delete(voice);
    };
    source.stop(end);
  }

  fadeVoice(voice, when) {
    if (voice.cutoff !== undefined && voice.cutoff <= when) return;
    voice.cutoff = when;
    voice.gate.gain.cancelScheduledValues(when);
    voice.gate.gain.setValueAtTime(1, when);
    voice.gate.gain.linearRampToValueAtTime(0, when + 0.009);
    voice.source.stop(when + 0.01);
  }

  stop() {
    const now = this.now;
    for (const voice of this.voices) this.fadeVoice(voice, now);
  }

  note(instrument, midiPitch, when, durationSeconds, velocity = 0.8) {
    if (!this.context || !Number.isFinite(midiPitch) || !(durationSeconds > 0) || !(velocity > 0)) return;
    const kind = Object.hasOwn(samples, instrument) ? instrument : 'piano';
    const buffer = this.buffers.get(kind);
    if (!buffer) return;

    const start = Math.max(this.now, when);
    const drum = kind === 'drums';
    const key = Math.round(midiPitch);
    const { sample, shift } = drum
      ? { sample: closestSample(samples.drums, drumAliases.get(key) ?? key), shift: drumTuning.get(key) ?? 0 }
      : bankNote(kind, midiPitch);
    const rate = 2 ** (shift / 12);
    const held = kind === 'violin' || kind === 'accordion' || kind === 'vocal';
    const ring = drum ? Math.min(0.4, sample.length / rate) : releaseSeconds[kind];
    const length = held ? durationSeconds + ring : Math.min(durationSeconds + ring, sample.length / rate);
    const end = start + length;
    if (drum && [42, 44].includes(key)) {
      for (const voice of this.voices) {
        if (voice.isOpenHat && voice.when <= start) this.fadeVoice(voice, start);
      }
    }
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    if (held) {
      const loop = this.loops.get(sample) || sample;
      source.loop = true;
      source.loopStart = loop.loopStart;
      source.loopEnd = loop.loopEnd;
    }
    const gain = this.context.createGain();
    const peak = levels[kind] * clamp(velocity, 0, 1) ** 1.3;
    const attackEnd = start + Math.min(0.003, length * 0.15);
    const releaseStart = Math.max(attackEnd, drum ? end - Math.min(0.025, length * 0.2) : Math.min(start + durationSeconds, end - 0.004));
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(peak, attackEnd);
    gain.gain.setValueAtTime(peak, releaseStart);
    gain.gain.linearRampToValueAtTime(0, end);
    source.start(start, sample.offset);
    this.track(source, gain, start, end, drum && key === 46);
  }

  // accented: 2 (or true) = bar line, 1 = start of a beat group, 0 (or false) = plain pulse.
  click(when, accented = false, countVoice = false) {
    if (!this.context) return;
    const level = accented === true ? 2 : Math.max(0, Math.min(2, Number(accented) || 0));
    const start = Math.max(this.now, when);
    const end = start + (countVoice ? 0.075 : 0.045);
    const source = this.context.createOscillator();
    source.type = countVoice ? 'triangle' : 'sine';
    source.frequency.value = countVoice ? (level ? 987.77 : 783.99) : [1120, 1360, 1620][level];
    const envelope = this.context.createGain();
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime([0.2, 0.24, 0.28][level], start + 0.003);
    envelope.gain.exponentialRampToValueAtTime(0.0001, end);
    source.start(start);
    this.track(source, envelope, start, end);
  }

  async audition(instrument, midiPitch, durationSeconds = 1.1) {
    await this.start();
    this.note(instrument, midiPitch, this.now + 0.01, durationSeconds, 0.82);
  }
}
