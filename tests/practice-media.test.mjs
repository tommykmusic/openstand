// The media interface (src/practice/media.js) over fakes: the YouTube adapter's loop (a timer plus
// seekTo, with a fake clock), its events and key, and the Recording adapter over a fake engine and
// over the real <audio> player. Their capabilities must agree with sessions.js.
import test from "node:test";
import assert from "node:assert/strict";
import { resolveObjectURL } from "node:buffer";
import {
  capabilityOptions,
  createRecordingMedia,
  createYouTubeMedia,
} from "../src/practice/media.js";
import { sourceCapabilities } from "../src/practice/sessions.js";
import { MediaElementRecordingPlayer } from "../src/audio/recording-fallback.js";

// ── Fakes ─────────────────────────────────────────────────────────────────────────────────────

function fakeClock() {
  let now = 0;
  let id = 0;
  const timers = new Map();
  return {
    now: () => now,
    setTimeout(fn, ms) {
      timers.set(++id, { at: now + Math.max(0, ms), fn });
      return id;
    },
    clearTimeout(timer) {
      timers.delete(timer);
    },
    // Runs the timers due within ms, in order, then moves the clock to the end.
    advance(ms) {
      const end = now + ms;
      for (;;) {
        let next = null;
        for (const entry of timers) if (entry[1].at <= end && (!next || entry[1].at < next[1].at)) next = entry;
        if (!next) break;
        timers.delete(next[0]);
        now = next[1].at;
        next[1].fn();
      }
      now = end;
    },
    get pending() {
      return [...timers.values()].map((timer) => timer.at - now);
    },
  };
}

// The parts of YouTubeAudioController (src/youtube.js) the adapter uses. tick() and state() stand in
// for what YouTube reports; seekTo() reports the new position at once, as the controller does.
class FakeController {
  constructor(appCallback = null) {
    this.onState = appCallback;
    this.ready = true;
    this.videoId = "abcdefghijk";
    this.playing = false;
    this.time = 0;
    this.length = 100;
    this.requestedRate = 1;
    this.reportedRate = 1;
    this.seeks = [];
    this.plays = 0;
    this.volume = 75;
  }
  currentTime() {
    return this.time;
  }
  duration() {
    return this.length;
  }
  actualRate() {
    return this.reportedRate;
  }
  setRate(rate) {
    this.requestedRate = Math.round(Math.max(0.25, Math.min(2, rate)) * 20) / 20;
  }
  seekTo(t) {
    this.seeks.push(t);
    this.time = t;
    this.onState?.({ type: "tick", currentTime: t, duration: this.length, playing: this.playing });
  }
  async play() {
    this.plays += 1;
    this.state(1);
  }
  pause() {
    this.state(2);
  }
  setVolume(value) {
    this.volume = value;
  }
  tick(t) {
    this.time = t;
    this.onState?.({ type: "tick", currentTime: t, duration: this.length, playing: this.playing });
  }
  state(state) {
    this.playing = state === 1 || state === 3;
    this.onState?.({ type: "state", playing: this.playing, state });
  }
}

const fakePitch = (audioFollows = true) => ({
  sets: [],
  tones: [],
  view: { audioFollows, supported: true },
  set(semitones, cents) {
    this.sets.push([semitones, cents]);
  },
  setTone(tone) {
    this.tones.push(tone);
  },
});

function record(media, types = ["timeupdate", "play", "pause", "loop", "loopchange", "ended", "error", "loaded"]) {
  const events = [];
  for (const type of types) media.addEventListener(type, (event) => events.push([type, event.detail]));
  return events;
}

function youTube({ follows = true } = {}) {
  const app = [];
  const controller = new FakeController((event) => app.push(event));
  const clock = fakeClock();
  const pitch = fakePitch(follows);
  const media = createYouTubeMedia(controller, pitch, { clock });
  return { controller, clock, pitch, media, app, events: record(media) };
}

// ── YouTube ───────────────────────────────────────────────────────────────────────────────────

test("YouTube media hears the controller first and still passes every event to the app", () => {
  const { controller, media, app, events } = youTube();
  controller.tick(3);
  assert.equal(app.length, 1);
  assert.deepEqual(events, [["timeupdate", { time: 3 }]]);
  assert.equal(media.currentTime, 3);
  assert.equal(media.duration, 100);
  media.dispose();
  controller.tick(4);
  assert.equal(app.length, 2, "the app's own callback is back");
  assert.equal(events.length, 1, "a disposed media emits nothing");
});

test("YouTube media loops with a timer and seekTo, at the speed YouTube plays", () => {
  const { controller, clock, media, events } = youTube();
  controller.state(1);
  controller.tick(6);
  media.setLoop(5, 10, true);
  assert.deepEqual(media.loop, { a: 5, b: 10, on: true });
  assert.deepEqual(controller.seeks, [], "inside the loop: no jump");
  // (10 − 6) / 1 − 0.04 s of lead.
  assert.deepEqual(clock.pending.map(Math.round), [3960]);
  clock.advance(3959);
  assert.deepEqual(controller.seeks, []);
  clock.advance(1);
  assert.deepEqual(controller.seeks, [5]);
  assert.deepEqual(events.filter(([type]) => type === "loop"), [["loop", { count: 1 }]]);

  // YouTube may report the old position for a moment: it is not taken, and wraps nothing.
  controller.tick(9.99);
  assert.equal(media.currentTime, 5);
  assert.deepEqual(controller.seeks, [5]);
  controller.tick(10.05);
  assert.deepEqual(controller.seeks, [5]);
  // Then it lands, and the timer is set for the next pass, at half speed now.
  controller.reportedRate = 0.5;
  controller.tick(5.02);
  assert.equal(media.currentTime, 5.02);
  assert.deepEqual(clock.pending.map(Math.round), [Math.round(((10 - 5.02) / 0.5 - 0.04) * 1000)]);
  clock.advance(10000);
  assert.deepEqual(events.filter(([type]) => type === "loop").map(([, d]) => d.count), [1, 2]);
});

test("YouTube media wraps at once when a report is already past B", () => {
  const { controller, media } = youTube();
  controller.state(1);
  controller.tick(1);
  media.setLoop(1, 2, true);
  controller.tick(2.3); // the timer was late (a throttled page)
  assert.deepEqual(controller.seeks, [1]);
});

test("YouTube media: no timer while paused or with the loop off", () => {
  const { controller, clock, media } = youTube();
  controller.tick(6);
  media.setLoop(5, 10, true);
  assert.deepEqual(clock.pending, [], "paused");
  controller.state(1);
  controller.tick(6.1);
  assert.equal(clock.pending.length, 1);
  media.setLoop(5, 10, false);
  assert.deepEqual(clock.pending, []);
  assert.deepEqual(media.loop, { a: 5, b: 10, on: false });
  media.setLoop(5, 10, true);
  media.pause();
  assert.deepEqual(clock.pending, []);
  media.setLoop(null);
  assert.equal(media.loop, null);
});

test("YouTube media: a seek outside the loop turns it off; setLoop and play jump to A", () => {
  const { controller, clock, media, events } = youTube();
  controller.tick(20);
  media.setLoop(5, 10, true);
  assert.deepEqual(controller.seeks, [5], "a loop set ahead of the play head starts at A");
  clock.advance(2000);
  media.seek(30);
  assert.deepEqual(media.loop, { a: 5, b: 10, on: false });
  assert.deepEqual(events.at(-1), ["timeupdate", { time: 30, seeked: true }]);
  assert.deepEqual(events.filter(([type]) => type === "loopchange").map(([, d]) => d.loop), [
    { a: 5, b: 10, on: true },
    { a: 5, b: 10, on: false },
  ]);
  media.seek(7); // inside: the loop is off already and stays so
  assert.equal(media.loop.on, false);
  media.setLoop(5, 10, true);
  clock.advance(2000);
  controller.tick(12); // moved on in YouTube's own player while paused
  media.play();
  assert.equal(controller.seeks.at(-1), 5);
  assert.equal(controller.plays, 1);
});

test("YouTube media: playing from YouTube's own button outside the loop also starts at A", () => {
  const { controller, clock, media, events } = youTube();
  media.setLoop(5, 10, true);
  clock.advance(2000);
  controller.time = 40;
  controller.state(1);
  assert.equal(controller.seeks.at(-1), 5);
  assert.deepEqual(events.filter(([type]) => type === "play"), [["play", { time: 5 }]]);
  controller.state(2);
  assert.equal(events.at(-1)[0], "pause");
});

test("YouTube media: the end of the video restarts a loop that is on, or ends with pause and ended", async () => {
  const looped = youTube();
  looped.controller.state(1);
  looped.controller.tick(97);
  looped.media.setLoop(95, 100, true);
  looped.controller.state(0); // the timer lost the race with the end
  await Promise.resolve();
  assert.deepEqual(looped.controller.seeks, [95]);
  assert.equal(looped.controller.plays, 1);
  assert.equal(looped.events.filter(([type]) => type === "ended").length, 0);

  const plain = youTube();
  plain.controller.state(1);
  plain.controller.tick(99.9);
  plain.controller.state(0);
  assert.deepEqual(
    plain.events.filter(([type]) => type !== "timeupdate").map(([type]) => type),
    ["play", "pause", "ended"],
  );
  assert.deepEqual(plain.events.at(-1), ["ended", { time: 100 }]);
});

test("YouTube media: another video clears the loop; errors stop the timer", () => {
  const { controller, clock, media, events } = youTube();
  controller.state(1);
  controller.tick(6);
  media.setLoop(5, 10, true);
  controller.onState({ type: "loaded", videoId: "abcdefghijk", title: "Same", channel: "" });
  assert.notEqual(media.loop, null, "the same video keeps its loop");
  controller.onState({ type: "error", code: 150, kind: "blocked" });
  assert.deepEqual(clock.pending, []);
  assert.deepEqual(events.at(-1), ["error", { code: 150, kind: "blocked", message: "" }]);
  controller.onState({ type: "loaded", videoId: "zzzzzzzzzzz", title: "Other", channel: "Ch" });
  assert.equal(media.loop, null);
  assert.deepEqual(events.at(-1), ["loaded", { videoId: "zzzzzzzzzzz", title: "Other", channel: "Ch" }]);
});

test("YouTube media: speed, key and volume go to the controller and the pitch client", () => {
  const { controller, pitch, media } = youTube();
  media.setRate(0.37);
  assert.equal(controller.requestedRate, 0.35);
  controller.reportedRate = 0;
  assert.equal(media.rate, 0.35, "the requested speed while YouTube has not said");
  controller.reportedRate = 0.35;
  assert.equal(media.rate, 0.35);
  media.setKey(2, -10);
  assert.deepEqual(pitch.sets, [[2, -10]]);
  assert.equal(media.setEq({ bass: 3, mid: 0, treble: -2 }), true);
  assert.equal(media.setFocus("bouzouki"), true);
  assert.deepEqual(pitch.tones, [{ eq: { bass: 3, mid: 0, treble: -2 } }, { focus: "bouzouki" }]);
  media.setVolume(0.5);
  assert.equal(controller.volume, 50);
  media.dispose();
  assert.equal(media.setEq({ bass: 1 }), false);
  assert.equal(pitch.tones.length, 2, "nothing after dispose");
});

test("YouTube media: capabilities follow the pitch client and agree with sessions.js", () => {
  for (const follows of [true, false]) {
    const { media, pitch } = youTube({ follows });
    assert.deepEqual(media.capabilities, { key: follows, cents: follows, exactLoop: false, focus: follows, eq: follows });
    const flags = sourceCapabilities("youtube", { hasScore: true, ...capabilityOptions(media) });
    assert.equal(flags.keyMovesAudio, media.capabilities.key);
    assert.equal(flags.cents, media.capabilities.cents);
    assert.equal(flags.exactLoop, media.capabilities.exactLoop);
    assert.equal(flags.focus, media.capabilities.focus);
    assert.equal(flags.eq, media.capabilities.eq);
    assert.equal(flags.keyScope, follows ? "" : "Score only");
    // The Tone popover stays while the app supports key change, switched on or not (its switch is there).
    assert.equal(media.keyChangeSupported, true);
    assert.equal(flags.tone, true);
    pitch.view = { audioFollows: !follows }; // the view changes as the player answers
    assert.equal(media.capabilities.key, !follows);
  }
  const none = createYouTubeMedia(new FakeController(), null, { clock: fakeClock() });
  assert.equal(none.capabilities.key, false);
  none.setKey(3, 0); // no pitch client: nothing to do, and no error
  assert.equal(none.setEq({ bass: 2 }), false);
  assert.equal(none.setFocus("lessbass"), false);
  assert.equal(none.keyChangeSupported, false);
  assert.equal(sourceCapabilities("youtube", capabilityOptions(none)).tone, false, "a plain browser: no Tone popover on YouTube");
});

test("YouTube media: a seek before the player is ready is passed on without holding a stale position", () => {
  const controller = new FakeController();
  controller.ready = false;
  const media = createYouTubeMedia(controller, null, { clock: fakeClock() });
  media.seek(12);
  assert.deepEqual(controller.seeks, [12]);
  controller.time = 0;
  assert.equal(media.currentTime, 0);
});

// ── Recording over a fake engine ──────────────────────────────────────────────────────────────

class FakeEngine extends EventTarget {
  constructor({ capabilities = { key: true, cents: true, exactLoop: true, focus: true, eq: true }, engine = "worklet", fallbackReason = "" } = {}) {
    super();
    this.capabilities = capabilities;
    this.engine = engine;
    this.fallbackReason = fallbackReason;
    this.calls = [];
    this.duration = 0;
    this.currentTime = 0;
    this.playing = false;
    this.rate = 1;
    this.semitones = 0;
    this.cents = 0;
    this.focus = "off";
    this.disposed = false;
    this._loop = { start: 0, end: 0, enabled: false };
  }
  emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }
  async load() {
    this.duration = 30;
    this._loop = { start: 0, end: 30, enabled: false };
    const info = { duration: 30, sampleRate: 48000, channels: 2, sourceChannels: 2 };
    this.emit("loaded", info);
    return info;
  }
  play() {
    this.calls.push(["play"]);
    this.playing = true;
    this.emit("play", { time: this.currentTime });
    return Promise.resolve();
  }
  pause() {
    this.calls.push(["pause"]);
    this.playing = false;
    this.emit("pause", { time: this.currentTime });
  }
  seek(t) {
    this.calls.push(["seek", t]);
    if (this._loop.enabled && (t < this._loop.start || t >= this._loop.end)) {
      this._loop = { ...this._loop, enabled: false };
      this.emit("loopchange", { ...this._loop });
    }
    this.currentTime = t;
    this.emit("timeupdate", { time: t, seeked: true });
  }
  setLoop(start, end, enabled = true) {
    this.calls.push(["setLoop", start, end, enabled]);
    this._loop = { start, end, enabled };
    this.emit("loopchange", { ...this._loop });
  }
  setLoopEnabled(enabled) {
    this.calls.push(["setLoopEnabled", enabled]);
    if (this._loop.enabled === enabled) return;
    this._loop = { ...this._loop, enabled };
    this.emit("loopchange", { ...this._loop });
  }
  setRate(rate, options) {
    this.calls.push(["setRate", rate, options]);
    this.rate = rate;
  }
  setSemitones(u) {
    this.calls.push(["setSemitones", u]);
    this.semitones = u;
  }
  setCents(c) {
    this.calls.push(["setCents", c]);
    this.cents = c;
  }
  setVolume(v) {
    this.calls.push(["setVolume", v]);
  }
  setFocus(name) {
    this.calls.push(["setFocus", name]);
    this.focus = name;
    return true;
  }
  get eq() {
    return { ...(this._eq ?? { bass: 0, mid: 0, treble: 0 }) };
  }
  setEq(eq) {
    this.calls.push(["setEq", eq]);
    this._eq = { bass: eq.bass ?? 0, mid: eq.mid ?? 0, treble: eq.treble ?? 0 };
    return true;
  }
  peaks(count) {
    return new Float32Array(count).fill(0.5);
  }
  dispose() {
    this.calls.push(["dispose"]);
    this.disposed = true;
  }
}

async function recordingMedia(options) {
  const engine = new FakeEngine(options);
  const media = createRecordingMedia(engine);
  const events = record(media);
  await media.load(new Blob(["x"]), { name: "take.wav" });
  return { engine, media, events };
}

test("Recording media passes the engine's events and state through", async () => {
  const { engine, media, events } = await recordingMedia();
  assert.deepEqual(events, [["loaded", { duration: 30, sampleRate: 48000, channels: 2, sourceChannels: 2 }]]);
  assert.equal(media.kind, "recording");
  assert.equal(media.duration, 30);
  assert.equal(media.loop, null, "the engine's whole-file range is no loop");
  await media.play();
  assert.equal(media.playing, true);
  engine.emit("timeupdate", { time: 1.5 });
  engine.emit("loop", { count: 2 });
  engine.emit("ended", { time: 30 });
  engine.emit("error", { message: "The audio engine stopped. Open the recording again." });
  media.pause();
  assert.deepEqual(
    events.slice(1).map(([type]) => type),
    ["play", "timeupdate", "loop", "ended", "error", "pause"],
  );
  assert.deepEqual(events[5], ["error", { message: "The audio engine stopped. Open the recording again." }]);
  assert.equal(media.peaks(4).length, 4);
});

test("Recording media: the engine's seamless loop as { a, b, on }", async () => {
  const { engine, media, events } = await recordingMedia();
  media.setLoop(12, 4, true); // ends swapped
  assert.deepEqual(engine.calls.at(-1), ["setLoop", 4, 12, true]);
  assert.deepEqual(media.loop, { a: 4, b: 12, on: true });
  media.setLoop(10, 10.1, true); // grown to the shortest loop
  assert.deepEqual(media.loop, { a: 10, b: 10.3, on: true });
  media.seek(20); // outside: the engine turns it off
  assert.deepEqual(media.loop, { a: 10, b: 10.3, on: false });
  media.setLoop(null);
  assert.equal(media.loop, null);
  assert.deepEqual(engine.calls.at(-1), ["setLoopEnabled", false]);
  assert.deepEqual(
    events.filter(([type]) => type === "loopchange").map(([, d]) => d.loop),
    [{ a: 4, b: 12, on: true }, { a: 10, b: 10.3, on: true }, { a: 10, b: 10.3, on: false }, null],
  );
  media.setLoop(2, 6, true);
  await media.load(new Blob(["y"]));
  assert.equal(media.loop, null, "a new file starts without a loop");
  assert.deepEqual(
    events.slice(-2).map(([type, d]) => [type, type === "loopchange" ? d.loop : d.duration]),
    [["loopchange", null], ["loaded", 30]],
  );
});

test("Recording media: speed with atWrap, and only key changes reach the engine", async () => {
  const { engine, media } = await recordingMedia();
  media.setRate(0.8, { atWrap: true });
  assert.deepEqual(engine.calls.at(-1), ["setRate", 0.8, { atWrap: true }]);
  engine.calls.length = 0;
  media.setKey(2, 0);
  media.setKey(2, 0);
  media.setKey(2, 15);
  assert.deepEqual(engine.calls, [["setSemitones", 2], ["setCents", 15]]);
  media.setVolume(0.4);
  engine.calls.length = 0;
  assert.equal(media.setFocus("bouzouki"), true);
  assert.equal(media.setFocus("bouzouki"), true);
  assert.equal(media.setFocus("off"), true);
  assert.deepEqual(engine.calls, [["setFocus", "bouzouki"], ["setFocus", "off"]], "only a change of focus reaches the engine");
  engine.calls.length = 0;
  assert.equal(media.setEq({ bass: 0, mid: 0, treble: 0 }), true);
  assert.equal(media.setEq({ bass: 4, mid: 0, treble: -3 }), true);
  assert.equal(media.setEq({ bass: 4, mid: 0, treble: -3 }), true);
  assert.deepEqual(engine.calls, [["setEq", { bass: 4, mid: 0, treble: -3 }]], "only a change reaches the engine");
});

test("Recording media: dispose lets go of the engine, and nothing comes out afterwards", async () => {
  const { engine, media, events } = await recordingMedia();
  const count = events.length;
  media.dispose();
  assert.deepEqual(engine.calls.at(-1), ["dispose"]);
  engine.emit("timeupdate", { time: 2 });
  media.seek(3);
  media.setKey(5, 0);
  media.setLoop(1, 4, true);
  assert.equal(events.length, count);
  assert.equal(await media.load(new Blob(["z"])), null);
  assert.ok(!engine.calls.some(([name]) => name === "setSemitones" || name === "seek"));
});

test("Recording media: capabilities agree with sessions.js for the worklet engine and the fallback", async () => {
  const fallbackCaps = { key: false, cents: false, exactLoop: false, focus: true, eq: true };
  for (const capabilities of [{ key: true, cents: true, exactLoop: true, focus: true, eq: true }, fallbackCaps]) {
    const { media } = await recordingMedia({ capabilities, fallbackReason: capabilities.key ? "" : "why" });
    assert.deepEqual(media.capabilities, capabilities);
    assert.equal(media.fallbackReason, capabilities.key ? "" : "why");
    for (const hasScore of [true, false]) {
      const flags = sourceCapabilities("recording", { hasScore, ...capabilityOptions(media) });
      assert.equal(flags.keyMovesAudio, capabilities.key);
      assert.equal(flags.cents, capabilities.cents);
      assert.equal(flags.exactLoop, capabilities.exactLoop);
      assert.equal(flags.focus, capabilities.focus);
      assert.equal(flags.eq, capabilities.eq);
      assert.equal(flags.keyScope, hasScore && !capabilities.key ? "Score only" : "");
    }
  }
  assert.deepEqual(capabilityOptions(null), {});
});

// ── Recording over the real <audio> player ────────────────────────────────────────────────────

// An <audio> element that reads the duration from its blob's text ("song:12" is 12 s long).
class FakeAudioElement extends EventTarget {
  constructor() {
    super();
    this.volume = 1;
    this.paused = true;
    this.ended = false;
    this.duration = NaN;
    this.defaultPlaybackRate = 1;
    this.playbackRate = 1;
    this.currentTime = 0;
    this._src = "";
  }
  get src() {
    return this._src;
  }
  set src(url) {
    this._src = url;
    resolveObjectURL(url)
      .text()
      .then((body) => {
        if (this._src !== url) return;
        this.duration = Number(body.split(":")[1]);
        this.dispatchEvent(new Event("loadedmetadata"));
      });
  }
  removeAttribute(name) {
    if (name === "src") this._src = "";
  }
  load() {}
  play() {
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    if (this.paused) return;
    this.paused = true;
    this.dispatchEvent(new Event("pause"));
  }
}

test("Recording media over the real <audio> player: loop, seek and key behave as the adapter says", async () => {
  const element = new FakeAudioElement();
  const player = new MediaElementRecordingPlayer(null, {
    mediaElement: element,
    fallbackCause: "blocked",
    fallbackReason: "Key change isn't available in this browser. Speed and loops still work.",
  });
  const media = createRecordingMedia(player);
  const events = record(media);
  try {
    const info = await media.load(new Blob(["song:12"]), { name: "song.mp3" });
    assert.equal(info.duration, 12);
    assert.equal(media.duration, 12);
    assert.equal(media.loop, null);
    assert.equal(media.capabilities.key, false);
    assert.match(media.fallbackReason, /Speed and loops still work/);
    media.setLoop(2, 5, true);
    assert.deepEqual(media.loop, { a: 2, b: 5, on: true });
    assert.equal(media.currentTime, 2, "a loop set ahead of the play head starts at A");
    media.seek(8);
    assert.deepEqual(media.loop, { a: 2, b: 5, on: false });
    assert.equal(media.currentTime, 8);
    media.setKey(3, 20); // the fallback keeps the key
    assert.equal(player.semitones, 0);
    media.setRate(0.5);
    assert.equal(element.playbackRate, 0.5);
    assert.ok(events.some(([type, detail]) => type === "timeupdate" && detail.seeked));
  } finally {
    media.dispose();
  }
  assert.equal(player.disposed, true);
});
