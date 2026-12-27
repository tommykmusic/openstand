// Pure helpers for the printed score: page geometry and staff size (ScoreView.preparePrint), folios,
// the transposition note, the default paper size (main.js and the desktop app) and the end of a print
// job (main.js).

// One printed page. A 186 x 255 mm box fits inside 10 mm margins on both A4 (190 x 277 mm) and
// US Letter (195.9 x 259.4 mm), so the paper can change in any print dialog without clipping a page.
export const PRINT_PAGE_MM = { w: 186, h: 255 }
export const PAGE_ASPECT = PRINT_PAGE_MM.h / PRINT_PAGE_MM.w
// Width of the off-screen print engraving in CSS pixels, the same on phones and desktops.
export const PRINT_HOST_PX = 1120
// Staff spaces (OSMD units) across one page. 108 gives a 6.9 mm staff; the larger steps are only for
// music that does not fit a page at that size (many parts, or a very crowded measure).
export const UNITS_STEPS = [108, 150, 210, 300]
// OSMD page margins of the print copy, in units (EngravingRules.Page*Margin in ScoreView.preparePrint).
export const PRINT_MARGINS = { side: 3, top: 4, bottom: 4 }

// The first step whose page can hold one system of `staves` staves (4 units each, at least 6 apart).
// A system taller than the page overflows at every smaller step, so those are not worth drawing.
export function firstUnitsStep(staves = 0) {
  const system = 10 * Math.max(0, staves) - 6
  const room = (units) => units * PAGE_ASPECT - PRINT_MARGINS.top - PRINT_MARGINS.bottom
  return UNITS_STEPS.find((units) => room(units) >= system) ?? UNITS_STEPS.at(-1)
}

// Page width (units) that keeps ink reaching `right` and `bottom` (units) inside the page margins.
export function unitsNeeded(right, bottom) {
  return Math.max(right + PRINT_MARGINS.side, (bottom + PRINT_MARGINS.bottom) / PAGE_ASPECT)
}

// After an overflow at `units`: the first larger step that covers `need` (the largest at most).
export function nextUnitsStep(units, need = 0) {
  return UNITS_STEPS.find((step) => step > units && step >= need) ?? UNITS_STEPS.at(-1)
}

// The foot of each page of a multi-page score: "Title — 2 / 5".
export function folioText(title, index, count) {
  return (title ? title + ' — ' : '') + (index + 1) + ' / ' + count
}

// "Transposed +2 semitones (A minor → B minor)"; the keys are left out when either is unknown.
export function transpositionNote(shift, fromKey = '', toKey = '') {
  const size = Math.abs(Math.trunc(Number(shift) || 0))
  if (!size) return ''
  const steps = (shift > 0 ? '+' : '−') + size + ' semitone' + (size === 1 ? '' : 's')
  return fromKey && toKey ? `Transposed ${steps} (${fromKey} → ${toKey})` : `Transposed ${steps}`
}

// Regions that print on US Letter; everywhere else uses A4.
export const LETTER_REGIONS = ['US', 'CA', 'MX', 'PH', 'CL', 'CO', 'VE', 'PR']

// The region of a bare region code ('US', as Electron's app.getLocaleCountryCode() gives it) or of a
// language tag ('en-US', 'zh-Hant-TW'); '' when there is none ('el', 'es-419', 'de-u-ca-buddhist').
export function regionOf(locale = '') {
  const text = String(locale || '').trim()
  if (/^[A-Z]{2}$/.test(text)) return text
  const tags = text.split(/[-_]/)
  for (const tag of tags.slice(1)) {
    if (tag.length === 1) break // an extension (-u-, -x-): no region after it
    if (/^[A-Za-z]{2}$/.test(tag)) return tag.toUpperCase()
    if (/^\d{3}$/.test(tag)) return '' // a UN M.49 area such as 419 (Latin America)
  }
  return ''
}

// 'Letter' or 'A4': the paper usual where `locale` (a region code or a language tag) points.
export function paperForLocale(locale = '') {
  return LETTER_REGIONS.includes(regionOf(locale)) ? 'Letter' : 'A4'
}

// Events that tell the page a print job is over: afterprint, and the Android app's own signal, sent
// when its print adapter finishes (the WebView lays the job out after the bridge call returns).
export const PRINT_DONE_EVENTS = ['afterprint', 'openstand-print-finished']

// Starts a print job with start() and resolves once it is over: on the first PRINT_DONE_EVENTS event
// on `target` (also one fired while start() runs, as a blocking window.print() does), or after
// `timeout` ms when none comes. Rejects, and stops listening, when start() throws.
export function untilPrintDone(target, start, timeout = 60000) {
  return new Promise((resolve, reject) => {
    let timer
    const stop = () => {
      clearTimeout(timer)
      for (const name of PRINT_DONE_EVENTS) target.removeEventListener(name, done)
    }
    function done() {
      stop()
      resolve()
    }
    for (const name of PRINT_DONE_EVENTS) target.addEventListener(name, done)
    timer = setTimeout(done, timeout)
    try {
      start()
    } catch (error) {
      stop()
      reject(error)
    }
  })
}
