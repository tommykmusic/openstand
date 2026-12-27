import test from 'node:test';
import assert from 'node:assert/strict';
import { searchYouTubeVideos, YouTubeSearchError, YouTubeAudioController } from '../src/youtube.js';

// ── searchYouTubeVideos against a stubbed proxy ──────────────────────────────────────────────

const resultsPage = (videoId) =>
  `<script>var ytInitialData = ${JSON.stringify({
    contents: [{ videoRenderer: { videoId, title: { runs: [{ text: 'Recording' }] }, ownerText: { runs: [{ text: 'Channel' }] }, lengthText: { simpleText: '3:20' } } }],
  })};</script>`;
const emptyPage = `<script>var ytInitialData = ${JSON.stringify({ contents: [] })};</script>`;
const consentPage =
  '<html><head><title>Before you continue to YouTube</title></head><body>' +
  '<form action="https://consent.youtube.com/save" method="POST"><input type="hidden" name="continue" value="https://www.youtube.com/"></form></body></html>';

function proxy(responses) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    const next = responses[Math.min(calls.length - 1, responses.length - 1)];
    if (next instanceof Error) throw next;
    const { status = 200, body = '', host = 'www.youtube.com' } = next;
    return new Response(body, { status, headers: host ? { 'X-YouTube-Final-Host': host } : {} });
  };
  return { calls, options: { fetch, baseURI: 'openstand://practice/index.html', retryDelayMs: 0 } };
}

test('searchYouTubeVideos retries once when a page has no results, then caches the answer', async () => {
  const { calls, options } = proxy([{ body: emptyPage }, { body: resultsPage('recordB-002') }]);
  const items = await searchYouTubeVideos('retry query one', options);
  assert.deepEqual(items.map((v) => v.videoId), ['recordB-002']);
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /api\/youtube-search\?q=retry\+query\+one$/);
  assert.equal(calls[0].init.cache, 'no-store');
  await searchYouTubeVideos('retry query one', options);
  assert.equal(calls.length, 2, 'served from the cache');
});

test('searchYouTubeVideos gives up after the one retry and does not cache an empty answer', async () => {
  const { calls, options } = proxy([{ body: emptyPage }]);
  assert.deepEqual(await searchYouTubeVideos('empty query two', options), []);
  assert.equal(calls.length, 2);
  await searchYouTubeVideos('empty query two', options);
  assert.equal(calls.length, 4);
});

test('searchYouTubeVideos reports rate limits, consent pages and lost connections distinctly', async () => {
  const expectKind = async (responses, kind, query) => {
    const { calls, options } = proxy(responses);
    await assert.rejects(searchYouTubeVideos(query, options), (err) => {
      assert.ok(err instanceof YouTubeSearchError);
      assert.equal(err.kind, kind);
      assert.ok(err.message.length > 20);
      return true;
    });
    assert.equal(calls.length, 1, `${kind}: no retry`);
  };
  await expectKind([{ status: 429, body: 'Too Many Requests' }], 'rate-limited', 'q 429');
  await expectKind([{ status: 429, body: '', host: 'www.google.com' }], 'rate-limited', 'q sorry');
  await expectKind([{ body: consentPage }], 'consent', 'q consent html');
  await expectKind([{ body: '<html></html>', host: 'consent.youtube.com' }], 'consent', 'q consent host');
  await expectKind([{ status: 502, body: '', host: '' }], 'offline', 'q proxy down');
  await expectKind([new TypeError('Failed to fetch')], 'offline', 'q fetch failed');
  await expectKind([{ status: 503, body: 'busy' }], 'unavailable', 'q 503');
});

test('searchYouTubeVideos: a consent page on consent.google.* is a consent problem, not a rate limit', async () => {
  const kindOf = async (response, query) => {
    const { options } = proxy([response]);
    try {
      await searchYouTubeVideos(query, options);
      return 'results';
    } catch (err) {
      return err.kind;
    }
  };
  assert.equal(await kindOf({ body: consentPage, host: 'consent.google.com' }, 'q consent google com'), 'consent');
  assert.equal(await kindOf({ body: '<html></html>', host: 'consent.google.gr' }, 'q consent google gr'), 'consent');
  assert.equal(await kindOf({ status: 403, body: '', host: 'consent.youtube.com' }, 'q consent 403'), 'consent');
  // Google's "unusual traffic" page is still a rate limit, and a 429 always is.
  assert.equal(await kindOf({ body: 'unusual traffic', host: 'www.google.com' }, 'q google sorry 200'), 'rate-limited');
  assert.equal(await kindOf({ status: 429, body: '', host: 'consent.google.com' }, 'q consent 429'), 'rate-limited');
});

test('searchYouTubeVideos turns a pasted link into a direct choice without searching', async () => {
  const { calls, options } = proxy([{ body: resultsPage('xxxxxxxxxxx') }]);
  const [item] = await searchYouTubeVideos('https://youtu.be/recordD-004?si=1', options);
  assert.equal(item.videoId, 'recordD-004');
  assert.equal(item.direct, true);
  assert.equal(calls.length, 0);
});

// ── YouTubeAudioController with a fake IFrame player ─────────────────────────────────────────

function fakePlayer() {
  const calls = [];
  const player = { rate: 1, calls };
  for (const name of ['cueVideoById', 'loadVideoById', 'playVideo', 'pauseVideo', 'stopVideo', 'seekTo', 'setVolume', 'mute', 'unMute']) {
    player[name] = (...args) => calls.push([name, ...args]);
  }
  player.setPlaybackRate = (r) => calls.push(['setPlaybackRate', r]);
  player.getPlaybackRate = () => player.rate;
  player.getDuration = () => 204;
  player.getCurrentTime = () => 12;
  player.getVideoData = () => ({ video_id: player.videoData?.video_id, title: player.videoData?.title, author: player.videoData?.author });
  return player;
}

function readyController(videoId = 'AAAAAAAAAAA') {
  const events = [];
  const yt = new YouTubeAudioController('yt-mount', (ev) => events.push(ev));
  const player = fakePlayer();
  yt.player = player;
  yt.ready = true;
  yt.playerReady = Promise.resolve();
  yt.videoId = videoId;
  yt.reportedRate = 1;
  return { yt, player, events };
}

const names = (player) => player.calls.map((c) => c[0]);

test('loadVideo cues or loads as asked, and leaves an already loaded video (and its position) alone', async (t) => {
  const { yt, player } = readyController('AAAAAAAAAAA');
  t.after(() => yt.stopPolling());
  await yt.loadVideo('AAAAAAAAAAA', false);
  assert.deepEqual(names(player), [], 'same video, no autoplay: nothing happens');
  await yt.loadVideo('AAAAAAAAAAA', true);
  assert.deepEqual(names(player).filter((n) => n !== 'setPlaybackRate'), ['playVideo'], 'same video with autoplay just plays');
  player.calls.length = 0;
  await yt.loadVideo('BBBBBBBBBBB', false);
  assert.ok(names(player).includes('cueVideoById') && !names(player).includes('loadVideoById'));
  player.calls.length = 0;
  await yt.loadVideo('CCCCCCCCCCC', true);
  assert.ok(names(player).includes('loadVideoById') && !names(player).includes('cueVideoById'), 'a pick that should play is loaded, not cued');
  assert.equal(yt.videoId, 'CCCCCCCCCCC');
  await assert.rejects(yt.loadVideo('not-an-id'), /YouTube video link/);
});

test('seeking a cued video keeps it paused and starts from there on Play', async () => {
  const { yt, player, events } = readyController('AAAAAAAAAAA');
  yt.handleState(5); // cued
  player.calls.length = 0;
  yt.seekTo(95.5);
  assert.ok(!names(player).includes('seekTo'), 'YouTube would start a cued video when seeking');
  assert.equal(yt.currentTime(), 95.5);
  assert.deepEqual(events.at(-1), { type: 'tick', currentTime: 95.5, duration: 204, playing: false });
  await yt.play();
  const seek = player.calls.findIndex((c) => c[0] === 'seekTo');
  assert.deepEqual(player.calls[seek], ['seekTo', 95.5, true]);
  assert.ok(seek < names(player).indexOf('playVideo'));
  yt.handleState(2); // paused: seeking is immediate again
  player.calls.length = 0;
  yt.seekTo(10);
  assert.deepEqual(player.calls, [['seekTo', 10, true]]);
});

test('a position chosen while cued applies once when YouTube’s own play button starts the video', async () => {
  const { yt, player } = readyController('AAAAAAAAAAA');
  yt.handleState(5); // cued
  yt.seekTo(60);
  assert.ok(!names(player).includes('seekTo'));
  player.calls.length = 0;
  // The viewer presses the big play button inside the embedded player: YouTube buffers, then plays.
  yt.handleState(3);
  yt.handleState(1);
  yt.stopPolling();
  assert.deepEqual(player.calls.filter((c) => c[0] === 'seekTo'), [['seekTo', 60, true]], 'sought once, on the first playing state');
  assert.equal(yt.currentTime(), 12, 'the position comes from the player again, not the stale pending start');
  // Pausing and playing from the app later must not jump back to 60 s.
  yt.pause();
  yt.handleState(2);
  player.calls.length = 0;
  await yt.play();
  assert.ok(!names(player).includes('seekTo'));
  assert.ok(names(player).includes('playVideo'));
  clearTimeout(yt.rateTimer);
});

test('pause leaves a cued video alone (YouTube stalls a later start-with-seek of a paused cued video)', () => {
  const { yt, player } = readyController('AAAAAAAAAAA');
  player.getPlayerState = () => 5; // cued
  yt.pause();
  assert.ok(!names(player).includes('pauseVideo'), 'a cued video is not paused');
  assert.equal(yt.wantsPlay, false);
  for (const state of [1, 3, -1, 2]) {
    player.calls.length = 0;
    player.getPlayerState = () => state;
    yt.pause();
    assert.deepEqual(names(player), ['pauseVideo'], `state ${state} is paused`);
  }
  // Without a readable player state the last state event decides.
  player.getPlayerState = () => { throw new Error('gone'); };
  yt.state = 5;
  player.calls.length = 0;
  yt.pause();
  assert.deepEqual(names(player), []);
});

test('a position chosen while an autoplaying load is still unstarted applies when it starts', async () => {
  const { yt, player } = readyController('AAAAAAAAAAA');
  await yt.loadVideo('BBBBBBBBBBB', true); // loadVideoById: UNSTARTED until YouTube buffers
  yt.seekTo(42);
  assert.equal(yt.currentTime(), 42);
  player.calls.length = 0;
  yt.handleState(1);
  yt.stopPolling();
  assert.deepEqual(player.calls.filter((c) => c[0] === 'seekTo'), [['seekTo', 42, true]]);
  assert.equal(yt.pendingStart, null);
  clearTimeout(yt.rateTimer);
});

test('speed: requests 0.05 steps, reports what YouTube applies, and tells a speed picked in YouTube apart', () => {
  const { yt, player, events } = readyController();
  yt.handleState(5);
  yt.settledAt = 0; // long after the cue
  yt.setRate(59 / 66);
  assert.deepEqual(player.calls.at(-1), ['setPlaybackRate', 0.9]);
  assert.equal(yt.ratePending(), true, 'getPlaybackRate is stale until the event arrives');
  yt.handleRate(0.9);
  assert.equal(yt.actualRate(), 0.9);
  assert.deepEqual(events.at(-1), { type: 'rate', rate: 0.9, override: false });
  // The viewer picks 1.5x in YouTube's own menu: shown as such and not reverted on the next state change.
  yt.rateRequests = [];
  yt.handleRate(1.5);
  assert.deepEqual(events.at(-1), { type: 'rate', rate: 1.5, override: true });
  player.calls.length = 0;
  yt.handleState(1);
  assert.ok(!names(player).includes('setPlaybackRate'));
  yt.setRate(0.75); // the tempo control takes over again
  assert.equal(yt.rateOverride, false);
  assert.deepEqual(player.calls.at(-1), ['setPlaybackRate', 0.75]);
  yt.stopPolling();
  clearTimeout(yt.rateTimer);
});

test('speed: YouTube resetting to 1 while a new video loads is re-applied, not taken as the viewer’s choice', async () => {
  const { yt, player, events } = readyController();
  yt.setRate(0.75);
  yt.handleRate(0.75);
  await yt.loadVideo('DDDDDDDDDDD', false);
  yt.rateRequests = []; // the reset arrives after our own request has aged
  player.calls.length = 0;
  const before = events.length;
  yt.handleRate(1);
  assert.deepEqual(player.calls, [['setPlaybackRate', 0.75]]);
  assert.equal(yt.rateOverride, false);
  assert.equal(events.length, before, 'no flicker to 100% in the dock');
  clearTimeout(yt.rateTimer);
});

test('errors: blocked and unavailable videos fall back (autoplaying if it was playing); config errors stop', () => {
  const { yt, events } = readyController('AAAAAAAAAAA');
  yt.videos = [{ videoId: 'AAAAAAAAAAA' }, { videoId: 'BBBBBBBBBBB' }, { videoId: 'CCCCCCCCCCC' }];
  yt.wantsPlay = true;
  yt.handleError(150);
  assert.deepEqual(events.at(-1), { type: 'fallback', video: { videoId: 'BBBBBBBBBBB' }, code: 150, kind: 'blocked', failedId: 'AAAAAAAAAAA', autoPlay: true });
  yt.videoId = 'BBBBBBBBBBB';
  yt.handleError(100);
  assert.equal(events.at(-1).video.videoId, 'CCCCCCCCCCC');
  assert.equal(events.at(-1).kind, 'unavailable');
  assert.deepEqual([...yt.blockedIds], ['AAAAAAAAAAA', 'BBBBBBBBBBB']);
  yt.videoId = 'CCCCCCCCCCC';
  yt.handleError(153);
  assert.deepEqual(events.at(-1), { type: 'error', code: 153, kind: 'config', failedId: 'CCCCCCCCCCC' });
  assert.equal(yt.blockedIds.has('CCCCCCCCCCC'), false, 'a configuration error is not the video’s fault');
  yt.handleError(150); // nothing left to try
  assert.deepEqual(events.at(-1), { type: 'error', code: 150, kind: 'blocked', failedId: 'CCCCCCCCCCC' });
});

test('after a player error, restart loads the recording again from the start, or from a position chosen since', () => {
  const { yt, player, events } = readyController('AAAAAAAAAAA');
  yt.handleState(3); // buffering at a far-off position YouTube then refuses
  yt.seekTo(120);
  yt.handleError(5);
  assert.deepEqual(events.at(-1), { type: 'error', code: 5, kind: 'config', failedId: 'AAAAAAAAAAA' });
  assert.equal(yt.playing, false);
  assert.equal(yt.pendingStart, null, 'the position it failed at is dropped');
  player.calls.length = 0;
  yt.restart();
  assert.deepEqual(player.calls.find((c) => c[0] === 'loadVideoById'), ['loadVideoById', { videoId: 'AAAAAAAAAAA', startSeconds: 0 }]);
  assert.equal(yt.wantsPlay, true);
  assert.equal(yt.loading, true);
  assert.deepEqual(events.at(-1), { type: 'tick', currentTime: 0, duration: 0, playing: false });
  // Another error; the viewer drags the timeline to 0:40 first: the stopped player isn't sought,
  // and the next restart starts there.
  yt.handleError(5);
  player.calls.length = 0;
  yt.seekTo(40);
  assert.ok(!names(player).includes('seekTo'), 'the stopped player is not sent the seek');
  assert.equal(yt.currentTime(), 40);
  yt.restart();
  assert.deepEqual(player.calls.find((c) => c[0] === 'loadVideoById'), ['loadVideoById', { videoId: 'AAAAAAAAAAA', startSeconds: 40 }]);
  assert.equal(yt.pendingStart, null);
  // Once it plays, the position comes from the player and nothing is sought again.
  player.calls.length = 0;
  yt.handleState(3);
  yt.handleState(1);
  yt.stopPolling();
  assert.ok(!names(player).includes('seekTo'));
  assert.equal(yt.loading, false);
  clearTimeout(yt.rateTimer);
});

test('clear forgets the recording so Play cannot resume the previous score’s video', async () => {
  const { yt, player } = readyController('AAAAAAAAAAA');
  yt.videos = [{ videoId: 'AAAAAAAAAAA' }];
  yt.blockedIds.add('ZZZZZZZZZZZ');
  yt.clear();
  assert.equal(yt.videoId, '');
  assert.deepEqual(yt.videos, []);
  assert.equal(yt.blockedIds.size, 0);
  assert.ok(names(player).includes('pauseVideo') && names(player).includes('stopVideo'));
  await assert.rejects(yt.play(), /Choose a YouTube recording first/);
  assert.equal(yt.duration(), 0);
});

test('the first player’s video, cued by the constructor, is announced and has a length before the first play', async (t) => {
  const saved = { window: globalThis.window, document: globalThis.document };
  t.after(() => Object.assign(globalThis, saved));
  const mount = { replaceChildren() {}, append() {} };
  globalThis.document = { getElementById: () => mount, createElement: () => ({}) };
  let built;
  globalThis.window = {
    YT: {
      Player: function Player(_id, options) {
        built = fakePlayer();
        built.getPlayerState = () => 5; // cued, without an onStateChange event
        built.videoData = { video_id: 'EEEEEEEEEEE', title: 'Cued by the constructor', author: 'Channel' };
        setTimeout(() => options.events.onReady(), 0);
        return built;
      },
    },
  };
  const events = [];
  const yt = new YouTubeAudioController('yt-mount', (ev) => events.push(ev));
  await yt.loadVideo('EEEEEEEEEEE', false);
  assert.equal(yt.loading, false);
  assert.equal(yt.duration(), 204, 'the timeline can seek before the first play');
  assert.ok(events.some((e) => e.type === 'loaded' && e.videoId === 'EEEEEEEEEEE'));
  yt.seekTo(30);
  assert.ok(!names(built).includes('seekTo') && !names(built).includes('playVideo'), 'still paused');
  clearTimeout(yt.rateTimer);
});

test('the loaded video’s own title is announced once it is cued', () => {
  const { yt, player, events } = readyController('recordD-004');
  player.videoData = { video_id: 'recordD-004', title: 'Άρης Παράδειγμα - Άναψε το φανάρι', author: 'Ελληνικό Τραγούδι' };
  yt.handleState(5);
  assert.deepEqual(events.find((e) => e.type === 'loaded'), { type: 'loaded', videoId: 'recordD-004', title: 'Άρης Παράδειγμα - Άναψε το φανάρι', channel: 'Ελληνικό Τραγούδι' });
  assert.equal(yt.isLoaded('recordD-004'), true);
  const count = events.filter((e) => e.type === 'loaded').length;
  yt.handleState(1);
  yt.stopPolling();
  assert.equal(events.filter((e) => e.type === 'loaded').length, count, 'announced once');
  clearTimeout(yt.rateTimer);
});
