// What the user typed or pasted into the "Practice a new song" chooser: a YouTube video, a direct link to an audio file
// (downloaded through the desktop or Android app), any other link (Spotify and SoundCloud included:
// OpenStand can't open their audio), or words to search YouTube for. Pure: no DOM, no network.

// File endings of a direct audio link. The desktop and Android proxies check the same list
// (desktop/links-proxy.mjs, android/.../LinksProxy.java).
export const AUDIO_LINK_EXTENSIONS = ["mp3", "m4a", "aac", "ogg", "oga", "opus", "wav", "flac"];

const MAX_TEXT = 2048;
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
  "youtu.be",
  "www.youtu.be",
]);
// Schemes a pasted link may start with that OpenStand never opens. Other "word:word" text (a title
// such as "Rondo:Allegro") is a search.
const REFUSED_SCHEMES = new Set([
  "javascript", "data", "file", "ftp", "ftps", "sftp", "mailto", "tel", "sms", "content", "blob",
  "about", "chrome", "intent", "vbscript", "ws", "wss", "magnet", "smb", "ssh", "git", "irc",
]);
// Bare host names OpenStand knows, so "youtu.be/…" works without https://.
const KNOWN_HOSTS = /^(?:(?:www|m|music)\.)?youtube\.com$|^youtu\.be$/;
// Streaming apps' own links ("spotify:track:…", "spotify:user:…:playlist:…", "soundcloud://sounds:…"):
// links to a service whose audio OpenStand can't open, named by the service, never words to search for.
const APP_SCHEMES = new Map([
  ["spotify", "Spotify"],
  ["soundcloud", "SoundCloud"],
  ["deezer", "Deezer"],
  ["tidal", "TIDAL"],
]);
// Such a link among other words (a share message).
const APP_LINK = /(?:^|\s)((?:spotify|soundcloud|deezer|tidal):[^\s<>"]+)/i;

// Classifies one pasted or typed text. Returns one of:
//   { kind: "empty" }
//   { kind: "youtube", videoId, start, url }   videoId null: a YouTube page that is not one video
//   { kind: "audio", url, name }               a direct link to an audio file
//   { kind: "other", url, site }               any other link, Spotify and SoundCloud included; site:
//                                              its host without "www." or "m." (the service's name
//                                              for an app link: "Spotify" for spotify:…)
//   { kind: "search", text }                   words to search YouTube for
//   { kind: "rejected", reason, scheme? }      reason: "scheme", "credentials", "invalid" or "too-long"
// A text with words around a link (a share message: "Listen to … on SoundCloud https://…") is
// classified by its first http(s) link, else by a streaming app's link in it.
export function classifyLink(input) {
  const text = String(input ?? "").replace(/\s+/g, " ").trim();
  if (!text) return { kind: "empty" };
  if (text.length > MAX_TEXT) return { kind: "rejected", reason: "too-long" };
  if (/\s/.test(text)) {
    const shared = text.match(/https?:\/\/[^\s<>"]+/i)?.[0] || text.match(APP_LINK)?.[1];
    return shared ? classifyLink(shared.replace(/[.,;:!?)\]}»”’]+$/u, "")) : { kind: "search", text };
  }
  const scheme = text.match(/^([a-z][a-z0-9+.-]*):/i)?.[1].toLowerCase();
  if (APP_SCHEMES.has(scheme)) return { kind: "other", url: text, site: APP_SCHEMES.get(scheme) };
  let href = null;
  if (scheme === "http" || scheme === "https") href = text;
  else if (scheme && (REFUSED_SCHEMES.has(scheme) || text.slice(scheme.length + 1).startsWith("//")))
    return { kind: "rejected", reason: "scheme", scheme };
  else if (bareWebAddress(text)) href = "https://" + text;
  if (!href) return { kind: "search", text };
  let url;
  try {
    url = new URL(href);
  } catch {
    return { kind: "rejected", reason: "invalid" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return { kind: "rejected", reason: "scheme", scheme: url.protocol.slice(0, -1) };
  if (url.username || url.password) return { kind: "rejected", reason: "credentials" };
  if (!url.hostname) return { kind: "rejected", reason: "invalid" };
  const startInHash = url.hash.startsWith("#t=") ? url.hash.slice(3) : "";
  url.hash = "";
  const host = url.hostname.replace(/\.$/, "");
  if (YOUTUBE_HOSTS.has(host)) return youTubeLink(url, host, startInHash);
  if (hasAudioExtension(url.pathname)) return { kind: "audio", url: url.href, name: lastSegment(url.pathname) };
  return { kind: "other", url: url.href, site: host.replace(/^(?:www|m)\.(?=.+\.)/, "") };
}

// A web address typed without https://: a known service, or a host with a path, or www.….
function bareWebAddress(text) {
  const match = text.match(/^((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,})(?::\d{1,5})?([/?#].*)?$/i);
  if (!match) return false;
  const host = match[1].toLowerCase();
  return KNOWN_HOSTS.test(host) || /^www\./.test(host) || Boolean(match[2] && match[2].length > 1);
}

// Whether a link's path ends in an audio file's ending (".mp3" and the rest).
export function hasAudioExtension(pathname) {
  const ext = decoded(String(pathname || "")).match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toLowerCase();
  return Boolean(ext) && AUDIO_LINK_EXTENSIONS.includes(ext);
}

function decoded(part) {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

function lastSegment(pathname) {
  const parts = String(pathname || "").split("/").filter(Boolean);
  return parts.length ? decoded(parts[parts.length - 1]) : "";
}

// ── YouTube ─────────────────────────────────────────────────────────────────────────────────────
function youTubeLink(url, host, startInHash) {
  const parts = url.pathname.split("/").filter(Boolean);
  let videoId = null;
  if (host.endsWith("youtu.be")) videoId = parts[0] || null;
  else if (parts[0] === "watch") videoId = url.searchParams.get("v");
  else if (["shorts", "embed", "live", "v", "e"].includes(parts[0])) videoId = parts[1] || null;
  if (parts[0] === "results" && url.searchParams.get("search_query")?.trim())
    return { kind: "search", text: url.searchParams.get("search_query").replace(/\s+/g, " ").trim() };
  if (!videoId || !VIDEO_ID.test(videoId)) return { kind: "youtube", videoId: null, start: 0, url: url.href };
  const start = youTubeStart(
    url.searchParams.get("t") ?? url.searchParams.get("start") ?? url.searchParams.get("time_continue") ?? startInHash,
  );
  return { kind: "youtube", videoId, start, url: `https://www.youtube.com/watch?v=${videoId}` + (start ? `&t=${start}s` : "") };
}

// A YouTube start time in whole seconds: "90", "90s", "1m30s", "1h2m3s" or "1:30". 0 if none.
export function youTubeStart(value) {
  const text = String(value ?? "").trim().toLowerCase();
  if (!text) return 0;
  let seconds = NaN;
  if (/^\d+(?:\.\d+)?s?$/.test(text)) seconds = parseFloat(text);
  else if (/^(?:\d+h)?(?:\d+m)?(?:\d+s)?$/.test(text)) {
    const [, h = 0, m = 0, s = 0] = text.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
    seconds = +h * 3600 + +m * 60 + +s;
  } else if (/^\d+(?::\d{1,2}){1,2}$/.test(text)) seconds = text.split(":").reduce((sum, part) => sum * 60 + +part, 0);
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(Math.floor(seconds), 24 * 3600) : 0;
}

// ── What the chooser does with a link ───────────────────────────────────────────────────────────
const REFUSED_TEXT = {
  scheme: "OpenStand opens only web links (https://…).",
  credentials: "Links with a user name or password can’t be opened.",
  invalid: "That link isn’t complete. Check it and try again.",
  "too-long": "That’s too long for a link or a search.",
};

const explain = (text, focus, tone = "error") => ({ action: "explain", text, focus, tone });

// What "Practice a new song" does with the text in its link field. native: whether the desktop or Android app's link routes are there (net.js
// nativeLinksAvailable). One of:
//   { action: "youtube", videoId, start }      open the video
//   { action: "search", query }                open the YouTube search for these words
//   { action: "download", url, name }          download the audio file
//   { action: "explain", text, tone, focus }   say why in the chooser; focus: the field to go on in
//                                              ("link" or "search"); tone "error" or "info"
export function linkPlan(input, { native = false } = {}) {
  const link = classifyLink(input);
  switch (link.kind) {
    case "empty":
      return explain("Paste a link first.", "link");
    case "rejected":
      return explain(REFUSED_TEXT[link.reason] || REFUSED_TEXT.invalid, "link");
    case "search":
      return { action: "search", query: link.text.slice(0, 200) };
    case "youtube":
      if (link.videoId) return { action: "youtube", videoId: link.videoId, start: link.start };
      return explain("That YouTube page isn’t one video. Paste a video’s link, or search YouTube.", "link");
    case "audio":
      if (native) return { action: "download", url: link.url, name: link.name };
      return explain("Audio links need the OpenStand desktop or Android app. In a browser, download the file, then use Open an audio file.", "link", "info");
    default:
      // Any other link, Spotify and SoundCloud included: one plain line, then the YouTube search
      // field, with nothing filled in from the link.
      return explain(`OpenStand can’t open audio from ${link.site}.`, "search", "info");
  }
}

// "Downloading 3.1 of 12.4 MB", or "Downloading 3.1 MB" while the size is unknown.
export function downloadProgressText(received, total = 0, locale = undefined) {
  if (!received && !total) return "Downloading…";
  const mb = (bytes) => (bytes / (1024 * 1024)).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return total > 0 ? `Downloading ${mb(received)} of ${mb(total)} MB` : `Downloading ${mb(received)} MB`;
}
