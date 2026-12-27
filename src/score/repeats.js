// Repeats and endings: the order a score's measures play in (its play order), and the two kinds of
// position that come with it. A notated position counts beats through the measures as printed; a
// performance position counts them as heard, through every repeat. Sounds plays, loops, counts in
// and steps in performance beats; the score's cursor, its measure numbers and a loop drawn on it
// are notated.
//
// Read from MusicXML barlines (a barline without a location is a right one, as MusicXML has it):
// <repeat direction="forward"/> opens a repeat; <repeat direction="backward" times="n"/> sends the
// music back to the forward repeat that opens it, or without one to the measure after the previous
// backward repeat (the start of the score for the first). An <ending number="1, 2"> plays on the
// passes it names only, and goes with one repeat: the one it starts in, or the one whose backward
// repeat it follows. A repeat plays n times: 2 by default, more when its endings name more passes,
// and always one more than the ending holding its backward repeat names (so a 1st and a 2nd ending
// that both go back, with no 3rd, play a third time past both). A repeat can start on the previous
// one's last ending ("[2. |:"), and is then taken once the previous one has gone back for the last
// time. A bracket that no repeat goes with is played every time, so a score whose backward repeat is
// missing still plays all its music.
// Every measure plays at least once: a repeat whose endings would leave one out (two "1." brackets,
// or "2." and "3." with no "1.") plays its brackets in printed order, as 1st, 2nd and so on, and if
// that still leaves one out, it is played straight through.
// D.C., D.S., segno, coda and fine are not read.

// A measure's repeat marks from its <barline> elements: { forward, backward, times, starts, stops,
// forwardAfter, backwardBefore, timesBefore }, starts and stops being the ending numbers. A forward
// repeat on a right barline opens the next measure and a backward one on a left barline closes the
// previous, with its times (timesBefore).
export function barlineMarks(measureElement) {
  const marks = { forward: false, backward: false, times: 0, starts: [], stops: [], forwardAfter: false, backwardBefore: false, timesBefore: 0 }
  for (const barline of measureElement.children) {
    if (barline.localName !== 'barline') continue
    const location = barline.getAttribute('location') || 'right'
    const right = location === 'right'
    const left = location === 'left'
    for (const child of barline.children) {
      if (child.localName === 'repeat') {
        const direction = child.getAttribute('direction')
        if (direction === 'forward') {
          if (right) marks.forwardAfter = true
          else marks.forward = true
        } else if (direction === 'backward') {
          const times = Number(child.getAttribute('times'))
          const count = Number.isInteger(times) && times > 1 && times <= 16 ? times : 0
          if (left) {
            marks.backwardBefore = true
            marks.timesBefore = Math.max(marks.timesBefore, count)
          } else {
            marks.backward = true
            marks.times = Math.max(marks.times, count)
          }
        }
      } else if (child.localName === 'ending') {
        const numbers = endingNumbers(child.getAttribute('number'))
        if (!numbers.length) continue
        const type = child.getAttribute('type')
        if (type === 'start') marks.starts.push(numbers)
        else if (type === 'stop' || type === 'discontinue') marks.stops.push(numbers)
      }
    }
  }
  return marks
}

// "1, 2", "1,2" or "1 2" → [1, 2]; passes 1 to 16 only.
export function endingNumbers(text) {
  const numbers = String(text ?? '').match(/\d+/g)?.map(Number).filter((n) => n >= 1 && n <= 16) ?? []
  return [...new Set(numbers)].sort((a, b) => a - b)
}

// Every part's marks merged, measure by measure: a repeat any part shows, and each ending once.
export function mergeMarks(partMarks, count) {
  const merged = Array.from({ length: count }, () => ({ forward: false, backward: false, times: 0, starts: [], stops: [] }))
  const add = (list, numbers) => {
    if (!list.some((other) => other.join() === numbers.join())) list.push(numbers)
  }
  for (const marks of partMarks) {
    marks.forEach((mark, i) => {
      if (!mark || i >= count) return
      const here = merged[i]
      if (mark.forward) here.forward = true
      if (mark.forwardAfter && i + 1 < count) merged[i + 1].forward = true
      if (mark.backward) here.backward = true
      if (mark.backwardBefore && i > 0) {
        merged[i - 1].backward = true
        merged[i - 1].times = Math.max(merged[i - 1].times, mark.timesBefore || 0)
      }
      here.times = Math.max(here.times, mark.times || 0)
      for (const numbers of mark.starts || []) add(here.starts, numbers)
      for (const numbers of mark.stops || []) add(here.stops, numbers)
    })
  }
  return merged
}

// The order the measures play in: [{ measure, pass }], measure being the notated index and pass the
// time through its repeat (1 outside any). marks: per measure { forward, backward, times, starts,
// stops } (mergeMarks). Without a backward repeat it is every measure once, in order.
export function playOrder(marks, count) {
  const straight = () => Array.from({ length: count }, (_, measure) => ({ measure, pass: 1 }))
  if (!marks?.some((mark) => mark?.backward)) return straight()
  const endings = readEndings(marks, count)
  const sections = readSections(marks, count, endings)
  // A repeat that leaves a measure out is written wrongly: its brackets play in printed order, and
  // if a measure is still left out, it plays straight through.
  const renumbered = new Set()
  const dropped = new Set()
  for (;;) {
    const live = attachEndings(sections, endings, renumbered, dropped)
    const order = walk(live, count)
    const played = new Set(order.map((entry) => entry.measure))
    const lost = Array.from({ length: count }, (_, measure) => measure).find((measure) => !played.has(measure))
    if (lost === undefined) return order.length ? order : straight()
    const owner = live.find((section) => section.endings.some((ending) => ending.first <= lost && lost <= ending.last))
    if (!owner) return straight()
    const inOrder = owner.endings.every((ending, n) => ending.numbers.join() === String(n + 1))
    if (!renumbered.has(owner) && !inOrder) renumbered.add(owner)
    else dropped.add(owner)
  }
}

// Endings: [{ first, last, numbers }], from the measure that starts one to the first that stops it,
// else to the next backward repeat before another ending starts, else that measure alone.
function readEndings(marks, count) {
  const endings = []
  marks.forEach((mark, i) => {
    for (const numbers of mark?.starts || []) {
      let last = -1
      let bound = count - 1
      for (let j = i; j < count; j++) {
        if (j > i && marks[j]?.starts?.length) {
          bound = j - 1
          break
        }
        if (marks[j]?.stops?.some((other) => other.join() === numbers.join())) {
          last = j
          break
        }
      }
      for (let j = i; last < 0 && j <= bound; j++) if (marks[j]?.backward) last = j
      endings.push({ first: i, last: last < 0 ? i : last, numbers })
    }
  })
  return endings
}

// Repeats: [{ start, back, backs, times }]. Each backward repeat goes back to the forward repeat
// before it, or to the measure after the previous one. A backward repeat in the ending right after
// the previous repeat's ending goes back with it (a 1st and a 2nd ending that both repeat), unless a
// forward repeat opens that ending.
function readSections(marks, count, endings) {
  const endingAt = (i) => endings.find((ending) => ending.first <= i && i <= ending.last)
  const sections = []
  let start = 0
  for (let i = 0; i < count; i++) {
    if (marks[i]?.forward) start = i
    if (!marks[i]?.backward) continue
    const ending = endingAt(i)
    const previous = sections.at(-1)
    const before = previous && endingAt(previous.back)
    // A forward repeat where this ending starts opens a repeat of its own ("[2. |: 3 :|]"), unless an
    // ending for a later pass follows it ("[2. |: 3 :|] [3. 4]"): then the music can only go back with
    // the first.
    const after = ending && endings.find((other) => other.first === ending.last + 1)
    const continues = Boolean(after) && Math.min(...after.numbers) > Math.max(...ending.numbers)
    if (ending && before && before !== ending && before.last + 1 === ending.first && start === previous.back + 1 && (!marks[start]?.forward || continues)) {
      previous.backs.add(i)
      previous.times = Math.max(previous.times, marks[i].times || 0)
      previous.back = i
    } else {
      sections.push({ start, back: i, backs: new Set([i]), times: marks[i].times || 0 })
    }
    start = i + 1
  }
  return sections
}

// Gives each repeat that is not dropped its endings, passes (total) and last measure (end), and
// returns those repeats. Its endings are the ones that start inside it and the run of them right
// after its last backward repeat, up to where the next repeat starts; each ending goes with one
// repeat only. A renumbered repeat's endings name passes 1, 2, ... in printed order.
function attachEndings(sections, endings, renumbered, dropped) {
  const claimed = new Set()
  const live = []
  sections.forEach((section, n) => {
    if (dropped.has(section)) return
    const nextStart = sections[n + 1]?.start ?? Infinity
    const own = endings.filter((ending) => ending.first >= section.start && ending.first <= section.back && !claimed.has(ending))
    for (let next = section.back + 1; next <= nextStart;) {
      const ending = endings.find((candidate) => candidate.first === next && !claimed.has(candidate) && !own.includes(candidate))
      // One where the next repeat starts is this one's when the next repeat opens on it (a 2nd
      // ending), the next one's when it names pass 1 again, or when every pass it names goes back in
      // one of this one's endings, which never reaches it ("[2. 3 :|] [3. 4] |:[2. 5]").
      const sendsBack = (n) => own.some((other) => other.numbers.includes(n) && [...section.backs].some((back) => other.first <= back && back <= other.last))
      if (!ending || (next === nextStart && (ending.numbers.includes(1) || ending.numbers.every(sendsBack)))) break
      own.push(ending)
      next = ending.last + 1
    }
    for (const ending of own) claimed.add(ending)
    section.endings = renumbered.has(section) ? own.map((ending, k) => ({ ...ending, numbers: [k + 1] })) : own
    // One pass more than the ending a backward repeat sits in names, so that every one is taken.
    const passes = [...section.backs].map((back) => {
      const ending = section.endings.find((candidate) => candidate.first <= back && back <= candidate.last)
      return Math.max(1, ...(ending?.numbers || [])) + 1
    })
    const named = Math.max(0, ...section.endings.flatMap((ending) => ending.numbers))
    section.total = Math.min(16, Math.max(section.times || 2, named, ...passes))
    section.end = Math.max(section.back, ...section.endings.map((ending) => ending.last))
    live.push(section)
  })
  return live
}

// The play order the repeats give: each repeat's measures pass by pass, a bracket for other passes
// skipped.
function walk(sections, count) {
  const order = []
  const limit = count * 16 + 64
  let section = null
  let pass = 1
  for (let i = 0; i < count && order.length < limit;) {
    if (section && (i > section.end || i < section.start)) {
      section = null
      pass = 1
    }
    let ending = section?.endings.find((candidate) => candidate.first === i)
    if (ending && !ending.numbers.includes(pass)) {
      i = ending.last + 1 // a bracket for other passes
      continue
    }
    // A repeat that starts here, once the one playing has gone back for the last time (it can start
    // on that one's last ending).
    const opening = (!section || i > section.back) && sections.find((candidate) => candidate.start === i && candidate !== section)
    if (opening) {
      section = opening
      pass = 1
      ending = section.endings.find((candidate) => candidate.first === i)
      if (ending && !ending.numbers.includes(pass)) {
        i = ending.last + 1
        continue
      }
    }
    order.push({ measure: i, pass })
    if (section?.backs.has(i) && pass < section.total) {
      pass++
      i = section.start
      continue
    }
    i++
  }
  return order
}

// ── Positions ──
// score.playOrder: [{ index, measure, pass, label, startBeat, beats, nominalBeats, pickup,
// timeSignature }], startBeat in performance beats. A score made without one plays straight.
const straightOrders = new WeakMap()
export function playOrderOf(score) {
  if (score?.playOrder?.length) return score.playOrder
  const measures = score?.measures || []
  if (!straightOrders.has(measures)) {
    straightOrders.set(measures, measures.map((bar, index) => ({ ...bar, index, measure: index, pass: 1 })))
  }
  return straightOrders.get(measures)
}

// Whether the score plays a measure more than once, or leaves one out.
export function hasRepeats(score) {
  const order = playOrderOf(score)
  return order.length !== (score?.measures?.length || 0) || order.some((entry, i) => entry.measure !== i)
}

// Index of the last entry whose startBeat is at or before beat (0 for a beat before the first).
export function lastStartAt(entries, beat) {
  let low = 0
  let high = entries.length - 1
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (entries[middle].startBeat <= beat) low = middle
    else high = middle - 1
  }
  return low
}

// The play-order index (performance measure) at a performance beat; -1 for a score without measures.
export function playIndexAt(score, beat) {
  const order = playOrderOf(score)
  return order.length ? lastStartAt(order, beat) : -1
}

// Where a performance beat is in the score as printed: { index (the notated measure), pass, beat
// (notated), offset (beats into the measure) }.
export function notatedPosition(score, beat) {
  const order = playOrderOf(score)
  if (!order.length) return { index: -1, pass: 1, beat: 0, offset: 0 }
  const entry = order[lastStartAt(order, beat)]
  const bar = score.measures?.[entry.measure] || entry
  const offset = Math.max(0, Math.min(beat - entry.startBeat, entry.beats))
  return { index: entry.measure, pass: entry.pass, beat: bar.startBeat + offset, offset }
}

// The play-order indices where notated measure `measure` plays, in order.
export function occurrences(score, measure) {
  const found = []
  playOrderOf(score).forEach((entry, i) => {
    if (entry.measure === measure) found.push(i)
  })
  return found
}

// The play-order index a jump to notated measure `measure` lands on, so that a measure tapped on the
// score stays in the pass that plays: with `within` ([from, to] beats, a loop) a pass inside it
// first; then its pass ahead of the performance beat `near` before the music next goes back, however
// far; else its pass nearest `near` (the earlier on a tie). A measure the music never reaches gives
// the next one that plays (else the last).
export function nearestOccurrence(score, measure, near = 0, within = null) {
  const order = playOrderOf(score)
  if (!order.length) return -1
  let found = occurrences(score, measure)
  if (!found.length) {
    const later = order.findIndex((entry) => entry.measure > measure)
    return later < 0 ? order.length - 1 : later
  }
  if (within) {
    const inside = found.filter((i) => order[i].startBeat >= within[0] - 1e-9 && order[i].startBeat < within[1] - 1e-9)
    if (inside.length) found = inside
  }
  // Ahead in the pass that plays, however far: from `near` up to where the music next goes back (a
  // skip past a bracket for other passes goes forward).
  const at = lastStartAt(order, near)
  let end = at
  while (end + 1 < order.length && order[end + 1].measure > order[end].measure) end++
  const ahead = found.find((i) => i >= at && i <= end)
  if (ahead !== undefined) return ahead
  let best = found[0]
  for (const i of found) {
    if (Math.abs(order[i].startBeat - near) < Math.abs(order[best].startBeat - near)) best = i
  }
  return best
}

// The performance beat where that jump lands (see nearestOccurrence).
export function measureStartBeat(score, measure, near = 0, within = null) {
  const i = nearestOccurrence(score, measure, near, within)
  return i < 0 ? 0 : playOrderOf(score)[i].startBeat
}

// The performance span a loop over notated measures first to last plays: [startBeat, endBeat]. It
// starts on a pass of the first, ends on a pass of the last, plays every measure between them that
// the music plays at all, and is the shortest such span (the earliest of equals). So a loop over the
// end of a repeated passage and the measure after it plays them once, from the last pass; a loop
// over a 1st and a 2nd ending plays the repeat between them.
const spans = new WeakMap()
export function loopSpan(score, first, last) {
  const order = playOrderOf(score)
  if (!order.length) return [0, 0]
  const a = Math.min(first, last)
  const b = Math.max(first, last)
  if (!spans.has(order)) spans.set(order, new Map())
  const cache = spans.get(order)
  const key = a + ':' + b
  if (!cache.has(key)) cache.set(key, findSpan(order, a, b))
  return [...cache.get(key)]
}

function findSpan(order, a, b) {
  const end = (i) => order[i].startBeat + order[i].beats
  const wanted = new Set()
  for (const entry of order) if (entry.measure >= a && entry.measure <= b) wanted.add(entry.measure)
  if (!wanted.size) {
    // None of them plays: the next measure that does.
    const next = order.findIndex((entry) => entry.measure > b)
    const i = next < 0 ? order.length - 1 : next
    return [order[i].startBeat, end(i)]
  }
  const low = Math.min(...wanted)
  const high = Math.max(...wanted)
  let best = null
  for (let i = 0; i < order.length; i++) {
    if (order[i].measure !== low) continue
    const seen = new Set()
    for (let j = i; j < order.length; j++) {
      const measure = order[j].measure
      if (measure >= a && measure <= b) seen.add(measure)
      if (measure !== high || seen.size < wanted.size) continue
      if (!best || end(j) - order[i].startBeat < best[1] - best[0] - 1e-9) best = [order[i].startBeat, end(j)]
      break
    }
  }
  if (best) return best
  // They never play in a row: from the first pass of the first to the next pass of the last.
  const from = order.findIndex((entry) => entry.measure === low)
  const to = order.findIndex((entry, i) => i >= from && entry.measure === high)
  return [order[from].startBeat, end(to < 0 ? from : to)]
}

// Marks numbered by notated measure (Sync score's before scores played their repeats) placed in the
// play order: { t, bar } with bar a play-order index, in the same order. Of all the ways to place
// them, the one that passes over the fewest play-order measures between two marks beyond those the
// printed numbers pass over (going back passes over none), then the one that goes back in the play
// order the fewest times, then the earlier pass: so a sync that starts in a later pass, stops partway
// through one, or plays a passage again, stays with the music. A mark that can only be reached by
// passing over measures (the recording skipped ahead, say past a repeat it did not play) has
// jump: true. Marks for measures that never play are dropped.
export function alignToPlayOrder(marks, order) {
  const passes = new Map() // notated measure → its play-order indices
  order.forEach((entry, i) => {
    if (!passes.has(entry.measure)) passes.set(entry.measure, [])
    passes.get(entry.measure).push(i)
  })
  const kept = marks.filter((mark) => passes.has(mark.bar))
  if (!kept.length) return []
  // Play-order measures between indices p and q that the printed step from → to does not pass over.
  // A mark may say how many measures its data had between it and the mark before (gap: a v 2 sync of
  // another play order, where the measures were counted as played); else the printed step says.
  const allowed = (k, from, to) => (Number.isInteger(kept[k]?.gap) ? kept[k].gap : Math.max(0, to - from - 1))
  const skipped = (p, q, from, to, k) => (q <= p ? 0 : Math.max(0, q - p - 1 - allowed(k, from, to)))
  const better = (a, b) => a.over < b.over || (a.over === b.over && a.back < b.back)
  // For each mark, each place it can go: on the best way there, the measures passed over (over), the
  // times the marks go back in the play order (back), and the place of the mark before.
  const steps = [passes.get(kept[0].bar).map((index) => ({ index, over: 0, back: 0, from: -1 }))]
  for (let k = 1; k < kept.length; k++) {
    const before = steps[k - 1]
    steps.push(passes.get(kept[k].bar).map((index) => {
      let best = null
      before.forEach((step, n) => {
        const over = step.over + skipped(step.index, index, kept[k - 1].bar, kept[k].bar, k)
        const way = { index, over, back: step.back + (index <= step.index ? 1 : 0), from: n }
        if (!best || better(way, best)) best = way
      })
      return best
    }))
  }
  let n = 0
  steps.at(-1).forEach((step, m, last) => {
    if (better(step, last[n])) n = m
  })
  const aligned = []
  for (let k = kept.length - 1; k >= 0; k--) {
    aligned[k] = { ...kept[k], bar: steps[k][n].index }
    n = steps[k][n].from
  }
  for (let k = 0; k < aligned.length; k++) {
    if (k > 0 && skipped(aligned[k - 1].bar, aligned[k].bar, kept[k - 1].bar, kept[k].bar, k) > 0) aligned[k].jump = true
    delete aligned[k].gap
  }
  return aligned
}
