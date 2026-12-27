// The loop's A and B grips on the timeline of YouTube and Recording:
// two sliders (role=slider, in seconds) over the timeline's wave. Each shows a flag with its letter
// beside its line, A's to the left and B's to the right (turned inwards at an end of the timeline,
// data-flip; moved aside by less than its width where a turned partner would cover it, data-shifted),
// and its box, its touch area (24px wide with a mouse, 44px on touch screens, timeline.css), reaches
// outwards from the flag, so neither grip covers the other (src/practice/timeline.js gripLayout).
// A grip drags with the mouse, a pen or a finger: at once from its flag, from anywhere else in its
// box once the pointer moves. A tap in its box off the flag is the timeline's, as if the grip were
// not there (onTap: main.js seeks there), so the boxes take no taps from the timeline. A focused grip
// moves with the keys (src/practice/timeline.js gripKeyMove). main.js decides where a grip may go and
// what a move does:
//
//   const grips = createLoopGrips(wave, { onGrab(which), onDrag(which, t), onDrop(which),
//                                          onKey(which, move), onTap(t) });
//   grips.render({ loop, view, width, range, valueText });   // where they are; null loop: none
//   grips.dragging                                            // "a", "b" or null
//
// loop: { a, b, on } or an armed { a, b: null }; view: the seconds across the wave ({ start, end });
// range(which): { min, max } for aria-valuemin and aria-valuemax; valueText(t): what a screen
// reader hears for a time ("0:12.4").

import { gripKeyMove, gripLayout, timeToX, xToTime } from "../timeline.js";

const NAMES = { a: "Loop start (A)", b: "Loop end (B)" };
// How far (px) a press off the flag moves before it drags the grip; one that moves less is a tap.
const DRAG_AFTER = { mouse: 3, touch: 8 };

export function createLoopGrips(wave, { onGrab, onDrag, onDrop, onKey, onTap } = {}) {
  const grips = {};
  const letters = {};
  let view = { start: 0, end: 0 };
  let width = 0;
  // The press on a grip: { which, pointerId, offset, x, y, after, dragging }. offset: the line's
  // distance from the pointer; x, y: where it went down; dragging: false until a press off the flag
  // moves `after` px (until then it may still be a tap).
  let drag = null;

  for (const which of ["a", "b"]) {
    const grip = document.createElement("div");
    grip.id = `loop-${which}`;
    grip.className = `loop-grip loop-grip-${which}`;
    grip.setAttribute("role", "slider");
    grip.setAttribute("aria-label", NAMES[which]);
    grip.setAttribute("aria-orientation", "horizontal");
    grip.tabIndex = 0;
    grip.hidden = true;
    grip.dataset.which = which;
    const letter = document.createElement("span");
    letter.className = "loop-grip-letter";
    letter.setAttribute("aria-hidden", "true");
    letter.textContent = which.toUpperCase();
    grip.append(letter);
    wave.append(grip);
    grips[which] = grip;
    letters[which] = letter;

    const grab = () => {
      drag.dragging = true;
      grip.classList.add("dragging");
      onGrab?.(which);
    };
    grip.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || drag) return;
      // No text selection, scrolling or focus: like the app's other sliders, a grip moved with the
      // pointer leaves the arrow keys to the measure steps (main.js releaseSlider). Tab reaches it.
      event.preventDefault();
      const box = wave.getBoundingClientRect();
      const line = Number(grip.dataset.x) || 0;
      const flag = letter.getBoundingClientRect();
      drag = {
        which,
        pointerId: event.pointerId,
        offset: event.clientX - box.left - line,
        x: event.clientX,
        y: event.clientY,
        after: event.pointerType === "mouse" ? DRAG_AFTER.mouse : DRAG_AFTER.touch,
        dragging: false,
      };
      try {
        grip.setPointerCapture(event.pointerId);
      } catch {}
      if (event.clientX >= flag.left - 0.5 && event.clientX <= flag.right + 0.5) grab();
    });
    grip.addEventListener("pointermove", (event) => {
      if (!drag || drag.which !== which || event.pointerId !== drag.pointerId) return;
      if (!drag.dragging) {
        if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < drag.after) return;
        grab();
      }
      const box = wave.getBoundingClientRect();
      onDrag?.(which, xToTime(event.clientX - box.left - drag.offset, view, box.width));
    });
    const release = (event) => {
      if (!drag || drag.which !== which || event.pointerId !== drag.pointerId) return;
      const press = drag;
      drag = null;
      if (press.dragging) {
        grip.classList.remove("dragging");
        onDrop?.(which);
        return;
      }
      // A tap off the flag: on the timeline's strip it is the timeline's (a seek there).
      if (event.type !== "pointerup") return;
      const box = wave.getBoundingClientRect();
      if (press.x < box.left || press.x > box.right || press.y < box.top || press.y > box.bottom) return;
      onTap?.(xToTime(press.x - box.left, view, box.width));
    };
    grip.addEventListener("pointerup", release);
    grip.addEventListener("pointercancel", release);
    grip.addEventListener("lostpointercapture", release);
    grip.addEventListener("keydown", (event) => {
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      const move = gripKeyMove(event.key, { shift: event.shiftKey });
      if (!move) return;
      event.preventDefault();
      onKey?.(which, move);
    });
  }

  // A grip shown at its line (data-x), with its values for screen readers; null when its time is
  // outside the view.
  function place(grip, t, range, valueText) {
    const x = timeToX(t, view, width);
    const shown = Number.isFinite(x) && x >= -0.5 && x <= width + 0.5;
    if (grip.hidden === shown) grip.hidden = !shown;
    if (!shown) return null;
    const px = Math.round(Math.min(width, Math.max(0, x)) * 10) / 10;
    if (grip.dataset.x !== String(px)) grip.dataset.x = String(px);
    const values = {
      "aria-valuemin": String(Math.round(range.min * 10) / 10),
      "aria-valuemax": String(Math.round(range.max * 10) / 10),
      "aria-valuenow": String(Math.round(t * 10) / 10),
      "aria-valuetext": valueText(t),
    };
    for (const [name, value] of Object.entries(values)) {
      if (grip.getAttribute(name) !== value) grip.setAttribute(name, value);
    }
    return px;
  }

  // The flags beside their lines and the boxes reaching outwards from them (gripLayout). The lines,
  // data-x, stay where they are, and so does a drag.
  function settle(xs) {
    const shown = ["a", "b"].find((which) => xs[which] !== null);
    if (!shown) return;
    const layout = gripLayout(xs.a, xs.b, {
      width,
      flag: letters[shown].offsetWidth,
      box: grips[shown].offsetWidth,
    });
    for (const which of ["a", "b"]) {
      const spot = layout[which];
      if (!spot) continue;
      const grip = grips[which];
      const left = `${spot.box}px`;
      if (grip.style.left !== left) grip.style.left = left;
      if (spot.flip !== grip.hasAttribute("data-flip")) grip.toggleAttribute("data-flip", spot.flip);
      if (spot.shifted !== grip.hasAttribute("data-shifted")) grip.toggleAttribute("data-shifted", spot.shifted);
    }
  }

  return {
    elements: grips,
    get dragging() {
      return drag?.dragging ? drag.which : null;
    },
    render({ loop = null, view: shownView, width: shownWidth, range, valueText = String } = {}) {
      view = shownView || { start: 0, end: 0 };
      width = shownWidth || 0;
      const armed = Boolean(loop) && loop.b === null;
      wave.dataset.loop = !loop ? "none" : armed ? "armed" : loop.on ? "on" : "off";
      const xs = { a: null, b: null };
      for (const which of ["a", "b"]) {
        const grip = grips[which];
        const t = loop?.[which];
        if (typeof t !== "number" || !(width > 0) || !(view.end > view.start)) {
          if (!grip.hidden) {
            // A grip that goes away while it has focus hands it to the timeline.
            const focused = document.activeElement === grip;
            grip.hidden = true;
            if (focused) wave.querySelector("input")?.focus({ preventScroll: true });
          }
          continue;
        }
        xs[which] = place(grip, t, range(which), valueText);
      }
      settle(xs);
    },
  };
}
