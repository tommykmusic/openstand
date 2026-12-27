// The demo songs that come with OpenStand: one MusicXML file each in public/songs/, listed in
// public/songs/songs.json with what the library shows about them. CONTRIBUTING.md says how to add one;
// tests/demo-songs.test.mjs checks the list against the files. (Aegean Morning, the score the app
// starts with, is not in the list: it is built into the page, src/score/aegean-morning.musicxml.)

export function normalizeSearchText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/ς/g, 'σ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

export function matchesSearch(searchField, queryTokens) {
  if (!queryTokens.length) return true
  for (let i = 0; i < queryTokens.length; i++) {
    if (!searchField.includes(queryTokens[i])) return false
  }
  return true
}

// The library's rows for the songs in songs.json. A song's key is "song:<id>": what the app keeps for a
// score (its loops, syncs, tone and YouTube pick) is kept under it, so an id must not change.
export function catalogItems(songs) {
  return songs.map((song) => ({
    key: 'song:' + song.id,
    bundled: true,
    id: song.id,
    title: song.title,
    composer: song.composer || '',
    scoreKey: song.key || '',
    meter: song.meter || '',
    style: song.style || '',
    measures: song.measures,
    subtitle: ['Demo song', song.style, song.key, song.meter].filter(Boolean).join(' · '),
    filename: song.id + '.musicxml',
    search: normalizeSearchText([song.title, song.composer, song.style, song.key, 'demo song'].join(' ')),
  }))
}

// A score that comes with OpenStand: Aegean Morning ("demo") or a song in the list ("song:<id>"). Nobody has
// published a recording of one, so the app does not look for one on YouTube by itself.
export const isDemoKey = (key) => key === 'demo' || (typeof key === 'string' && key.startsWith('song:'))

let catalogPromise = null

export function loadBundledCatalog() {
  if (!catalogPromise) {
    catalogPromise = (async () => {
      const res = await fetch(new URL('songs/songs.json', document.baseURI))
      if (!res.ok) return { items: [] }
      return { items: catalogItems((await res.json()).songs) }
    })().catch(() => ({ items: [] }))
  }
  return catalogPromise
}

export async function loadBundledScoreXml(item) {
  const res = await fetch(new URL('songs/' + item.filename, document.baseURI))
  if (!res.ok) throw new Error('This demo song could not be loaded.')
  return res.text()
}
