// The file the desktop app is asked to open by a path on its command line ("Open with", or a file
// dropped on OpenStand.exe): a score, or an audio file, which the page opens as a recording
// (src/practice/sessions.js decides by the same extensions). Pure, for tests/desktop-open-file.
import { extname, isAbsolute } from "node:path";
import { AUDIO_EXTENSIONS, AUDIO_LIMIT } from "./links-proxy.mjs";

export const SCORE_EXTENSIONS = ["sib", "mxl", "xml", "musicxml"];
// The audio a link downloads, and the audio inside video files, as the app's own pickers accept.
export const AUDIO_FILE_EXTENSIONS = [...AUDIO_EXTENSIONS, "webm", "mp4"];
export const SCORE_LIMIT = 32 * 1024 * 1024;
// As large as a downloaded link's audio may be.
export const AUDIO_FILE_LIMIT = AUDIO_LIMIT;

// "score", "audio", or "" for a file OpenStand does not open.
export function openedKind(path) {
  const extension = extname(String(path ?? "")).slice(1).toLowerCase();
  if (SCORE_EXTENSIONS.includes(extension)) return "score";
  if (AUDIO_FILE_EXTENSIONS.includes(extension)) return "audio";
  return "";
}

// The first absolute path on a command line to a file OpenStand opens, or undefined.
export function fileArgument(argv) {
  if (!Array.isArray(argv)) return undefined;
  return argv.find((arg) => typeof arg === "string" && isAbsolute(arg) && openedKind(arg) !== "");
}

// Why the file cannot be opened ("" when it can): size in bytes; isFile false for a folder.
export function openProblem(path, { size, isFile = true }) {
  const kind = openedKind(path);
  if (!kind) return "Choose a score or an audio file.";
  const limit = kind === "audio" ? AUDIO_FILE_LIMIT : SCORE_LIMIT;
  if (!isFile || !(size <= limit)) {
    return kind === "audio"
      ? `Choose a recording smaller than ${Math.round(limit / 1048576)} MB.`
      : `Choose a score smaller than ${Math.round(limit / 1048576)} MB.`;
  }
  return "";
}

// The title of the error box that says why.
export const problemTitle = (path) =>
  openedKind(path) === "audio" ? "Couldn’t open this recording" : "Couldn’t open this score";
