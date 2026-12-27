// What the Recording dock says (src/practice/ui/recording-dock.js draws it): a title line, a quieter
// status line, the pick button's words and the loading progress, from the dock's state:
//
//   phase           "empty" (no file yet) | "loading" | "ready" | "error" | "relink" (its file is not
//                   kept on this device: choose it again)
//   name            the file's name
//   stage           while loading: "starting" (the audio engine) | "reading" | "decoding" | "preparing"
//   fraction        0..1 with "preparing" (the worklet engine only), else undefined
//   duration        seconds, once ready
//   channels, sourceChannels   once ready: a long stereo file is kept in mono (channels 1)
//   error           the message to show, in the error phase (RecordingError messages are ready to show)
//   notes           extra notes for the status line once ready: the speed hint, the fallback reason

import { relinkLabel } from "./sessions.js";

export const RECORDING_FORMATS = "MP3, M4A, WAV, FLAC or OGG";

const PHASES = new Set(["empty", "loading", "ready", "error", "relink"]);

// m:ss, or h:mm:ss from an hour. Whole seconds counted down, as the transport's clock counts them
// (main.js formatTime): a 42.6 s file is 0:42 in the dock and the title as under the timeline.
export function clockLength(seconds) {
  const total = Math.max(0, Math.floor((Number(seconds) || 0) + 0.00001));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

// The status line while a file loads.
export function loadingText(stage, fraction) {
  if (stage === "starting") return "Starting the audio engine…";
  if (stage === "decoding") return "Decoding…";
  if (stage === "preparing") {
    return Number.isFinite(fraction) ? `Preparing ${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%` : "Preparing…";
  }
  return "Reading…";
}

// How far the load is, 0..100, for the progress bar: reading and decoding fill the first half (the
// engines report no fraction there), preparing the rest.
export function loadingPercent(stage, fraction) {
  if (stage === "preparing") return 50 + Math.round(Math.min(1, Math.max(0, Number(fraction) || 0)) * 50);
  if (stage === "decoding") return 25;
  if (stage === "reading") return 10;
  return 0;
}

export function recordingDockText(state = {}) {
  const phase = PHASES.has(state.phase) ? state.phase : "empty";
  const name = String(state.name || "").trim();
  if (phase === "loading") {
    return {
      phase,
      title: name || "Recording",
      status: loadingText(state.stage, state.fraction),
      percent: loadingPercent(state.stage, state.fraction),
      pick: "Choose another file",
      primary: false,
    };
  }
  if (phase === "ready") {
    const mono = state.channels === 1 && state.sourceChannels > 1;
    const notes = (state.notes || []).map((note) => String(note || "").trim()).filter(Boolean);
    return {
      phase,
      title: name || "Recording",
      status: [clockLength(state.duration), mono ? "mono" : "", ...notes].filter(Boolean).join(" · "),
      percent: null,
      pick: "Choose another file",
      primary: false,
    };
  }
  if (phase === "relink") {
    // A recording whose file was not kept (too large, dropped for room, or refused by the device).
    const length = Number(state.duration) > 0 ? clockLength(state.duration) : "";
    return {
      phase,
      title: name || "Recording",
      status: [length, "Not kept on this device"].filter(Boolean).join(" · "),
      percent: null,
      pick: relinkLabel({ name }),
      primary: true,
    };
  }
  if (phase === "error") {
    return {
      phase,
      title: name || "This file could not be played",
      status: String(state.error || `Try an ${RECORDING_FORMATS} file.`),
      percent: null,
      pick: "Choose an audio file",
      primary: true,
    };
  }
  return {
    phase,
    title: "Your own recording",
    status: RECORDING_FORMATS,
    percent: null,
    pick: "Choose an audio file",
    primary: true,
  };
}
