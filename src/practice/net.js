// The "Practice a new song" chooser's network client: the download of a direct audio
// link, through the desktop or Android app's /api/fetch-audio route (desktop/links-proxy.mjs,
// android/.../LinksProxy.java). A plain browser has no such route: nativeLinksAvailable() is false
// there.
//
// The apps answer an /api/ request, /api/youtube-search included, only when it carries this
// launch's token, which only OpenStand's own page can get (an embedded YouTube frame cannot).
// apiFetch adds it; every /api/ request goes through it.
import { AUDIO_LINK_EXTENSIONS } from "./links.js";

export const AUDIO_DOWNLOAD_LIMIT = 150 * 1024 * 1024;
// How long a request waits for the Android token, which the app hands to the page once it has
// loaded (PracticeActivity.onPageFinished).
const TOKEN_WAIT_MS = 5000;
const desktopTokens = new WeakMap();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Whether this is the desktop or the Android app, which can download audio links.
export function nativeLinksAvailable(win = globalThis.window) {
  return Boolean(win && (typeof win.openstand?.apiToken === "function" || win.openstandAndroid));
}

// This launch's token for the /api/ routes: "" in a plain browser (the Vite server needs none).
export async function apiToken(win = globalThis.window) {
  if (!win) return "";
  if (typeof win.openstand?.apiToken === "function") {
    let pending = desktopTokens.get(win);
    if (!pending) {
      pending = Promise.resolve()
        .then(() => win.openstand.apiToken())
        .then(
          (token) => (typeof token === "string" ? token : ""),
          () => "",
        );
      desktopTokens.set(win, pending);
    }
    const token = await pending;
    if (!token && desktopTokens.get(win) === pending) desktopTokens.delete(win); // ask again next time
    return token;
  }
  if (win.openstandAndroid) {
    for (let waited = 0; !win.__openstandBridgeToken && waited < TOKEN_WAIT_MS; waited += 50) await sleep(50);
    return typeof win.__openstandBridgeToken === "string" ? win.__openstandBridgeToken : "";
  }
  return "";
}

const baseOf = (win) => win?.document?.baseURI || globalThis.document?.baseURI || globalThis.location?.href || "http://localhost/";

// fetch() for the app's /api/ routes: input is resolved against the page and gets the token.
// options.fetch replaces the global fetch (tests); options.win the page's window.
export async function apiFetch(input, init = {}, { win = globalThis.window, fetch: fetchImpl } = {}) {
  const url = new URL(String(input?.url ?? input), baseOf(win));
  const token = await apiToken(win);
  if (token) url.searchParams.set("token", token);
  return (fetchImpl || ((...args) => globalThis.fetch(...args)))(url, init);
}

// ── Errors ──────────────────────────────────────────────────────────────────────────────────────
const megabytes = (bytes) => Math.round(bytes / (1024 * 1024));

// The sentences the chooser shows, by error code. The proxies' codes come first.
const ERROR_TEXT = {
  "no-app": () => "This kind of link needs the OpenStand desktop or Android app.",
  aborted: () => "Download canceled.",
  "bad-url": () => "OpenStand can’t open that link.",
  insecure: () => "The Android app downloads only https:// links.",
  timeout: () => "The site took too long to answer. Try again.",
  "redirect-blocked": () => "The link leads to an address OpenStand won’t open.",
  "too-many-redirects": () => "The link redirects too many times.",
  network: () => "Couldn’t reach the site. Check the connection and try again.",
  "http-error": ({ status }) => (status ? `The site answered with an error (${status}).` : "The site answered with an error."),
  "not-audio": () => "That link doesn’t lead to an audio file.",
  "too-large": ({ limit }) => `The file is larger than ${megabytes(limit || AUDIO_DOWNLOAD_LIMIT)} MB, the most OpenStand downloads.`,
  "cut-off": () => "The download stopped before the end. Try again.",
  empty: () => "The file is empty.",
  forbidden: () => "OpenStand couldn’t use its link service. Restart the app and try again.",
};

export function linkErrorText(code, detail = {}) {
  return (ERROR_TEXT[code] || (() => "Something went wrong with that link."))(detail);
}

// A failed download. code: one of ERROR_TEXT's keys; detail: { status, limit, type }.
export class LinkError extends Error {
  constructor(code, detail = {}) {
    super(linkErrorText(code, detail));
    this.name = "LinkError";
    this.code = code;
    this.detail = detail;
  }
}

const aborted = (error, signal) => signal?.aborted || error?.name === "AbortError";

async function errorFrom(response) {
  let body = null;
  try {
    body = await response.json();
  } catch {}
  const code = typeof body?.error === "string" ? body.error : response.status === 403 ? "forbidden" : "network";
  const detail = {};
  for (const key of ["status", "limit", "type"]) if (body?.[key] != null) detail[key] = body[key];
  return new LinkError(code, detail);
}

async function callApi(path, params, { signal, win, fetch: fetchImpl }) {
  if (!nativeLinksAvailable(win)) throw new LinkError("no-app");
  if (signal?.aborted) throw new LinkError("aborted");
  const url = new URL(path, baseOf(win));
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  let response;
  try {
    response = await apiFetch(url, { signal, cache: "no-store" }, { win, fetch: fetchImpl });
  } catch (error) {
    throw new LinkError(aborted(error, signal) ? "aborted" : "network");
  }
  if (!response.ok) throw await errorFrom(response);
  return response;
}

// ── Audio downloads ─────────────────────────────────────────────────────────────────────────────
const TYPE_EXTENSIONS = {
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/m4a": "m4a",
  "audio/aac": "aac",
  "audio/x-aac": "aac",
  "audio/ogg": "ogg",
  "audio/opus": "opus",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/vnd.wave": "wav",
  "audio/flac": "flac",
  "audio/x-flac": "flac",
  "audio/webm": "webm",
};
const EXTENSION_TYPES = { mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", wav: "audio/wav", flac: "audio/flac" };

const extensionOf = (name) => String(name || "").match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toLowerCase() || "";

function nameFromUrl(url) {
  try {
    const parts = new URL(url).pathname.split("/").filter(Boolean);
    return parts.length ? decodeURIComponent(parts[parts.length - 1]) : "";
  } catch {
    return "";
  }
}

// The file's type and name: the server's audio type, else the one its ending gives; the name gets
// an audio ending when it has none.
function describeFile(serverType, serverName, url) {
  const type = String(serverType || "").split(";")[0].trim().toLowerCase();
  let name = String(serverName || nameFromUrl(url) || "").replace(/[\\/:*?"<>|\x00-\x1f\x7f]+/g, " ").trim().slice(0, 120);
  const fromName = EXTENSION_TYPES[extensionOf(name)] || EXTENSION_TYPES[extensionOf(nameFromUrl(url))];
  const fileType = type.startsWith("audio/") ? type : fromName || "audio/mpeg";
  if (!AUDIO_LINK_EXTENSIONS.includes(extensionOf(name)) && extensionOf(name) !== "webm")
    name = `${name || "Audio"}.${TYPE_EXTENSIONS[fileType] || extensionOf(nameFromUrl(url)) || "mp3"}`;
  return { type: fileType, name };
}

function decodedHeader(value) {
  try {
    return value ? decodeURIComponent(value) : "";
  } catch {
    return "";
  }
}

// Downloads a direct audio link through the app's proxy. onProgress({ received, total }) follows
// it (total 0 when the size is unknown); signal cancels it. Resolves { blob, name, type, size };
// rejects with a LinkError ("aborted" when cancelled).
export async function downloadAudio(url, { onProgress, signal, win = globalThis.window, fetch, limit = AUDIO_DOWNLOAD_LIMIT } = {}) {
  const response = await callApi("api/fetch-audio", { url }, { signal, win, fetch });
  const lengthHeader = response.headers.get("X-OpenStand-Length") ?? response.headers.get("Content-Length");
  const total = Number.isSafeInteger(Number(lengthHeader)) && Number(lengthHeader) > 0 ? Number(lengthHeader) : 0;
  const cap = Math.min(limit, Number(response.headers.get("X-OpenStand-Limit")) || limit);
  if (total > cap) throw new LinkError("too-large", { limit: cap });
  const { type, name } = describeFile(response.headers.get("Content-Type"), decodedHeader(response.headers.get("X-OpenStand-Name")), url);
  if (!response.body) throw new LinkError("network");
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  onProgress?.({ received, total });
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (signal?.aborted) throw new LinkError("aborted");
      if (done) break;
      received += value.byteLength;
      // The proxies send the part that crosses the limit, then stop.
      if (received > cap) throw new LinkError("too-large", { limit: cap });
      chunks.push(value);
      onProgress?.({ received, total });
    }
  } catch (error) {
    reader.cancel().catch(() => {});
    if (error instanceof LinkError) throw error;
    throw new LinkError(aborted(error, signal) ? "aborted" : "cut-off");
  }
  if (signal?.aborted) throw new LinkError("aborted");
  if (total && received < total) throw new LinkError("cut-off");
  if (!received) throw new LinkError("empty");
  return { blob: new Blob(chunks, { type }), name, type, size: received };
}
