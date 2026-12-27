// The chooser's link client (src/practice/net.js) against a stubbed proxy: no network.
import test from "node:test";
import assert from "node:assert/strict";
import {
  nativeLinksAvailable,
  apiToken,
  apiFetch,
  downloadAudio,
  LinkError,
  linkErrorText,
  AUDIO_DOWNLOAD_LIMIT,
} from "../src/practice/net.js";

const BASE = "openstand://practice/index.html";
const desktop = (token = "launch-token") => {
  const win = { document: { baseURI: BASE }, asked: 0 };
  win.openstand = { apiToken: async () => (win.asked++, token) };
  return win;
};

// A fetch that records its calls and answers with the given Responses (or a function of the URL).
function stub(answer) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url: new URL(url), init });
    if (init.signal?.aborted) throw new DOMException("The operation was aborted.", "AbortError");
    const response = typeof answer === "function" ? answer(new URL(url), init) : answer;
    if (response instanceof Error) throw response;
    return response;
  };
  return { calls, fetch };
}

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// A streamed body: the chunks, then an end or an error; it notices a cancel.
function streamed(chunks, { error = null, signal = null, headers = {} } = {}) {
  let i = 0;
  const state = { cancelled: false };
  const body = new ReadableStream({
    pull(controller) {
      if (signal?.aborted) return controller.error(new DOMException("The operation was aborted.", "AbortError"));
      if (i < chunks.length) return controller.enqueue(chunks[i++]);
      if (error) controller.error(error);
      else controller.close();
    },
    cancel() {
      state.cancelled = true;
    },
  });
  return { response: new Response(body, { status: 200, headers }), state };
}

test("net: native links exist in the desktop and Android apps only", () => {
  assert.equal(nativeLinksAvailable(undefined), false);
  assert.equal(nativeLinksAvailable({}), false);
  assert.equal(nativeLinksAvailable({ openstand: { savePdf() {} } }), false, "an older desktop preload without apiToken");
  assert.equal(nativeLinksAvailable(desktop()), true);
  assert.equal(nativeLinksAvailable({ openstandAndroid: {} }), true);
});

test("net: apiFetch adds the desktop token once asked, and asks again after an empty answer", async () => {
  const win = desktop();
  const { calls, fetch } = stub(() => new Response("ok"));
  await apiFetch("api/youtube-search?q=kyriaki", { cache: "no-store" }, { win, fetch });
  await apiFetch(new URL("api/fetch-audio?url=x", BASE), {}, { win, fetch });
  assert.equal(win.asked, 1, "the token is asked for once per window");
  assert.equal(calls[0].url.href, "openstand://practice/api/youtube-search?q=kyriaki&token=launch-token");
  assert.equal(calls[0].init.cache, "no-store");
  assert.equal(calls[1].url.searchParams.get("token"), "launch-token");

  const refused = desktop("");
  await apiFetch("api/fetch-audio", {}, { win: refused, fetch });
  await apiFetch("api/fetch-audio", {}, { win: refused, fetch });
  assert.equal(refused.asked, 2);
  assert.equal(calls[2].url.searchParams.has("token"), false);
});

test("net: on Android the token is waited for until the page has it", async () => {
  const win = { document: { baseURI: "https://appassets.androidplatform.net/index.html" }, openstandAndroid: {} };
  setTimeout(() => (win.__openstandBridgeToken = "bridge-token"), 120);
  const { calls, fetch } = stub(() => new Response("ok"));
  await apiFetch("api/fetch-audio?url=x", {}, { win, fetch });
  assert.equal(calls[0].url.href, "https://appassets.androidplatform.net/api/fetch-audio?url=x&token=bridge-token");
  assert.equal(await apiToken({}), "");
  assert.equal(await apiToken(undefined), "");
});

test("net: a plain browser gets no token, and links that need the app say so without a request", async () => {
  const win = { document: { baseURI: "http://127.0.0.1:5173/" } };
  const { calls, fetch } = stub(() => new Response("ok"));
  await apiFetch("api/youtube-search?q=a", {}, { win, fetch });
  assert.equal(calls[0].url.href, "http://127.0.0.1:5173/api/youtube-search?q=a");
  await assert.rejects(downloadAudio("https://example.org/a.mp3", { win, fetch }), (error) => error instanceof LinkError && error.code === "no-app" && /desktop or Android app/.test(error.message));
  assert.equal(calls.length, 1);
});

test("net: a failed request is a LinkError with the proxy's code, and a cancel asks nothing", async () => {
  const win = desktop();
  for (const [response, code] of [
    [json(504, { error: "timeout" }), "timeout"],
    [json(403, { error: "forbidden" }), "forbidden"],
    [new Response("", { status: 403 }), "forbidden"],
    [new Response("<html>", { status: 500 }), "network"],
    [new TypeError("Failed to fetch"), "network"],
  ]) {
    const { fetch } = stub(response);
    await assert.rejects(downloadAudio("https://example.org/a.mp3", { win, fetch }), (error) => error instanceof LinkError && error.code === code, code);
  }
  const controller = new AbortController();
  controller.abort();
  const { calls, fetch } = stub(json(200, {}));
  await assert.rejects(downloadAudio("https://example.org/a.mp3", { win, fetch, signal: controller.signal }), (error) => error.code === "aborted");
  assert.equal(calls.length, 0);
});

test("net: downloadAudio streams the file with progress and names it", async () => {
  const win = desktop();
  const chunks = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5]), new Uint8Array([6])];
  const { response } = streamed(chunks, {
    headers: { "Content-Type": "audio/wav", "X-OpenStand-Length": "6", "X-OpenStand-Name": encodeURIComponent("Τόνος 440.wav"), "X-OpenStand-Limit": String(AUDIO_DOWNLOAD_LIMIT) },
  });
  const { calls, fetch } = stub(response);
  const progress = [];
  const file = await downloadAudio("http://127.0.0.1:8123/tone.wav", { win, fetch, onProgress: (p) => progress.push(p) });
  assert.equal(calls[0].url.pathname, "/api/fetch-audio");
  assert.equal(calls[0].url.searchParams.get("url"), "http://127.0.0.1:8123/tone.wav");
  assert.equal(calls[0].url.searchParams.get("token"), "launch-token");
  assert.deepEqual(progress, [{ received: 0, total: 6 }, { received: 3, total: 6 }, { received: 5, total: 6 }, { received: 6, total: 6 }]);
  assert.equal(file.name, "Τόνος 440.wav");
  assert.equal(file.type, "audio/wav");
  assert.equal(file.size, 6);
  assert.equal(file.blob.type, "audio/wav");
  assert.deepEqual([...new Uint8Array(await file.blob.arrayBuffer())], [1, 2, 3, 4, 5, 6]);
});

test("net: a download without an audio type or name gets them from the link", async () => {
  const win = desktop();
  for (const [headers, url, name, type] of [
    [{ "Content-Type": "application/octet-stream" }, "https://cdn.example.org/media/Kyriaki.mp3?sig=1", "Kyriaki.mp3", "audio/mpeg"],
    [{ "Content-Type": "video/mp4" }, "https://cdn.example.org/a/episode.m4a", "episode.m4a", "audio/mp4"],
    [{ "Content-Type": "audio/mpeg", "X-OpenStand-Name": "stream" }, "https://radio.example.org/stream", "stream.mp3", "audio/mpeg"],
    [{ "Content-Type": "audio/ogg; codecs=opus" }, "https://example.org/files/", "files.ogg", "audio/ogg"],
    [{ "Content-Type": "audio/wav" }, "https://example.org/", "Audio.wav", "audio/wav"],
    [{ "Content-Type": "audio/x-flac", "X-OpenStand-Name": encodeURIComponent('bad:"name"?.flac') }, "https://example.org/x.flac", "bad name .flac", "audio/x-flac"],
  ]) {
    const { response } = streamed([new Uint8Array(4)], { headers });
    const { fetch } = stub(response);
    const file = await downloadAudio(url, { win, fetch });
    assert.equal(file.name, name, url);
    assert.equal(file.type, type, url);
  }
});

test("net: a download stops at the limit, when cut off, and when cancelled", async () => {
  const win = desktop();
  // Larger than the limit by its length: refused before reading.
  let s = streamed([new Uint8Array(4)], { headers: { "Content-Type": "audio/wav", "X-OpenStand-Length": "11", "X-OpenStand-Limit": "10" } });
  await assert.rejects(downloadAudio("https://example.org/a.wav", { win, fetch: stub(s.response).fetch }), (error) => error.code === "too-large" && error.detail.limit === 10);
  // Larger than the limit while streaming: the proxy sends the crossing part, the page stops there.
  s = streamed([new Uint8Array(6), new Uint8Array(6), new Uint8Array(6)], { headers: { "Content-Type": "audio/wav", "X-OpenStand-Limit": "10" } });
  await assert.rejects(downloadAudio("https://example.org/a.wav", { win, fetch: stub(s.response).fetch }), (error) => error.code === "too-large" && error.detail.limit === 10);
  assert.equal(s.state.cancelled, true, "the rest is not read");
  // A smaller limit from the caller wins over the proxy's.
  s = streamed([new Uint8Array(6), new Uint8Array(6)], { headers: { "Content-Type": "audio/wav", "X-OpenStand-Limit": String(AUDIO_DOWNLOAD_LIMIT) } });
  await assert.rejects(downloadAudio("https://example.org/a.wav", { win, fetch: stub(s.response).fetch, limit: 8 }), (error) => error.code === "too-large");
  // The stream breaks off, or ends short of its length.
  s = streamed([new Uint8Array(3)], { error: new TypeError("network error"), headers: { "Content-Type": "audio/wav" } });
  await assert.rejects(downloadAudio("https://example.org/a.wav", { win, fetch: stub(s.response).fetch }), (error) => error.code === "cut-off");
  s = streamed([new Uint8Array(3)], { headers: { "Content-Type": "audio/wav", "X-OpenStand-Length": "9" } });
  await assert.rejects(downloadAudio("https://example.org/a.wav", { win, fetch: stub(s.response).fetch }), (error) => error.code === "cut-off");
  s = streamed([], { headers: { "Content-Type": "audio/wav" } });
  await assert.rejects(downloadAudio("https://example.org/a.wav", { win, fetch: stub(s.response).fetch }), (error) => error.code === "empty");
  // Cancel while downloading.
  const controller = new AbortController();
  s = streamed([new Uint8Array(3), new Uint8Array(3), new Uint8Array(3)], { signal: controller.signal, headers: { "Content-Type": "audio/wav", "X-OpenStand-Length": "9" } });
  const progress = [];
  await assert.rejects(
    downloadAudio("https://example.org/a.wav", {
      win,
      fetch: stub(s.response).fetch,
      signal: controller.signal,
      onProgress: (p) => {
        progress.push(p.received);
        if (p.received >= 3) controller.abort();
      },
    }),
    (error) => error.code === "aborted" && error.message === "Download canceled.",
  );
  assert.deepEqual(progress, [0, 3]);
});

test("net: the proxy's refusals become the chooser's sentences", async () => {
  const win = desktop();
  for (const [body, status, code, text] of [
    [{ error: "too-large", limit: 150 * 1024 * 1024 }, 413, "too-large", "The file is larger than 150 MB, the most OpenStand downloads."],
    [{ error: "not-audio", type: "text/html" }, 415, "not-audio", "That link doesn’t lead to an audio file."],
    [{ error: "http-error", status: 404 }, 502, "http-error", "The site answered with an error (404)."],
    [{ error: "too-many-redirects" }, 502, "too-many-redirects", "The link redirects too many times."],
    [{ error: "redirect-blocked" }, 502, "redirect-blocked", "The link leads to an address OpenStand won’t open."],
    [{ error: "insecure" }, 400, "insecure", "The Android app downloads only https:// links."],
    [{ error: "timeout" }, 504, "timeout", "The site took too long to answer. Try again."],
    [{ error: "bad-url" }, 400, "bad-url", "OpenStand can’t open that link."],
  ]) {
    await assert.rejects(downloadAudio("https://example.org/a.mp3", { win, fetch: stub(json(status, body)).fetch }), (error) => {
      assert.equal(error.code, code);
      assert.equal(error.message, text);
      return true;
    });
  }
  assert.equal(linkErrorText("something-new"), "Something went wrong with that link.");
});
