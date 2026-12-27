const NOTE_LABELS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']
const BLACK_PCS = new Set([1, 3, 6, 8, 10])
const INLAY_FRETS = new Set([3, 5, 7, 9, 12, 15, 17, 19, 21, 24])
const ROLE_RANK = { 'role-lead': 0, 'role-vocal': 1, 'role-accomp': 2 }
// After the player swipes or scrolls the board, stop following the music for this long.
export const FOLLOW_HOLD_MS = 2500

export const INSTRUMENT_VIEWS = {
  off: { label: 'Hidden', kind: 'off' },
  tetrachordo: {
    label: 'Bouzouki · 4-course (C–F–A–D)',
    shortLabel: '4-ch Bouzouki',
    kind: 'fretboard',
    sound: 'bouzouki',
    frets: 24,
    courses: true,
    // Ordered top-to-bottom on neck (high string to low string, matching TAB & Guitar Pro)
    strings: [
      { name: 'D4', greek: 'Ρε', midi: 62 },
      { name: 'A3', greek: 'Λα', midi: 57 },
      { name: 'F3', greek: 'Φα', midi: 53, octavePair: true },
      { name: 'C3', greek: 'Ντο', midi: 48, octavePair: true },
    ],
  },
  trichordo: {
    label: 'Bouzouki · 3-course (D–A–D)',
    shortLabel: '3-ch Bouzouki',
    kind: 'fretboard',
    sound: 'bouzouki',
    frets: 24,
    courses: true,
    strings: [
      { name: 'D4', greek: 'Ρε', midi: 62 },
      { name: 'A3', greek: 'Λα', midi: 57 },
      { name: 'D3', greek: 'Ρε', midi: 50, octavePair: true },
    ],
  },
  guitar: {
    label: 'Guitar (E–A–D–G–B–E)',
    shortLabel: 'Guitar',
    kind: 'fretboard',
    sound: 'guitar',
    frets: 22,
    courses: false,
    strings: [
      { name: 'E4', midi: 64 },
      { name: 'B3', midi: 59 },
      { name: 'G3', midi: 55 },
      { name: 'D3', midi: 50 },
      { name: 'A2', midi: 45 },
      { name: 'E2', midi: 40 },
    ],
  },
  piano: {
    label: 'Piano keyboard',
    shortLabel: 'Piano',
    kind: 'piano',
    sound: 'piano',
    minMidi: 36, // C2
    maxMidi: 96, // C7
  },
}

// A stored view name from an older or newer build may not exist here: fall back to the default.
export function knownViewMode(value) {
  return typeof value === 'string' && Object.hasOwn(INSTRUMENT_VIEWS, value) ? value : 'off'
}

export function pitchName(midi) {
  return NOTE_LABELS[((Math.round(midi) % 12) + 12) % 12]
}

function octaveName(midi) {
  return pitchName(midi) + (Math.floor(Math.round(midi) / 12) - 1)
}

// Assign simultaneous notes to playable (stringIndex, fret) positions like Guitar Pro,
// avoiding lighting up duplicate positions across all strings at once.
// placed: positions already settled (the TAB's), kept as they are; the other notes go beside them.
export function assignFretPositions(midiNotes, strings, maxFret = 24, anchorFret = 3, placed = []) {
  if (!strings?.length || (!midiNotes?.length && !placed.length)) return { positions: [], nextAnchor: anchorFret }
  const handOf = (positions) => {
    const fretted = positions.filter((p) => p.fret > 0)
    return fretted.length ? fretted.reduce((sum, p) => sum + p.fret, 0) / fretted.length : anchorFret
  }
  const hand = handOf(placed)
  const minMidi = Math.min(...strings.map((s) => s.midi))
  const maxMidi = Math.max(...strings.map((s) => s.midi)) + maxFret

  // Deduplicate simultaneous pitches and fold into physical neck range only if out of bounds
  const normalized = [
    ...new Set(
      midiNotes.map((raw) => {
        let m = Math.round(raw)
        while (m < minMidi) m += 12
        while (m > maxMidi) m -= 12
        return m
      }),
    ),
  ].sort((a, b) => b - a) // Assign highest pitches first

  const usedStrings = new Set(placed.map((p) => p.stringIndex))
  const positions = [...placed]

  for (const midi of normalized) {
    if (placed.some((p) => p.midi === midi)) continue
    let best = null
    let bestCost = Infinity
    for (let sIdx = 0; sIdx < strings.length; sIdx++) {
      if (usedStrings.has(sIdx)) continue
      const fret = midi - strings[sIdx].midi
      if (fret < 0 || fret > maxFret) continue
      // Prefer open strings or frets close to the current hand anchor, and avoid needlessly high frets on lower strings
      const handDist = fret === 0 ? 1.2 : Math.abs(fret - hand)
      const highFretPenalty = fret > 12 ? (fret - 12) * 0.55 : fret * 0.08
      const cost = handDist + highFretPenalty
      if (cost < bestCost) {
        bestCost = cost
        best = { stringIndex: sIdx, fret, midi, note: pitchName(midi) }
      }
    }
    if (best) {
      usedStrings.add(best.stringIndex)
      positions.push(best)
    }
  }

  return { positions, nextAnchor: handOf(positions) }
}

// Where a sideways-scrolling board should scroll so its lit notes are on screen.
// Spans are [left, right] in scroll-content pixels; `melody` is the lead (or vocal) subset, followed
// alone when bass and melody are further apart than the screen is wide. `inset` is the width covered
// by sticky string labels. Returns the new scrollLeft, or null to stay put.
export function planFollowScroll({ all, melody = null, scrollLeft, view, scrollWidth, inset = 0, pad = 16 }) {
  const width = view - inset
  const max = scrollWidth - view
  if (!all || width <= 0 || max <= 1) return null
  let [lo, hi] = all
  if (hi - lo + 2 * pad > width && melody) [lo, hi] = melody
  if (lo - pad >= scrollLeft + inset && hi + pad <= scrollLeft + view) return null // already visible
  const left = Math.round(Math.max(0, Math.min(max, (lo + hi) / 2 - inset - width / 2)))
  return Math.abs(left - scrollLeft) < 2 ? null : left
}

export class InstrumentVisualizer {
  constructor(container, callbacks = {}) {
    this.container = container
    this.callbacks = callbacks
    this.mode = 'off'
    this.labelStyle = 'notes' // 'notes' | 'frets'
    this.bouzoukiFrets = INSTRUMENT_VIEWS.tetrachordo.frets
    this.anchorFret = 3
    this.cellMap = new Map()
    this.keyMap = new Map()
    this.activeElements = []
    this.activeRoles = new Map() // lit element -> role class
    this.signature = '' // fretboard: the notes and places behind the current highlight
    this.scroller = null
    this.firstLabel = null
    this.focusTarget = null
    this.overflowing = false
    this.userHoldUntil = 0
    this.followPending = false
    this.followTarget = -1
    this.followBusyUntil = 0
    this.resizeObserver =
      typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.measureOverflow()) : null
  }

  setMode(mode) {
    const next = knownViewMode(mode) // also refuses inherited names such as '__proto__'
    if (this.mode === next && this.container.childElementCount) return
    this.mode = next
    this.anchorFret = 3
    this.renderStructure()
  }

  // The frets of the bouzouki necks: 24, or 26 when the TAB may use them (its Frets option), so that every
  // place of a TAB the app writes is on the neck; a file's own may go higher, and the neck then places that
  // note by itself. The lit notes are gone after a change: light them again.
  setBouzoukiFrets(count) {
    const frets = count === 26 ? 26 : INSTRUMENT_VIEWS.tetrachordo.frets
    if (frets === this.bouzoukiFrets) return
    this.bouzoukiFrets = frets
    if (INSTRUMENT_VIEWS[this.mode]?.courses) this.renderStructure()
  }

  fretCount(spec) {
    return spec.courses ? this.bouzoukiFrets : spec.frets
  }

  setLabelStyle(style) {
    this.labelStyle = style === 'frets' ? 'frets' : 'notes'
    this.renderStructure()
  }

  renderStructure() {
    this.cellMap.clear()
    this.keyMap.clear()
    this.activeElements = []
    this.activeRoles = new Map()
    this.signature = ''
    this.resizeObserver?.disconnect()
    this.scroller = null
    this.firstLabel = null
    this.focusTarget = null
    this.overflowing = false
    this.followPending = false
    this.followTarget = -1
    this.container.replaceChildren()
    const spec = INSTRUMENT_VIEWS[this.mode]
    if (!spec || spec.kind === 'off') {
      this.container.hidden = true
      return
    }
    this.container.hidden = false

    const head = document.createElement('div')
    head.className = 'inst-head'
    const title = document.createElement('span')
    title.className = 'inst-title'
    title.textContent = spec.label
    const actions = document.createElement('div')
    actions.className = 'inst-actions'

    if (spec.kind === 'fretboard') {
      const toggle = document.createElement('button')
      toggle.type = 'button'
      toggle.className = 'inst-chip'
      toggle.textContent = this.labelStyle === 'frets' ? 'Showing: Frets' : 'Showing: Notes'
      toggle.onclick = () => {
        this.setLabelStyle(this.labelStyle === 'frets' ? 'notes' : 'frets')
        this.callbacks.onRefresh?.()
      }
      actions.append(toggle)
    }

    const closeBtn = document.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = 'inst-chip'
    closeBtn.textContent = 'Hide'
    closeBtn.onclick = () => this.callbacks.onClose?.()
    actions.append(closeBtn)
    head.append(title, actions)
    this.container.append(head)

    if (spec.kind === 'fretboard') this.buildFretboard(spec)
    else if (spec.kind === 'piano') this.buildPiano(spec)
  }

  // The board scrolls sideways on narrow screens: remember the scroller, pause following while the
  // player handles it (the pause counts from the end of a swipe), and re-check whether it overflows
  // whenever its size changes.
  attachScroller(scroll) {
    this.scroller = scroll
    const hold = () => this.holdFollow()
    for (const type of ['pointerdown', 'pointerup', 'wheel', 'touchstart', 'touchmove', 'touchend', 'keydown']) {
      scroll.addEventListener(type, hold, { passive: true })
    }
    this.resizeObserver?.observe(scroll)
  }

  holdFollow() {
    this.userHoldUntil = performance.now() + FOLLOW_HOLD_MS
    this.followTarget = -1
  }

  setFocusTarget(el) {
    if (!el || el === this.focusTarget) return
    if (this.focusTarget) this.focusTarget.tabIndex = -1
    el.tabIndex = 0
    this.focusTarget = el
  }

  // Arrow keys move between cells or keys, so the whole board is a single Tab stop. They stay the
  // board's at its edges too, where nothing comes next: the window-level shortcuts would step
  // through measures (← →) or change the volume (↑ ↓) while the focus stays on the board.
  moveFocus(event, next) {
    event.preventDefault()
    event.stopPropagation()
    if (!next) return
    this.holdFollow()
    this.setFocusTarget(next)
    next.focus()
  }

  buildFretboard(spec) {
    const frets = this.fretCount(spec)
    const scroll = document.createElement('div')
    scroll.className = 'fretboard-scroll'
    const board = document.createElement('div')
    board.className = 'fretboard' + (spec.courses ? ' bouzouki-board' : ' guitar-board')
    board.style.setProperty('--frets', frets)
    board.style.setProperty('--strings', spec.strings.length)

    // Fret numbers & inlay markers row
    const numRow = document.createElement('div')
    numRow.className = 'fret-numbers'
    numRow.setAttribute('aria-hidden', 'true')
    const nutSpacer = document.createElement('span')
    nutSpacer.className = 'nut-col'
    nutSpacer.textContent = 'Open'
    numRow.append(nutSpacer)
    for (let f = 1; f <= frets; f++) {
      const num = document.createElement('span')
      num.className = 'fret-num' + (INLAY_FRETS.has(f) ? ' inlay-num' : '')
      num.textContent = String(f)
      numRow.append(num)
    }
    board.append(numRow)

    const neck = document.createElement('div')
    neck.className = 'fretboard-neck'
    neck.setAttribute('role', 'group')
    neck.setAttribute('aria-label', `${spec.label} fretboard`)

    // Fret inlay dots inside neck
    for (let f = 1; f <= frets; f++) {
      if (!INLAY_FRETS.has(f)) continue
      const inlay = document.createElement('div')
      inlay.className = 'fret-inlay' + (f === 12 || f === 24 ? ' double' : '')
      inlay.style.gridColumn = String(f + 2)
      inlay.innerHTML = f === 12 || f === 24 ? '<i></i><i></i>' : '<i></i>'
      neck.append(inlay)
    }

    spec.strings.forEach((str, sIdx) => {
      const label = document.createElement('div')
      label.className = 'string-label' + (str.octavePair ? ' octave-pair' : '')
      label.style.gridRow = String(sIdx + 1)
      label.innerHTML = `<strong>${str.name}</strong>${str.greek ? `<small>${str.greek}</small>` : ''}`
      if (str.octavePair) label.title = `${str.name} course: a ${str.name} string paired with a ${octaveName(str.midi + 12)} octave string`
      neck.append(label)
      if (!this.firstLabel) this.firstLabel = label

      for (let f = 0; f <= frets; f++) {
        const midi = str.midi + f
        const cell = document.createElement('button')
        cell.type = 'button'
        cell.className = 'fret-cell' + (f === 0 ? ' open-fret' : '') + (str.octavePair ? ' octave-pair' : '')
        cell.tabIndex = -1
        cell.dataset.string = String(sIdx)
        cell.dataset.fret = String(f)
        cell.style.gridRow = String(sIdx + 1)
        cell.style.gridColumn = String(f + 2)
        const gauge = 1.2 + sIdx * 0.42
        cell.style.setProperty('--gauge', gauge + 'px')
        cell.setAttribute('aria-label', `${str.name} string, fret ${f}, ${pitchName(midi)}`)
        const marker = document.createElement('span')
        marker.className = 'fret-marker'
        marker.textContent = this.labelStyle === 'frets' ? String(f) : pitchName(midi)
        cell.append(marker)
        cell.onclick = () => this.callbacks.onAudition?.(spec.sound, midi)
        neck.append(cell)
        this.cellMap.set(`${sIdx}:${f}`, { cell, marker, midi })
      }
    })
    this.setFocusTarget(this.cellMap.get('0:0')?.cell)

    neck.addEventListener('keydown', (e) => {
      const cell = e.target.closest?.('.fret-cell')
      if (!cell) return
      let s = Number(cell.dataset.string)
      let f = Number(cell.dataset.fret)
      if (e.key === 'ArrowLeft') f--
      else if (e.key === 'ArrowRight') f++
      else if (e.key === 'ArrowUp') s--
      else if (e.key === 'ArrowDown') s++
      else if (e.key === 'Home') f = 0
      else if (e.key === 'End') f = frets
      else return
      this.moveFocus(e, this.cellMap.get(`${s}:${f}`)?.cell)
    })

    board.append(neck)
    scroll.append(board)
    this.container.append(scroll)
    this.attachScroller(scroll)
  }

  buildPiano(spec) {
    const scroll = document.createElement('div')
    scroll.className = 'piano-scroll'
    const piano = document.createElement('div')
    piano.className = 'piano-bed'
    piano.setAttribute('role', 'group')
    piano.setAttribute('aria-label', `Piano keyboard, ${octaveName(spec.minMidi)} to ${octaveName(spec.maxMidi)}`)

    let whiteIndex = 0
    const totalWhites = Array.from(
      { length: spec.maxMidi - spec.minMidi + 1 },
      (_, i) => !BLACK_PCS.has((spec.minMidi + i) % 12),
    ).filter(Boolean).length
    piano.style.setProperty('--whites', String(totalWhites))

    for (let midi = spec.minMidi; midi <= spec.maxMidi; midi++) {
      const pc = midi % 12
      const isBlack = BLACK_PCS.has(pc)
      const key = document.createElement('button')
      key.type = 'button'
      key.tabIndex = -1
      key.dataset.midi = String(midi)
      const note = pitchName(midi)
      const oct = Math.floor(midi / 12) - 1
      key.setAttribute('aria-label', `${note}${oct}`)
      if (!isBlack) {
        key.className = 'piano-key white-key'
        key.style.left = `${(whiteIndex / totalWhites) * 100}%`
        key.style.width = `${100 / totalWhites}%`
        if (pc === 0) {
          const cap = document.createElement('span')
          cap.className = 'key-c-label'
          cap.textContent = `C${oct}`
          key.append(cap)
        }
        const badge = document.createElement('i')
        badge.className = 'key-dot'
        badge.textContent = note
        key.append(badge)
        whiteIndex++
      } else {
        key.className = 'piano-key black-key'
        key.style.left = `${((whiteIndex - 0.34) / totalWhites) * 100}%`
        key.style.width = `${0.68 * (100 / totalWhites)}%`
        const badge = document.createElement('i')
        badge.className = 'key-dot'
        badge.textContent = note
        key.append(badge)
      }
      key.onclick = () => this.callbacks.onAudition?.('piano', midi)
      piano.append(key)
      this.keyMap.set(midi, key)
    }
    this.setFocusTarget(this.keyMap.get(60) || this.keyMap.get(spec.minMidi))

    piano.addEventListener('keydown', (e) => {
      const key = e.target.closest?.('.piano-key')
      if (!key) return
      const midi = Number(key.dataset.midi)
      const next =
        e.key === 'ArrowLeft' || e.key === 'ArrowDown'
          ? midi - 1
          : e.key === 'ArrowRight' || e.key === 'ArrowUp'
            ? midi + 1
            : e.key === 'Home'
              ? spec.minMidi
              : e.key === 'End'
                ? spec.maxMidi
                : null
      if (next !== null) this.moveFocus(e, this.keyMap.get(next))
    })

    scroll.append(piano)
    this.container.append(scroll)
    this.attachScroller(scroll)
  }

  // events: the notes that sound. places: where the TAB of the bouzouki on show has them (neckPlaces in
  // src/score/fret-places.js: of gives a note's places, none, or null for a note that is not to be lit), or null.
  updateActiveNotes(events, leadPartId, vocalPartIds = [], places = null) {
    const spec = INSTRUMENT_VIEWS[this.mode]
    // A note the TAB on screen leaves out (null) is not lit.
    const pitched =
      spec && spec.kind !== 'off' && events?.length
        ? events.filter((e) => e.instrument !== 'drums' && Number.isFinite(e.midi) && places?.of(e) !== null)
        : []
    const next = new Map()

    if (!pitched.length) {
      this.signature = ''
    } else if (spec.kind === 'fretboard') {
      // The lead's notes; while it rests the vocal parts', and with none of those every other part's
      const leadNotes = pitched.filter((e) => e.partId === leadPartId)
      const targetNotes = leadNotes.length
        ? leadNotes
        : pitched.filter((e) => vocalPartIds.includes(e.partId))
      const source = targetNotes.length ? targetNotes : pitched
      const roleClass = leadNotes.length ? 'role-lead' : targetNotes.length ? 'role-vocal' : 'role-accomp'

      // A note goes where the TAB has it; one without a place there (out of range, or another part's)
      // where it fits beside those. A string sounds one note, the last one played on it.
      const placed = []
      const free = []
      for (const event of [...source].sort((a, b) => (b.beat || 0) - (a.beat || 0))) {
        const cells = (places?.of(event) || []).filter(({ string, fret }) => this.cellMap.has(`${string - 1}:${fret}`))
        if (!cells.length) free.push(places ? places.pitch(event) : event.midi)
        for (const { string, fret } of cells) {
          if (placed.some((p) => p.stringIndex === string - 1)) continue
          const { midi } = this.cellMap.get(`${string - 1}:${fret}`)
          placed.push({ stringIndex: string - 1, fret, midi, note: pitchName(midi) })
        }
      }

      // The transport calls this every tick; while the same notes sound, keep the current fingering.
      const signature = [
        roleClass,
        placed.map((p) => `${p.stringIndex}:${p.fret}`).sort().join(','),
        free.map((midi) => Math.round(midi)).sort((a, b) => a - b).join(','),
      ].join('|')
      if (signature === this.signature) {
        if (this.followPending) this.followActive()
        return
      }
      this.signature = signature
      const { positions, nextAnchor } = assignFretPositions(free, spec.strings, this.fretCount(spec), this.anchorFret, placed)
      this.anchorFret = nextAnchor
      for (const pos of positions) {
        const entry = this.cellMap.get(`${pos.stringIndex}:${pos.fret}`)
        if (entry) next.set(entry.cell, roleClass)
      }
    } else if (spec.kind === 'piano') {
      const vocalSet = new Set(vocalPartIds)
      for (const ev of pitched) {
        const key = this.keyMap.get(Math.round(ev.midi))
        if (!key) continue
        const roleClass =
          ev.partId === leadPartId
            ? 'role-lead'
            : vocalSet.has(ev.partId)
              ? 'role-vocal'
              : 'role-accomp'
        // Lead color takes visual priority if two parts share a unison key
        const current = next.get(key)
        if (!current || ROLE_RANK[roleClass] < ROLE_RANK[current]) next.set(key, roleClass)
      }
    }
    this.applyActive(next)
  }

  // Touch only the elements whose state changed.
  applyActive(next) {
    const prev = this.activeRoles
    let changed = next.size !== prev.size
    if (!changed) {
      for (const [el, role] of next) {
        if (prev.get(el) !== role) {
          changed = true
          break
        }
      }
    }
    if (!changed) {
      if (this.followPending) this.followActive()
      return
    }
    for (const [el, role] of prev) {
      const nextRole = next.get(el)
      if (nextRole === role) continue
      el.classList.remove(role)
      if (!nextRole) {
        el.classList.remove('active')
        el.removeAttribute('aria-current')
      }
    }
    for (const [el, role] of next) {
      const prevRole = prev.get(el)
      if (prevRole === role) continue
      el.classList.add(role)
      if (!prevRole) {
        el.classList.add('active')
        el.setAttribute('aria-current', 'true')
      }
    }
    this.activeRoles = next
    this.activeElements = [...next.keys()]
    this.retargetFocus()
    this.followActive()
  }

  // Tab into the board lands on the lit (lead) note, unless the player is moving around in it.
  retargetFocus() {
    if (!this.activeElements.length) return
    const focused = typeof document !== 'undefined' ? document.activeElement : null
    if (focused && this.scroller?.contains(focused)) return
    const lead = this.activeElements.find((el) => this.activeRoles.get(el) === 'role-lead')
    this.setFocusTarget(lead || this.activeElements[0])
  }

  measureOverflow() {
    const sc = this.scroller
    this.overflowing = Boolean(sc?.isConnected && sc.clientWidth && sc.scrollWidth - sc.clientWidth > 1)
    if (this.overflowing) this.followActive()
  }

  // Keep the lit notes on screen when the board is wider than the screen (phones). Does nothing
  // when everything fits, and waits FOLLOW_HOLD_MS after the player swipes the board.
  followActive() {
    const sc = this.scroller
    if (!sc || !this.overflowing || !this.activeElements.length) {
      this.followPending = false
      return
    }
    const now = performance.now()
    if (now < this.userHoldUntil) {
      this.followPending = true
      return
    }
    this.followPending = false
    const view = sc.clientWidth
    if (!view || !sc.isConnected) return
    const box = sc.getBoundingClientRect()
    const origin = box.left + sc.clientLeft - sc.scrollLeft
    const span = (els) => {
      if (!els.length) return null
      let lo = Infinity
      let hi = -Infinity
      for (const el of els) {
        const r = el.getBoundingClientRect()
        lo = Math.min(lo, r.left - origin)
        hi = Math.max(hi, r.right - origin)
      }
      return [lo, hi]
    }
    const withRole = (role) => this.activeElements.filter((el) => this.activeRoles.get(el) === role)
    const lead = withRole('role-lead')
    const melody = lead.length ? lead : withRole('role-vocal')
    const label = this.firstLabel?.isConnected ? this.firstLabel.getBoundingClientRect() : null
    const left = planFollowScroll({
      all: span(this.activeElements),
      melody: melody.length && melody.length < this.activeElements.length ? span(melody) : null,
      scrollLeft: sc.scrollLeft,
      view,
      scrollWidth: sc.scrollWidth,
      inset: label ? Math.max(0, label.right - box.left - sc.clientLeft) : 0,
    })
    if (left === null) return
    if (now < this.followBusyUntil && Math.abs(left - this.followTarget) < 2) return // that scroll is under way
    this.followTarget = left
    this.followBusyUntil = now + 450
    const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    sc.scrollTo({ left, behavior: reduce ? 'auto' : 'smooth' })
  }
}
