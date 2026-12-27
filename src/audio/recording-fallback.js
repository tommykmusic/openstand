// The Recording player for where the worklet engine cannot start (createRecordingPlayer in recording.js
// decides): an <audio> element, which keeps the pitch while it changes speed (preservesPitch). It has the
// worklet player's API with less behind it, as its `capabilities` say:
//   - no key change: setSemitones() and setCents() do nothing, and their getters stay at 0;
//   - loops wrap on a timer, so a wrap lands within a few tens of milliseconds of B instead of exactly on it,
//     and a speed set with { atWrap: true } starts at that wrap;
//   - with an AudioContext the sound goes through the same focus filters and output gain as the worklet
//     player's, and the file is decoded once for the waveform; without one, the element's own volume is
//     used and the waveform stays flat. The element streams the file, so a file too big to decode within
//     MAX_DECODED_BYTES still plays, with a flat waveform: only the 30 minutes limit applies here.
import {
  MAX_DECODED_BYTES,
  RecordingPlayerBase,
  computePeaks,
  decodedBytes,
  emptyError,
  foldIntoLoop,
  normaliseLoop,
  readBytes,
  refuseOverlong,
  unreadableError,
} from "./recording.js";

export const MEDIA_STOPPED_MESSAGE = "The recording stopped playing. Open it again.";

const TICK_MS = 50; // timeupdate while playing: ~20 Hz, as from the worklet player
const WRAP_LEAD = 0.02; // s of real time: seek back to A this early, because a seek takes a moment to be heard
const WRAP_SLACK = 0.005; // s: a wrap timer that fires this much early still wraps
const METADATA_TIMEOUT_MS = 10000;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export class MediaElementRecordingPlayer extends RecordingPlayerBase {
  // options: those of RecordingPlayer, plus fallbackCause and fallbackReason (from createRecordingPlayer) and
  // mediaElement (an <audio> element to use instead of a new one).
  constructor(context, { mediaElement, fallbackCause = "unsupported", fallbackReason = "", ...options } = {}) {
    super(context, options);
    this.engine = "media";
    this.fallbackCause = fallbackCause;
    this.fallbackReason = fallbackReason;
    const tone = Boolean(this.focusChain); // the EQ and focus need the AudioContext
    this.capabilities = Object.freeze({ key: false, cents: false, exactLoop: false, focus: tone, eq: tone });
    const media = mediaElement || document.createElement("audio");
    media.preload = "auto";
    // Chromium's default, said outright: a speed change must never move the key.
    media.preservesPitch = true;
    media.defaultPlaybackRate = media.playbackRate = this._rate;
    this.media = media;
    this.source = null;
    if (this.focusChain) {
      this.source = context.createMediaElementSource(media);
      this.source.connect(this.focusChain.input);
    } else {
      media.volume = this._volume;
    }
    this._paused = true;
    this._url = null;
    this._abortOpen = null;
    this._ticker = 0;
    this._wrapTimer = 0;
    this._listeners = {
      pause: () => this._onMediaPause(),
      ended: () => this._onMediaEnded(),
      error: () => this._onMediaError(),
    };
    for (const [type, listener] of Object.entries(this._listeners)) media.addEventListener(type, listener);
  }

  get paused() {
    return this._paused;
  }

  get currentTime() {
    if (!this._duration) return 0;
    const t = this.media.currentTime;
    return this._loop.enabled ? foldIntoLoop(t, this._loop.start, this._loop.end) : Math.min(t, this._duration);
  }

  // Resolves once playing. Rejects only when the browser refuses to play (the DOMException of
  // HTMLMediaElement.play()); the player then stays paused.
  async play() {
    if (this.disposed || !this._duration || !this._paused) return;
    const token = ++this._playToken;
    if (this.context?.state === "suspended") await this.context.resume();
    if (token !== this._playToken || this.disposed || !this._paused || !this._duration) return;
    const media = this.media;
    const { start, end, enabled } = this._loop;
    if (enabled && (media.currentTime < start || media.currentTime >= end)) media.currentTime = start;
    else if (!enabled && media.currentTime >= this._duration - 0.05) media.currentTime = 0;
    this._applyRate();
    this._paused = false;
    this._loopCount = 0;
    this._emit("play", { time: media.currentTime });
    try {
      await media.play();
    } catch (error) {
      if (token !== this._playToken) return; // pause(), a new load or dispose() came first
      this._halt();
      throw error;
    }
    if (token === this._playToken) this._startTimers();
  }

  pause() {
    this._playToken++;
    if (this._paused) return;
    this._paused = true;
    this._stopTimers();
    this.media.pause();
    this._emit("pause", { time: this.currentTime });
  }

  // A seek or a loop change applies a speed still waiting for the next wrap at once, as the worklet player does.
  seek(seconds) {
    if (this.disposed || !this._duration || !Number.isFinite(seconds)) return;
    const t = clamp(seconds, 0, this._duration);
    if (this._loop.enabled && (t < this._loop.start || t >= this._loop.end)) {
      this._loop = { ...this._loop, enabled: false };
      this._emit("loopchange", this.loop);
    }
    this.media.currentTime = t;
    this._applyRate();
    this._armWrap();
    this._emit("timeupdate", { time: t, seeked: true });
  }

  setLoop(start, end, enabled = true) {
    if (this.disposed) return;
    const range = normaliseLoop(start, end, this._duration);
    if (!range) return;
    const here = this.currentTime;
    this._loop = { ...range, enabled: Boolean(enabled) };
    this._loopCount = 0;
    if (this._loop.enabled && (here < range.start || here >= range.end)) this.media.currentTime = range.start;
    this._applyRate();
    this._armWrap();
    this._emit("loopchange", this.loop);
  }

  setLoopEnabled(enabled) {
    if (this.disposed || this._loop.enabled === Boolean(enabled) || !this._duration) return;
    if (enabled) return this.setLoop(this._loop.start, this._loop.end, true);
    this._loop = { ...this._loop, enabled: false };
    this._applyRate();
    this._armWrap();
    this._emit("loopchange", this.loop);
  }

  // Key change needs the worklet engine (capabilities.key and .cents are false): the recording keeps its key.
  setSemitones() {}
  setCents() {}

  setVolume(volume) {
    super.setVolume(volume);
    // Disposed, the element may be another player's by now (a mediaElement passed in).
    if (!this.output && !this.disposed) this.media.volume = this._volume;
  }

  dispose() {
    if (this.disposed) return;
    this.pause();
    this.disposed = true;
    this._loadToken++;
    this._clearSource();
    for (const [type, listener] of Object.entries(this._listeners)) this.media.removeEventListener(type, listener);
    this.source?.disconnect();
    this._disconnectOutput();
    this._setPeaks(null, 0);
  }

  // ── internals

  async _load(source, options, { current, label, progress }) {
    progress("reading");
    const blob = typeof Blob !== "undefined" && source instanceof Blob ? source : new Blob([await readBytes(source, label)]);
    if (!current()) return null;
    this._url = URL.createObjectURL(blob);
    let duration = await this._open(this._url, label);
    if (!current()) return null;
    refuseOverlong(duration, label); // before decoding: the length the element read from the file's headers
    let peaks = null;
    let channels = 0;
    let sampleRate = this.context?.sampleRate || 0;
    // The waveform is not worth more memory than the worklet player may use for the whole recording (a stereo
    // file assumed, as the channels are not known yet). A length the element could not read (NaN, or Infinity
    // for a stream) is decoded, to measure it.
    const tooBig = Number.isFinite(duration) && decodedBytes(duration, sampleRate, 2) > MAX_DECODED_BYTES;
    if (this.context && !tooBig) {
      progress("decoding");
      let audio = null;
      try {
        audio = await this.context.decodeAudioData(await blob.arrayBuffer());
      } catch {
        // Only the waveform needs the decoded audio. The element plays the file itself, so a file that Web
        // Audio cannot decode still plays, with a flat waveform.
      }
      if (!current()) return null;
      if (audio?.length > 0) {
        peaks = computePeaks(audio);
        channels = audio.numberOfChannels;
        sampleRate = audio.sampleRate;
        if (!Number.isFinite(duration)) duration = audio.duration; // a stream the element could not measure
      }
    }
    if (duration === 0) throw emptyError(label);
    if (!Number.isFinite(duration)) throw unreadableError(label);
    refuseOverlong(duration, label);
    return { duration, sampleRate, channels, sourceChannels: channels, peaks };
  }

  // Points the element at `url`; resolves the duration it reads from the file's headers.
  _open(url, label) {
    const media = this.media;
    return new Promise((resolve, reject) => {
      const finish = (settle) => {
        clearTimeout(timer);
        media.removeEventListener("loadedmetadata", onMetadata);
        media.removeEventListener("error", onError);
        this._abortOpen = null;
        settle();
      };
      const onMetadata = () => finish(() => resolve(media.duration));
      const onError = () => finish(() => reject(unreadableError(label)));
      const timer = setTimeout(onError, METADATA_TIMEOUT_MS);
      // A newer load or dispose() settles this one; its result is not used.
      this._abortOpen = () => finish(() => reject(new Error("The load was replaced.")));
      media.addEventListener("loadedmetadata", onMetadata);
      media.addEventListener("error", onError);
      media.src = url;
    });
  }

  _clearSource() {
    this._stopTimers();
    this._abortOpen?.();
    if (!this._url) return;
    this.media.removeAttribute("src");
    this.media.load(); // lets go of the file
    URL.revokeObjectURL(this._url);
    this._url = null;
  }

  _applySettings(atWrap = false) {
    // A speed for the next wrap waits for _wrap(); with no loop playing there is no wrap to wait for.
    if (!atWrap || this._paused || !this._loop.enabled) this._applyRate();
    this._armWrap();
  }

  // Gives the element the set speed, which a speed for the next wrap leaves waiting until then.
  _applyRate() {
    if (this.media.playbackRate !== this._rate) this.media.defaultPlaybackRate = this.media.playbackRate = this._rate;
  }

  _startTimers() {
    this._stopTimers();
    this._ticker = setInterval(() => this._onTick(), TICK_MS);
    this._armWrap();
  }

  _stopTimers() {
    clearInterval(this._ticker);
    clearTimeout(this._wrapTimer);
    this._ticker = this._wrapTimer = 0;
  }

  // Sets the wrap timer for when the play head reaches B, at the speed the element plays at until then.
  _armWrap() {
    clearTimeout(this._wrapTimer);
    this._wrapTimer = 0;
    if (this._paused || !this._loop.enabled) return;
    const ahead = (this._loop.end - this.media.currentTime) / this.media.playbackRate - WRAP_LEAD;
    this._wrapTimer = setTimeout(() => this._onWrapTimer(), Math.max(0, ahead * 1000));
  }

  _onWrapTimer() {
    if (this._paused || !this._loop.enabled) return;
    // Timers can fire early; wrap only once B is close, else wait again.
    if ((this._loop.end - this.media.currentTime) / this.media.playbackRate <= WRAP_LEAD + WRAP_SLACK) this._wrap();
    this._armWrap();
  }

  _wrap() {
    this.media.currentTime = this._loop.start;
    this._applyRate(); // a speed set for this wrap starts with the new pass
    this._loopCount++;
    this._emit("loop", { count: this._loopCount });
  }

  _onTick() {
    if (this._paused) return;
    // A wrap timer held back (a busy or hidden page) is caught here.
    if (this._loop.enabled && this.media.currentTime >= this._loop.end) {
      this._wrap();
      this._armWrap();
    }
    this._emit("timeupdate", { time: this.currentTime });
  }

  // The player stopped without pause() being called.
  _halt() {
    this._paused = true;
    this._playToken++;
    this._stopTimers();
    this._emit("pause", { time: this.currentTime });
  }

  // The element paused by itself (another app took the audio, for one). The end of the file is _onMediaEnded's.
  _onMediaPause() {
    if (!this._paused && !this.media.ended) this._halt();
  }

  _onMediaEnded() {
    if (this._paused) return;
    if (this._loop.enabled) {
      // A loop that ends at the end of the file, and a wrap timer that came too late.
      this._wrap();
      this.media.play().catch(() => this._halt());
      return;
    }
    this._halt();
    this._emit("ended", { time: this._duration });
  }

  _onMediaError() {
    if (this.disposed || !this._duration) return; // while loading, _open() reports it
    if (!this._paused) this._halt();
    this._emit("error", { message: MEDIA_STOPPED_MESSAGE });
  }
}
