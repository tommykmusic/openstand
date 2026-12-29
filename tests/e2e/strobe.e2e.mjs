// End-to-end check of the tuner's strobe in the built app (showTuner in src/main.js, the worklet in
// public/worklets/strobe/strobe-worklet.js, src/audio/strobe.js, src/practice/ui/strobe-view.js and
// tuner-controls.js). Chromium's fake microphone plays tones this run writes, each holding whole periods
// so the tone joins up where it starts again; the input still jumps a little there, which moves the
// strobe's waves at once:
// 1. D4 16.6 cents sharp (296.5 Hz, three overtones). The Strobe display reads it to a tenth of a cent,
//    its waves moving up at about six a second (read at every frame the page paints); Needle or
//    Strobe's focus ring (inside the button), the lamps, the level meter (amber at the top, red with a
//    ring round the meter only when it clips, held a second), the strobe's lanes (opaque, the
//    background colour only between them), the readout's three modes (its name for a screen reader
//    saying the reading in words, and no reading on a live region), whole cents, Concert A (dragged with
//    the keyboard to 444.2 Hz, where the tone is 0.19 cent sharp and the waves all but stand still),
//    the transposition (and back, the readout never blanking, though the detector misses a few frames),
//    a temperament (named in full on the meter; the picker's order and headings), a string's own offset
//    (reset from the keyboard, which keeps the focus, and said again when pressed again), the colours'
//    names, Manual (Auto and Manual with no pressed state; its note mint in tune), full screen (the rest
//    of the dialog inert, Tab kept in it, the focus on its way out and back on its button after; on a
//    white background nothing light round the lanes; it stays through the background, a screen reader
//    hearing the pause and the return; Escape leaves it first), the microphone lost (in full screen,
//    said on a line a screen reader hears before full screen closes, the pegs then where they were in
//    the dialog and the focus on Try again; a setting's line meanwhile giving way to the trouble again
//    after six seconds; while calibrating or learning the room, which ends with it; the strobe's frames
//    stop until Try again), the input's switches (Hum filter, Gain +24 dB) and the level meter, the hum
//    filter refusing to learn while a note plays, calibration (naming Concert A as its row does; on
//    Guitar too, against the D4 played rather than its nearest string; refused 16.6 cents off, quoting
//    the whole of it when a calibration is set), the settings coming back on the next opening, and the
//    strobe's frames stopping when the tuner closes.
// 2. Mains hum alone (50, 100 and 150 Hz, quiet): no note, and nothing dim, a second later either; Concert A
//    shows once in the Needle display; Manual keeps its note through a change of Concert A; Chromatic's
//    Manual note steps a semitone at a tap; on phones 320 to 390 px wide and on its side the top row, the
//    note line and full screen's readout fit, and the dialog itself never scrolls (only its content); a
//    white background in full screen paints only the strobe's own area; on a touch screen the steps and
//    full screen's way out take a tap 44 px across, beside a dim note and lamp too; the hum filter learns
//    the hum, keeps it and lets it go.
// 3. B0 7.4 cents sharp (31 Hz) and 4. E7 2.9 cents sharp (2641.5 Hz): the ends of the range.
// 5. A microphone made in the page, its tone changed as the run goes: the readout's name follows a
//    gliding note at most every 400 ms; back from the background the readout never shows the strobe's
//    reading from before; as the note ends every number shown is still the note's, with a mains hum behind
//    it too, and then the needle and its line go back to rest with the lamps; a note no longer heard goes
//    dim about half a second after its end, all the meter says about it, the green of one in tune too, in
//    either display, in full screen and in Manual, with a short fade (none with reduced motion), still easy
//    to read, its name for a screen reader saying "Last heard", also as the readout is pressed then; it
//    stays dim at the dots, and as Concert A changes; a drop-out of 0.2 s dims nothing, nor does a setting's
//    line go dim, or a lost microphone's message or a peg's line then; the next note, a switch to Auto, a
//    string chosen by its peg and coming back from the background are bright at once; a string is followed
//    while its peg is turned, slowly or quickly, though it has faded too far for the detector; a quiet
//    pluck, heard only as it starts, ends on the string's own pitch; a string far from its note reads as far
//    as it is; on a phone 320 px wide the pegs stay put as a note starts and ends.
// 6. A refused, a silent and a lost microphone in the Strobe display, at 1440×900 and on touch phones
//    (320×568, 390×844 and 568×320): Try again with its touch area in view with the message, scrolled to
//    no further, the row above the note and the pegs where they were while listening; the strobe (idle,
//    with no frames), the readout, the lamps, the input row and full screen's button gone, out of reach
//    of a tap and of the focus. At each size a peg tapped meanwhile (the settings closed) names its
//    reference on the line under the note, at the meter's foot right above the pegs, in view with the
//    peg; Needle and back leaves the pegs put; in the Needle display on a phone 320 px wide the lamps go
//    too. Sideways (568×320), in either display, Try again tapped after a busy microphone: refused again,
//    scrolled no further than a fresh refusal; listening, the dialog back at its top with the note in
//    view. A silent microphone, still open, ends a calibration or the hum filter's learning under way
//    with no line of its own; meanwhile Calibrate… says it needs the tuner listening and a new Concert A
//    empties a peg's line.
// 7. The strobe that starts late, never, or cannot run, and a processor that fails while it runs, in a
//    copy of the app with two test-only worklet modules (the microphone a tone made in the page):
//    Calibrate… pressed the moment the tuner listens waits for the strobe, its four seconds starting with
//    it, and ends after 3 s if it never starts, or as its module fails to load; the strobe unavailable,
//    the line over its lanes says so, and it asks for no frames; after a real processor failure the
//    readout and the needle follow the note from the detector, which goes dim as it ends here too,
//    Calibrate… is refused, and back from the background the strobe runs again; a failure while
//    calibrating ends the calibration at once.
// After `npm run build`:
//   node tests/e2e/strobe.e2e.mjs [outDir]
// APP_DIR may point at another app folder holding dist/ and desktop/. Electron's window is hidden and
// muted (tests/e2e/hidden-app.mjs): nothing is heard, and no real microphone is opened. The profiles, the
// tones, screenshots and report.json go to outDir, and section 7's copy of the app until the run ends.
// No network. Exits 1 when a check fails.
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { colorScheme, hiddenAppDir } from "./hidden-launch.mjs";
import { ribbonShape } from "../../src/practice/ui/strobe-view.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const project = resolve(process.env.APP_DIR || root);
const require = createRequire(join(root, "package.json"));
const { _electron } = require("playwright-core");
const electronPath = require("electron");

const out = resolve(process.argv[2] || join(tmpdir(), "openstand-strobe"));
mkdirSync(out, { recursive: true });
const report = { checks: [], errors: [] };
const check = (name, pass, detail = "") => {
  report.checks.push({ name, pass: Boolean(pass), detail });
  console.log((pass ? "PASS " : "FAIL ") + name + (detail !== "" ? "  — " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : ""));
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const cents = (hz, ref) => 1200 * Math.log2(hz / ref);
const noteHz = (midi, a4 = 440) => a4 * 2 ** ((midi - 69) / 12);

// 2 s of 16-bit mono at 48 kHz. Every partial must hold whole periods in 2 s (a multiple of 0.5 Hz).
function writeTone(name, partials, level) {
  const RATE = 48000;
  const samples = RATE * 2;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(RATE, 24);
  wav.writeUInt32LE(RATE * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples * 2, 40);
  const total = partials.reduce((sum, [, gain]) => sum + gain, 0);
  for (let i = 0; i < samples; i++) {
    const t = i / RATE;
    let v = 0;
    for (const [hz, gain] of partials) v += gain * Math.sin(2 * Math.PI * hz * t);
    wav.writeInt16LE(Math.round((v / total) * level * 32767), 44 + i * 2);
  }
  const file = join(out, name);
  writeFileSync(file, wav);
  return file;
}
const harmonics = (hz, gains) => gains.map((gain, i) => [hz * (i + 1), gain]);

const pageErrors = [];
let app = null;
let finished = false;
let strobeTestApp = null; // section 7's copy of the app, removed when the run ends
async function closeApp() {
  if (!app) return;
  const child = app.process();
  await Promise.race([app.close().catch(() => {}), sleep(10000)]);
  if (child.exitCode === null) child.kill();
  app = null;
}
async function finish(code) {
  if (finished) return;
  finished = true;
  writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));
  const failed = report.checks.filter((c) => !c.pass);
  console.log(`\n${report.checks.length - failed.length}/${report.checks.length} checks passed; ${pageErrors.length} page errors`);
  for (const e of pageErrors.slice(0, 10)) console.log("  " + e);
  await closeApp();
  if (strobeTestApp) {
    try {
      rmSync(strobeTestApp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch (error) {
      console.log(`  Section 7's copy of the app is left in ${strobeTestApp} (${error.code || error}).`);
    }
  }
  process.exit(code ?? (failed.length || pageErrors.length ? 1 : 0));
}
setTimeout(() => {
  check("The run finished in time", false);
  void finish(1);
}, 10 * 60 * 1000).unref();
for (const event of ["unhandledRejection", "uncaughtException"]) {
  process.on(event, (error) => {
    check("The run itself raised no error", false, String(error?.stack || error));
    void finish(1);
  });
}

const appFolder = hiddenAppDir(join(out, "app"), project);
const profile = mkdtempSync(join(out, "profile-")); // one profile: the settings carry over between launches

// Launches the app (or the one hidden app `folder` runs: section 7's copy) with `tone` as its microphone
// and returns its page.
async function launch(tone, folder = appFolder) {
  await closeApp();
  app = await _electron.launch({
    colorScheme,
    executablePath: electronPath,
    args: [
      folder,
      "--user-data-dir=" + profile,
      "--autoplay-policy=no-user-gesture-required",
      "--use-fake-device-for-media-stream",
      "--use-file-for-fake-audio-capture=" + tone,
    ],
    cwd: project,
    timeout: 60000,
  });
  const page = await app.firstWindow();
  page.on("console", (m) => {
    if (m.type() === "error" && !/Permissions policy violation/.test(m.text())) report.errors.push("[console] " + m.text());
  });
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setAudioMuted(true));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForSelector(".engraving-measure", { timeout: 60000 });
  // The microphone's streams, so a check can take one away, and a count of the frames the strobe
  // display asks for (StrobeView passes its bound `frame` method, the only one of that name).
  await page.evaluate(() => {
    const media = navigator.mediaDevices;
    const open = media.getUserMedia.bind(media);
    window.__streams = [];
    media.getUserMedia = async (constraints) => {
      const stream = await open(constraints);
      window.__streams.push(stream);
      return stream;
    };
    const ask = window.requestAnimationFrame.bind(window);
    window.__strobeFrames = 0;
    window.requestAnimationFrame = (callback) => {
      if (callback?.name === "bound frame") window.__strobeFrames++;
      return ask(callback);
    };
  });
  return page;
}

// What the tuner shows.
const state = (page) =>
  page.evaluate(() => {
    const el = (id) => document.getElementById(id);
    const value = (id) => el(id)?.textContent.trim();
    const meter = document.querySelector(".tuner-meter");
    return {
      open: document.querySelector("#dialog").open,
      mode: meter?.dataset.mode,
      note: value("tuner-note"),
      cents: value("tuner-cents"),
      readout: value("tuner-readout-value"),
      readoutName: el("tuner-readout")?.getAttribute("aria-label"),
      readoutInTune: el("tuner-readout")?.classList.contains("in-tune"),
      flat: el("tuner-flat")?.classList.contains("lit"),
      sharp: el("tuner-sharp")?.classList.contains("lit"),
      status: value("tuner-status"),
      said: value("tuner-said"),
      saidShown: el("tuner-said") ? getComputedStyle(el("tuner-said")).display !== "none" : null,
      auto: value("tuner-auto"),
      autoTitle: el("tuner-auto")?.title,
      autoTip: value("tuner-auto-tip"),
      autoPressed: el("tuner-auto")?.hasAttribute("aria-pressed"),
      steps: el("tuner-note-down")?.hidden === false && el("tuner-note-up")?.hidden === false,
      noteSaid: value("tuner-note-said"),
      concert: value("tuner-concert"),
      transpose: value("tuner-transpose"),
      temper: value("tuner-temper-tag"),
      lit: Number(el("tuner-level")?.dataset.lit || 0),
      clipped: el("tuner-level")?.classList.contains("clipped"),
      noise: el("tuner-noise")?.getAttribute("aria-pressed"),
      boost: el("tuner-boost")?.getAttribute("aria-pressed"),
      strobeOff: el("tuner-strobe-off") ? !el("tuner-strobe-off").hidden : null,
      full: Boolean(meter?.classList.contains("full")),
      fullName: el("tuner-full")?.getAttribute("aria-label"),
      fullTitle: el("tuner-full")?.title,
      fullPressed: el("tuner-full")?.hasAttribute("aria-pressed"),
      focus: document.activeElement?.id || document.activeElement?.tagName,
      inert: [...document.querySelectorAll("#dialog [inert]")].map((e) => e.id || e.className),
      calibration: value("tuner-calibration"),
      retry: el("tuner-retry")?.hidden === false,
      needle: parseFloat(el("tuner-needle")?.style.left),
      needleInTune: el("tuner-needle")?.classList.contains("in-tune"),
      // What is dim now, of what goes dim once a note is no longer heard (the lamps: watchMeter, section 5).
      dim: ["tuner-note", "tuner-readout-value", "tuner-cents", "tuner-needle", "tuner-status"].filter((id) => el(id) && Number(getComputedStyle(el(id)).opacity) < 1),
    };
  });
// A reading to a tenth of a cent can take a moment to settle after a change (a new target, the
// meter reset): up to 20 s, generous for a busy machine.
async function until(page, test, ms = 20000) {
  const end = Date.now() + ms;
  let s = await state(page);
  while (!test(s) && Date.now() < end) {
    await sleep(100);
    s = await state(page);
  }
  return s;
}
// The number in the readout ("+16.6 ¢", "−3.0 ¢", "296.50 Hz", "MIDI 62.17").
const readoutNumber = (s) => Number(String(s.readout).replace("−", "-").replace(/[^\d.+-]/g, ""));
const near = (s, value, tolerance) => Math.abs(readoutNumber(s) - value) <= tolerance;
// How the ribbon in the strobe's first lane moves over `ms`: how far, in waves (up positive), and how
// fast, in waves a second. A column where the ribbon swings furthest right, which it reaches once a wave,
// is read at every frame the page paints. The waves are alike, so matching a frame's column with the
// first frame's says only where they are within a wave: each frame's is taken as the one nearest to where
// the frame before had them. That holds while no frame comes more than 1/12 s after the one before, the
// time the fastest waves (six a second) take to move half their length. A measure with a later frame, in
// it or in the 100 ms of frames before it (the ribbons glide, so they catch up over the frames after a
// late one), is taken again, five times at most. (Two columns taken a set time apart would read a late
// frame on a busy machine as the waves moving the other way.)
const waveMotion = async (page, ms) => {
  const { width, ratio } = await page.evaluate(() => ({ width: document.getElementById("tuner-strobe").width, ratio: globalThis.devicePixelRatio || 1 }));
  const lane = (width - 3 * 8 * ratio) / 4;
  const { swing, period } = ribbonShape(lane, 9 * ratio, ratio);
  const crest = Math.round(lane / 2 + swing);
  for (let tries = 1; ; tries++) {
    const { frames, latest } = await page.evaluate(async ({ ms, crest }) => {
      const canvas = document.getElementById("tuner-strobe");
      const g = canvas.getContext("2d");
      const strip = () => {
        const data = g.getImageData(crest, 0, 1, canvas.height).data;
        const column = [];
        for (let i = 0; i < data.length; i += 4) column.push(data[i] + data[i + 1] + data[i + 2]);
        return column;
      };
      const frames = [];
      let first = null;
      let before = null;
      let latest = 0;
      await new Promise((done) => {
        const take = (at) => {
          if (first === null) first = at;
          else latest = Math.max(latest, at - before);
          before = at;
          if (at - first >= 100) frames.push({ at, column: strip() });
          if (frames.length > 1 && at - frames[0].at >= ms) done();
          else requestAnimationFrame(take);
        };
        requestAnimationFrame(take);
      });
      return { frames, latest };
    }, { ms, crest });
    let shift = 0;
    for (const { column } of frames.slice(1)) {
      const within = stripShift(frames[0].column, column, Math.floor(period / 2) - 1);
      shift = within + period * Math.round((shift - within) / period);
    }
    const seconds = (frames.at(-1).at - frames[0].at) / 1000;
    if (latest <= 1000 / 12 || tries === 5) {
      return { waves: shift / period, perSecond: shift / period / seconds, ms: Math.round(seconds * 1000), frames: frames.length, latestMs: Math.round(latest), tries };
    }
  }
};
// How far (in pixels, up positive) the waves moved between two columns: the shift that matches best.
function stripShift(a, b, most) {
  let best = 0;
  let bestError = Infinity;
  for (let shift = -most; shift <= most; shift++) {
    let error = 0;
    let count = 0;
    for (let y = most; y < a.length - most; y++) {
      const z = y - shift;
      if (z < 0 || z >= b.length) continue;
      error += Math.abs(a[y] - b[z]);
      count++;
    }
    if (count && error / count < bestError) {
      bestError = error / count;
      best = shift;
    }
  }
  return best;
}
const openTuner = async (page) => {
  await page.click("#tuner-btn");
  return until(page, (s) => s.open && s.status !== "Opening the microphone…");
};
const closeTuner = async (page) => {
  await page.keyboard.press("Escape");
  return until(page, (s) => !s.open);
};
const setting = (page, selector, value) => page.selectOption(selector, value);
// The page told it went to the background, or came back (Electron's hidden window stays visible).
const background = (page, hidden) =>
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
// The microphone taken away: its track ends, as when it is unplugged or the permission is taken back.
const lose = (page) => page.evaluate(() => window.__streams.at(-1).getAudioTracks()[0].dispatchEvent(new Event("ended")));
const LOST = /^The microphone was disconnected\./;
// How many frames the strobe display asks for in `ms`.
const strobeFrames = (page, ms) =>
  page.evaluate(async (ms) => {
    const from = window.__strobeFrames;
    await new Promise((done) => setTimeout(done, ms));
    return window.__strobeFrames - from;
  }, ms);
// Where the reference pegs sit under the top of the meter.
const pegsBelowMeter = (page) =>
  page.evaluate(() => {
    const top = (selector) => document.querySelector(selector).getBoundingClientRect().top;
    return Math.round(top(".tuner-refs") - top(".tuner-meter"));
  });
// The app's colours as getComputedStyle gives them: --mint, --amber, the level meter's red, the panel.
const MINT = "rgb(99, 223, 190)";
const AMBER = "rgb(245, 185, 95)";
const RED = "rgb(239, 107, 107)";
const PANEL = "rgb(26, 32, 40)";
// The level meter: whether it shows clipping, the ring round it, and the colour of each light lit.
const levelColours = (page) =>
  page.evaluate(() => {
    const meter = document.getElementById("tuner-level");
    return {
      clipped: meter.classList.contains("clipped"),
      ring: getComputedStyle(meter).boxShadow,
      lit: [...meter.children].filter((light) => light.classList.contains("on")).map((light) => getComputedStyle(light).backgroundColor),
    };
  });
// The tuner's layout where it gets tight: the room in the preset's menu for its longest name, whether
// Needle or Strobe and the settings button stand together on one line inside the top row, how many lines
// the note takes, whether the note line holds its parts and its lamps are round; in full screen, how many
// lines the readout's longest values take there (a copy of the readout, holding each in turn).
const layoutAt = (page) =>
  page.evaluate(() => {
    const rect = (el) => el.getBoundingClientRect();
    const lines = (el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
    };
    const select = document.getElementById("tuner-preset");
    const style = getComputedStyle(select);
    const probe = document.createElement("span");
    probe.style.cssText = `position:absolute;visibility:hidden;white-space:pre;font:${style.font};letter-spacing:${style.letterSpacing}`;
    document.body.append(probe);
    const widest = Math.max(
      ...[...select.options].map((option) => {
        probe.textContent = option.text;
        return rect(probe).width;
      }),
    );
    probe.remove();
    const row = rect(document.querySelector(".tuner-top"));
    const modes = rect(document.querySelector(".tuner-modes"));
    const gear = rect(document.getElementById("tuner-settings-btn"));
    const line = rect(document.querySelector(".tuner-noteline"));
    const note = document.getElementById("tuner-note");
    const lamps = ["tuner-flat", "tuner-sharp"].map((id) => rect(document.getElementById(id)));
    const parts = [...lamps, rect(note), ...[...document.querySelectorAll(".tuner-step")].filter((step) => !step.hidden).map(rect)];
    const values = {};
    if (document.querySelector(".tuner-meter.full")) {
      const readout = document.getElementById("tuner-readout");
      for (const text of ["6200.00 Hz", "MIDI 111.49", "−1200.0 ¢"]) {
        const copy = readout.cloneNode(true);
        copy.removeAttribute("id");
        copy.firstElementChild.removeAttribute("id");
        copy.firstElementChild.textContent = text;
        readout.after(copy);
        const r = rect(copy);
        values[text] = { lines: lines(copy.firstElementChild), inside: r.left >= 0 && r.right <= innerWidth };
        copy.remove();
      }
    }
    return {
      size: `${innerWidth} × ${innerHeight}`,
      room: Math.round(select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)),
      widest: Math.ceil(widest),
      together: Math.abs(modes.top - gear.top) < 4 && gear.left >= modes.right && modes.left >= row.left - 0.5 && gear.right <= row.right + 0.5,
      note: note.textContent,
      noteLines: lines(note),
      lineHolds: parts.every((r) => r.left >= line.left - 0.5 && r.right <= line.right + 0.5),
      round: lamps.every((r) => r.width > 0 && Math.abs(r.width - r.height) < 0.5),
      values,
    };
  });

// ── 1. D4 16.6 cents sharp ──
const D4 = 296.5;
const D4_CENTS = cents(D4, noteHz(62));
const d4Tone = writeTone("d4-plus-16.6-cents.wav", harmonics(D4, [1, 0.5, 0.33, 0.25]), 0.5);
let page = await launch(d4Tone);
let s = await openTuner(page);
check("The tuner opens on the needle, as before", s.mode === "needle" && s.auto === "Auto" && s.concert === "A4 440.0 Hz" && s.transpose === "+0 · Key C", s);
// Needle or Strobe from the keyboard: the focus ring is drawn inside the button, so none of it is cut
// off by the rounded group the two buttons share.
await page.focus("#tuner-preset");
await page.keyboard.press("Tab");
const ring = await page.evaluate(() => {
  const focus = document.activeElement;
  const style = getComputedStyle(focus);
  return {
    mode: focus.dataset.mode,
    visible: focus.matches(":focus-visible"),
    outline: style.outlineStyle,
    width: parseFloat(style.outlineWidth),
    offset: parseFloat(style.outlineOffset),
  };
});
check(
  "Tab from the preset reaches Needle, with its focus ring drawn wholly inside the button",
  ring.mode === "needle" && ring.visible && ring.outline === "solid" && ring.width >= 2 && ring.offset <= -ring.width,
  ring,
);
await page.click('.tuner-modes button[data-mode="strobe"]');
s = await until(page, (s) => s.mode === "strobe" && s.note === "D4" && near(s, D4_CENTS, 0.15));
check("Strobe reads the tone to a tenth of a cent: D4 +16.6 ¢", s.mode === "strobe" && s.note === "D4" && near(s, D4_CENTS, 0.1) && /^\+\d+\.\d ¢$/.test(s.readout) && s.strobeOff === false, { s, expected: D4_CENTS.toFixed(2) });
check("Further than 10 cents sharp, the sharp lamp is lit and the flat one is not", s.sharp && !s.flat, s);
check("The level meter shows the tone, not clipping", s.lit >= 6 && s.lit <= 12 && !s.clipped, { lit: s.lit, clipped: s.clipped });
// The tone peaks near −7 dBFS: eleven lights, the top ones (above −20 dBFS) amber. Red is for clipping.
let lights = await levelColours(page);
check(
  "Below clipping the level meter's top lights are amber, the others mint, none is red and there is no ring",
  !lights.clipped && lights.ring === "none" && lights.lit.length >= 9 && lights.lit.every((colour, i) => colour === (i < 8 ? MINT : AMBER)),
  lights,
);
// The readout's name for a screen reader: the reading in words, then what pressing it does. It follows
// the readout a few times a second at most (the strobe reports about 60), and no reading goes to a live
// region: a screen reader hears it on the readout, when it asks.
const naming = await page.evaluate(async () => {
  const readout = document.getElementById("tuner-readout");
  const names = [];
  const watch = new MutationObserver(() => names.push(readout.getAttribute("aria-label")));
  watch.observe(readout, { attributes: true, attributeFilter: ["aria-label"] });
  await new Promise((done) => setTimeout(done, 2000));
  watch.disconnect();
  const live = [...document.querySelectorAll("#dialog [aria-live]")].filter((region) => /cents|hertz|MIDI/.test(region.textContent));
  return {
    names,
    name: readout.getAttribute("aria-label"),
    readout: document.getElementById("tuner-readout-value").textContent,
    inLiveRegion: Boolean(readout.closest("[aria-live]")),
    live: live.map((region) => region.id),
  };
});
const namedCents = Number(naming.name?.match(/^(\d+\.\d) cents sharp; switch to frequency$/)?.[1]);
check(
  "The readout's name says the reading in words and what pressing does: 16.6 cents sharp; switch to frequency",
  Math.abs(namedCents - D4_CENTS) <= 0.15 && Math.abs(namedCents - readoutNumber(naming)) <= 0.15,
  naming,
);
check("…renamed at most every 400 ms, and no reading goes to a live region", naming.names.length <= 6 && !naming.inLiveRegion && naming.live.length === 0, naming);
await page.screenshot({ path: join(out, "01-strobe-sharp.png") });
// The waves move one wave a second for each cent off, levelling off at six: 16.6 cents sharp, all but
// six a second, up.
const rising = await waveMotion(page, 300);
check("16.6 cents sharp, the waves move up, about six a second (the fastest they go)", rising.perSecond >= 4 && rising.perSecond <= 8, rising);
// The strobe paints its lanes, opaque, and the background colour (by default the meter's panel colour)
// between them only: its outer corners are left clear, and nothing but the meter's panel is behind the
// canvas, so no edge of a background of its own can show round the lanes as a frame.
const clear = await page.evaluate(() => {
  const canvas = document.getElementById("tuner-strobe");
  const g = canvas.getContext("2d");
  const ratio = globalThis.devicePixelRatio || 1;
  const gap = 8 * ratio;
  const lane = (canvas.width - 3 * gap) / 4;
  const pixel = (x, y) => [...g.getImageData(Math.floor(x), Math.floor(y), 1, 1).data];
  const colour = ([r, gr, b, a]) => (a === 255 ? `rgb(${r}, ${gr}, ${b})` : `alpha ${a}`);
  return {
    corners: [pixel(0, 0), pixel(canvas.width - 1, 0), pixel(0, canvas.height - 1), pixel(canvas.width - 1, canvas.height - 1)].map((p) => p[3]),
    gaps: [1, 2, 3].map((i) => colour(pixel(i * (lane + gap) - gap / 2, canvas.height / 2))),
    lanes: [0, 1, 2, 3].map((i) => pixel(i * (lane + gap) + 2 * ratio, canvas.height / 2)[3]),
    behind: getComputedStyle(canvas.parentElement).backgroundColor,
    panel: getComputedStyle(document.querySelector(".tuner-meter")).backgroundColor,
  };
});
check(
  "The strobe paints opaque rounded lanes with the background colour between them, its corners clear, and only the meter's panel behind it",
  clear.corners.every((a) => a === 0) &&
    clear.gaps.every((c) => c === PANEL) &&
    clear.lanes.every((a) => a === 255) &&
    clear.behind === "rgba(0, 0, 0, 0)" &&
    clear.panel === PANEL,
  clear,
);

// Concert A by the keyboard on its value: Page Up adds a hertz, the arrows a tenth.
await page.focus("#tuner-concert");
for (let i = 0; i < 4; i++) await page.keyboard.press("PageUp");
await page.keyboard.press("ArrowRight");
await page.keyboard.press("ArrowRight");
const A4 = 444.2;
const tuned = cents(D4, noteHz(62, A4));
s = await until(page, (s) => s.concert === "A4 444.2 Hz" && near(s, tuned, 0.1));
check("Concert A goes up in tenths of a hertz from the keyboard: 444.2 Hz", s.concert === "A4 444.2 Hz", s.concert);
check("At A4 = 444.2 Hz the tone is 0.2 cent sharp: the readout says so and no lamp is lit", near(s, tuned, 0.1) && !s.sharp && !s.flat && s.readoutInTune, { s, expected: tuned.toFixed(3) });
await sleep(500);
// 0.2 cent sharp, the waves creep a fifth of a wave a second. The input jumps a little each time the
// fake microphone's tone starts again (every 2 s here), which moves them about two thirds of a wave at
// once: of three measures in a row, one at least is clear of it.
const stills = [];
do stills.push(await waveMotion(page, 150));
while (stills.length < 3 && Math.abs(stills.at(-1).waves) > 0.05);
check("0.2 cent off, the waves stand all but still", Math.abs(stills.at(-1).waves) <= 0.05, stills);
await page.screenshot({ path: join(out, "02-strobe-in-tune.png") });

// The readout: cents, hertz, MIDI note, and back.
await page.click("#tuner-readout");
s = await until(page, (s) => /Hz$/.test(s.readout) && /hertz/.test(s.readoutName));
check("Tapping the readout shows the frequency in hundredths of a hertz", /^\d+\.\d\d Hz$/.test(s.readout) && Math.abs(readoutNumber(s) - D4) <= 0.02, s.readout);
check("…its name at once in words: 296.5x hertz; switch to MIDI note", /^296\.\d\d hertz; switch to MIDI note$/.test(s.readoutName), s.readoutName);
await page.click("#tuner-readout");
s = await until(page, (s) => /^MIDI/.test(s.readout) && /^MIDI note/.test(s.readoutName));
check("…then the MIDI note with its fraction", s.readout === "MIDI 62.00", s.readout);
check("…named MIDI note 62.00; switch to cents", /^MIDI note 62\.0\d; switch to cents$/.test(s.readoutName), s.readoutName);
await page.click("#tuner-readout");
s = await until(page, (s) => /¢$/.test(s.readout) && /frequency$/.test(s.readoutName));
check("…then cents again", near(s, tuned, 0.1), s.readout);
check("…named in cents again: 0.2 cents sharp (or in tune); switch to frequency", /^(0\.\d cents sharp|In tune); switch to frequency$/.test(s.readoutName), s.readoutName);

// Settings: whole cents, transposition, temperament, a string's offset.
await page.click("#tuner-settings-btn");
await page.check("#tuner-whole-cents");
s = await until(page, (s) => s.readout === "0 ¢");
check("Whole cents drops the tenths", s.readout === "0 ¢", s.readout);
await page.uncheck("#tuner-whole-cents");
await setting(page, "#tuner-transpose-setting", "2");
s = await until(page, (s) => s.note === "C4" && s.transpose === "+2 · Key D" && near(s, tuned, 0.15));
check("Transposed +2 (a capo at the 2nd fret, or an instrument in D), the D4 heard is named C4", s.note === "C4" && s.transpose === "+2 · Key D" && near(s, tuned, 0.15), s);
// Back to +0: the pitch aimed at is the same, so the readout goes on with the strobe's tenths, never
// dots or the detector's coarser cents while the strobe starts again. The detector also hears nothing
// for a few of its frames just then, as it may while a note rings: the strobe's tail carries the
// readout over them.
const seen = await page.evaluate(async () => {
  const el = document.getElementById("tuner-readout-value");
  const seen = [el.textContent];
  const watch = new MutationObserver(() => seen.push(el.textContent));
  watch.observe(el, { childList: true, characterData: true, subtree: true });
  const take = AnalyserNode.prototype.getFloatTimeDomainData;
  AnalyserNode.prototype.getFloatTimeDomainData = (buffer) => buffer.fill(0);
  const select = document.getElementById("tuner-transpose-setting");
  select.value = "0";
  select.dispatchEvent(new Event("change"));
  await new Promise((done) => setTimeout(done, 150));
  AnalyserNode.prototype.getFloatTimeDomainData = take;
  await new Promise((done) => setTimeout(done, 650));
  watch.disconnect();
  seen.push(el.textContent);
  return seen;
});
const jumped = seen.filter((t) => /^·+$/.test(t) || Math.abs(readoutNumber({ readout: t }) - tuned) > 0.15);
check(
  "Transposing back keeps the strobe's reading, though the detector misses a few frames: the readout never blanks or shows a coarser one",
  jumped.length === 0,
  { seen: [...new Set(seen)], jumped },
);
s = await until(page, (s) => s.note === "D4" && s.transpose === "+0 · Key C");
await setting(page, "#tuner-temperament", "just-major");
const justD = 1200 * Math.log2(9 / 8) - 200 - (1200 * Math.log2(5 / 3) - 900); // D against A, just major on C
s = await until(page, (s) => s.temper === "Just major" && near(s, tuned - justD, 0.15));
check(
  "Just major on C moves D4 19.6 cents up: the tone reads that much flat, the flat lamp lights, and the meter names it: Just major",
  s.temper === "Just major" && near(s, tuned - justD, 0.15) && s.flat,
  { s, expected: (tuned - justD).toFixed(2) },
);
// The picker: equal temperament first, then by kind under headings, the well temperaments by date. The
// name on the meter has a tooltip saying what it is, and on which tonic.
const temperaments = await page.evaluate(() => ({
  listed: [...document.getElementById("tuner-temperament").children].map((child) =>
    child.tagName === "OPTGROUP" ? [child.label, ...[...child.children].map((option) => option.text)] : child.text,
  ),
  tip: document.getElementById("tuner-temper-tag").title,
}));
check(
  "The temperaments are listed equal first, then under Meantone, Well-tempered (by date) and Just and Pythagorean; the meter's tooltip says Temperament: Just major on C",
  JSON.stringify(temperaments.listed) ===
    JSON.stringify([
      "Equal temperament",
      ["Meantone", "¼-comma meantone", "⅙-comma meantone"],
      ["Well-tempered", "Werckmeister III", "Rameau", "Vallotti", "Kirnberger III", "Young", "Kellner"],
      ["Just and Pythagorean", "Just major", "Just minor", "Pythagorean"],
    ]) && temperaments.tip === "Temperament: Just major on C",
  temperaments,
);
await setting(page, "#tuner-temperament", "equal");
s = await until(page, (s) => s.temper === "" && near(s, tuned, 0.1));
await page.fill('.tuner-offset input[aria-label="D4 offset in cents"]', "5");
await page.press('.tuner-offset input[aria-label="D4 offset in cents"]', "Enter");
await page.locator("#tuner-whole-cents").focus(); // the change event
s = await until(page, (s) => near(s, tuned - 5, 0.15));
check("The D4 string's own offset of +5 cents: the tone reads 4.9 cents flat", near(s, tuned - 5, 0.15), { s, expected: (tuned - 5).toFixed(2) });
// From the keyboard: the row is built anew, and the focus goes on to the new button.
await page.focus('#tuner-settings button:text-is("Reset offsets")');
await page.keyboard.press("Enter");
s = await until(page, (s) => near(s, tuned, 0.1));
check("Reset offsets brings the string back to its note", near(s, tuned, 0.1), s.readout);
const resetFocus = await page.evaluate(() => ({ tag: document.activeElement?.tagName, text: document.activeElement?.textContent.trim() }));
check(
  "Reset offsets from the keyboard keeps the focus on it, and a screen reader hears that the offsets were reset",
  resetFocus.tag === "BUTTON" && resetFocus.text === "Reset offsets" && s.said === "Offsets reset.",
  { focus: resetFocus, said: s.said },
);
// Pressed again, it is said again: the line a screen reader hears changes, though the words are the same.
const resetAgain = await page.evaluate(async () => {
  const said = document.getElementById("tuner-said");
  let changes = 0;
  const watch = new MutationObserver(() => changes++);
  watch.observe(said, { childList: true, characterData: true, subtree: true });
  document.activeElement.click();
  await new Promise((done) => setTimeout(done, 100));
  watch.disconnect();
  return { changes, said: said.textContent.trim(), focus: document.activeElement?.textContent.trim() };
});
check("…and pressed again, a screen reader hears it again", resetAgain.changes > 0 && resetAgain.said === "Offsets reset." && resetAgain.focus === "Reset offsets", resetAgain);
// The colours, named for what they paint. They are stored under the keys they always had (case, a and
// b), so colours saved before keep.
const colours = await page.evaluate(() => {
  const inputs = [...document.querySelectorAll('.tuner-color input[type="color"]')];
  const fields = inputs.map((input) => ({ name: input.getAttribute("aria-label"), label: input.closest("label")?.textContent.trim() }));
  const lit = inputs.find((input) => input.getAttribute("aria-label") === "Waves");
  lit.value = "#ff8800";
  lit.dispatchEvent(new Event("input", { bubbles: true }));
  return { fields, saved: JSON.parse(localStorage.getItem("openstand-tuner-colors")) };
});
check(
  "The colours are named Background, Waves and Lanes, and stored under case, a and b as before",
  JSON.stringify(colours.fields.map((f) => f.name)) === JSON.stringify(["Background", "Waves", "Lanes"]) &&
    colours.fields.every((f) => f.label === f.name) &&
    colours.saved?.a === "#ff8800" &&
    Object.keys(colours.saved).sort().join() === "a,b,case",
  colours,
);
await page.click('#tuner-settings button:text-is("Default colors")');

// Manual: kept to a note, the arrows step through the strings. Auto and Manual name the mode in use, so
// the button has no pressed state; its tooltip and description say what pressing does.
const TO_MANUAL = "Switch to Manual: keep the meter to one note; drag the note, or use the arrow keys, to choose it";
const TO_AUTO = "Switch to Auto: name the note heard";
s = await state(page);
check("Auto has no pressed state; its tooltip and description say what pressing does", s.auto === "Auto" && !s.autoPressed && s.autoTitle === TO_MANUAL && s.autoTip === TO_MANUAL, s);
await page.click("#tuner-auto");
s = await until(page, (s) => s.auto === "Manual");
check("Auto becomes Manual on the note heard: D4", s.auto === "Manual" && s.note === "D4", s);
check(
  "…Manual has no pressed state either, says it switches to Auto, and a string preset shows no step buttons (its pegs lock)",
  !s.autoPressed && s.autoTitle === TO_AUTO && s.autoTip === TO_AUTO && !s.steps,
  s,
);
// Manual's note is amber, and mint while the note heard is in tune with it, as in Auto (0.2 cent here).
const noteColour = (page) =>
  page.evaluate(() => {
    const note = document.getElementById("tuner-note");
    return { manual: note.classList.contains("tuner-drag"), inTune: note.classList.contains("in-tune"), colour: getComputedStyle(note).color };
  });
let manualNote = await noteColour(page);
for (let i = 0; i < 50 && !manualNote.inTune; i++) {
  await sleep(100);
  manualNote = await noteColour(page);
}
check("In tune, Manual's note turns mint, as in Auto", manualNote.manual && manualNote.inTune && manualNote.colour === MINT, manualNote);
await page.focus("#tuner-note");
await page.keyboard.press("ArrowRight");
s = await until(page, (s) => s.note === "F4" && readoutNumber(s) < -250);
check("Manual's next string is F4: the D4 heard reads about 300 cents flat", s.note === "F4" && readoutNumber(s) < -250 && s.flat, s);
manualNote = await noteColour(page);
check("…and off it, Manual's note is amber", manualNote.manual && !manualNote.inTune && manualNote.colour === AMBER, manualNote);
await page.click("#tuner-auto");
s = await until(page, (s) => s.auto === "Auto" && s.note === "D4");
check("Back to Auto, the meter names the note heard again", s.auto === "Auto" && s.note === "D4", s);

// Full screen, and Escape leaves it before it closes the tuner. The settings and full screen buttons have
// tooltips as the app's other icon buttons do; full screen's says what pressing does, with no pressed state.
const icons = await page.evaluate(() =>
  ["tuner-settings-btn", "tuner-full"].map((id) => {
    const button = document.getElementById(id);
    return { id, name: button.getAttribute("aria-label"), title: button.title, pressed: button.hasAttribute("aria-pressed") };
  }),
);
check(
  "The settings and the full-screen button have tooltips that match their names: Tuner settings, Full screen",
  icons[0].name === "Tuner settings" && icons[0].title === "Tuner settings" && icons[1].name === "Full screen" && icons[1].title === "Full screen" && !icons[1].pressed,
  icons,
);
// Full screen on a white background (set before, as the settings are inert in full screen).
await page.evaluate(() => {
  const input = document.querySelector('.tuner-color input[aria-label="Background"]');
  input.value = "#ffffff";
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
await page.click("#tuner-full");
s = await until(page, (s) => s.full);
const box = await page.evaluate(() => {
  const r = document.querySelector(".tuner-meter").getBoundingClientRect();
  return { width: Math.round(r.width), height: Math.round(r.height), top: Math.round(r.top), left: Math.round(r.left) };
});
check("Full screen fills the window with the note, the strobe and the readout", s.full && box.width === 1440 && box.height === 900 && box.top === 0 && box.left === 0, box);
await page.screenshot({ path: join(out, "03-full-screen.png") });
// With the note sounding the lanes are dark: nothing lighter than them or the meter's panel may show at
// their outer corners or along their top and bottom edges (beside the ribbons, which reach those edges),
// while the gaps between them are white. Looked at as the screen shows it: a screenshot of the strobe
// and 4 px round it, read in the page.
const strobeBox = await page.evaluate(() => {
  const r = document.getElementById("tuner-strobe").getBoundingClientRect();
  return { x: r.left, y: r.top, width: r.width, height: r.height };
});
const AROUND = 4;
const shot = await page.screenshot({
  path: join(out, "03b-full-screen-strobe.png"),
  scale: "css",
  clip: {
    x: Math.floor(strobeBox.x) - AROUND,
    y: Math.floor(strobeBox.y) - AROUND,
    width: Math.ceil(strobeBox.width) + 2 * AROUND,
    height: Math.ceil(strobeBox.height) + 2 * AROUND,
  },
});
const edges = await page.evaluate(
  async ({ png, box, around }) => {
    const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const g = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
    g.drawImage(bitmap, 0, 0);
    const data = g.getImageData(0, 0, bitmap.width, bitmap.height).data;
    // (x, y) in the strobe's own CSS pixels; the shot starts `around` px (and a fraction) before it.
    const left = box.x - (Math.floor(box.x) - around);
    const top = box.y - (Math.floor(box.y) - around);
    const at = (x, y) => {
      const i = (Math.round(top + y) * bitmap.width + Math.round(left + x)) * 4;
      return [data[i], data[i + 1], data[i + 2]];
    };
    const light = (p) => Math.max(...p);
    const gap = 8;
    const lane = (box.width - 3 * gap) / 4;
    const inset = Math.max(9, lane * 0.16); // where a ribbon may start in a lane (strobe-view.js)
    const laneColour = at(inset / 2, box.height / 2);
    const panel = at(1 - around, box.height / 2);
    const limit = Math.max(light(laneColour), light(panel)) + 15;
    let worst = { light: -1 };
    const look = (x, y, where) => {
      const p = at(x, y);
      if (light(p) > worst.light) worst = { light: light(p), x, y, where, rgb: p };
    };
    // The four outer corners: 12 px in from each and 3 px beyond.
    for (const right of [false, true]) {
      for (const bottom of [false, true]) {
        for (let dx = -3; dx <= 12; dx++) {
          for (let dy = -3; dy <= 12; dy++) look(right ? box.width - 1 - dx : dx, bottom ? box.height - 1 - dy : dy, "corner");
        }
      }
    }
    // The top and bottom edges, 3 px either side, between each side of a lane (its corners aside) and
    // its ribbon.
    for (let i = 0; i < 4; i++) {
      const x0 = i * (lane + gap);
      for (const [from, to] of [[x0 + 12, x0 + inset - 3], [x0 + lane - inset + 3, x0 + lane - 12]]) {
        for (let x = Math.ceil(from); x <= to; x++) {
          for (let d = -3; d <= 3; d++) {
            look(x, d, "top edge");
            look(x, box.height - 1 + d, "bottom edge");
          }
        }
      }
    }
    const gaps = [1, 2, 3].map((i) => at(i * (lane + gap) - gap / 2, box.height / 2));
    return { limit, worst, lane: laneColour, panel, gaps };
  },
  { png: shot.toString("base64"), box: strobeBox, around: AROUND },
);
check(
  "On a white background in full screen nothing light shows round the lanes, at their corners or along their edges, and the gaps between them are white",
  edges.worst.light <= edges.limit && edges.gaps.every((p) => Math.min(...p) >= 245),
  edges,
);
// What full screen covers is inert meanwhile: the dialog's head (Close), the top row, the settings (open
// since the checks above) and the pegs. The focus is on the way out, which says so.
const COVERED = ["dialog-head", "tuner-top", "tuner-settings", "tuner-refs"];
check(
  "In full screen the rest of the dialog is inert, and the focus is on the way out: Leave full screen, with its tooltip",
  s.inert.length === COVERED.length &&
    COVERED.every((name) => s.inert.some((el) => el.split(" ").includes(name))) &&
    s.focus === "tuner-full" &&
    s.fullName === "Leave full screen" &&
    s.fullTitle === "Leave full screen" &&
    !s.fullPressed,
  s,
);
const tabbed = [];
for (const key of ["Tab", "Tab", "Tab", "Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab"]) {
  await page.keyboard.press(key);
  tabbed.push(
    await page.evaluate(() => {
      const focus = document.activeElement;
      if (!focus || focus === document.body) return "body";
      return document.querySelector(".tuner-meter.full")?.contains(focus) ? focus.id : `under: ${focus.id || focus.className || focus.tagName}`;
    }),
  );
}
check("Tab and Shift+Tab stay in full screen: nothing under it takes the focus", tabbed.every((t) => !t.startsWith("under")) && tabbed.includes("tuner-readout"), tabbed);
// A phone's screen locking, or another app coming up: the tuner lets go of the microphone and listens
// again on return, still in full screen.
await background(page, true);
await sleep(300);
const away = await state(page);
await background(page, false);
s = await until(page, (s) => s.full && s.note === "D4" && near(s, tuned, 0.1));
check(
  "Full screen stays through the background: the tuner pauses in it and listens again in it on return",
  away.full && away.status === "Microphone paused while OpenStand was in the background." && s.full && near(s, tuned, 0.1),
  { away: { full: away.full, status: away.status }, s },
);
check(
  "…and a screen reader hears both there: in full screen the line it hears is kept (unseen), saying the pause and then that it listens",
  away.saidShown && away.said === "Microphone paused while OpenStand was in the background." && s.saidShown && /^Listening… (Play a single note|Pluck a single string)\.$/.test(s.said),
  { away: { said: away.said, shown: away.saidShown }, back: { said: s.said, shown: s.saidShown } },
);
await page.focus("#tuner-readout");
await page.keyboard.press("Escape");
s = await until(page, (s) => !s.full);
check("Escape leaves full screen and keeps the tuner open", !s.full && s.open, s);
await page.click('#tuner-settings button:text-is("Default colors")');
check(
  "…nothing is inert any more, and the focus is back on the full-screen button, named Full screen again",
  s.inert.length === 0 && s.focus === "tuner-full" && s.fullName === "Full screen" && s.fullTitle === "Full screen",
  s,
);

// The microphone lost in full screen: the message goes to the line a screen reader hears while that
// line is there to be heard (full screen keeps it), then full screen closes, so Try again is laid out.
// Every write to that line is noted with whether it was there (not display: none) and full screen on.
const pegsInDialog = await pegsBelowMeter(page);
await page.click("#tuner-full");
s = await until(page, (s) => s.full);
const focusInFull = s.focus;
await page.evaluate(() => {
  const said = document.getElementById("tuner-said");
  const own = Object.getOwnPropertyDescriptor(Node.prototype, "textContent");
  window.__saidWrites = [];
  Object.defineProperty(said, "textContent", {
    configurable: true,
    get() {
      return own.get.call(this);
    },
    set(value) {
      window.__saidWrites.push({
        value: String(value),
        shown: getComputedStyle(this).display !== "none",
        full: Boolean(document.querySelector(".tuner-meter.full")),
      });
      own.set.call(this, value);
    },
  });
});
await lose(page);
s = await until(page, (s) => s.retry && !s.full);
const saidWrites = await page.evaluate(() => {
  delete document.getElementById("tuner-said").textContent;
  return window.__saidWrites;
});
const lostWrite = saidWrites.find((w) => LOST.test(w.value));
check(
  "The microphone lost in full screen: the message goes to the line a screen reader hears while it is there to be heard, then full screen closes and Try again shows",
  Boolean(lostWrite) && lostWrite.shown && !s.full && LOST.test(s.status) && LOST.test(s.said) && s.retry,
  { writes: saidWrites, s },
);
// The meter is measured once full screen has closed, in the dialog, not at the window's height: it keeps
// the height it had there while listening. Full screen's way out had the focus, and the trouble hides it:
// the focus goes to Try again, not to the page.
const pegsAfterFull = await pegsBelowMeter(page);
check(
  "…back in the dialog the pegs are where they were there while listening, and the focus goes from full screen's hidden button to Try again",
  Math.abs(pegsAfterFull - pegsInDialog) <= 1 && focusInFull === "tuner-full" && s.focus === "tuner-retry",
  { pegsInDialog, pegsAfterFull, focusInFull, focus: s.focus },
);
// Nothing reports while the microphone is gone: the strobe idles and asks for no frames.
let frames = await strobeFrames(page, 500);
check("With the microphone lost the strobe idles: its frames stop", frames === 0, { frames });
// Not listening, no reading follows a change: the idle meter takes it at once, and the message stays. A
// peg tapped meanwhile names its reference on the line under the note, at the meter's foot (tapped
// twice, its string is locked and let go again); a new Concert A empties that line, the pitch it names
// now off. Concert A shows once, in the row above the note.
await page.click('.tuner-peg[data-midi="62"]');
await page.click('.tuner-peg[data-midi="62"]');
s = await until(page, (s) => /^D4 reference · \d+\.\d Hz$/.test(s.cents) && s.auto === "Auto");
await page.focus("#tuner-concert");
await page.keyboard.press("ArrowRight");
s = await until(page, (s) => s.concert === "A4 444.3 Hz" && s.cents === "");
check(
  "With the microphone lost, a new Concert A shows in its row and empties the line a peg left, at once, and the message stays",
  s.concert === "A4 444.3 Hz" && s.cents === "" && LOST.test(s.status) && s.retry,
  s,
);
await page.keyboard.press("ArrowLeft");
// A setting's line meanwhile (Calibrate…, which needs the tuner listening) takes the status and the line
// a screen reader hears; six seconds on, the trouble comes back on both, Try again being described by
// the second.
const NEEDS_LISTENING = "Calibration listens through the microphone: it needs the tuner listening.";
const askedAt = Date.now();
await page.click("#tuner-calibrate");
s = await state(page);
check("With the microphone lost, Calibrate… says it needs the tuner listening, to a screen reader too", s.status === NEEDS_LISTENING && s.said === NEEDS_LISTENING && s.retry, s);
s = await until(page, (s) => LOST.test(s.status), 9000);
const troubleBack = Date.now() - askedAt;
check(
  "…and about six seconds on, why the microphone is gone comes back, on the status and on the line Try again is described by",
  LOST.test(s.status) && LOST.test(s.said) && s.retry && troubleBack >= 5500 && troubleBack <= 8000,
  { after: troubleBack, status: s.status, said: s.said, retry: s.retry },
);
await page.click("#tuner-retry");
s = await until(page, (s) => !s.retry && s.concert === "A4 444.2 Hz" && s.note === "D4" && near(s, tuned, 0.1));
frames = await strobeFrames(page, 500);
check("Try again: the strobe reports again and its frames run again", !s.retry && near(s, tuned, 0.1) && frames > 5, { frames, s });

// A calibration, or the hum filter's learning, under way when the microphone goes ends with it:
// nothing comes seconds later to write over why the microphone is gone.
const calibrationBefore = s.calibration;
await page.click("#tuner-calibrate");
s = await until(page, (s) => /^Calibrating…/.test(s.status));
check(
  "Calibrating names Concert A as its row does",
  s.status === "Calibrating… Play an accurate reference note, such as A4 444.2 Hz, and hold it.",
  s.status,
);
await sleep(500);
await lose(page);
await until(page, (s) => s.retry);
await sleep(4500); // past the end of the calibration's four seconds
s = await state(page);
const calButton = await page.evaluate(() => {
  const button = document.getElementById("tuner-calibrate");
  return { text: button.textContent.trim(), disabled: button.disabled };
});
check(
  "Losing the microphone ends a calibration: the message and Try again stay, and Calibrate… is ready again",
  LOST.test(s.status) && LOST.test(s.said) && s.retry && s.calibration === calibrationBefore && calButton.text === "Calibrate…" && !calButton.disabled,
  { s, calButton },
);
await page.click("#tuner-retry");
s = await until(page, (s) => !s.retry && s.note === "D4" && near(s, tuned, 0.1));
await page.click("#tuner-noise");
await until(page, (s) => /^Learning the room/.test(s.status));
await sleep(300);
await lose(page);
await until(page, (s) => s.retry);
await sleep(1000);
s = await state(page);
check("Losing the microphone ends the hum filter's learning: the message stays, and the filter stays off", LOST.test(s.status) && LOST.test(s.said) && s.retry && s.noise === "false", s);
await page.click("#tuner-retry");
s = await until(page, (s) => !s.retry && s.note === "D4" && near(s, tuned, 0.1));

// Input: the gain and the level meter; the hum filter will not learn while a note plays.
const switches = await page.evaluate(() => ["tuner-noise", "tuner-boost"].map((id) => document.getElementById(id).textContent.trim()));
check("The input's switches are named Hum filter and Gain +24 dB", JSON.stringify(switches) === JSON.stringify(["Hum filter", "Gain +24 dB"]), switches);
const before = s.lit;
await page.click("#tuner-boost");
s = await until(page, (s) => s.boost === "true" && s.lit > before);
check("The gain (+24 dB) lights more of the level meter", s.boost === "true" && s.lit > before, { before, after: s.lit, clipped: s.clipped });
// 24 dB up, the tone clips: only now does a light show red, the last one, with a red ring round the
// meter that says so without colour.
s = await until(page, (s) => s.clipped, 5000);
lights = await levelColours(page);
check(
  "Clipping lights the last light red and rings the meter in red, and only then: the top lights below it stay amber",
  lights.clipped && lights.ring.includes(RED) && lights.lit.length === 12 && lights.lit.every((colour, i) => colour === (i < 8 ? MINT : i < 11 ? AMBER : RED)),
  lights,
);
// The gain off, the tone clips no more, but the meter shows the clipping a second longer: long enough
// to be seen.
const clipHeld = await page.evaluate(async () => {
  const meter = document.getElementById("tuner-level");
  const from = performance.now();
  document.getElementById("tuner-boost").click();
  while (meter.classList.contains("clipped") && performance.now() - from < 3000) await new Promise((done) => setTimeout(done, 10));
  return { ms: Math.round(performance.now() - from), clipped: meter.classList.contains("clipped") };
});
s = await until(page, (s) => s.boost === "false");
check("With the gain off the tone clips no more, and the meter goes on showing the clipping for a second", !clipHeld.clipped && clipHeld.ms >= 900 && clipHeld.ms <= 1600, clipHeld);
await page.click("#tuner-noise");
s = await until(page, (s) => /^A note was playing/.test(s.status), 7000);
check("The hum filter refuses to learn while a note plays, and stays off", /^A note was playing \(29[5-8] Hz\)/.test(s.status) && s.noise === "false", s.status);

// Calibration: a few tries, as a player would, should a reading be refused ("not steady"). Each starts
// once the meter shows what it should (`ready`).
async function calibrate(page, ready, done) {
  const tries = [];
  for (let attempt = 0; attempt < 5; attempt++) {
    await until(page, ready);
    await page.click("#tuner-calibrate");
    const s = await until(page, (s) => /^Calibrated|calibration stays/.test(s.status), 9000);
    tries.push(s.status);
    if (done(s)) return { s, tries };
    await sleep(2000);
  }
  return { s: await state(page), tries };
}
// The reference is measured against the nearest equal-tempered note, whatever the preset. On Guitar the
// D4 heard is named after its nearest string, E4, two semitones up; calibrating takes it as the D4 it is.
// At A4 = 444.2 Hz the tone is 0.19 cent sharp of D4, so the clock is taken as that much fast.
await setting(page, "#tuner-preset", "guitar");
s = await until(page, (s) => s.note === "E4");
check("On Guitar the D4 heard is named after its nearest string, E4", s.note === "E4", s);
let calibration = await calibrate(page, (s) => s.note === "E4", (s) => /^Calibrated/.test(s.status));
s = calibration.s;
const calibrated = 100 * 2 ** (-tuned / 1200);
const percent = (text) => Number(String(text).replace(/[^\d.]/g, ""));
check(
  "Calibrating on Guitar measures the tone against D4, not the string E4: about 99.989% (its 0.19 cent, give or take 0.3 cent)",
  /^Calibrated: \d+\.\d{3}%\.$/.test(s.status) && Math.abs(percent(s.calibration) - calibrated) <= 0.018,
  { status: s.status, calibration: s.calibration, expected: calibrated.toFixed(3), tries: calibration.tries },
);
await setting(page, "#tuner-preset", "tetrachordo");
s = await until(page, (s) => s.note === "D4" && near(s, 0, 0.15));
check("Calibrated, the tone reads 0.0 cents (within 0.15)", s.note === "D4" && near(s, 0, 0.15), s.readout);
await page.click("#tuner-calibration-reset");
s = await until(page, (s) => s.calibration === "100.000%");
check("Reset puts the calibration back to 100.000%", s.calibration === "100.000%", s);
await page.fill("#tuner-a4", "440");
await page.locator("#tuner-whole-cents").focus();
s = await until(page, (s) => s.concert === "A4 440.0 Hz");
const refused = (s) => /note is \d+\.\d cents/.test(s.status);
calibration = await calibrate(page, (s) => near(s, D4_CENTS, 0.15), refused);
s = calibration.s;
check(
  "16.6 cents off equal temperament is more than calibration corrects: it says so, naming Concert A as its row does, and keeps 100.000%",
  /^That note is 16\.[5-8] cents sharp of equal temperament at A4 440\.0 Hz, more than calibration corrects\./.test(s.status) && s.calibration === "100.000%",
  { status: s.status, tries: calibration.tries },
);
// With a calibration set, a refusal quotes the whole correction: the note as heard without calibration,
// not the reading that calibration has already moved. At A4 = 443.5 Hz the tone is 2.9 cents sharp.
await page.fill("#tuner-a4", "443.5");
await page.locator("#tuner-whole-cents").focus();
const at443 = cents(D4, noteHz(62, 443.5));
calibration = await calibrate(page, (s) => s.concert === "A4 443.5 Hz" && near(s, at443, 0.15), (s) => /^Calibrated/.test(s.status));
s = calibration.s;
const setCents = 1200 * Math.log2(percent(s.calibration) / 100); // about −2.9
check(
  "At A4 = 443.5 Hz the tone is 2.9 cents sharp: calibrating sets about 99.832%",
  /^Calibrated: \d+\.\d{3}%\.$/.test(s.status) && Math.abs(setCents + at443) <= 0.3,
  { status: s.status, calibration: s.calibration, expected: (100 * 2 ** (-at443 / 1200)).toFixed(3), tries: calibration.tries },
);
const setText = s.calibration;
await page.fill("#tuner-a4", "440");
await page.locator("#tuner-whole-cents").focus();
calibration = await calibrate(page, (s) => s.concert === "A4 440.0 Hz" && near(s, D4_CENTS + setCents, 0.15), refused);
s = calibration.s;
check(
  "With that calibration set, a refusal quotes the whole 16.6 cents, as heard without calibration, and keeps the calibration",
  /^Without calibration, that note is 16\.[5-8] cents sharp of equal temperament at A4 440\.0 Hz, more than/.test(s.status) && s.calibration === setText,
  { status: s.status, calibration: s.calibration, tries: calibration.tries },
);
await page.click("#tuner-calibration-reset");
s = await until(page, (s) => s.calibration === "100.000%");
await page.fill("#tuner-a4", "444.2");
await page.locator("#tuner-whole-cents").focus();
s = await until(page, (s) => s.concert === "A4 444.2 Hz");

// The settings come back on the next opening.
await closeTuner(page);
s = await openTuner(page);
s = await until(page, (s) => s.mode === "strobe" && s.concert === "A4 444.2 Hz" && near(s, tuned, 0.1));
check("Opened again, the tuner keeps Strobe and Concert A 444.2 Hz", s.mode === "strobe" && s.concert === "A4 444.2 Hz" && near(s, tuned, 0.1), s);
await closeTuner(page);
// A closed dialog keeps its content: the strobe display stops with it, rather than drawing on unseen.
// (The dialog's close event comes a little after it closes.)
await sleep(200);
frames = await strobeFrames(page, 1000);
check("Closed in the Strobe display, the strobe asks for no more frames", frames === 0, { frames });

// ── 2. Mains hum alone: Manual's note, and the hum filter learns the hum ──
page = await launch(writeTone("hum-50-100-150.wav", [[50, 1], [100, 0.6], [150, 0.4]], 0.004));
s = await openTuner(page);
check("With only quiet hum, the strobe shows no note: four dots, nothing dim", s.readout === "····" && s.mode === "strobe" && s.dim.length === 0, s);
check("…and the readout's name says so: No note; switch to frequency", s.readoutName === "No note; switch to frequency", s.readoutName);
await sleep(1000);
s = await state(page);
check("…and a second later still nothing is dim: a meter that has heard no note has lost none", s.readout === "····" && s.dim.length === 0, { readout: s.readout, dim: s.dim });
// Needle display with no note: Concert A shows once, in its row above the note, and not again on the
// line under the note, which is empty but keeps its height.
await page.click('.tuner-modes button[data-mode="needle"]');
await until(page, (s) => s.mode === "needle");
const concertShown = await page.evaluate(() => ({
  shown: document.querySelector(".tuner-meter").innerText.match(/A4\D{0,4}\d{3}(\.\d)?\s?Hz/g) || [],
  lineHeight: Math.round(document.getElementById("tuner-cents").getBoundingClientRect().height),
}));
check(
  "In Needle display with no note, Concert A shows once, A4 444.2 Hz in its row; the empty line under the note keeps its height",
  concertShown.shown.length === 1 && concertShown.shown[0] === "A4 444.2 Hz" && concertShown.lineHeight >= 12,
  concertShown,
);
await page.click('.tuner-modes button[data-mode="strobe"]');
await until(page, (s) => s.mode === "strobe");
// Manual with nothing heard names the note it keeps to, the first string; a change of setting keeps it
// named, and the line under it stays empty: Concert A shows once, in its row above the note.
await page.click("#tuner-auto");
s = await until(page, (s) => s.auto === "Manual" && s.note === "C3");
check("Manual with nothing heard names the note it keeps to: C3, the first string", s.auto === "Manual" && s.note === "C3", s);
await page.focus("#tuner-concert");
await page.keyboard.press("ArrowRight");
s = await until(page, (s) => s.concert === "A4 444.3 Hz" && s.note === "C3");
check("A change of Concert A keeps Manual's note on the meter", s.note === "C3" && s.concert === "A4 444.3 Hz" && s.cents === "", s);
await page.keyboard.press("ArrowLeft");
await page.click("#tuner-auto");
s = await until(page, (s) => s.auto === "Auto" && s.concert === "A4 444.2 Hz");
// Chromatic's Manual note also steps a semitone down or up at a tap, for whoever cannot drag: buttons
// beside the note, named, with tooltips. (Its pegs only play their note; tuner.e2e.mjs checks what a peg
// tapped in Manual says.)
await setting(page, "#tuner-preset", "chromatic");
await page.click("#tuner-auto");
s = await until(page, (s) => s.auto === "Manual" && s.note === "A4");
const stepButtons = await page.evaluate(() =>
  [...document.querySelectorAll(".tuner-step")].map((button) => {
    const r = button.getBoundingClientRect();
    return { id: button.id, name: button.getAttribute("aria-label"), title: button.title, width: Math.round(r.width), height: Math.round(r.height) };
  }),
);
check(
  "Chromatic Manual has step buttons beside the note, named and with tooltips, at least 24 px",
  s.steps &&
    stepButtons.map((b) => b.name).join() === "Note down one semitone,Note up one semitone" &&
    stepButtons.every((b) => b.title === b.name && b.width >= 24 && b.height >= 24),
  { steps: s.steps, stepButtons },
);
await page.click("#tuner-note-down");
s = await until(page, (s) => s.note === "A♭4");
const noteValue = await page.getAttribute("#tuner-note", "aria-valuetext");
check(
  "A semitone down: A♭4 on the meter and in the note's value, and a screen reader hears it",
  s.note === "A♭4" && noteValue === "A♭4" && s.noteSaid === "Manual note A♭4",
  { s, noteValue },
);
await page.click("#tuner-note-up");
await page.click("#tuner-note-up");
s = await until(page, (s) => s.note === "B♭4");
check("…and two up: B♭4", s.note === "B♭4" && s.noteSaid === "Manual note B♭4", s);
// Phones upright 320 to 390 px wide, and one on its side. The preset's menu keeps room for its longest
// name: where the row has none, Needle or Strobe and the settings button go under it, together. Manual's
// note, at its widest (C♯5), stays on one line between its steps and round lamps, in the dialog and in
// full screen, where the readout's longest values stay on one line too. Full screen's own button leaves it
// here, as below: Escape is checked in section 1.
for (let i = 0; i < 3; i++) await page.click("#tuner-note-up");
s = await until(page, (s) => s.note === "C♯5");
// How far the dialog itself scrolls: nothing, where only its content scrolls.
const dialogScroll = (page) =>
  page.evaluate(() => {
    const dialog = document.getElementById("dialog");
    return { scroll: dialog.scrollHeight, client: dialog.clientHeight };
  });
const phones = [];
for (const [width, height] of [[320, 568], [340, 720], [360, 780], [390, 844], [780, 360]]) {
  await page.setViewportSize({ width, height });
  await sleep(300);
  const dialog = await layoutAt(page);
  const scrolls = { strobe: await dialogScroll(page) };
  await page.click('.tuner-modes button[data-mode="needle"]');
  await until(page, (s) => s.mode === "needle");
  scrolls.needle = await dialogScroll(page);
  await page.click('.tuner-modes button[data-mode="strobe"]');
  await until(page, (s) => s.mode === "strobe");
  await page.click("#tuner-full");
  await until(page, (s) => s.full);
  await sleep(300);
  const full = await layoutAt(page);
  await page.click("#tuner-full");
  await until(page, (s) => !s.full);
  phones.push({ dialog, full, scrolls });
}
await page.setViewportSize({ width: 1440, height: 900 });
check(
  "On phones 320 to 390 px wide and on its side, the preset's menu has room for its longest name, and Needle or Strobe and the settings button stand together",
  s.note === "C♯5" && phones.every(({ dialog }) => dialog.room >= dialog.widest && dialog.together),
  phones.map(({ dialog: { size, room, widest, together } }) => ({ size, room, widest, together })),
);
check(
  "…Manual's note C♯5 stays on one line between its steps and round lamps, in the dialog and in full screen",
  phones.every(({ dialog, full }) => [dialog, full].every((at) => at.note === "C♯5" && at.noteLines === 1 && at.lineHolds && at.round)),
  phones.map(({ dialog, full }) => [dialog, full].map(({ size, note, noteLines, lineHolds, round }) => ({ size, note, noteLines, lineHolds, round }))),
);
check(
  "…and in full screen the readout's longest values, in hertz, as a MIDI note and in cents, stay on one line on the screen",
  phones.every(({ full }) => Object.keys(full.values).length === 3 && Object.values(full.values).every((v) => v.lines === 1 && v.inside)),
  phones.map(({ full }) => ({ size: full.size, values: full.values })),
);
// The lines only a screen reader hears scroll with the content: none stands out below it to give the
// dialog a scroll of its own.
check(
  "…and the dialog itself never scrolls there, in the Strobe display or the Needle: only its content does",
  phones.every(({ scrolls }) => Object.values(scrolls).every(({ scroll, client }) => scroll <= client + 1)),
  phones.map(({ dialog: { size }, scrolls }) => ({ size, ...scrolls })),
);
// A light background colour: in full screen only the strobe's own area takes it, between its lanes. The
// meter keeps its panel, and the note and the readout their colours.
const fullColours = async () => {
  await page.click("#tuner-full");
  await until(page, (s) => s.full);
  await sleep(100);
  const colours = await page.evaluate(() => {
    const style = (selector) => getComputedStyle(document.querySelector(selector));
    const canvas = document.getElementById("tuner-strobe");
    const gap = 8 * (globalThis.devicePixelRatio || 1);
    const lane = (canvas.width - 3 * gap) / 4;
    const [r, g, b, a] = canvas.getContext("2d").getImageData(Math.floor(lane + gap / 2), Math.floor(canvas.height / 2), 1, 1).data;
    return {
      meter: style(".tuner-meter").backgroundColor,
      note: style("#tuner-note").color,
      readout: style("#tuner-readout").color,
      between: a === 255 ? `rgb(${r}, ${g}, ${b})` : `alpha ${a}`,
      behind: style(".tuner-strobe").backgroundColor,
    };
  });
  await page.click("#tuner-full");
  await until(page, (s) => !s.full);
  return colours;
};
const usual = await fullColours();
await page.evaluate(() => {
  const input = document.querySelector('.tuner-color input[aria-label="Background"]');
  input.value = "#ffffff";
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
const white = await fullColours();
await page.evaluate(() => [...document.querySelectorAll("#tuner-settings button")].find((button) => button.textContent.trim() === "Default colors").click());
check(
  "A white background in full screen paints only the strobe's own area, between its lanes: the meter keeps its panel, the note and the readout their colours",
  usual.meter === PANEL &&
    usual.between === PANEL &&
    white.between === "rgb(255, 255, 255)" &&
    white.behind === "rgba(0, 0, 0, 0)" &&
    white.meter === PANEL &&
    white.note === usual.note &&
    white.readout === usual.readout,
  { usual, white },
);
for (let i = 0; i < 3; i++) await page.click("#tuner-note-down");
s = await until(page, (s) => s.note === "B♭4");
// On a touch screen (emulated here) each step, and in full screen its way out, takes a tap 44 px across:
// the steps, 24 px across and 30 px high, reach 10 px to either side and 7 px above and below; the way
// out, 30 px square, 7 px all round. Beside a note and a lamp gone dim, as after a note, they do too: see-through,
// those would lie over what reaches under them (on a phone 320 px wide the lamp is beside the way out). Here
// they are dimmed by hand: this run's quiet hum makes no note.
const cdp = await page.context().newCDPSession(page);
await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
await page.click("#tuner-full");
s = await until(page, (s) => s.full);
const reach = [];
for (const [width, height] of [[1440, 900], [320, 568]]) {
  await page.setViewportSize({ width, height });
  await sleep(300);
  reach.push(
    await page.evaluate(() => {
      const el = (id) => document.getElementById(id);
      const missed = (id) => {
        const r = el(id).getBoundingClientRect();
        const steps = [-21, -14, -7, 0, 7, 14, 21];
        const points = steps.flatMap((dx) => steps.map((dy) => [dx, dy]));
        return points.filter(([dx, dy]) => !el(id).contains(document.elementFromPoint(r.left + r.width / 2 + dx, r.top + r.height / 2 + dy))).map(String);
      };
      const targets = () => Object.fromEntries(["tuner-full", "tuner-note-down", "tuner-note-up"].map((id) => [id, missed(id)]));
      const dim = (opacity) => ["tuner-note", "tuner-sharp", "tuner-flat"].forEach((id) => (el(id).style.opacity = opacity));
      const bright = targets();
      dim("0.5");
      const besideDim = targets();
      dim("");
      return { size: innerWidth + "×" + innerHeight, coarse: matchMedia("(pointer: coarse)").matches, bright, besideDim };
    }),
  );
}
check(
  "On a touch screen the steps, and in full screen the way out, take a tap up to 21 px from their centre (44 px across), beside a dim note and lamp too",
  reach.every(({ coarse, bright, besideDim }) => coarse && [bright, besideDim].every((targets) => Object.values(targets).every((missed) => missed.length === 0))),
  reach,
);
await page.setViewportSize({ width: 1440, height: 900 });
await page.click("#tuner-full");
s = await until(page, (s) => !s.full);
await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: false, maxTouchPoints: 1 });
await page.click("#tuner-auto");
s = await until(page, (s) => s.auto === "Auto");
check("Back to Auto, the step buttons go", s.auto === "Auto" && !s.steps && s.noteSaid === "", s);
await setting(page, "#tuner-preset", "tetrachordo");
await page.click("#tuner-noise");
s = await until(page, (s) => /^Hum filter on/.test(s.status), 8000);
check("The hum filter learns the hum: 50, 100 and 150 Hz", /^Hum filter on: filtering 50, 100, 150( Hz\.|, )/.test(s.status) && s.noise === "true", s.status);
await closeTuner(page);
s = await openTuner(page);
check("…and is still on when the tuner opens again", s.noise === "true", s.noise);
await page.click("#tuner-noise");
s = await until(page, (s) => s.status === "Hum filter off.");
check("Switched off, it lets go of what it learnt", s.noise === "false", s);
await closeTuner(page);

// ── 3. and 4. The ends of the range ──
const B0 = 31;
page = await launch(writeTone("b0-plus-7.4-cents.wav", harmonics(B0, [0.5, 1, 0.7, 0.5, 0.3]), 0.5));
s = await openTuner(page);
await page.click("#tuner-settings-btn");
await page.fill("#tuner-a4", "440");
await page.locator("#tuner-whole-cents").focus();
await page.selectOption("#tuner-preset", "chromatic");
const lowCents = cents(B0, noteHz(23));
s = await until(page, (s) => s.note === "B0" && near(s, lowCents, 0.2), 10000);
check("B0 (31 Hz, a weak fundamental) reads B0 +7.4 ¢", s.note === "B0" && near(s, lowCents, 0.2), { s, expected: lowCents.toFixed(2) });
await closeTuner(page);

const E7 = 2641.5;
page = await launch(writeTone("e7-plus-2.9-cents.wav", harmonics(E7, [1, 0.3]), 0.5));
s = await openTuner(page);
const highCents = cents(E7, noteHz(100));
s = await until(page, (s) => s.note === "E7" && near(s, highCents, 0.2), 10000);
check("E7 (2641.5 Hz, above the needle's old range) reads E7 +2.9 ¢", s.note === "E7" && near(s, highCents, 0.2), { s, expected: highCents.toFixed(2) });
await closeTuner(page);

// ── 5. A microphone made in the page: a tone the run changes as it goes ──
// Each opening of the microphone gets a stream of the page's own tone: four partials, as in the D4 file.
// Concert A is 440 Hz and the preset Chromatic since section 3.
page = await launch(d4Tone);
await page.evaluate(() => {
  const context = new AudioContext({ sampleRate: 48000 });
  const level = context.createGain();
  const partials = [1, 0.5, 0.33, 0.25].map((gain) => {
    const osc = context.createOscillator();
    const share = context.createGain();
    share.gain.value = (gain / 2.08) * 0.5;
    osc.connect(share).connect(level);
    osc.start();
    return osc;
  });
  window.__synth = (hz, gain = 1) => {
    partials.forEach((osc, i) => osc.frequency.setValueAtTime(hz * (i + 1), context.currentTime));
    level.gain.setValueAtTime(gain, context.currentTime);
  };
  // The tone drops out for a moment.
  window.__dropOut = (seconds) => {
    level.gain.setValueAtTime(0, context.currentTime);
    level.gain.setValueAtTime(1, context.currentTime + seconds);
  };
  // The tone stops, and after 0.4 s goes on at another pitch, too quiet for the detector.
  window.__goOn = (hz, gain = 0.02) => {
    const at = context.currentTime + 0.4;
    level.gain.setValueAtTime(0, context.currentTime);
    partials.forEach((osc, i) => osc.frequency.setValueAtTime(hz * (i + 1), at));
    level.gain.setValueAtTime(gain, at);
  };
  // The tone sounds for 0.05 s, too briefly for the strobe to read it even when it is aimed at it already; 0.4 s
  // later another goes on, too quiet for the detector.
  window.__brief = (hz, other) => {
    const at = context.currentTime;
    partials.forEach((osc, i) => {
      osc.frequency.setValueAtTime(hz * (i + 1), at);
      osc.frequency.setValueAtTime(other * (i + 1), at + 0.3);
    });
    level.gain.setValueAtTime(1, at);
    level.gain.setValueAtTime(0, at + 0.05);
    level.gain.setValueAtTime(0.03, at + 0.45);
  };
  // A string rings down, 22 dB a second: after 1.3 s it is too quiet for the detector. Then, 1.45 s after it
  // began, its peg is turned `cents` up within 0.15 s.
  window.__ringDown = (hz, cents) => {
    const at = context.currentTime;
    partials.forEach((osc, i) => {
      osc.frequency.setValueAtTime(hz * (i + 1), at);
      osc.frequency.setValueAtTime(hz * (i + 1), at + 1.45);
      osc.frequency.linearRampToValueAtTime(hz * (i + 1) * 2 ** (cents / 1200), at + 1.6);
    });
    level.gain.setValueAtTime(1, at);
    level.gain.setTargetAtTime(0, at, 0.4);
  };
  // A pair of strings, not loud, fades after 0.8 s to a level far too quiet for the detector. There it beats,
  // 1.2 s after it began: nothing is heard for 0.3 s, and meanwhile its peg is turned by `cents`.
  window.__beat = (hz, cents) => {
    const at = context.currentTime;
    partials.forEach((osc, i) => {
      osc.frequency.setValueAtTime(hz * (i + 1), at);
      osc.frequency.setValueAtTime(hz * (i + 1) * 2 ** (cents / 1200), at + 1.35);
    });
    level.gain.setValueAtTime(0.06, at);
    level.gain.setTargetAtTime(0.008, at + 0.8, 0.1);
    level.gain.setValueAtTime(0, at + 1.2);
    level.gain.setValueAtTime(0.008, at + 1.5);
  };
  // A quiet pluck: loud enough for the detector only as it starts, `sharp` cents above the string's pitch.
  window.__pluck = (hz, sharp) => {
    const at = context.currentTime;
    partials.forEach((osc, i) => {
      osc.frequency.setValueAtTime(hz * (i + 1) * 2 ** (sharp / 1200), at);
      osc.frequency.setTargetAtTime(hz * (i + 1), at, 0.12);
    });
    level.gain.setValueAtTime(0.08, at);
    level.gain.setTargetAtTime(0.025, at, 0.03);
  };
  // A mains hum behind the tone, off until asked for: the sixth partial of 50 Hz.
  const mains = context.createOscillator();
  const hum = context.createGain();
  mains.frequency.value = 300;
  hum.gain.value = 0;
  mains.connect(hum);
  mains.start();
  window.__hum = (gain, after = 0) => hum.gain.setValueAtTime(gain, context.currentTime + after);
  navigator.mediaDevices.getUserMedia = async () => {
    await context.resume();
    const out = context.createMediaStreamDestination();
    level.connect(out);
    hum.connect(out);
    window.__streams.push(out.stream);
    return out.stream;
  };
  window.__synth(296.5);
  // The strobe's reports: the latest, to know when it reads the note itself (until then the detector
  // does), and the cents of each while a check collects them.
  const Node = window.AudioWorkletNode;
  window.AudioWorkletNode = class extends Node {
    constructor(context, name, options) {
      super(context, name, options);
      if (name !== "openstand-strobe") return;
      this.port.addEventListener("message", ({ data }) => {
        window.__strobeReport = data;
        window.__strobeCents?.push(data.cents);
      });
    }
  };
});
s = await openTuner(page);
s = await until(page, (s) => s.mode === "strobe" && s.note === "D4" && near(s, D4_CENTS, 0.1));
check("The page's own tone reads as the file's did: D4 +16.6 ¢", s.mode === "strobe" && s.note === "D4" && near(s, D4_CENTS, 0.1), { s, expected: D4_CENTS.toFixed(2) });

// The note glides 10 cents up in 2 s: the readout changes many times a second, its name for a screen
// reader follows at most every 400 ms, and ends on the reading the readout shows.
const glide = await page.evaluate(async () => {
  const readout = document.getElementById("tuner-readout");
  const value = document.getElementById("tuner-readout-value");
  const named = [];
  let shown = 0;
  const watchName = new MutationObserver(() => named.push({ at: performance.now(), name: readout.getAttribute("aria-label") }));
  watchName.observe(readout, { attributes: true, attributeFilter: ["aria-label"] });
  const watchValue = new MutationObserver(() => shown++);
  watchValue.observe(value, { childList: true, characterData: true, subtree: true });
  const start = performance.now();
  while (performance.now() - start < 2000) {
    window.__synth(296.5 * 2 ** ((((performance.now() - start) / 2000) * 10) / 1200));
    await new Promise((done) => setTimeout(done, 20));
  }
  watchValue.disconnect();
  // The last name lands within 400 ms of the one before, and says the reading shown; a busy machine gets
  // five seconds.
  const said = () => Math.abs(parseFloat(readout.getAttribute("aria-label")) - parseFloat(value.textContent.replace("−", "-")));
  const end = performance.now() + 5000;
  do await new Promise((done) => setTimeout(done, 500));
  while (!(said() <= 0.3) && performance.now() < end);
  watchName.disconnect();
  const gaps = named.slice(1).map((n, i) => Math.round(n.at - named[i].at));
  return { shown, names: named.map((n) => n.name), gaps, readout: value.textContent, name: readout.getAttribute("aria-label") };
});
const glideEnd = Number(glide.name?.match(/^(\d+\.\d) cents sharp; switch to frequency$/)?.[1]);
check(
  "While the note glides, the readout changes many times a second and its name follows at most every 400 ms, ending on the reading shown",
  glide.shown >= 10 && glide.names.length >= 2 && glide.gaps.every((gap) => gap >= 390) && Math.abs(glideEnd - readoutNumber(glide)) <= 0.3,
  glide,
);
await page.evaluate(() => window.__synth(296.5));
s = await until(page, (s) => s.note === "D4" && near(s, D4_CENTS, 0.1));

// The tuner stops in the background, the strobe's last report saying +16.6 cents. Away, the note drops
// to 12 cents flat, and on return the strobe starts late (its module loads 1.5 s late): until it
// reports, the readout shows the detector's reading of the note now, never that old report.
await background(page, true);
await sleep(300);
await page.evaluate((hz) => {
  window.__synth(hz);
  const add = AudioWorklet.prototype.addModule;
  AudioWorklet.prototype.addModule = function (url, ...rest) {
    if (!/strobe/.test(String(url))) return add.call(this, url, ...rest);
    AudioWorklet.prototype.addModule = add; // once
    return new Promise((done) => setTimeout(done, 1500)).then(() => add.call(this, url, ...rest));
  };
  const el = document.getElementById("tuner-readout-value");
  const seen = (window.__readouts = []);
  window.__readoutWatch = new MutationObserver(() => seen.push(el.textContent));
  window.__readoutWatch.observe(el, { childList: true, characterData: true, subtree: true });
}, noteHz(62) * 2 ** (-12 / 1200));
await background(page, false);
s = await until(page, (s) => s.note === "D4" && near(s, -12, 0.15));
const afterReturn = await page.evaluate(() => (window.__readoutWatch.disconnect(), window.__readouts));
const stale = afterReturn.filter((t) => !/^·+$/.test(t) && Math.abs(readoutNumber({ readout: t }) - D4_CENTS) <= 0.5);
check(
  "Back from the background, the readout never shows the strobe's reading from before: the note now reads D4 −12.0 ¢",
  s.note === "D4" && near(s, -12, 0.15) && afterReturn.length > 0 && stale.length === 0,
  { seen: [...new Set(afterReturn)], stale, s },
);

// As the note ends, every number the readout shows is still the note's: neither the strobe's filters
// ringing down nor what is left in the room shows as one. (After the check above the strobe starts late, and
// its last report from before says this note too: so that one goes, and then the strobe itself must read the
// note, and settle on it.) Once the strobe's tail has passed, the needle and the line under it go back to
// rest together with the lamps. With a mains hum behind the note, too quiet for the detector, the strobe
// goes on to read the hum (37 cents above D4) and the readout does not. (About once in 150 times the
// detector's last look, as the tone is cut, names a neighbour of the note, and the meter holds that: then
// the note is ended once more.)
await page.click('.tuner-modes button[data-mode="needle"]');
const HUM_CENTS = cents(300, noteHz(62));
async function noteEnds(hum, again = true) {
  await page.evaluate(
    ([hz, hum]) => {
      window.__strobeReport = null;
      window.__hum(hum);
      window.__synth(hz);
    },
    [D4, hum],
  );
  const ringing = await until(page, (s) => s.mode === "needle" && s.note === "D4" && s.sharp && near(s, D4_CENTS, 0.3));
  const read = await page
    .waitForFunction((cents) => Math.abs(window.__strobeReport?.cents - cents) <= 0.3, D4_CENTS, { timeout: 20000 })
    .then(() => true, () => false);
  await sleep(500);
  await page.evaluate((hz) => {
    const el = document.getElementById("tuner-readout-value");
    const note = document.getElementById("tuner-note");
    const seen = (window.__readouts = [el.textContent]);
    window.__otherNote = false;
    window.__readoutWatch = new MutationObserver(() => {
      seen.push(el.textContent);
      if (!/^·+$/.test(el.textContent) && note.textContent !== "D4") window.__otherNote = true;
    });
    window.__readoutWatch.observe(el, { childList: true, characterData: true, subtree: true });
    window.__strobeCents = [];
    window.__synth(hz, 0);
  }, D4);
  const rest = await until(page, (s) => s.readout === "····", 8000);
  const { seen, strobe, other } = await page.evaluate(() => {
    window.__readoutWatch.disconnect();
    const strobe = window.__strobeCents;
    window.__strobeCents = null;
    window.__hum(0);
    return { seen: window.__readouts, strobe, other: window.__otherNote };
  });
  if (other && again) return noteEnds(hum, false);
  const strayed = seen.filter((t) => !/^·+$/.test(t) && !(Math.abs(readoutNumber({ readout: t }) - D4_CENTS) <= 0.5));
  const humRead = strobe.filter((c) => c !== null && Math.abs(c - HUM_CENTS) <= 1).length;
  return { ringing, rest, still: read && seen.length > 1 && /^·+$/.test(seen.at(-1)) && strayed.length === 0, read, seen: [...new Set(seen)], strayed, humRead };
}
const quiet = await noteEnds(0);
const { ringing } = quiet;
s = quiet.rest;
check("As the note ends, every number the readout shows is still the note's", quiet.still, { read: quiet.read, seen: quiet.seen, strayed: quiet.strayed });
check(
  "When the note ends, the needle and its line go back to rest with the lamps",
  ringing.needle > 60 && s.readout === "····" && !s.sharp && !s.flat && s.needle === 50 && !s.needleInTune && s.cents === "",
  {
    ringing: { needle: ringing.needle, cents: ringing.cents, sharp: ringing.sharp, readout: ringing.readout },
    rest: { needle: s.needle, inTune: s.needleInTune, cents: s.cents, sharp: s.sharp, flat: s.flat, readout: s.readout },
  },
);

const hum = await noteEnds(0.002);
check("…and so it is with a mains hum behind the note, which the strobe goes on to read", hum.still && hum.humRead > 0, {
  read: hum.read,
  seen: hum.seen,
  strayed: hum.strayed,
  humRead: hum.humRead,
});

// A note no longer heard goes dim: its number may be old by then. The meter is watched at every frame the page
// paints: how bright each part is seen (its opacity, times that of all it stands in), its colours, whether it
// glows, and what it says. Each of `acts` is [when, what, ...], one to a frame: "tone" sets the page's tone, "drop"
// lets it drop out for a moment, "press" presses a button, "key" a key. `when`, as the end of the watch, is so many
// ms after the start, or after the tone's end ({ end }), the first dim frame ({ dim }), the dots ({ dots }) or the
// next tone's start ({ next }).
const watchMeter = (page, until, acts) =>
  page.evaluate(
    async ([until, acts]) => {
      const el = (id) => document.getElementById(id);
      const parts = { note: "tuner-note", number: "tuner-readout-value", line: "tuner-cents", needle: "tuner-needle", sharp: "tuner-sharp", flat: "tuner-flat", status: "tuner-status", auto: "tuner-auto", level: "tuner-level", lanes: "tuner-strobe" };
      const rows = [];
      const at = { end: null, dim: null, dots: null, next: null };
      const start = performance.now();
      const due = (when, t) => (typeof when === "number" ? t >= when : Object.entries(when).every(([from, ms]) => at[from] !== null && t >= at[from] + ms));
      await new Promise((done) => {
        const take = () => {
          const t = performance.now() - start;
          if (acts.length && due(acts[0][0], t)) {
            const [, what, ...rest] = acts.shift();
            if (what === "tone") {
              window.__synth(...rest);
              at[rest[1] === 0 ? "end" : "next"] = t;
            } else if (what === "drop") window.__dropOut(...rest);
            else if (what === "key") document.querySelector(rest[0]).dispatchEvent(new KeyboardEvent("keydown", { key: rest[1], bubbles: true, cancelable: true }));
            else {
              document.querySelector(rest[0]).click();
              at[rest[0]] ??= t;
            }
          }
          const row = { t, called: el("tuner-note").textContent, readout: el("tuner-readout-value").textContent, name: el("tuner-readout").getAttribute("aria-label"), says: el("tuner-status").textContent, lit: Number(el("tuner-level").dataset.lit), full: el("tuner-note").closest(".tuner-meter").classList.contains("full") };
          for (const part in parts) {
            const style = getComputedStyle(el(parts[part]));
            let bright = 1;
            for (let box = el(parts[part]); box.id !== "dialog"; box = box.parentElement) bright *= Number(getComputedStyle(box).opacity);
            row[part] = { bright, colour: style.color, fill: style.backgroundColor, glow: style.textShadow !== "none" || style.boxShadow !== "none" };
          }
          rows.push(row);
          if (at.dim === null && Object.keys(parts).some((part) => row[part].bright < 1)) at.dim = t;
          if (at.end !== null && at.dots === null && /^·+$/.test(row.readout)) at.dots = t;
          if (due(until, t) || t > 6000) done();
          else requestAnimationFrame(take);
        };
        requestAnimationFrame(take);
      });
      return { rows, at };
    },
    [until, acts],
  );
const DIM = 0.5; // the note, the lamps (lit or not), the number and the needle
const DIM_LINE = 0.75; // the line under the note, and the status line while it says how the note is
const FADE = 350; // ms: the way to dim takes 200, and a frame or a few
const RENAMED = 450; // ms: the readout's name changes at most every 400
const besideBright = (row) => ["auto", "level", "lanes"].every((part) => row[part].bright === 1); // these never dim
const allBright = (row) => besideBright(row) && ["note", "number", "line", "needle", "sharp", "flat", "status"].every((part) => row[part].bright === 1);
// A watch of a note that ends, in its parts: while it sounds, until it goes dim, while it does, dim with its number,
// and at the dots.
const fadeOf = ({ rows, at }) => {
  const from = (t, to) => (t === null ? [] : rows.filter((row) => row.t >= t && row.t < (to ?? Infinity)));
  return {
    sounding: from(0, at.end),
    before: from(0, at.dim),
    going: from(at.dim, (at.dim ?? 0) + FADE),
    dim: from(at.dim === null ? null : at.dim + FADE, at.dots),
    rest: from(at.dots, at.next),
    next: from(at.next),
    dimAt: at.dim,
    dimAfter: at.dim === null ? null : Math.round(at.dim - at.end),
    dotsAfter: at.dots === null ? null : Math.round(at.dots - at.end),
  };
};
// Dim 0.4 s after the detector's last look that heard the note, itself a little after the tone's end, and the dots
// 1.5 s after that look.
const onTime = ({ dimAfter, dotsAfter }) => dimAfter >= 350 && dimAfter <= 900 && dotsAfter - dimAfter >= 950 && dotsAfter - dimAfter <= 1150;
// The next note, from the first frame that shows its number.
const nextHeard = ({ next }) => next.slice(next.findIndex((row) => !/^·/.test(row.readout)));
const brightAtOnce = (rows) => rows.length > 20 && rows.every((row) => allBright(row) && !/^·/.test(row.readout));
// One frame, the middle one, for the report.
const middle = (rows) => {
  const row = rows[Math.floor(rows.length / 2)];
  if (!row) return null;
  const parts = Object.entries(row).filter(([, part]) => part.bright !== undefined);
  return { ...Object.fromEntries(Object.entries(row).filter(([, part]) => part.bright === undefined)), bright: Object.fromEntries(parts.map(([name, part]) => [name, part.bright])), glow: parts.filter(([, part]) => part.glow).map(([name]) => name) };
};
const contrasts = (rows, names) => (rows.length ? Object.fromEntries(names.map((part) => [part, contrastOf(rows[Math.floor(rows.length / 2)], part).toFixed(1)])) : null);
// The contrast (WCAG 2) of a colour as bright as it is shown with the meter's panel behind it.
const contrast = (colour, bright) => {
  const rgb = (text) => text.match(/\d+/g).slice(0, 3).map(Number);
  const panel = rgb(PANEL);
  const light = (channels) => {
    const [r, g, b] = channels.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  return (light(rgb(colour).map((v, i) => bright * v + (1 - bright) * panel[i])) + 0.05) / (light(panel) + 0.05);
};
const contrastOf = (row, part) => contrast(part === "sharp" || part === "needle" ? row[part].fill : row[part].colour, row[part].bright);
const readable = (rows, large, small) =>
  rows.length > 0 && rows.every((row) => large.every((part) => contrastOf(row, part) >= 3) && small.every((part) => contrastOf(row, part) >= 4.5));
// A busy computer can hold the page up for some 0.2 to 0.4 s: what should have been seen meanwhile was not.
const stoodStill = ({ rows }) => rows.some((row, i) => i > 0 && row.t - rows[i - 1].t > 60);
// A tone that sounds until the meter shows it as `test` asks, and half a second more; then the watch of its end.
// (Again, three times at most, if the page stood still, or if the detector's last look named another note, as in
// noteEnds, or in Manual gave its number. That is asked until `own`, the next tone or a press that chooses another
// note; `first` puts back what a watch before it changed.)
const steadily = async (hz, test) => {
  await page.evaluate((hz) => window.__synth(hz), hz);
  await until(page, (s) => s.note === "D4" && test(s));
  await sleep(500);
};
const watchEnd = async (hz, test, end, acts, { own = "next", first = () => {}, tries = 3 } = {}) => {
  await first();
  await steadily(hz, test);
  const watched = await watchMeter(page, end, acts);
  const other = watched.rows.some(
    (row) => row.t < (watched.at[own] ?? Infinity) && (!["D4", "—"].includes(row.called) || (row.readout.endsWith("¢") && !near(row, cents(hz, noteHz(62)), 5))),
  );
  return (other || stoodStill(watched)) && tries > 1 ? watchEnd(hz, test, end, acts, { own, first, tries: tries - 1 }) : watched;
};
await page.click('.tuner-modes button[data-mode="strobe"]');
const isD4 = (s) => near(s, D4_CENTS, 0.1);
let fade = fadeOf(
  await watchEnd(D4, (s) => s.mode === "strobe" && isD4(s) && /^Sharp/.test(s.status), { next: 900 }, [[200, "tone", D4, 0], [{ dots: 2200 }, "tone", D4, 1]]),
);
check(
  "A note that has ended goes dim about half a second later, about a second before the dots, and is bright until then",
  onTime(fade),
  { dimAfter: fade.dimAfter, dotsAfter: fade.dotsAfter },
);
check(
  "…all the meter says about it, without a glow: the note, the lamps and the number, still +16.6 ¢, to half, the status line less; not Auto, the level meter or the strobe's lanes",
  fade.dim.length > 20 &&
    fade.dim.every(
      (row) =>
        [row.note, row.number, row.sharp, row.flat].every((part) => part.bright === DIM && !part.glow) &&
        near(row, D4_CENTS, 0.5) &&
        /^Sharp/.test(row.says) &&
        row.status.bright === DIM_LINE &&
        besideBright(row),
    ),
  middle(fade.dim),
);
check(
  "…and it is still easy to read: 3:1 or more against the panel, the status line 4.5:1",
  readable(fade.dim, ["note", "number", "sharp"], ["status"]),
  contrasts(fade.dim, ["note", "number", "sharp", "status"]),
);
const namesD4 = (row, last) => {
  const [, heard, cents] = row.name.match(/^(Last heard )?(\d+\.\d) cents sharp; switch to frequency$/) ?? [];
  return Boolean(heard) === last && Math.abs(cents - D4_CENTS) <= 0.5;
};
check(
  "…the readout's name says Last heard 16.6 cents sharp",
  fade.before.filter((row) => row.t < fade.dimAt - 50).every((row) => namesD4(row, false)) && fade.dim.length > 20 && fade.dim.slice(-20).every((row) => namesD4(row, true)),
  { names: [...new Set([...fade.before, ...fade.going, ...fade.dim].map((row) => row.name))] },
);
check(
  "At its dots, two seconds of them, the note stays dim, and the line that says what to do is bright; the readout's name says No note",
  fade.rest.length > 20 &&
    fade.rest.every((row) => row.note.bright === DIM && row.number.bright === DIM && row.status.bright === 1 && /^Play a note/.test(row.says)) &&
    fade.rest.at(-1).name === "No note; switch to frequency",
  { rest: middle(fade.rest), name: fade.rest.at(-1)?.name },
);
let heardAgain = nextHeard(fade);
check(
  "The next note is bright at once, with no fade, from its first number",
  heardAgain.length < fade.next.length && brightAtOnce(heardAgain) && namesD4(fade.next.at(-1), false),
  { heardAfter: Math.round(heardAgain[0]?.t - fade.next[0].t), notSo: middle(heardAgain.filter((row) => !allBright(row))) },
);

// A note in tune, in the Needle display: it goes on through a drop-out of 0.2 s, in which the level meter goes
// out, with nothing dim. As it ends, the green goes dim with it.
const IN_TUNE = noteHz(62);
await page.click('.tuner-modes button[data-mode="needle"]');
const isInTune = (s) => s.mode === "needle" && s.needleInTune && /^In tune/.test(s.status);
const dropOut = async (tries = 3) => {
  await steadily(IN_TUNE, isInTune);
  const watched = await watchMeter(page, 1000, [[200, "drop", 0.2]]);
  const seen = !stoodStill(watched) && watched.rows.some((row) => row.lit === 0);
  return seen || tries === 1 ? watched.rows : dropOut(tries - 1);
};
const dropped = await dropOut();
check("A drop-out of 0.2 s dims nothing", dropped.some((row) => row.lit === 0) && dropped.at(-1).lit > 0 && dropped.every(allBright), {
  lit: Math.min(...dropped.map((row) => row.lit)),
  notBright: middle(dropped.filter((row) => !allBright(row))),
});
fade = fadeOf(await watchEnd(IN_TUNE, isInTune, { next: 600 }, [[200, "tone", IN_TUNE, 0], [{ dots: 300 }, "tone", IN_TUNE, 1]]));
check(
  "In tune, the green goes dim too and its glow goes out: the note, the needle, In tune ✓ and the line under the note",
  fade.sounding.length > 5 &&
    fade.sounding.every((row) => row.note.glow && row.needle.glow) &&
    onTime(fade) &&
    fade.dim.length > 20 &&
    fade.dim.every(
      (row) =>
        row.note.colour === MINT &&
        row.needle.fill === MINT &&
        [row.note, row.needle].every((part) => part.bright === DIM && !part.glow) &&
        /^In tune/.test(row.says) &&
        [row.status, row.line].every((part) => part.bright === DIM_LINE),
    ) &&
    fade.rest.length > 5 &&
    fade.rest.every((row) => row.note.bright === DIM && row.needle.bright === DIM && row.status.bright === 1),
  { dimAfter: fade.dimAfter, sounding: middle(fade.sounding), dim: middle(fade.dim), rest: middle(fade.rest) },
);
check(
  "…and it is still easy to read: 3:1 or more, the two small lines 4.5:1",
  readable(fade.dim, ["note", "needle"], ["status", "line"]),
  contrasts(fade.dim, ["note", "needle", "status", "line"]),
);
heardAgain = nextHeard(fade);
check("The next note is bright at once here too, the needle and its line as well", heardAgain.length < fade.next.length && brightAtOnce(heardAgain), {
  heardAfter: Math.round(heardAgain[0]?.t - fade.next[0].t),
  notSo: middle(heardAgain.filter((row) => !allBright(row))),
});

// Full screen goes dim as the dialog does, in either display; with reduced motion at once.
const fulls = {};
for (const mode of ["needle", "strobe"]) {
  await page.click(`.tuner-modes button[data-mode="${mode}"]`);
  await page.click("#tuner-full");
  await page.emulateMedia({ reducedMotion: mode === "strobe" ? "reduce" : "no-preference" });
  const [hz, test] = mode === "strobe" ? [D4, isD4] : [IN_TUNE, (s) => s.needleInTune];
  fulls[mode] = fadeOf(await watchEnd(hz, (s) => s.mode === mode && s.full && test(s), { dim: 700 }, [[100, "tone", hz, 0]]));
  await page.click("#tuner-full");
}
await page.emulateMedia({ reducedMotion: null });
check(
  "Full screen goes dim too: the note, with the needle and its line or with the number under the strobe and its lamp",
  fulls.needle.dim.length > 10 &&
    fulls.needle.dim.every((row) => row.full && row.note.bright === DIM && row.needle.bright === DIM && row.line.bright === DIM_LINE) &&
    fulls.strobe.dim.length > 10 &&
    fulls.strobe.dim.every((row) => row.full && [row.note, row.number, row.sharp].every((part) => part.bright === DIM && !part.glow)),
  { needle: middle(fulls.needle.dim), strobe: middle(fulls.strobe.dim) },
);
const between = ({ going }) => going.filter((row) => row.note.bright > DIM && row.note.bright < 1).length;
check("…with a short fade, and with reduced motion without one", between(fulls.needle) > 2 && fulls.strobe.going.length > 10 && between(fulls.strobe) === 0, {
  between: { usual: between(fulls.needle), reduced: between(fulls.strobe) },
});

// Manual's amber note goes dim as Auto's does, here a flat one with its lamp. The readout, pressed meanwhile, says
// its other values as last heard.
await page.click("#tuner-auto");
const pressReadout = [500, 600, 700].map((ms) => [{ dim: ms }, "press", "#tuner-readout"]);
const D4_FLAT = noteHz(62) * 2 ** (-D4_CENTS / 1200);
fade = fadeOf(await watchEnd(D4_FLAT, (s) => s.auto === "Manual" && near(s, -D4_CENTS, 0.1), { dots: 100 }, [[100, "tone", D4_FLAT, 0], ...pressReadout]));
const lastNames = [...new Set(fade.dim.filter((row) => row.t >= fade.dimAt + RENAMED).map((row) => row.name))];
check(
  "Manual's amber note goes dim too, with the flat lamp",
  fade.sounding.length > 5 &&
    fade.sounding.every((row) => row.flat.glow) &&
    fade.dim.length > 20 &&
    fade.dim.every((row) => row.note.colour === AMBER && [row.note, row.number, row.flat].every((part) => part.bright === DIM && !part.glow)),
  middle(fade.dim),
);
check(
  "…and the readout, pressed then, says its hertz and its MIDI note as last heard",
  [/^Last heard 290\.8\d hertz; switch to MIDI note$/, /^Last heard MIDI note 61\.8\d; switch to cents$/, /^Last heard 16\.\d cents flat; switch to frequency$/].every((name) => lastNames.some((said) => name.test(said))) &&
    lastNames.every((said) => said.startsWith("Last heard ")),
  lastNames,
);
const E4 = noteHz(64);
fade = fadeOf(await watchEnd(E4, (s) => s.auto === "Manual" && near(s, 200, 1), { dots: 100 }, [[100, "tone", E4, 0]]));
check(
  "…and two semitones off, the status line with its hint under it goes dim too",
  fade.dim.length > 20 && fade.dim.every((row) => /^Sharp.*\nLocked to D4/.test(row.says) && row.status.bright === DIM_LINE && row.note.bright === DIM),
  middle(fade.dim),
);
// Beside a dim note a setting's own line is bright, and the note stays dim, though Concert A changes. Auto, pressed
// then, starts the meter afresh: bright, though no note is heard, and so it stays. So do a string's peg, as it
// chooses the string and as it lets it go, and coming back from the background; and so are the trouble's message
// and a peg's line as the microphone is lost.
const settings = [[{ end: 800 }, "key", "#tuner-concert", "ArrowRight"], [{ end: 850 }, "key", "#tuner-concert", "ArrowLeft"], [{ end: 1000 }, "press", "#tuner-calibration-reset"]];
// Taken again, the watch starts from Manual on D4 once more: Manual takes the note named as it is chosen.
const manualD4 = async () => {
  if ((await state(page)).auto === "Manual") return;
  await steadily(D4, isD4);
  await page.click("#tuner-auto");
};
const pressed = await watchEnd(D4, isD4, { end: 2100 }, [[100, "tone", D4, 0], ...settings, [{ end: 1300 }, "press", "#tuner-auto"]], { first: manualD4 });
const said = pressed.rows.filter((row) => row.t > pressed.at["#tuner-calibration-reset"] + 50 && row.t < pressed.at["#tuner-auto"]);
const afresh = pressed.rows.filter((row) => row.t > pressed.at["#tuner-auto"] + 50);
check(
  "Beside a dim note a setting's own line is bright",
  said.length > 5 && said.every((row) => row.note.bright === DIM && row.status.bright === 1 && /^Calibration reset to/.test(row.says)),
  middle(said),
);
check("Auto, pressed while the note is dim, starts the meter afresh, bright", afresh.length > 5 && afresh.every((row) => allBright(row) && /^·+$/.test(row.readout)), middle(afresh));
await setting(page, "#tuner-preset", "tetrachordo");
const A3 = '.tuner-peg[data-midi="57"]';
for (let i = 0; i < 2; i++) await page.click(A3); // the app's first sound can hold the page up: not in the watch
const chosen = await watchEnd(D4, isD4, { end: 1700 }, [[100, "tone", D4, 0], [{ end: 1000 }, "press", A3], [{ end: 1350 }, "press", A3]], { own: A3 });
const whenChosen = chosen.rows.findLast((row) => row.t < chosen.at[A3]);
const sinceChosen = chosen.rows.filter((row) => row.t > chosen.at[A3] + 50);
check(
  "A string chosen by its peg while the last note is dim is named bright, without that note's number; let go again, the meter names none",
  whenChosen.called === "D4" &&
    whenChosen.note.bright === DIM &&
    sinceChosen.length > 10 &&
    sinceChosen.every((row) => allBright(row) && /^·+$/.test(row.readout)) &&
    [...new Set(sinceChosen.map((row) => row.called))].join() === "A3,—",
  { before: middle([whenChosen]), called: [...new Set(sinceChosen.map((row) => row.called))], notSo: middle(sinceChosen.filter((row) => !allBright(row) || !/^·+$/.test(row.readout))) },
);
await setting(page, "#tuner-preset", "chromatic");
await watchEnd(D4, isD4, { dim: 400 }, [[0, "tone", D4, 0]]);
const dimBefore = (await state(page)).dim;
await background(page, true);
await sleep(200);
await background(page, false);
await until(page, (s) => /^(Listening|Play a note)/.test(s.status));
await sleep(600);
s = await state(page);
check("Back from the background after a dim note, the meter is bright, with no note", dimBefore.includes("tuner-note") && s.readout === "····" && s.dim.length === 0, { dimBefore, dim: s.dim, readout: s.readout, status: s.status });
await watchEnd(D4, isD4, { dim: 400 }, [[0, "tone", D4, 0]]);
const dimThen = (await state(page)).dim;
await lose(page);
await until(page, (s) => s.retry);
await page.evaluate(() => document.querySelector(".tuner-peg").click());
s = await state(page);
check("The microphone lost after a dim note: its message is bright, and so is a peg's line", dimThen.includes("tuner-note") && s.retry && /reference/.test(s.cents) && s.dim.length === 0, {
  dimThen,
  dim: s.dim,
  status: s.status,
  cents: s.cents,
});
await page.click("#tuner-retry");
await until(page, (s) => !s.retry);
await page.click('.tuner-modes button[data-mode="needle"]');

// A string that has faded too far for the detector is still followed while its peg is turned: the strobe's
// number, broken off, goes on 5 cents higher, dim as any number of a note the detector no longer hears. (Once
// more if the detector's last look named another note, as in noteEnds.)
async function turnedWhileQuiet(again = true) {
  await page.evaluate((hz) => window.__synth(hz), D4);
  await until(page, (s) => s.note === "D4" && near(s, D4_CENTS, 0.3));
  await sleep(500);
  await page.evaluate((hz) => window.__goOn(hz), D4 * 2 ** (5 / 1200));
  const turned = await until(page, (s) => s.note === "D4" && near(s, D4_CENTS + 5, 0.3), 4000);
  await sleep(300);
  turned.dim = (await state(page)).dim;
  await page.evaluate((hz) => window.__synth(hz, 0), D4);
  await until(page, (s) => s.readout === "····", 8000);
  return turned.note !== "D4" && again ? turnedWhileQuiet(false) : turned;
}
s = await turnedWhileQuiet();
check(
  "A string too quiet for the detector by now is followed as its peg is turned, its number dim: D4 +21.6 ¢",
  s.note === "D4" && near(s, D4_CENTS + 5, 0.3) && ["tuner-note", "tuner-readout-value", "tuner-cents", "tuner-needle", "tuner-status"].every((id) => s.dim.includes(id)),
  { s },
);

// It is also when its peg is turned further while two strings of a pair beat: its partials agree on the new
// number, and it is as loud as before the dip, though much quieter than when the detector heard it.
await page.evaluate((hz) => window.__beat(hz, -30), D4);
await until(page, (s) => s.note === "D4" && near(s, D4_CENTS, 0.3), 3000);
s = await until(page, (s) => s.note === "D4" && near(s, D4_CENTS - 30, 0.3), 4000);
check("…also 30 cents lower, when a pair of strings beats meanwhile: D4 −13.4 ¢", s.note === "D4" && near(s, D4_CENTS - 30, 0.3), { s });
await page.evaluate((hz) => window.__synth(hz, 0), D4);
await until(page, (s) => s.readout === "····", 8000);

// After a hand has stopped the string, what goes on is another sound, and the readout keeps the string's
// number. A string an octave lower has a partial at each of the note's, so they agree on its number too, but it
// is quieter all at once: here at 0.16 of the note. That holds as well when the note was too short for the strobe
// to read it. A hum may be as loud as the string could still be, but is at one of its partials only. (Again if the
// detector's last look named another note, as in noteEnds, or if it never heard the short note.)
const OTHER_CENTS = D4_CENTS - 30;
async function anotherSound(kind, itsCents, tries = 4) {
  if (kind !== "brief") {
    await page.evaluate(([hz, gain]) => window.__synth(hz, gain), [D4, kind === "hum" ? 0.06 : 0.12]);
    await until(page, (s) => s.note === "D4" && near(s, D4_CENTS, 0.3));
    await sleep(500);
  }
  const heard = await page.evaluate(
    async ([kind, hz, other]) => {
      const el = document.getElementById("tuner-readout-value");
      const note = document.getElementById("tuner-note");
      const seen = [el.textContent];
      let otherNote = false;
      const watch = new MutationObserver(() => {
        seen.push(el.textContent);
        if (!/^·+$/.test(el.textContent) && note.textContent !== "D4") otherNote = true;
      });
      watch.observe(el, { childList: true, characterData: true, subtree: true });
      window.__strobeCents = [];
      if (kind === "brief") window.__brief(hz, other);
      else if (kind === "string") window.__goOn(other, 0.16 * 0.12);
      else {
        window.__synth(hz, 0);
        window.__hum(0.007, 0.4);
      }
      await new Promise((done) => setTimeout(done, 2500));
      watch.disconnect();
      const strobe = window.__strobeCents;
      window.__strobeCents = null;
      window.__hum(0);
      window.__synth(hz, 0);
      return { seen, strobe, otherNote };
    },
    [kind, D4, D4 * 2 ** (-30 / 1200)],
  );
  await until(page, (s) => s.readout === "····", 8000);
  const heardNone = heard.seen.every((t) => /^·+$/.test(t)); // the page stood still as the short note sounded
  if ((heard.otherNote || heardNone) && tries > 1) return anotherSound(kind, itsCents, tries - 1);
  return {
    seen: [...new Set(heard.seen)],
    numbers: heard.seen.filter((t) => !/^·+$/.test(t)).map((t) => readoutNumber({ readout: t })),
    strobeRead: heard.strobe.filter((c) => c !== null && Math.abs(c - itsCents) <= 1).length,
  };
}
for (const [kind, itsCents, name] of [
  ["string", OTHER_CENTS, "A quieter string that rings on once the note is stopped, all its partials 30 cents lower, never shows as the note's number"],
  ["hum", HUM_CENTS, "…nor does a hum as loud as the string could be, at one of its partials"],
  ["brief", OTHER_CENTS, "…nor the quieter string when the note was too short for the strobe: the detector's number stays"],
]) {
  const heard = await anotherSound(kind, itsCents);
  const isNotes = (v) => (kind === "brief" ? Math.abs(v - itsCents) > 8 : Math.abs(v - D4_CENTS) <= 0.5);
  check(name, heard.strobeRead > 0 && heard.numbers.length > 0 && heard.numbers.every(isNotes), heard);
}

// A low string is also followed when its peg is turned so quickly that the strobe loses its number for a moment.
await page.evaluate((hz) => window.__ringDown(hz, 40), noteHz(33) * 2 ** (-35 / 1200));
const flat = await until(page, (s) => s.note === "A1" && near(s, -35, 0.5), 3000);
s = await until(page, (s) => s.note === "A1" && near(s, 5, 0.5), 4000);
check("A low string is followed too when its peg is turned quickly: A1 from −35 to +5 ¢ in 0.15 s", near(flat, -35, 0.5) && s.note === "A1" && near(s, 5, 0.5), {
  flat: flat.readout,
  turned: s.readout,
  note: s.note,
});
await page.evaluate((hz) => window.__synth(hz, 0), D4);
await until(page, (s) => s.readout === "····", 8000);

// A quiet pluck is heard only as it starts, sharp, before the strobe has a number: the readout begins with
// the detector's, and goes on to the string's own pitch once the strobe reads it.
const pluckSoftly = () => page.evaluate(async (hz) => {
  const el = document.getElementById("tuner-readout-value");
  const seen = [];
  const watch = new MutationObserver(() => seen.push(el.textContent));
  watch.observe(el, { childList: true, characterData: true, subtree: true });
  window.__pluck(hz, 22);
  await new Promise((done) => setTimeout(done, 1300));
  watch.disconnect();
  return seen;
}, noteHz(62) * 2 ** (2 / 1200));
let softly = await pluckSoftly();
if (!softly.length) {
  // It is loud enough to be heard for 50 ms only: the page stood still for longer. Once more.
  await page.evaluate((hz) => window.__synth(hz, 0), D4);
  await until(page, (s) => s.readout === "····", 8000);
  softly = await pluckSoftly();
}
check(
  "A quiet pluck, heard only as it starts, begins sharp and ends on the string's own pitch: D4 +2.0 ¢",
  softly.length > 1 && readoutNumber({ readout: softly[0] }) > 10 && Math.abs(readoutNumber({ readout: softly.at(-1) }) - 2) <= 0.5,
  { seen: [...new Set(softly)] },
);
await page.evaluate(() => window.__synth(296.5, 0));
await until(page, (s) => s.readout === "····", 8000);

// A string far from its note, further than the strobe can measure: the guitar's low E, 230 cents sharp. The
// readout shows how far it is (the detector's first readings take a moment to settle), never the number near
// E2 that the strobe makes of two of the string's partials, one on either side of its fourth band.
await setting(page, "#tuner-preset", "guitar");
const farOff = await page.evaluate(async (hz) => {
  const el = document.getElementById("tuner-readout-value");
  const seen = [];
  const watch = new MutationObserver(() => seen.push(`${document.getElementById("tuner-note").textContent} ${el.textContent}`));
  watch.observe(el, { childList: true, characterData: true, subtree: true });
  window.__synth(hz);
  await new Promise((done) => setTimeout(done, 2500));
  watch.disconnect();
  return seen;
}, noteHz(40) * 2 ** (230 / 1200));
const farWrong = farOff.filter((t) => t.startsWith("E2") && !(Math.abs(readoutNumber({ readout: t.slice(2) }) - 230) <= 30));
s = await until(page, (s) => s.note === "E2" && near(s, 230, 1), 5000);
check(
  "A low E 230 cents sharp reads E2 +230 ¢ and Sharp, never a number near E2",
  s.note === "E2" && near(s, 230, 1) && s.sharp && !s.flat && farOff.length > 0 && farWrong.length === 0,
  { shown: [...new Set(farOff)].slice(0, 40), wrong: farWrong, s },
);
await page.evaluate(() => window.__synth(296.5, 0));
await until(page, (s) => s.readout === "····", 8000);

// On a phone 320 px wide the status line keeps the room its line for no note takes (three lines there,
// for a string preset's, the longer), so the pegs below stay put as a note starts and ends, in either
// display. Where they are: their top in the dialog's scrolled content.
await setting(page, "#tuner-preset", "tetrachordo");
await page.setViewportSize({ width: 320, height: 568 });
const pegsAt = (page) =>
  page.evaluate(() => {
    const content = document.getElementById("dialog-content");
    const status = document.getElementById("tuner-status");
    const range = document.createRange();
    range.selectNodeContents(status);
    return {
      status: status.textContent,
      lines: new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size,
      pegs: Math.round((document.querySelector(".tuner-refs").getBoundingClientRect().top - content.getBoundingClientRect().top + content.scrollTop) * 10) / 10,
    };
  });
const pegs = {};
for (const mode of ["needle", "strobe"]) {
  await page.click(`.tuner-modes button[data-mode="${mode}"]`);
  await page.evaluate((hz) => window.__synth(hz), D4);
  await until(page, (s) => s.mode === mode && s.note === "D4" && s.sharp);
  const sounding = await pegsAt(page);
  await page.evaluate((hz) => window.__synth(hz, 0), D4);
  await until(page, (s) => s.readout === "····" && /^Play an open string/.test(s.status || ""), 8000);
  pegs[mode] = { sounding, rest: await pegsAt(page) };
}
await page.setViewportSize({ width: 1440, height: 900 });
check(
  "On a phone 320 px wide the pegs stay put as a note starts and ends, in either display: the status keeps the room its line for no note takes",
  Object.values(pegs).every(({ sounding, rest }) => rest.lines >= 3 && /^Play an open string/.test(rest.status) && Math.abs(rest.pegs - sounding.pegs) <= 0.5),
  pegs,
);
await closeTuner(page);

// ── 6. A microphone in trouble in the Strobe display ──
// The fate of the next microphone the tuner asks for (window.__plan, as in tuner.e2e.mjs): { refuse }
// fails the request, { silent: true } opens one of digital silence. Android's bridge, stubbed with only
// the tuner's call, makes the silent message Android's, the longest. The settings carry over from
// section 5: Bouzouki 4-ch at Concert A 440 Hz.
page = await launch(d4Tone);
await page.evaluate(() => {
  const media = navigator.mediaDevices;
  const ask = media.getUserMedia; // launch()'s, which keeps each stream
  window.__plan = [];
  media.getUserMedia = async (constraints) => {
    const fate = window.__plan.shift() || {};
    if (fate.refuse) throw new DOMException("Refused by the test", fate.refuse);
    if (!fate.silent) return ask(constraints);
    const stream = new AudioContext().createMediaStreamDestination().stream;
    window.__streams.push(stream);
    return stream;
  };
  window.openstandAndroid = { micReleased: () => {} };
});
const plan = (page, fate) => page.evaluate((fate) => window.__plan.push(fate), fate);
// On a phone the tuner's button may sit in a menu: it is pressed in the page.
const openInPage = async (page) => {
  await page.evaluate(() => document.getElementById("tuner-btn").click());
  return until(page, (s) => s.open && s.status !== "Opening the microphone…");
};
// The meter with the microphone in trouble: whether Try again with its touch area (7 px over and under
// it) and the message are in the dialog's view, and the dialog scrolled no further than Try again needs;
// where the row above the note and the pegs are under the meter's top; how many of the strobe, the
// readout, the lamps and the input row are laid out; and whether full screen's button is laid out, or
// takes the focus or a tap.
const troubleAt = (page) =>
  page.evaluate(() => {
    const content = document.getElementById("dialog-content");
    const view = content.getBoundingClientRect();
    const retry = document.getElementById("tuner-retry").getBoundingClientRect();
    const status = document.getElementById("tuner-status").getBoundingClientRect();
    const top = (selector) => document.querySelector(selector).getBoundingClientRect().top;
    const laidOut = (selector) => [...document.querySelectorAll(selector)].filter((el) => el.getClientRects().length > 0).length;
    const full = document.getElementById("tuner-full");
    const focus = document.activeElement;
    full.focus({ preventScroll: true });
    const focused = document.activeElement === full;
    if (focused) focus?.focus({ preventScroll: true });
    const box = full.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return {
      retryInView: retry.height > 0 && retry.top - 7 >= view.top - 0.5 && retry.bottom + 7 <= view.bottom + 0.5,
      statusInView: status.top >= view.top - 0.5 && status.bottom <= view.bottom + 0.5,
      scrolledToFit: content.scrollTop < 0.5 || Math.abs(view.bottom - (retry.bottom + 7)) <= 1,
      scrollTop: Math.round(content.scrollTop),
      pegs: Math.round(top(".tuner-refs") - top(".tuner-meter")),
      row: Math.round(top(".tuner-info") - top(".tuner-meter")),
      shown: { strobe: laidOut(".tuner-strobe"), readout: laidOut("#tuner-readout"), lamps: laidOut(".tuner-lamp"), input: laidOut(".tuner-input") },
      full: { laidOut: full.getClientRects().length > 0, focused, tapped: Boolean(hit && full.contains(hit)) },
    };
  });
// The line under the note (at the meter's foot with the microphone in trouble): its words, their size,
// and whether they are in the dialog's view.
const lineUnderNote = (page) =>
  page.evaluate(() => {
    const view = document.getElementById("dialog-content").getBoundingClientRect();
    const line = document.getElementById("tuner-cents");
    const range = document.createRange();
    range.selectNodeContents(line);
    const words = range.getBoundingClientRect();
    return {
      text: line.textContent,
      width: Math.round(words.width),
      height: Math.round(words.height),
      inView: words.height > 0 && words.top >= view.top - 0.5 && words.bottom <= view.bottom + 0.5 && words.left >= view.left - 0.5 && words.right <= view.right + 0.5,
    };
  });
// A phone held upright or sideways (a touch screen, emulated over CDP as in tuner.e2e.mjs, which also
// takes its screenshots), or the window's own size; then its resize handled and two frames drawn.
let touch = null;
const sizeTo = async (page, width, height, phone) => {
  if (phone) {
    touch ??= await page.context().newCDPSession(page);
    await touch.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await touch.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
  } else await page.setViewportSize({ width, height });
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height]);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await sleep(150);
};
// A tap with a finger at an element's centre: CDP touch events, on the emulated touch screen.
const tapOn = async (page, selector) => {
  const box = await page.locator(selector).boundingBox();
  const point = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  await sleep(40);
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
};
// How far the dialog is scrolled, and whether the note is in its view.
const noteView = (page) =>
  page.evaluate(() => {
    const content = document.getElementById("dialog-content");
    const view = content.getBoundingClientRect();
    const note = document.getElementById("tuner-note").getBoundingClientRect();
    return {
      scrollTop: Math.round(content.scrollTop),
      noteInView: note.height > 0 && note.top >= view.top - 0.5 && note.bottom <= view.bottom + 0.5,
    };
  });
// Where the row above the note (Auto, Concert A, the transposition) sits under the top of the meter.
const rowBelowMeter = (page) =>
  page.evaluate(() => {
    const top = (selector) => document.querySelector(selector).getBoundingClientRect().top;
    return Math.round(top(".tuner-info") - top(".tuner-meter"));
  });
const SILENT = /^The microphone hears nothing at all\. It may be off for all apps \(Quick Settings › Mic access\)/;
const BLOCKED = /^Microphone access is blocked\./;
// At each size: where the row above the note and the pegs are while the Strobe display listens, then a
// refused, a silent and a lost microphone. The meter keeps the height it had and shows the message and
// Try again in it, right under that row; what has nothing to show goes, the strobe idling with no
// frames (a silent microphone, still open, goes on reporting), and full screen, which the trouble
// leaves, cannot be reached.
for (const [width, height, phone] of [
  [1440, 900, false],
  [320, 568, true],
  [390, 844, true],
  [568, 320, true],
]) {
  await sizeTo(page, width, height, phone);
  const at = `${width}×${height}${phone ? ", touch" : ""}`;
  await openInPage(page);
  await page.click('.tuner-modes button[data-mode="strobe"]');
  s = await until(page, (s) => s.mode === "strobe" && s.note === "D4");
  const listeningPegs = await pegsBelowMeter(page);
  const listeningRow = await rowBelowMeter(page);
  await closeTuner(page);
  const troubles = {};
  for (const [name, fate] of [
    ["refused", { refuse: "NotAllowedError" }],
    ["silent", { silent: true }],
  ]) {
    await plan(page, fate);
    await openInPage(page);
    s = await until(page, (s) => s.retry);
    troubles[name] = { mode: s.mode, message: s.status, ...(await troubleAt(page)), frames: await strobeFrames(page, 500) };
    if (name === "silent") {
      const file = join(out, `06-silent-strobe-${width}x${height}.png`);
      if (phone) writeFileSync(file, Buffer.from((await touch.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
      else await page.screenshot({ path: file });
    }
    await closeTuner(page);
  }
  await openInPage(page);
  await until(page, (s) => s.note === "D4");
  await lose(page);
  s = await until(page, (s) => s.retry);
  troubles.lost = { mode: s.mode, message: s.status, ...(await troubleAt(page)), frames: await strobeFrames(page, 500) };
  check(
    `Strobe display, ${at}: a refused, a silent (the longest message) and a lost microphone each leave Try again and its touch area in view with the message, scrolled to no further, the row above the note and the pegs where they were while listening`,
    SILENT.test(troubles.silent.message) &&
      Object.values(troubles).every(
        (t) =>
          t.mode === "strobe" &&
          t.retryInView &&
          t.statusInView &&
          t.scrolledToFit &&
          Math.abs(t.row - listeningRow) <= 1 &&
          Math.abs(t.pegs - listeningPegs) <= 1,
      ),
    { listeningRow, listeningPegs, troubles },
  );
  check(
    `…and at ${at} the strobe (idle: no frames), the readout, the lamps, the input row and full screen's button go, out of reach of a tap and of the focus`,
    Object.values(troubles).every(
      (t) => Object.values(t.shown).every((n) => n === 0) && t.frames === 0 && !t.full.laidOut && !t.full.focused && !t.full.tapped,
    ),
    Object.fromEntries(Object.entries(troubles).map(([name, t]) => [name, { shown: t.shown, frames: t.frames, full: t.full }])),
  );
  // A peg tapped with the microphone in trouble names its reference on the line under the note, which the
  // Strobe display hides while it listens: shown now, at the meter's foot right above the pegs, so in view
  // with the peg, the dialog scrolled only as far as brings the peg into view.
  await page.evaluate(() => document.querySelector('.tuner-peg[data-midi="62"]').scrollIntoView({ block: "nearest" }));
  await page.click('.tuner-peg[data-midi="62"]');
  const line = await lineUnderNote(page);
  s = await state(page);
  await page.click('.tuner-peg[data-midi="62"]'); // a string's peg locks the meter: the second tap lets go
  check(
    `Strobe display, ${at}: a peg tapped with the microphone lost names its reference on the line at the meter's foot, shown and in view with the peg, and the message stays`,
    /^D4 reference · \d+\.\d Hz$/.test(line.text) && line.width > 0 && line.height > 0 && line.inView && s.mode === "strobe" && LOST.test(s.status) && s.retry,
    { line, mode: s.mode, status: s.status },
  );
  if (width === 320) {
    // Needle or Strobe, switched with the microphone lost: either shows the message in the room the meter
    // kept, so the pegs stay where they were.
    await page.click('.tuner-modes button[data-mode="needle"]');
    s = await until(page, (s) => s.mode === "needle");
    const needlePegs = await pegsBelowMeter(page);
    await page.click('.tuner-modes button[data-mode="strobe"]');
    s = await until(page, (s) => s.mode === "strobe");
    const strobePegs = await pegsBelowMeter(page);
    check(
      `Strobe display, ${at}: switched to the Needle display and back with the microphone lost, the pegs stay where they were while listening`,
      [needlePegs, strobePegs].every((offset) => Math.abs(offset - listeningPegs) <= 1) && s.retry && LOST.test(s.status),
      { listeningPegs, needlePegs, strobePegs },
    );
    // The Needle display on a phone 320 px wide, the microphone refused: the lamps go with the note
    // (tuner.e2e.mjs checks the pegs there), and so do the input row and full screen's button.
    await page.click('.tuner-modes button[data-mode="needle"]');
    await closeTuner(page);
    await plan(page, { refuse: "NotAllowedError" });
    await openInPage(page);
    s = await until(page, (s) => s.retry);
    const needle = await troubleAt(page);
    check(
      `Needle display, ${at}: with the microphone refused the lamps go with the note, and so do the input row and full screen's button`,
      s.mode === "needle" && needle.shown.lamps === 0 && needle.shown.input === 0 && !needle.full.laidOut && needle.retryInView,
      { mode: s.mode, ...needle },
    );
    await page.click('.tuner-modes button[data-mode="strobe"]');
  }
  await closeTuner(page);
  if (width === 568) {
    // Sideways, in either display: a busy microphone, whose message needs a little more scroll than a
    // refused one, then Try again tapped. Refused again, the dialog is scrolled no further than a fresh
    // refusal needs; listening, it is back at its top, where it was, with the note in view. (As Try again
    // went, the browser's scroll anchoring could jump the dialog to the pegs: tunerMicStatus.)
    for (const mode of ["needle", "strobe"]) {
      const display = mode === "needle" ? "Needle" : "Strobe";
      await openInPage(page);
      await page.click(`.tuner-modes button[data-mode="${mode}"]`);
      await until(page, (s) => s.mode === mode && s.note === "D4");
      await closeTuner(page);
      await plan(page, { refuse: "NotAllowedError" });
      await openInPage(page);
      await until(page, (s) => s.retry);
      const fresh = await troubleAt(page);
      await closeTuner(page);
      await plan(page, { refuse: "NotReadableError" });
      await openInPage(page);
      await until(page, (s) => s.retry);
      const busy = await troubleAt(page);
      await plan(page, { refuse: "NotAllowedError" });
      await tapOn(page, "#tuner-retry");
      s = await until(page, (s) => s.retry && BLOCKED.test(s.status), 6000);
      const again = await troubleAt(page);
      check(
        `${display} display, ${at}: busy, then Try again tapped and refused: the message and Try again in view, scrolled no further than a fresh refusal`,
        busy.scrollTop > fresh.scrollTop &&
          BLOCKED.test(s.status) &&
          again.retryInView &&
          again.statusInView &&
          again.scrolledToFit &&
          Math.abs(again.scrollTop - fresh.scrollTop) <= 1,
        { fresh: fresh.scrollTop, busy: busy.scrollTop, again: again.scrollTop, status: s.status },
      );
      await tapOn(page, "#tuner-retry");
      s = await until(page, (s) => !s.retry && s.note === "D4");
      const listening = await noteView(page);
      check(
        `…and in the ${display} display Try again tapped again listens: the dialog back at its top, the note in view`,
        !s.retry && s.mode === mode && listening.scrollTop === 0 && listening.noteInView,
        { ...listening, mode: s.mode, note: s.note },
      );
      await closeTuner(page);
    }
  }
}
await touch.send("Emulation.setTouchEmulationEnabled", { enabled: false });
await touch.send("Emulation.clearDeviceMetricsOverride");
await touch.detach();
await page.setViewportSize({ width: 1439, height: 900 }); // clearing the override dropped the window's size
await page.setViewportSize({ width: 1440, height: 900 });

// A silent microphone, at 1440×900: still open, hearing nothing. A calibration or the hum filter's
// learning under way when the silence is reported ends with no line of its own, as with a lost
// microphone: nothing comes seconds later to write over why. Meanwhile the tuner is not listening:
// Calibrate… says it needs it, and a new Concert A empties the line a peg left, the pitch it names now off.
await plan(page, { silent: true });
await openInPage(page);
await page.click("#tuner-noise");
await until(page, (s) => /^Learning the room/.test(s.status));
await until(page, (s) => s.retry, 6000);
await sleep(2500); // past the end of the learning's four seconds
s = await state(page);
check(
  "A silent microphone ends the hum filter's learning: the message stays, to a screen reader too, and the filter stays off",
  SILENT.test(s.status) && SILENT.test(s.said) && s.retry && s.noise === "false",
  s,
);
await closeTuner(page);
await plan(page, { silent: true });
await openInPage(page);
await page.click("#tuner-settings-btn");
const silentCalibration = (await state(page)).calibration;
await page.click("#tuner-calibrate");
await until(page, (s) => /^Calibrating…/.test(s.status));
await until(page, (s) => s.retry, 6000);
await sleep(2500); // past the end of the calibration's four seconds
s = await state(page);
const silentCalButton = await page.evaluate(() => {
  const button = document.getElementById("tuner-calibrate");
  return { text: button.textContent.trim(), disabled: button.disabled };
});
check(
  "A silent microphone ends a calibration: the message stays, the calibration is as it was, and Calibrate… is ready again",
  SILENT.test(s.status) &&
    SILENT.test(s.said) &&
    s.retry &&
    s.calibration === silentCalibration &&
    silentCalButton.text === "Calibrate…" &&
    !silentCalButton.disabled,
  { s, calButton: silentCalButton },
);
await page.click('.tuner-peg[data-midi="62"]');
await page.click('.tuner-peg[data-midi="62"]');
const silentPeg = (await until(page, (s) => /^D4 reference · \d+\.\d Hz$/.test(s.cents))).cents;
await page.focus("#tuner-concert");
await page.keyboard.press("ArrowRight");
s = await until(page, (s) => s.concert === "A4 440.1 Hz" && s.cents === "", 3000);
check(
  "With the microphone silent, a new Concert A empties the line a peg left, at once, and the message stays",
  /^D4 reference/.test(silentPeg) && s.concert === "A4 440.1 Hz" && s.cents === "" && SILENT.test(s.status) && s.retry,
  { peg: silentPeg, concert: s.concert, cents: s.cents, status: s.status, retry: s.retry },
);
await page.keyboard.press("ArrowLeft");
await page.click("#tuner-calibrate");
s = await state(page);
check(
  "With the microphone silent, Calibrate… says it needs the tuner listening, to a screen reader too",
  s.status === NEEDS_LISTENING && s.said === NEEDS_LISTENING && s.retry,
  s,
);
await closeTuner(page);

// ── 7. The strobe that starts late, never, or cannot run, and a processor that fails ──
// Each opening's strobe module is chosen in the page (its addModule wrapped, as in section 5): the real
// one, late or never loading; a file that is not there (a real failed load); or strobe-test-die.js, the
// strobe's own processor made to throw in process() once its port gets {type: "die"}. That module and
// the one it imports are test-only: they are written beside strobe-worklet.js into a copy of the app
// under test (its dist/ and desktop/, in outDir until the run ends; the CSP takes a worklet module, as
// any script, only from the app's own origin or YouTube's two script hosts), and the app under test is
// left as it is. Chromium hands a processor's failure to its node's onprocessorerror as an event of
// type "error" (a "processorerror" listener hears nothing), as on a device: the app hears of a real
// failure, not of an event the test makes up. The microphone is a tone made in the page, as in section
// 5: D4 in tune at Concert A 440 Hz, the preset Chromatic, the Strobe display, the calibration 100.000%.
strobeTestApp = mkdtempSync(join(out, "strobe-test-app-"));
for (const part of ["dist", "desktop"]) cpSync(join(project, part), join(strobeTestApp, part), { recursive: true });
const testWorklets = join(strobeTestApp, "dist", "worklets", "strobe");
writeFileSync(
  join(testWorklets, "strobe-test-fail.js"),
  `// Test-only, written by tests/e2e/strobe.e2e.mjs into a copy of the app: the strobe's processor as it
// registers, made to throw in process() once its port gets {type: "die"}.
const register = globalThis.registerProcessor;
globalThis.registerProcessor = (name, Processor) => {
  if (name !== "openstand-strobe") return register(name, Processor);
  class Failing extends Processor {
    constructor(options) {
      super(options);
      const handler = this.port.onmessage;
      this.port.onmessage = (event) => {
        if (event.data?.type === "die") this.dying = true;
        else handler?.call(this.port, event);
      };
    }
    process(...args) {
      if (this.dying) throw new Error("The strobe's processor fails, as tests/e2e/strobe.e2e.mjs asked.");
      return super.process(...args);
    }
  }
  return register(name, Failing);
};
`,
);
writeFileSync(
  join(testWorklets, "strobe-test-die.js"),
  `// Test-only (tests/e2e/strobe.e2e.mjs): the strobe's worklet, its processor failing on {type: "die"}.
import "./strobe-test-fail.js";
import "./strobe-worklet.js";
`,
);
const D4_IN_TUNE = noteHz(62);
page = await launch(d4Tone, hiddenAppDir(join(out, "app-strobe-test"), strobeTestApp));
await page.evaluate((hz) => {
  const context = new AudioContext({ sampleRate: 48000 });
  const level = context.createGain();
  const partials = [1, 0.5, 0.33, 0.25].map((gain) => {
    const osc = context.createOscillator();
    const share = context.createGain();
    share.gain.value = (gain / 2.08) * 0.5;
    osc.connect(share).connect(level);
    osc.start();
    return osc;
  });
  window.__synth = (hz, gain = 1) => {
    level.gain.value = gain;
    partials.forEach((osc, i) => osc.frequency.setValueAtTime(hz * (i + 1), context.currentTime));
  };
  navigator.mediaDevices.getUserMedia = async () => {
    await context.resume();
    const out = context.createMediaStreamDestination();
    level.connect(out);
    window.__streams.push(out.stream);
    return out.stream;
  };
  window.__synth(hz);
  // The strobe's module for each opening: the next of window.__strobePlan, or window.__strobeDefault.
  // { delay } loads it that many ms late, { never } never loads it, { file } loads that file instead.
  window.__strobePlan = [];
  window.__strobeDefault = {};
  window.__strobeModules = [];
  const add = AudioWorklet.prototype.addModule;
  AudioWorklet.prototype.addModule = function (url, ...rest) {
    if (!/\/strobe-worklet\.js$/.test(String(url))) return add.call(this, url, ...rest);
    const plan = window.__strobePlan.shift() ?? window.__strobeDefault;
    const entry = { plan, settled: null };
    window.__strobeModules.push(entry);
    if (plan.never) return new Promise(() => {});
    const file = plan.file ? String(url).replace(/strobe-worklet\.js$/, plan.file) : url;
    const load = () => add.call(this, file, ...rest).finally(() => (entry.settled = performance.now()));
    return plan.delay ? new Promise((done) => setTimeout(done, plan.delay)).then(load) : load();
  };
  // The strobe's nodes, and when each one's processor failed (the "error" event Chromium fires on it).
  const Made = window.AudioWorkletNode;
  window.__strobeNodes = [];
  window.AudioWorkletNode = class extends Made {
    constructor(audio, name, options) {
      super(audio, name, options);
      if (name !== "openstand-strobe") return;
      const entry = { node: this, failed: null };
      this.addEventListener("error", () => (entry.failed ??= performance.now()));
      window.__strobeNodes.push(entry);
    }
  };
  // Every status line, with when (each opening's #tuner-status as it comes).
  window.__lines = [];
  let watched = null;
  new MutationObserver(() => {
    const status = document.getElementById("tuner-status");
    if (!status || status === watched) return;
    watched = status;
    const note = () => window.__lines.push({ at: performance.now(), text: status.textContent.trim() });
    new MutationObserver(note).observe(status, { childList: true, characterData: true, subtree: true });
  }).observe(document.body, { childList: true, subtree: true });
}, D4_IN_TUNE);
const OFF_LINE = "The strobe cannot run here. The needle still works.";
const NO_STROBE = "Calibration measures with the strobe, which cannot run here.";
const CALIBRATING = /^Calibrating… Play an accurate reference note/;
const CALIBRATED = /^Calibrated: \d+\.\d{3}%\.$/;
const NOT_STARTED = /^The strobe has not started\. The calibration stays at 100\.000%\.$/;
const STOPPED = /^The strobe stopped, and calibration measures with it\. The calibration stays at 100\.000%\.$/;
const planStrobe = (page, plan) => page.evaluate((plan) => window.__strobePlan.push(plan), plan);
const lastStrobeModule = (page) => page.evaluate(() => window.__strobeModules.at(-1));
const linesSince = (page, from) =>
  page.evaluate((from) => window.__lines.filter((l) => l.at >= from).map((l) => ({ ms: Math.round(l.at - from), text: l.text })), from);
// The line over the strobe (shown, laid out over the whole of the lanes' canvas, and its words) and
// Calibrate…'s button.
const strobeOffLine = (page) =>
  page.evaluate(() => {
    const off = document.getElementById("tuner-strobe-off");
    const lanes = document.getElementById("tuner-strobe").getBoundingClientRect();
    const box = off.getBoundingClientRect();
    const button = document.getElementById("tuner-calibrate");
    return {
      shown: !off.hidden && off.getClientRects().length > 0,
      overLanes: lanes.width > 0 && ["left", "top", "width", "height"].every((side) => Math.abs(box[side] - lanes[side]) <= 1),
      text: off.textContent.trim(),
      calibrate: { text: button.textContent.trim(), disabled: button.disabled },
    };
  });
// Opens the tuner and presses Calibrate… in the same task as the status turns to "Listening…", the
// settings opened first as a player would have them. Returns when, and whether this opening's strobe
// module was still loading then.
const calibrateAsItListens = (page) =>
  page.evaluate(() => {
    const before = window.__strobeModules.length;
    document.getElementById("tuner-btn").click();
    const status = document.getElementById("tuner-status");
    return new Promise((done) => {
      const press = () => {
        watch.disconnect();
        clearTimeout(late);
        if (document.querySelector(".tuner-settings").hidden) document.getElementById("tuner-settings-btn").click();
        const at = performance.now();
        const listening = /^Listening…/.test(status.textContent);
        document.getElementById("tuner-calibrate").click();
        done({ at, listening, loading: listening && window.__strobeModules.length === before + 1 && window.__strobeModules.at(-1).settled === null });
      };
      const watch = new MutationObserver(() => /^Listening…/.test(status.textContent) && press());
      watch.observe(status, { childList: true, characterData: true, subtree: true });
      const late = setTimeout(press, 10000);
    });
  });
// The strobe's processor made to throw (strobe-test-die.js): resolves once its node has had the error.
const failStrobe = (page) =>
  page.evaluate(async () => {
    const entry = window.__strobeNodes.at(-1);
    const sent = performance.now();
    entry.node.port.postMessage({ type: "die" });
    while (entry.failed === null && performance.now() - sent < 3000) await new Promise((done) => setTimeout(done, 5));
    return { failed: entry.failed !== null, at: entry.failed, afterMs: entry.failed === null ? null : Math.round(entry.failed - sent) };
  });

// The first opening, with the strobe's own module: Chromatic and the Strobe display.
s = await openInPage(page);
await setting(page, "#tuner-preset", "chromatic");
await page.click('.tuner-modes button[data-mode="strobe"]');
s = await until(page, (s) => s.mode === "strobe" && s.note === "D4" && near(s, 0, 0.15));
await closeTuner(page);

// Calibrate… pressed the moment the tuner listens, before the strobe has started: it waits for it, and
// its four seconds start with the strobe, whose module comes 1.5 s late.
await planStrobe(page, { delay: 1500 });
let press = await calibrateAsItListens(page);
s = await until(page, (s) => !CALIBRATING.test(s.status), 12000);
let lines = await linesSince(page, press.at);
const strobeFrom = (await lastStrobeModule(page)).settled - press.at;
const calibratedLine = lines.find((l) => CALIBRATED.test(l.text));
check(
  "Calibrate… pressed the moment the tuner listens, the strobe's module 1.5 s late: Calibrating… at once, and its four seconds start with the strobe (Calibrated 4 s after the strobe started, not after the press)",
  press.loading &&
    CALIBRATING.test(lines[0]?.text || "") &&
    lines[0].ms <= 50 &&
    Boolean(calibratedLine) &&
    calibratedLine.ms - strobeFrom >= 3990 &&
    calibratedLine.ms - strobeFrom <= 4800,
  { press, strobeStartedMs: Math.round(strobeFrom), lines },
);
await page.evaluate(() => document.getElementById("tuner-calibration-reset").click());
await closeTuner(page);

// …the module never loading: the calibration ends after 3 s (CALIBRATE_STROBE_WAIT_MS).
await planStrobe(page, { never: true });
press = await calibrateAsItListens(page);
s = await until(page, (s) => !CALIBRATING.test(s.status), 8000);
lines = await linesSince(page, press.at);
let off = await strobeOffLine(page);
const notStarted = lines.find((l) => NOT_STARTED.test(l.text));
check(
  "…the strobe's module never loading: after 3 s the calibration ends, 'The strobe has not started…', the calibration as it was and Calibrate… ready again",
  press.loading &&
    CALIBRATING.test(lines[0]?.text || "") &&
    Boolean(notStarted) &&
    notStarted.ms >= 2990 &&
    notStarted.ms <= 3600 &&
    s.calibration === "100.000%" &&
    off.calibrate.text === "Calibrate…" &&
    !off.calibrate.disabled,
  { press, lines, calibration: s.calibration, calibrate: off.calibrate },
);
await closeTuner(page);

// …the module not there, its load failing 1 s after the request: the calibration ends as it fails, and
// the strobe is unavailable.
await planStrobe(page, { delay: 1000, file: "strobe-not-there.js" });
press = await calibrateAsItListens(page);
s = await until(page, (s) => !CALIBRATING.test(s.status), 8000);
lines = await linesSince(page, press.at);
const loadFailed = (await lastStrobeModule(page)).settled - press.at;
check(
  "…the strobe's module failing to load (1 s after the request): the calibration ends as it fails, 'Calibration measures with the strobe, which cannot run here.'",
  press.loading && CALIBRATING.test(lines[0]?.text || "") && lines.at(-1)?.text === NO_STROBE && Math.abs(lines.at(-1).ms - loadFailed) <= 300,
  { press, loadFailedMs: Math.round(loadFailed), lines },
);
// Whatever the calibration did, the module's load has failed by now (read once it has).
await page.waitForFunction(() => window.__strobeModules.at(-1).settled !== null, null, { timeout: 5000 });
await sleep(150);
s = await until(page, (s) => s.note === "D4" && near(s, 0, 1.5));
off = await strobeOffLine(page);
frames = await strobeFrames(page, 600);
check(
  "The strobe unavailable (its module did not load): the line over its lanes says so in its words, the strobe asks for no frames, and the readout reads D4 from the detector",
  s.mode === "strobe" && off.shown && off.overLanes && off.text === OFF_LINE && frames === 0 && s.note === "D4" && near(s, 0, 1.5),
  { off, frames, note: s.note, readout: s.readout },
);
await closeTuner(page);

// The strobe's processor fails while it runs, in the Strobe display.
await page.evaluate(() => (window.__strobeDefault = { file: "strobe-test-die.js" }));
s = await openInPage(page);
s = await until(page, (s) => s.mode === "strobe" && s.note === "D4" && near(s, 0, 0.15) && s.strobeOff === false);
frames = await strobeFrames(page, 500);
check(
  "With the test-only module the strobe runs as its own does until its processor fails: D4 in tune to a tenth, its frames running, no line over the lanes",
  s.mode === "strobe" && s.note === "D4" && near(s, 0, 0.15) && frames > 5 && s.strobeOff === false,
  { readout: s.readout, frames },
);
let failure = await failStrobe(page);
off = await strobeOffLine(page);
check(
  "Its processor fails (a real failure: Chromium fires an error event on its node): at once the line over the lanes says the strobe cannot run here",
  failure.failed && off.shown && off.overLanes && off.text === OFF_LINE,
  { failure, off },
);
await page.screenshot({ path: join(out, "07-strobe-stopped.png") });
frames = await strobeFrames(page, 600);
await page.evaluate((hz) => window.__synth(hz), D4_IN_TUNE * 2 ** (-12 / 1200));
s = await until(page, (s) => near(s, -12, 1.5), 8000);
check(
  "…the strobe asks for no frames, and the readout and the needle follow the note down 12 cents from the detector, not the stopped strobe's last report",
  frames === 0 && s.note === "D4" && near(s, -12, 1.5) && Math.abs(s.needle - 38) <= 2,
  { frames, readout: s.readout, needle: s.needle },
);
await page.evaluate((hz) => window.__synth(hz, 0), D4_IN_TUNE);
s = await until(page, (s) => s.dim.includes("tuner-note"), 3000);
check("…and as the note ends it goes dim, though no strobe runs", s.note === "D4" && ["tuner-note", "tuner-readout-value", "tuner-cents"].every((id) => s.dim.includes(id)), { note: s.note, readout: s.readout, dim: s.dim });
await page.evaluate((hz) => window.__synth(hz), D4_IN_TUNE);
s = await until(page, (s) => near(s, 0, 1.5), 8000);
await page.evaluate(() => {
  if (document.querySelector(".tuner-settings").hidden) document.getElementById("tuner-settings-btn").click();
  document.getElementById("tuner-calibrate").click();
});
s = await state(page);
check(
  "…and Calibrate… is refused at once, on the status line and to a screen reader: the strobe cannot run here",
  s.status === NO_STROBE && s.said === NO_STROBE && s.calibration === "100.000%",
  { status: s.status, said: s.said, calibration: s.calibration },
);

// Back from the background a new strobe starts; its processor fails 1.5 s into a calibration.
const nodesBefore = await page.evaluate(() => window.__strobeNodes.length);
await background(page, true);
await sleep(300);
await background(page, false);
s = await until(page, (s) => s.strobeOff === false && s.note === "D4" && near(s, 0, 0.15), 10000);
const nodesAfter = await page.evaluate(() => window.__strobeNodes.length);
frames = await strobeFrames(page, 500);
check(
  "Back from the background the strobe starts again: the line over the lanes goes, and its frames run",
  nodesAfter > nodesBefore && s.strobeOff === false && frames > 5 && near(s, 0, 0.15),
  { nodes: [nodesBefore, nodesAfter], frames, readout: s.readout },
);
const calibratingFrom = await page.evaluate(() => (document.getElementById("tuner-calibrate").click(), performance.now()));
await sleep(1500);
failure = await failStrobe(page);
s = await until(page, (s) => !CALIBRATING.test(s.status), 6000);
lines = await linesSince(page, calibratingFrom);
off = await strobeOffLine(page);
const stopped = lines.find((l) => STOPPED.test(l.text));
const failedFrom = failure.at - calibratingFrom;
check(
  "Its processor fails 1.5 s into a calibration: the calibration ends at once, 'The strobe stopped, and calibration measures with it…', the calibration as it was",
  failure.failed &&
    CALIBRATING.test(lines[0]?.text || "") &&
    Boolean(stopped) &&
    stopped.ms >= failedFrom - 5 &&
    stopped.ms <= failedFrom + 300 &&
    s.calibration === "100.000%" &&
    off.shown &&
    off.calibrate.text === "Calibrate…" &&
    !off.calibrate.disabled,
  { failedAfterMs: Math.round(failedFrom), lines, calibration: s.calibration, off },
);
await closeTuner(page);

check("No console errors", report.errors.length === 0, report.errors.slice(0, 5));
await finish();
