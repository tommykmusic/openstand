// End-to-end check of the timeline in the built app: the A–B loop on every source (the
// Loop button, its grips on the YouTube and Recording timeline, the keys on a focused grip, a tap
// beside a grip's flag, Clear), the loop wrapping seamlessly on Recording and by timer on YouTube,
// zooming the timeline to the loop, the speed trainer climbing 70 → 100 at the loop's wraps (on
// YouTube's 5% steps there), loops (one turned off too) and the trainer's settings kept across a
// reload and a score opened again, and the deck's limits on every source. With Sync score:
// unsynced, no measure ticks and a loop drawn on the score says what works instead; synced to
// a YouTube video, the ruler's measure ticks (also zoomed) and Loop snapping to the bar lines ("Loop
// 3–4", "Loop measures 3–4"). With sessions: the demo is chosen from the library
// before a WAV is opened (a file opened on the unchosen demo starts a session), the file's loop is
// kept under its fingerprinted key, and after a reload Recording brings the score's file back from
// this device with its loop. Electron driven by Playwright (playwright-core), as
// tests/e2e/sources.e2e.mjs.
// Usage, from the project folder, after `npm run build`:
//   node tests/e2e/timeline.e2e.mjs desktop [outDir]    1440×900 window, mouse
//   node tests/e2e/timeline.e2e.mjs mobile [outDir]     390×844 viewport, touch emulated
// Everything goes to outDir (default: <temp>/openstand-timeline-<mode>): screenshots, report.json,
// the test recording (a WAV written at run time) and a fresh Electron profile. The window never shows:
// a small launcher app (written to outDir) makes it fully transparent and click-through before it is
// first shown, with no taskbar button, no focus and its sound muted; a hard timeout stops the Electron
// this run started.
// APP_DIR may point at another app folder holding dist/ and desktop/. Only the YouTube steps reach the
// network: without a video they are skipped with a note, not failed. Exits 1 when any check fails.
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { letterNamed } from "../helpers/practice-scores.mjs";
import { colorScheme } from "./hidden-launch.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const project = resolve(process.env.APP_DIR || root);
const require = createRequire(join(root, "package.json"));
const { _electron } = require("playwright-core");
const electronPath = require("electron");
// The app's own loop maths, for the zoom windows and clock times the checks expect.
const { clockTime, zoomWindow } = await import(pathToFileURL(join(root, "src", "practice", "loop.js")).href);

const mode = process.argv[2] || "desktop";
const phone = mode === "mobile";
const out = resolve(process.argv[3] || join(tmpdir(), "openstand-timeline-" + mode));
mkdirSync(out, { recursive: true });
const report = { mode, checks: [], errors: [], notes: [] };
const check = (name, pass, detail = "") => {
  report.checks.push({ name, pass: Boolean(pass), detail });
  console.log((pass ? "PASS " : "FAIL ") + name + (detail ? "  — " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : ""));
};
const note = (what) => {
  report.notes.push(what);
  console.log("NOTE " + (typeof what === "string" ? what : JSON.stringify(what)));
};
const save = () => writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));

// ── The test recording: 12 s of a 220 Hz tone whose level changes every second (the peaks show it).
const WAV_SECONDS = 12;
function writeWav(path, seconds = WAV_SECONDS, rate = 44100) {
  const frames = Math.round(seconds * rate);
  const data = Buffer.alloc(frames * 2);
  const levels = [0.6, 0.25, 0.45, 0.15, 0.55, 0.3];
  for (let i = 0; i < frames; i++) {
    const t = i / rate;
    data.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 220 * t) * levels[Math.floor(t) % levels.length] * 32767), i * 2);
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
const wav = join(out, "timeline-take.wav");
writeWav(wav);
// Where its loop is kept for the demo score: sessions.js loopKey("demo", recordingFileKey(...)), the
// file's size, length and fingerprint ("rec:<bytes>:<ms>:<fp>", the key of its session too).
const { fileFingerprint } = await import(pathToFileURL(join(root, "src", "practice", "fingerprint.js")).href);
const wavPrint = await fileFingerprint(new Blob([readFileSync(wav)]));
const recLoopKey = `openstand-loop:demo:rec:${statSync(wav).size}:${WAV_SECONDS * 1000}:${wavPrint}`;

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
}, 10 * 60 * 1000);
hardStop.unref();

const page = await app.firstWindow();
page.on("console", (m) => {
  if (m.type() === "error" && !/Permissions policy violation/.test(m.text())) report.errors.push("[console] " + m.text());
});
page.on("pageerror", (e) => report.errors.push("[pageerror] " + e.message));
// Every file chooser is intercepted (none may open on screen).
page.on("filechooser", () => {});
const hidden = await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.webContents.setAudioMuted(true);
  return {
    created: globalThis.__openstandE2eWindows,
    opacity: win.getOpacity(),
    focusable: win.isFocusable(),
    muted: win.webContents.isAudioMuted(),
  };
});
report.notes.push({ window: hidden });
check(
  "The test window was hidden before it was first shown: transparent, never focused, muted",
  hidden.created.length >= 1 && hidden.created.every((w) => !w.visibleBeforeHiding) && hidden.opacity === 0 && !hidden.focusable && hidden.muted,
  hidden,
);

const cdp = await page.context().newCDPSession(page);
const touch = () => (phone ? cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }) : null);
// The window at a size: the phone's own (390×844 in a 520×900 window, as the other E2E runs) or any.
async function setSize(w, h) {
  const own = phone && w === 390 && h === 844;
  await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(size[0], size[1]), own ? [520, 900] : [w, h]);
  await page.setViewportSize({ width: w, height: h });
  await page.waitForTimeout(700);
}
const HOME = phone ? [390, 844] : [1440, 900];
await setSize(...HOME);
await touch();
await page.waitForSelector(".engraving-measure", { timeout: 40000 });
await page.waitForTimeout(800);

// The toasts as they come (#toast, role=status), again after each reload.
async function installHelpers() {
  await page.evaluate(() => {
    window.__toasts = [];
    const toast = document.querySelector("#toast");
    new MutationObserver(() => {
      const s = toast.textContent.trim();
      if (s && window.__toasts.at(-1) !== s) window.__toasts.push(s);
    }).observe(toast, { childList: true, characterData: true, subtree: true });
  });
}
await installHelpers();
report.notes.push({ visibility: await page.evaluate(() => document.visibilityState), coarse: await page.evaluate(() => matchMedia("(pointer: coarse)").matches) });

const shot = (name) => page.screenshot({ path: join(out, name + ".png") });
const toasts = () => page.evaluate(() => window.__toasts.slice());
const clearToasts = () => page.evaluate(() => (window.__toasts.length = 0));
const blur = () => page.evaluate(() => document.activeElement?.blur?.());
const untilPlay = (label, timeout = 10000) =>
  page.waitForFunction((l) => document.querySelector("#play").getAttribute("aria-label") === l, label, { timeout }).then(
    () => true,
    () => false,
  );
async function seekTo(seconds) {
  await page.$eval("#seek", (el, s) => {
    el.value = String(s);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, seconds);
  await page.waitForTimeout(200);
}
// Some controls sit in a popover on smaller screens: the speed presets (and the trainer's button)
// behind the gauge.
async function reach(sel, opener) {
  if (!(await page.isVisible(sel))) {
    await page.click(opener);
    await page.waitForSelector(sel, { state: "visible", timeout: 5000 });
  }
  await page.click(sel);
}
const preset = async (n) => {
  await reach(`[data-speed='${n}']`, "#speed-presets-btn");
  await page.waitForTimeout(300);
};
async function openLibrary(query, expect) {
  await page.click("#nav-library");
  await page.waitForSelector("#library-search", { timeout: 20000 });
  await page.fill("#library-search", query);
  await page.waitForTimeout(500);
  await page.click(".library-row");
  await page.waitForFunction((t) => document.querySelector("#song")?.textContent.includes(t), expect, { timeout: 30000 });
  await page.waitForSelector(".engraving-measure", { timeout: 30000 });
  await page.waitForTimeout(700);
}
async function openRecording() {
  await page.setInputFiles("#file", wav);
  const ready = await page
    .waitForFunction(() => document.querySelector("#recording-dock").dataset.state === "ready", null, { timeout: 30000 })
    .then(() => true, () => false);
  await page.waitForTimeout(400);
  return ready;
}
// The demo the app starts with (again after each reload) was never chosen, and a file opened on it
// starts a session without sheet music (tests/e2e/sessions.e2e.mjs). Chosen from the
// library, it is a score like any other, and a file opened with it is its Recording.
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

// The loop as the deck shows it: the Loop button, Clear, the zoom button, the grips (sliders in
// seconds), the timeline's state, the bar readout and status line, the seek strip and the focus.
const loopNow = () =>
  page.evaluate(() => {
    const $ = (id) => document.getElementById(id);
    const shown = (e) => Boolean(e) && !e.hidden && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
    const grip = (id) => {
      const e = $(id);
      if (!shown(e)) return null;
      const b = e.getBoundingClientRect();
      return {
        now: Number(e.getAttribute("aria-valuenow")),
        min: Number(e.getAttribute("aria-valuemin")),
        max: Number(e.getAttribute("aria-valuemax")),
        text: e.getAttribute("aria-valuetext"),
        x: Number(e.dataset.x),
        flip: e.hasAttribute("data-flip"),
        w: Math.round(b.width),
        h: Math.round(b.height),
      };
    };
    const wave = $("waveform").parentElement;
    const toggle = $("loop-toggle");
    const seek = $("seek");
    return {
      shown: shown(toggle),
      pressed: toggle.getAttribute("aria-pressed"),
      armed: toggle.classList.contains("armed"),
      disabled: toggle.disabled,
      label: $("loop-btn-label").textContent,
      clear: shown($("loop-clear")),
      zoom: shown($("wave-zoom")),
      zoomed: $("wave-zoom").getAttribute("aria-pressed"),
      wave: { loop: wave.dataset.loop, mode: wave.dataset.mode, zoom: wave.dataset.zoom, width: $("waveform").clientWidth },
      a: grip("loop-a"),
      b: grip("loop-b"),
      bar: $("bar-label").textContent,
      status: $("status").textContent,
      seek: { min: Number(seek.min), max: Number(seek.max), value: Number(seek.value), disabled: seek.disabled },
      play: $("play").getAttribute("aria-label"),
      tempo: $("tempo-input").value,
      unit: $("tempo-unit").textContent,
      focus: document.activeElement?.id || document.activeElement?.tagName,
    };
  });
// "A–B 0:02.0–0:04.0" → [2, 4]
function parseRange(bar) {
  const m = /^A–B (\d+):(\d\d\.\d)–(\d+):(\d\d\.\d)$/.exec(String(bar || "").trim());
  return m ? [Number(m[1]) * 60 + Number(m[2]), Number(m[3]) * 60 + Number(m[4])] : null;
}
const stored = (key) => page.evaluate((k) => localStorage.getItem(k), key);
const parsed = (raw) => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

// Keys pressed on a focused grip.
async function gripKeys(which, keys) {
  await page.focus("#loop-" + which);
  for (const key of keys) {
    await page.keyboard.press(key);
    await page.waitForTimeout(80);
  }
  await page.waitForTimeout(150);
}

// Drags a grip so that its line lands at `to` seconds: with the mouse, or a finger on phones. Returns
// the Loop button's label halfway (the loop as it is dragged).
async function dragGrip(which, to) {
  const g = await page.evaluate((id) => {
    const grip = document.getElementById(id);
    const wave = grip.parentElement.getBoundingClientRect();
    const box = grip.getBoundingClientRect();
    const seek = document.getElementById("seek");
    return { x: box.left + box.width / 2, y: box.top + box.height / 2, line: wave.left + Number(grip.dataset.x), left: wave.left, width: wave.width, start: Number(seek.min), end: Number(seek.max) };
  }, "loop-" + which);
  const target = g.left + ((to - g.start) / (g.end - g.start)) * g.width;
  const [x0, y0, x1] = [g.x, g.y, g.x + (target - g.line)];
  const steps = 12;
  let midway = null;
  if (phone) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y: y0 }] });
    for (let i = 1; i <= steps; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 + ((x1 - x0) * i) / steps, y: y0 }] });
      await page.waitForTimeout(16);
      if (i === steps / 2) midway = await page.textContent("#loop-btn-label");
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    await page.mouse.move(x0 + (x1 - x0) / 2, y0, { steps: steps / 2 });
    midway = await page.textContent("#loop-btn-label");
    await page.mouse.move(x1, y0, { steps: steps / 2 });
    await page.mouse.up();
  }
  await page.waitForTimeout(250);
  return { midway };
}

// A tap at a point of the page: a finger on phones, a click with the mouse.
async function tapAt(x, y) {
  if (phone) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await page.waitForTimeout(40);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else await page.mouse.click(x, y);
  await page.waitForTimeout(250);
}
// Where a grip is on screen: its box (its touch area), its flag, its line and the timeline's strip.
const gripBoxes = (which) =>
  page.evaluate((id) => {
    const grip = document.getElementById(id);
    const r = (b) => ({ left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width, height: b.height, x: b.left + b.width / 2, y: b.top + b.height / 2 });
    const wave = grip.parentElement.getBoundingClientRect();
    return { box: r(grip.getBoundingClientRect()), flag: r(grip.querySelector(".loop-grip-letter").getBoundingClientRect()), line: wave.left + Number(grip.dataset.x), wave: r(wave) };
  }, "loop-" + which);
const hitAt = (x, y) => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.id || null, [x, y]);

// The deck every 16ms for `ms` (or until the status line says `until`): the play position (#seek),
// Play's label, the speed box, the engine's rate and the status line.
const sample = (ms, until = "") =>
  page.evaluate(
    ([ms, until]) =>
      new Promise((resolve) => {
        const $ = (id) => document.getElementById(id);
        const rows = [];
        const t0 = performance.now();
        const step = () => {
          const t = performance.now() - t0;
          const status = $("status").textContent;
          rows.push({ t: Math.round(t), v: Number($("seek").value), play: $("play").getAttribute("aria-label"), tempo: Number($("tempo-input").value), rate: $("recording-dock").dataset.rate, status });
          if (t >= ms || (until && status.includes(until))) resolve(rows);
          else setTimeout(step, 16);
        };
        step();
      }),
    [ms, until],
  );
// Where a run of samples wrapped: the play position falling back by more than half the loop.
function wrapsIn(rows, loop) {
  const half = (loop.b - loop.a) / 2;
  const found = [];
  for (let i = 1; i < rows.length; i++)
    if (rows[i].v < rows[i - 1].v - half) found.push({ i, t: rows[i].t, before: rows[i - 1].v, after: rows[i].v });
  return found;
}
const gaps = (found) => found.slice(1).map((w, i) => w.t - found[i].t);

// The trainer's panel, opened from its button beside the speed presets (in the presets' popover where
// they sit behind the gauge).
async function openTrainer() {
  await reach("#trainer-btn", "#speed-presets-btn");
  await page.waitForSelector("#trainer-switch", { state: "visible", timeout: 5000 });
  await page.waitForTimeout(200);
}
const trainerNow = () =>
  page.evaluate(() => {
    const $ = (id) => document.getElementById(id);
    const pop = $("trainer-pop");
    let open = false;
    try {
      open = pop.matches(":popover-open");
    } catch {}
    const b = pop.getBoundingClientRect();
    return {
      open,
      on: $("trainer-switch").getAttribute("aria-pressed"),
      start: $("trainer-start").value,
      step: $("trainer-step").value,
      every: $("trainer-every").value,
      target: $("trainer-target").value,
      note: $("trainer-note").textContent,
      expanded: $("trainer-btn").getAttribute("aria-expanded"),
      dot: $("trainer-btn").classList.contains("trainer-on") && $("speed-presets-btn").classList.contains("trainer-on"),
      gauge: $("speed-presets-btn").getAttribute("aria-label"),
      focus: document.activeElement?.id || document.activeElement?.className || document.activeElement?.tagName,
      box: { left: Math.round(b.left), top: Math.round(b.top), right: Math.round(b.right), bottom: Math.round(b.bottom) },
      vw: innerWidth,
      vh: innerHeight,
    };
  });
async function commitField(id, value) {
  await page.fill("#" + id, String(value));
  await page.press("#" + id, "Enter");
  await page.waitForTimeout(200);
}

// ── The deck's limits: one screen, its rows, every control on screen and at least 24px (the grips
// 44px on touch screens), none covering another, the trainer within reach, the YouTube player at
// least 200×200.
const deckNow = () =>
  page.evaluate(() => {
    const shown = (e) => Boolean(e) && !e.hidden && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
    const spans = [...document.querySelectorAll(".deck-controls button, .deck-controls select, .deck-controls input:not([type=range])")]
      .filter(shown)
      .map((e) => {
        const b = e.getBoundingClientRect();
        return [b.top, b.bottom];
      })
      .sort((a, b) => a[0] - b[0]);
    const rows = [];
    for (const [t, b] of spans) {
      const last = rows.at(-1);
      if (last && t < last[1] - 4) last[1] = Math.max(last[1], b);
      else rows.push([t, b]);
    }
    const name = (e) => e.id || (e.dataset.speed ? "speed-" + e.dataset.speed : e.className || e.tagName);
    const controls = [...document.querySelectorAll(".practice-deck button, .practice-deck select, .practice-deck input:not([type=range]), .wave > .loop-grip")].filter(shown);
    const box = (e) => e.getBoundingClientRect();
    const small = controls
      .map((e) => ({ id: name(e), w: Math.round(box(e).width * 10) / 10, h: Math.round(box(e).height * 10) / 10 }))
      .filter((t) => t.w < 23.5 || t.h < 23.5);
    // A press in the middle of each control lands on it: no grip or other control covers it.
    const covered = controls
      .map((e) => {
        const b = box(e);
        const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        return { id: name(e), by: hit && !(hit === e || e.contains(hit)) ? hit.id || String(hit.className) || hit.tagName : null };
      })
      .filter((c) => c.by);
    const must = ["play", "loop-toggle", "tempo-input", "transpose-key", "source-synth", "source-youtube", "source-recording"];
    const extra = ["loop-clear", "wave-zoom", "loop-a", "loop-b"].filter((id) => shown(document.getElementById(id)));
    const off = [...must, ...extra].filter((id) => {
      const e = document.getElementById(id);
      if (!shown(e)) return true;
      const b = box(e);
      return b.left < -0.5 || b.top < -0.5 || b.right > innerWidth + 0.5 || b.bottom > innerHeight + 0.5;
    });
    const grips = ["loop-a", "loop-b"].map((id) => document.getElementById(id)).filter(shown).map((e) => ({ id: e.id, w: Math.round(box(e).width), h: Math.round(box(e).height) }));
    // Each grip's flag beside its line: touching it, or moved aside (by a turned partner) by no more
    // than its own width.
    const tenth = (v) => Math.round(v * 10) / 10;
    const flags = ["loop-a", "loop-b"]
      .map((id) => document.getElementById(id))
      .filter(shown)
      .map((e) => {
        const line = box(e.parentElement).left + Number(e.dataset.x);
        const f = box(e.querySelector(".loop-grip-letter"));
        const gap = Math.max(0, f.left - line, line - f.right);
        return { id: e.id, line: tenth(line), flag: [tenth(f.left), tenth(f.right)], gap: tenth(gap), far: gap > f.width + 0.5 };
      });
    // Controls whose boxes go past the deck's sides (their invisible touch margins, ::before, may).
    const deck = box(document.querySelector(".practice-deck"));
    const beyond = controls.filter((e) => box(e).left < deck.left - 0.5 || box(e).right > deck.right + 0.5).map(name);
    const frame = document.querySelector("#yt-mount iframe");
    const player = frame && shown(document.getElementById("youtube-dock")) && frame.getClientRects().length ? { w: Math.round(box(frame).width), h: Math.round(box(frame).height) } : null;
    const c = document.querySelector(".deck-controls");
    return {
      vw: innerWidth,
      vh: innerHeight,
      scrollW: document.documentElement.scrollWidth,
      scrollH: document.documentElement.scrollHeight,
      sideways: c.scrollWidth - c.clientWidth,
      rows: rows.length,
      deckH: Math.round(box(document.querySelector(".practice-deck")).height),
      paper: Math.round(box(document.querySelector("#paper-scroll")).height),
      small,
      covered,
      off,
      beyond,
      extra,
      trainer: shown(document.getElementById("trainer-btn")) ? "button" : shown(document.getElementById("speed-presets-btn")) ? "gauge" : null,
      grips,
      flags,
      player,
      coarse: matchMedia("(pointer: coarse)").matches,
    };
  });
// [width, height, control rows at most, the deck's height at most (0: not checked)]. On a phone on its
// side the sources sit beside the timeline and the other controls take the row under it (deck.css).
const SIZES = phone
  ? [
      [820, 1180, 2, 130],
      [667, 375, 2, 90],
      [592, 336, 2, 0],
      [390, 844, 3, 0],
    ]
  : [
      [1366, 768, 1, 100],
      [961, 700, 1, 100],
      [1440, 900, 1, 100],
    ];
async function deckLimits(state, shots = []) {
  for (const [w, h, most, deckMax] of SIZES) {
    await setSize(w, h);
    const m = await deckNow();
    const tag = `${state}, ${w}×${h}`;
    const home = w === HOME[0] && h === HOME[1];
    check(
      `${tag}: one screen with no sideways overflow, ${most === 1 ? "one control row" : `at most ${most} control rows`}${deckMax ? ` (deck ≤ ${deckMax}px)` : ""}, Play, Loop, tempo, key and the sources on screen${m.extra.length ? ` with ${m.extra.join(", ")}` : ""}, the trainer within reach${m.player ? ", the YouTube player at least 200×200" : ""}`,
      m.scrollW <= m.vw + 1 &&
        m.scrollH <= m.vh + 1 &&
        m.beyond.length === 0 &&
        m.rows <= most &&
        (!deckMax || m.deckH <= deckMax) &&
        m.off.length === 0 &&
        Boolean(m.trainer) &&
        (!m.player || (m.player.w >= 199.5 && m.player.h >= 199.5)) &&
        (!home || m.paper >= m.vh * (phone ? 0.42 : 0.6)),
      { rows: m.rows, deckH: m.deckH, off: m.off, beyond: m.beyond, sideways: m.sideways, scroll: [m.scrollW, m.scrollH], trainer: m.trainer, player: m.player, paper: m.paper },
    );
    check(
      `${tag}: every control at least 24px${m.coarse && m.grips.length ? ", the grips 44×44 for a finger" : ""}, none covering another${m.flags.length ? ", each grip's flag beside its line" : ""}`,
      m.small.length === 0 && m.covered.length === 0 && m.grips.every((g) => !m.coarse || (g.w >= 44 && g.h >= 44)) && m.flags.every((f) => !f.far),
      { small: m.small, covered: m.covered, grips: m.grips, flags: m.flags },
    );
    if (shots.includes(`${w}x${h}`)) await shot(`20-deck-${state.toLowerCase().replace(/[^a-z]+/g, "-")}-${w}x${h}`);
  }
}

// 1. Sounds: Loop loops measures; the speed trainer's panel and its first step at the loop's wrap ───
const bpm100 = Number(await page.inputValue("#tempo-input"));
{
  const s = await loopNow();
  check(
    "Sounds: Loop is on the deck, off, with no Clear, zoom or grips (its loop has handles on the score)",
    s.shown && !s.disabled && s.pressed === "false" && s.label === "Loop" && !s.clear && !s.zoom && !s.a && !s.b && s.wave.mode === "measures",
    s,
  );
  const rhythm = await page.evaluate(() =>
    ["metro-toggle", "countin-toggle"].map((id) => ({ id, shown: document.getElementById(id).getClientRects().length > 0, disabled: document.getElementById(id).disabled })),
  );
  check("Sounds: Metro and Count-in are there", rhythm.every((x) => x.shown && !x.disabled), rhythm);
  await page.click("#loop-toggle");
  await page.waitForTimeout(300);
  const on = await loopNow();
  const kept = parsed(await stored("openstand-loop:demo:synth"));
  check(
    "Loop on Sounds loops measures 1–2 and keeps them for this score (openstand-loop:demo:synth)",
    on.pressed === "true" && on.label === "Loop 1–2" && kept?.unit === "measures" && kept.a === 0 && kept.b === 1 && kept.on === true,
    { label: on.label, kept },
  );

  await openTrainer();
  let t = await trainerNow();
  check(
    "The trainer's panel opens from its button with the speed presets: focus on its switch (off), 70% +5% every 2 loops to 100%",
    t.open && t.expanded === "true" && t.focus === "trainer-switch" && t.on === "false" && t.start === "70" && t.step === "5" && t.every === "2" && t.target === "100" && t.note === "70% to 100%, +5% every 2 loops.",
    t,
  );
  check("The panel is on screen", t.box.left >= -0.5 && t.box.top >= -0.5 && t.box.right <= t.vw + 0.5 && t.box.bottom <= t.vh + 0.5, t.box);
  await shot("01-trainer-panel");
  // Values are whole numbers kept in range: a start of 5% becomes 25%.
  await commitField("trainer-start", 5);
  const low = (await trainerNow()).start;
  await commitField("trainer-start", 70);
  await commitField("trainer-every", 1);
  t = await trainerNow();
  const settings = parsed(await stored("openstand-trainer"));
  check(
    "Its values are edited in place, kept in range (5% → 25%) and saved for every score (openstand-trainer)",
    low === "25" && t.start === "70" && t.every === "1" && t.note === "70% to 100%, +5% every loop." && settings?.every === 1 && settings.start === 70 && settings.step === 5 && settings.target === 100,
    { low, t, settings },
  );
  await clearToasts();
  await page.click("#trainer-switch");
  await page.waitForTimeout(300);
  t = await trainerNow();
  const sounds70 = Math.round(bpm100 * 0.7);
  check(
    `Switched on with a loop, Sounds plays at 70% (${sounds70} BPM): “Speed trainer on · 70% to 100%, +5% every loop”`,
    t.on === "true" && (await page.inputValue("#tempo-input")) === String(sounds70) && (await toasts()).includes("Speed trainer on · 70% to 100%, +5% every loop") && t.note === "Speed trainer · 70% · loop 1 of 1 · next 75%" && t.dot,
    { t, tempo: await page.inputValue("#tempo-input"), toasts: await toasts() },
  );
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  t = await trainerNow();
  const opener = phone ? "speed-presets-btn" : "trainer-btn";
  check(`Esc closes the panel and gives focus back to ${phone ? "the gauge (the presets' popover closed)" : "its button"}; the gauge says the trainer is on`, !t.open && t.expanded === "false" && t.focus === opener && t.gauge === "Speed presets and trainer, trainer on", t);
  await page.click("#play");
  const sounds75 = Math.round(bpm100 * 0.75);
  const stepped = await page
    .waitForFunction((v) => document.querySelector("#tempo-input").value === String(v), sounds75, { timeout: 16000 })
    .then(() => true, () => false);
  const playing = await loopNow();
  await page.click("#play");
  await untilPlay("Play");
  check(
    `Sounds: at the loop's wrap the trainer goes up a step (${sounds70} → ${sounds75} BPM), and the status line says so`,
    // Phones say it short (the status line has about 135px there); the panel keeps the long words.
    stepped && playing.status === (phone ? "Trainer 75% · loop 1/1" : "Speed trainer · 75% · loop 1 of 1 · next 80%"),
    { tempo: playing.tempo, status: playing.status },
  );
  await clearToasts();
  await preset(100);
  t = await trainerNow();
  check("A speed set by hand turns the trainer off: “Speed trainer off”, the speed as set", t.on === "false" && !t.dot && (await toasts()).includes("Speed trainer off") && (await page.inputValue("#tempo-input")) === String(bpm100), { t, toasts: await toasts() });
  await page.click("#play");
  await page.waitForTimeout(1200);
  const looping = await loopNow();
  await page.click("#play");
  await untilPlay("Play");
  check(
    phone ? "While the loop plays the status line says “Looping measures 1–2”" : "While the loop plays the status line says “Looping measures 1–2 (drag handles to adjust)”",
    looping.status === (phone ? "Looping measures 1–2" : "Looping measures 1–2 (drag handles to adjust)"),
    looping.status,
  );
  await shot("02-sounds-loop");
}

// 2. Recording: Loop, the keys on a focused grip, dragging the grips, Clear, A and B while it plays ──
{
  await chooseDemo();
  const ready = await openRecording();
  const r = await loopNow();
  check(
    "Recording: Loop is on the deck and works (off), with no Clear, zoom or grips yet; the timeline is the file's",
    ready && r.shown && !r.disabled && r.pressed === "false" && r.label === "Loop" && !r.clear && !r.zoom && !r.a && !r.b && r.wave.mode === "time" && r.wave.loop === "none" && Math.abs(r.seek.max - WAV_SECONDS) < 0.01,
    r,
  );
  const rhythm = await page.evaluate(() =>
    ["metro-toggle", "countin-toggle"].map((id) => {
      const e = document.getElementById(id);
      return { id, shown: e.getClientRects().length > 0, disabled: e.disabled };
    }),
  );
  check(
    phone ? "Recording on a phone: Metro and Count-in give their room to the score, Loop stays" : "Recording: Metro and Count-in stay with Sounds (disabled)",
    phone ? rhythm.every((x) => !x.shown) : rhythm.every((x) => x.disabled),
    rhythm,
  );
  // With Sync score: until the score is synced to the recording, the timeline draws no
  // measure ticks, and a loop drawn on the score (a double tap on a measure) loops nothing on the
  // recording: it says what works instead.
  {
    const ticks = await page.evaluate(() => {
      const wave = document.getElementById("waveform").parentElement;
      return { aligned: wave.dataset.aligned, ticks: wave.dataset.barTicks, numbers: wave.dataset.barNumbers };
    });
    const at = await page.evaluate(() => {
      const m = document.querySelector(".engraving-measure[data-index='2']");
      m.scrollIntoView({ block: "center" });
      const b = m.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    });
    await page.waitForTimeout(250);
    await clearToasts();
    if (phone) {
      for (let i = 0; i < 2; i++) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: at.x, y: at.y }] });
        await page.waitForTimeout(40);
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await page.waitForTimeout(110);
      }
    } else await page.mouse.dblclick(at.x, at.y);
    await page.waitForTimeout(400);
    const told = await toasts();
    const after = await loopNow();
    const onScore = await page.evaluate(() => document.querySelectorAll(".engraving-measure.in-loop").length);
    check(
      "Unsynced, the Recording's timeline has no measure ticks, and a double tap on a measure says “Measure loops need Sounds or a synced score…” and sets no loop",
      ticks.aligned === "false" &&
        (ticks.ticks ?? "0") === "0" &&
        told.includes("Measure loops need Sounds or a synced score. Drag A and B on the timeline instead.") &&
        after.label === "Loop" &&
        after.pressed === "false" &&
        !after.a &&
        !after.b &&
        onScore === 0,
      { ticks, toasts: told, label: after.label, onScore },
    );
    await seekTo(0);
    await blur();
  }
  await page.click("#loop-toggle");
  await page.waitForTimeout(300);
  let l = await loopNow();
  check(
    "Loop on a paused recording loops 5 s from the play head: “A–B 5.0s”, pressed, the readout “A–B 0:00.0–0:05.0”, Clear and zoom beside it",
    l.pressed === "true" && l.label === "A–B 5.0s" && l.bar === "A–B 0:00.0–0:05.0" && l.clear && l.zoom && l.zoomed === "false",
    l,
  );
  check(
    "The grips stand at A 0:00 (turned inwards at the start) and B 0:05, as sliders with their times",
    l.a?.now === 0 && l.a.flip && l.a.text === "0:00.00" && l.a.max === 4.7 && l.b?.now === 5 && !l.b.flip && l.b.text === "0:05.00" && l.b.min === 0.3 && l.b.max === WAV_SECONDS && Math.abs(l.b.x - (5 / WAV_SECONDS) * l.wave.width) <= 1 && l.wave.loop === "on",
    { a: l.a, b: l.b, width: l.wave.width },
  );
  check(
    phone ? "The status line says “Loop 0:00.0–0:05.0”" : "The status line says “Loop 0:00.0–0:05.0 · Drag A and B on the timeline to adjust”",
    l.status === (phone ? "Loop 0:00.0–0:05.0" : "Loop 0:00.0–0:05.0 · Drag A and B on the timeline to adjust"),
    l.status,
  );
  const kept = parsed(await stored(recLoopKey));
  check(`The loop is kept for this score and file (${recLoopKey})`, kept?.unit === "seconds" && kept.a === 0 && kept.b === 5 && kept.on === true, kept);
  await shot("03-recording-loop");

  // The keys on a focused grip: → 0.1 s, Shift+→ 1 s, ← 0.1 s.
  await gripKeys("b", ["ArrowRight"]);
  const b1 = (await loopNow()).b?.now;
  await gripKeys("b", ["Shift+ArrowRight"]);
  const b2 = (await loopNow()).b?.now;
  await gripKeys("b", ["ArrowLeft"]);
  l = await loopNow();
  check(
    "A focused grip moves with the arrows: B 0:05.0 → 0:05.1 (→) → 0:06.1 (Shift+→) → 0:06.0 (←); the play head stays",
    b1 === 5.1 && b2 === 6.1 && l.b.now === 6 && l.label === "A–B 6.0s" && l.seek.value === 0 && l.focus === "loop-b",
    { b1, b2, b: l.b.now, label: l.label, seek: l.seek.value, focus: l.focus },
  );
  await gripKeys("a", ["Shift+ArrowRight", "Shift+ArrowRight"]);
  l = await loopNow();
  check("… and A with Shift+→ twice: 0:00 → 0:02", l.a.now === 2 && l.b.now === 6 && l.label === "A–B 4.0s" && l.focus === "loop-a", { a: l.a, b: l.b.now, label: l.label });

  // Dragging the grips: with the mouse, or a finger on phones.
  await blur();
  const how = phone ? "with a finger" : "with the mouse";
  const tol = phone ? 0.15 : 0.08;
  const dragB = await dragGrip("b", 8);
  l = await loopNow();
  check(
    `Dragging B ${how} moves the loop's end (0:06 → 0:08), the label following as it moves; A stays`,
    Math.abs(l.b.now - 8) <= tol && l.a.now === 2 && l.pressed === "true" && /^A–B \d+\.\ds$/.test(dragB.midway || "") && dragB.midway !== "A–B 4.0s",
    { b: l.b.now, a: l.a.now, midway: dragB.midway, label: l.label },
  );
  check("A drag leaves focus where it was (as the app's sliders do): ← and → still step the timeline", l.focus === "BODY", l.focus);
  await dragGrip("a", 1);
  l = await loopNow();
  check(`Dragging A ${how} moves the loop's start (0:02 → 0:01)`, Math.abs(l.a.now - 1) <= tol && Math.abs(l.b.now - 8) <= tol, { a: l.a.now, b: l.b.now });
  await dragGrip("a", 10);
  l = await loopNow();
  check("A dragged past B stops just before it: the loop keeps its shortest length, 0.3 s", l.label === "A–B 0.3s", { label: l.label, bar: l.bar });
  await shot("04-recording-dragged");

  // A tap on a grip: on its flag it leaves the play head and the loop as they are; beside the flag,
  // still in the grip's box, it is the timeline's (a seek there), so the boxes take no taps from it.
  const tap = phone ? "A tap" : "A click";
  const before = await loopNow();
  const g = await gripBoxes("b");
  await tapAt(g.flag.x, g.flag.y);
  const still = await loopNow();
  check(
    `${tap} on B's flag leaves the play head and the loop as they are`,
    still.seek.value === before.seek.value && still.bar === before.bar && still.label === before.label && still.pressed === "true" && still.b?.now === before.b?.now,
    { before: [before.seek.value, before.bar], after: [still.seek.value, still.bar, still.pressed] },
  );
  const sideX = (g.flag.right + g.box.right) / 2;
  const sideT = ((sideX - g.wave.left) / g.wave.width) * WAV_SECONDS;
  const hit = await hitAt(sideX, g.wave.y);
  await tapAt(sideX, g.wave.y);
  const tapped = await loopNow();
  check(
    `${tap} beside B's flag, still in its ${Math.round(g.box.width)}px box, is the timeline's: a seek there (${sideT.toFixed(2)} s), which outside the loop turns it off; A and B stay`,
    hit === "loop-b" &&
      Math.abs(tapped.seek.value - sideT) <= 0.1 &&
      tapped.pressed === "false" &&
      tapped.label === "Loop" &&
      tapped.wave.loop === "off" &&
      tapped.a?.now === before.a?.now &&
      tapped.b?.now === before.b?.now,
    { hit, seek: tapped.seek.value, expect: Math.round(sideT * 100) / 100, pressed: tapped.pressed, loop: tapped.wave.loop, a: tapped.a?.now, b: tapped.b?.now },
  );
  await page.click("#loop-toggle"); // on again, for Clear
  await page.waitForTimeout(250);

  // Clear.
  await clearToasts();
  await page.click("#loop-clear");
  await page.waitForTimeout(300);
  l = await loopNow();
  check(
    "Clear (✕ beside Loop) removes the loop and its saved copy: “Loop cleared”, no Clear, zoom or grips",
    l.label === "Loop" && l.pressed === "false" && !l.clear && !l.zoom && !l.a && !l.b && l.wave.loop === "none" && (await stored(recLoopKey)) === null && (await toasts()).includes("Loop cleared"),
    { l, toasts: await toasts() },
  );

  // Loop while it plays: A where it plays, then B. Where that is, is read as each press arrives: on a busy
  // computer the two come further apart.
  await page.evaluate(() => {
    const at = (window.loopPresses = []);
    const press = (event) => {
      if (!event.target.closest("#loop-toggle")) return;
      at.push(Number(document.querySelector("#seek").value));
      if (at.length === 2) removeEventListener("click", press, true);
    };
    addEventListener("click", press, true);
  });
  await seekTo(1);
  await page.click("#play");
  await untilPlay("Pause");
  await page.waitForFunction(() => Number(document.querySelector("#seek").value) >= 1.25, null, { timeout: 5000 }).catch(() => {});
  await clearToasts();
  await page.click("#loop-toggle");
  await page.waitForTimeout(150);
  const armed = await loopNow();
  const words = phone ? /^A at (\d:\d\d\.\d) · Tap Loop for B$/ : /^Loop starts at (\d:\d\d\.\d) · Press Loop again to set its end$/;
  check(
    "Loop while a recording plays sets A where it plays and waits for B: “Set B” in amber, the A grip alone, the words in the status line and a toast",
    armed.label === "Set B" && armed.armed && armed.pressed === "false" && armed.wave.loop === "armed" && armed.a && !armed.b && armed.clear && words.test(armed.status) && (await toasts()).some((x) => /^Loop starts at \d:\d\d\.\d · Press Loop again to set its end$/.test(x)),
    { armed, toasts: await toasts() },
  );
  await shot("05-recording-armed");
  await page.waitForTimeout(1200);
  await page.click("#loop-toggle");
  await page.waitForTimeout(200);
  const set = await loopNow();
  const [sa, sb] = parseRange(set.bar) || [NaN, NaN];
  const [pa, pb] = await page.evaluate(() => window.loopPresses);
  check(
    "Loop again sets B where it plays: the loop plays on at once and says so (“Looping 0:01.3–0:02.5”)",
    set.pressed === "true" &&
      !set.armed &&
      Math.abs(sa - pa) <= 0.5 &&
      Math.abs(sb - pb) <= 0.5 &&
      sb - sa >= 0.9 &&
      Math.abs(Number(/^A–B (\d+\.\d)s$/.exec(set.label)?.[1]) - (sb - sa)) <= 0.11 &&
      set.play === "Pause" &&
      (await toasts()).includes(`Looping ${clockTime(sa)}–${clockTime(sb)}`),
    { bar: set.bar, label: set.label, presses: [pa, pb], toasts: await toasts() },
  );
  const after = await sample(1400 + 1000 * (sb - sa || 1));
  check("… and wraps back to A while it plays", wrapsIn(after, { a: sa, b: sb }).length >= 1 && after.every((x) => x.play === "Pause"), wrapsIn(after, { a: sa, b: sb }));
  await page.click("#play");
  await untilPlay("Play");

  // B before A is refused.
  await page.click("#loop-clear");
  await seekTo(3);
  await page.click("#play");
  await untilPlay("Pause");
  await page.waitForTimeout(200);
  await page.click("#loop-toggle");
  await page.click("#play");
  await untilPlay("Play");
  await seekTo(1);
  await clearToasts();
  await page.click("#loop-toggle");
  await page.waitForTimeout(250);
  const refused = await loopNow();
  check(
    "B before A is refused, saying why (“The loop’s end can’t come before its start (0:03.2).”); A keeps waiting",
    refused.label === "Set B" && (await toasts()).some((x) => /^The loop’s end can’t come before its start \(\d:\d\d\.\d\)\.$/.test(x)),
    { label: refused.label, toasts: await toasts() },
  );
  // A start waiting for its end belongs to the file that played: opening a file (here the same one
  // again) lets it go, so B cannot make a loop on that file from the other's times.
  const reopened = await openRecording();
  const fresh = await loopNow();
  check(
    "A start waiting for its end goes with its file: opened again, the recording has no A (“Loop”, not amber, no grips)",
    reopened && fresh.label === "Loop" && !fresh.armed && fresh.pressed === "false" && !fresh.a && !fresh.b && fresh.wave.loop === "none",
    { label: fresh.label, armed: fresh.armed, a: fresh.a, loop: fresh.wave.loop },
  );
  if (await page.isVisible("#loop-clear")) await page.click("#loop-clear");
  await page.waitForTimeout(200);
}

// 3. Recording: the loop wraps seamlessly; zoom to the loop and back ───────────────────────────────────
{
  await seekTo(2);
  await page.click("#loop-toggle"); // 0:02–0:07
  await gripKeys("b", ["Shift+ArrowLeft", "Shift+ArrowLeft", "Shift+ArrowLeft"]); // 0:02–0:04
  await blur();
  let l = await loopNow();
  check("A loop set exactly with Loop and the keys: 0:02.0–0:04.0", l.bar === "A–B 0:02.0–0:04.0" && l.label === "A–B 2.0s", { bar: l.bar, label: l.label });
  await seekTo(2);
  await page.click("#play");
  const started = await untilPlay("Pause");
  const run = await sample(5300);
  await page.click("#play");
  await untilPlay("Play");
  const found = wrapsIn(run, { a: 2, b: 4 });
  const outside = run.filter((x) => x.v < 2 - 0.05 || x.v > 4 + 0.05);
  const backwards = run.filter((x, i) => i > 0 && !found.some((w) => w.i === i) && x.v < run[i - 1].v - 0.001);
  check(
    "Recording loops seamlessly: back to A every 2.0 s (±0.15), from right at B to right at A, the play position never outside A–B or going back within a pass, playing throughout",
    started && found.length >= 2 && gaps(found).every((d) => Math.abs(d - 2000) <= 150) && found.every((w) => w.before >= 4 - 0.15 && w.after <= 2 + 0.15) && outside.length === 0 && backwards.length === 0 && run.every((x) => x.play === "Pause"),
    { wraps: found, gaps: gaps(found), outside: outside.slice(0, 3), backwards: backwards.slice(0, 3), samples: run.length },
  );
  check("While it loops the status line says “Looping 0:02.0–0:04.0”", run.some((x) => x.status === "Looping 0:02.0–0:04.0"), [...new Set(run.map((x) => x.status))]);

  // Zoom to the loop: the loop with 15% to spare on each side, at least 4 s.
  await clearToasts();
  await page.click("#wave-zoom");
  await page.waitForTimeout(300);
  l = await loopNow();
  const win = zoomWindow({ a: 2, b: 4 }, WAV_SECONDS);
  check(
    `Zoom (beside the timeline) shows the loop with room on each side, at least 4 s: ${clockTime(win.start)}–${clockTime(win.end)}, pressed, “Timeline zoomed to the loop”`,
    l.zoomed === "true" && l.wave.zoom === "loop" && l.seek.min === win.start && l.seek.max === win.end && (await toasts()).includes("Timeline zoomed to the loop"),
    { zoomed: l.zoomed, seek: l.seek, win, toasts: await toasts() },
  );
  const at = (t) => ((t - win.start) / (win.end - win.start)) * l.wave.width;
  check("Zoomed, the grips stand at their times in the window", Math.abs(l.a.x - at(2)) <= 1 && Math.abs(l.b.x - at(4)) <= 1, { a: l.a.x, b: l.b.x, expect: [at(2), at(4)] });
  await shot("06-recording-zoomed");
  await dragGrip("b", 4.4);
  l = await loopNow();
  const [, fine] = parseRange(l.bar) || [];
  check("Zoomed, a drag moves the grip finely: B 0:04.0 → 0:04.4", Math.abs(fine - 4.4) <= (phone ? 0.11 : 0.08) && l.seek.min === win.start && l.seek.max === win.end, { bar: l.bar, seek: l.seek });
  await dragGrip("b", win.end + 0.15 * (win.end - win.start));
  l = await loopNow();
  check("… and stops at the window's edge, the window staying put", l.bar === `A–B 0:02.0–${clockTime(win.end)}` && l.seek.min === win.start && l.seek.max === win.end, { bar: l.bar, seek: l.seek });
  await clearToasts();
  await page.click("#wave-zoom");
  await page.waitForTimeout(300);
  l = await loopNow();
  check(
    "Zoom again shows the whole timeline, “Whole timeline”",
    l.zoomed === "false" && l.wave.zoom === "song" && l.seek.min === 0 && Math.abs(l.seek.max - WAV_SECONDS) < 0.01 && (await toasts()).includes("Whole timeline"),
    { zoomed: l.zoomed, seek: l.seek, toasts: await toasts() },
  );
}

// 4. Recording: the speed trainer climbs 70 → 100, a step at each wrap; what turns it off ───────────
{
  await page.click("#loop-clear");
  await seekTo(2);
  await page.click("#loop-toggle");
  await gripKeys("b", ["Shift+ArrowLeft", "Shift+ArrowLeft", "Shift+ArrowLeft", "Shift+ArrowLeft"]); // 0:02–0:03
  await blur();
  let l = await loopNow();
  check("A one-second loop: 0:02.0–0:03.0", l.bar === "A–B 0:02.0–0:03.0", l.bar);
  await openTrainer();
  await clearToasts();
  await page.click("#trainer-switch");
  await page.waitForTimeout(300);
  let t = await trainerNow();
  l = await loopNow();
  check(
    "Recording: the trainer starts at 70% (the speed box in percent), with its plan in a toast",
    t.on === "true" && l.tempo === "70" && l.unit === "%" && (await toasts()).includes("Speed trainer on · 70% to 100%, +5% every loop"),
    { on: t.on, tempo: l.tempo, unit: l.unit, toasts: await toasts() },
  );
  await page.click(".trainer-close");
  await page.waitForTimeout(300);
  t = await trainerNow();
  check("Its close button closes the panel and gives focus back", !t.open && t.focus === (phone ? "speed-presets-btn" : "trainer-btn"), { open: t.open, focus: t.focus });
  await seekTo(2);
  await page.click("#play");
  await untilPlay("Pause");
  // Until the status line says the trainer is done (on phones in its short words, "Trainer done · 100%").
  const climb = await sample(15000, phone ? "Trainer done" : "Speed trainer done");
  await page.click("#play");
  await untilPlay("Play");
  const steps = climb.filter((x, i) => i === 0 || x.tempo !== climb[i - 1].tempo);
  const seen = steps.map((x) => x.tempo);
  const found = wrapsIn(climb, { a: 2, b: 3 });
  const offWrap = steps.slice(1).filter((x) => !found.some((w) => Math.abs(w.t - x.t) <= 300));
  check(
    "The trainer climbs 70 → 100 in 5% steps, each step where the loop wraps",
    JSON.stringify(seen) === "[70,75,80,85,90,95,100]" && offWrap.length === 0,
    { seen, steps: steps.map((x) => [x.t, x.tempo]), wraps: found.map((w) => w.t), offWrap },
  );
  // Each pass lasts the loop's second at its own speed: from wrap to wrap 75% (1.33 s), 80%, … 95%.
  const passes = gaps(found);
  check(
    "Each pass plays the whole loop at its speed: from wrap to wrap 1.33 s at 75% … 1.05 s at 95% (±0.12 s)",
    passes.length >= 4 && passes.every((d, k) => Math.abs(d - 1000 / (0.75 + 0.05 * k)) <= 120),
    passes,
  );
  const last = climb.at(-1);
  check(
    phone
      ? "Then the status line says “Trainer done · 100%”, the recording playing at 100%"
      : "Then the status line says “Speed trainer done · looping at 100%”, the recording playing at 100%",
    last.status === (phone ? "Trainer done · 100%" : "Speed trainer done · looping at 100%") && last.tempo === 100 && Number(last.rate) === 1 && climb.every((x) => x.play === "Pause"),
    { status: last.status, tempo: last.tempo, rate: last.rate },
  );
  await shot("07-trainer-done");
  await clearToasts();
  await preset(100);
  t = await trainerNow();
  check("A speed set by hand turns it off (“Speed trainer off”)", t.on === "false" && (await toasts()).includes("Speed trainer off"), { on: t.on, toasts: await toasts() });
  // Clearing the loop turns it off.
  await openTrainer();
  await page.click("#trainer-switch");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(250);
  await page.click("#loop-clear");
  await page.waitForTimeout(300);
  t = await trainerNow();
  check("Clearing the loop turns it off", t.on === "false" && !t.dot, { on: t.on, dot: t.dot });
  // So does another source.
  await preset(100);
  await seekTo(2);
  await page.click("#loop-toggle");
  await openTrainer();
  await page.click("#trainer-switch");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(250);
  const before = (await trainerNow()).on;
  await page.click("#source-synth");
  await page.waitForTimeout(400);
  t = await trainerNow();
  check("Switching to another source turns it off", before === "true" && t.on === "false", { before, after: t.on });
  // With no loop the trainer says what it needs.
  await page.click("#source-recording");
  await page.waitForTimeout(400);
  await preset(100);
  await page.click("#loop-clear");
  await openTrainer();
  await clearToasts();
  await page.click("#trainer-switch");
  await page.waitForTimeout(250);
  t = await trainerNow();
  check(
    "Without a loop the trainer stays off and says why: “The speed trainer needs a loop: press Loop first.”",
    t.on === "false" && (await toasts()).includes("The speed trainer needs a loop: press Loop first.") && t.note === "70% to 100%, +5% every loop. It needs a loop: press Loop first.",
    { on: t.on, note: t.note, toasts: await toasts() },
  );
  await page.keyboard.press("Escape");
  await page.waitForTimeout(250);
  // The loop the next step expects back after a reload: 0:02–0:03, on.
  await seekTo(2);
  await page.click("#loop-toggle");
  await gripKeys("b", ["Shift+ArrowLeft", "Shift+ArrowLeft", "Shift+ArrowLeft", "Shift+ArrowLeft"]);
  await blur();
  const kept = parsed(await stored(recLoopKey));
  check("The recording's loop is kept as set: 0:02–0:03, on", kept?.a === 2 && kept.b === 3 && kept.on === true, kept);
}

// 5. A reload: the score's loops and the trainer's settings come back ─────────────────────────────
{
  await page.reload();
  await page.waitForSelector(".engraving-measure", { timeout: 40000 });
  await page.waitForTimeout(900);
  await touch();
  await installHelpers();
  const s = await loopNow();
  check("After a reload the demo's Sounds loop is back: “Loop 1–2”, on", s.label === "Loop 1–2" && s.pressed === "true", { label: s.label, pressed: s.pressed });
  await openTrainer();
  const t = await trainerNow();
  check("… and the trainer's settings (every loop), the trainer itself off", t.on === "false" && t.start === "70" && t.step === "5" && t.every === "1" && t.target === "100", t);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(250);
  await chooseDemo();
  // The score's Recording is kept on this device with it: Recording brings the file back from
  // the recording store, under the same key (its size, length and fingerprint), with its loop.
  await page.click("#source-recording");
  const fromStore = await page
    .waitForFunction(() => {
      const d = document.querySelector("#recording-dock");
      return d.dataset.state === "ready" && d.dataset.kept === "true" && document.querySelector("#rec-title").textContent === "timeline-take.wav";
    }, null, { timeout: 30000 })
    .then(() => true, () => false);
  await page.waitForFunction(() => document.querySelector("#loop-btn-label").textContent !== "Loop", null, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(300);
  const stored0 = await loopNow();
  check(
    "After a reload Recording brings the score's file back from this device with its loop: 0:02.0–0:03.0, on, its grips in place",
    fromStore && stored0.bar === "A–B 0:02.0–0:03.0" && stored0.pressed === "true" && stored0.a?.now === 2 && stored0.b?.now === 3,
    { fromStore, bar: stored0.bar, pressed: stored0.pressed, a: stored0.a?.now, b: stored0.b?.now },
  );
  const ready = await openRecording();
  const l = await loopNow();
  check(
    "Opening the same recording again brings its loop back: 0:02.0–0:03.0, on, its grips in place",
    ready && l.bar === "A–B 0:02.0–0:03.0" && l.pressed === "true" && l.a?.now === 2 && l.b?.now === 3,
    { bar: l.bar, pressed: l.pressed, a: l.a?.now, b: l.b?.now },
  );
  await shot("08-after-reload");
  // A loop turned off is kept off, and comes back off with its file.
  await page.click("#loop-toggle");
  await page.waitForTimeout(250);
  const keptOff = parsed(await stored(recLoopKey));
  const again = await openRecording();
  const off = await loopNow();
  check(
    "A loop turned off is kept so, and comes back off with its file: “Loop”, not pressed, its grips (dimmed) at 0:02 and 0:03, Clear beside it",
    again && keptOff?.on === false && keptOff.a === 2 && keptOff.b === 3 && off.label === "Loop" && off.pressed === "false" && off.wave.loop === "off" && off.a?.now === 2 && off.b?.now === 3 && off.clear,
    { keptOff, label: off.label, pressed: off.pressed, loop: off.wave.loop, a: off.a?.now, b: off.b?.now, clear: off.clear },
  );
}

// 6. YouTube: Loop, the grips' keys, the timer's wraps, zoom, kept across a reload ──────────────────
// Needs the network: without a video the steps are skipped with a note.
let youTube = false;
const youTubeReady = () =>
  page
    .waitForFunction(
      () => {
        const d = document.querySelector("#duration").textContent.trim();
        return /^\d+:\d\d$/.test(d) && d !== "0:00" && document.querySelector("#seek").disabled === false;
      },
      null,
      { timeout: 45000 },
    )
    .then(() => true, () => false);
{
  // 52 measures under the name of a piece with many recordings: a demo song is not looked for on YouTube.
  writeFileSync(join(out, "known-piece.musicxml"), letterNamed("Für Elise", "Ludwig van Beethoven"));
  await page.setInputFiles("#file", join(out, "known-piece.musicxml"));
  await page.waitForFunction(() => document.querySelector("#song")?.textContent.includes("Für Elise"), null, { timeout: 30000 });
  await page.waitForSelector(".engraving-measure", { timeout: 30000 });
  await page.waitForTimeout(700);
  await preset(100);
  await page.click("#source-youtube");
  youTube = await youTubeReady();
  if (!youTube) note("YouTube: no video within 45 s (offline, or YouTube refused): the YouTube steps were skipped");
  else {
    await page.waitForTimeout(800);
    let l = await loopNow();
    check("YouTube: Loop works here too (enabled, off), the timeline a ruler in seconds", l.shown && !l.disabled && l.pressed === "false" && l.label === "Loop" && l.wave.mode === "ruler", { label: l.label, wave: l.wave });
    await page.click("#loop-toggle");
    await page.waitForTimeout(300);
    l = await loopNow();
    const first = parseRange(l.bar);
    await gripKeys("b", ["Shift+ArrowLeft", "Shift+ArrowLeft"]);
    await blur();
    l = await loopNow();
    const [a, b] = parseRange(l.bar) || [NaN, NaN];
    check("Loop on the cued video loops 5 s from the play head, and Shift+← twice on B makes it 3 s", first && Math.abs(first[1] - first[0] - 5) < 0.01 && Math.abs(b - a - 3) < 0.01 && l.pressed === "true", { first, bar: l.bar });
    const keys = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("openstand-loop:") && k.includes(":yt:")));
    const kept = parsed(await stored(keys[0]));
    check("The loop is kept for this score and video (openstand-loop:<score>:yt:<video id>)", keys.length === 1 && /:yt:[A-Za-z0-9_-]{11}$/.test(keys[0]) && kept?.a === a && kept.b === b && kept.on === true, { keys, kept });
    // The loop is that video's: the video the search found is kept for the score (openstand-yt:<score>),
    // so after a reload the same one comes back with it, whatever a new search ranks first.
    const loopVideo = /:yt:([A-Za-z0-9_-]{11})$/.exec(keys[0] || "")?.[1];
    const picks = (await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("openstand-yt:")).map((k) => [k, localStorage.getItem(k)]))).map(([key, raw]) => ({ key, pick: parsed(raw) }));
    check(
      "… and the video it loops is kept for the score as if chosen (openstand-yt:<score>), so a new search cannot swap it for another",
      Boolean(loopVideo) && picks.some((p) => p.pick?.videoId === loopVideo && p.pick.manual === true),
      { loopVideo, picks },
    );
    await shot("09-youtube-loop");
    await page.click("#play");
    const started = await untilPlay("Pause", 20000);
    await page.waitForFunction((a0) => Number(document.querySelector("#seek").value) > a0 + 0.3, a, { timeout: 20000 }).catch(() => {});
    const run = await sample(11000);
    await page.click("#play");
    await untilPlay("Play");
    const found = wrapsIn(run, { a, b });
    const outside = run.filter((x) => x.v < a - 0.3 || x.v > b + 0.75);
    check(
      "YouTube wraps by timer, within a tolerance: back to A every 3 s (±1), never more than 0.75 s past B",
      started && found.length >= 2 && gaps(found).every((d) => Math.abs(d - 3000) <= 1000) && outside.length === 0,
      { wraps: found, gaps: gaps(found), outside: outside.slice(0, 3), samples: run.length },
    );
    const length = (await loopNow()).seek.max;
    await page.click("#wave-zoom");
    await page.waitForTimeout(300);
    l = await loopNow();
    const win = zoomWindow({ a, b }, length);
    check(
      `Zoom works on YouTube too: ${clockTime(win.start)}–${clockTime(win.end)} of ${clockTime(length)}`,
      l.zoomed === "true" && Math.abs(l.seek.min - win.start) <= 0.06 && Math.abs(l.seek.max - win.end) <= 0.06,
      { seek: l.seek, win, length },
    );
    await shot("10-youtube-zoomed");
    await page.click("#wave-zoom");
    await page.waitForTimeout(300);
    // The trainer on YouTube, which plays 5% steps: a step of 3% runs as 5% there, and says so.
    await openTrainer();
    await commitField("trainer-step", 3);
    const gridNote = (await trainerNow()).note;
    await clearToasts();
    await page.click("#trainer-switch");
    await page.waitForTimeout(300);
    const t = await trainerNow();
    check(
      "On YouTube, which plays 5% steps, a trainer step of 3% runs as 5% and says so: “… YouTube plays 5% steps: here 70% to 100%, +5% every loop.”, “Speed trainer on · 70% to 100%, +5% every loop”",
      gridNote === "70% to 100%, +3% every loop. YouTube plays 5% steps: here 70% to 100%, +5% every loop." &&
        t.on === "true" &&
        (await toasts()).includes("Speed trainer on · 70% to 100%, +5% every loop") &&
        t.note === "Speed trainer · 70% · loop 1 of 1 · next 75%",
      { gridNote, on: t.on, note: t.note, toasts: await toasts() },
    );
    await page.keyboard.press("Escape");
    await page.waitForTimeout(250);
    await preset(100); // turns the trainer off
    await openTrainer();
    await commitField("trainer-step", 5);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(250);
  }
}
if (youTube) {
  await page.reload();
  await page.waitForSelector(".engraving-measure", { timeout: 40000 });
  await page.waitForTimeout(900);
  await touch();
  await installHelpers();
  await openLibrary("Für Elise", "Für Elise");
  await page.click("#source-youtube");
  const restored = await page
    .waitForFunction(() => document.querySelector("#loop-btn-label").textContent === "A–B 3.0s", null, { timeout: 45000 })
    .then(() => true, () => false);
  const l = await loopNow();
  check("After a reload the score's YouTube loop comes back with its video: “A–B 3.0s”, on", restored && l.pressed === "true" && parseRange(l.bar) !== null, { label: l.label, bar: l.bar });
  // The score opened again while Sounds plays: back on YouTube its video is still cued (not cued
  // again), and the score's loop on it comes back all the same.
  await page.click("#source-synth");
  await page.waitForTimeout(400);
  await page.evaluate(() => document.querySelectorAll(".engraving-measure").forEach((e) => (e.dataset.e2eOld = "1")));
  await openLibrary("Für Elise", "Für Elise");
  const reopened = await page
    .waitForFunction(() => Boolean(document.querySelector(".engraving-measure:not([data-e2e-old])")), null, { timeout: 30000 })
    .then(() => true, () => false);
  await page.waitForTimeout(500);
  await page.click("#source-youtube");
  const back = await page
    .waitForFunction(() => document.querySelector("#loop-btn-label").textContent === "A–B 3.0s", null, { timeout: 20000 })
    .then(() => true, () => false);
  const l2 = await loopNow();
  check("The score opened again on Sounds: back on YouTube its loop is there again: “A–B 3.0s”, on", reopened && back && l2.pressed === "true", { reopened, label: l2.label, bar: l2.bar });

  // With Sync score: synced to the video (quick sync: its first downbeat at 0:02 and a
  // typed 100 BPM), the YouTube ruler gets a tick at every measure with their numbers, Loop snaps to
  // the bar lines and names the measures, and the ticks follow the zoom. A shorter score on the same
  // video does not cut the sync. The sync is cleared after; the loop stays (in seconds) for the deck's
  // checks below.
  await page.click("#loop-clear");
  await page.waitForTimeout(300);
  const wave = () =>
    page.evaluate(() => {
      const w = document.getElementById("waveform").parentElement;
      return { mode: w.dataset.mode, aligned: w.dataset.aligned, ticks: Number(w.dataset.barTicks), numbers: w.dataset.barNumbers, zoom: w.dataset.zoom };
    });
  await page.click("#yt-sync");
  const syncing = await page.waitForFunction(() => document.body.classList.contains("syncing"), null, { timeout: 5000 }).then(() => true, () => false);
  await seekTo(2);
  await page.waitForTimeout(600);
  await page.click("#sync-tap");
  await page.waitForTimeout(300);
  await page.fill("#sync-bpm", "100");
  await page.press("#sync-bpm", "Enter");
  await page.waitForTimeout(400);
  await page.click("#sync-done");
  await page.waitForTimeout(500);
  const synced = await wave();
  const follows = await page.evaluate(() => document.body.classList.contains("score-follows"));
  const marks = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => /^openstand-sync2?:/.test(k) && k.includes(":yt:"));
    return key ? JSON.parse(localStorage.getItem(key)).marks : [];
  });
  check(
    "YouTube synced (quick sync, 100 BPM): the ruler gets a tick at each measure and the measures' numbers",
    syncing && follows && synced.mode === "ruler" && synced.aligned === "true" && synced.ticks >= 10 && /^\S+ \S+/.test(synced.numbers || "") && marks.length >= 10,
    { syncing, follows, synced, marks: marks.length },
  );
  const line = (bar) => marks.find(([, b]) => b === bar)?.[0];
  const labelOf = (i) => page.evaluate((i) => document.querySelector(`.engraving-measure[data-index='${i}']`)?.getAttribute("aria-label")?.replace(/^Measure /, ""), i);
  const [m3, m4] = [await labelOf(2), await labelOf(3)];
  await seekTo(line(2) + 0.2);
  await page.waitForTimeout(500);
  await page.click("#loop-toggle");
  await page.waitForTimeout(400);
  const snapped = await loopNow();
  const kept = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith("openstand-loop:") && k.includes(":yt:"));
    return key ? JSON.parse(localStorage.getItem(key)) : null;
  });
  const near = (x, y) => typeof x === "number" && typeof y === "number" && Math.abs(x - y) <= 0.002;
  check(
    `Synced, Loop (paused) on YouTube snaps to the bar lines: measures ${m3}–${m4}, “Loop ${m3}–${m4}”, and the status line names them`,
    snapped.label === `Loop ${m3}–${m4}` &&
      snapped.pressed === "true" &&
      near(kept?.a, line(2)) &&
      near(kept?.b, line(4)) &&
      snapped.status === (phone ? `Loop measures ${m3}–${m4}` : `Loop measures ${m3}–${m4} · Drag A and B on the timeline to adjust`),
    { label: snapped.label, kept, lines: [line(2), line(4)], status: snapped.status },
  );
  // With the loop the zoom button takes room beside the timeline: on a phone the ruler is narrower and
  // shows every 4th measure's tick instead of every 2nd. Its ticks now are those the zoom comes back to.
  const looped = await wave();
  await page.click("#wave-zoom");
  await page.waitForTimeout(400);
  const zoomed = await wave();
  await shot("11-youtube-synced-zoomed");
  await page.click("#wave-zoom");
  await page.waitForTimeout(400);
  const whole = await wave();
  check(
    "… and the ticks follow the zoom: the bar lines in the loop's window, numbered, then all of them again",
    zoomed.zoom === "loop" &&
      zoomed.ticks >= 3 &&
      zoomed.ticks < looped.ticks &&
      new RegExp(`(^| )${m3} `).test(zoomed.numbers || "") &&
      whole.zoom === "song" &&
      whole.ticks === looped.ticks &&
      whole.numbers === looped.numbers,
    { zoomed, whole: [whole.ticks, whole.numbers], before: [looped.ticks, looped.numbers] },
  );
  // Another score on the same video: the 16-bar demo gets this video as its YouTube pick. With the
  // demo open on YouTube, this score opened from the Library while the video stays loaded keeps its
  // whole sync (the key menu reads the sync before the new score is in place: it is read again).
  {
    const before = await page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => /^openstand-sync2?:/.test(k) && k.includes(":yt:"));
      const scoreKey = key.slice(key.indexOf(":") + 1, key.lastIndexOf(":yt:"));
      localStorage.setItem("openstand-yt:demo", localStorage.getItem(`openstand-yt:${scoreKey}`));
      return { key, marks: JSON.parse(localStorage.getItem(key)).marks.length, label: document.querySelector("#yt-sync").getAttribute("aria-label") };
    });
    await page.reload();
    await page.waitForSelector(".engraving-measure", { timeout: 40000 });
    await page.waitForTimeout(900);
    await touch();
    await installHelpers();
    await page.click("#source-youtube");
    const onDemo = await youTubeReady();
    const demo = await page.evaluate(() => ({ song: document.querySelector("#song").textContent, bars: document.querySelector("#measure-count").textContent }));
    await openLibrary("Für Elise", "Für Elise");
    const ready = await youTubeReady();
    await page.waitForFunction(() => /^Synced/.test(document.querySelector("#yt-sync")?.getAttribute("aria-label") || ""), null, { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(600);
    const after = await page.evaluate(
      (key) => ({ marks: JSON.parse(localStorage.getItem(key) || "{}").marks?.length ?? 0, label: document.querySelector("#yt-sync").getAttribute("aria-label") }),
      before.key,
    );
    const ruler = await wave();
    check(
      `Another score on the same video: with the 16-bar demo open on it, the first score opened from the Library keeps its whole sync (“${(before.label || "").replace(/\..*$/, "")}”, its ${before.marks} marks, the ticks)`,
      onDemo && ready && demo.bars === "16 bars" && /^Synced \(\d+ measures\)/.test(before.label || "") && after.label === before.label && after.marks === before.marks && ruler.aligned === "true",
      { before, after, demo, ruler },
    );
    await page.evaluate(() => localStorage.removeItem("openstand-yt:demo"));
  }
  await page.click("#yt-sync");
  await page.waitForSelector("#sync-menu:popover-open", { timeout: 4000 }).catch(() => {});
  await page.click("#sync-clear");
  await page.waitForSelector("#dialog[open]", { timeout: 5000 }).catch(() => {});
  await page.click("#dialog .dialog-btn-row .primary-pill");
  await page.waitForTimeout(500);
  const cleared = await wave();
  const unsynced = await loopNow();
  check(
    "Clear sync: no ticks on the ruler, and the loop stays, named in seconds again (“A–B …s”)",
    cleared.aligned === "false" && cleared.ticks === 0 && /^A–B \d+\.\ds$/.test(unsynced.label) && unsynced.pressed === "true",
    { cleared, label: unsynced.label },
  );
}

// 7. The deck's limits on every source, with a loop and without ─────────────────────────────────────
{
  const sizeShots = phone ? ["667x375", "592x336", "390x844"] : ["961x700", "1440x900"];
  if (youTube) {
    await deckLimits("YouTube with a loop", sizeShots);
    if (await page.isVisible("#loop-clear")) await page.click("#loop-clear");
    await page.waitForTimeout(300);
    await deckLimits("YouTube");
  } else {
    if (!(await page.evaluate(() => document.querySelector("#source-youtube").getAttribute("aria-pressed") === "true"))) await page.click("#source-youtube");
    await page.waitForTimeout(500);
    await deckLimits("YouTube, no video");
  }
  await page.click("#source-synth");
  await page.waitForTimeout(400);
  await deckLimits("Sounds");
  await page.click("#loop-toggle");
  await page.waitForTimeout(300);
  await deckLimits("Sounds with a loop", sizeShots);
  await page.click("#loop-toggle");
  await page.waitForTimeout(300);
  const ready = await openRecording();
  check("The recording opens with this score too", ready);
  await deckLimits("Recording");
  await page.click("#loop-toggle");
  await page.waitForTimeout(300);
  await deckLimits("Recording with a loop", sizeShots);
  // The trainer's panel at this size: on screen, Esc closes it.
  await openTrainer();
  const t = await trainerNow();
  const targets = await page.evaluate(() =>
    [...document.querySelectorAll("#trainer-pop button, #trainer-pop input")].map((e) => {
      const b = e.getBoundingClientRect();
      return { id: e.id || e.className, w: Math.round(b.width), h: Math.round(b.height) };
    }),
  );
  check("The trainer's panel fits the screen and its controls are at least 24px", t.open && t.box.left >= -0.5 && t.box.top >= -0.5 && t.box.right <= t.vw + 0.5 && t.box.bottom <= t.vh + 0.5 && targets.every((x) => x.w >= 24 && x.h >= 24), { box: t.box, targets });
  await shot("11-trainer-panel-recording");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(250);
  check("Esc closes it", !(await trainerNow()).open);
}

check("No page errors", report.errors.length === 0, report.errors.slice(0, 5));
save();
const failed = report.checks.filter((c) => !c.pass);
console.log(`\n${report.checks.length - failed.length}/${report.checks.length} checks passed; ${report.errors.length} page errors`);
await app.close();
clearTimeout(hardStop);
process.exit(failed.length ? 1 : 0);
