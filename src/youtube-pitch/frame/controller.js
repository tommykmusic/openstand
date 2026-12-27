// OpenStand's key change inside YouTube's embedded player: the <video>'s audio goes through Web Audio and a
// pitch shifter in the player's own frame. While OpenStand's key change is switched on, the desktop app runs
// this in the youtube-nocookie embed frame as soon as its document exists (desktop/youtube-pitch.mjs), and
// the Android app registers it as a document-start script for that origin (PracticeActivity.java), so it can
// be there before YouTube's own scripts. It runs in the page's own world, so it keeps to plain DOM and Web
// Audio calls and never turns strings into code or markup, which the embed's Trusted Types policy would
// refuse.
//
// It stays dormant until OpenStand asks for a key other than the original, or a tone other than flat (the
// Tone popover's EQ and focus, tone-chain.js): no AudioContext, no createMediaElementSource, the video's
// sound untouched. The first change hands the <video>'s audio to an AudioContext for good
// (createMediaElementSource cannot be undone, and the element then plays only through that context), so
// from then on the original key is the element's direct path through the context. Both paths, direct
// and shifted, go through the tone chain, which passes the sound unchanged while the tone is flat. The context therefore stays open, and running, for the frame's life: if YouTube swaps its
// <video>, the old element keeps its direct path, and gets its own source back if YouTube returns it. Ads
// and DRM-protected media are never shifted, and a protected video is never engaged at all.
//
// Protocol with the parent page, over postMessage; both directions are checked by origin:
//   OpenStand → frame  { openstandPitch: 1, cmd: "set", semitones, cents, eq?, focus? }   (answered with a status)
//                      { openstandPitch: 1, cmd: "ping" }
//   frame → OpenStand  { openstandPitch: 1, type: "status", state, reason?, engine?, latencyMs?,
//                        semitones, cents, eq?, focus? }
// eq is { bass, mid, treble } in whole dB (±12), there only when not flat; focus is "bouzouki" or
// "lessbass", there only when not "off". A set without them asks for a flat tone.
// The frame also sends a status when it installs and whenever its state changes. `engine` is there once a
// <video>'s audio has gone to Web Audio, and stays for the frame's life. States:
//   dormant      nothing touched (also while the first AudioContext starts)
//   ready        engaged, at the original key with the tone flat: the sound passes through unchanged
//   shifting     playing the wanted key and tone, latencyMs behind the video (0 when only the tone
//                changes: the EQ and focus add no delay)
//   bypassed     a change is wanted but the audio stays as it is for now; reason "no-video", "protected",
//                "ad" or "suspended" (the AudioContext is not running: a play, or the next set, starts it)
//   unavailable  it cannot work in this frame; reason "no-audio", "attach-failed" or "engine-failed"
import { createPitchShifter } from "./pitch-shifter.js";
import { createScriptProcessorEngine, createTrackPump, hasTrackPump } from "./engines.js";
import { FOCUS_PRESETS, ToneChain, isFlatEq, toneEq } from "./tone-chain.js";

// Marks a frame that already runs the controller, so a second injection only announces it again.
const INSTALLED = Symbol.for("openstand.youtubePitch");
const SEMITONES_MAX = 12;
const CENTS_MAX = 50;
// Without a user gesture reaching this frame, Chromium keeps a new AudioContext suspended and leaves
// resume() pending. The video's audio must not be handed to such a context, because it would go silent.
const START_TIMEOUT_MS = 1500;
const FADE_TIME_CONSTANT = 0.012; // s, for setTargetAtTime: settled after about 60 ms
const FADE_MS = 120; // after fading back to the direct path, the engine stops

// A whole number within ±limit; anything else is 0 (and so is -0).
function clampWhole(value, limit) {
  const number = Math.round(Number(value));
  return Number.isFinite(number) ? Math.min(limit, Math.max(-limit, number)) || 0 : 0;
}

// config: { parentOrigin, bufferSize } — the origin of the app page that embeds the player, and the
// ScriptProcessor buffer size for the fallback engine. Returns whether the controller runs in this frame.
export function installOpenStandPitch(win, config) {
  const existing = win[INSTALLED];
  if (existing) return existing.announce();
  const { parentOrigin } = config;
  const ancestors = win.location.ancestorOrigins;
  // Only the player that OpenStand's own page embeds: a frame whose parent is the app page, at the top.
  if (win.parent === win || !ancestors || ancestors.length !== 1 || ancestors[0] !== parentOrigin) {
    return false;
  }
  const doc = win.document;
  // Elements whose current source fired "encrypted"; a new source (loadstart) is judged on its own.
  const encryptedMedia = new WeakSet();
  // Each <video> whose audio went to the context, with its { source, direct } path: kept for good, since
  // the element can play only through that path from then on.
  const paths = new WeakMap();
  let semitones = 0;
  let cents = 0;
  let eq = toneEq(null); // the tone: EQ in dB and focus preset
  let focus = "off";
  let audio = null; // { context, wet, tone, toneKey, shifter, engineKind }, from the first engaged <video> on
  // The <video> the engine works on: { media, source, direct, engine, mode, timer, listeners }.
  let graph = null;
  let engaging = false; // the first AudioContext is starting
  let contextBlocked = false; // the last AudioContext did not start; tried again on the next set or play
  let failure = null;
  let watching = false;
  let lastPosted = "";

  const shiftWanted = () => semitones !== 0 || cents !== 0;
  const toneWanted = () => focus !== "off" || !isFlatEq(eq);
  const changeWanted = () => shiftWanted() || toneWanted();
  const findMedia = () => doc.querySelector("video.html5-main-video") || doc.querySelector("video");

  // YouTube marks ads with classes on the player element.
  function adShowing() {
    const classes = doc.getElementById("movie_player")?.classList;
    return Boolean(classes && (classes.contains("ad-showing") || classes.contains("ad-interrupting")));
  }

  // Why a wanted shift cannot apply right now, or null.
  function holdReason() {
    const media = graph ? graph.media : findMedia();
    if (!media) return "no-video";
    if (media.mediaKeys || encryptedMedia.has(media)) return "protected";
    if (adShowing()) return "ad";
    if (audio ? audio.context.state !== "running" : contextBlocked) return "suspended";
    return null;
  }

  function status() {
    const report = { openstandPitch: 1, type: "status", state: "dormant", semitones, cents };
    if (!isFlatEq(eq)) report.eq = { ...eq };
    if (focus !== "off") report.focus = focus;
    if (audio) report.engine = audio.engineKind;
    if (failure) {
      report.state = "unavailable";
      report.reason = failure;
    } else if (changeWanted()) {
      const reason = holdReason();
      if (reason) {
        report.state = "bypassed";
        report.reason = reason;
      } else if (graph) {
        report.state = "shifting";
        report.latencyMs = shiftWanted() ? Math.round(delayMs(graph)) : 0;
      }
    } else if (audio) {
      report.state = "ready";
    }
    return report;
  }

  // Sends the status to the parent page; unless forced, only when it changed.
  function post(force) {
    const message = status();
    const key = JSON.stringify(message);
    if (!force && key === lastPosted) return;
    lastPosted = key;
    // A frame that has been removed has no parent any more.
    win.parent?.postMessage(message, parentOrigin);
  }

  function refresh() {
    update();
    post(false);
  }

  function update() {
    if (failure) return;
    const wanted = changeWanted();
    if (wanted) watch();
    if (graph && !graph.media.isConnected) {
      const media = findMedia();
      // YouTube replaced the <video> the engine works on: let it go, and a wanted change takes the new one.
      if (media && media !== graph.media) detach();
    }
    if (!graph && wanted && !holdReason()) {
      if (audio) attach(audio.context, findMedia());
      else if (!engaging) engage();
    }
    const held = Boolean(holdReason());
    if (graph) route(shiftWanted() && !held);
    // Ads, protected media and a <video> not engaged yet pass through with the tone flat, as unshifted.
    if (audio) applyTone(Boolean(graph) && !held && toneWanted());
  }

  // Sets the tone chain to the wanted tone, or flat; only a change reaches the filters.
  function applyTone(active) {
    const next = active ? { eq, focus } : { eq: toneEq(null), focus: "off" };
    const key = JSON.stringify(next);
    if (audio.toneKey === key) return;
    audio.toneKey = key;
    audio.tone.setEq(next.eq);
    audio.tone.setFocus(next.focus);
  }

  // Resolves to whether the context runs.
  function startContext(context) {
    if (context.state === "running") return Promise.resolve(true);
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), START_TIMEOUT_MS);
      context.resume().then(
        () => {
          clearTimeout(timer);
          resolve(context.state === "running");
        },
        () => {
          clearTimeout(timer);
          resolve(false);
        },
      );
    });
  }

  // The first shift: an AudioContext that runs, and only then the <video>.
  async function engage() {
    engaging = true;
    let context;
    try {
      context = new win.AudioContext({ latencyHint: "interactive" });
    } catch {
      engaging = false;
      failure = "no-audio";
      post(false);
      return;
    }
    const started = await startContext(context);
    engaging = false;
    if (!started) contextBlocked = true;
    // The wanted key and tone, the player or an ad may have changed while the context started.
    if (started && changeWanted() && !holdReason()) attach(context, findMedia());
    // A context that took no <video> goes, and the frame stays dormant.
    if (!audio) context.close().catch(() => {});
    refresh();
  }

  // Makes `media` the <video> the engine works on, handing its audio to the context the first time.
  function attach(context, media) {
    let path = paths.get(media);
    if (!path) {
      let source;
      try {
        source = context.createMediaElementSource(media);
      } catch {
        // Something else has already taken this element's audio.
        failure = "attach-failed";
        return;
      }
      const direct = context.createGain();
      audio ??= createAudio(context);
      source.connect(direct).connect(audio.tone.input);
      path = { source, direct };
      paths.set(media, path);
    }
    audio ??= createAudio(context);
    const listeners = new AbortController();
    const g = { media, ...path, listeners, engine: null, mode: "dry", timer: 0 };
    g.engine = createEngine(g);
    // A seek or a loop jump: audio from before the jump must not smear into the new position.
    media.addEventListener("seeking", () => audio.shifter.reset(), { signal: listeners.signal });
    graph = g;
  }

  // The shifted path and the tone chain after it, shared by every <video> the engine works on in turn;
  // each <video>'s direct path goes through the tone chain too.
  function createAudio(context) {
    const wet = context.createGain();
    wet.gain.value = 0;
    const tone = new ToneChain(context);
    wet.connect(tone.input);
    tone.output.connect(context.destination);
    context.addEventListener("statechange", refresh);
    return {
      context,
      wet,
      tone,
      toneKey: "",
      shifter: createPitchShifter({ sampleRate: context.sampleRate, channels: 2 }),
      engineKind: hasTrackPump(win) ? "track-pump" : "script-processor",
    };
  }

  function createEngine(g) {
    const { context, wet, shifter } = audio;
    if (audio.engineKind === "script-processor") {
      return createScriptProcessorEngine(context, g.source, wet, shifter, config.bufferSize);
    }
    return createTrackPump(win, context, g.source, wet, shifter, () => {
      engineFailed(g);
      refresh();
    });
  }

  // Lets go of the <video> that YouTube replaced. Its direct path stays: bound to the context for good,
  // that is how it is heard if YouTube plays it again.
  function detach() {
    const g = graph;
    graph = null;
    clearTimeout(g.timer);
    fade(g, 0);
    stopEngine(g);
    g.listeners.abort();
  }

  // How far the engine's output runs behind the video: the shifter's delay plus the engine's own.
  function delayMs(g) {
    return ((audio.shifter.latencySamples + g.engine.delayFrames) / audio.context.sampleRate) * 1000;
  }

  function fade(g, wet) {
    const now = audio.context.currentTime;
    g.direct.gain.setTargetAtTime(1 - wet, now, FADE_TIME_CONSTANT);
    audio.wet.gain.setTargetAtTime(wet, now, FADE_TIME_CONSTANT);
  }

  function stopEngine(g) {
    g.engine.stop();
    audio.shifter.reset();
    g.mode = "dry";
  }

  // An engine failed to start or broke while running. The ScriptProcessor takes over from the track pump,
  // from then on for every <video>; if it fails too, the direct path stays and key change is unavailable
  // in this frame.
  function engineFailed(g) {
    if (graph !== g || failure) return;
    clearTimeout(g.timer);
    fade(g, 0);
    stopEngine(g);
    if (g.engine.kind === "track-pump") {
      audio.engineKind = "script-processor";
      g.engine = createEngine(g);
    } else {
      failure = "engine-failed";
    }
  }

  function startEngine(g) {
    try {
      g.engine.start();
      return true;
    } catch {
      engineFailed(g);
      return failure ? false : startEngine(g);
    }
  }

  // The graph's modes: dry (direct path only), warming (engine filling, still on the direct path), wet
  // (shifted path only) and cooling (fading back to the direct path before the engine stops).
  function route(shift) {
    const g = graph;
    if (shift) {
      audio.shifter.setSemitones(semitones, cents);
      if (g.mode === "dry") {
        if (!startEngine(g)) return;
        g.mode = "warming";
        // Crossfade once the engine's output has filled, so the sound does not dip.
        g.timer = setTimeout(() => {
          g.mode = "wet";
          fade(g, 1);
        }, delayMs(g));
      } else if (g.mode === "cooling") {
        clearTimeout(g.timer);
        g.mode = "wet";
        fade(g, 1);
      }
    } else if (g.mode === "warming") {
      clearTimeout(g.timer);
      stopEngine(g);
    } else if (g.mode === "wet") {
      g.mode = "cooling";
      fade(g, 0);
      g.timer = setTimeout(() => stopEngine(g), FADE_MS);
    }
  }

  // Every <video> the context took plays only through it, so a context that has stopped running is
  // asked to run again.
  function resumeContext() {
    if (audio?.context.state === "suspended") audio.context.resume().catch(() => {});
  }

  // Starts with the first change asked for; until then the frame only listens for OpenStand's messages.
  function watch() {
    if (watching) return;
    watching = true;
    doc.addEventListener("play", onPlay, true);
    doc.addEventListener("encrypted", onEncrypted, true);
    doc.addEventListener("loadstart", onLoadStart, true);
    if (observePlayer()) return;
    // At document start (Android) neither the player nor even the root element exists yet, so observe the
    // Document itself until they do.
    const pageObserver = new win.MutationObserver(() => {
      if (!observePlayer()) return;
      pageObserver.disconnect();
      refresh();
    });
    pageObserver.observe(doc, { childList: true, subtree: true });
  }

  function observePlayer() {
    const player = doc.getElementById("movie_player");
    if (!player || !findMedia()) return false;
    new win.MutationObserver(refresh).observe(player, { attributes: true, attributeFilter: ["class"] });
    return true;
  }

  function onPlay() {
    // A play may come with a user gesture, which lets an AudioContext start.
    contextBlocked = false;
    resumeContext();
    refresh();
  }

  function onEncrypted(event) {
    encryptedMedia.add(event.target);
    refresh();
  }

  // The element starts loading a new source (YouTube plays the next video, or an ad, in the same <video>):
  // whether that one is protected is up to its own "encrypted" event and the element's mediaKeys.
  function onLoadStart(event) {
    encryptedMedia.delete(event.target);
    refresh();
  }

  function set(nextSemitones, nextCents, nextEq, nextFocus) {
    semitones = clampWhole(nextSemitones, SEMITONES_MAX);
    cents = clampWhole(nextCents, CENTS_MAX);
    eq = toneEq(nextEq);
    focus = typeof nextFocus === "string" && Object.hasOwn(FOCUS_PRESETS, nextFocus) ? nextFocus : "off";
    contextBlocked = false;
    resumeContext();
    update();
    post(true);
  }

  function onMessage(event) {
    if (event.source !== win.parent || event.origin !== parentOrigin) return;
    const data = event.data;
    if (!data || typeof data !== "object" || data.openstandPitch !== 1) return;
    // These messages are OpenStand's; YouTube's own listeners in this frame need not see them.
    event.stopImmediatePropagation();
    if (data.cmd === "set") set(data.semitones, data.cents, data.eq, data.focus);
    else if (data.cmd === "ping") post(true);
  }

  function announce() {
    post(true);
    return true;
  }

  Object.defineProperty(win, INSTALLED, { value: Object.freeze({ announce }) });
  win.addEventListener("message", onMessage, true);
  post(true);
  return true;
}
