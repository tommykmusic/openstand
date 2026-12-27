import {
  AudioLines,
  LibraryBig,
  FolderOpen,
  CircleHelp,
  Music2,
  FileMusic,
  SlidersHorizontal,
  Settings2,
  Gauge,
  Repeat2,
  Metronome,
  Guitar,
  SkipBack,
  SkipForward,
  Scan,
  Headphones,
  Keyboard,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Volume2,
  VolumeX,
  Play,
  Pause,
  Minus,
  Plus,
  X,
  RotateCcw,
  Drum,
  Piano,
  Search,
  Printer,
  Mic,
  Video,
  Radio,
  ExternalLink,
  RefreshCw,
  Timer,
  KeyRound,
  Ellipsis,
  Volume1,
  Minimize2,
  Maximize2,
  ListVideo,
  FileVolume2,
  TrendingUp,
  ZoomIn,
  ZoomOut,
  Eye,
  EyeOff,
  Settings,
  MonitorSmartphone,
  Sun,
  Moon,
} from "lucide";

const symbols = {
  AudioLines,
  LibraryBig,
  FolderOpen,
  CircleHelp,
  Music2,
  FileMusic,
  SlidersHorizontal,
  Settings2,
  Gauge,
  Repeat2,
  Metronome,
  Guitar,
  SkipBack,
  SkipForward,
  Scan,
  Headphones,
  Keyboard,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Volume2,
  VolumeX,
  Play,
  Pause,
  Minus,
  Plus,
  X,
  RotateCcw,
  Drum,
  Piano,
  Search,
  Printer,
  Mic,
  Video,
  Radio,
  ExternalLink,
  RefreshCw,
  Timer,
  KeyRound,
  Ellipsis,
  Volume1,
  Minimize2,
  Maximize2,
  ListVideo,
  FileVolume2,
  TrendingUp,
  ZoomIn,
  ZoomOut,
  Eye,
  EyeOff,
  Settings,
  MonitorSmartphone,
  Sun,
  Moon,
};

export function icon(name, size = 18) {
  const shapes = symbols[name]
    .map(
      ([tag, attrs]) =>
        "<" +
        tag +
        " " +
        Object.entries(attrs)
          .map(([key, val]) => key + '="' + val + '"')
          .join(" ") +
        "/>",
    )
    .join("");
  return (
    '<svg aria-hidden="true" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
    shapes +
    "</svg>"
  );
}

const button = (id, name, label) =>
  `<button type="button" id="${id}" class="icon-button" title="${label}" aria-label="${label}">${icon(name)}</button>`;

export const instruments = {
  bouzouki: "Bouzouki",
  accordion: "Accordion",
  vocal: "Vocal",
  piano: "Piano",
  guitar: "Guitar",
  violin: "Violin",
  bass: "Bass",
  drums: "Drums",
};

export const layout = `
<div class="app-shell">
  <a href="#play" id="skip-to-controls" class="skip-link no-print">Skip to practice controls</a>
  <header class="topbar no-print">
    <div class="topbar-left">
      <button type="button" id="nav-room" class="brand-btn" title="Practice view" aria-label="OpenStand: practice view">
        <img src="./openstand.svg" srcset="./openstand-smooth.svg 2x" width="28" height="28" alt="">
        <span class="brand-name">OpenStand</span>
      </button>
      <span class="nav-divider"></span>
      <div class="piece-summary" id="piece-summary">
        <button type="button" id="piece-summary-open" class="piece-summary-open" aria-labelledby="song piece-summary-action" title="Choose another score"></button>
        <span id="piece-summary-action" hidden>Choose another score</span>
        <div class="piece-title-row">
          <h1 id="song">Aegean Morning</h1>
          <span class="demo-tag" id="demo-tag">Demo</span>
        </div>
        <div class="metadata">
          <span id="ensemble">Bouzouki &amp; Bass</span>
          <i></i>
          <span id="key">D minor</span>
          <i></i>
          <span id="meter">4/4</span>
          <i></i>
          <span id="measure-count">16 bars</span>
        </div>
      </div>
    </div>
    <div class="topbar-actions">
      <button type="button" id="new-song" class="tool-pill" title="Practice a new song" aria-label="Practice a new song">
        ${icon("Plus", 16)}<span>New song</span>
      </button>
      <button type="button" id="nav-library" class="tool-pill" aria-label="Browse score library">
        ${icon("LibraryBig", 16)}<span>Library</span>
      </button>
      <button type="button" id="open" class="tool-pill primary-pill" aria-label="Open score or audio file">
        ${icon("FolderOpen", 16)}<span>Open</span>
      </button>
      <button type="button" id="more-btn" class="icon-button more-btn" popovertarget="topbar-more" title="More: tuner, print, part sounds, settings, guide" aria-label="More tools">${icon("Ellipsis")}</button>
      <div id="topbar-more" class="topbar-more" popover>
        <button type="button" id="tuner-btn" class="tool-pill" title="Instrument tuner" aria-label="Open built-in tuner">
          ${icon("Mic", 16)}<span>Tuner</span>
        </button>
        <button type="button" id="print-btn" class="tool-pill" title="Print or save score as PDF" aria-label="Print or save score as PDF">
          ${icon("Printer", 16)}<span>Print / PDF</span>
        </button>
        <button type="button" id="mixer" class="icon-button" title="Part sounds and vocal settings" aria-label="Part sounds and vocal settings">${icon("Settings2")}<span class="more-label">Part sounds</span></button>
        <button type="button" id="settings-btn" class="icon-button" title="Settings" aria-label="Settings">${icon("Settings")}<span class="more-label">Settings</span></button>
        <button type="button" id="help" class="icon-button" title="Practice guide and shortcuts" aria-label="Practice guide and shortcuts">${icon("CircleHelp")}<span class="more-label">Practice guide</span></button>
      </div>
    </div>
  </header>

  <main id="room" class="studio-stage">
    <section class="score-panel" id="score-panel" aria-label="Sheet music">
      <div class="score-bar no-print">
        <span class="score-hint" id="status">Ready · Tap a measure to jump, double-tap or drag handles to loop</span>
        <div class="score-tools">
          ${button("zoom-out", "Minus", "Zoom out")}
          <button type="button" id="zoom" class="zoom-level" title="Reset zoom to 100%" aria-label="100% zoom. Reset to 100%">100%</button>
          ${button("zoom-in", "Plus", "Zoom in")}
          <span class="small-divider"></span>
          ${button("reset", "RotateCcw", "Restore score defaults")}
          ${button("focus", "Scan", "Toggle distraction-free score")}
        </div>
        <button type="button" id="add-score" class="tool-pill add-score" hidden title="Find this song's sheet music in the library: the recording plays along with it">${icon("FileMusic", 15)}<span>Add sheet music</span></button>
      </div>
      <div class="paper-scroll" id="paper-scroll">
        <div id="count-overlay" class="count-overlay no-print" hidden>
          <span class="count-caption">Count-in</span>
          <strong id="count-number">7</strong>
        </div>
        <div id="paper" aria-label="Score notation"></div>
      </div>
      <div id="session-wave" class="session-wave no-print" hidden>
        <canvas aria-hidden="true"></canvas>
        <p class="session-wave-note" aria-hidden="true"></p>
      </div>
    </section>

    <section id="youtube-dock" class="youtube-dock no-print" hidden aria-label="YouTube recording">
      <div class="yt-video-box"><div id="yt-mount"></div></div>
      <div class="yt-info">
        <div class="yt-badge-row">
          <span class="yt-badge">${icon("Video", 13)} YouTube recording</span>
          <span id="yt-status" class="yt-sub">Searching YouTube…</span>
        </div>
        <div class="select-wrap yt-choice">
          <select id="yt-candidates" aria-label="YouTube recording" disabled>
            <option value="">Finding closest recording…</option>
          </select>
          ${icon("ChevronDown", 14)}
          <span class="yt-choice-icon" aria-hidden="true">${icon("ListVideo", 17)}</span>
        </div>
        <span id="yt-channel" class="yt-sub"></span>
      </div>
      <div class="yt-actions">
        <button type="button" id="yt-pick" class="secondary-button" title="Search YouTube or paste a video link" aria-label="Search YouTube or paste a video link">${icon("Search", 15)}<span class="yt-pick-label">Search</span></button>
        <a id="yt-external" class="icon-button" href="https://www.youtube.com" target="_blank" rel="noopener noreferrer" title="Open on YouTube" aria-label="Open on YouTube" hidden>${icon("ExternalLink", 16)}</a>
      </div>
    </section>

    <section id="recording-dock" class="recording-dock no-print" hidden aria-label="Recording"></section>

    <section id="instrument-dock" class="instrument-dock no-print" hidden aria-label="Instrument fretboard or keyboard"></section>

    <section id="sync-bar" class="sync-bar no-print" hidden aria-label="Sync score"></section>

    <section class="practice-deck no-print" aria-label="Practice and playback controls">
      <div class="timeline-row">
        <span class="time-readout"><strong id="elapsed">0:00</strong><span>/</span><span id="duration">0:40</span></span>
        <div class="wave">
          <canvas id="waveform" aria-hidden="true"></canvas>
          <input type="range" min="0" max="64" value="0" step="0.01" id="seek" aria-label="Playback position">
        </div>
        <button type="button" id="wave-zoom" class="icon-button wave-zoom" aria-pressed="false" aria-label="Zoom to the loop" title="Zoom the timeline to the loop" hidden>${icon("ZoomIn", 16)}</button>
        <span class="bar-readout" id="bar-label">Bar 1 / 16</span>
      </div>

      <!-- One DOM order for every layout. Desktop: one control row, sound and view beside the
           timeline. Tablet: two rows (the deck-break-tablet). Phone: three rows (deck-break-phone). -->
      <div class="deck-controls">
        <div class="deck-group transport-group">
          ${button("previous", "SkipBack", "Previous measure")}
          <button type="button" id="play" class="play" aria-label="Play" title="Play (Space)">${icon("Play", 20)}</button>
          ${button("next", "SkipForward", "Next measure")}
          <button type="button" id="volume-btn" class="icon-button volume-btn" popovertarget="volume-pop" title="Volume" aria-label="Volume">${icon("Volume2")}</button>
          <div class="volume deck-pop" id="volume-pop" popover role="group" aria-label="Volume">
            ${button("mute", "Volume2", "Mute volume")}
            <input id="volume" type="range" class="slider" min="0" max="100" value="75" aria-label="Volume">
          </div>
        </div>
        <button type="button" id="focus-exit" class="focus-exit" title="Exit distraction-free view (Esc)">${icon("Minimize2", 16)}<span>Exit focus</span></button>

        <div class="deck-group tempo-group" role="group" aria-label="Tempo">
          <span class="deck-label">Tempo</span>
          <button type="button" id="speed-presets-btn" class="icon-button speed-presets-btn" popovertarget="speed-presets" title="Practice speed: 25%, 50%, 75% or 100%" aria-label="Speed presets">${icon("Gauge")}</button>
          ${button("slower", "Minus", "Decrease tempo")}
          <label class="bpm-box" for="tempo-input">
            <input id="tempo-input" type="number" min="5" max="500" value="96" aria-label="Tempo in BPM">
            <span id="tempo-unit">BPM</span>
          </label>
          <span id="speed-note" class="openstand-vh"></span>
          ${button("faster", "Plus", "Increase tempo")}
          <div class="speed-chips deck-pop" id="speed-presets" popover role="group" aria-label="Speed presets">
            ${[25, 50, 75, 100].map((n) => `<button type="button" data-speed="${n}" aria-pressed="${n === 100}">${n}%</button>`).join("")}
            <button type="button" id="trainer-btn" class="trainer-btn" aria-haspopup="dialog" aria-expanded="false" aria-label="Speed trainer" title="Speed trainer">${icon("TrendingUp", 15)}<span class="trainer-btn-label">Trainer</span></button>
          </div>
        </div>
        <i class="deck-break deck-break-phone" aria-hidden="true"></i>

        <div class="deck-group rhythm-group" role="group" aria-label="Loop, metronome and count-in">
          <button type="button" id="loop-toggle" class="deck-toggle" aria-pressed="false" title="Loop measures (R) — drag handles on score to resize">
            ${icon("Repeat2", 15)}<span id="loop-btn-label" class="toggle-label" data-sizer="Loop 88–88" data-time-sizer="A–B 888.8s">Loop</span>
          </button>
          <button type="button" id="loop-clear" class="mini-reset loop-clear" aria-label="Clear the loop" title="Clear the loop" hidden>${icon("X", 14)}</button>
          <button type="button" id="metro-toggle" class="deck-toggle synth-only" aria-pressed="false" title="Metronome (M)">
            ${icon("Metronome", 15)}<span id="metro-btn-label" class="toggle-label">Metro</span>
          </button>
          <button type="button" id="countin-toggle" class="deck-toggle synth-only" aria-pressed="false" title="Count-in before playback (counts 7, 8, 9 in 9/8)">
            ${icon("Timer", 15)}<span class="toggle-label">Count-in</span>
          </button>
        </div>
        <i class="deck-break deck-break-tablet" aria-hidden="true"></i>

        <div class="deck-group key-group" role="group" aria-label="Transpose score">
          <span class="deck-label">Key</span>
          <span class="deck-icon-label" title="Key">${icon("KeyRound", 15)}</span>
          ${button("transpose-down", "Minus", "Transpose down one semitone")}
          <div class="select-wrap compact-select">
            <select id="transpose-key" aria-label="Choose key or transposition"></select>
            ${icon("ChevronDown", 13)}
            <span id="key-tag" class="key-tag" hidden aria-hidden="true"><span class="key-tag-text"></span><span class="key-tag-why openstand-vh"></span></span>
          </div>
          ${button("transpose-up", "Plus", "Transpose up one semitone")}
          <button type="button" id="transpose-reset" class="mini-reset" hidden title="Restore original key" aria-label="Restore original key">0</button>
          <button type="button" id="tone-btn" class="icon-button tone-btn" popovertarget="tone-pop" hidden title="Tone: fine tune, EQ and focus" aria-label="Tone">${icon("SlidersHorizontal", 16)}</button>
          <div id="tone-pop" class="deck-pop tone-pop" popover role="dialog" aria-label="Tone"></div>
        </div>
        <i class="deck-break deck-break-phone" aria-hidden="true"></i>

        <div class="deck-group source-group" role="group" aria-label="Audio source">
          <button type="button" id="source-synth" class="seg-btn active" aria-pressed="true" title="Play the score with sampled sounds">${icon("Headphones", 14)}<span>Sounds</span></button>
          <button type="button" id="source-youtube" class="seg-btn" aria-pressed="false" title="Play a YouTube recording of this piece">${icon("Video", 14)}<span>YouTube</span></button>
          <button type="button" id="source-recording" class="seg-btn" aria-pressed="false" title="Your own recording file">${icon("FileVolume2", 14)}<span>Recording</span></button>
        </div>
      </div>

      <div class="deck-group sound-view-group">
        <div class="select-wrap icon-select synth-only" title="Lead / Bouzouki part sound">
          <span id="sound-icon" class="select-lead-icon">${icon("Guitar", 15)}</span>
          <select id="sound" aria-label="Lead instrument sound">
            ${Object.entries(instruments)
              .map(([k, v]) => `<option value="${k}">${v}</option>`)
              .join("")}
          </select>
          ${icon("ChevronDown", 13)}
        </div>
        <div class="select-wrap compact-select view-select" title="Optional fretboard or piano keyboard view">
          <span class="select-view-icon" aria-hidden="true">${icon("Eye", 15)}${icon("EyeOff", 15)}</span>
          <select id="inst-view" aria-label="Instrument fretboard or keyboard view">
            <option value="off">View: Off</option>
            <option value="tetrachordo">4-ch Bouzouki</option>
            <option value="trichordo">3-ch Bouzouki</option>
            <option value="guitar">Guitar Neck</option>
            <option value="piano">Piano Keys</option>
          </select>
          ${icon("ChevronDown", 13)}
        </div>
        <div class="tab-split" id="tab-split" role="group" aria-label="Bouzouki TAB">
          <button type="button" id="tab-toggle" class="deck-toggle tab-toggle" aria-pressed="false" aria-label="Bouzouki TAB" title="Show bouzouki TAB under the melody">TAB</button>
          <button type="button" id="tab-options-btn" class="deck-toggle tab-options-btn" popovertarget="tab-pop" title="TAB options" aria-label="TAB options">${icon("ChevronDown", 13)}</button>
          <div id="tab-pop" class="deck-pop tab-pop" popover role="group" aria-label="TAB options"></div>
        </div>
      </div>
    </section>
  </main>

  <main id="library" class="library-stage no-print" hidden>
    <div class="library-container">
      <div class="library-head">
        <div>
          <div class="library-title-row">
            <h2>Score library</h2>
            <button type="button" id="library-close" class="secondary-button">Back to score</button>
          </div>
          <p id="library-subtitle">Demo songs, and the scores you open: they stay saved on this device.</p>
          <p id="library-attach" class="library-attach" tabindex="-1" hidden></p>
        </div>
        <div class="library-filters">
          <div class="select-wrap library-category-wrap">
            <select id="library-category" aria-label="Which scores to show">
              <option value="all">All scores</option>
            </select>
            ${icon("ChevronDown", 14)}
          </div>
          <label class="search">
            ${icon("Search", 16)}
            <input id="library-search" type="search" placeholder="Search title, composer or key…" aria-label="Find a score">
          </label>
        </div>
      </div>
      <button type="button" id="library-new-song" class="library-new-song">
        <span class="library-cover">${icon("Plus", 20)}</span>
        <span class="library-copy"><strong>Practice a new song</strong><small>Import a score or an audio file, search YouTube, or paste a link</small></span>
        ${icon("ChevronRight", 16)}
      </button>
      <div class="library-actions" role="group" aria-label="Practice without sheet music">
        <button type="button" id="library-open-audio" class="tool-pill">${icon("FileVolume2", 15)}<span>Open an audio file</span></button>
        <button type="button" id="library-find-youtube" class="tool-pill" title="Search YouTube, with the words in the search box if any">${icon("Video", 15)}<span>Find on YouTube</span></button>
      </div>
      <div id="library-meta" class="library-meta" hidden></div>
      <div id="library-list"></div>
      <div id="library-more-wrap" class="library-more-wrap" hidden>
        <button type="button" id="library-more" class="secondary-button">Show more scores</button>
      </div>
    </div>
  </main>
</div>

<input type="file" id="file" accept=".sib,.musicxml,.mxl,.xml,audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.oga,.opus,.webm,.mp4" hidden>
<input type="file" id="recording-file" accept="audio/*,video/mp4,video/webm,.mp3,.m4a,.aac,.wav,.flac,.ogg,.oga,.opus,.webm,.mp4" hidden>
<dialog id="dialog" class="no-print" aria-labelledby="dialog-title">
  <div class="dialog-head">
    <h2 id="dialog-title"></h2>
    ${button("close-dialog", "X", "Close dialog")}
  </div>
  <div id="dialog-content"></div>
</dialog>
<div id="toast" class="no-print" role="status"></div>`;
