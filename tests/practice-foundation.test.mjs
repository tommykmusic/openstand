// The pure parts behind the three sources: the Key group's tag on YouTube and Recording, the speed each
// source really plays, and what the Recording dock says.
import test from "node:test";
import assert from "node:assert/strict";
import { keyTag, keyScope, youTubeKeyFollows, YOUTUBE_KEY_OFF_TEXT } from "../src/practice/key.js";
import {
  BPM_LIMITS,
  PERCENT_LIMITS,
  clampSpeed,
  playedRate,
  speedBoxStep,
  speedFromInput,
  speedHint,
  speedReadout,
} from "../src/practice/speed.js";
import {
  RECORDING_FORMATS,
  clockLength,
  loadingPercent,
  loadingText,
  recordingDockText,
} from "../src/practice/recording-status.js";
import { isAudioFile, isScoreFile } from "../src/practice/sessions.js";
import { YOUTUBE_KEY_TEXT } from "../src/youtube-pitch.js";

// ── The Key tag ─────────────────────────────────────────────────────────────────────────────────

test("key tag: Sounds has none; YouTube and Recording say what the Key control moves", () => {
  assert.equal(keyTag("synth"), null);
  assert.equal(keyTag("synth", { audioFollows: true }), null);
  assert.equal(keyTag("nonsense", { audioFollows: true }), null);
  assert.deepEqual(keyTag("youtube", { audioFollows: true }), { text: "Video + score", scoreOnly: false, reason: "" });
  assert.deepEqual(keyTag("recording", { audioFollows: true }), {
    text: "Recording + score",
    scoreOnly: false,
    reason: "",
  });
  assert.deepEqual(keyTag("youtube"), { text: "Score only", scoreOnly: true, reason: "" });
  assert.equal(keyTag("recording", { audioFollows: false }).text, keyScope(false));
});

test("key tag: the reason why the audio does not follow comes along, for the tooltip and description", () => {
  const why = "This device plays the recording without key change.";
  assert.deepEqual(keyTag("recording", { audioFollows: false, reason: why }), {
    text: "Score only",
    scoreOnly: true,
    reason: why,
  });
  // A passing note while the audio does follow ("starts when the video plays") is kept too.
  const note = YOUTUBE_KEY_TEXT.suspended;
  assert.deepEqual(keyTag("youtube", { audioFollows: true, reason: note }), {
    text: "Video + score",
    scoreOnly: false,
    reason: note,
  });
  assert.equal(keyTag("youtube", { audioFollows: true, reason: null }).reason, "");
});

test("key tag on YouTube: follows the key client's view, and says Score only during an ad", () => {
  assert.deepEqual(youTubeKeyFollows(null), { audioFollows: false, reason: "" });
  // The desktop app, before the first player answers.
  assert.deepEqual(youTubeKeyFollows({ state: "waiting", reason: null, text: "", audioFollows: true }), {
    audioFollows: true,
    reason: "",
  });
  // A web browser: unavailable, with the sentence for it.
  const browser = { state: "unavailable", reason: "browser", text: YOUTUBE_KEY_TEXT.browser, audioFollows: false };
  assert.deepEqual(youTubeKeyFollows(browser), { audioFollows: false, reason: YOUTUBE_KEY_TEXT.browser });
  // Switched off with openstand-yt-key: the view has no reason of its own.
  assert.deepEqual(youTubeKeyFollows({ state: "off", reason: null, text: "", audioFollows: false }), {
    audioFollows: false,
    reason: YOUTUBE_KEY_OFF_TEXT,
  });
  assert.match(YOUTUBE_KEY_OFF_TEXT, /switched off/);
  // An ad: the key client still "follows" (it comes back after the ad), the tag says Score only.
  const ad = { state: "bypassed", reason: "ad", text: YOUTUBE_KEY_TEXT.ad, audioFollows: true };
  assert.deepEqual(youTubeKeyFollows(ad), { audioFollows: false, reason: YOUTUBE_KEY_TEXT.ad });
  assert.equal(keyTag("youtube", youTubeKeyFollows(ad)).text, "Score only");
  // A protected video is held by the client itself.
  const held = { state: "bypassed", reason: "protected", text: YOUTUBE_KEY_TEXT.protected, audioFollows: false };
  assert.deepEqual(keyTag("youtube", youTubeKeyFollows(held)), {
    text: "Score only",
    scoreOnly: true,
    reason: YOUTUBE_KEY_TEXT.protected,
  });
  // Shifting: the video follows.
  const shifting = { state: "shifting", reason: null, text: "", audioFollows: true };
  assert.equal(keyTag("youtube", youTubeKeyFollows(shifting)).text, "Video + score");
});

// ── Speed per source ────────────────────────────────────────────────────────────────────────────

test("played rate: Sounds plays the ratio; Recording within 25–200%; YouTube in 0.05 steps or as it reports", () => {
  assert.equal(playedRate(0.05, "synth"), 0.05, "5 BPM of a 100 BPM score is still 5%");
  assert.equal(playedRate(1.37, "synth"), 1.37);
  assert.equal(playedRate(0.1, "recording"), PERCENT_LIMITS.min / 100);
  assert.equal(playedRate(0.37, "recording"), 0.37, "a typed 37% plays at 37% on Recording");
  assert.equal(playedRate(3, "recording"), 2);
  assert.equal(playedRate(0.37, "youtube"), 0.35, "YouTube plays 0.05 steps");
  assert.equal(playedRate(0.38, "youtube"), 0.4);
  assert.equal(playedRate(0.1, "youtube"), 0.25);
  assert.equal(playedRate(0.37, "youtube", { reported: 0.35 }), 0.35);
  assert.equal(playedRate(1, "youtube", { reported: 1.5 }), 1.5, "a speed picked in YouTube's own menu shows");
  assert.equal(playedRate(1, "youtube", { reported: 0 }), 1);
  assert.equal(playedRate(0, "recording"), null);
  assert.equal(playedRate(Number.NaN, "youtube"), null);
});

test("played rate: the presets and a typed 37% read back as asked on every time source", () => {
  for (const source of ["youtube", "recording"]) {
    for (const percent of [25, 50, 75, 100]) {
      const rate = clampSpeed(percent / 100, { source });
      assert.equal(speedReadout(playedRate(rate, source), { source }).value, percent, `${percent}% on ${source}`);
    }
  }
  assert.equal(speedReadout(playedRate(0.37, "recording"), { source: "recording" }).value, 37);
  assert.equal(speedReadout(playedRate(0.37, "youtube"), { source: "youtube" }).value, 35);
  // Sounds: 25% of the demo's 96 BPM is 24 BPM.
  assert.deepEqual(
    [25, 50, 75, 100].map((p) => speedReadout(clampSpeed(p / 100, { source: "synth", tempo: 96 }), { source: "synth", tempo: 96 }).value),
    [24, 48, 72, 96],
  );
});

test("speed box step: every arrow press in the box changes the speed the source plays", () => {
  assert.equal(speedBoxStep("youtube"), 5);
  assert.equal(speedBoxStep("recording"), 1);
  assert.equal(speedBoxStep("synth"), 1);
  // A number input steps from its min: 25% on time sources, so YouTube's steps stay on its 0.05 grid.
  const shownAfter = (typed, source, tempo) =>
    speedReadout(playedRate(speedFromInput(String(typed), { source, tempo }), source), { source, tempo }).value;
  for (const source of ["youtube", "recording"]) {
    const step = speedBoxStep(source);
    assert.equal((PERCENT_LIMITS.max - PERCENT_LIMITS.min) % step, 0, `${source}: the max is on the step grid`);
    for (let shown = PERCENT_LIMITS.min; shown < PERCENT_LIMITS.max; shown += step) {
      assert.equal(shownAfter(shown, source), shown, `${source}: ${shown}% reads back as itself`);
      assert.equal(shownAfter(shown + step, source), shown + step, `${source}: up from ${shown}%`);
    }
  }
  // A 1% step on YouTube is played as the step it was on: the arrows went nowhere (35, 36 → 35).
  assert.equal(shownAfter(36, "youtube"), 35);
  assert.equal(shownAfter(34, "youtube"), 35);
  // Sounds: 1 BPM, down to the 5 BPM floor.
  for (let bpm = BPM_LIMITS.min; bpm < 120; bpm += speedBoxStep("synth")) {
    assert.equal(shownAfter(bpm + 1, "synth", 96), bpm + 1);
  }
});

test("speed hint: only Recording below 50%, as it really plays", () => {
  assert.equal(speedHint(playedRate(0.25, "recording"), "recording"), "Held notes may waver below 50%");
  assert.equal(speedHint(playedRate(0.5, "recording"), "recording"), "");
  assert.equal(speedHint(playedRate(0.25, "youtube"), "youtube"), "");
});

// ── The Recording dock ──────────────────────────────────────────────────────────────────────────

test("recording dock: before a file it offers one, with the formats", () => {
  for (const state of [undefined, {}, { phase: "empty" }, { phase: "nonsense" }]) {
    const words = recordingDockText(state);
    assert.equal(words.phase, "empty");
    assert.equal(words.pick, "Choose an audio file");
    assert.equal(words.primary, true);
    assert.equal(words.status, RECORDING_FORMATS);
    assert.equal(words.percent, null);
  }
});

test("recording dock: loading shows the stage and fills the bar; the pick button stays", () => {
  const starting = recordingDockText({ phase: "loading", name: "take 2.wav", stage: "starting" });
  assert.deepEqual(starting, {
    phase: "loading",
    title: "take 2.wav",
    status: "Starting the audio engine…",
    percent: 0,
    pick: "Choose another file",
    primary: false,
  });
  assert.equal(loadingText("reading"), "Reading…");
  assert.equal(loadingText(undefined), "Reading…");
  assert.equal(loadingText("decoding"), "Decoding…");
  assert.equal(loadingText("preparing", 0.426), "Preparing 43%");
  assert.equal(loadingText("preparing", 7), "Preparing 100%");
  assert.equal(loadingText("preparing"), "Preparing…");
  assert.deepEqual(
    ["starting", "reading", "decoding", "preparing"].map((stage) => loadingPercent(stage, 0)),
    [0, 10, 25, 50],
  );
  assert.equal(loadingPercent("preparing", 1), 100);
  assert.equal(loadingPercent("preparing", Number.NaN), 50);
  assert.equal(recordingDockText({ phase: "loading", name: "  " }).title, "Recording");
});

test("recording dock: ready shows the length, mono for a long stereo file, and the notes", () => {
  assert.equal(recordingDockText({ phase: "ready", name: "a.wav", duration: 3.2 }).status, "0:03");
  const ready = recordingDockText({
    phase: "ready",
    name: "concert.flac",
    duration: 3725,
    channels: 1,
    sourceChannels: 2,
    notes: ["Held notes may waver below 50%", "", null, " This device plays it without key change. "],
  });
  assert.equal(ready.title, "concert.flac");
  assert.equal(
    ready.status,
    "1:02:05 · mono · Held notes may waver below 50% · This device plays it without key change.",
  );
  assert.equal(ready.pick, "Choose another file");
  assert.equal(ready.primary, false);
  assert.equal(ready.percent, null);
  // A mono file is not "kept in mono".
  assert.equal(recordingDockText({ phase: "ready", duration: 60, channels: 1, sourceChannels: 1 }).status, "1:00");
});

test("recording dock: an error says why and offers a file again", () => {
  const error = recordingDockText({ phase: "error", name: "notes.txt", error: "“notes.txt” is not an audio file OpenStand can play." });
  assert.equal(error.title, "notes.txt");
  assert.match(error.status, /not an audio file/);
  assert.equal(error.pick, "Choose an audio file");
  assert.equal(error.primary, true);
  assert.equal(recordingDockText({ phase: "error" }).title, "This file could not be played");
  assert.equal(recordingDockText({ phase: "error" }).status, `Try an ${RECORDING_FORMATS} file.`);
});

test("clock length: m:ss, and h:mm:ss from an hour", () => {
  assert.equal(clockLength(0), "0:00");
  assert.equal(clockLength(59.5), "0:59"); // as the transport's clock: whole seconds counted down
  assert.equal(clockLength(42.6), "0:42");
  assert.equal(clockLength(7.999999), "0:08"); // a decoded length a hair short of the second
  assert.equal(clockLength(60), "1:00");
  assert.equal(clockLength(61), "1:01");
  assert.equal(clockLength(3600), "1:00:00");
  assert.equal(clockLength(-4), "0:00");
  assert.equal(clockLength("x"), "0:00");
});

// ── Open: scores and audio through one file input ───────────────────────────────────────────────

test("open: #file routes scores to the score reader and audio to the Recording", () => {
  const file = (name, type = "") => ({ name, type });
  for (const name of ["piece.musicxml", "piece.mxl", "piece.xml", "piece.sib", "PIECE.MXL"]) {
    assert.equal(isScoreFile(file(name)), true, name);
    assert.equal(isAudioFile(file(name)), false, name);
  }
  for (const [name, type] of [
    ["take.wav", "audio/wav"],
    ["take.mp3", ""],
    ["take.m4a", "audio/mp4"],
    ["take.flac", ""],
    ["take.ogg", ""],
    ["take.opus", ""],
  ]) {
    assert.equal(isAudioFile(file(name, type)), true, name);
    assert.equal(isScoreFile(file(name, type)), false, name);
  }
  // Neither: still tried as a score, and when that fails Open's dialog names both kinds of file.
  for (const [name, type] of [["notes.txt", "text/plain"], ["song.mid", "audio/midi"], ["picture.png", "image/png"]]) {
    assert.equal(isScoreFile(file(name, type)), false, name);
    assert.equal(isAudioFile(file(name, type)), false, name);
  }
});
