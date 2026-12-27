// Practice sessions: what each audio source can do, what is kept between visits, and which files
// open as what.
//
// Three sources: "synth" (Sounds, the built-in instruments; it needs a score), "youtube" and
// "recording" (an audio file on the device). A score session has a score with any source; a
// score-less session is YouTube only or Recording only.

import { normalizeLoop } from "./loop.js";
import { trainerSettings } from "./speed.js";
import { toneSettings } from "./key.js";
import { isFingerprint } from "./fingerprint.js";

export const SOURCES = Object.freeze(["synth", "youtube", "recording"]);
export const isTimeSource = (source) => source === "youtube" || source === "recording";

// What the controls can do for a source. hasScore: a score is open. synced: Sync score is done
// for this recording. keyChange: YouTube's key can change here (desktop or Android app, setting
// on, the frame answered); keyChangeSupported: the app can change it, switched on or not (the Tone
// popover holds the switch). engine: the Recording player's capabilities ({ key, cents, exactLoop,
// focus, eq }; the <audio> fallback cannot shift pitch).
export function sourceCapabilities(source, options = {}) {
  const { hasScore = true, synced = false, keyChange = false, engine = null } = options;
  const keyChangeSupported = Boolean(options.keyChangeSupported ?? keyChange);
  const time = isTimeSource(source);
  const recording = source === "recording";
  const following = !time || (hasScore && synced);
  const youTubeKey = source === "youtube" && keyChange;
  const audioKey = source === "synth" || youTubeKey || (recording && Boolean(engine?.key));
  return {
    available: SOURCES.includes(source) && (time || hasScore),
    timeline: time ? (recording ? "time" : "ruler") : "measures",
    // YouTube and Recording loop seconds, which snap to measures once synced.
    loopUnit: time ? "seconds" : "measures",
    loopSnaps: time && hasScore && synced,
    speedUnit: time ? "%" : "BPM",
    // Key moves the score (when there is one) and, where it can, the audio.
    key: hasScore || audioKey,
    keyMovesAudio: audioKey,
    keyScope: hasScore && !audioKey ? "Score only" : "",
    cents: youTubeKey || (recording && Boolean(engine?.cents)),
    // The Tone popover's EQ and focus presets, on the engine's filters or in YouTube's player.
    focus: youTubeKey || (recording && Boolean(engine?.focus)),
    eq: youTubeKey || (recording && Boolean(engine?.eq)),
    // The Tone popover: Recording, and YouTube where the app can change its key (the switch is inside).
    tone: recording || (source === "youtube" && (keyChange || keyChangeSupported)),
    offset: time && hasScore,
    exactLoop: source === "synth" || (recording && Boolean(engine?.exactLoop)),
    metronome: source === "synth",
    countIn: source === "synth",
    instrumentView: hasScore,
    tab: hasScore,
    print: hasScore,
    cursorFollows: hasScore && following,
    sync: time && hasScore,
    zoom: time,
    video: source === "youtube",
  };
}

// ── Storage keys ────────────────────────────────────────────────────────────────────────────────
// Per score and source: loop, tone and sync marks. scoreKey is main.js's (currentKey or the
// title); a score-less session has none and uses NO_SCORE. sourceKey is "synth", "yt:<videoId>"
// or, for a recording file, recordingFileKey(...) (main.js openRecordingKey).
export const NO_SCORE = "";
export const loopKey = (scoreKey, sourceKey) => `openstand-loop:${scoreKey}:${sourceKey}`;
export const toneKey = (scoreKey, sourceKey) => `openstand-tone:${scoreKey}:${sourceKey}`;
export const syncKey = (scoreKey, sourceKey) => `openstand-sync:${scoreKey}:${sourceKey}`;
// The recording attached to a score, kept even when its file is not (then it asks to relink).
export const recordingKey = (scoreKey) => `openstand-recording:${scoreKey}`;
// Global: the speed trainer's settings and the recent score-less sessions.
export const TRAINER_KEY = "openstand-trainer";
export const RECENT_KEY = "openstand-recent";
export const RECENT_LIMIT = 30;

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
export const youTubeSourceKey = (videoId) =>
  VIDEO_ID.test(String(videoId)) ? `yt:${videoId}` : null;

// A recording's key from its size in bytes and its decoded length: "rec:<bytes>:<milliseconds>".
// Cheap to compute, and the same file renamed or opened again keeps its settings.
export function recordingSourceKey(meta) {
  const bytes = meta?.size ?? meta?.byteLength;
  const seconds = meta?.duration;
  if (!Number.isSafeInteger(bytes) || bytes < 0) return null;
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) return null;
  return `rec:${bytes}:${Math.round(seconds * 1000)}`;
}

// A recording file's own key: recordingSourceKey and the file's fingerprint (meta.fp, from
// src/practice/fingerprint.js): "rec:<bytes>:<milliseconds>:<fingerprint>". The files kept on this
// device, the recent sessions, a score's recording and the file's settings (loop, tone and sync
// marks: main.js openRecordingKey) go by it, so two files of the same size and length (stems or
// takes of one project) never stand in for each other. Without a fingerprint it is
// recordingSourceKey.
export function recordingFileKey(meta) {
  const key = recordingSourceKey(meta);
  return key && isFingerprint(meta?.fp) ? `${key}:${meta.fp}` : key;
}

// ── Safe (de)serialisers ────────────────────────────────────────────────────────────────────────
// Every parser takes the raw stored string (or null) and never throws: anything corrupt or from an
// unknown version gives the default.
function parseJson(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const value = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}
const clean = (text, max = 300) => (typeof text === "string" ? text.trim().slice(0, max) : "");
const finiteNumber = (value) => typeof value === "number" && Number.isFinite(value);

// A loop: { unit: "seconds", a, b, on, snap } on YouTube and Recording, { unit: "measures", a, b,
// on } (measure indices, inclusive) on Sounds. limits: { duration } or { barCount } to check it
// against. null when there is none or it does not fit.
export function parseLoop(raw, { duration, barCount } = {}) {
  const value = parseJson(raw);
  if (!value || !finiteNumber(value.a) || !finiteNumber(value.b)) return null;
  const on = value.on === true;
  if (value.unit === "measures") {
    const { a, b } = value;
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < a) return null;
    if (Number.isInteger(barCount) && b >= barCount) return null;
    return { unit: "measures", a, b, on };
  }
  if (value.unit !== undefined && value.unit !== "seconds") return null;
  const loop = normalizeLoop({ a: value.a, b: value.b, on }, { duration });
  return loop && { unit: "seconds", ...loop, snap: value.snap !== false };
}

export function serializeLoop(loop) {
  const unit = loop.unit === "measures" ? "measures" : "seconds";
  const value = { unit, a: loop.a, b: loop.b, on: Boolean(loop.on) };
  if (unit === "seconds") value.snap = loop.snap !== false;
  return JSON.stringify(value);
}

// Tone: { offset, cents, eq, focus } (see toneSettings).
export const parseTone = (raw) => toneSettings(parseJson(raw));
export const serializeTone = (tone) => JSON.stringify(toneSettings(tone));

// Sync marks (syncKey) are quick-sync.js's to read and write (parseSyncSession, serializeSyncSession):
// their measures count the score's play order, so reading them takes the score.

export const parseTrainer = (raw) => trainerSettings(parseJson(raw));
export const serializeTrainer = (settings) => JSON.stringify(trainerSettings(settings));

// What is known of a recording file without the file: enough to list it and to ask for it again.
// { name, size, duration, type }, with fp (its fingerprint, recordingFileKey) when known; or null.
export function recordingMeta(value) {
  const name = clean(value?.name, 255);
  const { size, duration } = value ?? {};
  const meta = { name, size, duration, type: clean(value?.type, 100) };
  if (isFingerprint(value?.fp)) meta.fp = value.fp;
  return name && recordingSourceKey(meta) ? meta : null;
}

export const parseRecordingRef = (raw) => recordingMeta(parseJson(raw));
export const serializeRecordingRef = (meta) => JSON.stringify(recordingMeta(meta));

// The prompt for a recording whose file is not kept on this device: "Choose Tune.mp3 again".
export const relinkLabel = (meta) => `Choose ${clean(meta?.name, 255) || "the recording"} again`;

// ── Recent score-less sessions ──────────────────────────────────────────────────────────────────
// Library > Recordings lists them, newest first. An entry is
//   { kind: "youtube", key: "yt:<id>", videoId, title, channel, duration, opened }
//   { kind: "recording", key: "rec:…", name, size, duration, type, fp?, opened }
// duration is YouTube's "3:12" text or the recording's seconds; opened is a time in ms. A
// recording's key is its recordingFileKey (with the file's fingerprint).

export function recentEntry(value) {
  const opened = finiteNumber(value?.opened) && value.opened >= 0 ? value.opened : 0;
  if (value?.kind === "youtube") {
    const key = youTubeSourceKey(value.videoId);
    if (!key) return null;
    const title = clean(value.title) || `YouTube video (${value.videoId})`;
    return {
      kind: "youtube",
      key,
      videoId: value.videoId,
      title,
      channel: clean(value.channel),
      duration: clean(value.duration, 20),
      opened,
    };
  }
  if (value?.kind === "recording") {
    const meta = recordingMeta(value);
    return meta && { kind: "recording", key: recordingFileKey(meta), ...meta, opened };
  }
  return null;
}

// The list with entry put first (opened now), without an older entry for the same recording,
// and at most RECENT_LIMIT long.
export function addRecentSession(list, entry, now = Date.now()) {
  const fresh = recentEntry({ ...entry, opened: now });
  if (!fresh) return list;
  return [fresh, ...list.filter((item) => item.key !== fresh.key)].slice(0, RECENT_LIMIT);
}

export const removeRecentSession = (list, key) => list.filter((item) => item.key !== key);

export function parseRecentSessions(raw) {
  let value;
  try {
    value = typeof raw === "string" ? JSON.parse(raw) : null;
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  return value
    .map(recentEntry)
    .filter(Boolean)
    .sort((x, y) => y.opened - x.opened)
    .filter((item) => !seen.has(item.key) && seen.add(item.key))
    .slice(0, RECENT_LIMIT);
}

export const serializeRecentSessions = (list) => JSON.stringify(list.slice(0, RECENT_LIMIT));

// ── Files ───────────────────────────────────────────────────────────────────────────────────────
// Open, drag and drop and Android's "Open with" take scores and audio files. The extension decides
// first (Android hands files over as application/octet-stream), then the MIME type.
const SCORE_EXTENSIONS = new Set(["sib", "musicxml", "mxl", "xml"]);
const AUDIO_EXTENSIONS = new Set([
  "mp3", "m4a", "aac", "wav", "flac", "ogg", "oga", "opus", "webm", "mp4",
]);
const SCORE_TYPES = new Set([
  "application/vnd.recordare.musicxml+xml",
  "application/vnd.recordare.musicxml",
  "application/xml",
  "text/xml",
]);
// audio/* types that are not sound a browser can decode: MIDI and playlists.
const NOT_AUDIO = /^audio\/(?:x-)?(?:midi|mid|mpegurl|scpls)$/;

const extension = (file) =>
  /\.([a-z0-9]+)$/i.exec(String(file?.name ?? ""))?.[1].toLowerCase() ?? "";
const mimeType = (file) => String(file?.type ?? "").toLowerCase().split(";")[0].trim();

export function isScoreFile(file) {
  const ext = extension(file);
  if (SCORE_EXTENSIONS.has(ext)) return true;
  if (AUDIO_EXTENSIONS.has(ext)) return false;
  return SCORE_TYPES.has(mimeType(file));
}

export function isAudioFile(file) {
  const ext = extension(file);
  if (AUDIO_EXTENSIONS.has(ext)) return true;
  if (SCORE_EXTENSIONS.has(ext)) return false;
  const type = mimeType(file);
  if (type === "video/mp4" || type === "video/webm") return true;
  return type.startsWith("audio/") && !NOT_AUDIO.test(type);
}
