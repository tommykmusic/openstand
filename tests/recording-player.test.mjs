// The Recording players with Web Audio, the worklet and the <audio> element replaced by fakes: what the
// worklet player schedules and reports, which player createRecordingPlayer makes and why, the <audio>
// element player, and the AudioContext they share with the synth.
import test, { afterEach, before, after } from "node:test";
import assert from "node:assert/strict";
import { resolveObjectURL } from "node:buffer";
import {
  ENGINE_STOPPED_MESSAGE,
  EngineStartError,
  RecordingError,
  RecordingPlayer,
  createRecordingPlayer,
  startStretchEngine,
} from "../src/audio/recording.js";
import { MEDIA_STOPPED_MESSAGE, MediaElementRecordingPlayer } from "../src/audio/recording-fallback.js";
import { PracticeAudio } from "../src/audio/player.js";
import { toneDb, tonePeakDb } from "../src/youtube-pitch/frame/tone-chain.js";

const close = (actual, expected, epsilon = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} is not within ${epsilon} of ${expected}`);

// ── Fake Web Audio ───────────────────────────────────────────────────────────

class FakeParam {
  constructor(value) {
    this.value = value;
    this.events = [];
  }
  cancelScheduledValues(t) {
    this.events.push(["cancel", t]);
  }
  setValueAtTime(v, t) {
    this.events.push(["set", v, t]);
  }
  linearRampToValueAtTime(v, t) {
    this.events.push(["ramp", v, t]);
  }
  setTargetAtTime(v, t, c) {
    this.events.push(["target", v, t, c]);
  }
  last(kind) {
    return this.events.filter(([k]) => k === kind).at(-1);
  }
}

class FakeNode {
  constructor(kind, params = {}) {
    this.kind = kind;
    this.outputs = new Set();
    Object.assign(this, params);
  }
  connect(node) {
    this.outputs.add(node);
    return node;
  }
  disconnect() {
    this.outputs.clear();
  }
}

const text = (value) => new TextEncoder().encode(value).buffer;

// An AudioContext whose decodeAudioData looks the file's text up in `library` (an AudioBuffer-like object,
// an Error to throw, or a promise of either).
class FakeContext {
  constructor({ sampleRate = 48000, library = {} } = {}) {
    this.sampleRate = sampleRate;
    this.currentTime = 0;
    this.state = "running";
    this.destination = new FakeNode("destination");
    this.library = new Map(Object.entries(library));
    this.decodes = 0;
  }
  createGain() {
    return new FakeNode("gain", { gain: new FakeParam(1) });
  }
  createBiquadFilter() {
    return new FakeNode("biquad", { type: "lowpass", frequency: new FakeParam(350), Q: new FakeParam(1), gain: new FakeParam(0) });
  }
  createDynamicsCompressor() {
    const params = Object.fromEntries(["threshold", "knee", "ratio", "attack", "release"].map((name) => [name, new FakeParam(0)]));
    return new FakeNode("compressor", params);
  }
  createWaveShaper() {
    return new FakeNode("waveshaper", { curve: null, oversample: "none" });
  }
  createMediaElementSource(media) {
    return new FakeNode("media", { mediaElement: media });
  }
  async resume() {
    this.state = "running";
  }
  async decodeAudioData(bytes) {
    this.decodes++;
    const entry = this.library.get(new TextDecoder().decode(bytes));
    if (entry === undefined) throw new Error("Unable to decode audio data");
    if (entry instanceof Error) throw entry;
    return entry;
  }
}

// An AudioBuffer-like recording: `channels` constant values, `seconds` long.
function recording(seconds, sampleRate, channels) {
  const length = Math.round(seconds * sampleRate);
  const data = channels.map((value) => new Float32Array(length).fill(value));
  return { sampleRate, length, duration: length / sampleRate, numberOfChannels: data.length, getChannelData: (c) => data[c] };
}

function deferred() {
  let resolve;
  const promise = new Promise((done) => (resolve = done));
  return { promise, resolve };
}

function record(target, types) {
  const log = [];
  for (const type of types) target.addEventListener(type, (event) => log.push([type, event.detail]));
  return log;
}

// The page's half of the worklet engine, as the worklet player sees it.
class FakeEngine {
  constructor() {
    this.latency = 0.12;
    this.node = new FakeNode("worklet");
    this.sent = [];
    this.calls = [];
    this.released = null;
    this.ontime = null;
    this.onfailure = null;
  }
  send(method, ...args) {
    this.sent.push([method, ...args]);
  }
  call(method, args = [], transfer = []) {
    this.calls.push({ method, args, transfer });
    return Promise.resolve();
  }
  release(at) {
    this.released = at;
  }
  schedules() {
    return this.sent.filter(([method]) => method === "schedule").map(([, segment]) => segment);
  }
  lastSchedule() {
    return this.schedules().at(-1);
  }
}

async function loadedPlayer({ seconds = 20, sampleRate = 1000, channels = [0.5, -0.5] } = {}) {
  const context = new FakeContext({ library: { take: recording(seconds, sampleRate, channels) } });
  const engine = new FakeEngine();
  const player = new RecordingPlayer(context, engine);
  await player.load(text("take"), { name: "take.wav" });
  return { context, engine, player };
}

// ── The worklet player ───────────────────────────────────────────────────────

test("load mixes a long recording down to mono and hands it to the worklet in transferred chunks", async () => {
  const context = new FakeContext({ library: { long: recording(600, 1000, [1, 0]) } }); // 10 minutes
  const engine = new FakeEngine();
  const player = new RecordingPlayer(context, engine);
  const events = record(player, ["loaded"]);
  const stages = [];
  const info = await player.load(text("long"), { onProgress: (p) => stages.push(p) });

  assert.deepEqual(info, { duration: 600, sampleRate: 1000, channels: 1, sourceChannels: 2 });
  assert.deepEqual(events, [["loaded", info]]);
  assert.deepEqual(engine.sent.slice(0, 2), [["schedule", { active: false, output: 0, outputTime: 0 }], ["dropBuffers"]], "the old audio goes first");
  const chunks = engine.calls.filter((c) => c.method === "addBuffers");
  assert.deepEqual(chunks.map((c) => c.args[0][0].length), [262144, 262144, 75712]);
  for (const { args, transfer } of chunks) {
    assert.equal(args[0].length, 1, "one channel");
    assert.deepEqual(transfer, [args[0][0].buffer], "transferred, not copied");
    assert.equal(args[0][0][1000], 0.5, "(left + right) / 2");
  }
  assert.deepEqual(stages.map((s) => s.stage), ["reading", "decoding", "preparing", "preparing", "preparing", "preparing"]);
  assert.equal(stages.at(-1).fraction, 1);
  assert.deepEqual(Array.from(player.peaks(3)), [1, 1, 1]);
  assert.equal(player.duration, 600);
});

test("a short recording stays stereo unless mono is asked for", async () => {
  const context = new FakeContext({ library: { short: recording(5, 1000, [0.25, -0.5]) } });
  const engine = new FakeEngine();
  const player = new RecordingPlayer(context, engine);
  const stereo = await player.load(text("short"));
  assert.equal(stereo.channels, 2);
  const [left, right] = engine.calls.find((c) => c.method === "addBuffers").args[0];
  assert.equal(left[0], 0.25);
  assert.equal(right[0], -0.5);
  engine.calls.length = 0;
  const mono = await player.load(text("short"), { mono: true });
  assert.equal(mono.channels, 1);
  assert.equal(engine.calls.find((c) => c.method === "addBuffers").args[0][0][0], -0.125);
});

test("a recording of 8 minutes stays stereo, and a longer one is mixed down to mono", async () => {
  const context = new FakeContext({ library: { eight: recording(480, 1000, [1, 0]), longer: recording(480.001, 1000, [1, 0]) } });
  const player = new RecordingPlayer(context, new FakeEngine());
  assert.equal((await player.load(text("eight"))).channels, 2);
  assert.equal((await player.load(text("longer"))).channels, 1);
});

test("a load replaced while it hands its audio to the worklet sends no more of it", async () => {
  const context = new FakeContext({ library: { long: recording(600, 1000, [0.5]), short: recording(4, 1000, [0.25]) } });
  const engine = new FakeEngine();
  const player = new RecordingPlayer(context, engine);
  let second = null;
  const first = player.load(text("long"), {
    onProgress: ({ stage, fraction }) => {
      if (stage === "preparing" && fraction > 0) second ??= player.load(text("short")); // after the first chunk
    },
  });
  assert.equal(await first, null);
  assert.equal((await second).duration, 4);
  const chunks = engine.calls.filter((c) => c.method === "addBuffers").map((c) => c.args[0][0].length);
  assert.deepEqual(chunks, [262144, 4000], "one chunk of the long file, then only the short one");
});

test("play() resumes a suspended context before it schedules anything", async () => {
  const { context, engine, player } = await loadedPlayer();
  const order = [];
  context.state = "suspended";
  context.resume = async () => {
    order.push("resume");
    await null;
    context.state = "running";
  };
  const send = engine.send.bind(engine);
  engine.send = (method, ...args) => {
    if (method === "schedule" && args[0].active) order.push(`schedule while ${context.state}`);
    send(method, ...args);
  };
  await player.play();
  assert.deepEqual(order, ["resume", "schedule while running"]);
});

test("play schedules the first segment once the stretcher latency has passed, and fades in there", async () => {
  const { context, engine, player } = await loadedPlayer();
  const events = record(player, ["play"]);
  context.currentTime = 1;
  await player.play();
  const segment = engine.lastSchedule();
  close(segment.output, 1.14);
  assert.deepEqual({ ...segment, output: 0 }, { active: true, output: 0, outputTime: 1, input: 0, rate: 1, semitones: 0, loopStart: 0, loopEnd: 0 });
  assert.deepEqual(events, [["play", { time: 0 }]]);
  assert.equal(player.playing, true);
  const fade = player.fade.gain;
  assert.deepEqual(fade.last("set"), ["set", 0, segment.output]);
  close(fade.last("ramp")[2], 1.148);
  context.currentTime = 1.1;
  assert.equal(player.currentTime, 0, "nothing heard before the segment starts");
  context.currentTime = 3.64;
  close(player.currentTime, 2.5);
});

test("a speed change carries on from where the play head will be when it lands", async () => {
  const { context, engine, player } = await loadedPlayer();
  await player.play(); // segment at 0.14 from 0
  context.currentTime = 1;
  player.setRate(0.5);
  const segment = engine.lastSchedule();
  close(segment.input, 1);
  close(segment.output, 1.14);
  assert.equal(segment.rate, 0.5);
  context.currentTime = 1.1;
  close(player.currentTime, 0.96, 1e-9); // the old segment until the new one starts
  context.currentTime = 2.14;
  close(player.currentTime, 1.5);
});

test("a seek followed at once by a speed change still lands where the seek asked", async () => {
  const { context, engine, player } = await loadedPlayer();
  await player.play();
  context.currentTime = 2;
  player.seek(10);
  context.currentTime = 2.05;
  player.setRate(0.75);
  const segment = engine.lastSchedule();
  assert.equal(segment.input, 10, "the seek's segment never played: the worklet dropped it, so its target carries over");
  close(segment.output, 2.19);
  const fade = player.fade.gain;
  close(fade.last("ramp")[2], 2.19 + 0.02 + 0.008, 1e-9); // the jump's fade moved with it
  context.currentTime = 2.1;
  close(player.currentTime, 1.96); // still the first segment
  context.currentTime = 3.19;
  close(player.currentTime, 10.75); // 10 + 1 s at 0.75x
});

test("changes closer together than the latency carry on from the audio still playing", async () => {
  const { context, engine, player } = await loadedPlayer();
  await player.play(); // from 0 at 0.14 s
  context.currentTime = 1;
  player.setRate(0.5); // from 1.14 s
  context.currentTime = 1.1;
  player.setRate(0.75); // before the 0.5x segment started: the worklet drops it and plays the first on
  const segment = engine.lastSchedule();
  close(segment.output, 1.24);
  close(segment.input, 1.1, 1e-9); // where the first segment is at 1.24 s, not where the dropped one would be (1.05)
  context.currentTime = 1.24 - 1e-6;
  close(player.currentTime, 1.1, 1e-5);
  context.currentTime = 1.24;
  close(player.currentTime, 1.1, 1e-9); // no step where the new segment takes over
  context.currentTime = 2.24;
  close(player.currentTime, 1.85);
});

test("a change made before play() is heard keeps the start and its fade-in", async () => {
  const { context, engine, player } = await loadedPlayer();
  player.seek(5);
  context.currentTime = 1;
  await player.play(); // from 5 at 1.14 s
  context.currentTime = 1.05;
  player.setSemitones(2);
  const segment = engine.lastSchedule();
  assert.deepEqual([segment.input, segment.semitones], [5, 2]);
  close(segment.output, 1.19);
  assert.deepEqual(player.fade.gain.last("set"), ["set", 0, segment.output], "the fade-in moved with it");
});

test("a seek or a loop's jump that is stopped before it lands resumes where it was sent", async () => {
  {
    const { context, engine, player } = await loadedPlayer();
    const events = record(player, ["timeupdate", "pause"]);
    await player.play();
    context.currentTime = 2; // playing at 1.86 s
    player.seek(10);
    player.pause(); // in the same task, before the jump lands at 2.14 s
    assert.deepEqual(events, [
      ["timeupdate", { time: 10, seeked: true }],
      ["pause", { time: 10 }],
    ]);
    assert.equal(player.currentTime, 10);
    await player.play();
    assert.equal(engine.lastSchedule().input, 10);
  }
  {
    const { context, player } = await loadedPlayer();
    await player.play();
    context.currentTime = 2;
    player.seek(10);
    context.currentTime = 2.1;
    player.pause();
    assert.equal(player.currentTime, 10, "100 ms later, still before it lands");
  }
  {
    const { context, player } = await loadedPlayer();
    await player.play();
    context.currentTime = 2;
    player.seek(10);
    context.currentTime = 2.5;
    player.pause();
    close(player.currentTime, 10.36, 1e-9); // landed at 2.14 s: the position heard
  }
  {
    const { context, player } = await loadedPlayer();
    await player.play();
    context.currentTime = 2;
    player.setLoop(12, 14); // the play head is outside: it jumps to 12
    player.pause();
    assert.equal(player.currentTime, 12);
    assert.deepEqual(player.loop, { start: 12, end: 14, enabled: true });
  }
  {
    const { context, engine, player } = await loadedPlayer();
    await player.play();
    context.currentTime = 2;
    player.seek(10);
    player.setLoop(9, 12); // the seek's target is inside the new loop: no jump back to 9
    assert.equal(engine.lastSchedule().input, 10);
  }
});

test("the end of the file does not stop a seek that is still to land", async () => {
  const { context, engine, player } = await loadedPlayer();
  const events = record(player, ["timeupdate", "pause", "ended"]);
  player.seek(19.5);
  await player.play(); // from 19.5 at 0.14 s: the file ends at 0.64 s
  context.currentTime = 0.6;
  player.seek(5); // lands at 0.74 s
  context.currentTime = 0.7;
  engine.ontime(0);
  assert.equal(player.playing, true);
  context.currentTime = 0.8;
  engine.ontime(0);
  assert.deepEqual(events.filter(([type]) => type === "pause" || type === "ended"), []);
  close(events.at(-1)[1].time, 5.06, 1e-9);
});

test("a loop jumps the play head into it and counts one loop event per pass", async () => {
  const { context, engine, player } = await loadedPlayer();
  const events = record(player, ["loop", "loopchange", "timeupdate"]);
  await player.play();
  context.currentTime = 1;
  player.setLoop(2, 3);
  const segment = engine.lastSchedule();
  assert.equal(segment.input, 2);
  assert.equal(segment.loopStart, 2);
  assert.equal(segment.loopEnd, 3);
  for (let i = 0; i <= 84; i++) {
    context.currentTime = 1 + i * 0.05;
    engine.ontime(0);
  }
  assert.deepEqual(events.filter(([type]) => type === "loop").map(([, d]) => d.count), [1, 2, 3, 4]);
  assert.deepEqual(events[0], ["loopchange", { start: 2, end: 3, enabled: true }]);
  const heard = events.filter(([type, d]) => type === "timeupdate" && d.time >= 2).map(([, d]) => d.time);
  assert.ok(heard.length > 70 && heard.every((t) => t >= 2 && t < 3), "inside the loop once it started");
});

test("every pass is counted, however the time messages fall around a change of speed or key", async () => {
  const { context, engine, player } = await loadedPlayer();
  const loops = record(player, ["loop"]);
  const message = (t) => {
    context.currentTime = t;
    engine.ontime(0);
  };
  await player.play();
  context.currentTime = 1;
  player.setLoop(2, 3); // heard from 1.14 s: 2 s on, one pass a second
  message(1.9);
  player.setRate(1.25); // from 2.04 s: 2.9 s on at 1.25x, so the loop wraps at 2.12 s
  message(2.15); // the new segment's first message comes after its wrap
  assert.deepEqual(loops, [["loop", { count: 1 }]]);
  message(2.8);
  player.setSemitones(1); // from 2.94 s; the segment before it wraps at 2.92 s, between two messages
  message(3);
  assert.deepEqual(loops.at(-1), ["loop", { count: 2 }]);
  for (let t = 3.05; t < 3.9; t += 0.05) message(t); // the next wrap is at 3.72 s
  assert.deepEqual(loops.map(([, d]) => d.count), [1, 2, 3]);
});

// A loop of 2–3 s heard from 1.14 s at full speed: it wraps at 2.14 s, 3.14 s, ...
async function loopingPlayer() {
  const { context, engine, player } = await loadedPlayer();
  const loops = record(player, ["loop"]);
  const message = (t) => {
    context.currentTime = t;
    engine.ontime(0);
  };
  await player.play();
  context.currentTime = 1;
  player.setLoop(2, 3);
  message(1.5);
  return { context, engine, player, loops, message };
}

test("a speed set for the wrap starts exactly where the loop next wraps, and that pass is counted once", async () => {
  const { context, engine, player, loops, message } = await loopingPlayer();
  player.setRate(0.5, { atWrap: true });
  assert.equal(player.rate, 0.5);
  const segment = engine.lastSchedule();
  // From loopEnd, which plays as loopStart: the worklet reads the loop as wrapped, as at any wrap.
  assert.deepEqual(
    { ...segment, output: 0 },
    { active: true, output: 0, outputTime: 1.5, input: 3, rate: 0.5, semitones: 0, loopStart: 2, loopEnd: 3 },
  );
  close(segment.output, 2.14);
  context.currentTime = 2.13;
  close(player.currentTime, 2.99); // the end of this pass, still at full speed
  context.currentTime = 3.14;
  close(player.currentTime, 2.5); // the next pass at half speed
  const counts = [];
  for (const t of [2.1, segment.output, 2.2, 3, 4.1, 4.2]) {
    message(t); // half speed wraps next at 4.14 s
    counts.push(loops.length);
  }
  assert.deepEqual(counts, [0, 0, 1, 1, 1, 2], "the wrap is counted after it starts, once");
  assert.deepEqual(loops.map(([, d]) => d.count), [1, 2]);
});

test("a speed for the wrap waits for a wrap far enough ahead to schedule", async () => {
  const { context, engine, player, loops, message } = await loopingPlayer();
  context.currentTime = 2.05; // the 2.14 s wrap is closer than the latency
  player.setRate(0.5, { atWrap: true });
  close(engine.lastSchedule().output, 3.14);
  for (const t of [2.1, 2.2, 3.1, 3.2, 5.1, 5.2]) message(t);
  assert.deepEqual(loops.map(([, d]) => d.count), [1, 2, 3], "2.14 s at full speed, then 3.14 s and 5.14 s");
});

test("a speed for the wrap applies at once without a loop, while paused, or with a change still to be heard", async () => {
  {
    const { context, engine, player } = await loadedPlayer();
    await player.play();
    context.currentTime = 1;
    player.setRate(0.5, { atWrap: true }); // no loop: no wrap to wait for
    const segment = engine.lastSchedule();
    close(segment.output, 1.14);
    close(segment.input, 1, 1e-9);
  }
  {
    const { engine, player } = await loadedPlayer();
    player.setRate(0.5, { atWrap: true });
    await player.play();
    assert.equal(engine.lastSchedule().rate, 0.5);
  }
  {
    const { context, engine, player } = await loadedPlayer();
    await player.play();
    context.currentTime = 1;
    player.setLoop(2, 3); // jumps to 2 at 1.14 s
    context.currentTime = 1.05;
    player.setRate(0.5, { atWrap: true }); // waiting would cancel the jump: it goes with it
    const segment = engine.lastSchedule();
    assert.deepEqual([segment.input, segment.rate], [2, 0.5]);
    close(segment.output, 1.19);
  }
  {
    const { context, engine, player } = await loopingPlayer();
    player.setSemitones(1); // from 1.64 s
    context.currentTime = 1.55;
    player.setRate(0.5, { atWrap: true }); // waiting would cancel the key change: it goes with it
    const segment = engine.lastSchedule();
    assert.deepEqual([segment.rate, segment.semitones], [0.5, 1]);
    close(segment.output, 1.69);
    close(segment.input, 2.55, 1e-9);
  }
});

test("a second speed for the wrap replaces the first, and another change before the wrap brings it forward", async () => {
  const { context, engine, player, loops, message } = await loopingPlayer();
  player.setRate(0.5, { atWrap: true });
  context.currentTime = 1.7;
  player.setRate(0.6, { atWrap: true });
  const replaced = engine.lastSchedule();
  assert.deepEqual([replaced.input, replaced.rate], [3, 0.6]);
  close(replaced.output, 2.14, 1e-9);
  context.currentTime = 1.8;
  player.setSemitones(2); // the waiting speed comes with it, from what is heard
  const now = engine.lastSchedule();
  assert.deepEqual([now.rate, now.semitones, now.loopStart, now.loopEnd], [0.6, 2, 2, 3]);
  close(now.output, 1.94);
  close(now.input, 2.8, 1e-9);
  for (const t of [1.9, 2.0, 2.3]) message(t); // at 0.6x from 2.8 s the loop wraps at 2.27 s
  assert.deepEqual(loops.map(([, d]) => d.count), [1]);
  context.currentTime = 2.35;
  player.setRate(1, { atWrap: true }); // for the next wrap, at 3.94 s
  close(engine.lastSchedule().output, 3.94, 1e-9);
  context.currentTime = 3.85; // that wrap is now closer than the latency: it cannot be replaced, so this applies now
  player.setRate(0.7, { atWrap: true });
  const late = engine.lastSchedule();
  close(late.output, 3.99);
  close(late.input, 2.03, 1e-9); // 0.6x from 2.8 s at 1.94 s, folded into the loop
});

test("a seek outside the loop turns the loop off; while paused, setLoop moves the start into it", async () => {
  const { player } = await loadedPlayer();
  const events = record(player, ["loopchange", "timeupdate"]);
  player.setLoop(5, 8);
  assert.equal(player.currentTime, 5);
  player.seek(12);
  assert.deepEqual(events.slice(1), [
    ["loopchange", { start: 5, end: 8, enabled: false }],
    ["timeupdate", { time: 12, seeked: true }],
  ]);
  assert.equal(player.currentTime, 12);
  player.setLoopEnabled(true);
  assert.deepEqual(player.loop, { start: 5, end: 8, enabled: true });
  assert.equal(player.currentTime, 5);
});

test("pause keeps the position being heard and stops the engine after the fade", async () => {
  const { context, engine, player } = await loadedPlayer();
  const events = record(player, ["pause"]);
  await player.play();
  context.currentTime = 3.14;
  player.pause();
  assert.deepEqual(events, [["pause", { time: 3 }]]);
  const stop = engine.lastSchedule();
  assert.equal(stop.active, false);
  close(stop.output, 3.148);
  const fade = player.fade.gain;
  assert.deepEqual(fade.last("cancel"), ["cancel", 3.14]);
  const [, level, at] = fade.last("ramp");
  assert.equal(level, 0, "the sound fades out instead of being cut, which would click");
  assert.equal(at, stop.output, "over FADE, ending as the engine stops");
  context.currentTime = 9;
  assert.equal(player.currentTime, 3);
  await player.play();
  assert.equal(engine.lastSchedule().input, 3);
});

test("the end of the file ends playback, and play() then starts over", async () => {
  const { context, engine, player } = await loadedPlayer();
  const events = record(player, ["pause", "ended"]);
  await player.play();
  context.currentTime = 20.2;
  engine.ontime(0);
  assert.deepEqual(events, [
    ["pause", { time: 20 }],
    ["ended", { time: 20 }],
  ]);
  assert.equal(player.playing, false);
  await player.play();
  assert.equal(engine.lastSchedule().input, 0);
});

test("key and cents go to the worklet together, and every setting is clamped", async () => {
  const { engine, player } = await loadedPlayer();
  player.setSemitones(2);
  player.setCents(-30);
  await player.play();
  close(engine.lastSchedule().semitones, 1.7);
  player.setRate(5);
  player.setSemitones(20);
  player.setCents(-80);
  assert.deepEqual([player.rate, player.semitones, player.cents], [2, 12, -50]);
  close(engine.lastSchedule().semitones, 11.5);
  player.setRate(0.1);
  assert.equal(player.rate, 0.25);
  player.setRate("fast");
  assert.equal(player.rate, 1);
});

test("the output goes straight to the destination through the focus filters and the volume", async () => {
  const { context, player } = await loadedPlayer();
  const chain = player.focusChain;
  assert.ok(player.fade.outputs.has(chain.input));
  assert.ok(chain.output.outputs.has(player.output));
  assert.ok(player.output.outputs.has(context.destination));
  // The filters the presets move: Butterworth high- and low-pass (12 dB/octave,
  // no bump), the presence bell at 2.2 kHz with Q 0.8, the bass shelf below 200 Hz.
  const BUTTERWORTH = 20 * Math.log10(Math.SQRT1_2);
  assert.deepEqual([chain.highpass.type, chain.highpass.Q.value], ["highpass", BUTTERWORTH]);
  assert.deepEqual([chain.presence.type, chain.presence.frequency.value, chain.presence.Q.value], ["peaking", 2200, 0.8]);
  assert.deepEqual([chain.lowpass.type, chain.lowpass.Q.value], ["lowpass", BUTTERWORTH]);
  assert.deepEqual([chain.bass.type, chain.bass.frequency.value], ["lowshelf", 200]);

  context.currentTime = 2;
  assert.equal(player.setFocus("bouzouki"), true);
  assert.equal(player.focus, "bouzouki");
  const landed = (param) => param.last("set");
  assert.deepEqual(landed(chain.highpass.frequency), ["set", 110, 2.12]);
  assert.deepEqual(landed(chain.presence.gain), ["set", 4, 2.12]);
  assert.deepEqual(landed(chain.lowpass.frequency), ["set", 7500, 2.12]);
  assert.deepEqual(chain.lowpass.frequency.last("target"), ["target", 7500, 2, 0.015], "it glides");
  player.setFocus("lessbass");
  assert.deepEqual(landed(chain.bass.gain), ["set", -12, 2.12]);
  assert.deepEqual(landed(chain.lowpass.frequency), ["set", 24000, 2.12], "back to Nyquist: no filtering");
  assert.equal(player.setFocus("loud"), false);
  assert.equal(player.focus, "lessbass");

  player.setVolume(0.5);
  assert.deepEqual(player.output.gain.last("target"), ["target", 0.5, 2, 0.015]);
  assert.equal(player.volume, 0.5);
});

test("the EQ is three more biquads on the focus chain; a boost lowers the level by the EQ's highest point", async () => {
  const { context, player } = await loadedPlayer();
  const chain = player.focusChain;
  const { bass, mid, treble } = chain.bands;
  // Bass a low shelf at 150 Hz, middle a 1 kHz bell with Q 0.7, treble a high shelf at 4 kHz.
  assert.deepEqual([bass.type, bass.frequency.value, bass.gain.value], ["lowshelf", 150, 0]);
  assert.deepEqual([mid.type, mid.frequency.value, mid.Q.value, mid.gain.value], ["peaking", 1000, 0.7, 0]);
  assert.deepEqual([treble.type, treble.frequency.value, treble.gain.value], ["highshelf", 4000, 0]);
  // One row: the EQ, then the focus filters, then the level, into the player's volume.
  const row = [bass, mid, treble, chain.highpass, chain.presence, chain.lowpass, chain.bass, chain.level, player.output];
  assert.equal(chain.input, bass);
  for (let i = 1; i < row.length; i++) assert.ok(row[i - 1].outputs.has(row[i]), `stage ${i}`);
  assert.equal(chain.level.gain.value, 1);
  assert.deepEqual(player.eq, { bass: 0, mid: 0, treble: 0 });

  context.currentTime = 3;
  assert.equal(player.setEq({ bass: 6, mid: -3.4, treble: 20 }), true);
  assert.deepEqual(player.eq, { bass: 6, mid: -3, treble: 12 }, "whole dB within ±12");
  const landed = (param) => param.last("set");
  assert.deepEqual(landed(bass.gain), ["set", 6, 3.12]);
  assert.deepEqual(landed(mid.gain), ["set", -3, 3.12]);
  assert.deepEqual(landed(treble.gain), ["set", 12, 3.12]);
  assert.deepEqual(treble.gain.last("target"), ["target", 12, 3, 0.015], "it glides");
  // The treble shelf's +12 dB is the highest point (the bass shelf is far below it): about −12 dB of level.
  const level = landed(chain.level.gain)[1];
  close(20 * Math.log10(level), -12, 0.1);

  // Cuts only, and back to flat: the level goes back to exactly 1, the bands to exactly 0.
  player.setEq({ bass: -12, mid: 0, treble: -4 });
  assert.deepEqual(landed(chain.level.gain), ["set", 1, 3.12]);
  player.setEq({});
  assert.deepEqual([landed(bass.gain)[1], landed(mid.gain)[1], landed(treble.gain)[1], landed(chain.level.gain)[1]], [0, 0, 0, 1]);
  // The focus applies on top of the EQ, on its own filters.
  player.setEq({ mid: 4 });
  player.setFocus("bouzouki");
  assert.deepEqual([player.eq.mid, player.focus], [4, "bouzouki"]);
  assert.deepEqual(landed(chain.presence.gain), ["set", 4, 3.12]);
  assert.deepEqual(landed(mid.gain), ["set", 4, 3.12]);
});

test("the headroom counts the whole tone: the EQ with the focus preset on top", async () => {
  const { context, player } = await loadedPlayer();
  const chain = player.focusChain;
  const levelDb = () => 20 * Math.log10(chain.level.gain.last("set")[1]);
  context.currentTime = 4;
  // Bouzouki alone lifts 2.2 kHz by 4 dB: the level makes room for it.
  player.setFocus("bouzouki");
  close(levelDb(), -tonePeakDb({}, "bouzouki", 48000));
  close(levelDb(), -4, 0.05);
  // Middle +4 under Bouzouki's presence peak lifts more than either alone: the level drops by both together.
  player.setEq({ mid: 4 });
  close(levelDb(), -tonePeakDb({ mid: 4 }, "bouzouki", 48000));
  assert.ok(levelDb() < -5.5, `${levelDb()} dB: more than the 4 dB of either alone`);
  // A Middle +12 boost with Bouzouki peaks above +12 dB, so a trim of the EQ's 12 dB alone would not do.
  player.setEq({ mid: 12 });
  assert.ok(levelDb() < -13, `${levelDb()} dB`);
  // Bouzouki's high-pass at 110 Hz removes most of a Bass +12 shelf: only what is still heard is made room for.
  player.setEq({ bass: 12 });
  assert.ok(levelDb() > -7 && levelDb() < -5, `${levelDb()} dB`);
  // Less bass (a cut) with a flat EQ, and Off: the level is exactly 1 again.
  player.setEq({});
  player.setFocus("lessbass");
  assert.equal(chain.level.gain.last("set")[1], 1);
  player.setFocus("off");
  assert.equal(chain.level.gain.last("set")[1], 1);
  // Nothing is ever lifted above where it was (within 0.01 dB, the peak search's grid): every band and preset
  // at its highest, measured across the range at both common rates.
  for (const rate of [44100, 48000]) {
    for (const focus of ["off", "bouzouki", "lessbass"]) {
      for (const eq of [{ bass: 12 }, { mid: 12 }, { treble: 12 }, { bass: 12, mid: 12, treble: 12 }, { bass: 7, mid: -3, treble: 9 }]) {
        const trim = -tonePeakDb(eq, focus, rate);
        for (let hz = 20; hz <= 20000; hz *= 1.01) {
          assert.ok(toneDb(eq, focus, hz, rate) + trim <= 0.01, `${rate} ${focus} ${JSON.stringify(eq)} at ${Math.round(hz)} Hz`);
        }
      }
    }
  }
});

test("load errors are RecordingErrors that name the file", async () => {
  const context = new FakeContext({
    library: { silence: recording(0, 1000, [0]), marathon: recording(31 * 60, 100, [0.1]), broken: new Error("EncodingError") },
  });
  const engine = new FakeEngine();
  const player = new RecordingPlayer(context, engine);
  const fails = (source, name, code, message) => assert.rejects(player.load(source, { name }), (error) => {
    assert.ok(error instanceof RecordingError);
    assert.equal(error.code, code);
    assert.equal(error.message, message);
    return true;
  });
  await fails(text("broken"), "bad.mp3", "unreadable", "“bad.mp3” could not be played. Try an MP3, M4A, WAV, FLAC or OGG file.");
  await fails(text("silence"), "silence.wav", "empty", "“silence.wav” has no audio in it.");
  await fails(text("marathon"), undefined, "too-long", "This recording is 31 minutes long. OpenStand opens recordings of up to 30 minutes.");
  const vanished = { name: "gone.m4a", arrayBuffer: () => Promise.reject(new Error("NotReadableError")) };
  await fails(vanished, undefined, "unreadable", "“gone.m4a” could not be read. Choose the file again.");
  assert.equal(player.duration, 0);
  assert.equal(engine.sent.at(-1)[0], "dropBuffers", "a failed load leaves nothing in the worklet");
});

test("a recording too big to decode on this device is refused, before decoding when its length can be read", async () => {
  // A device running at 96 kHz decodes 30 minutes of stereo to 1.38 GB, twice the limit: 15 minutes fit.
  const savedDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  globalThis.document = { createElement: () => new FakeMedia({ concert: 20 * 60 }) };
  try {
    const context = new FakeContext({ sampleRate: 96000 });
    const player = new RecordingPlayer(context, new FakeEngine());
    await assert.rejects(player.load(new Blob(["concert"]), { name: "Concert.flac" }), {
      code: "too-long",
      message: "“Concert.flac” is 20 minutes long. On this device, recordings can be up to 15 minutes long.",
    });
    assert.equal(context.decodes, 0, "refused from the length in its headers");
  } finally {
    if (savedDocument) Object.defineProperty(globalThis, "document", savedDocument);
    else delete globalThis.document;
  }
  // The channels are known once it is decoded: at 48 kHz, 10 minutes of 6 channels fit.
  const unread = () => assert.fail("refused before its audio is read");
  const film = { sampleRate: 48000, length: 660 * 48000, duration: 660, numberOfChannels: 6, getChannelData: unread };
  const engine = new FakeEngine();
  const player = new RecordingPlayer(new FakeContext({ library: { film } }), engine);
  await assert.rejects(player.load(text("film"), { name: "Film.m4a" }), {
    code: "too-long",
    message: "“Film.m4a” is 11 minutes long. On this device, recordings with 6 channels can be up to 10 minutes long.",
  });
  assert.equal(engine.calls.length, 0, "nothing went to the worklet");
});

test("a newer load wins; the older one resolves null", async () => {
  const slow = deferred();
  const context = new FakeContext({ library: { slow: slow.promise, fast: recording(4, 1000, [0.1]) } });
  const player = new RecordingPlayer(context, new FakeEngine());
  const events = record(player, ["loaded"]);
  const first = player.load(text("slow"));
  const second = player.load(text("fast"));
  slow.resolve(recording(9, 1000, [0.2]));
  assert.equal(await first, null);
  assert.equal((await second).duration, 4);
  assert.equal(events.length, 1);
  assert.equal(player.duration, 4);
});

test("an engine failure stops playback and reports it; the player then refuses to load", async () => {
  const { engine, player } = await loadedPlayer();
  const events = record(player, ["pause", "error"]);
  await player.play();
  engine.onfailure(new Error("processorerror"));
  assert.deepEqual(events, [
    ["pause", { time: 0 }],
    ["error", { message: ENGINE_STOPPED_MESSAGE }],
  ]);
  const scheduled = engine.schedules().length;
  await player.play();
  assert.equal(engine.schedules().length, scheduled, "play() does nothing");
  await assert.rejects(player.load(text("take")), { code: "engine", message: ENGINE_STOPPED_MESSAGE });
});

test("dispose fades out, releases the engine once the fade is over and lets go of the nodes", async () => {
  const { context, engine, player } = await loadedPlayer();
  await player.play();
  context.currentTime = 2;
  player.dispose();
  close(engine.released, 2.008);
  assert.ok(engine.node.outputs.has(player.fade), "still connected while it fades");
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(engine.node.outputs.size, 0);
  assert.equal(player.output.outputs.size, 0);
  assert.equal(await player.load(text("take")), null);
  assert.equal(player.peaks(2)[0], 0);
});

// Every call a page might still make on a player it has let go of, after a source switch.
async function callEverything(player) {
  player.seek(5);
  player.setLoop(6, 8);
  player.setLoopEnabled(false);
  player.setRate(0.5);
  player.setRate(0.75, { atWrap: true });
  player.setSemitones(3);
  player.setCents(10);
  player.setVolume(0.2);
  assert.equal(player.setFocus("bouzouki"), false);
  assert.equal(player.setEq({ bass: 3 }), false);
  await player.play();
}

const EVERY_EVENT = ["loaded", "play", "pause", "timeupdate", "loop", "loopchange", "ended", "error"];

test("a disposed player ignores every call and emits nothing", async () => {
  const { context, engine, player } = await loadedPlayer();
  await player.play();
  player.setLoop(2, 4);
  context.currentTime = 1;
  player.dispose();
  const events = record(player, EVERY_EVENT);
  const sent = engine.sent.length;
  await callEverything(player);
  assert.deepEqual(events, []);
  assert.equal(engine.sent.length, sent, "nothing more for the worklet");
  assert.deepEqual([player.rate, player.semitones, player.cents, player.volume, player.focus], [1, 0, 0, 1, "off"]);
  assert.deepEqual(player.loop, { start: 2, end: 4, enabled: true });
});

// ── Which player createRecordingPlayer makes ─────────────────────────────────

const workletNodes = [];
let processorScript = {}; // how the next fake processor behaves

// Stands in for AudioWorkletNode: its processor answers calls as `processorScript` says.
class FakeWorkletNode extends FakeNode {
  constructor(context, name, options) {
    super("worklet", { name, options, received: [] });
    const channel = new MessageChannel();
    this.port = channel.port1;
    this.processorPort = channel.port2;
    const script = processorScript;
    channel.port2.onmessage = ({ data }) => {
      this.received.push(data);
      const [id, method] = data;
      channel.port2.postMessage([id, method === "latency" ? 0.15 : undefined]);
    };
    workletNodes.push(this);
    script.onCreate?.(this);
  }
}

const READY = { onCreate: (node) => node.processorPort.postMessage(["ready", { schedule: 2 }]) };
const REFUSED =
  "WebAssembly.Module(): Refused to compile or instantiate WebAssembly module because 'unsafe-eval' is not an allowed source of script";
const BLOCKED = { onCreate: (node) => node.processorPort.postMessage(["error", REFUSED]) };
const CRASHES = { onCreate: (node) => queueMicrotask(() => node.onprocessorerror?.()) };
const SILENT = {};

function workletContext({ addModule = () => Promise.resolve() } = {}) {
  const context = new FakeContext();
  context.modules = [];
  context.audioWorklet = {
    addModule: (url) => {
      context.modules.push(url);
      return addModule(url);
    },
  };
  return context;
}

const savedNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
const setUserAgent = (userAgent) =>
  Object.defineProperty(globalThis, "navigator", { value: { userAgent }, configurable: true, writable: true });
const WORKLET_URL = "https://app.test/worklets/stretch/stretch-worklet.js";
const fallbackOptions = () => ({ workletUrl: WORKLET_URL, timeoutMs: 200, mediaElement: new FakeMedia() });

before(() => {
  globalThis.AudioWorkletNode = FakeWorkletNode;
});
afterEach(() => {
  for (const node of workletNodes) node.port.close();
  workletNodes.length = 0;
  processorScript = {};
  delete globalThis.openstandAndroid;
  if (savedNavigator) Object.defineProperty(globalThis, "navigator", savedNavigator);
});
after(() => {
  delete globalThis.AudioWorkletNode;
});

test("createRecordingPlayer starts the worklet engine where it runs", async () => {
  processorScript = READY;
  const context = workletContext();
  const player = await createRecordingPlayer(context, { workletUrl: WORKLET_URL });
  assert.ok(player instanceof RecordingPlayer);
  assert.equal(player.engine, "worklet");
  assert.deepEqual(player.capabilities, { key: true, cents: true, exactLoop: true, focus: true, eq: true });
  assert.equal(player.fallbackReason, "");
  assert.equal(player.latency, 0.15, "read from the engine");
  const [node] = workletNodes;
  assert.equal(node.name, "signalsmith-stretch");
  assert.deepEqual(node.options, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
  assert.deepEqual(node.received, [[0, "latency"], [1, "setUpdateInterval", 0.05]]);
  assert.ok(node.outputs.has(player.fade));
  player.dispose();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(node.received.at(-2)[2].release, true, "dispose ends the processor");
  assert.equal(node.received.at(-1)[1], "dropBuffers");
});

test("on Android the engine spreads its work evenly (splitComputation)", async () => {
  processorScript = READY;
  globalThis.openstandAndroid = {};
  const player = await createRecordingPlayer(workletContext(), { workletUrl: WORKLET_URL });
  assert.deepEqual(workletNodes[0].received[0], [0, "configure", { blockMs: 120, intervalMs: 30, splitComputation: true }]);
  player.dispose();
});

test("each reason the engine cannot start gives the <audio> player, with the reason", async () => {
  const BROWSER = "Key change isn't available in this browser. Speed and loops still work.";
  const FAILED = "The key-change engine didn't start. Speed and loops still work.";
  const cases = [
    ["no AudioWorklet", () => new FakeContext(), SILENT, "unsupported", BROWSER],
    ["WebAssembly refused (CSP)", () => workletContext(), BLOCKED, "blocked", BROWSER],
    ["module did not load", () => workletContext({ addModule: () => Promise.reject(new Error("AbortError")) }), SILENT, "failed", FAILED],
    ["processor crashed", () => workletContext(), CRASHES, "failed", FAILED],
    ["no answer in time", () => workletContext(), SILENT, "failed", FAILED],
  ];
  for (const [label, makeContext, script, cause, reason] of cases) {
    processorScript = script;
    const player = await createRecordingPlayer(makeContext(), fallbackOptions());
    assert.ok(player instanceof MediaElementRecordingPlayer, label);
    assert.equal(player.engine, "media", label);
    assert.equal(player.fallbackCause, cause, label);
    assert.equal(player.fallbackReason, reason, label);
    assert.deepEqual(player.capabilities, { key: false, cents: false, exactLoop: false, focus: true, eq: true }, label);
    player.dispose();
  }
});

test("a WebView older than Chromium 97 falls back without loading the engine", async () => {
  setUserAgent("Mozilla/5.0 (Linux; Android 9; Pixel 3 Build/PQ3A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/96.0.4664.104 Mobile Safari/537.36");
  const context = workletContext();
  const player = await createRecordingPlayer(context, fallbackOptions());
  assert.equal(player.fallbackCause, "blocked");
  assert.equal(player.fallbackReason, "Update Android System WebView to change the key. Speed and loops still work.");
  assert.deepEqual(context.modules, [], "the worklet was never fetched");
  setUserAgent("Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.39 Mobile Safari/537.36");
  processorScript = READY;
  const current = await createRecordingPlayer(context, { workletUrl: WORKLET_URL });
  assert.equal(current.engine, "worklet");
  current.dispose();
});

test("startStretchEngine loads the worklet module once per context, a failed load included", async () => {
  processorScript = READY;
  const context = workletContext();
  const first = await startStretchEngine(context, { workletUrl: WORKLET_URL });
  const second = await startStretchEngine(context, { workletUrl: WORKLET_URL });
  assert.deepEqual(context.modules, [WORKLET_URL]);
  first.close();
  second.close();
  const broken = workletContext({ addModule: () => Promise.reject(new Error("404")) });
  for (let i = 0; i < 2; i++) {
    await assert.rejects(startStretchEngine(broken, { workletUrl: WORKLET_URL }), (error) => error instanceof EngineStartError && error.code === "failed");
  }
  assert.equal(broken.modules.length, 1);
});

test("a call to an engine that stopped is refused, and stopping rejects calls still waiting", async () => {
  processorScript = READY;
  const engine = await startStretchEngine(workletContext(), { workletUrl: WORKLET_URL });
  const [node] = workletNodes;
  node.processorPort.onmessage = null; // the processor stops answering
  const waiting = engine.call("dropBuffers");
  node.onprocessorerror();
  await assert.rejects(waiting, (error) => error instanceof EngineStartError && error.code === "failed");
  await assert.rejects(engine.call("latency"), { message: ENGINE_STOPPED_MESSAGE });
  engine.close();
});

// ── The <audio> element player ───────────────────────────────────────────────

// An <audio> element that plays by the (mocked) clock. Its files come from `library`: the text of the blob
// it is pointed at names an entry with the duration its headers give, or no entry for a file it cannot play.
class FakeMedia extends EventTarget {
  constructor(library = {}) {
    super();
    this.library = library;
    this.preload = "";
    this.volume = 1;
    this.paused = true;
    this.ended = false;
    this.duration = NaN;
    this.defaultPlaybackRate = 1;
    this.refusePlay = null;
    this._src = "";
    this._rate = 1;
    this._base = 0;
    this._since = 0;
  }
  get src() {
    return this._src;
  }
  set src(url) {
    this._src = url;
    this.duration = NaN;
    this._base = 0;
    resolveObjectURL(url)
      .text()
      .then((key) => {
        if (this._src !== url) return;
        const entry = this.library[key];
        if (entry === undefined) return this.dispatchEvent(new Event("error"));
        this.duration = entry;
        this.dispatchEvent(new Event("loadedmetadata"));
      });
  }
  removeAttribute(name) {
    if (name === "src") this._src = "";
  }
  load() {}
  get playbackRate() {
    return this._rate;
  }
  set playbackRate(rate) {
    this._base = this.currentTime;
    this._since = Date.now();
    this._rate = rate;
  }
  get currentTime() {
    if (this.paused) return this._base;
    return Math.min(this.duration, this._base + ((Date.now() - this._since) / 1000) * this._rate);
  }
  set currentTime(t) {
    this._base = t;
    this._since = Date.now();
    this.ended = false;
  }
  play() {
    if (this.refusePlay) return Promise.reject(this.refusePlay);
    this._since = Date.now();
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    if (this.paused) return;
    this._base = this.currentTime;
    this.paused = true;
    this.dispatchEvent(new Event("pause"));
  }
  // Plays to the end of the file, as a real element reports it.
  finish() {
    this._base = this.duration;
    this.ended = true;
    this.paused = true;
    this.dispatchEvent(new Event("pause"));
    this.dispatchEvent(new Event("ended"));
  }
}

async function mediaPlayer({ duration = 10, decoded = recording(10, 100, [0.5]) } = {}) {
  const media = new FakeMedia({ song: duration });
  const context = new FakeContext({ sampleRate: 100, library: decoded ? { song: decoded } : {} });
  const player = new MediaElementRecordingPlayer(context, { mediaElement: media, fallbackCause: "blocked", fallbackReason: "why" });
  const info = await player.load(new Blob(["song"]), { name: "song.mp3" });
  return { media, context, player, info };
}

test("the <audio> player keeps the pitch, sends its sound through the focus filters and draws the waveform", async () => {
  const { media, context, player, info } = await mediaPlayer();
  assert.equal(media.preservesPitch, true);
  assert.ok(player.source.outputs.has(player.focusChain.input));
  assert.ok(player.output.outputs.has(context.destination));
  assert.deepEqual(info, { duration: 10, sampleRate: 100, channels: 1, sourceChannels: 1 });
  assert.match(media.src, /^blob:/);
  assert.deepEqual(Array.from(player.peaks(2)), [0.5, 0.5]);
  assert.equal(player.setFocus("bouzouki"), true);
  assert.equal(player.setEq({ bass: -6 }), true);
  assert.equal(player.focusChain.bands.bass.gain.last("set")[1], -6, "the EQ works on the <audio> player too");
  player.setSemitones(3);
  player.setCents(20);
  assert.deepEqual([player.semitones, player.cents], [0, 0], "no key change without the engine");
});

test("the <audio> player refuses files it cannot play, empty files and overlong files before decoding", async () => {
  const context = new FakeContext({ library: { long: recording(1, 100, [0.1]) } });
  const player = new MediaElementRecordingPlayer(context, { mediaElement: new FakeMedia({ long: 45 * 60, empty: 0 }) });
  await assert.rejects(player.load(new Blob(["noise"]), { name: "x.bin" }), {
    code: "unreadable",
    message: "“x.bin” could not be played. Try an MP3, M4A, WAV, FLAC or OGG file.",
  });
  await assert.rejects(player.load(new Blob(["long"]), { name: "concert.mp3" }), {
    code: "too-long",
    message: "“concert.mp3” is 45 minutes long. OpenStand opens recordings of up to 30 minutes.",
  });
  assert.equal(context.decodes, 0, "refused from the headers, before decoding");
  await assert.rejects(player.load(new Blob(["empty"]), { name: "e.wav" }), { code: "empty" });
  assert.equal(player.media.src, "", "a failed load lets go of the file");
});

test("the <audio> player still plays a file Web Audio cannot decode, with a flat waveform", async () => {
  const { player, info } = await mediaPlayer({ decoded: null });
  assert.equal(info.duration, 10);
  assert.deepEqual(Array.from(player.peaks(2)), [0, 0]);
});

test("the <audio> player plays a file too big to decode on this device with a flat waveform, and decodes a stream to measure it", async () => {
  const open = async (sampleRate, length) => {
    const context = new FakeContext({ sampleRate, library: { take: recording(10, 100, [0.5]) } });
    const player = new MediaElementRecordingPlayer(context, { mediaElement: new FakeMedia({ take: length }) });
    const info = await player.load(new Blob(["take"]), { name: "Take.flac" });
    return { context, player, info };
  };
  const fast = await open(96000, 20 * 60);
  assert.deepEqual(fast.info, { duration: 1200, sampleRate: 96000, channels: 0, sourceChannels: 0 });
  assert.equal(fast.context.decodes, 0, "not decoded: the element streams it");
  assert.deepEqual(Array.from(fast.player.peaks(2)), [0, 0]);
  assert.equal((await open(48000, 20 * 60)).context.decodes, 1, "20 minutes at 48 kHz fit");
  const stream = await open(96000, Infinity); // a recording made in a browser, whose headers give no length
  assert.deepEqual([stream.info.duration, stream.context.decodes], [10, 1]);
});

// Mocked time, moved on in 5 ms steps: one mock tick runs every timer due by its end at that end time, so a
// timer set from another timer's callback would not fire on time within a single long tick.
function useMockClock(t) {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 0 });
  return (ms) => {
    for (let step = 0; step < ms; step += 5) t.mock.timers.tick(5);
  };
}

test("the <audio> player plays at the set speed and reports the time about 20 times a second", async (t) => {
  const advance = useMockClock(t);
  const { media, player } = await mediaPlayer();
  const events = record(player, ["play", "pause", "timeupdate"]);
  player.setRate(0.5);
  assert.equal(media.playbackRate, 0.5);
  assert.equal(media.defaultPlaybackRate, 0.5);
  await player.play();
  advance(1000);
  assert.equal(events.filter(([type]) => type === "timeupdate").length, 20);
  close(player.currentTime, 0.5);
  player.pause();
  advance(1000);
  assert.equal(events.filter(([type]) => type === "timeupdate").length, 20, "quiet while paused");
  assert.deepEqual(events.filter(([type]) => type !== "timeupdate"), [
    ["play", { time: 0 }],
    ["pause", { time: 0.5 }],
  ]);
  assert.equal(media.paused, true);
});

test("the <audio> player wraps loops on a timer, and catches a wrap the timer missed", async (t) => {
  const advance = useMockClock(t);
  const { media, player } = await mediaPlayer();
  const loops = record(player, ["loop"]);
  await player.play();
  player.setLoop(2, 3);
  assert.equal(media.currentTime, 2, "jumped into the loop");
  advance(975);
  assert.equal(loops.length, 0);
  advance(5); // 20 ms before B
  assert.deepEqual(loops, [["loop", { count: 1 }]]);
  assert.equal(media.currentTime, 2);
  advance(2940);
  assert.equal(loops.length, 4);
  media.currentTime = 3.05; // as if the page had been too busy to run the wrap timer
  advance(50);
  assert.equal(loops.length, 5);
  assert.ok(player.currentTime >= 2 && player.currentTime < 3);
});

test("the <audio> player starts a speed set for the wrap with the next pass", async (t) => {
  const advance = useMockClock(t);
  const { media, player } = await mediaPlayer();
  const loops = record(player, ["loop"]);
  await player.play();
  player.setLoop(2, 3);
  advance(500);
  player.setRate(0.5, { atWrap: true });
  assert.deepEqual([player.rate, media.playbackRate], [0.5, 1], "this pass ends at the old speed");
  advance(475);
  assert.deepEqual([loops.length, media.playbackRate], [0, 1]);
  advance(5); // the wrap
  assert.deepEqual([loops.length, media.currentTime, media.playbackRate], [1, 2, 0.5]);
  advance(1975);
  assert.equal(loops.length, 1, "the new pass takes 2 s at half speed");
  advance(5);
  assert.equal(loops.length, 2);

  player.setRate(0.75, { atWrap: true });
  player.seek(2.5); // a seek starts the speed waiting for the wrap at once, as the worklet player does
  assert.equal(media.playbackRate, 0.75);
  player.setLoopEnabled(false);
  player.setRate(1, { atWrap: true });
  assert.equal(media.playbackRate, 1, "no loop: no wrap to wait for");
  player.pause();
  player.setLoopEnabled(true);
  player.setRate(0.6, { atWrap: true });
  assert.equal(media.playbackRate, 0.6, "paused: the next play starts at it");
});

test("the <audio> player follows the element: its own pauses, the end, errors and a refused play()", async (t) => {
  useMockClock(t);
  const { media, player } = await mediaPlayer();
  const events = record(player, ["pause", "ended", "error", "loop"]);
  await player.play();
  media.pause(); // another app took the audio
  assert.deepEqual(events.at(-1), ["pause", { time: 0 }]);
  assert.equal(player.playing, false);

  await player.play();
  media.finish();
  assert.deepEqual(events.slice(-2), [
    ["pause", { time: 10 }],
    ["ended", { time: 10 }],
  ]);

  player.setLoop(8, 10); // a loop to the end of the file wraps even if the element ends first
  await player.play();
  media.finish();
  assert.deepEqual(events.at(-1), ["loop", { count: 1 }]);
  assert.equal(player.playing, true);
  assert.equal(media.currentTime, 8);

  media.dispatchEvent(new Event("error"));
  assert.deepEqual(events.slice(-2), [
    ["pause", { time: 8 }],
    ["error", { message: MEDIA_STOPPED_MESSAGE }],
  ]);

  media.refusePlay = new DOMException("play() is not allowed", "NotAllowedError");
  await assert.rejects(player.play(), { name: "NotAllowedError" });
  assert.equal(player.playing, false);
});

test("a newer load replaces one still reading its headers, and dispose lets go of the file", async () => {
  const media = new FakeMedia({ a: 5, b: 7 });
  const player = new MediaElementRecordingPlayer(new FakeContext({ sampleRate: 100, library: { b: recording(7, 100, [0.2]) } }), {
    mediaElement: media,
  });
  const first = player.load(new Blob(["a"]));
  const second = player.load(new Blob(["b"]));
  assert.equal(await first, null);
  assert.equal((await second).duration, 7);
  const url = media.src;
  const errors = record(player, ["error"]);
  player.dispose();
  assert.equal(media.src, "");
  assert.equal(resolveObjectURL(url), undefined, "the blob URL is revoked");
  media.dispatchEvent(new Event("error"));
  assert.equal(errors.length, 0, "no longer listening");
  assert.equal(player.source.outputs.size, 0);
});

test("a disposed <audio> player ignores every call, emits nothing and leaves the element alone", async (t) => {
  const advance = useMockClock(t);
  const { media, player } = await mediaPlayer();
  await player.play();
  player.setLoop(2, 4);
  advance(500);
  player.dispose();
  const events = record(player, EVERY_EVENT);
  const time = media.currentTime;
  await callEverything(player);
  advance(3000);
  assert.deepEqual(events, []);
  assert.deepEqual([media.currentTime, media.playbackRate, media.paused], [time, 1, true]);
  assert.deepEqual([player.rate, player.volume, player.focus], [1, 1, "off"]);

  // Without an AudioContext the volume is the element's, which a new player may have been given since.
  const element = new FakeMedia({ song: 3 });
  const bare = new MediaElementRecordingPlayer(null, { mediaElement: element, volume: 0.6 });
  await bare.load(new Blob(["song"]));
  bare.dispose();
  element.volume = 0.9;
  bare.setVolume(0.2);
  assert.equal(element.volume, 0.9);
});

test("without an AudioContext the <audio> player uses the element's volume and has no filters", async () => {
  const media = new FakeMedia({ song: 3 });
  const player = new MediaElementRecordingPlayer(null, { mediaElement: media, volume: 0.6 });
  assert.equal(media.volume, 0.6);
  assert.equal(player.capabilities.focus, false);
  assert.equal(player.capabilities.eq, false);
  assert.equal(player.setFocus("bouzouki"), false);
  assert.equal(player.setEq({ bass: 2 }), false);
  assert.deepEqual(player.eq, { bass: 0, mid: 0, treble: 0 });
  const info = await player.load(new Blob(["song"]));
  assert.deepEqual(info, { duration: 3, sampleRate: 0, channels: 0, sourceChannels: 0 });
  player.setVolume(0.25);
  assert.equal(media.volume, 0.25);
});

// ── The shared AudioContext ──────────────────────────────────────────────────

test("PracticeAudio.ensureContext makes the one context with the synth's output; a recording bypasses it", async () => {
  const made = [];
  const saved = Object.getOwnPropertyDescriptor(globalThis, "AudioContext");
  globalThis.AudioContext = class extends FakeContext {
    constructor(options) {
      super();
      made.push(options);
    }
  };
  try {
    const audio = new PracticeAudio();
    const context = audio.ensureContext();
    assert.equal(audio.ensureContext(), context);
    assert.deepEqual(made, [{ latencyHint: "interactive" }]);
    assert.equal(audio.master.gain.value, 0.85);
    const [limiter] = audio.master.outputs;
    assert.equal(limiter.kind, "compressor", "the synth goes through its limiter");

    const recordingPlayer = await createRecordingPlayer(context, { mediaElement: new FakeMedia() });
    assert.ok(recordingPlayer.output.outputs.has(context.destination), "the recording goes straight out");
    assert.ok(!audio.master.outputs.has(recordingPlayer.focusChain.input));
    recordingPlayer.dispose();
  } finally {
    if (saved) Object.defineProperty(globalThis, "AudioContext", saved);
    else delete globalThis.AudioContext;
  }
  if (!saved) assert.throws(() => new PracticeAudio().ensureContext(), { message: "This browser does not support audio playback." });
});
