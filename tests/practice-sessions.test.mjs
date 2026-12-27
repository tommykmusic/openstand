// Practice sessions: what each source can do, what is kept between visits, and which files open as
// what.
import test from "node:test";
import assert from "node:assert/strict";
import {
  SOURCES,
  isTimeSource,
  sourceCapabilities,
  NO_SCORE,
  loopKey,
  toneKey,
  syncKey,
  recordingKey,
  TRAINER_KEY,
  RECENT_KEY,
  RECENT_LIMIT,
  youTubeSourceKey,
  recordingSourceKey,
  parseLoop,
  serializeLoop,
  parseTone,
  serializeTone,
  parseTrainer,
  serializeTrainer,
  recordingMeta,
  parseRecordingRef,
  serializeRecordingRef,
  relinkLabel,
  recentEntry,
  addRecentSession,
  removeRecentSession,
  parseRecentSessions,
  serializeRecentSessions,
  isScoreFile,
  isAudioFile,
} from "../src/practice/sessions.js";
import * as sessions from "../src/practice/sessions.js";
import { parseSyncSession } from "../src/practice/quick-sync.js";

const VIDEO = "dQw4w9WgXcQ";
const CORRUPT = [null, undefined, "", "  ", "{", "[]", "42", '"text"', "null", "true"];

test("sessions: Sounds needs a score and has every score tool", () => {
  assert.deepEqual(SOURCES, ["synth", "youtube", "recording"]);
  assert.equal(isTimeSource("synth"), false);
  assert.equal(isTimeSource("youtube"), true);
  assert.equal(isTimeSource("recording"), true);
  assert.deepEqual(sourceCapabilities("synth"), {
    available: true,
    timeline: "measures",
    loopUnit: "measures",
    loopSnaps: false,
    speedUnit: "BPM",
    key: true,
    keyMovesAudio: true,
    keyScope: "",
    cents: false,
    focus: false,
    eq: false,
    tone: false,
    offset: false,
    exactLoop: true,
    metronome: true,
    countIn: true,
    instrumentView: true,
    tab: true,
    print: true,
    cursorFollows: true,
    sync: false,
    zoom: false,
    video: false,
  });
  assert.equal(sourceCapabilities("synth", { hasScore: false }).available, false);
  assert.equal(sourceCapabilities("piano").available, false);
});

test("sessions: YouTube with a score loops seconds and moves only the score's key until key change works", () => {
  const plain = sourceCapabilities("youtube");
  assert.equal(plain.available, true);
  assert.equal(plain.timeline, "ruler");
  assert.equal(plain.loopUnit, "seconds");
  assert.equal(plain.loopSnaps, false);
  assert.equal(plain.speedUnit, "%");
  assert.equal(plain.key, true);
  assert.equal(plain.keyMovesAudio, false);
  assert.equal(plain.keyScope, "Score only");
  assert.equal(plain.cents, false);
  assert.equal(plain.focus, false);
  assert.equal(plain.eq, false);
  assert.equal(plain.tone, false);
  assert.equal(plain.offset, true);
  assert.equal(plain.exactLoop, false);
  assert.equal(plain.metronome, false);
  assert.equal(plain.countIn, false);
  assert.equal(plain.cursorFollows, false);
  assert.equal(plain.sync, true);
  assert.equal(plain.zoom, true);
  assert.equal(plain.video, true);

  const synced = sourceCapabilities("youtube", { synced: true, keyChange: true });
  assert.equal(synced.loopUnit, "seconds");
  assert.equal(synced.loopSnaps, true);
  assert.equal(synced.cursorFollows, true);
  assert.equal(synced.keyMovesAudio, true);
  assert.equal(synced.keyScope, "");
  assert.equal(synced.cents, true);
  assert.equal(synced.focus, true);
  assert.equal(synced.eq, true);
  assert.equal(synced.tone, true);

  // The desktop or Android app with key change switched off (or not answering yet): the Tone popover
  // stays, for its switch and the offset, while cents, EQ and focus wait.
  const off = sourceCapabilities("youtube", { keyChange: false, keyChangeSupported: true });
  assert.deepEqual([off.tone, off.offset, off.cents, off.eq, off.focus, off.keyMovesAudio], [true, true, false, false, false, false]);
});

test("sessions: a score-less session has no score tools, and a key only where the audio can move", () => {
  const youtube = sourceCapabilities("youtube", { hasScore: false });
  assert.equal(youtube.available, true);
  assert.equal(youtube.key, false);
  assert.equal(youtube.keyScope, "");
  for (const flag of ["offset", "instrumentView", "tab", "print", "sync", "cursorFollows", "loopSnaps"]) {
    assert.equal(youtube[flag], false, flag);
  }
  // Synced without a score means nothing.
  assert.equal(sourceCapabilities("youtube", { hasScore: false, synced: true }).loopSnaps, false);

  const engine = { key: true, cents: true, exactLoop: true, focus: true, eq: true };
  const recording = sourceCapabilities("recording", { hasScore: false, engine });
  assert.equal(recording.timeline, "time");
  assert.equal(recording.key, true);
  assert.equal(recording.keyMovesAudio, true);
  assert.equal(recording.cents, true);
  assert.equal(recording.focus, true);
  assert.equal(recording.eq, true);
  assert.equal(recording.tone, true);
  assert.equal(recording.exactLoop, true);
  assert.equal(recording.offset, false);
});

test("sessions: Recording on the <audio> fallback cannot move the key, so the key is the score's only", () => {
  for (const engine of [{ key: false, cents: false, exactLoop: false, focus: false, eq: false }, null]) {
    const caps = sourceCapabilities("recording", { engine });
    assert.equal(caps.keyMovesAudio, false);
    assert.equal(caps.keyScope, "Score only");
    assert.equal(caps.cents, false);
    assert.equal(caps.focus, false);
    assert.equal(caps.eq, false);
    assert.equal(caps.exactLoop, false);
    // The Tone popover still sets the recording's offset from the score.
    assert.equal(caps.tone, true);
    assert.equal(caps.offset, true);
  }
  // The <audio> player on the app's AudioContext keeps the EQ and focus.
  const media = sourceCapabilities("recording", { engine: { key: false, cents: false, exactLoop: false, focus: true, eq: true } });
  assert.deepEqual([media.cents, media.eq, media.focus], [false, true, true]);
});

test("sessions: storage keys per score and source, and the global ones", () => {
  assert.equal(loopKey("abc", "synth"), "openstand-loop:abc:synth");
  assert.equal(toneKey("abc", `yt:${VIDEO}`), `openstand-tone:abc:yt:${VIDEO}`);
  assert.equal(syncKey("abc", "rec:10:20"), "openstand-sync:abc:rec:10:20");
  assert.equal(loopKey(NO_SCORE, "rec:10:20"), "openstand-loop::rec:10:20");
  assert.equal(recordingKey("abc"), "openstand-recording:abc");
  assert.equal(TRAINER_KEY, "openstand-trainer");
  assert.equal(RECENT_KEY, "openstand-recent");
  assert.equal(RECENT_LIMIT, 30);

  assert.equal(youTubeSourceKey(VIDEO), `yt:${VIDEO}`);
  for (const id of ["short", "has space!!", "dQw4w9WgXcQx", null, undefined]) {
    assert.equal(youTubeSourceKey(id), null);
  }
});

test("sessions: a recording's key is its size and its length in milliseconds", () => {
  assert.equal(recordingSourceKey({ size: 1234567, duration: 192.3456 }), "rec:1234567:192346");
  assert.equal(recordingSourceKey({ byteLength: 10, duration: 1 }), "rec:10:1000");
  assert.equal(recordingSourceKey({ size: 0, duration: 0 }), "rec:0:0");
  for (const meta of [
    null,
    {},
    { size: 10 },
    { duration: 1 },
    { size: -1, duration: 1 },
    { size: 1.5, duration: 1 },
    { size: "10", duration: 1 },
    { size: 10, duration: NaN },
    { size: 10, duration: -1 },
    { size: 10, duration: Infinity },
  ]) {
    assert.equal(recordingSourceKey(meta), null, JSON.stringify(meta));
  }
});

test("sessions: loops round-trip, older loops read as seconds, and corrupt ones are dropped", () => {
  const seconds = { unit: "seconds", a: 10, b: 20, on: true, snap: false };
  assert.deepEqual(parseLoop(serializeLoop(seconds), { duration: 60 }), seconds);
  const measures = { unit: "measures", a: 2, b: 5, on: false };
  assert.deepEqual(parseLoop(serializeLoop(measures), { barCount: 8 }), measures);
  assert.equal(serializeLoop(measures), '{"unit":"measures","a":2,"b":5,"on":false}');

  // Without a unit: seconds, snapping by default.
  assert.deepEqual(parseLoop('{"a":1,"b":2,"on":true}'), { unit: "seconds", a: 1, b: 2, on: true, snap: true });
  // Fitted to the media; on only when it says true.
  assert.deepEqual(parseLoop('{"unit":"seconds","a":50,"b":80,"on":"yes"}', { duration: 60 }), {
    unit: "seconds",
    a: 50,
    b: 60,
    on: false,
    snap: true,
  });
  for (const raw of [
    ...CORRUPT,
    '{"a":"x","b":2}',
    '{"a":1}',
    '{"unit":"beats","a":1,"b":2}',
    '{"unit":"measures","a":2,"b":9}',
    '{"unit":"measures","a":5,"b":2}',
    '{"unit":"measures","a":1.5,"b":2}',
    '{"unit":"measures","a":-1,"b":2}',
  ]) {
    assert.equal(parseLoop(raw, { duration: 60, barCount: 8 }), null, String(raw));
  }
});

test("sessions: tone, sync marks and trainer settings survive corrupt and old JSON", () => {
  const flat = { bass: 0, mid: 0, treble: 0 };
  const tone = { offset: -2, cents: 15, eq: { bass: 4, mid: -3, treble: 0 }, focus: "lessbass" };
  assert.deepEqual(parseTone(serializeTone(tone)), tone);
  assert.deepEqual(parseTone('{"offset":40,"cents":-99,"eq":{"bass":30,"mid":"2","treble":-2.4},"focus":"loud"}'), {
    offset: 12,
    cents: -50,
    eq: { bass: 12, mid: 0, treble: -2 },
    focus: "off",
  });
  // Saved before the EQ: a flat one.
  assert.deepEqual(parseTone('{"offset":3,"cents":-20,"focus":"bouzouki"}'), { offset: 3, cents: -20, eq: flat, focus: "bouzouki" });
  assert.equal(serializeTone(undefined), '{"offset":0,"cents":0,"eq":{"bass":0,"mid":0,"treble":0},"focus":"off"}');
  for (const raw of CORRUPT) assert.deepEqual(parseTone(raw), { offset: 0, cents: 0, eq: flat, focus: "off" });
  assert.deepEqual(parseTone('{"eq":[1,2,3]}').eq, flat);

  // Sync marks have one reader and writer, quick-sync.js's (parseSyncSession, serializeSyncSession):
  // version 2 counts the measures through repeats, which only the score's play order can read.
  assert.equal("parseSync" in sessions, false);
  assert.equal("serializeSync" in sessions, false);
  const none = { anchors: [], bpm: null };
  assert.deepEqual(parseSyncSession('{"v":1,"marks":[[1,0],[3.5,1]]}', 8), { anchors: [{ t: 1, bar: 0 }, { t: 3.5, bar: 1 }], bpm: null });
  assert.deepEqual(parseSyncSession('{"v":2,"marks":[[1,0],[3,1,1]]}', 8).anchors, [{ t: 1, bar: 0 }, { t: 3, bar: 1, jump: true }]);
  // Marks of measures the score does not have, and unknown versions, are dropped.
  assert.deepEqual(parseSyncSession('{"v":1,"marks":[[1,0],[3,12]]}', 8).anchors, [{ t: 1, bar: 0 }]);
  assert.deepEqual(parseSyncSession('{"v":3,"marks":[[1,0]]}', 8), none);
  assert.deepEqual(parseSyncSession('{"marks":[[1,0]]}', 8), none);
  assert.deepEqual(parseSyncSession('{"v":1,"marks":"x"}', 8), none);
  for (const raw of CORRUPT) assert.deepEqual(parseSyncSession(raw, 8), none);

  const trainer = { start: 80, target: 110, step: 10, every: 4 };
  assert.deepEqual(parseTrainer(serializeTrainer(trainer)), trainer);
  assert.equal(serializeTrainer({ start: 300 }), '{"start":200,"target":100,"step":5,"every":2}');
  for (const raw of CORRUPT) {
    assert.deepEqual(parseTrainer(raw), { start: 70, target: 100, step: 5, every: 2 });
  }
});

test("sessions: a recording attached to a score is remembered without its file", () => {
  const meta = { name: "Tune.mp3", size: 100, duration: 3.5, type: "audio/mpeg" };
  assert.deepEqual(recordingMeta({ ...meta, name: "  Tune.mp3 ", extra: 1 }), meta);
  assert.deepEqual(parseRecordingRef(serializeRecordingRef(meta)), meta);
  assert.deepEqual(parseRecordingRef('{"name":"a.wav","size":10,"duration":1}'), {
    name: "a.wav",
    size: 10,
    duration: 1,
    type: "",
  });
  assert.equal(recordingMeta({ ...meta, name: "  " }), null);
  assert.equal(recordingMeta({ ...meta, size: "100" }), null);
  assert.equal(recordingMeta(null), null);
  for (const raw of CORRUPT) assert.equal(parseRecordingRef(raw), null);
  assert.equal(relinkLabel(meta), "Choose Tune.mp3 again");
  assert.equal(relinkLabel(null), "Choose the recording again");
});

test("sessions: recent score-less sessions are checked one by one", () => {
  assert.deepEqual(
    recentEntry({ kind: "youtube", videoId: VIDEO, title: " Song ", channel: "Chan", duration: "3:12", opened: 5 }),
    { kind: "youtube", key: `yt:${VIDEO}`, videoId: VIDEO, title: "Song", channel: "Chan", duration: "3:12", opened: 5 },
  );
  assert.equal(recentEntry({ kind: "youtube", videoId: VIDEO }).title, `YouTube video (${VIDEO})`);
  assert.equal(recentEntry({ kind: "youtube", videoId: VIDEO, opened: -4 }).opened, 0);
  assert.deepEqual(recentEntry({ kind: "recording", name: "a.mp3", size: 9, duration: 2, opened: 7 }), {
    kind: "recording",
    key: "rec:9:2000",
    name: "a.mp3",
    size: 9,
    duration: 2,
    type: "",
    opened: 7,
  });
  assert.equal(recentEntry({ kind: "youtube", videoId: "nope" }), null);
  assert.equal(recentEntry({ kind: "recording", name: "a.mp3", duration: 2 }), null);
  assert.equal(recentEntry({ kind: "score", name: "x" }), null);
  assert.equal(recentEntry(null), null);
});

test("sessions: the recent list puts the newest first, keeps one entry per recording and at most 30", () => {
  const video = (n) => ({ kind: "youtube", videoId: `video${String(n).padStart(6, "0")}`, title: `Video ${n}` });
  let list = [];
  for (let n = 0; n < 35; n++) list = addRecentSession(list, video(n), 1000 + n);
  assert.equal(list.length, 30);
  assert.equal(list[0].title, "Video 34");
  assert.equal(list[29].title, "Video 5");

  // Opening one again moves it to the front instead of adding it twice.
  list = addRecentSession(list, { ...video(10), title: "Renamed" }, 5000);
  assert.equal(list.length, 30);
  assert.deepEqual([list[0].title, list[0].opened], ["Renamed", 5000]);
  assert.equal(list.filter((item) => item.videoId === video(10).videoId).length, 1);
  // Something invalid leaves the list as it was.
  assert.equal(addRecentSession(list, { kind: "youtube", videoId: "bad" }, 6000), list);

  list = removeRecentSession(list, list[0].key);
  assert.equal(list.length, 29);
  assert.equal(list[0].title, "Video 34");

  const parsed = parseRecentSessions(serializeRecentSessions(list));
  assert.deepEqual(parsed, list);
});

test("sessions: a stored recent list is cleaned: sorted, deduplicated, capped, corrupt entries dropped", () => {
  const stored = JSON.stringify([
    { kind: "youtube", videoId: VIDEO, title: "Old", opened: 1 },
    { kind: "recording", name: "a.mp3", size: 9, duration: 2, opened: 3 },
    { kind: "youtube", videoId: VIDEO, title: "New", opened: 2 },
    { kind: "youtube", videoId: "bad" },
    "junk",
    null,
  ]);
  assert.deepEqual(
    parseRecentSessions(stored).map((item) => [item.key, item.opened]),
    [["rec:9:2000", 3], [`yt:${VIDEO}`, 2]],
  );
  const many = Array.from({ length: 40 }, (_, n) => ({
    kind: "recording",
    name: `take ${n}.wav`,
    size: n,
    duration: 1,
    opened: n,
  }));
  const parsed = parseRecentSessions(JSON.stringify(many));
  assert.equal(parsed.length, 30);
  assert.equal(parsed[0].name, "take 39.wav");
  for (const raw of CORRUPT) assert.deepEqual(parseRecentSessions(raw), []);
  assert.deepEqual(parseRecentSessions('{"0":{"kind":"youtube"}}'), []);
  assert.equal(JSON.parse(serializeRecentSessions(many)).length, 30);
});

test("sessions: scores and audio files are told apart by extension first, then by type", () => {
  const file = (name, type = "") => ({ name, type });
  for (const name of ["tune.musicxml", "Tune.MXL", "a.xml", "b.sib"]) assert.equal(isScoreFile(file(name)), true, name);
  assert.equal(isScoreFile(file("score", "application/vnd.recordare.musicxml+xml")), true);
  assert.equal(isScoreFile(file("score", "text/xml; charset=utf-8")), true);
  assert.equal(isScoreFile(file("song.mp3", "application/xml")), false);
  assert.equal(isScoreFile(file("song", "application/octet-stream")), false);
  assert.equal(isScoreFile(null), false);

  for (const name of ["a.mp3", "b.M4A", "c.aac", "d.wav", "e.flac", "f.ogg", "g.oga", "h.opus", "i.webm", "j.mp4"]) {
    assert.equal(isAudioFile(file(name)), true, name);
  }
  // Android hands files over as application/octet-stream: the extension decides.
  assert.equal(isAudioFile(file("take.mp3", "application/octet-stream")), true);
  assert.equal(isAudioFile(file("score.xml", "audio/mpeg")), false);
  assert.equal(isAudioFile(file("take", "audio/mpeg")), true);
  assert.equal(isAudioFile(file("take", "AUDIO/OGG; codecs=opus")), true);
  assert.equal(isAudioFile(file("clip", "video/mp4")), true);
  assert.equal(isAudioFile(file("clip", "video/quicktime")), false);
  for (const type of ["audio/midi", "audio/x-midi", "audio/mid", "audio/x-mpegurl", "audio/mpegurl", "audio/x-scpls"]) {
    assert.equal(isAudioFile(file("x", type)), false, type);
  }
  assert.equal(isAudioFile(file("tune.mid", "audio/midi")), false);
  assert.equal(isAudioFile(file("x", "application/octet-stream")), false);
  assert.equal(isAudioFile(null), false);
});
