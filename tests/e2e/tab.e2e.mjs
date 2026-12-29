// End-to-end check of the bouzouki TAB in the deck in the built
// app in Electron, driven by Playwright (playwright-core).
// Usage, from the project folder, after `npm run build`:
//   node tests/e2e/tab.e2e.mjs desktop [outDir]    1440×900 window, mouse
//   node tests/e2e/tab.e2e.mjs mobile [outDir]     390×844 viewport, touch emulated
// The window is never shown (transparent, no taskbar button, no mouse or keyboard focus) and its audio
// is muted; nothing is played. The Electron profile, screenshots, the test PDF and report.json go to
// outDir (default: <temp>/openstand-tab-<mode>). APP_DIR may point at another app folder holding dist/,
// desktop/ and package.json; playwright-core, electron and the fixtures come from this project. No
// network needed. A hard timeout (TAB_TIMEOUT ms, default 10 minutes) stops the run and the Electron
// it started. Exits 1 when any check fails.
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, existsSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { longScore } from "../helpers/practice-scores.mjs";
import { colorScheme } from "./hidden-launch.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const project = process.env.APP_DIR || root;
const require = createRequire(join(root, "package.json"));
const { _electron } = require("playwright-core");
const electronPath = require("electron");

const mode = process.argv[2] === "mobile" ? "mobile" : "desktop";
const phone = mode === "mobile";
const out = resolve(process.argv[3] || join(tmpdir(), "openstand-tab-" + mode));
mkdirSync(out, { recursive: true });
const [W, H] = phone ? [390, 844] : [1440, 900];
const fixture = (name) => join(root, "tests", "fixtures", "tab", name);
const report = { mode, checks: [], errors: [], timings: {}, layouts: [] };
const check = (name, pass, detail = "") => {
  report.checks.push({ name, pass: Boolean(pass), detail });
  console.log((pass ? "PASS " : "FAIL ") + name + (detail ? "  — " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : ""));
};
const save = () => writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));

let app = null;
const hard = setTimeout(() => {
  report.errors.push("hard timeout: the run was stopped");
  save();
  console.log("FAIL hard timeout: stopping the Electron this run started");
  try {
    app?.process()?.kill();
  } catch {}
  process.exit(2);
}, Number(process.env.TAB_TIMEOUT) || 10 * 60 * 1000);

app = await _electron.launch({
  colorScheme,
  executablePath: electronPath,
  args: [
    project,
    "--user-data-dir=" + mkdtempSync(join(out, "profile-")),
    "--mute-audio",
    // A transparent window still draws every frame: the redraw timings below depend on it.
    "--disable-features=CalculateNativeWinOcclusion",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
  ],
  cwd: project,
});
// Never seen, never heard, never in the way: every window of this run is transparent, has no taskbar
// button, lets the mouse through and cannot take the keyboard focus (Playwright's input does not need it).
await app.evaluate(({ app: electronApp, BrowserWindow }) => {
  const hide = (w) => {
    w.webContents.setAudioMuted(true);
    w.setOpacity(0);
    w.setSkipTaskbar(true);
    w.setIgnoreMouseEvents(true);
    w.setFocusable(false);
    w.blur();
  };
  electronApp.on("browser-window-created", (_event, w) => hide(w));
  BrowserWindow.getAllWindows().forEach(hide);
});
const page = await app.firstWindow();
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => {
  w.webContents.setAudioMuted(true);
  w.setOpacity(0);
}));
page.on("console", (m) => {
  if (m.type() === "error" && !/Permissions policy violation/.test(m.text())) report.errors.push("[console] " + m.text());
});
page.on("pageerror", (e) => report.errors.push("[pageerror] " + e.message));

let cdp = null;
async function size(w, h) {
  if (phone) {
    // The desktop window has a 450×500 minimum: the phone's viewport is emulated inside it.
    await app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setContentSize(Math.max(520, s[0]), Math.max(560, s[1])), [w, h]);
    await page.setViewportSize({ width: w, height: h });
  } else {
    await app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setContentSize(s[0], s[1]), [w, h]);
  }
  await page.waitForFunction((s) => innerWidth === s[0] && innerHeight === s[1], [w, h], { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(700);
}
if (phone) {
  // A phone: touch input and a coarse primary pointer, as in the Android WebView.
  cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
}
await size(W, H);
await page.waitForSelector(".engraving-measure", { timeout: 40000 });
await page.waitForTimeout(800);

const shot = (name) => page.screenshot({ path: join(out, name + ".png") });
// Some controls sit in a popover on smaller screens (the top bar's "More" menu under 540px).
async function reach(sel, opener) {
  if (!(await page.isVisible(sel))) {
    await page.click(opener);
    await page.waitForSelector(sel, { state: "visible", timeout: 5000 });
  }
  await page.click(sel);
}
// Every toast, in order, from the moment this is called (again after a reload).
const watchToasts = () => page.evaluate(() => {
  window.__toasts = [];
  const toast = document.querySelector("#toast");
  new MutationObserver(() => {
    const s = toast.textContent.trim();
    if (s && window.__toasts.at(-1) !== s) window.__toasts.push(s);
  }).observe(toast, { childList: true, characterData: true, subtree: true });
});
const clearToasts = () => page.evaluate(() => { window.__toasts = []; });
const toastsSoFar = () => page.evaluate(() => window.__toasts.slice());
const untilToast = (source, timeout = 40000) =>
  page.waitForFunction((s) => (window.__toasts || []).some((t) => new RegExp(s).test(t)), source, { timeout }).then(() => true, () => false);
await watchToasts();

// What the TAB control and the score show.
const tabState = () => page.evaluate(() => {
  const $ = (s) => document.querySelector(s);
  const isOpen = (e) => { try { return e.matches(":popover-open"); } catch { return false; } };
  const tabnotes = [...document.querySelectorAll("#paper g.vf-tabnote")];
  const status = $("#tab-status");
  let stored = null;
  try { stored = JSON.parse(localStorage.getItem("openstand-tab")); } catch {}
  return {
    pressed: $("#tab-toggle").getAttribute("aria-pressed"),
    expanded: $("#tab-options-btn").getAttribute("aria-expanded"),
    open: isOpen($("#tab-pop")),
    shown: !$("#tab-split").hidden && $("#tab-split").getClientRects().length > 0,
    tabnotes: tabnotes.length,
    frets: tabnotes.map((g) => g.textContent.trim()).join(" "),
    status: status && !status.hidden ? status.textContent : "",
    stored,
    picked: Object.fromEntries([...document.querySelectorAll("#tab-pop [data-tab-option]")]
      .filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => [b.dataset.tabOption, b.dataset.value ?? "on"])),
    song: $("#song")?.textContent.trim(),
  };
});
// The engraved staves from top to bottom: N for a staff of notes, T for one with TAB notes (one letter per
// staff per system, placed by the middle of its fret numbers or noteheads), the part names along the left
// edge in the same order, and the number of lines of the first TAB staff.
const staves = () => page.evaluate(() => {
  const middle = (e) => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; };
  const median = (xs) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const lines = [...document.querySelectorAll("#paper g.staffline")].map((g) => {
    const tab = [...g.querySelectorAll("g.vf-tabnote")];
    const marks = tab.length ? tab : [...g.querySelectorAll("g.vf-notehead")];
    return { g, y: marks.length ? median(marks.map(middle)) : middle(g), kind: tab.length ? "T" : "N" };
  }).sort((a, b) => a.y - b.y);
  const kinds = lines.map((s) => s.kind).join("");
  // The staff lines: long, flat paths or rects across the first measure of the first TAB staff.
  const measure = lines.find((s) => s.kind === "T")?.g.querySelector("g.vf-measure");
  const width = measure ? measure.getBoundingClientRect().width : 0;
  const tabLines = measure
    ? new Set([...measure.querySelectorAll("path, rect, line")].map((e) => e.getBoundingClientRect())
      .filter((r) => r.height < 2 && r.width > width * 0.5).map((r) => Math.round(r.top))).size
    : 0;
  const names = /^(Bouzouki|Bzk\.|Bass|Bs\.|TAB|Bouzouki TAB.*)$/;
  const labels = [...document.querySelectorAll("#paper svg text")]
    .map((t) => ({ text: t.textContent.trim(), top: t.getBoundingClientRect().top }))
    .filter((t) => names.test(t.text)).sort((a, b) => a.top - b.top).map((t) => t.text);
  return { kinds, labels, tabLines };
});
// Picks an option in the open popover. The change is on screen once the status line no longer says the
// TAB is being drawn; the toast then names what changed ("3-course TAB · …", "Frets: 26 · …").
async function pick(option, value, announcement) {
  await page.click(`#tab-pop [data-tab-option="${option}"]${value === undefined ? "" : `[data-value="${value}"]`}`);
  const drawn = await page.waitForFunction(() => document.querySelector("#tab-status")?.textContent !== "Drawing the TAB…", null, { timeout: 40000 }).then(() => true, () => false);
  const toast = await page.evaluate(() => document.querySelector("#toast").textContent.trim());
  return drawn && new RegExp(announcement).test(toast);
}
async function openOptions() {
  if (!(await tabState()).open) await page.click("#tab-options-btn");
  await page.waitForFunction(() => document.querySelector("#tab-pop").matches(":popover-open"), null, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(150);
}
async function closeOptions() {
  if ((await tabState()).open) await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector("#tab-pop").matches(":popover-open"), null, { timeout: 5000 }).catch(() => {});
}

// The deck's rows of controls, the controls off screen, sideways scroll, and the TAB control's targets:
// its drawn size, and on touch screens the area a tap reaches it in (hit areas are larger than drawn).
const deckLayout = () => page.evaluate(() => {
  const visible = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
  const controls = [...document.querySelectorAll(".deck-controls button, .deck-controls select, .deck-controls input:not([type=range])")].filter(visible);
  const spans = controls.map((e) => { const b = e.getBoundingClientRect(); return [b.top, b.bottom]; }).sort((a, b) => a[0] - b[0]);
  const rows = [];
  for (const [t, b] of spans) { const last = rows.at(-1); if (last && t < last[1] - 4) last[1] = Math.max(last[1], b); else rows.push([t, b]); }
  const ids = ["play", "loop-toggle", "metro-toggle", "countin-toggle", "sound", "inst-view", "tempo-input", "transpose-key", "source-synth", "source-youtube", "tab-toggle", "tab-options-btn"];
  const off = ids.filter((id) => {
    const e = document.getElementById(id);
    if (!e || !e.getClientRects().length) return true;
    const b = e.getBoundingClientRect();
    return b.left < -0.5 || b.top < -0.5 || b.right > innerWidth + 0.5 || b.bottom > innerHeight + 0.5;
  });
  const deck = document.querySelector(".deck-controls");
  const paper = document.querySelector("#paper-scroll").getBoundingClientRect().height;
  // The hit area of a control: from its centre out, in half pixels, as long as a tap there reaches it.
  const step = 0.5;
  const hit = (e) => {
    const b = e.getBoundingClientRect();
    const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
    const mine = (x, y) => { const h = document.elementFromPoint(x, y); return Boolean(h && (h === e || e.contains(h))); };
    let top = cy, bottom = cy, left = cx, right = cx;
    while (top - step >= 0 && mine(cx, top - step)) top -= step;
    while (bottom + step < innerHeight && mine(cx, bottom + step)) bottom += step;
    while (left - step >= 0 && mine(left - step, cy)) left -= step;
    while (right + step < innerWidth && mine(right + step, cy)) right += step;
    // Its corners, inside the 1px border the switch and the caret share.
    const corners = [[b.left + 2, b.top + 2], [b.right - 2, b.top + 2], [b.left + 2, b.bottom - 2], [b.right - 2, b.bottom - 2]];
    return {
      drawn: { w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10 },
      hit: { w: right - left + step, h: bottom - top + step },
      box: { left, top, right: right + step, bottom: bottom + step },
      uncovered: corners.every(([x, y]) => mine(x, y)),
    };
  };
  const toggle = hit(document.getElementById("tab-toggle"));
  const caret = hit(document.getElementById("tab-options-btn"));
  // Neither TAB hit area may reach over another control as it is drawn (a select on a touch screen is
  // taller than drawn, to be easier to tap: its pill is the .select-wrap around it).
  const tabParts = [document.getElementById("tab-toggle"), document.getElementById("tab-options-btn")];
  const overlaps = [];
  const neighbours = [...document.querySelectorAll(".practice-deck button, .practice-deck select, .practice-deck input")].filter((e) => visible(e) && !e.closest(".deck-pop"));
  for (const [name, area] of [["tab-toggle", toggle.box], ["tab-options-btn", caret.box]]) {
    for (const other of neighbours) {
      if (tabParts.includes(other)) continue;
      const o = (other.tagName === "SELECT" && other.closest(".select-wrap")) ? other.closest(".select-wrap").getBoundingClientRect() : other.getBoundingClientRect();
      const w = Math.min(area.right, o.right) - Math.max(area.left, o.left);
      const h = Math.min(area.bottom, o.bottom) - Math.max(area.top, o.top);
      if (w > 0.5 && h > 0.5) overlaps.push(`${name} over ${other.id || other.className}`);
    }
  }
  return {
    vw: innerWidth, vh: innerHeight, rows: rows.length,
    deckHeight: Math.round(document.querySelector(".practice-deck").getBoundingClientRect().height),
    share: Math.round((paper / innerHeight) * 1000) / 10,
    off, sideways: deck.scrollWidth - deck.clientWidth, pageScroll: document.documentElement.scrollWidth - innerWidth,
    coarse: matchMedia("(pointer: coarse)").matches,
    toggle, caret, overlaps,
  };
});
// The same deck without the TAB control, for comparison: hidden as updateTabAvailability hides it, so the
// rules that make room for it (src/styles/tab.css) let go too.
async function deckWithoutTab() {
  await page.evaluate(() => { document.querySelector("#tab-split").hidden = true; });
  await page.waitForTimeout(250);
  const without = await page.evaluate(() => {
    const visible = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
    const spans = [...document.querySelectorAll(".deck-controls button, .deck-controls select, .deck-controls input:not([type=range])")]
      .filter(visible).map((e) => { const b = e.getBoundingClientRect(); return [b.top, b.bottom]; }).sort((a, b) => a[0] - b[0]);
    const rows = [];
    for (const [t, b] of spans) { const last = rows.at(-1); if (last && t < last[1] - 4) last[1] = Math.max(last[1], b); else rows.push([t, b]); }
    const deck = document.querySelector(".deck-controls");
    return { rows: rows.length, deckHeight: Math.round(document.querySelector(".practice-deck").getBoundingClientRect().height), sideways: deck.scrollWidth - deck.clientWidth };
  });
  await page.evaluate(() => { document.querySelector("#tab-split").hidden = false; });
  await page.waitForTimeout(250);
  return without;
}
// Where the options popover opens, against the viewport and the TAB control.
async function popoverPlace(name) {
  await openOptions();
  if (name) await shot(name);
  const place = await page.evaluate(() => {
    const p = document.querySelector("#tab-pop").getBoundingClientRect();
    const s = document.querySelector("#tab-split").getBoundingClientRect();
    const r = (v) => Math.round(v);
    return { left: r(p.left), right: r(p.right), top: r(p.top), bottom: r(p.bottom), w: r(p.width), h: r(p.height), splitTop: r(s.top), splitBottom: r(s.bottom), vw: innerWidth, vh: innerHeight };
  });
  await closeOptions();
  place.inView = place.left >= 0 && place.top >= 0 && place.right <= place.vw && place.bottom <= place.vh;
  place.clearOfSwitch = place.bottom <= place.splitTop + 0.5 || place.top >= place.splitBottom - 0.5;
  return place;
}
// One size: rows, sideways scroll, every control on screen, the TAB targets and the popover.
async function layoutAt(w, h, { label = `${w}×${h}`, maxRows = null } = {}) {
  await size(w, h);
  const m = await deckLayout();
  const without = await deckWithoutTab();
  const pop = await popoverPlace(`08-options-${w}x${h}`);
  report.layouts.push({ label, ...m, without, pop });
  const portraitPhone = m.coarse && w <= 680 && h > 500;
  check(`${label}: no sideways scroll, every deck control on screen (TAB included)`, m.pageScroll <= 1 && m.sideways <= Math.max(1, without.sideways) && m.off.length === 0,
    { pageScroll: m.pageScroll, sideways: m.sideways, sidewaysWithoutTab: without.sideways, off: m.off });
  check(`${label}: the TAB control adds no row to the deck${maxRows ? ` (at most ${maxRows})` : ""}`, m.rows === without.rows && (!maxRows || m.rows <= maxRows), { rows: m.rows, withoutTab: without.rows, deckHeight: [m.deckHeight, without.deckHeight] });
  if (m.coarse) {
    // Upright phones: 44 wide, and as tall as the row allows without reaching over the row above (the
    // deck's other toggles take 38×39 there). Elsewhere at least the 36px the deck's other targets take.
    const tall = portraitPhone ? 41 : 36;
    check(`${label}: TAB switch takes a 44×${tall}px tap; the options caret at least 24×${tall}; neither reaches over another control`,
      m.toggle.hit.w >= 44 && m.toggle.hit.h >= tall && m.caret.hit.w >= 24 && m.caret.hit.h >= tall && m.toggle.uncovered && m.caret.uncovered && m.overlaps.length === 0,
      { toggle: m.toggle.hit, caret: m.caret.hit, uncovered: [m.toggle.uncovered, m.caret.uncovered], overlaps: m.overlaps });
  } else {
    check(`${label}: TAB switch and options caret are at least 24×24`,
      m.toggle.drawn.w >= 24 && m.toggle.drawn.h >= 24 && m.caret.drawn.w >= 24 && m.caret.drawn.h >= 24 && m.toggle.uncovered && m.caret.uncovered,
      { toggle: m.toggle.drawn, caret: m.caret.drawn });
  }
  check(`${label}: the options popover opens in full view${pop.clearOfSwitch ? ", clear of the switch" : ""}`, pop.inView, pop);
  return m;
}

// 1. The TAB control at start: off, beside the instrument view, named for assistive technology.
{
  const s = await tabState();
  const where = await page.evaluate(() => {
    const split = document.querySelector("#tab-split");
    return { inGroup: Boolean(split.closest(".sound-view-group")), afterView: split.previousElementSibling?.contains(document.querySelector("#inst-view")) ?? false };
  });
  const names = {
    toggle: await page.getByRole("button", { name: "Bouzouki TAB", exact: true }).count(),
    caret: await page.getByRole("button", { name: "TAB options", exact: true }).count(),
  };
  check("TAB switch sits beside the instrument view in the deck", s.shown && where.inGroup && where.afterView, where);
  check("TAB starts off: switch not pressed, no TAB notes, nothing stored", s.pressed === "false" && s.tabnotes === 0 && s.stored === null, { pressed: s.pressed, tabnotes: s.tabnotes, stored: s.stored });
  check("TAB switch and options caret have accessible names; the caret reports it is collapsed", names.toggle === 1 && names.caret === 1 && s.expanded === "false", { ...names, expanded: s.expanded });
  await shot("00-start");
}

// 2. The deck at the main size, TAB off.
await layoutAt(W, H, { label: `${W}×${H}, TAB off`, maxRows: phone ? 3 : 1 });

// 3. The switch: on, with the 4-course TAB right under the lead staff.
{
  await clearToasts();
  await page.click("#tab-toggle");
  const pressedAtOnce = await page.getAttribute("#tab-toggle", "aria-pressed");
  const announced = await untilToast("^4-course TAB");
  await page.waitForTimeout(300);
  const s = await tabState();
  const st = await staves();
  const tabLabels = st.labels.map((l, i) => [l, st.labels[i - 1]]).filter(([l]) => /TAB/.test(l));
  check("TAB switch shows pressed at once, and the toast announces the 4-course TAB", pressedAtOnce === "true" && announced, { pressedAtOnce, toasts: await toastsSoFar() });
  check("TAB on: TAB notes drawn under the melody, every TAB staff right under the lead staff", s.tabnotes > 0 && /^(NTN)+$/.test(st.kinds) && tabLabels.length > 0 && tabLabels.every(([, above]) => /^(Bouzouki|Bzk\.)$/.test(above || "")), { tabnotes: s.tabnotes, kinds: st.kinds, labels: st.labels.slice(0, 6) });
  check("TAB part named for the tuning, Bouzouki TAB (C F A D), on four lines", st.labels.includes("Bouzouki TAB (C F A D)") && st.tabLines === 4, { labels: st.labels.slice(0, 6), tabLines: st.tabLines });
  check("TAB choice stored under openstand-tab", s.stored?.instrument === "tetrachordo" && s.stored?.last === "tetrachordo", s.stored);
  report.frets4 = s.frets;
  await shot("01-tab-on");
}

// 4. The options popover.
{
  await openOptions();
  const s = await tabState();
  const body = await page.evaluate(() => {
    const pop = document.querySelector("#tab-pop");
    const rows = (name) => [...pop.querySelectorAll(`[data-tab-option="${name}"]`)].map((b) => ({ text: b.textContent.replace(/\s+/g, " ").trim(), pressed: b.getAttribute("aria-pressed") }));
    const sizes = [...pop.querySelectorAll("button")].map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
    return {
      title: pop.querySelector(".tab-pop-title")?.textContent,
      instrument: rows("instrument"), melody: rows("melodyOnly"), octave: rows("octaveShift"), frets: rows("maxFret"),
      smallest: [Math.min(...sizes.map((x) => x[0])), Math.min(...sizes.map((x) => x[1]))],
      groups: [...pop.querySelectorAll("[role=group][aria-labelledby]")].map((g) => document.getElementById(g.getAttribute("aria-labelledby"))?.textContent),
    };
  });
  const texts = (row) => row.map((b) => b.text).join(" | ");
  const pressed = (row) => row.filter((b) => b.pressed === "true").map((b) => b.text).join(" | ");
  check("Options popover opens from the caret, which reports it is expanded", s.open && s.expanded === "true", { open: s.open, expanded: s.expanded });
  check("Options: instrument Off / 4-course (C F A D) / 3-course (D A D), 4-course pressed",
    texts(body.instrument) === "Off | 4-course (C F A D) | 3-course (D A D)" && pressed(body.instrument) === "4-course (C F A D)", body.instrument);
  check("Options: Melody only (off), Octave As written / Lower where it fits better, Frets 24 / 26",
    texts(body.melody) === "Melody only" && pressed(body.melody) === "" &&
      texts(body.octave) === "As written | Lower where it fits better" && pressed(body.octave) === "As written" &&
      texts(body.frets) === "24 | 26" && pressed(body.frets) === "24", body);
  check("Options rows are named groups (instrument, Octave, Frets)", body.groups.join(",") === "Bouzouki TAB,Octave,Frets", body.groups);
  check(`Options buttons are at least ${phone ? "40" : "32"}px tall and 24px wide`, body.smallest[0] >= 24 && body.smallest[1] >= (phone ? 40 : 32), body.smallest);
  check("Status line shows what ScoreView reports for the TAB", s.status.length > 0 && !/Drawing/.test(s.status), s.status);
  report.status4 = s.status;
  await shot("02-tab-options");
}

// 5. Changing the options redraws the TAB; each change is remembered, and announced in words of its own.
{
  await clearToasts();
  const tri = await pick("instrument", "trichordo", "^3-course TAB");
  await page.waitForTimeout(300);
  const s3 = await tabState();
  const st3 = await staves();
  check("3-course (D A D): the TAB is redrawn on three lines, popover still open", tri && s3.open && st3.labels.includes("Bouzouki TAB (D A D)") && !st3.labels.includes("Bouzouki TAB (C F A D)") && st3.tabLines === 3 && s3.tabnotes > 0 && s3.picked.instrument === "trichordo",
    { labels: st3.labels.slice(0, 4), tabLines: st3.tabLines, tabnotes: s3.tabnotes, picked: s3.picked });
  const melody = await pick("melodyOnly", undefined, "^Melody only on");
  const lower = await pick("octaveShift", "auto", "^Octave: Lower where it fits better");
  const lowered = await tabState();
  const frets = await pick("maxFret", "26", "^Frets: 26");
  await page.waitForTimeout(300);
  const s = await tabState();
  const said = await toastsSoFar();
  // The toast that answers a pick, against the open popover (on phones it is raised above it).
  const toastPlace = await page.evaluate(() => {
    const t = document.querySelector("#toast").getBoundingClientRect();
    const p = document.querySelector("#tab-pop").getBoundingClientRect();
    const r = (v) => Math.round(v);
    return {
      text: document.querySelector("#toast").textContent,
      apart: t.bottom <= p.top + 0.5 || t.top >= p.bottom - 0.5 || t.right <= p.left + 0.5 || t.left >= p.right - 0.5,
      inView: t.top >= 0 && t.left >= 0 && t.bottom <= innerHeight && t.right <= innerWidth,
      toast: [r(t.left), r(t.top), r(t.right), r(t.bottom)], pop: [r(p.left), r(p.top), r(p.right), r(p.bottom)],
    };
  });
  const wanted = ["^3-course TAB", "^Melody only on · ", "^Octave: Lower where it fits better · ", "^Frets: 26 · "];
  check("Each pick is announced in a toast that names what it changed (four picks, four toasts)",
    said.length === 4 && wanted.every((w, i) => new RegExp(w).test(said[i])), said);
  check("That toast is in view, clear of the open options", /^Frets: 26/.test(toastPlace.text) && toastPlace.apart && toastPlace.inView, toastPlace);
  check("Melody only, Lower where it fits better and 26 frets: each redraws, and shows pressed",
    melody && lower && frets && s.picked.melodyOnly === "on" && s.picked.octaveShift === "auto" && s.picked.maxFret === "26" && s.tabnotes > 0,
    { melody, lower, frets, picked: s.picked, tabnotes: s.tabnotes, status: s.status });
  check("Lower where it fits better: this high tune moves an octave down, and the status line says so",
    lowered.frets !== s3.frets && /An octave lower/.test(lowered.status), { status: lowered.status, before: s3.frets.slice(0, 24), after: lowered.frets.slice(0, 24) });
  check("Every option is remembered", s.stored?.instrument === "trichordo" && s.stored?.melodyOnly === true && s.stored?.octaveShift === "auto" && s.stored?.maxFret === 26 && s.stored?.last === "trichordo", s.stored);
  await shot("03-options-changed");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  const closed = await tabState();
  const toastBack = await page.evaluate(() => document.querySelector("#toast").style.bottom === "");
  check("Escape closes the options; the toast is back in its own place", !closed.open && closed.expanded === "false" && toastBack, { open: closed.open, expanded: closed.expanded, toastBack });
}

// 6. Reload: the choice is remembered, and the switch brings back the instrument chosen last.
{
  await page.reload();
  await page.waitForSelector(".engraving-measure", { timeout: 40000 });
  await page.waitForFunction(() => document.querySelectorAll("#paper g.vf-tabnote").length > 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(600);
  await watchToasts();
  const s = await tabState();
  const st = await staves();
  check("After a reload the TAB is still on, with every option as chosen", s.pressed === "true" && s.tabnotes > 0 && st.labels.includes("Bouzouki TAB (D A D)") &&
    s.picked.instrument === "trichordo" && s.picked.melodyOnly === "on" && s.picked.octaveShift === "auto" && s.picked.maxFret === "26",
    { pressed: s.pressed, tabnotes: s.tabnotes, picked: s.picked, labels: st.labels.slice(0, 3) });
  await shot("04-reloaded");
  await clearToasts();
  await page.click("#tab-toggle");
  const off = await untilToast("^TAB off$");
  const sOff = await tabState();
  await clearToasts();
  await page.click("#tab-toggle");
  const on = await untilToast("^3-course TAB");
  const sOn = await tabState();
  check("Switch off removes the TAB; on again brings back 3-course, the instrument chosen last",
    off && sOff.pressed === "false" && sOff.tabnotes === 0 && on && sOn.pressed === "true" && sOn.picked.instrument === "trichordo" && sOn.tabnotes > 0,
    { off: [sOff.pressed, sOff.tabnotes], on: [sOn.pressed, sOn.picked.instrument, sOn.tabnotes] });
  // Back to the defaults for the steps below.
  await openOptions();
  await pick("instrument", "tetrachordo", "^4-course TAB");
  await pick("melodyOnly", undefined, "^Melody only off");
  await pick("octaveShift", "0", "^Octave: As written");
  await pick("maxFret", "24", "^Frets: 24");
  await closeOptions();
  const back = await tabState();
  check("Back to 4-course, every note, as written, 24 frets: the same TAB as at first", back.frets === report.frets4 && back.stored?.melodyOnly === false && back.stored?.maxFret === 24,
    { same: back.frets === report.frets4, stored: back.stored });
}

// 7. The keyboard: Space on the switch, Tab to the caret, Enter opens, Tab goes into the options,
// Escape closes them and gives the focus back to the caret.
{
  await page.evaluate(() => document.querySelector("#tab-toggle").focus());
  await clearToasts();
  await page.keyboard.press("Space");
  const off = await untilToast("^TAB off$");
  const sOff = await tabState();
  await clearToasts();
  await page.keyboard.press("Space");
  const on = await untilToast("^4-course TAB");
  const sOn = await tabState();
  check("Space on the focused switch turns the TAB off and on", off && on && sOff.pressed === "false" && sOn.pressed === "true", { off: sOff.pressed, on: sOn.pressed });
  await page.keyboard.press("Tab");
  const onCaret = await page.evaluate(() => document.activeElement?.id);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(250);
  const opened = (await tabState()).open;
  await page.keyboard.press("Tab");
  const inside = await page.evaluate(() => Boolean(document.activeElement?.closest("#tab-pop")) && document.activeElement.textContent.trim());
  await page.keyboard.press("Escape");
  await page.waitForTimeout(250);
  const after = await page.evaluate(() => ({ open: document.querySelector("#tab-pop").matches(":popover-open"), focus: document.activeElement?.id }));
  check("Keyboard: Tab reaches the caret, Enter opens the options, Tab goes into them, Escape closes them back to the caret",
    onCaret === "tab-options-btn" && opened && Boolean(inside) && !after.open && after.focus === "tab-options-btn",
    { onCaret, opened, inside, after });
  await page.evaluate(() => document.activeElement?.blur());
}

// 8. The deck at other sizes, TAB on (one row on a desktop, at most three on a phone held upright).
{
  const sizes = phone
    ? [[360, 800, 3], [412, 915, 3], [340, 720, 3], [768, 1024], [740, 360], [667, 375], [592, 336]]
    : [[1366, 768], [1280, 800], [1100, 800], [1024, 768], [900, 1000], [760, 900]];
  for (const [w, h, maxRows] of sizes) {
    await layoutAt(w, h, { maxRows });
    await shot(`08-deck-${w}x${h}`);
  }
  await size(W, H);
  await layoutAt(W, H, { label: `${W}×${H}, TAB on`, maxRows: phone ? 3 : 1 });
  const m = await deckLayout();
  check(phone ? "Phone deck with TAB: at most 3 rows and at least 72% of the screen for the score" : "Desktop deck with TAB: one row, at most 100px tall",
    phone ? m.rows <= 3 && m.share >= 72 : m.rows === 1 && m.deckHeight <= 100, { rows: m.rows, deckHeight: m.deckHeight, share: m.share });
}

// 8b. The Lead sound and View menus beside the TAB control keep their names whole: every sound with every
// view on Sounds, every view on YouTube (where, on phones, the view and the TAB control take a row of their
// own). The menus are set without change events, so the app does nothing; only the deck is measured. Also
// on YouTube: at most three rows, and neither TAB target reaches over another control.
const menusFit = () => page.evaluate(() => {
  const ctx = document.createElement("canvas").getContext("2d");
  const sound = document.getElementById("sound"), view = document.getElementById("inst-view");
  const saved = [sound.value, view.value];
  const shown = (e) => e.getClientRects().length > 0;
  const fits = (s) => {
    if (!shown(s)) return true;
    const cs = getComputedStyle(s);
    // A menu drawn as its icon (src/styles/deck.css: the Lead sound on phones under 450px, View under
    // 360px on Sounds, both on phones on their side under 800px) shows no words to cut; it keeps its
    // icon and names its choice to assistive tech.
    if (cs.color === "rgba(0, 0, 0, 0)") return Boolean(s.parentElement.querySelector(".select-lead-icon, .select-view-icon")?.getClientRects().length);
    ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    return ctx.measureText(s.selectedOptions[0].textContent).width <= s.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) + 0.5;
  };
  const rowsNow = () => {
    const spans = [...document.querySelectorAll(".deck-controls button, .deck-controls select, .sound-view-group button, .sound-view-group select")]
      .filter((e) => shown(e) && !e.closest(".deck-pop")).map((e) => { const b = e.getBoundingClientRect(); return [b.top, b.bottom]; }).sort((a, b) => a[0] - b[0]);
    const rows = [];
    for (const [t, b] of spans) { const last = rows.at(-1); if (last && t < last[1] - 4) last[1] = Math.max(last[1], b); else rows.push([t, b]); }
    return rows.length;
  };
  const cut = [];
  let rows = 0, sideways = 0;
  const sounds = shown(sound) ? [...sound.options] : [sound.selectedOptions[0]];
  for (const so of sounds) {
    for (const vo of view.options) {
      sound.value = so.value;
      view.value = vo.value;
      if (!fits(sound) || !fits(view)) cut.push(shown(sound) ? `${so.textContent} + ${vo.textContent}` : vo.textContent);
      rows = Math.max(rows, rowsNow());
      sideways = Math.max(sideways, document.documentElement.scrollWidth - document.documentElement.clientWidth);
    }
  }
  sound.value = saved[0];
  view.value = saved[1];
  return { cut, rows, sideways, pairs: sounds.length * view.options.length, tabShown: shown(document.querySelector("#tab-toggle")) };
});
{
  const sizes = phone ? [[412, 915], [390, 844], [375, 812], [360, 800], [340, 720]] : [[W, H]];
  const sounds = {};
  for (const [w, h] of sizes) {
    await size(w, h);
    sounds[w] = await menusFit();
  }
  if (phone) {
    // With the three sources (the merge), 360px keeps every pair whole too: under 450px the Lead menu is
    // its instrument's icon, from 360 to 374px View's words are 11px, and under 360px View is its eye
    // (deck.css), so at 340px no pair is cut either (the check below asks only for the default pair).
    check("Sounds, TAB on: from 360px up every Lead sound with every view keeps its name whole beside the TAB control",
      [412, 390, 375, 360].every((w) => sounds[w].cut.length === 0 && sounds[w].tabShown && sounds[w].sideways <= 1), Object.fromEntries([412, 390, 375, 360].map((w) => [w, sounds[w].cut])));
    check("Sounds, TAB on: at 340px the default Bouzouki and View: Off keep their names, with no sideways scroll",
      !sounds[340].cut.includes("Bouzouki + View: Off") && sounds[340].sideways <= 1, { 340: sounds[340].cut });
  } else {
    check("Sounds, TAB on: every Lead sound with every view keeps its name whole beside the TAB control", sounds[W].cut.length === 0, sounds[W]);
  }
  await size(W, H);
  await page.click("#source-youtube");
  await page.waitForFunction(() => document.body.classList.contains("source-recording"), null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const youtube = {};
  for (const [w, h] of sizes) {
    await size(w, h);
    youtube[w] = { ...(await menusFit()), targets: phone ? await deckLayout() : null };
    if (w === W) await shot("08b-youtube-deck");
  }
  check(`YouTube, TAB on: every view keeps its name whole beside the TAB control${phone ? ", in at most three rows, with no sideways scroll" : ""}`,
    sizes.every(([w]) => youtube[w].cut.length === 0 && youtube[w].tabShown && (!phone || youtube[w].rows <= 3) && youtube[w].sideways <= 1),
    Object.fromEntries(sizes.map(([w]) => [w, { cut: youtube[w].cut, rows: youtube[w].rows, sideways: youtube[w].sideways }])));
  if (phone) {
    check("YouTube, TAB on: the TAB switch takes a 44×41px tap, the caret 24×41, neither over another control",
      sizes.every(([w]) => { const m = youtube[w].targets; return m.toggle.hit.w >= 44 && m.toggle.hit.h >= 41 && m.caret.hit.w >= 24 && m.caret.hit.h >= 41 && m.overlaps.length === 0; }),
      Object.fromEntries(sizes.map(([w]) => [w, { toggle: youtube[w].targets.toggle.hit, caret: youtube[w].targets.caret.hit, overlaps: youtube[w].targets.overlaps }])));
  }
  await size(W, H);
  await page.click("#source-synth");
  await page.waitForFunction(() => !document.body.classList.contains("source-recording"), null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(800);
}

// 9. A new key: the TAB is worked out again; the print copy carries it, and the print dialog says so.
{
  const before = await tabState();
  await page.click("#transpose-up");
  await page.click("#transpose-up");
  await page.waitForFunction((f) => {
    const frets = [...document.querySelectorAll("#paper g.vf-tabnote")].map((g) => g.textContent.trim()).join(" ");
    return frets && frets !== f && document.querySelector("#transpose-key").value === "2";
  }, before.frets, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(500);
  const s = await tabState();
  check("Transposed +2: the TAB is worked out again for the new key", s.tabnotes > 0 && s.frets !== before.frets && s.pressed === "true", { before: before.frets.slice(0, 30), after: s.frets.slice(0, 30) });

  const pdfPath = join(out, "tab-transposed.pdf");
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, pdfPath);
  await reach("#print-btn", "#more-btn");
  await page.waitForSelector("#dialog[open] .print-options", { timeout: 10000 });
  const desc = await page.evaluate(() => document.querySelector("#dialog .print-options p")?.textContent || "");
  check("Print dialog says the copy has the transposition and the 4-course TAB", /as transposed \(.+\), with the 4-course TAB\.$/.test(desc), desc);
  await shot("09-print-dialog");
  await clearToasts();
  await page.click("#dialog button:has-text('Save as PDF')");
  for (let i = 0; i < 60 && !(existsSync(pdfPath) && statSync(pdfPath).size > 5000); i++) await page.waitForTimeout(500);
  await untilToast("^Saved \\d+-page PDF$", 20000);
  const bytes = existsSync(pdfPath) ? readFileSync(pdfPath, "latin1") : "";
  const pdfPages = (bytes.match(/\/Type\s*\/Page\b/g) || []).length;
  const copy = await page.evaluate(() => {
    const host = document.querySelector("section.print-score");
    const frets = (root) => (root ? [...root.querySelectorAll("g.vf-tabnote")].map((g) => g.textContent.trim()).join(" ") : "");
    return {
      ready: document.body.classList.contains("print-ready"),
      pages: host ? host.querySelectorAll(".print-page").length : 0,
      print: frets(host),
      screen: frets(document.querySelector("#paper")),
      labels: host ? [...host.querySelectorAll("svg text")].map((t) => t.textContent.trim()).filter((t) => /TAB/.test(t)) : [],
    };
  });
  check("Saved PDF: one page per print page", bytes.length > 5000 && pdfPages > 0 && pdfPages === copy.pages, { bytes: bytes.length, pdfPages, printPages: copy.pages });
  check("The print copy has the same TAB as the screen, with its part name", copy.ready && copy.print.length > 0 && copy.print === copy.screen && copy.labels.includes("Bouzouki TAB (C F A D)"),
    { ready: copy.ready, same: copy.print === copy.screen, printNotes: copy.print.split(" ").length, labels: copy.labels.slice(0, 3) });
  report.pdf = { path: pdfPath, pages: pdfPages };
  await page.click("#transpose-reset");
  await page.waitForFunction((f) => [...document.querySelectorAll("#paper g.vf-tabnote")].map((g) => g.textContent.trim()).join(" ") === f, before.frets, { timeout: 30000 }).catch(() => {});
  const reset = await tabState();
  check("Back in the written key, the TAB is as before", reset.frets === before.frets, reset.frets.slice(0, 30));
}

// 9b. Print asked for in the same moment as a TAB change: the print dialog waits for the change to be
// drawn, then names the TAB its pages will have (off, then on).
{
  const ask = () => page.evaluate(() => {
    document.querySelector("#tab-toggle").click();
    document.querySelector("#print-btn").click(); // in the "More" menu on phones: clicked all the same
    return document.querySelector("#dialog").open;
  });
  const words = async () => {
    await page.waitForSelector("#dialog[open] .print-options", { timeout: 30000 }).catch(() => {});
    const desc = await page.evaluate(() => document.querySelector("#dialog .print-options p")?.textContent || "");
    const s = await tabState();
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("#dialog").open, null, { timeout: 5000 }).catch(() => {});
    return { desc, pressed: s.pressed, tabnotes: s.tabnotes };
  };
  const offAtOnce = await ask();
  const off = await words();
  const onAtOnce = await ask();
  const on = await words();
  check("Print asked for while a TAB change is drawn: the dialog waits, then names the TAB its pages will have",
    !offAtOnce && off.pressed === "false" && off.tabnotes === 0 && /^Print or export every measure of .+\.$/.test(off.desc) && !/TAB/.test(off.desc) &&
      !onAtOnce && on.pressed === "true" && on.tabnotes > 0 && /” with the 4-course TAB\.$/.test(on.desc),
    { off, on, openAtOnce: [offAtOnce, onAtOnce] });
}

// 9c. The bouzouki neck beside the TAB (src/score/fret-places.js). Stepping through the tune with the . key
// (paused: nothing sounds), the neck lights every note on the string and fret the TAB on the page gives it;
// with the TAB off, or on for the other bouzouki, the same ones.
// The TAB as engraved, in playing order: "string:fret", the string counted from the top TAB line.
const engravedTab = () => page.evaluate(() => {
  const middle = (r) => r.top + r.height / 2;
  return [...document.querySelectorAll("#paper g.staffline")]
    .filter((g) => g.querySelector("g.vf-tabnote"))
    .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
    .flatMap((g) => {
      const width = g.querySelector("g.vf-measure").getBoundingClientRect().width;
      const lines = [...new Set([...g.querySelector("g.vf-measure").querySelectorAll("path, rect, line")]
        .map((e) => e.getBoundingClientRect()).filter((r) => r.height < 2 && r.width > width * 0.5).map((r) => Math.round(middle(r))))].sort((a, b) => a - b);
      const nearest = (y) => lines.reduce((best, line, i) => (Math.abs(line - y) < Math.abs(lines[best] - y) ? i : best), 0) + 1;
      return [...g.querySelectorAll("g.vf-tabnote")]
        .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
        .map((note) => [...note.querySelectorAll("text")].map((e) => `${nearest(middle(e.getBoundingClientRect()))}:${e.textContent.trim()}`).sort().join(" "));
    });
});
const neckLit = () => page.evaluate(() =>
  [...document.querySelectorAll("#instrument-dock .fret-cell.role-lead")].map((c) => `${Number(c.dataset.string) + 1}:${c.dataset.fret}`).sort().join(" "));
const neckView = (value) => page.selectOption("#inst-view", value);
const differ = (a, b) => a.flatMap((place, i) => (place === b[i] ? [] : [`${i}: ${place} / ${b[i]}`])).slice(0, 5);
// The neck at each of the tune's notes, from the first.
async function neckTour(notes) {
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press("Home");
  const seen = [await neckLit()];
  while (seen.length < notes) {
    await page.keyboard.press(".");
    seen.push(await neckLit());
  }
  return seen;
}
// The same for a file with ties, whose second note the TAB draws and the . key passes by: every place once
// for as long as it stays. Returns what the TAB and the neck show, for a tune played so many times round.
async function neckBesideTab(value, rounds = 1) {
  const moves = (places) => places.filter((place, i) => place !== places[i - 1]);
  await neckView(value);
  const tab = await engravedTab();
  const written = Array.from({ length: rounds }, () => tab).flat();
  const neck = await neckTour(written.length);
  await neckView("off");
  return { tab: moves(written), neck: moves(neck) };
}
const sameMoves = ({ tab, neck }) => tab.length > 8 && tab.join() === neck.join();
{
  await neckView("tetrachordo");
  const four = await engravedTab();
  const neck4 = await neckTour(four.length);
  check("4-course neck: every note of the tune lights on the string and fret the TAB writes", four.length === 73 && differ(four, neck4).length === 0,
    { notes: four.length, first: four.slice(0, 5), differ: differ(four, neck4) });
  await shot("09c-neck-beside-the-tab");
  await clearToasts();
  await page.click("#tab-toggle");
  await untilToast("^TAB off$");
  const off = await neckTour(four.length);
  check("With the TAB off the neck lights the same places", differ(four, off).length === 0 && (await tabState()).tabnotes === 0, differ(four, off));
  await openOptions();
  await pick("instrument", "trichordo", "^3-course TAB");
  await closeOptions();
  const beside = await neckTour(four.length);
  await neckView("trichordo");
  const three = await engravedTab();
  const neck3 = await neckTour(three.length);
  check("With the 3-course TAB on, the 4-course neck lights the same places, and the 3-course neck those of that TAB",
    differ(four, beside).length === 0 && three.length === 73 && differ(three, neck3).length === 0,
    { beside: differ(four, beside), three: three.slice(0, 5), neck3: differ(three, neck3) });
  // 26 frets in the TAB's options: the neck has them too, and still lights the note it is on.
  const fretsOf = () => page.evaluate(() => document.querySelectorAll("#instrument-dock .fret-num").length);
  const before = await neckLit();
  await openOptions();
  await pick("maxFret", "26", "^Frets: 26");
  const [long, lit] = [await fretsOf(), await neckLit()];
  if (!phone) await size(760, H); // the columns at their narrowest: the neck scrolls sideways (a phone's always does)
  const wire = await page.evaluate(() => {
    const cell = [...document.querySelectorAll("#instrument-dock .fret-cell")].at(-1).getBoundingClientRect();
    const neck = document.querySelector("#instrument-dock .fretboard-neck");
    const box = neck.getBoundingClientRect();
    return { last: cell.right, neck: box.right - parseFloat(getComputedStyle(neck).borderRightWidth), wide: box.width, vw: innerWidth };
  });
  if (!phone) await size(W, H);
  await openOptions(); // a resize closes them
  await pick("maxFret", "24", "^Frets: 24");
  await pick("instrument", "tetrachordo", "^4-course TAB");
  await closeOptions();
  check("Frets: 26 gives the neck 26 frets, and 24 again after; the note stays lit", long === 26 && (await fretsOf()) === 24 && lit !== "" && lit === before && (await neckLit()) === before,
    { long, now: await fretsOf(), before, lit });
  check("The 26th fret's wire is whole at the end of the narrowest neck", wire.last <= wire.neck + 0.1 && wire.wide > wire.vw, wire);
  await neckView("off");
  await page.keyboard.press("Home");
}

// 10. A file with its own TAB (a 4-course TAB staff under its notation staff): drawn as written, never
// played, and worked out again only for a new key.
async function openFixture(name, title) {
  await openFile(fixture(name), title);
}
async function openFile(file, title) {
  await page.setInputFiles("#file", file);
  await page.waitForFunction((t) => document.querySelector("#song")?.textContent.includes(t), title, { timeout: 30000 });
  await page.waitForTimeout(900);
}
async function mixerLabels() {
  await reach("#mixer", "#more-btn");
  await page.waitForSelector("#dialog[open] select[data-part-id]", { timeout: 10000 });
  const labels = await page.$$eval("#dialog select[data-part-id]", (s) => s.map((e) => e.getAttribute("aria-label")));
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector("#dialog").open, null, { timeout: 5000 }).catch(() => {});
  return labels;
}
{
  await clearToasts();
  await openFixture("tetrachordo-tab.musicxml", "Tetrachordo TAB fixture");
  const s = await tabState();
  const st = await staves();
  check("A file's own 4-course TAB: drawn as it is written, none added (TAB from the file)",
    s.status === "TAB from the file" && /^(NTN)+$/.test(st.kinds) && !st.labels.some((l) => /^Bouzouki TAB \(/.test(l)), { status: s.status, kinds: st.kinds, labels: st.labels.slice(0, 4) });
  const mixer = await mixerLabels();
  check("The file's TAB staff has no part sound of its own (it is never played)", mixer.length === 2 && !mixer.some((l) => /TAB/i.test(l || "")), mixer);
  const own = await neckBesideTab("tetrachordo");
  check("The neck lights the places the file's own TAB writes", sameMoves(own), own);
  await clearToasts();
  await page.click("#transpose-up");
  await page.click("#transpose-up");
  const toast = await untilToast("^TAB regenerated for the new key$", 30000);
  await page.waitForTimeout(400);
  const t = await tabState();
  await openOptions();
  check("Transposed, the file's TAB is worked out again: the toast and the status line say so",
    toast && /^TAB regenerated for the new key/.test(t.status) && t.frets !== s.frets && t.tabnotes > 0, { toasts: await toastsSoFar(), status: t.status, frets: [s.frets.slice(0, 24), t.frets.slice(0, 24)] });
  await shot("10-file-tab-regenerated");
  await closeOptions();
  const moved = await neckBesideTab("tetrachordo");
  check("Transposed, the neck lights the new places of the file's TAB", sameMoves(moved) && moved.tab.join() !== own.tab.join(), moved);
  await page.click("#transpose-reset");
  await page.waitForFunction(() => document.querySelector("#tab-status")?.textContent === "TAB from the file", null, { timeout: 30000 }).catch(() => {});
  check("Back in the written key: TAB from the file again", (await tabState()).status === "TAB from the file", (await tabState()).status);
}

// 11. A TAB written as a part of its own (3-course): never played either; with 3-course chosen it is the
// TAB, with 4-course a 4-course TAB is added under the lead. The fixture with a repeat, its first note (A4)
// and its last (D4) on the second string, where the app would not put them, and a grace note D4 before the last.
{
  const file = join(out, "trichordo-own.musicxml");
  const on = (string, fret) => `<string>${string}</string><fret>${fret}</fret>`;
  const last = /<note>(<pitch><step>D<\/step><octave>4<\/octave><\/pitch>)(<duration>6<\/duration>)(<voice>1<\/voice>)(<type>quarter<\/type>.*?<\/note>)/g;
  writeFileSync(file, readFileSync(fixture("trichordo-tab.musicxml"), "utf8")
    .replace(on(1, 7), on(2, 12))
    .replace(last, (note, pitch, length, voice, rest) => `<note><grace/>${pitch}${voice}${rest.replace("quarter", "eighth")}${note.replace(on(1, 0), on(2, 5))}`)
    .replaceAll("<bar-style>light-heavy</bar-style>", '<bar-style>light-heavy</bar-style><repeat direction="backward"/>'));
  await openFile(file, "Trichordo TAB fixture");
  const mixer = await mixerLabels();
  check("A TAB part of its own has no part sound (only the Bouzouki part plays)", mixer.length === 1 && !/TAB/i.test(mixer[0] || ""), mixer);
  const four = await staves();
  await openOptions();
  await pick("instrument", "trichordo", "^3-course TAB");
  await page.waitForTimeout(300);
  const s = await tabState();
  const three = await staves();
  await closeOptions();
  const own = await neckBesideTab("trichordo", 2);
  await openOptions();
  await pick("instrument", "tetrachordo", "^4-course TAB");
  await closeOptions();
  const played = own.tab.flatMap((place) => (place === "2:5" ? ["1:0", place] : [place])); // the engraver draws the grace note apart
  check("3-course neck: it lights the places of the file's TAB part, both times round, the grace note's too",
    own.tab[0] === "2:12" && played.length === 22 && played.join() === own.neck.join(), { played, neck: own.neck });
  check("4-course on a file with a 3-course TAB part: a 4-course TAB is added under the lead, the file's stays",
    /^(NTT)+$/.test(four.kinds) && four.labels.includes("Bouzouki TAB (C F A D)"), { kinds: four.kinds, labels: four.labels.slice(0, 3) });
  check("3-course on the same file: its own TAB part is the TAB (none added)", s.status === "TAB from the file" && /^(NT)+$/.test(three.kinds) && !three.labels.includes("Bouzouki TAB (D A D)"),
    { status: s.status, kinds: three.kinds, labels: three.labels.slice(0, 3) });
}

// 11b. The real import (readPart) on files made here from the fixtures: a TAB clef written <sign>tab</sign>
// is a TAB staff too; a file that is only a TAB part plays it; a TAB part an octave below the notation part
// is music of its own (as a bass doubling a piano's left hand) and keeps its part sound.
{
  const make = (name, title, from, edit) => {
    const file = join(out, name);
    writeFileSync(file, edit(readFileSync(fixture(from), "utf8")).replace(/<work-title>[^<]*<\/work-title>/, `<work-title>${title}</work-title>`));
    return file;
  };
  const lower = make("lowercase-tab.musicxml", "Lowercase TAB sign", "tetrachordo-tab.musicxml", (x) => x.replace(/<sign>TAB<\/sign>/g, "<sign>tab</sign>"));
  const only = make("tab-only.musicxml", "Only a TAB part", "trichordo-tab.musicxml",
    (x) => x.replace(/<score-part id="P1">[\s\S]*?<\/score-part>\s*/, "").replace(/<part id="P1">[\s\S]*?<\/part>\s*/, ""));
  const octave = make("octave-tab.musicxml", "TAB part an octave lower", "trichordo-tab.musicxml",
    (x) => x.replace(/<part id="P2">[\s\S]*?<\/part>/, (part) => part.replace(/<octave>(\d)<\/octave>/g, (_, n) => `<octave>${Number(n) - 1}</octave>`)));
  await openFile(lower, "Lowercase TAB sign");
  const lowerMixer = await mixerLabels();
  const lowerKinds = (await staves()).kinds;
  await openFile(only, "Only a TAB part");
  const onlyMixer = await mixerLabels();
  await openFile(octave, "TAB part an octave lower");
  const octaveMixer = await mixerLabels();
  // (The engraver draws a clef written "tab" as a staff of notes: kinds tells.)
  check("<sign>tab</sign>: the file's TAB staff plays nothing and has no part sound (only Bouzouki and Bass)",
    lowerMixer.length === 2 && !lowerMixer.some((l) => /TAB/i.test(l || "")), { mixer: lowerMixer, kinds: lowerKinds });
  check("A file that is only a TAB part opens, and that part plays (it has its part sound)", onlyMixer.length === 1, onlyMixer);
  check("A TAB part an octave below the notation part keeps playing, with its part sound", octaveMixer.length === 2 && octaveMixer.some((l) => /TAB/i.test(l || "")), octaveMixer);
  await shot("11b-octave-tab-part");
}

// 11c. A tune in thirds with Melody only. Beside the TAB the neck leaves out the lower notes as the TAB does;
// with no TAB on the page (off, or one the engraver could not take) they show, since they sound.
{
  const note = (name, chord = "") => `<note>${chord}<pitch><step>${name[0]}</step><octave>${name[1]}</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>`;
  const bars = [["D5", "B4", "E5", "C5", "F5", "D5", "G5", "E5"], ["A5", "F5", "G5", "E5", "F5", "D5", "D5", "B4"]];
  const file = join(out, "thirds.musicxml");
  writeFileSync(file, `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1"><work><work-title>Thirds</work-title></work><part-list><score-part id="P1"><part-name>Bouzouki</part-name></score-part></part-list><part id="P1">${bars.map((bar, i) =>
    `<measure number="${i + 1}">${i ? "" : "<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>"}${bar.map((name, k) => note(name, k % 2 ? "<chord/>" : "")).join("")}</measure>`).join("")}</part></score-partwise>`);
  await openFile(file, "Thirds");
  await neckView("tetrachordo");
  await openOptions();
  await pick("melodyOnly", undefined, "^Melody only on");
  await closeOptions();
  const lit = async () => ({ neck: (await neckLit()).split(" ").filter(Boolean), tabnotes: (await tabState()).tabnotes });
  const beside = await lit();
  const toggle = async (announcement) => {
    await clearToasts();
    await page.click("#tab-toggle");
    await untilToast(announcement);
    return lit();
  };
  const off = await toggle("^TAB off$");
  await page.evaluate(() => {
    const parse = DOMParser.prototype.parseFromString;
    window.__parse = parse;
    DOMParser.prototype.parseFromString = function (text, type) {
      if (/<sign>TAB<\/sign>/.test(text)) throw new Error("refused for this check");
      return parse.call(this, text, type);
    };
  });
  const refused = await toggle("TAB could not be drawn");
  await page.evaluate(() => { DOMParser.prototype.parseFromString = window.__parse; });
  await toggle("^TAB off$");
  const again = await toggle("^4-course TAB");
  await openOptions();
  await pick("melodyOnly", undefined, "^Melody only off");
  await closeOptions();
  const all = await lit();
  await neckView("off");
  check("Melody only: the neck leaves out what the TAB on the page leaves out, and shows it when no TAB is there (off, or not drawable)",
    beside.neck.length === 1 && beside.tabnotes === 8 && again.neck.join() === beside.neck.join() && again.tabnotes === 8 &&
      [off, refused].every((s) => s.tabnotes === 0 && s.neck.length === 2 && s.neck.includes(beside.neck[0])) && all.neck.length === 2,
    { beside, off, refused, again, all });
}

// 11d. A low tune with a repeat, a grace note and a rest, for which the two TABs differ: each neck lights its
// own TAB's places, whichever TAB is on the page, both times round, and the grace note (which the engraver
// draws apart from the other TAB notes) beside them. After the rest the TAB has a D4 that the neck would not
// put there by itself.
{
  const note = (name) => {
    if (name === "rest") return "<note><rest/><duration>1</duration><voice>1</voice><type>quarter</type></note>";
    const grace = name.startsWith("grace ");
    const [step, octave] = name.slice(-2);
    return `<note>${grace ? "<grace/>" : ""}<pitch><step>${step}</step><octave>${octave}</octave></pitch>${grace ? "" : "<duration>1</duration>"}<voice>1</voice><type>${grace ? "eighth" : "quarter"}</type></note>`;
  };
  const bars = [["E3", "G3", "C4", "B3"], ["A3", "grace B3", "E4", "G3", "F3"], ["rest", "D4", "C4", "E3"]];
  const file = join(out, "low-round.musicxml");
  writeFileSync(file, `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1"><work><work-title>Low round</work-title></work><part-list><score-part id="P1"><part-name>Bouzouki</part-name></score-part></part-list><part id="P1">${bars.map((bar, i) =>
    `<measure number="${i + 1}">${i ? "" : "<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>"}${bar.map(note).join("")}${
      i === 1 ? '<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"/></barline>' : ""}</measure>`).join("")}</part></score-partwise>`);
  await openFile(file, "Low round");
  const tabs = {};
  const tours = [];
  for (const [instrument, name] of [["tetrachordo", "4"], ["trichordo", "3"]]) {
    await openOptions();
    await pick("instrument", instrument, `^${name}-course TAB`);
    await closeOptions();
    tabs[instrument] = await engravedTab();
    for (const view of ["tetrachordo", "trichordo"]) {
      await neckView(view);
      tours.push({ page: instrument, view, neck: await neckTour(21) });
    }
  }
  await neckView("off");
  await openOptions();
  await pick("instrument", "tetrachordo", "^4-course TAB");
  await closeOptions();
  const wrong = tours.flatMap(({ page: onPage, view, neck }) => {
    const tab = tabs[view];
    const round = [...tab.slice(0, 5), "2:2", ...tab.slice(5, 8)];
    const differences = differ([...round, ...round, ...tab.slice(8)], neck);
    return differences.length ? [{ onPage, view, differences }] : [];
  });
  check("A repeat, a grace note and a rest, where the two TABs differ: each neck keeps its own TAB's places, whichever is on the page",
    [tabs.tetrachordo, tabs.trichordo].every((tab) => tab.length === 11 && tab[8] === "2:5") && differ(tabs.tetrachordo, tabs.trichordo).length > 2 && !wrong.length, { ...tabs, wrong });
}

// 12. A long score (224 measures): the switch shows its new state before the page gets busy drawing,
// and a toast says the TAB is being drawn.
{
  const file = join(out, "long-score.musicxml");
  writeFileSync(file, longScore("A long score"));
  const t0 = Date.now();
  await page.setInputFiles("#file", file);
  await page.waitForFunction(() => document.querySelector("#song")?.textContent.includes("A long score"), null, { timeout: 60000 }).catch(() => {});
  await page.waitForFunction(() => document.querySelectorAll("#paper g.vf-tabnote").length > 0, null, { timeout: 60000 }).catch(() => {});
  report.timings.openLongScoreWithTabMs = Date.now() - t0;
  await page.waitForTimeout(800);
  const measures = await page.evaluate(() => document.querySelectorAll(".engraving-measure").length);
  // Presses the switch and times the first frame after the press and the redraw.
  const flip = (expected, note, announcement) => page.evaluate(async ([expected, note, announcement]) => {
    window.__toasts = [];
    const toggle = document.querySelector("#tab-toggle");
    const t0 = performance.now();
    const frame = new Promise((resolve) => requestAnimationFrame(() => resolve({ ms: Math.round(performance.now() - t0), pressed: toggle.getAttribute("aria-pressed"), toast: document.querySelector("#toast").textContent })));
    toggle.click();
    const first = await frame;
    await new Promise((resolve) => {
      const done = () => (window.__toasts.some((s) => new RegExp(announcement).test(s)) || performance.now() - t0 > 30000 ? resolve() : setTimeout(done, 20));
      done();
    });
    return { first, drawnMs: Math.round(performance.now() - t0), toasts: window.__toasts.slice(), tabnotes: document.querySelectorAll("#paper g.vf-tabnote").length, expected, note };
  }, [expected, note, announcement]);
  const off = await flip("false", "Removing the TAB…", "^TAB off$");
  await page.waitForTimeout(500);
  const on = await flip("true", "Drawing the TAB…", "^4-course TAB");
  report.timings.longScore = { measures, off, on };
  for (const r of [off, on]) {
    check(`Long score (${measures} measures), TAB ${r.expected === "true" ? "on" : "off"}: the switch is drawn pressed=${r.expected} within a frame or two, the toast says "${r.note}"`,
      r.first.ms < 250 && r.first.pressed === r.expected && r.first.toast === r.note && r.toasts[0] === r.note && r.toasts.length >= 2 && (r.expected === "true" ? r.tabnotes > 0 : r.tabnotes === 0),
      { firstFrame: r.first, drawnMs: r.drawnMs, toasts: r.toasts, tabnotes: r.tabnotes });
  }
  await shot("12-long-score");
}

// 13. Without the Popover API (Android System WebView before 114) the caret shows the options in the app's
// dialog: the same choices, and Escape closes it.
{
  await page.context().addInitScript(() => {
    for (const name of ["showPopover", "hidePopover", "togglePopover"]) delete HTMLElement.prototype[name];
  });
  await page.reload();
  await page.waitForSelector(".engraving-measure", { timeout: 60000 });
  await page.waitForFunction(() => document.querySelectorAll("#paper g.vf-tabnote").length > 0, null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(800);
  await watchToasts();
  const caret = await page.evaluate(() => ({ api: "showPopover" in HTMLElement.prototype, target: document.querySelector("#tab-options-btn").getAttribute("popovertarget"), haspopup: document.querySelector("#tab-options-btn").getAttribute("aria-haspopup") }));
  await page.click("#tab-options-btn");
  await page.waitForSelector("#dialog[open] .tab-pop-body", { timeout: 10000 }).catch(() => {});
  const shown = await page.evaluate(() => ({ title: document.querySelector("#dialog-title")?.textContent, choices: document.querySelectorAll("#dialog [data-tab-option]").length }));
  await shot("13-options-in-dialog");
  await page.click("#dialog [data-tab-option='instrument'][data-value='trichordo']");
  await page.waitForFunction(() => document.querySelector("#tab-status")?.textContent !== "Drawing the TAB…", null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(300);
  const picked = await page.evaluate(() => ({
    pressed: document.querySelector("#dialog [data-tab-option='instrument'][data-value='trichordo']")?.getAttribute("aria-pressed"),
    labels: [...document.querySelectorAll("#paper svg text")].map((t) => t.textContent.trim()).filter((t) => /^Bouzouki TAB/.test(t)),
  }));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const closed = await page.evaluate(() => !document.querySelector("#dialog").open);
  check("No Popover API: the caret opens the options in the app's dialog, a pick redraws the TAB, Escape closes it",
    !caret.api && caret.target === null && caret.haspopup === "dialog" && shown.title === "TAB options" && shown.choices === 8 && picked.pressed === "true" && picked.labels.includes("Bouzouki TAB (D A D)") && closed,
    { caret, shown, picked, closed });
}

check("No page errors", report.errors.length === 0, report.errors.slice(0, 5));
save();
clearTimeout(hard);
const failed = report.checks.filter((c) => !c.pass);
console.log(`\n${report.checks.length - failed.length}/${report.checks.length} checks passed; ${report.errors.length} page errors`);
await app.close();
process.exit(failed.length ? 1 : 0);
