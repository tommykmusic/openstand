// The Android half of the tuner's audio-route release (PracticeActivity.java), read as text since it
// cannot run here, in the style of tests/youtube-pitch-android.test.mjs: when the tuner lets the
// microphone go, OpenStand's communication device is given back, only for the page's own token, on the
// AudioManager WebView asked through, and again when the app stops.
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

test("Android: the tuner's let-go takes OpenStand's communication device back, only for the page's token", async () => {
  const page = await read("src/main.js");
  assert.match(page, /window\.openstandAndroid\?\.micReleased\?\.\(window\.__openstandBridgeToken \|\| ""\)/);
  assert.match(java, /@JavascriptInterface\s+public void micReleased\(final String token\) \{\s+if \(!bridgeToken\.equals\(token\)\) return;\s+releaseMicRoute\(\);\s+\}/);
  const release = method("releaseMicRoute");
  assert.match(release, /if \(Build\.VERSION\.SDK_INT < 31\) return;/);
  // The request belongs to the AudioManager WebView asked through: the application context's.
  assert.match(release, /\(AudioManager\) getApplicationContext\(\)\.getSystemService\(Context\.AUDIO_SERVICE\)/);
  assert.match(release, /audio\.clearCommunicationDevice\(\);/);
  assert.match(java, /@Override protected void onStop\(\) \{\s+super\.onStop\(\);\s+releaseMicRoute\(\);\s+\}/);
});
