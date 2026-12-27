// The Android app's OpenedFile.java ("Open with": which files it takes and what the page gets) run
// on this computer's Java (skipped when there is none): the same decisions as the desktop app
// (desktop/open-file.mjs), and a File the page opens as the same kind (src/practice/sessions.js).
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { AUDIO_FILE_LIMIT, SCORE_LIMIT, openProblem, openedKind } from "../desktop/open-file.mjs";
import { isAudioFile, isScoreFile } from "../src/practice/sessions.js";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const run = promisify(execFile);
const exe = process.platform === "win32" ? ".exe" : "";
const jdkBin = [process.env.JAVA_HOME && join(process.env.JAVA_HOME, "bin"), ...(process.env.PATH || "").split(delimiter)]
  .filter(Boolean)
  .find((folder) => existsSync(join(folder, "javac" + exe)) && existsSync(join(folder, "java" + exe)));
const skip = !jdkBin && "no Java on this computer";

test("Android's Open with takes scores and audio files as the desktop app does", { skip, timeout: 120000 }, async (t) => {
  const classes = await mkdtemp(join(tmpdir(), "openstand-opened-jvm-"));
  t.after(() => rm(classes, { recursive: true, force: true }));
  const source = (file) => join(root, "android/app/src/main/java/io/github/tommykmusic/openstand", file);
  await run(join(jdkBin, "javac" + exe), ["-encoding", "UTF-8", "-nowarn", "-d", classes,
    source("OpenedFile.java"), source("LinksProxy.java"),
    join(root, "tests/java/io/github/tommykmusic/openstand/OpenedFileHarness.java")], { timeout: 60000 });
  const harness = async (args) => {
    const { stdout } = await run(join(jdkBin, "java" + exe), ["-cp", classes, "io.github.tommykmusic.openstand.OpenedFileHarness", ...args],
      { timeout: 30000 });
    return stdout.trim().split(/\r?\n/).map((line) => JSON.parse(line));
  };
  const MB = 1024 * 1024;

  await t.test("by the name's extension first, as on the desktop, with the same limits", async () => {
    const files = [
      ["Song.sib", "application/octet-stream", 1000],
      ["Song.musicxml", "null", -1],
      ["Song.MXL", "application/vnd.recordare.musicxml", SCORE_LIMIT],
      ["Song.xml", "text/xml", SCORE_LIMIT + 1],
      ["Take 1.mp3", "application/octet-stream", 5 * MB],
      ["Take 1.M4A", "audio/mp4", AUDIO_FILE_LIMIT],
      ["Take 1.wav", "audio/x-wav", AUDIO_FILE_LIMIT + 1],
      ["Voice.opus", "null", -1],
      ["Concert.mp4", "video/mp4", 40 * MB],
      ["Notes.pdf", "application/pdf", 1000],
      ["Song.mid", "audio/midi", 1000],
    ];
    const lines = await harness(files.map((file) => file.join("|")));
    assert.equal(lines.length, files.length);
    for (const [i, [name, , size]] of files.entries()) {
      const line = lines[i];
      const kind = openedKind(name);
      assert.equal(line.kind, kind || null, `kind of ${name}`);
      // The same limits as the desktop's, also for a file whose size the provider does not tell.
      assert.equal(line.limit, kind === "score" ? SCORE_LIMIT : kind === "audio" ? AUDIO_FILE_LIMIT : null, `limit of ${name}`);
      // The desktop knows the size; an unknown one (-1) is read (at most one byte past the limit).
      const desktop = openProblem(name, { size: Math.max(size, 0) });
      assert.equal(line.problem, desktop || null, `problem with ${name}`);
      if (line.problem) continue;
      assert.equal(line.pageName, name);
      const file = { name: line.pageName, type: line.pageType };
      assert.equal(isScoreFile(file), kind === "score", `the page takes ${name} as a score`);
      assert.equal(isAudioFile(file), kind === "audio", `the page takes ${name} as audio`);
    }
    const byName = Object.fromEntries(lines.map((line) => [line.arg.split("|")[0], line]));
    assert.equal(byName["Notes.pdf"].problem, "Choose a score or an audio file.");
    assert.equal(byName["Song.mid"].problem, "Choose a score or an audio file.");
    assert.equal(byName["Song.xml"].problem, "Choose a score smaller than 32 MB.");
    assert.equal(byName["Take 1.wav"].problem, "Choose a recording smaller than 150 MB.");
    assert.equal(byName["Take 1.mp3"].pageType, "", "an octet-stream file goes by its name");
    assert.equal(byName["Take 1.M4A"].pageType, "audio/mp4");
    assert.equal(byName["Song.sib"].pageType, "", "a score's File has no type, as before");
  });

  await t.test("audio without an extension goes by its type, which the page gets", async () => {
    const lines = await harness([
      "voice note|audio/ogg; codecs=opus|1000",
      "null|audio/mpeg|1000",
      "Track 07|application/ogg|1000",
      "Track 08|application/octet-stream|1000",
      "Playlist|audio/x-mpegurl|1000",
      "Score|application/xml|1000",
      "Big|audio/flac|" + (AUDIO_FILE_LIMIT + 1),
    ]);
    const [voice, nameless, ogg, octet, playlist, score, big] = lines;
    assert.deepEqual([voice.kind, voice.problem, voice.pageName, voice.pageType], ["audio", null, "voice note", "audio/ogg"]);
    assert.deepEqual([nameless.kind, nameless.pageName, nameless.pageType], ["audio", "Recording", "audio/mpeg"]);
    assert.deepEqual([ogg.kind, ogg.pageType], ["audio", "audio/ogg"], "application/ogg reaches the page as audio/ogg");
    for (const line of [voice, nameless, ogg]) {
      const file = { name: line.pageName, type: line.pageType };
      assert.equal(isAudioFile(file), true, line.arg);
      assert.equal(isScoreFile(file), false, line.arg);
    }
    assert.equal(octet.kind, null);
    assert.equal(playlist.kind, null, "playlists are not audio");
    assert.equal(score.kind, null, "a score still needs its extension");
    assert.equal(big.problem, "Choose a recording smaller than 150 MB.");
    assert.equal(voice.unreadable, "Open the recording with OpenStand’s file picker.");
    assert.equal(score.unreadable, "Open the score with OpenStand’s file picker.");
  });

  await t.test("the page reads a file at most one byte past its limit, whatever the provider says", async () => {
    // limit|bytes|chunk: chunk bytes at a time, 0 for one byte at a time.
    const lines = await harness(["capped", "1000|999|256", "1000|1000|256", "1000|5000|256", "1000|5000|0", "1000|5000|4096", "0|10|3"]);
    assert.deepEqual(lines.map((line) => line.read), [999, 1000, 1001, 1001, 1001, 1]);
  });

  await t.test("a wildcard type gives way to the provider's precise audio type", async () => {
    const lines = await harness(["best", "audio/*|audio/mpeg", "audio/*|application/octet-stream", "null|audio/flac",
      "audio/ogg|audio/mpeg", "null|null", "*/*|audio/wav"]);
    assert.deepEqual(lines.map((line) => line.best), ["audio/mpeg", "audio/*", "audio/flac", "audio/ogg", null, "audio/wav"]);
  });
});
