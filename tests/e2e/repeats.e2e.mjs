// End-to-end check of repeats and endings in the built app (src/score/repeats.js): scores play their
// repeats and their 1st and 2nd endings as written, while the score's cursor and the bar readout keep
// the printed measure numbers.
// - Nine Lanterns, a demo song: bars 9 to 32 play twice, then 33 (57 bars as heard, 33 printed). The bar
//   count, the length, Next from bar 32 (bar 9 again, its second pass), a tapped measure in the pass that
//   plays, and playback itself going from bar 32 back to bar 9.
// - Harbour Steps, another: 1 |: 2 … 8 [1. 9 :|] [2. 10] 11. Next through the 1st ending, back to bar 2,
//   and past the 1st ending into the 2nd; a loop over both endings keeps the repeat between them:
//   Next stays in it, R off and on keeps a cursor that is in it, playing it the score follows the
//   cursor through the repeat, and Previous from the 1st ending goes to bar 8 of the same pass,
//   out of the loop.
// - A file with an ending for passes 1 and 2: its bracket reads "1, 2", and it plays on both.
// - A file whose repeat and endings are written only on its TAB part (drawn, not played): they play.
// - Sync score on Nine Lanterns with a Recording: a measure picked on the score is named with its pass
//   ("bar 9, 1st time"), and picked again is its next pass. Synced, a measure tapped goes to the
//   pass Sounds would take (bar 21 from bar 22: the one just played, not a verse ahead).
// - Nine Lanterns opened from a score of 57 measures (as many as Nine Lanterns plays) on the same YouTube
//   video (a stand-in player), and back: each score's stored sync is read against its own play order.
//   Then a score in 4/4 from one in 2/4, the same measures through the same repeat: an older quick sync
//   of the 4/4 score is read against its own measures.
// After `npm run build`:
//   node tests/e2e/repeats.e2e.mjs [outDir]
// APP_DIR may point at another app folder holding dist/ and desktop/. Electron's window is hidden and
// muted (tests/e2e/hidden-app.mjs); its profile, screenshots and report.json go to outDir. No
// network. Exits 1 when a check fails.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { plainScore } from "../helpers/practice-scores.mjs";
import { colorScheme, hiddenAppDir } from "./hidden-launch.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const project = resolve(process.env.APP_DIR || root);
const require = createRequire(join(root, "package.json"));
const { _electron } = require("playwright-core");
const electronPath = require("electron");

const out = resolve(process.argv[2] || join(tmpdir(), "openstand-repeats"));
mkdirSync(out, { recursive: true });
const report = { checks: [], errors: [] };
const check = (name, pass, detail = "") => {
  report.checks.push({ name, pass: Boolean(pass), detail });
  console.log((pass ? "PASS " : "FAIL ") + name + (detail !== "" ? "  — " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : ""));
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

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
  console.log(`\n${report.checks.length - failed.length}/${report.checks.length} checks passed; ${pageErrors.length} page errors`);
  for (const e of pageErrors.slice(0, 10)) console.log("  " + e);
  const child = app.process();
  await Promise.race([app.close().catch(() => {}), sleep(10000)]);
  if (child.exitCode === null) child.kill();
  process.exit(code ?? (failed.length || pageErrors.length ? 1 : 0));
}
setTimeout(() => {
  check("The run finished in time", false);
  void finish(1);
}, 6 * 60 * 1000).unref();
process.on("unhandledRejection", (error) => {
  check("The run itself raised no error", false, String(error?.stack || error));
  void finish(1);
});

const page = await app.firstWindow();
page.on("console", (m) => {
  if (m.type() === "error" && !/Permissions policy violation/.test(m.text())) report.errors.push("[console] " + m.text());
});
page.on("pageerror", (e) => pageErrors.push(e.message));
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setAudioMuted(true));
await page.setViewportSize({ width: 1440, height: 900 });
await page.waitForSelector(".engraving-measure", { timeout: 60000 });

const readout = () => page.textContent("#bar-label");
const atCursor = () => page.evaluate(() => Number(document.querySelector(".engraving-measure.at-cursor")?.dataset.index ?? -1));
const elapsed = () => page.textContent("#elapsed");
// "m:ss" in seconds. Positions are checked against the length: bar i of the 57 as heard starts at
// length × i / 57 (one tempo throughout), to the second the clock shows.
const seconds = (text) => { const [m, s] = String(text).trim().split(":").map(Number); return m * 60 + s; };
const at = async (heardIndex, heardBars) => Math.abs(seconds(await elapsed()) - Math.floor(length * heardIndex / heardBars)) <= 1;
let length = 0;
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
// Plays for `ms`, sampling every 40 ms the bar readout and whether the cursor shows in the score area:
// { played, offScreen }, sets of readouts ("Bar 9/33").
async function follow(ms) {
  await page.click("#play");
  const offScreen = new Set();
  const played = new Set();
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const shown = await page.evaluate(() => {
      const scroller = document.querySelector("#paper-scroll").getBoundingClientRect();
      const cursor = document.querySelector(".engraving-cursor:not([hidden])")?.getBoundingClientRect();
      return Boolean(cursor && cursor.bottom > scroller.top && cursor.top < scroller.bottom);
    });
    const bar = (await readout()).replace(/ ·.*/, "");
    played.add(bar);
    if (!shown) offScreen.add(bar);
    await sleep(40);
  }
  await page.click("#play"); // pause
  return { played, offScreen };
}

async function clickMeasure(index, modifiers = []) {
  const button = page.locator(`.engraving-measure[data-index="${index}"]`);
  await button.scrollIntoViewIfNeeded();
  await button.click({ modifiers });
  await page.waitForTimeout(400); // past the double-tap window, so the next click is a click
}
async function next(times = 1) {
  for (let i = 0; i < times; i++) {
    await page.click("#next");
    await page.waitForTimeout(60);
  }
}
const loopOn = async () => (await page.getAttribute("#loop-toggle", "aria-pressed")) === "true";
const inLoop = () => page.evaluate(() => document.querySelectorAll(".engraving-measure.in-loop").length);
// A mono 16-bit WAV of silence, `seconds` long: a Recording to sync the score with.
function writeSilence(path, seconds, rate = 8000) {
  const data = Buffer.alloc(Math.round(seconds * rate) * 2);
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

// ── Nine Lanterns ──
await openLibrary("Nine Lanterns", "Lanterns");
check("Nine Lanterns has 33 printed bars", (await page.textContent("#measure-count"))?.trim() === "33 bars", await page.textContent("#measure-count"));
check("The readout counts the printed bars", /^Bar 1\/33\b/.test(await readout()), await readout());
// 57 bars of 9/8 (4.5 quarter notes) at 92 BPM: 167 s, where the 33 bars once through were 97 s.
length = seconds(await page.textContent("#duration"));
check("Its length includes the repeat", (await page.textContent("#duration"))?.trim() === "2:47", await page.textContent("#duration"));
await clickMeasure(31);
check("Bar 32 tapped from the start is its first pass", /^Bar 32\/33\b/.test(await readout()) && (await at(31, 57)), [await readout(), await elapsed()]);
await next();
check("Next from bar 32 is bar 9 again, in the second pass", /^Bar 9\/33\b/.test(await readout()) && (await atCursor()) === 8 && (await at(32, 57)), [await readout(), await atCursor(), await elapsed()]);
await next(23);
check("Through the second pass to bar 32", /^Bar 32\/33\b/.test(await readout()) && (await atCursor()) === 31, await readout());
await next();
check("Then bar 33, the last", /^Bar 33\/33\b/.test(await readout()) && (await atCursor()) === 32 && (await at(56, 57)), [await readout(), await elapsed()]);
await clickMeasure(19);
check("A bar tapped near the end of the second pass is the second pass's", /^Bar 20\/33\b/.test(await readout()) && (await at(43, 57)), [await readout(), await elapsed()]);
// Bar 32 is as near in the first pass (back in time) as in this one: the pass that plays keeps it.
await clickMeasure(31);
check("Bar 32 tapped from bar 20 of the second pass is the second pass's", /^Bar 32\/33\b/.test(await readout()) && (await at(55, 57)), [await readout(), await elapsed()]);
await clickMeasure(0); // back to the start, so the next tap finds the first pass
await clickMeasure(31);
await page.screenshot({ path: join(out, "lanterns-bar32.png") });
// Playback itself: from bar 32 of the first pass, the bar after is bar 9.
await page.click("#play");
await page.waitForFunction(() => !/^Bar 32\//.test(document.querySelector("#bar-label")?.textContent || ""), null, { timeout: 15000 }).catch(() => {});
await page.waitForFunction(() => /^Bar \d+\//.test(document.querySelector("#bar-label")?.textContent || ""), null, { timeout: 15000 }).catch(() => {});
const heard = await readout();
await page.click("#play"); // pause
check("Playing on from bar 32 goes back to bar 9", /^Bar 9\/33\b/.test(heard), heard);
await page.screenshot({ path: join(out, "lanterns-repeat.png") });
// The score follows the cursor up when playback goes back from bar 32, near the end, to bar 9: a
// short window and a fast tempo, sampled for 5 s from bar 31 of the first pass.
const lanternsTempo = await page.inputValue("#tempo-input");
await page.setViewportSize({ width: 1440, height: 520 });
await page.fill("#tempo-input", "400");
await page.press("#tempo-input", "Enter");
await clickMeasure(0); // the first pass
await clickMeasure(30);
const back = await follow(5000);
check("Playing back from bar 32 to bar 9 keeps the cursor on screen", back.offScreen.size === 0 && back.played.has("Bar 32/33") && back.played.has("Bar 9/33") && back.played.has("Bar 12/33"), { offScreen: [...back.offScreen], played: [...back.played] });
await page.fill("#tempo-input", lanternsTempo);
await page.press("#tempo-input", "Enter");
await page.setViewportSize({ width: 1440, height: 900 });

// ── Harbour Steps: 1 |: 2 … 8 [1. 9 :|] [2. 10] 11 ──
await openLibrary("Harbour Steps", "Harbour");
check("Harbour Steps has 11 printed bars", (await page.textContent("#measure-count"))?.trim() === "11 bars", await page.textContent("#measure-count"));
await clickMeasure(8);
check("Bar 9 is the 1st ending", /^Bar 9\/11\b/.test(await readout()), await readout());
await next();
check("Next from the 1st ending goes back to bar 2", /^Bar 2\/11\b/.test(await readout()) && (await atCursor()) === 1, await readout());
await next(6);
check("The second pass reaches bar 8", /^Bar 8\/11\b/.test(await readout()), await readout());
await next();
check("Next from bar 8 the second time is the 2nd ending, past the 1st", /^Bar 10\/11\b/.test(await readout()) && (await atCursor()) === 9, await readout());
await next();
check("Then bar 11", /^Bar 11\/11\b/.test(await readout()), await readout());
// A loop over both endings plays the repeat between them: from bar 9, Next stays in the loop.
await clickMeasure(0); // back to the start, so the next tap finds the first pass
await clickMeasure(8);
await clickMeasure(9, ["Shift"]);
const pill = await page.textContent(".loop-pill, #loop-pill").catch(() => "");
check("Shift+click loops bars 9 to 10", /9.10/.test(pill || ""), pill);
await next();
check("Inside that loop, Next from the 1st ending goes back to bar 2 and the loop stays", /^Bar 2\/11\b/.test(await readout()) && (await page.evaluate(() => document.querySelectorAll(".engraving-measure.in-loop").length)) === 2, [await readout(), await page.evaluate(() => document.querySelectorAll(".engraving-measure.in-loop").length)]);
await page.screenshot({ path: join(out, "endings-loop.png") });
// R off and on: a cursor in the repeat the loop plays (bar 5, the second time) stays, as Play would
// start there; only a cursor outside what the loop plays goes to its start.
await next(3);
const inRepeat = await readout();
await page.keyboard.press("r");
await page.waitForTimeout(150);
const offThen = await loopOn();
await page.keyboard.press("r");
await page.waitForTimeout(150);
check("R off and on keeps a cursor that is in the repeat the loop plays", /^Bar 5\/11\b/.test(inRepeat) && !offThen && (await loopOn()) && /^Bar 5\/11\b/.test(await readout()) && (await atCursor()) === 4 && (await inLoop()) === 2, [inRepeat, offThen, await readout(), await inLoop()]);
// Playing that loop, the score follows the cursor through the repeat it plays (bars 2 to 8), not only
// bars 9 and 10: a short window and a fast tempo, the cursor sampled for 6 s.
const tempoBefore = await page.inputValue("#tempo-input");
await page.setViewportSize({ width: 1440, height: 520 });
await page.fill("#tempo-input", "400");
await page.press("#tempo-input", "Enter");
await clickMeasure(8);
const { played, offScreen } = await follow(6000);
check("Playing a loop over both endings keeps the cursor on screen through the repeat", offScreen.size === 0 && played.has("Bar 2/11") && played.has("Bar 8/11") && played.has("Bar 10/11"), { offScreen: [...offScreen], played: [...played] });
await page.fill("#tempo-input", tempoBefore);
await page.press("#tempo-input", "Enter");
await page.setViewportSize({ width: 1440, height: 900 });
// Previous from the 1st ending in that loop: bar 8 of the same pass (not of the second, a verse
// later), outside what the loop plays, so the loop goes off.
length = seconds(await page.textContent("#duration")); // 18 bars as heard: 1, 2…9, 2…8, 10, 11
await clickMeasure(8);
const fromEnding = await readout();
await page.click("#previous");
await page.waitForTimeout(100);
check("In the loop, Previous from the 1st ending goes to bar 8 of the first pass and turns the loop off", /^Bar 9\/11\b/.test(fromEnding) && /^Bar 8\/11\b/.test(await readout()) && (await at(7, 18)) && !(await loopOn()), [fromEnding, await readout(), await elapsed(), await loopOn()]);

// ── A file with an ending for passes 1 and 2: 1 |: 2 [1., 2. 3 :|] [3. 4] 5 (repeat ×3) ──
// OSMD alone writes "1" over a bracket for passes 1 and 2 (osmd-volta-patch.js); it plays twice.
const note = (step) => `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>`;
const voltaFile = join(out, "volta-labels.musicxml");
writeFileSync(
  voltaFile,
  `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <work><work-title>Volta labels</work-title></work>
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${note("C")}</measure>
    <measure number="2"><barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>${note("D")}</measure>
    <measure number="3"><barline location="left"><ending number="1, 2" type="start">1., 2.</ending></barline>${note("E")}<barline location="right"><bar-style>light-heavy</bar-style><ending number="1, 2" type="stop"/><repeat direction="backward" times="3"/></barline></measure>
    <measure number="4"><barline location="left"><ending number="3" type="start">3.</ending></barline>${note("F")}<barline location="right"><ending number="3" type="stop"/></barline></measure>
    <measure number="5">${note("G")}<barline location="right"><bar-style>light-heavy</bar-style></barline></measure>
  </part>
</score-partwise>
`,
);
await page.setInputFiles("#file", voltaFile);
await page.waitForFunction(() => document.querySelector("#song")?.textContent.includes("Volta labels"), null, { timeout: 30000 });
await page.waitForSelector(".engraving-measure", { timeout: 30000 });
await page.waitForTimeout(700);
const voltaTexts = await page.evaluate(() => [...document.querySelectorAll("#paper svg text")].map((text) => text.textContent.trim()));
check("A bracket for passes 1 and 2 reads “1, 2”, the 3rd ending “3”", voltaTexts.includes("1, 2") && voltaTexts.includes("3"), voltaTexts.filter((text) => /^\d/.test(text)));
// 1 2 3 2 3 2 4 5: 8 bars of 4/4 at 120 BPM.
check("That ending plays on passes 1 and 2, the 3rd ending on pass 3: 5 bars, 8 as heard", (await page.textContent("#measure-count"))?.trim() === "5 bars" && (await page.textContent("#duration"))?.trim() === "0:16", [await page.textContent("#measure-count"), await page.textContent("#duration")]);
await page.screenshot({ path: join(out, "volta-labels.png") });

// ── A file whose repeat and endings are written only on its TAB part: |: 1 2 [1. 3 :|] [2. 4] 5 ──
// The TAB part repeats the notation part's notes, so it is drawn and not played (companion-tab.js);
// its barlines still count.
const tabNote = (step, string, fret) => `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><notations><technical><string>${string}</string><fret>${fret}</fret></technical></notations></note>`;
const tabSteps = [["C", 2, 1], ["D", 2, 3], ["E", 1, 0], ["F", 1, 1], ["G", 1, 3]];
const tabMarks = {
  0: { left: '<barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>' },
  2: { left: '<barline location="left"><ending number="1" type="start">1.</ending></barline>', right: '<barline location="right"><bar-style>light-heavy</bar-style><ending number="1" type="stop"/><repeat direction="backward"/></barline>' },
  3: { left: '<barline location="left"><ending number="2" type="start">2.</ending></barline>', right: '<barline location="right"><ending number="2" type="discontinue"/></barline>' },
};
const tabPart = (id, tab) =>
  `<part id="${id}">` +
  tabSteps
    .map(([step, string, fret], i) => {
      const attributes = i
        ? ""
        : `<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>${tab ? "<clef><sign>TAB</sign><line>5</line></clef><staff-details><staff-lines>6</staff-lines></staff-details>" : "<clef><sign>G</sign><line>2</line></clef>"}</attributes>`;
      return `<measure number="${i + 1}">${attributes}${(tab && tabMarks[i]?.left) || ""}${tab ? tabNote(step, string, fret) : note(step)}${(tab && tabMarks[i]?.right) || ""}</measure>`;
    })
    .join("") +
  "</part>";
const tabFile = join(out, "tab-repeats.musicxml");
writeFileSync(
  tabFile,
  `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <work><work-title>TAB repeats</work-title></work>
  <part-list><score-part id="P1"><part-name>Guitar</part-name></score-part><score-part id="P2"><part-name>Guitar TAB</part-name></score-part></part-list>
  ${tabPart("P1", false)}
  ${tabPart("P2", true)}
</score-partwise>
`,
);
await page.setInputFiles("#file", tabFile);
await page.waitForFunction(() => document.querySelector("#song")?.textContent.includes("TAB repeats"), null, { timeout: 30000 });
await page.waitForSelector(".engraving-measure", { timeout: 30000 });
await page.waitForTimeout(700);
// 1 2 3 1 2 4 5: 7 bars of 4/4 at 120 BPM.
check("Repeats written only on a TAB part play: 5 bars, 7 as heard", (await page.textContent("#measure-count"))?.trim() === "5 bars" && (await page.textContent("#duration"))?.trim() === "0:14", [await page.textContent("#measure-count"), await page.textContent("#duration")]);
await clickMeasure(2);
await next();
check("Next from that 1st ending goes back to bar 1", /^Bar 1\/5\b/.test(await readout()) && (await atCursor()) === 0, await readout());

// ── Sync score on Nine Lanterns: a measure picked on the score is named with its pass ──
await openLibrary("Nine Lanterns", "Lanterns");
const silence = join(out, "silence.wav");
writeSilence(silence, 180);
await page.setInputFiles("#file", silence);
await page.waitForFunction(() => {
  const pill = document.querySelector("#rec-sync");
  return document.querySelector("#recording-dock")?.dataset.state === "ready" && pill && !pill.hidden && pill.getAttribute("aria-label") === "Sync score";
}, null, { timeout: 30000 });
await page.click("#rec-sync");
await page.waitForSelector("#sync-bar:not([hidden])", { timeout: 10000 });
await clickMeasure(8);
const firstPick = (await page.textContent("#sync-status"))?.trim();
await clickMeasure(8);
const secondPick = (await page.textContent("#sync-status"))?.trim();
check("Syncing, bar 9 picked on the score is its 1st time, and picked again its 2nd", firstPick === "Next tap marks bar 9, 1st time" && secondPick === "Next tap marks bar 9, 2nd time", [firstPick, secondPick]);
await page.screenshot({ path: join(out, "sync-pick.png") });

// ── A measure tapped on the synced recording goes to the pass Sounds would ──
// Quick sync: bar 1 at 0 s and 135 BPM (2 s a bar in 9/8). From bar 22 of the first verse, bar 21 is
// the one just played, not the second verse's, a verse ahead.
const seekRecording = async (seconds) => {
  await page.$eval("#seek", (el, s) => {
    el.value = String(s);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, seconds);
  await page.waitForTimeout(300);
};
await page.click("#sync-done"); // the pick goes with sync mode: no mark was made
await page.waitForTimeout(300);
await page.click("#rec-sync");
await page.waitForSelector("#sync-bar:not([hidden])", { timeout: 10000 });
await seekRecording(0);
await page.keyboard.press("t");
await page.waitForTimeout(300);
await page.fill("#sync-bpm", "135");
await page.press("#sync-bpm", "Enter");
await page.waitForTimeout(300);
await page.click("#sync-done");
await page.waitForTimeout(300);
await seekRecording(42.5);
const tappedFrom = { bar: await readout(), at: seconds(await elapsed()) };
await clickMeasure(20);
const tappedTo = { bar: await readout(), at: seconds(await elapsed()) };
check(
  "On the synced recording, bar 21 tapped from bar 22 is the one just played, not the second verse's",
  /^Bar 22\/33\b/.test(tappedFrom.bar) && /^Bar 21\/33\b/.test(tappedTo.bar) && tappedTo.at < tappedFrom.at && tappedFrom.at - tappedTo.at <= 3,
  [tappedFrom, tappedTo],
);

// ── A score opened from another on the same YouTube video reads its own sync ──
// A score of 57 measures without repeats is open on video V. Nine Lanterns, whose video is V too and
// whose sync for it is stored as v 1 (bars 1–32, 9–32 and 33, 2 s a bar from 1 s), opens next: its play
// order has as many measures as the other's, and its sync is read against its own. The player is a
// stand-in (window.YT before the app loads) and every request is cancelled.
const VIDEO = "AbCdEfGhIjK";
function fakeYouTube() {
  class Player {
    constructor(_id, options) {
      Object.assign(this, { options, videoId: options.videoId, time: 0, state: -1, rate: 1 });
      setTimeout(() => {
        this.options.events?.onReady?.({ target: this });
        this.cue(this.videoId);
      }, 30);
    }
    cue(id) {
      this.videoId = id;
      this.state = 5;
      setTimeout(() => this.options.events?.onStateChange?.({ data: 5 }), 20);
    }
    cueVideoById(v) { this.cue(typeof v === "string" ? v : v.videoId); }
    loadVideoById(v) { this.cue(typeof v === "string" ? v : v.videoId); }
    getPlayerState() { return this.state; }
    getVideoData() { return { video_id: this.videoId, title: "Stand-in video", author: "Stand-in" }; }
    getCurrentTime() { return this.time; }
    getDuration() { return 200; }
    seekTo(t) { this.time = t; }
    playVideo() {}
    pauseVideo() {}
    stopVideo() {}
    getPlaybackRate() { return this.rate; }
    setPlaybackRate(rate) { this.rate = rate; }
    setVolume() {}
    mute() {}
    unMute() {}
    getIframe() { return null; }
    destroy() {}
  }
  window.YT = { Player };
}
await app.evaluate(({ session }) => {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"] }, (_details, done) => done({ cancel: true }));
});
await page.addInitScript(fakeYouTube);
await page.reload();
await page.waitForSelector(".engraving-measure", { timeout: 60000 });
// Opens a made-up score as a file and gives the key the library then keeps it under.
async function openScore(options) {
  const file = join(out, options.title.replace(/\W+/g, "-") + ".musicxml");
  writeFileSync(file, plainScore(options));
  await page.setInputFiles("#file", file);
  await page.waitForFunction((t) => document.querySelector("#song")?.textContent === t, options.title, { timeout: 30000 });
  await page.waitForSelector(".engraving-measure", { timeout: 30000 });
  await page.click("#nav-library");
  await page.waitForSelector("#library-search", { timeout: 20000 });
  await page.fill("#library-search", options.title);
  await page.waitForTimeout(500);
  const key = await page.locator(".library-row", { hasText: options.title }).first().getAttribute("data-key");
  await page.click("#library-close");
  return key;
}
const straight = await openScore({ title: "Fifty-seven straight on", measures: 57 });
const inTwo = await openScore({ title: "Two in a bar", measures: 28, beats: 2, repeat: [1, 24] });
const inFour = await openScore({ title: "Four in a bar", measures: 28, repeat: [1, 24] });
check("The three made-up scores are in the library, each under a key of its own", new Set([straight, inTwo, inFour]).size === 3 && [straight, inTwo, inFour].every((key) => /^[0-9a-f]{64}$/.test(key)), [straight, inTwo, inFour]);
const heardLanterns = [...Array.from({ length: 32 }, (_, i) => i), ...Array.from({ length: 24 }, (_, i) => i + 8), 32];
const videoPick = JSON.stringify({ videoId: VIDEO, title: "Stand-in video", channel: "", duration: "", manual: true });
await page.evaluate((entries) => {
  for (const [key, value] of entries) localStorage.setItem(key, value);
}, [
  [`openstand-yt:${straight}`, videoPick],
  ["openstand-yt:song:nine-lanterns", videoPick],
  [`openstand-sync:song:nine-lanterns:yt:${VIDEO}`, JSON.stringify({ v: 1, marks: heardLanterns.map((measure, k) => [1 + 2 * k, measure]) })],
]);
async function openTitled(title) {
  await page.click("#nav-library");
  await page.waitForSelector("#library-search", { timeout: 20000 });
  await page.fill("#library-search", title);
  await page.waitForTimeout(500);
  await page.locator(".library-row", { hasText: title }).first().click();
  await page.waitForFunction((t) => document.querySelector("#song")?.textContent.includes(t), title, { timeout: 30000 });
  await page.waitForSelector(".engraving-measure", { timeout: 30000 });
  await page.waitForTimeout(700);
}
const syncPillShown = () =>
  page.waitForFunction(() => {
    const pill = document.querySelector("#yt-sync");
    return pill && !pill.hidden && pill.getClientRects().length > 0;
  }, null, { timeout: 20000 });
await openTitled("Fifty-seven straight on");
await page.click("#source-youtube");
await syncPillShown();
await openTitled("Nine Lanterns");
await syncPillShown();
await page.waitForTimeout(500);
const lanternsSync = await page.getAttribute("#yt-sync", "aria-label");
await page.$eval("#seek", (el) => {
  el.value = "114.5";
  el.dispatchEvent(new Event("input", { bubbles: true }));
});
await page.waitForTimeout(400);
check(
  "Nine Lanterns opened from a straight score of 57 measures on the same video reads its own sync: 33 measures, bar 33 at its end",
  /^Synced \(33 measures\)/.test(lanternsSync || "") && /^Bar 33\/33\b/.test(await readout()),
  [lanternsSync, await readout()],
);
// And back: the straight score's own sync for V (57 measures, 2 s a bar from 1 s) is read against its
// straight order, not Nine Lanterns' of the same length.
await page.evaluate(([key, value]) => localStorage.setItem(key, value), [
  `openstand-sync:${straight}:yt:${VIDEO}`,
  JSON.stringify({ v: 1, marks: Array.from({ length: 57 }, (_, k) => [1 + 2 * k, k]) }),
]);
await openTitled("Fifty-seven straight on");
await syncPillShown();
await page.waitForTimeout(500);
const backSync = await page.getAttribute("#yt-sync", "aria-label");
await page.$eval("#seek", (el) => {
  el.value = "65.5";
  el.dispatchEvent(new Event("input", { bubbles: true }));
});
await page.waitForTimeout(400);
check(
  "…and that score opened again from Nine Lanterns reads its own: 57 measures, bar 33 at 65.5 s",
  /^Synced \(57 measures\)/.test(backSync || "") && /^Bar 33\/57\b/.test(await readout()),
  [backSync, await readout()],
);
// Then a score in 4/4 from one in 2/4: 28 measures each, played through the same repeat (bars 1 to 24
// twice, then 25 to 28), so only their beats tell them apart. The 4/4 score's sync on V is an older
// build's (v 1) quick sync whose tempo was typed after its one tap (bar 1 at 1 s, 120 BPM): its marks are
// a second apart, where the tap and that tempo would put them two seconds apart. Read against its own
// measures it keeps every measure's time: bar 20 at 20.5 s. Read against those of the 2/4 score, still
// the open one while the 4/4 score was named, the tap and the tempo would give its marks (bar 10 there).
const twiceThenOn = [...Array.from({ length: 24 }, (_, i) => i), ...Array.from({ length: 24 }, (_, i) => i), 24, 25, 26, 27];
await page.evaluate((entries) => {
  for (const [key, value] of entries) localStorage.setItem(key, value);
}, [
  [`openstand-yt:${inTwo}`, videoPick],
  [`openstand-yt:${inFour}`, videoPick],
  [`openstand-sync:${inFour}:yt:${VIDEO}`, JSON.stringify({ v: 1, marks: twiceThenOn.map((measure, k) => [1 + k, measure]), anchors: [[1, 0]], bpm: 120 })],
]);
await openTitled("Two in a bar");
await syncPillShown();
await openTitled("Four in a bar");
await syncPillShown();
await page.waitForTimeout(500);
const typedSync = await page.getAttribute("#yt-sync", "aria-label");
await page.$eval("#seek", (el) => {
  el.value = "20.5";
  el.dispatchEvent(new Event("input", { bubbles: true }));
});
await page.waitForTimeout(400);
check(
  "…and a score in 4/4 opened from one in 2/4 (the same measures through the same repeat) reads an older quick sync against its own measures: each keeps its time, bar 20 at 20.5 s",
  /^Synced \(28 measures\)/.test(typedSync || "") && /^Bar 20\/28\b/.test(await readout()),
  [typedSync, await readout()],
);

check("No page errors", pageErrors.length === 0, pageErrors.slice(0, 3));
await finish();
