// The desktop app's /api/fetch-audio route and the token in front of every /api/ route
// (desktop/links-proxy.mjs) on a fake Electron net module: no network.
import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import {
  createLinksProxy,
  checkWebUrl,
  ipBytes,
  isPrivateHost,
  isPrivateAddress,
  hasAudioExtension,
  audioTypeAllowed,
  opensExternally,
  fileNameFor,
  tokenMatches,
  newApiToken,
  AUDIO_EXTENSIONS,
  AUDIO_LIMIT,
  MAX_REDIRECTS,
  USER_AGENT,
} from "../desktop/links-proxy.mjs";
import { AUDIO_LINK_EXTENSIONS } from "../src/practice/links.js";

const TOKEN = "t0k3n-for-this-launch";

// Electron's net.request, faked: each request is an EventEmitter the test drives.
function fakeNet() {
  const requests = [];
  return {
    requests,
    request(options) {
      const request = new EventEmitter();
      Object.assign(request, { options, headers: {}, ended: false, aborted: false, follows: 0 });
      request.setHeader = (name, value) => (request.headers[name.toLowerCase()] = value);
      request.end = () => (request.ended = true);
      request.abort = () => (request.aborted = true);
      request.followRedirect = () => request.follows++;
      requests.push(request);
      return request;
    },
  };
}

function fakeResponse(statusCode, headers = {}) {
  const response = new EventEmitter();
  Object.assign(response, { statusCode, headers, paused: false });
  response.pause = () => (response.paused = true);
  response.resume = () => (response.paused = false);
  return response;
}

// setTimeout/clearTimeout the test fires by hand.
function fakeTimers() {
  const pending = new Map();
  let next = 1;
  return {
    setTimer: (fn, ms) => (pending.set(next, { fn, ms }), next++),
    clearTimer: (id) => pending.delete(id),
    fire(ms) {
      for (const [id, timer] of [...pending]) if (timer.ms === ms) (pending.delete(id), timer.fn());
    },
    count: () => pending.size,
  };
}

// Host names and what they are looked up to; any other name fails to resolve.
const DNS = {
  "example.org": ["93.184.215.14"],
  "cdn.example.org": ["93.184.215.15", "2606:2800:21f:cb07:6820:80da:af6b:8b2c"],
  "evil.example": ["127.0.0.1"],
  "router.example": ["192.168.1.1"],
  "mixed.example": ["93.184.215.16", "10.0.0.7"],
  "mapped.example": ["::ffff:7f00:1"],
  "lan.example": ["192.168.1.20"],
};
function fakeLookup(dns = DNS) {
  const asked = [];
  const lookup = async (host) => {
    asked.push(host);
    if (!Object.hasOwn(dns, host)) throw new Error("ENOTFOUND " + host);
    return dns[host];
  };
  return { asked, lookup };
}

const TIMEOUTS = { connect: 111, idle: 222 };
const setup = (options = {}) => {
  const net = fakeNet();
  const timers = fakeTimers();
  const dns = fakeLookup();
  const proxy = createLinksProxy({ net, token: TOKEN, timeouts: TIMEOUTS, setTimer: timers.setTimer, clearTimer: timers.clearTimer, lookup: dns.lookup, ...options });
  return { net, timers, proxy, dns };
};
// Lets the proxy's lookups (promises) run.
const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setImmediate(resolve));
};
const api = (path, params = {}) => {
  const url = new URL("openstand://practice" + path);
  for (const [key, value] of Object.entries({ token: TOKEN, ...params })) if (value != null) url.searchParams.set(key, value);
  return url;
};
const tick = () => new Promise((resolve) => setImmediate(resolve));
const body = async (response) => JSON.parse(await response.text());

test("links proxy: the endings match the page's classifier; tokens are long, random and compared exactly", () => {
  assert.deepEqual(AUDIO_EXTENSIONS, AUDIO_LINK_EXTENSIONS);
  const a = newApiToken();
  assert.match(a, /^[A-Za-z0-9_-]{32}$/);
  assert.notEqual(a, newApiToken());
  assert.equal(tokenMatches(a, a), true);
  for (const wrong of [a.slice(1), a + "x", "", null, undefined, 42]) assert.equal(tokenMatches(wrong, a), false);
  assert.equal(tokenMatches("", ""), false);
});

test("links proxy: web links only, without user names, passwords or fragments", () => {
  assert.equal(checkWebUrl("https://example.org/a.mp3#t=3").href, "https://example.org/a.mp3");
  assert.equal(checkWebUrl("http://127.0.0.1:8123/tone.wav").host, "127.0.0.1:8123");
  for (const bad of ["ftp://example.org/a.mp3", "file:///C:/a.mp3", "javascript:alert(1)", "data:audio/wav;base64,AA", "https://user:pw@example.org/a.mp3", "https://user@example.org/a.mp3", "not a url", "", null, "https://x.org/" + "a".repeat(5000)])
    assert.equal(checkWebUrl(bad), null, String(bad).slice(0, 40));
});

test("links proxy: private hosts are this computer and the local network", () => {
  for (const host of ["localhost", "app.localhost", "printer.local", "127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.10", "169.254.1.1", "100.64.0.1", "0.0.0.0", "224.0.0.251", "255.255.255.255", "[::1]", "::1", "[::]", "fd12:3456::1", "fe80::1", "[fe80::1%25eth0]", "fec0::1", "ff02::1", "::ffff:192.168.0.1"])
    assert.equal(isPrivateHost(host), true, host);
  for (const host of ["example.org", "8.8.8.8", "172.32.0.1", "192.169.0.1", "100.128.0.1", "2001:4860:4860::8888", "soundcloud.com", "[2606:4700::6810:84e5]"])
    assert.equal(isPrivateHost(host), false, host);
});

test("links proxy: IPv6 forms that carry an IPv4 address are judged by it, however a link writes them", () => {
  // The URL parser rewrites [::ffff:127.0.0.1] as [::ffff:7f00:1], and decimal or hex IPv4 as dotted.
  for (const link of ["http://[::ffff:127.0.0.1]/a.mp3", "http://[::ffff:7f00:1]/a.mp3", "http://[0:0:0:0:0:ffff:7f00:1]/a.mp3", "http://[::7f00:1]/a.mp3", "http://[64:ff9b::7f00:1]/a.mp3", "http://[64:ff9b::192.168.1.1]/a.mp3", "http://[64:ff9b:1::1]/a.mp3", "http://[2002:c0a8:101::1]/a.mp3", "http://[::ffff:a00:1]/a.mp3", "http://2130706433/a.mp3", "http://0x7f.1/a.mp3", "http://127.1/a.mp3"]) {
    const host = new URL(link).hostname;
    assert.equal(isPrivateHost(host), true, `${link} (${host})`);
  }
  for (const link of ["http://[::ffff:808:808]/a.mp3", "http://[64:ff9b::808:808]/a.mp3", "http://[2002:808:808::1]/a.mp3"])
    assert.equal(isPrivateHost(new URL(link).hostname), false, link);
  assert.deepEqual(ipBytes("[::ffff:7f00:1]"), [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255, 127, 0, 0, 1]);
  assert.deepEqual(ipBytes("::ffff:127.0.0.1"), ipBytes("::ffff:7f00:1"));
  assert.deepEqual(ipBytes("1.2.3.4"), [1, 2, 3, 4]);
  for (const bad of ["1.2.3", "1.2.3.256", "1:2:3", "1::2::3", "1:2:3:4:5:6:7:8:9", "1:2:3:4:5:6:7::8", "::g", "12345::", "example.org", "", null])
    assert.equal(ipBytes(bad), null, String(bad));
  assert.equal(isPrivateAddress("127.0.0.1"), true);
  assert.equal(isPrivateAddress("::ffff:7f00:1"), true);
  assert.equal(isPrivateAddress("93.184.215.14"), false);
  assert.equal(isPrivateAddress("not an address"), true, "an answer that can't be read is not trusted");
});

test("links proxy: audio types, and octet-stream or mp4 only for audio endings", () => {
  const mp3 = [new URL("https://x.org/a.mp3")];
  const page = [new URL("https://x.org/play")];
  assert.equal(audioTypeAllowed("audio/mpeg", page), true);
  assert.equal(audioTypeAllowed("Audio/Ogg; codecs=opus", page), true);
  assert.equal(audioTypeAllowed("application/octet-stream", mp3), true);
  assert.equal(audioTypeAllowed("video/mp4", [new URL("https://x.org/a.m4a")]), true);
  assert.equal(audioTypeAllowed("", mp3), true);
  assert.equal(audioTypeAllowed("application/octet-stream", page), false);
  assert.equal(audioTypeAllowed("video/mp4", page), false);
  assert.equal(audioTypeAllowed("text/html", mp3), false);
  assert.equal(audioTypeAllowed("video/webm", mp3), false);
  for (const playlist of ["audio/x-mpegurl", "audio/mpegurl", "audio/x-scpls", "audio/midi", "audio/x-midi", "audio/mid"])
    assert.equal(audioTypeAllowed(playlist, mp3), false, playlist);
  assert.equal(audioTypeAllowed("application/octet-stream", [new URL("https://x.org/dl?id=1"), new URL("https://cdn.x.org/f/a.flac")]), true, "an ending anywhere in the redirect chain");
  assert.equal(hasAudioExtension(new URL("https://x.org/My%20Song.FLAC")), true);
  assert.equal(hasAudioExtension("/a/b.mp4"), false);
});

test("links proxy: only YouTube pages open in the system browser", () => {
  for (const url of ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcQ"])
    assert.equal(opensExternally(url), true, url);
  for (const url of ["http://www.youtube.com/watch?v=x", "https://evil.org/", "https://youtube.com.evil.org/", "https://u:p@www.youtube.com/x", "https://www.youtube.com:444/x", "https://soundcloud.com/forss/flickermood", "https://open.spotify.com/track/x", "file:///C:/x", "javascript:alert(1)", "not a url"])
    assert.equal(opensExternally(url), false, url);
});

test("links proxy: the file's name comes from Content-Disposition or the link, made safe", () => {
  const url = new URL("https://x.org/media/My%20Song.mp3");
  assert.equal(fileNameFor(url), "My Song.mp3");
  assert.equal(fileNameFor(url, 'attachment; filename="Kyriaki.mp3"'), "Kyriaki.mp3");
  assert.equal(fileNameFor(url, "attachment; filename*=UTF-8''%CE%9A%CF%85%CF%81%CE%B9%CE%B1%CE%BA%CE%AE.flac"), "Κυριακή.flac");
  assert.equal(fileNameFor(url, 'attachment; filename="..\\..\\evil:name?.wav"'), ".. .. evil name .wav");
  assert.equal(fileNameFor(new URL("https://x.org/")), "");
});

test("links proxy: /api/ routes need this launch's token; other paths are not theirs", async () => {
  const { proxy, net } = setup();
  assert.equal(proxy.route(new URL("openstand://practice/index.html")), null);
  assert.equal(proxy.route(new URL("openstand://practice/assets/app.js")), null);
  for (const url of [api("/api/fetch-audio", { url: "https://x.org/a.mp3", token: null }), api("/api/fetch-audio", { url: "https://x.org/a.mp3", token: "guess" }), api("/api/youtube-search", { q: "x", token: TOKEN.slice(0, -1) })]) {
    const response = await proxy.route(url, { "/api/youtube-search": () => new Response("searched") });
    assert.equal(response.status, 403, url.href);
    assert.deepEqual(await body(response), { error: "forbidden" });
  }
  assert.equal(net.requests.length, 0, "nothing was fetched for a request without the token");
  const searched = await proxy.route(api("/api/youtube-search", { q: "x" }), { "/api/youtube-search": (url) => new Response("searched " + url.searchParams.get("q")) });
  assert.equal(await searched.text(), "searched x");
  assert.equal((await proxy.route(api("/api/nothing"))).status, 404);
  // No streaming service is looked up: /api/oembed is gone, and nothing is fetched for it.
  const oembed = await proxy.route(api("/api/oembed", { url: "https://soundcloud.com/forss/flickermood" }));
  assert.deepEqual([oembed.status, await body(oembed)], [404, { error: "not-found" }]);
  assert.equal(net.requests.length, 0);
  assert.equal((await proxy.route(api("/api/toString"), {})).status, 404, "only the given routes, not the object's own properties");
});

test("links proxy: an audio download sends a generic request: GET, no cookies, cache or credentials", async () => {
  const { proxy, net } = setup();
  const answer = proxy.route(api("/api/fetch-audio", { url: "https://cdn.example.org/a/Song.mp3?sig=1#frag" }));
  const [request] = net.requests;
  assert.deepEqual(request.options, { url: "https://cdn.example.org/a/Song.mp3?sig=1", method: "GET", redirect: "manual", credentials: "omit", useSessionCookies: false, cache: "no-store" });
  // Chromium adds its own Accept-Encoding, and decodes the answer (see the compressed answer below).
  assert.deepEqual(Object.keys(request.headers).sort(), ["accept", "accept-language", "user-agent"]);
  assert.equal(request.headers["user-agent"], USER_AGENT);
  assert.equal(request.headers["accept-language"], "*", "not the user's language");
  assert.equal(request.ended, true);
  request.emit("response", fakeResponse(200, { "content-type": "audio/mpeg", "content-length": "4" }));
  const response = await answer;
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "audio/mpeg");
  assert.equal(response.headers.get("x-openstand-length"), "4");
  assert.equal(response.headers.get("x-openstand-name"), "Song.mp3");
  assert.equal(response.headers.get("x-openstand-limit"), String(AUDIO_LIMIT));
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("links proxy: bad links are refused before any request", async () => {
  const { proxy, net } = setup();
  for (const url of ["ftp://x.org/a.mp3", "https://u:p@x.org/a.mp3", "file:///C:/a.mp3", "", null]) {
    const response = await proxy.route(api("/api/fetch-audio", { url }));
    assert.equal(response.status, 400, String(url));
    assert.deepEqual(await body(response), { error: "bad-url" });
  }
  assert.equal(net.requests.length, 0);
});

test("links proxy: up to five redirects, each a request of its own once its link is checked again", async () => {
  let { proxy, net } = setup();
  let answer = proxy.fetchAudio("https://example.org/dl?id=1");
  for (let i = 1; i <= MAX_REDIRECTS; i++) {
    net.requests.at(-1).emit("redirect", 302, "GET", i === MAX_REDIRECTS ? "https://cdn.example.org/files/a.flac" : `/hop/${i}`);
    await settle();
  }
  assert.deepEqual(net.requests.map((r) => r.options.url), ["https://example.org/dl?id=1", "https://example.org/hop/1", "https://example.org/hop/2", "https://example.org/hop/3", "https://example.org/hop/4", "https://cdn.example.org/files/a.flac"]);
  assert.ok(net.requests.slice(0, -1).every((r) => r.aborted && r.follows === 0), "each redirect ends its own request");
  assert.ok(net.requests.every((r) => r.headers["user-agent"] === USER_AGENT && r.options.credentials === "omit"));
  net.requests.at(-1).emit("response", fakeResponse(200, { "content-type": "application/octet-stream" }));
  let response = await answer;
  assert.equal(response.status, 200, "octet-stream is audio when the final link ends in .flac");
  assert.equal(response.headers.get("x-openstand-name"), "a.flac");
  assert.equal(response.headers.get("x-openstand-length"), null, "no length: the page shows progress without a total");

  ({ proxy, net } = setup());
  answer = proxy.fetchAudio("https://example.org/a.mp3");
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    net.requests.at(-1)?.emit("redirect", 302, "GET", `https://example.org/hop/${i}`);
    await settle();
  }
  response = await answer;
  assert.deepEqual([response.status, await body(response)], [502, { error: "too-many-redirects" }]);
  assert.equal(net.requests.length, MAX_REDIRECTS + 1);
  assert.ok(net.requests.every((r) => r.aborted));
});

test("links proxy: a public link may not redirect to this computer or the local network, by any address or name", async () => {
  for (const [from, location, expected] of [
    ["https://example.org/a.mp3", "ftp://example.org/a.mp3", "redirect-blocked"],
    ["https://example.org/a.mp3", "https://user:pw@example.org/a.mp3", "redirect-blocked"],
    ["https://example.org/a.mp3", "javascript:alert(1)", "redirect-blocked"],
    ["https://example.org/a.mp3", "http://192.168.1.1/a.mp3", "redirect-blocked"],
    ["https://example.org/a.mp3", "http://localhost:8080/a.mp3", "redirect-blocked"],
    ["https://example.org/a.mp3", "http://[::ffff:127.0.0.1]:8123/tone.wav", "redirect-blocked"],
    ["https://example.org/a.mp3", "http://[64:ff9b::a00:1]/a.mp3", "redirect-blocked"],
    ["https://example.org/a.mp3", "http://2130706433:8123/tone.wav", "redirect-blocked"],
    ["https://example.org/a.mp3", "http://evil.example:8123/tone.wav", "redirect-blocked"],
    ["https://example.org/a.mp3", "http://router.example/admin.mp3", "redirect-blocked"],
    ["https://example.org/a.mp3", "http://mixed.example/a.mp3", "redirect-blocked"],
    ["https://example.org/a.mp3", "http://mapped.example/a.mp3", "redirect-blocked"],
    ["https://example.org/a.mp3", "http://nowhere.example/a.mp3", "network"],
    // A name that resolves to this computer is still a public link: its answer can't open the way.
    ["http://evil.example:8123/a.mp3", "http://[::ffff:7f00:1]:8123/tone.wav", "redirect-blocked"],
    ["http://evil.example:8123/a.mp3", "http://router.example/admin.mp3", "redirect-blocked"],
  ]) {
    const { proxy, net } = setup();
    const answer = proxy.fetchAudio(from);
    net.requests[0].emit("redirect", 302, "GET", location);
    await settle();
    const response = await answer;
    assert.deepEqual([response.status, await body(response)], [502, { error: expected }], location);
    assert.equal(net.requests.length, 1, `nothing is asked of ${location}`);
    assert.equal(net.requests[0].aborted, true);
  }
});

test("links proxy: redirects that stay public, or a link written as local to begin with, are followed", async () => {
  // looked: the names looked up, the redirect's only (the link itself counts as written).
  for (const [from, location, looked] of [
    ["https://example.org/a.mp3", "http://cdn.example.org/a.mp3", ["cdn.example.org"]],
    ["https://example.org/a.mp3", "https://93.184.215.20/a.mp3", []],
    ["http://127.0.0.1:8123/a.mp3", "http://127.0.0.1:8123/b.mp3", []],
    ["http://127.0.0.1:8123/a.mp3", "http://evil.example:8123/b.mp3", []],
    ["http://nas.local/a.mp3", "http://192.168.1.30/b.mp3", []],
    ["http://[fd00::5]/a.mp3", "http://router.example/b.mp3", []],
  ]) {
    const { proxy, net, dns } = setup();
    const answer = proxy.fetchAudio(from);
    net.requests[0].emit("redirect", 302, "GET", location);
    await settle();
    assert.equal(net.requests.length, 2, location);
    assert.equal(net.requests[1].options.url, new URL(location).href);
    assert.deepEqual(dns.asked, looked, location);
    net.requests[1].emit("response", fakeResponse(200, { "content-type": "audio/mpeg" }));
    assert.equal((await answer).status, 200, location);
  }
});

test("links proxy: the time limit and a cancel from the page also hold while a name is looked up", async () => {
  const pending = () => new Promise(() => {});
  let { proxy, net, timers } = setup({ lookup: pending });
  let answer = proxy.fetchAudio("https://example.org/a.mp3");
  net.requests[0].emit("redirect", 302, "GET", "https://cdn.example.org/a.mp3");
  await settle();
  timers.fire(TIMEOUTS.connect);
  let response = await answer;
  assert.deepEqual([response.status, await body(response)], [504, { error: "timeout" }]);
  assert.equal(net.requests.length, 1);

  const controller = new AbortController();
  ({ proxy, net, timers } = setup({ lookup: pending }));
  answer = proxy.fetchAudio("https://example.org/a.mp3", controller.signal);
  net.requests[0].emit("redirect", 302, "GET", "https://cdn.example.org/a.mp3");
  await settle();
  controller.abort();
  response = await answer;
  assert.deepEqual([response.status, await body(response)], [499, { error: "aborted" }]);
  assert.equal(timers.count(), 0);
});

test("links proxy: errors, other types and files over the limit are refused with a reason", async () => {
  for (const [status, headers, expected] of [
    [404, { "content-type": "text/html" }, [502, { error: "http-error", status: 404 }]],
    [500, {}, [502, { error: "http-error", status: 500 }]],
    [200, { "content-type": "text/html; charset=utf-8" }, [415, { error: "not-audio", type: "text/html" }]],
    [200, { "content-type": "audio/x-mpegurl" }, [415, { error: "not-audio", type: "audio/x-mpegurl" }]],
    [200, { "content-type": "audio/mpeg", "content-length": String(AUDIO_LIMIT + 1) }, [413, { error: "too-large", limit: AUDIO_LIMIT }]],
  ]) {
    const { proxy, net } = setup();
    const answer = proxy.fetchAudio("https://example.org/a.mp3");
    net.requests[0].emit("response", fakeResponse(status, headers));
    const response = await answer;
    assert.deepEqual([response.status, await body(response)], expected);
    assert.equal(net.requests[0].aborted, true);
  }
  const { proxy, net } = setup();
  const answer = proxy.fetchAudio("https://example.org/page");
  net.requests[0].emit("response", fakeResponse(200, { "content-type": "application/octet-stream" }));
  assert.deepEqual(await body(await answer), { error: "not-audio", type: "application/octet-stream" });
});

test("links proxy: a server that does not answer in time, or a broken connection", async () => {
  let { proxy, net, timers } = setup();
  let answer = proxy.fetchAudio("https://example.org/a.mp3");
  timers.fire(TIMEOUTS.connect);
  let response = await answer;
  assert.deepEqual([response.status, await body(response)], [504, { error: "timeout" }]);
  assert.equal(net.requests[0].aborted, true);

  ({ proxy, net, timers } = setup());
  answer = proxy.fetchAudio("https://example.org/a.mp3");
  net.requests[0].emit("error", new Error("net::ERR_NAME_NOT_RESOLVED"));
  response = await answer;
  assert.deepEqual([response.status, await body(response)], [502, { error: "network" }]);
  assert.equal(timers.count(), 0, "no timer is left behind");
});

test("links proxy: the stream passes the data on, keeps the page's pace and ends with the download", async () => {
  const { proxy, net, timers } = setup();
  const answer = proxy.fetchAudio("https://example.org/a.wav");
  const upstream = fakeResponse(200, { "content-type": "audio/wav", "content-length": "6" });
  net.requests[0].emit("response", upstream);
  const response = await answer;
  const reader = response.body.getReader();
  upstream.emit("data", Buffer.from([1, 2, 3]));
  for (let i = 0; i < 20; i++) upstream.emit("data", Buffer.from([0]));
  assert.equal(upstream.paused, true, "paused while the page is behind");
  const first = await reader.read();
  assert.deepEqual([...first.value], [1, 2, 3]);
  let count = 0;
  while (upstream.paused && count < 16) {
    await reader.read();
    count++;
    await tick();
  }
  assert.equal(upstream.paused, false, "resumed once the page has caught up");
  assert.ok(count >= 4 && count <= 6, `resumed after ${count} more reads`);
  upstream.emit("end");
  for (;;) {
    const { done } = await reader.read();
    if (done) break;
    count++;
  }
  assert.equal(count, 20);
  assert.equal(timers.count(), 0);
});

test("links proxy: a compressed answer goes to the page without the compressed length", async () => {
  for (const [encoding, length] of [["gzip", null], ["br", null], ["identity", "6"], ["", "6"]]) {
    const { proxy, net } = setup();
    const answer = proxy.fetchAudio("https://example.org/a.mp3");
    net.requests[0].emit("response", fakeResponse(200, { "content-type": "audio/mpeg", "content-length": "6", "content-encoding": encoding }));
    const response = await answer;
    assert.equal(response.status, 200, encoding);
    assert.equal(response.headers.get("content-length"), length, encoding);
    assert.equal(response.headers.get("x-openstand-length"), length, encoding);
  }
});

test("links proxy: the stream stops after the part that crosses the limit, when it stalls, and when the page cancels", async () => {
  let { proxy, net, timers } = setup({ limit: 10 });
  let answer = proxy.fetchAudio("https://example.org/a.wav");
  let upstream = fakeResponse(200, { "content-type": "audio/wav" });
  net.requests[0].emit("response", upstream);
  let reader = (await answer).body.getReader();
  upstream.emit("data", Buffer.alloc(6));
  upstream.emit("data", Buffer.alloc(6));
  upstream.emit("data", Buffer.alloc(6));
  assert.equal((await reader.read()).value.length, 6);
  assert.equal((await reader.read()).value.length, 6, "the crossing part reaches the page, so it can tell");
  assert.equal((await reader.read()).done, true, "and nothing after it");
  assert.equal(net.requests[0].aborted, true);
  assert.equal(timers.count(), 0);

  ({ proxy, net, timers } = setup());
  answer = proxy.fetchAudio("https://example.org/a.wav");
  upstream = fakeResponse(200, { "content-type": "audio/wav" });
  net.requests[0].emit("response", upstream);
  reader = (await answer).body.getReader();
  upstream.emit("data", Buffer.alloc(3));
  await reader.read();
  timers.fire(TIMEOUTS.idle);
  await assert.rejects(reader.read(), /stalled/);
  assert.equal(net.requests[0].aborted, true);

  ({ proxy, net, timers } = setup());
  answer = proxy.fetchAudio("https://example.org/a.wav");
  upstream = fakeResponse(200, { "content-type": "audio/wav" });
  net.requests[0].emit("response", upstream);
  reader = (await answer).body.getReader();
  upstream.emit("data", Buffer.alloc(3));
  await reader.cancel();
  assert.equal(net.requests[0].aborted, true, "the page's abort cancels the download");
  upstream.emit("data", Buffer.alloc(3)); // late data after the cancel is dropped, not enqueued
  upstream.emit("end");
  assert.equal(timers.count(), 0);
});
