// End-to-end check of the three sources in the built app: Sounds, YouTube and Recording, the
// Recording source with a real audio file, one speed for every source, and the key on
// the recording's audio. Electron driven by Playwright (playwright-core), as tests/e2e/app.e2e.mjs.
// Usage, from the project folder, after `npm run build`:
//   node tests/e2e/sources.e2e.mjs desktop [outDir]    1440×900 window, mouse
//   node tests/e2e/sources.e2e.mjs mobile [outDir]     390×844 viewport, touch emulated
// Everything goes to outDir (default: <temp>/openstand-sources-<mode>): screenshots, report.json,
// the test recording (a WAV written at run time) and a fresh Electron profile. The window never shows:
// a small launcher app (written to outDir) makes it fully transparent and click-through before it is
// first shown, with no taskbar button, no focus and its sound muted; a hard timeout stops the Electron
// this run started.
// APP_DIR may point at another app folder holding dist/ and desktop/. Only the YouTube step reaches
// the network, and its checks do not need it (the Key tag shows before a video loads). Exits 1 when
// any check fails.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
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
const out = resolve(process.argv[3] || join(tmpdir(), "openstand-sources-" + mode));
mkdirSync(out, { recursive: true });
const report = { mode, checks: [], errors: [], notes: [] };
const check = (name, pass, detail = "") => {
  report.checks.push({ name, pass: Boolean(pass), detail });
  console.log((pass ? "PASS " : "FAIL ") + name + (detail ? "  — " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : ""));
};
const save = () => writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));

// ── The test recording: 8 s of a 220 Hz tone, loud for 4 s, then quiet (the timeline's peaks show it).
const WAV_SECONDS = 8;
function writeWav(path, seconds = WAV_SECONDS, rate = 44100) {
  const frames = Math.round(seconds * rate);
  const data = Buffer.alloc(frames * 2);
  for (let i = 0; i < frames; i++) {
    const t = i / rate;
    const level = t < seconds / 2 ? 0.6 : 0.15;
    data.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 220 * t) * level * 32767), i * 2);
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
const wav = join(out, "foundation-take.wav");
writeWav(wav);
// Files Open cannot use: an empty "audio" file and a text file.
const emptyWav = join(out, "empty.wav");
writeFileSync(emptyWav, Buffer.alloc(0));
const notes = join(out, "notes.txt");
writeFileSync(notes, "Practice notes: bars 5 to 8 slowly.\n");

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
}, 8 * 60 * 1000);
hardStop.unref();

const page = await app.firstWindow();
page.on("console", (m) => {
  if (m.type() === "error" && !/Permissions policy violation/.test(m.text())) report.errors.push("[console] " + m.text());
});
page.on("pageerror", (e) => report.errors.push("[pageerror] " + e.message));
// Every file chooser is intercepted (none may open on screen); a test sets files on the ones it wants.
const choosers = [];
page.on("filechooser", (chooser) => choosers.push(chooser));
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
if (phone) {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(520, 900));
  await page.setViewportSize({ width: 390, height: 844 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
} else {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 900));
  await page.waitForTimeout(300);
  // The page gets exactly 1440×900 even where the window's frame comes out another size.
  const size = await page.evaluate(() => [innerWidth, innerHeight]);
  if (size[0] !== 1440 || size[1] !== 900) {
    report.notes.push({ viewportEmulated: size });
    await page.setViewportSize({ width: 1440, height: 900 });
  }
}
await page.waitForSelector(".engraving-measure", { timeout: 40000 });
await page.waitForTimeout(800);
await page.evaluate(() => {
  window.__toasts = [];
  const toast = document.querySelector("#toast");
  new MutationObserver(() => {
    const s = toast.textContent.trim();
    if (s && window.__toasts.at(-1) !== s) window.__toasts.push(s);
  }).observe(toast, { childList: true, characterData: true, subtree: true });
  // A short WAV made in the page (a quiet 220 Hz tone), for steps that must open a file and act in the
  // same moment (#file's change event and a click, before the file is ready).
  window.__wav = (name, seconds) => {
    const rate = 22050;
    const frames = Math.round(seconds * rate);
    const view = new DataView(new ArrayBuffer(44 + frames * 2));
    const ascii = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
    ascii(0, "RIFF");
    view.setUint32(4, 36 + frames * 2, true);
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
    for (let i = 0; i < frames; i++) view.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * 220 * i) / rate) * 0.3 * 32767), true);
    return new File([view.buffer], name, { type: "audio/wav" });
  };
  // Chooses a file through Open (#file) as a person would, then runs `then` in the same moment.
  window.__openThen = (name, seconds, then) => {
    const input = document.querySelector("#file");
    const files = new DataTransfer();
    files.items.add(window.__wav(name, seconds));
    input.files = files.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    then();
  };
});
report.notes.push({ visibility: await page.evaluate(() => document.visibilityState) });

const txt = (sel) => page.evaluate((s) => document.querySelector(s)?.textContent?.trim() ?? null, sel);
const attr = (sel, name) => page.getAttribute(sel, name);
const shot = (name) => page.screenshot({ path: join(out, name + ".png") });
const toasts = () => page.evaluate(() => window.__toasts.slice());
const clearToasts = () => page.evaluate(() => (window.__toasts.length = 0));
const clock = (s) => {
  const m = /^(\d+):(\d\d(?:\.\d+)?)$/.exec(String(s || "").trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};
// Some controls sit in a popover on smaller screens: the speed presets behind the gauge button.
async function reach(sel, opener) {
  if (!(await page.isVisible(sel))) {
    await page.click(opener);
    await page.waitForSelector(sel, { state: "visible", timeout: 5000 });
  }
  await page.click(sel);
}
const preset = (n) => reach(`[data-speed='${n}']`, "#speed-presets-btn");
async function closePopovers() {
  await page.evaluate(() => {
    try {
      document.querySelectorAll(":popover-open").forEach((p) => p.hidePopover());
    } catch {}
  });
}
async function typeSpeed(value) {
  await page.fill("#tempo-input", String(value));
  await page.press("#tempo-input", "Enter");
  await page.waitForTimeout(250);
}
const speedBox = () =>
  page.evaluate(() => ({
    value: document.querySelector("#tempo-input").value,
    unit: document.querySelector("#tempo-unit").textContent,
    label: document.querySelector("#tempo-input").getAttribute("aria-label"),
    pressed: [...document.querySelectorAll("[data-speed]")].filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.dataset.speed),
    note: document.querySelector("#speed-note").textContent,
    describedBy: document.querySelector("#tempo-input").getAttribute("aria-describedby"),
  }));
const dock = () =>
  page.evaluate(() => {
    const d = document.querySelector("#recording-dock");
    return {
      shown: !d.hidden && d.getClientRects().length > 0,
      state: d.dataset.state,
      engine: d.dataset.engine,
      rate: d.dataset.rate,
      semitones: d.dataset.semitones,
      cents: d.dataset.cents,
      title: document.querySelector("#rec-title")?.textContent,
      status: document.querySelector("#rec-status")?.textContent,
      pick: document.querySelector("#rec-pick")?.getAttribute("aria-label"),
    };
  });
const keyTagNow = () =>
  page.evaluate(() => {
    const t = document.querySelector("#key-tag");
    const select = document.querySelector("#transpose-key");
    const described = select.getAttribute("aria-describedby");
    return {
      shown: !t.hidden && t.getClientRects().length > 0,
      text: t.querySelector(".key-tag-text").textContent,
      why: t.querySelector(".key-tag-why").textContent.trim(),
      follows: t.dataset.follows || null,
      describedBy: described,
      description: described ? document.getElementById(described)?.textContent.trim() : null,
      title: select.title,
    };
  });
const transport = () =>
  page.evaluate(() => ({
    play: document.querySelector("#play").getAttribute("aria-label"),
    bar: document.querySelector("#bar-label").textContent,
    elapsed: document.querySelector("#elapsed").textContent,
    duration: document.querySelector("#duration").textContent,
    status: document.querySelector("#status").textContent,
    seekMax: Number(document.querySelector("#seek").max),
    seekDisabled: document.querySelector("#seek").disabled,
  }));
const untilPlay = (label, timeout = 8000) =>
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

// ── Layout limits: one screen, no sideways overflow, the deck's rows, targets, every control on screen.
async function layoutLimits(label, { recording = false } = {}) {
  const m = await page.evaluate(() => {
    const visible = (e) => Boolean(e) && !e.hidden && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
    const spans = [...document.querySelectorAll(".deck-controls button, .deck-controls select, .deck-controls input:not([type=range])")]
      .filter(visible)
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
    const small = [...document.querySelectorAll(".practice-deck button, .practice-deck select, .practice-deck input:not([type=range]), #recording-dock button")]
      .filter(visible)
      .map((e) => {
        const b = e.getBoundingClientRect();
        return { id: name(e), w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10 };
      })
      .filter((t) => t.w < 23.5 || t.h < 23.5);
    // The area where a tap lands on the control: its box joined with its ::before hit area (from the
    // CSS), checked with hit tests 1px inside its edges and corners, so no neighbour takes part of it.
    const hit = (e) => {
      const b = e.getBoundingClientRect();
      const box = { l: b.left, t: b.top, r: b.right, b: b.bottom };
      const before = getComputedStyle(e, "::before");
      if (before.content !== "none" && before.content !== "normal" && before.position === "absolute") {
        const own = getComputedStyle(e);
        const px = (v) => parseFloat(v) || 0;
        const pad = { l: b.left + px(own.borderLeftWidth), t: b.top + px(own.borderTopWidth), r: b.right - px(own.borderRightWidth), b: b.bottom - px(own.borderBottomWidth) };
        box.l = Math.min(box.l, pad.l + px(before.left));
        box.t = Math.min(box.t, pad.t + px(before.top));
        box.r = Math.max(box.r, pad.r - px(before.right));
        box.b = Math.max(box.b, pad.b - px(before.bottom));
      }
      const on = (x, y) => {
        const h = document.elementFromPoint(x, y);
        return Boolean(h && (h === e || e.contains(h)));
      };
      const misses = [];
      for (const x of [box.l + 1, (box.l + box.r) / 2, box.r - 1])
        for (const y of [box.t + 1, (box.t + box.b) / 2, box.b - 1]) if (!on(x, y)) misses.push([Math.round(x - box.l), Math.round(y - box.t)]);
      const round = (v) => Math.round(v * 10) / 10;
      return { w: round(box.r - box.l), h: round(box.b - box.t), clear: misses.length === 0, misses, boxW: round(b.width), boxH: round(b.height) };
    };
    const targets = {};
    for (const id of ["play", "source-synth", "source-youtube", "source-recording", "rec-pick"]) {
      const e = document.getElementById(id);
      targets[id] = visible(e) ? hit(e) : null;
    }
    const ids = ["play", "tempo-input", "transpose-key", "source-synth", "source-youtube", "source-recording"];
    const off = ids.filter((id) => {
      const e = document.getElementById(id);
      if (!visible(e)) return true;
      const b = e.getBoundingClientRect();
      return b.left < -0.5 || b.top < -0.5 || b.right > innerWidth + 0.5 || b.bottom > innerHeight + 0.5;
    });
    const recDock = document.querySelector("#recording-dock");
    const recBox = visible(recDock) ? recDock.getBoundingClientRect() : null;
    const controls = document.querySelector(".deck-controls");
    return {
      vw: innerWidth,
      vh: innerHeight,
      scrollW: document.documentElement.scrollWidth,
      scrollH: document.documentElement.scrollHeight,
      sideways: controls.scrollWidth - controls.clientWidth,
      rows: rows.length,
      deckH: Math.round(document.querySelector(".practice-deck").getBoundingClientRect().height),
      paper: Math.round(document.querySelector("#paper-scroll").getBoundingClientRect().height),
      small,
      targets,
      off,
      dock: recBox && { top: Math.round(recBox.top), bottom: Math.round(recBox.bottom), h: Math.round(recBox.height), right: Math.round(recBox.right) },
    };
  });
  check(`${label}: one screen, no sideways overflow`, m.scrollW <= m.vw + 1 && m.scrollH <= m.vh + 1 && m.sideways <= 1, { scrollW: m.scrollW, scrollH: m.scrollH, vw: m.vw, vh: m.vh, sideways: m.sideways });
  check(
    phone ? `${label}: the phone deck has at most 3 control rows` : `${label}: the desktop deck has one control row, at most 100px tall`,
    phone ? m.rows <= 3 : m.rows === 1 && m.deckH <= 100,
    { rows: m.rows, deckH: m.deckH },
  );
  check(`${label}: Play, tempo, key and all three sources are on screen`, m.off.length === 0, m.off.length ? m.off : "all on screen");
  check(`${label}: every control is at least 24px`, m.small.length === 0, m.small.length ? m.small : "none smaller");
  if (phone) {
    const primary = ["play", ...(recording ? ["rec-pick"] : [])].map((id) => [id, m.targets[id]]);
    check(`${label}: primary touch targets are at least 44px (${primary.map(([id]) => id).join(", ")})`, primary.every(([, t]) => t && t.w >= 44 && t.h >= 44 && t.clear), Object.fromEntries(primary));
  }
  check(`${label}: the score keeps the largest share of the screen`, m.paper >= m.vh * (phone ? 0.42 : 0.6), { paper: m.paper, vh: m.vh, dock: m.dock });
  report.notes.push({ [label]: { targets: m.targets, dock: m.dock, rows: m.rows, deckH: m.deckH, paper: m.paper } });
  return m;
}

// 1. Three sources on Sounds ─────────────────────────────────────────────────────────────────────────
{
  const sources = await page.evaluate(() =>
    [...document.querySelectorAll(".source-group .seg-btn")].map((b) => ({ id: b.id, name: b.textContent.trim(), pressed: b.getAttribute("aria-pressed"), title: b.title })),
  );
  check(
    "Three sources: Sounds, YouTube and Recording, Sounds pressed",
    sources.map((s) => s.name).join("|") === "Sounds|YouTube|Recording" && sources[0].pressed === "true" && sources[2].pressed === "false",
    sources.map((s) => `${s.name}=${s.pressed}`).join(", "),
  );
  check("The Recording button's tooltip: “Your own recording file (Ctrl+3)”, with its key", sources[2]?.title === "Your own recording file (Ctrl+3)", sources[2]?.title);
  const tag = await keyTagNow();
  check("Sounds has no Key tag", !tag.shown && !tag.describedBy, tag);
  // On phones (480px and below) Open opens Practice a new song, which offers a score file and an audio
  // file (tests/e2e/links.e2e.mjs); its file chooser is the same.
  const open = await page.evaluate(() => ({ label: document.querySelector("#open").getAttribute("aria-label"), accept: document.querySelector("#file").accept, narrow: matchMedia("(max-width: 480px)").matches }));
  check(open.narrow ? "Open (Practice a new song on phones) takes a score or an audio file" : "Open takes a score or an audio file",
    (open.narrow ? open.label === "Practice a new song" : /audio/.test(open.label)) && /\.musicxml/.test(open.accept) && /audio\/\*/.test(open.accept) && /\.mp3/.test(open.accept), open);
}
await layoutLimits("Sounds");
await shot("01-sounds");

// 1b. Room for the third source: Sounds with a transposed key (Loop, Metro, Count-in and the key's
// "0" all showing) keeps one control row on windows from 961px wide, and two on tablets. On a phone on
// its side the sources sit beside the timeline (their 44px taps leave no room for them in the control
// row; deck.css), so the deck's controls take two rows there, in a deck of 90px at most. The sources
// show only their icons where their names do not fit.
{
  await page.click("#transpose-up");
  await page.waitForSelector("#transpose-reset", { state: "visible", timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(1200);
  // The demo has a bouzouki part, so the TAB control shares the tablet's second row:
  // from 820 to 899px the sources show their icons beside it, and their names from 900px; from 681 to 767px the key and the Lead sound drop their icons beside it, so a transposed key keeps two rows there too.
  const sizes = phone
    ? [[667, 375, 2, "icons", 90], [700, 350, 2, "icons", 90], [681, 1000, 2, "icons", 130], [700, 1000, 2, "icons", 130], [760, 1024, 2, "icons", 130], [800, 1280, 2, "icons", 130], [834, 1194, 2, "icons", 130], [900, 1200, 2, "names", 130]]
    : [[1366, 768, 1, "icons", 100], [1024, 768, 1, "icons", 100], [961, 700, 1, "icons", 100], [1536, 864, 1, "names", 100]];
  // [width, height, control rows at most, how the sources show, the deck's height at most (the Lead
  // sound and View wrapping to a row of their own on a tablet would make it taller)]
  for (const [w, h, most, names, deckMax] of sizes) {
    await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(size[0], size[1]), [w, h]);
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(800);
    const t = await page.evaluate(() => {
      const visible = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
      const spans = [...document.querySelectorAll(".deck-controls button, .deck-controls select, .deck-controls input:not([type=range])")]
        .filter(visible)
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
      const shown = [...document.querySelectorAll(".source-group .seg-btn span")].map((s) => s.getBoundingClientRect().width > 4);
      const deck = document.querySelector(".practice-deck").getBoundingClientRect();
      const c = document.querySelector(".deck-controls");
      return {
        rows: rows.length,
        sources: shown.every(Boolean) ? "names" : shown.some(Boolean) ? "mixed" : "icons",
        deckH: Math.round(deck.height),
        sideways: c.scrollWidth - c.clientWidth,
        pageScroll: document.documentElement.scrollWidth - innerWidth,
        pageScrollY: document.documentElement.scrollHeight - innerHeight,
      };
    });
    check(
      `Sounds, transposed, ${w}×${h}: ${most === 1 ? "one control row" : "two control rows"} (deck ≤ ${deckMax}px), the sources as ${names}, no scroll`,
      t.rows <= most && t.deckH <= deckMax && t.sources === names && t.sideways <= 1 && t.pageScroll <= 1 && t.pageScrollY <= 1,
      t,
    );
    if (w === (phone ? 800 : 1366)) await shot(`01b-sounds-transposed-${w}x${h}`);
  }
  await page.click("#transpose-reset");
  await page.waitForTimeout(900);
  if (phone) {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(520, 900));
    await page.setViewportSize({ width: 390, height: 844 });
  } else {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 900));
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  await page.waitForTimeout(600);
}

// 2. Speed on Sounds: BPM, the four presets, and 5 BPM plays ─────────────────────────────────────────
{
  const start = await speedBox();
  const base = Number(start.value);
  const atFull = await transport();
  check("Sounds shows the speed in BPM, 100% pressed", start.unit === "BPM" && base > 0 && start.pressed.join() === "100", start);
  const seen = [];
  for (const p of [25, 50, 75, 100]) {
    await preset(p);
    await page.waitForTimeout(200);
    const s = await speedBox();
    seen.push({ p, value: Number(s.value), unit: s.unit, pressed: s.pressed.join() });
  }
  await closePopovers();
  check(
    "Sounds presets 25/50/75/100% play that share of the written tempo as whole BPM",
    seen.every(({ p, value, unit, pressed }) => value === Math.max(5, Math.round((base * p) / 100)) && unit === "BPM" && pressed === String(p)),
    seen,
  );
  await typeSpeed(3);
  const floor = await speedBox();
  check("A typed 3 BPM stops at the 5 BPM floor", floor.value === "5" && floor.pressed.length === 0, floor);
  await typeSpeed(5);
  const five = await transport();
  const expected = (clock(atFull.duration) * base) / 5;
  check("At 5 BPM the timeline's length stretches to match", Math.abs(clock(five.duration) - expected) <= 2, { atFull: atFull.duration, at5: five.duration, expected: Math.round(expected) });
  await page.click("#play");
  const started = await untilPlay("Pause", 15000);
  await page.waitForTimeout(1600);
  const playing = await transport();
  await page.click("#play");
  const stopped = await untilPlay("Play", 5000);
  check("Sounds plays at 5 BPM", started && stopped && clock(playing.elapsed) >= 1 && /Playing/.test(playing.status), { started, stopped, elapsed: playing.elapsed, status: playing.status });
  await preset(100);
  await closePopovers();
  check("Back to 100%", (await speedBox()).value === String(base));
}

// 3. YouTube: the Key tag, and the speed in percent as YouTube plays it ─────────────────────────────
{
  await page.click("#source-youtube");
  await page.waitForTimeout(600);
  const tag = await keyTagNow();
  check(
    "YouTube in the desktop app: the Key tag says “Video + score” and describes the key menu",
    tag.shown && tag.text === "Video + score" && tag.follows === "youtube" && tag.describedBy === "key-tag" && /Video \+ score/.test(tag.description || ""),
    tag,
  );
  const s = await speedBox();
  check("YouTube shows the speed in percent", s.unit === "%" && s.value === "100" && s.pressed.join() === "100" && /percent/i.test(s.label || ""), s);
  await preset(50);
  await page.waitForTimeout(200);
  const half = await speedBox();
  await typeSpeed(37);
  const typed = await speedBox();
  check("YouTube: 50% preset, and a typed 37% plays at YouTube's own 35% step", half.value === "50" && half.pressed.join() === "50" && typed.value === "35" && typed.pressed.length === 0, { half, typed });
  // The box's arrow keys step by YouTube's own 5% (a 1% step would play the speed shown again).
  await page.focus("#tempo-input");
  await page.keyboard.press("ArrowUp");
  await page.waitForTimeout(300);
  const up = await speedBox();
  await page.keyboard.press("ArrowDown");
  await page.waitForTimeout(300);
  const down = await speedBox();
  const ytStep = await attr("#tempo-input", "step");
  await page.evaluate(() => document.activeElement?.blur());
  check("YouTube: the speed box's arrow keys step 5% (35 → 40 → 35)", ytStep === "5" && up.value === "40" && down.value === "35", { step: ytStep, up: up.value, down: down.value });
  const t = await transport();
  check("YouTube: the bar readout shows the time", /^\d+:\d\d\.\d$/.test(t.bar), t.bar);
  await preset(100);
  await closePopovers();
  await shot("02-youtube-key-tag");
  await page.click("#source-synth");
  await page.waitForTimeout(400);
  const back = await keyTagNow();
  const bpm = await speedBox();
  check("Back on Sounds: no Key tag, the speed in BPM again", !back.shown && bpm.unit === "BPM", { tag: back.shown, unit: bpm.unit, value: bpm.value });
}

// 4. Recording without a file: the chooser opens once, the dock offers a file, Play explains ────────
{
  const before = choosers.length;
  await page.click("#source-recording");
  await page.waitForTimeout(500);
  const asked = choosers.length - before;
  const d = await dock();
  const t = await transport();
  check("The first switch to Recording opens the file chooser (here: cancelled)", asked === 1, { asked });
  check(
    "Without a file the dock offers “Choose an audio file”",
    d.shown && d.state === "empty" && d.pick === "Choose an audio file" && /MP3/.test(d.status || "") && (await attr("#source-recording", "aria-pressed")) === "true",
    d,
  );
  check("Recording without a file: no Key tag, nothing to seek", !(await keyTagNow()).shown && t.seekDisabled && t.duration === "–:––", { seekDisabled: t.seekDisabled, duration: t.duration });
  await clearToasts();
  await page.click("#play");
  await page.waitForTimeout(300);
  check("Play without a file says what to do", (await toasts()).includes("Choose an audio file to play along with."), await toasts());
  await page.click("#source-synth");
  await page.waitForTimeout(300);
  await page.click("#source-recording");
  await page.waitForTimeout(300);
  check("The chooser opens by itself only on the first switch", choosers.length - before === 1, { asked: choosers.length - before });
  await page.click("#rec-pick");
  await page.waitForTimeout(300);
  check("The dock's button opens the chooser", choosers.length - before === 2, { asked: choosers.length - before });
  await layoutLimits("Recording, no file", { recording: true });
  await shot("03-recording-empty");
  await page.click("#source-synth");
  await page.waitForTimeout(300);
}

// 5. A WAV opened through Open (#file) with the demo open ─────────────────────────────────────────
{
  // The demo the app starts with was never chosen, and a file opened on it starts a session without
  // sheet music (tests/e2e/sessions.e2e.mjs). Chosen from the library, it is a score like any other.
  await page.click("#nav-library");
  await page.waitForSelector('#library-list .library-row[data-key="demo"]', { timeout: 20000 });
  await page.click('#library-list .library-row[data-key="demo"]');
  await page.waitForFunction(() => document.querySelector("#library").hidden, null, { timeout: 20000 });
  await page.waitForSelector(".engraving-measure", { timeout: 30000 });
  await page.waitForTimeout(500);
  await clearToasts();
  await page.setInputFiles("#file", wav);
  const ready = await page
    .waitForFunction(() => /^(ready|error)$/.test(document.querySelector("#recording-dock").dataset.state), null, { timeout: 30000 })
    .then(() => true, () => false);
  await page.waitForTimeout(300);
  const d = await dock();
  const t = await transport();
  const all = await toasts();
  const action = await page.evaluate(() => document.querySelector("#toast .toast-action")?.textContent ?? null);
  check("A WAV chosen with Open attaches to the score as its Recording and switches to it", ready && d.state === "ready" && (await attr("#source-recording", "aria-pressed")) === "true", d);
  check(
    "The toast says “Playing along with Aegean Morning”, with the action “Open without sheet music instead”",
    all.some((s) => s.startsWith("Playing along with Aegean Morning")) && action === "Open without sheet music instead",
    { toasts: all, action },
  );
  check("The dock names the file and its length", d.title === "foundation-take.wav" && /^0:08\b/.test(d.status || "") && d.pick === "Choose another audio file", { title: d.title, status: d.status, pick: d.pick });
  check("The key-changing engine plays it (not the <audio> fallback)", d.engine === "worklet", { engine: d.engine, status: d.status });
  check("The timeline is the file's: 0:08 long, seekable, the bar readout shows the time", t.duration === "0:08" && t.seekMax === WAV_SECONDS && !t.seekDisabled && t.bar === "0:00.0", t);
  const tag = await keyTagNow();
  check("Recording: the Key tag says “Recording + score”", tag.shown && tag.text === "Recording + score" && tag.follows === "recording" && tag.describedBy === "key-tag", tag);
  check("Recording: the status line says what Recording does (Loop) or what stays with Sounds", /Sounds|Loop/.test(t.status), t.status);
  await shot("04-recording-ready");
}

// 6. The timeline draws the file's own peaks (loud first half, quiet second half) ───────────────────
{
  const wave = await page.evaluate(() => {
    const c = document.querySelector("#waveform");
    const ctx = c.getContext("2d");
    const scale = c.width / c.clientWidth;
    const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
    const bars = [];
    for (let x = 8; x < c.clientWidth - 8; x += 4) {
      const px = Math.round((x + 1) * scale);
      let n = 0;
      for (let y = 0; y < height; y++) if (data[(y * width + px) * 4 + 3] > 128) n++;
      bars.push(n / scale);
    }
    const mean = (a) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
    const q = Math.floor(bars.length / 4);
    return { first: mean(bars.slice(0, q)), last: mean(bars.slice(-q)), h: c.clientHeight, bars: bars.length };
  });
  check("The timeline shows the recording's own peaks (the loud half is taller)", wave.first > wave.last * 2 && wave.first > wave.h * 0.6, wave);
}

// 7. Play, pause and seek ───────────────────────────────────────────────────────────────────────────
{
  await page.click("#play");
  const started = await untilPlay("Pause", 6000);
  await page.waitForTimeout(1500);
  const playing = await transport();
  await page.click("#play");
  const paused = await untilPlay("Play", 4000);
  const p1 = await transport();
  await page.waitForTimeout(600);
  const p2 = await transport();
  check("Recording plays from Play", started && clock(playing.bar) >= 1 && clock(playing.bar) < 3 && playing.status === "Playing your recording", { started, bar: playing.bar, status: playing.status });
  check("Pause stops it where it is", paused && p1.bar === p2.bar && clock(p1.bar) >= 1, { paused, bar: [p1.bar, p2.bar] });
  await seekTo(5);
  const sought = await transport();
  check("The timeline seeks the recording in seconds", sought.bar === "0:05.0" && sought.elapsed === "0:05" && sought.play === "Play", sought);
  await shot("05-recording-paused-at-5s");
}

// 8. Speed on Recording: presets 25/50/75/100 and a typed 37%, as the engine plays them ─────────────
{
  const seen = [];
  for (const p of [25, 50, 75, 100]) {
    await preset(p);
    await page.waitForTimeout(250);
    const s = await speedBox();
    const d = await dock();
    seen.push({ p, value: s.value, unit: s.unit, pressed: s.pressed.join(), rate: d.rate, note: s.note, status: d.status });
    if (p === 25) await shot("06-recording-25pct");
  }
  await closePopovers();
  check(
    "Recording presets 25/50/75/100% reach the engine",
    seen.every(({ p, value, unit, pressed, rate }) => value === String(p) && unit === "%" && pressed === String(p) && Number(rate) === p / 100),
    seen.map(({ p, value, rate, pressed }) => ({ p, value, rate, pressed })),
  );
  const quarter = seen[0];
  check(
    "Below 50% a quiet hint: “Held notes may waver below 50%” (speed box description and dock)",
    quarter.note === "Held notes may waver below 50%" && /Held notes may waver below 50%/.test(quarter.status || "") && seen[3].note === "",
    { at25: quarter.note, dock: quarter.status, at100: seen[3].note },
  );
  await typeSpeed(37);
  const typed = await speedBox();
  const d = await dock();
  check("A typed 37% plays at 37% on Recording, with the hint", typed.value === "37" && typed.pressed.length === 0 && Number(d.rate) === 0.37 && typed.describedBy === "speed-note", { typed, rate: d.rate });
  await page.focus("#tempo-input");
  await page.keyboard.press("ArrowUp");
  await page.waitForTimeout(300);
  const up = await speedBox();
  const upRate = (await dock()).rate;
  const recStep = await attr("#tempo-input", "step");
  await page.evaluate(() => document.activeElement?.blur());
  check("Recording: the speed box's arrow keys step 1% (37 → 38, in the engine too)", recStep === "1" && up.value === "38" && Number(upRate) === 0.38, { step: recStep, up: up.value, rate: upRate });
  await preset(100);
  await closePopovers();
}

// 9. Key: +2 reaches the engine; the score shows it too ────────────────────────────────────────────
{
  await page.click("#transpose-up");
  await page.click("#transpose-up");
  await page.waitForFunction(() => /\+2/.test(document.querySelector("#key")?.textContent || ""), null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(400);
  const d = await dock();
  const key = await txt("#key");
  const tag = await keyTagNow();
  check("Key +2 reaches the recording's engine (2 semitones, 0 cents) and the score", d.semitones === "2" && d.cents === "0" && /\+2/.test(key || ""), { semitones: d.semitones, cents: d.cents, key });
  check("The Key tag still says “Recording + score”", tag.text === "Recording + score", tag.text);
  await page.click("#transpose-reset");
  await page.waitForFunction(() => document.querySelector("#recording-dock").dataset.semitones === "0", null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(600);
  check("Restore original key: the engine goes back to 0", (await dock()).semitones === "0", (await dock()).semitones);
}

// 10. It stops at the end of the file ─────────────────────────────────────────────────────────────
{
  await seekTo(7.4);
  await page.click("#play");
  const started = await untilPlay("Pause", 6000);
  const ended = await untilPlay("Play", 6000);
  const t = await transport();
  check("Playback stops at the end of the file", started && ended && clock(t.bar) >= 7.5, { started, ended, bar: t.bar, status: t.status });
}

// 11. A source switch pauses the recording; back on Recording it waits where it was ────────────────
{
  await seekTo(1);
  const before = choosers.length;
  await page.click("#play");
  await untilPlay("Pause", 6000);
  await page.waitForTimeout(800);
  await page.click("#source-synth");
  await page.waitForTimeout(800);
  const onSounds = await transport();
  await page.click("#source-recording");
  await page.waitForTimeout(400);
  const a = await transport();
  await page.waitForTimeout(700);
  const b = await transport();
  check(
    "Switching source pauses the recording; back on Recording it waits where it was",
    onSounds.play === "Play" && a.play === "Play" && a.bar === b.bar && clock(a.bar) > 1.3 && clock(a.bar) < 3.5 && choosers.length === before,
    { onSounds: onSounds.play, back: [a.bar, b.bar], chooser: choosers.length - before },
  );
}

// 12. Layout with the dock, and (phones) on its side with a transposed key ───────────────────────
await layoutLimits("Recording", { recording: true });
await shot("07-recording-layout");
if (phone) {
  await page.click("#transpose-up");
  await page.waitForSelector("#transpose-reset", { state: "visible", timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(1200);
  for (const [w, h] of [[740, 360], [667, 375]]) {
    await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(size[0], size[1]), [w, h]);
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(900);
    const t = await page.evaluate(() => {
      const visible = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
      const spans = [...document.querySelectorAll(".deck-controls button, .deck-controls select, .deck-controls input:not([type=range])")]
        .filter(visible)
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
      const ids = ["play", "tempo-input", "transpose-key", "transpose-reset", "source-synth", "source-youtube", "source-recording", "rec-pick"];
      const off = ids.filter((id) => {
        const e = document.getElementById(id);
        if (!e || !e.getClientRects().length) return true;
        const b = e.getBoundingClientRect();
        return b.left < -0.5 || b.top < -0.5 || b.right > innerWidth + 0.5 || b.bottom > innerHeight + 0.5;
      });
      const c = document.querySelector(".deck-controls");
      return {
        rows: rows.length,
        off,
        sideways: c.scrollWidth - c.clientWidth,
        pageScroll: document.documentElement.scrollWidth - innerWidth,
        pageScrollY: document.documentElement.scrollHeight - innerHeight,
        paper: Math.round(document.querySelector("#paper-scroll").getBoundingClientRect().height),
      };
    });
    // The sources beside the timeline, the other controls in one row under it (deck.css).
    check(`Recording, transposed, phone on its side ${w}×${h}: the sources beside the timeline and one control row, every control and the dock on screen`, t.rows === 2 && t.off.length === 0 && t.sideways <= 1 && t.pageScroll <= 1 && t.pageScrollY <= 1, t);
    await shot(`08-recording-side-${w}x${h}`);
  }
  await page.click("#transpose-reset");
  await page.waitForTimeout(800);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(520, 900));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(600);
}

// 13. Another score: the recording belonged to the last one. A second file is chosen with Open and,
// before it is ready, another score is opened: no toast may name the score that is going.
{
  await page.click("#nav-library");
  await page.waitForSelector("#library-search", { timeout: 20000 });
  await page.fill("#library-search", "Letter from the Island");
  await page.waitForTimeout(500);
  await clearToasts();
  await page.evaluate(() => {
    // The score is chosen at the moment the file's last chunk is handed to the engine ("Preparing
    // 100%"): the file is then ready while the score is still opening, before the score lets go of the
    // recording. The dock's states and the score shown are kept for the report.
    window.__dockStates = [];
    window.__scoreChosenAt = null;
    const dock = document.querySelector("#recording-dock");
    const status = document.querySelector("#rec-status");
    new MutationObserver(() => {
      const entry = `${dock.dataset.state}:${document.querySelector("#rec-title").textContent}:${status.textContent} (${document.querySelector("#song").textContent})`;
      if (window.__dockStates.at(-1) !== entry) window.__dockStates.push(entry);
      if (!window.__scoreChosenAt && (status.textContent === "Preparing 100%" || dock.dataset.state !== "loading")) {
        window.__scoreChosenAt = status.textContent;
        document.querySelector(".library-row").click();
      }
    }).observe(dock, { attributes: true, attributeFilter: ["data-state"], subtree: true, childList: true, characterData: true });
    window.__openThen("second-take.wav", 3, () => {});
  });
  await page.waitForFunction(() => document.querySelector("#song")?.textContent.includes("Letter"), null, { timeout: 30000 });
  await page.waitForSelector(".engraving-measure", { timeout: 30000 });
  await page.waitForTimeout(800);
  const d = await dock();
  const all = await toasts();
  const states = await page.evaluate(() => ({ chosenAt: window.__scoreChosenAt, states: window.__dockStates }));
  check(
    "Another score starts without a recording: the dock offers a file again, the source stays Recording",
    d.shown && d.state === "empty" && !d.engine && (await attr("#source-recording", "aria-pressed")) === "true",
    d,
  );
  check(
    "A file that is ready while another score opens: no “Playing along with” toast for the score that went",
    states.chosenAt === "Preparing 100%" && states.states.some((s) => s.startsWith("ready:second-take.wav")) && !all.some((s) => /^Playing along with/.test(s)),
    { toasts: all, ...states },
  );
  const s = await speedBox();
  check("Another score starts at 100%", s.value === "100" && s.unit === "%", s);
  await page.click("#source-synth");
  await page.waitForTimeout(300);
}

// 14. The engine without key change, a file that is ready after the user went back to Sounds, and
// files Open cannot use ─────────────────────────────────────────────────────────────────────────────
{
  // a. No AudioWorklet (an old WebView, say): the next engine is the <audio> fallback. The toast, the
  // dock and the key menu's description say why the key stays.
  await page.evaluate(() => {
    window.AudioWorkletNode = undefined;
  });
  await clearToasts();
  await page.setInputFiles("#file", wav);
  const ready = await page
    .waitForFunction(() => /^(ready|error)$/.test(document.querySelector("#recording-dock").dataset.state), null, { timeout: 30000 })
    .then(() => true, () => false);
  await page.waitForTimeout(300);
  const d = await dock();
  const tag = await keyTagNow();
  const all = await toasts();
  const why = "Key change isn't available in this browser. Speed and loops still work.";
  check(
    "Without AudioWorklet the file plays on the <audio> fallback, and the toast says why the key stays",
    ready && d.state === "ready" && d.engine === "media" && all.some((s) => s.startsWith("Playing along with Letter from the Island") && s.includes(`. ${why}`)) && (d.status || "").includes(why),
    { engine: d.engine, status: d.status, toasts: all },
  );
  check(
    "The fallback's Key tag says “Score only”; the key menu's description reads “Score only. <reason>”",
    tag.shown && tag.text === "Score only" && !tag.follows && tag.describedBy === "key-tag" && tag.description === `Score only. ${why}` && tag.title === why,
    tag,
  );
  await shot("09-recording-fallback");

  // b. Another file chosen on Recording, and Sounds pressed before it is ready: no toast claims it plays
  // along; the hidden dock shows it ready, and back on Recording it is there.
  await clearToasts();
  await page.evaluate(() => window.__openThen("third-take.wav", 3, () => document.querySelector("#source-synth").click()));
  const readyHidden = await page
    .waitForFunction(
      () => {
        const dock = document.querySelector("#recording-dock");
        return dock.hidden && dock.dataset.state === "ready" && document.querySelector("#rec-title").textContent === "third-take.wav";
      },
      null,
      { timeout: 20000 },
    )
    .then(() => true, () => false);
  await page.waitForTimeout(400);
  const onSounds = await toasts();
  const soundsPressed = await attr("#source-synth", "aria-pressed");
  const before = choosers.length;
  await page.click("#source-recording");
  await page.waitForTimeout(400);
  const back = await dock();
  const afterSwitch = await toasts();
  check(
    "A file ready after a switch to Sounds: no “Playing along with” toast, the hidden dock is up to date, and Recording has it",
    readyHidden && soundsPressed === "true" && !afterSwitch.some((s) => /^Playing along with/.test(s)) && back.shown && back.state === "ready" && back.title === "third-take.wav" && choosers.length === before,
    { readyHidden, soundsPressed, toasts: afterSwitch, back: { state: back.state, title: back.title } },
  );
  report.notes.push({ toastsOnSounds: onSounds });

  // c. An empty "audio" file: refused at once, with no console error, and the recording that is open stays.
  await clearToasts();
  await page.setInputFiles("#file", emptyWav);
  await page.waitForTimeout(600);
  const empty = await toasts();
  const kept = await dock();
  check(
    "An empty audio file is refused (“has no audio in it”), and the recording that is open stays",
    empty.includes("“empty.wav” has no audio in it.") && kept.state === "ready" && kept.title === "third-take.wav" && (await attr("#source-recording", "aria-pressed")) === "true",
    { toasts: empty, dock: { state: kept.state, title: kept.title } },
  );

  // d. A file that is neither a score nor audio: Open's dialog says so, naming both kinds.
  await page.setInputFiles("#file", notes);
  const shown = await page.waitForSelector("#dialog[open]", { timeout: 15000 }).then(() => true, () => false);
  const box = await page.evaluate(() => ({
    title: document.querySelector("#dialog-title").textContent,
    text: document.querySelector("#dialog-content").textContent,
  }));
  check(
    "A file that is neither a score nor audio: “Couldn’t open this file”, naming both kinds",
    shown && box.title === "Couldn’t open this file" && box.text.startsWith("“notes.txt” isn’t a score or an audio file.") && /MusicXML/.test(box.text) && /MP3/.test(box.text),
    box,
  );
  await shot("10-open-neither");
  await page.evaluate(() => document.querySelector("#dialog").close());
  await page.waitForTimeout(300);
  check("The recording is still there after that", (await dock()).state === "ready" && (await attr("#source-recording", "aria-pressed")) === "true");
  await page.click("#source-synth");
  await page.waitForTimeout(300);
}

check("No page errors", report.errors.length === 0, report.errors.slice(0, 5));
save();
const failed = report.checks.filter((c) => !c.pass);
console.log(`\n${report.checks.length - failed.length}/${report.checks.length} checks passed; ${report.errors.length} page errors`);
await app.close();
clearTimeout(hardStop);
process.exit(failed.length ? 1 : 0);
