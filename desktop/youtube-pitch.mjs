// Key change for YouTube in the desktop app. While OpenStand's page has the openstand-yt-key setting on, each
// new document of YouTube's player inside the page gets yt-pitch/inject.electron.js (built from
// src/youtube-pitch/frame/), which stays dormant until the page asks for a key other than the original.
// While the setting is off, nothing is put into YouTube's frames. The page says which (preload.cjs
// setYouTubeKeyChange, called by src/youtube-pitch.js before its first player and on every switch); until
// it has said "on", the answer is off. Nothing else changes for YouTube's frames: no preload, no CSP change,
// no extra permission.
//
// It imports nothing from Electron (main.mjs passes ipcMain in), so the tests can load it in plain Node.
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const EMBED_ORIGIN = "https://www.youtube-nocookie.com";
// The IPC channel of preload.cjs setYouTubeKeyChange(on).
export const SWITCH_CHANNEL = "youtube-key-change";

// OpenStand's own page. URL reports "null" as the origin of a openstand: address, so it is matched by its parts.
function isAppPage(url) {
  try {
    const { protocol, host } = new URL(url);
    return protocol === "openstand:" && host === "practice";
  } catch {
    return false;
  }
}

// Whether a frame is the YouTube player embedded by OpenStand's own page: an embed document on
// youtube-nocookie whose parent is the app page, at the top of the window. parentUrl is the URL of that
// parent frame.
export function shouldInjectYouTubePitch(frameUrl, parentUrl, isMainFrame) {
  if (isMainFrame) return false;
  let frame;
  try {
    frame = new URL(frameUrl);
  } catch {
    return false;
  }
  return frame.origin === EMBED_ORIGIN && frame.pathname.startsWith("/embed/") && isAppPage(parentUrl);
}

// dist: the folder the app page is served from. ipcMain: Electron's, for the page's switch.
export function installYouTubePitch(webContents, dist, ipcMain) {
  const bundlePath = join(dist, "yt-pitch", "inject.electron.js");
  let bundle = null;
  let allowed = false;

  function onSwitch(event, on) {
    const sender = event.senderFrame;
    if (sender && sender === webContents.mainFrame && isAppPage(sender.url)) allowed = on === true;
  }
  ipcMain.on(SWITCH_CHANNEL, onSwitch);
  webContents.once("destroyed", () => ipcMain.removeListener(SWITCH_CHANNEL, onSwitch));

  async function inject(isMainFrame, processId, routingId) {
    if (isMainFrame || !allowed) return;
    try {
      const top = webContents.mainFrame;
      // Looking among the top frame's children also makes sure that the app page is the parent.
      const frame = top.frames.find((child) => child.processId === processId && child.routingId === routingId);
      if (!frame || !shouldInjectYouTubePitch(frame.url, top.url, false)) return;
      bundle ??= await readFile(bundlePath, "utf8");
      // The frame may have gone or navigated, or the setting changed, while the file was read.
      const current = !frame.isDestroyed() && !frame.detached && shouldInjectYouTubePitch(frame.url, top.url, false);
      if (allowed && current) await frame.executeJavaScript(bundle);
    } catch {
      // Nothing to do here: with no controller in the frame, the page tells the user that the player is
      // not answering, and the next player that loads is tried again.
    }
  }

  // As soon as the player's document exists, before YouTube's own scripts run (as Android's document-start
  // script does), so the controller answers by the time the player is ready. The frame's load comes much
  // later when its images are slow, and is only the fallback: a second injection just announces the
  // controller again.
  webContents.on("did-frame-navigate", (_event, _url, _code, _text, isMainFrame, processId, routingId) =>
    inject(isMainFrame, processId, routingId),
  );
  webContents.on("did-frame-finish-load", (_event, isMainFrame, processId, routingId) =>
    inject(isMainFrame, processId, routingId),
  );
}
