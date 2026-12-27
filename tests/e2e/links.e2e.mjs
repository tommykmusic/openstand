// End-to-end check of links in the built app: "Practice a new song" and its entry points, links by kind, audio
// files and downloads opening as the Recording, the desktop app's link routes, and who may call
// them. After `npm run build`:
//   node tests/e2e/links.e2e.mjs desktop [outDir]    1440×900 window, mouse
//   node tests/e2e/links.e2e.mjs mobile [outDir]     390×844 viewport, touch (and 390×480: keyboard up)
// APP_DIR may point at another app folder holding dist/ and desktop/. Electron's window is hidden and
// muted (tests/e2e/hidden-app.mjs); its profile, the generated WAV files, the screenshots and report.json
// go to outDir. A server on 127.0.0.1 serves the WAV files. Network: YouTube embeds and search only
// (Spotify and SoundCloud links are answered without reaching those sites). Exits 1 when a check fails.
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { colorScheme, hiddenAppDir } from "./hidden-launch.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const project = resolve(process.env.APP_DIR || root);
const require = createRequire(join(root, "package.json"));
const { _electron } = require("playwright-core");
const electronPath = require("electron");

const mode = process.argv[2] || "desktop";
const phone = mode === "mobile";
const out = resolve(process.argv[3] || join(tmpdir(), "openstand-links-" + mode));
mkdirSync(out, { recursive: true });
const report = { mode, checks: [], skipped: [], errors: [] };
const check = (name, pass, detail = "") => {
  report.checks.push({ name, pass: Boolean(pass), detail });
  console.log((pass ? "PASS " : "FAIL ") + name + (detail !== "" ? "  — " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : ""));
};
const skip = (name, why) => {
  report.skipped.push({ name, why });
  console.log("SKIP " + name + "  — " + why);
};

// ── Test audio and the local server ─────────────────────────────────────────────────────────────
function wav(seconds, rate = 22050, hz = 440) {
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
  for (let i = 0; i < samples; i++) data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 6000), 44 + i * 2);
  return data;
}
const tone = wav(8); // about 350 KB, sent in 16 KB steps: the progress shows
const long = wav(60); // 2.6 MB, sent slowly: there is time to cancel
writeFileSync(join(out, "tone.wav"), tone);
writeFileSync(join(out, "long.wav"), long);

const requests = [];
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
async function send(res, body, step, pause, entry) {
  for (let at = 0; at < body.length; at += step) {
    if (res.destroyed) return;
    res.write(body.subarray(at, at + step));
    entry.sent = Math.min(body.length, at + step);
    await sleep(pause);
  }
  res.end();
}
const server = createServer((req, res) => {
  const entry = { path: req.url, method: req.method, headers: req.headers, sent: 0, closedEarly: false };
  requests.push(entry);
  res.on("close", () => {
    entry.closedEarly = !res.writableFinished;
  });
  const path = req.url.split("?")[0];
  if (path === "/tone.wav") {
    res.writeHead(200, { "Content-Type": "audio/wav", "Content-Length": tone.length, "Set-Cookie": "openstand-test=1; Path=/" });
    return void send(res, tone, 16384, 50, entry);
  }
  if (path === "/long.wav") {
    res.writeHead(200, { "Content-Type": "audio/wav", "Content-Length": long.length });
    return void send(res, long, 8192, 120, entry);
  }
  if (path === "/tone-gz.wav") {
    // Compressed: the length the site gives is not the file's.
    const body = gzipSync(tone);
    res.writeHead(200, { "Content-Type": "audio/wav", "Content-Encoding": "gzip", "Content-Length": body.length });
    return void send(res, body, 16384, 30, entry);
  }
  if (path === "/to-tone.wav") {
    res.writeHead(302, { Location: "/tone.wav" });
    return void res.end();
  }
  if (path === "/page.mp3") {
    res.writeHead(200, { "Content-Type": "text/html" });
    return void res.end("<!doctype html><title>Not audio</title>");
  }
  if (path === "/huge.mp3") {
    res.writeHead(200, { "Content-Type": "audio/mpeg", "Content-Length": 200 * 1024 * 1024 });
    res.write(Buffer.alloc(1024));
    return; // held open until the proxy lets go
  }
  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("missing");
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const local = `http://127.0.0.1:${server.address().port}`;
const hits = (path) => requests.filter((r) => r.path.split("?")[0] === path);
const until = async (test, timeout = 8000) => {
  for (const end = Date.now() + timeout; Date.now() < end; await sleep(100)) if (test()) return true;
  return Boolean(test());
};

// ── The app, hidden and muted ───────────────────────────────────────────────────────────────────
const appFolder = hiddenAppDir(join(out, "app"), project);
const app = await _electron.launch({
  colorScheme,
  executablePath: electronPath,
  args: [appFolder, "--user-data-dir=" + mkdtempSync(join(out, "profile-")), "--autoplay-policy=no-user-gesture-required"],
  cwd: project,
  timeout: 60000,
});
let finished = false;
async function finish(code) {
  if (finished) return;
  finished = true;
  writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));
  const failed = report.checks.filter((c) => !c.pass);
  console.log(`\n${report.checks.length - failed.length}/${report.checks.length} checks passed; ${report.skipped.length} skipped; ${report.errors.length} page errors`);
  for (const e of report.errors.slice(0, 10)) console.log("  " + e);
  const child = app.process();
  await Promise.race([app.close().catch(() => {}), sleep(10000)]);
  if (child.exitCode === null) child.kill();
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

const page = await app.firstWindow();
page.on("console", (m) => {
  if (m.type() === "error" && !/Permissions policy violation/.test(m.text())) report.errors.push("[console] " + m.text());
});
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(e.message));
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setAudioMuted(true));
const hidden = await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  const [x, y] = win.getPosition();
  return { x, y, focused: win.isFocused(), muted: win.webContents.isAudioMuted() };
});
check("The test window is off-screen, unfocused and muted", hidden.x < -10000 && !hidden.focused && hidden.muted, hidden);
if (phone) {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(520, 900));
  await page.setViewportSize({ width: 390, height: 844 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
} else {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 900));
}
await page.waitForSelector(".engraving-measure", { timeout: 40000 });
await page.waitForTimeout(800);

// File pickers never open here: a click on a file input is recorded instead. Audio blobs are kept so
// the download's bytes can be checked.
await page.evaluate(() => {
  const click = HTMLInputElement.prototype.click;
  window.__fileClicks = [];
  HTMLInputElement.prototype.click = function () {
    if (this.type !== "file") return click.call(this);
    window.__fileClicks.push({ id: this.id, accept: this.accept });
    window.__lastFileInput = this;
  };
  // The app's /api/ requests, by path, and each YouTube search's words. While window.__holdSearch is
  // set, a YouTube search waits until window.__releaseSearch() fails every search held, as a network
  // error would.
  const nativeFetch = window.fetch;
  window.__apiCalls = [];
  window.__searchWords = [];
  window.__holdSearch = false;
  const held = [];
  window.__releaseSearch = () => held.splice(0).forEach((fail) => fail(new TypeError("Failed to fetch")));
  window.fetch = function (input, init) {
    const url = String(input?.url ?? input);
    if (/\/api\//.test(url)) window.__apiCalls.push(url.replace(/^[a-z]+:\/\/[^/]+/i, "").replace(/\?.*/, ""));
    if (/\/api\/youtube-search/.test(url)) {
      window.__searchWords.push(new URL(url, location.href).searchParams.get("q"));
      if (window.__holdSearch) return new Promise((_, fail) => held.push(fail));
    }
    return nativeFetch.call(this, input, init);
  };
  const NativeBlob = window.Blob;
  window.__audioBlobs = [];
  window.Blob = class extends NativeBlob {
    constructor(parts, options) {
      super(parts, options);
      if (String(options?.type || "").startsWith("audio/")) window.__audioBlobs.push(this);
    }
  };
});

const txt = (sel) => page.evaluate((s) => document.querySelector(s)?.textContent?.trim() ?? null, sel);
const shot = (name) => page.screenshot({ path: join(out, name + ".png") });
const dialogOpen = () => page.evaluate(() => document.querySelector("#dialog").open);
const dialogTitle = () => page.evaluate(() => (document.querySelector("#dialog").open ? document.querySelector("#dialog-title").textContent : null));
const waitFor = (fn, arg, timeout = 10000) => page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false);
const statusText = () => txt("#new-song-status");
const waitStatus = (re, timeout = 10000) => waitFor((src) => new RegExp(src).test(document.querySelector("#new-song-status")?.textContent || ""), re.source, timeout);
const waitToast = (re, timeout = 10000) => waitFor((src) => new RegExp(src).test(document.querySelector("#toast")?.textContent || ""), re.source, timeout);
const clearToast = () => page.evaluate(() => (document.querySelector("#toast").textContent = ""));
// The Recording dock's states as it draws them (empty, loading, ready, error): a file opens when the
// dock loads, then is ready with its name, on the Recording source.
await page.evaluate(() => {
  const dock = document.querySelector("#recording-dock");
  window.__dockStates = [];
  new MutationObserver(() => window.__dockStates.push(dock.dataset.state)).observe(dock, { attributes: true, attributeFilter: ["data-state"] });
});
const clearDockStates = () => page.evaluate(() => (window.__dockStates.length = 0));
const recordingOpened = (name, timeout = 15000) =>
  waitFor((n) => {
    const states = window.__dockStates;
    const loading = states.indexOf("loading");
    return loading >= 0 && states.indexOf("ready", loading) > loading && document.querySelector("#recording-dock").dataset.state === "ready" &&
      document.querySelector("#rec-title").textContent === n && document.querySelector("#source-recording").getAttribute("aria-pressed") === "true";
  }, name, timeout);
const dockNow = () =>
  page.evaluate(() => ({
    state: document.querySelector("#recording-dock").dataset.state,
    title: document.querySelector("#rec-title").textContent,
    status: document.querySelector("#rec-status").textContent,
    source: document.querySelector("#source-recording").getAttribute("aria-pressed"),
    toast: document.querySelector("#toast").textContent,
    states: [...new Set(window.__dockStates)],
  }));
async function closeDialog() {
  if (!(await dialogOpen())) return;
  await page.keyboard.press("Escape");
  await waitFor(() => !document.querySelector("#dialog").open, null, 5000);
}
async function chooserFrom(entry) {
  await closeDialog();
  if (entry === "top bar") await page.click(phone ? "#open" : "#new-song");
  else if (entry === "library") {
    if (await page.evaluate(() => document.querySelector("#library").hidden)) await page.click("#nav-library");
    await page.waitForSelector("#library-new-song", { state: "visible", timeout: 10000 });
    await page.click("#library-new-song");
  }
  return waitFor(() => document.querySelector("#dialog").open && document.querySelector("#dialog-title").textContent === "Practice a new song" && document.querySelector("#dialog-content .new-song"), null, 5000);
}
async function backToScore() {
  await closeDialog();
  if (!(await page.evaluate(() => document.querySelector("#library").hidden))) await page.click("#library-close");
  await waitFor(() => !document.querySelector("#room").hidden, null, 5000);
}
async function paste(text, field = "#new-song-link") {
  await page.fill(field, text);
  await page.press(field, "Enter");
}
const pickerState = () =>
  page.evaluate(() => ({
    title: document.querySelector("#dialog").open ? document.querySelector("#dialog-title").textContent : null,
    query: document.querySelector("#dialog-content .yt-picker input")?.value ?? null,
    // Words above the search, other than its own row and results (there should be none).
    extra: [...(document.querySelector("#dialog-content .yt-picker")?.children || [])].filter((e) => !e.matches(".yt-search-row, .yt-results")).length,
  }));
const waitPicker = (timeout = 25000) => waitFor(() => document.querySelector("#dialog").open && document.querySelector("#dialog-title").textContent === "Find on YouTube", null, timeout);
// The picker's first results (video ids from the thumbnails), or its message, once the search answers.
async function pickerResults(timeout = 25000) {
  await waitFor(() => document.querySelector("#dialog-content .yt-result-row, #dialog-content .yt-results .empty"), null, timeout);
  return page.evaluate(() => ({
    ids: [...document.querySelectorAll("#dialog-content .yt-result-row img")].map((img) => img.src.match(/\/vi\/([^/]+)\//)?.[1]).filter(Boolean),
    message: document.querySelector("#dialog-content .yt-results .empty")?.textContent ?? "",
  }));
}

// Sizes, names and room for the chooser's controls. min: the smallest target height.
async function chooserLayout(label) {
  const m = await page.evaluate(() => {
    const box = (e) => {
      const b = e.getBoundingClientRect();
      return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, width: b.width, height: b.height };
    };
    const named = (e) => Boolean(e.getAttribute("aria-label") || e.getAttribute("aria-labelledby") || e.labels?.length || e.textContent.trim());
    const controls = [...document.querySelectorAll("#dialog-content .new-song button, #dialog-content .new-song input")].filter((e) => e.getClientRects().length);
    const content = document.querySelector("#dialog-content");
    return {
      vw: innerWidth,
      vh: innerHeight,
      docW: document.documentElement.scrollWidth,
      docH: document.documentElement.scrollHeight,
      dialog: box(document.querySelector("#dialog")),
      contentOverflow: content.scrollWidth - content.clientWidth,
      controls: controls.map((e) => ({ name: e.getAttribute("aria-label") || e.labels?.[0]?.textContent || e.textContent.trim().slice(0, 28), named: named(e), ...box(e) })),
      status: document.querySelector("#new-song-status")?.getAttribute("role"),
      // Words that do not fit: a choice's lines (cut with "…") and the fields' hints (cut off).
      cut: (() => {
        const lines = [...document.querySelectorAll("#dialog-content .new-song-copy > *")].filter((e) => e.getClientRects().length && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent);
        const measure = document.createElement("canvas").getContext("2d");
        const hints = [...document.querySelectorAll("#dialog-content .new-song input[placeholder]")].filter((input) => {
          const css = getComputedStyle(input);
          measure.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
          return measure.measureText(input.placeholder).width > input.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
        }).map((input) => input.placeholder);
        return [...lines, ...hints];
      })(),
    };
  });
  check(`${label}: the chooser fits the screen, no sideways scroll`, m.dialog.left >= -0.5 && m.dialog.right <= m.vw + 0.5 && m.dialog.top >= -0.5 && m.dialog.bottom <= m.vh + 0.5 && m.docW <= m.vw + 1 && m.contentOverflow <= 1, { dialog: m.dialog, vw: m.vw, vh: m.vh, docW: m.docW, contentOverflow: m.contentOverflow });
  const min = phone ? 44 : 24;
  const small = m.controls.filter((c) => c.height < min - 0.5 || c.width < 24);
  check(`${label}: every chooser control is at least ${min} px tall`, m.controls.length >= 7 && small.length === 0, small.length ? small.map((c) => `${c.name} ${Math.round(c.width)}×${Math.round(c.height)}`) : `${m.controls.length} controls`);
  check(`${label}: every chooser control has a name; its status is a live region`, m.controls.every((c) => c.named) && m.status === "status", m.controls.filter((c) => !c.named).map((c) => c.name));
  check(`${label}: no words are cut off (the choices' lines, the fields' hints)`, m.cut.length === 0, m.cut);
}

// ── 1. The entry points ─────────────────────────────────────────────────────────────────────────
const bar = await page.evaluate(() => {
  const topbar = document.querySelector(".topbar");
  const button = document.querySelector("#new-song");
  const b = button.getBoundingClientRect();
  return {
    overflow: topbar.scrollWidth - topbar.clientWidth,
    newSong: button.getClientRects().length ? { label: button.textContent.trim(), name: button.getAttribute("aria-label"), w: Math.round(b.width), h: Math.round(b.height) } : null,
    open: document.querySelector("#open").getAttribute("aria-label"),
    scrollW: document.documentElement.scrollWidth,
    scrollH: document.documentElement.scrollHeight,
    vw: innerWidth,
    vh: innerHeight,
  };
});
if (phone)
  check("Phone top bar: no New song button; Open is named “Practice a new song”; nothing overflows", !bar.newSong && bar.open === "Practice a new song" && bar.overflow <= 0 && bar.scrollW <= bar.vw + 1, bar);
else
  check("Top bar: “New song” beside Library and Open, which still opens score files; nothing overflows", bar.newSong?.label === "New song" && bar.newSong.name === "Practice a new song" && /^Open score/.test(bar.open) && bar.overflow <= 0 && bar.scrollW <= bar.vw + 1, bar);
check("The practice view still fits one screen", bar.scrollW <= bar.vw + 1 && bar.scrollH <= bar.vh + 1, bar);

check(`The chooser opens from the top bar (${phone ? "Open" : "New song"})`, await chooserFrom("top bar"));
await shot("p2l-01-chooser");
await chooserLayout(phone ? "390×844" : "1440×900");
const choices = await page.evaluate(() =>
  [...document.querySelectorAll("#dialog-content .new-song-choice")].map((b) => document.getElementById(b.getAttribute("aria-labelledby"))?.textContent),
);
check("The chooser offers the library, a score file, an audio file, YouTube search and a link", choices.join("|") === "Choose from the library|Import a score|Open an audio file" && (await page.isVisible("#new-song-search")) && (await page.isVisible("#new-song-link")), choices);

if (!phone) {
  await closeDialog();
  await page.click("#open");
  const picked = await page.evaluate(() => window.__fileClicks.at(-1));
  check("Desktop: Open still opens the score file picker", picked?.id === "file" && !(await dialogOpen()), picked);
}

// Choose from the library
await chooserFrom("top bar");
await page.click('.new-song-choice[data-choice="library"]');
await waitFor(() => !document.querySelector("#library").hidden, null, 5000);
check("“Choose from the library” closes the chooser and shows the library", !(await dialogOpen()) && !(await page.evaluate(() => document.querySelector("#library").hidden)));

// The library's own row, above the scores once they are listed
await waitFor(() => document.querySelector("#library-list .library-row"), null, 20000);
const row = await page.evaluate(() => {
  const b = document.querySelector("#library-new-song").getBoundingClientRect();
  const first = document.querySelector("#library-list .library-row");
  const line = document.querySelector("#library-new-song small");
  return { w: Math.round(b.width), h: Math.round(b.height), scores: Boolean(first), aboveList: Boolean(first) && b.bottom <= first.getBoundingClientRect().top, text: document.querySelector("#library-new-song strong").textContent, lineCut: line.scrollWidth > line.clientWidth + 1 };
});
check("The library's first row is “Practice a new song”, above the scores; its line is not cut off", row.text === "Practice a new song" && row.aboveList && !row.lineCut && row.h >= (phone ? 44 : 24), row);
await shot("p2l-02-library-row");
check("The chooser opens from the library's row", await chooserFrom("library"));
await closeDialog();

// No results: the same words on YouTube
const words = "zqxw OpenStand no such song";
await page.fill("#library-search", words);
const offered = await waitFor(() => document.querySelector("#library-youtube-offer"), null, 5000);
const offer = await txt("#library-youtube-offer");
check("No scores match: the library offers “Search YouTube for …” with the words", offered && offer === `Search YouTube for “${words}”`, offer);
await shot("p2l-03-library-no-results");
// Its search is held in the page and let go once the YouTube search is closed: it ends there, with no
// network, and leaves no search running (or retried) into the checks below.
await page.evaluate(() => (window.__holdSearch = true));
await page.click("#library-youtube-offer");
await waitPicker(5000);
const offerPicker = await pickerState();
// The request waits for the app's token first: once it has reached the hold, letting go ends it.
const offerHeld = await waitFor((w) => window.__searchWords.includes(w), words, 5000);
check("…which opens the YouTube search with those words", offerPicker.title === "Find on YouTube" && offerPicker.query === words && offerHeld, { ...offerPicker, offerHeld });
await closeDialog();
await page.evaluate(() => {
  window.__holdSearch = false;
  window.__releaseSearch();
});
await page.fill("#library-search", "");
await backToScore();

// ── 2. The chooser's own choices ────────────────────────────────────────────────────────────────
await chooserFrom("top bar");
await page.click('.new-song-choice[data-choice="score"]');
const scorePick = await page.evaluate(() => window.__fileClicks.at(-1));
check("“Import a score” opens the score file picker", scorePick?.id === "file" && !(await dialogOpen()), scorePick);

await chooserFrom("top bar");
await clearToast();
await clearDockStates();
await page.click('.new-song-choice[data-choice="audio"]');
const audioPick = await page.evaluate(() => window.__fileClicks.at(-1));
// A one-second WAV, chosen in the picker.
await page.evaluate((b64) => {
  const input = window.__lastFileInput;
  const files = new DataTransfer();
  files.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], "take.wav", { type: "audio/wav" }));
  input.files = files.files;
  input.dispatchEvent(new Event("change"));
}, wav(1).toString("base64"));
const tookFile = await recordingOpened("take.wav");
const took = await dockNow();
check("“Open an audio file” opens an audio file picker, and the file opens as the Recording (openAudioFile, attach: false: no “Playing along with” toast)",
  /audio\/\*/.test(audioPick?.accept || "") && tookFile && took.status.startsWith("0:01") && !/Playing along with/.test(took.toast) && !(await dialogOpen()), { accept: audioPick?.accept, ...took });
const toastRole = await page.evaluate(() => document.querySelector("#toast").getAttribute("role"));
check("…and the app’s live region says so: “take.wav” is ready to play.",
  took.toast === "“take.wav” is ready to play." && toastRole === "status", { toast: took.toast, role: toastRole });
await shot("p2l-04a-audio-file-opened");

// Esc in Search YouTube closes the chooser at once, as in the link field (no first Esc that only
// clears the words).
await chooserFrom("top bar");
await page.fill("#new-song-search", "Kyriaki");
await page.press("#new-song-search", "Escape");
check("Esc in Search YouTube closes the chooser at once, words and all", await waitFor(() => !document.querySelector("#dialog").open, null, 2000));

// A double click on Search YouTube's button, its clicks 250 ms apart like a double tap, opens the
// YouTube search once and leaves it open. Its second click lands where the button was: on the desktop
// and at 390×844 that is the backdrop, below the box the YouTube search has while it searches, right
// after the search replaced the chooser (dialogChangedAt in src/main.js). The search is held in the
// page (it fails only when the test lets it go, after this check), so no result is drawn between the
// clicks. The words are typed at a person's pace, so the chooser opened well over half a second
// (DIALOG_SETTLE_MS) before the double click.
await chooserFrom("top bar");
await page.locator("#new-song-search").pressSequentially("Kyriaki", { delay: 120 });
const searchAt = await page.evaluate(() => {
  const r = document.querySelector('.new-song-field:has(#new-song-search) button[type="submit"]').getBoundingClientRect();
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
});
const searchesBefore = await page.evaluate(() => {
  window.__holdSearch = true;
  return window.__searchWords.length;
});
await page.mouse.click(searchAt.x, searchAt.y);
await sleep(250);
await page.mouse.click(searchAt.x, searchAt.y);
// The box the second click met, read after it, so that nothing slows the pair: with the search held it
// stays put while the dialog is open, and a dialog the second click closed has none.
const searchBox = await page.evaluate(() => {
  const d = document.querySelector("#dialog");
  if (!d.open) return null;
  const r = d.getBoundingClientRect();
  return { left: r.left, right: r.right, top: Math.round(r.top), bottom: Math.round(r.bottom) };
});
await sleep(600);
// The searches for the words typed. Any other is listed with its words (a search still running from
// before would show there).
const searchedTwice = await page.evaluate((from) => ({
  title: document.querySelector("#dialog").open ? document.querySelector("#dialog-title").textContent : null,
  searches: window.__searchWords.slice(from).filter((q) => q === "Kyriaki").length,
  others: window.__searchWords.slice(from).filter((q) => q !== "Kyriaki"),
}), searchesBefore);
const landedOutside = Boolean(searchBox) &&
  (searchAt.x < searchBox.left || searchAt.x > searchBox.right || searchAt.y < searchBox.top || searchAt.y > searchBox.bottom);
check(
  "A double click on Search YouTube’s button leaves the YouTube search open (its second click outside it), with one search",
  landedOutside && searchedTwice.title === "Find on YouTube" && searchedTwice.searches === 1,
  { ...searchedTwice, at: searchAt, box: searchBox, outside: landedOutside },
);
// The second click of a double click (detail 2) on a YouTube result picks nothing: with words already
// searched, New song's Search draws the results at once, under that second click. Here the held search is
// let go (it fails, and the YouTube search says so), a YouTube link in its own field gives one result at
// once (no network), and a click with detail 2 lands on it.
await page.evaluate(() => window.__releaseSearch());
const searchEnded =
  searchedTwice.title === "Find on YouTube" &&
  (await waitFor(() => document.querySelector("#dialog-content .yt-search-row button")?.disabled === false, null, 3000));
if (searchEnded) {
  await page.fill("#dialog-content .yt-search-row input", "https://www.youtube.com/watch?v=jNQXAC9IVRw");
  await page.press("#dialog-content .yt-search-row input", "Enter");
  await waitFor(() => document.querySelector("#dialog-content .yt-result-row"), null, 3000);
  const rowAt = await page.evaluate(() => {
    const row = document.querySelector("#dialog-content .yt-result-row");
    if (!row) return null; // the check below fails with no row, and the run goes on
    window.__rowClicks = [];
    document.addEventListener("click", (e) => e.target.closest?.(".yt-result-row") && window.__rowClicks.push(e.detail), true);
    const r = row.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  if (rowAt) {
    await page.mouse.move(rowAt.x, rowAt.y);
    await page.mouse.down({ clickCount: 2 });
    await page.mouse.up({ clickCount: 2 });
    await sleep(400);
  }
}
const unpicked = await page.evaluate(() => ({
  title: document.querySelector("#dialog").open ? document.querySelector("#dialog-title").textContent : null,
  rows: document.querySelectorAll("#dialog-content .yt-result-row").length,
  rowClicks: (window.__rowClicks || []).join(), // the details of the clicks that reached a result
}));
check(
  "The second click of a double click on a YouTube result picks nothing: the YouTube search stays open",
  unpicked.rowClicks === "2" && unpicked.title === "Find on YouTube" && unpicked.rows === 1,
  unpicked,
);
await closeDialog();
await page.evaluate(() => (window.__holdSearch = false));

// Words, and links that are refused or not one video
await chooserFrom("top bar");
await page.click('.new-song-field:has(#new-song-search) button[type="submit"]');
check("An empty search asks for words", await waitStatus(/Type a song title or artist\./, 3000), await statusText());
await paste("javascript:alert(1)");
check("A javascript: link is refused with a reason", await waitStatus(/OpenStand opens only web links/, 3000), await statusText());
await paste("https://www.youtube.com/@SomeChannel");
check("A YouTube page that isn’t one video says so", await waitStatus(/That YouTube page isn’t one video/, 3000), await statusText());
await shot("p2l-04-chooser-message");

// ── 3. YouTube: a search, a result, a link with a start time ────────────────────────────────────
await paste("Tsitsanis Synnefiasmeni Kyriaki", "#new-song-search");
await waitPicker(5000);
const searched = await pickerState();
check("Search YouTube opens the YouTube search with the words, and nothing above it", searched.title === "Find on YouTube" && searched.query === "Tsitsanis Synnefiasmeni Kyriaki" && searched.extra === 0, searched);
const handedOver = await page.evaluate(() => ({ focus: document.activeElement?.id || document.activeElement?.tagName, inDialog: document.querySelector("#dialog").contains(document.activeElement) }));
check("Focus moves with the dialog to the YouTube search’s title, not to the page", handedOver.focus === "dialog-title" && handedOver.inDialog, handedOver);
const results = await pickerResults();
await shot("p2l-05-find-on-youtube");
const playerVideoId = () => page.evaluate(() => { try { return window.YT.get("yt-mount-frame").getVideoData().video_id || null; } catch { return null; } });
const playerTime = () => page.evaluate(() => { try { return window.YT.get("yt-mount-frame").getCurrentTime(); } catch { return -1; } });
let linkVideo = "jNQXAC9IVRw";
if (!results.ids.length) skip("A YouTube search result opens in the dock", `the search found nothing here: ${results.message}`);
else {
  linkVideo = results.ids[1] || results.ids[0];
  await page.click("#dialog-content .yt-result-row");
  const shown = await waitFor((id) => document.querySelector("#yt-candidates")?.value === id && !document.querySelector("#youtube-dock").hidden, results.ids[0], 10000);
  const saved = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("openstand-yt:")));
  check("A search result opens in the YouTube dock, not saved as the score’s recording", shown && !(await dialogOpen()) && saved.length === 0, { id: results.ids[0], saved });
}

await chooserFrom("top bar");
const start = 30;
await paste(`https://youtu.be/${linkVideo}?t=${start}`);
const docked = await waitFor((id) => document.querySelector("#yt-candidates")?.value === id && !document.querySelector("#youtube-dock").hidden && !document.querySelector("#youtube-dock").classList.contains("yt-empty"), linkVideo, 10000);
const source = await page.getAttribute("#source-youtube", "aria-pressed");
check("A YouTube link opens the video: the source switches to YouTube and the dock shows it", docked && source === "true" && !(await dialogOpen()), { linkVideo, source });
const loaded = await waitFor((id) => { try { return window.YT.get("yt-mount-frame").getVideoData().video_id === id; } catch { return false; } }, linkVideo, 30000);
const reachedStart = loaded && (await waitFor((t) => { try { return window.YT.get("yt-mount-frame").getCurrentTime() >= t - 1; } catch { return false; } }, start, 30000));
if (!loaded) skip("The link’s start time", `YouTube did not load ${linkVideo} here (player ${await playerVideoId()}, status “${await txt("#yt-status")}”)`);
else check(`…and plays it from the link’s start time (${start} s)`, reachedStart, { time: await playerTime(), status: await txt("#yt-status") });
const frameBox = await page.evaluate(() => {
  const f = document.querySelector("#yt-mount iframe");
  const b = f?.getBoundingClientRect();
  return b ? { w: Math.round(b.width), h: Math.round(b.height) } : null;
});
check("The YouTube player is at least 200×200", frameBox && frameBox.w >= 199.5 && frameBox.h >= 199.5, frameBox);
await shot("p2l-06-youtube-link");

// ── 4. Only OpenStand's page may use the link routes ──────────────────────────────────────────────
const before = requests.length;
const probe = async (list) =>
  Promise.all(
    list.map(async (u) => {
      const route = u.replace(/\?.*/, "") + (/[?&]token=/.test(u) ? " (guessed token)" : "");
      try {
        const r = await fetch(u);
        return { route, status: r.status };
      } catch (e) {
        return { route, error: String(e?.message || e).slice(0, 80) };
      }
    }),
  );
const apiUrls = [
  `openstand://practice/api/fetch-audio?url=${encodeURIComponent(local + "/tone.wav")}`,
  `openstand://practice/api/fetch-audio?url=${encodeURIComponent(local + "/tone.wav")}&token=guess`,
  "openstand://practice/api/youtube-search?q=kyriaki",
];
const fromPage = await page.evaluate(probe, apiUrls);
check("Without the launch token even OpenStand’s page is refused (403) by every /api/ route", fromPage.every((r) => r.status === 403), fromPage);
// No streaming service is looked up: with the token, /api/oembed is not there (404).
const oembedGone = await page.evaluate(async () => {
  const token = await window.openstand.apiToken();
  const r = await fetch(`openstand://practice/api/oembed?url=${encodeURIComponent("https://soundcloud.com/forss/flickermood")}&token=${encodeURIComponent(token)}`);
  return { tokenLength: token.length, status: r.status, body: await r.json().catch(() => null) };
});
check("The oEmbed route is gone: with the launch token /api/oembed answers 404", oembedGone.tokenLength > 20 && oembedGone.status === 404 && oembedGone.body?.error === "not-found", oembedGone);
const ytFrame = page.frames().find((f) => /youtube(-nocookie)?\.com\/embed\//.test(f.url()));
if (!ytFrame) skip("The YouTube frame cannot use the link routes", "no YouTube frame loaded");
else {
  const fromFrame = await ytFrame.evaluate(probe, apiUrls).catch((e) => [{ error: String(e) }]);
  const bridge = await ytFrame.evaluate(() => typeof window.openstand).catch(() => "unreachable");
  check("A page in the YouTube frame’s origin cannot use the link routes (refused, no request reaches the site) and has no token bridge",
    fromFrame.every((r) => r.error || r.status === 403) && bridge === "undefined", { fromFrame, bridge });
}
await sleep(500);
check("No refused request reached the local server", requests.length === before, requests.slice(before).map((r) => r.path));

// ── 5. Spotify, SoundCloud and other sites: one plain line, then the empty YouTube search ────────
// Nothing is looked up (no /api/ request), nothing is filled in from the link, no YouTube search
// opens and no page is offered; focus goes to the empty Search YouTube field. typed: words typed in
// Search YouTube first (they go too: the field is left empty).
async function cannotOpen(text, field, site, typed = "") {
  await chooserFrom("top bar");
  await page.evaluate(() => (window.__apiCalls.length = 0));
  if (typed) await page.fill("#new-song-search", typed);
  await paste(text, field);
  const said = await waitStatus(new RegExp(`^OpenStand can’t open audio from ${site.replace(/\./g, "\\.")}\\.$`), 3000);
  await sleep(400); // anything that would follow (a lookup, a search) has had time to start
  return {
    said,
    ...(await page.evaluate(() => ({
      status: document.querySelector("#new-song-status").textContent,
      title: document.querySelector("#dialog-title").textContent,
      search: document.querySelector("#new-song-search").value,
      focus: document.activeElement?.id || "",
      links: document.querySelectorAll("#new-song-status a").length,
      api: [...window.__apiCalls],
    }))),
  };
}
const plainLine = (r) => r.said && r.title === "Practice a new song" && r.search === "" && r.focus === "new-song-search" && r.links === 0 && r.api.length === 0;
const spotify = await cannotOpen("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", "#new-song-link", "open.spotify.com");
check("A Spotify link: “OpenStand can’t open audio from open.spotify.com.”, then the empty Search YouTube field; nothing looked up", plainLine(spotify), spotify);
await shot("p2l-07-spotify");
const soundCloud = await cannotOpen("https://soundcloud.com/forss/flickermood", "#new-song-link", "soundcloud.com");
check("A SoundCloud link: the same line for soundcloud.com, no “Open on SoundCloud”", plainLine(soundCloud), soundCloud);
await shot("p2l-08-soundcloud");
const uri = await cannotOpen("spotify:track:4uLU6hMCjMI75M1A2tKUQC", "#new-song-link", "Spotify");
check("A spotify: link: the same line, naming Spotify", plainLine(uri), uri);
const oldUri = await cannotOpen("spotify:user:spotify:playlist:37i9dQZF1DXcBWIGoYBM5M", "#new-song-link", "Spotify");
check("An older spotify:user:…:playlist:… link: the same line, naming Spotify (no YouTube search for it)", plainLine(oldUri), oldUri);
const appLink = await cannotOpen("soundcloud://sounds:123456", "#new-song-link", "SoundCloud");
check("A soundcloud:// app link: the same line, naming SoundCloud (not the web-links-only refusal)", plainLine(appLink), appLink);
const typedFirst = await cannotOpen("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", "#new-song-link", "open.spotify.com", "Tsitsanis");
check("Words typed in Search YouTube before such a link: the line, and the field is left empty", plainLine(typedFirst), typedFirst);
const shared = await cannotOpen("Listen to Kyriaki by Tsitsanis on #SoundCloud https://on.soundcloud.com/AbC123xyz", "#new-song-search", "on.soundcloud.com");
check("A share message pasted into Search YouTube: the same line, and the field is emptied, not searched", plainLine(shared), shared);
const other = await cannotOpen("https://music.apple.com/gr/album/synnefiasmeni-kyriaki/1440830493", "#new-song-link", "music.apple.com");
check("Another site: the same line, and no search from the title in its link", plainLine(other), other);
await closeDialog();

// ── 6. Audio links: download with progress, Cancel, and the proxy's rules ───────────────────────
await chooserFrom("top bar");
await clearToast();
await clearDockStates();
await page.evaluate(() => (window.__audioBlobs.length = 0));
await paste(`${local}/tone.wav`);
const progressed = await waitFor(() => {
  const p = document.querySelector("#new-song-progress");
  const bar = p?.querySelector("progress");
  return p && !p.hidden && bar.value > 0 && bar.value < bar.max && /Downloading [\d.,]+ of [\d.,]+ MB/.test(p.textContent);
}, null, 10000);
await shot("p2l-09-download-progress");
const progressText = await txt("#new-song-progress-text");
const toneOpened = await recordingOpened("tone.wav");
const toneDock = await dockNow();
const blob = await page.evaluate(async () => {
  const b = window.__audioBlobs.at(-1);
  return b ? { size: b.size, type: b.type, head: new TextDecoder().decode(await b.slice(0, 4).arrayBuffer()) } : null;
});
check("A direct audio link downloads through the proxy with progress, then opens as the Recording, named tone.wav",
  progressed && toneOpened && toneDock.status.startsWith("0:08") && blob?.size === tone.length && blob.type === "audio/wav" && blob.head === "RIFF" && !(await dialogOpen()),
  { progressText, blob, expected: tone.length, dock: toneDock });
check("…announced in the live region as “tone.wav” is ready to play. (no “Playing along with”)", toneDock.toast === "“tone.wav” is ready to play.", { toast: toneDock.toast });
const asked = hits("/tone.wav").at(-1);
check("The proxy asks as OpenStand: GET, User-Agent “OpenStand”, no cookies, referrer, origin or language of the user’s",
  asked?.method === "GET" && asked.headers["user-agent"] === "OpenStand" && !asked.headers.cookie && !asked.headers.referer && !asked.headers.origin &&
    asked.headers["accept-language"] === "*", asked?.headers);
await shot("p2l-10-download-done");

await chooserFrom("top bar");
await clearToast();
await clearDockStates();
await paste(`${local}/to-tone.wav`);
const redirected = await recordingOpened("tone.wav"); // the name of the file the link led to
const secondAsk = hits("/tone.wav").at(-1);
check("A redirect is followed (checked again), and the site’s cookie is never sent back", redirected && secondAsk !== asked && !secondAsk?.headers.cookie, { headers: secondAsk?.headers, dock: await dockNow() });

await chooserFrom("top bar");
await clearToast();
await clearDockStates();
await page.evaluate(() => (window.__audioBlobs.length = 0));
await paste(`${local}/tone-gz.wav`);
const unzipped = await recordingOpened("tone-gz.wav");
const gzBlob = await page.evaluate(() => {
  const b = window.__audioBlobs.at(-1);
  return b ? { size: b.size, type: b.type } : null;
});
check("A site that compresses the file (gzip): it arrives whole, not “cut off”, and opens", unzipped && gzBlob?.size === tone.length && gzBlob.type === "audio/wav",
  { gzBlob, expected: tone.length, status: unzipped ? "" : await statusText(), dock: await dockNow() });

await chooserFrom("top bar");
await paste(`${local}/long.wav`);
const longStarted = await waitFor(() => document.querySelector("#new-song-progress progress")?.value > 0, null, 10000);
await shot("p2l-11a-download-long");
await page.click("#new-song-progress button");
const cancelledHere = await waitStatus(/^Download canceled\.$/, 3000);
await shot("p2l-11b-download-cancelled");
const cancelledThere = await until(() => hits("/long.wav").at(-1)?.closedEarly, 10000);
await sleep(600);
check("Cancel stops the download: the chooser says so and the site sees the connection closed early",
  longStarted && cancelledHere && cancelledThere && (await page.evaluate(() => document.querySelector("#new-song-progress").hidden)), { sent: hits("/long.wav").at(-1)?.sent, of: long.length });

await paste(`${local}/long.wav`);
const againStarted = await waitFor(() => document.querySelector("#new-song-progress progress")?.value > 0, null, 10000);
// Words that start nothing (an empty search, a refused link) only say why: the download goes on.
await page.fill("#new-song-search", "");
await page.press("#new-song-search", "Enter");
const askedForWords = await waitStatus(/^Type a song title or artist\.$/, 3000);
await paste("javascript:alert(1)");
const refusedLink = await waitStatus(/OpenStand opens only web links/, 3000);
await sleep(500);
const goesOn = await page.evaluate(() => !document.querySelector("#new-song-progress").hidden && document.querySelector("#new-song-progress progress").value > 0);
check("An empty search or a refused link while a download runs says why, and the download goes on",
  againStarted && askedForWords && refusedLink && goesOn && !hits("/long.wav").at(-1)?.closedEarly, { sent: hits("/long.wav").at(-1)?.sent, status: await statusText() });
await shot("p2l-11c-download-goes-on");
await clearToast();
await clearDockStates();
await closeDialog();
const closedThere = await until(() => hits("/long.wav").at(-1)?.closedEarly && hits("/long.wav").length >= 2, 10000);
await sleep(800);
const afterClose = await dockNow();
check("Closing the chooser stops its download too, and nothing opens afterwards",
  againStarted && closedThere && !afterClose.toast && !afterClose.states.includes("loading") && afterClose.title !== "long.wav", { sent: hits("/long.wav").at(-1)?.sent, dock: afterClose });

await chooserFrom("top bar");
await paste(`${local}/page.mp3`);
check("A link to a web page named .mp3 is refused: not audio", await waitStatus(/^That link doesn’t lead to an audio file\.$/, 10000), await statusText());
await paste(`${local}/huge.mp3`);
check("A file over 150 MB is refused with a clear message", await waitStatus(/^The file is larger than 150 MB, the most OpenStand downloads\.$/, 10000), await statusText());
await paste(`${local}/missing.mp3`);
check("A missing file says what the site answered", await waitStatus(/^The site answered with an error \(404\)\.$/, 10000), await statusText());
await shot("p2l-12-download-refused");
await closeDialog();

// ── 7. A phone with its keyboard up ─────────────────────────────────────────────────────────────
if (phone) {
  await page.setViewportSize({ width: 390, height: 480 });
  await page.waitForTimeout(300);
  await chooserFrom("top bar");
  await page.focus("#new-song-link");
  await page.waitForTimeout(400);
  const typing = async () =>
    page.evaluate(() => {
      const box = (s) => {
        const b = document.querySelector(s).getBoundingClientRect();
        return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right) };
      };
      return {
        vw: innerWidth,
        vh: innerHeight,
        docW: document.documentElement.scrollWidth,
        content: box("#dialog-content"),
        dialog: box("#dialog"),
        input: box("#new-song-link"),
        search: box("#new-song-search"),
        open: box('.new-song-field:has(#new-song-link) button[type="submit"]'),
        status: document.querySelector("#new-song-status").textContent ? box("#new-song-status") : null,
      };
    });
  const shown = (m, b) => b && b.top >= m.content.top - 1 && b.bottom <= m.content.bottom + 1 && b.bottom <= m.vh + 1 && b.right <= m.vw + 1;
  const up = await typing();
  check("Keyboard up (390×480): the chooser fits, and the link field and Open stay in view", up.dialog.top >= 0 && up.dialog.bottom <= up.vh + 1 && up.docW <= up.vw + 1 && shown(up, up.input) && shown(up, up.open), up);
  await paste("ftp://example.com/song.mp3");
  await waitStatus(/OpenStand opens only web links/, 3000);
  await page.waitForTimeout(300);
  const said = await typing();
  check("Keyboard up: what the chooser says stays in view with the field", shown(said, said.status) && shown(said, said.input), said);
  await shot("p2l-13-keyboard-up");
  // A Spotify link: the line and the Search YouTube field it hands over to stay in view.
  await paste("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC");
  await waitStatus(/^OpenStand can’t open audio from open\.spotify\.com\.$/, 3000);
  await page.waitForTimeout(300);
  const handed = await typing();
  const searchFocused = await page.evaluate(() => document.activeElement?.id === "new-song-search");
  check("Keyboard up: a Spotify link's line stays in view with the Search YouTube field, which has focus", shown(handed, handed.status) && shown(handed, handed.search) && searchFocused, { ...handed, searchFocused });
  await shot("p2l-14-keyboard-up-spotify");
  await closeDialog();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
}

check("No uncaught errors on the page", pageErrors.length === 0, pageErrors.slice(0, 5));
await finish();
