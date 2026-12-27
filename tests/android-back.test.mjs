// Android's Back (PracticeActivity.java), read as text since it cannot run here: it asks the page first,
// and leaves the app only when the page had nothing to close. What the page closes is checked in
// tests/e2e/app.e2e.mjs and sync.e2e.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (path) => readFile(join(root, path), "utf8");

test("Android: Back closes what is open in the page, and leaves the app when nothing is", async () => {
  const java = await read("android/app/src/main/java/io/github/tommykmusic/openstand/PracticeActivity.java");
  assert.match(java, /@Override public void onBackPressed\(\) \{\s+web\.evaluateJavascript\("Boolean\(window\.openstandBack && window\.openstandBack\(\)\);", closed -> \{\s+if \(!"true"\.equals\(closed\)\) super\.onBackPressed\(\);\s+\}\);/);
  assert.match(await read("src/main.js"), /^window\.openstandBack = \(\) => \{/m);
  // Android calls onBackPressed only while the app has not opted in to its newer Back, which an app for
  // Android 16 (36) has without asking.
  assert.doesNotMatch(await read("android/app/src/main/AndroidManifest.xml"), /enableOnBackInvokedCallback/);
  assert.ok(Number(/targetSdk (\d+)/.exec(await read("android/app/build.gradle"))[1]) < 36);
});
