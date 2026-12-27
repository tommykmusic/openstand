// Speed is one ratio for every source: 1 plays at the original speed. Sounds shows it as BPM (the
// ratio times the notated tempo) within BPM_LIMITS; YouTube and Recording show a
// percentage from 25 to 200. Every function here takes { source, tempo }: source is "synth"
// (Sounds), "youtube" or "recording", tempo the score's notated BPM (needed for Sounds only).
// Invalid input (not a positive number, or Sounds without a tempo) gives null: keep the speed.

// 5 BPM is the floor, so 25% of a slow score still plays as asked (25% of a 36 BPM largo is 9 BPM);
// the Transport, the metronome and the count-in all keep time down there (tests/transport.test.mjs).
export const BPM_LIMITS = Object.freeze({ min: 5, max: 500 });
export const PERCENT_LIMITS = Object.freeze({ min: 25, max: 200 });
// < and > step 5% everywhere; − and + step 5% on YouTube and Recording and 1 BPM on Sounds.
export const COARSE_STEP_PERCENT = 5;
// Below this a time-stretched recording's held notes may waver audibly.
const WAVER_BELOW = 0.5;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const isTimeSource = (source) => source === "youtube" || source === "recording";
const positive = (value) => typeof value === "number" && Number.isFinite(value) && value > 0;
const usable = (rate, { source, tempo }) =>
  positive(rate) && (isTimeSource(source) || positive(tempo));

// What the speed box shows: 96 "BPM" for Sounds, 75 "%" for YouTube and Recording, with the
// box's accessible name.
export function speedReadout(rate, { source, tempo }) {
  if (!usable(rate, { source, tempo })) return null;
  return isTimeSource(source)
    ? { value: Math.round(rate * 100), unit: "%", label: "Speed in percent" }
    : { value: Math.round(rate * tempo), unit: "BPM", label: "Tempo in BPM" };
}

// The nearest speed the source plays at: a whole BPM within BPM_LIMITS on Sounds, a whole percent
// within PERCENT_LIMITS on YouTube and Recording.
export function clampSpeed(rate, { source, tempo }) {
  if (!usable(rate, { source, tempo })) return null;
  if (isTimeSource(source)) {
    return clamp(Math.round(rate * 100), PERCENT_LIMITS.min, PERCENT_LIMITS.max) / 100;
  }
  return clamp(Math.round(rate * tempo), BPM_LIMITS.min, BPM_LIMITS.max) / tempo;
}

// The speed for a number typed in the speed box (BPM on Sounds, percent elsewhere).
export function speedFromInput(value, { source, tempo }) {
  const number = typeof value === "string" && value.trim() ? Number(value) : value;
  if (!positive(number)) return null;
  return clampSpeed(isTimeSource(source) ? number / 100 : number / tempo, { source, tempo });
}

// One step slower (direction −1) or faster (+1). Fine steps (− and +): 1 BPM on Sounds, 5% on
// YouTube and Recording. Coarse steps (< and >, coarse: true): 5% on every source. Percent steps
// land on the 5% grid (72% goes to 75% or 70%). At a limit the speed stays.
export function stepSpeed(rate, direction, { source, tempo, coarse = false }) {
  const options = { source, tempo };
  if (!usable(rate, options) || !direction) return null;
  const current = clampSpeed(rate, options);
  if (!isTimeSource(source) && !coarse) {
    return clampSpeed((Math.round(current * tempo) + Math.sign(direction)) / tempo, options);
  }
  const shown = speedReadout(current, options).value;
  // On Sounds a 5% step can round to the BPM already shown: take the next grid point then.
  let percent = current * 100;
  for (let tries = 0; tries < 4; tries++) {
    const grid = percent / COARSE_STEP_PERCENT;
    percent =
      (direction > 0 ? Math.floor(grid + 1e-9) + 1 : Math.ceil(grid - 1e-9) - 1) *
      COARSE_STEP_PERCENT;
    const next = clampSpeed(percent / 100, options);
    if (speedReadout(next, options).value !== shown) return next;
  }
  return current;
}

// The speed a source plays the shared ratio at: the ratio itself on Sounds; on Recording the ratio
// within 25–200%; on YouTube the speed YouTube reports when it is known (reported), else the 0.05
// step it is asked for (youTubeRateFor in src/youtube.js rounds the same way). null when the ratio
// is not a positive number.
export function playedRate(rate, source, { reported = 0 } = {}) {
  if (!positive(rate)) return null;
  if (!isTimeSource(source)) return rate;
  const clamped = clamp(rate, PERCENT_LIMITS.min / 100, PERCENT_LIMITS.max / 100);
  if (source === "recording") return clamped;
  return positive(reported) ? reported : Math.round(clamped * 20) / 20;
}

// The speed box's step (its arrow keys, a number input's step from its min): 5% on YouTube, which
// plays 0.05 steps (from 25%: 25, 30, 35…), where a 1% step would round back to the speed shown;
// 1 BPM on Sounds and 1% on Recording.
export const speedBoxStep = (source) => (source === "youtube" ? 5 : 1);

// The quiet hint for slow Recording playback, or "".
export const speedHint = (rate, source) =>
  source === "recording" && positive(rate) && rate < WAVER_BELOW
    ? "Held notes may waver below 50%"
    : "";

// ── Speed trainer ────────────────────────────────────────────────────────────────────────────────
// Start at 70%, add 5% every 2 loops, stop at 100% (all editable).
// It needs a loop and changes speed only at the loop's wrap. A manual speed change, a source switch
// or clearing the loop turns it off (the handler calls stop()); pausing keeps it. Percent is of the
// original speed on every source. A start above the target slows down instead.

export const TRAINER_DEFAULTS = Object.freeze({ start: 70, target: 100, step: 5, every: 2 });
export const TRAINER_LIMITS = Object.freeze({
  start: Object.freeze([25, 200]),
  target: Object.freeze([25, 200]),
  step: Object.freeze([1, 25]),
  every: Object.freeze([1, 8]),
});

// Trainer settings from anything (stored JSON, form fields): whole numbers within TRAINER_LIMITS,
// the default for whatever is missing or not a number.
export function trainerSettings(value) {
  const settings = {};
  for (const [name, [min, max]] of Object.entries(TRAINER_LIMITS)) {
    const raw = value?.[name];
    const number = typeof raw === "string" && raw.trim() ? Number(raw) : raw;
    settings[name] =
      typeof number === "number" && Number.isFinite(number)
        ? clamp(Math.round(number), min, max)
        : TRAINER_DEFAULTS[name];
  }
  return settings;
}

export class SpeedTrainer {
  constructor(settings = TRAINER_DEFAULTS) {
    this.settings = trainerSettings(settings);
    this.on = false;
    this.percent = null; // the speed it set last, in percent
    this.wraps = 0; // loops played at that speed
  }

  // New settings apply from the next wrap; the speed itself changes only at a wrap.
  configure(settings) {
    this.settings = trainerSettings(settings);
  }

  get done() {
    return this.on && this.percent === this.settings.target;
  }

  // The speed the next change sets, in percent, or null once the target is reached.
  get next() {
    if (!this.on || this.done) return null;
    const { target, step } = this.settings;
    return this.percent < target
      ? Math.min(this.percent + step, target)
      : Math.max(this.percent - step, target);
  }

  // Turns it on at the start speed. Returns the speed ratio to apply now, or null when there is no
  // loop to train on.
  start(hasLoop) {
    if (!hasLoop) return null;
    this.on = true;
    this.percent = this.settings.start;
    this.wraps = 0;
    return this.percent / 100;
  }

  // The loop wrapped. Returns the new speed ratio when one is due, else null.
  wrap() {
    if (!this.on || this.done) return null;
    this.wraps += 1;
    if (this.wraps < this.settings.every) return null;
    this.wraps = 0;
    this.percent = this.next;
    return this.percent / 100;
  }

  stop() {
    this.on = false;
    this.wraps = 0;
  }

  // "Speed trainer · 75% · loop 1 of 2 · next 80%", "Speed trainer done · looping at 100%", or ""
  // while off.
  status() {
    if (!this.on) return "";
    if (this.done) return `Speed trainer done · looping at ${this.percent}%`;
    const loop = `loop ${this.wraps + 1} of ${this.settings.every}`;
    return `Speed trainer · ${this.percent}% · ${loop} · next ${this.next}%`;
  }

  // The chip beside the Loop button: "↗ 75→100%" ("↘" when slowing down), "↗ 100%" once done.
  chip() {
    if (!this.on) return "";
    const arrow = this.settings.start <= this.settings.target ? "↗" : "↘";
    if (this.done) return `${arrow} ${this.percent}%`;
    return `${arrow} ${this.percent}→${this.settings.target}%`;
  }
}
