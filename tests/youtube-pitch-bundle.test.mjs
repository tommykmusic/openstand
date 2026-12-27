// The scripts injected into YouTube's player (public/yt-pitch/*.js): built from the current sources, valid
// classic scripts, free of anything that turns strings into code or markup, and working as built.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import vm from "node:vm";
import { OUTPUT_DIR, TARGETS, buildYouTubePitchBundles, forbiddenIn } from "../scripts/build-yt-pitch.mjs";

const committed = async (file) => (await readFile(join(OUTPUT_DIR, file), "utf8")).replace(/\r\n/g, "\n");

test("the committed bundles match a fresh build of src/youtube-pitch/frame/", async () => {
  const { bundles, sourceHash } = await buildYouTubePitchBundles();
  assert.deepEqual(Object.keys(bundles), ["inject.electron.js", "inject.android.js"]);
  for (const [file, code] of Object.entries(bundles)) {
    const text = await committed(file);
    assert.ok(text === code, `public/yt-pitch/${file} is out of date: run npm run build:yt-pitch`);
    assert.match(text, new RegExp(`^// Source SHA-256: ${sourceHash}$`, "m"));
  }
});

test("each bundle is a classic script for its own app, with no imports, exports or string-to-code sinks", async () => {
  const parents = {
    "inject.electron.js": '{"parentOrigin":"openstand://practice","bufferSize":2048}',
    "inject.android.js": '{"parentOrigin":"https://appassets.androidplatform.net","bufferSize":4096}',
  };
  for (const file of Object.keys(TARGETS)) {
    const code = await committed(file);
    assert.doesNotThrow(() => new vm.Script(code, { filename: file }));
    assert.deepEqual(forbiddenIn(code), [], file);
    assert.doesNotMatch(code, /^\s*(?:import|export)\b/m);
    assert.ok(code.trimEnd().endsWith(`return installOpenStandPitch(window, ${parents[file]});\n})();`), file);
  }
});

test("the sink check finds what it looks for", () => {
  for (const code of [
    "eval(text)",
    "new Function('a', text)",
    "Function(text)()",
    "node.innerHTML = text",
    "node.outerHTML = text",
    "node.insertAdjacentHTML('beforeend', text)",
    "document.write(text)",
    "frame.srcdoc = text",
    "setTimeout('run()', 10)",
    "import('./more.js')",
    "location.href = 'javascript:void 0'",
    "new DOMParser()",
    "node.setHTMLUnsafe(text)",
  ]) {
    assert.notDeepEqual(forbiddenIn(code), [], code);
  }
  assert.deepEqual(forbiddenIn("setTimeout(() => run(), 10); typeof x === 'function'"), []);
});

// Just enough of a frame for the bundle to install, in its own realm as in a browser.
function frameRealm(parentOrigin) {
  const posted = [];
  const listeners = [];
  const window = {
    parent: { postMessage: (data, targetOrigin) => posted.push({ data: JSON.parse(JSON.stringify(data)), targetOrigin }) },
    location: { ancestorOrigins: [parentOrigin] },
    document: {},
    addEventListener: (type, listener, capture) => listeners.push({ type, listener, capture }),
  };
  const context = vm.createContext({ window, setTimeout, clearTimeout });
  const ping = () =>
    listeners
      .filter((l) => l.type === "message")
      .forEach(({ listener }) =>
        listener({ data: { openstandPitch: 1, cmd: "ping" }, origin: parentOrigin, source: window.parent, stopImmediatePropagation() {} }),
      );
  const send = (data) =>
    listeners
      .filter((l) => l.type === "message")
      .forEach(({ listener }) =>
        listener({ data: { openstandPitch: 1, ...data }, origin: parentOrigin, source: window.parent, stopImmediatePropagation() {} }),
      );
  return { context, window, posted, listeners, ping, send };
}

test("as built, each bundle installs under its own app page only, answers, and installs once", async () => {
  for (const [file, { parentOrigin }] of Object.entries(TARGETS)) {
    const code = await committed(file);
    const frame = frameRealm(parentOrigin);
    assert.equal(vm.runInContext(code, frame.context), true);
    assert.equal(vm.runInContext(code, frame.context), true, "a second injection");
    assert.equal(frame.listeners.length, 1);
    assert.equal(frame.listeners[0].capture, true);
    frame.ping();
    const dormant = { openstandPitch: 1, type: "status", state: "dormant", semitones: 0, cents: 0 };
    assert.deepEqual(frame.posted, [1, 2, 3].map(() => ({ data: dormant, targetOrigin: parentOrigin })));

    const other = Object.values(TARGETS).find((target) => target.parentOrigin !== parentOrigin).parentOrigin;
    const stranger = frameRealm(other);
    assert.equal(vm.runInContext(code, stranger.context), false, `${file} under ${other}`);
    assert.deepEqual([stranger.listeners, stranger.posted], [[], []]);
  }
});

test("as built, each bundle reads the tone (EQ and focus) in a set and reports it back", async () => {
  for (const [file, { parentOrigin }] of Object.entries(TARGETS)) {
    const code = await committed(file);
    assert.match(code, /^class ToneChain {$/m, `${file} carries the tone chain`);
    const frame = frameRealm(parentOrigin);
    // A player page with no <video> yet: the frame waits for one, holding the wanted key and tone.
    Object.assign(frame.window.document, { addEventListener() {}, getElementById: () => null, querySelector: () => null });
    frame.window.MutationObserver = class {
      observe() {}
      disconnect() {}
    };
    vm.runInContext(code, frame.context);
    frame.send({ cmd: "set", semitones: 0, cents: 0, eq: { bass: 4, treble: -30 }, focus: "bouzouki" });
    assert.deepEqual(frame.posted.at(-1).data, {
      openstandPitch: 1,
      type: "status",
      state: "bypassed",
      reason: "no-video",
      semitones: 0,
      cents: 0,
      eq: { bass: 4, mid: 0, treble: -12 },
      focus: "bouzouki",
    });
    frame.send({ cmd: "set", semitones: 0, cents: 0 });
    assert.deepEqual(frame.posted.at(-1).data, { openstandPitch: 1, type: "status", state: "dormant", semitones: 0, cents: 0 });
  }
});
