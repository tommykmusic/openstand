// End-to-end check of the app's look (Settings: System, Light, Dark; src/look.js, desktop/look.mjs) in
// the built app.
// - A first start has no choice: the app looks as this computer is set, and Settings says so.
// - Light and Dark, by mouse and by arrow keys: the page, its waveform, the window's background, and
//   what Windows colours by nativeTheme (title bar, menus) change together, the parts that keep one look
//   (the score's paper, the neck, the tuner's meter) stay, and the choice is there after a restart.
// - System again: nothing stays saved, and the app changes when the system does (its change is emulated).
// - Settings on a phone's screen, in the More menu.
// After `npm run build`:
//   node tests/e2e/look.e2e.mjs [outDir]
// APP_DIR may point at another app folder holding dist/ and desktop/. Electron's window is hidden and
// muted (tests/e2e/hidden-app.mjs); its profile, screenshots and report.json go to outDir. No network.
// This computer's own dark or light setting is read, never changed. Exits 1 when a check fails.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { hiddenAppDir } from "./hidden-launch.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const project = resolve(process.env.APP_DIR || root);
const require = createRequire(join(root, "package.json"));
const { _electron } = require("playwright-core");
const electronPath = require("electron");

const out = resolve(process.argv[2] || join(tmpdir(), "openstand-look"));
mkdirSync(out, { recursive: true });
const report = { checks: [], errors: [] };
const check = (name, pass, detail = "") => {
  report.checks.push({ name, pass: Boolean(pass), detail });
  console.log((pass ? "PASS " : "FAIL ") + name + (detail !== "" ? "  — " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : ""));
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const appFolder = hiddenAppDir(join(out, "app"), project);
const profile = mkdtempSync(join(out, "profile-"));
const lookFile = join(profile, "look.txt");
let app;
let page;
const pageErrors = [];
let finished = false;
async function close() {
  const child = app.process();
  await Promise.race([app.close().catch(() => {}), sleep(10000)]);
  if (child.exitCode === null) child.kill();
}
async function finish(code) {
  if (finished) return;
  finished = true;
  writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));
  const failed = report.checks.filter((c) => !c.pass);
  console.log(`\n${report.checks.length - failed.length}/${report.checks.length} checks passed; ${pageErrors.length} page errors`);
  for (const e of pageErrors.slice(0, 10)) console.log("  " + e);
  if (app) await close();
  process.exit(code ?? (failed.length || pageErrors.length ? 1 : 0));
}
setTimeout(() => {
  check("The run finished in time", false);
  void finish(1);
}, 4 * 60 * 1000).unref();
process.on("unhandledRejection", (error) => {
  check("The run itself raised no error", false, String(error?.stack || error));
  void finish(1);
});

async function start() {
  app = await _electron.launch({
    executablePath: electronPath,
    args: [appFolder, "--user-data-dir=" + profile, "--autoplay-policy=no-user-gesture-required"],
    cwd: project,
    timeout: 60000,
    colorScheme: null, // the system's own, not Playwright's
  });
  page = await app.firstWindow();
  page.on("console", (m) => {
    if (m.type() === "error" && !/Permissions policy violation/.test(m.text())) report.errors.push("[console] " + m.text());
  });
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForSelector(".engraving-measure", { timeout: 60000 });
  await page.waitForTimeout(300);
}

const BACKGROUND = { light: "rgb(249, 248, 246)", dark: "rgb(34, 40, 49)" };
const hex = (rgb) => "#" + rgb.match(/\d+/g).map((n) => Number(n).toString(16).padStart(2, "0")).join("");
// What shows: in the page, and around it in the main process.
async function state() {
  const inPage = await page.evaluate(() => {
    const colour = (selector, name = "backgroundColor") => {
      const found = document.querySelector(selector);
      return found ? getComputedStyle(found)[name] : null;
    };
    const wave = document.querySelector("#waveform");
    const pixels = wave.getContext("2d").getImageData(0, 0, wave.width, wave.height).data;
    const drawn = new Map();
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] === 255) drawn.set(pixels.slice(i, i + 3).join(), (drawn.get(pixels.slice(i, i + 3).join()) || 0) + 1);
    }
    return {
      look: document.documentElement.dataset.look,
      prefersDark: matchMedia("(prefers-color-scheme: dark)").matches,
      saved: localStorage.getItem("openstand-look"),
      page: colour("body"),
      deck: colour(".practice-deck"),
      text: colour("body", "color"),
      paper: colour(".engraving-page"),
      neck: colour(".string-label"),
      meter: colour(".tuner-meter"),
      wave: [...drawn].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "",
      theme: document.querySelector('meta[name="theme-color"]').content,
    };
  });
  const around = await app.evaluate(({ BrowserWindow, nativeTheme }) => ({
    source: nativeTheme.themeSource,
    dark: nativeTheme.shouldUseDarkColors,
    window: BrowserWindow.getAllWindows()[0].getBackgroundColor().toLowerCase(),
  }));
  return { ...inPage, ...around, file: existsSync(lookFile) ? readFileSync(lookFile, "utf8").trim() : null };
}
const shows = (s, look) =>
  s.look === look && s.page === BACKGROUND[look] && s.theme === hex(BACKGROUND[look]) && s.window === hex(BACKGROUND[look]) && s.dark === (look === "dark") && s.prefersDark === s.dark;
const settings = () =>
  page.evaluate(() => ({
    open: document.querySelector("#dialog").open,
    title: document.querySelector("#dialog-title")?.textContent.trim() ?? document.querySelector("#dialog h2")?.textContent.trim(),
    chosen: document.querySelector('input[name="look"]:checked')?.value,
    names: [...document.querySelectorAll('input[name="look"]')].map((input) => input.labels[0].textContent.trim()),
    note: document.querySelector("#look-note")?.textContent,
    group: document.querySelector(".look-setting legend")?.textContent,
  }));

await start();
const own = (await app.evaluate(({ nativeTheme }) => nativeTheme.shouldUseDarkColors)) ? "dark" : "light"; // this computer's
const other = own === "dark" ? "light" : "dark";
let s = await state();
check("A first start: no choice saved, and the app looks as this computer is set", shows(s, own) && s.source === "system" && s.saved === null && s.file === null, s);
await page.click("#settings-btn");
let panel = await settings();
check("Settings has System, Light and Dark, System chosen, and says what this device is set to",
  panel.open && panel.title === "Settings" && panel.group === "Appearance" && panel.names.join() === "System,Light,Dark" && panel.chosen === "system" && panel.note === `Follows this device’s own setting, which is ${own} now.`, panel);

const waves = {};
const kept = {};
await page.selectOption("#inst-view", "tetrachordo").catch(() => {});
for (const look of ["light", "dark"]) {
  await page.click(`.look-choice:has(input[value="${look}"])`);
  await page.waitForTimeout(400);
  s = await state();
  panel = await settings();
  waves[look] = s.wave;
  kept[look] = [s.paper, s.neck].join(" ");
  check(`${look}: the page, the window and Windows' own parts change together, and it is saved`, shows(s, look) && s.source === look && s.saved === look && s.file === look, s);
  check(`${look}: Settings stays open and says so`, panel.open && panel.chosen === look && panel.note === `Always ${look}, whatever this device is set to.`, panel);
  await page.screenshot({ path: join(out, `settings-${look}.png`) });
}
check("The waveform is drawn in each look's own colour", waves.light && waves.dark && waves.light !== waves.dark, waves);
check("The score's paper and the instrument's neck keep one look", kept.light === kept.dark, kept);

await page.focus('input[value="dark"]');
await page.keyboard.press("ArrowUp");
await page.waitForTimeout(300);
s = await state();
check("An arrow key goes to the next choice", shows(s, "light") && s.saved === "light", s);
await page.keyboard.press("Escape");
await page.click("#tuner-btn");
await page.waitForSelector(".tuner-meter");
s = await state();
check("The tuner's meter is dark in the light look", s.meter === "rgb(26, 32, 40)" && s.look === "light", s.meter);
await page.keyboard.press("Escape");

// The one this computer is not set to, so a restart that forgot it would show.
await page.click("#settings-btn");
await page.click(`.look-choice:has(input[value="${other}"])`);
await page.waitForTimeout(300);
await close();
await start();
s = await state();
check(`After a restart the app is still ${other}, on a computer set to ${own}`, shows(s, other) && s.source === other && s.saved === other, s);
await page.emulateMedia({ colorScheme: own });
await page.waitForTimeout(200);
s = await state();
check("A chosen look stays when the system changes", s.look === other && s.page === BACKGROUND[other], [s.look, s.page]);
await page.emulateMedia({ colorScheme: null });

await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(300);
await page.click("#more-btn");
await page.click("#settings-btn");
const phone = await page.evaluate(() => {
  const boxes = [...document.querySelectorAll(".look-choice")].map((label) => label.getBoundingClientRect());
  return { tall: Math.min(...boxes.map((box) => box.height)), inside: boxes.every((box) => box.left >= 0 && box.right <= innerWidth), under: boxes.every((box, i) => !i || box.top >= boxes[i - 1].bottom) };
});
check("A phone reaches Settings in the More menu: the three under each other, tall enough for a finger", phone.tall >= 44 && phone.inside && phone.under, phone);
await page.screenshot({ path: join(out, "settings-phone.png") });
await page.click('.look-choice:has(input[value="system"])');
await page.waitForTimeout(400);
s = await state();
panel = await settings();
check("System again: the computer's look, and nothing stays saved", shows(s, own) && s.source === "system" && s.saved === null && s.file === null, s);
check("…and Settings says what it is", panel.note === `Follows this device’s own setting, which is ${own} now.`, panel.note);
await page.emulateMedia({ colorScheme: other });
await page.waitForTimeout(300);
const turned = [await page.evaluate(() => document.documentElement.dataset.look), (await settings()).note, (await state()).wave];
check("When the system changes, the app changes with it, and so does the line in Settings",
  turned[0] === other && turned[1] === `Follows this device’s own setting, which is ${other} now.` && turned[2] === waves[other], turned);
await page.emulateMedia({ colorScheme: null });

check("No page errors", pageErrors.length === 0, pageErrors.slice(0, 3));
await finish();
