import './paper.css'
import { guardUnbeamableBeams } from './beam-guard.js'
import { patchOsmdTabTuplets } from './osmd-tab-patch.js'
import { endingLabels, labelEndings, patchOsmdVoltaLabels } from './osmd-volta-patch.js'
import {
  PRINT_HOST_PX,
  PRINT_MARGINS,
  PRINT_PAGE_MM,
  UNITS_STEPS,
  firstUnitsStep,
  folioText,
  nextUnitsStep,
  unitsNeeded,
} from './print-format.js'
import { leadTabOptions, normalizeTabOptions, tabStatus, tabXmlFor } from './tablature.js'
import { notatedPosition } from './repeats.js'

const element = (tag, className) => {
  const node = document.createElement(tag)
  node.className = className
  return node
}

// The view's position (setPosition) is Sounds' (performance beats, through repeats); the measure it
// marks and the cursor's place in it are the score's own (notatedPosition).
const measureAt = (score, beat) => notatedPosition(score, beat).index

// Credit labels on page 1 of the print copy, with the EngravingRules height that sizes each.
const PRINT_LABELS = {
  Title: 'SheetTitleHeight', Subtitle: 'SheetSubtitleHeight', Composer: 'SheetComposerHeight', Lyricist: 'SheetAuthorHeight',
}

// Ink outside its page in the print copy, in OSMD units, with the page-1 credit labels left out (a title
// too wide for the page shrinks instead of the music), and the scale each too-wide label needs.
function measurePrintPages(osmd, pages) {
  const labels = Object.entries(PRINT_LABELS)
    .map(([name, rule]) => [rule, osmd.GraphicSheet?.[name]?.SVGNode])
    .filter(([, node]) => node)
  const shrink = {}
  let right = 0, bottom = 0, overflow = false
  for (const svg of pages.querySelectorAll('svg')) {
    const box = svg.viewBox.baseVal
    const own = labels.filter(([, node]) => svg.contains(node))
    for (const [rule, node] of own) {
      const fit = (box.width - 20 * PRINT_MARGINS.side) / Math.max(1, node.getBBox().width)
      if (fit < 1) shrink[rule] = Math.min(shrink[rule] ?? 1, fit)
    }
    for (const [, node] of own) node.setAttribute('display', 'none')
    const ink = svg.getBBox()
    for (const [, node] of own) node.removeAttribute('display')
    if (ink.width || ink.height) {
      if (ink.x < box.x - 1 || ink.y < box.y - 1 || ink.x + ink.width > box.x + box.width + 1 ||
        ink.y + ink.height > box.y + box.height + 1) overflow = true
      right = Math.max(right, (ink.x + ink.width) / 10)
      bottom = Math.max(bottom, (ink.y + ink.height) / 10)
    }
  }
  return { overflow, shrink, need: unitsNeeded(right, bottom) }
}

// Renders the print copy at the first staff size (units across a page, from `start` up) whose pages
// hold all their music; the largest size is used even if something still does not fit.
function fitPrintPages(osmd, pages, start) {
  let units = start
  for (;;) {
    osmd.Zoom = PRINT_HOST_PX / (units * 10) // OSMD: page width (units) = container width / Zoom / 10
    osmd.render()
    let fit = measurePrintPages(osmd, pages)
    if (Object.keys(fit.shrink).length) {
      for (const [rule, scale] of Object.entries(fit.shrink)) osmd.EngravingRules[rule] *= scale
      osmd.render()
      fit = measurePrintPages(osmd, pages)
    }
    if (!fit.overflow || units >= UNITS_STEPS.at(-1)) return units
    units = nextUnitsStep(units, fit.need)
  }
}

// Gives the drawn pages their print form: ids unique next to the on-screen score (OSMD numbers the
// pages osmdCanvasPageN / osmdSvgPageN in every instance), SVGs that scale into the CSS page box,
// and a folio ("Title — 2 / 5") on multi-page scores. Returns the page count.
function finishPrintPages(pages, title) {
  const drawn = [...pages.children].filter(node => node.tagName === 'DIV' && /^osmdCanvasPage\d+$/.test(node.id))
  drawn.forEach((page, index) => {
    page.id = 'openstand-print-page-' + (index + 1)
    page.removeAttribute('style')
    page.className = 'print-page'
    const svg = page.querySelector('svg')
    if (svg) {
      for (const name of ['id', 'width', 'height', 'style']) svg.removeAttribute(name)
      svg.setAttribute('preserveAspectRatio', 'xMidYMin meet')
    }
    if (drawn.length > 1) {
      const folio = element('span', 'print-folio')
      folio.textContent = folioText(title, index, drawn.length)
      page.append(folio)
    }
  })
  return drawn.length
}

const restOnly = entry => (entry.graphicalVoiceEntries || []).every(voice =>
  (voice.notes || []).every(note => note.sourceNote?.isRest?.()))

// Height of a drawn staff in OSMD units: four between the outer lines of a five-line staff. VexFlow
// spaces TAB lines wider (13 px against 10), so a 4-line TAB is 3.9 high and a 3-line TAB 2.6.
function staffHeight(staff) {
  const stave = staff.isTabMeasure && staff.stave
  return stave ? (stave.getYForLine(stave.getNumLines() - 1) - stave.getYForLine(0)) / 10 : 4
}

const sameTab = (a, b) => a === b || Boolean(a && b && a.instrument === b.instrument && a.melodyOnly === b.melodyOnly &&
  a.octaveShift === b.octaveShift && a.maxFret === b.maxFret)

// Beat → x positions the cursor glides between. The leftmost note of each beat counts; rests are
// skipped because a whole-bar rest is drawn in the middle of its bar, far from beat 1.
function noteAnchors(staves, scale, left, right, beats) {
  const byBeat = new Map()
  for (const staff of staves) {
    for (const entry of staff.staffEntries) {
      const beat = entry.relInMeasureTimestamp?.RealValue * 4
      if (!Number.isFinite(beat) || restOnly(entry)) continue
      const x = entry.PositionAndShape.AbsolutePosition.x * scale
      byBeat.set(beat, Math.min(byBeat.get(beat) ?? Infinity, x))
    }
  }
  if (!byBeat.has(0)) byBeat.set(0, Math.min(left, ...byBeat.values()))
  byBeat.set(beats, right - 2)
  return Array.from(byBeat, ([beat, x]) => ({ beat, x })).sort((a, b) => a.beat - b.beat)
}

export class ScoreView {
  constructor(container, callbacks = {}) {
    this.container = container
    this.callbacks = callbacks
    this.beat = 0
    this.zoom = 1
    this.loop = { start: 0, end: 0, enabled: false }
    this.regions = []
    this.generation = 0
    // The score being drawn or on screen (setScore), and the draw in flight for it.
    this.target = null
    this.pending = null
    // Bouzouki TAB (setTab): the options asked for (null = off), and for the score on screen the
    // MusicXML engraved (score.xml, or score.xml with the TAB) and what tabXmlFor reported for it; the
    // bouzouki neck lights its places (fret-places.js).
    this.tab = null
    this.sheetXml = null
    this.tabInfo = null
    // The paged print copy (preparePrint): its element, the score and labels it shows, its size, the
    // number that identifies it (printStamp), and whether a print in flight holds it (holdPrint).
    this.printGeneration = 0
    this.printHost = null
    this.printFor = null
    this.printKey = null
    this.printXml = null
    this.printPages = 0
    this.printUnits = 0
    this.printTicket = 0
    this.printHeld = false

    this.root = element('article', 'engraving-page')
    this.heading = element('header', 'engraving-heading')
    this.title = element('h2', 'engraving-title')
    this.subtitle = element('p', 'engraving-subtitle')
    this.heading.append(this.title, this.subtitle)

    this.viewport = element('div', 'engraving-clip')
    this.surface = element('div', 'engraving-surface')
    this.drawing = element('div', 'engraving-drawing')
    this.drawing.setAttribute('aria-hidden', 'true')
    this.overlay = element('div', 'engraving-overlay')
    this.cursor = element('div', 'engraving-cursor')
    this.cursor.setAttribute('aria-hidden', 'true')

    this.startHandle = element('button', 'loop-handle loop-handle-start')
    this.startHandle.type = 'button'
    this.startHandle.title = 'Drag to adjust loop start'
    this.startHandle.setAttribute('aria-label', 'Loop start (drag, or use the arrow keys)')
    this.startHandle.innerHTML = '<span></span>'
    this.startHandle.hidden = true

    this.endHandle = element('button', 'loop-handle loop-handle-end')
    this.endHandle.type = 'button'
    this.endHandle.title = 'Drag to adjust loop end'
    this.endHandle.setAttribute('aria-label', 'Loop end (drag, or use the arrow keys)')
    this.endHandle.innerHTML = '<span></span>'
    this.endHandle.hidden = true

    this.loopPill = element('div', 'loop-pill')
    this.loopPill.hidden = true
    this.loopPillText = element('span', 'loop-pill-text')
    const clearBtn = document.createElement('button')
    clearBtn.type = 'button'
    clearBtn.title = 'Turn off measure loop'
    clearBtn.setAttribute('aria-label', 'Turn off measure loop')
    clearBtn.textContent = '×'
    clearBtn.addEventListener('click', (e) => {
      e.stopPropagation()
      this.callbacks.onLoopChange?.(this.loop.start, this.loop.end, false)
    })
    this.loopPill.append(this.loopPillText, clearBtn)

    this.surface.append(this.drawing, this.overlay, this.cursor, this.startHandle, this.endHandle, this.loopPill)
    this.viewport.append(this.surface)
    this.root.append(this.heading, this.viewport)
    container.replaceChildren(this.root)

    this.bindHandleDrag(this.startHandle, 'start')
    this.bindHandleDrag(this.endHandle, 'end')

    // A drag that paints a loop must not also count as a click on the measure where it ends.
    this.suppressClick = false
    this.overlay.addEventListener('click', (e) => {
      if (!this.suppressClick) return
      this.suppressClick = false
      e.stopPropagation()
      e.preventDefault()
    }, true)
    // The score scrolls inside #paper-scroll; drags near its top or bottom edge scroll it.
    this.scroller = container.closest('.paper-scroll') || container.parentElement

    // A focused measure becomes the score's Tab stop. Once focus has moved on, the stop goes back to
    // the measure under the cursor (unless focus only went to another measure, or left the window).
    this.overlay.addEventListener('focusin', () => this.paintTabStop())
    this.overlay.addEventListener('focusout', () => setTimeout(() => this.paintTabStop(), 0))

    this.observer = new ResizeObserver(() => {
      if (!this.osmd || this.renderWidth === this.drawing.clientWidth) return
      cancelAnimationFrame(this.frame)
      this.frame = requestAnimationFrame(() => this.render())
    })
    this.observer.observe(container)
  }

  measureIndexAtPoint(clientX, clientY) {
    if (!this.regions.length) return -1
    const rect = this.surface.getBoundingClientRect()
    const sx = clientX - rect.left
    const sy = clientY - rect.top
    let bestIdx = -1
    let bestDist = Infinity
    for (const reg of this.regions) {
      if (!reg) continue
      const dx = sx < reg.x ? reg.x - sx : sx > reg.x + reg.width ? sx - (reg.x + reg.width) : 0
      const dy = sy < reg.top ? reg.top - sy : sy > reg.top + reg.height ? sy - (reg.top + reg.height) : 0
      if (dx === 0 && dy === 0) return reg.index
      // Weight vertical distance more strongly so horizontal drags stay on the targeted staff system
      const dist = dy * 4 + dx
      if (dist < bestDist) {
        bestDist = dist
        bestIdx = reg.index
      }
    }
    return bestIdx
  }

  // Scroll speed (px per frame) when a drag nears the top or bottom edge of the score viewport.
  edgeSpeed(clientY) {
    const box = this.scroller?.getBoundingClientRect()
    if (!box || !box.height) return 0
    const zone = Math.min(56, box.height / 5)
    if (clientY < box.top + zone) return -Math.ceil(Math.min(1, (box.top + zone - clientY) / zone) * 16)
    if (clientY > box.bottom - zone) return Math.ceil(Math.min(1, (clientY - box.bottom + zone) / zone) * 16)
    return 0
  }

  // Follows a pointer drag: calls update(x, y) on every move and while auto-scrolling at the edges.
  trackDrag(pointerId, target, update, done) {
    let x = 0, y = 0, frame = 0
    const tick = () => {
      const speed = this.edgeSpeed(y)
      if (speed && this.scroller) {
        const before = this.scroller.scrollTop
        this.scroller.scrollTop += speed
        if (this.scroller.scrollTop !== before) update(x, y)
      }
      frame = requestAnimationFrame(tick)
    }
    const onMove = (ev) => {
      if (ev.pointerId !== pointerId) return
      x = ev.clientX
      y = ev.clientY
      update(x, y)
      if (!frame) frame = requestAnimationFrame(tick)
    }
    const onEnd = (ev) => {
      if (ev && ev.pointerId !== undefined && ev.pointerId !== pointerId) return
      cancelAnimationFrame(frame)
      target.removeEventListener('pointermove', onMove)
      target.removeEventListener('pointerup', onEnd)
      target.removeEventListener('pointercancel', onEnd)
      target.removeEventListener('lostpointercapture', onEnd)
      window.removeEventListener('blur', onEnd)
      done?.(ev)
    }
    target.addEventListener('pointermove', onMove)
    target.addEventListener('pointerup', onEnd)
    target.addEventListener('pointercancel', onEnd)
    target.addEventListener('lostpointercapture', onEnd)
    window.addEventListener('blur', onEnd)
  }

  bindHandleDrag(handle, which) {
    handle.addEventListener('pointerdown', (e) => {
      if (!this.score || (e.pointerType === 'mouse' && e.button !== 0)) return
      e.preventDefault()
      e.stopPropagation()
      // Capture keeps the drag alive when the finger leaves the handle; dragging still works without it.
      try { handle.setPointerCapture?.(e.pointerId) } catch {}
      const anchor = which === 'start' ? this.loop.end : this.loop.start
      this.trackDrag(e.pointerId, window, (x, y) => {
        const idx = this.measureIndexAtPoint(x, y)
        if (idx < 0) return
        const first = Math.min(anchor, idx)
        const last = Math.max(anchor, idx)
        if (first !== this.loop.start || last !== this.loop.end || !this.loop.enabled) {
          this.callbacks.onLoopChange?.(first, last, true)
        }
      }, (ev) => {
        try { handle.releasePointerCapture?.(ev?.pointerId) } catch {}
      })
    })
    // Arrow keys move this edge of the loop one measure at a time.
    handle.addEventListener('keydown', (e) => {
      const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]
      if (!step || !this.score || !this.loop.enabled) return
      e.preventDefault()
      e.stopPropagation()
      const last = this.score.measures.length - 1
      let { start, end } = this.loop
      if (which === 'start') start = Math.max(0, Math.min(end, start + step))
      else end = Math.min(last, Math.max(start, end + step))
      if (start !== this.loop.start || end !== this.loop.end) this.callbacks.onLoopChange?.(start, end, true)
    })
  }

  // Engraves a parsed score (with the TAB, when one is on). Rejects when OSMD cannot draw the score; a
  // TAB OSMD cannot draw is left out instead (tabReport.error). Resolves once the score is on screen, or
  // when a later setScore replaced it (view.score then tells which).
  setScore(score) {
    this.target = score
    return (this.pending = this.draw(score, true))
  }

  // Turns the bouzouki TAB on or off: options { instrument: 'tetrachordo' | 'trichordo' | null,
  // melodyOnly, octaveShift: 0 | 'auto', maxFret: 24 | 26 } (see normalizeTabOptions), or null for off.
  // Redraws the score on screen, keeping its zoom, cursor and loop, and the measure under the cursor
  // where it was on screen. Playback, measures and cursor positions still come from the parsed score.
  // The choice holds for the scores drawn later. Resolves when the TAB is on screen. Asked again for the
  // same choice while a draw is in flight, it waits for that draw (which already draws this choice).
  setTab(options) {
    const tab = options ? normalizeTabOptions(options) : null
    const next = tab?.instrument ? tab : null
    if (sameTab(next, this.tab)) return this.pending ? this.pending.then(() => {}, () => {}) : Promise.resolve()
    this.tab = next
    if (!this.target) return Promise.resolve()
    return (this.pending = this.draw(this.target, this.target !== this.score))
  }

  // The TAB of the score on screen for the TAB popover: null while the TAB is off, else
  // { instrument, report, usedExisting, regenerated, sourcePartId, error, status } (see tabXmlFor; error
  // when the TAB could not be worked out or drawn; status: the popover's status line, see tabStatus).
  get tabReport() {
    const info = this.tabInfo
    if (!info?.options || !this.score) return null
    const followed = this.score.parts?.find(part => part.id === info.sourcePartId)
    return {
      instrument: info.options.instrument,
      report: info.report,
      usedExisting: info.usedExisting,
      regenerated: info.regenerated,
      sourcePartId: info.sourcePartId,
      error: info.error,
      status: tabStatus(info, followed?.displayName || followed?.name || ''),
    }
  }

  // The MusicXML to engrave for a score with the TAB options asked for (tabXmlFor). A TAB that cannot
  // be worked out leaves the score as it is, with the error kept for the popover.
  sheetFor(score) {
    const options = leadTabOptions(score, this.tab)
    try {
      return { ...tabXmlFor(score.xml, options, { transposed: Boolean(score.semitones) }), options, error: null }
    } catch (error) {
      return { xml: score.xml, report: null, usedExisting: false, regenerated: false, sourcePartId: null, options, error }
    }
  }

  // reset: a new score (cursor at the start, new heading), not the same score with another TAB.
  async draw(score, reset) {
    const generation = ++this.generation
    // A newer draw of the same score (setTab while this one loaded) answers for this one, so a caller
    // of setScore still learns whether its score made it to the screen.
    const superseded = () => (this.target === score ? this.pending : undefined)
    try {
      const module = await import('opensheetmusicdisplay')
      guardUnbeamableBeams(module) // beamed quarter-note tuplets: see beam-guard.js
      patchOsmdTabTuplets(module) // TAB notes timed like the staff notes above them: see osmd-tab-patch.js
      patchOsmdVoltaLabels(module) // an ending for passes 1 and 2 reads "1, 2": see osmd-volta-patch.js
      if (generation !== this.generation) return superseded()
      const Display = module.OpenSheetMusicDisplay || module.default.OpenSheetMusicDisplay
      let sheet = this.sheetFor(score)
      for (;;) {
        const drawing = element('div', 'engraving-drawing')
        drawing.setAttribute('aria-hidden', 'true')
        const osmd = new Display(drawing, {
          backend: 'svg', autoResize: false, drawTitle: false, drawCredits: false, drawComposer: false,
          drawPartNames: true, drawPartAbbreviations: true, drawMeasureNumbersOnlyAtSystemStart: true,
          disableCursor: true, autoBeam: false, newSystemFromXML: true, stretchLastSystemLine: true,
          renderSingleHorizontalStaffline: false, defaultColorMusic: '#25231d', pageFormat: 'Endless',
        })
        Object.assign(osmd.EngravingRules, {
          PageLeftMargin: 0.8, PageRightMargin: 0.8, PageTopMargin: 1.2,
          PageTopMarginNarrow: 1.2, PageBottomMargin: 0.8, InstrumentLabelTextHeight: 1.65,
          MinimumDistanceBetweenSystems: 5.8, MinSkyBottomDistBetweenSystems: 3.8,
          StaffDistance: 6.0, BetweenStaffDistance: 6.0, RenderMultipleRestMeasures: false,
        })
        // A TAB that OSMD cannot load or draw is dropped, with the places the neck takes from it: the score is
        // drawn again from score.xml.
        const withTab = sheet.xml !== score.xml
        try {
          const doc = new DOMParser().parseFromString(sheet.xml, 'application/xml')
          await osmd.load(doc)
          labelEndings(osmd.Sheet, endingLabels(doc))
        } catch (error) {
          if (!withTab) throw error
          sheet = { ...sheet, xml: score.xml, places: null, error }
          continue
        }
        if (generation !== this.generation) return superseded()
        const kept = reset ? null : this.cursorMeasureTop()
        this.retirePrint()
        this.osmd?.clear()
        this.drawing.replaceWith(drawing)
        this.drawing = drawing
        // Not drawn at any width yet: render() below draws it, or, while the score is hidden (the
        // library open, or a session without sheet music on the stage), the ResizeObserver once it shows.
        this.renderWidth = 0
        this.osmd = osmd
        this.score = score
        this.sheetXml = sheet.xml
        this.tabInfo = sheet
        if (reset) {
          this.beat = 0
          this.title.textContent = score.title
          this.subtitle.textContent = [score.subtitle, score.composer].filter(Boolean).join(' · ') ||
            [...new Set(score.parts.map(part => part.name))].join(' · ')
          this.container.setAttribute('aria-label', score.title + ', read-only score')
        }
        try {
          this.render()
        } catch (error) {
          if (!withTab) throw error
          sheet = { ...sheet, xml: score.xml, places: null, error }
          continue
        }
        if (kept) this.restoreCursorMeasure(kept)
        break
      }
    } catch (error) {
      // The score on screen stays the one a later setTab redraws.
      if (generation === this.generation && this.target === score) this.target = this.score
      throw error
    }
    this.reportTab()
  }

  // Tells the TAB popover (onTabReport) about the score just drawn. The score is on screen by now, so an
  // error in the callback must not reject setScore or setTab: main.js would take the score for one OSMD
  // could not draw. It is thrown again on its own instead, where it still shows as an uncaught error.
  reportTab() {
    try {
      this.callbacks.onTabReport?.(this.tabReport)
    } catch (error) {
      queueMicrotask(() => { throw error })
    }
  }

  // Where the measure under the cursor is drawn and how far the score is scrolled, so a redraw that
  // changes the height of the systems (the TAB on or off) can keep that measure where it was on screen.
  cursorMeasureTop() {
    const index = this.score ? measureAt(this.score, this.beat) : -1
    const region = this.regions[index]
    return region && this.scroller ? { index, top: region.top, scrollTop: this.scroller.scrollTop } : null
  }

  restoreCursorMeasure({ index, top, scrollTop }) {
    const region = this.regions[index]
    if (region) this.scroller.scrollTop = Math.max(0, scrollTop + region.top - top)
  }

  render() {
    if (!this.osmd || !this.drawing.clientWidth) return
    this.renderWidth = this.drawing.clientWidth
    const base = this.renderWidth < 460 ? 0.68 : this.renderWidth < 680 ? 0.74 : 0.82
    this.osmd.Zoom = base * this.zoom
    this.osmd.render()
    const scale = this.osmd.Zoom * 10
    const regions = []
    for (const [index, row] of this.osmd.GraphicSheet.MeasureList.entries()) {
      const staves = row.filter(staff => staff && !staff.IsExtraGraphicalMeasure && staff.ParentMusicSystem)
      if (!staves.length || !this.score.measures[index]) continue
      const { PositionAndShape: box } = staves[0]
      const x = box.AbsolutePosition.x * scale
      const width = box.Size.width * scale
      const top = Math.min(...staves.map(staff => staff.PositionAndShape.AbsolutePosition.y)) * scale - 10
      const bottom = Math.max(...staves.map(staff => staff.PositionAndShape.AbsolutePosition.y + staffHeight(staff))) * scale + 11
      // Notes start after any clef, key or time signature printed at the start of the bar.
      const contentLeft = x + Math.max(0, ...staves.map(staff => staff.beginInstructionsWidth || 0)) * scale + 6
      // The cursor follows the notes of the staves; a TAB repeats them and only counts when it is all there is.
      const notation = staves.filter(staff => !staff.isTabMeasure)
      regions[index] = {
        index, x, width, top, height: bottom - top,
        anchors: noteAnchors(notation.length ? notation : staves, scale, Math.min(contentLeft, x + width - 4), x + width, this.score.measures[index].beats),
      }
    }
    this.regions = regions
    this.buildMeasureButtons()
    this.paintSelection()
    this.paintCursor()
  }

  buildMeasureButtons() {
    const buttons = document.createDocumentFragment()
    let lastTapIndex = -1
    let lastTapTime = 0
    // A re-render (zoom, resize, transposition) keeps keyboard focus on the same measure.
    const focused = this.overlay.contains(document.activeElement) ? document.activeElement.dataset.index : null

    for (const region of this.regions) {
      if (!region) continue
      const button = element('button', 'engraving-measure')
      button.type = 'button'
      button.dataset.index = region.index
      // Roving tab stop: paintTabStop puts a single measure in the Tab order.
      button.tabIndex = -1
      button.setAttribute('aria-label', 'Measure ' + this.score.measures[region.index].label)
      Object.assign(button.style, {
        top: region.top + 'px',
        left: region.x + 'px',
        width: region.width + 'px',
        height: region.height + 'px',
      })

      // Mouse drag across measures paints a loop range directly; click seeks; double-tap loops that bar.
      button.addEventListener('pointerdown', (e) => {
        this.suppressClick = false
        if (e.pointerType !== 'mouse' || e.button !== 0) return
        const startIdx = region.index
        const originX = e.clientX, originY = e.clientY
        let dragged = false
        let painted = null
        this.trackDrag(e.pointerId, window, (x, y) => {
          // A small wobble during a click is not a drag.
          if (!dragged && Math.hypot(x - originX, y - originY) < 7) return
          const curIdx = this.measureIndexAtPoint(x, y)
          if (curIdx < 0 || (!dragged && curIdx === startIdx)) return
          dragged = true
          const range = Math.min(startIdx, curIdx) + ':' + Math.max(startIdx, curIdx)
          if (range === painted) return
          painted = range
          this.callbacks.onLoopChange?.(Math.min(startIdx, curIdx), Math.max(startIdx, curIdx), true)
        }, () => {
          if (!dragged) return
          // The click (if any) follows pointerup in the same task; never let the flag outlive it.
          this.suppressClick = true
          setTimeout(() => { this.suppressClick = false }, 0)
        })
      })

      button.addEventListener('click', (event) => {
        const now = performance.now()
        if (lastTapIndex === region.index && now - lastTapTime < 340) {
          lastTapIndex = -1
          this.callbacks.onLoopChange?.(region.index, region.index, true)
          return
        }
        lastTapIndex = region.index
        lastTapTime = now
        this.callbacks.onMeasureClick?.(region.index, event)
      })
      buttons.append(button)
    }
    this.overlay.replaceChildren(buttons)
    if (focused !== null) this.overlay.querySelector(`[data-index="${focused}"]`)?.focus({ preventScroll: true })
  }

  // Keyboard focus to the measure under the cursor, after an arrow key moved the cursor.
  focusCurrentMeasure() {
    const button = this.overlay.querySelector('.engraving-measure.at-cursor')
    if (button && button !== document.activeElement) button.focus({ preventScroll: true })
  }

  // One Tab stop for the whole score. While a measure has keyboard focus it is the stop, so Tab
  // leaves the score from there even after playback moved the cursor on; otherwise it is the
  // measure under the cursor (the first one if that measure has no button).
  paintTabStop() {
    const focused = document.activeElement?.parentNode === this.overlay ? document.activeElement : null
    const stop = focused || this.overlay.querySelector('.engraving-measure.at-cursor') || this.overlay.firstElementChild
    for (const button of this.overlay.children) {
      const tabIndex = button === stop ? 0 : -1
      if (button.tabIndex !== tabIndex) button.tabIndex = tabIndex
    }
  }

  paintSelection() {
    const active = this.score ? measureAt(this.score, this.beat) : -1
    for (const button of this.overlay.children) {
      const index = Number(button.dataset.index)
      button.classList.toggle('in-loop', this.loop.enabled && index >= this.loop.start && index <= this.loop.end)
      button.classList.toggle('at-cursor', index === active)
    }
    this.paintTabStop()
    this.activeMeasure = active

    const startReg = this.loop.enabled ? this.regions[this.loop.start] : null
    const endReg = this.loop.enabled ? this.regions[this.loop.end] : null
    if (startReg && endReg && this.score) {
      // Centre each handle on its barline but keep it (and the label) inside the score, so a loop
      // ending at the right margin never widens the page on a phone.
      const room = this.surface.clientWidth || this.drawing.clientWidth || Infinity
      const place = (handle, x, region) => {
        handle.hidden = false
        const width = handle.offsetWidth || 18
        Object.assign(handle.style, {
          left: Math.max(0, Math.min(x - width / 2, room - width)) + 'px',
          top: (region.top - 2) + 'px',
          height: (region.height + 4) + 'px',
        })
      }
      place(this.startHandle, startReg.x, startReg)
      place(this.endHandle, endReg.x + endReg.width, endReg)
      const aLabel = this.score.measures[this.loop.start]?.label ?? (this.loop.start + 1)
      const bLabel = this.score.measures[this.loop.end]?.label ?? (this.loop.end + 1)
      for (const [handle, index, label] of [[this.startHandle, this.loop.start, aLabel], [this.endHandle, this.loop.end, bLabel]]) {
        handle.setAttribute('role', 'slider')
        handle.setAttribute('aria-valuemin', '1')
        handle.setAttribute('aria-valuemax', String(this.score.measures.length))
        handle.setAttribute('aria-valuenow', String(index + 1))
        handle.setAttribute('aria-valuetext', 'Measure ' + label)
      }
      this.loopPillText.textContent = aLabel === bLabel ? `Loop m. ${aLabel}` : `Loop m. ${aLabel}–${bLabel}`
      this.loopPill.hidden = false
      const pillWidth = this.loopPill.offsetWidth || 0
      Object.assign(this.loopPill.style, {
        left: Math.max(2, Math.min(startReg.x, room - pillWidth - 2)) + 'px',
        top: Math.max(2, startReg.top - 22) + 'px',
      })
    } else {
      this.startHandle.hidden = true
      this.endHandle.hidden = true
      this.loopPill.hidden = true
    }
  }

  paintCursor() {
    if (!this.score) return
    const { index, offset: beatInBar } = notatedPosition(this.score, this.beat)
    const region = this.regions[index]
    this.cursor.hidden = !region
    if (this.cursor.hidden) return
    const anchors = region.anchors
    const next = anchors.find(anchor => anchor.beat > beatInBar) || anchors.at(-1)
    const prev = anchors[anchors.indexOf(next) - 1] || { beat: 0, x: anchors[0]?.x ?? region.x + 2 }
    const fraction = Math.max(0, Math.min(1, (beatInBar - prev.beat) / (next.beat - prev.beat || 1)))
    const x = prev.x + (next.x - prev.x) * fraction - 4
    Object.assign(this.cursor.style, { height: region.height + 'px', top: region.top + 'px', transform: 'translateX(' + x + 'px)' })
  }

  setPosition(beat) {
    if (!Number.isFinite(beat)) return
    this.beat = beat
    if (!this.score) return
    const index = measureAt(this.score, beat)
    if (this.activeMeasure !== index) this.paintSelection()
    this.paintCursor()
  }

  // Vertical extent of the looped measures in the score's coordinates (null when not looping): the
  // loop's own, or `measures` (indices), every measure it plays when that is more (a loop over a 1st
  // and a 2nd ending also plays the repeat between them).
  loopExtent(measures = null) {
    if (!this.loop.enabled) return null
    const indices = measures ? [...measures] : Array.from({ length: this.loop.end - this.loop.start + 1 }, (_, i) => this.loop.start + i)
    const regions = indices.map(i => this.regions[i]).filter(Boolean)
    if (!regions.length) return null
    const surface = this.surface.getBoundingClientRect()
    const top = Math.min(...regions.map(r => r.top))
    const bottom = Math.max(...regions.map(r => r.top + r.height))
    return { top: surface.top + top, bottom: surface.top + bottom }
  }

  setLoop(startIndex, endIndex, enabled = true) {
    this.loop = { start: startIndex, end: endIndex, enabled }
    this.paintSelection()
  }

  setZoom(value) {
    if (!Number.isFinite(value)) return
    const next = Math.max(0.5, Math.min(2, value))
    if (this.zoom === next) return
    this.zoom = next
    this.render()
  }

  // Paged print copy for Print / Save as PDF. The on-screen score is one endless SVG, which printing
  // slices through staff systems, so a second OSMD instance engraves the current score (with any
  // transposition, and the TAB as on screen) off-screen on pages, and the print styles show only those
  // pages (paper.css). Each page is a 186 x 255 mm box that fits inside 10 mm margins on A4 and on US
  // Letter, and the engraving is equally wide on phones and desktops. Music too big for a page at the
  // usual staff size (many parts, a very full measure) is drawn smaller; a title too wide for the page
  // shrinks instead. The copy stays mounted for the next print (Android lays out its print job after the
  // call returns) and is dropped when the score or its TAB changes (setScore, setTab; once the print in
  // flight is over, see holdPrint) or by clearPrint().
  // score: the score the caller expects on screen; onDraw: awaited before a new copy is drawn (the
  // drawing blocks the page for up to several seconds on big ensembles). Resolves to the page count,
  // or 0 when the score or its TAB changed (or clearPrint ran) before the pages were ready.
  async preparePrint({ title = '', subtitle = '', composer = '', score: expected, onDraw } = {}) {
    if (!this.score) throw new Error('Open a score before printing.')
    const score = this.score
    if (expected && expected !== score) return 0
    const key = JSON.stringify([title, subtitle, composer])
    const xml = this.sheetXml
    if (this.printFor === score && this.printKey === key && this.printXml === xml && this.printHost?.isConnected) {
      document.body.classList.add('print-ready')
      return this.printPages
    }
    const ticket = ++this.printGeneration
    this.dropPrintCopy() // never leave an older copy marked ready meanwhile
    const current = () => ticket === this.printGeneration && score === this.score && xml === this.sheetXml
    await onDraw?.()
    const module = await import('opensheetmusicdisplay')
    guardUnbeamableBeams(module)
    patchOsmdTabTuplets(module)
    patchOsmdVoltaLabels(module)
    if (!current()) return 0
    const Display = module.OpenSheetMusicDisplay || module.default.OpenSheetMusicDisplay
    const host = element('section', 'print-score')
    host.setAttribute('aria-hidden', 'true')
    // Laid out (OSMD measures it) but never seen, even without paper.css; print styles override it.
    host.style.cssText = 'position:fixed;top:0;left:-100000px;visibility:hidden;pointer-events:none'
    const pages = element('div', 'print-score-pages')
    pages.style.width = PRINT_HOST_PX + 'px'
    host.append(pages)
    document.body.append(host) // a direct child of <body>: the print styles hide its siblings
    this.printHost = host
    const discard = () => {
      host.remove()
      if (this.printHost === host) this.printHost = null
      return 0
    }
    try {
      const osmd = new Display(pages, {
        backend: 'svg', autoResize: false, pageFormat: PRINT_PAGE_MM.w + 'x' + PRINT_PAGE_MM.h,
        drawTitle: true, drawSubtitle: true, drawComposer: true, drawLyricist: true, drawCredits: true,
        drawPartNames: true, drawPartAbbreviations: true, drawMeasureNumbersOnlyAtSystemStart: true,
        disableCursor: true, autoBeam: false, newSystemFromXML: true, newPageFromXML: false,
        stretchLastSystemLine: false, defaultColorMusic: '#000000', pageBackgroundColor: '#FFFFFF',
      })
      Object.assign(osmd.EngravingRules, {
        PageLeftMargin: PRINT_MARGINS.side, PageRightMargin: PRINT_MARGINS.side,
        PageTopMargin: PRINT_MARGINS.top, PageBottomMargin: PRINT_MARGINS.bottom,
        InstrumentLabelTextHeight: 1.65, RenderMultipleRestMeasures: false,
        MinimumDistanceBetweenSystems: 5.8, MinSkyBottomDistBetweenSystems: 3.8,
        StaffDistance: 6.0, BetweenStaffDistance: 6.0,
        SheetTitleHeight: 4, SheetSubtitleHeight: 2, SheetComposerHeight: 2, SheetAuthorHeight: 2,
      })
      const doc = new DOMParser().parseFromString(xml, 'application/xml')
      await osmd.load(doc)
      if (!current()) return discard()
      // The title block of page 1: set after load(); every render() rebuilds the labels.
      const sheet = osmd.Sheet
      labelEndings(sheet, endingLabels(doc))
      if (title) sheet.TitleString = title
      if (subtitle) sheet.SubtitleString = subtitle
      if (composer) sheet.ComposerString = composer
      const staves = sheet.Instruments.filter(part => part.Visible !== false)
        .reduce((count, part) => count + part.Staves.length, 0)
      const units = fitPrintPages(osmd, pages, firstUnitsStep(staves))
      if (!current()) return discard()
      // Never osmd.clear() from here on: it empties the SVGs. The copy keeps only its SVG pages.
      const count = finishPrintPages(pages, title)
      if (!count) throw new Error('This score has no pages to print.')
      this.printFor = score
      this.printKey = key
      this.printXml = xml
      this.printPages = count
      this.printUnits = units
      this.printTicket = ticket
      document.body.classList.add('print-ready')
      return count
    } catch (error) {
      discard()
      if (!current()) return 0
      throw error
    }
  }

  // Removes the print copy (ready or still being drawn) and the print-ready state.
  dropPrintCopy() {
    this.printHost?.remove()
    this.printHost = null
    this.printFor = null
    this.printKey = null
    this.printXml = null
    this.printPages = 0
    document.body.classList.remove('print-ready')
  }

  clearPrint() {
    this.printGeneration++
    this.dropPrintCopy()
  }

  // While a print or PDF is in flight (main.js printScore holds it), its pages stay mounted and ready
  // even if the score on screen (or its TAB) changes: they are what is being printed, and a page without
  // them would print the sliced on-screen engraving instead. The next preparePrint() draws the new score;
  // letting go drops pages that no longer show the score on screen.
  holdPrint(on) {
    this.printHeld = Boolean(on)
    if (!this.printHeld && this.printFor && !this.printShowsScreen()) this.clearPrint()
  }

  printShowsScreen() {
    return this.printFor === this.score && this.printXml === this.sheetXml
  }

  // Identifies the ready print copy of the score on screen (0 when there is none): a copy drawn later,
  // or a score or TAB that changed since, gives another value, so a caller can tell that the pages it
  // printed are still the ones on screen.
  printStamp() {
    return this.printFor && this.printShowsScreen() && this.printHost?.isConnected ? this.printTicket : 0
  }

  // A new drawing (setScore, setTab): the score on screen changed, so its print copy is out of date.
  retirePrint() {
    if (!this.printHeld || !this.printFor) return this.clearPrint()
    this.printGeneration++ // kept for the print in flight (holdPrint)
  }

  destroy() {
    this.generation++
    this.target = null
    this.pending = null
    this.clearPrint()
    this.observer.disconnect()
    cancelAnimationFrame(this.frame)
    this.osmd?.clear()
    this.root.remove()
    this.osmd = null
  }
}
