import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// An engine without the Popover API (Android System WebView before 114; the app's minSdk is 26)
// drops every style rule whose selector list contains :popover-open. Such a rule must therefore hold
// only :popover-open selectors, or rules that every engine needs (hiding the phone speaker button,
// the Exit focus button, the Tempo/Key labels) would be lost with it.
const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');

function selectorLists(source) {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const lists = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '{') {
      const prelude = text.slice(start, i).trim();
      if (prelude && !prelude.startsWith('@')) lists.push(prelude);
      start = i + 1;
    } else if (ch === '}' || ch === ';') {
      start = i + 1;
    }
  }
  return lists;
}

// Splits a selector list on its top-level commas (not the ones inside :is(), :not() or :has()).
function selectors(list) {
  const out = [];
  let depth = 0;
  let current = '';
  for (const ch of list) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(current.trim());
      current = '';
    } else current += ch;
  }
  out.push(current.trim());
  return out;
}

test('style.css has rules that use :popover-open (the check below is not vacuous)', () => {
  assert.ok(selectorLists(css).some((list) => list.includes(':popover-open')));
});

test('no rule mixes :popover-open selectors with selectors that do not need the Popover API', () => {
  const mixed = selectorLists(css)
    .map(selectors)
    .filter((list) => list.some((s) => s.includes(':popover-open')) && list.some((s) => !s.includes(':popover-open')));
  assert.deepEqual(mixed, []);
});

test('without the Popover API the deck hides the buttons that only open a popover', () => {
  const fallback = /@supports not selector\(:popover-open\)\s*\{[^}]*#volume-btn[^}]*\{\s*display:\s*none;/;
  assert.ok(fallback.test(css), 'an @supports not selector(:popover-open) block hides #volume-btn');
});
