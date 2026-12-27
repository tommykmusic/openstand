import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractYouTubeId,
  parseYouTubeSearchHtml,
  extractYtInitialData,
  rankYouTubeResults,
  buildYouTubeQuery,
  durationSeconds,
  isYouTubeConsentPage,
  parseSavedYouTubePick,
  serializeYouTubePick,
  orderYouTubeCandidates,
  youTubeErrorKind,
  youTubeErrorMessage,
  youTubeErrorLabel,
  youTubeErrorRetryable,
  youTubeRateFor,
} from '../src/youtube.js';

test('extractYouTubeId handles watch URLs, short youtu.be links, embeds, and raw IDs', () => {
  assert.equal(extractYouTubeId('https://www.youtube.com/watch?v=recordA-001&ab_channel=test'), 'recordA-001');
  assert.equal(extractYouTubeId('https://youtu.be/recordB-002?si=abc'), 'recordB-002');
  assert.equal(extractYouTubeId('https://www.youtube.com/embed/recordC-003'), 'recordC-003');
  assert.equal(extractYouTubeId('https://www.youtube.com/watch?v=recordD-004&list=PL123&index=2'), 'recordD-004');
  assert.equal(extractYouTubeId('recordA-001'), 'recordA-001');
  assert.equal(extractYouTubeId('Άναψε το φανάρι'), null);
});

test('parseYouTubeSearchHtml extracts videos and ranks authentic recordings ahead of dance remixes', () => {
  const mockData = {
    contents: {
      items: [
        {
          videoRenderer: {
            videoId: 'remix123456',
            title: { runs: [{ text: 'Άναψε το φανάρι - Club Dance Remix' }] },
            ownerText: { runs: [{ text: 'DJ Test' }] },
            lengthText: { simpleText: '3:40' },
          },
        },
        {
          videoRenderer: {
            videoId: 'recordA-001',
            title: { runs: [{ text: 'ΝΙΝΑ ΔΟΚΙΜΗ - Άναψε το φανάρι' }] },
            ownerText: { runs: [{ text: 'Archive' }] },
            lengthText: { simpleText: '3:15' },
          },
        },
      ],
    },
  };
  const html = `<script>var ytInitialData = ${JSON.stringify(mockData)};</script>`;
  const results = parseYouTubeSearchHtml(html);
  assert.equal(results.length, 2);
  assert.equal(results[0].videoId, 'recordA-001');
  assert.equal(results[0].title, 'ΝΙΝΑ ΔΟΚΙΜΗ - Άναψε το φανάρι');
  assert.equal(results[1].videoId, 'remix123456');
});

// ── Fixtures modelled on saved real result pages (trimmed to the fields the parser reads) ────

const videoRenderer = (videoId, title, channel, length, extra = {}) => ({
  videoRenderer: {
    videoId,
    title: { runs: [{ text: title }], accessibility: { accessibilityData: { label: title } } },
    ownerText: { runs: [{ text: channel, navigationEndpoint: { browseEndpoint: { browseId: 'UC1' } } }] },
    ...(length ? { lengthText: { accessibility: { accessibilityData: { label: length } }, simpleText: length } } : {}),
    ...extra,
  },
});

// m.youtube.com item: headline.runs, lengthText.runs and shortBylineText.runs, no simpleText.
const mobileVideo = (videoId, title, channel, length) => ({
  videoWithContextRenderer: {
    headline: { runs: [{ text: title }], accessibility: { accessibilityData: { label: title } } },
    shortBylineText: { runs: [{ text: channel, navigationEndpoint: {} }] },
    lengthText: { runs: [{ text: length }], accessibility: { accessibilityData: { label: length } } },
    shortViewCountText: { runs: [{ text: '30 χιλ. προβολές' }] },
    videoId,
    thumbnailOverlays: [{ thumbnailOverlayTimeStatusRenderer: { text: { runs: [{ text: length }] }, style: 'DEFAULT' } }],
  },
});

// lockupViewModel (the newer desktop layout): channel is either a plain text part or an avatar stack.
const lockup = ({ id, type = 'LOCKUP_CONTENT_TYPE_VIDEO', title, channel, avatar = true, badges = [] }) => ({
  lockupViewModel: {
    contentImage: {
      thumbnailViewModel: {
        image: { sources: [{ url: 'https://i.ytimg.com/vi/x/hq720.jpg', width: 360, height: 202 }] },
        overlays: [
          {
            thumbnailBottomOverlayViewModel: {
              badges: badges.map((text) => ({
                thumbnailBadgeViewModel: { icon: { sources: [{ clientResource: { imageName: 'AUDIO' } }] }, text, badgeStyle: 'THUMBNAIL_OVERLAY_BADGE_STYLE_DEFAULT' },
              })),
            },
          },
          { thumbnailHoverOverlayToggleActionsViewModel: { buttons: [] } },
        ],
      },
    },
    metadata: {
      lockupMetadataViewModel: {
        title: { content: title },
        metadata: {
          contentMetadataViewModel: {
            metadataRows: [
              {
                metadataParts: [
                  avatar
                    ? { avatarStack: { avatarStackViewModel: { avatars: [], text: { content: channel } } } }
                    : { text: { content: channel } },
                  { text: { content: '30 χιλ.' } },
                ],
              },
              { isSpacerRow: true },
            ],
          },
        },
      },
    },
    contentId: id,
    contentType: type,
  },
});

const desktopPage = (contents) =>
  `<!DOCTYPE html><html><body><script nonce="x">var ytInitialData = ${JSON.stringify({
    responseContext: { serviceTrackingParams: [] },
    contents: { twoColumnSearchResultsRenderer: { primaryContents: { sectionListRenderer: { contents: [{ itemSectionRenderer: { contents } }] } } } },
  })};</script><script>(function(a){a.ytInitialData})(window)</script></body></html>`;

// m.youtube.com escapes { } " [ ] ' = as \xHH, / as \/ and \ as \\ inside a single-quoted string.
function jsStringLiteral(value) {
  const escaped = JSON.stringify(value)
    .replace(/\\/g, '\\\\')
    .replace(/\//g, '\\/')
    .replace(/[{}"[\]'=]/g, (c) => '\\x' + c.charCodeAt(0).toString(16).padStart(2, '0'));
  return `'${escaped}'`;
}

test('extractYtInitialData reads the window["ytInitialData"] form even when more code follows', () => {
  const data = { contents: [videoRenderer('recordC-003', 'Ζεϊμπέκικο {live} "Δοκιμή"', 'Archive', '3:16')] };
  const html = `<script>window["ytInitialData"] = ${JSON.stringify(data)};\nwindow["ytInitialPlayerResponse"] = null;\nif (window.ytcsi) {window.ytcsi.tick("pdr", null, '');}</script>`;
  assert.deepEqual(extractYtInitialData(html), data);
  const [item] = parseYouTubeSearchHtml(html);
  assert.equal(item.title, 'Ζεϊμπέκικο {live} "Δοκιμή"');
});

test('parseYouTubeSearchHtml reads the escaped JS-string page served to phones (videoWithContextRenderer)', () => {
  const data = {
    responseContext: {},
    contents: {
      sectionListRenderer: {
        contents: [
          {
            itemSectionRenderer: {
              contents: [
                mobileVideo('recordE_005', "Τη βάρκα ξέλυσέ τη, 1939 - Μ. Δοκιμάκης", 'kanali ena', '3:27'),
                mobileVideo('recordF_006', "Τ' αγιόκλημα AC\\x41DC = test/1", 'kanali 42', '3:26'),
              ],
            },
          },
        ],
      },
    },
  };
  const html =
    `<script nonce="n">var ytInitialData = ${jsStringLiteral(data)};</script>` +
    `<script nonce="n">window['ytInitialData'] = JSON.parse(window['ytInitialData']);</script>`;
  assert.ok(html.includes("'\\x7b\\x22responseContext"), 'fixture uses the hex-escaped form');
  const results = parseYouTubeSearchHtml(html);
  assert.deepEqual(results, [
    { videoId: 'recordE_005', title: 'Τη βάρκα ξέλυσέ τη, 1939 - Μ. Δοκιμάκης', channel: 'kanali ena', duration: '3:27' },
    { videoId: 'recordF_006', title: "Τ' αγιόκλημα AC\\x41DC = test/1", channel: 'kanali 42', duration: '3:26' },
  ]);
});

test('parseYouTubeSearchHtml reads lockupViewModel results and skips playlists, mixes, ads and live streams', () => {
  const html = desktopPage([
    lockup({ id: 'recordG-007', title: "ANNA's EXAMPLE - Άναψε το φανάρι ( Cover Remix Dance )", channel: "ANNA's EXAMPLE ©", badges: ['3:39'] }),
    lockup({ id: 'recordB-002', title: 'ΣΤΑΘΗΣ ΔΟΚΙΜΑΚΗΣ & ΤΡΙΟ ΔΕΙΓΜΑ - ΑΝΑΨΕ ΤΟ ΦΑΝΑΡΙ.', channel: 'Ένα κανάλι ☆', badges: ['3:24'] }),
    lockup({ id: 'RDrecordB-002', type: 'LOCKUP_CONTENT_TYPE_PLAYLIST', title: 'Μίξη - Άναψε το φανάρι', channel: 'YouTube', avatar: false }),
    lockup({ id: 'PLaPlaylistIdOfThirtyFourLetters01', type: 'LOCKUP_CONTENT_TYPE_PLAYLIST', title: 'Δοκιμάκης Στάθης', channel: 'Κανάλι Δοκιμής', avatar: false }),
    { adSlotRenderer: { fulfillmentContent: { fulfilledLayout: { inFeedAdLayoutRenderer: { renderingContent: { videoLockup: { lockupViewModel: { contentId: 'adAdAdAdAd1' } }, nested: videoRenderer('adAdAdAdAd2', 'Ad', 'Brand', '0:30') } } } } } },
    lockup({ id: 'liveLive123', title: 'Ρεμπέτικα 24/7 ραδιόφωνο', channel: 'Radio', badges: ['ΖΩΝΤΑΝΑ'] }),
    lockup({ id: 'recordC-003', title: 'Άρης Παράδειγμα - Άναψε το φανάρι', channel: 'MUSIC EXAMPLE', avatar: false, badges: ['3:16', null] }),
    videoRenderer('recordB-002', 'duplicate of the second lockup', 'Dup', '3:24'),
  ]);
  const results = parseYouTubeSearchHtml(html, 'Άναψε το φανάρι Σ. Δοκιμάκης');
  assert.deepEqual(results, [
    { videoId: 'recordB-002', title: 'ΣΤΑΘΗΣ ΔΟΚΙΜΑΚΗΣ & ΤΡΙΟ ΔΕΙΓΜΑ - ΑΝΑΨΕ ΤΟ ΦΑΝΑΡΙ.', channel: 'Ένα κανάλι ☆', duration: '3:24' },
    { videoId: 'recordC-003', title: 'Άρης Παράδειγμα - Άναψε το φανάρι', channel: 'MUSIC EXAMPLE', duration: '3:16' },
    { videoId: 'recordG-007', title: "ANNA's EXAMPLE - Άναψε το φανάρι ( Cover Remix Dance )", channel: "ANNA's EXAMPLE ©", duration: '3:39' },
  ]);
});

test('parseYouTubeSearchHtml skips playlists, mixes, Shorts, live streams and promoted videos in the classic layout', () => {
  const html = desktopPage([
    { searchPyvRenderer: { ads: [{ promotedVideoRenderer: { videoId: 'promo123456', title: { simpleText: 'Ad' }, lengthText: { simpleText: '1:00' } } }] } },
    { playlistRenderer: { playlistId: 'PL1', videos: [{ childVideoRenderer: { videoId: 'child123456', lengthText: { simpleText: '3:00' } } }] } },
    { radioRenderer: { playlistId: 'RDrecordA-001', videos: [] } },
    { reelShelfRenderer: { items: [{ reelItemRenderer: { videoId: 'short123456' } }] } },
    videoRenderer('live1234567', 'Ρεμπέτικα live', 'Radio', '', { badges: [{ metadataBadgeRenderer: { style: 'BADGE_STYLE_TYPE_LIVE_NOW', label: 'ΖΩΝΤΑΝΑ' } }], thumbnailOverlays: [{ thumbnailOverlayTimeStatusRenderer: { text: { simpleText: 'ΖΩΝΤΑΝΑ' }, style: 'LIVE' } }] }),
    videoRenderer('shortAsVid1', 'Άναψε #shorts', 'Clip', '0:42', { navigationEndpoint: { reelWatchEndpoint: { videoId: 'shortAsVid1' } } }),
    videoRenderer('recordA-001', 'ΝΙΝΑ ΔΟΚΙΜΗ - Άναψε το φανάρι', 'channel1962', '3:15'),
  ]);
  assert.deepEqual(parseYouTubeSearchHtml(html).map((v) => v.videoId), ['recordA-001']);
});

test('parseYouTubeSearchHtml returns nothing for pages without results data', () => {
  assert.deepEqual(parseYouTubeSearchHtml('<html><body>Something went wrong</body></html>'), []);
  assert.deepEqual(parseYouTubeSearchHtml('<script>var ytInitialData = {"broken": ;</script>'), []);
  assert.deepEqual(parseYouTubeSearchHtml(''), []);
});

test('rankYouTubeResults demotes implausible lengths and lesson, karaoke and cover videos (Greek too), keeping YouTube order otherwise', () => {
  const v = (videoId, title, duration) => ({ videoId, title, channel: '', duration });
  const items = [
    v('concert0001', 'Νησιώτικο μινόρε - Συναυλία', '1:32:42'),
    v('lesson00002', 'Νησιώτικο μινόρε (μάθημα κιθάρας) + TABS', '6:10'),
    v('karaoke0003', 'Νησιώτικο Μινόρε - ΚΑΡΑΟΚΕ', '3:30'),
    v('teach000004', 'Διδασκαλία μπουζουκιού: Νησιώτικο μινόρε', '8:00'),
    v('clip0000005', 'Νησιώτικο μινόρε', '0:45'),
    v('record00006', 'Μαρία Παράδειγμα - Νησιώτικο μινόρε', '3:05'),
    v('cover000007', 'Νησιώτικο μινόρε (cover)', '3:40'),
    v('tutorial008', 'How to play Nisiotiko minore - bouzouki tutorial', '9:59'),
    v('record00009', 'Nisiotiko Minore (Remastered)', '3:12'),
    v('both0000010', 'Νησιώτικο μινόρε karaoke - full concert', '58:00'),
  ];
  assert.deepEqual(rankYouTubeResults(items, 'Νησιώτικο μινόρε').map((x) => x.videoId), [
    'record00006', 'record00009', // genuine recordings, in YouTube's order
    'concert0001', 'lesson00002', 'karaoke0003', 'teach000004', 'clip0000005', 'cover000007', 'tutorial008',
    'both0000010', // two strikes
  ]);
  // A search that asks for karaoke does not hold it against a video.
  assert.equal(rankYouTubeResults(items, 'Νησιώτικο μινόρε καραόκε')[0].videoId, 'karaoke0003');
  assert.equal(durationSeconds('1:32:42'), 5562);
  assert.equal(durationSeconds('3:05'), 185);
  assert.equal(durationSeconds('ΖΩΝΤΑΝΑ'), 0);
});

test('buildYouTubeQuery strips credit labels and file extensions and avoids repeating the composer', () => {
  assert.equal(buildYouTubeQuery('Άναψε το φανάρι', 'Σ. Δοκιμάκης'), 'Άναψε το φανάρι Σ. Δοκιμάκης');
  assert.equal(buildYouTubeQuery('Ηλιόλουστη Κυριακή', 'Μουσική: Β. ΔΟΚΙΜΑΚΗΣ'), 'Ηλιόλουστη Κυριακή Β. ΔΟΚΙΜΑΚΗΣ');
  assert.equal(buildYouTubeQuery('Το τρένο', 'ΜΟΥΣΙΚΗ: Μ. Παραδείσης\nΣτίχοι: Ν. Στιχάκης'), 'Το τρένο Μ. Παραδείσης Ν. Στιχάκης');
  assert.equal(buildYouTubeQuery('Επιμονή (Μ. Παραδείσης)', 'Μ. Παραδείσης'), 'Επιμονή (Μ. Παραδείσης)');
  assert.equal(buildYouTubeQuery('my_song.musicxml', ''), 'my song');
  assert.equal(buildYouTubeQuery('Κάτω λιμανάκι', '"Νησιώτικη κομπανία"'), 'Κάτω λιμανάκι Νησιώτικη κομπανία');
  assert.equal(buildYouTubeQuery('  Κυκλαμινάκι  ', undefined), 'Κυκλαμινάκι');
});

test('isYouTubeConsentPage recognises the EU consent interstitial but not a results page', () => {
  const consent =
    '<!DOCTYPE html><html lang="el"><head><title>Πριν συνεχίσετε στο YouTube</title></head><body>' +
    '<form action="https://consent.youtube.com/save" method="POST"><input type="hidden" name="gl" value="GR">' +
    '<input type="hidden" name="continue" value="https://www.youtube.com/results?search_query=x&amp;hl=el">' +
    '<input type="hidden" name="set_eom" value="true"><button>Απόρριψη όλων</button></form></body></html>';
  assert.equal(isYouTubeConsentPage(consent), true);
  assert.equal(isYouTubeConsentPage(desktopPage([videoRenderer('recordA-001', 'x', 'y', '3:15')]) + '<a href="https://consent.youtube.com/m">'), false);
  assert.equal(isYouTubeConsentPage('<html>Server error</html>'), false);
});

test('saved per-score choices: explicit picks are JSON and always win; legacy bare IDs only while still listed', () => {
  const pick = { videoId: 'recordD-004', title: 'Άρης Παράδειγμα - Άναψε το φανάρι', channel: 'Ελληνικό Τραγούδι', duration: '3:35' };
  const raw = serializeYouTubePick(pick);
  assert.deepEqual(JSON.parse(raw), { ...pick, manual: true });
  const saved = parseSavedYouTubePick(raw);
  assert.deepEqual(saved, { ...pick, manual: true });

  const results = [
    { videoId: 'recordB-002', title: 'Δοκιμάκης', channel: 'a', duration: '3:24' },
    { videoId: 'recordA-001', title: 'Δοκιμή', channel: 'b', duration: '3:15' },
  ];
  // Not in today's results: still loaded, first in the list.
  let order = orderYouTubeCandidates(saved, results);
  assert.equal(order.chosen.videoId, 'recordD-004');
  assert.deepEqual(order.list.map((v) => v.videoId), ['recordD-004', 'recordB-002', 'recordA-001']);
  // Listed: moved to the front with the fresh search metadata.
  order = orderYouTubeCandidates(parseSavedYouTubePick(serializeYouTubePick({ videoId: 'recordA-001', title: 'old' })), results);
  assert.deepEqual(order.list.map((v) => v.videoId), ['recordA-001', 'recordB-002']);
  assert.equal(order.chosen.title, 'Δοκιμή');
  assert.equal(order.chosen.manual, true);
  // Legacy bare ID (older versions also saved automatic matches): only used while listed.
  assert.deepEqual(parseSavedYouTubePick('recordA-001'), { videoId: 'recordA-001', legacy: true });
  assert.equal(orderYouTubeCandidates(parseSavedYouTubePick('recordA-001'), results).chosen.videoId, 'recordA-001');
  assert.equal(orderYouTubeCandidates(parseSavedYouTubePick('AAAAAAAAAAA'), results).chosen.videoId, 'recordB-002');
  // Nothing saved, or nothing usable.
  assert.equal(orderYouTubeCandidates(null, []).chosen, null);
  assert.equal(parseSavedYouTubePick(''), null);
  assert.equal(parseSavedYouTubePick('{"videoId":"recordD-004"}'), null, 'only explicit picks are trusted');
  assert.equal(parseSavedYouTubePick('{not json'), null);
  assert.equal(parseSavedYouTubePick('not an id'), null);
});

test('player error codes: 101/150 blocked and 100 unavailable fall back; 2/5/153 are configuration errors', () => {
  assert.equal(youTubeErrorKind(150), 'blocked');
  assert.equal(youTubeErrorKind(101), 'blocked');
  assert.equal(youTubeErrorKind(100), 'unavailable');
  for (const code of [2, 5, 153, 999]) assert.equal(youTubeErrorKind(code), 'config');
});

test('player errors Play can retry: all configuration errors except a refused embed (153)', () => {
  for (const code of [2, 5, 999]) {
    assert.equal(youTubeErrorRetryable(code), true, `error ${code}`);
    assert.match(youTubeErrorMessage(code), /Press Play to start the recording again/);
  }
  assert.equal(youTubeErrorRetryable(153), false);
  assert.match(youTubeErrorMessage(153), /Open on YouTube/);
  assert.doesNotMatch(youTubeErrorMessage(153), /Press Play/);
  // Blocked or removed videos fall back to the next candidate instead.
  for (const code of [100, 101, 150]) assert.equal(youTubeErrorRetryable(code), false, `error ${code}`);
});

test('player error labels stay short enough for the dock status line', () => {
  assert.equal(youTubeErrorLabel(150), 'Can’t be embedded');
  assert.equal(youTubeErrorLabel(101), 'Can’t be embedded');
  assert.equal(youTubeErrorLabel(100), 'Video unavailable');
  assert.equal(youTubeErrorLabel(5), 'Player error 5');
  assert.equal(youTubeErrorLabel(153), 'Player error 153');
  for (const code of [2, 5, 100, 101, 150, 153, 999]) assert.ok(youTubeErrorLabel(code).length <= 17, `error ${code}`);
});

test('youTubeRateFor rounds the tempo ratio to the 0.05 steps the embedded player accepts', () => {
  assert.equal(youTubeRateFor(59 / 66), 0.9); // 89% plays at 90%, not the 100% preset
  assert.equal(youTubeRateFor(50 / 66), 0.75);
  assert.equal(youTubeRateFor(0.77), 0.75);
  assert.equal(youTubeRateFor(1.12), 1.1);
  assert.equal(youTubeRateFor(0.6), 0.6);
  assert.equal(youTubeRateFor(0.1), 0.25);
  assert.equal(youTubeRateFor(3), 2);
  assert.equal(youTubeRateFor(NaN), 1);
});
