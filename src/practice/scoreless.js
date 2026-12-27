// Sessions without sheet music: a YouTube video or an audio file practised on its own.
// Pure rules: where an opened audio file goes, the words of the title area, the library search that
// "Add sheet music" starts with, and the session restored on start. main.js keeps the state;
// src/practice/session-store.js keeps what stays on the device.

import { clockLength } from "./recording-status.js";

// The last session without sheet music, as its recent entry (sessions.js recentEntry) in JSON: it
// opens again on the next start, until a score is opened.
export const LAST_SESSION_KEY = "openstand-session";

// Library > Recordings, the category of the recent sessions without sheet music.
export const RECORDINGS_CATEGORY = "__recordings__";

// Where an audio file opened with Open, drag and drop or "Open with" goes:
//   "attach"   the open score's Recording (the toast then offers "Open without sheet music instead");
//   "session"  a session without sheet music: no score is open, or the open score is the first-run
//              demo, which the user never chose.
export function audioOpenTarget({ hasScore = false, demoUnchosen = false } = {}) {
  return hasScore && !demoUnchosen ? "attach" : "session";
}

const AUDIO_EXTENSION = /\.(?:mp3|m4a|aac|wav|flac|ogg|oga|opus|webm|mp4)$/i;
const PLACEHOLDER_VIDEO = /^YouTube video \([A-Za-z0-9_-]{11}\)$/;
const clean = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

// Whether a video's title is only the name the app gives a video YouTube has not named yet
// ("YouTube video (<id>)", from a pasted link), or no title at all.
export const isPlaceholderVideoTitle = (title) => !clean(title) || PLACEHOLDER_VIDEO.test(clean(title));

// The title a session shows for its recording: the video's title, or the file's name without its
// audio extension ("Kyriaki.mp3" is "Kyriaki").
export function sessionTitle(entry) {
  if (!entry) return "";
  if (entry.kind === "youtube") return clean(entry.title) || "YouTube video";
  const name = clean(entry.name);
  return clean(name.replace(AUDIO_EXTENSION, "")) || name || "Recording";
}

// What youtube.js and the chooser call the channel of a video opened from its link: not a channel.
const NO_CHANNEL = "Direct link";

// The line under the title: "YouTube · Channel · 3:12" or "Recording · 3:12".
export function sessionDetail(entry) {
  if (!entry) return "";
  if (entry.kind === "youtube") {
    const channel = clean(entry.channel);
    return ["YouTube", channel === NO_CHANNEL ? "" : channel, clean(entry.duration)].filter(Boolean).join(" · ");
  }
  const seconds = Number(entry.duration);
  return ["Recording", seconds > 0 ? clockLength(seconds) : ""].filter(Boolean).join(" · ");
}

// ── "Add sheet music": the library search from the recording's title ────────────────────────────
// Words that describe a video or a file rather than the song, longest first so "official video" goes
// before "video". Matched as whole words, accents and case aside.
const NOISE = [
  "official music video", "official lyric video", "official video", "official audio", "lyric video",
  "lyrics video", "with lyrics", "music video", "video clip", "videoclip", "full song", "remastered",
  "remaster", "lyrics", "audio", "video", "live", "hd", "hq", "4k", "στίχοι", "στιχοι", "ζωντανά", "ζωντανα",
];
const NOISE_PATTERNS = NOISE.map(
  (phrase) => new RegExp(`(?<![\\p{L}\\p{N}])${phrase.replace(/\s+/g, "\\s+")}(?![\\p{L}\\p{N}])`, "giu"),
);
// What separates an artist from a title: " - ", " – ", " — ", " | ", " / " and ": ".
const SEPARATORS = /\s[-–—|/]\s|:\s/u;

function withoutNoise(text) {
  let words = text
    .replace(AUDIO_EXTENSION, "")
    .replace(/[([{【][^)\]}】]*[)\]}】]/gu, " ") // "(Official Video)", "[HD]"
    .replace(/[_]+/g, " ")
    .replace(/\s+/g, " ");
  for (const pattern of NOISE_PATTERNS) words = words.replace(pattern, " ");
  return words
    .replace(/^\s*\d{1,3}\s*[-.)]?\s+/u, "") // a track number: "01 - ", "3. "
    .replace(/["«»“”„]/gu, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—|/:,.]+|[\s\-–—|/:,.]+$/gu, "")
    .trim();
}

// The searches to try for a session's sheet music, the whole title first, then each part of an
// "Artist - Title" (the part after the separator first: it is most often the song). No search ("")
// for a video whose title YouTube has not told yet.
export function sheetMusicQueries(title) {
  const text = clean(title);
  if (!text || PLACEHOLDER_VIDEO.test(text)) return [""];
  const pieces = text.replace(AUDIO_EXTENSION, "").split(SEPARATORS);
  const whole = withoutNoise(pieces.join(" "));
  // A piece that is only a number is a track number.
  const parts = pieces.map(withoutNoise).filter((part) => part && !/^\d+$/.test(part));
  const ordered = parts.length > 1 ? [...parts.slice(1).reverse(), parts[0]] : [];
  const seen = new Set();
  const queries = [];
  for (const query of [whole, ...ordered]) {
    const words = query.slice(0, 120).trim();
    const key = words.toLocaleLowerCase();
    if (!words || seen.has(key)) continue;
    seen.add(key);
    queries.push(words);
  }
  return queries.length ? queries : [""];
}

// The search the library opens with: of the queries, the one with the fewest results that still
// has some (the most specific), the earlier one on a tie; the first when none finds a score.
// countMatches(query) tells how many scores a search finds.
export function pickSheetMusicQuery(queries, countMatches) {
  const list = queries?.length ? queries : [""];
  let best = null;
  let bestCount = Infinity;
  for (const query of list) {
    const count = Number(countMatches(query)) || 0;
    if (count > 0 && count < bestCount) {
      best = query;
      bestCount = count;
    }
  }
  return best ?? list[0];
}
