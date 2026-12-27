// The Tone popover's words and states (src/practice/tone.js), and its CSS (src/styles/tone.css).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  TONE_TEXT,
  centsBlockedText,
  centsToastText,
  dbLabel,
  keyMenuShift,
  nudgedCents,
  offsetText,
  resetKeyText,
  soundChanged,
  switchToastText,
  toneUnavailableText,
  toneView,
} from "../src/practice/tone.js";
import { YOUTUBE_KEY_OFF_TEXT } from "../src/practice/key.js";
import { sourceCapabilities } from "../src/practice/sessions.js";
import { YOUTUBE_KEY_TEXT } from "../src/youtube-pitch.js";

const WORKLET = { key: true, cents: true, exactLoop: true, focus: true, eq: true };
const AUDIO_ELEMENT = { key: false, cents: false, exactLoop: false, focus: true, eq: true };
const FALLBACK = "Update Android System WebView to change the key. Speed and loops still work.";
const youTubeView = (fields = {}) => ({ supported: true, enabled: true, state: "ready", reason: null, text: "", audioFollows: true, ...fields });
const youTubeCaps = (view) => sourceCapabilities("youtube", { keyChange: view.audioFollows && view.supported && view.enabled, keyChangeSupported: view.supported });

test("words: dB, the offset and its sentence, with a real minus sign", () => {
  assert.deepEqual([dbLabel(3), dbLabel(0), dbLabel(-4)], ["+3 dB", "0 dB", "−4 dB"]);
  assert.deepEqual(offsetText(2), { value: "+2", sentence: "The recording is 2 semitones above the score" });
  assert.deepEqual(offsetText(-1), { value: "−1", sentence: "The recording is 1 semitone below the score" });
  assert.deepEqual(offsetText(0), { value: "0", sentence: "The recording is in the score’s key" });
  assert.equal(offsetText(40).value, "+12", "clamped");
});

test("the sound is changed by the fine tune, the EQ or the focus, not by the offset", () => {
  assert.equal(soundChanged(null), false);
  assert.equal(soundChanged({ offset: 3 }), false);
  assert.equal(soundChanged({ cents: -5 }), true);
  assert.equal(soundChanged({ eq: { treble: 1 } }), true);
  assert.equal(soundChanged({ focus: "lessbass" }), true);
});

test("Sounds has no Tone, nor YouTube in a browser; the toast says why", () => {
  const sounds = toneView({ source: "synth", caps: sourceCapabilities("synth"), ready: true });
  assert.equal(sounds.visible, false);
  assert.equal(toneUnavailableText("synth"), TONE_TEXT.sounds);
  const browser = { supported: false, enabled: true, state: "unavailable", reason: "browser", text: YOUTUBE_KEY_TEXT.browser, audioFollows: false };
  const view = toneView({ source: "youtube", caps: youTubeCaps(browser), youtube: browser, ready: true });
  assert.equal(view.visible, false);
  assert.equal(toneUnavailableText("youtube", browser), YOUTUBE_KEY_TEXT.browser);
  assert.equal(toneUnavailableText("youtube", youTubeView()), "");
  assert.equal(toneUnavailableText("recording"), "");
});

test("Recording on the worklet: everything works once the file is ready", () => {
  const caps = sourceCapabilities("recording", { engine: WORKLET });
  const tone = { offset: -2, cents: -35, eq: { bass: 3, mid: 0, treble: -4 }, focus: "bouzouki" };
  const view = toneView({ source: "recording", caps, tone, ready: true });
  assert.equal(view.visible, true);
  assert.equal(view.switch, null, "the switch is YouTube's");
  assert.equal(view.note, "");
  assert.deepEqual(
    [view.cents.enabled, view.offset.enabled, view.offset.shown, view.eq.enabled, view.focus.enabled, view.reset.enabled],
    [true, true, true, true, true, true],
  );
  assert.deepEqual([view.cents.text, view.cents.readout], ["−35¢", "A 440 Hz now sounds at 431.2 Hz"]);
  assert.equal(view.cents.valueText, "−35¢. A 440 Hz now sounds at 431.2 Hz");
  assert.deepEqual([view.offset.text, view.offset.sentence], ["−2", "The recording is 2 semitones below the score"]);
  assert.deepEqual(
    view.eq.bands.map((b) => [b.band, b.label, b.value, b.text]),
    [["bass", "Bass", 3, "+3 dB"], ["mid", "Middle", 0, "0 dB"], ["treble", "Treble", -4, "−4 dB"]],
  );
  assert.deepEqual(view.focus.options.map((o) => [o.label, o.pressed]), [["Off", false], ["Bouzouki", true], ["Less bass", false]]);
  assert.deepEqual([view.changed, view.label], [true, "Tone (changed)"]);
  const flat = toneView({ source: "recording", caps, tone: { offset: 5 }, ready: true });
  assert.deepEqual([flat.changed, flat.label, flat.reset.enabled], [false, "Tone", false], "the offset alone is no sound change");
});

test("Recording before its file, while it opens, and on the <audio> player", () => {
  const empty = toneView({ source: "recording", caps: sourceCapabilities("recording"), ready: false });
  assert.equal(empty.visible, true, "the button shows on Recording");
  assert.equal(empty.note, TONE_TEXT.noFile);
  assert.deepEqual([empty.cents.enabled, empty.offset.enabled, empty.eq.enabled, empty.focus.enabled, empty.reset.enabled], [false, false, false, false, false]);
  const opening = toneView({ source: "recording", caps: sourceCapabilities("recording"), ready: false, loading: true });
  assert.equal(opening.note, TONE_TEXT.opening);
  assert.equal(opening.cents.reason, TONE_TEXT.opening);

  const caps = sourceCapabilities("recording", { engine: AUDIO_ELEMENT });
  const view = toneView({ source: "recording", caps, ready: true, fallbackReason: FALLBACK, tone: { cents: 20 } });
  assert.deepEqual([view.cents.enabled, view.offset.enabled, view.eq.enabled, view.focus.enabled], [false, true, true, true]);
  assert.equal(view.cents.reason, FALLBACK);
  assert.equal(view.note, FALLBACK);
  assert.equal(view.reset.enabled, true, "a fine tune kept from before can still be reset");
});

test("YouTube in the apps: the switch, and the rows that follow it", () => {
  const on = youTubeView();
  const view = toneView({ source: "youtube", caps: youTubeCaps(on), youtube: on, ready: true });
  assert.equal(view.visible, true);
  assert.deepEqual(view.switch, { on: true, label: "Change the video’s key" });
  assert.deepEqual([view.cents.enabled, view.eq.enabled, view.focus.enabled, view.offset.enabled], [true, true, true, true]);
  assert.equal(view.note, "");

  const off = youTubeView({ enabled: false, state: "off", audioFollows: false });
  const offView = toneView({ source: "youtube", caps: youTubeCaps(off), youtube: off, ready: true, tone: { eq: { bass: 2 } } });
  assert.equal(offView.visible, true, "switched off, the popover still opens: the switch is inside");
  assert.deepEqual(offView.switch, { on: false, label: "Change the video’s key" });
  assert.deepEqual([offView.cents.enabled, offView.eq.enabled, offView.focus.enabled], [false, false, false]);
  assert.equal(offView.offset.enabled, true, "the offset moves the score only");
  assert.equal(offView.note, YOUTUBE_KEY_OFF_TEXT);
  assert.equal(offView.reset.enabled, true);

  const waiting = toneView({ source: "youtube", caps: youTubeCaps(on), youtube: on, ready: false });
  assert.equal(waiting.note, TONE_TEXT.noVideo);
  assert.deepEqual([waiting.cents.enabled, waiting.offset.enabled, waiting.reset.enabled], [false, false, false]);
});

test("YouTube's key change held: the client's reason is the note", () => {
  const ad = youTubeView({ state: "bypassed", reason: "ad", text: YOUTUBE_KEY_TEXT.ad });
  const adView = toneView({ source: "youtube", caps: youTubeCaps(ad), youtube: ad, ready: true });
  assert.equal(adView.note, YOUTUBE_KEY_TEXT.ad);
  assert.equal(adView.eq.enabled, true, "the tone comes back after the ad");
  const prot = youTubeView({ state: "bypassed", reason: "protected", text: YOUTUBE_KEY_TEXT.protected, audioFollows: false });
  const protView = toneView({ source: "youtube", caps: youTubeCaps(prot), youtube: prot, ready: true });
  assert.deepEqual([protView.cents.enabled, protView.eq.enabled, protView.focus.enabled], [false, false, false]);
  assert.deepEqual([protView.note, protView.cents.reason], [YOUTUBE_KEY_TEXT.protected, YOUTUBE_KEY_TEXT.protected]);
});

test("why the fine tune's keys do nothing: Sounds, a browser, the switch, the <audio> player", () => {
  assert.equal(centsBlockedText(toneView({ source: "synth", caps: sourceCapabilities("synth"), ready: true })), TONE_TEXT.centsSounds);
  const browser = { supported: false, enabled: true, state: "unavailable", reason: "browser", text: YOUTUBE_KEY_TEXT.browser, audioFollows: false };
  const inBrowser = toneView({ source: "youtube", caps: youTubeCaps(browser), youtube: browser, ready: true });
  assert.equal(centsBlockedText(inBrowser, browser), YOUTUBE_KEY_TEXT.browser);
  const off = youTubeView({ enabled: false, state: "off", audioFollows: false });
  assert.equal(centsBlockedText(toneView({ source: "youtube", caps: youTubeCaps(off), youtube: off, ready: true }), off), YOUTUBE_KEY_OFF_TEXT);
  const caps = sourceCapabilities("recording", { engine: AUDIO_ELEMENT });
  assert.equal(centsBlockedText(toneView({ source: "recording", caps, ready: true, fallbackReason: FALLBACK })), FALLBACK);
  const worklet = sourceCapabilities("recording", { engine: WORKLET });
  assert.equal(centsBlockedText(toneView({ source: "recording", caps: worklet, ready: true })), "");
});

test("nudges of the fine tune (Shift+[ and Shift+]) and their toasts", () => {
  assert.deepEqual([nudgedCents(0), nudgedCents(0, 5), nudgedCents(0, -5)], [5, 5, -5]);
  assert.deepEqual([nudgedCents(-33, -5), nudgedCents(-33, 5)], [-35, -30], "on the 5-cent grid");
  assert.deepEqual([nudgedCents(50, 5), nudgedCents(-50, -5), nudgedCents(48, 1), nudgedCents(10, -30)], [50, -50, 49, -20]);
  assert.equal(nudgedCents(7, "x"), 7, "a step that is no number changes nothing");
  assert.equal(centsToastText(-35), "Fine tune −35¢ · A 440 Hz now sounds at 431.2 Hz");
  assert.equal(centsToastText(0), "Fine tune 0¢ · A 440 Hz sounds at 440 Hz");
});

test("back to the original key (\\): the toast names the fine tune only when it was set", () => {
  assert.equal(resetKeyText({ shifted: false, cents: 0 }), "");
  assert.equal(resetKeyText({ shifted: true, cents: 0 }), "Back to the original key.");
  assert.equal(resetKeyText({ shifted: false, cents: -35 }), "Back to the original key and fine tune 0¢.");
  assert.equal(resetKeyText({ shifted: true, cents: 5 }), "Back to the original key and fine tune 0¢.");
});

test("the switch's toast says what it did", () => {
  assert.equal(switchToastText(true), "Key change for YouTube is switched on.");
  assert.equal(switchToastText(false), YOUTUBE_KEY_OFF_TEXT);
});

test("the Key menu names each choice by the key heard and shown, and no two alike where the audio follows", () => {
  // A D minor score with a recording 2 semitones above it: the original key reads "+2" (E minor).
  assert.equal(keyMenuShift({ shift: 0, offset: 2, audioFollows: true }), 2);
  assert.equal(keyMenuShift({ shift: -2, offset: 2, audioFollows: true }), 0);
  const names = (offset, audioFollows) =>
    Array.from({ length: 25 }, (_, i) => keyMenuShift({ shift: i - 12, offset, audioFollows }));
  for (const offset of [-12, -5, -2, 0, 2, 7, 12]) {
    const heard = names(offset, true);
    assert.equal(new Set(heard).size, 25, `offset ${offset}: 25 different names`);
    assert.deepEqual(heard, heard.map((_, i) => offset + i - 12), "o + u, past the score's ±12 too");
  }
  // At +2, u = +10, +11, +12 play 12, 13 and 14 semitones above the score: D minor, E♭ minor, E minor.
  assert.deepEqual(names(2, true).slice(-3), [12, 13, 14]);
  // Where Key moves the score only, the choices past ±12 show the same score: they are named as engraved.
  assert.deepEqual(names(2, false).slice(-3), [12, 12, 12]);
  assert.deepEqual(names(-2, false).slice(0, 3), [-12, -12, -12]);
  // Sounds (offset 0) is as it always was: the shift alone.
  assert.deepEqual(names(0, true), names(0, false));
});

test("a session without sheet music hides Score vs recording", () => {
  const caps = sourceCapabilities("recording", { hasScore: false, engine: WORKLET });
  const view = toneView({ source: "recording", caps, ready: true });
  assert.deepEqual([view.offset.shown, view.offset.enabled, view.eq.enabled], [false, false, true]);
});

// ── src/styles/tone.css ─────────────────────────────────────────────────────────────────────────────
const css = readFileSync(new URL("../src/styles/tone.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
function selectorLists(source) {
  const lists = [];
  let start = 0;
  for (let i = 0; i < source.length; i++) {
    if (source[i] === "{") {
      const prelude = source.slice(start, i).trim();
      if (prelude && !prelude.startsWith("@")) lists.push(prelude);
      start = i + 1;
    } else if (source[i] === "}" || source[i] === ";") start = i + 1;
  }
  return lists;
}

test("tone.css keeps every :popover-open selector in a rule of its own", () => {
  const lists = selectorLists(css);
  assert.ok(lists.some((list) => list.includes(":popover-open")), "the check is not vacuous");
  const split = (list) => {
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
    return [...out, current.trim()];
  };
  const mixed = lists.map(split).filter((s) => s.some((x) => x.includes(":popover-open")) && s.some((x) => !x.includes(":popover-open")));
  assert.deepEqual(mixed, []);
});

test("without the Popover API the Tone button is hidden (it only opens its popover)", () => {
  assert.match(css, /@supports not selector\(:popover-open\)\s*\{[^}]*#tone-btn[^}]*\{\s*display:\s*none;/);
});
