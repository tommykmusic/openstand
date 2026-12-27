// The Tone popover as words and states: what main.js and
// src/practice/ui/tone-popover.js draw. It holds the fine tune with its Hz readout, "Score vs recording"
// (the offset), the EQ, the focus presets, Reset and, on YouTube, the switch for key change. Pure: the
// caller passes what it knows and gets back what to draw.
//
//   const view = toneView({
//     source,          "synth" | "youtube" | "recording"
//     caps,            sourceCapabilities(...) for that source (sessions.js): tone, cents, eq, focus, offset
//     tone,            the source's { offset, cents, eq, focus } (key.js toneSettings)
//     ready,           there is something to tune: on YouTube a video is chosen, on Recording a file is ready
//     loading,         Recording: the file is still opening
//     youtube,         YouTube: the key-change client's view (src/youtube-pitch.js: supported, enabled, text)
//     fallbackReason,  Recording on the <audio> player: why its key cannot change
//   });
//
// Reset puts the sound back as recorded: fine tune 0, EQ flat, focus Off. It keeps "Score vs recording",
// which says how the recording relates to the score rather than how it sounds.
import {
  CENTS_LIMIT,
  CENTS_STEP,
  EQ_BANDS,
  EQ_LIMIT,
  FOCUS_PRESETS,
  KEY_LIMIT,
  YOUTUBE_KEY_OFF_TEXT,
  centsLabel,
  clampCents,
  clampOffset,
  clampShift,
  formatSemitones,
  hzReadout,
  isFlatEq,
  scoreShift,
  stepCents,
  toneSettings,
} from "./key.js";

export const TONE_TEXT = Object.freeze({
  title: "Tone",
  hint: "Tone: fine tune, EQ and focus",
  switch: "Change the video’s key",
  reset: "Reset",
  resetHint: "Fine tune, EQ and focus back to 0 and Off",
  cents: "Fine tune",
  offset: "Score vs recording",
  eq: "EQ",
  focus: "Focus",
  sounds: "Tone works with YouTube and Recording.",
  noVideo: "Choose a YouTube recording first.",
  noFile: "Choose an audio file to play along with.",
  opening: "The recording is still opening.",
  youTubeFailed: "Key change for YouTube isn’t working in this app.",
  noKeyChange: "Key change isn’t available here. Speed and loops still work.",
  centsSounds: "Fine tune works with YouTube and Recording.",
  noPopover: "Tone needs a newer Android System WebView. Update it from Google Play.",
  focusMode: "Exit focus mode to change the tone.",
  // The toast when the switch goes on (off says YOUTUBE_KEY_OFF_TEXT, key.js).
  switchedOn: "Key change for YouTube is switched on.",
});

export const EQ_LABELS = Object.freeze({ bass: "Bass", mid: "Middle", treble: "Treble" });
export const FOCUS_LABELS = Object.freeze({ off: "Off", bouzouki: "Bouzouki", lessbass: "Less bass" });
export const LIMITS = Object.freeze({ cents: CENTS_LIMIT, offset: KEY_LIMIT, eq: EQ_LIMIT });

// "+3 dB", "0 dB", "−4 dB", with the app's real minus sign.
export const dbLabel = (db) => `${formatSemitones(db)} dB`;

// What the offset says: "+2", and "The recording is 2 semitones above the score".
export function offsetText(offset) {
  const o = toneSettings({ offset }).offset;
  const steps = Math.abs(o) === 1 ? "semitone" : "semitones";
  return {
    value: formatSemitones(o),
    sentence: o === 0 ? "The recording is in the score’s key" : `The recording is ${Math.abs(o)} ${steps} ${o > 0 ? "above" : "below"} the score`,
  };
}

// Whether the sound is changed: fine tune, EQ or focus (Reset's work, and the Tone button's dot).
export function soundChanged(tone) {
  const t = toneSettings(tone);
  return t.cents !== 0 || !isFlatEq(t.eq) || t.focus !== "off";
}

// Why the Tone popover cannot open here (the source has none), for the toast; "" when it can.
export function toneUnavailableText(source, youtube = null) {
  if (source === "youtube") return youtube?.supported ? "" : youtube?.text || TONE_TEXT.youTubeFailed;
  return source === "recording" ? "" : TONE_TEXT.sounds;
}

// The fine tune after Shift+[ or Shift+] (nudgeCents in main.js): ±5 steps on the 5-cent grid
// (−33 goes to −35 or −30), any other step moves by that many cents; −50 to +50.
export function nudgedCents(cents, delta = CENTS_STEP) {
  const now = clampCents(cents);
  const step = Math.round(Number(delta)) || 0;
  return Math.abs(step) === CENTS_STEP ? stepCents(now, Math.sign(step)) : clampCents(now + step);
}

// The toast after a nudge: "Fine tune −35¢ · A 440 Hz now sounds at 431.2 Hz".
export const centsToastText = (cents) => `${TONE_TEXT.cents} ${centsLabel(cents)} · ${hzReadout(cents)}`;

// The toast after \ (resetKey in main.js), or "" when the key and fine tune were already at 0.
export function resetKeyText({ shifted = false, cents = 0 } = {}) {
  const tuned = clampCents(cents) !== 0;
  if (!shifted && !tuned) return "";
  return `Back to the original key${tuned ? " and fine tune 0¢" : ""}.`;
}

// The toast for the "Change the video’s key" switch (setYouTubeKeyChange in main.js): the app's live region
// says what the switch did, as the popover's note shows it.
export const switchToastText = (on) => (on ? TONE_TEXT.switchedOn : YOUTUBE_KEY_OFF_TEXT);

// The shift the Key menu names for the practice shift u (populateTransposeSelect in main.js): the key heard
// and shown, o + u with the Tone popover's offset ("E minor (+2)" at u = 0 for a recording 2 semitones above
// a D minor score). Where Key moves the audio, o + u goes on past the ±12 the score stops at, so every choice
// names the key it plays: at o = +2, u = +11 is "E♭ minor (+13)", not a third "D minor (+12)". Where Key
// moves the score only, the choices past that point show the same score and are named as it is engraved.
export function keyMenuShift({ shift = 0, offset = 0, audioFollows = false } = {}) {
  return audioFollows ? clampOffset(offset) + clampShift(shift) : scoreShift({ shift, offset });
}

// Why the fine tune cannot change now (the toast for its keys), from a toneView(); "" when it can.
export function centsBlockedText(view, youtube = null) {
  if (view.cents.enabled) return "";
  if (!view.visible) return view.source === "synth" ? TONE_TEXT.centsSounds : toneUnavailableText(view.source, youtube);
  return view.cents.reason;
}

export function toneView({
  source = "synth",
  caps = {},
  tone = null,
  ready = false,
  loading = false,
  youtube = null,
  fallbackReason = "",
} = {}) {
  const t = toneSettings(tone);
  const youTube = source === "youtube";
  const visible = Boolean(caps.tone) && (source === "recording" || youTube);
  const switchedOff = youTube && Boolean(youtube?.supported) && !youtube?.enabled;

  // Why the sound cannot change now, or "" when it can.
  let blocked = "";
  if (!ready) blocked = youTube ? TONE_TEXT.noVideo : loading ? TONE_TEXT.opening : TONE_TEXT.noFile;
  else if (switchedOff) blocked = YOUTUBE_KEY_OFF_TEXT;
  const soundOn = (cap) => ready && !switchedOff && Boolean(cap);
  const cents = soundOn(caps.cents);
  const eq = soundOn(caps.eq);
  const focus = soundOn(caps.focus);
  // The fine tune alone can be missing: the <audio> player keeps the recording's key, and YouTube's
  // key change can stop working (a protected video, a player that does not answer).
  let centsReason = blocked;
  if (!blocked && !cents) {
    centsReason = youTube ? youtube?.text || TONE_TEXT.youTubeFailed : fallbackReason || TONE_TEXT.noKeyChange;
  }
  // One line under the switch: why something is off, or what YouTube's key change is waiting for.
  let note = blocked;
  if (!note && youTube) note = youtube?.text || "";
  if (!note && !cents) note = centsReason;

  const changed = soundChanged(t);
  const offset = offsetText(t.offset);
  return {
    source,
    visible,
    changed,
    label: changed ? `${TONE_TEXT.title} (changed)` : TONE_TEXT.title,
    hint: TONE_TEXT.hint,
    switch: youTube && youtube?.supported ? { on: Boolean(youtube.enabled), label: TONE_TEXT.switch } : null,
    note,
    cents: {
      value: t.cents,
      enabled: cents,
      text: centsLabel(t.cents),
      readout: hzReadout(t.cents),
      reason: centsReason,
      valueText: `${centsLabel(t.cents)}. ${hzReadout(t.cents)}`,
    },
    offset: {
      shown: Boolean(caps.offset),
      value: t.offset,
      enabled: Boolean(caps.offset) && ready,
      text: offset.value,
      sentence: offset.sentence,
      valueText: `${offset.value}: ${offset.sentence}`,
    },
    eq: {
      enabled: eq,
      bands: EQ_BANDS.map((band) => ({ band, label: EQ_LABELS[band], value: t.eq[band], text: dbLabel(t.eq[band]) })),
    },
    focus: {
      enabled: focus,
      value: t.focus,
      options: FOCUS_PRESETS.map((value) => ({ value, label: FOCUS_LABELS[value], pressed: value === t.focus })),
    },
    reset: { enabled: ready && changed, label: TONE_TEXT.reset, hint: TONE_TEXT.resetHint },
  };
}
