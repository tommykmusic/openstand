// End-to-end check of the keyboard in the built app: the same keys on every source, with sheet music
// and without. Every binding on Sounds, YouTube and Recording with the
// demo score and in a YouTube and a Recording session without sheet music, checked by what it does;
// held keys (steps, speed, key, volume and zoom repeat, toggles do not); other keyboards (a Greek λ is
// L, AZERTY's Shift digits and Ctrl+&, AltGr symbols), Caps Lock and an input method composing; keys
// left to text fields, the library and dialogs; only the app's own Ctrl chords taken; Esc closing a
// popover or leaving focus mode first; the sync keys (T, Enter, Backspace, Esc) with the focus on the
// sync bar, a loop grip, the timeline, a measure, a deck dropdown, a Tone slider and the BPM field;
// the "?" sheet (its rows, what does not work here and why, Esc giving the focus back, its fit at
// 390×844 and 667×375, on phones at 360×780, 340×720 and 568×320 too) and the Practice guide's link
// to it; the key hints in the controls' tooltips and aria-keyshortcuts, and the phone's layout with them;
// on desktop, Tab through the deck by its rows and out of the open speed presets (1280×800).
// After `npm run build`:
//   node tests/e2e/keys.e2e.mjs desktop [outDir]    1440×900 window, mouse
//   node tests/e2e/keys.e2e.mjs mobile [outDir]     390×844 viewport, touch (a phone with a keyboard)
// APP_DIR may point at another app folder holding dist/ and desktop/. Electron's window is hidden and
// muted (tests/e2e/hidden-app.mjs); its profile, the WAV files written at run time, the screenshots and
// report.json go to outDir. Network: YouTube only; the checks that need a video are skipped without
// it. Exits 1 when a check fails.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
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
// The map itself (src/keyboard.js): each control's key hint and each row of the sheet with its note,
// as they should be in a context.
const { CONTROL_KEYS, SHORTCUT_SHEET, keyHint, sheetNote } = await import(pathToFileURL(join(root, "src", "keyboard.js")).href);

const mode = process.argv[2] || "desktop";
const phone = mode === "mobile";
const out = resolve(process.argv[3] || join(tmpdir(), "openstand-keys-" + mode));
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
const near = (a, b, tolerance) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tolerance;

// ── Test audio, written at run time ─────────────────────────────────────────────────────────────
// level(t): the sample at t seconds, from −1 to 1. Mono, 16 bit, 22050 Hz.
function writeWav(path, seconds, level) {
  const rate = 22050;
  const frames = Math.round(seconds * rate);
  const data = Buffer.alloc(44 + frames * 2);
  data.write("RIFF", 0);
  data.writeUInt32LE(36 + frames * 2, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i++) data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, level(i / rate))) * 32767), 44 + i * 2);
  writeFileSync(path, data);
}
// The demo's Recording: a click track at 100 BPM in 4/4 after a 1.5 s intro, one measure of the
// demo's 16 every 2.4 s, the downbeats higher (as tests/e2e/sync.e2e.mjs has it).
const BEAT = 0.6;
const INTRO = 1.5;
const BARS = 16;
const BAR = 4 * BEAT;
const CLICK_SECONDS = INTRO + BARS * BAR + 1.1; // 41.0
const downbeat = (bar) => INTRO + bar * BAR; // bar: 0-based
const clickWav = join(out, "keys click 100bpm.wav");
writeWav(clickWav, CLICK_SECONDS, (t) => {
  if (t < INTRO) return 0;
  const beat = Math.floor((t - INTRO) / BEAT + 1e-9);
  if (beat >= BARS * 4) return 0;
  const since = t - INTRO - beat * BEAT;
  const accent = beat % 4 === 0;
  const length = accent ? 0.05 : 0.03;
  if (since > length) return 0;
  return Math.sin(2 * Math.PI * (accent ? 1760 : 880) * since) * (1 - since / length) * (accent ? 0.8 : 0.5);
});
// A Recording session's file: 12 s of a quiet A.
const SESSION_SECONDS = 12;
const sessionWav = join(out, "keys session take.wav");
writeWav(sessionWav, SESSION_SECONDS, (t) => Math.sin(2 * Math.PI * 220 * t) * 0.25);
const VIDEO = "jNQXAC9IVRw"; // 19 s

// ── The app, hidden and muted ───────────────────────────────────────────────────────────────────
const appFolder = hiddenAppDir(join(out, "app"), project);
const app = await _electron.launch({
  colorScheme,
  executablePath: electronPath,
  args: [appFolder, "--user-data-dir=" + mkdtempSync(join(out, "profile-")), "--autoplay-policy=no-user-gesture-required"],
  cwd: project,
  timeout: 60000,
});
const pageErrors = [];
let finished = false;
async function finish(code) {
  if (finished) return;
  finished = true;
  writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));
  const failed = report.checks.filter((c) => !c.pass);
  console.log(`\n${report.checks.length - failed.length}/${report.checks.length} checks passed; ${report.skipped.length} skipped; ${pageErrors.length} page errors`);
  for (const e of pageErrors.slice(0, 10)) console.log("  " + e);
  const child = app.process();
  await Promise.race([app.close().catch(() => {}), sleep(10000)]);
  if (child.exitCode === null) child.kill();
  process.exit(code ?? (failed.length ? 1 : 0));
}
// Whatever happens, the run ends, and Electron with it.
setTimeout(() => {
  report.errors.push("hard timeout (15 min)");
  check("The run finished in time", false);
  void finish(1);
}, 15 * 60 * 1000).unref();
process.on("unhandledRejection", (error) => {
  report.errors.push("unhandled: " + (error?.stack || error));
  check("The run itself raised no error", false, String(error?.message || error));
  void finish(1);
});

const page = await app.firstWindow();
page.on("console", (m) => {
  if (m.type() === "error" && !/Permissions policy violation/.test(m.text())) report.errors.push("[console] " + m.text());
});
page.on("pageerror", (e) => pageErrors.push(e.message));
page.on("filechooser", () => {}); // none may open on screen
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

// The toasts as they show, and file pickers recorded instead of opened.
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
    window.__fileClicks.push(this.id || "(new input)");
  };
});

// ── Helpers ─────────────────────────────────────────────────────────────────────────────────────
const shot = (name) => page.screenshot({ path: join(out, name + ".png") });
const waitFor = (fn, arg, timeout = 10000) => page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false);
const toasts = () => page.evaluate(() => window.__toasts.slice());
const clearToasts = () => page.evaluate(() => (window.__toasts.length = 0));
const fileClicks = () => page.evaluate(() => window.__fileClicks.slice());
const blur = () => page.evaluate(() => document.activeElement?.blur?.());
const untilPlay = (label, timeout = 8000) => waitFor((l) => document.querySelector("#play").getAttribute("aria-label") === l, label, timeout);
// A key as Playwright presses it (the US layout), then a moment for the app.
async function press(key, wait = 160) {
  await page.keyboard.press(key);
  await page.waitForTimeout(wait);
}
// A key held down: the first press, then repeats (event.repeat), then let go.
async function hold(key, presses) {
  for (let i = 0; i < presses; i++) {
    await page.keyboard.down(key);
    await page.waitForTimeout(70);
  }
  await page.keyboard.up(key);
  await page.waitForTimeout(250);
}
// A key press as another keyboard or an input method sends it (key, code, modifiers), on the focused
// element. Returns whether the app took it (preventDefault).
async function sendKey(init) {
  const taken = await page.evaluate((init) => {
    const target = document.activeElement || document.body;
    const down = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, composed: true, ...init });
    target.dispatchEvent(down);
    target.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, cancelable: true, composed: true, ...init }));
    return down.defaultPrevented;
  }, init);
  await page.waitForTimeout(160);
  return taken;
}
// Focus moved with the keyboard: a key press first (FocusOrigin), then the focus.
async function keyboardFocus(selector) {
  await page.keyboard.press("Shift");
  await page.focus(selector);
  await page.waitForTimeout(80);
}
const firstShown = (selectors) =>
  page.evaluate((list) => list.find((s) => {
    const e = document.querySelector(s);
    return e && !e.hidden && !e.disabled && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
  }) || null, selectors);
const barOf = (label) => {
  const m = /^Bar (\d+)\/(\d+) · Beat (\d+)\/(\d+)/.exec(label || "");
  return m ? { bar: Number(m[1]), beat: Number(m[3]) } : null;
};
// WCAG's contrast ratio of two opaque CSS colours ("rgb(152, 169, 185)").
function contrast(a, b) {
  const luminance = (css) => {
    const [r, g, bl] = (String(css).match(/[\d.]+/g) || [0, 0, 0]).slice(0, 3).map((v) => {
      const c = Number(v) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
// What the practice screen shows.
const S = () =>
  page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const pressed = (s) => q(s)?.getAttribute("aria-pressed") ?? null;
    const shown = (s) => {
      const e = q(s);
      return Boolean(e && !e.hidden && e.getClientRects().length && getComputedStyle(e).visibility !== "hidden");
    };
    const active = document.activeElement;
    return {
      bar: q("#bar-label").textContent.trim(),
      cursor: q(".engraving-measure.at-cursor")?.dataset.index ?? null,
      seek: q("#seek").valueAsNumber,
      seekMin: Number(q("#seek").min),
      seekMax: Number(q("#seek").max),
      play: q("#play").getAttribute("aria-label"),
      tempo: q("#tempo-input").value,
      key: q("#transpose-key").value,
      keyShifted: !q("#transpose-reset").hidden,
      volume: Number(q("#volume").value),
      metro: pressed("#metro-toggle"),
      countIn: pressed("#countin-toggle"),
      loop: pressed("#loop-toggle"),
      loopLabel: q("#loop-btn-label")?.textContent.trim() ?? "",
      focusMode: document.body.classList.contains("focus-mode"),
      instView: q("#inst-view").value,
      tab: pressed("#tab-toggle"),
      tabTitle: q("#tab-toggle").title,
      zoom: q("#zoom").textContent.trim(),
      source: ["synth", "youtube", "recording"].find((s) => pressed("#source-" + s) === "true") || null,
      session: document.body.classList.contains("scoreless") ? document.body.dataset.session || "" : null,
      dialog: q("#dialog").open ? q("#dialog-title").textContent.trim() : null,
      library: !q("#library").hidden,
      dock: shown("#youtube-dock"),
      video: shown("#youtube-dock .yt-video-box"),
      syncing: document.body.classList.contains("syncing"),
      syncStatus: q("#sync-status")?.textContent.trim() ?? "",
      active: active === document.body || !active ? "body" : active.id || active.className || active.tagName,
      status: q("#status").textContent.trim(),
    };
  });
// Nothing open, nothing playing, the focus on the page.
async function settle() {
  await page.evaluate(() => {
    for (const p of document.querySelectorAll(":popover-open")) p.hidePopover();
  });
  if (await page.evaluate(() => document.querySelector("#dialog").open)) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    if (await page.evaluate(() => document.querySelector("#dialog").open)) await page.evaluate(() => document.querySelector("#dialog").close());
  }
  if (await page.evaluate(() => !document.querySelector("#library").hidden)) {
    await page.evaluate(() => document.querySelector("#library-close").click());
    await waitFor(() => document.querySelector("#library").hidden, null, 5000);
  }
  if (await page.evaluate(() => document.body.classList.contains("syncing"))) await page.evaluate(() => document.querySelector("#sync-done").click());
  if (await page.evaluate(() => document.body.classList.contains("focus-mode"))) await page.evaluate(() => document.querySelector("#focus").click());
  await blur();
  if ((await page.getAttribute("#play", "aria-label")) === "Pause") {
    await page.keyboard.press("Escape");
    await untilPlay("Play", 5000);
  }
  await page.waitForTimeout(100);
}
async function step(name, body) {
  try {
    await body();
  } catch (error) {
    report.errors.push(`step ${name}: ${error?.stack || error}`);
    check(`Step ${name}: ran to its end`, false, String(error?.message || error).split(/\r?\n/)[0]);
  }
}

// The key hints: every control of keyboard.js CONTROL_KEYS on the page names its key in its tooltip
// ("(Shift+R)") and aria-keyshortcuts as keyHint gives it for this context, and none where it has
// none here (a disabled control has none). skip: controls whose context the page cannot tell.
const HINT_CONTEXTS = [
  { source: "synth", hasScore: true, synced: false, tab: true, cents: true },
  { source: "recording", hasScore: true, synced: true, tab: true, cents: true },
  { source: "recording", hasScore: false, synced: false, tab: false, cents: true },
];
// The sync bar's buttons name their keys in their own tooltips (src/practice/ui/sync-bar.js), disabled
// or not (Undo before the first tap): for them only aria-keyshortcuts comes from the hints.
const OWN_KEY_TITLES = new Set(["sync-tap", "sync-undo", "sync-done"]);
async function hintsCheck(label, context, { skip: skipped = [] } = {}) {
  const wanted = CONTROL_KEYS.filter((entry) => !skipped.includes(entry.control)).map((entry) => ({
    control: entry.control,
    titleOn: entry.titleOn || null,
    hint: keyHint(entry, context),
    every: [...new Set(HINT_CONTEXTS.map((c) => keyHint(entry, c)?.keys).filter(Boolean))],
  }));
  const found = await page.evaluate(
    (list) =>
      list.map((w) => {
        const el = /^[\w-]+$/.test(w.control) ? document.getElementById(w.control) : document.querySelector(w.control);
        if (!el) return { ...w, missing: true };
        const titled = (w.titleOn && el.closest(w.titleOn)) || el;
        return { ...w, disabled: Boolean(el.disabled), title: titled.getAttribute("title") || "", aria: el.getAttribute("aria-keyshortcuts") };
      }),
    wanted,
  );
  const wrong = [];
  for (const f of found) {
    if (f.missing) continue;
    const want = f.hint && !f.disabled ? f.hint : null;
    if (want) {
      if (!f.title.includes(`(${want.keys})`) || (f.aria ?? "") !== want.aria) wrong.push({ control: f.control, title: f.title, aria: f.aria, want });
    } else if ((!OWN_KEY_TITLES.has(f.control) && f.every.some((k) => f.title.includes(`(${k})`))) || f.aria !== null) {
      wrong.push({ control: f.control, title: f.title, aria: f.aria, want: null });
    }
  }
  const named = found.filter((f) => !f.missing && f.hint && !f.disabled).map((f) => `${f.control}: ${f.hint.keys}`);
  report.notes.push({ hints: label, named, missing: found.filter((f) => f.missing).map((f) => f.control) });
  check(`Key hints (${label}): each control names its key in its tooltip and aria-keyshortcuts, and none it has not here (${named.length} named)`, wrong.length === 0, wrong.length ? wrong : named.join(", "));
}

// The open sheet against the map: its rows in order, with their keys and labels, and the note (in
// amber, the row dimmed) sheetNote gives for this context. skipNeeds: rows the page's context cannot
// tell here (a YouTube video's key change).
async function sheetCheck(context, { skipNeeds = [] } = {}) {
  const dom = await page.evaluate(() => {
    const sheet = document.querySelector("#dialog[open] .shortcut-sheet");
    if (!sheet) return null;
    return {
      focused: document.activeElement === sheet,
      intro: sheet.querySelector(".shortcut-intro")?.textContent.trim() ?? "",
      rows: [...sheet.querySelectorAll(".shortcut-group")].flatMap((g) =>
        [...g.querySelectorAll(".shortcut-row")].map((r) => ({
          group: g.querySelector("h3").textContent.trim(),
          keys: [...r.querySelectorAll("dt kbd")].map((k) => k.textContent.trim()),
          label: r.querySelector("dd").firstChild?.textContent.trim() ?? "",
          note: r.querySelector(".shortcut-why")?.textContent.trim() ?? "",
          off: r.classList.contains("is-off"),
        })),
      ),
    };
  });
  const want = SHORTCUT_SHEET.flatMap(({ group, rows }) =>
    rows.map((r) => ({ group, keys: r.keys, label: r.label, needs: r.needs || "", note: sheetNote(r.needs, context) })),
  );
  const wrong = [];
  if (!dom) wrong.push("no sheet");
  else {
    if (dom.rows.length !== want.length) wrong.push(`${dom.rows.length} rows, not ${want.length}`);
    want.forEach((w, i) => {
      const d = dom.rows[i];
      if (!d || d.group !== w.group || d.label !== w.label || JSON.stringify(d.keys) !== JSON.stringify(w.keys)) wrong.push({ want: w, got: d });
      else if (!skipNeeds.includes(w.needs) && (d.note !== w.note || d.off !== Boolean(w.note))) wrong.push({ row: w.label, note: d.note, want: w.note });
    });
  }
  const off = dom ? dom.rows.filter((r) => r.off).map((r) => `${r.keys.join(" or ")}: ${r.note}`) : [];
  return { ok: wrong.length === 0, wrong, off, dom: dom || { focused: false, intro: "", rows: [] } };
}

async function chooser() {
  if (await page.evaluate(() => document.querySelector("#dialog").open)) await page.keyboard.press("Escape");
  await page.click(phone ? "#open" : "#new-song");
  return waitFor(() => document.querySelector("#dialog").open && document.querySelector("#new-song-link"), null, 5000);
}
async function chooseDemo() {
  await page.click("#nav-library");
  await page.waitForSelector("#library-search", { timeout: 20000 });
  await page.fill("#library-search", "");
  await page.waitForSelector('#library-list .library-row[data-key="demo"]', { timeout: 20000 });
  await page.click('#library-list .library-row[data-key="demo"]');
  await waitFor(() => document.querySelector("#library").hidden, null, 20000);
  await page.waitForSelector(".engraving-measure", { timeout: 30000 });
  await page.waitForTimeout(500);
}
const sessionShown = (kind, timeout = 15000) =>
  waitFor((k) => document.body.classList.contains("scoreless") && document.body.dataset.session === k, kind, timeout);
const videoLoaded = (timeout) =>
  waitFor(
    (id) => {
      try {
        return window.YT.get("yt-mount-frame").getVideoData().video_id === id;
      } catch {
        return false;
      }
    },
    VIDEO,
    timeout,
  );
// The timeline at a time (YouTube and Recording), as a drag of it would put it.
async function seekTo(seconds) {
  await page.$eval(
    "#seek",
    (el, s) => {
      el.value = String(s);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    },
    seconds,
  );
  await page.waitForTimeout(250);
}
const seekNear = (t, tolerance = 0.3, timeout = 5000) =>
  waitFor(([t, tol]) => Math.abs(document.querySelector("#seek").valueAsNumber - t) <= tol, [t, tolerance], timeout);

// ── 1. Sounds with the demo score ───────────────────────────────────────────────────────────────
await step("1a. Sounds: Space, K, P and Esc", async () => {
  await settle();
  const s0 = await S();
  check("The app starts on the demo with its score, on Sounds", s0.source === "synth" && s0.session === null && s0.cursor !== null, { source: s0.source, session: s0.session, cursor: s0.cursor });
  await press(" ");
  const a = await untilPlay("Pause");
  await press(" ");
  const b = await untilPlay("Play");
  await press("k");
  const c = await untilPlay("Pause");
  await press("k");
  const d = await untilPlay("Play");
  check("Space and K play and pause", a && b && c && d, { a, b, c, d });

  await press(" ");
  await untilPlay("Pause");
  await press("Escape");
  check("Esc stops", await untilPlay("Play"));

  // P: from where the cursor was put (here 40% of the piece), and from there again while it plays.
  await press("4");
  const put = (await S()).seek;
  await press("p", 60);
  const started = await untilPlay("Pause");
  const from = (await S()).seek;
  await page.waitForTimeout(900);
  const later = (await S()).seek;
  await press("p", 60);
  const again = (await S()).seek;
  await press("Escape");
  await untilPlay("Play");
  check(
    "P plays from where the cursor was put (40%), and starts there again while it plays",
    started && from >= put - 0.01 && from - put < 0.8 && later > from && again >= put - 0.01 && again - put < 0.8,
    { put, from, later, again },
  );

  // F, then Esc: Esc leaves focus mode first (still playing); the next Esc stops.
  await press(" ");
  await untilPlay("Pause");
  await press("f");
  const on = (await S()).focusMode;
  await press("Escape");
  const left = await S();
  await press("Escape");
  const stopped = await untilPlay("Play");
  check("F turns focus mode on; Esc leaves it first, still playing, and the next Esc stops", on && !left.focusMode && left.play === "Pause" && stopped, {
    on,
    left: left.focusMode,
    playing: left.play,
    stopped,
  });

  // Esc with a popover open: the popover closes, still playing; the next Esc stops.
  const opener = await firstShown(["#speed-presets-btn", "#volume-btn", "#more-btn", "#tab-options-btn"]);
  await press(" ");
  await untilPlay("Pause");
  await page.click(opener);
  const opened = await waitFor(() => Boolean(document.querySelector(":popover-open")), null, 3000);
  await press("Escape");
  const closed = await page.evaluate(() => !document.querySelector(":popover-open"));
  const still = (await S()).play;
  await press("Escape");
  const stopped2 = await untilPlay("Play");
  check("Esc with a popover open closes the popover first, still playing; the next Esc stops", opened && closed && still === "Pause" && stopped2, {
    opener,
    opened,
    closed,
    still,
    stopped2,
  });
  await shot(`k00-sounds-${mode}`);
});

await step("1b. Sounds: moving around", async () => {
  await settle();
  await press("n");
  const T = Number((await S()).tempo);
  const at = async () => barOf((await S()).bar);
  await press("Home");
  const home = await at();
  await press("ArrowRight");
  const r1 = await at();
  await press("ArrowRight");
  const r2 = await at();
  await press("ArrowLeft");
  const l1 = await at();
  await press("Control+ArrowRight");
  const c1 = await at();
  await press("Control+ArrowLeft");
  const c2 = await at();
  check(
    "→ and ← step measures on Sounds, and so do Ctrl+→ and Ctrl+←",
    home?.bar === 1 && r1?.bar === 2 && r2?.bar === 3 && l1?.bar === 2 && c1?.bar === 3 && c2?.bar === 2 && [r1, r2, l1, c1, c2].every((b) => b?.beat === 1),
    { home, r1, r2, l1, c1, c2 },
  );
  await press("Shift+ArrowRight");
  const b2 = await at();
  await press("Shift+ArrowRight");
  const b3 = await at();
  await press("Shift+ArrowLeft");
  const b2b = await at();
  check("Shift+→ and Shift+← step beats", b2?.bar === 2 && b2.beat === 2 && b3?.beat === 3 && b2b?.beat === 2, { b2, b3, b2b });

  // J and L: 10 seconds at the written tempo.
  await press("Home");
  const x0 = (await S()).seek;
  await press("l");
  const x1 = (await S()).seek;
  await press("l");
  const x2 = (await S()).seek;
  await press("j");
  const x3 = (await S()).seek;
  const ten = (10 * T) / 60;
  check(
    `L and J jump 10 s on and back at the written tempo (${T} BPM: ${ten.toFixed(2)} beats)`,
    near(x1 - x0, ten, 0.05) && near(x2 - x1, ten, 0.05) && near(x3, x1, 0.05),
    { T, x0, x1, x2, x3 },
  );

  // , and .: the lead part's notes, paused.
  await press("Home");
  await press("ArrowRight");
  const n0 = (await S()).seek;
  await press(".");
  const n1 = (await S()).seek;
  await press(".");
  const n2 = (await S()).seek;
  await press(",");
  const n3 = (await S()).seek;
  await press(",");
  const n4 = (await S()).seek;
  check(". and , step to the next and the previous note", n1 > n0 && n2 > n1 && near(n3, n1, 0.001) && n4 < n3, { n0, n1, n2, n3, n4 });
  await press(" ");
  await untilPlay("Pause");
  await press(".");
  check(". while playing pauses (on the next note)", await untilPlay("Play", 3000));

  // Home and End, Ctrl+[ and Ctrl+]; End while playing stops there.
  await press("End");
  const e1 = await S();
  await press("Home");
  const h1 = await S();
  await press("Control+BracketRight");
  const e2 = await S();
  await press("Control+BracketLeft");
  const h2 = await S();
  await press(" ");
  await untilPlay("Pause");
  await press("End");
  const endStop = await untilPlay("Play", 3000);
  const e3 = await S();
  check(
    "End and Ctrl+] go to the end, Home and Ctrl+[ to the start; End while playing stops there",
    near(e1.seek, e1.seekMax, 0.001) && near(h1.seek, 0, 0.001) && near(e2.seek, e2.seekMax, 0.001) && near(h2.seek, 0, 0.001) && endStop && near(e3.seek, e3.seekMax, 0.001),
    { end: e1.seek, max: e1.seekMax, home: h1.seek, e2: e2.seek, h2: h2.seek, endStop, e3: e3.seek },
  );

  // 0 to 9: 0% to 90% of the piece.
  const total = e1.seekMax;
  await press("5");
  const p5 = await S();
  await press("9");
  const p9 = await S();
  await press("0");
  const p0 = await S();
  check(
    "The digits jump to 0% to 90% of the piece (5: half way, 9: 90%, 0: the start)",
    near(p5.seek, total * 0.5, 0.05) && near(p9.seek, total * 0.9, 0.05) && near(p0.seek, 0, 0.001),
    { total, p5: p5.seek, p9: p9.seek, p0: p0.seek, bar5: p5.bar },
  );
});

await step("1c. Sounds: the loop keys", async () => {
  await settle();
  await press("Home");
  await press("ArrowRight");
  await press("ArrowRight");
  await clearToasts();
  await press("a");
  const armed = await S();
  const saidA = await toasts();
  await press("ArrowRight");
  await press("ArrowRight");
  await clearToasts();
  await press("b");
  const looped = await S();
  const saidB = await toasts();
  check(
    "A sets the loop's start at measure 3 (the toast says to press B for its end), B its end at measure 5 (the toast says what loops), and it loops",
    saidA.includes("Loop starts at measure 3 · Press B to set its end") &&
      saidB.includes("Looping measures 3–5") &&
      looped.loop === "true" &&
      looped.loopLabel === "Loop 3–5",
    { saidA, saidB, armed: armed.loopLabel, looped: looped.loopLabel, pressed: looped.loop },
  );
  // R turns it off, and on again with the measures it had (3–5), as on YouTube and Recording.
  await press("r");
  const off = await S();
  await press("r");
  const on = await S();
  check("R turns the loop off, and on again with the measures it had (Loop 3–5)", off.loop === "false" && on.loop === "true" && on.loopLabel === "Loop 3–5", {
    off: off.loop,
    on: on.loop,
    label: on.loopLabel,
  });
  await press("ArrowLeft");
  const inside = barOf((await S()).bar);
  await press("Home");
  const home = barOf((await S()).bar);
  check("Home goes to the loop's start while a loop is on", inside?.bar === 4 && home?.bar === 3, { inside, home });
  await press("ArrowRight");
  await press("p", 60);
  const pStarted = await untilPlay("Pause");
  const pBar = barOf((await S()).bar);
  await press("Escape");
  await untilPlay("Play");
  check("P plays from the loop's start while a loop is on", pStarted && pBar?.bar === 3, pBar);
  await clearToasts();
  await press("s");
  const trainerOn = await toasts();
  await clearToasts();
  await press("s");
  const trainerOff = await toasts();
  check("S turns the speed trainer on (with the loop) and off", trainerOn.some((t) => /^Speed trainer on · /.test(t)) && trainerOff.includes("Speed trainer off"), { trainerOn, trainerOff });
  // With the loop off, S turns that loop on again for the trainer.
  await press("r");
  const trainerNote = () => page.evaluate(() => document.querySelector("#trainer-note").textContent);
  const noteLoopOff = await trainerNote();
  await clearToasts();
  await press("s");
  const trainerBack = await S();
  const saidBack = await toasts();
  await press("s");
  check(
    "With the loop turned off, S turns the same loop on again (Loop 3–5) with the speed trainer",
    trainerBack.loop === "true" && trainerBack.loopLabel === "Loop 3–5" && saidBack.some((t) => /^Speed trainer on · /.test(t)),
    { pressed: trainerBack.loop, label: trainerBack.loopLabel, saidBack },
  );
  await clearToasts();
  await press("z");
  const zoom = await toasts();
  check("Z on Sounds says the zoom is the YouTube and Recording timelines'", zoom.includes("Zoom to the loop works on the YouTube and Recording timelines."), zoom);
  await clearToasts();
  await press("Shift+KeyR");
  const cleared = await S();
  const saidClear = await toasts();
  check("Shift+R clears the loop", cleared.loop === "false" && saidClear.includes("Loop cleared"), { pressed: cleared.loop, saidClear });
  // Once cleared, R makes a new loop: the cursor's measure and the next.
  const at = barOf((await S()).bar);
  await press("r");
  const fresh = await S();
  await press("Shift+KeyR");
  check("After Shift+R, R loops the cursor's measure and the next", Boolean(at) && fresh.loop === "true" && fresh.loopLabel === `Loop ${at.bar}–${at.bar + 1}`, {
    at,
    label: fresh.loopLabel,
  });
  await clearToasts();
  await press("s");
  const needs = await toasts();
  check("S without a loop says it needs one", needs.includes("The speed trainer needs a loop: press Loop first."), needs);
  // The trainer's panel (its note describes its switch) agrees with S: no loop asked for while the loop
  // made is only off, which S and the switch turn on again; asked for once Shift+R has cleared it.
  const noteNoLoop = await trainerNote();
  check(
    "The speed trainer's panel asks for a loop only when there is none: not while the loop made is off, but after Shift+R",
    !/needs a loop/.test(noteLoopOff) && /It needs a loop: press Loop first\.$/.test(noteNoLoop),
    { noteLoopOff, noteNoLoop },
  );
  await press("n");
});

await step("1d. Sounds: speed and key", async () => {
  await settle();
  await press("n");
  const tempo = async () => Number((await S()).tempo);
  const T = await tempo();
  await press("-");
  const t1 = await tempo();
  await press("+");
  const t2 = await tempo();
  await press("=");
  const t3 = await tempo();
  await press("-");
  const t4 = await tempo();
  check("− and + (or =) change the speed by 1 BPM", t1 === T - 1 && t2 === T && t3 === T + 1 && t4 === T, { T, t1, t2, t3, t4 });
  await press("<");
  const t5 = await tempo();
  await press(">");
  const t6 = await tempo();
  await press(">");
  const t7 = await tempo();
  await press("n");
  const t8 = await tempo();
  check(
    "< and > change it by 5%, N goes back to the normal speed",
    Math.abs(t5 - T * 0.95) <= 1 && Math.abs(t6 - T) <= 1 && Math.abs(t7 - T * 1.05) <= 1 && t8 === T,
    { T, t5, t6, t7, t8 },
  );
  const keyIs = (v) => waitFor((v) => document.querySelector("#transpose-key").value === v, v, 8000);
  await press("]");
  const k1 = await keyIs("1");
  await press("[");
  const k2 = await keyIs("0");
  await press("[");
  const k3 = await keyIs("-1");
  await clearToasts();
  await press("\\");
  const k4 = await keyIs("0");
  const said = await toasts();
  check("] and [ move the key a semitone up and down; \\ goes back to the original key", k1 && k2 && k3 && k4 && said.includes("Back to the original key."), { k1, k2, k3, k4, said });
  await clearToasts();
  await press("{");
  await press("}");
  const fine = await toasts();
  check("Shift+[ and Shift+] on Sounds say the fine tune is YouTube's and Recording's", fine.includes("Fine tune works with YouTube and Recording."), fine);
});

await step("1e. Sounds: volume, mute, metronome, count-in and the sources", async () => {
  await settle();
  const v0 = (await S()).volume;
  await clearToasts();
  await press("ArrowDown");
  const v1 = (await S()).volume;
  await press("ArrowUp");
  const v2 = (await S()).volume;
  const said = await toasts();
  check(
    "↓ and ↑ turn the volume down and up 5%, and a toast says where it is",
    v1 === Math.max(0, v0 - 5) && v2 === v0 && said.includes(`Volume ${v1}%`) && said.includes(`Volume ${v2}%`),
    { v0, v1, v2, said },
  );
  await clearToasts();
  await press("Shift+KeyM");
  const m1 = (await S()).volume;
  await press("Shift+KeyM");
  const m2 = (await S()).volume;
  const muted = await toasts();
  check("Shift+M mutes and unmutes, and says so", m1 === 0 && m2 === v0 && muted[0] === "Muted" && muted.includes(`Volume ${v0}%`), { m1, m2, muted });
  const before = await S();
  await press("m");
  const mOn = await S();
  await press("m");
  const mOff = await S();
  await press("c");
  const cOn = await S();
  await press("c");
  const cOff = await S();
  check(
    "M turns the metronome on and off, C the count-in",
    mOn.metro !== before.metro && mOff.metro === before.metro && cOn.countIn !== before.countIn && cOff.countIn === before.countIn,
    { metro: [before.metro, mOn.metro, mOff.metro], countIn: [before.countIn, cOn.countIn, cOff.countIn] },
  );
  const sourceIs = (s) => waitFor((s) => document.querySelector("#source-" + s)?.getAttribute("aria-pressed") === "true", s, 8000);
  await press("Control+Digit2");
  const yt = await sourceIs("youtube");
  await press("Control+Digit3");
  const rec = await sourceIs("recording");
  const asked = (await fileClicks()).at(-1);
  // AZERTY: Ctrl+1 arrives as Ctrl+& (its digits need Shift); the key's place decides.
  const taken = await sendKey({ key: "&", code: "Digit1", ctrlKey: true });
  const synth = await sourceIs("synth");
  check(
    "Ctrl+2, Ctrl+3 (asking for the Recording's file) and Ctrl+1 (as an AZERTY keyboard sends it: Ctrl+&) choose YouTube, Recording and Sounds",
    yt && rec && asked === "recording-file" && synth && taken,
    { yt, rec, asked, synth, taken },
  );
});

await step("1f. Sounds: view and tools", async () => {
  await settle();
  await press("f");
  const f1 = (await S()).focusMode;
  await press("f");
  const f2 = (await S()).focusMode;
  check("F turns focus mode on and off", f1 && !f2, { f1, f2 });
  const v0 = (await S()).instView;
  await press("i");
  const v1 = (await S()).instView;
  await press("i");
  const v2 = (await S()).instView;
  check("I turns the instrument view off and back on to the view it showed", v1 !== v0 && v2 === v0 && (v0 === "off" || v1 === "off"), { v0, v1, v2 });
  await clearToasts();
  await press("v");
  const video = await toasts();
  check("V on Sounds says hiding the video is YouTube's", video.includes("Hiding the video works with YouTube."), video);
  await press("t");
  const tuner = (await S()).dialog;
  await press("Escape");
  const closed = (await S()).dialog;
  check("T opens the tuner; Esc closes it", tuner === "Instrument tuner" && closed === null, { tuner, closed });
  const tabs = [await S()];
  for (let i = 0; i < 3; i++) {
    const last = tabs.at(-1);
    await press("Shift+KeyT");
    await waitFor(([p, t]) => document.querySelector("#tab-toggle").getAttribute("aria-pressed") !== p || document.querySelector("#tab-toggle").title !== t, [last.tab, last.tabTitle], 8000);
    await page.waitForTimeout(200);
    tabs.push(await S());
  }
  const cycle = tabs.map((s) => ({ pressed: s.tab, title: s.tabTitle }));
  check(
    "Shift+T goes through the TAB: off, 4-course, 3-course, and off again",
    cycle[0].pressed === "false" && cycle[1].pressed === "true" && cycle[2].pressed === "true" && cycle[1].title !== cycle[2].title && cycle[3].pressed === "false",
    cycle,
  );
  await press("x");
  const mixer = (await S()).dialog;
  await press("Escape");
  const mixerClosed = (await S()).dialog;
  check("X opens the part sounds; Esc closes them", mixer === "Part sounds" && mixerClosed === null, { mixer, mixerClosed });
  const z0 = parseInt((await S()).zoom, 10);
  await press("Control+Equal");
  const z1 = parseInt((await S()).zoom, 10);
  await press("Control+Minus");
  const z2 = parseInt((await S()).zoom, 10);
  await press("Control+Minus");
  const z3 = parseInt((await S()).zoom, 10);
  await press("Control+Digit0");
  const z4 = (await S()).zoom;
  check("Ctrl+= zooms the score in, Ctrl+− out, Ctrl+0 back to 100%", z1 > z0 && z2 < z1 && z3 < z2 && z4 === "100%", { z0, z1, z2, z3, z4 });
  await press("/");
  const lib = await S();
  await press(" ");
  const typed = await page.inputValue("#library-search");
  const libPlay = (await S()).play;
  check("/ opens the library with its search field ready; Space types there, it does not play", lib.library && lib.active === "library-search" && typed === " " && libPlay === "Play", {
    library: lib.library,
    active: lib.active,
    typed,
    play: libPlay,
  });
  await page.fill("#library-search", "");
  await settle();
  await press("y");
  const picker = await S();
  const searchRow = await page.evaluate(() => Boolean(document.querySelector("#dialog[open] .yt-search-row")));
  await press("Escape");
  const backToSounds = await waitFor(() => document.querySelector("#source-synth").getAttribute("aria-pressed") === "true", null, 8000);
  const afterPicker = await S();
  check(
    "Y switches to YouTube and opens its search for this score; Esc, with no video chosen, gives the score back to Sounds",
    picker.source === "youtube" && picker.dialog === "Choose YouTube recording" && searchRow && backToSounds && afterPicker.source === "synth" && afterPicker.dialog === null,
    { source: picker.source, dialog: picker.dialog, searchRow, after: afterPicker.source },
  );
  // A result drawn under the second click of a double click picks nothing (src/main.js), so Esc still
  // gives the score back. Once the search for the score has ended (Enter does nothing while it runs), a
  // YouTube link in the search's own field gives one result at once, with no network, and a click with
  // detail 2, as the system counts a double click's second, lands on it.
  await press("y");
  // The search for the score has ended (answered, or failed after the app's 15 s for YouTube).
  const searchEnded = await waitFor(() => document.querySelector("#dialog[open] .yt-search-row button")?.disabled === false, null, 20000);
  await page.fill("#dialog-content .yt-search-row input", "https://www.youtube.com/watch?v=jNQXAC9IVRw");
  await page.press("#dialog-content .yt-search-row input", "Enter");
  const oneRow = await waitFor(() => document.querySelectorAll("#dialog-content .yt-result-row").length === 1, null, 3000);
  const rowAt = await page.evaluate(() => {
    const row = document.querySelector("#dialog-content .yt-result-row");
    if (!row) return null;
    window.__rowClicks = [];
    document.addEventListener("click", (e) => e.target.closest?.(".yt-result-row") && window.__rowClicks.push(e.detail), true);
    const r = row.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  if (rowAt) {
    await page.mouse.move(rowAt.x, rowAt.y);
    await page.mouse.down({ clickCount: 2 });
    await page.mouse.up({ clickCount: 2 });
    await sleep(300);
  }
  const unpicked = { ...(await S()), rowClicks: await page.evaluate(() => (window.__rowClicks || []).join()) };
  await press("Escape");
  const backAgain = await waitFor(() => document.querySelector("#source-synth").getAttribute("aria-pressed") === "true", null, 8000);
  const afterRow = await S();
  check(
    "…and after the second click of a double click on a result (detail 2), which picks nothing, Esc still gives the score back to Sounds",
    searchEnded && oneRow && unpicked.rowClicks === "2" && unpicked.dialog === "Choose YouTube recording" && unpicked.source === "youtube" && backAgain && afterRow.source === "synth" && afterRow.dialog === null,
    { searchEnded, oneRow, rowClicks: unpicked.rowClicks, dialog: unpicked.dialog, source: unpicked.source, after: afterRow.source },
  );
  await press("Control+Digit1");
  await waitFor(() => document.querySelector("#source-synth").getAttribute("aria-pressed") === "true", null, 8000);
});

await step("1g. Files: Ctrl+O and Ctrl+P, and the Ctrl chords left alone", async () => {
  await settle();
  const c0 = (await fileClicks()).length;
  await press("Control+KeyO");
  const c1 = await fileClicks();
  check("Ctrl+O opens the file picker", c1.length === c0 + 1 && c1.at(-1) === "file", c1);
  await press("Control+KeyP");
  const print = (await S()).dialog;
  await press("Control+KeyO");
  const c2 = (await fileClicks()).length;
  const taken = await sendKey({ key: "p", code: "KeyP", ctrlKey: true });
  const still = (await S()).dialog;
  await press("Escape");
  check(
    "Ctrl+P opens Print or save PDF; with a dialog open Ctrl+O and Ctrl+P do nothing (and are still kept from the browser)",
    print === "Print or save PDF" && c2 === c1.length && taken && still === "Print or save PDF",
    { print, c2, taken, still },
  );
  await settle();
  await press("/");
  const takenInLibrary = await sendKey({ key: "p", code: "KeyP", ctrlKey: true });
  const inLibrary = await S();
  check("In the library Ctrl+P does nothing either (kept from the browser all the same)", takenInLibrary && inLibrary.dialog === null && inLibrary.library, {
    takenInLibrary,
    dialog: inLibrary.dialog,
  });
  await settle();
  const left = {};
  for (const [key, code] of [
    ["f", "KeyF"],
    ["s", "KeyS"],
    ["c", "KeyC"],
    ["a", "KeyA"],
    ["r", "KeyR"],
    ["l", "KeyL"],
  ])
    left["Ctrl+" + key.toUpperCase()] = await sendKey({ key, code, ctrlKey: true });
  const zoomIn = await sendKey({ key: "=", code: "Equal", ctrlKey: true });
  await press("Control+Digit0");
  check("Ctrl chords that are not the app's are left to the browser (Ctrl+F, S, C, A, R, L); the app's are taken (Ctrl+=)", Object.values(left).every((v) => !v) && zoomIn, { left, zoomIn });
});

await step("1h. Held keys: steps, speed and the like repeat, toggles do not", async () => {
  await settle();
  await press("n");
  const T = Number((await S()).tempo);
  await hold("+", 4);
  const held = Number((await S()).tempo);
  await press("n");
  await press("Home");
  await hold("ArrowRight", 3);
  const bar = barOf((await S()).bar);
  await press("Home");
  const loop0 = (await S()).loop;
  await hold("r", 3);
  const loop1 = (await S()).loop;
  const metro0 = (await S()).metro;
  await hold("m", 3);
  const metro1 = (await S()).metro;
  await hold(" ", 3);
  const playing = await untilPlay("Pause", 3000);
  await page.waitForTimeout(300);
  const stillPlaying = (await S()).play;
  await press(" ");
  await untilPlay("Play", 3000);
  check(
    "Held down, + speeds up with every repeat and → steps a measure each time; R, M and Space act once",
    held === T + 4 && bar?.bar === 4 && loop1 !== loop0 && metro1 !== metro0 && playing && stillPlaying === "Pause",
    { T, held, bar, loop: [loop0, loop1], metro: [metro0, metro1], playing, stillPlaying },
  );
  await press("Shift+KeyR");
  await press("m");
});

await step("1i. Other keyboards and input methods", async () => {
  await settle();
  await press("n");
  const T = Number((await S()).tempo);
  await press("Home");
  const x0 = (await S()).seek;
  const greekL = await sendKey({ key: "λ", code: "KeyL" });
  const x1 = (await S()).seek;
  const greekK = await sendKey({ key: "κ", code: "KeyK" });
  const playing = await untilPlay("Pause", 3000);
  await sendKey({ key: "κ", code: "KeyK" });
  const paused = await untilPlay("Play", 3000);
  check("A Greek keyboard: λ (the L key) jumps 10 s on, κ (K) plays and pauses", greekL && near(x1 - x0, (10 * T) / 60, 0.05) && greekK && playing && paused, {
    greekL,
    jumped: x1 - x0,
    greekK,
    playing,
    paused,
  });
  await press("Home");
  const caps = await sendKey({ key: "R", code: "KeyR", modifierCapsLock: true });
  const capsLoop = (await S()).loop;
  const shiftR = await sendKey({ key: "R", code: "KeyR", shiftKey: true, modifierCapsLock: true });
  const cleared = (await S()).loop;
  check("Caps Lock: R turns the loop on (it is not Shift+R); Shift+R clears it", caps && capsLoop === "true" && shiftR && cleared === "false", { caps, capsLoop, shiftR, cleared });
  const total = (await S()).seekMax;
  await press("Home");
  const paren = await sendKey({ key: "(", code: "Digit5" });
  const p0 = (await S()).seek;
  const five = await sendKey({ key: "5", code: "Digit5", shiftKey: true });
  const p5 = (await S()).seek;
  check("AZERTY: Shift+5 types 5 and jumps half way; the same key without Shift types ( and does nothing", !paren && near(p0, 0, 0.001) && five && near(p5, total * 0.5, 0.05), {
    paren,
    p0,
    five,
    p5,
  });
  const altGr = await sendKey({ key: "[", code: "Digit8", ctrlKey: true, altKey: true });
  const down = await waitFor(() => document.querySelector("#transpose-key").value === "-1", null, 8000);
  const altGrDigit = await sendKey({ key: "8", code: "Digit8", ctrlKey: true, altKey: true });
  await press("\\");
  await waitFor(() => document.querySelector("#transpose-key").value === "0", null, 8000);
  check("AltGr: [ typed with AltGr+8 (German) moves the key down a semitone; AltGr is never Ctrl (AltGr+8 alone is no Ctrl+8)", altGr && down && !altGrDigit, { altGr, down, altGrDigit });
  const composing = await sendKey({ key: "k", code: "KeyK", isComposing: true });
  const processKey = await sendKey({ key: "Process", code: "KeyK" });
  await page.waitForTimeout(300);
  const play = (await S()).play;
  check("An input method: a key that composes text (isComposing, or “Process”) is the input method's", !composing && !processKey && play === "Play", { composing, processKey, play });
});

await step("1j. Where a key goes: fields, dialogs, focused controls, the timeline, measures", async () => {
  await settle();
  await page.focus("#tempo-input");
  await press("k");
  await press(" ");
  const field = await S();
  await blur();
  check("In a text field (the speed box) K and Space type, they do not play", field.play === "Play" && field.active === "tempo-input", { play: field.play, active: field.active });
  await press("?");
  await press("k");
  await press("f");
  await press("ArrowRight");
  const inDialog = await S();
  await press("Escape");
  check("With a dialog open the practice keys do nothing there (K, F, →)", inDialog.dialog === "Keyboard shortcuts" && inDialog.play === "Play" && !inDialog.focusMode, {
    dialog: inDialog.dialog,
    play: inDialog.play,
    focusMode: inDialog.focusMode,
  });

  // Space presses a button reached with the keyboard; after a click on it, Space plays.
  const button = await firstShown(["#metro-toggle", "#loop-toggle"]);
  const pressedNow = () => page.evaluate((s) => document.querySelector(s).getAttribute("aria-pressed"), button);
  await keyboardFocus(button);
  const m0 = await pressedNow();
  await press(" ");
  const m1 = await pressedNow();
  const kbPlay = (await S()).play;
  await page.click(button);
  await page.waitForTimeout(150);
  const m2 = await pressedNow();
  await press(" ");
  const played = await untilPlay("Pause", 3000);
  const m3 = await pressedNow();
  await press(" ");
  await untilPlay("Play", 3000);
  await blur();
  check(`Space presses a button reached with the keyboard (${button}); after a click on it Space plays`, m1 !== m0 && kbPlay === "Play" && m2 === m0 && played && m3 === m0, {
    button,
    m0,
    m1,
    kbPlay,
    m2,
    played,
    m3,
  });

  // The timeline: → and ↑ step a measure on, ← and ↓ back (not the slider's own steps); Space plays.
  await press("Home");
  await keyboardFocus("#seek");
  await press("ArrowRight");
  const t1 = barOf((await S()).bar);
  await press("ArrowUp");
  const t2 = barOf((await S()).bar);
  await press("ArrowDown");
  const t3 = barOf((await S()).bar);
  await press(" ");
  const tPlay = await untilPlay("Pause", 3000);
  await press(" ");
  await untilPlay("Play", 3000);
  await blur();
  check("On the timeline → and ↑ step a measure on, ← and ↓ back; Space plays there", t1?.bar === 2 && t2?.bar === 3 && t3?.bar === 2 && tPlay, { t1, t2, t3, tPlay });

  // A focused measure: the arrows move the cursor and the focus with it, ↑ and ↓ a line; Home and
  // End the first and last measure; Space plays.
  await press("Home");
  await keyboardFocus(".engraving-measure.at-cursor");
  const where = () =>
    page.evaluate(() => {
      const cursor = document.querySelector(".engraving-measure.at-cursor");
      const active = document.activeElement;
      return {
        cursor: cursor?.dataset.index ?? null,
        focused: active?.classList.contains("engraving-measure") ? active.dataset.index : null,
        top: cursor ? cursor.offsetTop : null,
        lines: new Set([...document.querySelectorAll(".engraving-measure")].map((m) => m.offsetTop)).size,
      };
    });
  const a0 = await where();
  await press("ArrowRight");
  const a1 = await where();
  await press("ArrowDown");
  const a2 = await where();
  await press("ArrowUp");
  const a3 = await where();
  await press("End");
  const a4 = await where();
  await press("Home");
  const a5 = await where();
  const last = String((await page.evaluate(() => document.querySelectorAll(".engraving-measure").length)) - 1);
  check(
    "On a focused measure → moves on, ↓ to the line below and ↑ back up, End and Home to the last and the first measure, the focus following",
    a0.cursor === "0" &&
      a1.cursor === "1" &&
      a1.focused === "1" &&
      (a1.lines < 2 || (a2.top > a1.top && a2.focused === a2.cursor && a3.top === a1.top && a3.focused === a3.cursor)) &&
      a4.cursor === last &&
      a4.focused === last &&
      a5.cursor === "0" &&
      a5.focused === "0",
    { a0, a1, a2, a3, a4, a5, last },
  );
  await press(" ");
  const mPlay = await untilPlay("Pause", 3000);
  const stillOn = await where();
  await press(" ");
  await untilPlay("Play", 3000);
  check("Space on a focused measure plays and pauses (nothing to press there), the focus staying", mPlay && stillOn.focused !== null, { mPlay, focused: stillOn.focused });
  await blur();

  // The instrument view keeps its arrows at its edges as well: where no cell or key comes next they
  // do nothing, rather than step a measure (← →) or change the volume (↑ ↓) behind the focus. (From
  // measure 2, so that a ← that got through would show.)
  await press("Home");
  await press("ArrowRight");
  const viewWas = (await S()).instView;
  if (viewWas === "off") await press("i", 500);
  const fretboard = Boolean(await page.$('.fret-cell[data-string="0"][data-fret="0"]'));
  const edge = await firstShown(fretboard ? ['.fret-cell[data-string="0"][data-fret="0"]'] : [".piano-key"]);
  if (!edge) skip("The instrument view's arrows at its edge", "no instrument view on screen here");
  else {
    await keyboardFocus(edge);
    await clearToasts();
    const e0 = await S();
    for (const key of fretboard ? ["ArrowUp", "ArrowLeft"] : ["ArrowDown", "ArrowLeft"]) await press(key);
    const e1 = await S();
    const stays = await page.evaluate((s) => document.activeElement === document.querySelector(s), edge);
    const said = await toasts();
    check(
      `At the instrument view's edge (${fretboard ? "the top string's open fret" : "the lowest key"}) the arrows go nowhere: no measure step, no volume change`,
      stays && e1.bar === e0.bar && e1.volume === e0.volume && said.length === 0,
      { edge, bar: [e0.bar, e1.bar], volume: [e0.volume, e1.volume], said, stays },
    );
    await blur();
  }
  if (viewWas === "off") await press("i", 300);
});

await step("1k. Sounds: the key hints and the ? sheet", async () => {
  await settle();
  await hintsCheck("Sounds with the demo score", { source: "synth", hasScore: true, synced: false, key: true, cents: false, tab: true, narrowTop: phone });
  await keyboardFocus("#play");
  await press("?");
  const sheet = await sheetCheck({ source: "synth", hasScore: true, synced: false, key: true, cents: false, tab: true });
  check(
    "? opens the sheet on Sounds, focused: every row as the map has it, what does not work here dimmed with why (Z, fine tune, V, the sync keys)",
    sheet.ok && sheet.dom.focused && /on Sounds\.$/.test(sheet.dom.intro),
    { wrong: sheet.wrong, off: sheet.off, focused: sheet.dom.focused, intro: sheet.dom.intro },
  );
  await shot(`k01-sheet-sounds-${mode}`);
  await press("Escape");
  const back = await S();
  check("Esc closes the sheet and the focus goes back where it was (Play)", back.dialog === null && back.active === "play", { dialog: back.dialog, active: back.active });
  await press("F1");
  const f1 = (await S()).dialog;
  await press("Escape");
  check("F1 opens the sheet too", f1 === "Keyboard shortcuts", f1);
  await blur();
});

// From 961px wide and over 500px tall, Tab follows the deck's rows as drawn (src/styles/deck.css
// reading-flow): the timeline, the Lead sound, View and TAB beside it, then the control row. Where the
// speed presets sit in a popover (up to 1359px wide), Tab goes from the gauge through the open popover
// and on to −, and Shift+Tab from its first chip goes back to the gauge.
if (!phone)
  await step("1l. Desktop: Tab through the deck by its rows, and out of the open speed presets", async () => {
    await settle();
    await setSize(1280, 800);
    const at = () =>
      page.evaluate(() => {
        const e = document.activeElement;
        if (!e || e === document.body) return "body";
        return e.dataset.speed ? `${e.dataset.speed}%` : e.id || e.className || e.tagName;
      });
    const walk = async (key, presses) => {
      const seen = [];
      for (let i = 0; i < presses; i++) {
        await press(key, 80);
        seen.push(await at());
      }
      return seen;
    };
    const openPresets = async () => {
      await keyboardFocus("#speed-presets-btn");
      await press("Enter", 100);
      return waitFor(() => {
        const pop = document.querySelector("#speed-presets");
        return pop.matches(":popover-open") && !pop.classList.contains("placing");
      }, null, 3000);
    };
    await keyboardFocus("#seek");
    const rows = ["seek", ...(await walk("Tab", 6))];
    check(
      "1280×800: Tab goes through the deck by its rows (the timeline, the Lead sound, View and TAB beside it, then the control row)",
      rows.join() === "seek,sound,inst-view,tab-toggle,tab-options-btn,previous,play",
      rows,
    );
    await blur();
    const opened = await openPresets();
    const through = await walk("Tab", 6);
    const back = await walk("Shift+Tab", 1);
    check(
      "1280×800, the speed presets open: Tab goes through 25–100% and Trainer, then on to − (Decrease tempo); Shift+Tab from − goes back to Trainer",
      opened && through.join() === "25%,50%,75%,100%,trainer-btn,slower" && back[0] === "trainer-btn",
      { opened, through, back },
    );
    await settle();
    const reopened = await openPresets();
    const first = await walk("Tab", 1);
    const gauge = await walk("Shift+Tab", 1);
    check(
      "1280×800, the speed presets open: Shift+Tab from the first chip goes back to the gauge",
      reopened && first[0] === "25%" && gauge[0] === "speed-presets-btn",
      { reopened, first, gauge },
    );
    await settle();
    await setSize(...BASE);
  });

// ── 2. A Recording session without sheet music ──────────────────────────────────────────────────
await step("2. A Recording session: every key, and nothing where it needs sheet music", async () => {
  await settle();
  await page.setInputFiles("#file", sessionWav);
  const opened = (await sessionShown("recording", 20000)) && (await waitFor(() => document.querySelector("#recording-dock").dataset.state === "ready", null, 20000));
  await page.waitForTimeout(400);
  check("An audio file opened on the demo the app starts with is a Recording session", opened, (await S()).session);
  if (!opened) return;
  await blur();
  const at = async () => (await S()).seek;
  await press("Home");
  const s0 = await at();
  await press("ArrowRight");
  const s1 = await at();
  await press("ArrowRight");
  const s2 = await at();
  await press("ArrowLeft");
  const s3 = await at();
  await clearToasts();
  await press("Control+ArrowRight");
  const s4 = await at();
  const hinted = (await toasts()).filter((t) => /^Sync score/.test(t));
  await press("Shift+ArrowLeft");
  const s5 = await at();
  await press("Shift+ArrowRight");
  const s6 = await at();
  check(
    "→ and ← jump 5 s, Ctrl+→ too (no sheet music: no Sync score hint), Shift+← and Shift+→ 1 s",
    near(s0, 0, 0.02) && near(s1, 5, 0.05) && near(s2, 10, 0.05) && near(s3, 5, 0.05) && near(s4, 10, 0.05) && hinted.length === 0 && near(s5, 9, 0.05) && near(s6, 10, 0.05),
    { s0, s1, s2, s3, s4, hinted, s5, s6 },
  );
  await press("j");
  const j1 = await at();
  await press("l");
  const l1 = await at();
  await press("l");
  const l2 = await at();
  check("J and L jump 10 s back and on, stopping at the ends", near(j1, 0, 0.05) && near(l1, 10, 0.05) && near(l2, SESSION_SECONDS, 0.05), { j1, l1, l2 });
  await press("Home");
  await press(".");
  const f1 = await at();
  await press(".");
  const f2 = await at();
  await press(",");
  const f3 = await at();
  check(". and , step a frame (1/30 s) on and back", near(f1, 1 / 30, 0.011) && near(f2, 2 / 30, 0.011) && near(f3, 1 / 30, 0.011), { f1, f2, f3 });
  await press("End");
  const e = await at();
  await press("5");
  const p5 = await at();
  await press("Home");
  const h = await at();
  check("End goes to the end, 5 half way, Home to the start", near(e, SESSION_SECONDS, 0.05) && near(p5, SESSION_SECONDS / 2, 0.05) && near(h, 0, 0.02), { e, p5, h });

  await press("5");
  await press(" ");
  const playing = await untilPlay("Pause", 5000);
  await page.waitForTimeout(700);
  const ran = await at();
  // The engine lands a jump while it plays a moment later (its next segment).
  await press("p", 0);
  const rewound = await waitFor(() => document.querySelector("#seek").valueAsNumber < 6.5, null, 2000);
  const fromP = await at();
  const stillPlaying = (await S()).play;
  await press("Escape");
  const stopped = await untilPlay("Play", 5000);
  check("Space plays; P plays again from where the cursor was put (half way), playing on; Esc stops", playing && ran > 6.2 && rewound && fromP >= 5.99 && stillPlaying === "Pause" && stopped, {
    playing,
    ran,
    rewound,
    fromP,
    stillPlaying,
    stopped,
  });

  await press("2"); // 2.4 s
  await clearToasts();
  await press("a");
  await press("6"); // 7.2 s
  await press("b");
  const looped = await S();
  const saidLoop = await toasts();
  await press("r");
  const off = (await S()).loop;
  await press("r");
  const on = (await S()).loop;
  await press("Home");
  const home = await at();
  check(
    "A and B make a loop from 0:02.4 to 0:07.2, R turns it off and on, Home goes to its start",
    saidLoop.some((t) => /^Loop starts at 0:02\.4/.test(t)) && saidLoop.some((t) => /^Looping /.test(t)) && looped.loop === "true" && off === "false" && on === "true" && near(home, 2.4, 0.05),
    { saidLoop, off, on, home },
  );
  await clearToasts();
  await press("z");
  const zoomed = await S();
  await press("z");
  const whole = await S();
  const saidZoom = await toasts();
  check(
    "Z zooms the timeline to the loop, and back to the whole",
    zoomed.seekMin > 0 && zoomed.seekMax < SESSION_SECONDS && near(whole.seekMin, 0, 0.001) && saidZoom.includes("Timeline zoomed to the loop") && saidZoom.includes("Whole timeline"),
    { zoomed: [zoomed.seekMin, zoomed.seekMax], whole: [whole.seekMin, whole.seekMax], saidZoom },
  );
  await clearToasts();
  await press("s");
  await press("s");
  const saidTrainer = await toasts();
  await clearToasts();
  await press("Shift+KeyR");
  const cleared = await S();
  const saidClear = await toasts();
  check(
    "S turns the speed trainer on and off; Shift+R clears the loop",
    saidTrainer.some((t) => /^Speed trainer on/.test(t)) && saidTrainer.includes("Speed trainer off") && cleared.loop === "false" && saidClear.includes("Loop cleared"),
    { saidTrainer, loop: cleared.loop, saidClear },
  );
  await press("n");
  const speed = async () => Number((await S()).tempo);
  const sp0 = await speed();
  await press("-");
  const sp1 = await speed();
  await press("+");
  const sp2 = await speed();
  await press("<");
  const sp3 = await speed();
  await press(">");
  const sp4 = await speed();
  check("− and + (and < and >) change the speed by 5%, N back to 100%", sp0 === 100 && sp1 === 95 && sp2 === 100 && sp3 === 95 && sp4 === 100, { sp0, sp1, sp2, sp3, sp4 });
  await clearToasts();
  await press("]");
  const up = await waitFor(() => !document.querySelector("#transpose-reset").hidden, null, 5000);
  const zeroTitle = () => page.evaluate(() => document.querySelector("#transpose-reset").title);
  const titleKeyOnly = await zeroTitle();
  await press("}");
  const saidFine = await toasts();
  const titleFineTuned = await zeroTitle();
  await clearToasts();
  await press("\\");
  const back = await waitFor(() => document.querySelector("#transpose-reset").hidden, null, 5000);
  const saidReset = await toasts();
  check(
    "] moves the recording's key up, Shift+] its fine tune 5 cents, \\ brings both back",
    up && saidFine.some((t) => /^Fine tune \+5¢/.test(t)) && back && saidReset.includes("Back to the original key and fine tune 0¢."),
    { up, saidFine, back, saidReset },
  );
  // The key's 0 keeps the fine tune, which \ sets to 0: its tooltip names \ only while there is none.
  check(
    "The key's 0 names \\ in its tooltip, but not once a fine tune is set (which \\ would also set to 0)",
    titleKeyOnly.includes("(\\)") && !titleFineTuned.includes("(\\)"),
    { titleKeyOnly, titleFineTuned },
  );
  const v0 = (await S()).volume;
  await clearToasts();
  await press("ArrowDown");
  await press("ArrowUp");
  await press("Shift+KeyM");
  const m = (await S()).volume;
  await press("Shift+KeyM");
  const saidVolume = await toasts();
  check("↓ ↑ and Shift+M work in a session too", saidVolume.includes(`Volume ${v0 - 5}%`) && saidVolume.includes("Muted") && m === 0 && (await S()).volume === v0, saidVolume);

  const before = await S();
  await clearToasts();
  for (const k of ["v", "i", "x", "m", "c", "Control+Equal", "Control+Minus", "Control+Digit0", "Control+Digit1", "Control+Digit2", "Control+Digit3", "Shift+KeyT", "Control+KeyP"]) await press(k, 120);
  const after = await S();
  const said = await toasts();
  check(
    "Without sheet music V, I, X, M, C, the zoom keys, Ctrl+1/2/3, Shift+T and Ctrl+P do nothing, and say nothing",
    said.length === 0 &&
      after.dialog === null &&
      after.session === "recording" &&
      after.zoom === before.zoom &&
      after.tab === before.tab &&
      after.instView === before.instView &&
      after.metro === before.metro &&
      after.countIn === before.countIn &&
      !after.focusMode,
    { said, dialog: after.dialog, session: after.session },
  );
  await press("t");
  const tuner = (await S()).dialog;
  await press("Escape");
  await press("y");
  const find = (await S()).dialog;
  await press("Escape");
  check("T opens the tuner and Y Find on YouTube in a Recording session", tuner === "Instrument tuner" && find === "Find on YouTube", { tuner, find });
  await settle();
  await hintsCheck("a Recording session", { source: "recording", hasScore: false, synced: false, key: true, cents: true, tab: false, narrowTop: phone });
  await press("?");
  const sheet = await sheetCheck({ source: "recording", hasScore: false, synced: false, key: true, cents: true, tab: false });
  check(
    "The sheet in a Recording session marks what needs sheet music, and that Ctrl+← / → are 5 s here",
    sheet.ok && /without sheet music\.$/.test(sheet.dom.intro),
    { wrong: sheet.wrong, off: sheet.off },
  );
  await shot(`k02-sheet-recording-session-${mode}`);
  await press("Escape");
});

// ── 3. A YouTube session without sheet music ────────────────────────────────────────────────────
let youtubeOnline = false;
await step("3. A YouTube session", async () => {
  await settle();
  await chooser();
  await page.fill("#new-song-link", `https://youtu.be/${VIDEO}`);
  await page.press("#new-song-link", "Enter");
  const opened = await sessionShown("youtube", 15000);
  check("A YouTube link in the chooser starts a YouTube session", opened, (await S()).session);
  if (!opened) return;
  youtubeOnline = await videoLoaded(30000);
  if (!youtubeOnline) return skip("The keys in a YouTube session", "YouTube did not load the video here");
  await page.waitForTimeout(1000);
  await settle();
  await press("Home");
  await seekNear(0);
  await press("ArrowRight");
  const r = await seekNear(5);
  await press("l");
  const l = await seekNear(15);
  await press("j");
  const j = await seekNear(5);
  await press("ArrowLeft");
  const lf = await seekNear(0);
  check("In a YouTube session → jumps 5 s, L 10 s on, J 10 s back, ← 5 s back", r && l && j && lf, { r, l, j, lf, seek: (await S()).seek });
  await press(" ");
  const playing = await untilPlay("Pause", 15000);
  await page.waitForTimeout(600);
  await press(" ");
  const paused = await untilPlay("Play", 8000);
  check("Space plays and pauses the video", playing && paused, { playing, paused });
  const before = await S();
  await clearToasts();
  for (const k of ["v", "i", "x", "m", "c", "Control+Equal", "Control+Digit1", "Shift+KeyT"]) await press(k, 120);
  const after = await S();
  const said = await toasts();
  check(
    "In a YouTube session V, I, X, M, C, Ctrl+=, Ctrl+1 and Shift+T do nothing: the video stays where it is",
    said.length === 0 && after.dialog === null && after.session === "youtube" && after.video === before.video && after.video && after.zoom === before.zoom,
    { said, dialog: after.dialog, video: [before.video, after.video] },
  );
  await press("y");
  const find = (await S()).dialog;
  await press("Escape");
  check("Y finds another video for the session", find === "Find on YouTube", find);
  await settle();
  await hintsCheck("a YouTube session", { source: "youtube", hasScore: false, synced: false, tab: false, narrowTop: phone }, { skip: ["tone-btn"] });
  await press("?");
  const sheet = await sheetCheck({ source: "youtube", hasScore: false, synced: false, tab: false }, { skipNeeds: ["key", "cents"] });
  check("The sheet in a YouTube session marks what needs sheet music", sheet.ok && /without sheet music\.$/.test(sheet.dom.intro), { wrong: sheet.wrong, off: sheet.off });
  await shot(`k03-sheet-youtube-session-${mode}`);
  await press("Escape");
});

// ── 4. Recording with the demo score ────────────────────────────────────────────────────────────
let recordingReady = false;
await step("4a. Recording with the demo score", async () => {
  await settle();
  await chooseDemo();
  await page.setInputFiles("#file", clickWav);
  recordingReady = await waitFor(
    () => document.querySelector("#recording-dock").dataset.state === "ready" && document.querySelector("#source-recording").getAttribute("aria-pressed") === "true",
    null,
    30000,
  );
  await page.waitForTimeout(400);
  check("The click track opens as the demo score's Recording", recordingReady, (await S()).source);
  if (!recordingReady) return;
  await settle();
  const at = async () => (await S()).seek;
  await press("Home");
  await press("ArrowRight");
  const r1 = await at();
  await press("ArrowLeft");
  const r0 = await at();
  await clearToasts();
  await press("Control+ArrowRight");
  const c1 = await at();
  const hint1 = await toasts();
  await clearToasts();
  await press("Control+ArrowRight");
  const c2 = await at();
  const hint2 = await toasts();
  check(
    "With a score on Recording → and ← jump 5 s; before Sync score Ctrl+→ too, and the first time a toast says Sync score makes them measures",
    near(r1, 5, 0.05) && near(r0, 0, 0.05) && near(c1, 5, 0.05) && near(c2, 10, 0.05) && hint1.includes("Sync score to step by measure with Ctrl + ← / →") && hint2.length === 0,
    { r1, r0, c1, c2, hint1, hint2 },
  );
  await press("Shift+ArrowRight");
  const s1 = await at();
  await press("j");
  const j = await at();
  await press("l");
  const l = await at();
  await press(".");
  const f = await at();
  await press("End");
  const e = await at();
  await press("5");
  const p5 = await at();
  check(
    "Shift+→ 1 s, J and L 10 s, . a frame, End the end, 5 half way",
    near(s1, 11, 0.05) && near(j, 1, 0.05) && near(l, 11, 0.05) && near(f - l, 1 / 30, 0.011) && near(e, CLICK_SECONDS, 0.05) && near(p5, CLICK_SECONDS / 2, 0.05),
    { s1, j, l, f, e, p5 },
  );
  await clearToasts();
  for (const k of ["m", "c", "v", "z"]) await press(k);
  const said = await toasts();
  check(
    "M, C and V say they are Sounds' and YouTube's; Z without a loop says to make one",
    said.includes("The metronome works with Sounds.") && said.includes("The count-in works with Sounds.") && said.includes("Hiding the video works with YouTube.") && said.includes("Make a loop first: press Loop."),
    said,
  );
  await clearToasts();
  await press("}");
  await press("\\");
  const fine = await toasts();
  check("Shift+] tunes the recording 5 cents up; \\ brings it back", fine.some((t) => /^Fine tune \+5¢/.test(t)) && fine.includes("Back to the original key and fine tune 0¢."), fine);
  await hintsCheck("Recording with the demo score, before Sync score", { source: "recording", hasScore: true, synced: false, key: true, cents: true, tab: true, narrowTop: phone });
  await press("?");
  const sheet = await sheetCheck({ source: "recording", hasScore: true, synced: false, key: true, cents: true, tab: true });
  check(
    "The sheet on a Recording: Ctrl+← / → “5 s until Sync score”, M and C “Sounds only”, V “YouTube only”",
    sheet.ok && /on a Recording\.$/.test(sheet.dom.intro),
    { wrong: sheet.wrong, off: sheet.off },
  );
  await shot(`k04-sheet-recording-${mode}`);
  await press("Escape");
});

await step("4b. Sync score: T, Enter, Backspace and Esc wherever the focus is", async () => {
  if (!recordingReady) return skip("The sync keys", "the click track did not open");
  await settle();
  // A loop first (10 s to 15 s), for its grips.
  await press("Home");
  await press("l");
  await press("r");
  const loopOn = (await S()).loop === "true";
  const marks = () =>
    page.evaluate(() => {
      const m = /^(\d+) marks?\b/.exec(document.querySelector("#sync-status").textContent.trim());
      return m ? Number(m[1]) : 0;
    });
  const startSync = async () => {
    if (!(await S()).syncing) {
      await page.click("#rec-sync");
      await waitFor(() => document.body.classList.contains("syncing"), null, 5000);
    }
    await blur();
    await page.waitForTimeout(150);
  };
  const isShown = (s) => {
    const e = document.querySelector(s);
    return Boolean(e && !e.hidden && !e.disabled && e.getClientRects().length && getComputedStyle(e).visibility !== "hidden");
  };
  const shownNow = (selector) => page.evaluate(isShown, selector);
  const dropdown = await firstShown(["#transpose-key", "#inst-view", "#sound"]);
  // While syncing T taps and Esc finishes: the Tuner names no key then (the sync bar's Tap does), and
  // the sheet says what T and Esc do. Esc closes the sheet, and sync mode stays on.
  await startSync();
  await hintsCheck("Recording with the demo score, while syncing", { source: "recording", hasScore: true, synced: false, syncing: true, key: true, cents: true, tab: true, narrowTop: phone });
  await press("?");
  const syncSheet = await sheetCheck({ source: "recording", hasScore: true, synced: false, syncing: true, key: true, cents: true, tab: true });
  await press("Escape");
  const afterSheet = await S();
  check(
    "While syncing the sheet marks T “Taps a downbeat” and Esc “Finishes syncing”; Esc closes it and sync mode stays",
    syncSheet.ok && syncSheet.off.includes("T: Taps a downbeat") && syncSheet.off.includes("Esc: Finishes syncing") && /while syncing\.$/.test(syncSheet.dom.intro) && afterSheet.dialog === null && afterSheet.syncing,
    { wrong: syncSheet.wrong, off: syncSheet.off, intro: syncSheet.dom.intro, dialog: afterSheet.dialog, syncing: afterSheet.syncing },
  );
  // kind: "tap" (T and Enter tap), "press" (Enter presses it), "popover" (tap; Esc closes the popover
  // first), "field" (the field keeps T, Enter and Backspace; Esc leaves it first).
  const cases = [
    { name: "the sync bar", selector: "#sync-bar", kind: "tap" },
    { name: "a loop grip", selector: "#loop-a", kind: "tap" },
    { name: "the timeline", selector: "#seek", kind: "tap" },
    { name: "a measure", selector: ".engraving-measure[tabindex='0']", kind: "press" },
    { name: `a deck dropdown (${dropdown})`, selector: dropdown, kind: "tap" },
    { name: "a Tone slider", selector: "#tone-pop .tone-slider:not(:disabled)", kind: "popover", opener: "#tone-btn" },
    { name: "the BPM field", selector: "#sync-bpm", kind: "field" },
  ];
  for (const c of cases) {
    await startSync();
    if (c.opener) {
      if (!(await shownNow(c.opener))) {
        skip(`Sync keys with the focus on ${c.name}`, `${c.opener} is not on screen while syncing at this size`);
        continue;
      }
      await page.click(c.opener);
      await waitFor(isShown, c.selector, 3000); // the panel's sliders are there before it shows
    }
    if (!c.selector || !(await shownNow(c.selector))) {
      skip(`Sync keys with the focus on ${c.name}`, `${c.selector} is not on screen here${c.name === "a loop grip" ? ` (loop on: ${loopOn})` : ""}`);
      continue;
    }
    await keyboardFocus(c.selector);
    const value = await page.evaluate((s) => document.querySelector(s).value ?? null, c.selector);
    const n0 = await marks();
    await clearToasts();
    await press("t");
    const n1 = await marks();
    await press("Backspace");
    const n2 = await marks();
    await press("Enter");
    const n3 = await marks();
    const picked = (await toasts()).filter((t) => /^Next tap marks bar /.test(t));
    if (n3 > n2) await press("Backspace");
    const n4 = await marks();
    const kept = await page.evaluate((s) => document.activeElement === document.querySelector(s), c.selector);
    const valueAfter = await page.evaluate((s) => document.querySelector(s).value ?? null, c.selector);
    if (c.kind === "field") await keyboardFocus(c.selector);
    await press("Escape");
    const first = await S();
    let second = first;
    if (c.kind === "popover" || c.kind === "field") {
      await press("Escape");
      second = await S();
    }
    const detail = { n: [n0, n1, n2, n3, n4], picked, kept, value: [value, valueAfter], first: first.syncing, second: second.syncing, active: second.active };
    if (c.kind === "field") {
      check(
        `Sync keys with the focus on ${c.name}: T, Backspace and Enter are the field's; Esc leaves the field, the next Esc finishes`,
        n1 === n0 && n2 === n0 && n3 === n0 && first.syncing && first.active !== "sync-bpm" && !second.syncing,
        detail,
      );
    } else if (c.kind === "press") {
      check(
        `Sync keys with the focus on ${c.name}: T taps, Backspace undoes, Enter presses the measure (the next tap marks it), Esc finishes`,
        n1 === n0 + 1 && n2 === n0 && n3 === n0 && picked.length === 1 && kept && !first.syncing,
        detail,
      );
    } else {
      check(
        `Sync keys with the focus on ${c.name}: T and Enter tap, Backspace undoes${c.kind === "popover" ? ", Esc closes the popover first and the next Esc finishes" : ", Esc finishes"}`,
        n1 === n0 + 1 && n2 === n0 && n3 === n0 + 1 && n4 === n0 && kept && value === valueAfter && (c.kind === "popover" ? first.syncing && !second.syncing : !first.syncing),
        detail,
      );
    }
  }
  await settle();
  await press("Shift+KeyR");
});

await step("4c. Synced: Ctrl+← and Ctrl+→ step measures", async () => {
  if (!recordingReady) return skip("Synced measure keys", "the click track did not open");
  await settle();
  await seekTo(downbeat(0));
  await page.click("#rec-sync");
  await waitFor(() => document.body.classList.contains("syncing"), null, 5000);
  await blur();
  await press("t");
  await page.fill("#sync-bpm", "100");
  await page.press("#sync-bpm", "Enter");
  await page.waitForTimeout(300);
  const typed = (await S()).syncStatus;
  await blur();
  await press("Escape");
  const done = await S();
  check("Quick sync from the keyboard: T on the first downbeat, a typed 100 BPM, Esc: synced", /^Synced \(16 measures\)/.test(typed) && !done.syncing, { typed, syncing: done.syncing });
  await seekTo(downbeat(3) + 0.05);
  const b0 = barOf((await S()).bar);
  await press("Control+ArrowRight");
  const c1 = await S();
  await press("Control+ArrowRight");
  const c2 = await S();
  await press("Control+ArrowLeft");
  const c3 = await S();
  await press("ArrowRight");
  const r = await S();
  check(
    "Synced, Ctrl+→ and Ctrl+← step measures by the recording's bar lines; → still jumps 5 s",
    b0?.bar === 4 && barOf(c1.bar)?.bar === 5 && near(c1.seek, downbeat(4), 0.05) && barOf(c2.bar)?.bar === 6 && barOf(c3.bar)?.bar === 5 && near(r.seek, c3.seek + 5, 0.05),
    { b0, c1: [c1.bar, c1.seek], c2: c2.bar, c3: [c3.bar, c3.seek], r: r.seek },
  );
  await hintsCheck("Recording with the demo score, synced", { source: "recording", hasScore: true, synced: true, key: true, cents: true, tab: true, narrowTop: phone });
  await press("?");
  const sheet = await sheetCheck({ source: "recording", hasScore: true, synced: true, key: true, cents: true, tab: true });
  check("Synced, the sheet no longer marks Ctrl+← / →", sheet.ok && !sheet.off.some((o) => /^Ctrl \+ ← \/ →/.test(o)), { wrong: sheet.wrong, off: sheet.off });
  await press("Escape");
});

// ── 5. YouTube with the demo score ──────────────────────────────────────────────────────────────
await step("5. YouTube with the demo score", async () => {
  await settle();
  await press("Control+Digit2");
  await waitFor(() => document.querySelector("#source-youtube").getAttribute("aria-pressed") === "true", null, 8000);
  // V hides the video with its dock; the next score opened on YouTube shows its own again.
  const shownFirst = (await S()).dock;
  await press("v");
  const hiddenNow = (await S()).dock;
  await chooseDemo();
  await waitFor(() => !document.querySelector("#youtube-dock").hidden, null, 5000);
  const reopened = await S();
  check(
    "After V hid the video, the next score opened on YouTube shows its video dock again",
    shownFirst && !hiddenNow && reopened.source === "youtube" && reopened.dock,
    { shownFirst, hiddenNow, source: reopened.source, dock: reopened.dock },
  );
  // Where the fine tune cannot change, the sheet's note on Shift + [ / ] is the reason its toast gives
  // ("Choose a YouTube recording first"), not "Not available here".
  await clearToasts();
  await press("Shift+BracketRight");
  const tuneSaid = (await toasts()).at(-1) || "";
  await press("?");
  const tuneNote = await page.evaluate(
    () => [...document.querySelectorAll("#dialog[open] .shortcut-row")].find((r) => r.querySelector("dt").textContent.includes("Shift + ["))?.querySelector(".shortcut-why")?.textContent.trim() ?? "",
  );
  await press("Escape");
  const tuned = /^Fine tune /.test(tuneSaid);
  if (tuned) await press("\\");
  check(
    "On YouTube the sheet's note on Shift + [ / ] gives the reason Shift+] says (none where it tunes)",
    tuneSaid !== "" && (tuned ? tuneNote === "" : tuneNote === tuneSaid.split(/(?<=[.!?])\s+/)[0].replace(/\.$/, "") && tuneNote !== "Not available here"),
    { said: tuneSaid, note: tuneNote },
  );
  await press("y");
  const picker = (await S()).dialog;
  check("Y on YouTube opens its search for the score", picker === "Choose YouTube recording", picker);
  if (!youtubeOnline) {
    await press("Escape");
    return skip("The keys on YouTube with a score", "YouTube did not load a video here (step 3)");
  }
  await page.fill("#dialog[open] .yt-search-row input", `https://www.youtube.com/watch?v=${VIDEO}`);
  await page.click("#dialog[open] .yt-search-row button[type=submit]", { timeout: 30000 });
  await page.click(`#dialog[open] .yt-result-row:has-text("${VIDEO}")`, { timeout: 15000 }).catch(() => {});
  await waitFor(() => !document.querySelector("#dialog").open, null, 5000);
  if (!(await videoLoaded(30000))) return skip("The keys on YouTube with a score", "YouTube did not load the video for the score here");
  await page.waitForTimeout(1000);
  await settle();
  await press("Home");
  await seekNear(0);
  await clearToasts();
  await press("Control+ArrowRight");
  const c1 = await seekNear(5);
  const hint = (await toasts()).filter((t) => /^Sync score/.test(t));
  await press("ArrowRight");
  const r1 = await seekNear(10);
  check("On YouTube with a score, before Sync score, Ctrl+→ and → jump 5 s; the Sync score hint showed once this run already, not again", c1 && r1 && hint.length === 0, {
    c1,
    r1,
    hint,
  });
  await press(" ");
  const playing = await untilPlay("Pause", 15000);
  await page.waitForTimeout(500);
  await clearToasts();
  await press("v");
  const hid = await S();
  const saidV = await toasts();
  await press("v");
  const shownAgain = await S();
  await press("v");
  await press(" ");
  const playing2 = await untilPlay("Pause", 15000);
  const shownByPlay = await S();
  await press(" ");
  await untilPlay("Play", 8000);
  check(
    "V hides the video (it pauses) and V shows it again; Play shows it too",
    playing && !hid.dock && hid.play === "Play" && saidV.includes("Video hidden · Press V or Play to show it again") && shownAgain.dock && playing2 && shownByPlay.dock,
    { playing, hid: [hid.dock, hid.play], saidV, shownAgain: shownAgain.dock, playing2, shownByPlay: shownByPlay.dock },
  );
  await clearToasts();
  await press("m");
  const saidM = await toasts();
  check("M on YouTube says the metronome is Sounds'", saidM.includes("The metronome works with Sounds."), saidM);
  await hintsCheck("YouTube with the demo score", { source: "youtube", hasScore: true, synced: false, tab: true, narrowTop: phone }, { skip: ["tone-btn"] });
  await press("?");
  const sheet = await sheetCheck({ source: "youtube", hasScore: true, synced: false, tab: true }, { skipNeeds: ["key", "cents"] });
  check(
    "The sheet on YouTube: V works here, M and C “Sounds only”, Ctrl+← / → “5 s until Sync score”",
    sheet.ok && /on YouTube\.$/.test(sheet.dom.intro),
    { wrong: sheet.wrong, off: sheet.off },
  );
  await shot(`k05-sheet-youtube-${mode}`);
  await press("Escape");
});

// ── 6. The Practice guide, and the sheet at three sizes ─────────────────────────────────────────
await step("6. The Practice guide's link, and the sheet at three sizes (five on phones)", async () => {
  await settle();
  await press("Control+Digit1");
  await waitFor(() => document.querySelector("#source-synth").getAttribute("aria-pressed") === "true", null, 8000);
  await page.evaluate(() => document.querySelector("#help").click());
  await waitFor(() => document.querySelector("#dialog").open, null, 5000);
  const guide = await page.evaluate(() => {
    const ps = [...document.querySelectorAll("#dialog-content p")];
    return {
      title: document.querySelector("#dialog-title").textContent.trim(),
      sessions: ps.find((p) => /without sheet music/.test(p.textContent))?.textContent ?? "",
      keys: [...document.querySelectorAll("#dialog-content kbd")].map((k) => k.textContent.trim()),
      link: document.querySelector("#dialog-content .guide-shortcuts")?.textContent.trim() ?? null,
    };
  });
  const named = ["Space", "P", "M", "C", "I", "T", "Z", "S", "\\", "?", "F1"].filter((k) => !guide.keys.includes(k));
  check("The Practice guide names the keys of what it explains (metronome M, count-in C, TAB Shift + T, loop A B, zoom Z, trainer S, \\ …) and links to all of them", guide.title === "Practice guide" && named.length === 0 && guide.link === "All keyboard shortcuts", {
    missing: named,
    link: guide.link,
  });
  check("…and its paragraph on practising without sheet music still names “Add sheet music” and “Recordings”", /Add sheet music/.test(guide.sessions) && /Recordings/.test(guide.sessions), guide.sessions);
  await shot(`k06-guide-${mode}`);
  // The guide is one scrolling text in its dialog, with no second scrollbar around it.
  const guideBox = await page.evaluate(() => {
    const d = document.querySelector("#dialog");
    return { over: d.scrollHeight - d.clientHeight, first: document.querySelector("#dialog-content p")?.textContent ?? "" };
  });
  check(
    "The guide names Ctrl + 1 / 2 / 3 with the three sources they switch, and its dialog shows one scrollbar",
    /three sources \(Ctrl \+ 1 \/ 2 \/ 3\):/.test(guideBox.first) && guideBox.over <= 1,
    { over: guideBox.over, first: guideBox.first.slice(0, 140) },
  );
  // From the guide's end the link shows the sheet from its top.
  await page.evaluate(() => {
    const c = document.querySelector("#dialog-content");
    c.scrollTop = c.scrollHeight;
  });
  await page.click("#dialog-content .guide-shortcuts");
  await page.waitForTimeout(200);
  const fromGuide = await S();
  const opened = await page.evaluate(() => {
    const content = document.querySelector("#dialog-content");
    const sheet = content.querySelector(".shortcut-sheet");
    return {
      focusedSheet: Boolean(sheet) && document.activeElement === sheet,
      scrollTop: content.scrollTop,
      dialogName: document.querySelector("#dialog").getAttribute("aria-labelledby"),
      sheetRole: sheet?.getAttribute("role") ?? null,
      sheetName: sheet?.getAttribute("aria-labelledby") ?? null,
    };
  });
  check(
    "“All keyboard shortcuts” at the guide's end shows the sheet from its top, focused; the dialog and the sheet are named by its title",
    fromGuide.dialog === "Keyboard shortcuts" && opened.focusedSheet && opened.scrollTop === 0 && opened.dialogName === "dialog-title" && opened.sheetRole === "region" && opened.sheetName === "dialog-title",
    { dialog: fromGuide.dialog, ...opened },
  );
  await press("Escape");
  // ? and F1 in the guide, which names them beside its link, open the sheet in its place.
  const inGuide = {};
  for (const key of ["?", "F1"]) {
    await settle();
    await page.evaluate(() => document.querySelector("#help").click());
    await waitFor(() => document.querySelector("#dialog").open, null, 5000);
    await press(key, 250);
    inGuide[key] = (await S()).dialog;
  }
  await settle();
  check("In the Practice guide ? and F1 open the sheet in its place", inGuide["?"] === "Keyboard shortcuts" && inGuide.F1 === "Keyboard shortcuts", inGuide);
  // The texts behind the guide's other two links start from their top too, and so does the guide after a
  // text that was closed at its end.
  const starts = {};
  const startOf = (name) => page.evaluate(() => {
    const c = document.querySelector("#dialog-content");
    const at = c.scrollTop;
    c.scrollTop = c.scrollHeight;
    return { title: document.querySelector("#dialog-title").textContent, at, end: c.scrollTop };
  }).then((start) => (starts[name] = start));
  for (const link of ["Sound credits", "Open-source licenses"]) {
    await page.evaluate(() => document.querySelector("#help").click());
    await startOf(`Guide before ${link}`);
    await page.evaluate((name) => [...document.querySelectorAll("#dialog-content button")].find((b) => b.textContent === name).click(), link);
    await waitFor(() => document.querySelector("#dialog-content .credits-text"), null, 8000);
    await startOf(link);
    await press("Escape");
  }
  await page.evaluate(() => document.querySelector("#help").click());
  await startOf("Guide after them");
  await settle();
  check(
    "Sound credits and Open-source licenses, opened from the guide's end, start at their top, and so does the guide after them",
    Object.values(starts).every((s) => s.at === 0) && starts["Open-source licenses"].end > 0 && starts["Guide after them"].end > 0,
    starts,
  );

  // Phones: upright, on their side, and the deck's smallest of each (the deck suite's matrix: 360×780, 340×720, 568×320).
  const sizes = phone ? [[390, 844], [667, 375], [360, 780], [340, 720], [568, 320]] : [[1440, 900], [390, 844], [667, 375]];
  for (const [w, h] of sizes) {
    await setSize(w, h);
    await settle();
    await keyboardFocus("#play");
    await press("?");
    const fit = await page.evaluate(() => {
      const box = (b) => ({ l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom) });
      const content = document.querySelector("#dialog-content");
      const cb = content.getBoundingClientRect();
      const bad = [];
      for (const row of content.querySelectorAll(".shortcut-row")) {
        const dt = row.querySelector("dt").getBoundingClientRect();
        const dd = row.querySelector("dd").getBoundingClientRect();
        const name = row.querySelector("dd").firstChild.textContent;
        if (dt.right > dd.left + 0.5) bad.push(`keys run into “${name}”`);
        for (const k of row.querySelectorAll("kbd")) {
          const kb = k.getBoundingClientRect();
          if (kb.right > dt.right + 0.5 || kb.left < dt.left - 0.5) bad.push(`“${k.textContent}” sticks out of its column`);
        }
        if (dd.right > cb.right + 0.5 || dt.left < cb.left - 0.5) bad.push(`“${name}” is cut off`);
      }
      const sheet = content.querySelector(".shortcut-sheet");
      const dialog = document.querySelector("#dialog");
      const offKey = content.querySelector(".shortcut-row.is-off kbd");
      const style = offKey ? getComputedStyle(offKey) : null;
      return {
        dialog: box(dialog.getBoundingClientRect()),
        vw: innerWidth,
        vh: innerHeight,
        sideways: content.scrollWidth - content.clientWidth,
        scrolls: content.scrollHeight > content.clientHeight + 1,
        // Only the content scrolls: the dialog around it does not (no second scrollbar, no Tab stop).
        dialogOver: dialog.scrollHeight - dialog.clientHeight,
        columns: getComputedStyle(sheet).columnCount,
        bad,
        pageX: document.documentElement.scrollWidth - innerWidth,
        offKey: style ? { color: style.color, background: style.backgroundColor, opacity: style.opacity } : null,
      };
    });
    const inside = fit.dialog.l >= 0 && fit.dialog.t >= 0 && fit.dialog.r <= fit.vw && fit.dialog.b <= fit.vh;
    check(
      `At ${w}×${h} the sheet fits the screen: nothing cut off or sideways, each key beside what it does${w >= 900 ? ", in two columns" : ""}, one scrollbar`,
      inside && fit.sideways <= 1 && fit.bad.length === 0 && fit.pageX <= 0 && (w < 900 || fit.columns === "2") && fit.dialogOver <= 1,
      fit,
    );
    if (w === sizes[0][0]) {
      const ratio = fit.offKey && fit.offKey.opacity === "1" ? contrast(fit.offKey.color, fit.offKey.background) : 0;
      check("A dimmed key still reads at 4.5:1 or more (its colour, not opacity)", ratio >= 4.5, { ...fit.offKey, ratio: Math.round(ratio * 100) / 100 });
    }
    let scrolled = { needed: fit.scrolls };
    if (fit.scrolls) {
      await press("End");
      const end = await page.evaluate(() => {
        const c = document.querySelector("#dialog-content");
        return c.scrollTop + c.clientHeight >= c.scrollHeight - 2;
      });
      await press("Home");
      const top = await page.evaluate(() => document.querySelector("#dialog-content").scrollTop === 0);
      scrolled = { needed: true, end, top };
    }
    await page.keyboard.press("Tab");
    const inDialog = await page.evaluate(() => document.querySelector("#dialog").contains(document.activeElement));
    check(`At ${w}×${h} the keys reach all of the sheet (End scrolls to its last row, Home back), and Tab stays in the dialog`, (!fit.scrolls || (scrolled.end && scrolled.top)) && inDialog, {
      ...scrolled,
      inDialog,
    });
    await shot(`k07-sheet-${w}x${h}-${mode}`);
    await press("Escape");
    const back = await S();
    check(`At ${w}×${h} Esc closes the sheet and the focus goes back to Play`, back.dialog === null && back.active === "play", { dialog: back.dialog, active: back.active });
  }
  await setSize(...BASE);
  await settle();

  // Closed scrolled down, the sheet opens again from its top.
  await keyboardFocus("#play");
  await press("?");
  await press("End");
  const endTop = await page.evaluate(() => document.querySelector("#dialog-content").scrollTop);
  await press("Escape");
  await press("?");
  const againTop = await page.evaluate(() => document.querySelector("#dialog-content").scrollTop);
  await press("Escape");
  check("Closed scrolled down, the sheet opens again from its top", againTop === 0, { endTop, againTop });

  // ? pressed in a popover, which the dialog closes: Esc gives the focus to the popover's button.
  await settle();
  const opener = await firstShown(phone ? ["#volume-btn", "#trainer-btn"] : ["#trainer-btn", "#volume-btn"]);
  if (!opener) skip("? from inside a popover", "neither the Speed trainer nor the Volume button is on screen here");
  else {
    await keyboardFocus(opener);
    await press("Enter", 400);
    await press("Tab", 200);
    const inside = await page.evaluate(() => {
      const a = document.activeElement;
      return { at: a?.id || a?.className || "", inPopover: Boolean(a?.closest?.("[popover]")) };
    });
    await press("?", 300);
    const sheetOpen = (await S()).dialog;
    await press("Escape", 300);
    const back = await page.evaluate(() => document.activeElement?.id || "body");
    check(`? from inside a popover (${opener}'s), then Esc: the focus goes back to ${opener}`, inside.inPopover && sheetOpen === "Keyboard shortcuts" && `#${back}` === opener, {
      inside,
      sheetOpen,
      back,
    });
  }
  await settle();
});

// ── 7. The layout with the key hints ────────────────────────────────────────────────────────────
await step("7. The practice screen's layout with the key hints", async () => {
  await settle();
  const m = await page.evaluate(() => {
    const over = (s) => {
      const e = document.querySelector(s);
      return e ? e.scrollWidth - e.clientWidth : 0;
    };
    const open = document.querySelector("#open");
    const volume = document.querySelector("#volume-btn");
    return {
      pageX: document.documentElement.scrollWidth - innerWidth,
      deckX: over(".deck-controls"),
      topX: over(".topbar-actions"),
      open: { title: open.getAttribute("title"), aria: open.getAttribute("aria-keyshortcuts") },
      volume: volume.getAttribute("title"),
    };
  });
  // The hints are titles and aria-keyshortcuts only: the page must not scroll sideways. The deck's
  // and the top bar's own overflow are the layout's (master's phone top bar is 3 px over already),
  // so they are only reported.
  check(
    phone
      ? "On a phone the page does not scroll sideways with the hints, and Open, which opens New song there, names no key"
      : "On a desktop the page does not scroll sideways, and Open names Ctrl+O",
    m.pageX <= 0 && (phone ? !/\(Ctrl\+O\)/.test(m.open.title || "") && m.open.aria === null : /\(Ctrl\+O\)$/.test(m.open.title || "") && m.open.aria === "Control+O") && /\(↑ \/ ↓\)$/.test(m.volume || ""),
    m,
  );
  await shot(`k08-practice-screen-${mode}`);
});

report.notes.push({ pageErrors });
check("No page errors", pageErrors.length === 0, pageErrors.slice(0, 5));
await finish();
