// The "Practice a new song" chooser's classifier (src/practice/links.js): what pasted text is, and
// what the chooser does with it. Spotify, SoundCloud and other sites get one plain line:
// nothing is looked up or filled in from their links.
import test from "node:test";
import assert from "node:assert/strict";
import * as links from "../src/practice/links.js";

const { classifyLink, hasAudioExtension, youTubeStart, linkPlan, downloadProgressText, AUDIO_LINK_EXTENSIONS } = links;
const ID = "dQw4w9WgXcQ";

test("links: YouTube watch, youtu.be, shorts, embed, live, m. and music. links give the video and its start", () => {
  const cases = [
    [`https://www.youtube.com/watch?v=${ID}`, 0],
    [`https://youtube.com/watch?v=${ID}&list=PL123&index=2`, 0],
    [`https://m.youtube.com/watch?v=${ID}&t=42`, 42],
    [`https://music.youtube.com/watch?v=${ID}&feature=share`, 0],
    [`https://youtu.be/${ID}?si=abc&t=1m30s`, 90],
    [`https://www.youtube.com/shorts/${ID}`, 0],
    [`https://www.youtube.com/embed/${ID}?start=75`, 75],
    [`https://www.youtube-nocookie.com/embed/${ID}?start=5`, 5],
    [`https://www.youtube.com/live/${ID}?t=1h2m3s`, 3723],
    [`https://www.youtube.com/watch?v=${ID}#t=2m`, 120],
    [`youtu.be/${ID}`, 0],
    [`www.youtube.com/watch?v=${ID}&t=10s`, 10],
    [`HTTPS://WWW.YOUTUBE.COM/watch?v=${ID}`, 0],
  ];
  for (const [text, start] of cases) {
    const link = classifyLink(text);
    assert.equal(link.kind, "youtube", text);
    assert.equal(link.videoId, ID, text);
    assert.equal(link.start, start, text);
    assert.equal(link.url, `https://www.youtube.com/watch?v=${ID}` + (start ? `&t=${start}s` : ""), text);
  }
});

test("links: a YouTube page that is not one video says so; a results page becomes its search", () => {
  for (const text of ["https://www.youtube.com/@SomeChannel", "https://www.youtube.com/playlist?list=PL1", "https://www.youtube.com/watch?v=short", "https://youtu.be/"]) {
    const link = classifyLink(text);
    assert.equal(link.kind, "youtube", text);
    assert.equal(link.videoId, null, text);
  }
  assert.deepEqual(classifyLink("https://www.youtube.com/results?search_query=iliolousti+kyriaki"), { kind: "search", text: "iliolousti kyriaki" });
});

test("links: YouTube start times", () => {
  assert.equal(youTubeStart("90"), 90);
  assert.equal(youTubeStart("90s"), 90);
  assert.equal(youTubeStart("1m30s"), 90);
  assert.equal(youTubeStart("2m"), 120);
  assert.equal(youTubeStart("1h"), 3600);
  assert.equal(youTubeStart("1:30"), 90);
  assert.equal(youTubeStart("1:02:03"), 3723);
  assert.equal(youTubeStart("12.7"), 12);
  for (const none of ["", null, undefined, "0", "abc", "-5", "1m30x"]) assert.equal(youTubeStart(none), 0, String(none));
  assert.equal(youTubeStart("999999"), 24 * 3600);
});

test("links: Spotify and SoundCloud links are other sites' links, named by their site", () => {
  const track = "4uLU6hMCjMI75M1A2tKUQC";
  assert.deepEqual(classifyLink(`https://open.spotify.com/track/${track}?si=abc123`), { kind: "other", url: `https://open.spotify.com/track/${track}?si=abc123`, site: "open.spotify.com" });
  assert.deepEqual(classifyLink(`spotify:track:${track}`), { kind: "other", url: `spotify:track:${track}`, site: "Spotify" });
  assert.deepEqual(classifyLink(`open.spotify.com/playlist/${track}`), { kind: "other", url: `https://open.spotify.com/playlist/${track}`, site: "open.spotify.com" });
  assert.equal(classifyLink("https://spotify.link/AbCdEf123").site, "spotify.link");
  assert.deepEqual(classifyLink("https://soundcloud.com/artist-name/track-name?in=x&si=y"), { kind: "other", url: "https://soundcloud.com/artist-name/track-name?in=x&si=y", site: "soundcloud.com" });
  assert.equal(classifyLink("https://m.soundcloud.com/artist-name/track-name").site, "soundcloud.com");
  assert.equal(classifyLink("https://on.soundcloud.com/AbC123xyz").site, "on.soundcloud.com");
  assert.equal(classifyLink("on.soundcloud.com/AbC123xyz").kind, "other");
  // The apps' own links in every form, old and new, are links to the service, never words for a
  // YouTube search, and never the "web links only" refusal.
  for (const [text, site] of [
    ["spotify:user:spotify:playlist:37i9dQZF1DXcBWIGoYBM5M", "Spotify"],
    ["spotify:user:john.doe", "Spotify"],
    ["spotify:user:jane_doe-1:playlist:37i9dQZF1DXcBWIGoYBM5M", "Spotify"],
    [`spotify:track:${track}?si=abc123`, "Spotify"],
    [`SPOTIFY:TRACK:${track}`, "Spotify"],
    ["soundcloud://sounds:123456", "SoundCloud"],
    ["soundcloud://users:42", "SoundCloud"],
    ["deezer://www.deezer.com/track/3135556", "Deezer"],
    ["tidal://track/12345", "TIDAL"],
  ])
    assert.deepEqual(classifyLink(text), { kind: "other", url: text, site }, text);
  // Nothing is left of the services' own handling: no lookups, titles or searches from their links.
  for (const name of ["normalizeOembed", "lookupQuery", "lookupFailedText", "shareMessageQuery", "soundCloudLinkQuery", "titleFromLink", "youTubeQueryFor"])
    assert.equal(links[name], undefined, name);
});

test("links: a share message around a link is classified by the link", () => {
  assert.deepEqual(classifyLink("Listen to Kyriaki by Tsitsanis on #SoundCloud\nhttps://on.soundcloud.com/AbC123xyz"), { kind: "other", url: "https://on.soundcloud.com/AbC123xyz", site: "on.soundcloud.com" });
  assert.equal(classifyLink(`Watch this: https://youtu.be/${ID}.`).videoId, ID);
  // A streaming app's link among words is that link, not a search for the words and the link.
  assert.deepEqual(classifyLink("Listen to this: spotify:track:4uLU6hMCjMI75M1A2tKUQC."), { kind: "other", url: "spotify:track:4uLU6hMCjMI75M1A2tKUQC", site: "Spotify" });
  // A service's name followed by words is words.
  assert.deepEqual(classifyLink("spotify: Synnefiasmeni Kyriaki"), { kind: "search", text: "spotify: Synnefiasmeni Kyriaki" });
});

test("links: direct audio links, by the file's ending", () => {
  for (const ext of AUDIO_LINK_EXTENSIONS) {
    const link = classifyLink(`https://cdn.example.org/media/My%20Song.${ext.toUpperCase()}?token=1`);
    assert.equal(link.kind, "audio", ext);
    assert.equal(link.name, `My Song.${ext.toUpperCase()}`);
    assert.equal(link.url, `https://cdn.example.org/media/My%20Song.${ext.toUpperCase()}?token=1`);
  }
  assert.equal(classifyLink("http://127.0.0.1:8123/tone.wav").kind, "audio");
  assert.equal(classifyLink("https://traffic.libsyn.com/show/episode-12.mp3?dest-id=1").kind, "audio");
  assert.equal(classifyLink("example.org/a/b.flac").kind, "audio");
  assert.equal(classifyLink("https://example.org/video.mp4").kind, "other", "mp4 and webm are not audio links");
  assert.equal(hasAudioExtension("/a/b.MP3"), true);
  assert.equal(hasAudioExtension("/a/b.mp3/"), false);
  assert.equal(hasAudioExtension("/a/mp3"), false);
});

test("links: any other page is named by its site, without www. or m.", () => {
  assert.deepEqual(classifyLink("https://music.apple.com/us/album/iliolousti-kyriaki/1440830493?i=1440830497"), {
    kind: "other",
    url: "https://music.apple.com/us/album/iliolousti-kyriaki/1440830493?i=1440830497",
    site: "music.apple.com",
  });
  assert.equal(classifyLink("https://www.deezer.com/en/track/3135556").site, "deezer.com");
  assert.equal(classifyLink("https://m.example.com/watch/1").site, "example.com");
  assert.equal(classifyLink("www.example.com").site, "example.com");
  assert.equal(classifyLink("https://bit.ly/Kyriaki").site, "bit.ly");
  assert.equal(classifyLink("http://127.0.0.1:8123/page").site, "127.0.0.1");
});

test("links: plain words are a search, even with dots or a colon", () => {
  for (const text of ["Ηλιόλουστη Κυριακή", "Rondo:Allegro", "Op.12", "No.5", "Mr.Bean", "mousiki.gr", "localhost:8080/a.mp3", "ftp", "  Άναψε   το  φανάρι  "]) {
    const link = classifyLink(text);
    assert.equal(link.kind, "search", text);
    assert.equal(link.text, text.replace(/\s+/g, " ").trim());
  }
  assert.deepEqual(classifyLink(""), { kind: "empty" });
  assert.deepEqual(classifyLink("   \n "), { kind: "empty" });
  assert.deepEqual(classifyLink(null), { kind: "empty" });
});

test("links: other schemes, links with a user or password, and nonsense are refused", () => {
  for (const [text, scheme] of [
    ["javascript:alert(1)", "javascript"],
    ["JavaScript:alert(1)", "javascript"],
    ["data:text/html,<b>x</b>", "data"],
    ["file:///C:/Users/me/song.mp3", "file"],
    ["ftp://example.org/song.mp3", "ftp"],
    ["mailto:me@example.org", "mailto"],
    ["content://media/external/audio/1", "content"],
    ["blob:https://example.org/1234", "blob"],
    ["intent://scan/#Intent;scheme=zxing;end", "intent"],
    ["chrome://settings", "chrome"],
    ["ws://example.org/socket", "ws"],
    ["foo://bar", "foo"],
  ]) {
    assert.deepEqual(classifyLink(text), { kind: "rejected", reason: "scheme", scheme }, text);
  }
  assert.deepEqual(classifyLink("https://user:secret@example.org/song.mp3"), { kind: "rejected", reason: "credentials" });
  assert.deepEqual(classifyLink("https://user@example.org/song.mp3"), { kind: "rejected", reason: "credentials" });
  assert.deepEqual(classifyLink("https://"), { kind: "rejected", reason: "invalid" });
  assert.deepEqual(classifyLink("x".repeat(3000)), { kind: "rejected", reason: "too-long" });
});

test("links: the chooser opens a YouTube video, searches YouTube for words, and explains refused links", () => {
  assert.deepEqual(linkPlan(`https://youtu.be/${ID}?t=95`), { action: "youtube", videoId: ID, start: 95 });
  assert.deepEqual(linkPlan("Synnefiasmeni Kyriaki Tsitsanis"), { action: "search", query: "Synnefiasmeni Kyriaki Tsitsanis" });
  const explained = (input, text, focus = "link") => {
    const plan = linkPlan(input, { native: true });
    assert.equal(plan.action, "explain", input);
    assert.equal(plan.text, text, input);
    assert.equal(plan.focus, focus, input);
  };
  explained("  ", "Paste a link first.");
  explained("javascript:alert(1)", "OpenStand opens only web links (https://…).");
  explained("file:///C:/music/song.mp3", "OpenStand opens only web links (https://…).");
  explained("https://user:secret@example.com/song.mp3", "Links with a user name or password can’t be opened.");
  explained("https://exa mple.com/" + "x".repeat(3000), "That’s too long for a link or a search.");
  explained("https://www.youtube.com/@SomeChannel", "That YouTube page isn’t one video. Paste a video’s link, or search YouTube.");
});

test("links: Spotify, SoundCloud and any other site get one plain line, then the empty YouTube search", () => {
  const cases = [
    ["https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=abc", "open.spotify.com"],
    ["https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M", "open.spotify.com"],
    ["spotify:track:4uLU6hMCjMI75M1A2tKUQC", "Spotify"],
    ["spotify:user:spotify:playlist:37i9dQZF1DXcBWIGoYBM5M", "Spotify"],
    ["spotify:user:john.doe", "Spotify"],
    ["https://spotify.link/AbCdEf123", "spotify.link"],
    ["https://soundcloud.com/forss/flickermood", "soundcloud.com"],
    ["https://m.soundcloud.com/forss/flickermood", "soundcloud.com"],
    ["soundcloud://sounds:123456", "SoundCloud"],
    ["Listen to Kyriaki by Tsitsanis on #SoundCloud\nhttps://on.soundcloud.com/AbC123xyz", "on.soundcloud.com"],
    ["Synnefiasmeni Kyriaki - song and lyrics by Vasilis Tsitsanis | Spotify https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", "open.spotify.com"],
    ["https://music.apple.com/gr/album/iliolousti-kyriaki/1440830493", "music.apple.com"],
    ["deezer.com/en/track/3135556", "deezer.com"],
    ["https://example.com/", "example.com"],
    ["https://example.org/video.mp4", "example.org"],
  ];
  for (const native of [true, false]) {
    for (const [input, site] of cases) {
      // Exactly this: no lookup, no search words, nothing to prefill and no page to open.
      assert.deepEqual(linkPlan(input, { native }), { action: "explain", text: `OpenStand can’t open audio from ${site}.`, focus: "search", tone: "info" }, input);
    }
  }
});

test("links: audio links download in the apps; a browser says the app is needed", () => {
  assert.deepEqual(linkPlan("https://example.org/audio/Kyriaki%20live.mp3?x=1", { native: true }), {
    action: "download",
    url: "https://example.org/audio/Kyriaki%20live.mp3?x=1",
    name: "Kyriaki live.mp3",
  });
  const browser = linkPlan("https://example.org/audio/kyriaki.flac");
  assert.equal(browser.action, "explain");
  assert.equal(browser.tone, "info");
  assert.equal(browser.focus, "link");
  assert.equal(browser.text, "Audio links need the OpenStand desktop or Android app. In a browser, download the file, then use Open an audio file.");
});

test("links: download progress in megabytes", () => {
  assert.equal(downloadProgressText(0, 0, "en"), "Downloading…");
  assert.equal(downloadProgressText(0, 13002342, "en"), "Downloading 0.0 of 12.4 MB");
  assert.equal(downloadProgressText(3250585, 13002342, "en"), "Downloading 3.1 of 12.4 MB");
  assert.equal(downloadProgressText(3250585, 0, "en"), "Downloading 3.1 MB");
  assert.equal(downloadProgressText(3250585, 13002342, "el"), "Downloading 3,1 of 12,4 MB");
});
