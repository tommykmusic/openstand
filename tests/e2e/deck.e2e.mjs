// End-to-end check of the deck's layout (the limits at the top of src/styles/deck.css) in the built
// app: the measurement matrix. Five contexts, one after the other in one window and
// without a reload: a Recording session (an audio file without sheet music), Sounds, Recording and
// YouTube with a score, and a YouTube session. Each goes through its states, each kept on as the next
// is added: plain; transposed (with Tone +10¢ on a recording); TAB on; synced; a loop (with Clear on a
// recording); the speed trainer on. Sessions have no TAB and no sync, Sounds no Tone and no sync. Then
// the deck's popovers open one at a time, and on a synced score sync mode starts again.
// Every state is measured at every size of the run:
//   desktop (mouse): 1530×900 and 1529×900 (where the sources' names come back), 1440×900, 1366×768,
//                    961×700
//   mobile (touch):  tablets 900×1200, 820×1180, 800×600 (on its side), 768×1024, 700×1000; phones on
//                    their side 667×375, 592×336 and 568×320; phones 390×844, 375×812, 360×780 and
//                    340×720 (a 360dp phone at a larger display size)
// The limits: no page scroll and nothing wider than its box; one control row from 961px wide and on
// phones on their side (under the timeline's row), at most two on tablets and three on phones; every
// target (where a click or a tap reaches the control) at least 24×24px, and on phones Play, Loop, the
// sources and Tap at least 44×44px; on touch screens a loop's grips have 44×44px boxes; every label
// whole (no ellipsis or clipped text, the status line within its two lines; a select's chosen name in
// full, and the widest name the key menu can show put in for a moment; in the top bar the key, the meter
// and the number of bars, with the demo's); nothing covering a control, a loop's grips included wherever
// they can stand on the timeline; every control on screen; the YouTube player at least 200×200 and in
// full view; every popover inside the window and clear of the button
// that opened it; the score at least 80px tall, and 30% of the window while not syncing (a Recording
// session's waveform at least 80px); on phones and tablets held upright, the deck's Tab order as it
// reads (rows top to bottom, each left to right); in sync mode, the bar's Tab order as it reads. Also:
// every control has an accessible name, the toggles say whether they are pressed, the key's reset is
// named.
// Known gaps, reported as notes and not failed: in a YouTube session 335px tall or less
// (568×320) the player is partly under the deck. On its side and from 961px wide the deck's Tab order
// is not checked (Lead, View and TAB, and on its side the sources, stand in the timeline's row but
// come last).
// After `npm run build`:
//   node tests/e2e/deck.e2e.mjs desktop [outDir]
//   node tests/e2e/deck.e2e.mjs mobile [outDir]
// APP_DIR may point at another app folder holding dist/ and desktop/. Electron's window is hidden and
// muted (tests/e2e/hidden-app.mjs); its profile, the WAV files written at run time, the screenshots
// (shots/) and report.json (every measurement, and a table per size) go to outDir. Network: YouTube
// only; its two contexts are skipped without it. Exits 1 when a check fails.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { letterNamed } from "../helpers/practice-scores.mjs";
import { colorScheme, hiddenAppDir } from "./hidden-launch.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const project = resolve(process.env.APP_DIR || root);
const require = createRequire(join(root, "package.json"));
const { _electron } = require("playwright-core");
const electronPath = require("electron");

const mode = process.argv[2] === "mobile" ? "mobile" : "desktop";
const phone = mode === "mobile";
const out = resolve(process.argv[3] || join(tmpdir(), "openstand-deck-" + mode));
const shotDir = join(out, "shots");
mkdirSync(shotDir, { recursive: true });
const started = Date.now();
const report = { mode, checks: [], skipped: [], errors: [], table: [], measured: {}, popovers: {}, notes: [] };
const check = (name, pass, detail = "") => {
  report.checks.push({ name, pass: Boolean(pass), detail });
  console.log((pass ? "PASS " : "FAIL ") + name + (detail !== "" ? "  — " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : ""));
};
const skip = (name, why) => {
  report.skipped.push({ name, why });
  console.log("SKIP " + name + "  — " + why);
};
const note = (s) => {
  report.notes.push(s);
  console.log("     " + s);
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// ── Sizes ────────────────────────────────────────────────────────────────────────────────────────
// DECK_SIZES=568x320,340x720 measures those sizes instead of the matrix (the states are still set at
// 900×1200 or 1440×900), and DECK_CONTEXTS=sounds,youtube runs only those contexts (rec-session,
// sounds, recording, youtube, yt-session): for a quick look at one layout.
const customSizes = (process.env.DECK_SIZES || "")
  .split(",")
  .map((s) => s.trim().split("x").map(Number))
  .filter(([w, h]) => w > 0 && h > 0);
const SIZES = customSizes.length
  ? customSizes
  : phone
    ? [[900, 1200], [820, 1180], [800, 600], [768, 1024], [700, 1000], [667, 375], [592, 336], [568, 320], [390, 844], [375, 812], [360, 780], [340, 720]]
    : [[1530, 900], [1529, 900], [1440, 900], [1366, 768], [961, 700]];
const BASE = phone ? [900, 1200] : [1440, 900]; // states are changed here, where every control has room
const contexts = (process.env.DECK_CONTEXTS || "").split(",").map((s) => s.trim()).filter(Boolean);
const wanted = (id) => !contexts.length || contexts.includes(id);
const kindOf = ([w, h]) => (w >= 961 ? "desktop" : w > h && h <= 500 ? "landscape" : w > 680 ? "tablet" : "phone");
const MAX_ROWS = { desktop: 1, landscape: 1, tablet: 2, phone: 3 };
// The primary targets on phones: 44×44px or more.
const PRIMARY = ["play", "loop-toggle", "source-synth", "source-youtube", "source-recording", "sync-tap"];
const sizeName = ([w, h]) => `${w}×${h}`;

// ── Test audio, written at run time ──────────────────────────────────────────────────────────────
// A click track at 100 BPM in 4/4: a 1.5s lead-in, then the demo's 16 measures (2.4s each).
const BEAT = 0.6;
const INTRO = 1.5;
const BARS = 16;
const BAR = 4 * BEAT;
function clickTrack(seconds, rate = 22050) {
  const frames = Math.round(seconds * rate);
  const data = Buffer.alloc(frames * 2);
  for (let beat = 0; INTRO + beat * BEAT < seconds - 0.1; beat++) {
    const start = Math.round((INTRO + beat * BEAT) * rate);
    const accent = beat % 4 === 0;
    const length = Math.round((accent ? 0.05 : 0.03) * rate);
    for (let i = 0; i < length && start + i < frames; i++)
      data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * (accent ? 1760 : 880) * i) / rate) * (1 - i / length) * (accent ? 0.8 : 0.5) * 32767), (start + i) * 2);
  }
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}
const files = {
  session: join(out, "deck-session-take.wav"),
  score: join(out, "click-100bpm-4-4.wav"),
  known: join(out, "known-piece.musicxml"),
};
writeFileSync(files.session, clickTrack(20));
writeFileSync(files.score, clickTrack(INTRO + BARS * BAR + 1.1));

// ── The app, hidden and muted ────────────────────────────────────────────────────────────────────
const appFolder = hiddenAppDir(join(out, "app"), project);
const pageErrors = [];
let app = null;
let finished = false;
async function finish(code) {
  if (finished) return;
  finished = true;
  report.minutes = Math.round((Date.now() - started) / 600) / 100;
  writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));
  const failed = report.checks.filter((c) => !c.pass);
  console.log(`\n${report.checks.length - failed.length}/${report.checks.length} checks passed; ${report.skipped.length} skipped; ${pageErrors.length} page errors; ${report.minutes} min`);
  for (const e of pageErrors.slice(0, 10)) console.log("  " + e);
  if (app) {
    const child = app.process();
    await Promise.race([app.close().catch(() => {}), sleep(10000)]);
    if (child.exitCode === null) child.kill();
  }
  process.exit(code ?? (failed.length ? 1 : 0));
}
// Whatever happens, the run ends, and Electron with it.
setTimeout(() => {
  report.errors.push("hard timeout (19 min)");
  check("The run finished in time", false);
  void finish(1);
}, 19 * 60 * 1000).unref();
process.on("unhandledRejection", (error) => {
  report.errors.push("unhandled: " + (error?.stack || error));
  check("The run itself raised no error", false, String(error?.message || error));
  void finish(1);
});

app = await _electron.launch({
  colorScheme,
  executablePath: electronPath,
  args: [appFolder, "--user-data-dir=" + mkdtempSync(join(out, "profile-")), "--autoplay-policy=no-user-gesture-required"],
  cwd: project,
  timeout: 60000,
});
const page = await app.firstWindow();
page.on("console", (m) => {
  if (m.type() === "error" && !/Permissions policy violation/.test(m.text())) report.errors.push("[console] " + m.text());
});
page.on("pageerror", (e) => pageErrors.push(e.message));
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setAudioMuted(true));
{
  const hidden = await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    const [x, y] = win.getPosition();
    return { x, y, focused: win.isFocused(), muted: win.webContents.isAudioMuted() };
  });
  check("The test window is off-screen, unfocused and muted", hidden.x < -10000 && !hidden.focused && hidden.muted, hidden);
}
if (phone) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
}
async function setSize([w, h]) {
  await app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setContentSize(s[0] + 40, s[1] + 40), [w, h]);
  await page.setViewportSize({ width: w, height: h });
  await page.waitForTimeout(650);
}
await setSize(BASE);
await page.waitForSelector(".engraving-measure", { timeout: 60000 });
await page.waitForTimeout(800);

// ── Helpers ──────────────────────────────────────────────────────────────────────────────────────
const waitFor = (fn, arg = null, timeout = 10000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
const txt = (selector) => page.evaluate((s) => document.querySelector(s)?.textContent.trim() ?? null, selector);
const shown = (selector) => page.evaluate((s) => {
  const e = document.querySelector(s);
  return Boolean(e) && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
}, selector);
const pressed = (selector) => page.evaluate((s) => document.querySelector(s)?.getAttribute("aria-pressed") === "true", selector);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const shot = (name) => page.screenshot({ path: join(shotDir, name + ".png") }).catch(() => {});
async function seekTo(seconds) {
  await page.$eval("#seek", (el, v) => {
    el.value = String(v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, seconds);
  await page.waitForTimeout(300);
}
const popOpen = (selector) => page.evaluate((s) => {
  try {
    return document.querySelector(s)?.matches(":popover-open") ?? false;
  } catch {
    return false;
  }
}, selector);
async function closePopovers() {
  await page.keyboard.press("Escape").catch(() => {});
  await page.waitForTimeout(150);
  await page.evaluate(() => {
    for (const p of document.querySelectorAll("[popover]")) {
      try {
        if (p.matches(":popover-open")) p.hidePopover();
      } catch {}
    }
  });
  await page.waitForTimeout(150);
}
async function libraryRow(search, selector) {
  if (await page.evaluate(() => document.querySelector("#library").hidden)) await page.click("#nav-library");
  await page.waitForSelector("#library-search", { state: "visible", timeout: 20000 });
  await page.selectOption("#library-category", "all").catch(() => {});
  await page.fill("#library-search", search);
  await page.waitForTimeout(500);
  await page.waitForSelector(selector, { timeout: 20000 });
  await page.click(selector);
  await waitFor(() => document.querySelector("#library").hidden, null, 20000);
}
const scoreShown = (title, timeout = 30000) =>
  waitFor((t) => !document.body.classList.contains("scoreless") && document.querySelector("#song")?.textContent.includes(t) && document.querySelector(".engraving-measure"), title, timeout);

// The states, each added to the ones before.
async function transpose(ctx) {
  await blur();
  for (let i = 0; i < 2; i++) {
    await page.click("#transpose-up");
    await page.waitForTimeout(600);
  }
  await waitFor(() => document.querySelector("#transpose-key")?.value === "2", null, 15000);
  await page.waitForTimeout(800);
  if (ctx.time && (await shown("#tone-btn"))) {
    await blur();
    await page.click("#tone-btn");
    if (await waitFor(() => document.querySelector("#tone-pop").matches(":popover-open"), null, 5000)) {
      await page.$eval("#tone-cents", (el) => {
        el.value = "10";
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }).catch(() => {});
      await page.waitForTimeout(300);
    }
    await closePopovers();
  }
}
async function tabOn() {
  if (!(await pressed("#tab-toggle"))) await page.click("#tab-toggle");
  await waitFor(() => document.querySelector("#paper g.vf-tabnote"), null, 15000);
  await page.waitForTimeout(800);
}
async function quickSync(ctx) {
  await blur();
  await page.click(ctx.pill);
  if (!(await waitFor(() => document.body.classList.contains("syncing"), null, 5000))) return false;
  await seekTo(ctx.id === "youtube" ? 2 : INTRO);
  await page.click("#sync-tap");
  await page.waitForTimeout(300);
  await page.fill("#sync-bpm", "100");
  await page.press("#sync-bpm", "Enter");
  await page.waitForTimeout(400);
  await page.click("#sync-done");
  return waitFor(() => !document.body.classList.contains("syncing") && document.body.classList.contains("score-follows"), null, 8000);
}
async function loopOn(ctx) {
  // Paused: on a recording the loop covers the measure the play head is in (synced) or the seconds after it.
  if (ctx.time) await seekTo(ctx.synced ? (ctx.id === "youtube" ? 2 : INTRO) + 4 * BAR + 0.3 : 3);
  await blur();
  await page.click("#loop-toggle");
  if (ctx.time) await waitFor(() => !document.querySelector("#loop-clear").hidden, null, 8000);
  else await waitFor(() => document.querySelector("#loop-toggle").getAttribute("aria-pressed") === "true", null, 8000);
  await page.waitForTimeout(500);
}
async function openTrainer() {
  if (!(await shown("#trainer-btn"))) {
    await page.click("#speed-presets-btn");
    await page.waitForSelector("#trainer-btn", { state: "visible", timeout: 5000 });
  }
  await page.click("#trainer-btn");
  return waitFor(() => document.querySelector("#trainer-pop").matches(":popover-open"), null, 5000);
}
async function trainerOn() {
  if (await openTrainer()) {
    if (!(await pressed("#trainer-switch"))) await page.click("#trainer-switch");
    await page.waitForTimeout(300);
  }
  await closePopovers();
  await page.waitForTimeout(300);
}
// Back to plain (the next context starts from there).
async function backToPlain() {
  await setSize(BASE);
  if ((await shown("#speed-presets-btn")) || (await shown("#trainer-btn"))) {
    if (await openTrainer()) {
      if (await pressed("#trainer-switch")) await page.click("#trainer-switch");
      await page.waitForTimeout(200);
    }
    await closePopovers();
  }
  if (await shown("#loop-clear")) await page.click("#loop-clear");
  else if (await pressed("#loop-toggle")) await page.click("#loop-toggle");
  if ((await shown("#tab-toggle")) && (await pressed("#tab-toggle"))) await page.click("#tab-toggle");
  if (await shown("#transpose-reset")) await page.click("#transpose-reset");
  await page.waitForTimeout(1200);
}

// ── Measuring ────────────────────────────────────────────────────────────────────────────────────
// Runs in the page. Without `popover`: the deck, the sync bar, the YouTube and Recording docks and the
// status line. With it: the open popover (and whether it covers `opener`).
function probe({ popover = null, opener = null, primary = [] }) {
  const shown = (e) => Boolean(e) && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
  const B = (e) => e.getBoundingClientRect();
  const r1 = (v) => Math.round(v * 10) / 10;
  const isOpen = (p) => {
    try {
      return p.matches(":popover-open");
    } catch {
      return false;
    }
  };
  const inOpenPop = (e) => {
    const p = e.closest("[popover]");
    return Boolean(p) && isOpen(p);
  };
  const wrapOf = (e) => (e.tagName === "SELECT" && e.closest(".select-wrap")) || null;
  const drawn = (e) => B(wrapOf(e) || e);
  const CONTROL = "button, select, input:not([type=hidden]):not([type=file]), a[href], [role=slider][tabindex]";
  const nameOf = (e) => {
    if (!e) return "nothing";
    const c = e.closest?.(CONTROL) || e;
    return c.id || (c.dataset?.speed ? "speed-" + c.dataset.speed : c.getAttribute?.("aria-label") || (typeof c.className === "string" && c.className.split(" ")[0]) || c.tagName.toLowerCase());
  };
  const at = (x, y) => document.elementFromPoint(x, y);
  const owns = (e, h) => Boolean(h) && (h === e || e.contains(h));
  // Where a click or a tap reaches the control: from its centre out, a pixel at a time.
  const reach = (e) => {
    const b = B(e);
    const cx = b.left + b.width / 2;
    const cy = b.top + b.height / 2;
    if (!owns(e, at(cx, cy))) return { w: 0, h: 0, by: nameOf(at(cx, cy)) };
    const MAX = 80;
    let l = 0;
    let r = 0;
    let u = 0;
    let d = 0;
    while (l < MAX && owns(e, at(cx - l - 1, cy))) l++;
    while (r < MAX && owns(e, at(cx + r + 1, cy))) r++;
    while (u < MAX && owns(e, at(cx, cy - u - 1))) u++;
    while (d < MAX && owns(e, at(cx, cy + d + 1))) d++;
    return { w: l + r + 1, h: u + d + 1 };
  };
  // Whatever lies over the control as it is drawn (a select: its pill; a loop grip: its flag, as its
  // 44×44px box on touch screens is a touch area that gives way to the controls under the timeline),
  // 3px inside its edges.
  const coveredBy = (e) => {
    const owner = (e.matches(".loop-grip") && e.querySelector(".loop-grip-letter")) || wrapOf(e) || e;
    const b = B(owner);
    const k = Math.min(3, b.width / 4, b.height / 4);
    const points = [
      [b.left + b.width / 2, b.top + b.height / 2],
      [b.left + b.width / 2, b.top + k],
      [b.left + b.width / 2, b.bottom - k],
      [b.left + k, b.top + b.height / 2],
      [b.right - k, b.top + b.height / 2],
    ];
    for (const [x, y] of points) {
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
      const h = at(x, y);
      if (!h || owns(owner, h) || owns(e, h)) continue;
      return nameOf(h);
    }
    return null;
  };
  const accName = (e) => {
    const by = e.getAttribute("aria-labelledby");
    if (by) return by.split(/\s+/).map((id) => document.getElementById(id)?.textContent.trim() || "").join(" ").trim();
    const label = e.getAttribute("aria-label");
    if (label && label.trim()) return label.trim();
    if (e.labels && e.labels.length) {
      const t = [...e.labels].map((l) => l.textContent.trim()).join(" ").trim();
      if (t) return t;
    }
    if (e.tagName !== "SELECT" && e.tagName !== "INPUT") {
      const t = e.textContent.replace(/\s+/g, " ").trim();
      if (t) return t;
    }
    return e.title || "";
  };
  const canvas = document.createElement("canvas").getContext("2d");
  const textWidth = (e, text) => {
    const cs = getComputedStyle(e);
    canvas.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    return canvas.measureText(text).width;
  };
  // How far the tails of g, j, p and y (below) and the accents of É and Å (above) stick out of a box as
  // high as its lines, in px, whether or not its text has such letters now. The layout rounds a font's
  // height in the screen's own pixels, so a line has less room at some scales than at others: this takes
  // the worst of those that screens, tablets and phones have, while the window here has only this
  // computer's.
  const sticksOut = (cs) => {
    canvas.font = `${cs.fontStyle} ${cs.fontWeight} 1000px ${cs.fontFamily}`;
    const tails = canvas.measureText("gjpqy");
    const accents = canvas.measureText("ÉÅ");
    const at = [1, 1.25, 1.5, 1.75, 2, 2.625, 3, 3.5].map((scale) => {
      const px = (parseFloat(cs.fontSize) / 1000) * scale;
      const up = Math.round(tails.fontBoundingBoxAscent * px);
      const height = up + Math.round(tails.fontBoundingBoxDescent * px);
      const line = cs.lineHeight === "normal" ? height : parseFloat(cs.lineHeight) * scale;
      const baseline = up + Math.floor(Math.trunc((line - height) * 32) / 64); // the layout counts in 64ths
      return {
        below: (baseline + tails.actualBoundingBoxDescent * px - line) / scale - parseFloat(cs.paddingBottom),
        above: (accents.actualBoundingBoxAscent * px - baseline) / scale - parseFloat(cs.paddingTop),
      };
    });
    return { below: Math.max(...at.map((a) => a.below)), above: Math.max(...at.map((a) => a.above)) };
  };

  const ROOTS = [".practice-deck", "#sync-bar", "#youtube-dock", "#recording-dock"];
  const scope = popover ? [document.querySelector(popover)] : ROOTS.map((s) => document.querySelector(s)).filter(shown);
  const controls = scope.flatMap((r) => [...r.querySelectorAll(CONTROL)]).filter((e) => shown(e) && (popover || !inOpenPop(e)));
  const list = controls.map((e) => {
    const b = drawn(e);
    const r = reach(e);
    return {
      id: nameOf(e),
      w: r1(b.width),
      h: r1(b.height),
      rw: r.w,
      rh: r.h,
      by: r.by || null,
      covered: popover ? null : coveredBy(e),
      off: b.left < -0.5 || b.top < -0.5 || b.right > innerWidth + 0.5 || b.bottom > innerHeight + 0.5,
      name: accName(e),
      pressed: e.getAttribute("aria-pressed"),
    };
  });

  // Labels: a select's chosen name, a field's value, and every piece of text in the scope.
  const cut = [];
  for (const e of controls) {
    if (e.tagName !== "SELECT" && !(e.tagName === "INPUT" && /^(number|text|search)$/.test(e.type))) continue;
    if (e.id === "yt-candidates") continue; // a video's own title may be long: it ellipsizes
    const cs = getComputedStyle(e);
    if (cs.color === "rgba(0, 0, 0, 0)") continue; // its text hidden behind an icon on purpose
    const text = e.tagName === "SELECT" ? e.selectedOptions[0]?.textContent ?? "" : e.value;
    const room = e.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    if (textWidth(e, text) > room + 0.5) cut.push(`${nameOf(e)} “${text}”`);
  }
  // In the top bar the title may end in an ellipsis; the key, the meter and the bars are whole.
  const details = document.querySelector(".metadata");
  for (const e of details.querySelectorAll("#key, #meter, #measure-count"))
    if (shown(e) && B(e).right > B(details).right + 0.5) cut.push(`top bar “${e.textContent}”`);
  const USER = "#rec-title, #yt-channel, .inst-title";
  const textRoots = popover ? scope : [...scope, document.querySelector("#status")].filter(shown);
  for (const top of textRoots)
    for (const el of [top, ...top.querySelectorAll("*")]) {
      if (!shown(el) || el.closest(USER) || el.closest("svg, select, option, script, style")) continue;
      if (!popover && inOpenPop(el)) continue;
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
      const cs = getComputedStyle(el);
      const b = B(el);
      if ((cs.clipPath && cs.clipPath !== "none") || b.width <= 1.5 || b.height <= 1.5) continue; // for screen readers only
      const label = el.textContent.replace(/\s+/g, " ").trim().slice(0, 70);
      if (cs.overflowX !== "visible" && el.scrollWidth > el.clientWidth + 1) {
        cut.push(`${nameOf(el)} “${label}”`);
        continue;
      }
      // Clamped to a number of lines (the status line on phones): more lines than that are cut.
      if (cs.webkitLineClamp && cs.webkitLineClamp !== "none" && el.scrollHeight > el.clientHeight + 1) {
        cut.push(`${nameOf(el)} “${label}” past its lines`);
        continue;
      }
      // A line lower than its font, in a box that hides what sticks out, cuts the tails of its letters.
      if (cs.overflowY !== "visible" && sticksOut(cs).below > 0.1) {
        cut.push(`${nameOf(el)} “${label}” at the tails of its letters`);
        continue;
      }
      const range = document.createRange();
      range.selectNodeContents(el);
      const t = range.getBoundingClientRect();
      let bad = null;
      const ctl = el.closest("button, label, a");
      if (ctl) {
        const cb = B(ctl);
        if (t.left < cb.left - 1 || t.right > cb.right + 1) bad = "spills out of its button";
      }
      for (let a = el.parentElement; !bad && a && a !== document.body; a = a.parentElement) {
        const as = getComputedStyle(a);
        if (as.overflowX !== "visible" || as.overflowY !== "visible") {
          const ab = B(a);
          if (t.left < ab.left - 1 || t.right > ab.right + 1 || t.top < ab.top - 1 || t.bottom > ab.bottom + 1) bad = "clipped";
        }
        // An open popover is in the top layer: the boxes it sits in (the stage, under the top bar) do
        // not clip it.
        if (isOpen(a)) break;
      }
      if (bad) cut.push(`${nameOf(el)} “${label}” ${bad}`);
    }

  // A name of the user's own (the song's title too) may end in "…", but keeps its tails and accents, and
  // no control lies on it.
  for (const el of popover ? [] : document.querySelectorAll(`#song, ${USER}`)) {
    const cs = getComputedStyle(el);
    if (!shown(el) || cs.overflowY === "visible" || !el.textContent.trim()) continue;
    const b = B(el);
    const { below, above } = sticksOut(cs);
    if (below > 0.1) cut.push(`${nameOf(el)} at the tails of its letters`);
    if (above > 0.1) cut.push(`${nameOf(el)} at the accents of its capitals`);
    const over = controls.find((c) => {
      const d = drawn(c);
      return Math.min(d.right, b.right) - Math.max(d.left, b.left) > 0.5 && Math.min(d.bottom, b.bottom) - Math.max(d.top, b.top) > 0.5;
    });
    if (over) cut.push(`${nameOf(el)} under ${nameOf(over)}`);
  }

  const small = list.filter((c) => c.id !== "seek" && (c.rw < 24 || c.rh < 24)).map((c) => `${c.id} ${c.rw}×${c.rh}${c.by ? " (" + c.by + " on top)" : ""}`);
  const smallest = list.filter((c) => c.id !== "seek").reduce((m, c) => (!m || Math.min(c.rw, c.rh) < Math.min(m.rw, m.rh) ? c : m), null);

  if (popover) {
    const p = document.querySelector(popover);
    const pb = B(p);
    const o = opener ? document.querySelector(opener) : null;
    const ob = o && shown(o) ? B(o) : null;
    const covers = ob ? Math.min(pb.right, ob.right) - Math.max(pb.left, ob.left) > 0.5 && Math.min(pb.bottom, ob.bottom) - Math.max(pb.top, ob.top) > 0.5 : false;
    return {
      open: isOpen(p),
      box: [r1(pb.left), r1(pb.top), r1(pb.width), r1(pb.height)],
      inside: pb.left >= -0.5 && pb.top >= -0.5 && pb.right <= innerWidth + 0.5 && pb.bottom <= innerHeight + 0.5,
      coversOpener: covers,
      scrolls: p.scrollHeight - p.clientHeight > 1,
      small,
      cut,
    };
  }

  const deck = document.querySelector(".practice-deck");
  const deckBox = B(deck);
  const dc = deck.querySelector(".deck-controls");
  const tl = B(deck.querySelector(".timeline-row"));
  // Control rows under the timeline (the Lead sound and View beside it are in the timeline's row).
  const rowEls = [...deck.querySelectorAll(".deck-controls button, .deck-controls select, .deck-controls input, .sound-view-group button, .sound-view-group select")].filter(
    (e) => shown(e) && !inOpenPop(e),
  );
  const spans = rowEls
    .map((e) => drawn(e))
    .filter((b) => !(b.top < tl.bottom - 2 && b.bottom > tl.top + 2))
    .map((b) => [b.top, b.bottom])
    .sort((a, b) => a[0] - b[0]);
  const rows = [];
  for (const [t, b] of spans) {
    const last = rows.at(-1);
    if (last && t < last[1] - 4) last[1] = Math.max(last[1], b);
    else rows.push([t, b]);
  }
  // Room left in each row: the row's width less its items' own widths (a growing group: what its
  // children need, a select its chosen name) and the gaps between them.
  const flat = getComputedStyle(dc).display === "contents";
  const host = flat ? deck : dc;
  const hs = getComputedStyle(host);
  const avail = host.clientWidth - parseFloat(hs.paddingLeft) - parseFloat(hs.paddingRight);
  const gap = parseFloat(hs.columnGap) || 0;
  const positioned = (e) => /absolute|fixed/.test(getComputedStyle(e).position);
  const items = (flat ? [...dc.children, ...[...deck.children].filter((c) => c !== dc && !c.classList.contains("timeline-row"))] : [...dc.children]).filter(
    (c) => shown(c) && !c.classList.contains("deck-break") && !positioned(c) && !(c.matches("[popover]") && isOpen(c)),
  );
  const need = (el) => {
    const cs = getComputedStyle(el);
    const margins = parseFloat(cs.marginLeft) + parseFloat(cs.marginRight);
    if (el.matches(".select-wrap")) {
      const s = el.querySelector("select");
      const ss = getComputedStyle(s);
      return Math.max(textWidth(s, s.selectedOptions[0]?.textContent ?? "") + parseFloat(ss.paddingLeft) + parseFloat(ss.paddingRight) + 2, 0) + margins;
    }
    if (!(parseFloat(cs.flexGrow) > 0) && !(parseFloat(cs.flexShrink) > 0 && el.matches(".deck-group"))) return B(el).width + margins;
    const kids = [...el.children].filter((k) => shown(k) && !positioned(k) && !(k.matches("[popover]") && !isOpen(k) && getComputedStyle(k).display === "none"));
    const kg = parseFloat(cs.columnGap) || 0;
    return kids.reduce((s, k) => s + need(k), 0) + kg * Math.max(0, kids.length - 1) + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + margins;
  };
  const room = rows.map(([t, b]) => {
    const inRow = items.filter((c) => {
      const cb = B(c);
      return cb.top < b - 2 && cb.bottom > t + 2;
    });
    return Math.round(avail - inRow.reduce((s, c) => s + need(c), 0) - gap * Math.max(0, inRow.length - 1));
  });

  const bar = document.querySelector("#sync-bar");
  const inner = bar?.querySelector(".sync-inner");
  // Sideways: how far anything drawn (an element's box: not a touch area, which is a ::before)
  // reaches past the deck, its row of controls, the Lead sound and View group, the sync bar or a dock.
  const pastEdge = (box) => {
    if (!box || !shown(box) || getComputedStyle(box).display === "contents") return 0;
    const cb = B(box);
    let worst = 0;
    for (const el of box.querySelectorAll("*")) {
      if (!shown(el) || inOpenPop(el) || el.matches(".loop-grip") || el.closest("svg")) continue;
      const cs = getComputedStyle(el);
      const b = B(el);
      if ((cs.clipPath && cs.clipPath !== "none") || b.width <= 1.5 || b.height <= 1.5) continue;
      worst = Math.max(worst, b.right - cb.right, cb.left - b.left);
    }
    return Math.round(worst);
  };
  const sideways = Math.max(0, ...[dc, deck, inner, deck.querySelector(".sound-view-group"), document.querySelector("#youtube-dock"), document.querySelector("#recording-dock")].map(pastEdge));
  // Tab order against reading order (rows top to bottom, each left to right).
  const order = (top) => {
    const els = [...top.querySelectorAll(CONTROL)].filter((e) => shown(e) && e.tabIndex >= 0 && !e.disabled && !inOpenPop(e));
    const dom = els.map(nameOf);
    const boxes = els.map((e) => ({ id: nameOf(e), b: drawn(e) })).sort((a, b) => a.b.top - b.b.top);
    const lines = [];
    for (const it of boxes) {
      const line = lines.find((l) => l.some((o) => Math.min(o.b.bottom, it.b.bottom) - Math.max(o.b.top, it.b.top) > Math.min(o.b.height, it.b.height) / 2));
      if (line) line.push(it);
      else lines.push([it]);
    }
    lines.sort((a, b) => Math.min(...a.map((i) => i.b.top)) - Math.min(...b.map((i) => i.b.top)));
    const visual = lines.flatMap((l) => l.sort((a, b) => a.b.left - b.b.left).map((i) => i.id));
    return { dom, visual, same: dom.join() === visual.join() };
  };
  // The widest name the key menu can show in any score (main.js populateTransposeSelect: a key after a
  // shift of up to 12 semitones either way, or "Key: −12 st" without a key), put in place of the name on
  // show for a moment: it must be whole, and the deck must keep its rows and its width.
  const keyWorst = (() => {
    const sel = document.querySelector("#transpose-key");
    if (!sel || !shown(sel) || !sel.selectedOptions[0]) return null;
    const names = ["Key: +12 st", "Key: −12 st"];
    for (const t of ["C", "G", "D", "A", "E", "B", "F", "F♯", "C♯", "G♯", "D♭", "A♭", "E♭", "B♭"])
      for (const mode of ["major", "minor"]) for (const n of ["+12", "−12", "+11", "−11", "+10", "−10"]) names.push(`${t} ${mode} (${n})`);
    const widest = names.reduce((w, n) => (textWidth(sel, n) > textWidth(sel, w) ? n : w));
    const option = sel.selectedOptions[0];
    const was = option.textContent;
    const rowsBefore = rows.length;
    option.textContent = widest;
    const cs = getComputedStyle(sel);
    const fits = textWidth(sel, widest) <= sel.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) + 0.5;
    const wrap = B(sel.closest(".select-wrap") || sel);
    const after = rowEls
      .map((e) => drawn(e))
      .filter((b) => !(b.top < tl.bottom - 2 && b.bottom > tl.top + 2))
      .map((b) => [b.top, b.bottom])
      .sort((a, b) => a[0] - b[0])
      .reduce((acc, [t, b]) => {
        const last = acc.at(-1);
        if (last && t < last[1] - 4) last[1] = Math.max(last[1], b);
        else acc.push([t, b]);
        return acc;
      }, []).length;
    const past = Math.max(0, ...[dc, deck, deck.querySelector(".sound-view-group")].map(pastEdge));
    const deckGrew = Math.round(B(deck).height) - Math.round(deckBox.height);
    option.textContent = was;
    return { widest, px: Math.round(textWidth(sel, widest) * 10) / 10, fits, rows: after, rowsBefore, sideways: past, deckGrew, right: Math.round(wrap.right) };
  })();
  // A loop's A and B grips slid along the whole timeline, 4px at a time (and put back): wherever they
  // can stand, their boxes (44×44px on touch screens, reaching over the controls under the timeline)
  // take none of nine points of any control (its corners and edge middles 2px inside, and its centre).
  // A box's left edge goes from the flag's width less the box's (A at 0:00, its flag turned inwards)
  // to the timeline's width less the flag's (B at the end): src/practice/timeline.js gripLayout.
  const gripOver = (() => {
    const grips = [...deck.querySelectorAll(".wave > .loop-grip")].filter(shown);
    if (!grips.length) return null;
    const waveBox = B(deck.querySelector(".wave"));
    const others = controls.filter((e) => !e.matches(".loop-grip") && e.id !== "seek");
    const hits = new Set();
    for (const grip of grips) {
      const was = grip.style.left;
      const flag = B(grip.querySelector(".loop-grip-letter") || grip).width;
      for (let left = Math.round(flag - B(grip).width); left <= waveBox.width - flag; left += 4) {
        grip.style.left = `${left}px`;
        const g = B(grip);
        for (const e of others) {
          const b = drawn(e);
          if (b.right < g.left || b.left > g.right || b.bottom < g.top || b.top > g.bottom) continue;
          const points = [b.left + 2, b.left + b.width / 2, b.right - 2].flatMap((x) => [b.top + 2, b.top + b.height / 2, b.bottom - 2].map((y) => [x, y]));
          if (points.some(([x, y]) => x >= 0 && y >= 0 && x < innerWidth && y < innerHeight && at(x, y)?.closest(".loop-grip") && !owns(e, at(x, y))))
            hits.add(`${nameOf(e)} (${grip.classList.contains("loop-grip-a") ? "A" : "B"} at ${Math.round(g.left - waveBox.left)}px)`);
        }
      }
      grip.style.left = was;
    }
    return [...hits];
  })();
  const frame = document.querySelector("#yt-mount iframe");
  const player = shown(document.querySelector("#youtube-dock")) && frame && shown(frame) ? [Math.round(B(frame).width), Math.round(B(frame).height)] : null;
  // In full view: inside the window and the dock's visible box (the side panel scrolls), not covered.
  const playerHidden = (() => {
    if (!player) return null;
    const f = B(frame);
    const d = B(document.querySelector("#youtube-dock"));
    const top = Math.max(0, d.top);
    const bottom = Math.min(innerHeight, d.bottom);
    const cut = Math.max(0, top - f.top) + Math.max(0, f.bottom - bottom) + Math.max(0, -f.left) + Math.max(0, f.right - innerWidth);
    const hit = at(f.left + f.width / 2, f.top + Math.min(f.height / 2, Math.max(1, bottom - f.top - 1)));
    return cut > 0.5 ? `${Math.round(cut)}px out of view` : hit !== frame ? `under ${nameOf(hit)}` : null;
  })();
  const paperEl = document.querySelector("#paper-scroll");
  const wave = document.querySelector("#session-wave");
  const pill = [...document.querySelectorAll(".sync-pill")].find(shown);
  const tap = document.querySelector("#sync-tap");
  const status = document.querySelector("#status");
  return {
    vw: innerWidth,
    vh: innerHeight,
    coarse: matchMedia("(pointer: coarse)").matches,
    scroll: [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight],
    sideways,
    rows: rows.length,
    rowTops: rows.map(([t, b]) => [Math.round(t), Math.round(b)]),
    room,
    deckH: Math.round(B(deck).height),
    paper: shown(paperEl) ? Math.round(B(paperEl).height) : null,
    stage: shown(wave) ? Math.round(B(wave).height) : null,
    syncBar: shown(bar) ? Math.round(B(bar).height) : null,
    player,
    playerHidden,
    panel: Math.round(B(document.querySelector(".score-panel")).height),
    // The rest of the screen's height: the top bar, the score's bar and the docks shown.
    heights: Object.fromEntries(
      [["topbar", ".app-shell > .topbar"], ["scoreBar", ".score-bar"], ["ytDock", "#youtube-dock"], ["recDock", "#recording-dock"]]
        .map(([k, sel]) => [k, document.querySelector(sel)])
        .filter(([, e]) => e && shown(e))
        .map(([k, e]) => [k, Math.round(B(e).height)]),
    ),
    timeline: Math.round(B(deck.querySelector(".wave")).width),
    controls: list,
    small,
    smallest: smallest ? `${smallest.id} ${smallest.rw}×${smallest.rh}` : null,
    smallestPx: smallest ? Math.min(smallest.rw, smallest.rh) : null,
    primary: list.filter((c) => primary.includes(c.id)).map((c) => ({ id: c.id, w: c.rw, h: c.rh })),
    covered: list.filter((c) => c.covered && c.id !== "seek").map((c) => `${c.id} under ${c.covered}`),
    off: list.filter((c) => c.off).map((c) => c.id),
    unnamed: list.filter((c) => !c.name).map((c) => c.id),
    cut,
    key: document.querySelector("#transpose-key")?.selectedOptions[0]?.textContent ?? null,
    keyWorst,
    gripOver,
    // A loop's grips: their boxes (on touch screens, their touch areas).
    grips: [...deck.querySelectorAll(".wave > .loop-grip")].filter(shown).map((g) => ({ id: g.id, w: r1(B(g).width), h: r1(B(g).height) })),
    resetName: (() => {
      const r = document.querySelector("#transpose-reset");
      return r && shown(r) ? accName(r) : null;
    })(),
    status: status?.textContent.trim() ?? "",
    pill: pill ? [...pill.querySelectorAll(".sync-pill-long, .sync-pill-short")].filter(shown).map((e) => e.textContent).join("") : null,
    pillName: pill ? accName(pill) : null,
    tap: tap && shown(tap) ? [Math.round(B(tap).width), Math.round(B(tap).height)] : null,
    barOrder: shown(bar) ? order(bar) : null,
    deckOrder: order(deck),
  };
}

// The limits for one measurement; returns what fails.
function limits(m, size, ctx, { syncing = false } = {}) {
  const kind = kindOf(size);
  const fails = [];
  if (m.scroll[0] > 1 || m.scroll[1] > 1) fails.push(`page scrolls ${m.scroll.join("/")}`);
  if (m.sideways > 1) fails.push(`${m.sideways}px wider than its box`);
  if (m.rows > MAX_ROWS[kind]) fails.push(`${m.rows} control rows`);
  if (m.small.length) fails.push(`under 24px: ${m.small.join(", ")}`);
  if (kind === "phone" || kind === "landscape") {
    const under = m.primary.filter((p) => p.w < 44 || p.h < 44);
    if (under.length) fails.push(`primary under 44px: ${under.map((p) => `${p.id} ${p.w}×${p.h}`).join(", ")}`);
  }
  if (m.cut.length) fails.push(`cut: ${m.cut.join("; ")}`);
  // The widest key name any score shows: whole, with no new row, no sideways reach and no taller deck.
  const kw = m.keyWorst;
  if (kw && (!kw.fits || kw.rows > kw.rowsBefore || kw.sideways > 1 || kw.deckGrew > 1))
    fails.push(`widest key name “${kw.widest}” (${kw.px}px): ${[!kw.fits && "cut", kw.rows > kw.rowsBefore && `${kw.rows} rows`, kw.sideways > 1 && `${kw.sideways}px wider`, kw.deckGrew > 1 && `deck ${kw.deckGrew}px taller`].filter(Boolean).join(", ")}`);
  if (m.covered.length) fails.push(`covered: ${m.covered.join(", ")}`);
  if (m.gripOver?.length) fails.push(`a loop grip's box over ${m.gripOver.slice(0, 6).join(", ")}${m.gripOver.length > 6 ? ` and ${m.gripOver.length - 6} more` : ""}`);
  // On touch screens a loop's grips have 44×44px boxes.
  if (m.coarse) {
    const tiny = (m.grips || []).filter((g) => g.w < 43.5 || g.h < 43.5);
    if (tiny.length) fails.push(`grip boxes under 44×44px: ${tiny.map((g) => `${g.id} ${g.w}×${g.h}`).join(", ")}`);
  }
  if (m.off.length) fails.push(`off screen: ${m.off.join(", ")}`);
  if (m.player && (m.player[0] < 200 || m.player[1] < 200)) fails.push(`player ${m.player.join("×")}`);
  if (m.playerHidden && !(ctx.id === "yt-session" && m.vh <= 335)) fails.push(`player ${m.playerHidden}`);
  // On phones and tablets held upright the deck's Tab order is its reading order (rows top to bottom,
  // each left to right), a loop's grips aside (they stand where the loop is).
  if ((kind === "phone" || kind === "tablet") && size[1] > size[0] && m.deckOrder) {
    const keep = (ids) => ids.filter((id) => id !== "loop-a" && id !== "loop-b");
    const [dom, visual] = [keep(m.deckOrder.dom), keep(m.deckOrder.visual)];
    if (dom.join() !== visual.join()) fails.push(`deck Tab order ${dom.join(", ")} reads ${visual.join(", ")}`);
  }
  if (!ctx.session) {
    const least = syncing ? 80 : Math.max(80, Math.round(0.3 * m.vh));
    if (m.paper === null || m.paper < least) fails.push(`score ${m.paper}px (at least ${least})`);
  }
  // A Recording session's waveform (its stage: a tap moves the play head, a drag loops) keeps 80px, as
  // the score does while syncing.
  if (ctx.id === "rec-session" && (m.stage === null || m.stage < 80)) fails.push(`stage ${m.stage}px (at least 80)`);
  if (syncing && m.barOrder && !m.barOrder.same) fails.push(`sync bar Tab order ${m.barOrder.dom.join(", ")} reads ${m.barOrder.visual.join(", ")}`);
  if (syncing && m.tap && m.tap[1] < 44) fails.push(`Tap ${m.tap.join("×")}`);
  return fails;
}

// The known gaps of a measurement: reported as notes, not failed.
function known(m, size, ctx) {
  const gaps = [];
  // A YouTube session 335px tall or less (568×320): the top bar, the session's bar and the deck leave
  // the player 185px.
  if (ctx.id === "yt-session" && kindOf(size) === "landscape" && m.vh <= 335 && m.playerHidden) gaps.push(`player ${m.playerHidden}`);
  return gaps;
}

const line = (m) =>
  `rows ${m.rows} deck ${m.deckH} ${m.paper !== null ? "score " + m.paper : "stage " + m.stage}${m.player ? " player " + m.player.join("×") : ""}${m.syncBar ? " bar " + m.syncBar : ""} smallest ${m.smallest} room ${m.room.join("/")} timeline ${m.timeline}`;

async function measureAll(ctx, state, { syncing = false } = {}) {
  const rows = {};
  for (const size of SIZES) {
    await setSize(size);
    const m = await page.evaluate(probe, { primary: PRIMARY });
    const fails = limits(m, size, ctx, { syncing });
    const label = `${ctx.label}, ${state}, ${sizeName(size)}`;
    report.measured[`${ctx.id}/${state}/${size.join("x")}`] = m;
    rows[size.join("x")] = m;
    check(`${label}: within the deck's limits`, fails.length === 0, fails.length ? { fails, at: line(m) } : line(m));
    const gaps = known(m, size, ctx);
    if (gaps.length) note(`${label}: known gap: ${gaps.join("; ")}`);
    await shot(`${ctx.id}-${state.replace(/\W+/g, "-")}-${size.join("x")}`);
  }
  await setSize(BASE);
  return rows;
}

// The deck's popovers, one at a time: inside the window, clear of the button that opened it, every
// target at least 24px, every label whole.
async function popoversAll(ctx) {
  for (const size of SIZES) {
    await setSize(size);
    await closePopovers();
    const results = {};
    const tryOpen = async (name, click, popSel, openerSel) => {
      try {
        await click();
      } catch (e) {
        results[name] = { open: false, why: String(e.message || e).split("\n")[0] };
        await closePopovers();
        return;
      }
      if (!(await waitFor((s) => document.querySelector(s)?.matches(":popover-open"), popSel, 4000))) {
        results[name] = { open: false, why: "did not open" };
        await closePopovers();
        return;
      }
      await page.waitForTimeout(300);
      results[name] = await page.evaluate(probe, { popover: popSel, opener: openerSel });
      if (name === "Tone" || name === "Speed trainer") await shot(`${ctx.id}-pop-${name.replace(/\W+/g, "-")}-${size.join("x")}`);
      await closePopovers();
    };
    const opts = { timeout: 4000 };
    if (await shown("#volume-btn")) await tryOpen("Volume", () => page.click("#volume-btn", opts), "#volume-pop", "#volume-btn");
    if (await shown("#speed-presets-btn")) await tryOpen("Speed presets", () => page.click("#speed-presets-btn", opts), "#speed-presets", "#speed-presets-btn");
    if ((await shown("#trainer-btn")) || (await shown("#speed-presets-btn")))
      await tryOpen(
        "Speed trainer",
        async () => {
          if (!(await shown("#trainer-btn"))) {
            await page.click("#speed-presets-btn", opts);
            await page.waitForSelector("#trainer-btn", { state: "visible", timeout: 4000 });
          }
          await page.click("#trainer-btn", opts);
        },
        "#trainer-pop",
        (await shown("#trainer-btn")) ? "#trainer-btn" : "#speed-presets-btn",
      );
    if (await shown("#tone-btn")) await tryOpen("Tone", () => page.click("#tone-btn", opts), "#tone-pop", "#tone-btn");
    if (await shown("#tab-options-btn")) await tryOpen("TAB options", () => page.click("#tab-options-btn", opts), "#tab-pop", "#tab-split");
    if (ctx.pill && ctx.synced && (await shown(ctx.pill))) await tryOpen("Sync menu", () => page.click(ctx.pill, opts), "#sync-menu", ctx.pill);
    report.popovers[`${ctx.id}/${size.join("x")}`] = results;
    const fails = Object.entries(results).flatMap(([name, r]) => {
      if (!r.open) return [`${name}: ${r.why || "not open"}`];
      const f = [];
      if (!r.inside) f.push(`${name} outside the window ${r.box.join(",")}`);
      if (r.coversOpener) f.push(`${name} covers its button`);
      if (r.small.length) f.push(`${name} under 24px: ${r.small.join(", ")}`);
      if (r.cut.length) f.push(`${name} cut: ${r.cut.join("; ")}`);
      return f;
    });
    check(
      `${ctx.label}, ${sizeName(size)}: the deck's popovers (${Object.keys(results).join(", ") || "none"}) open inside the window, clear of their buttons, targets ≥24px, labels whole`,
      fails.length === 0,
      fails.length ? fails : Object.fromEntries(Object.entries(results).map(([n, r]) => [n, r.box?.join(",")])),
    );
  }
  await setSize(BASE);
}

// Names and pressed states, at the base size with every state on.
async function namesAt(ctx) {
  await setSize(BASE);
  const m = await page.evaluate(probe, { primary: PRIMARY });
  const toggles = ["loop-toggle", "metro-toggle", "countin-toggle", "tab-toggle", "source-synth", "source-youtube", "source-recording", "wave-zoom"];
  const missing = m.controls.filter((c) => toggles.includes(c.id) && c.pressed !== "true" && c.pressed !== "false").map((c) => c.id);
  check(`${ctx.label}: every control in the deck, the sync bar and the docks has an accessible name; the toggles say whether they are pressed`, m.unnamed.length === 0 && missing.length === 0, {
    unnamed: m.unnamed,
    noPressed: missing,
  });
  if (m.resetName !== null) check(`${ctx.label}: the key's reset is named “Restore original key”`, m.resetName === "Restore original key", m.resetName);
}

// The table for the integration notes: the last state of a context (every state on) and sync mode.
function table(ctx, all, sync) {
  for (const size of SIZES) {
    const m = all?.[size.join("x")];
    const s = sync?.[size.join("x")];
    if (!m) continue;
    report.table.push({
      context: ctx.label,
      size: sizeName(size),
      rows: m.rows,
      deck: m.deckH,
      score: m.paper,
      stage: m.stage,
      smallest: m.smallest,
      room: m.room,
      player: m.player ? m.player.join("×") : null,
      key: m.key,
      status: m.status,
      pill: m.pill,
      sync: s ? { rows: s.rows, deck: s.deckH, score: s.paper, bar: s.syncBar, tap: s.tap?.join("×") ?? null } : null,
    });
  }
}

// One context: its states, each measured at every size, then its popovers and sync mode.
async function runContext(ctx) {
  const t0 = Date.now();
  let last = null;
  for (const state of ctx.states) {
    await setSize(BASE);
    if (state === "transposed") await transpose(ctx);
    else if (state === "TAB on") await tabOn();
    else if (state === "synced") {
      ctx.synced = await quickSync(ctx);
      if (!ctx.synced) {
        skip(`${ctx.label}, synced`, `quick sync did not finish (${await txt("#status")})`);
        continue;
      }
    } else if (state === "loop") await loopOn(ctx);
    else if (state === "trainer on") await trainerOn();
    await blur();
    last = await measureAll(ctx, state);
  }
  await namesAt(ctx);
  await popoversAll(ctx);
  let sync = null;
  if (ctx.synced) {
    await setSize(BASE);
    await blur();
    await page.click(ctx.pill);
    await waitFor(() => document.querySelector("#sync-menu").matches(":popover-open"), null, 4000);
    await page.click("#sync-again");
    if (await waitFor(() => document.body.classList.contains("syncing"), null, 5000)) {
      await page.waitForTimeout(400);
      sync = await measureAll(ctx, "sync mode", { syncing: true });
      await setSize(BASE);
      await page.click("#sync-done");
      await waitFor(() => !document.body.classList.contains("syncing"), null, 5000);
    } else skip(`${ctx.label}, sync mode`, "Sync again did not start sync mode");
  }
  table(ctx, last, sync);
  note(`${ctx.label}: ${Math.round((Date.now() - t0) / 1000)}s`);
}

// ── 1. A Recording session: the click track opened on the demo the app starts with (not chosen) ──
const recSession = { id: "rec-session", label: "Recording session", time: true, session: true, states: ["plain", "transposed", "loop", "trainer on"] };
if (wanted(recSession.id)) {
  await page.setInputFiles("#file", files.session);
  const opened = await waitFor(() => document.querySelector("#recording-dock").dataset.state === "ready" && document.body.classList.contains("scoreless"), null, 30000);
  if (!opened) skip("Recording session", "the audio file did not open as a session");
  else {
    await page.waitForTimeout(600);
    await runContext(recSession);
  }
}

// ── 2. Sounds: the demo chosen in the library ────────────────────────────────────────────────────
const sounds = { id: "sounds", label: "Sounds", states: ["plain", "transposed", "TAB on", "loop", "trainer on"] };
if (wanted(sounds.id) || wanted("recording")) {
  await setSize(BASE);
  await libraryRow("", '#library-list .library-row[data-key="demo"]');
  const opened = await waitFor(() => !document.body.classList.contains("scoreless") && document.querySelector(".engraving-measure"), null, 30000);
  if (!(await pressed("#source-synth"))) await page.click("#source-synth");
  await page.waitForTimeout(800);
  if (!opened) skip("Sounds", "the demo did not open");
  else if (wanted(sounds.id)) await runContext(sounds);
}

// ── 3. Recording: the click track opened on the chosen demo ──────────────────────────────────────
const recording = { id: "recording", label: "Recording", time: true, pill: "#rec-sync", states: ["plain", "transposed", "TAB on", "synced", "loop", "trainer on"] };
if (wanted(recording.id)) {
  await backToPlain();
  await page.setInputFiles("#file", files.score);
  const opened = await waitFor(() => document.querySelector("#recording-dock").dataset.state === "ready" && !document.body.classList.contains("scoreless"), null, 30000);
  if (!opened) skip("Recording", "the audio file did not open on the score");
  else {
    await page.waitForTimeout(600);
    await runContext(recording);
  }
}

// ── 4. YouTube with a score: 52 measures under the name of a known piece, and its closest recording ──
// (A demo song is not looked for on YouTube.)
const youtube = { id: "youtube", label: "YouTube", time: true, pill: "#yt-sync", states: ["plain", "transposed", "TAB on", "synced", "loop", "trainer on"] };
if (wanted(youtube.id)) {
  await backToPlain();
  writeFileSync(files.known, letterNamed("Für Elise", "Ludwig van Beethoven"));
  await page.setInputFiles("#file", files.known);
  const opened = await scoreShown("Für Elise");
  if (await pressed("#tab-toggle")) await page.click("#tab-toggle");
  await page.click("#source-youtube").catch(() => {});
  const ready =
    opened &&
    (await waitFor(() => {
      const d = document.querySelector("#duration").textContent.trim();
      return /^\d+:\d\d$/.test(d) && d !== "0:00" && !document.querySelector("#seek").disabled;
    }, null, 60000));
  if (!ready) skip("YouTube with a score", `no video here (status “${await txt("#status")}”, YouTube “${await txt("#yt-status")}”)`);
  else {
    await page.waitForTimeout(1500);
    await runContext(youtube);
  }
}

// ── 5. A YouTube session: a video link in the chooser ────────────────────────────────────────────
const VIDEO = "jNQXAC9IVRw";
const ytSession = { id: "yt-session", label: "YouTube session", time: true, session: true, states: ["plain", "transposed", "loop", "trainer on"] };
if (wanted(ytSession.id)) {
  await setSize(BASE);
  await closePopovers();
  if (await page.evaluate(() => document.querySelector("#dialog").open)) await page.keyboard.press("Escape");
  const chooser = (await page.evaluate(() => matchMedia("(max-width: 539.98px)").matches)) ? "#open" : "#new-song";
  await page.click(chooser);
  const dialog = await waitFor(() => document.querySelector("#dialog").open && document.querySelector("#new-song-link"), null, 5000);
  if (dialog) {
    await page.fill("#new-song-link", `https://youtu.be/${VIDEO}`);
    await page.press("#new-song-link", "Enter");
  }
  const opened = dialog && (await waitFor(() => document.body.classList.contains("scoreless") && document.body.dataset.session === "youtube", null, 15000));
  const loaded =
    opened &&
    (await waitFor((id) => {
      try {
        return window.YT.get("yt-mount-frame").getVideoData().video_id === id && !document.querySelector("#seek").disabled;
      } catch {
        return false;
      }
    }, VIDEO, 30000));
  if (!loaded) skip("YouTube session", opened ? "YouTube did not load the video here" : "the link did not start a session");
  else {
    await page.waitForTimeout(1500);
    // Paused, so that Loop takes the seconds after the play head.
    if ((await page.getAttribute("#play", "aria-label")) === "Pause") await page.click("#play");
    await page.waitForTimeout(500);
    await runContext(ytSession);
  }
}

check("No page errors", pageErrors.length === 0, pageErrors.slice(0, 5));
// The table, as the integration notes give it.
console.log("\nSize        Context            rows deck score  smallest            player   sync (score/bar/tap)");
for (const r of report.table)
  console.log(
    `${r.size.padEnd(11)} ${r.context.padEnd(18)} ${String(r.rows).padEnd(4)} ${String(r.deck).padEnd(4)} ${String(r.score ?? "-").padEnd(6)} ${String(r.smallest).padEnd(19)} ${String(r.player ?? "-").padEnd(8)} ${r.sync ? `${r.sync.score}/${r.sync.bar}/${r.sync.tap}` : "-"}`,
  );
await finish();
