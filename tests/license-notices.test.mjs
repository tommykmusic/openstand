// What the app holds by other people comes with their notices: open-source-licenses.txt, which the build makes
// (vite.config.mjs), and sounds/CREDITS.txt. Both are in the packages and open from the practice guide.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import config from "../vite.config.mjs";

const at = (path) => new URL(`../${path}`, import.meta.url);
const read = (path) => readFileSync(at(path), "utf8").replaceAll("\r\n", "\n").trim();
const { packages } = JSON.parse(read("package-lock.json"));

// Not in the app: declarations for TypeScript, and the streams that jszip only has under Node.js.
const LEFT_OUT = ["@types/vexflow", "readable-stream"];

function packagesInTheApp(from = packages[""], found = new Set()) {
  for (const name of Object.keys(from.dependencies ?? {})) {
    if (found.has(name) || LEFT_OUT.includes(name)) continue;
    found.add(name);
    packagesInTheApp(packages[`node_modules/${name}`], found);
  }
  return [...found].sort();
}

function licenseOf(name) {
  const file = readdirSync(at(`node_modules/${name}/`)).find((entry) => /^licen[cs]e/i.test(entry));
  if (file) return read(`node_modules/${name}/${file}`);
  // A package without a licence file of its own: its notice is kept beside the copy of it in public/.
  return read(`public/worklets/stretch/LICENSE-${name}.txt`);
}

async function builtNotices() {
  const { generateBundle } = config.plugins.find(({ name }) => name === "bundle-licenses");
  let asset;
  await generateBundle.call({ emitFile: (file) => (asset = file), error: assert.fail }, {}, {});
  assert.equal(asset.fileName, "open-source-licenses.txt");
  return asset.source.replaceAll("\r\n", "\n");
}

test("the notices hold OpenStand's own licence and that of every package in the app", async () => {
  const notices = await builtNotices();
  assert.ok(notices.startsWith(`OpenStand\n\n${read("LICENSE")}`));
  const names = packagesInTheApp();
  for (const name of ["opensheetmusicdisplay", "vexflow", "jszip", "pako", "immediate", "lucide"]) assert.ok(names.includes(name), name);
  for (const name of names) assert.ok(notices.includes(`${name}\n\n${licenseOf(name)}`), `no notice for ${name}`);
  assert.ok(notices.trimEnd().endsWith(read("licenses/android-libraries.txt")));
});

test("the build stops at a package that has no notice", async () => {
  const { generateBundle } = config.plugins.find(({ name }) => name === "bundle-licenses");
  const build = (...moduleIds) =>
    generateBundle.call(
      { emitFile() {}, error(message) { throw new Error(message); } },
      {},
      { "assets/index.js": { moduleIds }, "assets/index.css": {} },
    );
  await build("C:\\openstand\\node_modules\\fflate\\esm\\browser.js", "/openstand/node_modules/lucide/dist/lucide.js", "/openstand/src/main.js", "\0vite/preload-helper.js");
  await assert.rejects(build("/openstand/node_modules/left-pad/index.js"), /^Error: left-pad is new in the app/);
  await assert.rejects(build("C:\\openstand\\node_modules\\@scope\\thing\\index.js"), /^Error: @scope\/thing is new in the app/);
});

test("the sound credits name every instrument that has recordings", () => {
  const credits = read("public/sounds/CREDITS.txt").toLowerCase();
  const recordings = readdirSync(at("public/sounds/")).filter((name) => name !== "CREDITS.txt");
  assert.ok(recordings.length >= 8);
  for (const file of recordings) assert.match(credits, new RegExp(`\\b${file.replace(/\..*/, "")}\\b`), file);
});
