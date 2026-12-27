// Keyboard handling of the practice screen as pure helpers; main.js wires them to the page.
//
// actionFor(event, context) reads a key press as one action of the shortcut map, a mix of
// YouTube's and Sibelius's keys: null (the key is not ours), or { id, value?, hint?, repeat }.
// The handler (main.js, its keydown section) calls preventDefault for every action it gets and
// runs it from its table of actions (KEY_ACTIONS), except when the key is held down (event.repeat)
// and the action does not repeat. SHORTCUT_SHEET lists the map for the "?" sheet, and sheetNote
// says why a row of it does not work here. CONTROL_KEYS names the key of each control that has
// one, for its tooltip and aria-keyshortcuts. FocusOrigin follows how focus arrived, which decides
// whether Space presses the focused control or plays.

// ── What a key press is matched by ──────────────────────────────────────────────────────────────
// Letters: the Latin letter typed, or the physical key when the layout types another alphabet (a
// Greek λ is L). Caps Lock never matters; Shift is read from shiftKey, never from the case.
// Digits: the character typed, so AZERTY's Shift digits and the numpad work.
// Symbols: the character typed first, so symbols that other layouts put on other keys work; then
// the US symbol of the key with Shift as pressed. That covers keys typing a symbol the map does
// not use (AZERTY's $ is ], QWERTZ's # is \) and keys typing none (a dead key, or ü where US
// keyboards have "[").

// The US character of the symbol keys the map uses, without and with Shift.
const SYMBOL_CODES = {
  Minus: ["-", "_"],
  Equal: ["=", "+"],
  BracketLeft: ["[", "{"],
  BracketRight: ["]", "}"],
  Backslash: ["\\", "|"],
  Comma: [",", "<"],
  Period: [".", ">"],
  Slash: ["/", "?"],
};

// Named keys ("ArrowLeft", "F1") as opposed to a typed character. "Dead" and "Unidentified" name
// keys whose character the browser cannot tell: those go by their physical key instead.
const NAMED_KEY = /^[A-Z][A-Za-z0-9]+$/;
const NO_CHARACTER = new Set(["Dead", "Unidentified"]);
const ASCII = /^[\x20-\x7e]$/;

const altGraph = (event) => {
  try {
    return Boolean(event.getModifierState?.("AltGraph"));
  } catch {
    return false;
  }
};

// The chords a key press may stand for, most specific first: "a", "shift+r", "ctrl+o", "[",
// "ctrl+ArrowLeft", "shift+ArrowLeft" …
function chordsFor(event) {
  const key = typeof event.key === "string" ? event.key : "";
  const code = typeof event.code === "string" ? event.code : "";
  const shift = Boolean(event.shiftKey);
  // Windows reports AltGr as Ctrl+Alt: a key typed with AltGr (or Option on a Mac) is a character,
  // never a Ctrl chord. That is how most European layouts type [ ] \ { }.
  const third = Boolean(event.altKey) || altGraph(event);
  const command = !third && Boolean(event.ctrlKey || event.metaKey);
  const ctrl = command ? "ctrl+" : "";

  if (NAMED_KEY.test(key) && !NO_CHARACTER.has(key)) {
    return third ? [] : [ctrl + (shift ? "shift+" : "") + key];
  }
  const char = [...key].length === 1 ? key : "";
  const ascii = ASCII.test(char);
  const latin = /^[a-z]$/i.test(char) ? char.toLowerCase() : "";
  const digit = /^[0-9]$/.test(char);
  // With AltGr or Option only the symbols count: AltGr+8 types "[" on a German keyboard.
  if (third) return char && char !== " " && !latin && !digit ? [char] : [];

  const codeLetter = /^Key([A-Z])$/.exec(code)?.[1].toLowerCase() || "";
  const codeSymbol = SYMBOL_CODES[code]?.[shift ? 1 : 0] || "";
  const letter = latin || (!ascii && codeLetter);
  const chords = [];
  if (letter) {
    chords.push(ctrl + (shift ? "shift+" : "") + letter);
  } else {
    if (ascii) chords.push(ctrl + char);
    if (codeSymbol && !digit && codeSymbol !== char) chords.push(ctrl + codeSymbol);
  }
  // Ctrl+1 on an AZERTY keyboard arrives as Ctrl+& (Shift types its digits): the key decides.
  const codeDigit = /^(?:Digit|Numpad)([0-9])$/.exec(code)?.[1];
  if (command && codeDigit && !digit) chords.push(ctrl + codeDigit);
  return chords;
}

// ── The map ─────────────────────────────────────────────────────────────────────────────────────
const isTimeSource = (ctx) => ctx.source === "youtube" || ctx.source === "recording";
// Left and Right step measures on Sounds and on a focused measure; on YouTube and Recording they
// jump 5 s, synced or not (Ctrl+Left and Ctrl+Right are their measure keys).
const stepsMeasures = (ctx) => ctx.onMeasure || !isTimeSource(ctx);
const home = (ctx) => (ctx.loopOn ? "go-loop-start" : "go-start");
// Ctrl+arrows are measures on every source. Unsynced, YouTube and Recording jump 5 s instead and
// the handler shows once that Sync score makes them measures (no score, no Sync score: no hint).
const ctrlArrow = (measure, seek) => (ctx) =>
  stepsMeasures(ctx) || ctx.synced
    ? measure
    : { id: seek, hint: ctx.hasScore ? "sync-score" : undefined };

const BINDINGS = new Map([
  // Playback
  [" ", "play-pause"],
  ["k", "play-pause"],
  ["p", "play-from-start"],
  ["Escape", (ctx) => (ctx.syncing ? "sync-done" : "close-or-stop")],
  // Moving around
  ["ArrowLeft", (ctx) => (stepsMeasures(ctx) ? "measure-prev" : "seek-back-5")],
  ["ArrowRight", (ctx) => (stepsMeasures(ctx) ? "measure-next" : "seek-forward-5")],
  ["ctrl+ArrowLeft", ctrlArrow("measure-prev", "seek-back-5")],
  ["ctrl+ArrowRight", ctrlArrow("measure-next", "seek-forward-5")],
  ["shift+ArrowLeft", (ctx) => (isTimeSource(ctx) ? "seek-back-1" : "beat-prev")],
  ["shift+ArrowRight", (ctx) => (isTimeSource(ctx) ? "seek-forward-1" : "beat-next")],
  ["j", "seek-back-10"],
  ["l", "seek-forward-10"],
  [",", (ctx) => (isTimeSource(ctx) ? "frame-prev" : "note-prev")],
  [".", (ctx) => (isTimeSource(ctx) ? "frame-next" : "note-next")],
  ["Home", (ctx) => (ctx.onMeasure ? "measure-first" : home(ctx))],
  ["End", (ctx) => (ctx.onMeasure ? "measure-last" : "go-end")],
  ["ctrl+[", home],
  ["ctrl+]", "go-end"],
  ...Array.from({ length: 10 }, (_, n) => [String(n), { id: "jump-to-percent", value: n * 10 }]),
  // Loop
  ["a", "loop-start-here"],
  ["b", "loop-end-here"],
  ["r", "loop-toggle"],
  ["shift+r", "loop-clear"],
  ["z", "loop-zoom-toggle"],
  ["s", "trainer-toggle"],
  // Speed and key
  ["-", "slower"],
  ["+", "faster"],
  ["=", "faster"],
  ["<", "slower-5pct"],
  [">", "faster-5pct"],
  ["n", "speed-normal"],
  ["[", "key-down"],
  ["]", "key-up"],
  ["{", "cents-down"],
  ["}", "cents-up"],
  ["\\", "key-reset"],
  // Sound
  ["ArrowUp", (ctx) => (ctx.onMeasure ? "measure-above" : "volume-up")],
  ["ArrowDown", (ctx) => (ctx.onMeasure ? "measure-below" : "volume-down")],
  ["m", "metronome-toggle"],
  ["c", "count-in-toggle"],
  ["shift+m", "mute-toggle"],
  ["ctrl+1", "source-synth"],
  ["ctrl+2", "source-youtube"],
  ["ctrl+3", "source-recording"],
  // View and tools
  ["f", "focus-toggle"],
  ["i", "instrument-view-toggle"],
  ["v", "video-toggle"],
  ["t", (ctx) => (ctx.syncing ? "sync-tap" : "tuner")],
  ["shift+t", "tab-cycle"],
  ["x", "mixer"],
  ["ctrl+=", "zoom-in"],
  ["ctrl++", "zoom-in"],
  ["ctrl+-", "zoom-out"],
  ["ctrl+0", "zoom-reset"],
  ["/", "library-search"],
  ["y", "youtube-find"],
  ["?", "shortcuts-help"],
  ["F1", "shortcuts-help"],
  // Files
  ["ctrl+o", "open-file"],
  ["ctrl+p", "print"],
  // While syncing
  ["Enter", (ctx) => (ctx.syncing ? "sync-tap" : null)],
  ["Backspace", (ctx) => (ctx.syncing ? "sync-undo" : null)],
]);

// A held key repeats seeks, steps, speed, key, cents, volume and zoom; everything else (toggles
// above all) acts once per press.
const REPEATING = new Set([
  "measure-prev",
  "measure-next",
  "measure-above",
  "measure-below",
  "beat-prev",
  "beat-next",
  "seek-back-1",
  "seek-forward-1",
  "seek-back-5",
  "seek-forward-5",
  "seek-back-10",
  "seek-forward-10",
  "note-prev",
  "note-next",
  "frame-prev",
  "frame-next",
  "slower",
  "faster",
  "slower-5pct",
  "faster-5pct",
  "key-down",
  "key-up",
  "cents-down",
  "cents-up",
  "volume-up",
  "volume-down",
  "zoom-in",
  "zoom-out",
]);

// On the timeline slider Up and Down step like Right and Left (Up raises a slider's value, so it
// goes forward), with Shift and Ctrl as well.
const TIMELINE_ARROWS = { ArrowUp: "ArrowRight", ArrowDown: "ArrowLeft" };

const DEFAULT_CONTEXT = {
  source: "synth", // "synth" (Sounds) | "youtube" | "recording"
  hasScore: true,
  synced: false, // the score follows YouTube or Recording (Sync score done)
  syncing: false, // tapping downbeats for Sync score
  onTimeline: false, // the key went to the timeline slider
  onMeasure: false, // the key went to a focused measure of the score
  loopOn: false,
  fineTuned: false, // YouTube or the Recording has a fine tune that \ would set to 0 (key hints)
  dialogOpen: false, // a modal dialog
  guideOpen: false, // the dialog shows the Practice guide, whose link to the sheet names ? and F1
  libraryOpen: false,
  strayDropdown: false, // the target is a dropdown that kept focus after a mouse press
  // The focused element was reached with the keyboard (FocusOrigin.keyboardFocus); false after a
  // mouse or touch press. Unknown, a focused control keeps Space as browsers do.
  keyboardFocus: true,
};

// The action a key press stands for, ignoring where it went.
function lookup(event, ctx) {
  for (let chord of chordsFor(event)) {
    if (ctx.onTimeline && !ctx.onMeasure) {
      chord = chord.replace(/Arrow(Up|Down)$/, (name) => TIMELINE_ARROWS[name]);
    }
    const binding = BINDINGS.get(chord);
    if (binding === undefined) continue;
    const resolved = typeof binding === "function" ? binding(ctx) : binding;
    if (!resolved) return null;
    const action = typeof resolved === "string" ? { id: resolved } : { ...resolved };
    if (action.hint === undefined) delete action.hint;
    action.repeat = REPEATING.has(action.id);
    return action;
  }
  return null;
}

// ── Where the key went ──────────────────────────────────────────────────────────────────────────
// Controls that Space and Enter press.
const PRESSABLE =
  'button, summary, [role="button"], [role="switch"], [role="checkbox"], [role="radio"], ' +
  '[role="menuitem"], [role="tab"], [role="option"]';
// Sliders and the score's loop handles (buttons only to be focusable) are dragged or moved with
// the arrows, never pressed: Space plays there, as on a focused measure.
const NOTHING_TO_PRESS = '[role="slider"], .loop-handle';

const pressable = (target) => {
  const control = target?.closest?.(PRESSABLE);
  return control && !control.matches?.(NOTHING_TO_PRESS) ? control : null;
};

// Whether Space should press the focused control instead of playing: a control reached with the
// keyboard keeps Space; after a mouse or touch press Space plays or pauses. keyboardFocus: how
// the control was reached (FocusOrigin.keyboardFocus).
export function spaceBelongsTo(target, keyboardFocus = true) {
  return Boolean(pressable(target)) && keyboardFocus;
}

// How focus arrived, for spaceBelongsTo. :focus-visible cannot tell in a keydown handler: Chromium
// (Electron and Android's WebView) makes the focused element match it as soon as any key is
// pressed, so a button focused by a click would always keep Space. It is decided when focus moves
// instead, from the input that came last: a key (Tab, or Esc closing a popover that hands focus
// back to its opener) or a pointer press (mouse, pen or touch). A pointer press also hands the
// element that keeps focus to the mouse: after a click, Space plays.
export class FocusOrigin {
  constructor() {
    this.pointer = false; // the last input was a pointer press
    this.element = null; // the element focus last moved to
    this.keyboard = true; // whether that element was reached with the keyboard
  }

  pointerDown() {
    this.pointer = true;
    this.keyboard = false;
  }

  keyDown() {
    this.pointer = false;
  }

  // Focus moved to element. The same element again (the window coming back to the front) keeps
  // how it was reached.
  focusIn(element) {
    if (element === this.element) return;
    this.element = element;
    this.keyboard = !this.pointer;
  }

  // ctx.keyboardFocus for a key pressed on target: whether target was reached with the keyboard.
  keyboardFocus(target) {
    return target === this.element ? this.keyboard : !this.pointer;
  }

  // Follows a document's inputs and focus moves, in the capture phase so that events stopped on
  // the way still count. Returns a function that stops following.
  watch(document) {
    const listeners = [
      ["pointerdown", () => this.pointerDown()],
      ["keydown", () => this.keyDown()],
      ["focusin", (event) => this.focusIn(event.target)],
    ];
    for (const [type, listener] of listeners) document.addEventListener(type, listener, true);
    return () => {
      for (const [type, listener] of listeners) document.removeEventListener(type, listener, true);
    };
  }
}

// While syncing, Enter taps a downbeat, except on a control or link that Enter presses.
const enterBelongsTo = (target) => Boolean(pressable(target) || target?.closest?.("a[href]"));

// The keys a dropdown that kept focus after a mouse press still chooses with.
const DROPDOWN_KEYS = new Set(["ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]);

function keptByTarget(event, ctx, action) {
  const target = event.target;
  const key = typeof event.key === "string" ? event.key : "";
  const dropdown = target?.tagName === "SELECT";
  // While syncing a dropdown keeps none of the sync keys (T, Enter, Backspace, Esc), reached with
  // Tab or not: the sync bar's "Esc when done" holds with focus on the Key menu too.
  if (dropdown && ctx.syncing && action.id.startsWith("sync-")) return false;
  if (ctx.strayDropdown && dropdown) return DROPDOWN_KEYS.has(key);
  if (ownsKeys(target, key, ctx.onTimeline ? target : null)) return true;
  // A focused measure has nothing to press: Space plays there.
  if (key === " ") return !ctx.onMeasure && spaceBelongsTo(target, ctx.keyboardFocus);
  if (key === "Enter") return enterBelongsTo(target);
  return false;
}

// The action a key press stands for in this context, or null when the key is not ours: typing in
// a field, IME composition, a modal dialog or the library, Space on a control reached with the
// keyboard.
// context: see DEFAULT_CONTEXT. Open and Print come back everywhere, even in a dialog, so the
// browser's own Open and Print (of the app's screen) never run; the handler runs them only when
// no dialog is open.
export function actionFor(event, context = {}) {
  if (!event || event.isComposing || event.key === "Process" || event.keyCode === 229) return null;
  const ctx = { ...DEFAULT_CONTEXT, ...context };
  const action = lookup(event, ctx);
  if (!action) return null;
  if (action.id === "open-file" || action.id === "print") return action;
  // In the Practice guide ? and F1 open the sheet in its place, as its link says.
  const guide = ctx.guideOpen && action.id === "shortcuts-help";
  if ((ctx.dialogOpen && !guide) || ctx.libraryOpen || keptByTarget(event, ctx, action)) return null;
  return action;
}

// ── The "?" sheet ───────────────────────────────────────────────────────────────────────────────
// Groups of rows: keys (alternatives, one <kbd> each), a short label, the actions the row stands
// for, and needs: what the row needs to work (sheetNote says why it does not, here).
export const SHORTCUT_SHEET = [
  {
    group: "Playback",
    rows: [
      { keys: ["Space", "K"], label: "Play or pause", actions: ["play-pause"] },
      { keys: ["P"], label: "Play from the start point", actions: ["play-from-start"] },
      {
        keys: ["Esc"],
        label: "Close, leave focus mode, or stop",
        actions: ["close-or-stop"],
        needs: "stop",
      },
    ],
  },
  {
    group: "Moving around",
    rows: [
      {
        keys: ["← / →"],
        label: "Previous or next measure (5 s on YouTube and Recording)",
        actions: ["measure-prev", "measure-next", "seek-back-5", "seek-forward-5"],
      },
      {
        keys: ["Ctrl + ← / →"],
        label: "Previous or next measure (YouTube and Recording: after Sync score)",
        actions: ["measure-prev", "measure-next"],
        needs: "measures",
      },
      {
        keys: ["Shift + ← / →"],
        label: "Previous or next beat (1 s on YouTube and Recording)",
        actions: ["beat-prev", "beat-next", "seek-back-1", "seek-forward-1"],
      },
      {
        keys: ["J / L"],
        label: "Back or forward 10 s",
        actions: ["seek-back-10", "seek-forward-10"],
      },
      {
        keys: [", / ."],
        label: "Previous or next note (1/30 s on YouTube and Recording)",
        actions: ["note-prev", "note-next", "frame-prev", "frame-next"],
      },
      {
        keys: ["Home / End", "Ctrl + [ / ]"],
        label: "Start or end (Home: the loop start while looping)",
        actions: ["go-start", "go-loop-start", "go-end"],
      },
      { keys: ["0 – 9"], label: "Jump to 0% to 90%", actions: ["jump-to-percent"] },
      {
        keys: ["↑ / ↓"],
        label: "Line above or below, after Tab to a measure (Home / End: first or last)",
        actions: ["measure-above", "measure-below", "measure-first", "measure-last"],
        needs: "score",
      },
    ],
  },
  {
    group: "Loop",
    rows: [
      { keys: ["A"], label: "Loop start here", actions: ["loop-start-here"] },
      { keys: ["B"], label: "Loop end here, and loop", actions: ["loop-end-here"] },
      { keys: ["R"], label: "Loop on or off", actions: ["loop-toggle"] },
      { keys: ["Shift + R"], label: "Clear the loop", actions: ["loop-clear"] },
      {
        keys: ["Z"],
        label: "Zoom the timeline to the loop",
        actions: ["loop-zoom-toggle"],
        needs: "time",
      },
      { keys: ["S"], label: "Speed trainer on or off", actions: ["trainer-toggle"] },
    ],
  },
  {
    group: "Speed and key",
    rows: [
      {
        keys: ["− / +"],
        label: "Slower or faster (1 BPM, or 5% on YouTube and Recording)",
        actions: ["slower", "faster"],
      },
      { keys: ["< / >"], label: "5% slower or faster", actions: ["slower-5pct", "faster-5pct"] },
      { keys: ["N"], label: "Normal speed", actions: ["speed-normal"] },
      {
        keys: ["[ / ]"],
        label: "Key down or up a semitone",
        actions: ["key-down", "key-up"],
        needs: "key",
      },
      {
        keys: ["Shift + [ / ]"],
        label: "Fine tune 5 cents down or up",
        actions: ["cents-down", "cents-up"],
        needs: "cents",
      },
      { keys: ["\\"], label: "Original key", actions: ["key-reset"], needs: "key" },
    ],
  },
  {
    group: "Sound",
    rows: [
      { keys: ["↑ / ↓"], label: "Volume up or down", actions: ["volume-up", "volume-down"] },
      {
        keys: ["M"],
        label: "Metronome on or off",
        actions: ["metronome-toggle"],
        needs: "sounds",
      },
      { keys: ["C"], label: "Count-in on or off", actions: ["count-in-toggle"], needs: "sounds" },
      { keys: ["Shift + M"], label: "Mute or unmute", actions: ["mute-toggle"] },
      {
        keys: ["Ctrl + 1 / 2 / 3"],
        label: "Sounds, YouTube or Recording",
        actions: ["source-synth", "source-youtube", "source-recording"],
        needs: "score",
      },
    ],
  },
  {
    group: "View and tools",
    rows: [
      { keys: ["F"], label: "Focus mode on or off", actions: ["focus-toggle"] },
      {
        keys: ["I"],
        label: "Instrument view on or off",
        actions: ["instrument-view-toggle"],
        needs: "score",
      },
      { keys: ["V"], label: "Show or hide the video", actions: ["video-toggle"], needs: "video" },
      { keys: ["T"], label: "Tuner", actions: ["tuner"], needs: "tuner" },
      {
        keys: ["Shift + T"],
        label: "TAB: off, 4-course, 3-course",
        actions: ["tab-cycle"],
        needs: "tab",
      },
      { keys: ["X"], label: "Part sounds", actions: ["mixer"], needs: "score" },
      {
        keys: ["Ctrl + = / − / 0"],
        label: "Zoom the score in, out or to 100%",
        actions: ["zoom-in", "zoom-out", "zoom-reset"],
        needs: "score",
      },
      { keys: ["/"], label: "Search the library", actions: ["library-search"] },
      { keys: ["Y"], label: "Find a YouTube recording", actions: ["youtube-find"] },
      { keys: ["?", "F1"], label: "Keyboard shortcuts", actions: ["shortcuts-help"] },
    ],
  },
  {
    group: "Files",
    rows: [
      { keys: ["Ctrl + O"], label: "Open a score or an audio file", actions: ["open-file"] },
      {
        keys: ["Ctrl + P"],
        label: "Print or save as PDF",
        actions: ["print"],
        needs: "score",
      },
    ],
  },
  {
    group: "While syncing",
    rows: [
      { keys: ["T", "Enter"], label: "Tap a downbeat", actions: ["sync-tap"], needs: "sync" },
      { keys: ["Backspace"], label: "Undo the last tap", actions: ["sync-undo"], needs: "sync" },
      { keys: ["Esc"], label: "Finish syncing", actions: ["sync-done"], needs: "sync" },
    ],
  },
];

// Why a row of the sheet does not work here, in a few words, or "" when it does. needs: the row's
// needs. context: as for actionFor (source, hasScore, synced, syncing), plus what the open media
// allows: key (false: the key cannot change, a session where the audio cannot change key), cents
// (false: no fine tune now) and tab (false: no TAB). Unknown, they count as available. keyWhy and
// centsWhy: the app's reason when key or cents is false, as their keys' toasts say it ("Choose a
// YouTube recording first."); its first sentence is the note.
export function sheetNote(needs, context = {}) {
  const ctx = { ...DEFAULT_CONTEXT, ...context };
  const time = isTimeSource(ctx);
  switch (needs) {
    case "stop":
      return ctx.syncing ? "Finishes syncing" : "";
    case "tuner":
      return ctx.syncing ? "Taps a downbeat" : "";
    case "score":
      return ctx.hasScore ? "" : "Needs sheet music";
    case "sounds":
      return !ctx.hasScore ? "Needs sheet music" : time ? "Sounds only" : "";
    case "time":
      return time ? "" : "YouTube and Recording only";
    case "video":
      return !ctx.hasScore ? "Needs sheet music" : ctx.source === "youtube" ? "" : "YouTube only";
    case "measures":
      if (!ctx.hasScore) return "5 s without sheet music";
      return time && !ctx.synced ? "5 s until Sync score" : "";
    case "sync":
      return !ctx.hasScore ? "Needs sheet music" : time ? "" : "YouTube and Recording only";
    case "tab":
      return !ctx.hasScore || ctx.tab === false ? "Needs sheet music" : "";
    case "key":
      return ctx.key === false ? reasonNote(ctx.keyWhy) : "";
    case "cents":
      if (!time) return "YouTube and Recording only";
      return ctx.cents === false ? reasonNote(ctx.centsWhy) : "";
    default:
      return "";
  }
}

// The first sentence of a reason, without its full stop, as the sheet's other notes are written.
function reasonNote(reason) {
  const first = String(reason || "").trim().split(/(?<=[.!?])\s+/)[0];
  return first.replace(/\.$/, "") || "Not available here";
}

// ── Key hints on the controls ───────────────────────────────────────────────────────────────────
// The key of each control that has one: its tooltip names it ("Clear the loop (Shift+R)") and
// aria-keyshortcuts gives it to assistive technology (src/practice/ui/key-hints.js applies them).
// control: the element's id, or a selector; hint(ctx): { keys, aria, action } for a context (as
// for sheetNote), or null where the control has no key there. keys: as the tooltip shows it;
// aria: the aria-keyshortcuts value, "" for a key that does not press the control itself (the
// volume's arrows, Shift+[ and ] beside Tone, \ on the key's "0", which also sets the fine tune to
// 0: the tooltip names them only, and the 0's tooltip names \ only while there is no fine tune for
// it to set to 0, ctx.fineTuned); action: what the key does, for the tests. Ctrl reads Cmd, and
// Control Meta, on a Mac (keyHint).
const hint = (keys, aria, action) => ({ keys, aria, action });
const withScore = (keys, aria, action) => (ctx) => (ctx.hasScore ? hint(keys, aria, action) : null);
// Previous and Next: ← and → on Sounds and without sheet music; with a score on YouTube and
// Recording their measure steps are Ctrl+← and Ctrl+→ once synced (← and → jump 5 s there, and
// before Sync score so do Ctrl+← and Ctrl+→, while the buttons say to sync first).
const stepHint = (arrow, name, measure, seek) => (ctx) => {
  if (!ctx.hasScore) return hint(arrow, name, seek);
  if (!isTimeSource(ctx)) return hint(arrow, name, measure);
  return ctx.synced ? hint("Ctrl+" + arrow, "Control+" + name, measure) : null;
};
// The metronome and the count-in: on Sounds (elsewhere they are off, and say why).
const soundsHint = (keys, action) => (ctx) =>
  ctx.hasScore && !isTimeSource(ctx) ? hint(keys, keys, action) : null;

export const CONTROL_KEYS = [
  { control: "play", hint: () => hint("Space", "Space K", "play-pause") },
  { control: "previous", hint: stepHint("←", "ArrowLeft", "measure-prev", "seek-back-5") },
  { control: "next", hint: stepHint("→", "ArrowRight", "measure-next", "seek-forward-5") },
  { control: "volume-btn", hint: () => hint("↑ / ↓", "", "volume-up") },
  { control: "mute", hint: () => hint("Shift+M", "Shift+M", "mute-toggle") },
  { control: "focus-exit", hint: () => hint("Esc", "Escape F", "focus-toggle") },
  { control: "slower", hint: () => hint("−", "-", "slower") },
  { control: "faster", hint: () => hint("+", "Plus", "faster") },
  { control: '[data-speed="100"]', hint: () => hint("N", "N", "speed-normal") },
  { control: "trainer-btn", hint: () => hint("S", "", "trainer-toggle") },
  { control: "trainer-switch", hint: () => hint("S", "S", "trainer-toggle") },
  { control: "loop-toggle", hint: () => hint("R", "R", "loop-toggle") },
  { control: "loop-clear", hint: () => hint("Shift+R", "Shift+R", "loop-clear") },
  { control: "wave-zoom", hint: () => hint("Z", "Z", "loop-zoom-toggle") },
  { control: "metro-toggle", hint: soundsHint("M", "metronome-toggle") },
  { control: "countin-toggle", hint: soundsHint("C", "count-in-toggle") },
  { control: "transpose-down", hint: () => hint("[", "[", "key-down") },
  { control: "transpose-up", hint: () => hint("]", "]", "key-up") },
  { control: "transpose-reset", hint: (ctx) => (ctx.fineTuned ? null : hint("\\", "", "key-reset")) },
  {
    control: "tone-btn",
    hint: (ctx) =>
      isTimeSource(ctx) && ctx.cents !== false ? hint("Shift+[ / ]", "", "cents-up") : null,
  },
  { control: "source-synth", hint: withScore("Ctrl+1", "Control+1", "source-synth") },
  { control: "source-youtube", hint: withScore("Ctrl+2", "Control+2", "source-youtube") },
  { control: "source-recording", hint: withScore("Ctrl+3", "Control+3", "source-recording") },
  {
    control: "inst-view",
    hint: withScore("I", "I", "instrument-view-toggle"),
    titleOn: ".select-wrap", // the dropdown's tooltip is its wrapper's
  },
  {
    control: "tab-toggle",
    hint: (ctx) =>
      ctx.hasScore && ctx.tab !== false ? hint("Shift+T", "Shift+T", "tab-cycle") : null,
  },
  { control: "zoom-out", hint: withScore("Ctrl+−", "Control+-", "zoom-out") },
  { control: "zoom-in", hint: withScore("Ctrl+=", "Control+=", "zoom-in") },
  { control: "zoom", hint: withScore("Ctrl+0", "Control+0", "zoom-reset") },
  { control: "focus", hint: () => hint("F", "F", "focus-toggle") },
  // While syncing T taps a downbeat (the sync bar's Tap names it).
  { control: "tuner-btn", hint: (ctx) => (ctx.syncing ? null : hint("T", "T", "tuner")) },
  { control: "print-btn", hint: withScore("Ctrl+P", "Control+P", "print") },
  { control: "mixer", hint: withScore("X", "X", "mixer") },
  // On the phone's top bar Open opens the New song chooser instead (narrowTop).
  {
    control: "open",
    hint: (ctx) => (ctx.narrowTop ? null : hint("Ctrl+O", "Control+O", "open-file")),
  },
  { control: "nav-library", hint: () => hint("/", "/", "library-search") },
  { control: "yt-pick", hint: () => hint("Y", "Y", "youtube-find") },
  // The sync bar's buttons, whose tooltips name their keys already.
  { control: "sync-tap", hint: () => hint("T or Enter", "T Enter", "sync-tap") },
  { control: "sync-undo", hint: () => hint("Backspace", "Backspace", "sync-undo") },
  { control: "sync-done", hint: () => hint("Esc", "Escape", "sync-done") },
];

// A control's key in a context, for a Mac (mac: Cmd and Meta for Ctrl and Control) or not; null
// when it has none there.
export function keyHint(entry, context = {}) {
  const found = entry?.hint?.({ ...DEFAULT_CONTEXT, ...context }) ?? null;
  if (!found) return null;
  const { mac = false } = context;
  return { ...found, keys: platformKeys(found.keys, mac), aria: platformAria(found.aria, mac) };
}

// "Ctrl + O" as a Mac shows it ("Cmd + O"), for the sheet and the tooltips.
export const platformKeys = (keys, mac = false) =>
  mac ? String(keys).replace(/\bCtrl\b/g, "Cmd") : String(keys);
const platformAria = (aria, mac = false) =>
  mac ? String(aria).replace(/\bControl\b/g, "Meta") : String(aria);

// The keys a slider moves itself with.
const SLIDER_KEYS = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);

// Whether a key pressed on an element belongs to that element rather than to the shortcuts. Text
// and number fields, dropdowns and checkboxes keep every key. A slider (a range input, or a
// role=slider element such as a loop handle) keeps only its navigation keys, so Space and the
// letter shortcuts still work on it, and the timeline (the element passed as timeline) gives its
// arrow keys to the measure steps: a whole measure per press instead of the slider's own
// 0.01-beat step.
export function ownsKeys(element, key = "", timeline = null) {
  if (!element || element.nodeType !== 1) return false;
  if (element.isContentEditable) return true;
  const tag = element.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT" && String(element.type).toLowerCase() !== "range") return true;
  if (tag !== "INPUT" && element.getAttribute?.("role") !== "slider") return false;
  if (!SLIDER_KEYS.has(key)) return false;
  return !(element === timeline && key.startsWith("Arrow"));
}

// The measure straight above (direction -1) or below (direction 1) a measure, in the neighbouring
// system of the engraving. regions[i] = { index, x, width, top, height } (gaps allowed). Returns the
// same index from the first or last system.
export function systemNeighbour(regions, index, direction) {
  const here = regions[index];
  if (!here) return index;
  const middle = here.top + here.height / 2;
  const others = regions.filter(
    (r) => r && (direction > 0 ? r.top > middle : r.top + r.height < middle),
  );
  if (!others.length) return index;
  const bottom = (r) => r.top + r.height;
  const nearest = others.reduce((a, b) =>
    direction > 0 ? (b.top < a.top ? b : a) : bottom(b) > bottom(a) ? b : a,
  );
  // The nearest system: every measure overlapping the nearest one vertically.
  const row = others.filter((r) => r.top < bottom(nearest) && bottom(r) > nearest.top);
  const centre = here.x + here.width / 2;
  const gap = (r) => Math.abs(r.x + r.width / 2 - centre);
  return row.reduce((a, b) => (gap(b) < gap(a) ? b : a)).index;
}
