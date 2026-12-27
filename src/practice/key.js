// Key maths for practice. The key has a practice shift u (semitones, ±12) and, on Recording and on
// YouTube where its key can change, a fine tune in cents (±50). Each recording has an offset o
// (±12): how many semitones it sounds above the written score (set in the Tone popover; Sounds is
// always 0). The score is shown transposed by o + u and the audio moves by u plus the cents, so
// what is seen matches what is heard, up to the score's ±12 range, where o + u is clamped. u and o
// are limited each on its own: the shift keeps its whole range on any recording, and the offset is
// a fact about the recording that the shift never changes.

export const KEY_LIMIT = 12; // semitones, the score's transposition range
export const CENTS_LIMIT = 50;
export const CENTS_STEP = 5; // Shift+[ and Shift+]
export const FOCUS_PRESETS = Object.freeze(["off", "bouzouki", "lessbass"]);
// The Tone popover's EQ: bass, middle and treble, each −12 to +12 dB in whole dB.
export const EQ_LIMIT = 12;
export const EQ_BANDS = Object.freeze(["bass", "mid", "treble"]);
export const FLAT_EQ = Object.freeze({ bass: 0, mid: 0, treble: 0 });
export const TONE_DEFAULTS = Object.freeze({ offset: 0, cents: 0, eq: FLAT_EQ, focus: "off" });

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const whole = (value) => {
  const number = Math.round(Number(value));
  return Number.isFinite(number) ? number : 0;
};

// The practice shift ([ and ]): whole semitones within ±12, whatever the recording's offset.
export const clampShift = (shift) => clamp(whole(shift), -KEY_LIMIT, KEY_LIMIT);

// The offset set in the Tone popover: whole semitones within ±12, whatever the shift. Telling the
// app how the recording relates to the score never changes what is heard.
export const clampOffset = (offset) => clamp(whole(offset), -KEY_LIMIT, KEY_LIMIT);

// The score's transposition: offset plus shift, clamped to the score's ±12.
export const scoreShift = ({ shift = 0, offset = 0 } = {}) =>
  clamp(whole(offset) + whole(shift), -KEY_LIMIT, KEY_LIMIT);

// The audio's pitch shift in semitones (fractional with cents), for the engine's setPitch.
export const audioShift = ({ shift = 0, cents = 0 } = {}) => whole(shift) + clampCents(cents) / 100;

// The practice shift for another source that keeps the score in the key it shows now. Switching
// from Sounds at +3 to a recording 2 semitones above the score plays that recording at +1, so the
// score, and what is heard, stay 3 semitones up.
export const shiftForSource = (shownShift, offset = 0) =>
  clampShift(whole(shownShift) - whole(offset));

export const clampCents = (cents) => clamp(whole(cents), -CENTS_LIMIT, CENTS_LIMIT);

// Shift+[ and Shift+]: 5 cents down or up, on the 5-cent grid (−33 goes to −35 or −30).
export function stepCents(cents, direction) {
  const grid = clampCents(cents) / CENTS_STEP;
  const next = direction > 0 ? Math.floor(grid) + 1 : Math.ceil(grid) - 1;
  return clampCents(next * CENTS_STEP);
}

// "+2", "−3" or "0", with a real minus sign as the rest of the app.
export const formatSemitones = (n) => {
  const value = whole(n);
  return value > 0 ? `+${value}` : value < 0 ? `−${-value}` : "0";
};

// The cents chip: "0¢", "+5¢", "−35¢".
export const centsLabel = (cents) => `${formatSemitones(clampCents(cents))}¢`;

// What the fine tune does to concert A: "A 440 Hz now sounds at 431.2 Hz" at −35 cents.
export function hzReadout(cents, a4 = 440) {
  const c = clampCents(cents);
  const hz = (value) => String(Number(value.toFixed(1)));
  if (!c) return `A ${hz(a4)} Hz sounds at ${hz(a4)} Hz`;
  return `A ${hz(a4)} Hz now sounds at ${hz(a4 * 2 ** (c / 1200))} Hz`;
}

// The Key group's tag where only the score can move: YouTube without key change, or a recording
// player that cannot shift pitch.
export const keyScope = (audioCanShift) => (audioCanShift ? "" : "Score only");

// The Key group's tag on YouTube and Recording: what the Key control moves. Sounds
// has no tag (null). audioFollows: the recording's audio moves with the score. reason: why it does
// not, or a passing note while it does ("Key change starts when the video plays").
export function keyTag(source, { audioFollows = false, reason = "" } = {}) {
  if (source !== "youtube" && source !== "recording") return null;
  const follows = Boolean(audioFollows);
  const both = source === "youtube" ? "Video + score" : "Recording + score";
  return { text: follows ? both : keyScope(false), scoreOnly: !follows, reason: String(reason || "") };
}

// The reason when key change for YouTube is switched off (the openstand-yt-key setting).
export const YOUTUBE_KEY_OFF_TEXT = "Key change for YouTube is switched off.";

// keyTag's input on YouTube, from the view of the key-change client (src/youtube-pitch.js). The
// video follows unless key change is unavailable here, switched off or held for a protected
// video; while an ad plays it says "Score only" too, and the key comes back after the ad.
export function youTubeKeyFollows(view) {
  if (!view) return { audioFollows: false, reason: "" };
  const ad = view.state === "bypassed" && view.reason === "ad";
  return {
    audioFollows: Boolean(view.audioFollows) && !ad,
    reason: view.text || (view.state === "off" ? YOUTUBE_KEY_OFF_TEXT : ""),
  };
}

// One EQ band: whole dB within ±12.
export const clampEq = (db) => clamp(whole(db), -EQ_LIMIT, EQ_LIMIT) || 0;

// The EQ from anything: { bass, mid, treble }, each a whole number of dB within ±12; a band that is
// missing or not a number is 0.
export function eqSettings(value) {
  const band = (raw) => (typeof raw === "number" && Number.isFinite(raw) ? clampEq(raw) : 0);
  return { bass: band(value?.bass), mid: band(value?.mid), treble: band(value?.treble) };
}

export function isFlatEq(value) {
  const eq = eqSettings(value);
  return EQ_BANDS.every((band) => eq[band] === 0);
}

// A recording's tone settings from anything (stored JSON, the Tone popover): whole semitones, cents
// and dB within their limits, a known focus preset, the default for whatever is missing.
export function toneSettings(value) {
  const number = (raw) =>
    typeof raw === "number" && Number.isFinite(raw) ? Math.round(raw) : null;
  const offset = number(value?.offset);
  const cents = number(value?.cents);
  return {
    offset: offset === null ? TONE_DEFAULTS.offset : clampOffset(offset),
    cents: cents === null ? TONE_DEFAULTS.cents : clampCents(cents),
    eq: eqSettings(value?.eq),
    focus: FOCUS_PRESETS.includes(value?.focus) ? value.focus : TONE_DEFAULTS.focus,
  };
}

// Whether tone settings are all at their defaults: nothing to save, nothing for Reset to do.
export function isDefaultTone(value) {
  const tone = toneSettings(value);
  return tone.offset === 0 && tone.cents === 0 && isFlatEq(tone.eq) && tone.focus === "off";
}
