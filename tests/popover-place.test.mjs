import test from 'node:test';
import assert from 'node:assert/strict';
import { placePopover } from '../src/popover-place.js';

const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
const phone = { width: 390, height: 844 };

test('a deck popover opens centred above its button', () => {
  // The gauge button on a phone's first control row; the speed presets are 186×54.
  const spot = placePopover(rect(176, 700, 32, 32), { width: 186, height: 54 }, phone);
  assert.deepEqual(spot, { left: 99, top: 638 });
});

test('it stays inside the viewport next to an edge', () => {
  const nearLeft = placePopover(rect(10, 700, 32, 32), { width: 200, height: 54 }, phone);
  assert.equal(nearLeft.left, 8);
  const nearRight = placePopover(rect(350, 700, 32, 32), { width: 200, height: 54 }, phone);
  assert.equal(nearRight.left, 390 - 200 - 8);
});

test('it flips below when there is no room above, and back when there is none below', () => {
  assert.equal(placePopover(rect(100, 20, 32, 32), { width: 120, height: 54 }, phone).top, 60);
  // The top bar's menu prefers below, but flips above near the bottom of a short window.
  assert.equal(placePopover(rect(300, 6, 32, 32), { width: 200, height: 180 }, phone, { side: 'below' }).top, 46);
  const short = { width: 844, height: 390 };
  assert.equal(placePopover(rect(300, 340, 32, 32), { width: 200, height: 180 }, short, { side: 'below' }).top, 152);
});

test('a popover taller than the viewport is pinned to the top margin', () => {
  const spot = placePopover(rect(100, 200, 32, 32), { width: 120, height: 900 }, phone);
  assert.equal(spot.top, 8);
});

test('a popover wider than the viewport is pinned to the left margin', () => {
  const spot = placePopover(rect(100, 700, 32, 32), { width: 500, height: 54 }, phone);
  assert.equal(spot.left, 8);
});
