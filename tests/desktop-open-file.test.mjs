// The files the desktop app opens from its command line ("Open with", a file dropped on the exe):
// desktop/open-file.mjs. Scores as before, and audio files, which the page opens as a recording.
import test from "node:test";
import assert from "node:assert/strict";
import {
  AUDIO_FILE_EXTENSIONS,
  AUDIO_FILE_LIMIT,
  SCORE_EXTENSIONS,
  SCORE_LIMIT,
  fileArgument,
  openProblem,
  openedKind,
  problemTitle,
} from "../desktop/open-file.mjs";
import { AUDIO_LIMIT } from "../desktop/links-proxy.mjs";
import { isAudioFile, isScoreFile } from "../src/practice/sessions.js";

const root = process.platform === "win32" ? "C:\\Music\\" : "/home/me/Music/";

test("scores and audio files are told apart by their extension, in any case", () => {
  assert.equal(openedKind(root + "Song.sib"), "score");
  assert.equal(openedKind(root + "Song.MusicXML"), "score");
  assert.equal(openedKind(root + "Song.mxl"), "score");
  assert.equal(openedKind(root + "Song.xml"), "score");
  assert.equal(openedKind(root + "Take 1.MP3"), "audio");
  assert.equal(openedKind(root + "Take 1.m4a"), "audio");
  assert.equal(openedKind(root + "Take 1.wav"), "audio");
  assert.equal(openedKind(root + "Concert.mp4"), "audio");
  assert.equal(openedKind(root + "Notes.pdf"), "");
  assert.equal(openedKind(root + "Song.mid"), "");
  assert.equal(openedKind(root + "README"), "");
  assert.equal(openedKind(undefined), "");
});

test("the page opens every extension the shell passes on, as the same kind", () => {
  for (const ext of SCORE_EXTENSIONS) {
    assert.equal(isScoreFile({ name: "a." + ext }), true, ext);
    assert.equal(isAudioFile({ name: "a." + ext }), false, ext);
  }
  for (const ext of AUDIO_FILE_EXTENSIONS) {
    assert.equal(isAudioFile({ name: "a." + ext }), true, ext);
    assert.equal(isScoreFile({ name: "a." + ext }), false, ext);
  }
});

test("the command line's first absolute score or audio path is the file to open", () => {
  const exe = root + "OpenStand.exe";
  assert.equal(fileArgument([exe, root + "Take 1.mp3"]), root + "Take 1.mp3");
  assert.equal(fileArgument([exe, "--flag", root + "Song.sib", root + "Take.wav"]), root + "Song.sib");
  assert.equal(fileArgument([exe, "Take 1.mp3"]), undefined, "relative paths are not taken");
  assert.equal(fileArgument([exe, root + "Notes.pdf"]), undefined);
  assert.equal(fileArgument([exe, ".", "--allow-file-access"]), undefined);
  assert.equal(fileArgument(undefined), undefined);
  assert.equal(fileArgument([exe, 42, null, root + "x.flac"]), root + "x.flac");
});

test("scores may be 32 MB and recordings as large as a downloaded link", () => {
  assert.equal(SCORE_LIMIT, 32 * 1024 * 1024);
  assert.equal(AUDIO_FILE_LIMIT, AUDIO_LIMIT);
  assert.equal(openProblem(root + "Song.sib", { size: SCORE_LIMIT }), "");
  assert.equal(openProblem(root + "Song.sib", { size: SCORE_LIMIT + 1 }), "Choose a score smaller than 32 MB.");
  assert.equal(openProblem(root + "Take.mp3", { size: SCORE_LIMIT + 1 }), "");
  assert.equal(openProblem(root + "Take.mp3", { size: AUDIO_LIMIT }), "");
  assert.equal(openProblem(root + "Take.mp3", { size: AUDIO_LIMIT + 1 }), "Choose a recording smaller than 150 MB.");
  assert.equal(openProblem(root + "Take.mp3", { size: 10, isFile: false }), "Choose a recording smaller than 150 MB.");
  assert.equal(openProblem(root + "Take.mp3", { size: Number.NaN }), "Choose a recording smaller than 150 MB.");
  assert.equal(openProblem(root + "Notes.pdf", { size: 10 }), "Choose a score or an audio file.");
});

test("the error box names what could not open", () => {
  assert.equal(problemTitle(root + "Song.musicxml"), "Couldn’t open this score");
  assert.equal(problemTitle(root + "Take.ogg"), "Couldn’t open this recording");
});
