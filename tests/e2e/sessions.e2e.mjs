// End-to-end check of sessions in the built app: practicing without sheet music (a YouTube video or an audio file on its own), audio files opened everywhere (Open, drag and
// drop, the chooser, the library, the desktop app's command line), the recordings kept on this device
// (60 MB a file, 200 MB in all, least recently used dropped first), Library > Recordings, the last
// session restored on start, "Add sheet music", and the deck's limits at six sizes on every source.
// Also: a file that cannot be played leaves the score open, two files of the
// same size and length are kept apart, a link pasted again keeps its video's title, a video YouTube
// refuses is not kept, the focus after "Add sheet music" and "Find on YouTube", and a score opened from
// a session without sheet music is drawn (the paper was hidden while it was).
// The tools in a session: Loop in both kinds of session, kept under the session's own key (a file's size, length and
// fingerprint, or the video) and back after a restart; Clear, the zoom, the speed trainer and Tone; no Sync score without sheet music; "Add sheet music" taking the session's loop and tone to
// the score, and "Open without sheet music instead" giving the file the session's own back; and the
// sessions' deck with a loop at six sizes.
// After `npm run build`:
//   node tests/e2e/sessions.e2e.mjs desktop [outDir]    1440×900 window, mouse
//   node tests/e2e/sessions.e2e.mjs mobile [outDir]     390×844 viewport, touch
// APP_DIR may point at another app folder holding dist/ and desktop/. Electron's window is hidden and
// muted (tests/e2e/hidden-app.mjs); its profile, the WAV files written at run time, the screenshots and
// report.json go to outDir. A server on 127.0.0.1 serves one WAV for the chooser's link. Network:
// YouTube only (embeds and searches); checks that need it are skipped without it. Exits 1 when a check
// fails.
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { colorScheme, hiddenAppDir } from "./hidden-launch.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const project = resolve(process.env.APP_DIR || root);
const require = createRequire(join(root, "package.json"));
const { _electron } = require("playwright-core");
const electronPath = require("electron");
// The app's own file fingerprint: a recording's key is "rec:<bytes>:<ms>:<fp>" (sessions.js recordingFileKey).
const { fileFingerprint } = await import(pathToFileURL(join(root, "src", "practice", "fingerprint.js")).href);
// …and the keys and formats a file's loop and tone are kept by, per score or under NO_SCORE (step 6).
const { NO_SCORE, loopKey, recordingFileKey, serializeLoop, serializeTone, toneKey } = await import(
  pathToFileURL(join(root, "src", "practice", "sessions.js")).href
);

const mode = process.argv[2] || "desktop";
const phone = mode === "mobile";
const out = resolve(process.argv[3] || join(tmpdir(), "openstand-sessions-" + mode));
mkdirSync(out, { recursive: true });
const report = { mode, checks: [], skipped: [], errors: [], notes: [] };
const check = (name, pass, detail = "") => {
  report.checks.push({ name, pass: Boolean(pass), detail });
  console.log((pass ? "PASS " : "FAIL ") + name + (detail !== "" ? "  — " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : ""));
};
const skip = (name, why) => {
  report.skipped.push({ name, why });
  console.log("SKIP " + name + "  — " + why);
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const MB = 1024 * 1024;

// ── Test audio, a score of the user's, and the local server ─────────────────────────────────────
// A tone, loud for the first half and quiet for the second (the waveform shows it).
function wav(seconds, { rate = 22050, hz = 220 } = {}) {
  const samples = Math.round(seconds * rate);
  const data = Buffer.alloc(44 + samples * 2);
  data.write("RIFF", 0);
  data.writeUInt32LE(36 + samples * 2, 4);
  data.write("WAVE", 8);
  data.write("fmt ", 12);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    const level = i < samples / 2 ? 9000 : 2500;
    data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * level), 44 + i * 2);
  }
  return data;
}
const SESSION_NAME = "Aegean Morning - rehearsal.wav"; // the demo's title: "Add sheet music" finds it
const SESSION_SECONDS = 12;
const files = {
  session: join(out, SESSION_NAME),
  first: join(out, "first-take.wav"),
  attach: join(out, "attach-take.wav"),
  argument: join(out, "opened-with.wav"),
  score: join(out, "sessions-test-song.musicxml"),
  broken: join(out, "broken take.mp3"),
};
writeFileSync(files.session, wav(SESSION_SECONDS));
writeFileSync(files.first, wav(3, { hz: 330 }));
writeFileSync(files.attach, wav(4, { hz: 262 }));
writeFileSync(files.argument, wav(3, { hz: 196 }));
// 64 KB of noise named like an MP3: no browser can decode it.
writeFileSync(files.broken, Buffer.from(Array.from({ length: 65536 }, (_, i) => (Math.imul(i + 7, 2654435761) >>> 13) & 255)));
const linkWav = wav(5, { hz: 294 });
// A score of the user's own: four bars for one violin.
const bars = ["C", "D", "E", "F"]
  .map(
    (step, i) =>
      `<measure number="${i + 1}">${i === 0 ? "<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>" : ""}<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure>`,
  )
  .join("");
writeFileSync(
  files.score,
  `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="3.1"><work><work-title>Sessions Test Song</work-title></work><movement-title>Sessions Test Song</movement-title><part-list><score-part id="P1"><part-name>Violin</part-name></score-part></part-list><part id="P1">${bars}</part></score-partwise>`,
);
const USER_TITLE = "Sessions Test Song";

const server = createServer((req, res) => {
  if (req.url.split("?")[0] === "/link-take.wav") {
    res.writeHead(200, { "Content-Type": "audio/wav", "Content-Length": linkWav.length });
    res.end(linkWav);
    return;
  }
  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("missing");
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const local = `http://127.0.0.1:${server.address().port}`;

// ── The app, hidden and muted ───────────────────────────────────────────────────────────────────
const appFolder = hiddenAppDir(join(out, "app"), project);
const launch = (extra = []) =>
  _electron.launch({
    colorScheme,
    executablePath: electronPath,
    args: [appFolder, "--user-data-dir=" + mkdtempSync(join(out, "profile-")), "--autoplay-policy=no-user-gesture-required", ...extra],
    cwd: project,
    timeout: 60000,
  });
const apps = [];
const pageErrors = [];
let finished = false;
async function closeApp(app) {
  const child = app.process();
  await Promise.race([app.close().catch(() => {}), sleep(10000)]);
  if (child.exitCode === null) child.kill();
}
async function finish(code) {
  if (finished) return;
  finished = true;
  writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));
  const failed = report.checks.filter((c) => !c.pass);
  console.log(`\n${report.checks.length - failed.length}/${report.checks.length} checks passed; ${report.skipped.length} skipped; ${pageErrors.length} page errors`);
  for (const e of pageErrors.slice(0, 10)) console.log("  " + e);
  for (const app of apps) await closeApp(app);
  server.closeAllConnections?.();
  server.close();
  process.exit(code ?? (failed.length ? 1 : 0));
}
// Whatever happens, the run ends, and Electron with it.
setTimeout(() => {
  report.errors.push("hard timeout (12 min)");
  check("The run finished in time", false);
  void finish(1);
}, 12 * 60 * 1000).unref();
process.on("unhandledRejection", (error) => {
  report.errors.push("unhandled: " + (error?.stack || error));
  check("The run itself raised no error", false, String(error?.message || error));
  void finish(1);
});

const app = await launch();
apps.push(app);
const page = await app.firstWindow();
page.on("console", (m) => {
  if (m.type() === "error" && !/Permissions policy violation/.test(m.text())) report.errors.push("[console] " + m.text());
});
page.on("pageerror", (e) => pageErrors.push(e.message));
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setAudioMuted(true));
const hidden = await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  const [x, y] = win.getPosition();
  return { x, y, focused: win.isFocused(), muted: win.webContents.isAudioMuted() };
});
check("The test window is off-screen, unfocused and muted", hidden.x < -10000 && !hidden.focused && hidden.muted, hidden);
const BASE = phone ? [390, 844] : [1440, 900];
async function setSize(w, h) {
  await app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setContentSize(s[0] + 40, s[1] + 40), [w, h]);
  await page.setViewportSize({ width: w, height: h });
  await page.waitForTimeout(500);
}
if (phone) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
}
await setSize(...BASE);
await page.waitForSelector(".engraving-measure", { timeout: 40000 });
await page.waitForTimeout(800);

// The toasts as they show, file pickers recorded instead of opened, the Recording dock's states, and
// a WAV made in the page (for drag and drop and the library's picker). Again after each reload.
async function instrument() {
  await page.evaluate(() => {
    window.__toasts = [];
    const toast = document.querySelector("#toast");
    new MutationObserver(() => {
      const s = toast.textContent.trim();
      if (s && window.__toasts.at(-1) !== s) window.__toasts.push(s);
    }).observe(toast, { childList: true, characterData: true, subtree: true });
    const click = HTMLInputElement.prototype.click;
    window.__fileClicks = [];
    HTMLInputElement.prototype.click = function () {
      if (this.type !== "file") return click.call(this);
      window.__fileClicks.push({ id: this.id, accept: this.accept });
      window.__lastFileInput = this;
    };
    const dock = document.querySelector("#recording-dock");
    window.__dockStates = [];
    new MutationObserver(() => window.__dockStates.push(dock.dataset.state)).observe(dock, { attributes: true, attributeFilter: ["data-state"] });
    // padding: bytes of a chunk WAV readers skip, after the sound (a large file that decodes fast).
    window.__wav = (name, seconds, padding = 0, hz = 247) => {
      const rate = 22050;
      const frames = Math.round(seconds * rate);
      const extra = padding ? 8 + padding : 0;
      const view = new DataView(new ArrayBuffer(44 + frames * 2 + extra));
      const ascii = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
      ascii(0, "RIFF");
      view.setUint32(4, 36 + frames * 2 + extra, true);
      ascii(8, "WAVEfmt ");
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, rate, true);
      view.setUint32(28, rate * 2, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      ascii(36, "data");
      view.setUint32(40, frames * 2, true);
      for (let i = 0; i < frames; i++) view.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 7000), true);
      if (padding) {
        ascii(44 + frames * 2, "junk");
        view.setUint32(48 + frames * 2, padding, true);
      }
      return new File([view.buffer], name, { type: "audio/wav" });
    };
    // A file chosen in the picker the app opened last (window.__lastFileInput).
    window.__choose = (file) => {
      const input = window.__lastFileInput;
      const list = new DataTransfer();
      list.items.add(file);
      input.files = list.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    };
  });
}
await instrument();

const txt = (sel) => page.evaluate((s) => document.querySelector(s)?.textContent?.trim() ?? null, sel);
const shot = (name) => page.screenshot({ path: join(out, name + ".png") });
const waitFor = (fn, arg, timeout = 10000) => page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false);
const toasts = () => page.evaluate(() => window.__toasts.slice());
const clearToasts = () => page.evaluate(() => (window.__toasts.length = 0));
const storage = (key) => page.evaluate((k) => localStorage.getItem(k), key);
const json = async (key) => {
  try {
    return JSON.parse(await storage(key));
  } catch {
    return null;
  }
};
const dialogOpen = () => page.evaluate(() => document.querySelector("#dialog").open);
const blur = () => page.evaluate(() => document.activeElement?.blur?.());
// What the room shows: score or session, its title, the Recording dock, the source, what is hidden.
const state = () =>
  page.evaluate(() => {
    const shown = (s) => {
      const e = document.querySelector(s);
      return Boolean(e && e.getClientRects().length && getComputedStyle(e).visibility !== "hidden");
    };
    const box = (s) => {
      const e = document.querySelector(s);
      if (!e || !e.getClientRects().length) return null;
      const b = e.getBoundingClientRect();
      return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) };
    };
    const dock = document.querySelector("#recording-dock");
    return {
      scoreless: document.body.classList.contains("scoreless"),
      session: document.body.dataset.session || null,
      song: document.querySelector("#song").textContent.trim(),
      detail: document.querySelector("#ensemble").textContent.trim(),
      dock: dock.dataset.state,
      kept: dock.dataset.kept ?? null,
      recTitle: document.querySelector("#rec-title").textContent,
      recStatus: document.querySelector("#rec-status").textContent,
      recPick: document.querySelector("#rec-pick")?.textContent.trim() ?? null,
      source: ["synth", "youtube", "recording"].find((s) => document.querySelector("#source-" + s).getAttribute("aria-pressed") === "true") || null,
      add: { shown: shown("#add-score"), disabled: document.querySelector("#add-score").disabled, text: document.querySelector("#add-score").textContent.trim() },
      paper: shown("#paper-scroll"),
      wave: box("#session-wave canvas"),
      video: box("#youtube-dock .yt-video-box"),
      videoId: document.querySelector("#yt-candidates")?.value || null,
      // Score-only controls that show (none may, without sheet music).
      scoreOnly: ["#metro-toggle", "#countin-toggle", "#instrument-dock", "#print-btn", ".source-group", "#tab-toggle", "#inst-view", "#mixer"].filter(shown),
      status: document.querySelector("#status").textContent.trim(),
      library: !document.querySelector("#library").hidden,
      dialog: document.querySelector("#dialog").open,
    };
  });
const recordingReady = (name, timeout = 20000) =>
  waitFor((n) => document.querySelector("#recording-dock").dataset.state === "ready" && document.querySelector("#rec-title").textContent === n, name, timeout);
const sessionShown = (kind, timeout = 15000) =>
  waitFor((k) => document.body.classList.contains("scoreless") && document.body.dataset.session === k, kind, timeout);
const scoreShown = (title, timeout = 30000) =>
  waitFor((t) => !document.body.classList.contains("scoreless") && document.querySelector("#song").textContent.includes(t) && document.querySelector(".engraving-measure"), title, timeout);
// The score is drawn on the paper, not only named: its engraving, and one button per measure (a score
// opened from a session without sheet music is drawn while the paper is hidden, then once it shows).
async function scoreDrawn(measures) {
  await waitFor((n) => document.querySelector("#paper svg path") && document.querySelectorAll(".engraving-measure").length === n, measures, 10000);
  return page.evaluate(() => ({ paths: document.querySelectorAll("#paper svg path").length, measures: document.querySelectorAll(".engraving-measure").length }));
}
async function openLibrary() {
  if (await page.evaluate(() => document.querySelector("#library").hidden)) await page.click("#nav-library");
  await waitFor(() => !document.querySelector("#library").hidden, null, 5000);
}
async function libraryCategory(value) {
  await openLibrary();
  await page.selectOption("#library-category", value);
  await page.waitForTimeout(300);
}
async function openLibraryRow(selector, search = null) {
  await libraryCategory("all");
  if (search !== null) {
    await page.fill("#library-search", search);
    await page.waitForTimeout(400);
  }
  await page.waitForSelector(selector, { timeout: 15000 });
  await page.click(selector);
}
async function chooser() {
  if (await dialogOpen()) await page.keyboard.press("Escape");
  await page.click(phone ? "#open" : "#new-song");
  return waitFor(() => document.querySelector("#dialog").open && document.querySelector("#new-song-link"), null, 5000);
}
async function paste(text, field = "#new-song-link") {
  await page.fill(field, text);
  await page.press(field, "Enter");
}
const playerVideoId = () =>
  page.evaluate(() => {
    try {
      return window.YT.get("yt-mount-frame").getVideoData().video_id || null;
    } catch {
      return null;
    }
  });
async function pickerResults(timeout = 25000) {
  await waitFor(() => document.querySelector("#dialog-content .yt-result-row, #dialog-content .yt-results .empty"), null, timeout);
  return page.evaluate(() => ({
    ids: [...document.querySelectorAll("#dialog-content .yt-result-row img")].map((img) => img.src.match(/\/vi\/([^/]+)\//)?.[1]).filter(Boolean),
    message: document.querySelector("#dialog-content .yt-results .empty")?.textContent ?? "",
  }));
}

// The tools on the deck: Loop and its Clear and zoom, Tone, the speed trainer, and Sync score
// (never without sheet music); the engine's fine tune, the speed, the bar readout and the status line.
const toolsNow = () =>
  page.evaluate(() => {
    const shown = (s) => {
      const e = document.querySelector(s);
      return Boolean(e && !e.hidden && e.getClientRects().length && getComputedStyle(e).visibility !== "hidden");
    };
    return {
      loop: document.querySelector("#loop-toggle").getAttribute("aria-pressed"),
      bar: document.querySelector("#bar-label").textContent.trim(),
      clear: shown("#loop-clear"),
      zoom: shown("#wave-zoom"),
      zoomed: document.querySelector("#wave-zoom").getAttribute("aria-pressed"),
      tone: shown("#tone-btn"),
      trainer: shown("#trainer-btn") || shown("#speed-presets-btn"),
      sync: shown("#rec-sync") || shown("#yt-sync"),
      syncBar: !document.querySelector("#sync-bar").hidden,
      cents: document.querySelector("#recording-dock").dataset.cents ?? null,
      tempo: document.querySelector("#tempo-input").value,
      status: document.querySelector("#status").textContent.trim(),
    };
  });
const loopOn = (timeout = 5000) => waitFor(() => document.querySelector("#loop-toggle").getAttribute("aria-pressed") === "true", null, timeout);
// The speed trainer's panel, from its button beside the speed presets (behind the gauge on smaller screens).
async function openTrainer() {
  if (!(await page.isVisible("#trainer-btn"))) {
    await page.click("#speed-presets-btn");
    await page.waitForSelector("#trainer-btn", { state: "visible", timeout: 5000 });
  }
  await page.click("#trainer-btn");
  await page.waitForSelector("#trainer-switch", { state: "visible", timeout: 5000 });
  await page.waitForTimeout(200);
}

// The deck and the stage within the P1 limits: one screen and no sideways overflow; on a desktop
// width one row of controls at most 100px tall, else at most three rows; every control at least
// 24px; on touch screens Play's tap area clear of its neighbours, and at least 44px on a phone held
// upright (a phone on its side has 30–32px controls and a 38px Play target, with a score too: as
// tests/e2e/sources.e2e.mjs, which checks 44px upright); a YouTube player at least 200×200
// inside the screen; a recording session's waveform at least 60px tall. Sideways overflow is the
// deck's elements' own boxes past the edges of .practice-deck or the window's (on tablets and phones
// .deck-controls is display: contents, style.css, so it has no box of its own): a touch target's
// ::before hit area may reach a few px past them (the deck does not clip it), as the Play tap area
// below is measured with it (as in sources.e2e.mjs).
async function limits(label, kind) {
  const m = await page.evaluate(() => {
    const visible = (e) => e && e.getClientRects().length && getComputedStyle(e).visibility !== "hidden";
    const controls = [...document.querySelectorAll(".deck-controls button, .deck-controls select, .deck-controls input:not([type=range])")].filter(visible);
    const spans = controls.map((e) => e.getBoundingClientRect()).map((b) => [b.top, b.bottom]).sort((a, b) => a[0] - b[0]);
    const rows = [];
    for (const [t, b] of spans) {
      const last = rows.at(-1);
      if (last && t < last[1] - 4) last[1] = Math.max(last[1], b);
      else rows.push([t, b]);
    }
    const small = controls
      .map((e) => [e.id || e.className || e.tagName, e.getBoundingClientRect()])
      .filter(([, b]) => b.width < 23.5 || b.height < 23.5)
      .map(([id, b]) => `${id} ${Math.round(b.width)}×${Math.round(b.height)}`);
    const box = (s) => {
      const e = document.querySelector(s);
      if (!visible(e)) return null;
      const b = e.getBoundingClientRect();
      return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height), r: Math.round(b.right), b: Math.round(b.bottom) };
    };
    return {
      vw: innerWidth,
      vh: innerHeight,
      scrollW: document.documentElement.scrollWidth,
      scrollH: document.documentElement.scrollHeight,
      sideways: (() => {
        const deck = document.querySelector(".practice-deck");
        const d = deck.getBoundingClientRect();
        const left = Math.max(0, d.left + deck.clientLeft);
        const right = Math.min(innerWidth, d.left + deck.clientLeft + deck.clientWidth);
        let most = 0;
        for (const e of deck.querySelectorAll("*")) {
          if (!visible(e)) continue;
          const b = e.getBoundingClientRect();
          most = Math.max(most, b.right - right, left - b.left);
        }
        return Math.round(most * 10) / 10;
      })(),
      hitArea: (() => {
        const e = document.querySelector("#play");
        if (!visible(e)) return null;
        const b = e.getBoundingClientRect();
        const area = { l: b.left, t: b.top, r: b.right, b: b.bottom };
        const before = getComputedStyle(e, "::before");
        if (before.content !== "none" && before.content !== "normal" && before.position === "absolute") {
          const own = getComputedStyle(e);
          const px = (v) => parseFloat(v) || 0;
          area.l = Math.min(area.l, b.left + px(own.borderLeftWidth) + px(before.left));
          area.t = Math.min(area.t, b.top + px(own.borderTopWidth) + px(before.top));
          area.r = Math.max(area.r, b.right - px(own.borderRightWidth) - px(before.right));
          area.b = Math.max(area.b, b.bottom - px(own.borderBottomWidth) - px(before.bottom));
        }
        const on = (x, y) => {
          const h = document.elementFromPoint(x, y);
          return Boolean(h && (h === e || e.contains(h)));
        };
        let clear = true;
        for (const x of [area.l + 1, (area.l + area.r) / 2, area.r - 1]) for (const y of [area.t + 1, (area.t + area.b) / 2, area.b - 1]) clear &&= on(x, y);
        return { w: Math.round(area.r - area.l), h: Math.round(area.b - area.t), clear };
      })(),
      rows: rows.length,
      deckH: Math.round(document.querySelector(".practice-deck").getBoundingClientRect().height),
      small,
      play: box("#play"),
      video: box("#youtube-dock .yt-video-box"),
      wave: box("#session-wave canvas"),
      paper: box("#paper-scroll"),
    };
  });
  const wide = m.vw >= 961;
  const fits = m.scrollW <= m.vw + 1 && m.scrollH <= m.vh + 1 && m.sideways <= 1;
  const rowsOk = !phone && wide ? m.rows === 1 && m.deckH <= 100 : m.rows <= 3;
  const upright = m.vw <= 680 && m.vh > m.vw;
  const playOk = !phone || (m.hitArea && m.hitArea.clear && (!upright || (m.hitArea.w >= 44 && m.hitArea.h >= 44)));
  const videoOk = !/youtube/.test(kind) || (m.video && m.video.w >= 199.5 && m.video.h >= 199.5 && m.video.x >= 0 && m.video.y >= 0 && m.video.r <= m.vw + 1 && m.video.b <= m.vh + 1);
  const waveOk = kind !== "session recording" || (m.wave && m.wave.h >= 60 && m.wave.r <= m.vw + 1);
  check(
    `${label}: one screen, ${!phone && wide ? "one row ≤100px" : "≤3 rows"}, controls ≥24px${phone ? (upright ? ", Play's tap area ≥44px and clear" : ", Play's tap area clear") : ""}${/youtube/.test(kind) ? ", player ≥200×200 on screen" : ""}${kind === "session recording" ? ", a waveform ≥60px" : ""}`,
    fits && rowsOk && m.small.length === 0 && playOk && videoOk && waveOk,
    { scroll: [m.scrollW, m.scrollH], view: [m.vw, m.vh], sideways: m.sideways, rows: m.rows, deckH: m.deckH, small: m.small, play: m.play, playHit: m.hitArea, video: m.video, wave: m.wave },
  );
  report.notes.push({ [label]: { rows: m.rows, deckH: m.deckH, playHit: m.hitArea, video: m.video, wave: m.wave, paper: m.paper } });
  return m;
}

// Runs one step; an error in it fails the step's check, and the run goes on with the next step.
async function step(name, body) {
  try {
    await body();
  } catch (error) {
    report.errors.push(`step ${name}: ${error?.stack || error}`);
    check(`Step ${name}: ran to its end`, false, String(error?.message || error).split(/\r?\n/)[0]);
    if (await dialogOpen().catch(() => false)) await page.keyboard.press("Escape").catch(() => {});
  }
}

// ── 1. The app starts on the demo, a score ───────────────────────────────────────────────────────
await step("1. The app starts on the demo, a score", async () => {
  const s = await state();
  check(
    "The app starts on the demo with its score: no session, no Add sheet music, no session waveform",
    !s.scoreless && s.song.includes("Aegean Morning") && s.paper && !s.add.shown && !s.wave && (await storage("openstand-session")) === null,
    s,
  );
});

// ── 1b. A file that cannot be played, opened on the first-run demo: the demo stays ───────────────
await step("1b. A file that cannot be played leaves the first-run demo open", async () => {
  await clearToasts();
  await page.setInputFiles("#file", files.broken);
  const failed = await waitFor(() => document.querySelector("#recording-dock").dataset.state === "error", null, 20000);
  await page.waitForTimeout(300);
  const s = await state();
  const all = await toasts();
  check(
    "A file that cannot be played, opened on the first-run demo, leaves the demo open: no session, the dock says why",
    failed && !s.scoreless && s.song.includes("Aegean Morning") && s.paper && all.some((t) => /could not be played/.test(t)),
    { s, toasts: all },
  );
  check(
    "…and nothing is kept of it: no recent session, no last session",
    (await storage("openstand-session")) === null && ((await json("openstand-recent")) || []).length === 0,
    { last: await storage("openstand-session"), recent: await storage("openstand-recent") },
  );
  await shot("s00-broken-file-demo");
});

// ── 2. A WAV opened with Open while the demo (never chosen) is open: a session without sheet music
await step("2. A WAV opened on the first-run demo: a session without sheet music", async () => {
  await clearToasts();
  await page.setInputFiles("#file", files.session);
  const opened = (await sessionShown("recording", 20000)) && (await recordingReady(SESSION_NAME));
  await page.waitForTimeout(400);
  const s = await state();
  const all = await toasts();
  check("A WAV opened on the first-run demo starts a Recording session without sheet music", opened && s.scoreless && s.source === "recording", s);
  check(
    "The title area shows the recording: its name without “.wav”, and “Recording · 0:12”",
    s.song === "Aegean Morning - rehearsal" && s.detail === "Recording · 0:12",
    { song: s.song, detail: s.detail },
  );
  check("The toast says ““Aegean Morning - rehearsal.wav” is ready to play.”", all.includes(`“${SESSION_NAME}” is ready to play.`), all);
  check(
    "No score: the paper, metronome, count-in, instrument view, sources, TAB, print and mixer are hidden",
    !s.paper && s.scoreOnly.length === 0,
    { paper: s.paper, shown: s.scoreOnly },
  );
  check("A large waveform takes the stage", s.wave && s.wave.h >= (phone ? 120 : 200) && s.wave.w >= BASE[0] * 0.8, s.wave);
  check("“Add sheet music” is there and can be used", s.add.shown && !s.add.disabled && s.add.text === "Add sheet music", s.add);
  // The status line says what is open; the note under the waveform, what a click and a drag do.
  const note = await txt(".session-wave-note");
  check(
    "The status line names the Recording without sheet music, and the note under the waveform says Click (Tap on touch) and Drag",
    s.status === (phone ? "Recording · No sheet music" : "Recording · Add sheet music to read along") &&
      (note || "").startsWith(`${phone ? "Tap" : "Click"} to move the play head · Drag across`),
    { status: s.status, note },
  );
  const last = await json("openstand-session");
  const recent = await json("openstand-recent");
  check(
    "The session is the last one (restored on start) and first among the recent ones",
    last?.kind === "recording" && last?.name === SESSION_NAME && recent?.[0]?.key === last?.key,
    { last, recent: recent?.slice(0, 2) },
  );
  await shot("s01-recording-session");

  // Speed and key work as on any recording.
  await page.fill("#tempo-input", "75");
  await page.press("#tempo-input", "Enter");
  await page.waitForTimeout(300);
  const speed = await page.evaluate(() => ({ value: document.querySelector("#tempo-input").value, unit: document.querySelector("#tempo-unit").textContent.trim() }));
  check("Speed: 75% is taken, in percent", speed.value === "75" && speed.unit === "%", speed);
  await page.fill("#tempo-input", "100");
  await page.press("#tempo-input", "Enter");
  await page.click("#transpose-up");
  await page.waitForTimeout(300);
  const key = await page.evaluate(() => ({
    value: document.querySelector("#transpose-key").value,
    disabled: document.querySelector("#transpose-key").disabled,
    tag: document.querySelector("#key-tag")?.textContent.trim(),
    label: document.querySelector(".key-group")?.getAttribute("aria-label"),
  }));
  check("Key: one semitone up moves the recording (the key tag says so)", key.value === "1" && !key.disabled && /Recording/.test(key.tag || "") && key.label === "Key of the recording", key);
  await page.click("#transpose-reset");
  await page.waitForTimeout(200);

  // Previous and Next move 5 seconds; a click on the waveform moves the play head there.
  const labels = await page.evaluate(() => [document.querySelector("#previous").getAttribute("aria-label"), document.querySelector("#next").getAttribute("aria-label")]);
  await page.click("#next");
  await page.waitForTimeout(300);
  const afterNext = Number(await page.evaluate(() => document.querySelector("#seek").value));
  await page.click("#previous");
  await page.waitForTimeout(300);
  const afterPrevious = Number(await page.evaluate(() => document.querySelector("#seek").value));
  check(
    "Previous and Next are “Back 5 seconds” and “Forward 5 seconds”, and move the play head so",
    labels[0] === "Back 5 seconds" && labels[1] === "Forward 5 seconds" && Math.abs(afterNext - 5) < 0.3 && afterPrevious < 0.3,
    { labels, afterNext, afterPrevious },
  );
  const wave = (await state()).wave;
  await page.mouse.click(wave.x + wave.w * 0.5, wave.y + wave.h * 0.5);
  await page.waitForTimeout(300);
  const clicked = Number(await page.evaluate(() => document.querySelector("#seek").value));
  check("A click in the middle of the waveform moves the play head to the middle", Math.abs(clicked - SESSION_SECONDS / 2) < 0.6, { clicked });

  // Loop: R loops 5 seconds from the play head and turns it off again; a drag across the waveform
  // loops that part.
  await blur();
  await page.keyboard.press("r");
  await page.waitForTimeout(250);
  const looped = await page.evaluate(() => document.querySelector("#loop-toggle").getAttribute("aria-pressed"));
  await page.keyboard.press("r");
  await page.waitForTimeout(250);
  const unlooped = await page.evaluate(() => document.querySelector("#loop-toggle").getAttribute("aria-pressed"));
  check("R loops (Loop pressed), and R again lets go", looped === "true" && unlooped === "false", { looped, unlooped });
  await page.click("#previous");
  await page.click("#previous");
  await page.waitForTimeout(200);
  await page.mouse.move(wave.x + wave.w * 0.2, wave.y + wave.h * 0.5);
  await page.mouse.down();
  for (const f of [0.3, 0.4, 0.5, 0.6]) await page.mouse.move(wave.x + wave.w * f, wave.y + wave.h * 0.5);
  await page.mouse.up();
  await page.waitForTimeout(300);
  const dragged = await page.evaluate(() => ({ pressed: document.querySelector("#loop-toggle").getAttribute("aria-pressed"), at: Number(document.querySelector("#seek").value) }));
  check("A drag across the waveform loops that part (Loop pressed; the play head, outside it, moves to its start)", dragged.pressed === "true" && Math.abs(dragged.at - SESSION_SECONDS * 0.2) < 0.8, dragged);
  await shot("s02-recording-session-loop");
  await page.click("#loop-toggle");

  // Play plays it.
  const before = Number(await page.evaluate(() => document.querySelector("#seek").value));
  await page.click("#play");
  await page.waitForTimeout(1500);
  const playing = Number(await page.evaluate(() => document.querySelector("#seek").value));
  await page.click("#play");
  await page.waitForTimeout(300);
  check("Play plays the recording (the play head moves), Play again pauses", playing > before + 0.5, { before, playing });
  await limits(`Recording session ${BASE.join("×")}`, "session recording");
});

// ── 2b. The tools in a Recording session: the loop kept under the session's own key, Clear, ─
// the zoom, the speed trainer and Tone; no Sync score without sheet music
let sessionKey = null;
await step("2b. The tools in a Recording session", async () => {
  const last = await json("openstand-session");
  const print = await fileFingerprint(new Blob([readFileSync(files.session)]));
  sessionKey = last?.key ?? null;
  check(
    "The session's key is the file's size, length and fingerprint (rec:<bytes>:<ms>:<fp>)",
    new RegExp(`^rec:${readFileSync(files.session).length}:\\d+:${print}$`).test(sessionKey || ""),
    { key: sessionKey, print },
  );
  const kept = await json(`openstand-loop::${sessionKey}`);
  check(
    "The loop dragged across the waveform is kept for the file without a score, under the session's key (openstand-loop::rec:…:<fp>), as it was left: off",
    kept?.unit === "seconds" && Math.abs(kept.a - SESSION_SECONDS * 0.2) < 0.8 && Math.abs(kept.b - SESSION_SECONDS * 0.6) < 0.8 && kept.on === false,
    kept,
  );
  await blur();
  await page.click("#loop-toggle");
  await page.waitForTimeout(300);
  const t = await toolsNow();
  const on = await json(`openstand-loop::${sessionKey}`);
  check(
    "Loop turns it on again (kept on); Clear and the zoom show beside it, and Tone and the speed trainer are on the deck",
    t.loop === "true" && on?.on === true && t.clear && t.zoom && t.tone && t.trainer,
    { t, on },
  );
  check(
    "The status line gives the loop's words, before the session's own",
    phone ? /^Loop \d:\d\d\.\d–\d:\d\d\.\d$/.test(t.status) : /^Loop \d:\d\d\.\d–\d:\d\d\.\d · Drag A and B on the timeline to adjust$/.test(t.status),
    t.status,
  );
  check("No Sync score without sheet music: no pill on the dock, no sync bar", !t.sync && !t.syncBar, { sync: t.sync, bar: t.syncBar });
  // The zoom: the timeline zoomed to the loop, and back.
  await page.click("#wave-zoom");
  await page.waitForTimeout(300);
  const zoomed = (await toolsNow()).zoomed;
  await page.click("#wave-zoom");
  await page.waitForTimeout(300);
  const unzoomed = (await toolsNow()).zoomed;
  check("The zoom button zooms the timeline to the session's loop, and back", zoomed === "true" && unzoomed === "false", { zoomed, unzoomed });
  // The speed trainer: on with the loop, the recording at its first speed; a speed set by hand ends it.
  await openTrainer();
  await clearToasts();
  await page.click("#trainer-switch");
  await page.waitForTimeout(300);
  const trained = await page.evaluate(() => document.querySelector("#trainer-switch").getAttribute("aria-pressed"));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const tt = await toolsNow();
  const told = await toasts();
  check(
    "The speed trainer works in the session: on with its loop, the recording at 70%, and the status line says so",
    // Phones say it short ("Trainer 70% · loop 1/2"): the status line has about 135px there.
    trained === "true" && tt.tempo === "70" && (phone ? tt.status.startsWith("Trainer 70% · loop 1/") : /^Speed trainer/.test(tt.status)) && told.some((s) => /^Speed trainer on/.test(s)),
    { trained, tempo: tt.tempo, status: tt.status, toasts: told },
  );
  await page.fill("#tempo-input", "100");
  await page.press("#tempo-input", "Enter");
  await page.waitForTimeout(300);
  const off = await page.evaluate(() => document.querySelector("#trainer-switch").getAttribute("aria-pressed"));
  check("…and a speed set by hand (100%) turns it off", off === "false" && (await toolsNow()).tempo === "100", off);
  // Tone: the fine tune reaches the engine and is kept under the session's key; no "Score vs recording".
  await blur();
  await page.click("#tone-btn");
  await waitFor(() => document.querySelector("#tone-pop").matches(":popover-open"), null, 5000);
  const rows = await page.evaluate(() => ({
    offsetHidden: document.querySelector("#tone-offset").closest(".tone-row").hidden,
    centsDisabled: document.querySelector("#tone-cents").disabled,
  }));
  await page.$eval("#tone-cents", (el) => {
    el.value = "10";
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.waitForTimeout(250);
  await shot("s02b-recording-session-tone");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(250);
  const tone = await json(`openstand-tone::${sessionKey}`);
  const cents = (await toolsNow()).cents;
  check(
    "Tone works in the session: its fine tune (+10¢) reaches the engine and is kept under the session's key (openstand-tone::rec:…:<fp>); no Score vs recording row without a score",
    rows.offsetHidden && !rows.centsDisabled && cents === "10" && tone?.cents === 10 && tone.offset === 0,
    { rows, cents, tone },
  );
  await blur();
  await shot("s02b-recording-session-tools");
});

// ── 3. The session comes back on start, with its file from this device ───────────────────────────
await step("3. The session comes back on start, with its file from this device", async () => {
  await page.reload();
  await page.waitForSelector(".practice-deck", { timeout: 40000 });
  await instrument();
  const back = (await sessionShown("recording", 20000)) && (await recordingReady(SESSION_NAME, 20000));
  await page.waitForTimeout(500);
  const s = await state();
  const all = await toasts();
  check("After a restart the last session is back: the recording, from this device, ready to play", back && s.song === "Aegean Morning - rehearsal" && s.kept === "true", s);
  check("…quietly: no toast, no dialog, no file picker", all.length === 0 && !s.dialog && (await page.evaluate(() => window.__fileClicks.length)) === 0, all);
  // Its loop and its tone come back with it, kept under the session's key (step 2b).
  await loopOn();
  const t = await toolsNow();
  check(
    "…with its loop (on, A–B in the bar readout) and its tone (+10¢), kept under the session's key",
    t.loop === "true" && /^A–B \d:\d\d\.\d–\d:\d\d\.\d$/.test(t.bar) && t.cents === "10",
    t,
  );
});

// ── 4. Library > Recordings ─────────────────────────────────────────────────────────────────────
await step("4. Library > Recordings", async () => {
  await openLibrary();
  await waitFor(() => document.querySelector('#library-category option[value="__recordings__"]'), null, 10000);
  const categories = await page.evaluate(() => [...document.querySelectorAll("#library-category option")].map((o) => [o.value, o.textContent.trim()]));
  const recordings = categories.find(([value]) => value === "__recordings__");
  check("The library has a Recordings category with the recent sessions", recordings && /^Recordings \(1\)$/.test(recordings[1]), categories);
  await libraryCategory("__recordings__");
  const rows = await page.evaluate(() =>
    [...document.querySelectorAll("#library-list .session-row")].map((row) => ({ title: row.querySelector("strong").textContent, detail: row.querySelector("small").textContent, current: row.getAttribute("aria-current") })),
  );
  check("Recordings lists the session, marked as the one open", rows.length === 1 && rows[0].title === "Aegean Morning - rehearsal" && rows[0].current === "true" && rows[0].detail === "Recording · 0:12", rows);
  const actions = await page.evaluate(() => ["#library-open-audio", "#library-find-youtube"].map((s) => document.querySelector(s)?.textContent.trim() ?? null));
  check("The library offers “Open an audio file” and “Find on YouTube”", actions[0] === "Open an audio file" && actions[1] === "Find on YouTube", actions);
  const back = await txt("#library-close");
  check("The library's way back says “Back to the recording”", /Back to the recording/.test(back || ""), back);
  await shot("s03-library-recordings");
  await page.click("#library-close");
});

// ── 5. Add sheet music: the library searches for the title, and the score picked gets the recording
await step("5. Add sheet music", async () => {
  await clearToasts();
  await page.click("#add-score");
  await waitFor(() => !document.querySelector("#library").hidden && !document.querySelector("#library-attach").hidden, null, 5000);
  await page.waitForTimeout(500);
  const focused = await page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
  check("Add sheet music (a click) puts the focus on the library's note, not on the page", focused === "library-attach", focused);
  const asked = await page.evaluate(() => ({
    search: document.querySelector("#library-search").value,
    note: document.querySelector("#library-attach").textContent.trim(),
    demo: Boolean(document.querySelector('#library-list .library-row[data-key="demo"]')),
    rows: document.querySelectorAll("#library-list .library-row").length,
  }));
  check(
    "Add sheet music opens the library searching the recording's title (“Aegean Morning”), with a note and Cancel",
    asked.search === "Aegean Morning" && asked.demo && /Choose the sheet music for “Aegean Morning - rehearsal”/.test(asked.note) && /Cancel$/.test(asked.note),
    asked,
  );
  await shot("s04-add-sheet-music");
  await page.click('#library-list .library-row[data-key="demo"]');
  const attached = (await scoreShown("Aegean Morning")) && (await recordingReady(SESSION_NAME));
  await page.waitForTimeout(500);
  const s = await state();
  const all = await toasts();
  const saved = await json("openstand-recording:demo");
  check(
    "The score picked opens with the recording as its Recording, and says “Playing along with Aegean Morning”",
    attached && !s.scoreless && s.source === "recording" && s.paper && all.some((t) => t.startsWith("Playing along with Aegean Morning")),
    { s, toasts: all },
  );
  check("The score keeps the recording (and the session is no longer the one restored on start)", saved?.name === SESSION_NAME && (await storage("openstand-session")) === null, saved);
  const drawn = await scoreDrawn(16);
  check("The score picked for a session is drawn on the paper (all 16 bars)", drawn.paths > 0 && drawn.measures === 16, drawn);
  // The session's loop and tone go with the file to the score, which has none of its own for it.
  await loopOn();
  const t = await toolsNow();
  const loop = await json(`openstand-loop:demo:${sessionKey}`);
  const tone = await json(`openstand-tone:demo:${sessionKey}`);
  check(
    "The file keeps the session's loop (on) and tone (+10¢) as the score's Recording, kept for the score and file too (openstand-loop:demo:…, openstand-tone:demo:…)",
    t.loop === "true" && t.cents === "10" && loop?.on === true && Math.abs(loop.a - SESSION_SECONDS * 0.2) < 0.8 && Math.abs(loop.b - SESSION_SECONDS * 0.6) < 0.8 && tone?.cents === 10,
    { t, loop, tone },
  );
  await shot("s04c-add-sheet-music-tools");
  // The loop goes again: the steps after this one see the score's deck as before.
  if (await page.isVisible("#loop-clear")) await page.click("#loop-clear");
  await page.waitForTimeout(300);
});

// ── 6. A score of the user's: audio opened with it attaches; “Open without sheet music instead” ─
let userKey = null;
await step("6. A score of the user's: audio opened with it attaches; “Open without", async () => {
  await page.setInputFiles("#file", files.score);
  const opened = await scoreShown(USER_TITLE);
  check("A score of the user's opens", opened, await txt("#song"));
  await clearToasts();
  await page.setInputFiles("#file", files.first);
  const first = await recordingReady("first-take.wav");
  await page.waitForTimeout(300);
  const keys = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("openstand-recording:") && k !== "openstand-recording:demo"));
  userKey = keys[0]?.slice("openstand-recording:".length) ?? null;
  const firstToasts = await toasts();
  check(
    "Audio opened with the user's score attaches to it, with “Playing along with Sessions Test Song”",
    first && !(await state()).scoreless && keys.length === 1 && (await json(keys[0]))?.name === "first-take.wav" && firstToasts.some((t) => t.startsWith(`Playing along with ${USER_TITLE}`)),
    { keys, toasts: firstToasts },
  );
  await clearToasts();
  // The next file has a loop and a tone of its own with this score, and others as a session without
  // sheet music, kept under the keys the app keeps them by: the toast's action swaps the
  // score's for the session's.
  const attachBytes = readFileSync(files.attach);
  const attachKey = recordingFileKey({ size: attachBytes.length, duration: 4, fp: await fileFingerprint(new Blob([attachBytes])) });
  const kept = {
    scoreLoop: loopKey(userKey, attachKey),
    scoreTone: toneKey(userKey, attachKey),
    sessionLoop: loopKey(NO_SCORE, attachKey),
    sessionTone: toneKey(NO_SCORE, attachKey),
  };
  await page.evaluate(
    (seeds) => {
      for (const [key, value] of seeds) localStorage.setItem(key, value);
    },
    [
      [kept.scoreLoop, serializeLoop({ unit: "seconds", a: 0.5, b: 3.5, on: true })],
      [kept.scoreTone, serializeTone({ cents: 15 })],
      [kept.sessionLoop, serializeLoop({ unit: "seconds", a: 1, b: 3, on: true })],
      [kept.sessionTone, serializeTone({ cents: -20 })],
    ],
  );
  const keptNow = () =>
    page.evaluate((keys) => Object.fromEntries(Object.entries(keys).map(([name, key]) => [name, JSON.parse(localStorage.getItem(key) || "null")])), kept);
  await page.setInputFiles("#file", files.attach);
  const second = await recordingReady("attach-take.wav");
  await page.waitForTimeout(300);
  const action = await page.evaluate(() => {
    const button = document.querySelector("#toast .toast-action");
    return button && { text: button.textContent, toast: document.querySelector("#toast").textContent.trim(), role: document.querySelector("#toast").getAttribute("role") };
  });
  check(
    "Another file replaces it; the toast offers “Open without sheet music instead” in the live region",
    second && action?.text === "Open without sheet music instead" && action.toast.startsWith(`Playing along with ${USER_TITLE}`) && action.role === "status",
    action,
  );
  const withScore = await toolsNow();
  const attachedKey = recordingFileKey((await json("openstand-recording:" + userKey)) || {});
  check(
    "The file attached to the score has the score's own loop (0:00.5–0:03.5, on) and tone (+15¢) for it",
    attachedKey === attachKey && withScore.loop === "true" && withScore.bar === "A–B 0:00.5–0:03.5" && withScore.cents === "15",
    { key: attachedKey, expected: attachKey, tools: withScore },
  );
  await shot("s05-toast-action");
  await clearToasts();
  await page.click("#toast .toast-action");
  const session = await sessionShown("recording", 10000);
  await page.waitForTimeout(400);
  const s = await state();
  const restored = await json("openstand-recording:" + userKey);
  const all = await toasts();
  check(
    "…which opens the file in a session of its own, where it was (no new loading)",
    session && s.song === "attach-take" && s.dock === "ready" && s.recTitle === "attach-take.wav" && all.includes("“attach-take” without sheet music"),
    { s, toasts: all },
  );
  check("…and the score has the recording it had before again (first-take.wav)", restored?.name === "first-take.wav", restored);
  // The session's own loop and tone for the file come back, as when a file opens without sheet music;
  // the score's stay kept with the score.
  await loopOn();
  const own = await toolsNow();
  const stored = await keptNow();
  check(
    "…with the session's own loop (0:01.0–0:03.0, on) and tone (−20¢) for the file, not the score's, which the score keeps",
    own.loop === "true" && own.bar === "A–B 0:01.0–0:03.0" && own.cents === "-20" &&
      stored.sessionLoop?.a === 1 && stored.sessionLoop.b === 3 && stored.sessionLoop.on === true && stored.sessionTone?.cents === -20 &&
      stored.scoreLoop?.a === 0.5 && stored.scoreLoop.b === 3.5 && stored.scoreTone?.cents === 15,
    { tools: own, stored },
  );
  await shot("s05b-without-sheet-music-tools");
  // A tone change and Clear in the session are kept under the session's key; the score's stay.
  await blur();
  await page.click("#tone-btn");
  await waitFor(() => document.querySelector("#tone-pop").matches(":popover-open"), null, 5000);
  await page.$eval("#tone-cents", (el) => {
    el.value = "-5";
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.waitForTimeout(250);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(250);
  await page.click("#loop-clear");
  await page.waitForTimeout(300);
  const after = await toolsNow();
  const changed = await keptNow();
  check(
    "A tone change (−5¢) and Clear in that session are kept under the session's key; the score keeps its loop and tone for the file",
    after.cents === "-5" && after.loop === "false" && changed.sessionTone?.cents === -5 && changed.sessionLoop === null &&
      changed.scoreTone?.cents === 15 && changed.scoreLoop?.a === 0.5 && changed.scoreLoop.b === 3.5,
    { tools: after, stored: changed },
  );
});

// ── 7. The score opened again from the library: its recording comes back from this device ─────────
await step("7. The score opened again from the library: its recording comes back f", async () => {
  await openLibraryRow(`#library-list .library-row[data-key="${userKey}"]`, USER_TITLE);
  const back = (await scoreShown(USER_TITLE)) && (await recordingReady("first-take.wav"));
  const s = await state();
  check("Opened again, the user's score has its Recording back, ready, from this device", back && s.source === "recording" && s.kept === "true", s);
  const drawn = await scoreDrawn(4);
  check("A score opened from a session without sheet music is drawn on the paper (its own 4 bars)", drawn.paths > 0 && drawn.measures === 4, drawn);
});

// ── 7b. A file that cannot be played, opened from the library: the user's score stays ────────────
await step("7b. A file that cannot be played leaves the user's score open", async () => {
  await openLibrary();
  await page.click("#library-open-audio");
  await clearToasts();
  await page.evaluate(() => {
    const noise = new Uint8Array(32768).map((_, i) => (Math.imul(i + 3, 2654435761) >>> 11) & 255);
    window.__choose(new File([noise], "broken take.mp3", { type: "audio/mpeg" }));
  });
  const failed = await waitFor(() => document.querySelector("#recording-dock").dataset.state === "error", null, 20000);
  await page.waitForTimeout(300);
  const s = await state();
  const all = await toasts();
  const kept = await json("openstand-recording:" + userKey);
  check(
    "A file that cannot be played, opened as a new session from the library, leaves the user's score open (the dock says why)",
    failed && !s.scoreless && s.song.includes(USER_TITLE) && s.paper && !s.library && all.some((t) => /could not be played/.test(t)),
    { s, toasts: all },
  );
  check(
    "…and the score keeps its own recording; no session is kept",
    kept?.name === "first-take.wav" && !((await json("openstand-recent")) || []).some((entry) => entry.name === "broken take.mp3") && (await storage("openstand-session")) === null,
    { kept, recent: ((await json("openstand-recent")) || []).map((entry) => entry.name) },
  );
  // Play there asks for a file to play along with (there is a score).
  await clearToasts();
  await page.click("#play");
  await page.waitForTimeout(300);
  check("Play on the score's failed Recording asks for a file to play along with", (await toasts()).includes("Choose an audio file to play along with."), await toasts());
  await shot("s04b-broken-file-score");
});

// ── 8. Drag and drop ─────────────────────────────────────────────────────────────────────────────
await step("8. Drag and drop", async () => {
  await clearToasts();
  await page.evaluate(() => {
    const list = new DataTransfer();
    list.items.add(window.__wav("drop-take.wav", 3));
    document.querySelector("#room").dispatchEvent(new DragEvent("drop", { dataTransfer: list, bubbles: true, cancelable: true }));
  });
  const dropped = await recordingReady("drop-take.wav");
  await page.waitForTimeout(300);
  const all = await toasts();
  check("A WAV dropped on the window with the user's score open attaches to it", dropped && !(await state()).scoreless && all.some((t) => t.startsWith(`Playing along with ${USER_TITLE}`)), all);
});

// ── 9. The chooser: an audio link starts a Recording session ─────────────────────────────────────
await step("9. The chooser: an audio link starts a Recording session", async () => {
  await chooser();
  await clearToasts();
  await paste(`${local}/link-take.wav`);
  const opened = (await sessionShown("recording", 20000)) && (await recordingReady("link-take.wav", 20000));
  await page.waitForTimeout(300);
  const s = await state();
  check("An audio link in the chooser downloads and opens as a session without sheet music", opened && s.song === "link-take" && !s.dialog && !(await toasts()).some((t) => /^Playing along/.test(t)), s);
});

// ── 10. The chooser: a YouTube link starts a YouTube session, the video large ────────────────────
const VIDEO = "jNQXAC9IVRw";
let videoLoaded = false;
let videoTitle = "";
let youTubeLoop = null; // the YouTube session's loop (step 10), kept under the video with no score
await step("10. The chooser: a YouTube link starts a YouTube session, the video la", async () => {
  await chooser();
  await paste(`https://youtu.be/${VIDEO}`);
  const opened = await sessionShown("youtube", 15000);
  await page.waitForTimeout(600);
  const s = await state();
  check(
    "A YouTube link in the chooser starts a YouTube session: no score, the video on the stage, Add sheet music",
    opened && !s.paper && s.videoId === VIDEO && s.add.shown && s.scoreOnly.length === 0 && s.source === "youtube",
    s,
  );
  videoLoaded = await waitFor((id) => {
    try {
      return window.YT.get("yt-mount-frame").getVideoData().video_id === id;
    } catch {
      return false;
    }
  }, VIDEO, 30000);
  if (!videoLoaded) skip("The video's own title in the title area", `YouTube did not load ${VIDEO} here (player ${await playerVideoId()}, status “${await txt("#yt-status")}”)`);
  else {
    await waitFor(() => !/^YouTube video \(/.test(document.querySelector("#song").textContent.trim()), null, 10000);
    const titled = await state();
    check("Once the video loads, the title area shows its title", titled.song && !/^YouTube video \(/.test(titled.song) && /^YouTube/.test(titled.detail), { song: titled.song, detail: titled.detail });
    videoTitle = titled.song;
    // Kept once YouTube has cued it: the session restored on start, first among the recent ones.
    await waitFor((id) => JSON.parse(localStorage.getItem("openstand-session") || "null")?.videoId === id, VIDEO, 10000);
    const last = await json("openstand-session");
    check("Once YouTube has it, the video is the session restored on start, with its title", last?.kind === "youtube" && last?.videoId === VIDEO && last?.title === videoTitle, last);
  }
  await limits(`YouTube session ${BASE.join("×")}`, "session youtube");
  await shot("s06-youtube-session");
  if (!videoLoaded) return skip("Loop in a YouTube session", "YouTube did not load the video here");
  // Loop in the YouTube session: paused, the 5 seconds from the play head, kept under the
  // video with no score; no score keeps the video for it, and there is no Sync score. Paused for the
  // player too, not only on the button: a press while it plays sets A only.
  if ((await page.getAttribute("#play", "aria-label")) === "Pause") await page.click("#play");
  const paused = await waitFor(() => {
    try {
      const state = window.YT.get("yt-mount-frame").getPlayerState();
      return document.querySelector("#play").getAttribute("aria-label") !== "Pause" && state !== 1 && state !== 3;
    } catch {
      return false;
    }
  }, null, 10000);
  if (!paused) return skip("Loop in a YouTube session", `the video did not stay paused here (status “${await txt("#yt-status")}”)`);
  await page.waitForTimeout(400);
  await blur();
  await page.click("#loop-toggle");
  await loopOn();
  const t = await toolsNow();
  const kept = await json(`openstand-loop::yt:${VIDEO}`);
  const picks = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("openstand-yt:")));
  check(
    "Loop works in the YouTube session: the 5 seconds from the play head, kept under the video with no score (openstand-loop::yt:<id>), with Clear and Tone on the deck",
    t.loop === "true" && t.clear && t.tone && kept?.unit === "seconds" && Math.abs(kept.b - kept.a - 5) < 0.05 && kept.on === true,
    { t, kept },
  );
  check("…no score keeps the video for it (no openstand-yt: pick), and there is no Sync score (no pill, no bar)", picks.length === 0 && !t.sync && !t.syncBar, { picks, sync: t.sync, bar: t.syncBar });
  youTubeLoop = kept;
  await shot("s06b-youtube-session-loop");
});

// ── 10b. The same link pasted again: the video keeps its title, and starts from the beginning ────
await step("10b. The same link pasted again keeps the video's title", async () => {
  if (!videoLoaded) return skip("The same link pasted again keeps the video's title", "YouTube did not load the video here");
  await chooser();
  await paste(`https://youtu.be/${VIDEO}`);
  await sessionShown("youtube", 15000);
  await page.waitForTimeout(2500);
  const s = await state();
  const recent = await json("openstand-recent");
  const last = await json("openstand-session");
  check(
    "The same YouTube link pasted again keeps the video's own title: the title area, the recent session and the last one",
    s.song === videoTitle && recent?.[0]?.videoId === VIDEO && recent[0].title === videoTitle && last?.title === videoTitle &&
      recent.filter((entry) => entry.videoId === VIDEO).length === 1,
    { song: s.song, title: videoTitle, recent: recent?.slice(0, 2), last },
  );
});

// ── 10c. A video YouTube refuses is not kept, nor opened again on start ──────────────────────────
const DEAD_VIDEO = "aaaaaaaaaab";
await step("10c. A video YouTube refuses is not kept", async () => {
  if (!videoLoaded) return skip("A video YouTube refuses is not kept", "YouTube did not load videos here");
  await chooser();
  await paste(`https://www.youtube.com/watch?v=${DEAD_VIDEO}`);
  await sessionShown("youtube", 15000);
  const refused = await waitFor(() => /Can’t be embedded|Unavailable|Use Search|Press Play|Use Open on YouTube/.test(document.querySelector("#yt-status").textContent), null, 25000);
  const status = await txt("#yt-status");
  if (!refused) return skip("A video YouTube refuses is not kept", `YouTube did not refuse ${DEAD_VIDEO} here (status “${status}”)`);
  await page.waitForTimeout(500);
  const recent = (await json("openstand-recent")) || [];
  const last = await json("openstand-session");
  check(
    "A video YouTube refuses is neither a recent session nor the one restored on start (the last good one stays)",
    !recent.some((entry) => entry.videoId === DEAD_VIDEO) && last?.videoId === VIDEO,
    { status, recent: recent.map((entry) => entry.key), last: last?.key },
  );
});

// ── 11. The YouTube session comes back on start, cued ────────────────────────────────────────────
await step("11. The YouTube session comes back on start, cued", async () => {
  if (!videoLoaded) return skip("The YouTube session comes back on start", "YouTube did not load the video here, so it was not kept");
  await page.reload();
  await page.waitForSelector(".practice-deck", { timeout: 40000 });
  await instrument();
  const back = await sessionShown("youtube", 20000);
  await page.waitForTimeout(1500);
  const s = await state();
  const playing = await page.evaluate(() => {
    try {
      return window.YT.get("yt-mount-frame").getPlayerState() === 1;
    } catch {
      return false;
    }
  });
  check("After a restart the YouTube session is back with its video, not playing", back && s.videoId === VIDEO && !playing && (await toasts()).length === 0, { s, playing });
  if (youTubeLoop) {
    // Its loop comes back once YouTube has cued the video (step 10).
    const looped = await loopOn(30000);
    const kept = await json(`openstand-loop::yt:${VIDEO}`);
    check("…with its loop, on, as kept under the video with no score", looped && kept?.a === youTubeLoop.a && kept.b === youTubeLoop.b && kept.on === true, { looped, kept, tools: await toolsNow() });
  } else skip("…with its loop, as kept under the video with no score", "step 10 kept no loop for the video");
  // The dock's Search finds another video for the session (no score to find a recording for).
  await page.click("#yt-pick");
  const titled = await waitFor(() => document.querySelector("#dialog").open && document.querySelector("#dialog-title").textContent === "Find on YouTube", null, 5000);
  check("In a YouTube session the dock's Search opens “Find on YouTube”", titled, await txt("#dialog-title"));
  if (await dialogOpen()) await page.keyboard.press("Escape");
  await waitFor(() => !document.querySelector("#dialog").open, null, 3000);
});

// ── 12. The chooser: a YouTube search result starts a session ───────────────────────────────────
await step("12. The chooser: a YouTube search result starts a session", async () => {
  await chooser();
  await paste("Me at the zoo", "#new-song-search");
  const results = await pickerResults();
  if (!results.ids.length) skip("A YouTube search result starts a session", `the search found nothing here: ${results.message}`);
  else {
    await page.click("#dialog-content .yt-result-row");
    const opened = await waitFor((id) => document.body.dataset.session === "youtube" && document.querySelector("#yt-candidates")?.value === id && !document.querySelector("#dialog").open, results.ids[0], 15000);
    const saved = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("openstand-yt:")));
    check("A YouTube search result from the chooser starts a session with that video (no score keeps it)", opened && saved.length === 0, { id: results.ids[0], saved });
  }
  if (await dialogOpen()) await page.keyboard.press("Escape");
});

// ── 13. Library: Find on YouTube with the words in the search box ────────────────────────────────
await step("13. Library: Find on YouTube with the words in the search box", async () => {
  await openLibrary();
  await page.selectOption("#library-category", "all");
  await page.fill("#library-search", "zoo");
  await page.click("#library-find-youtube");
  const asked = await waitFor(() => document.querySelector("#dialog").open && document.querySelector("#dialog-title").textContent === "Find on YouTube", null, 5000);
  const query = await page.evaluate(() => document.querySelector("#dialog-content .yt-picker input")?.value ?? null);
  check("Find on YouTube in the library searches YouTube for the library's words", asked && query === "zoo", { asked, query });
  await page.keyboard.press("Escape");
  await waitFor(() => !document.querySelector("#dialog").open, null, 3000);
  await page.fill("#library-search", "");
  // Nothing typed: the picker says what to type, with the focus in its search field.
  await page.click("#library-find-youtube");
  await waitFor(() => document.querySelector("#dialog").open && document.querySelector("#dialog-content .yt-picker"), null, 5000);
  await page.waitForTimeout(200);
  const empty = await page.evaluate(() => ({
    hint: document.querySelector("#dialog-content .yt-results .empty")?.textContent ?? null,
    focus: document.activeElement === document.querySelector("#dialog-content .yt-picker input"),
  }));
  check("Find on YouTube with nothing typed says what to type, with the focus in its search field", empty.focus && /Type a song or an artist/.test(empty.hint || ""), empty);
  await page.keyboard.press("Escape");
  await waitFor(() => !document.querySelector("#dialog").open, null, 3000);
  // The Practice guide (under More tools on a phone) tells how to practice without sheet music.
  await page.evaluate(() => document.querySelector("#help").click());
  const guide = await waitFor(() => document.querySelector("#dialog").open && document.querySelector("#dialog-title").textContent === "Practice guide", null, 5000);
  const words = await page.evaluate(() => [...document.querySelectorAll("#dialog-content p")].map((p) => p.textContent).find((t) => /without sheet music/.test(t)) ?? null);
  check("The Practice guide says how to practice without sheet music", guide && /Add sheet music/.test(words || "") && /Recordings/.test(words || ""), words);
  if (await dialogOpen()) await page.keyboard.press("Escape");
  await waitFor(() => !document.querySelector("#dialog").open, null, 3000);
});

// ── 14. A score's own YouTube picker still attaches the video to the score ───────────────────────
await step("14. A score's own YouTube picker still attaches the video to the score", async () => {
  await openLibraryRow('#library-list .library-row[data-key="demo"]', "");
  await scoreShown("Aegean Morning");
  if ((await state()).source !== "youtube") await page.click("#source-youtube");
  await waitFor(() => !document.querySelector("#youtube-dock").hidden, null, 5000);
  await page.click("#yt-pick");
  await waitFor(() => document.querySelector("#dialog").open && document.querySelector("#dialog-content .yt-picker"), null, 5000);
  const results = await pickerResults();
  if (!results.ids.length) skip("The score's YouTube picker attaches its pick to the score", `the search found nothing here: ${results.message}`);
  else {
    await page.click("#dialog-content .yt-result-row");
    const kept = await waitFor((id) => localStorage.getItem("openstand-yt:demo")?.includes(id), results.ids[0], 10000);
    const s = await state();
    check("The score's YouTube picker attaches its pick to the score, not a session", kept && !s.scoreless && s.paper, { id: results.ids[0], saved: await storage("openstand-yt:demo"), scoreless: s.scoreless });
  }
  if (await dialogOpen()) await page.keyboard.press("Escape");
});

// ── 14b. Add sheet music in a YouTube session, from the keyboard: the score gets the video ───────
await step("14b. Add sheet music in a YouTube session, from the keyboard", async () => {
  if (!videoLoaded) return skip("Add sheet music in a YouTube session", "YouTube did not load the video here, so it was not kept");
  await libraryCategory("__recordings__");
  await page.click(`#library-list .session-row[data-key="yt:${VIDEO}"]`);
  const opened = await sessionShown("youtube", 15000);
  await waitFor(() => !document.querySelector("#add-score").disabled, null, 5000);
  // The session's loop (step 10) is back on its video before its score is added.
  const sessionLoop = youTubeLoop ? await loopOn(30000) : false;
  await page.focus("#add-score");
  await page.keyboard.press("Enter");
  await waitFor(() => !document.querySelector("#library").hidden && !document.querySelector("#library-attach").hidden, null, 5000);
  await page.waitForTimeout(500);
  const asked = await page.evaluate(() => ({
    focus: document.activeElement?.id ?? null,
    describedBy: document.querySelector("#library-search").getAttribute("aria-describedby"),
    note: document.querySelector("#library-attach").textContent.trim(),
  }));
  check(
    "Add sheet music from the keyboard puts the focus in the library's search, which the note describes",
    opened && asked.focus === "library-search" && asked.describedBy === "library-attach" && /the video plays along with it/.test(asked.note),
    asked,
  );
  await page.fill("#library-search", "Aegean");
  await page.waitForTimeout(300);
  await page.click('#library-list .library-row[data-key="demo"]');
  const attached = await scoreShown("Aegean Morning");
  await waitFor((id) => localStorage.getItem("openstand-yt:demo")?.includes(id), VIDEO, 10000);
  await page.waitForTimeout(500);
  const s = await state();
  check(
    "The score picked for a YouTube session gets its video as the score's YouTube recording",
    attached && !s.scoreless && s.source === "youtube" && s.videoId === VIDEO && (await storage("openstand-yt:demo"))?.includes(VIDEO),
    { s, saved: await storage("openstand-yt:demo") },
  );
  const described = await page.evaluate(() => document.querySelector("#library-search").getAttribute("aria-describedby"));
  check("…and the library's search no longer points at the note", described === null, described);
  const drawn = await scoreDrawn(16);
  check("…and the score is drawn on the paper (all 16 bars)", drawn.paths > 0 && drawn.measures === 16, drawn);
  if (youTubeLoop) {
    // The session's loop goes with the video to the score, which has none of its own for it.
    const looped = await loopOn();
    const kept = await json(`openstand-loop:demo:yt:${VIDEO}`);
    check(
      "The video keeps the session's loop as the score's YouTube recording, kept for the score and video too (openstand-loop:demo:yt:<id>)",
      sessionLoop && looped && kept?.a === youTubeLoop.a && kept.b === youTubeLoop.b && kept.on === true,
      { sessionLoop, looped, kept, tools: await toolsNow() },
    );
    // The loop goes again: the steps after this one see the score's deck as before.
    if (await page.isVisible("#loop-clear")) await page.click("#loop-clear");
    await page.waitForTimeout(300);
  } else skip("The video keeps the session's loop as the score's YouTube recording", "step 10 kept no loop for the video");
  // The library keeps its search as typed: emptied for the steps after this one.
  await page.evaluate(() => {
    const search = document.querySelector("#library-search");
    search.value = "";
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });
});

// ── 15. The deck at six sizes on every source ───────────────────────────────────────────────────
const SIZES = [[1440, 900], [1366, 768], [961, 700], [820, 1180], [667, 375], [390, 844]];
async function sizes(label, kind, tag = "") {
  for (const [w, h] of SIZES) {
    await setSize(w, h);
    await page.waitForTimeout(300);
    await limits(`${label} ${w}×${h}`, kind);
    await shot(`sizes-${kind.replace(/ /g, "-")}${tag}-${w}x${h}`);
  }
  await setSize(...BASE);
}
// A session's deck with a loop too: Clear and the zoom join Loop, Tone and the trainer. Any loop
// the session kept is cleared first, so the plain deck is measured as before.
async function clearLoop() {
  if (await page.isVisible("#loop-clear")) await page.click("#loop-clear");
  await page.waitForTimeout(300);
}
async function withLoop(label, kind) {
  await blur();
  await page.click("#loop-toggle");
  const looped = await waitFor(() => !document.querySelector("#loop-clear").hidden && document.querySelector("#loop-toggle").getAttribute("aria-pressed") === "true", null, 10000);
  if (!looped) return skip(`${label} with a loop`, `no loop could be set (${await txt("#status")})`);
  await sizes(`${label} with a loop`, kind, "-loop");
  await clearLoop();
}
await step("15. The deck at six sizes on every source", async () => {
  await page.click("#source-synth");
  await page.waitForTimeout(400);
  await sizes("Score on Sounds", "score synth");
  await page.click("#source-youtube");
  await page.waitForTimeout(800);
  await sizes("Score on YouTube", "score youtube");
  await page.click("#source-recording");
  check("The demo's Recording comes back from this device", await recordingReady(SESSION_NAME), await state());
  await sizes("Score on Recording", "score recording");
  await libraryCategory("__recordings__");
  await page.click('#library-list .session-row[data-kind="recording"]:has-text("link-take")');
  await recordingReady("link-take.wav");
  check("Library > Recordings opens a recent recording session again", (await state()).scoreless, await state());
  await clearLoop();
  await sizes("Recording session", "session recording");
  await withLoop("Recording session", "session recording");
  await libraryCategory("__recordings__");
  await page.click('#library-list .session-row[data-kind="youtube"]');
  check("Library > Recordings opens a recent YouTube session again", await sessionShown("youtube"), await state());
  await page.waitForTimeout(800);
  // The session's own loop (step 10) comes back once the video is cued: it goes before the plain deck.
  if (youTubeLoop) await loopOn(30000);
  await clearLoop();
  await sizes("YouTube session", "session youtube");
  if (videoLoaded) await withLoop("YouTube session", "session youtube");
});

// ── 16. Recordings kept on this device: 60 MB a file, 200 MB in all, least recently used dropped ──
await step("16. Recordings kept on this device: 60 MB a file, 200 MB in all, least", async () => {
  // A 61 MB file (a short sound and a chunk readers skip) opens from the library's "Open an audio
  // file", but is too large to keep.
  await openLibrary();
  await page.click("#library-open-audio");
  const picker = await page.evaluate(() => window.__fileClicks.at(-1));
  await clearToasts();
  await page.evaluate((bytes) => window.__choose(window.__wav("huge-take.wav", 2, bytes)), 61 * MB);
  const huge = (await sessionShown("recording")) && (await recordingReady("huge-take.wav", 30000));
  await waitFor(() => document.querySelector("#recording-dock").dataset.kept === "too-large", null, 10000);
  const s = await state();
  check(
    "“Open an audio file” in the library opens an audio picker; a 61 MB file plays but is “Too large to keep (over 60 MB)”",
    /audio\/\*/.test(picker?.accept || "") && huge && s.kept === "too-large" && /Too large to keep \(over 60 MB\)/.test(s.recStatus),
    { accept: picker?.accept, kept: s.kept, status: s.recStatus },
  );

  // Fake recordings saved through the app's own store until it holds more than 200 MB: the least
  // recently used file goes, and only it.
  const source = readFileSync(join(root, "src", "practice", "recording-store.js"), "utf8").replace(/^export /gm, "");
  const result = await page.evaluate(async ({ source, MB }) => {
    const RecordingStore = new Function(source + "\nreturn RecordingStore;")();
    const store = new RecordingStore();
    const before = await store.list();
    const lru = [...before].sort((a, b) => a.used - b.used)[0];
    const usage = await store.usage();
    // Three of 50 MB, then one that takes the store 1000 bytes past its limit.
    const sizes = [50 * MB, 50 * MB, 50 * MB];
    sizes.push(usage.limit - usage.bytes - 150 * MB + 1000);
    const answers = [];
    for (const [i, size] of sizes.entries()) answers.push(await store.save(`rec:${size}:${1000 + i}`, new Blob([new Uint8Array(size)]), { name: `fake-${i + 1}.wav`, type: "audio/wav" }));
    const after = await store.usage();
    const kept = (await store.list()).map((r) => r.key);
    for (const [i, size] of sizes.entries()) await store.remove(`rec:${size}:${1000 + i}`);
    store.close();
    return { before: before.map((r) => ({ key: r.key, name: r.name, size: r.size })), lru: lru && { key: lru.key, name: lru.name }, usage, answers, after, kept, limit: usage.limit };
  }, { source, MB });
  const last = result.answers.at(-1);
  check(
    "Past 200 MB the store drops the least recently used recording, and only it",
    result.limit === 200 * MB && result.answers.every((a) => a.stored) && last.evicted?.length === 1 && last.evicted[0] === result.lru?.key && result.after.bytes <= 200 * MB && !result.kept.includes(result.lru?.key),
    { lru: result.lru, answers: result.answers, after: result.after },
  );
  report.notes.push({ store: result });

  // Library > Recordings says so, and the session opens all the same, asking for its file.
  await libraryCategory("__recordings__");
  const rows = await page.evaluate(() =>
    [...document.querySelectorAll("#library-list .session-row")].map((row) => ({ key: row.dataset.key, title: row.querySelector("strong").textContent, detail: row.querySelector("small").textContent })),
  );
  const dropped = rows.find((row) => row.key === result.lru?.key);
  const others = rows.filter((row) => row.key !== result.lru?.key && row.key.startsWith("rec:") && row.title !== "huge-take");
  check(
    "Recordings marks the dropped one “Not kept on this device”, and only the ones not kept",
    dropped && /Not kept on this device$/.test(dropped.detail) && others.length > 0 && others.every((row) => !/Not kept/.test(row.detail)),
    rows,
  );
  await clearToasts();
  await page.click(`#library-list .session-row[data-key="${result.lru?.key}"]`);
  const name = result.lru?.name;
  const relink = await waitFor((n) => document.querySelector("#recording-dock").dataset.state === "relink" && document.querySelector("#rec-pick")?.textContent.trim() === `Choose ${n} again`, name, 10000);
  await page.waitForTimeout(300);
  const all = await toasts();
  const r = await state();
  check(
    `Opened again, a session whose file is not kept asks “Choose ${name} again”, and the status line without the name`,
    relink && r.scoreless && all.includes(`Choose ${name} again: it isn’t kept on this device.`) && r.status === "Choose the recording again",
    { dock: r.dock, pick: r.recPick, toasts: all, status: r.status },
  );
  const recentNow = await json("openstand-recent");
  const lastNow = await json("openstand-session");
  check(
    "…and it is opened now: first among the recent sessions, and the one restored on start",
    recentNow?.[0]?.key === result.lru?.key && lastNow?.key === result.lru?.key,
    { first: recentNow?.[0]?.key, last: lastNow?.key, lru: result.lru?.key },
  );
  await shot("s07-relink");
  // The file chosen again plays, and is kept again.
  await page.click("#rec-pick");
  const asked = await page.evaluate(() => window.__fileClicks.at(-1));
  const file = name === "attach-take.wav" ? files.attach : name === "first-take.wav" ? files.first : name === SESSION_NAME ? files.session : null;
  if (!file) skip("The file chosen again", `no test file for ${name}`);
  else {
    await page.setInputFiles(asked?.id ? `#${asked.id}` : "#recording-file", file);
    const again = await recordingReady(name);
    await waitFor(() => document.querySelector("#recording-dock").dataset.kept === "true", null, 10000);
    check("The file chosen again plays in the session and is kept again", again && (await state()).kept === "true" && (await state()).scoreless, await state());
  }
});

// ── 16b. Two files of the same size and length are kept apart ────────────────────────────────────
await step("16b. Two files of the same size and length are kept apart", async () => {
  const open = async (name, hz) => {
    await openLibrary();
    await page.click("#library-open-audio");
    await page.evaluate(([n, f]) => window.__choose(window.__wav(n, 3, 0, f)), [name, hz]);
    const ready = (await sessionShown("recording")) && (await recordingReady(name, 20000));
    await waitFor(() => document.querySelector("#recording-dock").dataset.kept === "true", null, 10000);
    return ready;
  };
  const bass = await open("stem-bass.wav", 110);
  const mix = await open("stem-mix.wav", 880);
  const recent = (await json("openstand-recent")) || [];
  const stems = recent.filter((entry) => /^stem-/.test(entry.name));
  const source = readFileSync(join(root, "src", "practice", "recording-store.js"), "utf8").replace(/^export /gm, "");
  const kept = await page.evaluate(async (source) => {
    const RecordingStore = new Function(source + "\nreturn RecordingStore;")();
    const store = new RecordingStore();
    const list = (await store.list()).filter((record) => /^stem-/.test(record.name)).map((record) => ({ key: record.key, name: record.name, size: record.size }));
    store.close();
    return list;
  }, source);
  check(
    "Two files of the same size and length (stems of one project) are two recent sessions and two kept files",
    bass && mix && stems.length === 2 && stems[0].size === stems[1].size && stems[0].duration === stems[1].duration && stems[0].key !== stems[1].key &&
      kept.length === 2 && new Set(kept.map((record) => record.key)).size === 2 && kept.every((record) => stems.some((entry) => entry.key === record.key && entry.name === record.name)),
    { stems: stems.map((entry) => ({ key: entry.key, name: entry.name })), kept },
  );
  // The first one opened again is the first one.
  await libraryCategory("__recordings__");
  await page.click(`#library-list .session-row[data-key="${stems.find((entry) => entry.name === "stem-bass.wav")?.key}"]`);
  const again = await recordingReady("stem-bass.wav", 20000);
  await page.waitForTimeout(300);
  const s = await state();
  const last = await json("openstand-session");
  check(
    "Opened again from Library > Recordings, each stem comes back as itself, from this device",
    again && s.scoreless && s.kept === "true" && last?.name === "stem-bass.wav" && last?.key === stems.find((entry) => entry.name === "stem-bass.wav")?.key,
    { dock: s.dock, kept: s.kept, last },
  );
});

// ── 17. The last screen, and no page errors ─────────────────────────────────────────────────────
await shot("s08-end");
check("No page errors", pageErrors.length === 0, pageErrors.slice(0, 5));

// ── 18. The desktop app's command line ("Open with"): an audio file opens as a session ────────────
if (!phone) await step("18. Open with on the desktop: an audio file opens as a session", async () => {
  await closeApp(app);
  apps.length = 0;
  const second = await launch([files.argument]);
  apps.push(second);
  const page2 = await second.firstWindow();
  page2.on("pageerror", (e) => pageErrors.push("[open with] " + e.message));
  await second.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setAudioMuted(true));
  const opened = await page2
    .waitForFunction(
      () =>
        document.body.classList.contains("scoreless") &&
        document.querySelector("#recording-dock").dataset.state === "ready" &&
        document.querySelector("#rec-title").textContent === "opened-with.wav",
      null,
      { timeout: 40000, polling: 100 },
    )
    .then(() => true, () => false);
  const song = await page2.evaluate(() => document.querySelector("#song").textContent.trim()).catch(() => null);
  check("A WAV on the desktop app's command line (Open with) opens as a session without sheet music", opened && song === "opened-with", { song });
  check("No page errors with Open with", !pageErrors.some((e) => e.startsWith("[open with]")), pageErrors);
});

await finish();
