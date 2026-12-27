import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// timeline.css keeps the rule style.css follows (tests/style-popover-fallback.test.mjs): an engine
// without the Popover API (Android System WebView before 114) drops every rule whose selector list
// holds :popover-open, so such a rule holds nothing else; and there the trainer's panel, which would
// otherwise show inline, is hidden (main.js opens it in the app's dialog instead).
const css = readFileSync(new URL("../src/styles/timeline.css", import.meta.url), "utf8");

function selectorLists(source) {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const lists = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "{") {
      const prelude = text.slice(start, i).trim();
      if (prelude && !prelude.startsWith("@")) lists.push(prelude);
      start = i + 1;
    } else if (ch === "}" || ch === ";") start = i + 1;
  }
  return lists;
}

function selectors(list) {
  const out = [];
  let depth = 0;
  let current = "";
  for (const ch of list) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(current.trim());
      current = "";
    } else current += ch;
  }
  out.push(current.trim());
  return out;
}

test("timeline.css has rules that use :popover-open (the check below is not vacuous)", () => {
  assert.ok(selectorLists(css).some((list) => list.includes(":popover-open")));
});

test("no timeline.css rule mixes :popover-open selectors with others", () => {
  const mixed = selectorLists(css)
    .map(selectors)
    .filter((list) => list.some((s) => s.includes(":popover-open")) && list.some((s) => !s.includes(":popover-open")));
  assert.deepEqual(mixed, []);
});

test("without the Popover API the trainer's panel is hidden (it opens in the dialog)", () => {
  assert.match(css, /@supports not selector\(:popover-open\)\s*\{\s*\.trainer-pop\s*\{\s*display:\s*none;/);
});

test("main.js loads timeline.css after foundation.css", () => {
  const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
  const foundation = main.indexOf('import "./styles/foundation.css";');
  const timeline = main.indexOf('import "./styles/timeline.css";');
  assert.ok(foundation >= 0 && timeline > foundation);
});
