// Sessions without sheet music: where an opened audio file goes, the title area's words,
// the library search "Add sheet music" opens with, and the Recording dock's "Choose <name> again".
import test from "node:test";
import assert from "node:assert/strict";
import {
  LAST_SESSION_KEY,
  RECORDINGS_CATEGORY,
  audioOpenTarget,
  isPlaceholderVideoTitle,
  pickSheetMusicQuery,
  sessionDetail,
  sessionTitle,
  sheetMusicQueries,
} from "../src/practice/scoreless.js";
import { recordingDockText } from "../src/practice/recording-status.js";
import { sessionSearchText } from "../src/practice/ui/library-sessions.js";

test("scoreless: an audio file attaches to a score the user chose, else it starts a session", () => {
  assert.equal(audioOpenTarget({ hasScore: true }), "attach");
  assert.equal(audioOpenTarget({ hasScore: true, demoUnchosen: false }), "attach");
  // The demo the app starts with was never chosen: the file plays on its own.
  assert.equal(audioOpenTarget({ hasScore: true, demoUnchosen: true }), "session");
  assert.equal(audioOpenTarget({ hasScore: false }), "session");
  assert.equal(audioOpenTarget({ hasScore: false, demoUnchosen: true }), "session");
  assert.equal(audioOpenTarget(), "session");
});

test("scoreless: a pasted link's placeholder title is told apart from a video's own", () => {
  assert.equal(isPlaceholderVideoTitle("YouTube video (jNQXAC9IVRw)"), true);
  assert.equal(isPlaceholderVideoTitle("  YouTube video (jNQXAC9IVRw) "), true);
  assert.equal(isPlaceholderVideoTitle(""), true);
  assert.equal(isPlaceholderVideoTitle(undefined), true);
  assert.equal(isPlaceholderVideoTitle("Me at the zoo"), false);
  assert.equal(isPlaceholderVideoTitle("YouTube video (my favourite)"), false);
});

test("scoreless: storage key and library category", () => {
  assert.equal(LAST_SESSION_KEY, "openstand-session");
  assert.equal(RECORDINGS_CATEGORY, "__recordings__");
});

test("scoreless: the title is the video's title, or the file's name without its audio extension", () => {
  assert.equal(sessionTitle({ kind: "youtube", videoId: "jNQXAC9IVRw", title: "  Me at the zoo " }), "Me at the zoo");
  assert.equal(sessionTitle({ kind: "youtube", videoId: "jNQXAC9IVRw", title: "" }), "YouTube video");
  assert.equal(sessionTitle({ kind: "recording", name: "Kyriaki.mp3" }), "Kyriaki");
  assert.equal(sessionTitle({ kind: "recording", name: "Take 2.FLAC" }), "Take 2");
  assert.equal(sessionTitle({ kind: "recording", name: "notes.txt" }), "notes.txt");
  // A name that is only an extension keeps it rather than show nothing.
  assert.equal(sessionTitle({ kind: "recording", name: ".mp3" }), ".mp3");
  assert.equal(sessionTitle({ kind: "recording", name: "" }), "Recording");
  assert.equal(sessionTitle(null), "");
});

test("scoreless: the line under the title says what plays and how long it is", () => {
  assert.equal(sessionDetail({ kind: "youtube", channel: "Tsitsanis", duration: "3:12" }), "YouTube · Tsitsanis · 3:12");
  assert.equal(sessionDetail({ kind: "youtube", channel: "", duration: "" }), "YouTube");
  // A video opened from its link has no channel to name.
  assert.equal(sessionDetail({ kind: "youtube", channel: "Direct link", duration: "0:19" }), "YouTube · 0:19");
  assert.equal(sessionDetail({ kind: "recording", name: "Take.wav", duration: 8 }), "Recording · 0:08");
  assert.equal(sessionDetail({ kind: "recording", name: "Take.wav", duration: 3725 }), "Recording · 1:02:05");
  assert.equal(sessionDetail({ kind: "recording", name: "Take.wav" }), "Recording");
  assert.equal(sessionDetail(undefined), "");
});

test("scoreless: a recent session is found by its title and its file's name or its channel", () => {
  assert.equal(sessionSearchText({ kind: "recording", name: "Kyriaki.mp3" }), "Kyriaki Kyriaki.mp3");
  assert.equal(sessionSearchText({ kind: "youtube", title: "Synnefiasmeni Kyriaki", channel: "Tsitsanis" }), "Synnefiasmeni Kyriaki Tsitsanis");
  assert.equal(sessionSearchText({ kind: "youtube", title: "Me at the zoo", channel: "" }), "Me at the zoo");
});

test("scoreless: Add sheet music searches the whole title first, then its parts, without the noise", () => {
  assert.deepEqual(sheetMusicQueries("Vassilis Tsitsanis - Synnefiasmeni Kyriaki (Official Audio)"), [
    "Vassilis Tsitsanis Synnefiasmeni Kyriaki",
    "Synnefiasmeni Kyriaki",
    "Vassilis Tsitsanis",
  ]);
  assert.deepEqual(sheetMusicQueries("Kyriaki.mp3"), ["Kyriaki"]);
  assert.deepEqual(sheetMusicQueries("01 - Kalokairini [HD] lyrics"), ["Kalokairini"]);
  assert.deepEqual(sheetMusicQueries("Μανώλης Παράδειγμα | Καλοκαιρινή (Live)"), [
    "Μανώλης Παράδειγμα Καλοκαιρινή",
    "Καλοκαιρινή",
    "Μανώλης Παράδειγμα",
  ]);
  // "video" is noise as a word, not inside one.
  assert.deepEqual(sheetMusicQueries("Videoland Waltz"), ["Videoland Waltz"]);
  // A video whose title YouTube has not told yet, or nothing at all: an empty search.
  assert.deepEqual(sheetMusicQueries("YouTube video (jNQXAC9IVRw)"), [""]);
  assert.deepEqual(sheetMusicQueries("   "), [""]);
  assert.deepEqual(sheetMusicQueries("(Official Video)"), [""]);
  // Long titles are cut to the library search's 120 characters.
  assert.ok(sheetMusicQueries("a".repeat(400))[0].length <= 120);
});

test("scoreless: the search picked is the most specific one that finds a score", () => {
  const counts = { "Vassilis Tsitsanis Synnefiasmeni Kyriaki": 0, "Synnefiasmeni Kyriaki": 2, "Vassilis Tsitsanis": 40 };
  const count = (query) => counts[query] ?? 0;
  assert.equal(pickSheetMusicQuery(Object.keys(counts), count), "Synnefiasmeni Kyriaki");
  // The whole title wins when it finds something.
  assert.equal(pickSheetMusicQuery(["a b", "b", "a"], (q) => ({ "a b": 1, b: 3, a: 1 })[q]), "a b");
  // Nothing found anywhere: the first search, for the user to edit.
  assert.equal(pickSheetMusicQuery(["x y", "y"], () => 0), "x y");
  assert.equal(pickSheetMusicQuery([], () => 5), "");
  assert.equal(pickSheetMusicQuery(undefined, () => 5), "");
  // A count that is not a number counts as none.
  assert.equal(pickSheetMusicQuery(["p", "q"], (q) => (q === "p" ? "many" : 1)), "q");
});

test("scoreless: a recording whose file is not kept asks for it again", () => {
  const text = recordingDockText({ phase: "relink", name: "Kyriaki.mp3", duration: 192 });
  assert.equal(text.phase, "relink");
  assert.equal(text.title, "Kyriaki.mp3");
  assert.equal(text.status, "3:12 · Not kept on this device");
  assert.equal(text.pick, "Choose Kyriaki.mp3 again");
  assert.equal(text.primary, true);
  assert.equal(text.percent, null);
  assert.equal(recordingDockText({ phase: "relink", name: "" }).pick, "Choose the recording again");
  assert.equal(recordingDockText({ phase: "relink", name: "x.wav" }).status, "Not kept on this device");
});
