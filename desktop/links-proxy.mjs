// The desktop app's /api/ routes under openstand://practice, for the "Practice a new
// song" chooser:
//   /api/fetch-audio?url=   a direct link to an audio file, streamed to the page with its length.
// There is no other link route: OpenStand opens no audio from Spotify, SoundCloud or other streaming
// services. android/app/src/main/java/io/github/tommykmusic/openstand/LinksProxy.java follows the same rules.
//
// Only OpenStand's own page may use the /api/ routes, /api/youtube-search included: requests made to
// openstand:// carry no Origin or Referer, and an embedded YouTube frame can call the scheme and read
// the answers. So each /api/ request must carry this launch's token (?token=), which the page gets
// from the main process over IPC (preload.cjs apiToken) and frames never see.
//
// A download follows at most 5 redirects, each a request of its own once its link is checked again.
// A public link (any link not written as an address of this computer or the local network,
// localhost or a .local name) may not redirect there: the address is read in every IPv4 and IPv6
// form, and a name is looked up first with Chromium's resolver (a name that changes its answer
// between that lookup and the request itself is not caught).
//
// The checks are plain functions; createLinksProxy takes Electron's net module (tests pass a fake).
import { randomBytes, timingSafeEqual } from "node:crypto";

export const AUDIO_LIMIT = 150 * 1024 * 1024;
export const MAX_REDIRECTS = 5;
export const USER_AGENT = "OpenStand";
// The endings of a direct audio link: the same list as src/practice/links.js AUDIO_LINK_EXTENSIONS.
export const AUDIO_EXTENSIONS = ["mp3", "m4a", "aac", "ogg", "oga", "opus", "wav", "flac"];
// connect: until the answer's headers arrive (redirects included); idle: no data either way while
// downloading.
export const TIMEOUTS = { connect: 20000, idle: 30000 };

// Pages the app hands to the system browser (the YouTube dock's "Open on YouTube").
const EXTERNAL_HOSTS = new Set(["www.youtube.com", "youtu.be"]);
// audio/* types that are not audio: playlists and MIDI (as src/practice/sessions.js).
const NOT_AUDIO = /^audio\/(?:x-)?(?:midi|mid|mpegurl|scpls)$/;

export const newApiToken = () => randomBytes(24).toString("base64url");

export function tokenMatches(given, token) {
  if (typeof given !== "string" || typeof token !== "string" || !token) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

// An http(s) link with a host and no user name or password, without its #fragment; null otherwise.
export function checkWebUrl(raw) {
  if (typeof raw !== "string" || !raw || raw.length > 4096) return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password || !url.hostname) return null;
  url.hash = "";
  return url;
}

// The bytes of an IP address written as text: 4 for a dotted IPv4 address, 16 for an IPv6 address
// (with or without brackets or a %zone, and with any embedded IPv4 part); null for anything else.
// LinksProxy.java ipBytes reads addresses the same way.
export function ipBytes(text) {
  const host = String(text ?? "").toLowerCase().replace(/^\[(.*)\]$/, "$1").replace(/%.*$/, "");
  return host.includes(":") ? ipv6Bytes(host) : ipv4Bytes(host);
}

function ipv4Bytes(text) {
  const parts = text.split(".");
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return null;
  return parts.map(Number);
}

function ipv6Bytes(text) {
  let host = text;
  // An IPv4 address at the end ("::ffff:127.0.0.1") stands for the last two groups.
  const tail = host.slice(host.lastIndexOf(":") + 1);
  if (tail.includes(".")) {
    const v4 = ipv4Bytes(tail);
    if (!v4) return null;
    host = host.slice(0, host.length - tail.length) + ((v4[0] << 8) | v4[1]).toString(16) + ":" + ((v4[2] << 8) | v4[3]).toString(16);
  }
  const halves = host.split("::");
  if (halves.length > 2) return null;
  const groups = (part) => (part ? part.split(":") : []);
  const head = groups(halves[0]);
  const rest = halves.length === 2 ? groups(halves[1]) : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? head.length !== 8 : missing < 1) return null;
  const all = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...rest];
  if (all.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) return null;
  return all.flatMap((group) => [parseInt(group, 16) >> 8, parseInt(group, 16) & 255]);
}

// Whether an address (ipBytes) is this computer, the local network or no public web host at all:
// unspecified, loopback, private, shared (100.64/10), link-local, site-local, unique local,
// multicast or reserved. IPv6 addresses that carry an IPv4 address (mapped, compatible, NAT64 and
// 6to4) are judged by that address.
function privateBytes(b) {
  if (b.length === 4) {
    const [a, c] = b;
    return a === 0 || a === 10 || a === 127 || (a === 169 && c === 254) || (a === 172 && c >= 16 && c <= 31) || (a === 192 && c === 168) || (a === 100 && c >= 64 && c <= 127) || a >= 224;
  }
  const zero = (from, to) => b.slice(from, to).every((byte) => byte === 0);
  if (zero(0, 10) && b[10] === 0xff && b[11] === 0xff) return privateBytes(b.slice(12)); // ::ffff:a.b.c.d
  if (zero(0, 12)) return privateBytes(b.slice(12)); // ::, ::1 and ::a.b.c.d
  if (b[0] === 0 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b) {
    if (zero(4, 12)) return privateBytes(b.slice(12)); // 64:ff9b::a.b.c.d (NAT64)
    if (b[4] === 0 && b[5] === 1) return true; // 64:ff9b:1::/48, NAT64 for local use
  }
  if (b[0] === 0x20 && b[1] === 0x02) return privateBytes(b.slice(2, 6)); // 2002:a.b.c.d::/48 (6to4)
  return (b[0] & 0xfe) === 0xfc || (b[0] === 0xfe && b[1] >= 0x80) || b[0] === 0xff;
}

// Whether a link's host is this computer or the local network by its name or address: localhost,
// a .localhost or .local name, or an address privateBytes refuses. Names are looked up as well
// before a redirect is followed (createLinksProxy).
export function isPrivateHost(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/^\[(.*)\]$/, "$1").replace(/\.$/, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return true;
  const bytes = ipBytes(host);
  return bytes ? privateBytes(bytes) : false;
}

// Whether an address a name was looked up to is private (as isPrivateHost); one that can't be read is.
export function isPrivateAddress(address) {
  const bytes = ipBytes(address);
  return bytes ? privateBytes(bytes) : true;
}

export function hasAudioExtension(url) {
  let path = String(url?.pathname ?? url ?? "");
  try {
    path = decodeURIComponent(path);
  } catch {}
  const ext = path.match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toLowerCase();
  return Boolean(ext) && AUDIO_EXTENSIONS.includes(ext);
}

// The media type without its parameters, lower case; "" when there is none.
export function mediaType(contentType) {
  return String(contentType || "").split(";")[0].trim().toLowerCase();
}

// audio/* (but not a playlist or MIDI); or application/octet-stream or video/mp4 (or no type at
// all) when the link, or a link it redirected through, ends in an audio file's ending.
export function audioTypeAllowed(contentType, urls) {
  const type = mediaType(contentType);
  if (/^audio\/[a-z0-9.+-]+$/.test(type)) return !NOT_AUDIO.test(type);
  if (type === "" || type === "application/octet-stream" || type === "video/mp4") return urls.some((url) => hasAudioExtension(url));
  return false;
}

// Whether a page opened from OpenStand (target="_blank") goes to the system browser.
export function opensExternally(raw) {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username && !url.password && !url.port && EXTERNAL_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

// The downloaded file's name: Content-Disposition's, else the last part of the final link's path.
export function fileNameFor(url, disposition = "") {
  let name = "";
  const star = String(disposition).match(/filename\*\s*=\s*(?:UTF-8|utf-8)?''([^;]+)/);
  const plain = String(disposition).match(/filename\s*=\s*(?:"([^"]*)"|([^;]+))/);
  try {
    if (star) name = decodeURIComponent(star[1].trim());
  } catch {}
  if (!name && plain) name = (plain[1] ?? plain[2] ?? "").trim();
  if (!name) {
    const parts = String(url?.pathname ?? "").split("/").filter(Boolean);
    name = parts.length ? parts[parts.length - 1] : "";
    try {
      name = decodeURIComponent(name);
    } catch {}
  }
  return name.replace(/[\\/:*?"<>|\x00-\x1f\x7f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
}

export function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export const errorResponse = (status, error, extra = {}) => jsonResponse(status, { error, ...extra });

const header = (headers, name) => {
  const value = headers?.[name] ?? headers?.[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
};

// The addresses a host name stands for, from Chromium's own resolver: the one net.request uses.
const resolverOf = (net) => async (host) => {
  const found = await net.resolveHost(host);
  return (found?.endpoints || []).map((endpoint) => endpoint.address);
};

const ACCEPT_AUDIO = "audio/*, application/octet-stream;q=0.9, */*;q=0.5";

// The routes, on Electron's net module (net.request with redirect "manual"). token: this launch's
// token. lookup(host) → addresses: net.resolveHost by default. limit, timeouts and timers: for tests.
export function createLinksProxy({ net, token, timeouts = TIMEOUTS, limit = AUDIO_LIMIT, setTimer = setTimeout, clearTimer = clearTimeout, lookup = resolverOf(net) }) {
  const open = (url, accept) => {
    // No cookies or credentials are sent or kept, nothing goes to the HTTP cache, and redirects are
    // checked here one by one. The headers are these three, with no language of the user's.
    // Chromium adds its Sec-Fetch ones and its Accept-Encoding (gzip, deflate, br, zstd), and
    // decodes such an answer itself: it refuses one in an encoding it did not offer, so asking
    // for "identity" would fail a site that compresses anyway.
    const request = net.request({ url, method: "GET", redirect: "manual", credentials: "omit", useSessionCookies: false, cache: "no-store" });
    request.setHeader("User-Agent", USER_AGENT);
    request.setHeader("Accept", accept);
    request.setHeader("Accept-Language", "*");
    return request;
  };

  // Whether a host is, or stands for, this computer or the local network: true or false, or null
  // when its name can't be looked up.
  async function leadsPrivate(hostname) {
    if (isPrivateHost(hostname)) return true;
    if (ipBytes(hostname)) return false;
    try {
      const addresses = await lookup(String(hostname).replace(/\.$/, ""));
      return addresses?.length ? addresses.some((address) => isPrivateAddress(address)) : null;
    } catch {
      return null;
    }
  }

  // signal: the page's request (Electron 45 does not abort it before the answer exists; the
  // stream returned is cancelled instead).
  function fetchAudio(raw, signal) {
    const first = checkWebUrl(raw);
    if (!first) return errorResponse(400, "bad-url");
    return new Promise((resolve) => {
      const chain = [first];
      let settled = false;
      let request = null; // the request of the current hop
      // A link written as this computer or the local network (an address, localhost, a .local
      // name) may redirect there. A name is not looked up for this: one that only resolves there
      // is a public link, so its answer can't open the way.
      const firstPrivate = isPrivateHost(first.hostname);
      const abort = (which = request) => {
        try {
          which?.abort();
        } catch {}
      };
      const settle = (response) => {
        if (settled) return;
        settled = true;
        clearTimer(timer);
        signal?.removeEventListener?.("abort", onAbort);
        resolve(response);
      };
      const fail = (status, error, extra) => {
        abort();
        settle(errorResponse(status, error, extra));
      };
      const onAbort = () => fail(499, "aborted");
      const timer = setTimer(() => fail(504, "timeout"), timeouts.connect);
      signal?.addEventListener?.("abort", onAbort, { once: true });

      // A redirect becomes a request of its own once its link has passed the checks (Electron
      // allows no wait before followRedirect). A public link may not lead to this computer or the
      // local network, whatever the address is called: names are looked up, and one that can't be
      // is not followed.
      async function redirectTo(location, from) {
        let next = null;
        try {
          next = checkWebUrl(new URL(location, from).href);
        } catch {}
        if (!next) return fail(502, "redirect-blocked");
        if (chain.length > MAX_REDIRECTS) return fail(502, "too-many-redirects");
        if (!firstPrivate) {
          const target = await leadsPrivate(next.hostname);
          if (settled) return;
          if (target == null) return fail(502, "network");
          if (target) return fail(502, "redirect-blocked");
        }
        chain.push(next);
        go(next);
      }

      function go(url) {
        const hop = open(url.href, ACCEPT_AUDIO);
        request = hop;
        hop.on("redirect", (_status, _method, location) => {
          if (settled || hop !== request) return;
          request = null;
          abort(hop);
          void redirectTo(location, url);
        });
        hop.on("response", (response) => {
          if (settled || hop !== request) return;
          const status = response.statusCode;
          if (status < 200 || status > 299) return fail(502, "http-error", { status });
          const type = header(response.headers, "content-type");
          if (!audioTypeAllowed(type, chain)) return fail(415, "not-audio", { type: mediaType(type) });
          const lengthHeader = header(response.headers, "content-length");
          const length = lengthHeader == null || lengthHeader === "" ? NaN : Number(lengthHeader);
          const known = Number.isSafeInteger(length) && length >= 0;
          if (known && length > limit) return fail(413, "too-large", { limit });
          // A compressed answer: net decodes it, so the length it gave is not the file's, and the
          // page goes without one.
          const encoded = !/^(?:identity)?$/i.test(String(header(response.headers, "content-encoding") ?? "").trim());
          const headers = {
            "Content-Type": mediaType(type) || "application/octet-stream",
            "Cache-Control": "no-store",
            "X-OpenStand-Name": encodeURIComponent(fileNameFor(url, header(response.headers, "content-disposition"))),
            "X-OpenStand-Limit": String(limit),
          };
          if (known && !encoded) headers["Content-Length"] = headers["X-OpenStand-Length"] = String(length);
          settle(new Response(streamBody(response, () => abort(hop)), { status: 200, headers }));
        });
        hop.on("error", () => {
          if (hop === request) fail(502, "network");
        });
        hop.end();
      }

      go(first);
    });
  }

  // The answer's body as a stream for the page: paused while the page is behind; cut off when
  // nothing moves either way for timeouts.idle; ended after the part that crosses the limit (an
  // error would drop the parts still queued, and the page tells a file over the limit by its
  // size); and the download cancelled when the page aborts (protocol.handle cancels the stream).
  function streamBody(response, abort) {
    let controller = null;
    let idle = null;
    let received = 0;
    let finished = false;
    let paused = false;
    const end = (error) => {
      if (finished) return;
      finished = true;
      clearTimer(idle);
      try {
        if (error) controller.error(error);
        else controller.close();
      } catch {}
    };
    const watch = () => {
      clearTimer(idle);
      idle = setTimer(() => {
        abort();
        end(new Error("The download stalled."));
      }, timeouts.idle);
    };
    return new ReadableStream(
      {
        start(streamController) {
          controller = streamController;
          watch();
          response.on("data", (chunk) => {
            if (finished) return;
            received += chunk.length;
            controller.enqueue(new Uint8Array(chunk));
            if (received > limit) {
              abort();
              return end();
            }
            watch();
            if (controller.desiredSize <= 0 && !paused) {
              paused = true;
              response.pause();
            }
          });
          response.on("end", () => end());
          response.on("aborted", () => end(new Error("The download was cut off.")));
          response.on("error", (error) => end(error instanceof Error ? error : new Error("The download failed.")));
        },
        pull() {
          if (finished) return;
          watch();
          if (!paused) return;
          paused = false;
          response.resume();
        },
        cancel() {
          finished = true;
          clearTimer(idle);
          abort();
        },
      },
      new CountQueuingStrategy({ highWaterMark: 16 }),
    );
  }

  // Answers an /api/ request (url: the openstand:// request's URL), or returns null for other paths.
  // extra: more /api/ routes by path, such as /api/youtube-search, behind the same token check.
  function route(url, extra = {}, signal = null) {
    if (!url.pathname.startsWith("/api/")) return null;
    if (!tokenMatches(url.searchParams.get("token"), token)) return errorResponse(403, "forbidden");
    if (Object.hasOwn(extra, url.pathname)) return extra[url.pathname](url);
    if (url.pathname === "/api/fetch-audio") return fetchAudio(url.searchParams.get("url"), signal);
    return errorResponse(404, "not-found");
  }

  return { route, fetchAudio };
}
