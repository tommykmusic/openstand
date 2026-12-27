// One shape for the two time sources: YouTube and Recording. Sync score, the timeline,
// the loop, the speed trainer and the shortcuts talk to this, not to the player behind it.
//
//   media.kind           "youtube" | "recording"
//   media.currentTime    seconds: the position heard now
//   media.duration       seconds; 0 while unknown
//   media.playing        true while it plays (or buffers to play)
//   media.rate           the speed it plays at; YouTube says what it really plays, in 0.05 steps
//   media.loop           { a, b, on } in seconds, or null when there is no loop
//   media.capabilities   { key, cents, exactLoop, focus, eq }: see capabilityOptions() for sessions.js
//   play()               a promise; Recording: call it straight from the click or key handler
//   pause(), seek(s)     a seek outside a loop that is on turns the loop off (loopchange)
//   setRate(r, opts)     0.25 to 2; opts.atWrap: Recording starts the speed at the loop's next wrap
//   setKey(u, cents)     the practice shift u (not o + u) and the cents; YouTube: only where
//                        capabilities.key, Recording: only on the worklet engine
//   setEq({ bass, mid, treble }), setFocus(name)   the Tone popover's EQ (whole dB, ±12) and focus
//                        preset ("off", "bouzouki", "lessbass"), on the same filters; YouTube: kept
//                        for its player and heard where capabilities.eq, Recording: the engine's
//   setLoop(a, b, on)    a loop in seconds; setLoop(null) clears it. With on, a play head outside
//                        it jumps to A. YouTube wraps on a timer plus seekTo; Recording seamlessly
//   setVolume(v)         0 to 1
//   dispose()            lets go of the player (Recording: disposes it) and emits nothing more
//
// Events (it is an EventTarget; the data is in event.detail):
//   timeupdate {time, seeked?}   about 20 Hz (Recording) or 8 Hz (YouTube) while playing, and on seeks
//   play {time}, pause {time}
//   loop {count}                 one per pass, counted from play() or setLoop()
//   loopchange {loop}            the loop changed: { a, b, on } or null
//   ended {time}                 the end of the media with no loop on; a pause event comes first
//   error {message, code?}       the player stopped; Recording: dispose it and make a new one
//   loaded {...}                 a new recording or video is ready (Recording: {duration, ...};
//                                YouTube: {videoId, title, channel}); the loop is cleared first

import { normalizeLoop, outsideLoop, wrapDelay } from "./loop.js";

const finite = (value) => typeof value === "number" && Number.isFinite(value);
const copyLoop = (loop) => (loop ? { a: loop.a, b: loop.b, on: loop.on } : null);
const sameLoop = (x, y) =>
  x === y || (Boolean(x) && Boolean(y) && x.a === y.a && x.b === y.b && x.on === y.on);

// What a media object can do, as the options sessions.js's sourceCapabilities(source, options)
// takes. capabilities and those flags then agree: keyMovesAudio is capabilities.key, and so on.
export function capabilityOptions(media) {
  if (!media) return {};
  const caps = media.capabilities;
  if (media.kind === "recording") return { engine: caps };
  return { keyChange: Boolean(caps.key), keyChangeSupported: Boolean(media.keyChangeSupported) };
}

class Media extends EventTarget {
  constructor(kind) {
    super();
    this.kind = kind;
    this.disposed = false;
    this._loop = null;
  }

  get loop() {
    return copyLoop(this._loop);
  }

  _emit(type, detail = {}) {
    if (!this.disposed) this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  _setLoop(loop) {
    if (sameLoop(loop, this._loop)) return;
    this._loop = copyLoop(loop);
    this._emit("loopchange", { loop: this.loop });
  }
}

// ── Recording ─────────────────────────────────────────────────────────────────────────────────
// player: from createRecordingPlayer (src/audio/recording.js), the worklet engine or its <audio>
// fallback. The media owns it from now on: dispose() disposes it.
const PLAYER_EVENTS = ["loaded", "play", "pause", "timeupdate", "loop", "loopchange", "ended", "error"];

class RecordingMedia extends Media {
  constructor(player) {
    super("recording");
    this.player = player;
    this._settingLoop = false; // setLoop is handing the player a loop
    this._listeners = PLAYER_EVENTS.map((type) => {
      const listener = (event) => this._onPlayer(type, event.detail || {});
      player.addEventListener(type, listener);
      return [type, listener];
    });
  }

  get currentTime() {
    return this.player.currentTime;
  }
  get duration() {
    return this.player.duration;
  }
  get playing() {
    return this.player.playing;
  }
  get rate() {
    return this.player.rate;
  }
  get engine() {
    return this.player.engine;
  }
  // Why the key cannot change (the <audio> fallback), else "".
  get fallbackReason() {
    return this.player.fallbackReason || "";
  }
  get capabilities() {
    const caps = this.player.capabilities || {};
    return {
      key: Boolean(caps.key),
      cents: Boolean(caps.cents),
      exactLoop: Boolean(caps.exactLoop),
      focus: Boolean(caps.focus),
      eq: Boolean(caps.eq),
    };
  }

  _onPlayer(type, detail) {
    if (type === "loopchange") {
      // The player keeps a disabled whole-file range when there is no loop; that is no loop here,
      // unless it is the loop just set with on: false (setLoop).
      if (!this._loop && !detail.enabled && !this._settingLoop) return;
      this._setLoop({ a: detail.start, b: detail.end, on: Boolean(detail.enabled) });
      return;
    }
    if (type === "loaded") this._setLoop(null); // a new file starts without a loop, as the player does
    this._emit(type, detail);
  }

  play() {
    if (this.disposed) return Promise.resolve();
    // Called straight away, so the player resumes the AudioContext inside the user's gesture.
    return Promise.resolve(this.player.play());
  }
  pause() {
    if (!this.disposed) this.player.pause();
  }
  seek(seconds) {
    if (!this.disposed && finite(seconds)) this.player.seek(seconds);
  }
  setRate(rate, options) {
    if (!this.disposed) this.player.setRate(rate, options);
  }
  // Only what changed is sent: each change makes the engine schedule a new segment.
  setKey(semitones, cents = 0) {
    if (this.disposed) return;
    const u = Math.round(Number(semitones) || 0);
    const c = Math.round(Number(cents) || 0);
    if (this.player.semitones !== u) this.player.setSemitones(u);
    if (this.player.cents !== c) this.player.setCents(c);
  }
  setLoop(a, b, on = true) {
    if (this.disposed) return;
    if (a == null || b == null) {
      if (!this._loop) return;
      this._loop = null;
      this.player.setLoopEnabled(false);
      this._emit("loopchange", { loop: null });
      return;
    }
    const loop = normalizeLoop({ a, b, on }, { duration: this.duration });
    if (!loop) return;
    // Its loopchange sets this._loop, a loop that is off included (a saved loop comes back off).
    this._settingLoop = true;
    try {
      this.player.setLoop(loop.a, loop.b, loop.on);
    } finally {
      this._settingLoop = false;
    }
  }
  // Only a change reaches the engine: the key and tone are sent again with every key change.
  setFocus(name) {
    if (this.disposed) return false;
    return this.player.focus === name || this.player.setFocus(name);
  }
  // Only a change reaches the engine, which glides to it.
  setEq(eq) {
    if (this.disposed || typeof this.player.setEq !== "function") return false;
    const now = this.player.eq;
    if (now && ["bass", "mid", "treble"].every((band) => now[band] === eq?.[band])) return true;
    return this.player.setEq(eq);
  }
  setVolume(volume) {
    if (!this.disposed) this.player.setVolume(volume);
  }
  // A File or Blob; resolves the player's info, or null when a newer load or dispose took over.
  load(source, options) {
    return this.disposed ? Promise.resolve(null) : this.player.load(source, options);
  }
  peaks(count, from, to) {
    return this.player.peaks(count, from, to);
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const [type, listener] of this._listeners) this.player.removeEventListener(type, listener);
    this.player.dispose();
  }
}

export function createRecordingMedia(player) {
  return new RecordingMedia(player);
}

// ── YouTube ───────────────────────────────────────────────────────────────────────────────────
// controller: the app's YouTubeAudioController (src/youtube.js). Its onState callback is wrapped:
// this media hears every event first, then the app's own callback does. pitchClient: the client
// from createYouTubeKeyChange (src/youtube-pitch.js), or null. options.clock: { now() in ms,
// setTimeout, clearTimeout }, for tests.

// YouTube's player states (the iframe API's numbers).
const ENDED = 0;
// After a seek or a wrap YouTube may still report the old position for a moment. Until a report
// lands where the seek went (SETTLE_SLACK seconds either side of the position expected by now),
// or SETTLE_MS have passed, reports are taken as stale: they move nothing and wrap nothing.
const SETTLE_MS = 1000;
const SETTLE_SLACK = 0.25;

const systemClock = {
  now: () => (globalThis.performance?.now ? globalThis.performance.now() : Date.now()),
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (id) => globalThis.clearTimeout(id),
};

class YouTubeMedia extends Media {
  constructor(controller, pitchClient = null, { clock = systemClock } = {}) {
    super("youtube");
    this.controller = controller;
    this.pitchClient = pitchClient;
    this.clock = clock;
    this._timer = null;
    this._count = 0;
    this._settle = null; // { target, at } after a seek or wrap, until YouTube reports it
    this._echo = false; // the controller is reporting the position it was just sent
    this._time = 0; // the last position taken as real
    this._wasPlaying = Boolean(controller.playing);
    this._videoId = controller.videoId || "";
    this._appCallback = controller.onState;
    this._handler = (event) => {
      this._onState(event);
      this._appCallback?.(event);
    };
    controller.onState = this._handler;
  }

  get currentTime() {
    const t = this.controller.currentTime();
    return this._accept(t) ? t : this._time;
  }
  get duration() {
    return this.controller.duration();
  }
  get playing() {
    return Boolean(this.controller.playing);
  }
  get rate() {
    return this.controller.actualRate() || this.controller.requestedRate || 1;
  }
  // The Key control, and the Tone popover's EQ and focus, move the video's audio only where the pitch
  // client says it follows.
  get capabilities() {
    const follows = Boolean(this.pitchClient?.view?.audioFollows);
    return { key: follows, cents: follows, exactLoop: false, focus: follows, eq: follows };
  }
  // The app can change the video's sound (desktop or Android), switched on or not.
  get keyChangeSupported() {
    return Boolean(this.pitchClient?.view?.supported);
  }

  // Whether a reported position is real, or a stale one from before a seek or wrap.
  _accept(t) {
    const settle = this._settle;
    if (!settle) return true;
    const elapsed = this.clock.now() - settle.at;
    if (elapsed >= SETTLE_MS) {
      this._settle = null;
      return true;
    }
    const expected = settle.target + (Math.max(0, elapsed) / 1000) * this.rate;
    const pastLoop = Boolean(this._loop?.on) && t >= this._loop.b;
    if (t < settle.target - SETTLE_SLACK || t > expected + SETTLE_SLACK || pastLoop) return false;
    if (!this._echo) this._settle = null; // YouTube itself reports the new position
    return true;
  }

  _onState(event) {
    if (this.disposed) return;
    switch (event.type) {
      case "tick":
        return this._onTick(event);
      case "state":
        return this._onPlayState(event);
      case "rate":
        return this._arm();
      case "loaded":
        if (event.videoId !== this._videoId) {
          this._videoId = event.videoId;
          this._setLoop(null); // another recording: the loop was for the old one
        }
        return this._emit("loaded", {
          videoId: event.videoId,
          title: event.title,
          channel: event.channel,
        });
      case "error":
        this._stopTimer();
        return this._emit("error", { code: event.code, kind: event.kind, message: "" });
      default:
    }
  }

  _onTick(event) {
    const t = Number(event.currentTime) || 0;
    if (!this._accept(t)) return; // stale: keep the timer and the last position
    this._time = t;
    if (this._echo) return; // seek() and the wrap say so themselves
    this._emit("timeupdate", { time: t });
    // Past B with the loop on (a late timer, or a throttled page): wrap now.
    if (this.playing && this._loop?.on && t >= this._loop.b) return this._wrap();
    this._arm();
  }

  _onPlayState(event) {
    const playing = Boolean(event.playing);
    if (event.state === ENDED) {
      this._stopTimer();
      // The loop reaches the end of the video: start it again from A.
      if (this._loop?.on) return this._wrap(true);
      if (this._wasPlaying) this._emit("pause", { time: this._time });
      this._wasPlaying = false;
      return this._emit("ended", { time: this.duration || this._time });
    }
    if (playing && !this._wasPlaying) {
      this._wasPlaying = true;
      this._count = 0;
      // Play starts at A when the play head is outside a loop that is on, as on Recording.
      if (this._loop?.on && outsideLoop(this._loop, this.currentTime)) this._seekTo(this._loop.a);
      this._emit("play", { time: this.currentTime });
    } else if (!playing && this._wasPlaying) {
      this._wasPlaying = false;
      this._emit("pause", { time: this.currentTime });
    }
    this._arm();
  }

  _stopTimer() {
    if (this._timer !== null) this.clock.clearTimeout(this._timer);
    this._timer = null;
  }

  // The wrap timer: set again on every report, from the position and the speed YouTube plays at.
  _arm() {
    this._stopTimer();
    if (this.disposed || !this.playing || !this._loop?.on || this._settle) return;
    const delay = wrapDelay(this._loop, this._time, this.rate);
    if (delay === null) return;
    this._timer = this.clock.setTimeout(() => {
      this._timer = null;
      this._wrap();
    }, delay * 1000);
  }

  _wrap(restart = false) {
    this._stopTimer();
    if (this.disposed || !this._loop?.on) return;
    this._count += 1;
    this._seekTo(this._loop.a);
    if (restart) this._play();
    this._emit("loop", { count: this._count });
  }

  // Seeks and remembers where to, so the old position YouTube may still report is not taken.
  _seekTo(t) {
    const live = this.controller.ready && this.controller.videoId;
    if (live) {
      this._settle = { target: t, at: this.clock.now() };
      this._time = t;
    }
    this._echo = true;
    try {
      this.controller.seekTo(t); // reports a tick at t at once
    } finally {
      this._echo = false;
    }
  }

  _play() {
    let started;
    try {
      started = Promise.resolve(this.controller.play());
    } catch (error) {
      started = Promise.reject(error);
    }
    return started.catch((error) => this._emit("error", { message: error?.message || String(error) }));
  }

  play() {
    if (this.disposed) return Promise.resolve();
    if (this._loop?.on && outsideLoop(this._loop, this.currentTime)) this._seekTo(this._loop.a);
    return Promise.resolve(this.controller.play());
  }
  pause() {
    if (this.disposed) return;
    this._stopTimer();
    this.controller.pause();
  }
  seek(seconds) {
    if (this.disposed || !finite(seconds)) return;
    const t = Math.max(0, seconds);
    if (this._loop?.on && outsideLoop(this._loop, t)) this._setLoop({ ...this._loop, on: false });
    this._seekTo(t);
    this._emit("timeupdate", { time: t, seeked: true });
    this._arm();
  }
  setRate(rate) {
    if (this.disposed) return;
    this.controller.setRate(rate);
    this._arm();
  }
  setKey(semitones, cents = 0) {
    if (!this.disposed) this.pitchClient?.set(semitones, cents);
  }
  // The client keeps them for every player, and sends them while key change is on.
  setEq(eq) {
    if (this.disposed || !this.pitchClient?.setTone) return false;
    this.pitchClient.setTone({ eq });
    return true;
  }
  setFocus(name) {
    if (this.disposed || !this.pitchClient?.setTone) return false;
    this.pitchClient.setTone({ focus: name });
    return true;
  }
  setLoop(a, b, on = true) {
    if (this.disposed) return;
    if (a == null || b == null) {
      this._setLoop(null);
      this._stopTimer();
      return;
    }
    const loop = normalizeLoop({ a, b, on }, { duration: this.duration });
    if (!loop) return;
    this._count = 0;
    this._setLoop(loop);
    if (loop.on && outsideLoop(loop, this.currentTime)) this._seekTo(loop.a);
    this._arm();
  }
  setVolume(volume) {
    if (!this.disposed) this.controller.setVolume(Math.round((Number(volume) || 0) * 100));
  }
  // Gives the controller its own callback back.
  dispose() {
    if (this.disposed) return;
    this._stopTimer();
    if (this.controller.onState === this._handler) this.controller.onState = this._appCallback;
    this.disposed = true;
  }
}

export function createYouTubeMedia(controller, pitchClient = null, options) {
  return new YouTubeMedia(controller, pitchClient, options);
}
