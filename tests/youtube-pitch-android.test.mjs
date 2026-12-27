// The Android app's half of YouTube key change (PracticeActivity.java), read as text since it cannot run
// here (javac checks that it compiles): what it shares with src/youtube-pitch.js and the build, and that
// the controller is registered only while the page's switch says on.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (path) => readFile(join(root, path), "utf8");
const java = await read("android/app/src/main/java/io/github/tommykmusic/openstand/PracticeActivity.java");

// The body of a Java method: from its declaration to the closing brace at the same indent.
function method(name) {
  const start = java.search(new RegExp(`^ {4}private \\w+ ${name}\\(`, "m"));
  assert.ok(start >= 0, `${name} is there`);
  return java.slice(start, java.indexOf("\n    }\n", start) + 6);
}

test("Android: the page's switch is an object in OpenStand's own page, heard from its top frame only", async () => {
  const client = await read("src/youtube-pitch.js");
  assert.match(client, /win\.openstandYouTubeKey\.postMessage\(on \? "on" : "off"\)/);
  const prepare = method("prepareYouTubePitch");
  assert.match(prepare, /addWebMessageListener\(web, "openstandYouTubeKey",\s+java\.util\.Collections\.singleton\("https:\/\/" \+ HOST\),/);
  assert.match(prepare, /if \(isMainFrame && message\.getType\(\) == WebMessageCompat\.TYPE_STRING\)\s+switchYouTubePitch\("on"\.equals\(message\.getData\(\)\)\);/);
  assert.match(prepare, /WebViewFeature\.WEB_MESSAGE_LISTENER/);
  // The object exists from the page's first script only if the listener is added before the page loads.
  assert.ok(java.indexOf("ytPitchProblem = prepareYouTubePitch();") < java.indexOf("web.loadUrl(HOME);"));
});

test("Android: the controller is registered by the switch alone, and taken away when it goes off", async () => {
  const { TARGETS } = await import("../scripts/build-yt-pitch.mjs");
  assert.ok("inject.android.js" in TARGETS);
  assert.match(method("prepareYouTubePitch"), /getAssets\(\)\.open\("yt-pitch\/inject\.android\.js"\)/);
  assert.equal(java.match(/addDocumentStartJavaScript\(/g)?.length, 1, "one registration, in the switch");
  // Declared once and called once, from the page's messages: never at startup.
  assert.equal(java.match(/switchYouTubePitch\(/g)?.length, 2);
  const switchBody = method("switchYouTubePitch");
  assert.match(switchBody, /\} else if \(ytPitchHandler == null\) \{[\s\S]*addDocumentStartJavaScript\(web, ytPitchScript,/);
  assert.match(switchBody, /if \(!on\) \{\s+if \(ytPitchHandler != null\) ytPitchHandler\.remove\(\);\s+ytPitchHandler = null;/);
  assert.match(switchBody, /java\.util\.Collections\.singleton\("https:\/\/www\.youtube-nocookie\.com"\)/);
});
