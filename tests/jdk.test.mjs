import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findJdk } from "./helpers/jdk.mjs";

test("macOS Java launchers alone are not a JDK, and a later compiler on PATH still works", (t) => {
  const home = mkdtempSync(join(tmpdir(), "openstand java "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const bin = join(home, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "java"), "");
  const runtimeOnly = () => home;
  assert.equal(findJdk(["/usr/bin"], "darwin", runtimeOnly), undefined);
  writeFileSync(join(bin, "javac"), "");
  assert.equal(findJdk(["/usr/bin", bin], "darwin", () => ""), bin);
  assert.equal(findJdk(["/usr/bin"], "darwin", () => home), bin);
});
