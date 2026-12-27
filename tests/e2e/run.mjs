// Runs the end-to-end suites on the built app, a few at a time, with every window hidden and muted and
// Chromium's fake microphone in place of the real one.
//   npm run e2e                        builds the app, then runs every suite, about 15 minutes
//   npm run e2e -- keys sync:mobile    only these: a suite's name runs all its sizes, name:size only one
// --out=<folder> keeps logs, screenshots and reports there (default: <temp>/openstand-e2e), and
// --at-once=<number> says how many run side by side (default: 3). Suites that look at YouTube need the
// network, and a slow or busy YouTube can fail them: run such a suite again on its own before looking
// for the mistake in the app. Exits 1 when a check fails.
import { spawn } from "node:child_process";
import { closeSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
// Downloads Electron's program if it isn't here yet: once, before the suites start side by side.
import "electron";
import { hiddenAppDir } from "./hidden-launch.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const BOTH = ["desktop", "mobile"];
// The sizes each suite takes; the last four go through their own.
const SUITES = {
  app: BOTH,
  sources: BOTH,
  deck: BOTH,
  keys: BOTH,
  links: BOTH,
  sessions: BOTH,
  sync: BOTH,
  tab: BOTH,
  timeline: BOTH,
  tone: BOTH,
  look: [""],
  repeats: [""],
  strobe: [""],
  tuner: [""],
};

const args = process.argv.slice(2);
const option = (name, fallback) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) || fallback;
const out = resolve(option("out", join(tmpdir(), "openstand-e2e")));
const atOnce = Number(option("at-once", 3));
const asked = args.filter((arg) => !arg.startsWith("--"));
const jobs = (asked.length ? asked : Object.keys(SUITES)).flatMap((name) => {
  const [suite, size] = name.split(":");
  const sizes = SUITES[suite];
  if (!sizes || (size && !sizes.includes(size))) {
    console.error(`No suite "${name}". There are: ${Object.keys(SUITES).join(", ")} (add :desktop or :mobile to the first ten).`);
    process.exit(2);
  }
  return (size ? [size] : sizes).map((each) => ({ suite, size: each, name: each ? `${suite}-${each}` : suite }));
});

mkdirSync(out, { recursive: true });
// The app suite starts whatever folder APP_DIR names; the others hide their windows themselves. So it gets
// a folder that hides the windows and then starts the app: this one, or the one APP_DIR names for all of them.
const hidden = hiddenAppDir(join(out, "hidden-app"), process.env.APP_DIR || undefined);
let failed = 0;

async function run({ suite, size, name }) {
  const started = Date.now();
  const logFile = join(out, name + ".log");
  const log = openSync(logFile, "w");
  const code = await new Promise((done) => {
    const child = spawn(process.execPath, [join(here, suite + ".e2e.mjs"), ...(size ? [size] : []), join(out, name)], {
      cwd: resolve(here, "..", ".."),
      env: suite === "app" ? { ...process.env, APP_DIR: hidden } : process.env,
      stdio: ["ignore", log, log],
    });
    child.on("error", () => done(-1));
    child.on("exit", (exitCode, signal) => done(exitCode ?? signal));
  });
  closeSync(log);
  const lines = readFileSync(logFile, "utf8").split(/\r?\n/);
  // A suite that ended without its summary line did not finish, whatever its exit code says.
  const summary = lines.findLast((line) => /^\d+\/\d+ checks passed/.test(line));
  const passed = code === 0 && summary;
  if (!passed) failed++;
  console.log(`${passed ? "✓" : "✗"} ${name}: ${summary ?? `stopped early (exit code ${code})`}, ${Math.round((Date.now() - started) / 1000)} s`);
  for (const line of lines.filter((text) => /^(FAIL|SKIP)/.test(text))) console.log("    " + line.slice(0, 600));
}

const next = async () => {
  for (let job; (job = jobs.shift()); ) await run(job);
};
await Promise.all(Array.from({ length: Math.max(1, atOnce || 1) }, next));
console.log(failed ? `${failed} failed. Logs and screenshots: ${out}` : `All passed. Logs and screenshots: ${out}`);
process.exit(failed ? 1 : 0);
