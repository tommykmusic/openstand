// End-to-end check of the tuner's microphone in the built app (showTuner and startTunerMic in
// src/main.js, ChromaticTuner in src/audio/tuner.js, its messages in src/audio/mic-trouble.js). The tuner
// has no microphone button: it listens while it is open and OpenStand is in view. Chromium's fake
// microphone plays a tone this run writes: D4 17 cents sharp (296.5 Hz with three overtones, looped
// without a seam).
// - Opening listens at once and reads the tone. The background, Escape, ✕, other content replacing the
//   tuner and pagehide each let go of the microphone; coming back to the tuner still open listens again.
//   A double click on Tuner, instant, as two single clicks (the second older than the tuner it lands on)
//   or with its clicks 250 ms apart, opens it once and leaves it open (its second click lands on the
//   backdrop); a click outside it later closes it. A double click on Leave full screen leaves full screen
//   with the tuner open (its second click lands on the backdrop too). The second click of a double click
//   (detail 2) closes nothing, on ✕ or on the backdrop; Enter on ✕ (detail 0) and a still mouse's third
//   quick click (detail 3) do. Each of these checks also asks that its clicks arrived as sent, by a log of
//   the page's clicks.
// - A refused, missing, busy, silent or lost microphone says so, to screen readers too, and offers Try
//   again in the needle's place. After a refusal or a silent microphone only Try again asks again, never
//   a return to OpenStand; a missing, busy or lost one is tried again on return. A start still waiting is
//   never asked twice, and a refusal that comes after its start was overtaken changes nothing. Without
//   getUserMedia the tuner says the reference tones still work; a peg tapped then says what it plays and
//   how a Manual note is let go (with Auto in Chromatic, whose pegs only play; with a second tap on a
//   string's peg).
// - Try again keeps the keyboard focus in the dialog: on Close once listening, back on Try again after
//   another refusal, on Close when the microphone opens in the background. A close event that comes
//   after the tuner opened again leaves the new tuner listening.
// - On a phone held sideways (568×320 and 592×336) and upright (390×844 and 320×568), a touch screen,
//   every message leaves Try again, with its touch area, in the dialog's view, scrolled to no further than
//   that takes, and the pegs where they were while listening; with the pegs scrolled to, a lost
//   microphone brings its message and Try again into view, and the tuner opens at its top again after;
//   turned sideways with a message showing, Try again stays in view, and turned back upright the dialog
//   is at its top again; scrolled to the pegs by the user's own touch, that scroll stands through a
//   resize and through a turn and back; and Guitar's three-line hint on a phone 320px wide, then a lost
//   microphone, leaves the pegs in place. Sideways (568×320 in either display, and 780×360 scrolled
//   further in the Needle display), the user's own scroll with a message showing stands while Try again
//   is held, refused and listens; listening at the pegs, a lost microphone's message and Try again come
//   into view and stay there through a turn upright and back, and listening again the dialog is back at
//   the pegs. A string's peg tapped with the microphone refused (an octave string 320×568 in either
//   display, D4 320×568 and 360×640 in the Strobe display) names its reference above the pegs, in view,
//   and neither the dialog nor the peg moves, though the row above the note takes a second line 320px
//   wide; Auto tapped there with that row cut by the top of the dialog's view (the Strobe display,
//   320×480) moves neither; meanwhile nothing in the meter can be the browser's scroll anchor
//   (overflow-anchor: none on it and on all it holds). Concert A typed in the settings: the
//   on-screen keyboard's change of height scrolls nothing, and with no field focused a resize brings Try
//   again back into view. The Strobe display 320px wide: a silent microphone's message (Android's, six
//   lines) and Try again in view with the pegs in place, Guitar's three-line hint then a lost microphone
//   leaving the pegs in place, and a microphone lost in full screen: full screen closes, and the meter
//   keeps its height in the dialog, with the pegs where they were.
// - A reference tone tapped while a silent microphone is being judged plays on after the report. A
//   silent microphone stays open: sound after the report (Android's own Unblock answered late, a call
//   that ended) is read at once, with no tap.
// - Each let-go asks Android to take back the audio route (window.openstandAndroid.micReleased, stubbed
//   here), so does a microphone that opens after its tuner closed, and nothing asks while the tuner
//   listens or opens when the late microphone of an overtaken start opens.
// After `npm run build`:
//   node tests/e2e/tuner.e2e.mjs [outDir]
// APP_DIR may point at another app folder holding dist/ and desktop/. Electron's window is hidden and
// muted (tests/e2e/hidden-app.mjs); its profile, the tone, thirteen screenshots and report.json go to
// outDir.
// No network.
// Exits 1 when a check fails.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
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

const out = resolve(process.argv[2] || join(tmpdir(), "openstand-tuner"));
mkdirSync(out, { recursive: true });
const report = { checks: [], errors: [] };
const check = (name, pass, detail = "") => {
  report.checks.push({ name, pass: Boolean(pass), detail });
  console.log((pass ? "PASS " : "FAIL ") + name + (detail !== "" ? "  — " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : ""));
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// The tone: 2 s of 16-bit mono at 48 kHz holding 593 whole periods of 296.5 Hz (and of each overtone),
// so the fake microphone's loop has no seam. D4 is 293.66 Hz: 296.5 Hz is 16.6 cents above it.
const RATE = 48000;
const HZ = 296.5;
const samples = RATE * 2;
const wav = Buffer.alloc(44 + samples * 2);
wav.write("RIFF", 0);
wav.writeUInt32LE(36 + samples * 2, 4);
wav.write("WAVEfmt ", 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20); // PCM
wav.writeUInt16LE(1, 22); // mono
wav.writeUInt32LE(RATE, 24);
wav.writeUInt32LE(RATE * 2, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write("data", 36);
wav.writeUInt32LE(samples * 2, 40);
for (let i = 0; i < samples; i++) {
  const t = i / RATE;
  let v = 0;
  for (const [n, gain] of [[1, 1], [2, 0.5], [3, 0.33], [4, 0.25]]) v += gain * Math.sin(2 * Math.PI * HZ * n * t);
  wav.writeInt16LE(Math.round((v / 2.08) * 0.5 * 32767), 44 + i * 2);
}
const tone = join(out, "d4-plus-17-cents.wav");
writeFileSync(tone, wav);

const appFolder = hiddenAppDir(join(out, "app"), project);
const app = await _electron.launch({
  colorScheme,
  executablePath: electronPath,
  args: [
    appFolder,
    "--user-data-dir=" + mkdtempSync(join(out, "profile-")),
    "--autoplay-policy=no-user-gesture-required",
    "--use-fake-device-for-media-stream",
    "--use-file-for-fake-audio-capture=" + tone,
  ],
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
}, 5 * 60 * 1000).unref();
for (const event of ["unhandledRejection", "uncaughtException"]) {
  process.on(event, (error) => {
    check("The run itself raised no error", false, String(error?.stack || error));
    void finish(1);
  });
}

const page = await app.firstWindow();
page.on("console", (m) => {
  if (m.type() === "error" && !/Permissions policy violation/.test(m.text())) report.errors.push("[console] " + m.text());
});
page.on("pageerror", (e) => pageErrors.push(e.message));
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setAudioMuted(true));
await page.setViewportSize({ width: 1440, height: 900 });
await page.waitForSelector(".engraving-measure", { timeout: 60000 });

// Every request and stream the page makes, to tell whether the microphone is still held. window.__plan
// sets the fate of the next requests: { refuse: "NotAllowedError" } fails one, { delay } holds it first,
// { gate: true } holds it until window.__answer() (a permission prompt answered later), and
// { silent: true } opens a microphone of digital silence (Android's, switched off for all apps) until
// window.__unblock() puts the fake microphone's D4 +17 cents on it (Android's Unblock).
await page.evaluate(() => {
  const media = navigator.mediaDevices;
  const open = media.getUserMedia.bind(media);
  window.__streams = [];
  window.__plan = [];
  window.__calls = 0;
  window.__getUserMedia = async (constraints) => {
    window.__calls++;
    const fate = window.__plan.shift() || {};
    if (fate.delay) await new Promise((done) => setTimeout(done, fate.delay));
    if (fate.gate) await new Promise((done) => (window.__answer = done));
    if (fate.refuse) throw new DOMException("Refused by the test", fate.refuse);
    let stream;
    if (fate.silent) {
      const context = new AudioContext();
      const destination = context.createMediaStreamDestination();
      window.__unblock = () => {
        const tone = context.createOscillator();
        tone.frequency.value = 296.56;
        tone.connect(destination);
        tone.start();
      };
      stream = destination.stream;
    } else stream = await open(constraints);
    window.__streams.push(stream);
    return stream;
  };
  media.getUserMedia = window.__getUserMedia;
  // Android's bridge as PracticeActivity adds it, with only the tuner's call: OpenStand's other Android
  // paths (links, YouTube pitch, recording) take it for Android, and this run uses none of them.
  window.__released = [];
  window.__openstandBridgeToken = "e2e-token";
  window.openstandAndroid = { micReleased: (token) => window.__released.push(token) };
  // Close events that come after the dialog opened again.
  window.__lateCloses = 0;
  const dialog = document.querySelector("#dialog");
  dialog.addEventListener("close", () => dialog.open && window.__lateCloses++);
});
const tuner = () =>
  page.evaluate(() => {
    const value = (id) => document.getElementById(id)?.textContent.trim();
    const streams = window.__streams;
    return {
      open: document.querySelector("#dialog").open,
      button: Boolean(document.getElementById("tuner-mic")),
      retry: document.getElementById("tuner-retry")?.hidden === false,
      note: value("tuner-note"),
      cents: value("tuner-cents"),
      status: value("tuner-status"),
      said: value("tuner-said"),
      needle: parseFloat(document.getElementById("tuner-needle")?.style.left),
      focus: document.activeElement?.id || document.activeElement?.tagName,
      calls: window.__calls,
      opened: streams.length,
      live: streams.filter((s) => s.getTracks().some((t) => t.readyState === "live")).length,
      released: window.__released.length,
      tokens: [...new Set(window.__released)],
    };
  });
// What changed since an earlier state: requests made, microphones opened, audio routes given back.
const since = (mark, s) => ({ calls: s.calls - mark.calls, opened: s.opened - mark.opened, released: s.released - mark.released });
async function until(test, ms = 8000) {
  const end = Date.now() + ms;
  let state = await tuner();
  while (!test(state) && Date.now() < end) {
    await sleep(100);
    state = await tuner();
  }
  return state;
}
// The page told it went to the background, or came back (Electron's hidden window stays visible).
const background = (hidden) =>
  page.evaluate((hidden) => {
    if (hidden) {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    } else {
      delete document.hidden;
      delete document.visibilityState;
    }
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
const away = async () => {
  await background(true);
  await sleep(300);
  const during = await tuner();
  await background(false);
  await sleep(1500);
  return { during, after: await tuner() };
};
const plan = (...fates) => page.evaluate((fates) => window.__plan.push(...fates), fates);
// Escape, then the dialog's close event, which comes a frame later: the app's own close listener, added
// first, has let go of the microphone by then.
const escapeAndClose = async () => {
  await page.evaluate(() => {
    window.__closed = new Promise((done) => document.querySelector("#dialog").addEventListener("close", done, { once: true }));
  });
  await page.keyboard.press("Escape");
  await page.evaluate(() => window.__closed);
};
const closeTuner = async () => {
  await page.keyboard.press("Escape");
  return until((s) => !s.open && s.live === 0);
};
// Where the reference pegs sit under the top of the meter.
const pegsBelowMeter = () =>
  page.evaluate(() => {
    const top = (selector) => document.querySelector(selector).getBoundingClientRect().top;
    return Math.round(top(".tuner-refs") - top(".tuner-meter"));
  });
const reading = (s) => s.note === "D4" && /^\+1[5-8] cents · 296\.[3-7] Hz/.test(s.cents) && s.needle >= 64 && s.needle <= 69;
const listening = (s) => s.open && !s.retry && s.live === 1 && s.status !== "Opening the microphone…";

// What the tuner says; it names the gesture of the screen ("click", or "tap" on touch screens).
const click = (await page.evaluate(() => matchMedia("(pointer: coarse)").matches)) ? "tap" : "click";
const Click = click[0].toUpperCase() + click.slice(1);
const BY_EAR = "or tune by ear with the reference tones below.";
const BLOCKED = `Microphone access is blocked. Allow it in your settings and ${click} Try again, ${BY_EAR}`;
const MISSING = `No microphone found. Connect one and ${click} Try again, ${BY_EAR}`;
const LOST = `The microphone was disconnected. ${Click} Try again to listen again, ${BY_EAR}`;
// The stub openstandAndroid makes this an Android run: the silent message names Android's setting.
const SILENT = `The microphone hears nothing at all. It may be off for all apps (Quick Settings › Mic access), muted, or in use by a call or another app. Turn it on and play, or ${click} Try again, ${BY_EAR}`;
const BUSY = /^The microphone could not start\. It may be in use by another app, switched off or unplugged\. Check it and (click|tap) Try again, or tune by ear/;
const PAUSED = "Microphone paused while OpenStand was in the background.";
const UNSUPPORTED = "Microphone access is not supported here. Tune by ear with the reference tones below.";

// 1. Opening listens at once and reads the tone; there is no microphone button.
let mark = await tuner();
await page.click("#tuner-btn");
let s = await until((s) => listening(s) && reading(s));
check("The tuner listens as soon as it opens, with no microphone button and no Try again", listening(s) && !s.button && since(mark, s).opened === 1, s);
check("It reads the microphone's tone: D4, +17 cents, 296.5 Hz, the needle right of centre", reading(s), s);
check("A screen reader hears that it listens, and none of the readings", /^Listening… (Play a single note|Pluck a single string)\.$/.test(s.said), s.said);
const pegsWhileListening = await pegsBelowMeter();
mark = s;
await sleep(1000);
s = await tuner();
check("While it listens, nothing asks Android to take back the audio route", listening(s) && since(mark, s).released === 0, since(mark, s));
await page.screenshot({ path: join(out, "01-listening.png") });

// 2. The background lets go of the microphone; coming back listens again.
mark = await tuner();
let { during, after } = await away();
check(
  "In the background the microphone and Android's audio route are let go, and the tuner says why",
  during.live === 0 && !during.retry && during.status === PAUSED && since(mark, during).released >= 1,
  during,
);
s = await until((s) => listening(s) && reading(s));
check("Back from the background it listens again and reads the tone", listening(s) && reading(s) && since(mark, s).opened === 1, s);

// 3. Closing lets go of the microphone, and coming back from the background leaves it off.
mark = await tuner();
s = await closeTuner();
check("Escape closes the tuner and lets go of the microphone and the audio route", !s.open && s.live === 0 && since(mark, s).released >= 1, s);
mark = s;
({ during, after } = await away());
check("With the tuner closed, coming back from the background opens no microphone", !after.open && since(mark, after).calls === 0 && after.live === 0, after);

// 4. The T key opens it listening too; ✕ closes it; a double click on Tuner opens it once; a double
// click on Leave full screen, or a second click on ✕ or the backdrop, leaves it open; Enter on ✕ and a
// third quick click on the backdrop close it.
mark = await tuner();
await page.keyboard.press("t");
s = await until((s) => listening(s) && reading(s));
check("T opens the tuner listening and reading the tone", listening(s) && reading(s) && since(mark, s).opened === 1, s);
await page.click("#close-dialog");
s = await until((s) => !s.open && s.live === 0);
check("✕ closes the tuner and lets go of the microphone", !s.open && s.live === 0, s);

// Every click in the page from here on, as "where:detail": the element with an id it landed in (the
// dialog itself for its backdrop; a reference peg as peg-<its MIDI note>) and its detail, the system's
// click count (1; 2 for the second click of a double click; 3 for a still mouse's third quick click; 0
// for a key). Each check below also asks that its clicks arrived as sent. Beside it, each click's times:
// stamp, when it happened (event.timeStamp, which the backdrop's half second counts from), and seen,
// when it reached the page.
await page.evaluate(() => {
  window.__clicks = [];
  window.__clickTimes = [];
  const where = (target) => {
    const peg = target.closest?.(".tuner-peg");
    return peg ? `peg-${peg.dataset.midi}` : target.closest?.("[id]")?.id ?? target.nodeName;
  };
  window.addEventListener("click", (e) => {
    window.__clicks.push(`${where(e.target)}:${e.detail}`);
    window.__clickTimes.push({ stamp: e.timeStamp, seen: performance.now() });
  }, true);
});
const clickCount = () => page.evaluate(() => window.__clicks.length);
const clicksSince = (n) => page.evaluate((n) => window.__clicks.slice(n).join(" "), n);
const clickTimesSince = (n) => page.evaluate((n) => window.__clickTimes.slice(n), n);
// How long after a pair's first click reached the page its second click was made, in ms (negative: before
// that). The first click opened the tuner or changed the dialog just after it reached the page, so at the
// backdrop the time since that change (e.timeStamp - dialogChangedAt) is this at most.
const secondClickAge = (times) => (times.length === 2 ? Math.round(times[1].stamp - times[0].seen) : null);
// Where an element's middle is, the open dialog's box (null when closed), whether a point is outside a
// box, and the point halfway between the window's left edge and the open dialog's (its backdrop).
const middleOf = (selector) =>
  page.evaluate((sel) => {
    const r = document.querySelector(sel).getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  }, selector);
const dialogBox = () =>
  page.evaluate(() => {
    const d = document.querySelector("#dialog");
    if (!d.open) return null;
    const r = d.getBoundingClientRect();
    return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) };
  });
const outsideBox = (p, b) => Boolean(b) && (p.x < b.left || p.x > b.right || p.y < b.top || p.y > b.bottom);
const backdropPoint = async () => {
  const b = await dialogBox();
  return b && { x: Math.round(b.left / 2), y: Math.round((b.top + b.bottom) / 2) };
};
// A press and release whose click count (the click's detail) is count: 2 for the second click of a
// double click, 3 for a still mouse's third quick click.
const clickAt = async (p, count) => {
  await page.mouse.move(p.x, p.y);
  await page.mouse.down({ clickCount: count });
  await page.mouse.up({ clickCount: count });
};
const tunerAt = await middleOf("#tuner-btn");

// An instant double click on Tuner (page.dblclick: both clicks at once, the second with detail 2, as the
// system counts a double click) opens it once and leaves it open: its second click lands on the backdrop
// and is held as the second click of a double click.
let clicksBefore = await clickCount();
mark = await tuner();
await page.dblclick("#tuner-btn");
s = await until((s) => listening(s) && reading(s));
await sleep(600);
s = await tuner();
let clicked = await clicksSince(clicksBefore);
check(
  "An instant double click on Tuner leaves it open, listening and reading the tone, with one request",
  clicked === "tuner-btn:1 dialog:2" && listening(s) && reading(s) && since(mark, s).calls === 1 && since(mark, s).opened === 1,
  { ...s, clicked },
);
if (s.open) await closeTuner();

// Two single clicks on Tuner (detail 1 each, as two taps the system does not pair) that a busy page takes
// in only after both happened: each carries the time it happened (CDP's timestamp, set here before either
// is sent), so the second, which lands on the backdrop, is older than the tuner it meets. Its age is
// negative, and the backdrop's half second holds it too; the check asks that it was.
clicksBefore = await clickCount();
mark = await tuner();
await page.mouse.move(tunerAt.x, tunerAt.y);
const input = await page.context().newCDPSession(page);
const pairFrom = Date.now() / 1000 - 0.4; // seconds since 1970, as CDP counts them: 400 ms ago
for (const [type, at] of [["mousePressed", 0], ["mouseReleased", 0.06], ["mousePressed", 0.18], ["mouseReleased", 0.24]]) {
  await input.send("Input.dispatchMouseEvent", { type, x: tunerAt.x, y: tunerAt.y, button: "left", clickCount: 1, timestamp: pairFrom + at });
}
await input.detach();
s = await until((s) => listening(s) && reading(s));
await sleep(600);
s = await tuner();
clicked = await clicksSince(clicksBefore);
let age = secondClickAge(await clickTimesSince(clicksBefore));
check(
  "Two single clicks on Tuner, the second older than the tuner it lands on, leave it open, listening and reading the tone, with one request",
  clicked === "tuner-btn:1 dialog:1" && age < 0 && listening(s) && reading(s) && since(mark, s).calls === 1 && since(mark, s).opened === 1,
  { ...s, clicked, age },
);
if (s.open) await closeTuner();

// A double click on Tuner, its clicks 250 ms apart like a double tap on the tablet (Android's double-tap
// timeout is 300 ms), opens it once: the second click (detail 1 here, as Playwright sends it) lands on the
// dialog's backdrop right after it opened and leaves it open. Later, a click outside it closes it.
clicksBefore = await clickCount();
mark = await tuner();
await page.mouse.click(tunerAt.x, tunerAt.y);
await sleep(250);
await page.mouse.click(tunerAt.x, tunerAt.y);
s = await until((s) => listening(s) && reading(s));
await sleep(600); // past DIALOG_SETTLE_MS (500 ms in src/main.js): the next click is not part of a double click
s = await tuner();
clicked = await clicksSince(clicksBefore);
age = secondClickAge(await clickTimesSince(clicksBefore));
check(
  "A double click on Tuner (250 ms apart) leaves it open, listening and reading the tone, with one request",
  clicked === "tuner-btn:1 dialog:1" && listening(s) && reading(s) && since(mark, s).calls === 1 && since(mark, s).opened === 1,
  { ...s, clicked, age },
);
mark = s;
// The backdrop, only while the dialog is open: closed, it has no box, and the click would land on the page.
const outside = s.open ? await backdropPoint() : null;
clicksBefore = await clickCount();
if (outside) await page.mouse.click(outside.x, outside.y);
s = await until((s) => !s.open && s.live === 0);
clicked = await clicksSince(clicksBefore);
check(
  "A click outside it later closes it and lets go of the microphone and the audio route",
  outside && clicked === "dialog:1" && !s.open && s.live === 0 && since(mark, s).released >= 1 && since(mark, s).calls === 0,
  { ...since(mark, s), open: s.open, live: s.live, outside, clicked },
);
if (s.open) await closeTuner(); // so that what follows starts with the tuner closed, whatever happened here

// Leave full screen, double-clicked with its clicks 250 ms apart: the first click leaves full screen and
// the meter goes back into the dialog's box, so the second lands on the backdrop, at the window's corner
// where the button was. Both are single clicks (detail 1), as two taps the system does not pair; what
// holds the second is the half second after a click inside the dialog's content (dialogChangedAt in
// src/main.js). The tuner stays open and listening.
await page.click("#tuner-btn");
s = await until((s) => listening(s) && reading(s));
await page.click("#tuner-full");
await page.waitForFunction(() => document.querySelector(".tuner-meter.full"), null, { timeout: 3000 });
await sleep(600); // past DIALOG_SETTLE_MS after that click inside the dialog
mark = await tuner();
const leaveAt = await middleOf("#tuner-full");
clicksBefore = await clickCount();
await page.mouse.click(leaveAt.x, leaveAt.y);
await sleep(250);
await page.mouse.click(leaveAt.x, leaveAt.y);
// The box the second click met, read after it, so that nothing slows the pair: it stays put while the
// dialog is open, and a dialog the second click closed has none.
const leftBox = await dialogBox();
await sleep(600);
s = await tuner();
clicked = await clicksSince(clicksBefore);
age = secondClickAge(await clickTimesSince(clicksBefore));
const leftFull = await page.evaluate(() => !document.querySelector(".tuner-meter.full"));
check(
  "A double click on Leave full screen leaves full screen, and the tuner open and listening (its second click outside the dialog)",
  clicked === "tuner-full:1 dialog:1" && outsideBox(leaveAt, leftBox) && leftFull && listening(s) && since(mark, s).calls === 0,
  { ...since(mark, s), open: s.open, live: s.live, at: leaveAt, box: leftBox, leftFull, clicked, age },
);
if (s.open) await closeTuner();

// The second click of a double click (detail 2) closes nothing, on ✕ or on the backdrop, however long
// the tuner has been open: it was aimed at what the dialog covered or moved. A key on ✕ (detail 0) still
// closes it, and so does a still mouse's third quick click on the backdrop (detail 3).
await page.click("#tuner-btn");
s = await until((s) => listening(s) && reading(s));
await sleep(600);
mark = await tuner();
clicksBefore = await clickCount();
await clickAt(await middleOf("#close-dialog"), 2);
await sleep(300);
s = await tuner();
clicked = await clicksSince(clicksBefore);
check(
  "The second click of a double click on ✕ leaves the tuner open and listening",
  clicked === "close-dialog:2" && listening(s) && since(mark, s).calls === 0,
  { ...since(mark, s), open: s.open, live: s.live, clicked },
);
if (!s.open) {
  await page.click("#tuner-btn");
  s = await until((s) => listening(s) && reading(s));
}
mark = await tuner();
clicksBefore = await clickCount();
await page.focus("#close-dialog");
await page.keyboard.press("Enter");
s = await until((s) => !s.open && s.live === 0);
clicked = await clicksSince(clicksBefore);
check(
  "Enter on ✕ (a click with detail 0) closes the tuner and lets go of the microphone",
  clicked === "close-dialog:0" && !s.open && s.live === 0 && since(mark, s).released >= 1,
  { ...since(mark, s), open: s.open, live: s.live, clicked },
);
if (s.open) await closeTuner();

await page.click("#tuner-btn");
s = await until((s) => listening(s) && reading(s));
await sleep(600);
mark = await tuner();
const backdropAt = s.open ? await backdropPoint() : null;
clicksBefore = await clickCount();
if (backdropAt) await clickAt(backdropAt, 2);
await sleep(300);
s = await tuner();
clicked = await clicksSince(clicksBefore);
check(
  "The second click of a double click on the backdrop leaves the tuner open and listening",
  clicked === "dialog:2" && listening(s) && since(mark, s).calls === 0,
  { ...since(mark, s), open: s.open, live: s.live, at: backdropAt, clicked },
);
// The same spot again: a still mouse's next quick click is the third of its series (detail 3), the
// user's own. (If the second click closed the tuner, it opens again first, so that this click is tested.)
if (!s.open) {
  await page.click("#tuner-btn");
  s = await until((s) => listening(s) && reading(s));
  await sleep(600);
}
mark = await tuner();
clicksBefore = await clickCount();
if (backdropAt) await clickAt(backdropAt, 3);
s = await until((s) => !s.open && s.live === 0);
clicked = await clicksSince(clicksBefore);
check(
  "…and a still mouse's third quick click there (detail 3) closes it and lets go of the microphone",
  clicked === "dialog:3" && !s.open && s.live === 0 && since(mark, s).released >= 1,
  { ...since(mark, s), open: s.open, live: s.live, clicked },
);
if (s.open) await closeTuner();

// 5. The tuner closed while OpenStand is in the background: no microphone on return.
mark = await tuner();
await page.click("#tuner-btn");
s = await until((s) => listening(s));
await background(true);
await sleep(300);
await page.evaluate(() => document.querySelector("#dialog").close());
await background(false);
await sleep(1500);
s = await tuner();
check("Closed while in the background, it stays off on return", !s.open && s.live === 0 && since(mark, s).calls === 1, s);

// 6. A refused microphone says so, to screen readers too, and offers Try again in the needle's place.
mark = await tuner();
await plan({ gate: true, refuse: "NotAllowedError" });
await page.click("#tuner-btn");
const asked = await until((s) => s.calls === mark.calls + 1);
await page.evaluate(() => window.__answer());
s = await until((s) => s.retry);
check("A refused microphone says so and offers Try again", s.open && s.retry && s.live === 0 && s.status === BLOCKED && since(mark, s).calls === 1, s);
const describedBy = await page.evaluate(() => document.getElementById("tuner-retry").getAttribute("aria-describedby"));
check("A screen reader hears why, and Try again is described by it", s.said === BLOCKED && describedBy === "tuner-said", { said: s.said, describedBy });
check("The refusal gives back Android's audio route, which the request may have taken", since(asked, s).released === 1, since(asked, s));
const pegsInTrouble = await pegsBelowMeter();
check("Try again takes the needle's room: the reference pegs below stay put", Math.abs(pegsInTrouble - pegsWhileListening) <= 1, { pegsWhileListening, pegsInTrouble });
await page.screenshot({ path: join(out, "02-try-again.png") });
await page.click(".tuner-peg");
s = await tuner();
check("A peg tapped meanwhile shows its reference in the meter, and the status keeps the refusal", s.retry && s.status === BLOCKED && /reference · \d+\.\d Hz$/.test(s.cents), s);
await page.selectOption("#tuner-preset", "guitar");
await sleep(200);
s = await tuner();
check("A preset change keeps the refusal and Try again on screen, the peg's line emptied", s.retry && s.status === BLOCKED && s.cents === "", s);
await page.selectOption("#tuner-preset", "chromatic");
// Try again from the keyboard: it hides while the microphone opens, so the focus moves to Close.
mark = await tuner();
await page.focus("#tuner-retry");
await page.keyboard.press("Enter");
s = await until((s) => listening(s) && reading(s));
check("Try again listens and reads the tone, and Try again goes", listening(s) && reading(s) && since(mark, s).opened === 1, s);
check("The keyboard focus moves from Try again to Close, not to the page", s.focus === "close-dialog", s.focus);
check("A screen reader hears that it listens again", /^Listening…/.test(s.said), s.said);

// 7. A lost microphone (unplugged, permission taken back) says so; Try again listens again, and so does
// coming back from the background.
const lose = () => page.evaluate(() => window.__streams.at(-1).getAudioTracks()[0].dispatchEvent(new Event("ended")));
mark = await tuner();
await lose();
s = await until((s) => s.retry);
check(
  "A lost microphone lets go, Android's audio route too, says so and offers Try again",
  s.retry && s.live === 0 && s.status === LOST && s.said === LOST && s.note === "—" && since(mark, s).released === 1,
  s,
);
mark = s;
await page.click("#tuner-retry");
s = await until((s) => listening(s) && reading(s));
check("Try again after a lost microphone listens again", listening(s) && reading(s) && since(mark, s).opened === 1, s);
await lose();
mark = await until((s) => s.retry);
({ during, after } = await away());
s = await until((s) => listening(s) && reading(s));
check("A lost microphone is tried again on coming back from the background", listening(s) && reading(s) && since(mark, s).calls === 1 && since(mark, s).opened === 1, { during, s });

// 8. Refused, then back from the background: no new request (on Android that would be a new permission
// prompt on every return). Try again asks, and once it listens, a return listens again.
await closeTuner();
mark = await tuner();
await plan({ refuse: "NotAllowedError" });
await page.click("#tuner-btn");
s = await until((s) => s.retry);
({ during, after } = await away());
check("After a refusal, coming back from the background asks nothing: Try again stays", since(mark, after).calls === 1 && after.retry && after.status === BLOCKED, after);
await page.click("#tuner-retry");
s = await until((s) => listening(s) && reading(s));
check("…and Try again then listens", listening(s) && reading(s) && since(mark, s).calls === 2 && since(mark, s).opened === 1, s);
mark = s;
({ during, after } = await away());
s = await until((s) => listening(s) && reading(s));
check("…and after that, coming back from the background listens again", during.live === 0 && listening(s) && reading(s) && since(mark, s).calls === 1, { during, s });

// 9. A refusal answered while OpenStand is in the background (Android's prompt covers it): no new request
// on return either.
await closeTuner();
mark = await tuner();
await plan({ gate: true, refuse: "NotAllowedError" });
await page.click("#tuner-btn");
await until((s) => s.calls === mark.calls + 1);
await background(true);
await sleep(200);
await page.evaluate(() => window.__answer());
await sleep(300);
await background(false);
await sleep(1500);
s = await tuner();
check("A refusal that comes while OpenStand is in the background asks nothing on return: Try again stays", since(mark, s).calls === 1 && s.retry && s.status === BLOCKED && s.live === 0, s);
await page.click("#tuner-retry");
s = await until((s) => listening(s) && reading(s));
check("…and Try again listens", listening(s) && reading(s) && since(mark, s).calls === 2, s);

// 9b. Try again from the keyboard, refused again: the focus comes back to Try again (keepFocus, catch).
await closeTuner();
mark = await tuner();
await plan({ refuse: "NotAllowedError" });
await page.click("#tuner-btn");
await until((s) => s.retry);
await plan({ gate: true, refuse: "NotAllowedError" });
await page.focus("#tuner-retry");
await page.keyboard.press("Enter");
await until((s) => s.calls === mark.calls + 2);
await sleep(300); // Try again is hidden while it asks
const asking = await tuner();
await page.evaluate(() => window.__answer());
s = await until((s) => s.retry);
check("Try again from the keyboard, refused again, gets the focus back", s.status === BLOCKED && s.focus === "tuner-retry", { whileAsking: asking.focus, after: s.focus });
await page.click("#tuner-retry");
await until((s) => listening(s) && reading(s));

// 9c. Try again from the keyboard whose microphone opens while OpenStand is in the background: the focus
// goes to Close, not to the page (keepFocus, hidden path).
await lose();
await until((s) => s.retry);
await plan({ delay: 600 });
await page.focus("#tuner-retry");
await page.keyboard.press("Enter");
await sleep(100);
await background(true);
await sleep(1200);
s = await tuner();
check("A keyboard Try again whose microphone opens in the background leaves the focus on Close", s.status === PAUSED && s.focus === "close-dialog", { status: s.status, focus: s.focus });
await background(false);
await until((s) => listening(s) && reading(s));

// 10. No microphone: it says so, and coming back from the background (one may be plugged in) tries again.
await closeTuner();
mark = await tuner();
await plan({ refuse: "NotFoundError" });
await page.click("#tuner-btn");
s = await until((s) => s.retry);
check("No microphone: it says so and offers Try again", s.status === MISSING && s.said === MISSING && s.live === 0, s);
({ during, after } = await away());
s = await until((s) => listening(s) && reading(s));
check("…and coming back from the background tries again and listens", listening(s) && reading(s) && since(mark, s).calls === 2 && since(mark, s).opened === 1, s);

// 11. A busy microphone (another app holds it) is tried again on coming back from the background.
await closeTuner();
mark = await tuner();
await plan({ refuse: "NotReadableError" });
await page.click("#tuner-btn");
s = await until((s) => s.retry);
check("A screen reader hears that the microphone could not start", BUSY.test(s.said || ""), s.said);
({ during, after } = await away());
s = await until((s) => listening(s) && reading(s));
check(
  "A microphone that could not start is tried again on coming back from the background",
  BUSY.test(during.status) && listening(s) && reading(s) && since(mark, s).calls === 2 && since(mark, s).opened === 1,
  { during, s },
);

// 12. The background while the microphone is still opening: that one request goes on, no second one.
await closeTuner();
mark = await tuner();
await plan({ delay: 900 });
await page.click("#tuner-btn");
await sleep(150);
await background(true);
await sleep(150);
await background(false);
s = await until((s) => listening(s) && reading(s));
check("Going away and back while the microphone opens asks only once, then listens", listening(s) && reading(s) && since(mark, s).calls === 1 && since(mark, s).opened === 1, s);

// 13. A microphone that opens while OpenStand is in the background is let go at once; coming back listens.
await closeTuner();
mark = await tuner();
await plan({ delay: 600 });
await page.click("#tuner-btn");
await sleep(100);
await background(true);
await sleep(1200);
during = await tuner();
check(
  "A microphone that opens in the background is let go at once, and the tuner says why",
  during.live === 0 && since(mark, during).opened === 1 && during.status === PAUSED,
  during,
);
await background(false);
s = await until((s) => listening(s) && reading(s));
check("…and coming back listens again", listening(s) && reading(s) && since(mark, s).calls === 2 && since(mark, s).opened === 2, s);

// 14. A refusal that comes after its start was overtaken (closed and opened again) changes nothing, and
// leaves Android's audio route to the tuner listening now.
await closeTuner();
mark = await tuner();
await plan({ gate: true, refuse: "NotAllowedError" });
await page.click("#tuner-btn");
await until((s) => s.calls === mark.calls + 1);
await page.keyboard.press("Escape");
await until((s) => !s.open);
await page.click("#tuner-btn");
const overtaking = await until((s) => listening(s) && reading(s));
await page.evaluate(() => window.__answer()); // the first request is refused now
await sleep(1000);
s = await tuner();
check(
  "A late refusal of an overtaken start changes nothing: still listening, no Try again, the audio route kept",
  listening(s) && reading(s) && since(mark, s).calls === 2 && since(overtaking, s).released === 0,
  s,
);

// 14b. Closed while asking, then the microphone opens for nobody: it is let go and so is Android's
// audio route (releaseUnlessNewer on the "ended without listening" path).
await closeTuner();
mark = await tuner();
await plan({ gate: true });
await page.click("#tuner-btn");
await until((s) => s.calls === mark.calls + 1);
await escapeAndClose(); // the dialog's close event (a frame later) has let go too
const closedWhileAsking = await tuner();
await page.evaluate(() => window.__answer());
await until((s) => s.opened === closedWhileAsking.opened + 1 && s.live === 0);
await sleep(300);
s = await tuner();
check("A microphone that opens after its tuner closed gives Android's audio route back", s.live === 0 && since(closedWhileAsking, s).released === 1, since(closedWhileAsking, s));

// 14c. The same with a newer tuner listening by then: the late microphone leaves its route alone.
mark = await tuner();
await plan({ gate: true });
await page.click("#tuner-btn");
await until((s) => s.calls === mark.calls + 1);
await page.keyboard.press("Escape");
await until((s) => !s.open);
await page.click("#tuner-btn");
const newer = await until((s) => listening(s) && reading(s));
await page.evaluate(() => window.__answer());
await until((s) => s.opened === newer.opened + 1);
await sleep(500);
s = await tuner();
check("The late microphone of an overtaken start leaves the listening tuner its audio route", listening(s) && reading(s) && since(newer, s).released === 0, since(newer, s));

// 14d. The order Chromium gives (one request at a time): the late microphone comes while a newer start
// is still opening. It leaves that start the audio route, and the start then listens.
await closeTuner();
mark = await tuner();
await plan({ gate: true }, { delay: 2000 });
await page.click("#tuner-btn");
await until((s) => s.calls === mark.calls + 1);
await escapeAndClose();
await page.click("#tuner-btn");
await until((s) => s.calls === mark.calls + 2);
const opening = await tuner();
await page.evaluate(() => window.__answer());
const lateGone = await until((s) => s.opened === opening.opened + 1 && s.live === 0);
check(
  "The late microphone of an overtaken start leaves the route to a newer start still opening",
  lateGone.status === "Opening the microphone…" && since(opening, lateGone).released === 0,
  { status: lateGone.status, ...since(opening, lateGone) },
);
s = await until((s) => listening(s) && reading(s));
check("…and that start then listens, nothing taken back", listening(s) && reading(s) && since(opening, s).released === 0, since(opening, s));

// 15. A microphone of digital silence (Android's, with Microphone access switched off for all apps):
// after a few seconds the tuner says so, and keeps it open to hear it switched on. Like a refusal,
// only Try again asks again.
await closeTuner();
mark = await tuner();
await plan({ silent: true });
await page.click("#tuner-btn");
s = await until((s) => s.live === 1 && /^Play a note/.test(s.status || ""), 3000);
check("Hearing nothing yet, it says to play a note or to try a peg", s.status === `Play a note into your microphone, or ${click} one below to hear it.`, s.status);
const heard = s; // the microphone open (opening the tuner gave back the route of the one before)
// A peg tapped while the silent microphone is still being judged: its tone (2.4 s) outlasts the report.
await page.evaluate(() => {
  window.__oscStops = 0;
  const stop = OscillatorNode.prototype.stop;
  OscillatorNode.prototype.stop = function (...args) {
    window.__oscStops++;
    return stop.apply(this, args);
  };
  window.__unwrapStop = () => (OscillatorNode.prototype.stop = stop);
});
await sleep(1200);
await page.click(".tuner-peg");
const stopsAtTap = await page.evaluate(() => window.__oscStops); // 1: the tone's own end, set as it starts
const tappedRetry = (await tuner()).retry;
s = await until((s) => s.retry);
check(
  "A microphone that hears nothing at all is said, with how to turn it on, and stays open to hear it",
  s.retry && s.live === 1 && s.status === SILENT && s.said === SILENT && since(mark, s).opened === 1 && since(heard, s).released === 0,
  { s, opened: since(mark, s).opened, released: since(heard, s).released },
);
await page.screenshot({ path: join(out, "03-silent.png") });
const toneCut = (await page.evaluate(() => window.__oscStops)) - stopsAtTap;
check("A reference tone playing when the silence is reported goes on", !tappedRetry && stopsAtTap === 1 && toneCut === 0, { tappedRetry, stopsAtTap, toneCut });
await page.evaluate(() => window.__unwrapStop());
mark = s;
({ during, after } = await away());
check(
  "…the background lets it go, and coming back asks nothing: Try again stays",
  during.live === 0 && since(mark, during).released >= 1 && since(mark, after).calls === 0 && after.retry && after.status === SILENT,
  { during, after },
);
await page.click("#tuner-retry");
s = await until((s) => listening(s) && reading(s));
check("Try again with the microphone on again listens and reads the tone", listening(s) && reading(s) && since(mark, s).calls === 1, s);

// 15b. Android's Unblock answered after the report (its dialog sits over OpenStand, which stays in view):
// the open microphone is let through and the tuner reads at once, with no tap and no new request. Try
// again had the keyboard focus: it goes to Close.
await closeTuner();
mark = await tuner();
await plan({ silent: true });
await page.click("#tuner-btn");
s = await until((s) => s.retry);
await page.focus("#tuner-retry");
await page.evaluate(() => window.__unblock());
s = await until((s) => listening(s) && reading(s));
check(
  "Sound after the report (Android's Unblock answered late) is read at once, with no new request, and the focus goes to Close",
  listening(s) && reading(s) && since(mark, s).calls === 1 && /^Listening… /.test(s.said || "") && s.focus === "close-dialog",
  s,
);

// 16. A close event that comes after the tuner opened again (Escape and T together on a busy page: the
// event comes a frame after the dialog closed) leaves the new tuner listening.
mark = await tuner();
const lateBefore = await page.evaluate(() => window.__lateCloses);
await page.evaluate(() => {
  document.querySelector("#dialog").close();
  document.getElementById("tuner-btn").click();
});
await sleep(1500);
s = await until((s) => listening(s) && reading(s));
const late = (await page.evaluate(() => window.__lateCloses)) - lateBefore;
check("A close event that comes after the tuner opened again leaves it listening", late === 1 && listening(s) && reading(s) && since(mark, s).opened === 1, { late, s });

// 17. Other content taking the dialog (a broken score opened from the OS: its error replaces the tuner
// without closing the dialog) lets go of the microphone.
mark = await tuner();
await app.evaluate(({ BrowserWindow }) =>
  BrowserWindow.getAllWindows()[0].webContents.send("score-opened", "broken.musicxml", Buffer.from("this is not a score")),
);
s = await until((s) => s.status === undefined && s.live === 0, 6000);
await sleep(1000);
s = await tuner();
const title = await page.evaluate(() => document.getElementById("dialog-title")?.textContent);
check(
  "Other content replacing the tuner (a broken score opened from the OS) lets go of the microphone and the audio route",
  s.open && /^Couldn/.test(title || "") && s.live === 0 && since(mark, s).released >= 1,
  { title, s },
);
await closeTuner();

// 18. pagehide (OpenStand quitting or reloading) lets go of the microphone.
await page.click("#tuner-btn");
mark = await until((s) => listening(s) && reading(s));
await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: false })));
s = await until((s) => s.live === 0, 3000);
check("pagehide lets go of the microphone and the audio route", s.live === 0 && since(mark, s).released >= 1, s);
await closeTuner();

// 19. Without getUserMedia (an old WebView): the reference tones still work, and there is no Try again.
await page.evaluate(() => (navigator.mediaDevices.getUserMedia = undefined));
mark = await tuner();
await page.click("#tuner-btn");
s = await until((s) => s.status === UNSUPPORTED, 3000);
check("Without getUserMedia it says to tune by ear, with no Try again", s.status === UNSUPPORTED && s.said === UNSUPPORTED && !s.retry && since(mark, s).calls === 0, s);
({ during, after } = await away());
check("…and coming back from the background still offers no Try again", after.status === UNSUPPORTED && !after.retry && since(mark, after).calls === 0, after);
// Not listening, a peg tapped says what it plays and how to let go of a Manual note. A Chromatic peg only
// plays its note, so Manual is left with Auto; a string's peg locks the meter, and a second tap unlocks it.
await page.click("#tuner-auto"); // Manual, on A4 with nothing heard
await page.click('.tuner-peg[data-midi="69"]');
s = await tuner();
check(
  "In Chromatic Manual, a peg plays its note and says Auto lets the meter go",
  /^A4 reference · \d+\.\d Hz\nLocked to A4 · switch to Auto to unlock$/.test(s.status) && s.note === "A4",
  s.status,
);
// The second click of a double click (detail 2) is held only on ✕, the backdrop and a YouTube result
// (src/main.js); everywhere else it does what a click does. Manual's up arrow, double-clicked, steps two
// semitones. The clicks are near its right edge: B♭4, wider than A4, moves the centred arrow right between
// them.
clicksBefore = await clickCount();
const upAt = await page.evaluate(() => {
  const r = document.querySelector("#tuner-note-up").getBoundingClientRect();
  return { x: Math.round(r.right - 4), y: Math.round(r.top + r.height / 2) };
});
await page.mouse.dblclick(upAt.x, upAt.y);
s = await until((s) => s.note === "B4", 3000);
clicked = await clicksSince(clicksBefore);
check("A double click on Manual's up arrow steps two semitones, A4 to B4 (its second click has detail 2)", clicked === "tuner-note-up:1 tuner-note-up:2" && s.note === "B4", { note: s.note, clicked });
// Back to A4, as the rest found it, a step at a time from wherever the arrow left it.
for (let i = 0; i < 4 && s.note !== "A4"; i++) {
  const from = s.note;
  await page.click("#tuner-note-down");
  s = await until((s) => s.note !== from, 3000);
}
await page.click("#tuner-auto"); // Auto again
await page.selectOption("#tuner-preset", "guitar");
await page.click('.tuner-peg[data-midi="40"]');
const locked = await tuner();
await page.click('.tuner-peg[data-midi="40"]');
s = await tuner();
check(
  "On Guitar, a string's peg locks the meter and says a second tap unlocks it; the second tap does",
  /^E2 reference · \d+\.\d Hz\nMeter locked to E2 · (click|tap) again to unlock$/.test(locked.status) && /^E2 reference · \d+\.\d Hz$/.test(s.status),
  { locked: locked.status, unlocked: s.status },
);
// …and a string's peg double-clicked locks and unlocks the same way: the second click (detail 2) is the
// second tap.
clicksBefore = await clickCount();
await page.dblclick('.tuner-peg[data-midi="45"]');
s = await tuner();
clicked = await clicksSince(clicksBefore);
check(
  "A double click on Guitar's A string peg locks the meter and unlocks it (its second click has detail 2)",
  clicked === "peg-45:1 peg-45:2" && /^A2 reference · \d+\.\d Hz$/.test(s.status),
  { status: s.status, clicked },
);
await page.selectOption("#tuner-preset", "chromatic");
await page.evaluate(() => (navigator.mediaDevices.getUserMedia = window.__getUserMedia));
s = await closeTuner();

// 20. A phone held sideways, then upright (a touch screen): every message leaves Try again, with its
// touch area (7px over and under it), in the dialog's view, scrolled to only as far as that takes (the
// instrument menu above stays in view where it can), and the pegs where they were while listening (up
// to six lines: the silent one, upright on a phone 320px wide). With the pegs scrolled to, a lost
// microphone brings its message and Try again into view, and the tuner opens at its top again after.
// Turns, the user's own scroll and a three-line status before the trouble: after the loop.
const cdp = await page.context().newCDPSession(page);
await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
const layout = () =>
  page.evaluate(() => {
    const content = document.getElementById("dialog-content");
    const view = content.getBoundingClientRect();
    const box = (id) => document.getElementById(id).getBoundingClientRect();
    const retry = box("tuner-retry");
    const status = box("tuner-status");
    const top = (selector) => document.querySelector(selector).getBoundingClientRect().top;
    return {
      retryInView: retry.height > 0 && retry.top - 7 >= view.top - 0.5 && retry.bottom + 7 <= view.bottom + 0.5,
      statusInView: status.top >= view.top - 0.5 && status.bottom <= view.bottom + 0.5,
      // Scrolled no further than Try again's touch area needs: not at all, or to just that.
      scrolledToFit: content.scrollTop < 0.5 || Math.abs(view.bottom - (retry.bottom + 7)) <= 1,
      scrollTop: Math.round(content.scrollTop),
      pegs: Math.round(top(".tuner-refs") - top(".tuner-meter")),
      lines: Math.round(status.height / parseFloat(getComputedStyle(document.getElementById("tuner-status")).lineHeight)),
    };
  });
// A phone size (touch), once the page has it: its resize handled and two frames drawn since.
const phone = async (width, height) => {
  await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height]);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await sleep(150);
};
for (const [width, height] of [
  [568, 320],
  [592, 336],
  [390, 844],
  [320, 568],
]) {
  await phone(width, height);
  await page.evaluate(() => document.getElementById("tuner-btn").click()); // on a phone it may sit in a menu
  await until((s) => listening(s) && reading(s));
  const listeningPegs = (await layout()).pegs;
  await closeTuner();
  const seen = {};
  for (const [name, fate] of [
    ["refused", { refuse: "NotAllowedError" }],
    ["missing", { refuse: "NotFoundError" }],
    ["busy", { refuse: "NotReadableError" }],
    ["silent", { silent: true }],
  ]) {
    await plan(fate);
    await page.evaluate(() => document.getElementById("tuner-btn").click()); // on a phone it may sit in a menu
    await until((s) => s.retry, 6000);
    seen[name] = await layout();
    await closeTuner();
  }
  await page.evaluate(() => document.getElementById("tuner-btn").click()); // on a phone it may sit in a menu
  await until((s) => listening(s) && reading(s));
  await lose();
  await until((s) => s.retry);
  seen.lost = await layout();
  // The narrowest screen gives the longest message its most lines: the room is for six.
  const longest = width !== 320 || seen.silent.lines >= 6;
  const fine = Object.values(seen).every((l) => l.retryInView && l.scrolledToFit && Math.abs(l.pegs - listeningPegs) <= 1);
  check(`${width}×${height}, touch: every message leaves Try again and its touch area in view, scrolled to no further, and the pegs where they were while listening`, fine && longest, { listeningPegs, seen });
  await page.click("#tuner-retry");
  await until((s) => listening(s) && reading(s));
  await page.evaluate(() => {
    const view = document.getElementById("dialog-content");
    view.scrollTop = view.scrollHeight;
  });
  await sleep(200);
  await lose();
  await until((s) => s.retry);
  const scrolled = await layout();
  check(`${width}×${height}, touch: with the pegs scrolled to, a lost microphone brings its message and Try again into view`, scrolled.retryInView && scrolled.statusInView, scrolled);
  // CDP's own capture: Playwright's screenshot is taken at the window's size, not the emulated one.
  writeFileSync(join(out, `04-touch-${width}x${height}.png`), Buffer.from((await cdp.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  await closeTuner();
  await page.evaluate(() => document.getElementById("tuner-btn").click()); // on a phone it may sit in a menu
  await until((s) => listening(s) && reading(s));
  const reopened = await page.evaluate(() => document.getElementById("dialog-content").scrollTop);
  check(`${width}×${height}, touch: the tuner opens at its top, not where it was scrolled to`, reopened === 0, { reopened });
  s = await closeTuner();
}
// Turned sideways with a message showing (upright everything was in view, nothing scrolled): the busy
// message takes three lines there, and Try again stays in view.
await phone(320, 568);
await plan({ refuse: "NotReadableError" });
await page.evaluate(() => document.getElementById("tuner-btn").click()); // on a phone it may sit in a menu
await until((s) => s.retry, 6000);
await phone(568, 320);
const turned = await layout();
check("Turned sideways with a message showing, Try again and its touch area stay in view", turned.retryInView && turned.statusInView, turned);
// Turned back upright, the scroll the phone held sideways needed goes again: the instrument menu is whole.
await phone(320, 568);
const turnedBack = await layout();
check("…and turned back upright, the dialog is at its top again with Try again in view", turnedBack.retryInView && turnedBack.scrollTop === 0, turnedBack);
s = await closeTuner();
// The user's own scroll: touch drags on the dialog (CDP touch events), each held still before the finger
// lifts so no fling follows.
const userScroll = async (dy) => {
  const box = await page.evaluate(() => {
    const r = document.getElementById("dialog-content").getBoundingClientRect();
    return { x: r.left + r.width / 2, top: Math.max(r.top, 0), bottom: Math.min(r.bottom, innerHeight) };
  });
  const x = Math.round(box.x);
  let left = dy;
  while (Math.abs(left) > 0.5) {
    const step = Math.sign(left) * Math.min(Math.abs(left), (box.bottom - box.top) * 0.6);
    const y0 = step > 0 ? box.bottom - 12 : box.top + 12;
    const n = Math.max(4, Math.round(Math.abs(step) / 8));
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: Math.round(y0) }] });
    for (let i = 1; i <= n; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: Math.round(y0 - (step * i) / n) }] });
      await sleep(16);
    }
    for (let i = 0; i < 6; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: Math.round(y0 - step) }] });
      await sleep(30);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    left -= step;
    await sleep(250);
  }
  await sleep(150);
};
const scrollState = () =>
  page.evaluate(() => {
    const content = document.getElementById("dialog-content");
    return { scrollTop: Math.round(content.scrollTop * 100) / 100, scrollMax: Math.round((content.scrollHeight - content.clientHeight) * 100) / 100 };
  });
// Sideways with a message showing, scrolled to the pegs by touch: the user's scroll stands, through a
// turn upright and back (upright the dialog scrolls a little, so the browser can bring the pegs back),
// and through a resize.
await phone(568, 320);
await plan({ refuse: "NotReadableError" });
await page.evaluate(() => document.getElementById("tuner-btn").click()); // on a phone it may sit in a menu
await until((s) => s.retry, 6000);
for (let i = 0; i < 4; i++) {
  const { scrollTop, scrollMax } = await scrollState();
  if (scrollMax - scrollTop < 1) break;
  await userScroll(Math.min(scrollMax - scrollTop + 40, 400));
}
const byTouch = await scrollState();
await phone(320, 568);
const upright = await scrollState();
await phone(568, 320);
const roundTrip = { ...(await scrollState()), ...(await layout()) };
check(
  "Scrolled to the pegs by touch with a message showing, a turn upright and back leaves the user's scroll: Try again is not pulled into view",
  byTouch.scrollMax - byTouch.scrollTop < 1 && upright.scrollMax > 0 && !roundTrip.retryInView && Math.abs(roundTrip.scrollTop - byTouch.scrollTop) <= 2,
  { byTouch, upright, roundTrip },
);
await phone(592, 336);
const resized = { ...(await scrollState()), ...(await layout()) };
check(
  "…and so does a resize: Try again stays out of view, the dialog scrolled to its end",
  !resized.retryInView && resized.scrollTop >= resized.scrollMax - 1,
  { resized },
);
s = await closeTuner();
// Guitar hears D4 +17 cents as E4 with a hint, three lines on a phone 320px wide; then the microphone is
// lost. The meter holds the height it had with those three lines (read before the message is written).
await phone(320, 568);
await page.evaluate(() => document.getElementById("tuner-btn").click()); // on a phone it may sit in a menu
await until((s) => listening(s) && reading(s));
await page.selectOption("#tuner-preset", "guitar");
await until((s) => listening(s) && /Not this string/.test(s.status || ""), 6000);
await sleep(300);
const hinted = await layout();
await lose();
await until((s) => s.retry);
const hintLost = await layout();
check("320×568, Guitar's three-line hint, then a lost microphone: the pegs stay put", hinted.lines === 3 && Math.abs(hintLost.pegs - hinted.pegs) <= 1, { hinted, hintLost });
await page.selectOption("#tuner-preset", "chromatic");
s = await closeTuner();
// A tap with a finger at an element's centre: CDP touch events, on the emulated touch screen.
const tapOn = async (selector) => {
  const point = await page.evaluate((selector) => {
    const r = document.querySelector(selector).getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  }, selector);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  await sleep(40);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
};
const openInPage = () => page.evaluate(() => document.getElementById("tuner-btn").click()); // on a phone it may sit in a menu
const showDisplay = (mode) => page.evaluate((mode) => document.querySelector(`.tuner-modes button[data-mode="${mode}"]`).click(), mode);
const capture = async (name) => writeFileSync(join(out, name), Buffer.from((await cdp.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
const IS_BLOCKED = /^Microphone access is blocked\./;
// Sideways, the user's own scroll with a message showing: busy, scrolled by touch until the instrument
// menu is out of view, then Try again tapped (held while the microphone opens, then refused) and tapped
// again (listening). The dialog stays where the user's scroll left it. As Try again goes the meter takes
// its own layout back, and two things keep the browser's scroll anchoring from moving the dialog with
// it: tunerMicStatus puts the dialog's scroll back, and while Try again shows nothing in the meter is the
// anchor (style.css). At 568×320, 80 px of touch (to about 70 px), either one alone holds the dialog;
// without both, it jumped towards the pegs (to 217 px in the Needle display, 331 px in the Strobe
// display). At 780×360 in the Needle display, 130 px of touch (to about 115 px), the put-back is what
// holds it: without it the dialog went to its top.
for (const [width, height, mode, dy] of [
  [568, 320, "needle", 80],
  [568, 320, "strobe", 80],
  [780, 360, "needle", 130],
]) {
  await phone(width, height);
  await openInPage();
  await showDisplay(mode);
  await until((s) => listening(s) && reading(s));
  s = await closeTuner();
  await plan({ refuse: "NotReadableError" });
  await openInPage();
  await until((s) => s.retry, 6000);
  const busy = await scrollState();
  await userScroll(dy);
  const byUser = { ...(await scrollState()), ...(await layout()) };
  await plan({ gate: true, refuse: "NotAllowedError" });
  await tapOn("#tuner-retry");
  await until((s) => s.status === "Opening the microphone…", 3000);
  await sleep(300);
  const opening = await scrollState();
  await page.evaluate(() => window.__answer());
  await until((s) => s.retry && IS_BLOCKED.test(s.status || ""), 5000);
  await sleep(300);
  const again = { ...(await scrollState()), ...(await layout()) };
  await tapOn("#tuner-retry");
  await until((s) => listening(s) && reading(s));
  await sleep(300);
  const listened = await scrollState();
  check(
    `${width}×${height}, touch, ${mode} display: scrolled further by touch with a message showing, Try again (held, refused, then listening) leaves the dialog where the user's scroll left it`,
    byUser.scrollTop > busy.scrollTop + 50 &&
      byUser.retryInView &&
      [opening, again, listened].every((v) => Math.abs(v.scrollTop - byUser.scrollTop) <= 1) &&
      again.retryInView &&
      again.statusInView,
    { busy: busy.scrollTop, byUser: byUser.scrollTop, opening: opening.scrollTop, again: again.scrollTop, listened: listened.scrollTop },
  );
  s = await closeTuner();
}
// Sideways, in either display, listening with the pegs scrolled to by touch, then the microphone lost:
// the message and Try again come into view, and stay in view through a turn upright and back (each turn
// brings the message into view with Try again, as it came in). Listening again, the dialog goes back
// where the user's scroll left it, at the pegs.
for (const mode of ["needle", "strobe"]) {
  await phone(568, 320);
  await openInPage();
  await showDisplay(mode);
  await until((s) => listening(s) && reading(s));
  for (let i = 0; i < 4; i++) {
    const { scrollTop, scrollMax } = await scrollState();
    if (scrollMax - scrollTop < 1) break;
    await userScroll(Math.min(scrollMax - scrollTop + 40, 400));
  }
  const atPegs = await scrollState();
  await lose();
  await until((s) => s.retry);
  const lost = await layout();
  await phone(320, 568);
  const upright = await layout();
  await phone(568, 320);
  const back = await layout();
  await tapOn("#tuner-retry");
  await until((s) => listening(s) && reading(s));
  await sleep(300);
  const listened = await scrollState();
  check(
    `568×320, touch, ${mode} display: listening at the pegs, a lost microphone brings its message and Try again into view, and a turn upright and back keeps them there; listening again, the dialog is back at the pegs`,
    atPegs.scrollMax - atPegs.scrollTop < 1 &&
      [lost, upright, back].every((l) => l.statusInView && l.retryInView) &&
      Math.abs(listened.scrollTop - atPegs.scrollTop) <= 2,
    { atPegs, lost, upright, back, listened },
  );
  s = await closeTuner();
}
// A string's peg tapped with the microphone refused, on the 4-course bouzouki (an octave string, in the
// pegs' second row, or D4 in the first), the dialog scrolled only as far as brings the peg into view:
// its reference is named on the line at the meter's foot, right above the pegs, in view; and nothing
// moves, the dialog or the peg under the finger, though the peg turns Auto to Manual and, 320 px wide,
// the row above the note takes a second line, moving the message and Try again down in the meter. In
// trouble nothing in the meter is the browser's scroll anchor (style.css); without that rule the
// anchoring takes the first box of the meter in view, the line at its foot where the row above the note
// is out of view, and neither moves, so the dialog does not either. With the line left out of the
// anchoring, or under the note as it was, a box lower in the meter was the anchor, and the dialog
// followed the row's second line (38 px, D4 below).
const pegView = (midi) =>
  page.evaluate((midi) => {
    const content = document.getElementById("dialog-content");
    const view = content.getBoundingClientRect();
    const line = document.getElementById("tuner-cents");
    const range = document.createRange();
    range.selectNodeContents(line);
    const words = range.getBoundingClientRect();
    const info = document.querySelector(".tuner-info");
    return {
      scrollTop: Math.round(content.scrollTop * 10) / 10,
      pegTop: Math.round(document.querySelector(`.tuner-peg[data-midi="${midi}"]`).getBoundingClientRect().top * 10) / 10,
      line: line.textContent,
      lineInView: words.height > 0 && words.top >= view.top - 0.5 && words.bottom <= view.bottom + 0.5,
      auto: document.getElementById("tuner-auto").textContent,
      row: Math.round(info.getBoundingClientRect().height),
    };
  }, midi);
for (const [width, height, mode, midi, label] of [
  [320, 568, "needle", 60, "C4"],
  [320, 568, "strobe", 62, "D4"], // where the dialog followed the row 38 px (the line under the note, no rule)
  [320, 568, "strobe", 60, "C4"],
  [360, 640, "strobe", 62, "D4"],
]) {
  await phone(width, height);
  await openInPage();
  await showDisplay(mode);
  await page.selectOption("#tuner-preset", "tetrachordo");
  await until((s) => listening(s) && reading(s));
  s = await closeTuner();
  await plan({ refuse: "NotAllowedError" });
  await openInPage();
  await until((s) => s.retry, 6000);
  const peg = `.tuner-peg[data-midi="${midi}"]`;
  await page.evaluate((peg) => {
    const content = document.getElementById("dialog-content");
    const view = content.getBoundingClientRect();
    const box = document.querySelector(peg).getBoundingClientRect();
    if (box.bottom > view.bottom - 4) content.scrollTop += box.bottom - view.bottom + 8;
  }, peg);
  await sleep(200);
  const atTap = await pegView(midi);
  await tapOn(peg);
  await sleep(900);
  const tapped = await pegView(midi);
  s = await tuner();
  await capture(`05-peg-${label}-${mode}-${width}x${height}.png`);
  check(
    `${width}×${height}, touch, ${mode} display: a string's peg (${label}) tapped with the microphone refused names its reference above the pegs, in view, and neither the dialog nor the peg moves`,
    new RegExp(`^${label} reference · \\d+\\.\\d Hz$`).test(tapped.line) &&
      tapped.lineInView &&
      tapped.auto === "Manual" &&
      Math.abs(tapped.scrollTop - atTap.scrollTop) <= 1 &&
      Math.abs(tapped.pegTop - atTap.pegTop) <= 1 &&
      s.retry &&
      IS_BLOCKED.test(s.status || ""),
    { atTap, tapped },
  );
  await tapOn(peg); // the second tap lets the meter go
  await page.selectOption("#tuner-preset", "chromatic");
  s = await closeTuner();
}
// Auto tapped with the microphone refused, the dialog scrolled so its top edge cuts the row above the
// note just above the row's middle, the line at the meter's foot below its view (the Strobe display on a
// small phone, 320×480): Manual is wider, the row takes a second line, and the message and Try again
// move down in the meter. Nothing outside the meter moves, the dialog or Auto under the finger: in
// trouble nothing in the meter is the browser's scroll anchor (style.css), and without that rule the
// anchoring takes Auto, the first box in view, cut by the edge, which stays put. With the rule on the
// meter alone, not on what it holds, it took the line beside Auto that only a screen reader hears
// (positioned absolutely, centred in the row, so taken apart from the meter), and the dialog followed it
// 20 px. The check after this one reads the rule itself.
const autoView = () =>
  page.evaluate(() => {
    const content = document.getElementById("dialog-content");
    const view = content.getBoundingClientRect();
    const inView = (el) => {
      const r = el.getBoundingClientRect();
      return r.height > 0 && r.top >= view.top - 0.5 && r.bottom <= view.bottom + 0.5;
    };
    const row = document.querySelector(".tuner-info").getBoundingClientRect();
    return {
      scrollTop: Math.round(content.scrollTop * 10) / 10,
      autoTop: Math.round(document.getElementById("tuner-auto").getBoundingClientRect().top * 10) / 10,
      auto: document.getElementById("tuner-auto").textContent,
      row: Math.round(row.height),
      rowCut: row.top < view.top - 1,
      hintInView: inView(document.getElementById("tuner-auto-tip")),
      lineInView: inView(document.getElementById("tuner-cents")),
      statusInView: inView(document.getElementById("tuner-status")),
    };
  });
await phone(320, 480);
await openInPage();
await showDisplay("strobe");
await until((s) => listening(s) && reading(s));
s = await closeTuner();
await plan({ refuse: "NotAllowedError" });
await openInPage();
await until((s) => s.retry, 6000);
await page.evaluate(() => {
  const content = document.getElementById("dialog-content");
  const row = document.querySelector(".tuner-info").getBoundingClientRect();
  content.scrollTop += row.top + row.height / 2 - 4 - content.getBoundingClientRect().top;
});
await sleep(200);
const beforeAuto = await autoView();
// The finger on Auto's part in view.
const autoPoint = await page.evaluate(() => {
  const r = document.getElementById("tuner-auto").getBoundingClientRect();
  const top = Math.max(r.top, document.getElementById("dialog-content").getBoundingClientRect().top);
  return { x: Math.round(r.left + r.width / 2), y: Math.round((top + r.bottom) / 2) };
});
await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [autoPoint] });
await sleep(40);
await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
await sleep(600);
const afterAuto = await autoView();
s = await tuner();
check(
  "320×480, touch, Strobe display: Auto tapped with the microphone refused, the row above the note cut by the dialog's top edge, turns to Manual and the row takes a second line, and neither the dialog nor Auto moves",
  beforeAuto.rowCut &&
    beforeAuto.hintInView &&
    !beforeAuto.lineInView &&
    beforeAuto.statusInView &&
    afterAuto.auto === "Manual" &&
    afterAuto.row > beforeAuto.row + 20 &&
    Math.abs(afterAuto.scrollTop - beforeAuto.scrollTop) <= 1 &&
    Math.abs(afterAuto.autoTop - beforeAuto.autoTop) <= 1 &&
    s.retry,
  { beforeAuto, afterAuto },
);
// The rule itself: while Try again shows, nothing in the meter can be the browser's scroll anchor, the
// meter or anything it holds, the lines only a screen reader hears included (positioned absolutely, they
// are reached apart from the meter). It backs up what keeps the dialog still without it: the line at
// the meter's foot or the row above the note as the anchor, and tunerMicStatus's put-back of the
// dialog's scroll as Try again goes. With neither the rule nor the put-back, Try again pressed after the
// user's own scroll on a phone held sideways jumped the dialog towards the pegs (above).
const anchoring = await page.evaluate(() => {
  const meter = document.querySelector(".tuner-meter");
  const boxes = [meter, ...meter.querySelectorAll("*")];
  const anchors = boxes.filter((el) => getComputedStyle(el).getPropertyValue("overflow-anchor") !== "none");
  return {
    trouble: meter.classList.contains("mic-trouble") && !document.getElementById("tuner-retry").hidden,
    held: ["tuner-auto-tip", "tuner-said", "tuner-cents", "tuner-status", "tuner-retry"].every((id) => meter.contains(document.getElementById(id))),
    boxes: boxes.length,
    anchors: anchors.length,
    some: anchors.slice(0, 6).map((el) => el.id || el.getAttribute("class") || el.tagName),
  };
});
check(
  "…and meanwhile nothing in the meter can be the browser's scroll anchor: overflow-anchor is none on the meter and on all it holds, the lines only a screen reader hears included",
  anchoring.trouble && anchoring.held && anchoring.boxes > 20 && anchoring.anchors === 0,
  anchoring,
);
await tapOn("#tuner-auto"); // Auto again
s = await closeTuner();
// A setting typed in: the tuner's settings, Concert A in hertz (a number input), at the foot of the
// dialog's view with Try again in view above it. With that field focused, only the page's height
// changes, as the on-screen keyboard makes it, and Try again's touch area goes out of view under it: the
// dialog keeps its scroll, and the field the focus. With no text field focused, a resize brings Try
// again back into view.
await phone(390, 844);
await openInPage();
await showDisplay("needle");
await until((s) => listening(s) && reading(s));
s = await closeTuner();
await plan({ refuse: "NotAllowedError" });
await openInPage();
await until((s) => s.retry, 6000);
await page.evaluate(() => document.getElementById("tuner-settings-btn").click());
await sleep(900); // the settings' own scroll into view
await page.evaluate(() => {
  const content = document.getElementById("dialog-content");
  const view = content.getBoundingClientRect();
  content.scrollTop += document.getElementById("tuner-a4").getBoundingClientRect().bottom - (view.bottom - 12);
});
await sleep(200);
await page.evaluate(() => document.getElementById("tuner-a4").focus({ preventScroll: true }));
const typing = { ...(await scrollState()), ...(await layout()), focus: (await tuner()).focus };
// The keyboard takes the room under Try again's touch area, and 20 px of it (the dialog's view shrinks
// with the page, though not as far).
let keyboardTop = 844;
for (let i = 0; i < 4; i++) {
  const spare = await page.evaluate(() => {
    const view = document.getElementById("dialog-content").getBoundingClientRect();
    return Math.floor(view.bottom - (document.getElementById("tuner-retry").getBoundingClientRect().bottom + 7));
  });
  if (spare <= -20) break;
  keyboardTop -= spare + 30;
  await phone(390, keyboardTop);
}
const keyboard = { ...(await scrollState()), ...(await layout()), focus: (await tuner()).focus };
check(
  "390×844, touch: Concert A focused in the settings, Try again in view above it, a change of the page's height alone (the on-screen keyboard, over Try again) leaves the dialog's scroll and the focus as they were",
  typing.retryInView && typing.focus === "tuner-a4" && !keyboard.retryInView && Math.abs(keyboard.scrollTop - typing.scrollTop) <= 1 && keyboard.focus === "tuner-a4",
  { keyboardTop, typing, keyboard },
);
await page.evaluate(() => document.activeElement.blur());
await phone(390, keyboardTop - 10);
const unfocused = { ...(await scrollState()), ...(await layout()) };
check("…and with no text field focused, a resize brings Try again back into view", unfocused.retryInView && unfocused.statusInView, { keyboard, unfocused });
s = await closeTuner();
// The Strobe display on a phone 320 px wide, its meter taller: the next three checks cover in that
// display what the Needle display's checks above cover (the meter holding the height it had as Try
// again appeared, read in the dialog once full screen has closed). A silent microphone, Android's
// message (six lines, the longest): the message and Try again in view, the pegs within 2 px of where
// they were while listening.
await phone(320, 568);
await openInPage();
await showDisplay("strobe");
await until((s) => listening(s) && reading(s));
const strobePegs = (await layout()).pegs;
s = await closeTuner();
await plan({ silent: true });
await openInPage();
s = await until((s) => s.retry, 6000);
const strobeSilent = await layout();
await capture("06-strobe-silent-320x568.png");
check(
  "320×568, touch, Strobe display: a silent microphone (Android's six-line message) leaves the message and Try again in view, and the pegs within 2px of where they were while listening",
  /^The microphone hears nothing at all\./.test(s.status || "") &&
    strobeSilent.lines >= 6 &&
    strobeSilent.statusInView &&
    strobeSilent.retryInView &&
    Math.abs(strobeSilent.pegs - strobePegs) <= 2,
  { strobePegs, strobeSilent },
);
s = await closeTuner();
// Guitar's three-line hint in the Strobe display, then a lost microphone: the pegs stay put.
await openInPage();
await until((s) => listening(s) && reading(s));
await page.selectOption("#tuner-preset", "guitar");
await until((s) => listening(s) && /Not this string/.test(s.status || ""), 6000);
await sleep(300);
const strobeHinted = await layout();
await lose();
await until((s) => s.retry);
const strobeHintLost = await layout();
check(
  "320×568, Strobe display, Guitar's three-line hint, then a lost microphone: the pegs stay put",
  strobeHinted.lines === 3 && Math.abs(strobeHintLost.pegs - strobeHinted.pegs) <= 1,
  { strobeHinted, strobeHintLost },
);
await page.selectOption("#tuner-preset", "chromatic");
s = await closeTuner();
// A lost microphone in full screen (Strobe display, a phone 320 px wide): full screen closes, and the
// meter keeps the height it had in the dialog while listening, not full screen's, so the pegs are where
// they were in the dialog, and Try again is in view.
const meterBox = () =>
  page.evaluate(() => {
    const meter = document.querySelector(".tuner-meter").getBoundingClientRect();
    return {
      full: document.querySelector(".tuner-meter").classList.contains("full"),
      height: Math.round(meter.height),
      pegs: Math.round(document.querySelector(".tuner-refs").getBoundingClientRect().top - meter.top),
    };
  });
await openInPage();
await until((s) => listening(s) && reading(s));
const inDialog = await meterBox();
await page.evaluate(() => document.getElementById("tuner-full").click());
await page.waitForFunction(() => document.querySelector(".tuner-meter").classList.contains("full"));
await sleep(300);
const inFull = await meterBox();
await lose();
s = await until((s) => s.retry);
await sleep(300);
const fullLost = { ...(await meterBox()), ...(await layout()) };
await capture("07-strobe-full-screen-lost-320x568.png");
check(
  "320×568, touch, Strobe display: a microphone lost in full screen closes it; the meter keeps its height in the dialog, not full screen's, the pegs where they were while listening, Try again in view",
  inFull.full &&
    inFull.height > inDialog.height + 40 &&
    !fullLost.full &&
    Math.abs(fullLost.height - inDialog.height) <= 1 &&
    Math.abs(fullLost.pegs - inDialog.pegs) <= 1 &&
    fullLost.retryInView,
  { inDialog, inFull: inFull.height, fullLost },
);
await showDisplay("needle");
s = await closeTuner();
await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: false });
await cdp.send("Emulation.clearDeviceMetricsOverride");
await cdp.detach();
// Clearing the override also dropped the window's 1440×900 (Playwright's): set it again, by a change.
await page.setViewportSize({ width: 1439, height: 900 });
await page.setViewportSize({ width: 1440, height: 900 });
const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, coarse: matchMedia("(pointer: coarse)").matches }));
check("Back at 1440×900 with a mouse after the phone sizes", size.width === 1440 && size.height === 900 && !size.coarse, size);

check("Every microphone the tuner opened was let go in the end", s.live === 0 && s.opened > 0, { opened: s.opened, live: s.live });
check("Every request to take back the audio route carried OpenStand's bridge token", s.tokens.length === 1 && s.tokens[0] === "e2e-token", s.tokens);
check("No console errors", report.errors.length === 0, report.errors.slice(0, 5));
await finish();
