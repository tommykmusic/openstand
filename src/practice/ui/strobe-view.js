// The tuner's strobe display: four rounded lanes side by side, one for each of the note's first four
// partials, the fundamental on the left. Down each runs a wavy ribbon, like a string seen swinging. It
// flows up while the note is sharp and down while it is flat, at the speed the strobe reports
// (src/audio/strobe.js: one wave a second for each cent off, levelling off at six), and stands still
// when it is in tune. A ribbon is as bright as its partial is strong; with no note heard the lanes dim
// and the ribbons stop. Between reports (about 60 a second) each glides on at its last speed, so they
// move at the display's own frame rate. The canvas paints the lanes and the background colour between
// them, and nothing else: the meter's own panel shows at the four outer corners, and no background lies
// under a lane's outer edge, where the smoothing of the edge would let a light one through as a thin
// frame round the lanes.

export const STROBE_LANES = 4;
// The colours the user can set: the background (case), between the lanes and showing through a lane as
// it dims; the ribbons' waves (a); and the lanes (b). "Default colours" brings these back; the default
// background is the meter's own panel.
export const STROBE_DEFAULT_COLORS = Object.freeze({ case: "#1a2028", a: "#63dfbe", b: "#1a3c34" });

const HEX = /^#[0-9a-f]{6}$/i;

// Stored colours (JSON, or an object) checked one by one; anything else is the default.
export function strobeColors(value) {
  let colors = value;
  if (typeof colors === "string") {
    try {
      colors = JSON.parse(colors);
    } catch {
      colors = null;
    }
  }
  const pick = (key) => (typeof colors?.[key] === "string" && HEX.test(colors[key]) ? colors[key].toLowerCase() : STROBE_DEFAULT_COLORS[key]);
  return { case: pick("case"), a: pick("a"), b: pick("b") };
}

const GAP = 8; // CSS pixels between lanes
const LANE_RADIUS = 9; // CSS pixels: the lanes' rounded corners
const INSET = 0.16; // a ribbon keeps this share of its lane's width clear of either side, at least the radius
const RIBBON = 0.3; // a ribbon's own width, as a share of its lane's
const WAVE = 0.72; // the length of one wave, as a share of its lane's width…
const SHORTEST_WAVE = 52; // …but no less than this many CSS pixels
const STEP = 2; // CSS pixels from one point of a ribbon's edge to the next
const GLIDE = 0.3; // each frame, a lane closes this share of the way to where it should be
const SNAP = 2; // waves: further than this from where it should be, a lane jumps there
const COAST = 0.25; // seconds a lane goes on moving after the last report
const DIMMED = 0.28; // the lanes' brightness while no note is heard

// A lane's position (in waves), given its position and speed at the last report.
export function lanePosition(offset, rate, moving, sinceReport) {
  return offset + (moving ? rate * Math.min(COAST, Math.max(0, sinceReport)) : 0);
}

// A lane's colour at `brightness` (0 to 1): colour b over the background colour, as if the lane were
// that see-through. Worked out here and painted solid, so no background lies under the lane's edges.
export function laneColor(colors, brightness) {
  const share = Math.min(1, Math.max(0, Number(brightness) || 0));
  const { case: under, b: over } = strobeColors(colors);
  const channel = (hex, i) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
  const mix = [0, 1, 2].map((i) => Math.round(channel(under, i) + (channel(over, i) - channel(under, i)) * share));
  return `rgb(${mix.join(", ")})`;
}

// The ribbon of a lane `laneWidth` wide with corners of `radius`, in the canvas's own pixels (`ratio` of
// them to a CSS pixel): how wide it is, how far it swings to either side of the lane's middle, and how
// long one wave is. It stays clear of the rounded corners, so the lane's top and bottom cut it straight.
export function ribbonShape(laneWidth, radius, ratio = 1) {
  const reach = Math.max(0, laneWidth - 2 * Math.max(radius, laneWidth * INSET));
  const width = Math.min(reach, laneWidth * RIBBON);
  return { width, swing: (reach - width) / 2, period: Math.max(SHORTEST_WAVE * ratio, laneWidth * WAVE) };
}

// A ribbon on the path, from the top of its lane to the bottom, round the line x = middle: down its left
// edge and up its right. `phase` (in waves) is how far it has flowed up.
function ribbon(g, middle, { width, swing, period }, phase, height, step) {
  const at = (y) => middle + swing * Math.sin(2 * Math.PI * (y / period + phase));
  const steps = Math.ceil(height / step);
  for (let i = 0; i <= steps; i++) g.lineTo(at(i * step) - width / 2, i * step);
  for (let i = steps; i >= 0; i--) g.lineTo(at(i * step) + width / 2, i * step);
  g.closePath();
}

// A rounded rectangle on the path; a plain one where the canvas cannot round (an old WebView).
function rounded(g, x, y, width, height, radius) {
  if (typeof g.roundRect === "function") g.roundRect(x, y, width, height, radius);
  else g.rect(x, y, width, height);
}

export class StrobeView {
  constructor(canvas, { colors = STROBE_DEFAULT_COLORS, lanes = STROBE_LANES, clock = () => performance.now() } = {}) {
    this.canvas = canvas;
    this.context = canvas.getContext("2d");
    this.clock = clock;
    this.colors = strobeColors(colors);
    this.lanes = Array.from({ length: lanes }, () => ({ shown: 0, offset: 0, rate: 0, level: 0, moving: false }));
    this.signal = false;
    this.reportAt = 0;
    this.brightness = DIMMED;
    this.raf = 0;
    this.shown = false; // from start() to stop(): the Strobe display is on screen
    this.still = true; // no report since idle(), or yet: the lanes stand dimmed and no frames run
    this.resizes = null; // repaints the still lanes when the canvas changes size
    this.frame = this.frame.bind(this);
  }

  setColors(colors) {
    this.colors = strobeColors(colors);
    if (this.shown && this.still) this.draw(); // no frame would show them
  }

  // A report from the strobe (StrobeAnalyser.report()). The first one after idle() starts the frames
  // again, while the view shows.
  update(report) {
    if (!report) return;
    this.lanes.forEach((lane, i) => {
      if (Number.isFinite(report.offsets?.[i])) lane.offset = report.offsets[i];
      lane.rate = Number.isFinite(report.rates?.[i]) ? report.rates[i] : 0;
      lane.level = Number.isFinite(report.levels?.[i]) ? report.levels[i] : 0;
      lane.moving = Boolean(report.moving?.[i]);
    });
    this.signal = Boolean(report.signal);
    this.reportAt = this.clock();
    this.still = false;
    if (this.shown && !this.raf) this.raf = requestAnimationFrame(this.frame);
  }

  // Nothing to show (the strobe is not running): the lanes dim and stop where they are, and the frames
  // stop with them, the one pending cancelled. A view on screen paints that at once, since no frame
  // follows to fade it; the next report starts the frames again.
  idle() {
    for (const lane of this.lanes) {
      lane.moving = false;
      lane.rate = 0;
      lane.level = 0;
    }
    this.signal = false;
    this.still = true;
    this.brightness = DIMMED;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.shown) this.draw();
  }

  // The Strobe display shows: frames run while the strobe reports. Still (idle, or no report yet), the
  // dimmed lanes are painted once, and again when the canvas changes size (full screen, a phone
  // turned), since no frame would; the first report starts the frames.
  start() {
    if (this.shown) return;
    this.shown = true;
    if (!this.resizes && typeof ResizeObserver === "function") {
      this.resizes = new ResizeObserver(() => {
        if (this.shown && this.still) this.draw();
      });
    }
    this.resizes?.observe(this.canvas);
    if (this.still) this.draw();
    else this.raf = requestAnimationFrame(this.frame);
  }

  // The Strobe display no longer shows (the needle, or the tuner closed): no frames until start().
  stop() {
    this.shown = false;
    this.resizes?.disconnect();
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  frame(now) {
    // The tuner's content was replaced (closing it stops the view): the view stops with it.
    if (!this.canvas.isConnected) {
      this.raf = 0;
      this.stop();
      return;
    }
    this.raf = requestAnimationFrame(this.frame);
    this.draw(now);
  }

  draw(now = this.clock()) {
    const { canvas, context: g } = this;
    const ratio = globalThis.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const since = (now - this.reportAt) / 1000;
    this.brightness += ((this.signal ? 1 : DIMMED) - this.brightness) * 0.18;
    g.clearRect(0, 0, width, height);
    const gap = GAP * ratio;
    const count = this.lanes.length;
    const laneWidth = (width - gap * (count - 1)) / count;
    if (laneWidth <= 0) return;
    const radius = Math.min(LANE_RADIUS * ratio, laneWidth / 2, height / 2);
    const shape = ribbonShape(laneWidth, radius, ratio);
    // The background between the lanes, reaching under each lane's side by its corner radius, so it
    // shows in the rounded corners beside a gap. It goes no further: the outer corners stay clear.
    g.globalAlpha = 1;
    g.fillStyle = this.colors.case;
    g.beginPath();
    for (let i = 1; i < count; i++) g.rect(i * (laneWidth + gap) - gap - radius, 0, gap + 2 * radius, height);
    g.fill();
    const laneFill = laneColor(this.colors, this.brightness);
    this.lanes.forEach((lane, i) => {
      const target = lanePosition(lane.offset, lane.rate, lane.moving, since);
      const behind = target - lane.shown;
      lane.shown = Math.abs(behind) > SNAP ? target : lane.shown + behind * GLIDE;
      const x = i * (laneWidth + gap);
      g.save();
      g.beginPath();
      rounded(g, x, 0, laneWidth, height, radius);
      g.globalAlpha = 1;
      g.fillStyle = laneFill;
      g.fill();
      g.clip();
      g.globalAlpha = this.brightness * (0.3 + 0.7 * Math.min(1, Math.max(0, lane.level)));
      g.fillStyle = this.colors.a;
      // Neighbouring ribbons are half a wave apart, so the lanes read as four even when all stand still.
      const phase = lane.shown - Math.floor(lane.shown) + (i % 2) / 2;
      g.beginPath();
      if (shape.width > 0) ribbon(g, x + laneWidth / 2, shape, phase, height, STEP * ratio);
      g.fill();
      g.restore();
    });
  }
}
