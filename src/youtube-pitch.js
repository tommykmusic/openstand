// Key change for YouTube videos, the page's half. The desktop and Android apps put a small controller into
// YouTube's embedded player (src/youtube-pitch/frame/controller.js explains how); this module finds out
// whether the app can do that, tells it whether to, keeps the key the user wants and sends it to every new
// player frame, and turns the frame's answers into what the Key control and the Tone popover show.
//
// YouTube's API policies do not allow changing a video's audio without YouTube's written permission, and
// OpenStand has none (see PRIVACY.md and the README). So it runs only in the desktop and Android apps, the
// injected code stays dormant until a key other than the original is asked for, and the localStorage
// setting openstand-yt-key ("on" by default, or "off") switches it off at the source: while it is off the
// apps put nothing into YouTube's players, and a player whose sound has already been through Web Audio is
// replaced by a new one.
//
//   const ytKey = createYouTubeKeyChange({        // before the first YouTube player
//     onChange: (view) => render(view),
//     reloadPlayer: () => yt.reloadPlayer().catch(showPlayerError),
//   });
//   yt.onFrame = (iframe) => ytKey.attach(iframe);   // src/youtube.js: each new player, and null when it goes
//   ytKey.set(shift, cents);                         // the practice shift and the fine tune, on every change
//   ytKey.setTone({ eq, focus });                    // the Tone popover's EQ and focus preset (either one)
//   ytKey.setEnabled(checked);                       // the "Change the video's key" switch
//   ytKey.view;                                      // what to show now; onChange gets each new one
//
// The EQ and focus travel with the key: the frame's "set" command carries eq ({ bass, mid, treble } in
// dB) when it is not flat and focus when it is not "off", and its status reports them the same way. A
// tone other than flat and off engages the frame just as a key other than the original does.

import { FOCUS_PRESETS, eqSettings, isFlatEq } from "./practice/key.js";

export const YOUTUBE_KEY_SETTING = "openstand-yt-key";

const EMBED_ORIGIN = "https://www.youtube-nocookie.com";
const SEMITONES_MAX = 12;
const CENTS_MAX = 50;
const ANSWER_TIMEOUT_MS = 3000;
// A frame that reports another key than the one sent gets it again, at most this often: a set can cross a
// status already on its way, and one sent before the controller was injected is lost.
const RESEND_INTERVAL_MS = 1000;
const FRAME_STATES = new Set(["dormant", "ready", "shifting", "bypassed", "unavailable"]);

// One plain sentence for each reason the video's key is not changing.
export const YOUTUBE_KEY_TEXT = Object.freeze({
  browser: "Key change for YouTube needs the OpenStand desktop or Android app.",
  "old-webview": "Key change for YouTube needs a newer Android System WebView. Update it from Google Play.",
  failed: "Key change for YouTube isn’t working in this app.",
  "no-answer": "The YouTube player isn’t answering, so the video’s key can’t change.",
  protected: "This video is protected, so its key can’t change.",
  ad: "Key change resumes after the ad.",
  "no-video": "Key change starts when the video loads.",
  suspended: "Key change starts when the video plays.",
  "no-audio": "Key change isn’t working for this video.",
  "attach-failed": "Key change isn’t working for this video.",
  "engine-failed": "Key change isn’t working for this video.",
});

// A whole number within ±limit; anything else is 0 (and so is -0).
function clampWhole(value, limit) {
  const number = Math.round(Number(value));
  return Number.isFinite(number) ? Math.min(limit, Math.max(-limit, number)) || 0 : 0;
}

const readFocus = (name) => (FOCUS_PRESETS.includes(name) ? name : "off");
const sameEq = (a, b) => a.bass === b.bass && a.mid === b.mid && a.treble === b.treble;
// What the frame plays at the original key and with the tone untouched.
const ORIGINAL = Object.freeze({ semitones: 0, cents: 0, eq: eqSettings(null), focus: "off" });

// Whether this app can change a YouTube video's key: { supported, reason }. The desktop preload offers the
// switch for its main process. The Android bridge says whether its WebView can take the document-start
// script, and the app then puts its switch, the openstandYouTubeKey object, into this page.
export function youTubeKeyChangeSupport(win = globalThis) {
  if (typeof win.openstand?.setYouTubeKeyChange === "function") return { supported: true, reason: null };
  const android = win.openstandAndroid;
  if (typeof android?.ytPitchCapability !== "function") return { supported: false, reason: "browser" };
  try {
    const answer = JSON.parse(android.ytPitchCapability());
    if (answer?.available !== true) {
      return { supported: false, reason: answer?.reason === "old-webview" ? "old-webview" : "failed" };
    }
    if (typeof win.openstandYouTubeKey?.postMessage === "function") return { supported: true, reason: null };
  } catch {
    // Not JSON: the app is not answering as it should.
  }
  return { supported: false, reason: "failed" };
}

// Tells the app whether to put the controller into the YouTube players that load from now on, through the
// switch that youTubeKeyChangeSupport found.
function switchInjection(win, on) {
  if (typeof win.openstand?.setYouTubeKeyChange === "function") win.openstand.setYouTubeKeyChange(on);
  else win.openstandYouTubeKey.postMessage(on ? "on" : "off");
}

function readSetting(win) {
  try {
    return win.localStorage?.getItem(YOUTUBE_KEY_SETTING) !== "off";
  } catch {
    return true; // storage refused: the default
  }
}

function writeSetting(win, on) {
  try {
    win.localStorage?.setItem(YOUTUBE_KEY_SETTING, on ? "on" : "off");
  } catch {
    // Storage refused: the switch still holds until the app closes.
  }
}

// A status from the frame, checked field by field, or null.
function readStatus(data) {
  if (!data || typeof data !== "object" || data.openstandPitch !== 1 || data.type !== "status") return null;
  if (!FRAME_STATES.has(data.state) || !Number.isInteger(data.semitones) || !Number.isInteger(data.cents)) {
    return null;
  }
  return {
    state: data.state,
    reason: typeof data.reason === "string" ? data.reason : null,
    engine: typeof data.engine === "string" ? data.engine : null,
    latencyMs: Number.isFinite(data.latencyMs) ? data.latencyMs : null,
    semitones: data.semitones,
    cents: data.cents,
    // Left out while flat and off (and by a frame from before the EQ).
    eq: eqSettings(data.eq),
    focus: readFocus(data.focus),
  };
}

// The view, given to onChange whenever it changes:
//   state         "unavailable" | "off" | "waiting" (for the player's first answer) | "dormant" | "ready"
//                 | "shifting" | "bypassed" (a shift is wanted but held for now)
//   reason        why it is unavailable or bypassed (a key of YOUTUBE_KEY_TEXT), else null
//   text          the sentence for that reason, else ""
//   supported     this app can change a video's key: the Tone popover and its switch belong on YouTube
//   enabled       the openstand-yt-key setting
//   audioFollows  the Key control moves the video's audio too; when false it is "Score only"
//   semitones, cents   the key wanted
//   engine, latencyMs  from the frame: how it shifts, and how far its sound runs behind the picture
//                      ("shifting" with latencyMs 0: only the tone changes, which adds no delay)
//
// reloadPlayer() must replace the YouTube player with a new one at the same video and position, as
// YouTubeAudioController.reloadPlayer in src/youtube.js does: a player still loading included, and with no
// player, nothing. It is called when the switch goes off while the player's sound has been through Web
// Audio, and when it goes on before any player has answered. What it returns is ignored, so it handles its
// own failure.
export function createYouTubeKeyChange({
  onChange = () => {},
  reloadPlayer = () => {},
  win = globalThis,
} = {}) {
  const support = youTubeKeyChangeSupport(win);
  let enabled = readSetting(win);
  let wanted = { ...ORIGINAL };
  let frame = null; // the player's <iframe>
  let status = null; // the frame's last status
  let unanswered = false;
  let answerTimer = 0;
  let resendTimer = 0;
  let lastSetAt = -Infinity;
  let replacing = false; // a new player has been asked for in place of this frame's
  let lastEmitted = "";
  let view = null;

  // What the frame should play: the wanted key and tone, or the original ones while the setting is off.
  const target = () => (enabled ? wanted : ORIGINAL);

  // The app's switch holds for the player documents that start loading afterwards, so it is set before the
  // first player, and again on every switch.
  function allowInjection() {
    try {
      switchInjection(win, enabled);
    } catch {
      // A switch that throws leaves the app as it was; the player's answers, or their absence, show it.
    }
  }

  // A new player in place of the one there or loading, asked for at most once per player.
  function replacePlayer() {
    if (replacing) return;
    replacing = true;
    reloadPlayer();
  }

  function makeView() {
    let state = "waiting";
    let reason = null;
    let answer = null;
    if (!support.supported) {
      state = "unavailable";
      reason = support.reason;
    } else if (!enabled) {
      state = "off";
    } else if (unanswered) {
      state = "unavailable";
      reason = "no-answer";
    } else if (status) {
      answer = status;
      state = status.state;
      reason = status.reason;
    }
    const held = state === "unavailable" || (state === "bypassed" && reason === "protected");
    return {
      state,
      reason,
      text: (reason && YOUTUBE_KEY_TEXT[reason]) || "",
      supported: support.supported,
      enabled,
      audioFollows: support.supported && enabled && !held,
      semitones: wanted.semitones,
      cents: wanted.cents,
      engine: answer?.engine ?? null,
      latencyMs: answer?.latencyMs ?? null,
    };
  }

  function emit() {
    view = makeView();
    const key = JSON.stringify(view);
    if (key === lastEmitted) return;
    lastEmitted = key;
    onChange(view);
  }

  function send(message) {
    const frameWindow = frame?.contentWindow;
    if (!frameWindow) return;
    frameWindow.postMessage({ openstandPitch: 1, ...message }, EMBED_ORIGIN);
    if (answerTimer) return;
    answerTimer = setTimeout(() => {
      answerTimer = 0;
      unanswered = true;
      emit();
    }, ANSWER_TIMEOUT_MS);
  }

  function sendKey() {
    const { semitones, cents, eq, focus } = target();
    lastSetAt = Date.now();
    const message = { cmd: "set", semitones, cents };
    if (!isFlatEq(eq)) message.eq = { ...eq };
    if (focus !== "off") message.focus = focus;
    send(message);
  }

  // A new player document starts at the original key, so a frame that holds another key than the one
  // wanted gets it (again).
  function reconcile() {
    clearTimeout(resendTimer);
    resendTimer = 0;
    if (!status) return;
    const key = target();
    const same =
      status.semitones === key.semitones && status.cents === key.cents && sameEq(status.eq, key.eq) && status.focus === key.focus;
    if (same) return;
    const wait = lastSetAt + RESEND_INTERVAL_MS - Date.now();
    if (wait > 0) resendTimer = setTimeout(reconcile, wait);
    else sendKey();
  }

  function onMessage(event) {
    if (!frame || event.source !== frame.contentWindow || event.origin !== EMBED_ORIGIN) return;
    const next = readStatus(event.data);
    if (!next) return;
    clearTimeout(answerTimer);
    answerTimer = 0;
    unanswered = false;
    status = next;
    reconcile();
    emit();
    // Switched off, but a shift reached the frame first and its video's sound went to Web Audio.
    if (!enabled && status.engine) replacePlayer();
  }

  function forgetFrame() {
    clearTimeout(answerTimer);
    clearTimeout(resendTimer);
    answerTimer = 0;
    resendTimer = 0;
    frame = null;
    status = null;
    unanswered = false;
    lastSetAt = -Infinity;
    replacing = false;
  }

  // In a browser nothing is ever sent to the player, so there is nothing to listen for either.
  if (support.supported) {
    win.addEventListener("message", onMessage);
    allowInjection();
  }
  // The first view is read from .view; onChange hears only of changes.
  view = makeView();
  lastEmitted = JSON.stringify(view);

  return {
    get view() {
      return view;
    },
    // The player's <iframe> once it can take commands, or null when it has gone.
    attach(iframe) {
      if ((iframe || null) === frame) return;
      forgetFrame();
      frame = iframe || null;
      if (frame && support.supported && enabled) send({ cmd: "ping" });
      emit();
    },
    set(semitones, cents = 0) {
      const next = { semitones: clampWhole(semitones, SEMITONES_MAX), cents: clampWhole(cents, CENTS_MAX) };
      if (next.semitones === wanted.semitones && next.cents === wanted.cents) return;
      wanted = { ...wanted, ...next };
      if (frame && support.supported && enabled) sendKey();
      emit();
    },
    // The Tone popover's EQ ({ bass, mid, treble }, whole dB within ±12) and focus preset; a field left
    // out keeps its value. Kept for every new player, and sent while key change is on.
    setTone({ eq = wanted.eq, focus = wanted.focus } = {}) {
      const next = { eq: eqSettings(eq), focus: readFocus(focus) };
      if (sameEq(next.eq, wanted.eq) && next.focus === wanted.focus) return;
      wanted = { ...wanted, ...next };
      if (frame && support.supported && enabled) sendKey();
      emit();
    },
    setEnabled(on) {
      if (Boolean(on) === enabled) return;
      enabled = Boolean(on);
      writeSetting(win, enabled);
      let replace = false;
      if (support.supported) {
        allowInjection();
        if (frame) sendKey(); // off: the original key at once; on: the wanted one
        // Off: a new player if this one's <video> went to Web Audio, where it stays until its document goes.
        // On: a new player unless this one has answered, since one there or still loading may have started
        // without the controller (with no player at all, reloadPlayer has nothing to do).
        replace = enabled ? !status : Boolean(status?.engine);
      }
      emit();
      if (replace) replacePlayer();
    },
    destroy() {
      if (support.supported) win.removeEventListener("message", onMessage);
      forgetFrame();
    },
  };
}
