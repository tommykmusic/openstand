// The desktop app's injection of the key-change script (desktop/youtube-pitch.mjs): the page's switch that
// allows it, which frames get it, and that it is the built bundle, run as soon as each player document
// exists, with failures kept out of the app.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SWITCH_CHANNEL, installYouTubePitch, shouldInjectYouTubePitch } from "../desktop/youtube-pitch.mjs";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const APP_PAGE = "openstand://practice/index.html";
const EMBED = "https://www.youtube-nocookie.com/embed/M7lc1UVf-VE?playsinline=1&enablejsapi=1&widgetid=1";
const BUNDLE = await readFile(join(root, "public", "yt-pitch", "inject.electron.js"), "utf8");

test("shouldInjectYouTubePitch accepts only a youtube-nocookie embed whose parent is the app page", () => {
  const cases = [
    [EMBED, APP_PAGE, false, true],
    ["https://www.youtube-nocookie.com/embed/recordA-001", "openstand://practice/", false, true],
    [EMBED, APP_PAGE, true, false],
    ["https://www.youtube.com/embed/M7lc1UVf-VE", APP_PAGE, false, false],
    ["https://www.youtube-nocookie.com/watch?v=M7lc1UVf-VE", APP_PAGE, false, false],
    ["https://www.youtube-nocookie.com/embedded/M7lc1UVf-VE", APP_PAGE, false, false],
    ["http://www.youtube-nocookie.com/embed/M7lc1UVf-VE", APP_PAGE, false, false],
    ["https://www.youtube-nocookie.com.example.net/embed/M7lc1UVf-VE", APP_PAGE, false, false],
    ["https://example.net/embed/x?https://www.youtube-nocookie.com/embed/", APP_PAGE, false, false],
    [EMBED, "https://appassets.androidplatform.net/index.html", false, false],
    [EMBED, "https://www.youtube-nocookie.com/embed/other", false, false],
    [EMBED, "openstand://elsewhere/index.html", false, false],
    [EMBED, "https://practice/index.html", false, false],
    ["", APP_PAGE, false, false],
    [EMBED, "not a url", false, false],
    [undefined, undefined, false, false],
  ];
  for (const [frameUrl, parentUrl, isMainFrame, expected] of cases) {
    assert.equal(shouldInjectYouTubePitch(frameUrl, parentUrl, isMainFrame), expected, `${frameUrl} in ${parentUrl}`);
  }
});

// Electron's ipcMain, as far as the module uses it; say() is a message from a frame's preload.
function fakeIpcMain() {
  const listeners = new Map();
  return {
    listeners,
    on(channel, listener) {
      if (!listeners.has(channel)) listeners.set(channel, new Set());
      listeners.get(channel).add(listener);
    },
    removeListener(channel, listener) {
      listeners.get(channel)?.delete(listener);
    },
    say(senderFrame, ...args) {
      for (const listener of listeners.get(SWITCH_CHANNEL) ?? []) listener({ senderFrame }, ...args);
    },
  };
}

// A webContents with a top frame at the app page and the given child frames. navigate() is the moment a
// new document is committed in a frame; finishLoad() comes once it has loaded, images and all.
function fakeWebContents(children) {
  const listeners = {};
  const emit = (event, ...args) => Promise.all((listeners[event] ?? []).map((listener) => listener({}, ...args)));
  const ids = (frame) => [frame?.processId ?? 1, frame?.routingId ?? 1];
  return {
    mainFrame: { url: APP_PAGE, frames: children },
    on(event, listener) {
      (listeners[event] ??= []).push(listener);
    },
    once(event, listener) {
      this.on(event, listener);
    },
    navigate: (isMainFrame, frame) =>
      emit("did-frame-navigate", frame?.url ?? APP_PAGE, 200, "OK", isMainFrame, ...ids(frame)),
    finishLoad: (isMainFrame, frame) => emit("did-frame-finish-load", isMainFrame, ...ids(frame)),
    destroy: () => emit("destroyed"),
  };
}

function fakeFrame(url, ids, { fails = false } = {}) {
  return {
    url,
    processId: ids[0],
    routingId: ids[1],
    detached: false,
    destroyed: false,
    scripts: [],
    isDestroyed() {
      return this.destroyed;
    },
    executeJavaScript(code) {
      this.scripts.push(code);
      return fails ? Promise.reject(new Error("Script failed to execute")) : Promise.resolve(true);
    },
  };
}

// A window with the module installed and the player frame in it; switchOn is the app page's switch.
function install({ dist = join(root, "public"), frames = [fakeFrame(EMBED, [4, 7])] } = {}) {
  const ipcMain = fakeIpcMain();
  const webContents = fakeWebContents(frames);
  installYouTubePitch(webContents, dist, ipcMain);
  const switchOn = (on = true) => ipcMain.say(webContents.mainFrame, on);
  return { ipcMain, webContents, player: frames[0], switchOn };
}

test("nothing goes into YouTube's player until the app page says the setting is on", async () => {
  const { webContents, player, switchOn } = install();
  await webContents.navigate(false, player);
  await webContents.finishLoad(false, player);
  assert.deepEqual(player.scripts, [], "not said yet: off");
  switchOn(true);
  await webContents.navigate(false, player);
  assert.deepEqual(player.scripts, [BUNDLE]);
  switchOn(false);
  await webContents.navigate(false, player);
  await webContents.finishLoad(false, player);
  assert.equal(player.scripts.length, 1, "switched off: the next player documents get nothing");
});

test("only the app page's own top frame works the switch, and only with true", async () => {
  const { ipcMain, webContents, player } = install();
  const other = { url: APP_PAGE, frames: [] }; // another window's top frame
  for (const sender of [player, other, null]) ipcMain.say(sender, true);
  await webContents.navigate(false, player);
  assert.deepEqual(player.scripts, []);
  ipcMain.say(webContents.mainFrame, "true");
  ipcMain.say(webContents.mainFrame, 1);
  await webContents.navigate(false, player);
  assert.deepEqual(player.scripts, []);
  webContents.mainFrame.url = "https://example.net/";
  ipcMain.say(webContents.mainFrame, true);
  webContents.mainFrame.url = APP_PAGE;
  await webContents.navigate(false, player);
  assert.deepEqual(player.scripts, [], "a top frame that is not the app page is not heard");
});

test("runs the built bundle as soon as the player's document exists, slow images or not", async () => {
  const { webContents, player, switchOn } = install();
  switchOn();
  await webContents.navigate(true, null);
  await webContents.finishLoad(true, null);
  assert.equal(player.scripts.length, 0, "not on the app page's own documents");
  // The player's poster image may hold its load back for seconds: the bundle does not wait for it.
  await webContents.navigate(false, player);
  assert.deepEqual(player.scripts, [BUNDLE]);
  // Once loaded it is run again, in case the first time came too early; a running controller only
  // announces itself again.
  await webContents.finishLoad(false, player);
  assert.deepEqual(player.scripts, [BUNDLE, BUNDLE]);
  await webContents.navigate(false, player);
  assert.equal(player.scripts.length, 3, "a new document in the frame gets it again");
});

test("a switch to off while the bundle is read keeps it out", async () => {
  const { webContents, player, switchOn } = install();
  switchOn();
  const injecting = webContents.navigate(false, player); // the first read of the bundle takes a while
  switchOn(false);
  await injecting;
  assert.deepEqual(player.scripts, []);
});

test("leaves other frames alone: other sites, deeper frames, and frames that have gone", async () => {
  const youtube = fakeFrame("https://www.youtube.com/embed/M7lc1UVf-VE", [4, 8]);
  const gone = fakeFrame(EMBED, [4, 9]);
  gone.destroyed = true;
  const nested = fakeFrame(EMBED, [4, 11]);
  const holder = { ...fakeFrame("https://www.youtube-nocookie.com/embed/x", [4, 10]), frames: [nested] };
  const { webContents, switchOn } = install({ frames: [youtube, gone, holder] });
  switchOn();
  for (const frame of [youtube, gone, nested]) {
    await webContents.navigate(false, frame);
    await webContents.finishLoad(false, frame);
  }
  assert.deepEqual([youtube.scripts, gone.scripts, nested.scripts], [[], [], []]);
  await webContents.navigate(false, { url: EMBED, processId: 99, routingId: 99 });
});

test("a missing bundle or a failing script does not throw into the app", async () => {
  const missing = install({ dist: join(root, "tests", "no-such-dist") });
  missing.switchOn();
  await missing.webContents.navigate(false, missing.player);
  assert.equal(missing.player.scripts.length, 0);

  const failing = install({ frames: [fakeFrame(EMBED, [5, 7], { fails: true })] });
  failing.switchOn();
  await failing.webContents.navigate(false, failing.player);
  await failing.webContents.finishLoad(false, failing.player);
  assert.equal(failing.player.scripts.length, 2);
});

test("the switch's listener goes with the window, and the preload sends on the same channel", async () => {
  const { ipcMain, webContents } = install();
  assert.equal(ipcMain.listeners.get(SWITCH_CHANNEL).size, 1);
  await webContents.destroy();
  assert.equal(ipcMain.listeners.get(SWITCH_CHANNEL).size, 0);
  const preload = await readFile(join(root, "desktop", "preload.cjs"), "utf8");
  assert.match(preload, new RegExp(`ipcRenderer\\.send\\("${SWITCH_CHANNEL}", on === true\\)`));
});
