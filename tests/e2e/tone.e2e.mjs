// End-to-end check of the Tone popover beside Key in the built app: the Tone button on each
// source; the popover's rows, words and keyboard; the EQ and focus in the Recording engine, measured with an
// analyser on the engine's tone chain while a white-noise recording plays; the fine tune and "Score vs
// recording"; the tone kept per score and source across a reload; YouTube's player going from dormant to
// shifting and back to pass-through for the EQ and focus; the "Change the video's key" switch; and the
// deck's limits with the Tone button on every source and size. With the timeline and Sync score:
// the file's loop is kept under the same key as its tone. With sessions: the
// demo is chosen from the library before a WAV is opened (a file opened on the unchosen demo starts a
// session), the keys carry the file's fingerprint, and after a reload Recording brings the score's
// file back from this device with its tone and its loop. Electron driven by Playwright
// (playwright-core), as tests/e2e/sources.e2e.mjs.
// Usage, from the project folder, after `npm run build`:
//   node tests/e2e/tone.e2e.mjs desktop [outDir]   1440×900 window, mouse; also 1366×768 and 961×700
//   node tests/e2e/tone.e2e.mjs mobile [outDir]    390×844 viewport, touch emulated; also 667×375, 820×1180,
//                                                     360×780 and 768×1024
// Everything goes to outDir (default: <temp>/openstand-tone-<mode>): screenshots, report.json, the test
// recording (30 s of white noise, written at run time) and a fresh Electron profile. The window never shows
// and its sound is muted: a small launcher app (written to outDir) makes it transparent and click-through
// before it is first shown, with no taskbar button and no focus; a hard timeout stops the Electron this run
// started. APP_DIR may point at another app folder holding dist/ and desktop/. The YouTube steps load a
// real embed and so need the network. Exits 1 when any check fails.
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { colorScheme } from "./hidden-launch.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const project = resolve(process.env.APP_DIR || root);
const require = createRequire(join(root, "package.json"));
const { _electron } = require("playwright-core");
const electronPath = require("electron");

const mode = process.argv[2] || "desktop";
const phone = mode === "mobile";
const out = resolve(process.argv[3] || join(tmpdir(), "openstand-tone-" + mode));
mkdirSync(out, { recursive: true });
const report = { mode, checks: [], errors: [], notes: [] };
const check = (name, pass, detail = "") => {
  report.checks.push({ name, pass: Boolean(pass), detail });
  console.log((pass ? "PASS " : "FAIL ") + name + (detail ? "  — " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : ""));
};
const note = (entry) => report.notes.push(entry);
const save = () => writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));

// ── The test recording: 30 s of white noise (a fixed xorshift sequence), mono, 16-bit, 44.1 kHz.
const WAV_SECONDS = 30;
function writeNoiseWav(path, seconds = WAV_SECONDS, rate = 44100) {
  const frames = Math.round(seconds * rate);
  const data = Buffer.alloc(frames * 2);
  let s = 0x9e3779b9;
  for (let i = 0; i < frames; i++) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    data.writeInt16LE(Math.round(((s / 4294967296) * 2 - 1) * 0.3 * 32767), i * 2);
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
const noiseWav = join(out, "tone-noise.wav");
writeNoiseWav(noiseWav);
// The file's key: its size, length and fingerprint (sessions.js recordingFileKey, "rec:<bytes>:<ms>:<fp>",
// the same key as its session).
const { fileFingerprint } = await import(pathToFileURL(join(root, "src", "practice", "fingerprint.js")).href);
const recordingKey = `rec:${statSync(noiseWav).size}:${WAV_SECONDS * 1000}:${await fileFingerprint(new Blob([readFileSync(noiseWav)]))}`;
const VIDEO_ID = "M7lc1UVf-VE"; // the IFrame API's own sample video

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
  return { created: globalThis.__openstandE2eWindows, opacity: win.getOpacity(), focusable: win.isFocusable(), muted: win.webContents.isAudioMuted() };
});
note({ window: hidden });
check(
  "The test window was hidden before it was first shown: transparent, never focused, muted",
  hidden.created.length >= 1 && hidden.created.every((w) => !w.visibleBeforeHiding) && hidden.opacity === 0 && !hidden.focusable && hidden.muted,
  hidden,
);
const HOME = phone ? [390, 844] : [1440, 900];
async function setSize(w, h) {
  await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(size[0], size[1]), phone && w === 390 ? [520, 900] : [w, h]);
  await page.setViewportSize({ width: w, height: h });
  await page.waitForTimeout(700);
}
if (phone) {
  await setSize(...HOME);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
} else {
  await setSize(...HOME);
}

// Once per page load: the toasts, the YouTube player's statuses (as the page receives them), and every
// connection made from a biquad filter (to find the Recording engine's tone chain and tap it).
async function instrument() {
  await page.waitForSelector(".engraving-measure", { timeout: 40000 });
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    window.__toasts = [];
    const toast = document.querySelector("#toast");
    new MutationObserver(() => {
      const s = toast.textContent.trim();
      if (s && window.__toasts.at(-1) !== s) window.__toasts.push(s);
    }).observe(toast, { childList: true, characterData: true, subtree: true });
    window.__yt = [];
    addEventListener("message", (event) => {
      const d = event.data;
      if (d && d.openstandPitch === 1 && d.type === "status") window.__yt.push({ at: Date.now(), ...d });
    });
    window.__edges = [];
    const connect = AudioNode.prototype.connect;
    window.__connect = connect;
    AudioNode.prototype.connect = function (target, ...rest) {
      if (this instanceof BiquadFilterNode) {
        window.__edges.push([this, target]);
        if (window.__edges.length > 4000) window.__edges.splice(0, 1000);
      }
      return connect.call(this, target, ...rest);
    };
    // The newest tone chain: [bass, mid, treble, highpass, presence, lowpass, focus low shelf, level].
    window.__chain = () => {
      const edges = window.__edges;
      let level = null;
      for (let i = edges.length - 1; i >= 0 && !level; i--) {
        const [a, b] = edges[i];
        if (a.type === "lowshelf" && Math.round(a.frequency.value) === 200 && b instanceof GainNode) level = b;
      }
      if (!level) return null;
      const before = (node) => {
        for (let i = edges.length - 1; i >= 0; i--) if (edges[i][1] === node) return edges[i][0];
        return null;
      };
      const nodes = [level];
      for (let k = 0; k < 7 && nodes[0]; k++) nodes.unshift(before(nodes[0]));
      return nodes.every(Boolean) ? nodes : null;
    };
    window.__tap = () => {
      const nodes = window.__chain();
      if (!nodes) return null;
      const level = nodes.at(-1);
      const analyser = level.context.createAnalyser();
      analyser.fftSize = 16384;
      analyser.smoothingTimeConstant = 0;
      window.__connect.call(level, analyser);
      window.__an = analyser;
      window.__nodes = nodes;
      return nodes.map((n) => (n instanceof BiquadFilterNode ? `${n.type} ${Math.round(n.frequency.value)}` : n.constructor.name));
    };
    const r2 = (v) => Math.round(v * 100) / 100;
    window.__params = () => {
      const [bass, mid, treble, highpass, presence, lowpass, focusBass, level] = window.__nodes;
      return {
        bass: r2(bass.gain.value),
        mid: r2(mid.gain.value),
        treble: r2(treble.gain.value),
        highpass: r2(highpass.frequency.value),
        presence: r2(presence.gain.value),
        lowpass: r2(lowpass.frequency.value),
        focusBass: r2(focusBass.gain.value),
        level: r2(level.gain.value),
        nyquist: level.context.sampleRate / 2,
      };
    };
    // The average spectrum over `ms`, as band levels in dB: low 25–60 Hz, middle 800–1600 Hz, high 12–16 kHz.
    window.__bands = async (ms) => {
      const analyser = window.__an;
      const n = analyser.frequencyBinCount;
      const bins = new Float32Array(n);
      const sum = new Float64Array(n);
      let frames = 0;
      const end = performance.now() + ms;
      while (performance.now() < end) {
        analyser.getFloatFrequencyData(bins);
        for (let i = 0; i < n; i++) sum[i] += 10 ** (bins[i] / 10);
        frames++;
        await new Promise((done) => setTimeout(done, 45));
      }
      const hz = analyser.context.sampleRate / analyser.fftSize;
      const band = (lo, hi) => {
        let power = 0;
        let count = 0;
        for (let i = Math.ceil(lo / hz); i <= Math.floor(hi / hz); i++) {
          power += sum[i] / frames;
          count++;
        }
        return Math.round(10 * Math.log10(power / count) * 10) / 10;
      };
      return { low: band(25, 60), mid: band(800, 1600), high: band(12000, 16000), frames, state: analyser.context.state };
    };
  });
}
await instrument();

const txt = (sel) => page.evaluate((s) => document.querySelector(s)?.textContent?.trim() ?? null, sel);
const shot = (name) => page.screenshot({ path: join(out, name + ".png") });
const toasts = () => page.evaluate(() => window.__toasts.slice());
const clearToasts = () => page.evaluate(() => (window.__toasts.length = 0));
const pageNow = () => page.evaluate(() => Date.now());
const storage = (prefix) =>
  page.evaluate((p) => Object.fromEntries(Object.keys(localStorage).filter((k) => k.startsWith(p)).map((k) => [k, localStorage.getItem(k)])), prefix);
async function closePopovers() {
  await page.evaluate(() => {
    try {
      document.querySelectorAll(":popover-open").forEach((p) => p.hidePopover());
    } catch {}
  });
}
const dock = () =>
  page.evaluate(() => {
    const d = document.querySelector("#recording-dock");
    return {
      shown: !d.hidden && d.getClientRects().length > 0,
      state: d.dataset.state,
      engine: d.dataset.engine,
      semitones: d.dataset.semitones,
      cents: d.dataset.cents,
      eq: d.dataset.eq,
      focus: d.dataset.focus,
      title: document.querySelector("#rec-title")?.textContent,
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
      follows: t.dataset.follows || null,
      description: described ? document.getElementById(described)?.textContent.trim() : null,
    };
  });
const untilPlay = (label, timeout = 8000) =>
  page.waitForFunction((l) => document.querySelector("#play").getAttribute("aria-label") === l, label, { timeout }).then(
    () => true,
    () => false,
  );
async function seekTo(seconds) {
  await page.$eval(
    "#seek",
    (el, s) => {
      el.value = String(s);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    },
    seconds,
  );
  await page.waitForTimeout(200);
}
const waitDockReady = () =>
  page
    .waitForFunction(() => /^(ready|error)$/.test(document.querySelector("#recording-dock").dataset.state), null, { timeout: 30000 })
    .then(() => true, () => false);
// The demo the app starts with was never chosen, and a file opened on it starts a session without
// sheet music (tests/e2e/sessions.e2e.mjs). Chosen from the library, it is a score like any
// other, and a file opened with it is its Recording.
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

// ── The Tone popover ────────────────────────────────────────────────────────────────────────────────
const tone = () =>
  page.evaluate(() => {
    const pop = document.querySelector("#tone-pop");
    const btn = document.querySelector("#tone-btn");
    let open = false;
    try {
      open = pop.matches(":popover-open");
    } catch {}
    const slider = (name) => {
      const input = document.querySelector(`#tone-${name}`);
      return {
        value: Number(input.value),
        disabled: input.disabled,
        text: document.querySelector(`#tone-${name}-value`).textContent,
        valueText: input.getAttribute("aria-valuetext"),
        sub: document.querySelector(`#tone-${name}-sub`)?.textContent ?? null,
        label: input.labels?.[0]?.textContent ?? null,
        rowHidden: input.closest(".tone-row").hidden,
      };
    };
    const sw = document.querySelector("#tone-switch");
    const noteEl = document.querySelector("#tone-note");
    const reset = document.querySelector("#tone-reset");
    const active = document.activeElement;
    return {
      button: {
        shown: !btn.hidden && btn.getClientRects().length > 0,
        label: btn.getAttribute("aria-label"),
        title: btn.title,
        expanded: btn.getAttribute("aria-expanded"),
        haspopup: btn.getAttribute("aria-haspopup"),
        changed: btn.classList.contains("tone-changed"),
        group: btn.parentElement.getAttribute("aria-label"),
        after: btn.previousElementSibling?.id,
      },
      open,
      placing: pop.classList.contains("placing"),
      role: pop.getAttribute("role"),
      name: pop.getAttribute("aria-label"),
      tabIndex: pop.getAttribute("tabindex"),
      describedBy: pop.getAttribute("aria-describedby"),
      description: document.getElementById(pop.getAttribute("aria-describedby"))?.textContent ?? null,
      switch: { shown: !sw.hidden, pressed: sw.getAttribute("aria-pressed"), text: sw.textContent.trim() },
      note: noteEl.hidden ? "" : noteEl.textContent,
      cents: slider("cents"),
      offset: slider("offset"),
      bass: slider("bass"),
      mid: slider("mid"),
      treble: slider("treble"),
      groups: [...pop.querySelectorAll("[role=group]")].map((g) => document.getElementById(g.getAttribute("aria-labelledby"))?.textContent),
      focus: [...pop.querySelectorAll("[data-focus]")].map((b) => ({ value: b.dataset.focus, label: b.textContent, pressed: b.getAttribute("aria-pressed"), disabled: b.disabled })),
      reset: { disabled: reset.disabled, text: reset.textContent, title: reset.title },
      active: active?.id || (active?.dataset?.focus ? "focus-" + active.dataset.focus : active?.tagName),
    };
  });
const pressedFocus = (t) => t.focus.find((f) => f.pressed === "true")?.value;
async function openTone() {
  if ((await tone()).open) return;
  await page.click("#tone-btn");
  await page.waitForFunction(() => {
    const pop = document.querySelector("#tone-pop");
    return pop.matches(":popover-open") && !pop.classList.contains("placing");
  }, null, { timeout: 5000 });
  await page.waitForTimeout(150);
}
async function closeTone() {
  if ((await tone()).open) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
  }
  await closePopovers();
}
// A slider moved and let go, as a drag ending at `value` does (input while it moves, change when let go).
async function setSlider(name, value) {
  await page.$eval(
    `#tone-${name}`,
    (el, v) => {
      el.value = String(v);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    },
    value,
  );
  await page.waitForTimeout(120);
}
async function clickFocus(name) {
  await openTone();
  await page.click(`#tone-pop [data-focus='${name}']`);
  await page.waitForTimeout(120);
}

// ── YouTube: the player's statuses, as the page receives them ─────────────────────────────────────────
const statuses = (since = 0) => page.evaluate((t) => window.__yt.filter((s) => s.at >= t), since);
const brief = (list) =>
  list.map(
    (s) =>
      s.state +
      (s.reason ? "/" + s.reason : "") +
      (s.eq ? ` eq ${s.eq.bass},${s.eq.mid},${s.eq.treble}` : "") +
      (s.focus ? " " + s.focus : "") +
      (s.latencyMs !== undefined ? ` ${s.latencyMs}ms` : "") +
      (s.semitones || s.cents ? ` ${s.semitones}st ${s.cents}c` : ""),
  );
// The first status since `since` that matches spec ({ state, latencyMs, eq, focus }; eq null: flat, focus
// "off": none), or null after the timeout.
const waitStatus = (spec, since, timeout = 15000) =>
  page
    .waitForFunction(
      ([spec, since]) =>
        window.__yt.find(
          (s) =>
            s.at >= since &&
            (spec.state === undefined || s.state === spec.state) &&
            (spec.latencyMs === undefined || s.latencyMs === spec.latencyMs) &&
            (spec.eq === undefined || JSON.stringify(s.eq ?? null) === JSON.stringify(spec.eq)) &&
            (spec.focus === undefined || (s.focus ?? "off") === spec.focus),
        ) || null,
      [spec, since],
      { timeout, polling: 100 },
    )
    .then((h) => h.jsonValue(), () => null);
async function pickVideo(id) {
  await page.click("#yt-pick");
  await page.waitForSelector("#dialog[open] .yt-search-row input", { timeout: 10000 });
  // The picker searches for the score at once; the click below waits for that search to finish.
  await page.fill("#dialog[open] .yt-search-row input", `https://www.youtube.com/watch?v=${id}`);
  await page.click("#dialog[open] .yt-search-row button[type=submit]", { timeout: 30000 });
  await page.click(`#dialog[open] .yt-result-row:has-text("${id}")`, { timeout: 15000 });
  await page.waitForFunction(() => !document.querySelector("#dialog").open, null, { timeout: 5000 }).catch(() => {});
}
// An engaged player whose AudioContext cannot start yet waits for the video to play (bypassed,
// "suspended"): Play starts it.
async function playIfSuspended(since) {
  const last = (await statuses(since)).at(-1);
  if (last?.state === "bypassed" && last.reason === "suspended" && (await page.getAttribute("#play", "aria-label")) === "Play") {
    note({ youtubeSuspendedThenPlayed: brief([last]) });
    await page.click("#play");
    await untilPlay("Pause", 15000);
  }
}

// ── Layout: rows, overflow, targets, the room left on the Tone button's row, the popover's fit ─────────
// The deck at the current size: its control rows (popover contents left out), overflow, the expected
// controls on screen, the room left on the Tone button's row, and the YouTube player's size.
async function deckAt(expected) {
  return page.evaluate(
    (expected) => {
      const visible = (e) => Boolean(e) && !e.hidden && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
      const controls = () =>
        [...document.querySelectorAll(".deck-controls button, .deck-controls select, .deck-controls input:not([type=range])")].filter(
          (e) => visible(e) && !e.closest(".tone-pop"),
        );
      const rowsNow = () => {
        const list = controls();
        const spans = list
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
        const c = document.querySelector(".deck-controls");
        return {
          rows: rows.length,
          deckH: Math.round(document.querySelector(".practice-deck").getBoundingClientRect().height),
          sideways: c.scrollWidth - c.clientWidth,
          pageX: document.documentElement.scrollWidth - innerWidth,
          pageY: document.documentElement.scrollHeight - innerHeight,
          widths: Math.round(list.reduce((sum, e) => sum + e.getBoundingClientRect().width, 0) * 10) / 10,
        };
      };
      const base = rowsNow();
      // How far the last control of the key group can grow before anything in the deck wraps, shrinks or
      // overflows: the room left on its row, in px.
      const room = (el) => {
        const base = rowsNow();
        const fits = (m) => {
          el.style.marginRight = m + "px";
          const r = rowsNow();
          return r.rows === base.rows && Math.abs(r.deckH - base.deckH) < 1 && r.sideways <= 1 && r.pageX <= 1 && Math.abs(r.widths - base.widths) < 0.6;
        };
        let lo = 0;
        let hi = 800;
        if (!fits(0)) lo = -1;
        else
          while (hi - lo > 1) {
            const mid = (lo + hi) >> 1;
            if (fits(mid)) lo = mid;
            else hi = mid;
          }
        el.style.marginRight = "";
        return lo;
      };
      const toneBtn = document.querySelector("#tone-btn");
      const keyLast = () => [...document.querySelectorAll(".key-group > button")].filter(visible).at(-1);
      const roomWith = visible(toneBtn) ? room(toneBtn) : null;
      // The same without the Tone button (what it costs).
      let roomWithout = null;
      if (visible(toneBtn)) {
        toneBtn.hidden = true;
        roomWithout = room(keyLast());
        toneBtn.hidden = false;
      } else roomWithout = room(keyLast());
      const off = expected.filter((id) => {
        const e = document.getElementById(id);
        if (!visible(e)) return true;
        const b = e.getBoundingClientRect();
        return b.left < -0.5 || b.top < -0.5 || b.right > innerWidth + 0.5 || b.bottom > innerHeight + 0.5;
      });
      // A tap on the middle of each key control reaches that control.
      const covered = [...document.querySelectorAll(".key-group > button, .key-group select")]
        .filter(visible)
        .filter((e) => {
          const b = e.getBoundingClientRect();
          const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
          // A toast passing over the deck is not in the way for long.
          return !(hit && (hit === e || e.contains(hit) || hit.closest("#toast")));
        })
        .map((e) => e.id);
      const tb = visible(toneBtn) ? toneBtn.getBoundingClientRect() : null;
      const player = document.querySelector(".yt-video-box iframe") || document.querySelector("#yt-mount");
      const pb = visible(player) ? player.getBoundingClientRect() : null;
      const paper = document.querySelector("#paper-scroll").getBoundingClientRect();
      return {
        ...base,
        widths: undefined,
        vw: innerWidth,
        vh: innerHeight,
        off,
        covered,
        roomWith,
        roomWithout,
        toneBtn: tb && { w: Math.round(tb.width * 10) / 10, h: Math.round(tb.height * 10) / 10 },
        player: pb && { w: Math.round(pb.width), h: Math.round(pb.height) },
        paper: Math.round(paper.height),
      };
    },
    expected,
  );
}
// The open popover: on screen, nothing sideways, no scrolling, every control at least 24px.
async function popoverFit() {
  return page.evaluate(() => {
    const pop = document.querySelector("#tone-pop");
    const btn = document.querySelector("#tone-btn").getBoundingClientRect();
    const r = pop.getBoundingClientRect();
    const visible = (e) => !e.hidden && e.getClientRects().length > 0;
    const small = [...pop.querySelectorAll("button, input")]
      .filter(visible)
      .map((e) => {
        const b = e.getBoundingClientRect();
        return { id: e.id || "focus-" + e.dataset.focus, w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10 };
      })
      .filter((t) => t.w < 23.5 || t.h < 23.5);
    const round = (v) => Math.round(v);
    return {
      box: { left: round(r.left), top: round(r.top), right: round(r.right), bottom: round(r.bottom), w: round(r.width), h: round(r.height) },
      vw: innerWidth,
      vh: innerHeight,
      inside: r.left >= -0.5 && r.top >= -0.5 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5,
      sideways: pop.scrollWidth - pop.clientWidth,
      scrolls: pop.scrollHeight - pop.clientHeight,
      coversButton: !(r.bottom <= btn.top + 0.5 || r.top >= btn.bottom - 0.5 || r.right <= btn.left + 0.5 || r.left >= btn.right - 0.5),
      columns: getComputedStyle(pop).gridTemplateColumns.split(" ").length,
      small,
      pageX: document.documentElement.scrollWidth - innerWidth,
      pageY: document.documentElement.scrollHeight - innerHeight,
    };
  });
}
// The foundation's layout limits at the current size, with the Tone button among the controls on screen.
async function layoutLimits(label, { recording = false, toneShown = false } = {}) {
  const ids = ["play", "tempo-input", "transpose-key", "source-synth", "source-youtube", "source-recording", ...(toneShown ? ["tone-btn"] : []), ...(recording ? ["rec-pick"] : [])];
  const m = await deckAt(ids);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll(".practice-deck button, .practice-deck select, .practice-deck input:not([type=range]), #recording-dock button")]
      .filter((e) => !e.hidden && e.getClientRects().length > 0 && !e.closest(".tone-pop"))
      .map((e) => {
        const b = e.getBoundingClientRect();
        return { id: e.id || e.className, w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10 };
      })
      .filter((t) => t.w < 23.5 || t.h < 23.5),
  );
  check(`${label}: one screen, no sideways overflow`, m.pageX <= 1 && m.pageY <= 1 && m.sideways <= 1, { pageX: m.pageX, pageY: m.pageY, sideways: m.sideways });
  check(
    phone ? `${label}: the phone deck has at most 3 control rows` : `${label}: the desktop deck has one control row, at most 100px tall`,
    phone ? m.rows <= 3 : m.rows === 1 && m.deckH <= 100,
    { rows: m.rows, deckH: m.deckH },
  );
  check(`${label}: Play, tempo, key${toneShown ? ", Tone" : ""} and the sources are on screen`, m.off.length === 0 && m.covered.length === 0, { off: m.off, covered: m.covered });
  check(`${label}: every control is at least 24px`, small.length === 0, small.length ? small : "none smaller");
  check(`${label}: the score keeps the largest share of the screen`, m.paper >= m.vh * (phone ? 0.42 : 0.6), { paper: m.paper, vh: m.vh });
  note({ [label]: { rows: m.rows, deckH: m.deckH, roomWith: m.roomWith, roomWithout: m.roomWithout, toneBtn: m.toneBtn } });
  return m;
}

// 1. Sounds: no Tone ──────────────────────────────────────────────────────────────────────────────
{
  const t = await tone();
  check("Sounds: no Tone button (Tone is for YouTube and Recording)", !t.button.shown && !t.open, t.button);
  await layoutLimits("Sounds");
}

// 2. Recording without a file: the button, the popover's rows and words, Esc ───────────────────────
{
  await page.click("#source-recording");
  await page.waitForTimeout(500);
  const t = await tone();
  check(
    "Recording: the Tone button shows right after Key's controls, named “Tone”, with its tooltip, collapsed",
    t.button.shown && t.button.label === "Tone" && t.button.title === "Tone: fine tune, EQ and focus" && t.button.haspopup === "dialog" && t.button.expanded === "false" && t.button.group === "Transpose score" && t.button.after === "transpose-reset",
    t.button,
  );
  await openTone();
  const o = await tone();
  check("A click opens the Tone popover, a dialog named “Tone”, and the button says it is expanded", o.open && o.role === "dialog" && o.name === "Tone" && o.button.expanded === "true", { open: o.open, role: o.role, name: o.name, expanded: o.button.expanded });
  check(
    "Without a file every row waits, with the reason “Choose an audio file to play along with.”; no switch (it is YouTube's)",
    o.note === "Choose an audio file to play along with." &&
      [o.cents, o.offset, o.bass, o.mid, o.treble].every((s) => s.disabled) &&
      o.focus.every((f) => f.disabled) &&
      o.reset.disabled &&
      !o.switch.shown,
    { note: o.note, switch: o.switch, reset: o.reset },
  );
  check(
    "Its rows: Fine tune with the Hz readout, Score vs recording with its sentence, the EQ (Bass, Middle, Treble), Focus (Off, Bouzouki, Less bass), Reset",
    o.cents.label === "Fine tune" &&
      o.cents.text === "0¢" &&
      o.cents.sub === "A 440 Hz sounds at 440 Hz" &&
      o.cents.valueText === "0¢. A 440 Hz sounds at 440 Hz" &&
      o.offset.label === "Score vs recording" &&
      o.offset.text === "0" &&
      o.offset.sub === "The recording is in the score’s key" &&
      [o.bass.label, o.mid.label, o.treble.label].join() === "Bass,Middle,Treble" &&
      [o.bass.text, o.mid.text, o.treble.text].join() === "0 dB,0 dB,0 dB" &&
      o.groups.join() === "EQ,Focus" &&
      o.focus.map((f) => f.label).join() === "Off,Bouzouki,Less bass" &&
      pressedFocus(o) === "off" &&
      o.reset.text === "Reset" &&
      o.reset.title === "Fine tune, EQ and focus back to 0 and Off",
    { cents: o.cents, offset: o.offset, bands: [o.bass.label, o.mid.label, o.treble.label], groups: o.groups, focus: o.focus.map((f) => f.label) },
  );
  await shot("01-recording-no-file-tone");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  const c = await tone();
  check("Esc closes it, and the button says it is collapsed", !c.open && c.button.expanded === "false", { open: c.open, expanded: c.button.expanded });
  // The keyboard while every row waits: the panel itself is the Tab stop after the button, described by its
  // note, so the reason is reached and read; Esc brings focus back to the button.
  await page.focus("#tone-btn");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  const kOpen = await tone();
  await page.keyboard.press("Tab");
  await page.waitForTimeout(150);
  const kIn = await tone();
  await shot("01b-recording-no-file-tone-keyboard");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const kClosed = await tone();
  check(
    "From the keyboard with every row waiting: Enter opens it, Tab reaches the panel itself (a Tab stop described by its note, the reason), Esc closes it with focus back on the button",
    kOpen.open &&
      kIn.active === "tone-pop" &&
      kIn.tabIndex === "0" &&
      kIn.describedBy === "tone-note" &&
      kIn.description === "Choose an audio file to play along with." &&
      !kClosed.open &&
      kClosed.active === "tone-btn",
    { opened: kOpen.open, active: kIn.active, tabIndex: kIn.tabIndex, describedBy: kIn.describedBy, description: kIn.description, closed: !kClosed.open, focus: kClosed.active },
  );
  await page.evaluate(() => document.activeElement?.blur());
  await layoutLimits("Recording, no file, with Tone", { recording: true, toneShown: true });
}

// 3. A white-noise recording opened with Open: every row works ─────────────────────────────────────
{
  await chooseDemo();
  await clearToasts();
  await page.setInputFiles("#file", noiseWav);
  const ready = await waitDockReady();
  await page.waitForTimeout(300);
  const d = await dock();
  check("The noise recording plays on the key-changing engine, at a flat EQ and focus Off", ready && d.state === "ready" && d.engine === "worklet" && d.eq === "0,0,0" && d.focus === "off", d);
  await openTone();
  const t = await tone();
  check(
    "With the file ready every row works: no note, Reset waits for a change",
    !t.note && !t.switch.shown && [t.cents, t.offset, t.bass, t.mid, t.treble].every((s) => !s.disabled) && t.focus.every((f) => !f.disabled) && t.reset.disabled,
    { note: t.note, disabled: [t.cents, t.offset, t.bass, t.mid, t.treble].map((s) => s.disabled), reset: t.reset.disabled },
  );
  await closeTone();
}

// 4. The keyboard: Enter opens, Tab goes in, the arrows move the fine tune, Esc closes ───────────────
{
  await page.focus("#tone-btn");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  const opened = await tone();
  await page.keyboard.press("Tab");
  const first = (await tone()).active;
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(300);
  const moved = await tone();
  const d = await dock();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const closed = await tone();
  check(
    "From the keyboard: Enter on the Tone button opens it, Tab goes to Fine tune, Left steps 1¢ (−5¢ in the engine), Esc closes it with focus back on the button",
    opened.open && first === "tone-cents" && moved.cents.text === "−5¢" && d.cents === "-5" && !closed.open && closed.active === "tone-btn",
    { opened: opened.open, first, cents: moved.cents.text, engine: d.cents, closed: !closed.open, focus: closed.active },
  );
  check(
    "With the file ready the panel is no Tab stop of its own (tabindex −1), and it is still described by its note",
    opened.tabIndex === "-1" && first === "tone-cents" && opened.describedBy === "tone-note",
    { tabIndex: opened.tabIndex, first, describedBy: opened.describedBy },
  );
  await page.evaluate(() => document.activeElement?.blur());
  await setSlider("cents", 0);
}

// 5. The EQ and focus reach the engine: measured with an analyser on its tone chain ──────────────────
const analysis = {};
{
  const chain = await page.evaluate(() => window.__tap());
  check(
    "The recording's engine plays through the tone chain: Bass, Middle, Treble, then the focus filters and the level",
    Array.isArray(chain) && chain.join("|") === `lowshelf 150|peaking 1000|highshelf 4000|highpass 0|peaking 2200|lowpass ${chain?.[5]?.split(" ")[1]}|lowshelf 200|GainNode`,
    chain,
  );
  if (chain) {
    await seekTo(1);
    await page.click("#play");
    const playing = await untilPlay("Pause", 8000);
    await page.waitForTimeout(700);
    await openTone();
    const measure = async (label) => {
      await page.waitForTimeout(450);
      const bands = await page.evaluate(() => window.__bands(1400));
      const params = await page.evaluate(() => window.__params());
      const d = await dock();
      analysis[label] = { bands, params, dock: { eq: d.eq, focus: d.focus } };
      return analysis[label];
    };
    const flat = await measure("flat");
    await setSlider("bass", 12);
    const boost = await measure("bass +12");
    await setSlider("bass", 0);
    await clickFocus("bouzouki");
    const bouzouki = await measure("bouzouki");
    await clickFocus("lessbass");
    const lessbass = await measure("less bass");
    // The EQ and the focus stacked: Middle +12 dB under Bouzouki's +4 dB at 2.2 kHz peaks at 13.4 dB.
    await clickFocus("bouzouki");
    await setSlider("mid", 12);
    const stacked = await measure("middle +12, bouzouki");
    await setSlider("mid", 0);
    await clickFocus("off");
    const off = await measure("off again");
    await closeTone(); // on a phone the popover covers Play
    await page.click("#play");
    await untilPlay("Play", 5000);
    note({ analysis });
    const rel = (m) => ({ low: m.bands.low - m.bands.mid, high: m.bands.high - m.bands.mid });
    const base = rel(flat);
    const delta = (m) => ({ low: Math.round((rel(m).low - base.low) * 10) / 10, high: Math.round((rel(m).high - base.high) * 10) / 10 });
    check("The noise plays and the analyser hears it (the context runs)", playing && flat.bands.mid > -110 && flat.bands.state === "running", flat.bands);
    check(
      "Bass +12 dB: the low shelf at 150 Hz is at +12 dB and the level drops by the boost (no clipping); the lows rise ≥ 8 dB against the middle",
      boost.params.bass === 12 && boost.params.level > 0.2 && boost.params.level < 0.3 && boost.dock.eq === "12,0,0" && delta(boost).low >= 8 && Math.abs(delta(boost).high) <= 3,
      { params: boost.params, dock: boost.dock, change: delta(boost) },
    );
    check(
      "Focus Bouzouki: high-pass 110 Hz, +4 dB at 2.2 kHz, low-pass 7.5 kHz; the lows and the highs drop ≥ 8 dB against the middle",
      bouzouki.params.highpass === 110 && bouzouki.params.presence === 4 && bouzouki.params.lowpass === 7500 && bouzouki.params.bass === 0 && bouzouki.dock.focus === "bouzouki" && delta(bouzouki).low <= -8 && delta(bouzouki).high <= -8,
      { params: bouzouki.params, dock: bouzouki.dock, change: delta(bouzouki) },
    );
    check(
      "Focus Less bass: −12 dB below 200 Hz; the lows drop ≥ 8 dB, the highs stay",
      lessbass.params.focusBass === -12 && lessbass.params.highpass === 0 && lessbass.params.lowpass === lessbass.params.nyquist && lessbass.dock.focus === "lessbass" && delta(lessbass).low <= -8 && Math.abs(delta(lessbass).high) <= 3,
      { params: lessbass.params, dock: lessbass.dock, change: delta(lessbass) },
    );
    check(
      "The level counts the whole tone, the EQ and the focus together: about 0.63 for Bouzouki's +4 dB peak, about 0.21 for Middle +12 with Bouzouki on top (a 13.4 dB peak, more than the EQ's 12), and 1 for Less bass, which only cuts",
      bouzouki.params.level >= 0.62 && bouzouki.params.level <= 0.65 && stacked.params.mid === 12 && stacked.params.presence === 4 && stacked.dock.eq === "0,12,0" && stacked.dock.focus === "bouzouki" && stacked.params.level >= 0.2 && stacked.params.level <= 0.225 && lessbass.params.level === 1,
      { bouzouki: bouzouki.params.level, stacked: stacked.params, lessbass: lessbass.params.level },
    );
    const midChange = Math.round((stacked.bands.mid - flat.bands.mid) * 10) / 10;
    check(
      "With Middle +12 and Bouzouki nothing comes out louder than it went in: the middle (800–1600 Hz, where the peak is) stays within 2 dB below its flat level",
      midChange <= 0 && midChange >= -2,
      { flat: flat.bands.mid, stacked: stacked.bands.mid, change: midChange },
    );
    check(
      "Focus Off and a flat EQ: every filter passes the sound as it was (level 1, within 2 dB of the start)",
      off.params.level === 1 && off.params.focusBass === 0 && off.params.highpass === 0 && off.params.lowpass === off.params.nyquist && off.dock.focus === "off" && off.dock.eq === "0,0,0" && Math.abs(delta(off).low) <= 2 && Math.abs(delta(off).high) <= 2,
      { params: off.params, change: delta(off) },
    );
  }
}

// 6. Fine tune and Score vs recording ─────────────────────────────────────────────────────────────
let recordingStorageKey = null;
{
  await openTone();
  await setSlider("cents", -35);
  await page.waitForTimeout(200);
  const t = await tone();
  const d = await dock();
  check(
    "Fine tune −35¢: the value, “A 440 Hz now sounds at 431.2 Hz” (also the slider's spoken value), and the engine",
    t.cents.text === "−35¢" && t.cents.sub === "A 440 Hz now sounds at 431.2 Hz" && t.cents.valueText === "−35¢. A 440 Hz now sounds at 431.2 Hz" && d.cents === "-35" && d.semitones === "0",
    { cents: t.cents, engine: { cents: d.cents, semitones: d.semitones } },
  );
  check("The Tone button says the sound is changed: a dot, and the name “Tone (changed)”; Reset works", t.button.changed && t.button.label === "Tone (changed)" && !t.reset.disabled, t.button);
  const keyBefore = await txt("#key");
  await setSlider("offset", 2);
  await page.waitForFunction(() => /\(\+2\)/.test(document.querySelector("#key")?.textContent || ""), null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(300);
  const keyAfter = await txt("#key");
  const t2 = await tone();
  const d2 = await dock();
  const menu = await page.$eval("#transpose-key", (s) => s.value);
  const names = await page.$eval("#transpose-key", (s) => ({ shown: s.selectedOptions[0]?.textContent, down2: s.querySelector("option[value='-2']")?.textContent }));
  check(
    "The Key menu names the key the score is shown in: “E minor (+2)” at the original key, and 2 down is “D minor”, the written key",
    names.shown === "E minor (+2)" && names.down2 === "D minor",
    names,
  );
  // On the key-changing engine Key moves the audio: past the score's +12 each choice names the key it plays.
  const all = await page.$eval("#transpose-key", (s) => [...s.options].map((o) => o.textContent));
  check(
    "Where Key moves the audio, the 25 choices name 25 different keys: at +2, the top three read (+12), (+13) and (+14), the keys heard",
    all.length === 25 && new Set(all).size === 25 && /\(\+12\)$/.test(all[22] || "") && /\(\+13\)$/.test(all[23] || "") && /\(\+14\)$/.test(all[24] || ""),
    { top: all.slice(-3), bottom: all.slice(0, 2), different: new Set(all).size },
  );
  check(
    "Score vs recording +2: the score is engraved 2 semitones up, what is heard stays (the engine at 0), the Key menu stays at 0",
    /\(\+2\)/.test(keyAfter || "") && !/\(\+2\)/.test(keyBefore || "") && d2.semitones === "0" && menu === "0" && t2.offset.text === "+2" && t2.offset.sub === "The recording is 2 semitones above the score" && t2.offset.valueText === "+2: The recording is 2 semitones above the score",
    { keyBefore, keyAfter, engine: d2.semitones, menu, offset: t2.offset },
  );
  check("The popover stays open while the score is engraved again", t2.open, { open: t2.open });
  await setSlider("bass", 3);
  await setSlider("treble", -4);
  await clickFocus("bouzouki");
  const st = await storage("openstand-tone:");
  recordingStorageKey = Object.keys(st).find((k) => k.endsWith(":" + recordingKey)) || null;
  check(
    `The tone is kept for this score and file: openstand-tone:<score>:${recordingKey}`,
    recordingStorageKey && st[recordingStorageKey] === JSON.stringify({ offset: 2, cents: -35, eq: { bass: 3, mid: 0, treble: -4 }, focus: "bouzouki" }),
    st,
  );
  note({ recordingStorageKey });
  await shot(`02-recording-tone-${HOME.join("x")}`);
  await closeTone();
  // With the timeline: one key for the file. Its loop is kept beside its tone, under the
  // same score and rec:<bytes>:<ms>:<fp> (sync's marks too: tests/e2e/sync.e2e.mjs). Cleared after.
  await page.click("#loop-toggle");
  await page.waitForTimeout(300);
  const loops = Object.keys(await storage("openstand-loop:")).filter((k) => k.includes(":rec:"));
  check(
    `One key for the file: its loop is kept under the same score and ${recordingKey} as its tone`,
    Boolean(recordingStorageKey) && loops.length === 1 && loops[0] === recordingStorageKey.replace(/^openstand-tone:/, "openstand-loop:"),
    { loops, tone: recordingStorageKey },
  );
  if (await page.isVisible("#loop-clear")) await page.click("#loop-clear");
  await page.waitForTimeout(300);
  await page.evaluate(() => document.activeElement?.blur?.());
}

// 7. YouTube: the switch, the player's statuses for the EQ and focus, switched off and on ────────────
let ytStorageKey = null;
{
  await page.click("#source-youtube");
  await page.waitForTimeout(700);
  const t0 = await tone();
  check("YouTube in the desktop app: the Tone button shows", t0.button.shown, t0.button);
  // The score showed +2 for the recording 2 semitones above it: YouTube (at 0) keeps that key, so its
  // video is to play 2 up. Back to the original key for the tone checks.
  const kept = { key: await txt("#key"), menu: await page.$eval("#transpose-key", (s) => s.value), tag: (await keyTagNow()).text };
  check("From Recording at +2 to YouTube at 0, the score keeps the key it shows: the Key menu moves to +2, “Video + score”", /\(\+2\)/.test(kept.key || "") && kept.menu === "2" && kept.tag === "Video + score", kept);
  await page.click("#transpose-reset");
  await page.waitForFunction(() => document.querySelector("#transpose-key").value === "0", null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(600);
  await openTone();
  const w = await tone();
  check(
    "Before a video: the switch “Change the video’s key” is on, the rows wait: “Choose a YouTube recording first.”",
    w.switch.shown && w.switch.pressed === "true" && w.switch.text === "Change the video’s key" && w.note === "Choose a YouTube recording first." && [w.cents, w.offset, w.bass, w.mid, w.treble].every((s) => s.disabled),
    { switch: w.switch, note: w.note },
  );
  await closeTone();
  const t1 = await pageNow();
  let picked = true;
  try {
    await pickVideo(VIDEO_ID);
  } catch (error) {
    picked = false;
    note({ pickError: String(error.message || error).split("\n")[0] });
  }
  const dormant = picked ? await waitStatus({ state: "dormant" }, t1, 40000) : null;
  check("The chosen video loads with the controller in its player, dormant (nothing touched)", Boolean(dormant), dormant ? brief([dormant]) : brief(await statuses(t1)));
  await untilPlay("Pause", 15000);
  await openTone();
  const r = await tone();
  check("With a video every row works and the switch stays on", r.switch.pressed === "true" && !r.note && [r.cents, r.offset, r.bass, r.mid, r.treble].every((s) => !s.disabled), { note: r.note, switch: r.switch });

  let since = await pageNow();
  await setSlider("bass", 6);
  let shifting = await waitStatus({ state: "shifting", latencyMs: 0, eq: { bass: 6, mid: 0, treble: 0 } }, since, 8000);
  if (!shifting) {
    await playIfSuspended(since);
    shifting = await waitStatus({ state: "shifting", latencyMs: 0, eq: { bass: 6, mid: 0, treble: 0 } }, since, 12000);
  }
  check("Bass +6 dB: the player goes from dormant to shifting, with no delay (latency 0 ms), the EQ in its status", Boolean(shifting), brief(await statuses(since)));
  since = await pageNow();
  await setSlider("bass", 0);
  const passing = await waitStatus({ state: "ready", eq: null, focus: "off" }, since, 10000);
  check("Flat again: the player passes the sound through unchanged (ready)", Boolean(passing), brief(await statuses(since)));
  since = await pageNow();
  await clickFocus("bouzouki");
  const focused = await waitStatus({ state: "shifting", latencyMs: 0, eq: null, focus: "bouzouki" }, since, 10000);
  check("Focus Bouzouki engages the player's tone chain too (shifting, no delay)", Boolean(focused), brief(await statuses(since)));
  await shot(`03-youtube-tone-${HOME.join("x")}`);

  // Off: nothing of the video's sound is touched; the player that had been engaged is replaced.
  await page.evaluate(() => {
    const frame = document.querySelector(".yt-video-box iframe");
    if (frame) frame.dataset.e2eOld = "1";
  });
  since = await pageNow();
  await openTone();
  await clearToasts();
  await page.click("#tone-switch");
  await page.waitForTimeout(500);
  const off = await tone();
  const tagOff = await keyTagNow();
  const settingOff = await page.evaluate(() => localStorage.getItem("openstand-yt-key"));
  const toastsOff = await toasts();
  check(
    "The switch says what it did in the app's toast, its live region: “Key change for YouTube is switched off.”",
    toastsOff.includes("Key change for YouTube is switched off.") && (await page.getAttribute("#toast", "role")) === "status",
    toastsOff,
  );
  check(
    "Switched off: openstand-yt-key is “off”, the Key tag says “Score only”, the sound rows wait with the reason, Score vs recording still works",
    settingOff === "off" &&
      off.switch.pressed === "false" &&
      tagOff.text === "Score only" &&
      tagOff.description === "Score only. Key change for YouTube is switched off." &&
      off.note === "Key change for YouTube is switched off." &&
      [off.cents, off.bass, off.mid, off.treble].every((s) => s.disabled) &&
      off.focus.every((f) => f.disabled) &&
      !off.offset.disabled &&
      off.open,
    { setting: settingOff, switch: off.switch, tag: tagOff, note: off.note },
  );
  await shot(`04-youtube-switched-off-${HOME.join("x")}`);
  await page.waitForTimeout(5000);
  const afterOff = await statuses(since);
  const replaced = await page.evaluate(() => {
    const frame = document.querySelector(".yt-video-box iframe");
    return frame ? !frame.dataset.e2eOld : null;
  });
  check(
    "Switched off: the player whose sound had been through Web Audio is replaced by a new one, which gets no controller (no status for 5 s); nothing shifts",
    afterOff.every((s) => (s.state === "ready" || s.state === "dormant") && !s.eq && !s.focus && !s.semitones && !s.cents) && replaced === true,
    { statuses: brief(afterOff), replaced },
  );

  since = await pageNow();
  await openTone();
  await clearToasts();
  await page.click("#tone-switch");
  await page.waitForTimeout(300);
  const on = await tone();
  const settingOn = await page.evaluate(() => localStorage.getItem("openstand-yt-key"));
  const toastsOn = await toasts();
  check("Switched on again, the toast says so: “Key change for YouTube is switched on.”", toastsOn.includes("Key change for YouTube is switched on."), toastsOn);
  let back = await waitStatus({ state: "shifting", focus: "bouzouki" }, since, 30000);
  if (!back) {
    await playIfSuspended(since);
    back = await waitStatus({ state: "shifting", focus: "bouzouki" }, since, 10000);
  }
  check(
    "Switched on again: openstand-yt-key is “on”, a new player gets the controller and the focus applies again",
    settingOn === "on" && on.switch.pressed === "true" && !on.cents.disabled && Boolean(back),
    { setting: settingOn, statuses: brief(await statuses(since)) },
  );
  since = await pageNow();
  await clickFocus("off");
  const passing2 = await waitStatus({ state: "ready", focus: "off", eq: null }, since, 10000);
  check("Focus Off: the player passes the sound through again", Boolean(passing2), brief(await statuses(since)));
  await setSlider("mid", -5);
  await clickFocus("lessbass");
  const st = await storage("openstand-tone:");
  ytStorageKey = Object.keys(st).find((k) => k.endsWith(`:yt:${VIDEO_ID}`)) || null;
  check(
    `The video's tone is kept for this score and video: openstand-tone:<score>:yt:${VIDEO_ID}`,
    ytStorageKey && st[ytStorageKey] === JSON.stringify({ offset: 0, cents: 0, eq: { bass: 0, mid: -5, treble: 0 }, focus: "lessbass" }),
    st,
  );
  note({ ytStorageKey });
  await closeTone();
  if ((await page.getAttribute("#play", "aria-label")) === "Pause") {
    await page.click("#play");
    await untilPlay("Play", 5000);
  }
}

// 8. After a reload: each source brings back its own tone for this score ─────────────────────────────
// The score's Recording is kept on this device with it, so after the reload Recording brings the
// file back from the recording store (it is not opened again), with its tone and, set here first, its loop.
{
  await page.click("#source-recording");
  await waitDockReady();
  await seekTo(10);
  await page.click("#loop-toggle"); // paused: the 5 seconds from the play head
  await page.waitForTimeout(300);
  const loops = await storage("openstand-loop:");
  const loopKey = recordingStorageKey?.replace(/^openstand-tone:/, "openstand-loop:") ?? null;
  const kept = loops[loopKey] ? JSON.parse(loops[loopKey]) : null;
  check(
    "Before the reload, a loop on the file (0:10–0:15) is kept beside its tone, under the same score and file",
    Boolean(loopKey) && kept?.unit === "seconds" && Math.abs(kept.a - 10) < 0.05 && Math.abs(kept.b - 15) < 0.05 && kept.on === true,
    { loopKey, loops },
  );
  if ((await page.getAttribute("#play", "aria-label")) === "Pause") {
    await page.click("#play");
    await untilPlay("Play", 5000);
  }
}
{
  await page.reload();
  await instrument();
  const since = await pageNow();
  await page.click("#source-youtube");
  await page.waitForFunction(() => document.querySelector("#tone-mid").value === "-5", null, { timeout: 20000 }).catch(() => {});
  await openTone();
  const y = await tone();
  const status = await waitStatus({ eq: { bass: 0, mid: -5, treble: 0 }, focus: "lessbass" }, since, 40000);
  check(
    "After a reload, YouTube brings back the score's video with its tone (Middle −5 dB, Less bass), and its player gets it",
    y.mid.value === -5 && y.mid.text === "−5 dB" && pressedFocus(y) === "lessbass" && y.switch.pressed === "true" && Boolean(status),
    { mid: y.mid, focus: pressedFocus(y), statuses: brief(await statuses(since)) },
  );
  await page.click("#tone-reset");
  await page.waitForTimeout(300);
  const ys = await storage("openstand-tone:");
  const y2 = await tone();
  check("Reset on YouTube: flat and Off, and the default tone leaves nothing saved", y2.mid.value === 0 && pressedFocus(y2) === "off" && !(ytStorageKey in ys) && y2.reset.disabled, { saved: ys, mid: y2.mid.value, focus: pressedFocus(y2) });
  await closeTone();

  await page.click("#source-recording");
  const ready = await page
    .waitForFunction(() => {
      const d = document.querySelector("#recording-dock");
      return d.dataset.state === "ready" && d.dataset.kept === "true";
    }, null, { timeout: 30000 })
    .then(() => true, () => false);
  await page.waitForFunction(() => /\(\+2\)/.test(document.querySelector("#key")?.textContent || ""), null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(300);
  const d = await dock();
  const loop = await page.evaluate(() => ({ pressed: document.querySelector("#loop-toggle").getAttribute("aria-pressed"), bar: document.querySelector("#bar-label").textContent.trim() }));
  await openTone();
  const r = await tone();
  const key = await txt("#key");
  check(
    "After a reload Recording brings the score's file back from this device with its tone for this score (−35¢, +2, Bass +3, Treble −4, Bouzouki): in the engine, the popover, and the score engraved 2 up",
    ready && d.title === "tone-noise.wav" && d.cents === "-35" && d.eq === "3,0,-4" && d.focus === "bouzouki" && d.semitones === "0" && r.cents.value === -35 && r.offset.value === 2 && r.bass.value === 3 && r.treble.value === -4 && pressedFocus(r) === "bouzouki" && /\(\+2\)/.test(key || ""),
    { dock: d, popover: { cents: r.cents.value, offset: r.offset.value, bass: r.bass.value, treble: r.treble.value, focus: pressedFocus(r) }, key },
  );
  check("…and with its loop: 0:10.0–0:15.0, on", loop.pressed === "true" && loop.bar === "A–B 0:10.0–0:15.0", loop);
  await page.click("#tone-reset");
  await page.waitForTimeout(400);
  const z = await tone();
  const dz = await dock();
  const st = await storage("openstand-tone:");
  check(
    "Reset: fine tune 0, EQ flat, focus Off; Score vs recording stays +2 (and stays saved); the button loses its dot",
    z.cents.value === 0 && z.bass.value === 0 && z.treble.value === 0 && pressedFocus(z) === "off" && z.offset.value === 2 && dz.cents === "0" && dz.eq === "0,0,0" && dz.focus === "off" && st[recordingStorageKey] === JSON.stringify({ offset: 2, cents: 0, eq: { bass: 0, mid: 0, treble: 0 }, focus: "off" }) && z.reset.disabled && !z.button.changed && z.button.label === "Tone",
    { cents: z.cents.value, offset: z.offset.value, dock: dz, saved: st[recordingStorageKey], button: z.button },
  );
  await setSlider("offset", 0);
  await page.waitForFunction(() => !/\(\+2\)/.test(document.querySelector("#key")?.textContent || ""), null, { timeout: 15000 }).catch(() => {});
  const st2 = await storage("openstand-tone:");
  const key2 = await txt("#key");
  const menu2 = await page.$eval("#transpose-key", (s) => s.selectedOptions[0]?.textContent);
  check(
    "Score vs recording back to 0: the score's own key again (the Key menu too), and nothing is left saved",
    !/\(\+2\)/.test(key2 || "") && menu2 === "D minor" && Object.keys(st2).length === 0,
    { key: key2, menu: menu2, saved: st2 },
  );
  await closeTone();
  // The loop goes again: the deck is measured as before, without one.
  if (await page.isVisible("#loop-clear")) await page.click("#loop-clear");
  await page.waitForTimeout(300);
  await layoutLimits("Recording with a file, with Tone", { recording: true, toneShown: true });
}

// 9. The deck's limits on every source and size, transposed, and the popover's fit ──────────────────
{
  // [width, height, control rows at most]; on phones also a narrow 360px phone and a 768px tablet. On a
  // phone on its side the sources sit beside the timeline, the other controls in the row under it
  // (deck.css): two rows in a deck of 90px at most.
  const SIZES = phone
    ? [[390, 844, 3], [667, 375, 2], [820, 1180, 2], [360, 780, 3], [768, 1024, 2]]
    : [[1440, 900, 1], [1366, 768, 1], [961, 700, 1]];
  const names = { synth: "Sounds", recording: "Recording", youtube: "YouTube" };
  const room = [];
  for (const source of ["synth", "recording", "youtube"]) {
    await closeTone();
    await page.click(`#source-${source}`);
    await page.waitForTimeout(600);
    if (await page.$eval("#transpose-reset", (b) => b.hidden)) {
      await page.click("#transpose-up");
      await page.waitForSelector("#transpose-reset", { state: "visible", timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(1200);
    }
    const timeSource = source !== "synth";
    for (const [w, h, most] of SIZES) {
      await setSize(w, h);
      const expected = ["play", "tempo-input", "transpose-key", "transpose-reset", "source-synth", "source-youtube", "source-recording", ...(timeSource ? ["tone-btn"] : []), ...(source === "recording" ? ["rec-pick"] : [])];
      const m = await deckAt(expected);
      const deckMax = w > h && h <= 500 ? 90 : most === 1 ? (phone ? 90 : 100) : most === 2 ? 130 : 999;
      room.push({ source, size: `${w}×${h}`, rows: m.rows, deckH: m.deckH, roomWith: m.roomWith, roomWithout: m.roomWithout, toneBtn: m.toneBtn, player: m.player });
      check(
        `${names[source]}, transposed, ${w}×${h}: at most ${most} control row${most > 1 ? "s" : ""}${deckMax < 999 ? ` (deck ≤ ${deckMax}px)` : ""}, no scroll, every control on screen and reachable${timeSource ? " (Tone included)" : ""}`,
        m.rows <= most && m.deckH <= deckMax && m.sideways <= 1 && m.pageX <= 1 && m.pageY <= 1 && m.off.length === 0 && m.covered.length === 0 && (!timeSource || (m.toneBtn && m.toneBtn.w >= 24 && m.toneBtn.h >= 24)),
        { rows: m.rows, deckH: m.deckH, sideways: m.sideways, pageX: m.pageX, pageY: m.pageY, off: m.off, covered: m.covered, toneBtn: m.toneBtn, roomWith: m.roomWith },
      );
      if (source === "youtube") check(`YouTube, ${w}×${h}: the player stays at least 200×200`, m.player && m.player.w >= 199.5 && m.player.h >= 199.5, m.player);
      if (timeSource) {
        await openTone();
        const fit = await popoverFit();
        check(
          `${names[source]}, ${w}×${h}: the Tone popover opens on screen, nothing sideways or scrolled, every control at least 24px`,
          fit.inside && fit.sideways <= 1 && fit.scrolls <= 1 && fit.small.length === 0 && fit.pageX <= 1 && fit.pageY <= 1,
          fit,
        );
        note({ [`popover ${source} ${w}×${h}`]: { box: fit.box, columns: fit.columns, coversButton: fit.coversButton, scrolls: fit.scrolls } });
        await shot(`05-${source}-${w}x${h}-tone-open`);
        await closeTone();
      } else await shot(`05-${source}-${w}x${h}`);
    }
    await setSize(...HOME);
  }
  note({ room });
  await page.click("#transpose-reset");
  await page.waitForTimeout(800);
}

// 10. Sounds again: the button goes ──────────────────────────────────────────────────────────────
{
  await page.click("#source-synth");
  await page.waitForTimeout(400);
  const t = await tone();
  check("Back on Sounds the Tone button goes, and its popover is closed", !t.button.shown && !t.open, t.button);
}

check("No page errors", report.errors.length === 0, report.errors.slice(0, 5));
save();
const failed = report.checks.filter((c) => !c.pass);
console.log(`\n${report.checks.length - failed.length}/${report.checks.length} checks passed; ${report.errors.length} page errors`);
await app.close();
clearTimeout(hardStop);
process.exit(failed.length ? 1 : 0);
