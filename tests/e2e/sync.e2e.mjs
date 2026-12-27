// End-to-end check of Sync score in the built app: the score follows a Recording once synced. A
// click track (WAV written at run time: 100 BPM in 4/4, a 1.5 s intro, then the demo's 16 measures)
// is opened as the demo's Recording; the test taps along with it, checks the cursor and the bar
// readout follow it within a beat, quick sync with a typed and a tapped tempo, a refining tap,
// saving across a reload, Clear sync (for good) and Sync again, the keys (a start from the keyboard,
// T on a dropdown that kept focus), the layout of sync mode at several window sizes, and in two
// demo songs Tap tempo in 7/8 (its felt beats, 3+2+2) and a pickup measure after quick sync.
// The sync of a score with repeats (v 2) under openstand-sync2: beside an older build's v 1, read first
// after a reload and cleared in both forms, and a v 2 left for a score that plays straight taken
// away by the v 1 a change writes.
// With the timeline and Tone (step 4b): the timeline's measure ticks and numbers (also
// zoomed), loops that snap to the bar lines and say "Looping measures 5–8", a loop drawn on the score
// looping those measures' times, and one key per file for its loop, tone and sync. With
// sessions: that key carries the file's fingerprint (rec:<bytes>:<ms>:<fp>), and the demo is
// chosen from the library before the click track is opened (a file opened on the unchosen demo
// starts a session).
// Electron driven by Playwright (playwright-core), as tests/e2e/sources.e2e.mjs.
// Usage, from the project folder, after `npm run build`:
//   node tests/e2e/sync.e2e.mjs desktop [outDir]    1440×900 window, mouse (also 1366×768, 961×700)
//   node tests/e2e/sync.e2e.mjs mobile [outDir]     390×844 viewport, touch (also 360×740, 667×375, 820×1180)
// Everything goes to outDir (default: <temp>/openstand-sync-<mode>): screenshots, report.json, the
// click track and a fresh Electron profile. The window never shows (transparent, click-through,
// unfocusable, muted) and a hard timeout stops the Electron this run started. APP_DIR may point at
// another app folder holding dist/ and desktop/. Nothing here needs the network: YouTube sync is the
// same code with another media, and only its layout is checked here (the player cannot load
// offline). Exits 1 when any check fails.
import { mkdirSync, mkdtempSync, writeFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { colorScheme } from "./hidden-launch.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const project = resolve(process.env.APP_DIR || root);
const require = createRequire(join(root, "package.json"));
const { _electron } = require("playwright-core");
const electronPath = require("electron");

const mode = process.argv[2] || "desktop";
const phone = mode === "mobile";
const out = resolve(process.argv[3] || join(tmpdir(), "openstand-sync-" + mode));
mkdirSync(out, { recursive: true });
const report = { mode, checks: [], errors: [], notes: [] };
const check = (name, pass, detail = "") => {
  report.checks.push({ name, pass: Boolean(pass), detail });
  console.log((pass ? "PASS " : "FAIL ") + name + (detail ? "  — " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : ""));
};
const save = () => writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));

// ── The click track: 100 BPM (a beat every 0.6 s) in 4/4 after a 1.5 s intro, as many measures as
// the demo has (16), then 1.1 s of silence. The first beat of each measure is a higher click.
const BEAT = 0.6;
const INTRO = 1.5;
const BARS = 16;
const BAR = 4 * BEAT;
const SECONDS = INTRO + BARS * BAR + 1.1; // 41.0
const downbeat = (bar) => INTRO + bar * BAR; // bar: 0-based
function writeClickTrack(path, rate = 22050) {
  const frames = Math.round(SECONDS * rate);
  const data = Buffer.alloc(frames * 2);
  for (let beat = 0; beat < BARS * 4; beat++) {
    const start = Math.round((INTRO + beat * BEAT) * rate);
    const accent = beat % 4 === 0;
    const hz = accent ? 1760 : 880;
    const length = Math.round((accent ? 0.05 : 0.03) * rate);
    for (let i = 0; i < length && start + i < frames; i++) {
      const env = 1 - i / length;
      data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * env * (accent ? 0.8 : 0.5) * 32767), (start + i) * 2);
    }
  }
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); // PCM
  head.writeUInt16LE(1, 22); // mono
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36);
  head.writeUInt32LE(data.length, 40);
  writeFileSync(path, Buffer.concat([head, data]));
}
const wav = join(out, "click-100bpm-4-4.wav");
writeClickTrack(wav);
const wavBytes = statSync(wav).size;

// ── A launcher app that hides every window before it is first shown, then runs the real app.
const launcher = join(out, "hidden-launcher");
mkdirSync(launcher, { recursive: true });
writeFileSync(join(launcher, "package.json"), JSON.stringify({ name: "openstand-e2e-hidden", private: true, type: "module", main: "main.mjs" }));
writeFileSync(
  join(launcher, "main.mjs"),
  `import { app } from "electron";
import { pathToFileURL } from "node:url";
globalThis.__openstandE2eWindows = [];
app.on("browser-window-created", (_event, win) => {
  globalThis.__openstandE2eWindows.push({ visibleBeforeHiding: win.isVisible() });
  win.setOpacity(0);
  win.setIgnoreMouseEvents(true);
  win.setFocusable(false);
  win.setSkipTaskbar(true);
  win.webContents.setAudioMuted(true);
  win.webContents.setBackgroundThrottling(false);
});
await import(pathToFileURL(process.env.OPENSTAND_E2E_MAIN).href);
`,
);

const app = await _electron.launch({
  colorScheme,
  executablePath: electronPath,
  args: [
    launcher,
    "--user-data-dir=" + mkdtempSync(join(out, "profile-")),
    "--mute-audio",
    "--disable-features=CalculateNativeWinOcclusion",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
  ],
  cwd: project,
  env: { ...process.env, OPENSTAND_E2E_MAIN: join(project, "desktop", "main.mjs") },
});
const hardStop = setTimeout(() => {
  console.log("HARD TIMEOUT: stopping the Electron this run started");
  report.errors.push("hard timeout");
  save();
  try {
    app.process()?.kill();
  } catch {}
  process.exit(2);
}, 9 * 60 * 1000);
hardStop.unref();

const page = await app.firstWindow();
page.on("console", (m) => {
  if (m.type() === "error" && !/Permissions policy violation/.test(m.text())) report.errors.push("[console] " + m.text());
});
page.on("pageerror", (e) => report.errors.push("[pageerror] " + e.message));
page.on("filechooser", () => {}); // none may open on screen
const hidden = await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.webContents.setAudioMuted(true);
  return { created: globalThis.__openstandE2eWindows, opacity: win.getOpacity(), focusable: win.isFocusable(), muted: win.webContents.isAudioMuted() };
});
check(
  "The test window was hidden before it was first shown: transparent, never focused, muted",
  hidden.created.length >= 1 && hidden.created.every((w) => !w.visibleBeforeHiding) && hidden.opacity === 0 && !hidden.focusable && hidden.muted,
  hidden,
);
const cdp = await page.context().newCDPSession(page);
async function size(w, h, touch = phone) {
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: touch, maxTouchPoints: touch ? 5 : 1 });
  await app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setContentSize(Math.max(s[0], 520), Math.max(s[1], 400)), [w, h]);
  await page.setViewportSize({ width: w, height: h });
  await page.waitForTimeout(700);
}
const home = phone ? [390, 844] : [1440, 900];
await size(...home);
await page.waitForSelector(".engraving-measure", { timeout: 60000 });
await page.waitForTimeout(800);

// The toasts, in order (the toast is the app's live region).
const watchToasts = () =>
  page.evaluate(() => {
    window.__toasts = [];
    const toast = document.querySelector("#toast");
    new MutationObserver(() => {
      const s = toast.textContent.trim();
      if (s && window.__toasts.at(-1) !== s) window.__toasts.push(s);
    }).observe(toast, { childList: true, characterData: true, subtree: true });
  });
await watchToasts();
const toasts = () => page.evaluate(() => window.__toasts.slice());
const clearToasts = () => page.evaluate(() => (window.__toasts.length = 0));
const shot = (name) => page.screenshot({ path: join(out, name + ".png") });
const untilPlay = (label, timeout = 8000) =>
  page.waitForFunction((l) => document.querySelector("#play").getAttribute("aria-label") === l, label, { timeout }).then(
    () => true,
    () => false,
  );
const state = () =>
  page.evaluate(() => {
    const pill = document.querySelector("#rec-sync");
    const bar = document.querySelector("#sync-bar");
    const visibleText = (e) => (e && e.getClientRects().length ? e.textContent.trim() : "");
    return {
      bar: document.querySelector("#bar-label").textContent,
      cursor: document.querySelector(".engraving-measure.at-cursor")?.dataset.index ?? null,
      time: Number(document.querySelector("#seek").value),
      status: document.querySelector("#status").textContent,
      play: document.querySelector("#play").getAttribute("aria-label"),
      pill: pill && {
        shown: !pill.hidden && pill.getClientRects().length > 0,
        text: [...pill.querySelectorAll(".sync-pill-long, .sync-pill-short")].map(visibleText).filter(Boolean).join(""),
        name: pill.getAttribute("aria-label"),
        pressed: pill.getAttribute("aria-pressed"),
        menu: pill.getAttribute("popovertarget"),
        expanded: pill.getAttribute("aria-expanded"),
      },
      syncing: !bar.hidden && document.body.classList.contains("syncing"),
      follows: document.body.classList.contains("score-follows"),
      guide: document.querySelector("#sync-guide").textContent,
      syncStatus: document.querySelector("#sync-status").textContent,
      tapLabel: document.querySelector("#sync-tap .sync-tap-label").textContent,
      bpm: document.querySelector("#sync-bpm").value,
      undoDisabled: document.querySelector("#sync-undo").disabled,
    };
  });
// The stored sync of the demo and this click track: [key, value].
const stored = () =>
  page.evaluate((bytes) => {
    const keys = Object.keys(localStorage).filter((k) => k.startsWith(`openstand-sync:demo:rec:${bytes}:`));
    return keys.map((k) => [k, JSON.parse(localStorage.getItem(k))]);
  }, wavBytes);
async function seekTo(seconds) {
  await page.$eval("#seek", (el, s) => {
    el.value = String(s);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, seconds);
  await page.waitForTimeout(250);
}
// The readout's bar and beat as one count of beats (0 = bar 1, beat 1), or null.
const beatsOf = (label) => {
  const m = /^Bar (\d+)\/(\d+) · Beat (\d)\/4$/.exec(label || "");
  return m ? (Number(m[1]) - 1) * 4 + Number(m[3]) - 1 : null;
};
const expectedBeats = (t) => Math.floor((t - INTRO) / BEAT + 1e-6);
const labelAt = (t) => {
  if (t < INTRO) return "Intro";
  const beats = expectedBeats(t);
  return `Bar ${Math.floor(beats / 4) + 1}/${BARS} · Beat ${(beats % 4) + 1}/4`;
};
async function openMenu() {
  await page.click("#rec-sync");
  return page.waitForSelector("#sync-menu:popover-open", { timeout: 3000 }).then(() => true, () => false);
}
// The demo the app starts with (again after each reload) was never chosen, and a file opened on it
// starts a session without sheet music, where there is nothing to sync
// (tests/e2e/sessions.e2e.mjs). Chosen from the library, it is a score like any other, and a file
// opened with it is its Recording.
async function chooseDemo() {
  await page.click("#nav-library");
  await page.waitForSelector("#library-search", { timeout: 20000 });
  await page.fill("#library-search", "");
  await page.waitForSelector('#library-list .library-row[data-key="demo"]', { timeout: 20000 });
  await page.click('#library-list .library-row[data-key="demo"]');
  await page.waitForFunction(() => document.querySelector("#library").hidden, null, { timeout: 20000 });
  await page.waitForSelector(".engraving-measure", { timeout: 30000 });
  await page.waitForTimeout(500);
}
// A real touch at a point, or on an element's centre (the touch emulation's own events).
async function touchAt(x, y) {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await page.waitForTimeout(60);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(250);
}
async function touch(sel) {
  const b = await page.$eval(sel, (e) => {
    const r = e.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await touchAt(b.x, b.y);
}

// 1. Sounds: no Sync score ────────────────────────────────────────────────────────────────────────
{
  const s = await state();
  check("Sounds: no Sync score button, no sync bar", !s.pill.shown && !s.syncing && !(await page.isVisible("#yt-sync")), { pill: s.pill, syncing: s.syncing });
}

// 2. The click track as the demo's Recording: the dock offers Sync score ───────────────────────────
{
  await chooseDemo();
  await page.setInputFiles("#file", wav);
  const ready = await page
    .waitForFunction(() => document.querySelector("#recording-dock").dataset.state === "ready", null, { timeout: 30000 })
    .then(() => true, () => false);
  await page.waitForTimeout(400);
  const s = await state();
  check("The click track opens as the Recording", ready && (await page.getAttribute("#source-recording", "aria-pressed")) === "true", { ready });
  check(
    "The Recording dock has “Sync score” (not pressed); the bar readout shows the time",
    s.pill.shown && s.pill.text === "Sync score" && s.pill.name === "Sync score" && s.pill.pressed === "false" && !s.syncing && /^\d+:\d\d\.\d$/.test(s.bar),
    s.pill,
  );
  await shot("01-recording-sync-button");
}

// 3. Sync score: sync mode, then tap along while it plays ────────────────────────────────────────
{
  if (!phone) {
    // From the keyboard: Enter on Sync score moves focus to the sync bar, so Space plays there (it
    // does not press the button again) and Esc finishes, back on the button.
    const keys = () => page.evaluate(() => ({ syncing: document.body.classList.contains("syncing"), active: document.activeElement?.id || document.activeElement?.tagName }));
    await page.focus("#rec-sync");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(250);
    const started = await keys();
    await page.keyboard.press(" ");
    const played = await untilPlay("Pause", 5000);
    const playing = await keys();
    await page.keyboard.press(" ");
    const paused = await untilPlay("Play", 5000);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(250);
    const finished = await keys();
    check(
      "From the keyboard: Enter on Sync score puts focus on the sync bar, Space plays and pauses there (sync mode stays on), Esc finishes back on the button",
      started.syncing && started.active === "sync-bar" && played && paused && playing.syncing && !finished.syncing && finished.active === "rec-sync",
      { started, played, playing, paused, finished },
    );
    await page.evaluate(() => document.activeElement?.blur?.());
    await seekTo(0);
  }
  await clearToasts();
  await page.click("#rec-sync");
  await page.waitForTimeout(300);
  const s = await state();
  const tap = await page.evaluate(() => {
    const b = document.querySelector("#sync-tap").getBoundingClientRect();
    return { w: Math.round(b.width), h: Math.round(b.height), top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right), vw: innerWidth, vh: innerHeight };
  });
  check(
    "Sync score turns sync mode on: the bar says “Tap on the first beat of each measure”, the dock's button is pressed",
    s.syncing && s.guide === "Tap on the first beat of each measure" && s.pill.pressed === "true" && s.undoDisabled && s.tapLabel === "Tap bar 1",
    { guide: s.guide, pressed: s.pill.pressed, status: s.syncStatus, tapLabel: s.tapLabel },
  );
  check("The Tap button is big: 44px or more, on screen", tap.h >= 44 && tap.w >= 44 && tap.top >= 0 && tap.bottom <= tap.vh && tap.left >= 0 && tap.right <= tap.vw, tap);
  const said = await toasts();
  check("A toast says how to sync", said.some((t) => /^Syncing: (press T|tap) on the first beat of each measure/.test(t)), said);
  const toastBox = await page.evaluate(() => ({ toast: document.querySelector("#toast").getBoundingClientRect().bottom, bar: document.querySelector("#sync-bar").getBoundingClientRect().top }));
  check("The toast floats above the sync bar", toastBox.toast <= toastBox.bar + 1, toastBox);
  await shot("02-sync-mode");

  if (phone) {
    // The Tap button at 390×844: a real touch lands on it (nothing covers it) and marks a downbeat.
    const hit = await page.evaluate(() => {
      const e = document.querySelector("#sync-tap");
      const b = e.getBoundingClientRect();
      // Its middle and four points 6px in from its rounded corners.
      const pts = [[b.left + 6, b.top + 6], [b.right - 6, b.top + 6], [b.left + b.width / 2, b.top + b.height / 2], [b.left + 6, b.bottom - 6], [b.right - 6, b.bottom - 6]];
      return pts.every(([x, y]) => e.contains(document.elementFromPoint(x, y)));
    });
    await touch("#sync-tap");
    const after = await state();
    check("390×844: the Tap button is clear of every neighbour, and a touch on it marks a downbeat", hit && /^1 mark/.test(after.syncStatus), { hit, status: after.syncStatus, tapLabel: after.tapLabel });
    await page.keyboard.press("Backspace");
    await page.waitForTimeout(200);
    const undone = await state();
    check("Backspace undoes it", !/mark/.test(undone.syncStatus) && undone.tapLabel === "Tap bar 1", { status: undone.syncStatus, tapLabel: undone.tapLabel });
  } else {
    await page.keyboard.press("t");
    await page.waitForTimeout(150);
    const after = await state();
    const tunerOpen = await page.evaluate(() => document.querySelector("#dialog").open);
    await page.keyboard.press("Backspace");
    await page.waitForTimeout(150);
    const undone = await state();
    check("While syncing T marks a downbeat (the Tuner stays closed) and Backspace undoes it", /^1 mark/.test(after.syncStatus) && !tunerOpen && !/mark/.test(undone.syncStatus) && undone.tapLabel === "Tap bar 1", {
      tapped: after.syncStatus,
      tunerOpen,
      undone: undone.syncStatus,
    });
    // A dropdown pressed with the mouse keeps focus after its list closes (Esc, or a click away):
    // T there marks a downbeat too (not a key change, not the Tuner), and the dropdown lets go.
    const pressKey = () =>
      page.evaluate(() => {
        const select = document.querySelector("#transpose-key");
        select.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, isPrimary: true, button: 0, pointerType: "mouse" }));
        select.focus();
        return { value: select.value, focused: document.activeElement === select };
      });
    const before = await pressKey();
    await page.keyboard.press("t");
    await page.waitForTimeout(150);
    const stray = await state();
    const left = await page.evaluate(() => ({ value: document.querySelector("#transpose-key").value, active: document.activeElement?.id || document.activeElement?.tagName, tuner: document.querySelector("#dialog").open }));
    await pressKey();
    await page.keyboard.press("Backspace");
    await page.waitForTimeout(150);
    const strayUndone = await state();
    check(
      "On a Key dropdown that kept focus, T marks a downbeat (the key and the Tuner stay as they were), the dropdown lets go, and Backspace undoes it",
      before.focused && /^1 mark/.test(stray.syncStatus) && left.value === before.value && !left.tuner && left.active !== "transpose-key" && !/mark/.test(strayUndone.syncStatus),
      { before, tapped: stray.syncStatus, left, undone: strayUndone.syncStatus },
    );
  }

  // Play from the start, and tap each downbeat: T, the Tap button and Enter in turn, each at its own
  // moment in the recording (read from the timeline). The readout and the cursor are sampled
  // between the beats meanwhile.
  await seekTo(0);
  await page.click("#play");
  const started = await untilPlay("Pause", 10000);
  const run = await page.evaluate(
    async ({ intro, bar, bars, beat, touchPointer }) => {
      const seek = document.querySelector("#seek");
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      // The recording's clock against the page's: the timeline moves ~20 times a second; the latest
      // change seen is the freshest reading.
      let offset = -Infinity;
      let last = seek.valueAsNumber;
      const until = performance.now() + 900;
      await new Promise((done) => {
        const frame = () => {
          const v = seek.valueAsNumber;
          if (v !== last && v > 0) offset = Math.max(offset, v - performance.now() / 1000);
          last = v;
          if (performance.now() < until) requestAnimationFrame(frame);
          else done();
        };
        requestAnimationFrame(frame);
      });
      const now = () => performance.now() / 1000 + offset;
      const at = (t) => wait(Math.max(0, (t - now()) * 1000));
      const taps = [];
      const samples = [];
      const sample = () => {
        const label = document.querySelector("#bar-label").textContent;
        samples.push({ t: now(), label, cursor: document.querySelector(".engraving-measure.at-cursor")?.dataset.index ?? null });
      };
      const press = (k) => {
        if (k % 3 === 1) {
          const e = document.querySelector("#sync-tap");
          e.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, isPrimary: true, button: 0, pointerType: touchPointer ? "touch" : "mouse" }));
          return "button";
        }
        const key = k % 3 === 0 ? { key: "t", code: "KeyT" } : { key: "Enter", code: "Enter" };
        document.body.dispatchEvent(new KeyboardEvent("keydown", { ...key, bubbles: true, cancelable: true }));
        return key.key;
      };
      for (let k = 0; k < bars; k++) {
        const t = intro + k * bar;
        await at(t);
        taps.push({ bar: k, at: now(), how: press(k) });
        for (let j = 0; j < 4; j++) {
          await at(t + (j + 0.5) * beat);
          sample();
        }
      }
      return { offset, taps, samples };
    },
    { intro: INTRO, bar: BAR, bars: BARS, beat: BEAT, touchPointer: phone },
  );
  report.notes.push({ tapAlong: { offset: run.offset, taps: run.taps.length } });
  const syncingNow = await state();
  await clearToasts();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  const playing = await state();
  check(
    "The status line says “Syncing” while syncing, then that the score follows while it plays",
    started && /^Syncing · Tap a (measure|bar) to mark it next$/.test(syncingNow.status) && playing.play === "Pause" && /^Playing · (The score follows|Tap a bar)/.test(playing.status) && playing.follows,
    { syncing: syncingNow.status, playing: playing.status },
  );
  if (playing.play === "Pause") await page.click("#play");
  await untilPlay("Play", 5000);
  const done = await state();
  const told = await toasts();
  const [[key, value] = []] = await stored();
  check(
    "Esc finishes: the dock says “Synced (16 measures)”, the sync bar goes",
    !done.syncing && done.pill.pressed === null && done.pill.menu === "sync-menu" && (phone ? done.pill.text === "Synced" : done.pill.text === "Synced (16 measures)") && done.pill.name === "Synced (16 measures). Sync again or clear",
    done.pill,
  );
  check("A toast says so", told.includes("Synced (16 measures) · The score follows the recording"), told);
  const marks = value?.marks || [];
  const off = marks.map(([t, bar]) => Math.round((t - downbeat(bar)) * 1000));
  check(
    "The marks are saved for this score and recording, one per measure, each within 80 ms of its downbeat",
    new RegExp(`^openstand-sync:demo:rec:${wavBytes}:4\\d{4}:[0-9a-f]{16}$`).test(key || "") && value?.v === 1 && marks.length === BARS && marks.every(([, bar], i) => bar === i) && off.every((ms) => Math.abs(ms) <= 80),
    { key, count: marks.length, offsetsMs: off },
  );
  // Between the beats, from the second measure on (the score follows once two downbeats are marked).
  const judged = run.samples.filter((s) => s.t >= downbeat(1) + 0.25 && s.t <= downbeat(BARS) - 0.1);
  const wrong = judged.filter((s) => {
    const shown = beatsOf(s.label);
    return shown === null || Math.abs(shown - expectedBeats(s.t)) > 1 || s.cursor !== String(Math.floor(shown / 4));
  });
  check(
    "While it plays, the bar readout and the score cursor follow the recording within one beat",
    judged.length >= 50 && wrong.length === 0,
    { judged: judged.length, wrong: wrong.slice(0, 5).map((s) => ({ t: Math.round(s.t * 100) / 100, label: s.label, cursor: s.cursor, expected: labelAt(s.t) })) },
  );
  await shot("03-synced");
}

// 4. Once synced: seeking, a tap on a measure, Previous and Next, the instrument view ───────────────
{
  await seekTo(0.6);
  const intro = await state();
  await seekTo(downbeat(5) + 2 * BEAT + 0.1);
  const mid = await state();
  check("Paused in the intro the readout says “Intro”; in measure 6, “Bar 6/16 · Beat 3/4”", intro.bar === "Intro" && mid.bar === "Bar 6/16 · Beat 3/4" && mid.cursor === "5", { intro: intro.bar, mid: mid.bar, cursor: mid.cursor });
  const idle = await state();
  check("Synced and paused: the status line says a tap on a measure jumps", /^Synced · Tap a (measure to jump there|bar to jump)$/.test(idle.status), idle.status);

  const at = await page.evaluate(() => {
    const m = document.querySelector(".engraving-measure[data-index='9']");
    m.scrollIntoView({ block: "center" });
    const b = m.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  });
  await page.waitForTimeout(200);
  if (phone) await touchAt(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  await page.waitForTimeout(500);
  const jumped = await state();
  check(
    "A tap on measure 10 seeks the recording to its downbeat (22.5 s)",
    Math.abs(jumped.time - downbeat(9)) <= 0.06 && jumped.bar === "Bar 10/16 · Beat 1/4" && jumped.cursor === "9",
    { time: jumped.time, bar: jumped.bar, cursor: jumped.cursor },
  );
  await page.click("#next");
  await page.waitForTimeout(400);
  const next = await state();
  await page.click("#previous");
  await page.waitForTimeout(400);
  const previous = await state();
  await page.evaluate(() => document.activeElement?.blur?.());
  await page.keyboard.press("Control+ArrowRight");
  await page.waitForTimeout(400);
  const arrow = await state();
  check(
    "Next and Previous (and Ctrl+→) move by measure in the recording",
    Math.abs(next.time - downbeat(10)) <= 0.06 && next.bar === "Bar 11/16 · Beat 1/4" && Math.abs(previous.time - downbeat(9)) <= 0.06 && previous.bar === "Bar 10/16 · Beat 1/4" && arrow.bar === "Bar 11/16 · Beat 1/4",
    { next: [next.time, next.bar], previous: [previous.time, previous.bar], arrow: arrow.bar },
  );

  // The instrument view follows too: its notes change with the recording's measure.
  await page.selectOption("#inst-view", "piano");
  await page.waitForTimeout(400);
  const keys = () => page.evaluate(() => [...document.querySelectorAll("#instrument-dock [aria-current='true']")].map((e) => e.getAttribute("aria-label") || e.dataset.midi || e.textContent).join("|"));
  await seekTo(downbeat(1) + 0.05);
  const early = await keys();
  await seekTo(downbeat(12) + 0.05);
  const late = await keys();
  const note = await page.evaluate(() => getComputedStyle(document.querySelector("#instrument-dock .inst-title"), "::after").content);
  check("The instrument view follows the recording (its notes change with the measure) and says so", early && late && early !== late && /follows the recording/.test(note), { early, late, note });
  await page.selectOption("#inst-view", "off");
  await page.waitForTimeout(300);
}

// 4b. With the timeline and Tone: measure ticks, synced loops, a loop drawn on the score ─────
{
  // The marks tapped in step 3: the bar lines the loops snap to.
  const [[syncKey, saved] = []] = await stored();
  const line = (bar) => saved.marks.find(([, b]) => b === bar)?.[0];
  const loopState = () =>
    page.evaluate((bytes) => {
      const $ = (id) => document.getElementById(id);
      const shown = (e) => Boolean(e) && !e.hidden && e.getClientRects().length > 0;
      const wave = $("waveform").parentElement;
      const loopKey = Object.keys(localStorage).find((k) => k.startsWith(`openstand-loop:demo:rec:${bytes}:`));
      const pill = document.querySelector(".loop-pill");
      return {
        label: $("loop-btn-label").textContent,
        pressed: $("loop-toggle").getAttribute("aria-pressed"),
        status: $("status").textContent,
        ticks: Number(wave.dataset.barTicks),
        numbers: wave.dataset.barNumbers,
        aligned: wave.dataset.aligned,
        zoomed: wave.dataset.zoom,
        loopKey,
        saved: loopKey ? JSON.parse(localStorage.getItem(loopKey)) : null,
        b: shown($("loop-b")) ? $("loop-b").getAttribute("aria-valuetext") : null,
        inLoop: [...document.querySelectorAll(".engraving-measure.in-loop")].map((e) => Number(e.dataset.index)),
        pill: pill && !pill.hidden ? pill.querySelector(".loop-pill-text").textContent : null,
        seek: Number($("seek").value),
      };
    }, wavBytes);
  const near = (x, y) => typeof x === "number" && typeof y === "number" && Math.abs(x - y) <= 0.002;

  // The timeline draws a tick at every bar line (16 measures and the end of the score), numbered.
  const synced = await loopState();
  check(
    "Synced, the timeline draws the measure ticks (16 measures and the end) with their numbers from 1",
    synced.aligned === "true" && synced.ticks === BARS + 1 && /^1 (2|3|5) /.test(synced.numbers || ""),
    { aligned: synced.aligned, ticks: synced.ticks, numbers: synced.numbers },
  );

  // Loop while paused in measure 5, past its middle (beat 3¾), loops it and the next, from bar line to
  // bar line (not the nearest line's measures 6–7), and the play head stays where it is.
  await seekTo(downbeat(4) + 1.7);
  await page.click("#loop-toggle");
  await page.waitForTimeout(300);
  const two = await loopState();
  check(
    "Loop while paused late in measure 5 snaps to its bar lines: measures 5–6, “Loop 5–6”, the play head stays, and the status line names them",
    two.label === "Loop 5–6" && two.pressed === "true" && near(two.saved?.a, line(4)) && near(two.saved?.b, line(6)) &&
      Math.abs(two.seek - (downbeat(4) + 1.7)) <= 0.05 &&
      two.status === (phone ? "Loop measures 5–6" : "Loop measures 5–6 · Drag A and B on the timeline to adjust"),
    { label: two.label, saved: two.saved, lines: [line(4), line(6)], seek: two.seek, status: two.status },
  );
  // B's arrow keys step a bar line at a time.
  await page.focus("#loop-b");
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(150);
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(300);
  await page.evaluate(() => document.activeElement?.blur?.());
  const four = await loopState();
  check(
    "→ twice on B moves it two bar lines: measures 5–8, “Loop 5–8”, B “…, bar 9”, and the score shows the loop on measures 5–8",
    four.label === "Loop 5–8" && near(four.saved?.a, line(4)) && near(four.saved?.b, line(8)) && /, bar 9$/.test(four.b || "") &&
      JSON.stringify(four.inLoop) === "[4,5,6,7]" && four.pill === "Loop m. 5–8",
    { label: four.label, saved: four.saved, b: four.b, inLoop: four.inLoop, pill: four.pill },
  );
  // A grip stepped onto its partner stays on the bar lines, a bar before it: End on A goes as far as
  // it may (measure 8's line), and → there leaves it; three ← bring the loop back to measures 5–8.
  await page.focus("#loop-a");
  await page.keyboard.press("End");
  await page.waitForTimeout(150);
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(300);
  const last = await loopState();
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press("ArrowLeft");
    await page.waitForTimeout(150);
  }
  await page.waitForTimeout(150);
  await page.evaluate(() => document.activeElement?.blur?.());
  const again = await loopState();
  check(
    "End then → on A: it stops on measure 8's line, a bar before B (“Loop 8”, not a 0.3 s loop off the lines); three ← give measures 5–8 back",
    last.label === "Loop 8" && near(last.saved?.a, line(7)) && near(last.saved?.b, line(8)) &&
      again.label === "Loop 5–8" && near(again.saved?.a, line(4)) && near(again.saved?.b, line(8)),
    { last: { label: last.label, saved: last.saved }, again: { label: again.label, saved: again.saved }, lines: [line(4), line(7), line(8)] },
  );
  await shot("04-synced-loop");
  await page.click("#play");
  const looping = await page
    .waitForFunction(() => document.querySelector("#status").textContent === "Looping measures 5–8", null, { timeout: 5000 })
    .then(() => true, () => false);
  const playingNow = await loopState();
  await page.click("#play");
  await untilPlay("Play", 5000);
  check("While it plays the status line says “Looping measures 5–8” (the loop before “the score follows”)", looping, playingNow.status);

  // Zoomed to the loop, the ticks are those in the window, each numbered.
  await page.click("#wave-zoom");
  await page.waitForTimeout(400);
  const zoomed = await loopState();
  await page.click("#wave-zoom");
  await page.waitForTimeout(400);
  const whole = await loopState();
  check(
    "The ticks follow the timeline's zoom: zoomed to the loop, the five bar lines in its window, numbered 5 to 8 (and 9); the whole timeline again, all 17",
    zoomed.zoomed === "loop" && zoomed.ticks === 5 && /^5 6 7 8\b/.test(zoomed.numbers || "") && whole.zoomed === "song" && whole.ticks === BARS + 1,
    { zoomed: [zoomed.ticks, zoomed.numbers], whole: [whole.ticks, whole.numbers] },
  );

  // A loop drawn on the score: a double tap on measure 11 loops its time in the recording.
  const at = await page.evaluate(() => {
    const m = document.querySelector(".engraving-measure[data-index='10']");
    m.scrollIntoView({ block: "center" });
    const b = m.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  });
  await page.waitForTimeout(250);
  if (phone) {
    for (let i = 0; i < 2; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: at.x, y: at.y }] });
      await page.waitForTimeout(40);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForTimeout(110);
    }
  } else await page.mouse.dblclick(at.x, at.y);
  await page.waitForTimeout(400);
  const drawn = await loopState();
  check(
    "Synced, a double tap on measure 11 loops its time in the recording: “Loop 11”, its bar lines, drawn on the score",
    drawn.label === "Loop 11" && drawn.pressed === "true" && near(drawn.saved?.a, line(10)) && near(drawn.saved?.b, line(11)) && JSON.stringify(drawn.inLoop) === "[10]" && drawn.pill === "Loop m. 11",
    { label: drawn.label, saved: drawn.saved, lines: [line(10), line(11)], inLoop: drawn.inLoop, pill: drawn.pill },
  );
  if (!phone) {
    // A drag across measures 2 to 4 on the score loops them.
    const box = (i) =>
      page.evaluate((i) => {
        const m = document.querySelector(`.engraving-measure[data-index='${i}']`);
        const b = m.getBoundingClientRect();
        return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
      }, i);
    await page.evaluate(() => document.querySelector(".engraving-measure[data-index='1']").scrollIntoView({ block: "center" }));
    await page.waitForTimeout(250);
    const from = await box(1);
    const to = await box(3);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    const dragged = await loopState();
    check(
      "… and a drag across measures 2 to 4 loops them: “Loop 2–4”, from bar 2's line to bar 5's",
      dragged.label === "Loop 2–4" && near(dragged.saved?.a, line(1)) && near(dragged.saved?.b, line(4)) && JSON.stringify(dragged.inLoop) === "[1,2,3]",
      { label: dragged.label, saved: dragged.saved, inLoop: dragged.inLoop },
    );
  }
  // The loop pill's × turns the time loop off, as on Sounds.
  await page.click(".loop-pill button");
  await page.waitForTimeout(300);
  const off = await loopState();
  check("The loop pill's × turns the time loop off: “Loop”, not pressed, nothing drawn on the score", off.label === "Loop" && off.pressed === "false" && off.saved?.on === false && off.inLoop.length === 0 && off.pill === null, {
    label: off.label,
    saved: off.saved,
    inLoop: off.inLoop,
  });

  // One key per file: its loop, its tone and its sync are kept under the same "rec:<bytes>:<ms>:<fp>"
  // (sessions.js recordingFileKey, with the file's fingerprint: the key of its session too).
  await page.click("#tone-btn");
  await page.waitForSelector("#tone-pop:popover-open", { timeout: 4000 }).catch(() => {});
  await page.$eval("#tone-cents", (el) => {
    el.value = "10";
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.waitForTimeout(200);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  const keys = await page.evaluate((bytes) => Object.keys(localStorage).filter((k) => k.includes(`:rec:${bytes}:`)).sort(), wavBytes);
  const source = (k) => /:(rec:\d+:\d+:[0-9a-f]{16})$/.exec(k || "")?.[1];
  const loopKey = keys.find((k) => k.startsWith("openstand-loop:"));
  const toneKey = keys.find((k) => k.startsWith("openstand-tone:"));
  check(
    "One key for the file: its loop, tone and sync are kept under the same rec:<bytes>:<ms>:<fp>",
    Boolean(loopKey && toneKey && syncKey) && source(loopKey) === source(syncKey) && source(toneKey) === source(syncKey) && keys.length === 3,
    keys,
  );
  // Nothing of this stays for the steps after: no tone, no loop.
  await page.click("#tone-btn");
  await page.waitForSelector("#tone-pop:popover-open", { timeout: 4000 }).catch(() => {});
  await page.click("#tone-reset").catch(() => {});
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  if (await page.isVisible("#loop-clear")) await page.click("#loop-clear");
  await page.waitForTimeout(300);
}

// 5. Saving: the sync comes back with the same file after a reload ─────────────────────────────────
{
  await page.reload();
  await page.waitForSelector(".engraving-measure", { timeout: 60000 });
  await page.waitForTimeout(800);
  await watchToasts();
  await chooseDemo();
  await page.setInputFiles("#file", wav);
  await page.waitForFunction(() => document.querySelector("#recording-dock").dataset.state === "ready", null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(400);
  const back = await state();
  await seekTo(downbeat(5) + 2 * BEAT + 0.1);
  const mid = await state();
  check(
    "After a reload the same recording is synced again: “Synced (16 measures)”, and the score follows",
    back.pill.name === "Synced (16 measures). Sync again or clear" && mid.bar === "Bar 6/16 · Beat 3/4" && mid.cursor === "5",
    { pill: back.pill, bar: mid.bar },
  );
}

// 6. The menu: Clear sync asks first ──────────────────────────────────────────────────────────────
{
  const opened = await openMenu();
  const menu = await page.evaluate(() => ({
    note: document.querySelector("#sync-menu-note").textContent,
    buttons: [...document.querySelectorAll("#sync-menu button")].map((b) => b.textContent.trim()),
    expanded: document.querySelector("#rec-sync").getAttribute("aria-expanded"),
  }));
  check(
    "Once synced the dock's button opens a menu: Sync again, Clear sync…",
    opened && menu.buttons.join("|") === "Sync again|Clear sync…" && menu.expanded === "true" && /^Synced \(16 measures\) · ≈ 100 BPM$/.test(menu.note),
    menu,
  );
  await shot("04-sync-menu");
  await page.click("#sync-clear");
  const asked = await page.waitForSelector("#dialog[open]", { timeout: 5000 }).then(() => true, () => false);
  const dialog = await page.evaluate(() => ({
    title: document.querySelector("#dialog-title").textContent,
    text: document.querySelector("#dialog-content p")?.textContent,
    focused: document.activeElement?.textContent,
  }));
  check("Clear sync… asks first (“Clear sync?”), with Cancel focused", asked && dialog.title === "Clear sync?" && /stops following this recording/.test(dialog.text || "") && dialog.focused === "Cancel", dialog);
  await shot("05-clear-sync-dialog");
  await page.click("#dialog .dialog-btn-row .secondary-button");
  await page.waitForTimeout(300);
  check("Cancel keeps it", (await state()).pill.name === "Synced (16 measures). Sync again or clear" && (await stored()).length === 1);
  await openMenu();
  await page.click("#sync-clear");
  await page.waitForSelector("#dialog[open]", { timeout: 5000 }).catch(() => {});
  await clearToasts();
  await page.click("#dialog .dialog-btn-row .primary-pill");
  await page.waitForTimeout(400);
  const cleared = await state();
  check(
    "Clear sync: the marks go, the dock says “Sync score”, the readout shows the time again",
    cleared.pill.name === "Sync score" && !cleared.follows && (await stored()).length === 0 && /^\d+:\d\d\.\d$/.test(cleared.bar) && (await toasts()).includes("Sync cleared"),
    { pill: cleared.pill, bar: cleared.bar },
  );
}

// 7. Quick sync: the first downbeat, then a typed tempo ───────────────────────────────────────────
{
  await page.click("#rec-sync");
  await page.waitForTimeout(250);
  // Clear sync was for good: Backspace in sync mode brings none of it back.
  await page.keyboard.press("Backspace");
  await page.waitForTimeout(200);
  const after = await state();
  check(
    "Clear sync is for good: Backspace in sync mode afterwards brings nothing back (nothing to undo, nothing saved)",
    after.syncing && !/mark|Synced/.test(after.syncStatus) && after.undoDisabled && (await stored()).length === 0,
    { status: after.syncStatus, undoDisabled: after.undoDisabled },
  );
  await seekTo(downbeat(0));
  await page.keyboard.press("t");
  await page.waitForTimeout(200);
  const one = await state();
  check("Quick sync: the first downbeat tapped (paused): “1 mark · Keep tapping, or set the tempo…”", /^1 mark · Keep tapping, or set the tempo/.test(one.syncStatus), { status: one.syncStatus, tap: one.tapLabel });
  await clearToasts();
  await page.fill("#sync-bpm", "100");
  await page.press("#sync-bpm", "Enter");
  await page.waitForTimeout(300);
  const typed = await state();
  check(
    "A typed 100 BPM fills in every measure: “Synced (16 measures) · 100 BPM”",
    /^Synced \(16 measures\) · 100 BPM/.test(typed.syncStatus) && typed.bpm === "100" && (await toasts()).includes("Synced (16 measures) · Tap again where it drifts"),
    { status: typed.syncStatus, bpm: typed.bpm },
  );
  await shot("06-quick-sync");
  const back = await page.evaluate(() => window.openstandBack());
  await page.waitForTimeout(300);
  check("Android's Back finishes syncing, as Done does", back && !(await state()).syncing, { back });
  const checks = [];
  for (const t of [downbeat(7) + 0.05, downbeat(15) + 3 * BEAT + 0.1, downbeat(3) + BEAT + 0.3]) {
    await seekTo(t);
    const s = await state();
    checks.push({ t, bar: s.bar, expected: labelAt(t) });
  }
  const [[, value] = []] = await stored();
  check(
    "Quick sync follows the click track (bars 8, 16 and 4) and is saved with its downbeat and tempo",
    checks.every((c) => c.bar === c.expected) && value?.bpm === 100 && JSON.stringify(value?.anchors) === JSON.stringify([[INTRO, 0]]) && value?.marks?.length === BARS,
    { checks, bpm: value?.bpm, anchors: value?.anchors, marks: value?.marks?.length },
  );
}

// 8. Sync again: a tapped tempo, undo, and a refining downbeat ────────────────────────────────────
{
  await openMenu();
  await page.click("#sync-again");
  await page.waitForTimeout(300);
  const again = await state();
  check("Sync again keeps the marks (sync mode, still “Synced (16 measures)”)", again.syncing && /^Synced \(16 measures\)/.test(again.syncStatus), again.syncStatus);
  await page.fill("#sync-bpm", "98");
  await page.press("#sync-bpm", "Enter");
  await page.waitForTimeout(250);
  // Tap tempo: five taps 600 ms apart (the click track's beat), each at its own time from the first
  // (a press's time is the event's: the app's own work after a tap must not delay the next one).
  const counts = await page.evaluate(async ({ touchPointer }) => {
    const button = document.querySelector("#sync-tempo-tap");
    const seen = [];
    const start = performance.now();
    for (let i = 0; i < 5; i++) {
      while (performance.now() < start + i * 600) await new Promise((r) => setTimeout(r, Math.min(4, start + i * 600 - performance.now())));
      button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, isPrimary: true, button: 0, pointerType: touchPointer ? "touch" : "mouse" }));
      seen.push(document.querySelector("#sync-status").textContent);
    }
    await new Promise((r) => setTimeout(r, 300));
    return seen;
  }, { touchPointer: phone });
  const tapped = await state();
  check(
    "Tap tempo: “2 more” after two taps, then 100 BPM from 600 ms taps",
    counts[1] === "Tap tempo · 2 more" && Math.abs(Number(tapped.bpm) - 100) <= 1,
    { counts, bpm: tapped.bpm },
  );
  await page.keyboard.press("Backspace");
  await page.waitForTimeout(200);
  const undone = await state();
  check("Backspace takes back the whole run of tempo taps (98 BPM again)", undone.bpm === "98", undone.bpm);
  // At 98 BPM the filled-in marks drift late; a downbeat tapped at measure 9's real start corrects
  // that measure, and the tempo after it becomes the one the taps measure (100 BPM).
  await seekTo(downbeat(8));
  await page.keyboard.press("t");
  await page.waitForTimeout(250);
  const refined = await state();
  check("A downbeat tapped where the score drifted refines the marks: the tempo becomes 100 BPM", refined.bpm === "100" && /^Synced \(16 measures\) · 100 BPM/.test(refined.syncStatus), { bpm: refined.bpm, status: refined.syncStatus });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(250);
  const checks = [];
  for (const t of [downbeat(13) + 0.05, downbeat(4) + 2 * BEAT + 0.1]) {
    await seekTo(t);
    checks.push({ t, bar: (await state()).bar, expected: labelAt(t) });
  }
  check("After the refining tap the score follows bars 14 and 5", checks.every((c) => c.bar === c.expected), checks);
}

// 9. Sync mode's layout at every size: one screen, no sideways scroll, the deck's rows, every
// control at least 24px, the Tap button 44px, the status line shown; on Recording for real, on YouTube as it would show (the
// player cannot load offline, so its Sync score button and the bar are shown by hand there).
async function layout(label, { maxRows }) {
  const m = await page.evaluate(() => {
    const visible = (e) => Boolean(e) && !e.hidden && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
    const rowsOf = (els) => {
      const spans = els.filter(visible).map((e) => {
        const b = e.getBoundingClientRect();
        return [b.top, b.bottom];
      }).sort((a, b) => a[0] - b[0]);
      const rows = [];
      for (const [t, b] of spans) {
        const last = rows.at(-1);
        if (last && t < last[1] - 4) last[1] = Math.max(last[1], b);
        else rows.push([t, b]);
      }
      return rows.length;
    };
    const controls = [...document.querySelectorAll(".deck-controls button, .deck-controls select, .deck-controls input:not([type=range])")];
    const bar = document.querySelector("#sync-bar");
    const syncControls = [...bar.querySelectorAll("button, input")].filter(visible);
    const small = [...syncControls, ...document.querySelectorAll(".sync-pill")].filter(visible).map((e) => {
      const b = e.getBoundingClientRect();
      return { id: e.id || e.className, w: Math.round(b.width), h: Math.round(b.height) };
    }).filter((t) => t.w < 24 || t.h < 24);
    const box = (sel) => {
      const e = document.querySelector(sel);
      if (!visible(e)) return null;
      const b = e.getBoundingClientRect();
      return { left: Math.round(b.left), top: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right), bottom: Math.round(b.bottom) };
    };
    const tap = document.querySelector("#sync-tap");
    const tb = tap.getBoundingClientRect();
    // Its middle and four points 6px in from its rounded corners: no neighbour's target covers it.
    const pts = [[tb.left + 6, tb.top + 6], [tb.right - 6, tb.top + 6], [tb.left + tb.width / 2, tb.top + tb.height / 2], [tb.left + 6, tb.bottom - 6], [tb.right - 6, tb.bottom - 6]];
    const clear = pts.every(([x, y]) => tap.contains(document.elementFromPoint(x, y)));
    const yt = document.querySelector(".yt-video-box");
    const ytBox = visible(document.querySelector("#youtube-dock")) ? yt.getBoundingClientRect() : null;
    return {
      vw: innerWidth,
      vh: innerHeight,
      scrollW: document.documentElement.scrollWidth,
      scrollH: document.documentElement.scrollHeight,
      sideways: Math.max(document.querySelector(".deck-controls").scrollWidth - document.querySelector(".deck-controls").clientWidth, bar.scrollWidth - bar.clientWidth),
      rows: rowsOf(controls),
      paper: box("#paper-scroll"),
      bar: box("#sync-bar"),
      deck: box(".practice-deck"),
      tap: box("#sync-tap"),
      tapClear: clear,
      guide: (() => {
        const g = document.querySelector("#sync-guide");
        return { shown: visible(g), full: g.scrollWidth <= g.clientWidth + 1 };
      })(),
      // The status line (the count of marks, Tap tempo's count) stays, even in the compact bar.
      status: (() => {
        const e = document.querySelector("#sync-status");
        return { shown: visible(e) && e.textContent.trim() !== "" && e.getBoundingClientRect().height >= 10, text: e.textContent };
      })(),
      small,
      player: ytBox && { w: Math.round(ytBox.width), h: Math.round(ytBox.height) },
    };
  });
  const ok =
    m.scrollW <= m.vw + 1 &&
    m.scrollH <= m.vh + 1 &&
    m.sideways <= 1 &&
    m.rows <= maxRows &&
    m.small.length === 0 &&
    m.tap &&
    m.tap.h >= 44 &&
    m.tap.bottom <= m.vh &&
    m.tap.right <= m.vw &&
    m.tapClear &&
    m.guide.shown &&
    m.guide.full &&
    m.status.shown &&
    m.paper.h >= 120 &&
    (!m.player || (m.player.w >= 200 && m.player.h >= 200));
  check(`${label}: one screen, no sideways scroll, deck ≤ ${maxRows} row(s), controls ≥ 24px, Tap ≥ 44px and clear, the guide whole, the status line shown, the score keeps room`, ok, m);
  report.notes.push({ [label]: { paper: m.paper?.h, bar: m.bar?.h, deck: m.deck?.h, rows: m.rows, tap: m.tap, guideFits: m.guide.full, player: m.player } });
  return m;
}
{
  // On Recording, for real: Sync again (the marks stay).
  await openMenu();
  await page.click("#sync-again");
  await page.waitForTimeout(250);
  const sizes = phone
    ? [[390, 844, true, 3], [360, 740, true, 3], [667, 375, true, 2], [820, 1180, true, 2]]
    : [[1440, 900, false, 1], [1366, 768, false, 1], [961, 700, false, 1]];
  for (const [w, h, touchMode, maxRows] of sizes) {
    await size(w, h, touchMode);
    await layout(`Recording, syncing, ${w}×${h}`, { maxRows });
    await shot(`07-recording-syncing-${w}x${h}`);
  }
  await page.keyboard.press("Escape");
  await page.waitForTimeout(250);
  for (const [w, h, touchMode] of sizes) {
    await size(w, h, touchMode);
    const m = await page.evaluate(() => ({
      pill: (() => {
        const b = document.querySelector("#rec-sync").getBoundingClientRect();
        return { w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right) };
      })(),
      dock: Math.round(document.querySelector("#recording-dock").getBoundingClientRect().height),
      vw: innerWidth,
      scrollW: document.documentElement.scrollWidth,
      scrollH: document.documentElement.scrollHeight,
      vh: innerHeight,
    }));
    check(`Recording, synced, ${w}×${h}: the dock's button fits (≥ 24px, on screen), one screen`, m.pill.h >= 24 && m.pill.right <= m.vw && m.scrollW <= m.vw + 1 && m.scrollH <= m.vh + 1, m);
    await shot(`08-recording-synced-${w}x${h}`);
  }

  // On YouTube, as it would show with a video loaded.
  await size(...home);
  await page.click("#source-youtube");
  await page.waitForTimeout(800);
  const show = (on) =>
    page.evaluate((on) => {
      const pill = document.querySelector("#yt-sync");
      pill.hidden = !on;
      pill.querySelector(".sync-pill-long").textContent = "Sync score";
      pill.querySelector(".sync-pill-short").textContent = "Sync score";
      pill.classList.toggle("active", on);
      pill.classList.remove("synced");
      document.querySelector("#sync-bar").hidden = !on;
      document.body.classList.toggle("syncing", on);
      document.querySelector("#sync-guide").textContent = "Tap on the first beat of each measure";
      document.querySelector("#sync-status").textContent = "Or tap the first one, then set the tempo";
      document.querySelector("#sync-tap .sync-tap-label").textContent = "Tap bar 1";
    }, on);
  for (const [w, h, touchMode, maxRows] of sizes) {
    await size(w, h, touchMode);
    await show(true);
    await page.waitForTimeout(300);
    await layout(`YouTube (shown by hand), syncing, ${w}×${h}`, { maxRows });
    await shot(`09-youtube-syncing-${w}x${h}`);
    // Synced: the button keeps its words ("Synced (16 measures)") where the panel has the room (beside
    // the score, a tablet), says "Synced" on phones, and is an icon on a phone on its side
    // 380px tall or less, where the panel is a column of icons beside a 200×200 player (style.css; its
    // name, title and menu line say it whole).
    const synced = await page.evaluate(() => {
      const pill = document.querySelector("#yt-sync");
      pill.classList.remove("active");
      pill.classList.add("synced");
      pill.querySelector(".sync-pill-long").textContent = "Synced (16 measures)";
      pill.querySelector(".sync-pill-short").textContent = "Synced";
      document.querySelector("#sync-bar").hidden = true;
      document.body.classList.remove("syncing");
      const seen = (e) => e.getClientRects().length > 0 && getComputedStyle(e).display !== "none";
      const b = pill.getBoundingClientRect();
      const dock = document.querySelector("#youtube-dock").getBoundingClientRect();
      return {
        text: [...pill.querySelectorAll(".sync-pill-long, .sync-pill-short")].filter(seen).map((e) => e.textContent).join("|"),
        w: Math.round(b.width),
        h: Math.round(b.height),
        inside: b.left >= dock.left - 1 && b.right <= dock.right + 1 && b.top >= dock.top - 1 && b.bottom <= dock.bottom + 1,
        scrollW: document.documentElement.scrollWidth,
        vw: innerWidth,
      };
    });
    const roomy = w > 680 && !(w > h && h <= 500);
    const icon = w > h && h <= 380;
    const words = icon ? "" : roomy ? "Synced (16 measures)" : "Synced";
    check(`YouTube (shown by hand), synced, ${w}×${h}: the dock's button reads “${words}”, inside the dock`, synced.text === words && synced.h >= 24 && synced.inside && synced.scrollW <= synced.vw + 1, synced);
    await shot(`10-youtube-synced-${w}x${h}`);
    await show(false);
  }
  await page.click("#source-synth");
  await size(...home);
}

// 10. Two demo songs: Tap tempo in 7/8 (its felt beats, 3+2+2), and a pickup measure ─────────
// The click track stands in for their recordings: these checks need the taps and the typed tempo only.
async function openDemoSong(title) {
  await page.click("#nav-library");
  await page.waitForSelector("#library-search", { timeout: 20000 });
  await page.fill("#library-search", title);
  await page.waitForTimeout(600);
  await page.locator(".library-row", { hasText: title }).first().click();
  await page.waitForFunction((t) => document.querySelector("#song")?.textContent.includes(t), title, { timeout: 30000 });
  await page.waitForSelector(".engraving-measure", { timeout: 30000 });
  await page.waitForTimeout(700);
  await page.setInputFiles("#file", wav);
  await page.waitForFunction(() => {
    const pill = document.querySelector("#rec-sync");
    return document.querySelector("#recording-dock").dataset.state === "ready" && pill && !pill.hidden && pill.getAttribute("aria-label") === "Sync score";
  }, null, { timeout: 30000 });
  await page.waitForTimeout(400);
}
{
  await openDemoSong("The Almond Tree");
  await page.click("#rec-sync");
  await page.waitForTimeout(250);
  await seekTo(INTRO);
  await page.keyboard.press("t");
  await page.waitForTimeout(200);
  // At 120 BPM an eighth is 250 ms: 3+2+2 is 750, 500 and 500 ms between taps; three cycles of it,
  // each tap at its own time.
  const run = await page.evaluate(async ({ touchPointer }) => {
    const button = document.querySelector("#sync-tempo-tap");
    const gaps = [750, 500, 500, 750, 500, 500, 750, 500, 500];
    const seen = [];
    let guide = "";
    let due = performance.now();
    for (let i = 0; i <= gaps.length; i++) {
      while (performance.now() < due) await new Promise((r) => setTimeout(r, Math.min(4, due - performance.now())));
      button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, isPrimary: true, button: 0, pointerType: touchPointer ? "touch" : "mouse" }));
      seen.push(document.querySelector("#sync-status").textContent);
      if (i === 3) guide = document.querySelector("#sync-guide").textContent;
      due += gaps[i] ?? 0;
    }
    return { seen, guide, title: button.title };
  }, { touchPointer: phone });
  const s = await state();
  const expected = ["3 more", "2 more", "1 more", "3+2+2 · 3 more", "3+2+2 · 2 more", "3+2+2 · 1 more", "120 BPM · tapped 3+2+2"].map((x) => "Tap tempo · " + x);
  // A busy computer taps a few ms late: 1 BPM more or less is right too, as for the tempo at the end.
  const seen = run.seen.slice(0, 7).map((x) => x.replace(/\b(119|121) BPM/, "120 BPM"));
  check(
    "7/8: Tap tempo on its felt beats (3+2+2) gives the tempo in eighths, 120 BPM (not 60): the guide says what to tap, the count waits for a second 3+2+2, then says how it read them",
    seen.join("|") === expected.join("|") && run.guide === "Tap tempo: 7 to a bar, or 3+2+2" && run.title === "Tap the beat four times or more: 7 to a bar, or 3+2+2" && Math.abs(Number(s.bpm) - 120) <= 1,
    { seen: run.seen, guide: run.guide, title: run.title, bpm: s.bpm },
  );
  await shot("11-tap-tempo-7-8");
  await page.click("#sync-done");
  await page.waitForTimeout(300);
}
{
  // Kite Weather starts with a pickup: quick sync's first tap is bar 2's downbeat. The 41 s click
  // track holds the pickup and bars 2 to 11 at 70 BPM (a 9/8 bar is 3.86 s): 11 measures synced.
  await openDemoSong("Kite Weather");
  await page.click("#rec-sync");
  await page.waitForTimeout(250);
  await seekTo(4);
  await page.keyboard.press("t");
  await page.waitForTimeout(200);
  await page.fill("#sync-bpm", "70");
  await page.press("#sync-bpm", "Enter");
  await page.waitForTimeout(300);
  const typed = await state();
  await page.click("#sync-done");
  await page.waitForTimeout(300);
  const saved = await page.evaluate((bytes) => {
    const values = Object.keys(localStorage)
      .filter((k) => /^openstand-sync2?:/.test(k) && !/^openstand-sync2?:demo:/.test(k) && k.includes(`:rec:${bytes}:`))
      .map((k) => JSON.parse(localStorage.getItem(k)));
    return values.find((v) => v?.bpm === 70) || null;
  }, wavBytes);
  const marks = saved?.marks || [];
  const lead = marks[0]?.[0];
  await seekTo(Number.isFinite(lead) ? lead + 0.05 : 0.05);
  const inPickup = await state();
  await seekTo(4.05);
  const atTwo = await state();
  check(
    "A pickup: the first tap marks bar 2 (the first downbeat), a typed 70 BPM marks the pickup before it too (“Synced (11 measures)”, the pickup and bars 2 to 11), and the score follows it there",
    JSON.stringify(saved?.anchors) === JSON.stringify([[4, 1]]) && marks[0]?.[1] === 0 && lead > 0 && lead < 4 && marks[1]?.[0] === 4 && marks[1]?.[1] === 1 &&
      marks.length === 11 && typed.syncStatus.startsWith(`Synced (${marks.length} measures) · 70 BPM`) && /^Bar 1\/17 · Beat \d\/9$/.test(inPickup.bar) && inPickup.cursor === "0" && atTwo.bar === "Bar 2/17 · Beat 1/9" && atTwo.cursor === "1",
    { anchors: saved?.anchors, marks: marks.slice(0, 2), status: typed.syncStatus, inPickup: [inPickup.bar, inPickup.cursor], atTwo: [atTwo.bar, atTwo.cursor] },
  );
  await shot("12-pickup");
  // A sync that counts the score's repeats (v 2) has a key of its own: builds from before repeats read
  // openstand-sync: as v 1 only, would take a v 2 there for no sync and write over it at their first
  // tap. A v 1 left there (a sync from such a build) stays as it was through a change here.
  const oldSync = JSON.stringify({ v: 1, marks: [[4, 1]], anchors: [[4, 1]], bpm: 66 });
  const own = await page.evaluate(({ bytes, oldSync }) => {
    const key = Object.keys(localStorage).find((k) => /^openstand-sync2?:/.test(k) && k.includes(`:rec:${bytes}:`) && JSON.parse(localStorage.getItem(k))?.bpm === 70);
    const plain = key && "openstand-sync:" + key.replace(/^openstand-sync2?:/, "");
    const value = key && JSON.parse(localStorage.getItem(key));
    if (key) localStorage.setItem(plain, oldSync);
    return { key, plain, v: value?.v };
  }, { bytes: wavBytes, oldSync });
  await page.click("#rec-sync");
  await page.waitForTimeout(250);
  if (await page.isVisible("#sync-again")) await page.click("#sync-again");
  await page.waitForTimeout(250);
  await page.fill("#sync-bpm", "71");
  await page.press("#sync-bpm", "Enter");
  await page.waitForTimeout(300);
  await page.click("#sync-done");
  await page.waitForTimeout(300);
  const after = await page.evaluate(({ key, plain }) => key && { bpm: JSON.parse(localStorage.getItem(key) || "null")?.bpm, plain: localStorage.getItem(plain) }, own);
  check(
    "A score with repeats: its sync (v 2) is kept under openstand-sync2:, and a v 1 under openstand-sync: (a build from before repeats reads only that) stays as it was through a change",
    /^openstand-sync2:/.test(own.key || "") && own.v === 2 && after?.bpm === 71 && after?.plain === oldSync,
    { own, after },
  );
  // Read again after a reload (the score and the file opened again): its own sync, under
  // openstand-sync2: (71 BPM), first, not the older build's v 1 under openstand-sync: (66 BPM).
  const reopen = async () => {
    await page.reload();
    await page.waitForSelector(".engraving-measure", { timeout: 60000 });
    await page.waitForTimeout(800);
    await page.click("#nav-library");
    await page.waitForSelector("#library-search", { timeout: 20000 });
    await page.fill("#library-search", "Kite Weather");
    await page.waitForTimeout(600);
    await page.locator(".library-row", { hasText: "Kite Weather" }).first().click();
    await page.waitForFunction(() => document.querySelector("#song")?.textContent.includes("Kite Weather"), null, { timeout: 30000 });
    await page.waitForSelector(".engraving-measure", { timeout: 30000 });
    await page.waitForTimeout(700);
    await page.setInputFiles("#file", wav);
    await page.waitForFunction(() => {
      const pill = document.querySelector("#rec-sync");
      return document.querySelector("#recording-dock").dataset.state === "ready" && pill && !pill.hidden && pill.getClientRects().length > 0;
    }, null, { timeout: 30000 });
    await page.waitForTimeout(400);
  };
  await reopen();
  const reread = (await state()).pill?.name;
  const menuOpened = await openMenu();
  const note = await page.textContent("#sync-menu-note");
  check(
    "Read again after a reload, a score with repeats has its own sync first (openstand-sync2:, 71 BPM), not the older build's v 1 (66 BPM)",
    /^Synced \(\d+ measures\)/.test(reread || "") && menuOpened && /\b71 BPM$/.test(note || ""),
    { pill: reread, note },
  );
  // Clear sync takes it in both forms: after a reload the score has no sync.
  await page.click("#sync-clear");
  await page.waitForSelector("#dialog[open]", { timeout: 5000 }).catch(() => {});
  await page.click("#dialog .dialog-btn-row .primary-pill");
  await page.waitForTimeout(400);
  const left = await page.evaluate(({ key, plain }) => [key && localStorage.getItem(key), plain && localStorage.getItem(plain)], own);
  await reopen();
  const clearedPill = (await state()).pill?.name;
  check(
    "Clear sync on a score with repeats takes its v 2 and the older build's v 1: after a reload it reads “Sync score”",
    left.every((value) => value === null) && clearedPill === "Sync score",
    { left, pill: clearedPill },
  );

  // A v 2 under openstand-sync2: for a score that plays straight now (its repeats read differently
  // since): read first (90 BPM, not the demo's v 1 under openstand-sync: from above, 100 BPM), and a
  // change here (104 BPM) writes v 1 under openstand-sync: and takes that v 2 away, so the change is
  // what a reload reads.
  const source = (own.key || "").slice((own.key || "").indexOf(":rec:") + 1);
  const demoKeys = { v2: "openstand-sync2:demo:" + source, v1: "openstand-sync:demo:" + source };
  await page.evaluate(({ v2, first }) => {
    const order = [0, 1, 2, 3, 0, 1, 2, 3, ...Array.from({ length: 12 }, (_, i) => i + 4)];
    localStorage.setItem(v2, JSON.stringify({ v: 2, order, marks: [[first, 0]], anchors: [[first, 0]], bpm: 90 }));
  }, { ...demoKeys, first: downbeat(0) });
  const reopenDemo = async () => {
    await page.reload();
    await page.waitForSelector(".engraving-measure", { timeout: 60000 });
    await page.waitForTimeout(800);
    await chooseDemo();
    await page.setInputFiles("#file", wav);
    await page.waitForFunction(() => {
      const pill = document.querySelector("#rec-sync");
      return document.querySelector("#recording-dock").dataset.state === "ready" && pill && !pill.hidden && pill.getClientRects().length > 0;
    }, null, { timeout: 30000 });
    await page.waitForTimeout(400);
  };
  await reopenDemo();
  const staleRead = (await state()).pill?.name;
  const staleMenu = await openMenu();
  const staleNote = await page.textContent("#sync-menu-note");
  if (staleMenu) await page.click("#sync-again");
  await page.waitForTimeout(250);
  await page.fill("#sync-bpm", "104");
  await page.press("#sync-bpm", "Enter");
  await page.waitForTimeout(300);
  await page.click("#sync-done");
  await page.waitForTimeout(300);
  const written = await page.evaluate(({ v2, v1 }) => ({ v2: localStorage.getItem(v2), v1: JSON.parse(localStorage.getItem(v1) || "null") }), demoKeys);
  await reopenDemo();
  const demoMenu = await openMenu();
  const demoNote = await page.textContent("#sync-menu-note");
  await page.keyboard.press("Escape");
  check(
    "A v 2 left for a score that plays straight is read, and a change writes v 1 and takes that v 2 away: after a reload the change is read (104 BPM, not 90)",
    /^Synced \(\d+ measures\)/.test(staleRead || "") && staleMenu && /\b90 BPM$/.test(staleNote || "") &&
      written.v2 === null && written.v1?.v === 1 && written.v1?.bpm === 104 && demoMenu && /\b104 BPM$/.test(demoNote || ""),
    { staleRead, staleNote, written: { v2: written.v2, v1: written.v1 && { v: written.v1.v, bpm: written.v1.bpm } }, note: demoNote },
  );
}

check("No page errors", report.errors.length === 0, report.errors.slice(0, 5));
save();
const failed = report.checks.filter((c) => !c.pass);
console.log(`\n${report.checks.length - failed.length}/${report.checks.length} checks passed; ${report.errors.length} page errors`);
await app.close();
clearTimeout(hardStop);
process.exit(failed.length ? 1 : 0);
