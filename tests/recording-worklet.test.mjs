// What ships with the Recording engine: the committed worklet bundle must be exactly what
// `npm run build:worklet` makes from the current sources, with a header that names them and their hash; its
// licence must be beside it and in the app's licence notices; and the page's CSP must let it compile
// WebAssembly without allowing eval.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { WORKLET_FILE, buildStretchWorklet, hashSources } from "../scripts/build-stretch-worklet.mjs";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");
const lf = (text) => text.replace(/\r\n/g, "\n"); // a Windows checkout may have CRLF line ends

test("the committed worklet is what npm run build:worklet makes from the current sources", async () => {
  const committed = lf(await readFile(WORKLET_FILE, "utf8"));
  const { code, sourceHash, sources } = await buildStretchWorklet();
  assert.ok(committed === lf(code), "public/worklets/stretch/stretch-worklet.js is out of date: run npm run build:worklet");
  assert.deepEqual(sources, [
    "src/audio/worklet/register-hook.js",
    "node_modules/signalsmith-stretch/SignalsmithStretch.mjs",
    "src/audio/worklet/stretch-window.js",
    "src/audio/worklet/stretch-worklet.js",
  ]);
  assert.match(committed, new RegExp(`^// Source SHA-256: ${sourceHash}$`, "m"));
});

test("the worklet's header names its sources and their hash, and the file has no imports or exports", async () => {
  const committed = lf(await readFile(WORKLET_FILE, "utf8"));
  const header = committed.slice(0, committed.indexOf("\n// src/"));
  const listed = [...header.matchAll(/^\/\/ {3}(\S+)$/gm)].map((match) => fileURLToPath(new URL(match[1], root)));
  const [, hash] = header.match(/^\/\/ Source SHA-256: ([0-9a-f]{64})$/m);
  assert.equal(await hashSources(listed), hash);
  assert.match(header, /^\/\/ signalsmith-stretch 1\.3\.2: MIT licence, see LICENSE-signalsmith-stretch\.txt beside this file\.$/m);
  // One file that runs as it is: static imports in worklets are not supported everywhere.
  assert.doesNotMatch(committed, /^\s*(import|export)\b/m);
});

test("signalsmith-stretch's licence ships beside the worklet and in the app's licence notices", async () => {
  const pkg = JSON.parse(await read("node_modules/signalsmith-stretch/package.json"));
  const licence = await read("public/worklets/stretch/LICENSE-signalsmith-stretch.txt");
  assert.equal(pkg.license, "MIT");
  assert.match(licence, /^MIT License$/m);
  assert.match(licence, new RegExp(`^Copyright \\(c\\) ${pkg.author}$`, "m"), "the copyright line names the author the package states");
  assert.match(licence, new RegExp(`^signalsmith-stretch ${pkg.version.replace(/\./g, "\\.")}:`));

  const { default: config } = await import("../vite.config.mjs");
  const plugin = config.plugins.find((p) => p.name === "bundle-licenses");
  let notices;
  await plugin.generateBundle.call({ emitFile: (file) => (notices = file) }, {}, {});
  assert.equal(notices.fileName, "open-source-licenses.txt");
  assert.ok(notices.source.includes("signalsmith-stretch\n\n" + licence), "the override is read in place of the missing package file");
});

test("the page's CSP lets the worklet compile WebAssembly without allowing eval or blob: scripts", async () => {
  const html = await read("index.html");
  const [, policy] = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
  const directive = (name) => policy.split(";").map((d) => d.trim().split(/\s+/)).find(([key]) => key === name)?.slice(1) ?? [];
  const scripts = directive("script-src");
  assert.ok(scripts.includes("'self'"), "the worklet loads from the app itself");
  assert.ok(scripts.includes("'wasm-unsafe-eval'"));
  assert.ok(!scripts.includes("'unsafe-eval'"));
  assert.ok(!scripts.includes("blob:"));
  assert.ok(directive("media-src").includes("blob:"), "the length probe and the <audio> player read files through blob: URLs");
});
