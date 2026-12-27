// A YouTube link's start time ("?t=95", from the "Practice a new song" chooser): the controller
// hands it to YouTube with the video (src/youtube.js loadVideo), since a seek right after loading
// a video can be lost.
import test from "node:test";
import assert from "node:assert/strict";
import { YouTubeAudioController } from "../src/youtube.js";

function readyController(videoId) {
  const calls = [];
  const player = { calls, getPlaybackRate: () => 1, getDuration: () => 204, getCurrentTime: () => 12 };
  for (const name of ["cueVideoById", "loadVideoById", "playVideo", "pauseVideo", "stopVideo", "seekTo", "setVolume", "setPlaybackRate"])
    player[name] = (...args) => calls.push([name, ...args]);
  const yt = new YouTubeAudioController("yt-mount", () => {});
  Object.assign(yt, { player, ready: true, playerReady: Promise.resolve(), videoId, reportedRate: 1 });
  return { yt, calls };
}
const called = (calls, name) => calls.filter((c) => c[0] === name);

test("youtube start: a new video loads or cues with its start time; without one, as before", async (t) => {
  const { yt, calls } = readyController("AAAAAAAAAAA");
  t.after(() => yt.stopPolling());
  await yt.loadVideo("BBBBBBBBBBB", true, 95);
  assert.deepEqual(called(calls, "loadVideoById"), [["loadVideoById", { videoId: "BBBBBBBBBBB", startSeconds: 95 }]]);
  await yt.loadVideo("CCCCCCCCCCC", false, 30);
  assert.deepEqual(called(calls, "cueVideoById"), [["cueVideoById", { videoId: "CCCCCCCCCCC", startSeconds: 30 }]]);
  calls.length = 0;
  await yt.loadVideo("DDDDDDDDDDD", true);
  assert.deepEqual(called(calls, "loadVideoById"), [["loadVideoById", "DDDDDDDDDDD"]]);
  await yt.loadVideo("EEEEEEEEEEE", true, "nonsense");
  assert.deepEqual(called(calls, "loadVideoById").at(-1), ["loadVideoById", "EEEEEEEEEEE"]);
});

test("youtube start: the video already loaded moves to the start time, then plays", async (t) => {
  const { yt, calls } = readyController("AAAAAAAAAAA");
  t.after(() => yt.stopPolling());
  yt.handleState(5); // cued: the position is kept for Play
  calls.length = 0;
  await yt.loadVideo("AAAAAAAAAAA", true, 42);
  const seek = calls.findIndex((c) => c[0] === "seekTo");
  assert.deepEqual(calls[seek], ["seekTo", 42, true]);
  assert.ok(seek < calls.findIndex((c) => c[0] === "playVideo"), "seek, then play");
  assert.equal(called(calls, "loadVideoById").length + called(calls, "cueVideoById").length, 0);
});
