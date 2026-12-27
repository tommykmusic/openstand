// The controller injected into YouTube's player frame (src/youtube-pitch/frame/controller.js), run against a
// fake frame: a window with a parent, a document holding YouTube's player and <video>, and fake Web Audio,
// track and observer APIs that record what the controller does with them.
import test from "node:test";
import assert from "node:assert/strict";
import { installOpenStandPitch } from "../src/youtube-pitch/frame/controller.js";
import { eqPeakDb, tonePeakDb } from "../src/youtube-pitch/frame/tone-chain.js";

const APP = "openstand://practice";
const ELECTRON = { parentOrigin: APP, bufferSize: 2048 };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class FakeTarget {
  constructor() {
    this.listeners = [];
  }
  addEventListener(type, listener, options) {
    const capture = typeof options === "boolean" ? options : Boolean(options?.capture);
    if (this.listeners.some((l) => l.type === type && l.listener === listener && l.capture === capture)) return;
    this.listeners.push({ type, listener, capture });
    options?.signal?.addEventListener("abort", () => this.removeEventListener(type, listener, capture));
  }
  removeEventListener(type, listener, options) {
    const capture = typeof options === "boolean" ? options : Boolean(options?.capture);
    this.listeners = this.listeners.filter((l) => !(l.type === type && l.listener === listener && l.capture === capture));
  }
  count(type) {
    return this.listeners.filter((l) => l.type === type).length;
  }
  // Capture listeners run first, as Chromium does at the target.
  dispatch(type, fields = {}) {
    let stopped = false;
    const event = { type, target: this, stopImmediatePropagation: () => (stopped = true), ...fields };
    const ordered = [...this.listeners.filter((l) => l.capture), ...this.listeners.filter((l) => !l.capture)];
    for (const { listener } of ordered.filter((l) => l.type === type)) {
      if (stopped) break;
      listener.call(this, event);
    }
    return { stopped };
  }
}

class FakeClassList {
  constructor(names) {
    this.names = new Set(names);
  }
  contains(name) {
    return this.names.has(name);
  }
}

class FakeVideo extends FakeTarget {
  constructor(classes = ["video-stream", "html5-main-video"]) {
    super();
    this.classList = new FakeClassList(classes);
    this.isConnected = true;
    this.mediaKeys = null;
  }
}

class FakeParam {
  constructor(value) {
    this.value = value;
    this.targets = [];
  }
  // Settles at once: the tests check where a fade goes, not its shape.
  setTargetAtTime(value, startTime, timeConstant) {
    this.targets.push({ value, startTime, timeConstant });
    this.value = value;
  }
  // The tone chain's glides: cancel, hold, glide, then land exactly on the value.
  cancelScheduledValues() {}
  setValueAtTime(value) {
    this.value = value;
  }
}

class FakeNode {
  constructor(context, kind) {
    this.context = context;
    this.kind = kind;
    this.outputs = [];
  }
  connect(destination) {
    this.outputs.push(destination);
    return destination;
  }
  // Like Web Audio, disconnecting from a node that is not connected throws.
  disconnect(destination) {
    if (destination === undefined) {
      this.outputs = [];
      return;
    }
    if (!this.outputs.includes(destination)) throw new Error("InvalidAccessError: not connected");
    this.outputs = this.outputs.filter((node) => node !== destination);
  }
}

class FakeTrack {
  constructor() {
    this.stopped = false;
  }
  stop() {
    this.stopped = true;
  }
}

// One fake frame: its window, its parent, the document's player and video, and a log of what was used.
function fakeFrame({
  parentOrigin = APP,
  ancestors = [parentOrigin],
  noAncestorOrigins = false,
  topLevel = false,
  trackPump = true,
  contextStarts = "on-resume",
  player = true,
  video = true,
} = {}) {
  const log = { contexts: [], mediaSources: [], processors: [], generators: [], observers: new Set() };
  const parent = {
    messages: [],
    postMessage(data, targetOrigin) {
      this.messages.push({ data: structuredClone(data), targetOrigin });
    },
  };
  const doc = new FakeTarget();
  doc.player = player ? { classList: new FakeClassList(["html5-video-player"]) } : null;
  doc.videos = video ? [new FakeVideo()] : [];
  doc.getElementById = (id) => (id === "movie_player" ? doc.player : null);
  doc.querySelector = (selector) => {
    if (selector === "video.html5-main-video") return doc.videos.find((v) => v.classList.contains("html5-main-video")) ?? null;
    if (selector === "video") return doc.videos[0] ?? null;
    throw new Error(`unexpected selector ${selector}`);
  };

  class FakeMutationObserver {
    constructor(callback) {
      this.callback = callback;
      this.targets = [];
    }
    observe(target, options) {
      this.targets.push({ target, options });
      log.observers.add(this);
    }
    disconnect() {
      this.targets = [];
      log.observers.delete(this);
    }
  }

  class FakeAudioContext extends FakeTarget {
    constructor(options) {
      super();
      this.options = options;
      this.sampleRate = 48000;
      this.currentTime = 0;
      this.state = "suspended";
      this.destination = new FakeNode(this, "destination");
      this.created = [];
      log.contexts.push(this);
    }
    resume() {
      if (this.state === "closed") return Promise.reject(new Error("InvalidStateError"));
      if (frame.contextStarts === "never") return new Promise(() => {}); // a context waiting for a gesture
      this.state = "running";
      this.dispatch("statechange");
      return Promise.resolve();
    }
    close() {
      this.state = "closed";
      return Promise.resolve();
    }
    node(kind) {
      const node = new FakeNode(this, kind);
      this.created.push(node);
      return node;
    }
    createMediaElementSource(media) {
      if (media.capturedBy) throw new Error("InvalidStateError: already connected to a source node");
      media.capturedBy = this;
      log.mediaSources.push(media);
      return this.node("media-source");
    }
    createGain() {
      const node = this.node("gain");
      node.gain = new FakeParam(1);
      return node;
    }
    createBiquadFilter() {
      const node = this.node("biquad");
      Object.assign(node, { type: "lowpass", frequency: new FakeParam(350), Q: new FakeParam(1), gain: new FakeParam(0) });
      return node;
    }
    createMediaStreamDestination() {
      const node = this.node("stream-destination");
      const track = new FakeTrack();
      node.stream = { getAudioTracks: () => [track], getTracks: () => [track] };
      return node;
    }
    createMediaStreamSource(stream) {
      const node = this.node("stream-source");
      node.stream = stream;
      return node;
    }
    createScriptProcessor(bufferSize, inputChannels, outputChannels) {
      const node = this.node("script-processor");
      Object.assign(node, { bufferSize, channels: [inputChannels, outputChannels] });
      return node;
    }
  }

  // The track pump's ends: the test pushes chunks into the processor and reads what reaches the generator.
  class FakeTrackProcessor {
    constructor({ track }) {
      this.track = track;
      this.queue = [];
      this.pending = null;
      this.cancelled = false;
      this.readable = { getReader: () => this };
      log.processors.push(this);
    }
    read() {
      if (this.cancelled) return Promise.resolve({ done: true });
      if (this.queue.length) return Promise.resolve({ value: this.queue.shift(), done: false });
      return new Promise((resolve, reject) => (this.pending = { resolve, reject }));
    }
    cancel() {
      this.cancelled = true;
      this.pending?.resolve({ done: true });
      return Promise.resolve();
    }
    push(chunk) {
      if (this.pending) this.pending.resolve({ value: chunk, done: false });
      else this.queue.push(chunk);
      this.pending = null;
    }
    fail(error) {
      this.pending?.reject(error);
      this.pending = null;
    }
  }
  class FakeTrackGenerator extends FakeTrack {
    constructor({ kind }) {
      super();
      this.kind = kind;
      this.written = [];
      this.closed = false;
      this.writable = { getWriter: () => this };
      log.generators.push(this);
    }
    write(data) {
      this.written.push(data);
      return Promise.resolve();
    }
    close() {
      this.closed = true;
      return Promise.resolve();
    }
  }
  class FakeAudioData {
    constructor(init) {
      Object.assign(this, init, { data: Float32Array.from(init.data) }); // AudioData copies its data
    }
  }

  const win = new FakeTarget();
  win.parent = topLevel ? win : parent;
  win.location = noAncestorOrigins ? {} : { ancestorOrigins: ancestors };
  win.document = doc;
  win.AudioContext = FakeAudioContext;
  win.MutationObserver = FakeMutationObserver;
  if (trackPump) {
    win.MediaStreamTrackProcessor = FakeTrackProcessor;
    win.MediaStreamTrackGenerator = FakeTrackGenerator;
    win.AudioData = FakeAudioData;
    win.MediaStream = class FakeMediaStream {
      constructor(tracks) {
        this.tracks = tracks;
      }
    };
  }

  const frame = {
    win,
    parent,
    doc,
    log,
    contextStarts,
    statuses: () => parent.messages.map((m) => m.data),
    last: () => parent.messages.at(-1)?.data,
    // OpenStand's page sending a command, as the frame sees it.
    command(data, { origin = parentOrigin, source = parent } = {}) {
      return win.dispatch("message", { data: { openstandPitch: 1, ...data }, origin, source });
    },
    // A DOM change that the observers watching `target` (the player's classes, or the document) see.
    mutate(target) {
      for (const observer of [...log.observers]) {
        if (observer.targets.some((t) => t.target === target)) observer.callback([], observer);
      }
    },
    setAd(showing) {
      const names = doc.player.classList.names;
      if (showing) names.add("ad-showing");
      else names.delete("ad-showing");
      frame.mutate(doc.player);
    },
    // The first <video>'s nodes: its source and direct path, the shifted path (wet) and the tone chain
    // after both (its biquads in order, then its level), whose output goes to the speakers.
    graph() {
      const context = log.contexts.at(-1);
      const gains = context.created.filter((n) => n.kind === "gain");
      const biquads = context.created.filter((n) => n.kind === "biquad");
      const [bass, mid, treble, highpass, presence, lowpass, lowShelf] = biquads;
      const level = gains.find((g) => g !== gains[0] && g !== gains[1] && lowShelf?.outputs.includes(g));
      const tone = { input: biquads[0], bass, mid, treble, highpass, presence, lowpass, lowShelf, level };
      return { context, source: context.created.find((n) => n.kind === "media-source"), direct: gains[0], wet: gains[1], tone };
    },
  };
  return frame;
}

// A 10 ms chunk from the track processor: a stereo sine, or with rightSilent a sine on the left only.
function chunk(frames = 480, timestamp = 0, hz = 440, { rightSilent = false } = {}) {
  const planes = [new Float32Array(frames), new Float32Array(frames)];
  for (let i = 0; i < frames; i++) planes[0][i] = 0.5 * Math.sin((2 * Math.PI * hz * (timestamp / 1e6 * 48000 + i)) / 48000);
  if (!rightSilent) planes[1].set(planes[0]);
  return {
    numberOfFrames: frames,
    numberOfChannels: 2,
    sampleRate: 48000,
    timestamp,
    closed: false,
    copyTo(destination, { planeIndex, format }) {
      assert.equal(format, "f32-planar");
      destination.set(planes[planeIndex]);
    },
    close() {
      this.closed = true;
    },
  };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

async function engaged(options) {
  const frame = fakeFrame(options);
  installOpenStandPitch(frame.win, options?.config ?? ELECTRON);
  frame.command({ cmd: "set", semitones: 3, cents: 0 });
  await flush();
  return frame;
}

test("installs only in a frame whose parent is the app page at the top, and starts dormant", () => {
  const cases = [
    [{ topLevel: true }, false],
    [{ ancestors: ["https://www.example.com"] }, false],
    [{ ancestors: [APP, "https://www.youtube-nocookie.com"] }, false], // nested one level deeper
    [{ ancestors: [] }, false],
    [{ noAncestorOrigins: true }, false],
    [{}, true],
  ];
  for (const [options, installs] of cases) {
    const frame = fakeFrame(options);
    assert.equal(installOpenStandPitch(frame.win, ELECTRON), installs, JSON.stringify(options));
    assert.equal(frame.win.count("message"), installs ? 1 : 0);
    assert.deepEqual(frame.parent.messages, installs ? [{ data: dormant(), targetOrigin: APP }] : []);
    // Dormant: no AudioContext, no element source, no observers, no listeners on the document.
    assert.equal(frame.log.contexts.length, 0);
    assert.equal(frame.log.observers.size, 0);
    assert.equal(frame.doc.listeners.length, 0);
  }
});

function dormant(semitones = 0, cents = 0) {
  return { openstandPitch: 1, type: "status", state: "dormant", semitones, cents };
}

test("takes commands only from the parent window at the parent origin, and only its own", () => {
  const frame = fakeFrame();
  installOpenStandPitch(frame.win, ELECTRON);
  const sibling = { postMessage() {} };
  assert.equal(frame.command({ cmd: "ping" }, { source: sibling }).stopped, false);
  assert.equal(frame.command({ cmd: "ping" }, { origin: "https://www.youtube-nocookie.com" }).stopped, false);
  assert.equal(frame.command({ cmd: "set", semitones: 3 }, { origin: "https://evil.example" }).stopped, false);
  // YouTube's own API messages come from the same parent; they must reach YouTube's listeners.
  for (const data of ['{"event":"command","func":"playVideo"}', null, { openstandPitch: 2, cmd: "ping" }]) {
    assert.equal(frame.win.dispatch("message", { data, origin: APP, source: frame.parent }).stopped, false);
  }
  assert.equal(frame.parent.messages.length, 1, "only the status sent on install");
  assert.equal(frame.log.contexts.length, 0);

  assert.equal(frame.command({ cmd: "ping" }).stopped, true);
  assert.equal(frame.command({ cmd: "unknown" }).stopped, true);
  assert.deepEqual(frame.parent.messages.slice(1), [{ data: dormant(), targetOrigin: APP }]);
});

test("a key of 0 answers without touching the video's audio", async () => {
  const frame = fakeFrame();
  installOpenStandPitch(frame.win, ELECTRON);
  frame.command({ cmd: "set", semitones: 0, cents: 0 });
  frame.command({ cmd: "set", semitones: "0", cents: -0.2 });
  await flush();
  assert.deepEqual(frame.statuses(), [dormant(), dormant(), dormant()]);
  assert.equal(frame.log.contexts.length, 0);
  assert.equal(frame.log.mediaSources.length, 0);
  assert.equal(frame.log.observers.size, 0);
});

test("the first shift engages the track pump: the video's audio goes through the shifter, 64 ms behind", async () => {
  const frame = await engaged();
  const video = frame.doc.videos[0];
  assert.equal(frame.log.contexts.length, 1);
  assert.deepEqual(frame.log.contexts[0].options, { latencyHint: "interactive" });
  assert.deepEqual(frame.log.mediaSources, [video]);
  assert.deepEqual(frame.last(), {
    openstandPitch: 1,
    type: "status",
    state: "shifting",
    semitones: 3,
    cents: 0,
    engine: "track-pump",
    latencyMs: 64,
  });
  const { context, source, direct, wet, tone } = frame.graph();
  assert.ok(source.outputs.includes(direct) && direct.outputs.includes(tone.input));
  assert.ok(wet.outputs.includes(tone.input));
  assert.ok(tone.level.outputs.includes(context.destination), "the tone chain goes to the speakers");
  assert.equal(context.destination.outputs.length, 0);
  assert.equal(tone.level.gain.value, 1, "a flat tone keeps the level");
  // The engine fills before the crossfade, so the sound does not dip.
  assert.equal(direct.gain.value, 1);
  assert.equal(wet.gain.value, 0);
  await wait(90);
  assert.equal(direct.gain.value, 0);
  assert.equal(wet.gain.value, 1);

  // Audio flows: each chunk from the processor comes out of the generator, shifted and in stereo.
  const [processor] = frame.log.processors;
  const [generator] = frame.log.generators;
  const sink = context.created.find((n) => n.kind === "stream-destination");
  assert.ok(source.outputs.includes(sink));
  assert.equal(processor.track, sink.stream.getAudioTracks()[0]);
  const back = context.created.find((n) => n.kind === "stream-source");
  assert.deepEqual(back.stream.tracks, [generator]);
  assert.ok(back.outputs.includes(wet));
  const chunks = [];
  for (let i = 0; i < 12; i++) {
    chunks.push(chunk(480, i * 10000));
    processor.push(chunks.at(-1));
    await flush();
  }
  assert.equal(generator.written.length, 12);
  assert.ok(chunks.every((c) => c.closed), "every input chunk is closed");
  const out = generator.written.at(-1);
  assert.equal(out.numberOfFrames, 480);
  assert.equal(out.numberOfChannels, 2);
  assert.equal(out.sampleRate, 48000);
  assert.equal(out.timestamp, 110000);
  assert.equal(out.format, "f32-planar");
  assert.ok(out.data.some((v) => Math.abs(v) > 0.05), "after the shifter's 2048-sample delay there is sound");
});

test("back at 0 the audio passes unchanged and the engine stops; a new shift reuses the graph", async () => {
  const frame = await engaged();
  await wait(90);
  const { direct, wet } = frame.graph();
  const [processor] = frame.log.processors;
  const [generator] = frame.log.generators;
  frame.command({ cmd: "set", semitones: 0, cents: 0 });
  assert.deepEqual(frame.last(), { openstandPitch: 1, type: "status", state: "ready", engine: "track-pump", semitones: 0, cents: 0 });
  assert.equal(direct.gain.value, 1);
  assert.equal(wet.gain.value, 0);
  // The shifted sound fades out over about 60 ms, so the engine keeps feeding it until the fade is over.
  assert.ok(!processor.cancelled && !generator.closed, "the engine runs on while the shifted sound fades");
  await wait(150);
  assert.ok(processor.cancelled && processor.track.stopped, "the processor side is closed");
  assert.ok(generator.closed && generator.stopped, "the generator side is closed");

  frame.command({ cmd: "set", semitones: -2, cents: 15 });
  await flush();
  assert.equal(frame.last().state, "shifting");
  assert.equal(frame.log.contexts.length, 1, "the same AudioContext");
  assert.equal(frame.log.mediaSources.length, 1, "createMediaElementSource once, for good");
  assert.equal(frame.log.processors.length, 2, "a fresh pump");
});

test("a shift again while the sound fades back keeps the same engine running", async () => {
  const frame = await engaged();
  await wait(90);
  const { direct, wet } = frame.graph();
  const [processor] = frame.log.processors;
  const [generator] = frame.log.generators;
  frame.command({ cmd: "set", semitones: 0, cents: 0 });
  await wait(30);
  frame.command({ cmd: "set", semitones: 2, cents: 0 });
  // Well past the moment the fade back would have stopped the engine.
  await wait(150);
  assert.equal(frame.last().state, "shifting");
  assert.deepEqual([direct.gain.value, wet.gain.value], [0, 1]);
  assert.ok(!processor.cancelled && !generator.closed, "the engine feeding the shifted sound still runs");
  assert.equal(frame.log.processors.length, 1, "the same pump, never restarted");
  processor.push(chunk(480, 0));
  await flush();
  assert.equal(generator.written.length, 1, "audio still flows through it");
});

test("the right channel stays apart from the left through the track pump", async () => {
  const frame = await engaged();
  const [processor] = frame.log.processors;
  const [generator] = frame.log.generators;
  for (let i = 0; i < 12; i++) {
    processor.push(chunk(480, i * 10000, 440, { rightSilent: true }));
    await flush();
  }
  const out = generator.written.at(-1);
  const left = out.data.subarray(0, 480);
  const right = out.data.subarray(480);
  assert.ok(left.some((v) => Math.abs(v) > 0.05), "the left channel's tone comes out on the left");
  assert.ok(right.every((v) => v === 0), "the silent right channel stays silent");
});

test("cents alone engage it, and the key is clamped to ±12 semitones and ±50 cents", async () => {
  const frame = fakeFrame();
  installOpenStandPitch(frame.win, ELECTRON);
  frame.command({ cmd: "set", semitones: 0, cents: 25 });
  await flush();
  assert.equal(frame.last().state, "shifting");
  frame.command({ cmd: "set", semitones: 40, cents: -90 });
  assert.deepEqual([frame.last().semitones, frame.last().cents], [12, -50]);
  frame.command({ cmd: "set", semitones: -2.6, cents: 7.4 });
  assert.deepEqual([frame.last().semitones, frame.last().cents], [-3, 7]);
  frame.command({ cmd: "set", semitones: "high", cents: Infinity });
  assert.deepEqual([frame.last().state, frame.last().semitones, frame.last().cents], ["ready", 0, 0]);
});

test("without the track APIs it uses a ScriptProcessor, with the buffer size of the app", async () => {
  for (const [config, latencyMs] of [
    [ELECTRON, 128],
    [{ parentOrigin: APP, bufferSize: 4096 }, 213],
  ]) {
    const frame = await engaged({ trackPump: false, config });
    assert.deepEqual(frame.last(), {
      openstandPitch: 1,
      type: "status",
      state: "shifting",
      semitones: 3,
      cents: 0,
      engine: "script-processor",
      latencyMs,
    });
    const { context, source, wet } = frame.graph();
    const node = context.created.find((n) => n.kind === "script-processor");
    assert.deepEqual([node.bufferSize, node.channels], [config.bufferSize, [2, 2]]);
    assert.ok(source.outputs.includes(node) && node.outputs.includes(wet));
    // The callback runs the shifter on the node's buffers.
    const input = [new Float32Array(config.bufferSize).fill(0.25), new Float32Array(config.bufferSize).fill(0.25)];
    const output = [new Float32Array(config.bufferSize), new Float32Array(config.bufferSize)];
    const buffer = (planes) => ({ length: planes[0].length, numberOfChannels: 2, getChannelData: (c) => planes[c] });
    node.onaudioprocess({ inputBuffer: buffer(input), outputBuffer: buffer(output) });
    frame.command({ cmd: "set", semitones: 0, cents: 0 });
    await wait(150);
    assert.equal(node.onaudioprocess, null);
    assert.ok(!source.outputs.includes(node), "disconnected once back at 0");
  }
});

test("a track pump that breaks hands over to the ScriptProcessor", async () => {
  const frame = await engaged();
  frame.log.processors[0].fail(new Error("track ended"));
  await flush();
  assert.equal(frame.last().state, "shifting");
  assert.equal(frame.last().engine, "script-processor");
  assert.equal(frame.last().latencyMs, 128);
  assert.ok(frame.log.generators[0].stopped);
});

test("when neither engine starts, the video keeps its own sound and key change is unavailable", async () => {
  const frame = fakeFrame();
  installOpenStandPitch(frame.win, ELECTRON);
  const refuse = () => {
    throw new Error("NotSupportedError");
  };
  frame.win.AudioContext.prototype.createMediaStreamDestination = refuse;
  frame.win.AudioContext.prototype.createScriptProcessor = refuse;
  frame.command({ cmd: "set", semitones: 3, cents: 0 });
  await flush();
  assert.deepEqual(frame.last(), {
    openstandPitch: 1,
    type: "status",
    state: "unavailable",
    reason: "engine-failed",
    engine: "script-processor",
    semitones: 3,
    cents: 0,
  });
  const { source, direct, wet } = frame.graph();
  assert.ok(source.outputs.includes(direct));
  assert.deepEqual([direct.gain.value, wet.gain.value], [1, 0]);
});

test("ads pass through: nothing engages while one shows, and an engaged graph goes direct", async () => {
  const frame = fakeFrame();
  installOpenStandPitch(frame.win, ELECTRON);
  frame.setAd(true);
  frame.command({ cmd: "set", semitones: 3, cents: 0 });
  await flush();
  assert.deepEqual(frame.last(), { openstandPitch: 1, type: "status", state: "bypassed", reason: "ad", semitones: 3, cents: 0 });
  assert.equal(frame.log.contexts.length, 0, "not engaged during the ad");

  frame.setAd(false);
  await flush();
  assert.equal(frame.last().state, "shifting");
  await wait(90);
  const { direct, wet } = frame.graph();
  frame.setAd(true);
  assert.equal(frame.last().state, "bypassed");
  assert.equal(frame.last().reason, "ad");
  assert.deepEqual([direct.gain.value, wet.gain.value], [1, 0]);
  frame.doc.player.classList.names.delete("ad-showing");
  frame.doc.player.classList.names.add("ad-interrupting");
  frame.mutate(frame.doc.player);
  assert.equal(frame.last().reason, "ad");
  frame.doc.player.classList.names.delete("ad-interrupting");
  frame.mutate(frame.doc.player);
  assert.equal(frame.last().state, "shifting");
});

test("protected (EME) media is never engaged, and an engaged video that turns protected goes direct", async () => {
  const frame = fakeFrame();
  installOpenStandPitch(frame.win, ELECTRON);
  frame.doc.videos[0].mediaKeys = {};
  frame.command({ cmd: "set", semitones: 3, cents: 0 });
  await flush();
  assert.deepEqual(frame.last(), { openstandPitch: 1, type: "status", state: "bypassed", reason: "protected", semitones: 3, cents: 0 });
  assert.equal(frame.log.contexts.length, 0);

  const other = await engaged();
  await wait(90);
  const { direct, wet } = other.graph();
  other.doc.dispatch("encrypted", { target: other.doc.videos[0] });
  assert.equal(other.last().state, "bypassed");
  assert.equal(other.last().reason, "protected");
  assert.deepEqual([direct.gain.value, wet.gain.value], [1, 0]);
});

test("each source in the same <video> is judged on its own: a clear video after a protected one shifts", async () => {
  // YouTube plays the next video (or an ad) in the same element: a new source starts with loadstart.
  const frame = await engaged();
  await wait(90);
  const video = frame.doc.videos[0];
  const { direct, wet } = frame.graph();
  frame.doc.dispatch("loadstart", { target: video });
  frame.doc.dispatch("encrypted", { target: video });
  video.mediaKeys = {};
  frame.doc.dispatch("play", { target: video });
  assert.deepEqual([frame.last().state, frame.last().reason], ["bypassed", "protected"]);
  // The next source is clear, but the keys are still attached: still protected.
  frame.doc.dispatch("loadstart", { target: video });
  assert.deepEqual([frame.last().state, frame.last().reason], ["bypassed", "protected"]);
  video.mediaKeys = null;
  frame.doc.dispatch("play", { target: video });
  assert.equal(frame.last().state, "shifting");
  await wait(90);
  assert.deepEqual([direct.gain.value, wet.gain.value], [0, 1]);

  // A source that fired "encrypted" before its keys arrived counts until a new source starts.
  frame.doc.dispatch("encrypted", { target: video });
  assert.equal(frame.last().reason, "protected");
  frame.doc.dispatch("loadstart", { target: video });
  assert.equal(frame.last().state, "shifting");

  // Never engaged because the first video was protected: the clear one after it is.
  const fresh = fakeFrame();
  installOpenStandPitch(fresh.win, ELECTRON);
  fresh.doc.videos[0].mediaKeys = {};
  fresh.command({ cmd: "set", semitones: 3, cents: 0 });
  fresh.doc.dispatch("encrypted", { target: fresh.doc.videos[0] });
  await flush();
  assert.equal(fresh.log.contexts.length, 0);
  fresh.doc.videos[0].mediaKeys = null;
  fresh.doc.dispatch("loadstart", { target: fresh.doc.videos[0] });
  await flush();
  assert.equal(fresh.last().state, "shifting");
  assert.deepEqual(fresh.log.mediaSources, [fresh.doc.videos[0]]);
});

test("an AudioContext that cannot start is closed without touching the video, and a play tries again", async () => {
  const frame = fakeFrame({ contextStarts: "never" });
  installOpenStandPitch(frame.win, ELECTRON);
  frame.command({ cmd: "set", semitones: 3, cents: 0 });
  assert.deepEqual(frame.last(), dormant(3));
  await wait(1600);
  assert.deepEqual(frame.last(), { openstandPitch: 1, type: "status", state: "bypassed", reason: "suspended", semitones: 3, cents: 0 });
  assert.equal(frame.log.contexts[0].state, "closed");
  assert.equal(frame.log.mediaSources.length, 0, "the video's audio was never handed over");

  frame.contextStarts = "on-resume";
  frame.doc.dispatch("play", { target: frame.doc.videos[0] });
  await flush();
  assert.equal(frame.last().state, "shifting");
  assert.equal(frame.log.contexts.length, 2);
  assert.equal(frame.log.mediaSources.length, 1);
});

test("the next set after a blocked start tries a new AudioContext too", async () => {
  const frame = fakeFrame({ contextStarts: "never" });
  installOpenStandPitch(frame.win, ELECTRON);
  frame.command({ cmd: "set", semitones: 3, cents: 0 });
  await wait(1600);
  assert.equal(frame.last().reason, "suspended");
  frame.contextStarts = "on-resume";
  frame.command({ cmd: "set", semitones: 4, cents: 0 });
  await flush();
  assert.equal(frame.last().state, "shifting");
  assert.deepEqual(frame.log.contexts.map((c) => c.state), ["closed", "running"]);
});

test("an engaged context that stops running is resumed by the next play or set", async () => {
  const frame = await engaged();
  await wait(90);
  const { context, direct, wet } = frame.graph();
  let resumes = 0;
  const resume = context.resume.bind(context);
  context.resume = () => {
    resumes++;
    return resume();
  };
  const suspend = () => {
    context.state = "suspended";
    context.dispatch("statechange");
  };
  suspend();
  assert.deepEqual([frame.last().state, frame.last().reason], ["bypassed", "suspended"]);
  assert.deepEqual([direct.gain.value, wet.gain.value], [1, 0]);
  frame.doc.dispatch("play", { target: frame.doc.videos[0] });
  assert.equal(resumes, 1);
  assert.equal(frame.last().state, "shifting");

  // The video plays only through the context, so even a set to the original key must get it running.
  suspend();
  frame.command({ cmd: "set", semitones: 0, cents: 0 });
  assert.equal(resumes, 2);
  assert.equal(context.state, "running");
  assert.equal(frame.last().state, "ready");
  assert.equal(frame.log.contexts.length, 1, "the same context throughout");
});

test("waits for the player's video, then engages when it appears", async () => {
  const frame = fakeFrame({ player: false, video: false });
  installOpenStandPitch(frame.win, ELECTRON);
  frame.command({ cmd: "set", semitones: 3, cents: 0 });
  await flush();
  assert.deepEqual(frame.last(), { openstandPitch: 1, type: "status", state: "bypassed", reason: "no-video", semitones: 3, cents: 0 });
  frame.doc.player = { classList: new FakeClassList(["html5-video-player"]) };
  frame.mutate(frame.doc);
  assert.equal(frame.log.contexts.length, 0, "a player without a video is not enough");
  frame.doc.videos.push(new FakeVideo());
  frame.mutate(frame.doc);
  await flush();
  assert.equal(frame.last().state, "shifting");
  assert.ok(![...frame.log.observers].some((o) => o.targets.some((t) => t.target === frame.doc)), "stops watching the page");
});

test("a seek clears the shifter, so audio from before the jump does not carry over", async () => {
  const frame = await engaged();
  const [processor] = frame.log.processors;
  const [generator] = frame.log.generators;
  for (let i = 0; i < 10; i++) {
    processor.push(chunk(480, i * 10000));
    await flush();
  }
  assert.ok(generator.written.at(-1).data.some((v) => Math.abs(v) > 0.05));
  frame.doc.videos[0].dispatch("seeking");
  processor.push(chunk(480, 100000));
  await flush();
  assert.ok(generator.written.at(-1).data.every((v) => v === 0), "silence until new audio has filled the shifter");
});

test("no Web Audio, or a video already taken by something else: unavailable, with the reason", async () => {
  const frame = fakeFrame();
  frame.win.AudioContext = undefined;
  installOpenStandPitch(frame.win, ELECTRON);
  frame.command({ cmd: "set", semitones: 3, cents: 0 });
  assert.deepEqual(frame.last(), { openstandPitch: 1, type: "status", state: "unavailable", reason: "no-audio", semitones: 3, cents: 0 });

  const taken = fakeFrame();
  taken.doc.videos[0].capturedBy = "another script";
  installOpenStandPitch(taken.win, ELECTRON);
  taken.command({ cmd: "set", semitones: 3, cents: 0 });
  await flush();
  assert.deepEqual(taken.last(), { openstandPitch: 1, type: "status", state: "unavailable", reason: "attach-failed", semitones: 3, cents: 0 });
  assert.equal(taken.log.contexts[0].state, "closed");
});

// YouTube swapping its <video>: the old element leaves the page and a new one plays.
function swapVideo(frame, next) {
  frame.doc.videos[0].isConnected = false;
  next.isConnected = true;
  frame.doc.videos = [next];
  frame.doc.dispatch("play", { target: next });
}

test("a <video> that YouTube replaces keeps its direct path, and the engine moves to the new one", async () => {
  const frame = await engaged();
  await wait(90);
  const first = frame.doc.videos[0];
  const { context, source: firstSource, direct: firstDirect, tone } = frame.graph();
  const second = new FakeVideo();
  swapVideo(frame, second);
  await flush();
  // The first element plays only through this context now, so the context stays, and running.
  assert.equal(context.state, "running");
  assert.equal(frame.log.contexts.length, 1);
  assert.deepEqual(frame.log.mediaSources, [first, second]);
  assert.ok(firstSource.outputs.includes(firstDirect) && firstDirect.outputs.includes(tone.input));
  assert.equal(firstDirect.gain.value, 1, "the old element is heard unshifted if it plays");
  const [oldSink, newSink] = context.created.filter((n) => n.kind === "stream-destination");
  const secondSource = context.created.filter((n) => n.kind === "media-source")[1];
  assert.ok(!firstSource.outputs.includes(oldSink), "the old element's pump is gone");
  assert.ok(secondSource.outputs.includes(newSink), "the engine works on the new element");
  assert.equal(frame.last().state, "shifting");
  await wait(90);
  const secondSource2 = context.created.filter((n) => n.kind === "media-source")[1];
  const secondDirect = secondSource2.outputs.find((n) => n.kind === "gain");
  assert.ok(secondDirect.outputs.includes(tone.input), "the new element's direct path goes through the tone chain too");
  assert.deepEqual([secondDirect.gain.value, frame.graph().wet.gain.value], [0, 1]);
});

test("a replaced <video> that YouTube brings back gets its own source again", async () => {
  const frame = await engaged();
  const first = frame.doc.videos[0];
  const second = new FakeVideo();
  swapVideo(frame, second);
  await flush();
  swapVideo(frame, first);
  await flush();
  assert.deepEqual(frame.log.mediaSources, [first, second], "createMediaElementSource once per element");
  assert.equal(frame.last().state, "shifting");
  const { context, source: firstSource } = frame.graph();
  const sinks = context.created.filter((n) => n.kind === "stream-destination");
  assert.equal(sinks.length, 3);
  assert.ok(firstSource.outputs.includes(sinks[2]), "the engine is back on the first element");
  frame.command({ cmd: "set", semitones: 5, cents: 0 });
  assert.equal(frame.last().state, "shifting", "and key change goes on working");
  assert.deepEqual(frame.log.contexts.map((c) => c.state), ["running"]);
});

test("a swap at the original key leaves the new <video> untouched until a shift", async () => {
  const frame = await engaged();
  frame.command({ cmd: "set", semitones: 0, cents: 0 });
  const second = new FakeVideo();
  swapVideo(frame, second);
  await flush();
  assert.deepEqual(frame.log.mediaSources, [frame.log.mediaSources[0]], "the new element plays on its own");
  assert.deepEqual(frame.last(), { openstandPitch: 1, type: "status", state: "ready", engine: "track-pump", semitones: 0, cents: 0 });
  frame.command({ cmd: "set", semitones: 1, cents: 0 });
  assert.equal(frame.log.mediaSources.at(-1), second);
  assert.equal(frame.last().state, "shifting");
});

test("a second injection only announces the controller that is already there", () => {
  const frame = fakeFrame();
  assert.equal(installOpenStandPitch(frame.win, ELECTRON), true);
  assert.equal(installOpenStandPitch(frame.win, ELECTRON), true);
  assert.equal(frame.win.count("message"), 1);
  assert.deepEqual(frame.statuses(), [dormant(), dormant()]);
  frame.command({ cmd: "ping" });
  assert.equal(frame.parent.messages.length, 3, "one answer per ping");
});

// The Tone popover's EQ and focus (tone-chain.js), applied after the shifter.
async function toned(tone, options) {
  const frame = fakeFrame(options);
  installOpenStandPitch(frame.win, options?.config ?? ELECTRON);
  frame.command({ cmd: "set", semitones: 0, cents: 0, ...tone });
  await flush();
  return frame;
}
const close = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 1e-9, `${label}: ${actual} is not ${expected}`);

test("a flat tone at the original key stays dormant, whatever form it comes in", async () => {
  const frame = await toned({ eq: { bass: 0, mid: 0, treble: 0 }, focus: "off" });
  frame.command({ cmd: "set", semitones: 0, cents: 0, eq: { bass: 0.3, mid: "0" }, focus: "loud" });
  frame.command({ cmd: "set", semitones: 0, cents: 0, eq: null, focus: 7 });
  await flush();
  assert.deepEqual(frame.statuses(), [dormant(), dormant(), dormant(), dormant()]);
  assert.equal(frame.log.contexts.length, 0);
  assert.equal(frame.log.mediaSources.length, 0);
});

test("an EQ engages it with no delay and no engine: only the tone chain changes the sound", async () => {
  const frame = await toned({ eq: { bass: 6 } });
  assert.deepEqual(frame.last(), {
    openstandPitch: 1,
    type: "status",
    state: "shifting",
    semitones: 0,
    cents: 0,
    eq: { bass: 6, mid: 0, treble: 0 },
    engine: "track-pump",
    latencyMs: 0,
  });
  assert.deepEqual(frame.log.mediaSources, [frame.doc.videos[0]]);
  assert.equal(frame.log.processors.length, 0, "no shifter runs for the tone alone");
  const { direct, wet, tone } = frame.graph();
  assert.deepEqual([direct.gain.value, wet.gain.value], [1, 0]);
  assert.deepEqual([tone.bass.gain.value, tone.mid.gain.value, tone.treble.gain.value], [6, 0, 0]);
  close(tone.level.gain.value, 10 ** (-eqPeakDb({ bass: 6 }) / 20), "the boost's headroom");
  assert.ok(tone.level.gain.value < 0.51 && tone.level.gain.value > 0.49, "about -6 dB");

  // Back to flat: the sound passes unchanged, and the frame says ready, as at the original key.
  frame.command({ cmd: "set", semitones: 0, cents: 0 });
  assert.deepEqual(frame.last(), { openstandPitch: 1, type: "status", state: "ready", engine: "track-pump", semitones: 0, cents: 0 });
  assert.deepEqual([tone.bass.gain.value, tone.level.gain.value], [0, 1]);
});

test("the focus presets set their filters, on top of the EQ; an unknown name is off", async () => {
  const frame = await toned({ focus: "bouzouki" });
  assert.equal(frame.last().state, "shifting");
  assert.equal(frame.last().focus, "bouzouki");
  assert.equal(frame.last().eq, undefined, "a flat EQ is left out");
  const { tone } = frame.graph();
  assert.deepEqual(
    [tone.highpass.frequency.value, tone.presence.gain.value, tone.lowpass.frequency.value, tone.lowShelf.gain.value],
    [110, 4, 7500, 0],
  );
  // Bouzouki's +4 dB at 2.2 kHz takes its headroom, as an EQ boost does: nothing comes out louder than it was.
  close(tone.level.gain.value, 10 ** (-tonePeakDb({}, "bouzouki") / 20), "Bouzouki's headroom");
  assert.ok(tone.level.gain.value > 0.62 && tone.level.gain.value < 0.65, "about -4 dB");

  frame.command({ cmd: "set", semitones: 0, cents: 0, eq: { treble: -4 }, focus: "lessbass" });
  assert.deepEqual([frame.last().focus, frame.last().eq], ["lessbass", { bass: 0, mid: 0, treble: -4 }]);
  assert.deepEqual(
    [tone.highpass.frequency.value, tone.presence.gain.value, tone.lowpass.frequency.value, tone.lowShelf.gain.value],
    [0, 0, 24000, -12],
  );
  assert.deepEqual([tone.treble.gain.value, tone.level.gain.value], [-4, 1], "a cut keeps the level");

  frame.command({ cmd: "set", semitones: 0, cents: 0, focus: "loud" });
  assert.equal(frame.last().state, "ready");
  assert.equal(frame.last().focus, undefined);
  assert.deepEqual([tone.lowShelf.gain.value, tone.treble.gain.value], [0, 0]);
});

test("the key and the tone together: the status carries both, with the shifter's latency", async () => {
  const frame = await toned({ eq: { bass: 40, mid: -2.6, treble: "x" }, focus: "bouzouki" });
  frame.command({ cmd: "set", semitones: 3, cents: 0, eq: { bass: 40, mid: -2.6, treble: "x" }, focus: "bouzouki" });
  await flush();
  assert.deepEqual(frame.last(), {
    openstandPitch: 1,
    type: "status",
    state: "shifting",
    semitones: 3,
    cents: 0,
    eq: { bass: 12, mid: -3, treble: 0 },
    focus: "bouzouki",
    engine: "track-pump",
    latencyMs: 64,
  });
  const { tone } = frame.graph();
  assert.deepEqual([tone.bass.gain.value, tone.mid.gain.value], [12, -3]);
  // Only a change reaches the filters: the same tone again with another key leaves them be.
  const glides = tone.bass.gain.targets.length;
  frame.command({ cmd: "set", semitones: 5, cents: 10, eq: { bass: 12, mid: -3 }, focus: "bouzouki" });
  assert.equal(tone.bass.gain.targets.length, glides);
  assert.equal(frame.last().semitones, 5);
});

test("ads and a stopped context hear the tone flat, and get it back after", async () => {
  const frame = await toned({ eq: { mid: 5 }, focus: "lessbass" });
  const { context, tone } = frame.graph();
  assert.deepEqual([tone.mid.gain.value, tone.lowShelf.gain.value], [5, -12]);
  frame.setAd(true);
  assert.deepEqual([frame.last().state, frame.last().reason], ["bypassed", "ad"]);
  assert.deepEqual([tone.mid.gain.value, tone.lowShelf.gain.value, tone.level.gain.value], [0, 0, 1]);
  frame.setAd(false);
  assert.equal(frame.last().state, "shifting");
  assert.deepEqual([tone.mid.gain.value, tone.lowShelf.gain.value], [5, -12]);

  context.state = "suspended";
  context.dispatch("statechange");
  assert.deepEqual([frame.last().state, frame.last().reason], ["bypassed", "suspended"]);
  assert.equal(tone.mid.gain.value, 0);
  frame.doc.dispatch("play", { target: frame.doc.videos[0] });
  assert.equal(frame.last().state, "shifting");
  assert.equal(tone.mid.gain.value, 5);
});

test("a tone during an ad waits: nothing engages until the ad is over", async () => {
  const frame = fakeFrame();
  installOpenStandPitch(frame.win, ELECTRON);
  frame.setAd(true);
  frame.command({ cmd: "set", semitones: 0, cents: 0, eq: { treble: 3 } });
  await flush();
  assert.deepEqual(frame.last(), {
    openstandPitch: 1,
    type: "status",
    state: "bypassed",
    reason: "ad",
    semitones: 0,
    cents: 0,
    eq: { bass: 0, mid: 0, treble: 3 },
  });
  assert.equal(frame.log.contexts.length, 0);
  frame.setAd(false);
  await flush();
  assert.equal(frame.last().state, "shifting");
  assert.equal(frame.graph().tone.treble.gain.value, 3);
});
