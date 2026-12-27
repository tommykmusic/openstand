// Score view helpers (zoom, scrolling to the cursor) and what "Restore score defaults" brings
// back, as pure functions (restorePracticeDefaults applies them to a Transport).

// Where the score should scroll so the cursor shows after a jump, or null when it already shows.
// Everything is in viewport pixels: the score's visible box (viewTop, viewBottom), its current
// scrollTop and the cursor's box. The cursor lands 36px below the top edge so the music after it
// fits on screen, except in the opening systems: if the cursor also shows with the score at the
// very top, it goes there and the title stays in view. A system taller than the view still gets
// its top shown.
export function cursorScrollTarget({ scrollTop, viewTop, viewBottom, cursorTop, cursorBottom }) {
  if (cursorBottom <= viewBottom - 24 && cursorTop >= viewTop + 12) return null;
  const top = scrollTop + cursorTop - viewTop;
  const bottom = scrollTop + cursorBottom - viewTop;
  const target = bottom <= viewBottom - viewTop - 24 ? 0 : Math.max(0, top - 36);
  return Math.abs(target - scrollTop) < 1 ? null : target;
}

// Whether any part of the cursor shows in the score's visible box (viewport pixels). The zoom
// buttons keep the cursor in view only when the reader was looking at it.
export function cursorShows({ viewTop, viewBottom, cursorTop, cursorBottom }) {
  return cursorBottom > viewTop && cursorTop < viewBottom;
}

// Zoom range of the score. The − and + buttons move along whole tenths, so 100% is always reachable.
export const ZOOM = Object.freeze({ min: 0.6, max: 1.6 });

export function clampZoom(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 1;
  return Math.max(ZOOM.min, Math.min(ZOOM.max, Math.round(number * 100) / 100));
}

// One step in (direction 1) or out (direction -1), landing on the 10% grid even from an
// off-grid value (65% steps to 70% or 60%).
export function stepZoom(zoom, direction) {
  const tenths = clampZoom(zoom) * 10;
  const next = direction > 0 ? Math.floor(tenths + 1e-6) + 1 : Math.ceil(tenths - 1e-6) - 1;
  return clampZoom(next / 10);
}

// The transport settings of a freshly opened score: its own tempo, no loop (the loop range waits
// on the first bars), metronome and count-in off, every part on the instrument the score names.
// The key and the zoom are restored separately. tests/keys-and-zoom.test.mjs checks this against
// a new Transport, so the two cannot drift apart.
export function practiceDefaults(score) {
  return {
    rate: 1,
    loop: false,
    first: 0,
    last: Math.min(3, score.measures.length - 1),
    metro: false,
    countIn: false,
    voices: Object.fromEntries(score.parts.map((part) => [part.id, part.instrument])),
  };
}

// Puts a Transport back to practiceDefaults, playing or not; adjust(player) runs inside the same
// change (main.js re-applies the saved vocal-staff sound there). Transport.change starts a sounding
// count-in again, so when the defaults switch count-in off the count goes straight into the music.
export function restorePracticeDefaults(player, score, adjust = () => {}) {
  const counting = player.inCountIn();
  player.change(() => {
    Object.assign(player, practiceDefaults(score));
    adjust(player);
  });
  if (counting && player.playing && !player.countIn) player.restart(false);
}
