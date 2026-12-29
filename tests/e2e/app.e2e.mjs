// End-to-end check of the built app in Electron, driven by Playwright (playwright-core).
// Usage, from the project folder, after `npm run build`:
//   node tests/e2e/app.e2e.mjs desktop [outDir]    1440×900 window, mouse
//   node tests/e2e/app.e2e.mjs mobile [outDir]     390×844 viewport, touch emulated
// Screenshots, the test PDFs and report.json go to outDir (default: <temp>/openstand-app-<mode>).
// Every run starts from a fresh Electron profile. APP_DIR may point at another app folder holding
// dist/, desktop/ and package.json; playwright-core and electron always come from this project.
// Steps 8 and 11 search YouTube live and play embedded videos: they need the network, and a slow or
// rate-limited YouTube can fail them. Exits 1 when any check fails.
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, existsSync, statSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { letterNamed, longScore } from "../helpers/practice-scores.mjs";
import { colorScheme } from "./hidden-launch.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const project = process.env.APP_DIR || root;
const require = createRequire(join(root, "package.json"));
const { _electron } = require("playwright-core");
const electronPath = require("electron");

const mode = process.argv[2] || "desktop";
const out = resolve(process.argv[3] || join(tmpdir(), "openstand-app-" + mode));
mkdirSync(out, { recursive: true });
const phone = mode === "mobile";
const report = { mode, checks: [], errors: [] };
const check = (name, pass, detail = "") => {
  report.checks.push({ name, pass: Boolean(pass), detail });
  console.log((pass ? "PASS " : "FAIL ") + name + (detail ? "  — " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : ""));
};

const app = await _electron.launch({
  colorScheme,
  executablePath: electronPath,
  // The tuner listens as soon as it opens: it hears Chromium's fake microphone, not this computer's.
  args: [project, "--user-data-dir=" + mkdtempSync(join(tmpdir(), "openstand-e2e-profile-")), "--autoplay-policy=no-user-gesture-required", "--use-fake-device-for-media-stream"],
  cwd: project,
});
const page = await app.firstWindow();
page.on("console", (m) => { if (m.type() === "error" && !/Permissions policy violation/.test(m.text())) report.errors.push("[console] " + m.text()); });
page.on("pageerror", (e) => report.errors.push("[pageerror] " + e.message));
// Keep the speakers quiet during the run.
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setAudioMuted(true));
let cdp = null;
if (phone) {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(520, 900));
  await page.setViewportSize({ width: 390, height: 844 });
  // A phone: touch input and a coarse primary pointer, as in the Android WebView.
  cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
} else {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 900));
}
await page.waitForSelector(".engraving-measure", { timeout: 40000 });
await page.waitForTimeout(800);

const txt = (sel) => page.evaluate((s) => document.querySelector(s)?.textContent?.trim() ?? null, sel);
const shot = (name) => page.screenshot({ path: join(out, name + ".png") });
// Some controls sit in a popover on smaller screens: the speed presets (behind the gauge button
// below 1360px) and Tuner, Print, Part sounds, Settings and the guide (the top bar's "More" menu under
// 540px).
async function reach(sel, opener) {
  if (!(await page.isVisible(sel))) {
    await page.click(opener);
    await page.waitForSelector(sel, { state: "visible", timeout: 5000 });
  }
  await page.click(sel);
}

// 1. Single-screen layout
// soundsOnlyHidden: while a recording plays, phones (and phones on their side) drop the controls that
// only shape the Sounds playback — Metro, Count-in and the Lead sound (Loop works on every source). They
// must be hidden then, not pushed off screen; every other control must still be on screen.
const SOUNDS_ONLY = ["metro", "countin", "sound"];
async function layoutCheck(label, { soundsOnlyHidden = false } = {}) {
  const m = await page.evaluate(() => {
    const r = (s) => { const e = document.querySelector(s); if (!e || e.hidden || !e.getClientRects().length) return null; const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, height: b.height, width: b.width }; };
    return {
      vw: innerWidth, vh: innerHeight,
      scrollW: document.documentElement.scrollWidth, scrollH: document.documentElement.scrollHeight,
      paper: r("#paper-scroll"), deck: r(".practice-deck"), topbar: r(".topbar"),
      play: r("#play"), loop: r("#loop-toggle"), metro: r("#metro-toggle"), countin: r("#countin-toggle"),
      sound: r("#sound"), view: r("#inst-view"), tempo: r("#tempo-input"), key: r("#transpose-key"),
      synth: r("#source-synth"), youtube: r("#source-youtube"),
    };
  });
  const controls = ["play", "loop", "metro", "countin", "sound", "view", "tempo", "key", "synth", "youtube"].filter((c) => !(soundsOnlyHidden && SOUNDS_ONLY.includes(c)));
  const offscreen = controls.filter((c) => !m[c] || m[c].bottom > m.vh + 0.5 || m[c].right > m.vw + 0.5 || m[c].left < -0.5 || m[c].top < -0.5);
  check(`${label}: no page scroll (single screen)`, m.scrollW <= m.vw + 1 && m.scrollH <= m.vh + 1, { scrollW: m.scrollW, scrollH: m.scrollH, vw: m.vw, vh: m.vh });
  check(`${label}: every practice control visible without tabs`, offscreen.length === 0, offscreen.length ? offscreen : "all " + controls.length + " visible");
  if (soundsOnlyHidden) {
    const shownAnyway = SOUNDS_ONLY.filter((c) => m[c]);
    check(`${label}: Sounds-only controls (Metro, Count-in, Lead sound) give their room to the score`, shownAnyway.length === 0, shownAnyway.length ? shownAnyway : "hidden");
  }
  check(`${label}: sheet music gets the largest share of the screen`, m.paper && m.paper.height >= m.vh * (phone ? 0.42 : 0.6), { paper: Math.round(m.paper?.height), vh: m.vh });
  check(`${label}: deck sits below the score`, m.deck && m.paper && m.deck.top >= m.paper.bottom - 1);
  return m;
}
await layoutCheck("demo");
await shot("01-demo");
check("Metronome starts off", (await page.getAttribute("#metro-toggle", "aria-pressed")) === "false");
check("Loop starts off", (await page.getAttribute("#loop-toggle", "aria-pressed")) === "false");

// Opens a made-up score with the file picker.
async function openScoreFile(name, xml, title) {
  writeFileSync(join(out, name), xml);
  await page.setInputFiles("#file", join(out, name));
  await page.waitForFunction((t) => document.querySelector("#song")?.textContent.includes(t) || document.querySelector("#dialog")?.open, title, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(700);
}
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

// 2. Part routing on Letter from the Island (Voice | Piano | Piano)
await openLibrary("Letter from the Island", "Letter");
async function mixerState() {
  await reach("#mixer", "#more-btn");
  await page.waitForSelector("#dialog[open] select[data-part-id]", { timeout: 10000 });
  const state = await page.evaluate(() => ({
    parts: [...document.querySelectorAll("#dialog select[data-part-id]")].map((s) => ({ id: s.dataset.partId, label: s.getAttribute("aria-label"), value: s.value })),
    vocal: document.querySelector("#dialog select:not([data-part-id])")?.value ?? null,
  }));
  return state;
}
let mix = await mixerState();
check("Mixer lists vocal + split piano staves", mix.parts.length === 3, mix.parts.map((p) => p.label + "=" + p.value).join(", "));
check("Treble piano staff is labelled as the Lead", /Treble \(Lead\)/.test(mix.parts[1]?.label || ""), mix.parts[1]?.label);
await page.keyboard.press("Escape");
await page.selectOption("#sound", "bouzouki");
mix = await mixerState();
check("Lead sound = Bouzouki plays the Piano · Treble staff (P2)", mix.parts[1]?.value === "bouzouki" && mix.parts[2]?.value !== "bouzouki" && mix.parts[0]?.value !== "bouzouki", mix.parts.map((p) => p.id + "=" + p.value).join(", "));
// Vocal staff sound → Accordion, then back to Vocal
const vocalSelect = await page.$("#dialog select:not([data-part-id])");
if (vocalSelect) {
  await vocalSelect.selectOption("accordion");
  await page.waitForTimeout(200);
  const p1 = await page.$eval('#dialog select[data-part-id="P1"]', (s) => s.value).catch(() => null);
  check("Vocal staff switches to Accordion", p1 === "accordion", "P1=" + p1);
  await vocalSelect.selectOption("vocal");
  await page.waitForTimeout(200);
  const p1b = await page.$eval('#dialog select[data-part-id="P1"]', (s) => s.value).catch(() => null);
  check("Vocal staff switches back to Vocal", p1b === "vocal", "P1=" + p1b);
} else check("Mixer has a vocal staff sound selector", false);
await page.keyboard.press("Escape");
await shot("02-letter");
await layoutCheck("letter");

// 3. Tap to seek, loop toggle, drag the loop handle
const measures = await page.$$(".engraving-measure");
await measures[2].click();
await page.waitForTimeout(300);
check("Tapping measure 3 seeks there", /\b3\b/.test((await txt("#bar-label")) || ""), await txt("#bar-label"));
await page.click("#loop-toggle");
await page.waitForTimeout(300);
const handles = await page.$$eval(".loop-handle", (hs) => hs.map((h) => !h.hidden && h.getBoundingClientRect().width > 0));
check("Loop shows both drag handles on the score", handles.length === 2 && handles.every(Boolean), handles);
const loopBefore = await txt(".loop-pill-text");
const end = await page.$(".loop-handle-end");
const target = await measures[5].boundingBox();
const eb = await end.boundingBox();
if (phone) {
  check("Phone reports a coarse (touch) pointer", await page.evaluate(() => matchMedia("(pointer: coarse)").matches));
  // A finger swipe along the handle's line scrolls the score and leaves the loop alone.
  const scroll0 = await page.evaluate(() => document.querySelector("#paper-scroll").scrollTop);
  const mid = [eb.x + eb.width / 2, eb.y + eb.height / 2];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: mid[0], y: mid[1] }] });
  for (let i = 1; i <= 10; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: mid[0], y: mid[1] - i * 14 }] });
    await page.waitForTimeout(16);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(500);
  const swipe = await page.evaluate(() => ({ scroll: document.querySelector("#paper-scroll").scrollTop, loop: document.querySelector(".loop-pill-text")?.textContent }));
  check("Swiping along the loop line scrolls instead of resizing", swipe.scroll > scroll0 + 40 && swipe.loop === loopBefore, { scroll0, ...swipe });
  await page.evaluate((top) => { document.querySelector("#paper-scroll").scrollTop = top; }, scroll0);
  await page.waitForTimeout(300);
  // A real finger drag on the end handle's knob (at its bottom).
  const knob = await (await page.$(".loop-handle-end")).boundingBox();
  const [x0, y0, x1, y1] = [knob.x + knob.width / 2, knob.y + knob.height - 8, target.x + target.width / 2, target.y + target.height / 2];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y: y0 }] });
  for (let i = 1; i <= 10; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 + ((x1 - x0) * i) / 10, y: y0 + ((y1 - y0) * i) / 10 }] });
    await page.waitForTimeout(16);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
} else {
  await page.mouse.move(eb.x + eb.width / 2, eb.y + eb.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 12 });
  await page.mouse.up();
}
await page.waitForTimeout(300);
const loopAfter = await txt(".loop-pill-text");
const loopEnd = Number((loopAfter || "").match(/(\d+)\s*$/)?.[1]);
check("Dragging the end handle resizes the loop", loopAfter !== loopBefore && loopEnd >= 6, { before: loopBefore, after: loopAfter });
await shot("03-loop");
await page.click("#loop-toggle");

// 4. Visualizers
for (const view of ["tetrachordo", "trichordo", "guitar", "piano"]) {
  await page.selectOption("#inst-view", view);
  await page.waitForTimeout(250);
  const dock = await page.evaluate(() => {
    const d = document.querySelector("#instrument-dock");
    const b = d.getBoundingClientRect();
    return { hidden: d.hidden, h: Math.round(b.height), kids: d.querySelectorAll(".fret-cell, [class*=\"key\"], svg, canvas").length, overflow: document.documentElement.scrollHeight > innerHeight + 1 };
  });
  check(`Visualizer ${view} docks below the score`, !dock.hidden && dock.h > 30 && dock.kids > 0 && !dock.overflow, dock);
  if (view === "tetrachordo") await shot("04-visualizer-tetrachordo");
}
await page.selectOption("#inst-view", "off");

// 5. 9/8 count-in counts 7, 8, 9
await openLibrary("Nine Lanterns", "Lanterns");
check("9/8 score loaded", (await txt("#meter")) === "9/8", await txt("#meter"));
if ((await page.getAttribute("#countin-toggle", "aria-pressed")) !== "true") await page.click("#countin-toggle");
await page.evaluate(() => {
  window.__counts = [];
  const n = document.querySelector("#count-number");
  new MutationObserver(() => {
    const overlay = document.querySelector("#count-overlay");
    if (!overlay.hidden && window.__counts.at(-1) !== n.textContent) window.__counts.push(n.textContent);
  }).observe(n, { childList: true, characterData: true, subtree: true });
  new MutationObserver(() => {
    const overlay = document.querySelector("#count-overlay");
    if (!overlay.hidden && window.__counts.at(-1) !== n.textContent) window.__counts.push(n.textContent);
  }).observe(document.querySelector("#count-overlay"), { attributes: true });
});
await page.click("#play");
await page.waitForTimeout(3500);
const counts = await page.evaluate(() => window.__counts);
check("Count-in on 9/8 shows 7, 8, 9", counts.join(",") === "7,8,9", counts);
await page.click("#play");
await page.click("#countin-toggle");

// 6. Tuner
await reach("#tuner-btn", "#more-btn");
await page.waitForSelector("#dialog[open]", { timeout: 10000 });
const tuner = await page.evaluate(() => ({
  presets: [...document.querySelectorAll("#dialog select option")].map((o) => o.textContent.trim()),
  refs: [...document.querySelectorAll("#dialog button")].map((b) => b.textContent.trim()).filter(Boolean),
}));
check("Tuner offers bouzouki 4-course C-F-A-D and 3-course D-A-D presets", tuner.presets.some((p) => /4/.test(p) && /C/.test(p)) && tuner.presets.some((p) => /3/.test(p) && /D/.test(p)), tuner.presets);
check("Tuner offers baglamas, guitar, violin and bass presets", ["aglama", "uitar", "iolin", "ass"].every((w) => tuner.presets.some((p) => p.includes(w))), tuner.presets);
// No microphone button: the tuner listens as soon as it opens (here to Chromium's fake microphone, which
// beeps): it says it listens, asks for a note, or reads one. A message about the microphone fails this.
const listening = await page
  .waitForFunction(() => {
    const status = document.querySelector("#tuner-status")?.textContent.trim() || "";
    return document.querySelector("#tuner-retry")?.hidden === true && /^(Listening…|Play (a|an open) |In tune|Flat|Sharp)/.test(status);
  }, null, { timeout: 10000 })
  .then(() => true, () => false);
const mic = await page.evaluate(() => ({
  button: Boolean(document.querySelector("#tuner-mic")),
  retry: document.querySelector("#tuner-retry")?.hidden === false,
  status: document.querySelector("#tuner-status")?.textContent.trim(),
}));
check("The tuner listens as soon as it opens, with no microphone button", listening && !mic.button && !mic.retry, mic);
await shot("05-tuner");
await page.keyboard.press("Escape");

// 6b. Beamed quarter-note tuplets used to stop OSMD with "Beams can only be applied to notes shorter than
// a quarter note" (src/score/beam-guard.js): a score of 224 measures with triplets and septuplets opens.
{
  await openScoreFile("beamed-quarters.musicxml", longScore("Beams over quarters"), "Beams over quarters");
  const long = await page.evaluate(() => ({
    song: document.querySelector("#song")?.textContent.trim(),
    measures: document.querySelectorAll(".engraving-measure").length,
    error: document.querySelector("#dialog")?.open ? document.querySelector("#dialog-title")?.textContent + ": " + document.querySelector("#dialog-content")?.textContent.slice(0, 120) : null,
  }));
  check("A score with beamed quarter-note tuplets opens with all its 224 measures", long.song === "Beams over quarters" && long.measures === 224 && !long.error, long);
  if (long.error) await page.keyboard.press("Escape");
}

// 6c. Part routing on a song whose Lead is the vocal staff (Low Tide: Voice over a bass-clef piano). The
// Lead control shows a Voice tag, and a pick there (Muted, to silence the singer) is for this song only:
// the Lead sound saved on Letter from the Island in step 2 (Bouzouki) stays, in storage and on the next song.
{
  await openLibrary("Low Tide", "Tide");
  const tag = await page.evaluate(() => {
    const wrap = document.querySelector("#sound").parentElement;
    const after = getComputedStyle(wrap, "::after");
    return { plays: wrap.dataset.plays || null, shown: after.content !== "none" && after.position === "absolute", label: document.querySelector("#sound").getAttribute("aria-label") };
  });
  check("Vocal-Lead song: the Lead control shows a Voice tag and its label names the vocal staff", tag.plays === "Voice" && tag.shown && /vocal staff/.test(tag.label || ""), tag);
  await shot("06c-vocal-lead");
  await page.selectOption("#sound", "muted");
  const voiceMix = await mixerState();
  await page.keyboard.press("Escape");
  const stored = await page.evaluate(() => localStorage.getItem("openstand-lead-sound"));
  check("Vocal-Lead song: Lead = Muted silences the singer and keeps the saved Lead sound (Bouzouki)", voiceMix.parts[0]?.value === "" && stored === "bouzouki", { parts: voiceMix.parts.map((p) => p.label + "=" + (p.value || "muted")), stored });
  await openLibrary("Letter from the Island", "Letter");
  const nextMix = await mixerState();
  await page.keyboard.press("Escape");
  const nextTag = await page.evaluate(() => document.querySelector("#sound").parentElement.dataset.plays || null);
  check("Next song: the treble staff gets the saved Lead sound (Bouzouki), the singer plays Vocal, no Voice tag", nextMix.parts[1]?.value === "bouzouki" && nextMix.parts[0]?.value === "vocal" && nextTag === null, { parts: nextMix.parts.map((p) => p.label + "=" + (p.value || "muted")), nextTag });
}

// 7. Print / Save as PDF with transposition
await openLibrary("Letter from the Island", "Letter");
await page.click("#transpose-up");
await page.click("#transpose-up");
await page.waitForTimeout(1500);
const pdfPath = join(out, "letter-transposed.pdf");
rmSync(pdfPath, { force: true }); // one left by an earlier run into this outDir would end the wait below at once
await app.evaluate(({ dialog }, file) => {
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
}, pdfPath);
await reach("#print-btn", "#more-btn");
await page.waitForSelector("#dialog[open]", { timeout: 10000 });
const saveBtn = await page.$("#dialog button:has-text('Save as PDF')");
if (saveBtn) {
  await saveBtn.click();
  for (let i = 0; i < 60 && !existsSync(pdfPath); i++) await page.waitForTimeout(500);
  await page.waitForTimeout(800);
  const ok = existsSync(pdfPath) && statSync(pdfPath).size > 5000;
  const bytes = ok ? readFileSync(pdfPath, "latin1") : "";
  const pages = (bytes.match(/\/Type\s*\/Page\b/g) || []).length;
  check("Save as PDF writes the score", ok, ok ? `${statSync(pdfPath).size} bytes, ${pages} page(s)` : "no file");
  report.pdf = { path: pdfPath, pages };
} else check("Print dialog offers Save as PDF", false);
// The paged print copy stays ready for the next print (Android lays its print job out after the call
// returns) and is dropped as soon as the score or its key changes.
const printLeft = await page.evaluate(() => ({
  ready: document.body.classList.contains("print-ready"),
  pages: document.querySelectorAll(".print-score .print-page").length,
  subtitle: [...document.querySelectorAll("#openstand-print-page-1 svg text")].map((t) => t.textContent).find((t) => t.includes("Transposed")) || null,
}));
check("PDF has one page per print page (3), and the transposition with both keys follows the song's subtitle", report.pdf?.pages === 3 && printLeft.ready && printLeft.pages === 3 && printLeft.subtitle === "Ballad in A minor, for voice and piano  ·  Transposed +2 semitones (A minor → B minor)", { pdfPages: report.pdf?.pages, ...printLeft });
// 7b. A print locks the score until the platform is done with its pages: Transpose pressed right after
// Save as PDF, while the Save dialog is still open (it answers after 2.5 s), is refused, so the PDF is
// the paged copy (print-ready at beforeprint) and the toast counts the pages in the file.
{
  const racePath = join(out, "letter-race.pdf");
  rmSync(racePath, { force: true });
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      return { canceled: false, filePath: file };
    };
  }, racePath);
  await page.evaluate(() => {
    window.__printed = [];
    window.__toasts = [];
    addEventListener("beforeprint", () => window.__printed.push({
      ready: document.body.classList.contains("print-ready"),
      pages: document.querySelectorAll(".print-score .print-page").length,
      key: document.querySelector("#key")?.textContent.trim(),
    }));
    const toast = document.querySelector("#toast");
    new MutationObserver(() => {
      const s = toast.textContent.trim();
      if (s && window.__toasts.at(-1) !== s) window.__toasts.push(s);
    }).observe(toast, { childList: true, characterData: true, subtree: true });
  });
  const keyBefore = await txt("#key");
  await reach("#print-btn", "#more-btn");
  await page.waitForSelector("#dialog[open] .print-options", { timeout: 10000 });
  await page.evaluate(() => {
    [...document.querySelectorAll("#dialog button")].find((b) => b.textContent.includes("Save as PDF")).click();
    document.querySelector("#transpose-up").click();
  });
  for (let i = 0; i < 60 && !(existsSync(racePath) && statSync(racePath).size > 5000); i++) await page.waitForTimeout(500);
  await page.waitForTimeout(800);
  const race = await page.evaluate(() => ({
    printed: window.__printed,
    toasts: window.__toasts,
    key: document.querySelector("#key")?.textContent.trim(),
    menu: document.querySelector("#transpose-key")?.selectedOptions[0]?.textContent,
  }));
  const racePages = existsSync(racePath) ? (readFileSync(racePath, "latin1").match(/\/Type\s*\/Page\b/g) || []).length : 0;
  const printed = race.printed[0] || {};
  check("Transpose pressed while the Save dialog is open is refused: the PDF is the paged copy and the toast counts its pages",
    race.printed.length === 1 && printed.ready && printed.pages === racePages && racePages === 3 && race.key === keyBefore && /\+2/.test(race.menu || "") &&
      race.toasts.includes("Wait for the print to finish.") && race.toasts.includes(`Saved ${racePages}-page PDF`),
    { racePages, keyBefore, ...race });
}
await page.click("#transpose-reset").catch(() => {});
await page.waitForTimeout(800);
const printAfter = await page.evaluate(() => ({ ready: document.body.classList.contains("print-ready"), host: Boolean(document.querySelector(".print-score")) }));
check("Changing the key drops the prepared print pages", !printAfter.ready && !printAfter.host, printAfter);

// 8. YouTube source. A demo song is not looked for on YouTube, so this is a file: the same 52 measures under
// the name of a piece with many recordings.
await openScoreFile("known-piece.musicxml", letterNamed("Für Elise", "Ludwig van Beethoven"), "Für Elise");
// The video the embedded player has loaded, from the IFrame API: the iframe's src keeps the first id,
// so it can't tell whether a later pick reached the player.
const playerVideoId = () => page.evaluate(() => { try { return window.YT.get("yt-mount-frame").getVideoData().video_id || null; } catch { return null; } });
const untilPlayerVideo = (id, timeout = 20000) => page.waitForFunction((v) => { try { return window.YT.get("yt-mount-frame").getVideoData().video_id === v; } catch { return false; } }, id, { timeout }).then(() => true, () => false);
await page.click("#source-youtube");
await page.waitForFunction(() => { const s = document.querySelector("#yt-candidates"); return s && !s.disabled && s.options.length > 1; }, null, { timeout: 30000 }).catch(() => {});
const yt = await page.evaluate(() => ({
  options: [...document.querySelectorAll("#yt-candidates option")].map((o) => o.textContent.slice(0, 70)),
  value: document.querySelector("#yt-candidates")?.value,
  iframe: document.querySelector("#yt-mount iframe")?.src || "",
}));
check("YouTube auto-search lists recordings for title + composer", yt.options.length > 1, yt.options.slice(0, 3));
await page.waitForFunction(() => /embed\//.test(document.querySelector("#yt-mount iframe")?.src || ""), null, { timeout: 30000 }).catch(() => {});
const first = await page.evaluate(() => document.querySelector("#yt-mount iframe")?.src || "");
check("Closest match is loaded in the player", first.includes(yt.value), first.slice(0, 90));
await shot("06-youtube");
const second = await page.evaluate(() => [...document.querySelectorAll("#yt-candidates option")].find((o, i) => i > 0 && !o.disabled)?.value);
if (second) {
  await page.selectOption("#yt-candidates", second);
  await untilPlayerVideo(second);
  const now = { player: await playerVideoId(), listed: await page.evaluate(() => document.querySelector("#yt-candidates").value) };
  check("Picking another recording switches the video (the player's own video id)", now.player === second && now.listed === second, { second, ...now });
}
await reach("[data-speed='75']", "#speed-presets-btn");
await page.waitForTimeout(1500);
check("YouTube speed follows the 75% tempo chip", /75%/.test((await txt("#yt-status")) || ""), await txt("#yt-status"));
await page.click("#play");
await page.waitForTimeout(6000);
const elapsed = await txt("#elapsed");
check("YouTube recording plays from the deck's Play button", elapsed && elapsed !== "0:00", elapsed);
await page.click("#play");
await reach("[data-speed='100']", "#speed-presets-btn");
await layoutCheck("youtube", { soundsOnlyHidden: phone });
await shot("07-youtube-playing");
if (phone) {
  // A phone on its side (592×336): the player is a side panel at the IFrame API's 200×200 minimum, in
  // full view and not covered, and the whole deck stays on screen below the score.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(592, 336));
  await page.setViewportSize({ width: 592, height: 336 });
  await page.waitForTimeout(900);
  await layoutCheck("youtube, phone on its side 592×336", { soundsOnlyHidden: true });
  const player = await page.evaluate(() => {
    const f = document.querySelector("#yt-mount iframe");
    if (!f || !f.getClientRects().length) return null;
    const b = f.getBoundingClientRect();
    const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    const round = (v) => Math.round(v * 10) / 10;
    return { w: round(b.width), h: round(b.height), top: round(b.top), bottom: round(b.bottom), left: round(b.left), right: round(b.right), vw: innerWidth, vh: innerHeight, uncovered: hit === f };
  });
  check("592×336: the YouTube player is at least 200×200, in full view and uncovered",
    player && player.w >= 200 && player.h >= 200 && player.top >= -0.5 && player.left >= -0.5 && player.bottom <= player.vh + 0.5 && player.right <= player.vw + 0.5 && player.uncovered, player);
  // No room under the player at this height: the recording's menu and Search sit beside it, in view
  // and tappable without scrolling the panel.
  const menu = await page.evaluate(() => ["yt-candidates", "yt-pick"].map((id) => {
    const e = document.getElementById(id);
    const panel = document.getElementById("youtube-dock").getBoundingClientRect();
    if (!e || !e.getClientRects().length) return { id, shown: false };
    const b = e.getBoundingClientRect();
    const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return { id, w: Math.round(b.width), h: Math.round(b.height), inView: b.top >= panel.top - 0.5 && b.bottom <= Math.min(panel.bottom, innerHeight) + 0.5 && b.right <= innerWidth + 0.5, tappable: Boolean(hit && (hit === e || e.contains(hit) || hit.closest(".yt-choice")?.contains(e))) };
  }));
  check("592×336: the recording menu and Search are beside the player, in view and tappable", menu.every((m) => m.inView && m.tappable && m.w >= 32 && m.h >= 32), menu);
  await shot("07b-youtube-on-its-side");
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(520, 900));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(900);
}
// A recording cannot jump to bars: → jumps 5 s in the video and Next only shows a hint,
// and the score stays where the reader scrolled it instead of jumping to the Sounds cursor.
{
  await page.evaluate(() => {
    const s = document.querySelector("#paper-scroll");
    const c = document.querySelector(".engraving-cursor:not([hidden])");
    const cursorY = c ? c.getBoundingClientRect().top - s.getBoundingClientRect().top + s.scrollTop : 0;
    s.scrollTop = cursorY > s.scrollHeight / 2 ? 0 : s.scrollHeight; // the half away from the cursor
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  });
  await page.waitForTimeout(300);
  const where = () => page.evaluate(() => ({ top: Math.round(document.querySelector("#paper-scroll").scrollTop), cursor: document.querySelector(".engraving-measure.at-cursor")?.dataset.index ?? null, toast: document.querySelector("#toast").textContent, time: Number(document.querySelector("#seek").value) }));
  const before = await where();
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(800);
  const afterKey = await where();
  await page.click("#next");
  await page.waitForTimeout(800);
  const afterNext = await where();
  const jumped = afterKey.time - before.time;
  check("YouTube mode: → jumps 5 s in the video, Next shows a hint, and both leave the score where it was scrolled",
    afterKey.top === before.top && afterNext.top === before.top && afterNext.cursor === before.cursor && jumped >= 4.5 && jumped <= 7 && /Sounds/.test(afterNext.toast),
    { before: before.top, afterKey: afterKey.top, afterNext: afterNext.top, cursor: [before.cursor, afterNext.cursor], jumped, toast: afterNext.toast });
}
// Measure loops are a Sounds feature: a double-tap on a measure while YouTube plays must not set a
// Sounds loop (YouTube loops seconds, with A and B on its timeline), so none is waiting back on Sounds.
{
  // The score cursor stays at the Sounds position while YouTube plays.
  const cursorAt = () => page.evaluate(() => document.querySelector(".engraving-measure.at-cursor")?.dataset.index ?? null);
  const cursorBefore = await cursorAt();
  const target = cursorBefore === "4" ? 6 : 4;
  const at = await page.evaluate((i) => {
    const m = document.querySelector(`.engraving-measure[data-index='${i}']`);
    m.scrollIntoView({ block: "center" });
    const b = m.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  }, target);
  await page.mouse.dblclick(at.x, at.y);
  await page.waitForTimeout(400);
  const inYouTube = await page.evaluate(() => ({ loop: document.querySelector("#loop-toggle").getAttribute("aria-pressed"), label: document.querySelector("#loop-btn-label").textContent, toast: document.querySelector("#toast").textContent }));
  await page.click("#source-synth");
  await page.waitForTimeout(400);
  const back = await page.evaluate(() => ({ loop: document.querySelector("#loop-toggle").getAttribute("aria-pressed"), inLoop: document.querySelectorAll(".engraving-measure.in-loop").length }));
  back.cursor = await cursorAt();
  check("YouTube mode: a double-tap on a measure sets no hidden loop (Loop still off back on Sounds)",
    inYouTube.loop === "false" && inYouTube.label === "Loop" && /Sounds/.test(inYouTube.toast) && back.loop === "false" && back.inLoop === 0 && back.cursor === cursorBefore,
    { target, cursorBefore, inYouTube, back });
}
// Back on Sounds the Sounds-only controls are back on the deck, enabled (phones hid them for the recording).
{
  const ids = ["loop-toggle", "metro-toggle", "countin-toggle", "sound"];
  const state = await page.evaluate((list) => list.map((id) => {
    const e = document.getElementById(id);
    const b = e.getBoundingClientRect();
    return { id, shown: e.getClientRects().length > 0 && b.bottom <= innerHeight + 0.5 && b.right <= innerWidth + 0.5, disabled: e.disabled };
  }), ids);
  const missing = state.filter((s) => !s.shown || s.disabled);
  check("Back on Sounds: Loop, Metro, Count-in and the Lead sound are on the deck and enabled", missing.length === 0, missing.length ? missing : "all " + ids.length);
}

// 9. Keyboard, scroll and zoom
await page.waitForTimeout(500);
const keyState = () => page.evaluate(() => {
  const sc = document.querySelector("#paper-scroll").getBoundingClientRect();
  const c = document.querySelector(".engraving-cursor:not([hidden])")?.getBoundingClientRect();
  return {
    play: document.querySelector("#play").getAttribute("aria-label"),
    loop: document.querySelector("#loop-toggle").getAttribute("aria-pressed"),
    bar: Number(document.querySelector("#bar-label").textContent.match(/Bar (\d+)/)?.[1]),
    active: document.activeElement === document.body ? "BODY" : document.activeElement.id || document.activeElement.className,
    inView: Boolean(c && c.top >= sc.top - 1 && c.bottom <= sc.bottom + 1),
    zoom: document.querySelector("#zoom").textContent,
  };
});
await page.click("#loop-toggle");
const k1 = await keyState();
await page.keyboard.press("Space");
await page.waitForTimeout(900);
const k2 = await keyState();
await page.keyboard.press("Space");
await page.waitForTimeout(400);
const k3 = await keyState();
await page.keyboard.press("ArrowRight");
await page.waitForTimeout(400);
const k4 = await keyState();
check("Space plays and pauses after a mouse press on Loop (no focus left on it); → steps a measure", k1.active === "BODY" && k1.loop === "true" && k2.play === "Pause" && k2.loop === "true" && k3.play === "Play" && k4.bar === k3.bar + 1, { k1, k2: k2.play, k3: k3.play, bars: [k3.bar, k4.bar] });
await page.evaluate(() => { const l = document.querySelector("#loop-toggle"); if (l.getAttribute("aria-pressed") === "true") l.click(); document.querySelector("#paper-scroll").scrollTop = 0; });
await page.click(".engraving-measure[data-index='0']");
const follow = [];
for (let i = 0; i < 12; i++) {
  await page.click("#next");
  await page.waitForTimeout(500);
  follow.push((await keyState()).inView);
}
const k5 = await keyState();
check("Next while paused keeps the cursor on screen", follow.every(Boolean) && k5.bar === 13, { bar: k5.bar, inView: follow.join("") });
const zooms = [];
for (const id of ["zoom-out", "zoom-out", "zoom-out", "zoom-out", "zoom-out", "zoom-in", "zoom-in", "zoom-in", "zoom-in"]) {
  if (!(await page.$eval("#" + id, (b) => b.disabled))) await page.click("#" + id);
  await page.waitForTimeout(200);
  zooms.push(parseInt((await keyState()).zoom));
}
check("Zoom −/+ moves on a 10% grid (60% floor) and gets back to 100%", zooms.join() === "90,80,70,60,60,70,80,90,100", zooms.join(" "));

// 10. Deck layout: control rows and score share, the toast above the deck, and on a
// phone the volume popover and focus mode. Runs last: #reset restores the practice settings.
{
  const shown = (sel) => page.evaluate((s) => { const e = document.querySelector(s); return Boolean(e && e.getClientRects().length && getComputedStyle(e).visibility !== "hidden"); }, sel);
  const deck = await page.evaluate(() => {
    const visible = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
    const spans = [...document.querySelectorAll(".deck-controls button, .deck-controls select, .deck-controls input:not([type=range])")]
      .filter(visible).map((e) => { const b = e.getBoundingClientRect(); return [b.top, b.bottom]; }).sort((a, b) => a[0] - b[0]);
    const rows = [];
    for (const [t, b] of spans) { const last = rows.at(-1); if (last && t < last[1] - 4) last[1] = Math.max(last[1], b); else rows.push([t, b]); }
    const paper = document.querySelector("#paper-scroll").getBoundingClientRect().height;
    return { rows: rows.length, deckHeight: Math.round(document.querySelector(".practice-deck").getBoundingClientRect().height), share: Math.round((paper / innerHeight) * 1000) / 10 };
  });
  check(phone ? "Phone deck: at most 3 control rows and at least 72% of the screen for the score" : "Desktop deck: one control row under the timeline, at most 100px tall", phone ? deck.rows <= 3 && deck.share >= 72 : deck.rows === 1 && deck.deckHeight <= 100, deck);
  await page.click("#reset");
  await page.waitForTimeout(300);
  const toast = await page.evaluate(() => {
    const t = document.querySelector("#toast").getBoundingClientRect();
    return { text: document.querySelector("#toast").textContent, bottom: Math.round(t.bottom), deckTop: Math.round(document.querySelector(".practice-deck").getBoundingClientRect().top), pointerEvents: getComputedStyle(document.querySelector("#toast")).pointerEvents };
  });
  check("Toast floats above the deck and lets taps through", toast.text && toast.bottom <= toast.deckTop && toast.pointerEvents === "none", toast);
  // Android's Back, which the Android app hands to the page (window.openstandBack): it closes one thing at
  // a time, and leaves the app only when nothing is open.
  const openNow = () => page.evaluate(() => [
    document.querySelector(":popover-open") && "popover",
    document.querySelector(".tuner-meter.full") && "full screen",
    document.querySelector("#dialog").open && "dialog",
    document.querySelector("#room").hidden && "library",
    document.body.classList.contains("focus-mode") && "focus mode",
  ].filter(Boolean).join(" in ") || "nothing");
  const backs = [];
  const back = async () => {
    const before = await openNow();
    const closed = await page.evaluate(() => window.openstandBack());
    await page.waitForTimeout(200);
    backs.push(`${before} → ${closed ? await openNow() : "leaves the app"}`);
  };
  await back();
  await page.evaluate(() => document.querySelector("#speed-presets").showPopover());
  await back();
  await reach("#tuner-btn", "#more-btn");
  await page.click("#tuner-full");
  for (let i = 0; i < 3; i++) await back();
  await page.click("#nav-library");
  await back();
  await page.click("#focus");
  await back();
  await back();
  check(
    "Android's Back closes one thing at a time, and leaves the app only when nothing is open",
    backs.join(", ") === "nothing → leaves the app, popover → nothing, full screen in dialog → dialog, dialog → nothing, nothing → leaves the app, library → nothing, focus mode → nothing, nothing → leaves the app",
    backs,
  );
  if (phone) {
    await page.click("#volume-btn");
    await page.waitForSelector("#volume", { state: "visible", timeout: 5000 }).catch(() => {});
    const slider = await page.$("#volume");
    const box = (await shown("#volume")) ? await slider.boundingBox() : null;
    if (box) await page.mouse.click(box.x + box.width * 0.25, box.y + box.height / 2);
    await page.waitForTimeout(200);
    const vol = { value: Number(await page.inputValue("#volume")), title: await page.getAttribute("#volume-btn", "title") };
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    check("Phone volume popover sets the level from the speaker button", box && vol.value > 5 && vol.value < 50 && vol.title.includes(String(vol.value)) && !(await shown("#volume")), vol);
    await page.click("#focus");
    await page.waitForTimeout(400);
    const focused = await page.evaluate(() => ({
      tempo: document.querySelector("#tempo-input").getClientRects().length > 0,
      play: document.querySelector("#play").getClientRects().length > 0,
      exit: Math.round(document.querySelector("#focus-exit").getBoundingClientRect().height),
      share: Math.round((document.querySelector("#paper-scroll").getBoundingClientRect().height / innerHeight) * 100),
    }));
    if (focused.exit) await page.click("#focus-exit");
    await page.waitForTimeout(300);
    const after = await page.evaluate(() => ({ on: document.body.classList.contains("focus-mode"), tempo: document.querySelector("#tempo-input").getClientRects().length > 0 }));
    check("Phone focus mode keeps only the transport and timeline; a 36px Exit restores the deck", !focused.tempo && focused.play && focused.exit >= 36 && focused.share >= 85 && !after.on && after.tempo, { ...focused, after });
    // A transposed score on a phone on its side: the key gets its "0" reset button; the sources sit beside
    // the timeline (src/styles/deck.css) and the other controls still fit one row under it, none of them
    // pushed out of view or into a sideways scroll. (There `.deck-controls` is `display: contents`, so its
    // own sideways reading is 0; tests/e2e/deck.e2e.mjs measures every box against the deck's edges.)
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
          .filter(visible).map((e) => { const b = e.getBoundingClientRect(); return [b.top, b.bottom]; }).sort((a, b) => a[0] - b[0]);
        const rows = [];
        for (const [t, b] of spans) { const last = rows.at(-1); if (last && t < last[1] - 4) last[1] = Math.max(last[1], b); else rows.push([t, b]); }
        const ids = ["play", "loop-toggle", "metro-toggle", "countin-toggle", "sound", "inst-view", "tempo-input", "transpose-key", "transpose-reset", "source-synth", "source-youtube"];
        const off = ids.filter((id) => {
          const e = document.getElementById(id);
          if (!e || !e.getClientRects().length) return true;
          const b = e.getBoundingClientRect();
          return b.left < -0.5 || b.top < -0.5 || b.right > innerWidth + 0.5 || b.bottom > innerHeight + 0.5;
        });
        const c = document.querySelector(".deck-controls");
        return { rows: rows.length, off, sideways: c.scrollWidth - c.clientWidth, pageScroll: document.documentElement.scrollWidth - innerWidth, key: document.querySelector("#transpose-key").selectedOptions[0]?.textContent };
      });
      check(`Transposed, phone on its side ${w}×${h}: the sources beside the timeline and one control row, every control on screen, no sideways scroll`, t.rows === 2 && t.off.length === 0 && t.sideways <= 1 && t.pageScroll <= 1, t);
      await shot(`10-transposed-${w}x${h}`);
    }
    await page.click("#transpose-reset");
    await page.waitForTimeout(800);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(520, 900));
    await page.setViewportSize({ width: 390, height: 844 });
  }
}

// 11. A score of the user's own keeps its YouTube pick when it is reopened from Library > Saved on
// device: opened with the file picker and reopened from the library, it has one key.
{
  const title = "Σαμιώτισσα"; // a traditional song: only its name is used here
  const bar = (step, i) => `<measure number="${i + 1}">` +
    (i ? "" : "<attributes><divisions>1</divisions><key><fifths>-1</fifths><mode>minor</mode></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>") +
    `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>`.repeat(4) + "</measure>";
  const file = join(out, "own-score.musicxml");
  writeFileSync(file, `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><work><work-title>${title}</work-title></work>` +
    `<identification><creator type="composer">Παραδοσιακό</creator></identification><part-list><score-part id="P1"><part-name>Bouzouki</part-name></score-part></part-list>` +
    `<part id="P1">${["D", "F", "A", "G", "F", "E", "D", "D"].map(bar).join("")}</part></score-partwise>`);
  // The recording kept for each score: { score key: video id }.
  const picks = () => page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter((k) => k.startsWith("openstand-yt:")).map((k) => {
    const song = k.slice("openstand-yt:".length);
    try { return [song, JSON.parse(localStorage.getItem(k)).videoId]; } catch { return [song, localStorage.getItem(k)]; }
  })));
  // Finds a row in the library (opened if needed); opens it when the song to wait for is given.
  async function fromLibrary(query, rowText, song) {
    if (await page.isHidden("#library")) await page.click("#nav-library");
    await page.waitForSelector("#library-search", { state: "visible", timeout: 20000 });
    await page.fill("#library-search", query);
    const row = page.locator(".library-row", { hasText: rowText }).first();
    await row.waitFor({ timeout: 20000 });
    const current = await row.getAttribute("aria-current");
    if (song) {
      await row.click();
      await page.waitForFunction((t) => document.querySelector("#song")?.textContent.includes(t), song, { timeout: 30000 });
      await page.waitForTimeout(700);
    }
    return current;
  }
  await page.setInputFiles("#file", file);
  await page.waitForFunction((t) => document.querySelector("#song")?.textContent.includes(t), title, { timeout: 30000 });
  await page.waitForTimeout(700);
  await page.click("#source-youtube");
  await page.waitForFunction(() => { const s = document.querySelector("#yt-candidates"); return s && !s.disabled && [...s.options].filter((o) => !o.disabled).length > 2; }, null, { timeout: 30000 }).catch(() => {});
  // An explicit pick other than the closest match. One YouTube won't embed is not kept: try another.
  let pick = null;
  const tried = [];
  for (let i = 0; i < 3 && !pick; i++) {
    const next = await page.evaluate((skip) => { const s = document.querySelector("#yt-candidates"); return [...s.options].find((o) => !o.disabled && o.value && o.value !== s.value && !skip.includes(o.value))?.value || null; }, tried);
    if (!next) break;
    tried.push(next);
    await page.selectOption("#yt-candidates", next);
    const kept = await page.waitForFunction((v) => Object.keys(localStorage).some((k) => k.startsWith("openstand-yt:") && (localStorage.getItem(k) || "").includes(`"${v}"`)), next, { timeout: 15000 }).then(() => true, () => false);
    if (kept) pick = next;
  }
  const keptUnder = Object.entries(await picks()).filter(([, id]) => id === pick).map(([k]) => k);
  const rowCurrent = await fromLibrary(title, "Saved on device");
  check("A file opened with the file picker has its library key: its YouTube pick is kept under it and its Saved on device row is current",
    pick && keptUnder.length === 1 && /^[0-9a-f]{64}$/.test(keptUnder[0]) && rowCurrent === "true", { pick, keptUnder, rowCurrent, tried });
  await fromLibrary("Für Elise", "Für Elise", "Für Elise");
  await page.waitForTimeout(2500);
  await fromLibrary(title, "Saved on device", title);
  const cued = pick ? await untilPlayerVideo(pick, 30000) : false;
  const reopened = { player: await playerVideoId(), listed: await page.evaluate(() => document.querySelector("#yt-candidates").value), underTitle: (await picks())[title] ?? null };
  check("Reopened from Library > Saved on device, the file's own YouTube pick is cued, not the closest match",
    cued && reopened.player === pick && reopened.listed === pick && reopened.underTitle === null, { pick, ...reopened });
  await shot("11-own-file-reopened");
  await page.click("#source-synth");
}

writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));
const failed = report.checks.filter((c) => !c.pass);
console.log(`\n${report.checks.length - failed.length}/${report.checks.length} checks passed; ${report.errors.length} page errors`);
for (const e of report.errors.slice(0, 10)) console.log("  " + e);
await app.close();
process.exit(failed.length ? 1 : 0);
