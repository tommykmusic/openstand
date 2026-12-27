// The page's half of YouTube key change (src/youtube-pitch.js): what each app can do, the messages it
// sends to the player frame, what it shows for every answer (or none), the openstand-yt-key setting with the
// app's switch and the player replacements it calls for, and the hooks in src/youtube.js: the player's
// iframe, and a new player in place of the old one.
import test from "node:test";
import assert from "node:assert/strict";
import {
  YOUTUBE_KEY_SETTING,
  YOUTUBE_KEY_TEXT,
  createYouTubeKeyChange,
  youTubeKeyChangeSupport,
} from "../src/youtube-pitch.js";
import { YouTubeAudioController } from "../src/youtube.js";

const EMBED = "https://www.youtube-nocookie.com";

// A page window: the desktop or Android bridge, localStorage, and message listeners. switches records
// what the app's switch was told: true/false on desktop, "on"/"off" on Android (androidSwitch: false
// leaves the Android app's openstandYouTubeKey object out).
function fakePage({ desktop = true, android = null, androidSwitch = true, stored = null } = {}) {
  const storage = new Map(stored === null ? [] : [[YOUTUBE_KEY_SETTING, stored]]);
  const listeners = new Set();
  const switches = [];
  const win = {
    storage,
    listeners,
    switches,
    localStorage: {
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => storage.set(key, String(value)),
    },
    addEventListener: (type, listener) => type === "message" && listeners.add(listener),
    removeEventListener: (type, listener) => type === "message" && listeners.delete(listener),
  };
  if (desktop) win.openstand = { setYouTubeKeyChange: (on) => switches.push(on) };
  if (android !== null) {
    win.openstandAndroid = { ytPitchCapability: () => android };
    if (androidSwitch) win.openstandYouTubeKey = { postMessage: (message) => switches.push(message) };
  }
  return win;
}

function fakeIframe() {
  const contentWindow = {
    sent: [],
    postMessage(data, targetOrigin) {
      this.sent.push({ data: structuredClone(data), targetOrigin });
    },
  };
  return { contentWindow, sent: () => contentWindow.sent.map((m) => m.data) };
}

function setup(options) {
  const win = fakePage(options);
  const views = [];
  const reloads = { count: 0 }; // reloadPlayer() calls
  const ytKey = createYouTubeKeyChange({
    win,
    onChange: (view) => views.push(view),
    reloadPlayer: () => reloads.count++,
  });
  // The frame answering, as the page receives it.
  const answer = (iframe, status, { origin = EMBED, source = iframe.contentWindow } = {}) => {
    for (const listener of win.listeners) {
      listener({ origin, source, data: { openstandPitch: 1, type: "status", semitones: 0, cents: 0, ...status } });
    }
  };
  return { win, views, ytKey, answer, reloads };
}

const ping = { openstandPitch: 1, cmd: "ping" };
const setKey = (semitones, cents = 0) => ({ openstandPitch: 1, cmd: "set", semitones, cents });

test("in a browser the key moves the score only, and the reason says why", () => {
  const { win, ytKey, views } = setup({ desktop: false });
  assert.deepEqual(ytKey.view, {
    state: "unavailable",
    reason: "browser",
    text: "Key change for YouTube needs the OpenStand desktop or Android app.",
    supported: false,
    enabled: true,
    audioFollows: false,
    semitones: 0,
    cents: 0,
    engine: null,
    latencyMs: null,
  });
  const iframe = fakeIframe();
  ytKey.attach(iframe);
  ytKey.set(3, 10);
  assert.deepEqual(iframe.sent(), [], "nothing is ever sent to YouTube's player");
  assert.equal(win.listeners.size, 0);
  assert.deepEqual(views.at(-1).semitones, 3);
});

test("what each app reports: desktop switch, Android bridge and switch, old WebView, broken bridge", () => {
  assert.deepEqual(youTubeKeyChangeSupport(fakePage()), { supported: true, reason: null });
  const android = (answer, androidSwitch = true) =>
    youTubeKeyChangeSupport(fakePage({ desktop: false, android: answer, androidSwitch }));
  assert.deepEqual(android('{"available":true}'), { supported: true, reason: null });
  assert.deepEqual(android('{"available":true}', false), { supported: false, reason: "failed" }, "no switch");
  const oldWebView = '{"available":false,"reason":"old-webview"}';
  assert.deepEqual(android(oldWebView), { supported: false, reason: "old-webview" });
  assert.deepEqual(android('{"available":false,"reason":"failed"}'), { supported: false, reason: "failed" });
  assert.deepEqual(android("not json"), { supported: false, reason: "failed" });
  const browser = { supported: false, reason: "browser" };
  assert.deepEqual(youTubeKeyChangeSupport(fakePage({ desktop: false })), browser);
  // A desktop app from before the switch put only a flag on window.openstand: no switch, no key change.
  const flagOnly = fakePage({ desktop: false });
  flagOnly.openstand = { youtubeKeyChange: true };
  assert.deepEqual(youTubeKeyChangeSupport(flagOnly), browser);

  const { ytKey } = setup({ desktop: false, android: '{"available":false,"reason":"old-webview"}' });
  assert.equal(ytKey.view.text, "Key change for YouTube needs a newer Android System WebView. Update it from Google Play.");
  assert.equal(ytKey.view.audioFollows, false);
});

test("desktop: pings each new player, sends the key, and shows the frame's answers", () => {
  const { ytKey, views, answer } = setup();
  assert.equal(ytKey.view.state, "waiting");
  assert.equal(ytKey.view.audioFollows, true, "the key is expected to follow while the player loads");
  const iframe = fakeIframe();
  ytKey.attach(iframe);
  assert.deepEqual(iframe.contentWindow.sent, [{ data: ping, targetOrigin: EMBED }]);
  answer(iframe, { state: "dormant" });
  assert.equal(ytKey.view.state, "dormant");

  ytKey.set(3, 0);
  assert.deepEqual(iframe.sent().at(-1), setKey(3, 0));
  answer(iframe, { state: "shifting", engine: "track-pump", latencyMs: 64, semitones: 3 });
  assert.deepEqual(ytKey.view, {
    state: "shifting",
    reason: null,
    text: "",
    supported: true,
    enabled: true,
    audioFollows: true,
    semitones: 3,
    cents: 0,
    engine: "track-pump",
    latencyMs: 64,
  });
  const count = views.length;
  answer(iframe, { state: "shifting", engine: "track-pump", latencyMs: 64, semitones: 3 });
  ytKey.set(3, 0);
  assert.equal(views.length, count, "no change, no onChange and no message");
  assert.equal(iframe.sent().length, 2);
});

test("the key wanted goes to every new player frame, and old frames are no longer heard", () => {
  const { ytKey, answer } = setup();
  ytKey.set(-2, 15);
  const first = fakeIframe();
  ytKey.attach(first);
  answer(first, { state: "dormant" });
  assert.deepEqual(first.sent(), [ping, setKey(-2, 15)]);
  answer(first, { state: "shifting", semitones: -2, cents: 15, engine: "track-pump", latencyMs: 64 });

  const second = fakeIframe();
  ytKey.attach(second);
  assert.equal(ytKey.view.state, "waiting");
  answer(first, { state: "shifting", semitones: -2, cents: 15 });
  assert.equal(ytKey.view.state, "waiting", "the old frame's messages are ignored");
  answer(second, { state: "dormant" });
  assert.deepEqual(second.sent(), [ping, setKey(-2, 15)]);

  ytKey.attach(null);
  assert.equal(ytKey.view.state, "waiting");
  ytKey.set(1, 0);
  assert.equal(second.sent().length, 2);
});

test("the Tone popover's EQ and focus travel with the key, only when they change something", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { ytKey, answer, views } = setup();
  const iframe = fakeIframe();
  ytKey.attach(iframe);
  answer(iframe, { state: "dormant" });
  ytKey.setTone({ eq: { bass: 4, mid: 0, treble: -2 } });
  assert.deepEqual(iframe.sent().at(-1), { ...setKey(0), eq: { bass: 4, mid: 0, treble: -2 } });
  answer(iframe, { state: "shifting", engine: "track-pump", latencyMs: 0, eq: { bass: 4, mid: 0, treble: -2 } });
  assert.equal(ytKey.view.state, "shifting");
  // A field left out keeps its value; the key and the tone go together in one command.
  ytKey.setTone({ focus: "bouzouki" });
  ytKey.set(2, -10);
  assert.deepEqual(iframe.sent().slice(-2), [
    { ...setKey(0), eq: { bass: 4, mid: 0, treble: -2 }, focus: "bouzouki" },
    { ...setKey(2, -10), eq: { bass: 4, mid: 0, treble: -2 }, focus: "bouzouki" },
  ]);
  // Values are cleaned the way the frame cleans them; the same tone again sends nothing.
  const count = iframe.sent().length;
  const viewCount = views.length;
  ytKey.setTone({ eq: { bass: 4.2, mid: -0.3, treble: -2 }, focus: "bouzouki" });
  assert.equal(iframe.sent().length, count);
  ytKey.setTone({ eq: { bass: 40 }, focus: "loud" });
  assert.deepEqual(iframe.sent().at(-1), { ...setKey(2, -10), eq: { bass: 12, mid: 0, treble: 0 } });
  assert.ok(views.length >= viewCount);

  // A frame reporting another tone gets the wanted one again, as with the key.
  answer(iframe, { state: "shifting", semitones: 2, cents: -10, eq: { bass: 12, mid: 0, treble: 0 } });
  t.mock.timers.tick(5000);
  const settled = iframe.sent().length;
  answer(iframe, { state: "shifting", semitones: 2, cents: -10, eq: { bass: 12, mid: 0, treble: 0 }, focus: "lessbass" });
  t.mock.timers.tick(1000);
  assert.equal(iframe.sent().length, settled + 1);
  assert.deepEqual(iframe.sent().at(-1), { ...setKey(2, -10), eq: { bass: 12, mid: 0, treble: 0 } });

  // Flat and off: the command carries the key only, as before the EQ.
  ytKey.set(0, 0);
  ytKey.setTone({ eq: { bass: 0, mid: 0, treble: 0 }, focus: "off" });
  assert.deepEqual(iframe.sent().at(-1), setKey(0));
});

test("switched off, the tone stays out of the player too; switched on, it is sent again", () => {
  const { ytKey, answer } = setup({ stored: "off" });
  const iframe = fakeIframe();
  ytKey.attach(iframe);
  ytKey.setTone({ eq: { mid: 3 }, focus: "lessbass" });
  assert.deepEqual(iframe.sent(), [], "nothing reaches the player while off");
  ytKey.setEnabled(true);
  assert.deepEqual(iframe.sent(), [{ ...setKey(0), eq: { bass: 0, mid: 3, treble: 0 }, focus: "lessbass" }]);
  answer(iframe, { state: "shifting", engine: "track-pump", latencyMs: 0, eq: { bass: 0, mid: 3, treble: 0 }, focus: "lessbass" });
  ytKey.setEnabled(false);
  assert.deepEqual(iframe.sent().at(-1), setKey(0), "the original key and an untouched tone at once");
});

test("no answer within 3 s: the reason is shown, and a late answer brings it back", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { ytKey, answer } = setup();
  const iframe = fakeIframe();
  ytKey.attach(iframe);
  t.mock.timers.tick(2999);
  assert.equal(ytKey.view.state, "waiting");
  t.mock.timers.tick(1);
  assert.equal(ytKey.view.state, "unavailable");
  assert.equal(ytKey.view.reason, "no-answer");
  assert.equal(ytKey.view.text, "The YouTube player isn’t answering, so the video’s key can’t change.");
  assert.equal(ytKey.view.audioFollows, false);
  answer(iframe, { state: "dormant" });
  assert.equal(ytKey.view.state, "dormant");
  assert.equal(ytKey.view.audioFollows, true);
});

test("a frame still reporting another key gets it again, at most once a second", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { ytKey, answer } = setup();
  const iframe = fakeIframe();
  ytKey.attach(iframe);
  answer(iframe, { state: "dormant" });
  ytKey.set(3, 0);
  // A status sent before the frame saw the set crosses it: not a reason to send it again at once.
  answer(iframe, { state: "dormant" });
  assert.deepEqual(iframe.sent(), [ping, setKey(3)]);
  t.mock.timers.tick(999);
  assert.equal(iframe.sent().length, 2);
  t.mock.timers.tick(1);
  assert.deepEqual(iframe.sent().at(-1), setKey(3), "the set was lost: send it again");
  answer(iframe, { state: "shifting", semitones: 3 });
  t.mock.timers.tick(5000);
  assert.equal(iframe.sent().length, 3);
});

test("plain reasons for a protected video, an ad and a frame that cannot work", () => {
  const { ytKey, answer } = setup();
  const iframe = fakeIframe();
  ytKey.attach(iframe);
  ytKey.set(2, 0);
  const show = (status) => {
    answer(iframe, { semitones: 2, ...status });
    const { state, reason, text, audioFollows } = ytKey.view;
    return { state, reason, text, audioFollows };
  };
  assert.deepEqual(show({ state: "bypassed", reason: "protected" }), {
    state: "bypassed",
    reason: "protected",
    text: "This video is protected, so its key can’t change.",
    audioFollows: false,
  });
  assert.deepEqual(show({ state: "bypassed", reason: "ad" }), {
    state: "bypassed",
    reason: "ad",
    text: "Key change resumes after the ad.",
    audioFollows: true,
  });
  assert.equal(show({ state: "bypassed", reason: "no-video" }).text, "Key change starts when the video loads.");
  assert.equal(show({ state: "bypassed", reason: "suspended" }).text, "Key change starts when the video plays.");
  for (const reason of ["no-audio", "attach-failed", "engine-failed"]) {
    assert.deepEqual(show({ state: "unavailable", reason, engine: "track-pump" }), {
      state: "unavailable",
      reason,
      text: "Key change isn’t working for this video.",
      audioFollows: false,
    });
  }
  assert.ok(Object.values(YOUTUBE_KEY_TEXT).every((text) => !/'/.test(text)), "typographic apostrophes");
});

test("openstand-yt-key: off keeps the player at its own key and says Score only; on sends the key again", () => {
  const { win, ytKey, answer, reloads } = setup({ stored: "off" });
  assert.deepEqual(win.switches, [false], "the app hears the setting before the first player");
  assert.equal(ytKey.view.state, "off");
  assert.equal(ytKey.view.enabled, false);
  assert.equal(ytKey.view.audioFollows, false);
  assert.equal(ytKey.view.text, "");
  const loadedOff = fakeIframe();
  ytKey.attach(loadedOff);
  ytKey.set(4, 0);
  assert.deepEqual(loadedOff.sent(), [], "switched off, the player is left alone");

  ytKey.setEnabled(true);
  assert.equal(win.storage.get(YOUTUBE_KEY_SETTING), "on");
  assert.deepEqual(win.switches, [false, true]);
  assert.deepEqual(loadedOff.sent(), [setKey(4)]);
  assert.equal(reloads.count, 1, "loaded while off, so without the controller: a new player");
  ytKey.attach(null);
  const iframe = fakeIframe();
  ytKey.attach(iframe);
  answer(iframe, { state: "dormant" });
  assert.deepEqual(iframe.sent(), [ping, setKey(4)]);
  answer(iframe, { state: "shifting", engine: "track-pump", latencyMs: 64, semitones: 4 });
  assert.equal(ytKey.view.state, "shifting");

  ytKey.setEnabled(false);
  assert.equal(win.storage.get(YOUTUBE_KEY_SETTING), "off");
  assert.deepEqual(win.switches, [false, true, false]);
  assert.deepEqual(iframe.sent().at(-1), setKey(0), "an engaged player goes back to the original key at once");
  assert.equal(reloads.count, 2, "and is replaced, since its sound stays in Web Audio");
  answer(iframe, { state: "ready", engine: "track-pump" });
  assert.equal(ytKey.view.state, "off");
  assert.equal(iframe.sent().length, 3);
  assert.equal(reloads.count, 2, "asked for once per player");

  // Any other stored value is the default, on; storage that throws is too.
  assert.equal(setup({ stored: "on" }).ytKey.view.enabled, true);
  assert.equal(setup({ stored: "yes" }).ytKey.view.enabled, true);
  const blocked = fakePage();
  blocked.localStorage.getItem = () => {
    throw new Error("SecurityError");
  };
  blocked.localStorage.setItem = blocked.localStorage.getItem;
  const fallback = createYouTubeKeyChange({ win: blocked });
  assert.equal(fallback.view.enabled, true);
  fallback.setEnabled(false);
  assert.equal(fallback.view.state, "off");
});

test("the app's switch hears the setting before the first player and on each switch, and only there", () => {
  const desktop = setup();
  assert.deepEqual(desktop.win.switches, [true]);
  desktop.ytKey.setEnabled(true);
  assert.deepEqual(desktop.win.switches, [true], "no change, nothing to say");
  desktop.ytKey.setEnabled(false);
  desktop.ytKey.setEnabled(true);
  assert.deepEqual(desktop.win.switches, [true, false, true]);

  const android = setup({ desktop: false, android: '{"available":true}', stored: "off" });
  assert.deepEqual(android.win.switches, ["off"]);
  android.ytKey.setEnabled(true);
  assert.deepEqual(android.win.switches, ["off", "on"]);

  // Where key change cannot work, the app's switch is left alone.
  const old = setup({ desktop: false, android: '{"available":false,"reason":"old-webview"}', stored: "off" });
  old.ytKey.setEnabled(true);
  assert.deepEqual(old.win.switches, []);
  assert.equal(old.reloads.count, 0);

  // A switch that throws leaves the page working; the player's answers, or their absence, show the rest.
  const win = fakePage();
  win.openstand.setYouTubeKeyChange = () => {
    throw new Error("the main process has gone");
  };
  const ytKey = createYouTubeKeyChange({ win });
  ytKey.setEnabled(false);
  assert.equal(ytKey.view.state, "off");
  assert.equal(win.storage.get(YOUTUBE_KEY_SETTING), "off");
});

test("switched off: a player whose sound went through Web Audio is replaced, once; a dormant one is kept", () => {
  const dormant = setup();
  const untouched = fakeIframe();
  dormant.ytKey.attach(untouched);
  dormant.answer(untouched, { state: "dormant" });
  dormant.ytKey.setEnabled(false);
  assert.deepEqual(untouched.sent(), [ping, setKey(0)]);
  assert.equal(dormant.reloads.count, 0, "nothing in it was touched");

  const { ytKey, answer, reloads } = setup();
  const engaged = fakeIframe();
  ytKey.attach(engaged);
  answer(engaged, { state: "dormant" });
  ytKey.set(3);
  answer(engaged, { state: "shifting", engine: "track-pump", latencyMs: 64, semitones: 3 });
  ytKey.set(0);
  answer(engaged, { state: "ready", engine: "track-pump" });
  assert.equal(reloads.count, 0, "back at the original key while on: kept");
  ytKey.setEnabled(false);
  assert.equal(reloads.count, 1, "at the original key, but through Web Audio");
  answer(engaged, { state: "ready", engine: "track-pump" });
  assert.equal(reloads.count, 1);
  // The new player loads while off, without the controller: nothing is sent to it or asked of it.
  ytKey.attach(null);
  const next = fakeIframe();
  ytKey.attach(next);
  assert.deepEqual(next.sent(), []);
  assert.equal(ytKey.view.state, "off");
  assert.equal(reloads.count, 1);
});

test("switched off as a shift reaches the player: replaced as soon as the frame reports Web Audio", () => {
  const { ytKey, answer, reloads } = setup();
  const iframe = fakeIframe();
  ytKey.attach(iframe);
  answer(iframe, { state: "dormant" });
  ytKey.set(2);
  ytKey.setEnabled(false);
  assert.equal(reloads.count, 0, "dormant as far as the page knows");
  // The shift crossed the switch: the frame engaged, then took the original key.
  answer(iframe, { state: "shifting", engine: "track-pump", latencyMs: 64, semitones: 2 });
  assert.equal(reloads.count, 1);
  answer(iframe, { state: "ready", engine: "track-pump" });
  assert.equal(reloads.count, 1);
  assert.equal(ytKey.view.state, "off");
});

test("switched on: a new player unless this one has answered, since it may lack the controller", () => {
  const loadedOff = setup({ stored: "off" });
  loadedOff.ytKey.attach(fakeIframe());
  loadedOff.ytKey.setEnabled(true);
  assert.equal(loadedOff.reloads.count, 1, "loaded while off");
  // With no player attached, one may still be loading: reloadPlayer waits for it (or has nothing to do).
  const none = setup({ stored: "off" });
  none.ytKey.setEnabled(true);
  assert.equal(none.reloads.count, 1);
  // A player that answered keeps its controller through off and on again.
  const { ytKey, answer, reloads } = setup();
  const iframe = fakeIframe();
  ytKey.attach(iframe);
  answer(iframe, { state: "dormant" });
  ytKey.setEnabled(false);
  ytKey.setEnabled(true);
  assert.equal(reloads.count, 0);
  // In a browser the player is never touched, so there is nothing to replace.
  const browser = setup({ desktop: false, stored: "off" });
  browser.ytKey.attach(fakeIframe());
  browser.ytKey.setEnabled(true);
  assert.equal(browser.reloads.count, 0);
});

test("a player that answered in time is not taken for silent later on", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { ytKey, answer } = setup();
  const iframe = fakeIframe();
  ytKey.attach(iframe);
  t.mock.timers.tick(500);
  answer(iframe, { state: "dormant" });
  ytKey.set(3, 0);
  answer(iframe, { state: "shifting", engine: "track-pump", latencyMs: 64, semitones: 3 });
  t.mock.timers.tick(3500);
  assert.equal(ytKey.view.state, "shifting");
  assert.equal(ytKey.view.audioFollows, true);
});

test("ignores messages that are not the player's status", () => {
  const { ytKey, answer, win } = setup();
  const iframe = fakeIframe();
  ytKey.attach(iframe);
  answer(iframe, { state: "dormant" }, { origin: "https://www.youtube.com" });
  answer(iframe, { state: "dormant" }, { source: {} });
  for (const data of [
    '{"event":"onReady"}',
    null,
    { openstandPitch: 1, type: "status", state: "flying", semitones: 0, cents: 0 },
    { openstandPitch: 1, type: "status", state: "dormant", semitones: "0", cents: 0 },
    { openstandPitch: 2, type: "status", state: "dormant", semitones: 0, cents: 0 },
  ]) {
    for (const listener of win.listeners) listener({ origin: EMBED, source: iframe.contentWindow, data });
  }
  assert.equal(ytKey.view.state, "waiting");
  ytKey.destroy();
  assert.equal(win.listeners.size, 0);
});

test("set() keeps whole semitones within ±12 and cents within ±50", () => {
  const { ytKey } = setup();
  const iframe = fakeIframe();
  ytKey.attach(iframe);
  ytKey.set(15, 80);
  ytKey.set(-2.4, -7.6);
  ytKey.set("x", -0.2);
  assert.deepEqual(iframe.sent().slice(1), [setKey(12, 50), setKey(-2, -8), setKey(0, 0)]);
  ytKey.destroy();
});

// src/youtube.js with a stand-in for YouTube's IFrame API. Each player gets ready on the next tick and
// records what is asked of it; time is where its video is.
function fakeYouTube(t) {
  const saved = { window: globalThis.window, document: globalThis.document };
  t.after(() => Object.assign(globalThis, saved));
  const mount = { replaceChildren() {}, append() {} };
  globalThis.document = { getElementById: () => mount, createElement: () => ({}) };
  const players = [];
  globalThis.window = {
    YT: {
      Player: function Player(_id, options) {
        const player = {
          videoId: options.videoId,
          iframe: { tagName: "IFRAME", index: players.length },
          time: 0,
          seeks: [],
          plays: 0,
          destroyed: false,
          getIframe: () => player.iframe,
          getCurrentTime: () => player.time,
          getPlaybackRate: () => 1,
          getPlayerState: () => -1,
          seekTo: (seconds) => player.seeks.push(seconds),
          playVideo: () => player.plays++,
          setPlaybackRate() {},
          setVolume() {},
          unMute() {},
          destroy: () => (player.destroyed = true),
        };
        players.push(player);
        setTimeout(() => options.events.onReady(), 0);
        return player;
      },
    },
  };
  const yt = new YouTubeAudioController("yt-mount", () => {});
  const frames = [];
  yt.onFrame = (frame) => frames.push(frame);
  // Speed changes are checked on a timer, of no interest here.
  t.after(() => clearTimeout(yt.rateTimer));
  return { yt, players, frames };
}

test("src/youtube.js hands the player's iframe to onFrame when it is ready, and null when it goes", async (t) => {
  const { yt, players, frames } = fakeYouTube(t);
  await yt.loadVideo("M7lc1UVf-VE", false);
  assert.deepEqual(frames, [players[0].iframe]);
  yt.discardPlayer();
  assert.deepEqual(frames, [players[0].iframe, null]);
});

test("src/youtube.js reloadPlayer: a new player at the same video and position, playing only if it was", async (t) => {
  const { yt, players, frames } = fakeYouTube(t);
  await yt.reloadPlayer();
  assert.equal(players.length, 0, "no player, nothing to do");

  await yt.loadVideo("M7lc1UVf-VE", false);
  players[0].time = 42.5;
  await yt.reloadPlayer();
  assert.equal(players.length, 2);
  assert.ok(players[0].destroyed, "the old player's document goes");
  assert.equal(players[1].videoId, "M7lc1UVf-VE");
  assert.deepEqual(frames, [players[0].iframe, null, players[1].iframe]);
  assert.equal(players[1].plays, 0, "it was not playing");
  assert.equal(yt.currentTime(), 42.5);
  await yt.play();
  assert.deepEqual(players[1].seeks, [42.5], "Play starts where the old player was");
  assert.equal(players[1].plays, 1);

  players[1].time = 61;
  await yt.reloadPlayer();
  assert.equal(players.length, 3);
  assert.deepEqual(players[2].seeks, [61], "a playing video plays on from where it was");
  assert.equal(players[2].plays, 1);
});

test("src/youtube.js reloadPlayer: a player still loading is waited for, then replaced", async (t) => {
  const { yt, players, frames } = fakeYouTube(t);
  const loading = yt.loadVideo("M7lc1UVf-VE", false);
  const reloading = yt.reloadPlayer();
  await Promise.all([loading, reloading]);
  assert.equal(players.length, 2);
  assert.ok(players[0].destroyed);
  assert.deepEqual(frames, [players[0].iframe, null, players[1].iframe]);
});
