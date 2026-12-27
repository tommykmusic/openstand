import { apiFetch } from './practice/net.js'

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/

export function extractYouTubeId(input) {
  const raw = String(input || '').trim()
  if (VIDEO_ID.test(raw)) return raw
  try {
    const url = new URL(raw)
    if (url.hostname.includes('youtu.be')) {
      const id = url.pathname.replace(/^\/+/, '').split('/')[0]
      if (VIDEO_ID.test(id)) return id
    }
    const v = url.searchParams.get('v')
    if (v && VIDEO_ID.test(v)) return v
    const embed = url.pathname.match(/\/(?:embed|shorts|v|live)\/([A-Za-z0-9_-]{11})/)
    if (embed) return embed[1]
  } catch {}
  return null
}

// Lower-case, accent-free words (final sigma folded), as the library search compares text.
function words(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/ς/g, 'σ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
}

// ── Search query ─────────────────────────────────────────────────────────────────────────────
// Score files sometimes label their credits ("Μουσική: Σ. ΔΟΚΙΜΑΚΗΣ"); the labels only dilute a search.
const CREDIT_LABEL =
  /(^|[\s,;/([–—-])(?:μουσικ[ηή]|στ[ιί]χοι|ερμην[εέ]ια|τραγο[υύ]δι|σ[υύ]νθεση|διασκευ[ηή]|ενορχ[ηή]στρωση|music|lyrics|words|composer|arranged\s+by|arr\.?)\s*:\s*/giu

function cleanQueryPart(value) {
  return String(value || '')
    .replace(/\.(?:sib|mxl|musicxml|xml)\s*$/i, '')
    .replace(CREDIT_LABEL, '$1')
    .replace(/["«»“”„]/g, ' ')
    .replace(/[_\s]+/g, ' ')
    .trim()
}

export function buildYouTubeQuery(title, composer) {
  const name = cleanQueryPart(title)
  let credit = cleanQueryPart(composer)
  // "Το φανάρι (Σ. Δοκιμάκης)" already names its composer.
  if (credit && ` ${words(name).join(' ')} `.includes(` ${words(credit).join(' ')} `)) credit = ''
  return `${name} ${credit}`.replace(/\s+/g, ' ').trim()
}

// ── Ranking ──────────────────────────────────────────────────────────────────────────────────
// Words that mark something other than a recording of the song: remixes, karaoke, lessons, covers.
const OFF_TOPIC_WORDS = new Set([
  'remix', 'remixes', 'dance', 'club', 'dj', 'trap', 'techno', 'nightcore', 'karaoke', '8d', 'ringtone',
  'shorts', 'cover', 'covers', 'lesson', 'lessons', 'tutorial', 'tutorials', 'tab', 'tabs', 'chords',
  'καραοκε', 'μαθημα', 'μαθηματα', 'διδασκαλια', 'εκμαθηση', 'ταμπλατουρα', 'ταμπλατουρεσ', 'συγχορδιεσ',
  'διασκευη', 'διασκευεσ', 'ρεμιξ',
])
const OFF_TOPIC_PHRASES = ['how to play', 'backing track', 'play along', 'πωσ παιζεται', 'πωσ να παιξετε', 'πωσ να παιξεισ']
const SHORTEST_SONG = 90 // seconds; shorter clips are previews, Shorts or excerpts
const LONGEST_SONG = 600 // longer videos are concerts, albums or compilations

export function durationSeconds(text) {
  const parts = String(text || '').trim().split(':')
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) return 0
  return parts.reduce((total, part) => total * 60 + Number(part), 0)
}

function rankPenalty(video, wanted) {
  const titleWords = words(video.title)
  const text = ` ${titleWords.join(' ')} `
  const offTopic =
    titleWords.some((w) => OFF_TOPIC_WORDS.has(w) && !wanted.words.has(w)) ||
    OFF_TOPIC_PHRASES.some((p) => text.includes(` ${p} `) && !wanted.text.includes(` ${p} `))
  const seconds = durationSeconds(video.duration)
  const implausible = seconds > 0 && (seconds < SHORTEST_SONG || seconds > LONGEST_SONG)
  return (offTopic ? 1 : 0) + (implausible ? 1 : 0)
}

// Demotes remixes, karaoke, lessons, covers and implausible lengths; otherwise keeps YouTube's
// own relevance order. Terms the query itself asks for ("karaoke") are not held against a video.
export function rankYouTubeResults(items, query = '') {
  const queryWords = words(query)
  const wanted = { words: new Set(queryWords), text: ` ${queryWords.join(' ')} ` }
  return items
    .map((item, index) => ({ item, index, penalty: rankPenalty(item, wanted) }))
    .sort((a, b) => a.penalty - b.penalty || a.index - b.index)
    .map(({ item }) => item)
}

// ── Results page parsing ─────────────────────────────────────────────────────────────────────
const DURATION_TEXT = /^\d{1,2}(?::\d{2}){1,2}$/
const JS_ESCAPES = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', 0: '\0' }

// Reads a JSON object literal that starts at `start`, honouring strings that contain braces.
function readObjectLiteral(src, start) {
  let depth = 0
  let inString = false
  for (let i = start; i < src.length; i++) {
    const c = src.charCodeAt(i)
    if (inString) {
      if (c === 92) i++ // backslash: skip the escaped character
      else if (c === 34) inString = false
    } else if (c === 34) inString = true
    else if (c === 123) depth++
    else if (c === 125 && --depth === 0) {
      try {
        return JSON.parse(src.slice(start, i + 1))
      } catch {
        return null
      }
    }
  }
  return null
}

// Reads a quoted JS string literal (m.youtube.com sends ytInitialData as '\x7b\x22…') and parses
// the JSON inside it. Escapes are decoded in one pass, so "\\x41" stays a backslash and "x41".
function readStringLiteral(src, start) {
  const quote = src[start]
  let i = start + 1
  while (i < src.length && src[i] !== quote) i += src[i] === '\\' ? 2 : 1
  if (i >= src.length) return null
  const body = src
    .slice(start + 1, i)
    .replace(/\\(?:x([0-9a-fA-F]{2})|u\{([0-9a-fA-F]{1,6})\}|u([0-9a-fA-F]{4})|(\r\n|[\s\S]))/g, (_, hex, point, unit, ch) => {
      if (hex) return String.fromCharCode(parseInt(hex, 16))
      if (point) return String.fromCodePoint(parseInt(point, 16))
      if (unit) return String.fromCharCode(parseInt(unit, 16))
      if (ch === '\n' || ch === '\r' || ch === '\r\n' || ch === ' ' || ch === ' ') return '' // line continuation
      return JS_ESCAPES[ch] ?? ch
    })
  try {
    return JSON.parse(body)
  } catch {
    return null
  }
}

// The results data YouTube embeds in the page, in any of the forms it is served in:
// var ytInitialData = {…}; window["ytInitialData"] = {…}; or var ytInitialData = '…' (mobile).
export function extractYtInitialData(html) {
  const source = String(html || '')
  const assignment = /(?:\bvar\s+ytInitialData|\bwindow\s*\[\s*["']ytInitialData["']\s*\]|\bytInitialData)\s*=\s*(?=[{'"])/g
  let match
  while ((match = assignment.exec(source))) {
    const start = match.index + match[0].length
    const data = source[start] === '{' ? readObjectLiteral(source, start) : readStringLiteral(source, start)
    if (data && typeof data === 'object') return data
  }
  return null
}

const textOf = (t) => (t?.simpleText ?? t?.runs?.map((r) => r.text).join('') ?? '').trim()
const firstRun = (t) => (t?.runs?.[0]?.text ?? t?.simpleText ?? '').trim()

// videoRenderer (desktop page) and videoWithContextRenderer (m.youtube.com) share most fields.
function fromVideoRenderer(v) {
  if (!v || !VIDEO_ID.test(v.videoId || '')) return null
  if (v.navigationEndpoint?.reelWatchEndpoint) return null // a Short
  const overlay = (v.thumbnailOverlays || [])
    .map((o) => textOf(o?.thumbnailOverlayTimeStatusRenderer?.text))
    .find((t) => DURATION_TEXT.test(t))
  const duration = [textOf(v.lengthText), overlay].find((t) => DURATION_TEXT.test(t || '')) || ''
  if (!duration) return null // live streams and premieres have no length
  return {
    videoId: v.videoId,
    title: textOf(v.title) || textOf(v.headline) || v.videoId,
    channel: firstRun(v.ownerText) || firstRun(v.longBylineText) || firstRun(v.shortBylineText),
    duration,
  }
}

// lockupViewModel: the newer desktop results layout YouTube A/B-serves.
function fromLockup(l) {
  if (l?.contentType !== 'LOCKUP_CONTENT_TYPE_VIDEO' || !VIDEO_ID.test(l.contentId || '')) return null
  const meta = l.metadata?.lockupMetadataViewModel
  const part = meta?.metadata?.contentMetadataViewModel?.metadataRows?.[0]?.metadataParts?.[0]
  const duration =
    (l.contentImage?.thumbnailViewModel?.overlays || [])
      .flatMap((o) => o?.thumbnailBottomOverlayViewModel?.badges || [])
      .map((b) => String(b?.thumbnailBadgeViewModel?.text || '').trim())
      .find((t) => DURATION_TEXT.test(t)) || ''
  if (!duration) return null // live badge ("LIVE"/"ΖΩΝΤΑΝΑ") or no length
  return {
    videoId: l.contentId,
    title: String(meta?.title?.content || '').trim() || l.contentId,
    channel: String(part?.text?.content || part?.avatarStack?.avatarStackViewModel?.text?.content || '').trim(),
    duration,
  }
}

// Ads, playlists, mixes, Shorts and channels are never single embeddable recordings.
const SKIPPED = new Set([
  'adSlotRenderer', 'promotedVideoRenderer', 'searchPyvRenderer', 'promotedSparklesWebRenderer',
  'playlistRenderer', 'compactPlaylistRenderer', 'radioRenderer', 'compactRadioRenderer',
  'reelShelfRenderer', 'reelItemRenderer', 'shortsLockupViewModel', 'channelRenderer',
])
const READERS = { videoRenderer: fromVideoRenderer, videoWithContextRenderer: fromVideoRenderer, lockupViewModel: fromLockup }
const MAX_PARSED = 20

export function parseYouTubeSearchHtml(html, query = '') {
  const data = extractYtInitialData(html)
  if (!data) return []
  const found = []
  const seen = new Set()
  ;(function walk(node) {
    if (!node || typeof node !== 'object' || found.length >= MAX_PARSED) return
    if (Array.isArray(node)) {
      for (const child of node) walk(child)
      return
    }
    for (const key of Object.keys(node)) {
      if (SKIPPED.has(key)) continue
      const read = READERS[key]
      if (!read) {
        walk(node[key])
        continue
      }
      const video = read(node[key])
      if (video && !seen.has(video.videoId) && found.length < MAX_PARSED) {
        seen.add(video.videoId)
        found.push(video)
      }
    }
  })(data)
  return rankYouTubeResults(found, query).slice(0, 10)
}

// EU visitors without a consent cookie get consent.youtube.com instead of results.
export function isYouTubeConsentPage(html) {
  const page = String(html || '')
  if (/ytInitialData/.test(page)) return false
  return /<form[^>]*\baction=["']?https:\/\/consent\.(?:youtube|google)\.[a-z.]+/i.test(page) ||
    /\bhttps:\/\/consent\.(?:youtube|google)\.[a-z.]+\/(?:save|m|ml|d)\b/i.test(page)
}

// ── Search ───────────────────────────────────────────────────────────────────────────────────
export class YouTubeSearchError extends Error {
  constructor(kind, message) {
    super(message)
    this.name = 'YouTubeSearchError'
    this.kind = kind // 'offline' | 'rate-limited' | 'consent' | 'unavailable'
  }
}

export const SEARCH_MESSAGES = {
  offline: 'Could not reach YouTube search. Check your internet connection.',
  'rate-limited': 'YouTube is limiting searches from this device for now. Wait a few minutes, or paste a video link.',
  consent: 'YouTube asked for cookie consent instead of showing results, so search can’t run here. Paste a video link instead.',
  unavailable: 'YouTube search isn’t answering right now. Try again in a moment.',
}

const searchCache = new Map()
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Searches through the app's /api/youtube-search proxy (Electron, Android or the Vite server),
// which passes YouTube's status through and names the answering host in X-YouTube-Final-Host. The
// apps answer only with this launch's token, which apiFetch adds (src/practice/net.js).
// An empty page is retried once: YouTube varies its results layout between requests.
export async function searchYouTubeVideos(query, options = {}) {
  const clean = String(query || '').trim()
  if (!clean) return []
  const directId = extractYouTubeId(clean)
  if (directId) {
    return [{ videoId: directId, title: `YouTube video (${directId})`, channel: 'Direct link', duration: '', direct: true }]
  }
  if (searchCache.has(clean)) return searchCache.get(clean)
  const fetchPage = options.fetch || ((...args) => apiFetch(...args))
  const url = new URL('api/youtube-search', options.baseURI || document.baseURI)
  url.searchParams.set('q', clean)
  for (let attempt = 1; ; attempt++) {
    let res
    try {
      res = await fetchPage(url, { cache: 'no-store' })
    } catch {
      throw new YouTubeSearchError('offline', SEARCH_MESSAGES.offline)
    }
    const host = String(res.headers?.get?.('x-youtube-final-host') || '').toLowerCase()
    // Redirected to consent.youtube.com or consent.google.*: the consent page replaced the results.
    const consentHost = /^consent\./.test(host)
    // A rate limit is a 429, often after a redirect to Google's "unusual traffic" page.
    if (res.status === 429 || (/(^|\.)google\.[a-z.]+$/.test(host) && !consentHost)) {
      throw new YouTubeSearchError('rate-limited', SEARCH_MESSAGES['rate-limited'])
    }
    if (consentHost) throw new YouTubeSearchError('consent', SEARCH_MESSAGES.consent)
    if (!res.ok) {
      // Without the header the proxy never got an answer from YouTube.
      throw host
        ? new YouTubeSearchError('unavailable', `${SEARCH_MESSAGES.unavailable} (HTTP ${res.status})`)
        : new YouTubeSearchError('offline', SEARCH_MESSAGES.offline)
    }
    const html = await res.text()
    if (isYouTubeConsentPage(html)) throw new YouTubeSearchError('consent', SEARCH_MESSAGES.consent)
    const items = parseYouTubeSearchHtml(html, clean)
    if (items.length) {
      searchCache.set(clean, items)
      return items
    }
    if (attempt >= 2) return []
    await wait(options.retryDelayMs ?? 400)
  }
}

// ── Per-score choice ─────────────────────────────────────────────────────────────────────────
// Only an explicit choice is stored, as JSON; older versions stored a bare video ID for every
// automatic match too, so a bare ID is only trusted while it is still among the search results.
export function serializeYouTubePick({ videoId, title, channel, duration }) {
  return JSON.stringify({ videoId, title: title || '', channel: channel || '', duration: duration || '', manual: true })
}

export function parseSavedYouTubePick(raw) {
  const text = String(raw ?? '').trim()
  if (!text) return null
  if (text.startsWith('{')) {
    try {
      const v = JSON.parse(text)
      if (!v || v.manual !== true || !VIDEO_ID.test(String(v.videoId || ''))) return null
      return {
        videoId: v.videoId,
        title: String(v.title || '') || `YouTube video (${v.videoId})`,
        channel: String(v.channel || ''),
        duration: String(v.duration || ''),
        manual: true,
      }
    } catch {
      return null
    }
  }
  return VIDEO_ID.test(text) ? { videoId: text, legacy: true } : null
}

// The candidate list for a score and the recording to load: a saved choice always comes first,
// whether or not today's search still lists it.
export function orderYouTubeCandidates(saved, results = []) {
  const list = [...results]
  if (saved?.manual) {
    const listed = list.find((v) => v.videoId === saved.videoId)
    const pick = { ...saved, ...(listed || {}), manual: true }
    return { chosen: pick, list: [pick, ...list.filter((v) => v.videoId !== saved.videoId)] }
  }
  const legacy = saved?.legacy && list.find((v) => v.videoId === saved.videoId)
  if (legacy) return { chosen: legacy, list: [legacy, ...list.filter((v) => v !== legacy)] }
  return { chosen: list[0] || null, list }
}

// ── Player errors ────────────────────────────────────────────────────────────────────────────
// 101/150: the uploader blocks embedding; 100: removed or private. Both concern one video, so the
// next candidate is tried. 2, 5 and 153 (and unknown codes) are player or configuration errors
// that every video would hit, so there is no fallback loop.
export function youTubeErrorKind(code) {
  if (code === 101 || code === 150) return 'blocked'
  if (code === 100) return 'unavailable'
  return 'config'
}

export function youTubeErrorMessage(code) {
  const kind = youTubeErrorKind(code)
  if (kind === 'blocked') return 'This video can’t be played outside YouTube.'
  if (kind === 'unavailable') return 'Video unavailable (removed or private).'
  if (code === 153) return 'YouTube refused to play videos inside OpenStand (player error 153). Use Open on YouTube to watch it there.'
  return `The YouTube player stopped with error ${code}. Press Play to start the recording again, or use Open on YouTube.`
}

// The short form for the dock's one-line status (the notice gives youTubeErrorMessage in full).
export function youTubeErrorLabel(code) {
  const kind = youTubeErrorKind(code)
  if (kind === 'blocked') return 'Can’t be embedded'
  if (kind === 'unavailable') return 'Video unavailable'
  return `Player error ${code}`
}

// Whether Play should load the recording again after this player error. 153 means YouTube refuses
// every embed in this app, so only Open on YouTube helps. Other player errors can pass: YouTube
// reports error 5 when it stalls on a far-off position it was asked to start from or jump to.
export function youTubeErrorRetryable(code) {
  return youTubeErrorKind(code) === 'config' && code !== 153
}

// ── Playback speed ───────────────────────────────────────────────────────────────────────────
// The embedded player accepts any speed from 0.25 to 2 in 0.05 steps (it lists only the eight
// menu presets in getAvailablePlaybackRates). In-between values are rounded down by YouTube, so
// round to the nearest step here.
export function youTubeRateFor(rate) {
  const clamped = Math.max(0.25, Math.min(2, Number(rate) || 1))
  return Math.round(clamped * 20) / 20
}

// ── Player ───────────────────────────────────────────────────────────────────────────────────
let ytApiPromise = null
function loadYouTubeIframeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  if (ytApiPromise) return ytApiPromise
  ytApiPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-yt-api]')
    const timer = setTimeout(() => {
      ytApiPromise = null
      reject(new Error('YouTube player timed out while loading. Check your internet connection.'))
    }, 12000)
    const prev = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timer)
      prev?.()
      resolve(window.YT)
    }
    if (!existing) {
      const script = document.createElement('script')
      script.src = 'https://www.youtube.com/iframe_api'
      script.async = true
      script.dataset.ytApi = '1'
      script.onerror = () => {
        clearTimeout(timer)
        ytApiPromise = null
        script.remove()
        reject(new Error('Could not load the YouTube player. Verify that you are online.'))
      }
      document.head.append(script)
    }
  })
  return ytApiPromise
}

const STATE = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 }

// Events sent to onState: tick {currentTime, duration, playing}, state {playing, state},
// rate {rate, override}, loaded {videoId, title, channel}, fallback {video, code, kind, failedId,
// autoPlay} and error {code, kind, failedId}.
export class YouTubeAudioController {
  constructor(mountId, onState) {
    this.mountId = mountId
    this.onState = onState
    this.player = null
    this.playerReady = null // resolves once the iframe player can take commands
    this.ready = false
    this.playing = false
    this.state = STATE.UNSTARTED
    this.videoId = ''
    this.videos = []
    this.rate = 1 // the app's tempo ratio
    this.requestedRate = 1 // what was asked of YouTube (0.05 steps)
    this.reportedRate = 0 // what YouTube reports it plays at (0 = not known yet)
    this.rateOverride = false // speed picked in YouTube's own player menu
    this.rateRequests = []
    this.rateRequestedAt = 0
    this.rateTimer = 0
    this.volume = 75
    this.pollTimer = 0
    this.blockedIds = new Set() // videos that failed here (blocked from embedding or unavailable)
    this.failures = new Map() // videoId -> error code
    this.loading = false // a cue/load is in flight; YouTube resets the speed to 1 meanwhile
    this.settledAt = 0
    this.rateRetries = 0
    this.wantsPlay = false
    this.pendingStart = null
    this.announced = ''
    // Called with the player's <iframe> once it can take commands, and with null when the player goes;
    // src/youtube-pitch.js sends the video's key to that frame.
    this.onFrame = null
  }

  async createPlayer(videoId) {
    const YT = await loadYouTubeIframeApi()
    await new Promise((resolve, reject) => {
      const mount = document.getElementById(this.mountId)
      mount.replaceChildren()
      const inner = document.createElement('div')
      inner.id = this.mountId + '-frame'
      mount.append(inner)
      const timer = setTimeout(() => reject(new Error('The YouTube player did not start. Check your internet connection.')), 20000)
      this.loading = true
      this.state = STATE.UNSTARTED
      this.player = new YT.Player(inner.id, {
        width: '100%',
        height: '100%',
        videoId,
        host: 'https://www.youtube-nocookie.com',
        playerVars: {
          playsinline: 1,
          rel: 0,
          modestbranding: 1,
          iv_load_policy: 3,
        },
        events: {
          onReady: () => {
            clearTimeout(timer)
            this.ready = true
            this.reportedRate = Number(this.player.getPlaybackRate?.()) || 1
            this.setVolume(this.volume)
            this.applyRate()
            // The video given to the constructor can be cued already, without a state event.
            if (Number(this.player.getPlayerState?.()) === STATE.CUED && this.state !== STATE.CUED) {
              this.handleState(STATE.CUED)
            }
            if (this.wantsPlay && this.videoId) this.startPlayback()
            resolve()
            this.onFrame?.(this.player.getIframe?.() ?? null)
          },
          onStateChange: (ev) => this.handleState(ev.data),
          onPlaybackRateChange: (ev) => this.handleRate(ev.data),
          onError: (ev) => this.handleError(ev.data),
        },
      })
    })
  }

  discardPlayer() {
    try {
      this.player?.destroy?.()
    } catch {}
    this.player = null
    this.playerReady = null
    this.ready = false
    this.playing = false
    this.stopPolling()
    this.onFrame?.(null)
  }

  // A new player in place of this one, at the same recording and position, playing if it was. The old
  // player's document goes, and with it anything that was put into it: src/youtube-pitch.js asks for this
  // when key change is switched off or on. A player still loading is waited for, since it may have started
  // the old way; with no player there is nothing to do. Rejects like loadVideo when the new player does
  // not start.
  async reloadPlayer() {
    if (this.playerReady && !this.ready) await this.playerReady.catch(() => {})
    if (!this.ready) return
    const { videoId, wantsPlay } = this
    const start = this.currentTime()
    this.discardPlayer()
    if (!videoId) return
    const loading = this.loadVideo(videoId, wantsPlay)
    this.pendingStart = start // a new player starts from the beginning; startPlayback seeks here
    await loading
  }

  // Shows a recording: loads and plays it when autoPlay is set, otherwise cues it. Asking for the
  // recording that is already loaded keeps its position (and only starts it when autoPlay is set).
  // start: a position in seconds to begin at (a link's ?t=), handed to YouTube with the video, since
  // a seek right after loading it can be lost; 0 keeps the usual beginning or position.
  async loadVideo(videoId, autoPlay = false, start = 0) {
    if (!VIDEO_ID.test(videoId || '')) throw new Error('That isn’t a YouTube video link.')
    const startSeconds = Math.max(0, Number(start) || 0)
    if (!this.playerReady) {
      this.videoId = videoId
      this.wantsPlay = autoPlay
      this.pendingStart = startSeconds || null // the new player cues the video; Play seeks here
      this.announced = ''
      this.rateOverride = false
      this.playerReady = this.createPlayer(videoId).catch((err) => {
        this.discardPlayer()
        throw err
      })
      await this.playerReady
      return
    }
    await this.playerReady
    if (videoId === this.videoId) {
      if (startSeconds) this.seekTo(startSeconds)
      if (autoPlay) this.startPlayback()
      return
    }
    this.videoId = videoId
    this.wantsPlay = autoPlay
    this.pendingStart = null
    this.announced = ''
    this.rateOverride = false
    this.rateRetries = 0
    this.loading = true
    this.state = STATE.UNSTARTED
    const video = startSeconds ? { videoId, startSeconds } : videoId
    if (autoPlay) this.player.loadVideoById(video)
    else this.player.cueVideoById(video)
    this.applyRate()
  }

  startPlayback() {
    if (!this.ready || !this.videoId) return
    this.wantsPlay = true
    if (!this.rateOverride) this.applyRate()
    const start = this.pendingStart
    this.pendingStart = null
    if (start != null) this.player.seekTo(start, true)
    this.player.playVideo()
  }

  async play() {
    if (!this.videoId) throw new Error('Choose a YouTube recording first.')
    if (!this.playerReady) return this.loadVideo(this.videoId, true)
    this.wantsPlay = true
    await this.playerReady
    this.startPlayback()
  }

  pause() {
    this.wantsPlay = false
    this.playing = false
    this.stopPolling()
    // A cued video isn't playing. Pausing it anyway (every source switch did) makes YouTube's player
    // stall when it is later started with a seek: it stays UNSTARTED, then reports error 5.
    if (this.ready && this.liveState() !== STATE.CUED) this.player?.pauseVideo?.()
  }

  // The player's own state; this.state follows YouTube's events, a moment behind.
  liveState() {
    try {
      const state = Number(this.player?.getPlayerState?.())
      return Number.isFinite(state) ? state : this.state
    } catch {
      return this.state
    }
  }

  // Forgets the recording (a new score is being matched), so Play cannot resume the old one.
  clear() {
    this.pause()
    if (this.ready) {
      try {
        this.player.stopVideo()
      } catch {}
    }
    this.videoId = ''
    this.videos = []
    this.blockedIds.clear()
    this.failures.clear()
    this.pendingStart = null
    this.loading = false
    this.announced = ''
    this.state = STATE.UNSTARTED
  }

  handleState(state) {
    this.state = state
    const playing = state === STATE.PLAYING || state === STATE.BUFFERING
    this.playing = playing
    if (playing) this.wantsPlay = true
    else if (state === STATE.PAUSED || state === STATE.ENDED) this.wantsPlay = false
    // A position chosen while the video was cued applies however it starts (YouTube's own play
    // button or an autoplaying load included), and only once.
    if (playing && this.pendingStart != null) {
      const start = this.pendingStart
      this.pendingStart = null
      try {
        this.player?.seekTo?.(start, true)
      } catch {}
    }
    if (playing) this.startPolling()
    else this.stopPolling()
    if (playing || state === STATE.CUED) {
      if (state !== STATE.BUFFERING && this.loading) {
        this.loading = false
        this.settledAt = Date.now()
      }
      // Cueing or loading a video resets YouTube's speed to 1; a speed picked in YouTube's own
      // menu is left alone until the tempo is changed in the app.
      if (!this.rateOverride) this.applyRate()
    }
    if (state === STATE.PLAYING || state === STATE.CUED) this.announceVideo()
    this.onState?.({ type: 'state', playing, state })
  }

  // Reports the loaded video's own title and channel once it is cued or playing.
  announceVideo() {
    const data = this.player?.getVideoData?.() || {}
    if (!this.videoId || (data.video_id && data.video_id !== this.videoId)) return
    const mark = this.videoId + (data.title ? '#titled' : '')
    if (this.announced === mark) return
    this.announced = mark
    this.onState?.({ type: 'loaded', videoId: this.videoId, title: data.title || '', channel: data.author || '' })
  }

  isLoaded(videoId) {
    return Boolean(videoId) && this.announced.split('#')[0] === videoId
  }

  handleRate(rate) {
    const r = Number(rate)
    if (!(r > 0)) return
    this.reportedRate = r
    const now = Date.now()
    const requested = this.rateRequests.some(([x, t]) => Math.abs(x - r) < 0.001 && now - t < 4000)
    if (!requested && (this.loading || now - this.settledAt < 2000) && this.rateRetries < 3) {
      // YouTube's own reset to 1 around a cue/load: ask for the app's speed again.
      this.rateRetries++
      this.applyRate()
      return
    }
    if (!requested) this.rateOverride = true // a speed picked in YouTube's own player menu
    else if (Math.abs(r - this.requestedRate) < 0.001) this.rateOverride = false
    this.onState?.({ type: 'rate', rate: r, override: this.rateOverride })
  }

  handleError(code) {
    const failedId = this.videoId
    const kind = youTubeErrorKind(code)
    this.loading = false
    if (kind !== 'config' && failedId) {
      this.failures.set(failedId, code)
      this.blockedIds.add(failedId)
      const fallback = this.videos.find((v) => !this.blockedIds.has(v.videoId))
      if (fallback) {
        this.onState?.({ type: 'fallback', video: fallback, code, kind, failedId, autoPlay: this.wantsPlay })
        return
      }
    }
    this.playing = false
    this.wantsPlay = false
    // YouTube shows its error screen: the position it failed at is dropped, and a seek made from
    // now on is kept for restart() instead of being sent to the stopped player.
    this.pendingStart = null
    this.state = STATE.UNSTARTED
    this.stopPolling()
    this.onState?.({ type: 'error', code, kind, failedId })
  }

  // Loads the recording again, playing, after a player error: from a position chosen since the
  // error, otherwise from the beginning (YouTube tends to refuse the position it stalled at).
  restart() {
    if (!this.ready || !this.player || !this.videoId) return
    const start = this.pendingStart ?? 0
    this.pendingStart = null
    this.wantsPlay = true
    this.loading = true
    this.rateOverride = false // a load resets YouTube's speed: the tempo control's applies again
    this.rateRetries = 0
    this.state = STATE.UNSTARTED
    this.player.loadVideoById({ videoId: this.videoId, startSeconds: start })
    this.applyRate()
    this.onState?.({ type: 'tick', currentTime: start, duration: this.duration(), playing: false })
  }

  startPolling() {
    clearInterval(this.pollTimer)
    this.pollTimer = setInterval(() => {
      if (!this.ready || !this.player) return
      this.onState?.({
        type: 'tick',
        currentTime: this.player.getCurrentTime?.() || 0,
        duration: this.player.getDuration?.() || 0,
        playing: this.playing,
      })
    }, 120)
  }

  stopPolling() {
    clearInterval(this.pollTimer)
  }

  // Seeking a cued, unstarted or finished video makes YouTube start it, so before the first play
  // the position is kept and applied when Play is pressed.
  seekTo(seconds) {
    if (!this.ready || !this.player || !this.videoId) return
    const t = Math.max(0, Number(seconds) || 0)
    if (this.state === STATE.UNSTARTED || this.state === STATE.CUED || this.state === STATE.ENDED) this.pendingStart = t
    else this.player.seekTo?.(t, true)
    this.onState?.({ type: 'tick', currentTime: t, duration: this.duration(), playing: this.playing })
  }

  setRate(rate) {
    this.rate = Math.max(0.25, Math.min(2, Number(rate) || 1))
    this.requestedRate = youTubeRateFor(this.rate)
    this.rateOverride = false
    this.applyRate()
  }

  applyRate() {
    if (!this.ready || !this.player?.setPlaybackRate) return
    try {
      this.player.setPlaybackRate(this.requestedRate)
    } catch {
      return
    }
    const now = Date.now()
    this.rateRequests = this.rateRequests.filter(([, t]) => now - t < 4000).concat([[this.requestedRate, now]])
    this.rateRequestedAt = now
    // The rate event reports the result; when the speed did not change there is none, so read it.
    clearTimeout(this.rateTimer)
    this.rateTimer = setTimeout(() => this.syncReportedRate(), 1500)
  }

  syncReportedRate() {
    if (!this.ready) return
    const r = Number(this.player?.getPlaybackRate?.())
    if (r > 0 && Math.abs(r - this.reportedRate) > 0.001) this.handleRate(r)
  }

  // True right after a speed request, until YouTube reports the speed it applied.
  ratePending() {
    return this.ready && Math.abs(this.reportedRate - this.requestedRate) > 0.001 && Date.now() - this.rateRequestedAt < 1500
  }

  setVolume(vol0to100) {
    this.volume = Math.max(0, Math.min(100, Math.round(vol0to100)))
    if (this.ready && this.player?.setVolume) {
      this.player.setVolume(this.volume)
      if (this.volume === 0) this.player.mute?.()
      else this.player.unMute?.()
    }
  }

  // The speed YouTube reports it is playing at (from its rate event), or 0 while unknown.
  actualRate() {
    return this.ready && this.videoId && this.reportedRate > 0 ? this.reportedRate : 0
  }

  currentTime() {
    if (this.pendingStart != null) return this.pendingStart
    return this.ready && this.videoId ? this.player?.getCurrentTime?.() || 0 : 0
  }

  duration() {
    return this.ready && this.videoId && !this.loading ? this.player?.getDuration?.() || 0 : 0
  }
}
