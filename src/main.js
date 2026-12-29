import "./style.css";
import "./styles/tone.css";
import "./styles/sync.css";
import "./styles/foundation.css";
import "./styles/timeline.css";
import "./styles/tab.css";
import "./styles/links.css";
import "./styles/sessions.css";
import "./styles/keys.css";
import "./styles/deck.css";
import "./styles/strobe.css";
import "./styles/settings.css";
import { version } from "../package.json";
import { layout, icon, instruments } from "./layout.js";
import { createLook } from "./look.js";
import {
  ScoreView,
  demoScore,
  demoXml,
  importScore,
  parseMusicXML,
  transposeMusicXML,
  fifthsAfterShift,
  keyNameForFifths,
  scoreBaseKey,
} from "./score/index.js";
import { paperForLocale, transpositionNote, untilPrintDone } from "./score/print-format.js";
import { PracticeAudio } from "./audio/player.js";
import { preferredPartSounds, leadSoundPick } from "./score/import.js";
import { Transport } from "./transport.js";
import { measureStartBeat, playOrderOf } from "./score/repeats.js";
import { neckPlaces } from "./score/fret-places.js";
import { libraryRows, saveScore, openedScoreKey, moveTitleKeyedPref } from "./library.js";
import {
  actionFor,
  FocusOrigin,
  platformKeys,
  systemNeighbour,
} from "./keyboard.js";
import {
  ZOOM,
  clampZoom,
  stepZoom,
  restorePracticeDefaults,
  cursorScrollTarget,
  cursorShows,
} from "./score-defaults.js";
import {
  isDemoKey,
  loadBundledCatalog,
  loadBundledScoreXml,
  normalizeSearchText,
  matchesSearch,
} from "./catalog.js";
import { InstrumentVisualizer, knownViewMode } from "./instrument-view.js";
import { placePopover } from "./popover-place.js";
import {
  ChromaticTuner,
  TUNING_PRESETS,
  TUNER_A4_RANGE,
  TUNER_CALIBRATION_RANGE,
  TUNER_NOTE_RANGE,
  TUNER_OCTAVE_RANGE,
  TUNER_OFFSET_RANGE,
  TUNER_READOUTS,
  TUNER_TRANSPOSE_RANGE,
  analyzeFrequency,
  noteLabel,
  refineReading,
  scheduleReferenceTone,
  stringOffsets,
  targetFrequency,
  tunerOptions,
  tunerPegs,
  tunerSettings,
  tunerStatus,
} from "./audio/tuner.js";
import { TEMPERAMENTS, temperamentById, temperamentOffsets } from "./audio/temperaments.js";
import { parseNotches } from "./audio/tuner-input.js";
import { STROBE_DEFAULT_COLORS, StrobeView, strobeColors } from "./practice/ui/strobe-view.js";
import {
  LEVEL_LIGHTS,
  NO_READOUT,
  atMostEvery,
  calibrationText,
  concertText,
  dragValue,
  lampFor,
  levelLights,
  nextReadout,
  readoutName,
  readoutText,
  transposeText,
} from "./practice/ui/tuner-controls.js";
import { micLost, micSilent, micTrouble } from "./audio/mic-trouble.js";
import {
  YouTubeAudioController,
  searchYouTubeVideos,
  buildYouTubeQuery,
  parseSavedYouTubePick,
  serializeYouTubePick,
  orderYouTubeCandidates,
  youTubeErrorMessage,
  youTubeErrorLabel,
  youTubeErrorRetryable,
} from "./youtube.js";
import { createYouTubeKeyChange } from "./youtube-pitch.js";
import { createRecordingPlayer, emptyError, isAndroid } from "./audio/recording.js";
import { createRecordingMedia, createYouTubeMedia, capabilityOptions } from "./practice/media.js";
import {
  BPM_LIMITS,
  PERCENT_LIMITS,
  clampSpeed,
  playedRate,
  speedBoxStep,
  speedFromInput,
  speedHint,
  speedReadout,
  stepSpeed,
  SpeedTrainer,
  trainerSettings,
} from "./practice/speed.js";
import {
  clampCents,
  clampEq,
  clampOffset,
  isDefaultTone,
  keyTag,
  scoreShift,
  shiftForSource,
  toneSettings,
  youTubeKeyFollows,
} from "./practice/key.js";
import { clockTime, isArmed, loopRangeLabel, newLoop, setLoopEnd, setLoopStart, zoomWindow } from "./practice/loop.js";
import {
  NO_SCORE,
  TRAINER_KEY,
  isAudioFile,
  isScoreFile,
  loopKey,
  parseLoop,
  parseTone,
  parseTrainer,
  recordingFileKey,
  serializeLoop,
  serializeTone,
  serializeTrainer,
  sourceCapabilities,
  syncKey,
  toneKey,
  youTubeSourceKey,
} from "./practice/sessions.js";
import { createRecordingDock } from "./practice/ui/recording-dock.js";
import {
  TAB_STORAGE_KEY,
  readTabChoice,
  serializeTabChoice,
  tabOptionsFor,
  withTabOption,
  toggleTabChoice,
  cycleTabChoice,
  tabStatusLine,
  tabAnnouncement,
  tabNews,
  tabDrawingNote,
  tabPrintNote,
} from "./practice/tab-choice.js";
import { attachTabControls } from "./practice/ui/tab-panel.js";
import { createNewSongChooser, youTubeSearchOffer } from "./practice/ui/new-song.js";
// Sessions without sheet music, opening audio everywhere and the recordings kept. Their
// sessions.js names are kept apart from the tools' import above, so no name is imported twice.
import { recentEntry, recordingMeta, relinkLabel } from "./practice/sessions.js";
import {
  RECORDINGS_CATEGORY,
  audioOpenTarget,
  isPlaceholderVideoTitle,
  pickSheetMusicQuery,
  sessionDetail,
  sessionTitle,
  sheetMusicQueries,
} from "./practice/scoreless.js";
import { SessionStore } from "./practice/session-store.js";
import { fileFingerprint, isFingerprint } from "./practice/fingerprint.js";
import { RECORDING_FILE_LIMIT } from "./practice/recording-store.js";
import { showToastAction } from "./practice/ui/toast-action.js";
import { createSessionWave } from "./practice/ui/session-wave.js";
import { buildSessionRow, sessionSearchText } from "./practice/ui/library-sessions.js";
import {
  YOUTUBE_SPEED_GRID,
  armedStatus,
  barLineFrom,
  gripRange,
  loopBars,
  loopMeasures,
  measureLoopTimes,
  measureTime,
  moveGrip,
  pausedLoopTime,
  readoutSizer,
  snapGrip,
  syncPickText,
  timeLoopButtonLabel,
  timeLoopSpan,
  timeLoopStatus as timeLoopStatusText,
  timeToX,
  timelineView,
  trainerLeadDue,
  trainerOnGrid,
  trainerPlan,
  trainerRatioAtNextWrap,
} from "./practice/timeline.js";
import { createLoopGrips } from "./practice/ui/loop-grips.js";
import { WAVE_COLORS, drawBarTicks, drawLoopLines, drawRuler } from "./practice/ui/timeline-canvas.js";
import { createTrainerPanel } from "./practice/ui/trainer-panel.js";
import { createSettingsPanel } from "./practice/ui/settings-panel.js";
// The Tone popover beside Key: its words, its DOM, and the tone saved per score and source.
import {
  TONE_TEXT,
  centsBlockedText,
  centsToastText,
  keyMenuShift,
  nudgedCents,
  resetKeyText,
  switchToastText,
  toneView,
  toneUnavailableText,
} from "./practice/tone.js";
import { createTonePopover } from "./practice/ui/tone-popover.js";
// Sync score: the marks and quick sync, and the docks' button and the sync bar.
import {
  SYNC_GUIDE,
  SyncSession,
  TEMPO_LIMITS,
  TEMPO_TAP_RESET_SECONDS,
  TempoTapper,
  barName,
  passName,
  tempoGuide,
  tempoHint,
  tempoStatus,
} from "./practice/quick-sync.js";
import { createSyncControls } from "./practice/ui/sync-bar.js";
// The keyboard: the ? sheet, the keys named on the controls, and the beat and
// note steps on Sounds. The keydown section near the end of this file runs it.
import { buildShortcutSheet } from "./practice/ui/shortcut-sheet.js";
import { attachKeyHints, macKeyboard, refreshKeyHints } from "./practice/ui/key-hints.js";
import { noteStep, pulseStep } from "./practice/key-steps.js";

const look = createLook(); // dark or light, before anything shows
document.querySelector("#app").innerHTML = layout;
const $ = (id) => document.getElementById(id);
const on = (id, event, fn) => $(id).addEventListener(event, fn);
const text = (id, value) => {
  if ($(id).textContent !== String(value)) $(id).textContent = value;
};

const audio = new PracticeAudio();
const player = new Transport(audio, updateTransport);
player.onLoopWrap = (pass) => onSoundsLoopWrap(pass); // the speed trainer on Sounds
player.onLoopPass = (pass) => onSoundsLoopPass(pass);

let score,
  baseXml = demoXml,
  baseFilename = "Aegean Morning",
  baseComposer = "",
  baseKeyInfo = scoreBaseKey(demoXml),
  currentKey = "demo",
  transposeSemitones = 0,
  transposeToken = 0,
  pendingResume = false,
  zoom = 1,
  opening = false,
  starting = false,
  audioSource = "synth", // 'synth' | 'youtube' | 'recording'
  ytVideo = null, // the recording loaded in the YouTube dock
  ytSearchToken = 0,
  ytMatching = false, // a search for this score's recording is in flight
  ytPlayWhenMatched = false, // Play was pressed during that search
  ytMatchedKey = null, // the score the dock's recording and candidates belong to
  ytPendingPick = null, // an explicit choice, saved once YouTube has cued or played it
  ytError = null, // { videoId, status, message }: a player error every recording would hit (2, 5, 153)
  preferredLeadSound = null, // null = score default, or instrument key
  preferredVocalSound = "vocal"; // 'vocal' | 'accordion' | 'violin' | 'piano' | 'bouzouki' | ''

try {
  const savedVocal = localStorage.getItem("openstand-vocal-sound");
  if (savedVocal !== null && (savedVocal === "" || savedVocal in instruments))
    preferredVocalSound = savedVocal;
  const savedLead = localStorage.getItem("openstand-lead-sound");
  if (savedLead && savedLead in instruments) preferredLeadSound = savedLead;
} catch {}

// The Lead sound follows the player from song to song; a muted Lead lasts only this session.
function rememberLeadSound(value) {
  preferredLeadSound = value;
  try {
    if (value) localStorage.setItem("openstand-lead-sound", value);
    else localStorage.removeItem("openstand-lead-sound");
  } catch {}
}

let library = [],
  bundledCatalog = { items: [] },
  filteredLibrary = [],
  libraryLimit = 80,
  libraryCategory = "all",
  toastTimer,
  lastBeat,
  lastPlaying,
  waveform = [],
  previousVolume = 75,
  ytDuration = 0,
  ytCurrent = 0;
let saving = Promise.resolve();
// The Recording source: the user's own audio file, attached to the open score (openAudioFile).
let recordingMedia = null, // its media (src/practice/media.js) once the engine is made, else null
  recordingStarting = null, // the engine being made (ensureRecordingMedia)
  recordingState = { phase: "empty" }, // what the dock shows (src/practice/recording-status.js)
  recordingTicket = 0, // the latest file asked for: an older load that ends later is dropped
  recordingAsked = false, // the picker opened on this score's first switch to Recording
  recordingWave = null; // { media, count, values }: the file's peaks for the timeline
// Per time source: the offset o (how many semitones the recording sounds above the written score),
// the fine tune in cents, and the EQ and focus preset ({ offset, cents, eq, focus }, key.js
// toneSettings). Their controls are in the Tone popover; Sounds has none.
const sourceTone = { youtube: toneSettings(), recording: toneSettings() };
// The saved tone each time source has loaded: its storage key (sessions.js toneKey: per score, and per
// YouTube video or recording file, openRecordingKey), or null while it has no video or file.
const toneLoaded = { youtube: null, recording: null };
// The A–B loop on every source, the timeline's zoom to it and the speed trainer.
// YouTube's and the Recording's media keep whole loops only: a start waiting for its end lives here.
let armedLoop = null, // { source, a }: A set with no loop yet, waiting for B (Sounds: a measure index)
  loopDraft = null, // the time loop while a grip is dragged; it becomes the loop when let go
  timelineZoom = null, // { start, end }: the seconds the timeline shows while zoomed to the loop
  restoredYouTubeLoop = null, // "<score key>\n<video id>" whose saved loop was given back
  savedSoundsLoop, // the Sounds loop last saved for this score (serialized), so it is written on change
  // Sounds: player.first and player.last hold a loop made for this score, on or turned off since (R,
  // the Loop button, the loop pill's ×, a seek outside it). R and Loop turn that loop on again, as on
  // YouTube and Recording; Shift+R, Restore score defaults and another score forget it.
  soundsLoopMade = false,
  trainerSetting = false, // the trainer is setting the speed: setSpeed must not turn it off
  trainerDue = null, // Recording: { ratio } handed to the engine for the loop's next wrap
  trainerQuietUntil = 0, // performance.now() before which no speed is handed to the engine ahead
  trainerChoice = readTrainerSettings(); // the trainer's settings as chosen in its panel, saved for every score
// The trainer runs those settings on the speed grid of the source it trains (trainerSettingsFor).
const trainer = new SpeedTrainer(trainerChoice);
// Sync score (src/practice/quick-sync.js): the marks of the score and the source that plays, read
// from storage per score and source (syncStorageKey), and sync mode, while the sync bar is up.
let syncEntry = null, // { key, bars, session }: the score and source that plays (bars: its play order), and its SyncSession
  syncing = false, // sync mode: the sync bar is up and taps mark downbeats
  syncingKey = null, // the score and source sync mode is for
  followFrame = 0, // the next frame the score follows a synced recording on (followFrames)
  syncTempoTimer = 0, // clears Tap tempo's count once its run is over
  syncTempoRun = -1, // the run of Tap tempo taps that set the tempo last (one undo step a run)
  syncTabAt = -Infinity, // when Tab was last pressed (focus moved into the YouTube player with it)
  syncFocusFromPlayer = false, // the sync bar has focus because it came back from the YouTube player
  syncClock = null; // { time, at }: the media's latest time report and when it came (syncNow)
const tempoTapper = new TempoTapper(); // quick sync's Tap tempo
// Sessions without sheet music: score is null in them and scoreless says what plays, as
// a recent session's entry (src/practice/sessions.js recentEntry), or { kind, name } while a file
// opens. hasScore() and sessionKind() are the hooks the other features ask.
let scoreless = null,
  appStarted = false, // the first score (the demo) is open and the last session was asked back
  demoUnchosen = false, // the open score is the demo the app starts with, not one the user chose
  sessionTicket = 0, // the latest score or session opened: an older restore that ends later is dropped
  sheetMusicFor = null, // "Add sheet music": { key } of the session the library is picking a score for
  sheetMusicSearch = "", // the words "Add sheet music" put in the library's search (endSheetMusic)
  scoreRecording = null, // the open score's Recording, kept even when its file is not (recordingMeta)
  lastAttach = null, // an audio file just attached to the score: { ticket, scoreKey, previous, meta }
  recordingKept = null, // the open recording's file: true kept, a reason when not, null while unknown
  keptRecordings = new Set(), // the recordings whose files are kept (the library's "Not kept" note)
  toastAction = null, // the toast's action, while it shows one (message)
  sessionWavePeaks = null; // { ticket, count, values }: the peaks of the large waveform
const sessionStore = new SessionStore();
// Previous and Next (← and →) without sheet music: this many seconds back or on.
const SESSION_STEP_SECONDS = 5;
// The keyboard (the keydown section near the end): where P plays from, the video V hid,
// the instrument view I brings back, and the 5-second steps' one hint about Sync score.
let startPoint = null, // { owner, at }: where the cursor was put last (a beat on Sounds, else seconds)
  videoHidden = false, // V hid the YouTube video, with its dock (YouTube with a score only)
  lastInstView = "tetrachordo", // the instrument view I shows again
  syncStepHinted = false; // Ctrl+← or Ctrl+→ said once that Sync score makes them measure steps

const activeTuner = new ChromaticTuner((hz, info) => updateTunerDisplay(hz, info), {
  // The microphone went away (unplugged, permission taken back); the tuner has let go of it. The rest of
  // a stop follows: a calibration or the hum filter's learning ends unsaid, so nothing comes later to
  // write over why the microphone is gone, and the strobe idles.
  onEnded: () => {
    stopListening();
    resetTunerMeter();
    const lost = micLost({ tap: tapWord() });
    tunerMicStatus(lost.text, lost);
  },
  // Nothing but digital silence since it opened: switched off for all apps or held by a call (Android),
  // or muted. The microphone stays open, so the tuner reads as soon as it is let through (Android's own
  // Unblock dialog, over OpenStand, often answered after the report), with no tap. A reference tone
  // playing goes on: the pegs are how to tune now. A calibration or the hum filter's learning ends
  // unsaid, as when the microphone is lost: it would only hear the silence, and its line would come
  // seconds later to write over why.
  onSilent: () => {
    tunerTask?.cancel();
    tunerTask = null;
    resetTunerMeter();
    const silent = micSilent({ tap: tapWord(), android: isAndroid() });
    tunerMicStatus(silent.text, silent);
  },
  // Sound after the silence was reported: listening after all. Try again goes, and with it the focus,
  // to Close, if it had it.
  onSound: () => {
    const hadFocus = document.activeElement === $("tuner-retry");
    tunerMicStatus(tunerListening());
    if (hadFocus) $("close-dialog")?.focus({ preventScroll: true });
  },
  // The strobe runs beside the detector whatever the display: its reports move the waves and give the
  // readout its tenths of a cent.
  onStrobe: (report) => tunerStrobeReport(report),
  onStrobeState: (state) => tunerStrobeState(state),
});
// The chosen preset, concert pitch and Chromatic octave come back on the next launch.
let { preset: tunerPreset, a4: tunerA4, octave: tunerOctave } = readTunerSettings();
let tunerOpts = readTunerOptions(), // display, transposition, temperament, calibration, boost, readout
  tunerOffsets = readTunerOffsets(), // each preset's own string offsets: { [preset]: { [string]: cents } }
  tunerNotches = readTunerNotches(), // what the hum filter learnt; null while it is off
  tunerColors = readTunerColors(); // the strobe's background, wave and lane colours
activeTuner.setBoost(tunerOpts.boost);
activeTuner.setNotches(tunerNotches);
activeTuner.setCalibration(tunerOpts.calibration);
let tunerLockedMidi = null; // Manual: the note (in the instrument's names) the meter is kept to
let tunerNow = null, // the note the meter names now: { reading, at (when it was heard), before (strobeShowsNote), fine (whether the strobe read it then), level (the strobe's as the note was heard or shown last, let fall no faster than a string left alone) }
  tunerHeardAt = 0, // when the detector last heard a note; 0: none since the meter was reset
  tunerShown = null, // the reading the meter shows, null at rest (showTunerFine)
  tunerStrobe = null, // the strobe's latest report
  tunerStrobeBrokeAt = 0, // when the strobe's number last broke off (tunerStrobeReport)
  tunerStrobeView = null, // the strobe display of the open tuner
  tunerTask = null, // calibrating or learning the room: { kind, cancel(), … }
  tunerSaidUntil = 0; // until when the status line keeps a line about a setting (tunerSay)
let tunerMicTrouble = "", // why the open tuner cannot listen (refused, missing, busy, silent, lost), if so
  tunerMicRefused = false, // refused, or silent: only Try again asks again, never a return to OpenStand
  tunerMicTurn = 0; // bumped by every start and stop, so a start overtaken by either says nothing when it ends
let referenceTone = null; // the reference tone now sounding
let tunerCovered = []; // what the tuner's full screen covers: inert until it is left (exitTunerFullScreen)

const visualizer = new InstrumentVisualizer($("instrument-dock"), {
  onAudition(kind, midi) {
    void audio.audition(kind, midi, 1.0);
  },
  onClose() {
    if ($("inst-view").value !== "off") lastInstView = $("inst-view").value; // I brings it back
    $("inst-view").value = "off";
    visualizer.setMode("off");
    savePref("openstand-inst-view", "off");
  },
  onRefresh() {
    if (score) lightNotes();
  },
});

// Lights the notes that sound at a beat on the instrument view; on a bouzouki neck, where the TAB on screen
// has them, or would have them (src/score/fret-places.js).
function lightNotes(beat = player.beat) {
  const places = neckPlaces(score, visualizer.mode, tabChoice, view.score === score ? view.tabInfo : null);
  visualizer.updateActiveNotes(player.activeEvents(beat), score.leadPartId, score.vocalPartIds, places);
}

const yt = new YouTubeAudioController("yt-mount", (ev) => {
  // What happens to the recording itself is handled in any source mode; playback events only
  // drive the deck while YouTube is the source.
  if (ev.type === "loaded") return youTubeVideoLoaded(ev);
  if (ev.type === "fallback") return youTubeFallback(ev);
  if (ev.type === "error") return youTubeError(ev);
  if (audioSource !== "youtube") return;
  if (ev.type === "tick") {
    ytCurrent = ytMedia.currentTime;
    if (ev.duration > 0) ytDuration = ev.duration;
    updateTransport();
  } else if (ev.type === "state") {
    if (ev.playing && ytError?.videoId === yt.videoId) {
      ytError = null; // it plays after all (started in YouTube's own player)
      showYouTubeSpeed();
    }
    if (ev.playing && videoHidden) showVideo(); // a video plays where it is seen (V hid it)
    updateTransport();
  } else if (ev.type === "rate") {
    if (ytVideo) showYouTubeSpeed();
    updateControls(); // the speed chips follow the speed YouTube really plays at
  }
});

// Key change for YouTube videos (src/youtube-pitch.js): made before the first YouTube player, which
// youtube.js creates on the first video. Its view decides the Key group's tag on YouTube.
const ytKey = createYouTubeKeyChange({
  onChange: () => updateControls(),
  reloadPlayer: () =>
    yt.reloadPlayer().catch((err) => {
      if (audioSource === "youtube") message(err.message || "Could not load the YouTube player.");
    }),
});
yt.onFrame = (iframe) => ytKey.attach(iframe);
// YouTube and Recording behind one interface (src/practice/media.js). The YouTube media wraps the
// controller's callback above: it hears each event first.
const ytMedia = createYouTubeMedia(yt, ytKey);
ytMedia.addEventListener("loopchange", (event) => onTimeLoopChange("youtube", event.detail?.loop));
ytMedia.addEventListener("loop", () => onTimeLoopWrap("youtube"));
ytMedia.addEventListener("loopchange", () => {
  updateControls();
  updateTransport();
});
// The Recording dock (src/practice/ui/recording-dock.js); main.js keeps its state.
const recordingDock = createRecordingDock($("recording-dock"), { icon, onPick: chooseAudioFile });
// The large waveform of a Recording session without sheet music (src/practice/ui/session-wave.js): a
// click moves the play head, a drag loops what it crosses. That loop is the timeline's (commitTimeLoop:
// a start waiting for its end goes, and a zoomed timeline follows it), saved for the session's file.
const sessionWave = createSessionWave($("session-wave"), {
  onSeek: (seconds) => seekSeconds(seconds),
  onLoop: (a, b) => commitTimeLoop({ a, b, on: true }),
});
// The loop's A and B grips on the YouTube and Recording timeline (src/practice/ui/loop-grips.js).
const loopGrips = createLoopGrips($("waveform").parentElement, {
  onGrab: onGripGrab,
  onDrag: onGripDrag,
  onDrop: onGripDrop,
  onKey: onGripKey,
  onTap: onGripTap,
});
// The speed trainer's panel (src/practice/ui/trainer-panel.js), in a popover opened from the Trainer
// button beside the speed presets (openTrainerPanel).
const trainerPanel = createTrainerPanel({
  icon,
  onToggle: toggleSpeedTrainer,
  onChange: setTrainerSettings,
  onClose: closeTrainerPanel,
});
const trainerPop = document.createElement("div");
trainerPop.id = "trainer-pop";
trainerPop.className = "trainer-pop";
trainerPop.setAttribute("popover", "auto");
trainerPop.setAttribute("role", "dialog");
trainerPop.setAttribute("aria-label", "Speed trainer");
trainerPop.append(trainerPanel.element);
document.body.append(trainerPop);
// The Tone popover beside Key (src/practice/ui/tone-popover.js); main.js keeps the tone (sourceTone).
const tonePopover = createTonePopover($("tone-pop"), $("tone-btn"), {
  onCents: (cents) => setKeyCents(cents),
  onOffset: (offset) => {
    setKeyOffset(offset);
    updateControls();
  },
  onEq: (band, db) => setToneEq({ [band]: db }),
  onFocus: (name) => setToneFocus(name),
  onSwitch: (on) => setYouTubeKeyChange(on),
  onReset: () => resetTone(),
});
// Sync score's controls (src/practice/ui/sync-bar.js): a button in the YouTube and Recording docks,
// and the sync bar above the deck while syncing. main.js keeps the state (renderSync draws it).
const syncUI = createSyncControls({
  bar: $("sync-bar"),
  docks: {
    youtube: document.querySelector("#youtube-dock .yt-actions"),
    recording: document.querySelector("#recording-dock .rec-actions"),
  },
  host: $("room"),
  on: {
    toggle: () => toggleSyncMode(),
    tap: (event) => syncTap(event),
    undo: () => syncUndo(),
    done: () => finishSync(),
    tempoTap: (event) => tapSyncTempo(event),
    tempo: (value) => setSyncTempo(value),
    again: () => syncAgain(),
    clear: () => confirmClearSync(),
  },
});

const view = new ScoreView($("paper"), {
  onMeasureClick(index, event) {
    // While syncing a tapped measure is the one the next tap marks (repeats, a wrong measure).
    if (syncing) {
      pickSyncBar(index);
      return;
    }
    if (event.shiftKey) {
      const current = player.measureIndex();
      applyLoopRange(Math.min(current, index), Math.max(current, index), true);
    } else {
      seekBar(index);
    }
  },
  onLoopChange(first, last, enabled) {
    // While syncing the loop gestures pick a measure too (a double tap), and set no loop.
    if (syncing) {
      if (enabled && first === last) pickSyncBar(first);
      return;
    }
    applyLoopRange(first, last, enabled);
  },
  onTabReport(report) {
    showTabReport(report);
  },
});

function savePref(key, val) {
  try {
    localStorage.setItem(key, String(val));
  } catch {}
}

function formatShift(n) {
  return n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0";
}

// The toast stays rendered while empty (invisible, see style.css) so its role="status" region
// announces every message; printing hides it outright, so it is shown again first. action:
// { label, run } adds a button (src/practice/ui/toast-action.js); such a message stays longer, and
// the next message replaces it.
function message(content, action = null) {
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastAction?.close();
  toastAction = null;
  if (action) {
    toastAction = showToastAction($("toast"), {
      text: content,
      label: action.label,
      onAction: action.run,
      // A dismissed action leaves the keyboard focus on Play, not on the page.
      onClose: (hadFocus) => hadFocus && $("play").focus({ preventScroll: true }),
    });
    return;
  }
  text("toast", content);
  toastTimer = setTimeout(() => text("toast", ""), 3200);
}

// When the dialog last opened (showModal), took new content (dialog()) or took a click inside its
// content. The second click of a double click, or the second tap of a double tap, usually comes within
// DIALOG_SETTLE_MS and can land on the backdrop, outside the dialog's box, before the dialog or its change
// was even seen: from a button outside the box (Tuner in the top bar), from one whose new content made the
// box smaller (New song's Search opening the YouTube search), or from one that changed the box in place
// (Leave full screen, the tuner's settings, a link or words already searched in the YouTube search). The
// backdrop does not close the dialog then. The second click of a double click as the system counts it
// (detail 2) is held on the backdrop, on ✕ and on a YouTube result, however late it comes; anywhere else
// it acts. ✕ and a result have no half second: a second click the system does not pair (detail 1: a
// slower double tap, or a mouse moved between the clicks) acts there.
let dialogChangedAt = -Infinity;
const DIALOG_SETTLE_MS = 500;

// The app's dialog with a title and its content (text or a node). Closed, it opens; the dialog gives
// the focus back where it was when it closes. Opened from a popover (the More menu on phones), which
// closes as the dialog opens, that is the popover's own button, not a button hidden by then. Open, its
// content is replaced; a button of the old content that had the focus goes with it, and the focus
// moves to Close instead of falling to the page. Either way it shows from its top, not where the last
// content was scrolled to, which the browser keeps even for a closed dialog.
function dialog(title, content) {
  stopTuner(); // new content replaces the tuner without a 'close' event: let go of the microphone,
  exitTunerFullScreen(); // and of its full screen, which made the dialog's head (Close) inert
  const open = $("dialog").open;
  text("dialog-title", title);
  $("dialog-content").replaceChildren();
  if (typeof content === "string") $("dialog-content").textContent = content;
  else $("dialog-content").append(content);
  if (open) {
    if (!$("dialog").contains(document.activeElement)) $("close-dialog").focus({ preventScroll: true });
  } else {
    popoverOpener(document.activeElement)?.focus({ preventScroll: true });
    $("dialog").showModal();
  }
  $("dialog-content").scrollTop = 0;
  dialogChangedAt = performance.now();
}

function formatTime(s) {
  const t = Math.max(0, Math.floor((Number(s) || 0) + 0.00001));
  return Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0");
}

// A measure loop: Loop, A and B on Sounds, and the score's loop gestures on every source (double tap,
// a drag across measures, the loop handles, Shift+click, the loop pill's ×). On YouTube and Recording
// it is a time loop over those measures (applyMeasureTimeLoop).
function applyLoopRange(first, last, enabled) {
  if (audioSource !== "synth") return applyMeasureTimeLoop(first, last, enabled);
  if (armedLoop?.source === "synth") armedLoop = null; // a loop made another way replaces a waiting A
  const maxIdx = Math.max(0, score.measures.length - 1);
  const a = Math.max(0, Math.min(maxIdx, first));
  const b = Math.max(a, Math.min(maxIdx, last));
  player.change(() => {
    player.first = a;
    player.last = b;
    player.loop = enabled;
  });
  if (enabled) soundsLoopMade = true;
  // A cursor outside the loop goes to its start: outside the beats it plays (through a repeat between
  // its measures, in the pass loopSpan picks), where Play would not start (the loop's end included).
  if (enabled && !player.playing && !player.playsFrom(player.beat)) {
    player.seek(player.bounds()[0]);
    view.setPosition(player.beat);
  }
  updateControls();
}

// The score's loop gestures on YouTube and Recording. Once the score is synced to the source, measures
// first to last loop as the recording plays them (timeline.js measureLoopTimes), in the pass nearest
// the loop that is on, else the play head; their bar lines are the loop's A and B, and the loop pill's ×
// turns it off. Unsynced, the recording's time is not the score's: the timeline's A and B loop it.
function applyMeasureTimeLoop(first, last, enabled) {
  const media = loopMedia();
  if (!enabled) {
    if (media?.loop?.on) commitTimeLoop({ ...media.loop, on: false });
    return;
  }
  // A video still loading or a file still opening says so (its sync reads as absent until then).
  if (!media) return message(noLoopMediaText());
  if (!followingSync()) {
    message("Measure loops need Sounds or a synced score. Drag A and B on the timeline instead.");
    return;
  }
  const loop = media.loop;
  const span = measureLoopTimes(syncBarLines(), Math.min(first, last), Math.max(first, last), {
    near: loop?.on ? loop.a : sourceTime(),
    duration: sourceLength(),
  });
  if (!span) {
    const a = barName(score.measures, Math.min(first, last));
    const b = barName(score.measures, Math.max(first, last));
    message(`The ${syncNoun()} doesn’t play ${a === b ? `bar ${a}` : `measures ${a}–${b} in a row`}.`);
    return;
  }
  commitTimeLoop({ a: span.a, b: span.b, on: true });
}

const loopName = () => {
  const a = score.measures[player.first]?.label ?? player.first + 1;
  const b = score.measures[player.last]?.label ?? player.last + 1;
  return a === b ? String(a) : `${a}–${b}`;
};
// Phone words for the status line (and a session's waveform note): on a phone held upright (600px wide
// or less) or on its side (a landscape window 500px tall or less, where the deck has two rows), where the
// line has from about 110px (beside the YouTube player, in two lines) to 300px.
const narrowQuery = window.matchMedia("(max-width: 600px), (orientation: landscape) and (max-height: 500px)");
const narrowScreen = () => narrowQuery.matches;

// Moves the cursor to the start of a measure (as the score numbers it). Returns whether it did, so
// callers scroll or move keyboard focus only after a real jump. A measure that plays more than once
// (a repeat) is taken in one of its passes: inside the loop that plays if one is there, then by
// `pass`: "near" the cursor, "first" or "last" (↑ ↓, Home and End on a focused measure). A tap
// ("tap") is "near" on Sounds.
function seekBar(index, pass = "tap") {
  if (audioSource !== "synth") {
    // The recording has its own intro, repeats and tempo: a measure is a time in it once the score
    // is synced (Sync score). Its pass is picked as on Sounds (timeline.js measureTime): inside a
    // time loop that is on, then ahead of the play head before the recording next goes back, else
    // the one nearest the play head; Home and End take the first and the last.
    const session = followingSync();
    const media = session && currentMedia();
    if (!media) {
      message(SYNC_FIRST);
      return false;
    }
    const bar = Math.max(0, Math.min(index, score.measures.length - 1));
    const near = pass === "first" ? 0 : pass === "last" ? Infinity : media.currentTime;
    const time = measureTime(syncBarLines(), bar, near, currentLoop());
    if (time === null) {
      message(`The ${syncNoun()} doesn’t reach bar ${barName(score.measures, bar)}.`);
      return false;
    }
    seekSeconds(time);
    return true;
  }
  const bounded = Math.max(0, Math.min(index, score.measures.length - 1));
  // Outside the loop's measures (as the loop plays them) the loop goes off.
  const span = player.loop ? player.bounds() : null;
  const near = pass === "first" ? 0 : pass === "last" ? score.totalBeats : player.beat;
  const target = measureStartBeat(score, bounded, near, span);
  if (span && (target < span[0] - 1e-9 || target >= span[1] - 1e-9)) {
    player.change(() => {
      player.loop = false;
    });
    updateControls();
  }
  player.seek(target);
  markStartPoint(player.beat);
  view.setPosition(player.beat);
  lightNotes();
  return true;
}

function setTempo(bpm) {
  if (!Number.isFinite(bpm) || bpm <= 0 || !score) {
    updateControls();
    return;
  }
  setSpeed(bpm / score.tempo);
}

// ── Speed: one ratio for every source ──────────────────────────────────────────────
// player.rate is the shared ratio r (1 = the original speed). Sounds plays r × the notated tempo as
// a whole BPM within 5–500; YouTube and Recording play r within 25–200% (YouTube in its 0.05 steps).
// A source switch keeps r: each source plays it as closely as it can (sourcePlaybackRate).
function setSpeed(rate) {
  // A speed set by hand turns the speed trainer off; the trainer sets its own (setTrainerSpeed).
  if (trainer.on && !trainerSetting) stopTrainer("Speed trainer off");
  const next = clampSpeed(Number(rate), { source: audioSource, tempo: score?.tempo });
  if (next === null) {
    updateControls();
    return;
  }
  player.change(() => {
    player.rate = next;
  });
  applySourceRate();
  updateControls();
}

// Every source gets the shared speed, so a switch finds it already set.
function applySourceRate() {
  ytMedia.setRate(player.rate);
  recordingMedia?.setRate(playedRate(player.rate, "recording"));
  if (audioSource === "youtube" && ytVideo) showYouTubeSpeed();
}

// The presets: 25, 50, 75 or 100% (on Sounds, of the notated tempo, as a whole BPM).
function setSpeedPreset(percent) {
  setSpeed(Number(percent) / 100);
}

// What is typed in the speed box: BPM on Sounds, percent on YouTube and Recording. Anything else
// leaves the speed, and the box shows it again.
function setSpeedFromInput(value) {
  if (!deckReady()) return;
  const next = speedFromInput(value, { source: audioSource, tempo: score?.tempo });
  if (next === null) updateControls();
  else setSpeed(next);
}

// − and + (1 BPM on Sounds, 5% elsewhere); coarse: < and > (5% on every source). Steps go from the
// speed the source really plays, so YouTube's 0.05 steps never swallow a press.
function stepSpeedBy(direction, coarse = false) {
  if (!deckReady()) return;
  const next = stepSpeed(sourcePlaybackRate(), direction, { source: audioSource, tempo: score?.tempo, coarse });
  if (next !== null) setSpeed(next);
}
function slower() {
  stepSpeedBy(-1);
}
function faster() {
  stepSpeedBy(1);
}
function slower5pct() {
  stepSpeedBy(-1, true);
}
function faster5pct() {
  stepSpeedBy(1, true);
}

function setVolume(value) {
  value = Math.max(0, Math.min(100, value));
  $("volume").value = value;
  $("volume").style.setProperty("--fill", value + "%");
  $("mute").innerHTML = icon(value ? "Volume2" : "VolumeX");
  $("mute").setAttribute("aria-label", value ? "Mute volume" : "Unmute volume");
  $("mute").title = $("mute").getAttribute("aria-label");
  // Phones: the speaker that opens the volume popover shows the level too.
  const level = value ? (value < 50 ? "Volume1" : "Volume2") : "VolumeX";
  if ($("volume-btn").dataset.level !== level) {
    $("volume-btn").dataset.level = level;
    $("volume-btn").innerHTML = icon(level);
  }
  $("volume-btn").title = `Volume ${value}%`;
  audio.setVolume(value / 100);
  yt.setVolume(value);
  recordingMedia?.setVolume(value / 100); // the recording bypasses the synth's master volume
  savePref("openstand-volume", value);
}

function applyVoicePreferences() {
  if (!score) return;
  // Vocal staves get the vocal-staff sound (scores with several parts only), and the Lead the saved
  // Lead sound unless the Lead is itself the vocal staff (see preferredPartSounds).
  Object.assign(player.voices, preferredPartSounds(score, preferredVocalSound, preferredLeadSound));
}

function populateTransposeSelect() {
  const sel = $("transpose-key");
  sel.replaceChildren();
  const tonal =
    baseKeyInfo && (baseKeyInfo.mode === "major" || baseKeyInfo.mode === "minor");
  const shifts = keyMenuShifts(); // named as heard and shown: o + u with the Tone popover's offset
  keyMenuNamed = shifts.join();
  for (let s = -12; s <= 12; s++) {
    const shown = shifts[s + 12];
    let label;
    if (tonal) {
      const kName = keyNameForFifths(
        fifthsAfterShift(baseKeyInfo.fifths, shown, baseKeyInfo.mode),
        baseKeyInfo.mode,
      );
      label = shown === 0 ? `${kName}` : `${kName} (${formatShift(shown)})`;
    } else {
      label = shown === 0 ? "Key: 0" : `Key: ${formatShift(shown)} st`;
    }
    sel.add(new Option(label, String(s)));
  }
  sel.value = String(transposeSemitones);
}

function updateKeyHeader() {
  const shift = score.semitones || 0; // the score's own shift: o + u on a recording with an offset
  const keyText = score.key
    ? shift
      ? `${score.key} (${formatShift(shift)})`
      : score.key
    : shift
      ? `${formatShift(shift)} st`
      : "";
  text("key", keyText);
  $("key").hidden = !keyText;
  $("key").previousElementSibling.hidden = !keyText;
  $("key").classList.toggle("transposed", shift !== 0);
}

async function setTranspose(nextSemitones) {
  if (!hasScore() && scoreless) return transposeSession(nextSemitones);
  if (!score || opening) return;
  if (waitForPrint()) {
    $("transpose-key").value = String(transposeSemitones); // the key menu keeps the key being printed
    return;
  }
  const target = Math.max(-12, Math.min(12, Math.trunc(Number(nextSemitones) || 0)));
  // The score is engraved at o + u: the practice shift plus the playing recording's offset.
  const engraved = engravedShift(target);
  if (target === transposeSemitones && engraved === (score.semitones || 0)) return;

  const seq = ++transposeToken;
  if (player.playing) pendingResume = true;
  const savedBeat = player.position();
  const savedRate = player.rate;
  const savedLoop = player.loop;
  const savedFirst = player.first;
  const savedLast = player.last;
  const savedMetro = player.metro;
  const savedCountIn = player.countIn;
  const savedVoices = { ...player.voices };
  const savedZoom = zoom;
  const savedScroll = $("paper-scroll").scrollTop;

  transposeSemitones = target;
  $("transpose-key").value = String(target);
  $("transpose-reset").hidden = target === 0;
  applyAudioKey(); // YouTube or a recording changes key now; the score follows once engraved
  player.pause();
  starting = false;
  updateTransport();

  try {
    const nextXml = transposeMusicXML(baseXml, engraved);
    const nextScore = parseMusicXML(nextXml, baseFilename);
    if (!nextScore.composer && baseComposer) nextScore.composer = baseComposer;
    nextScore.semitones = engraved; // the printed subtitle names the shift of the score it prints
    const drawn = view.setScore(nextScore);
    keyChange = drawn.catch(() => {}); // a print started meanwhile waits for the new key (printScore)
    await drawn;
    if (seq !== transposeToken) return;

    score = nextScore;
    setZoom(savedZoom);
    $("paper-scroll").scrollTop = savedScroll;
    player.setScore(score);
    player.rate = savedRate;
    player.loop = savedLoop;
    player.first = Math.min(savedFirst, score.measures.length - 1);
    player.last = Math.min(savedLast, score.measures.length - 1);
    player.metro = savedMetro;
    player.countIn = savedCountIn;
    player.voices = savedVoices;
    player.seek(savedBeat);
    lastBeat = undefined;
    lastPlaying = undefined;
    view.setPosition(player.beat);
    lightNotes();
    updateKeyHeader();
    makeWave();
    updateControls();
    updateTransport();

    if (pendingResume) {
      pendingResume = false;
      await togglePlay();
    }
  } catch (error) {
    pendingResume = false;
    dialog("Couldn’t transpose this score", error.message || "Transposition failed.");
  }
}

function updateControls() {
  if (!deckReady()) return;
  // The speed the source really plays: BPM on Sounds, percent on YouTube and Recording (YouTube's
  // own 0.05 steps, as it reports them).
  const speed = sourcePlaybackRate();
  const speedOptions = { source: audioSource, tempo: score?.tempo };
  const readout = speedReadout(speed, speedOptions);
  const tempoBox = $("tempo-input");
  tempoBox.value = readout.value;
  // Room for three digits always, so the deck does not shift when the tempo passes 99 or 100.
  tempoBox.style.width = Math.max(3, String(readout.value).length) + "ch";
  text("tempo-unit", readout.unit);
  if (tempoBox.getAttribute("aria-label") !== readout.label) tempoBox.setAttribute("aria-label", readout.label);
  const limits = audioSource === "synth" ? BPM_LIMITS : PERCENT_LIMITS;
  tempoBox.min = String(limits.min);
  tempoBox.max = String(limits.max);
  tempoBox.step = String(speedBoxStep(audioSource)); // the arrow keys: 5% on YouTube, else 1
  // Recording below 50%: a quiet hint, also the speed box's description.
  const hint = speedHint(speed, audioSource);
  text("speed-note", hint);
  if (hint) {
    tempoBox.setAttribute("aria-describedby", "speed-note");
    tempoBox.title = hint;
  } else {
    tempoBox.removeAttribute("aria-describedby");
    tempoBox.removeAttribute("title");
  }
  // A chip is on when the music really plays at that speed: BPM is whole numbers (75% of 66 BPM
  // is 50 BPM, 75.8%), and a YouTube recording plays at the speed YouTube reports.
  document
    .querySelectorAll("[data-speed]")
    .forEach((b) =>
      b.setAttribute(
        "aria-pressed",
        String(speedReadout(clampSpeed(b.dataset.speed / 100, speedOptions), speedOptions).value === readout.value),
      ),
    );

  $("transpose-key").value = String(transposeSemitones);
  $("transpose-reset").hidden = transposeSemitones === 0;
  $("transpose-down").disabled = transposeSemitones <= -12;
  $("transpose-up").disabled = transposeSemitones >= 12;

  // classList.toggle(name, undefined) flips the class, so always pass real booleans. A Sounds loop
  // doesn't loop a recording: the Loop button follows the loop of the source that plays.
  const looping = Boolean(player.loop) && audioSource === "synth";
  const metro = Boolean(player.metro);
  const countIn = Boolean(player.countIn);
  const loopState = loopToggleState();
  $("loop-toggle").setAttribute("aria-pressed", String(loopState.pressed));
  $("loop-toggle").classList.toggle("active", loopState.pressed);
  $("loop-toggle").classList.toggle("armed", loopState.armed);
  text("loop-btn-label", loopState.label);
  // Its invisible sizer reserves the widest loop name this score can show ("Loop 188–196" in a
  // 224-bar score), so the groups after it do not shift when a loop starts or moves.
  const digits = Math.max(2, ...(score?.measures || []).map((m) => String(m.label ?? "").length));
  $("loop-btn-label").dataset.sizer = `Loop ${"8".repeat(digits)}–${"8".repeat(digits)}`;

  $("metro-toggle").setAttribute("aria-pressed", String(metro));
  $("metro-toggle").classList.toggle("active", metro);
  $("countin-toggle").setAttribute("aria-pressed", String(countIn));
  $("countin-toggle").classList.toggle("active", countIn);

  // The metronome and count-in drive the sampled playback; a YouTube or own recording ignores them.
  // Loop works on every source.
  const recording = audioSource !== "synth";
  for (const id of ["metro-toggle", "countin-toggle"]) {
    $(id).disabled = recording;
    if (recording) $(id).title = "Works with Sounds playback";
  }
  $("loop-toggle").title = loopState.title;
  renderLoopExtras();
  if (!recording) {
    $("metro-toggle").title = "Metronome (M)";
    $("countin-toggle").title = "Count-in before playback (counts 7, 8, 9 in 9/8)";
  }

  // The score shows the loop: Sounds' measures, and on YouTube and Recording once synced the measures
  // a time loop that is on spans (its handles and pill then work as on Sounds, applyLoopRange). None
  // while syncing, when a tap on the score picks the measure to mark.
  const timeMeasures = recording && !syncing && currentLoop()?.on ? timeLoopMeasures(currentLoop()) : null;
  if (timeMeasures) view.setLoop(timeMeasures.first, timeMeasures.last, true);
  else view.setLoop(player.first, player.last, looping && !recording);

  // Without sheet music there is no Lead (its control is hidden then): it reads "Muted".
  const leadId = score?.leadPartId || score?.parts[0].id;
  const kind = player.voices[leadId];
  $("sound").value = kind || "muted";
  // Name the staff the Lead control plays ("Piano · Treble", or the vocal staff when it is the Lead).
  const leadPart = score?.parts.find((p) => p.id === leadId);
  const leadStaff = String(leadPart?.displayName || leadPart?.name || "").replace(/\s*\([^()]*\)$/, "");
  const leadIsVoice = (score?.vocalPartIds || []).includes(leadId);
  const soundLabel = leadStaff
    ? `Lead sound, plays ${leadStaff}${leadIsVoice ? " (the vocal staff)" : ""}`
    : "Lead instrument sound";
  if ($("sound").getAttribute("aria-label") !== soundLabel) {
    $("sound").setAttribute("aria-label", soundLabel);
    $("sound").title = soundLabel;
  }
  // Touch screens have no tooltip: a "Voice" tag on the control shows that it plays the singer's staff.
  const soundWrap = $("sound").parentElement;
  if ((soundWrap.dataset.plays || "") !== (leadIsVoice ? "Voice" : "")) {
    if (leadIsVoice) soundWrap.dataset.plays = "Voice";
    else delete soundWrap.dataset.plays;
  }
  $("sound-icon").innerHTML = icon(
    {
      piano: "Piano",
      drums: "Drum",
      violin: "Music2",
      vocal: "Mic",
      accordion: "AudioLines",
      muted: "VolumeX",
    }[kind || "muted"] || "Guitar",
    15,
  );

  $("source-synth").classList.toggle("active", audioSource === "synth");
  $("source-synth").setAttribute("aria-pressed", audioSource === "synth");
  $("source-youtube").classList.toggle("active", audioSource === "youtube");
  $("source-youtube").setAttribute("aria-pressed", audioSource === "youtube");
  $("source-recording").classList.toggle("active", audioSource === "recording");
  $("source-recording").setAttribute("aria-pressed", audioSource === "recording");
  if (audioSource !== "youtube" || !hasScore()) videoHidden = false; // V hides it for a while only
  $("youtube-dock").hidden = audioSource !== "youtube" || videoHidden;
  $("recording-dock").hidden = audioSource !== "recording";
  renderRecordingDock(); // also while hidden: back on Recording it never shows an old state
  renderSync(); // Sync score's dock button and bar (sync mode ends when its recording went)
  updateKeyTag();
  renderTone(); // the Tone button beside Key, and its popover
  // Loop, metronome, count-in and the Lead sound shape the sampled playback, not the recording.
  document.body.classList.toggle("youtube-source", audioSource === "youtube");
  // Any source other than the score's Sounds (YouTube now, a local recording later): small screens
  // give the Sounds-only controls' room to the score and the player (style.css).
  document.body.classList.toggle("source-recording", audioSource !== "synth");
  updateSessionControls();

  drawWave();
  refreshKeyHints(); // the keys the controls name follow the source (Ctrl+← or ←, Ctrl+1/2/3)
}

// Scrolls the score so the cursor is in view after an explicit jump while paused or playing:
// previous/next (and the arrow keys) when the cursor moved, the timeline, and a zoom while the
// cursor was showing. Taps on the score and loop edits never call this: that measure is already
// on screen, and scrolling under the finger would break double-tap-to-loop and loop-handle drags.
// Playback follow is the block in updateTransport. A "smooth" reveal glides only when the cursor
// is less than a screen away; a longer glide takes over a second and shows other music rushing by.
function revealCursor(behavior = "auto") {
  const scroller = $("paper-scroll");
  if (!scroller.offsetHeight) return;
  const cursor = $("paper").querySelector(".engraving-cursor:not([hidden])");
  if (!cursor) return;
  const viewport = scroller.getBoundingClientRect();
  const pos = cursor.getBoundingClientRect();
  const top = cursorScrollTarget({
    scrollTop: scroller.scrollTop,
    viewTop: viewport.top,
    viewBottom: viewport.bottom,
    cursorTop: pos.top,
    cursorBottom: pos.bottom,
  });
  if (top === null) return;
  const far = Math.abs(top - scroller.scrollTop) > scroller.clientHeight;
  scroller.scrollTo({ top, behavior: far ? "auto" : behavior });
}
// Whether any part of the cursor shows in the score area. A zoom keeps the cursor in view only if
// the reader was looking at it: one who scrolled elsewhere (or reads along with a recording that
// the cursor does not follow) keeps their scroll position.
function cursorOnScreen() {
  const scroller = $("paper-scroll");
  const cursor = $("paper").querySelector(".engraving-cursor:not([hidden])");
  if (!cursor || !scroller.offsetHeight) return false;
  const box = scroller.getBoundingClientRect();
  const pos = cursor.getBoundingClientRect();
  return cursorShows({ viewTop: box.top, viewBottom: box.bottom, cursorTop: pos.top, cursorBottom: pos.bottom });
}
// Short hops glide unless reduced motion is asked for; timeline jumps are instant.
const hopMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";

function updateTransport() {
  // A session without sheet music plays a video or a file: Sounds' position (player.score) is not
  // asked, and a session opened while the first score was still drawn has none.
  if (!deckReady() || (hasScore() && !player.score)) return;

  // Count-in visual badge (shows 7 -> 8 -> 9 for 9/8, or 1..N)
  $("count-overlay").hidden = !player.countingIn;
  if (player.countingIn) {
    text("count-number", player.countLabel);
  }

  // Synced (Sync score): the score follows YouTube or the Recording, through the hidden Sounds
  // position, which goes where the recording is in the score.
  const follow = followPosition();
  // Bar and beat are the sampled playback's position: a recording has no bars of its own, and the
  // hidden Sounds position would be stale (or moved by taps on the score) while it plays.
  if (audioSource === "synth") {
    const idx = player.measureIndex();
    const { pulse, total } = player.beatInMeasure();
    text(
      "bar-label",
      `Bar ${score.measures[idx].label}/${score.measures.length} · Beat ${pulse}/${total}`,
    );
    setBarSizer("");
    text("metro-btn-label", player.metro && player.playing ? `${pulse}/${total}` : "Metro");
  } else if (follow) {
    // Synced: the measure the recording plays ("Intro" before the first mark, "End" after the score).
    const idx = player.measureIndex();
    const { pulse, total } = player.beatInMeasure();
    text(
      "bar-label",
      follow.state === "intro"
        ? "Intro"
        : follow.state === "parked"
          ? "End"
          : `Bar ${score.measures[idx].label}/${score.measures.length} · Beat ${pulse}/${total}`,
    );
    setBarSizer(""); // the bar and beat, as on Sounds
    text("metro-btn-label", "Metro");
  } else {
    // Until the score is synced to it, a recording shows its time ("1:02.3"), or its loop (as it is
    // dragged, too). While there is a loop the readout keeps the room of the widest it can show.
    const loop = currentLoop();
    text("bar-label", loop?.on ? loopRangeLabel(loop) : clockTime(sourceTime()));
    setBarSizer(loop && loop.b !== null ? readoutSizer(sourceLength()) : "");
    text("metro-btn-label", "Metro");
  }

  const isPlaying =
    audioSource === "youtube"
      ? yt.playing
      : audioSource === "recording"
        ? Boolean(recordingMedia?.playing)
        : player.playing;

  if (audioSource === "youtube") {
    // The recording's own timeline. A cued video's length is known before its first play; with no
    // recording yet the timeline cannot seek.
    const length = ytDuration || yt.duration();
    text("elapsed", formatTime(ytCurrent));
    text("duration", length > 0 ? formatTime(length) : "–:––");
    setTimeSeek(length, ytCurrent);
  } else if (audioSource === "recording") {
    // The file's own timeline, in seconds; nothing to seek until a file is ready.
    const length = recordingReady() ? recordingMedia.duration : 0;
    const now = length > 0 ? recordingMedia.currentTime : 0;
    text("elapsed", formatTime(now));
    text("duration", length > 0 ? formatTime(length) : "–:––");
    setTimeSeek(length, now);
  } else {
    $("seek").disabled = false;
    text("elapsed", formatTime(player.seconds(player.beat) / player.rate));
    text("duration", formatTime(player.seconds(score.totalBeats) / player.rate));
    $("seek").min = 0;
    $("seek").max = score.totalBeats;
    $("seek").value = player.beat;
  }

  if ((audioSource === "synth" || follow) && lastBeat !== player.beat) {
    view.setPosition(player.beat);
    lightNotes();
    if ((follow ? isPlaying : player.playing) && $("paper-scroll").offsetHeight) {
      const cursor = $("paper").querySelector(".engraving-cursor:not([hidden])");
      const viewport = $("paper-scroll").getBoundingClientRect();
      // The loop the score shows: Sounds' own, or a synced time loop's measures (updateControls),
      // framed with every measure it plays (through a repeat between a 1st and a 2nd ending, more
      // than it marks) while the cursor is in one of them.
      const played = (audioSource === "synth" ? player.loop : follow) && view.loop.enabled ? loopPlayedMeasures() : null;
      const loop = played ? view.loopExtent(played) : null;
      if (loop && played.has(view.activeMeasure) && loop.bottom - loop.top < viewport.height - 48) {
        // The whole loop fits on screen: keep it framed instead of chasing the cursor between systems.
        if (loop.top < viewport.top + 12 || loop.bottom > viewport.bottom - 12)
          $("paper-scroll").scrollTop += loop.top - viewport.top - 36;
      } else if (cursor) {
        // A system taller than the score area (phones on their side) is still followed: its top
        // is kept in view instead of giving up on following.
        const pos = cursor.getBoundingClientRect();
        const tall = pos.height >= viewport.height - 20;
        const lost = tall
          ? pos.top > viewport.bottom - 24 || pos.bottom < viewport.top + 24
          : pos.bottom > viewport.bottom - 24 || pos.top < viewport.top + 12;
        if (lost) $("paper-scroll").scrollTop += pos.top - viewport.top - (tall ? 4 : 36);
      }
    }
    lastBeat = player.beat;
  }

  if (lastPlaying !== isPlaying) {
    $("play").innerHTML = icon(isPlaying ? "Pause" : "Play", 20);
    $("play").setAttribute("aria-label", isPlaying ? "Pause" : "Play");
    $("play").title = (isPlaying ? "Pause" : "Play") + " (Space)";
    lastPlaying = isPlaying;
  }

  text("status", deckStatus(isPlaying, follow));
  drawSessionWave();
  renderSync();
  if ((follow || syncing) && isPlaying) followFrames();
  drawWave();
}

// The deck's status line. One precedence for every source and for sessions without sheet music:
//   1. what is opening or counting in: the score, Sounds' samples, the count-in;
//   2. sync mode: a tap on the score picks the measure the next tap marks (syncDeckStatus);
//   3. YouTube and Recording only: the video being found, the file opening (recordingIdleText; in a
//      session, its own words: sessionStatusText);
//   4. the loop: a start waiting for B, the speed trainer's words while it runs, "Looping measures 5–8"
//      (or "Looping 0:12.4–0:19.8" until synced), and while paused how to adjust it (timeLoopStatus;
//      Sounds: soundsLoopStatus);
//   5. a session without sheet music: what plays, or what to do there (sessionStatusText);
//   6. the score following a synced recording ("Playing · The score follows · Tap a measure to jump");
//   7. what plays, or what to do on the source.
// follow: followPosition()'s answer, non-null while the score follows YouTube or the Recording (never
// in a session: sync needs a score).
function deckStatus(isPlaying, follow) {
  if (opening) return "Opening score…";
  if (starting) return "Loading sounds…";
  if (player.countingIn) return `Counting in · ${player.countLabel}`;
  if (syncing) return syncDeckStatus(isPlaying);
  if (audioSource === "synth") {
    if (player.loop && isPlaying) return soundsLoopStatus();
    if (armedLoop?.source === "synth" || (trainer.on && player.loop)) return soundsLoopStatus();
    if (isPlaying) return narrowScreen() ? "Playing · Tap a bar to jump" : "Playing · Tap a measure to jump or press Loop";
    // Phones: where the line is narrow it takes two lines, "Tap: jump ·" over "Double-tap: loop" (deck.css).
    return narrowScreen() ? "Tap: jump · Double-tap: loop" : "Tap a measure to jump · Double-tap or drag handles to loop";
  }
  if (!isPlaying && audioSource === "youtube" && ytPlayWhenMatched)
    return narrowScreen() ? "Finding the recording…" : "Finding the recording · it plays when found";
  if (!isPlaying && audioSource === "recording" && recordingState.phase !== "ready")
    return hasScore() ? recordingIdleText() : sessionStatusText(isPlaying);
  const loopWords = timeLoopStatus(isPlaying);
  if (loopWords) return loopWords;
  if (!hasScore()) return sessionStatusText(isPlaying);
  if (follow) return syncDeckStatus(isPlaying);
  if (isPlaying) return `Playing ${audioSource === "youtube" ? "YouTube recording" : "your recording"}`;
  if (audioSource === "recording") return recordingIdleText();
  return narrowScreen() ? "Tap Loop to repeat a part" : "YouTube recording · Metronome and count-in work with Sounds";
}

function makeWave() {
  waveform = Array(300).fill(0);
  for (const n of score.events) {
    const start = Math.floor((n.beat / score.totalBeats) * waveform.length);
    const span = Math.max(
      1,
      Math.ceil((n.duration / score.totalBeats) * waveform.length),
    );
    for (let j = 0; j < span && start + j < waveform.length; j++)
      waveform[start + j] += n.velocity * (1 - (0.78 * j) / span);
  }
  const peak = Math.max(1, ...waveform);
  waveform = waveform.map((x) => x / peak);
}

function drawWave() {
  if (!waveform.length || !deckReady()) return;
  const canvas = $("waveform"),
    w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w || !h) return;
  const scale = window.devicePixelRatio || 1;
  if (
    canvas.width !== Math.round(w * scale) ||
    canvas.height !== Math.round(h * scale)
  ) {
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, w, h);
  // A cued recording's length is known before its first play (seeking it moves this cursor too).
  const ytLength = audioSource === "youtube" ? ytDuration || yt.duration() : 0;
  // Recording: the file's own peaks and length (flat until a file is ready).
  const recLength = audioSource === "recording" && recordingReady() ? recordingMedia.duration : 0;
  // YouTube and Recording show the whole media, or the loop's zoom window (src/practice/timeline.js).
  const view = timelineView(audioSource === "youtube" ? ytLength : recLength, timelineZoom);
  const peaks = audioSource === "recording" ? recordingPeaks(Math.ceil(w / 4), view.start, view.end) : null;
  const progress =
    audioSource === "youtube"
      ? ytLength > 0
        ? (ytCurrent - view.start) / (view.end - view.start)
        : 0
      : audioSource === "recording"
        ? recLength > 0
          ? (recordingMedia.currentTime - view.start) / (view.end - view.start)
          : 0
        : player.beat / score.totalBeats;
  const cursor = Math.min(w - 1, Math.max(0, w * progress));
  // Zoomed, the play head can be outside the window: no cursor then, and all or nothing played.
  const cursorShown = progress >= 0 && progress <= 1;
  const played = cursorShown ? cursor : progress > 1 ? w : -1;
  // A loop in seconds on YouTube or Recording (setTimeLoop) is drawn like a Sounds loop.
  const timeLoop = audioSource !== "synth" ? currentLoop() : null;
  const timeLength = audioSource === "youtube" ? ytLength : recLength;
  const bounds =
    audioSource === "synth" && player.loop
      ? player.bounds().map((b) => (b / score.totalBeats) * w)
      : timeLoop?.on && timeLoop.b !== null && timeLength > 0
        ? [timeLoop.a, timeLoop.b].map((t) => Math.min(w, Math.max(0, timeToX(t, view, w))))
        : null;
  const colors = WAVE_COLORS[look.shown];
  if (bounds) {
    ctx.fillStyle = colors.loop;
    ctx.fillRect(bounds[0], 0, bounds[1] - bounds[0], h);
  }
  // YouTube has no peaks: a plain time track (drawRuler).
  if (audioSource === "youtube") drawRuler(ctx, { view, width: w, height: h, played, bounds, colors });
  else for (let x = 0; x < w; x += 4) {
    const val = peaks
      ? peaks[Math.min(peaks.length - 1, x / 4)]
      : waveform[
          Math.min(waveform.length - 1, Math.floor((x / w) * waveform.length))
        ];
    const height = 2 + val * (h - 3);
    ctx.fillStyle =
      x <= played
        ? colors.played
        : bounds && x >= bounds[0] && x < bounds[1]
          ? colors.inLoop
          : colors.rest;
    ctx.fillRect(x, (h - height) / 2, 2, height);
  }
  drawSyncTicks(ctx, view, w, h); // none on Sounds, nor until the score is synced
  if (audioSource !== "synth") drawLoopLines(ctx, { loop: currentLoop(), view, width: w, height: h, colors });
  if (cursorShown) {
    ctx.fillStyle = colors.cursor;
    ctx.fillRect(cursor, 0, 2, h);
  }
  renderGrips(view, w);
}

// ── YouTube recording ──────────────────────────────────────────────────────────────────────────
// The score a YouTube recording belongs to: its library key (an opened file has the key it gets in
// Library > Saved on device, see openFile), or its title if no key could be made for it.
const ytScoreKey = () => currentKey || score?.title || null;

// The speed the current audio source really plays at.
function sourcePlaybackRate() {
  // YouTube: the speed it reports, else the 0.05 step it is asked for; Recording: 25–200%.
  const reported = audioSource === "youtube" && ytVideo ? yt.actualRate() : 0;
  return playedRate(player.rate, audioSource, { reported }) ?? player.rate;
}

// Only explicit choices are saved per score (see youtube.js for the stored format).
function savedYouTubePick(key = ytScoreKey()) {
  if (!key) return null;
  try {
    // Opened files used to keep their pick under the score's title: it moves to the file's key.
    if (key === ytScoreKey()) moveTitleKeyedPref(localStorage, "openstand-yt:", score?.title, key);
    return parseSavedYouTubePick(localStorage.getItem(`openstand-yt:${key}`));
  } catch {
    return null;
  }
}

function forgetYouTubePick(videoId, key = ytScoreKey()) {
  if (!key || !videoId || savedYouTubePick(key)?.videoId !== videoId) return;
  try {
    localStorage.removeItem(`openstand-yt:${key}`);
  } catch {}
}

// An explicit choice is saved once YouTube has cued or played it, so a dead link is never kept.
function commitYouTubePick(videoId) {
  const pick = ytPendingPick;
  if (!pick || pick.video.videoId !== videoId) return;
  ytPendingPick = null;
  if (pick.key) savePref(`openstand-yt:${pick.key}`, serializeYouTubePick(pick.video));
}

// YouTube cued or started a recording: a pasted link gets the video's real title, and an
// explicit choice is saved.
function youTubeVideoLoaded({ videoId, title, channel }) {
  const video = ytVideo?.videoId === videoId ? ytVideo : null;
  const placeholder = video && (video.direct || video.title === `YouTube video (${videoId})`);
  if (placeholder && title && video.title !== title) {
    video.title = title;
    if (channel) video.channel = channel;
    if (!video.duration && yt.duration() > 0) video.duration = formatTime(yt.duration());
    showYouTubeChoices();
    text("yt-channel", [video.channel, video.duration].filter(Boolean).join(" · "));
    const key = ytScoreKey();
    if (savedYouTubePick(key)?.videoId === videoId) savePref(`openstand-yt:${key}`, serializeYouTubePick(video));
  }
  commitYouTubePick(videoId);
  if (video && audioSource === "youtube") showYouTubeSpeed();
  if (video && !hasScore()) sessionVideoLoaded(video);
  // This score's loop on this video comes back (the media cleared the previous video's loop).
  restoreYouTubeLoop(videoId);
}

// The recording can't play here (blocked from embedding or removed): try the next candidate.
function youTubeFallback({ video, code, failedId, autoPlay }) {
  if (!failedId || failedId !== ytVideo?.videoId) return; // not the recording the dock shows
  if (ytPendingPick?.video.videoId === failedId) ytPendingPick = null;
  forgetYouTubePick(failedId);
  forgetSessionVideo(failedId);
  if (audioSource === "youtube") message(`${youTubeErrorMessage(code)} Trying the next recording.`);
  void selectYouTubeVideo(video, autoPlay, { note: `${youTubeErrorLabel(code)} · Trying the next one` });
}

function youTubeError({ code, kind, failedId }) {
  if (!failedId || failedId !== ytVideo?.videoId) return; // not the recording the dock shows
  if (ytPendingPick?.video.videoId === failedId) ytPendingPick = null;
  showYouTubeChoices();
  if (kind === "config") {
    // Every video would fail the same way: say so instead of running through the list. The dock
    // keeps saying so until another recording loads or this one plays. Play then explains a
    // refused embed (153), and loads the recording again after other player errors.
    const retry = youTubeErrorRetryable(code);
    ytError = {
      videoId: failedId,
      retry,
      status: `${youTubeErrorLabel(code)} · ${retry ? "Press Play to try again" : "Use Open on YouTube"}`,
      message: youTubeErrorMessage(code),
    };
    text("yt-status", ytError.status);
    if (audioSource === "youtube") message(ytError.message);
  } else {
    // No candidate is left to fall back to (the demo score has none): Search finds another.
    forgetYouTubePick(failedId);
    forgetSessionVideo(failedId);
    text("yt-status", `${youTubeErrorLabel(code)} · Use Search`);
    if (audioSource === "youtube") message(`${youTubeErrorMessage(code)} Use Search to pick another recording.`);
  }
  updateTransport();
}

// Fills the recording selector in the YouTube dock with the current search results.
function showYouTubeChoices(placeholder = "") {
  const select = $("yt-candidates");
  const videos = (yt.videos || []).map((v) => (v.videoId === ytVideo?.videoId ? ytVideo : v));
  if (ytVideo && !videos.includes(ytVideo)) videos.unshift(ytVideo);
  select.replaceChildren();
  if (placeholder || !videos.length) {
    select.append(new Option(placeholder || "No recordings found", ""));
    select.disabled = true;
    return;
  }
  for (const v of videos) {
    const failed = yt.failures.get(v.videoId);
    const flag = failed === 100 ? "Unavailable · " : yt.blockedIds.has(v.videoId) ? "Can’t be embedded · " : "";
    const label = [v.title, v.channel, v.duration].filter(Boolean).join(" · ");
    const option = new Option(flag + label, v.videoId);
    option.disabled = Boolean(flag) && v.videoId !== ytVideo?.videoId;
    select.append(option);
  }
  select.value = ytVideo?.videoId || "";
  select.disabled = false;
}

// The speed YouTube reports for the recording, and whether it is the tempo control's (or the
// player error that stops this recording, which matters more). The dock's status line is one
// short line (about 210 px on a 1024 px window): keep these, and the other dock statuses, brief.
function showYouTubeSpeed() {
  if (ytError && ytError.videoId === ytVideo?.videoId) return text("yt-status", ytError.status);
  if (yt.ratePending()) return; // YouTube's rate event will report the new speed
  const actual = yt.actualRate();
  if (!actual) return;
  const wanted = player.rate;
  const percent = (r) => `${Math.round(r * 100)}%`;
  text(
    "yt-status",
    `Speed ${percent(actual)} · ` +
      (Math.abs(actual - wanted) < 0.02
        ? "follows the tempo control"
        : yt.rateOverride
          ? "set in YouTube’s player"
          : wanted < 0.25
            ? "YouTube’s slowest"
            : wanted > 2
              ? "YouTube’s fastest"
              : `closest to tempo ${percent(wanted)}`),
  );
}

// Shows a recording in the dock and loads it: played when autoPlay is set, otherwise cued. The
// recording already loaded keeps its position. remember: an explicit choice (picker, pasted link,
// candidate list), saved for this score once YouTube has cued or played it. start: seconds to begin
// at (a link's start time).
async function selectYouTubeVideo(video, autoPlay = false, { remember = false, note = "", start = 0 } = {}) {
  if (!video?.videoId) return;
  const changed = video.videoId !== yt.videoId;
  ytVideo = video;
  if (!hasScore()) sessionVideoChosen(video); // the video is the session: its title, recents, last
  ytMatchedKey = ytScoreKey();
  if (audioSource === "youtube") refreshTone(); // the tone saved for this video and score
  ytMatching = false; // a recording is chosen: Play plays it even if a search is still running
  ytPlayWhenMatched = false;
  if (remember) ytPendingPick = { key: ytScoreKey(), video };
  else if (ytPendingPick?.video.videoId !== video.videoId) ytPendingPick = null;
  if (changed) {
    ytCurrent = 0;
    ytDuration = 0;
    ytError = null; // another recording gets its own chance
    // The loop, a start waiting for its end and the zoom were the previous recording's: they go now,
    // so nothing is set on this one from the other's times (its own saved loop comes back once cued).
    forgetTimeLoopState("youtube");
    ytMedia.setLoop(null);
    if (videoHidden) showVideo(); // V hid the other video: this one shows
  }
  $("youtube-dock").classList.remove("yt-empty");
  showYouTubeChoices();
  text("yt-channel", [video.channel, video.duration].filter(Boolean).join(" · "));
  text("yt-status", note || "Loading recording…");
  const ext = $("yt-external");
  ext.href = `https://www.youtube.com/watch?v=${encodeURIComponent(video.videoId)}`;
  ext.hidden = false;
  updateTransport();
  try {
    yt.setRate(player.rate);
    await yt.loadVideo(video.videoId, autoPlay, start);
    if (ytVideo !== video) return;
    if (remember && yt.isLoaded(video.videoId)) commitYouTubePick(video.videoId);
    // A new recording reports its speed once YouTube has cued it (youTubeVideoLoaded).
    if (!changed && audioSource === "youtube") showYouTubeSpeed();
    // The video already in the player (a session opened for it, a new score that picks it too) is not
    // cued again: its loop for what is open now comes back here, once (restoreYouTubeLoop).
    if (!changed && yt.isLoaded(video.videoId)) restoreYouTubeLoop(video.videoId);
    // Chosen again after the player failed it: say why it still doesn't play.
    if (!changed && autoPlay && ytError?.videoId === video.videoId && audioSource === "youtube")
      message(ytError.message);
  } catch (err) {
    if (ytVideo !== video) return;
    if (ytPendingPick?.video === video) ytPendingPick = null;
    text("yt-status", "Player didn’t load · Check the network");
    if (audioSource === "youtube") message(err.message || "Could not load the YouTube player.");
  }
  updateTransport();
}

const YT_SEARCH_STATUS = {
  offline: ["YouTube search unavailable", "Offline · Press Play to search again"],
  "rate-limited": ["YouTube is limiting searches", "Searches paused · Paste a link in Search"],
  consent: ["YouTube asked for cookie consent", "Cookie consent · Paste a link in Search"],
  unavailable: ["YouTube search unavailable", "Search isn’t answering · Try again soon"],
};

// Finds this score's recording. A saved choice loads straight away (the search then only adds the
// other candidates); otherwise the best search result is cued. The previous score's recording is
// cleared first, so Play cannot resume it: Play pressed during the search (or autoPlay) starts the
// recording once it is found.
async function autoMatchYouTubeForScore(autoPlay = false) {
  if (!score) return;
  const key = ytScoreKey();
  const ticket = ++ytSearchToken;
  const stale = () => ticket !== ytSearchToken || ytScoreKey() !== key;
  yt.clear();
  ytVideo = null;
  ytPendingPick = null;
  ytError = null;
  ytMatchedKey = key;
  ytMatching = false;
  ytPlayWhenMatched = false;
  ytCurrent = 0;
  ytDuration = 0;
  $("youtube-dock").classList.add("yt-empty");
  $("yt-external").hidden = true;
  text("yt-channel", "");
  const saved = savedYouTubePick(key);
  const query = buildYouTubeQuery(score.title, score.composer);
  const playing = () => audioSource === "youtube";

  if (saved?.manual) {
    yt.videos = [saved];
    void selectYouTubeVideo(saved, autoPlay && playing());
    // A demo song isn't a published song: a search would only add unrelated videos (and offer one of
    // them if the pick stops working; the dock then says to use Search instead).
    if (isDemoKey(currentKey)) return;
    try {
      const results = await searchYouTubeVideos(query);
      if (stale()) return;
      const current = ytVideo || saved;
      yt.videos = orderYouTubeCandidates({ ...current, manual: true }, results).list;
      showYouTubeChoices();
      // The saved recording is gone (removed or no longer embeddable): cue the closest match.
      if (ytVideo && yt.blockedIds.has(ytVideo.videoId)) {
        const next = yt.videos.find((v) => !yt.blockedIds.has(v.videoId));
        if (next) void selectYouTubeVideo(next, false, { note: "Saved pick unavailable · Closest match" });
      }
    } catch {
      // Offline: the saved recording still loads; the other candidates come with the next search.
    }
    return;
  }

  if (isDemoKey(currentKey)) {
    // A demo song isn't a published song, so a search would only find unrelated videos.
    showYouTubeChoices("Use Search to choose a recording");
    text("yt-status", "Demo songs have no recording · Use Search");
    if (autoPlay) message("Demo songs have no YouTube recording. Use Search to choose one.");
    updateTransport();
    return;
  }

  ytMatching = true;
  ytPlayWhenMatched = autoPlay;
  showYouTubeChoices(`Searching for “${query}”…`);
  text("yt-status", "Searching YouTube…");
  updateTransport();
  try {
    const results = await searchYouTubeVideos(query);
    if (stale()) {
      if (ticket === ytSearchToken) ytMatching = ytPlayWhenMatched = false;
      return;
    }
    ytMatching = false;
    const play = ytPlayWhenMatched && playing();
    ytPlayWhenMatched = false;
    const { chosen, list } = orderYouTubeCandidates(saved, results);
    if (ytVideo) {
      // A recording was picked while the search ran: keep it first.
      yt.videos = [ytVideo, ...list.filter((v) => v.videoId !== ytVideo.videoId)];
      showYouTubeChoices();
      return;
    }
    yt.videos = list;
    if (!chosen) {
      showYouTubeChoices("No recordings found");
      text("yt-status", "No recording found · Use Search");
      if (play) message(`YouTube found no recording for “${query}”. Use Search to find one or paste a link.`);
      updateTransport();
      return;
    }
    if (!playing()) {
      // Sounds was chosen meanwhile: the recording is cued when YouTube is chosen again.
      ytVideo = chosen;
      showYouTubeChoices();
      return;
    }
    await selectYouTubeVideo(chosen, play);
  } catch (err) {
    if (stale()) {
      if (ticket === ytSearchToken) ytMatching = ytPlayWhenMatched = false;
      return;
    }
    ytMatching = false;
    ytPlayWhenMatched = false;
    if (ytVideo) {
      // A recording was picked while the search ran: it stays listed and playing, and the failed
      // search (which would only have added candidates) isn't reported over it.
      yt.videos = [ytVideo, ...(yt.videos || []).filter((v) => v.videoId !== ytVideo.videoId)];
      showYouTubeChoices();
      updateTransport();
      return;
    }
    const [placeholder, status] = YT_SEARCH_STATUS[err.kind] || YT_SEARCH_STATUS.offline;
    showYouTubeChoices(placeholder);
    text("yt-status", status);
    // The dock's status line is short (and hidden on phones): give the full reason too.
    if (playing()) message(err.message || "Could not reach YouTube search.");
    updateTransport();
  }
}

async function setAudioSource(nextSource) {
  if (nextSource === audioSource) return;
  if (!hasScore()) return; // a session without sheet music plays its own video or file only
  player.pause();
  yt.pause();
  recordingMedia?.pause();
  starting = false;
  ytPlayWhenMatched = false;
  pendingResume = false; // a key change still being drawn must not start the new source
  // The loop belongs to the source: a start waiting for its end, the timeline's zoom and the speed
  // trainer stay with the one that played.
  armedLoop = null;
  loopDraft = null;
  timelineZoom = null;
  if (trainer.on) stopTrainer("Speed trainer off");
  // The score keeps the key it shows: the new source plays the shift that goes with its offset
  // (src/practice/key.js), and its audio moves by that shift plus its cents.
  const shown = engravedShift();
  audioSource = nextSource;
  syncTone(); // the tone saved for the new source's video or file
  transposeSemitones = shiftForSource(shown, sourceOffset());
  lastPlaying = undefined;
  applyAudioKey();
  updateControls();
  updateTransport();
  // Past the score's ±12 the offset cannot be kept: the score is engraved again.
  if (score && engravedShift() !== (score.semitones || 0)) void setTranspose(transposeSemitones);
  if (audioSource !== "youtube") return;
  if (ytMatchedKey === ytScoreKey() && (ytMatching || ytVideo)) {
    // Back from Sounds on the same score: the same recording, where it was, without a new search.
    if (ytVideo && ytVideo.videoId !== yt.videoId) await selectYouTubeVideo(ytVideo, false);
    else if (ytVideo) {
      ytCurrent = yt.currentTime();
      ytDuration = yt.duration() || ytDuration;
      // The score opened again meanwhile (on Sounds): its loop on this video comes back here, as
      // the video is not cued again. One still being cued gets it then (youTubeVideoLoaded).
      if (yt.isLoaded(ytVideo.videoId)) restoreYouTubeLoop(ytVideo.videoId);
      showYouTubeSpeed();
      updateControls();
      updateTransport();
    }
    return;
  }
  await autoMatchYouTubeForScore(false);
}

// The YouTube search: the dock's Search (a recording for this score), and "Practice a new song"
// (searchYouTubeFromChooser), which passes options: query (searched straight away), title, and
// pick(video) for a chosen result in place of saving it as the score's recording.
function showYouTubePicker(options = {}) {
  // Without sheet music the dock's Search finds another video for the session.
  const { query = null, title = hasScore() ? "Choose YouTube recording" : "Find on YouTube", pick = null } =
    options instanceof Event ? {} : options;
  const wrap = document.createElement("div");
  wrap.className = "yt-picker";
  const form = document.createElement("form");
  form.className = "yt-search-row";
  const input = document.createElement("input");
  input.type = "search";
  input.value = query ?? (score ? buildYouTubeQuery(score.title, score.composer) : "");
  input.placeholder = "Search YouTube or paste video URL…";
  const btn = document.createElement("button");
  btn.type = "submit";
  btn.className = "tool-pill primary-pill";
  btn.textContent = "Search";
  form.append(input, btn);

  const list = document.createElement("div");
  list.className = "yt-results";

  const renderItems = (items) => {
    list.replaceChildren();
    if (!items.length) {
      const empty = document.createElement("p");
      empty.className = "empty";
      empty.textContent = "No videos found. Try another search or paste a YouTube link.";
      list.append(empty);
      return;
    }
    for (const v of items) {
      const row = document.createElement("button");
      row.type = "button";
      row.className =
        "yt-result-row" + (v.videoId === ytVideo?.videoId ? " current" : "");
      const thumb = document.createElement("img");
      thumb.src = `https://i.ytimg.com/vi/${encodeURIComponent(v.videoId)}/mqdefault.jpg`;
      thumb.alt = "";
      thumb.loading = "lazy";
      const copy = document.createElement("div");
      copy.className = "yt-result-copy";
      const strong = document.createElement("strong");
      strong.textContent = v.title;
      const small = document.createElement("small");
      small.textContent = [v.channel, v.duration].filter(Boolean).join(" · ");
      copy.append(strong, small);
      row.append(thumb, copy);
      row.onclick = (e) => {
        // The second click of a double click (detail 2) on a result drawn under it was aimed at a Search
        // where the result now is (New song's, which the YouTube search replaced, or the YouTube search's
        // own, with words already searched or a link): it picks nothing. A key (detail 0) picks, and so
        // does a still mouse's third quick click (3).
        if (e.detail === 2) return;
        wrap.dataset.picked = "1"; // a video chosen (findYouTubeRecording)
        $("dialog").close();
        if (pick) return void pick(v);
        // An explicit choice: it plays, joins the dock's candidates (a pasted link included) and
        // is saved for this score.
        yt.videos = [v, ...(yt.videos || []).filter((x) => x.videoId !== v.videoId)];
        void selectYouTubeVideo(v, true, { remember: true });
      };
      list.append(row);
    }
  };

  form.onsubmit = async (e) => {
    e.preventDefault();
    btn.disabled = true;
    btn.textContent = "Searching…";
    try {
      // The dock keeps the score's own candidates; these results only fill this list.
      renderItems(await searchYouTubeVideos(input.value));
    } catch (err) {
      const note = document.createElement("p");
      note.className = "empty";
      note.textContent = err.message;
      list.replaceChildren(note);
    } finally {
      btn.disabled = false;
      btn.textContent = "Search";
    }
  };

  wrap.append(form, list);
  dialog(title, wrap);
  if (query == null && yt.videos?.length) renderItems(yt.videos);
  else if (!input.value.trim()) {
    // Nothing to search for yet (Find on YouTube with an empty search box): what to type.
    const hint = document.createElement("p");
    hint.className = "empty";
    hint.textContent = "Type a song or an artist, or paste a YouTube link.";
    list.replaceChildren(hint);
    input.focus(); // where to type it (not the dialog's close button)
  } else form.requestSubmit();
}

// ── Sources: Sounds, YouTube and Recording (the user's own audio file) ───────────────────────────
// YouTube and Recording share one interface (src/practice/media.js). A Recording is an audio file
// attached to the open score (openAudioFile). Its engine (src/audio/recording.js) runs on the
// app's AudioContext: the worklet player, which changes key, or the <audio> fallback, which says
// why it cannot (fallbackReason).

// The source buttons.
function setSourceSynth() {
  void setAudioSource("synth");
}
function setSourceYouTube() {
  void setAudioSource("youtube");
}
// The first switch to Recording on a score with no file opens the file chooser, from this click
// (which lets it open). Cancelled, the dock stays and offers the file again.
function setSourceRecording() {
  // A score with a recording attached gets it back: from this device, or "Choose <name> again".
  if (audioSource !== "recording" && recordingState.phase === "empty" && scoreRecording) {
    void setAudioSource("recording");
    void restoreScoreRecording();
    return;
  }
  const ask = audioSource !== "recording" && !recordingAsked && recordingState.phase === "empty";
  void setAudioSource("recording");
  if (ask) {
    recordingAsked = true;
    chooseAudioFile();
  }
}

// Opens the chooser for the Recording's audio file (#recording-file).
function chooseAudioFile() {
  $("recording-file").click();
}

// The media of the time source that plays: YouTube's, or the Recording's once its engine is made.
// null on Sounds.
function currentMedia() {
  if (audioSource === "youtube") return ytMedia;
  if (audioSource === "recording") return recordingMedia;
  return null;
}

// Whether the session has sheet music: false in a session without one (a YouTube video or an audio
// file on its own), which hides what needs a score (metronome, count-in, instrument view,
// TAB, print) and keys what it saves by NO_SCORE and its own source key ("yt:<id>", "rec:…").
function hasScore() {
  return Boolean(score);
}

// "score" while a score is open; "youtube" or "recording" in a session without sheet music.
function sessionKind() {
  return hasScore() ? "score" : audioSource;
}

// What the controls can do on the source that plays (src/practice/sessions.js).
function currentCapabilities() {
  return sourceCapabilities(audioSource, {
    hasScore: hasScore(),
    synced: Boolean(followingSync()),
    ...capabilityOptions(currentMedia()),
  });
}

const recordingReady = () =>
  Boolean(recordingMedia) && recordingState.phase === "ready" && recordingMedia.duration > 0;

// The open recording's one key for everything kept per file, its loop, tone and sync
// ("rec:<bytes>:<ms>:<fingerprint>", sessions.js recordingFileKey: the file's size, length and content
// fingerprint, the same key as its session, its recent entry and its copy kept on this device), or
// null until a file is ready: openAudioFile sets all three with the ready state, before any restore
// or save. (Not sessions.js recordingKey, the storage key of a score's own recording.)
function openRecordingKey() {
  if (recordingState.phase !== "ready") return null;
  const { size, duration, fp } = recordingState;
  return recordingFileKey({ size, duration, fp });
}

// Where a time source is, in seconds (YouTube: as it last reported).
function sourceTime() {
  if (audioSource === "youtube") return ytCurrent;
  if (audioSource === "recording") return recordingReady() ? recordingMedia.currentTime : 0;
  return player.seconds(player.beat) / player.rate;
}

// Opens an audio file and plays it as the Recording. The dock shows the progress, then
// the file's name and length (or why it could not open). file: a File, or a Blob with options.name.
// attach: where it goes (src/practice/scoreless.js audioOpenTarget):
//   true    the open score's Recording; a toast says "Playing along with <title>", with the action
//           "Open without sheet music instead". With no score open it is like false.
//   false   a session without sheet music (Practice a new song, the library's Open an audio file);
//           its toast says "“<name>” is ready to play."
//   "auto"  Open, drag and drop and "Open with": the open score's, unless none is open or it is the
//           demo the app starts with, which the user never chose.
// kept: the file came from this device's store, so it is not kept again; quiet: no toast (a
// recording coming back); fp: the file's fingerprint when known (src/practice/fingerprint.js, a kept
// file's), else it is read from the file while it decodes. Otherwise the file is kept on this device
// when it fits (keepRecordingFile). From a score, a session starts only once the file plays: a file
// that cannot be played leaves the score open, its Recording dock saying why.
// Resolves the file's {duration, sampleRate, channels, sourceChannels}, or null when it did not open
// or a newer file took over. An empty file is refused at once with a toast, and the recording that is
// open stays.
async function openAudioFile(file, { attach = true, name, kept = false, quiet = false, fp = "" } = {}) {
  if (!file) return null;
  const label = String(name || file.name || "").trim() || "Recording";
  if (file.size === 0) {
    message(emptyError(label).message);
    return null;
  }
  let target =
    attach === "auto"
      ? audioOpenTarget({ hasScore: hasScore(), demoUnchosen })
      : attach && hasScore()
        ? "attach"
        : "session";
  // A session without sheet music starts now, named after the file (not during a print or while a
  // score opens). A file the user just chose leaves a score only once it plays (below); a kept file,
  // which played before, at once.
  const leaving = target === "session" && hasScore() && !kept;
  if (leaving && !canLeaveScore()) return null;
  if (target === "session" && !leaving && !leaveScore("recording", { kind: "recording", name: label })) return null;
  sessionTicket++; // a session still coming back from the store gives way to this file
  const ticket = ++recordingTicket;
  const current = () => ticket === recordingTicket;
  recordingAsked = true;
  recordingState = { phase: "loading", name: label, stage: "starting" };
  recordingWave = null;
  recordingKept = null;
  lastAttach = null;
  // The file's fingerprint, read while it decodes: with its size and length, the key it is kept under.
  const print = isFingerprint(fp) ? Promise.resolve(fp) : fileFingerprint(file).catch(() => "");
  if (leaving) roomTab(false); // the score's Recording dock shows the file opening
  // A start waiting for its end and the zoom were the previous file's (its loop goes when this one
  // loads): B must not make a loop on this file from the other's times.
  forgetTimeLoopState("recording");
  if (audioSource !== "recording") await setAudioSource("recording");
  else {
    recordingMedia?.pause();
    updateControls();
    updateTransport();
  }
  try {
    const media = await ensureRecordingMedia();
    if (!current()) return null;
    const info = await media.load(file, {
      name: label,
      onProgress: ({ stage, fraction }) => {
        if (!current()) return;
        recordingState = { ...recordingState, stage, fraction };
        renderRecordingDock();
      },
    });
    if (!info || !current()) return null;
    const filePrint = await print;
    if (!current()) return null;
    if (leaving && opening) {
      // A score is opening meanwhile: it starts without this file.
      detachRecording();
      updateControls();
      updateTransport();
      return null;
    }
    recordingState = {
      phase: "ready",
      name: label,
      // With the duration, the size and the fingerprint key the file: sessions.js recordingFileKey for
      // its session, recent entry and kept copy, and openRecordingKey for its loop, tone and sync.
      size: file.size,
      fp: filePrint,
      duration: info.duration,
      channels: info.channels,
      sourceChannels: info.sourceChannels,
    };
    recordingWave = null;
    // The file plays: the score gives way to its session now. Refused while a print runs: the file
    // plays along with the score, and the toast offers it on its own.
    if (leaving && !leaveScore("recording", { kind: "recording", name: label })) target = "attach";
    // What is kept of it: the session's entry (Library > Recordings, the last session), or the
    // score's attached recording; and, when it fits, the file itself.
    const meta = recordingMeta({ name: label, size: file.size, duration: info.duration, type: file.type, fp: filePrint });
    if (target === "session") startRecordingSession(meta);
    else attachRecording(meta, ticket);
    if (kept) recordingKept = true;
    else if (meta) void keepRecordingFile(meta, file, ticket);
    // Its loop and its tone come back: this score's, or without sheet music the session's (kept per
    // score and file, openRecordingKey). After leaveScore, whose resets would drop them.
    restoreTimeLoop("recording", media);
    if (audioSource === "recording") refreshTone();
    else syncTone("recording");
    updateControls();
    updateTransport();
    // The toast (the app's live region) also says why the key cannot change on the <audio>
    // fallback. None once the user went to another source, or while a score opens: that score
    // starts without this file. A file opened on its own (a session without sheet music) is
    // announced by its own name.
    if (audioSource === "recording" && !opening && !quiet) {
      const reason = media.fallbackReason ? `. ${media.fallbackReason}` : "";
      if (target === "attach" && score)
        message(`Playing along with ${score.title}${reason}`, {
          label: "Open without sheet music instead",
          run: openWithoutSheetMusic,
        });
      else if (target === "session") message(`“${label}” is ready to play${reason || "."}`);
    }
    return info;
  } catch (error) {
    if (!current()) return null;
    // The engine stopped, or never started: the next file gets a new one.
    if (error?.code === "engine" || !recordingMedia) closeRecordingEngine();
    recordingState = { phase: "error", name: label, error: error?.message || "" };
    recordingWave = null;
    updateControls();
    updateTransport();
    if (audioSource === "recording") message(error?.message || "This file could not be played.");
    return null;
  }
}

// The Recording engine on the app's AudioContext, made once (and again after it stops), with the
// app's speed, volume and, on Recording, key. The context may still be suspended: play() resumes it
// inside the click.
async function ensureRecordingMedia() {
  if (recordingMedia && !recordingMedia.disposed) return recordingMedia;
  if (!recordingStarting) {
    recordingStarting = (async () => {
      const context = audio.ensureContext(); // throws where there is no Web Audio
      const engine = await createRecordingPlayer(context, { volume: audio.volume });
      const media = createRecordingMedia(engine);
      for (const type of ["play", "pause", "timeupdate", "ended", "loopchange", "loop"])
        media.addEventListener(type, onRecordingEvent);
      media.addEventListener("error", (event) => recordingStopped(media, event.detail?.message));
      media.setRate(playedRate(player.rate, "recording"));
      if (audioSource === "recording") media.setKey(transposeSemitones, sourceTone.recording.cents);
      applyAudioTone(media, sourceTone.recording); // the Tone popover's EQ and focus
      return media;
    })().finally(() => {
      recordingStarting = null;
    });
  }
  const media = await recordingStarting;
  if (!media.disposed) recordingMedia = media;
  return media;
}

function onRecordingEvent(event) {
  if (event.currentTarget !== recordingMedia) return;
  const { type, detail } = event;
  if (type === "loop") return onTimeLoopWrap("recording");
  // The speed trainer hands its next speed to the engine just before a wrap (armTrainerStep): never
  // right after a start, a seek or a loop change, and taken back by those and by a pause.
  const moved = type === "loopchange" || (type === "timeupdate" && detail?.seeked);
  if (type === "play" || moved) trainerQuietUntil = performance.now() + 300;
  if (type === "pause" || moved) cancelTrainerStep();
  if (type === "timeupdate" && !detail?.seeked) armTrainerStep();
  if (type === "loopchange") onTimeLoopChange("recording", detail?.loop);
  if (event.type === "loopchange") updateControls();
  updateTransport();
}

// The engine stopped after loading: it goes, and the next file gets a new one.
function recordingStopped(media, reason) {
  if (media !== recordingMedia) return;
  closeRecordingEngine();
  recordingState = {
    phase: "error",
    name: recordingState.name,
    error: reason || "The recording stopped playing. Open it again.",
  };
  if (audioSource === "recording") message(recordingState.error);
  updateControls();
  updateTransport();
}

function closeRecordingEngine() {
  recordingTicket++; // a file still loading is dropped
  recordingMedia?.dispose();
  recordingMedia = null;
  recordingWave = null;
}

// A new score starts without a recording: the engine and its file go, and the dock offers a file.
function detachRecording() {
  closeRecordingEngine();
  recordingState = { phase: "empty" };
  recordingAsked = false;
}

function renderRecordingDock() {
  const media = recordingMedia;
  // Once ready the status line adds the slow-speed hint and why the key cannot change, if it cannot.
  const notes =
    recordingState.phase === "ready"
      ? [speedHint(playedRate(player.rate, "recording"), "recording"), media?.fallbackReason]
      : [];
  if (recordingState.phase === "ready") notes.push(recordingKeepNote()); // when its file is not kept
  recordingDock.render({ ...recordingState, notes });
  recordingDock.element.dataset.kept = recordingKept === null ? "" : String(recordingKept);
  // The engine's own settings, read back from it (for tests and styling).
  const dock = recordingDock.element.dataset;
  dock.engine = media?.engine || "";
  dock.rate = media ? String(media.player.rate) : "";
  dock.semitones = media ? String(media.player.semitones) : "";
  dock.cents = media ? String(media.player.cents) : "";
  // The EQ ("bass,mid,treble" in dB) and focus preset, as the engine has them.
  const eq = media?.player.eq;
  dock.eq = eq ? `${eq.bass},${eq.mid},${eq.treble}` : "";
  dock.focus = media ? String(media.player.focus) : "";
}

function recordingIdleText() {
  if (recordingState.phase === "loading") return "Opening your recording…";
  if (recordingState.phase !== "ready")
    return narrowScreen() ? "Choose an audio file" : "Recording · Choose an audio file to play along";
  return (
    timeLoopStatus(false) ??
    (narrowScreen()
      ? "Tap Loop to repeat a part"
      : "Your recording · Metronome and count-in work with Sounds")
  );
}

// The file's peaks for the timeline, one per bar, the loudest at full height. Flat until a file is
// ready, and for a file too big for the <audio> player to decode. from and to (seconds): the part the
// timeline shows while zoomed, still scaled to the whole file's loudest so the bars keep their size.
function recordingPeaks(count, from = 0, to = recordingReady() ? recordingMedia.duration : 0) {
  const media = recordingReady() ? recordingMedia : null;
  const whole = !media || (from <= 0 && to >= media.duration);
  if (recordingWave?.media === media && recordingWave.count === count && recordingWave.from === from && recordingWave.to === to)
    return recordingWave.values;
  const raw = media ? (whole ? media.peaks(count) : media.peaks(count, from, to)) : new Float32Array(count);
  let loudest = recordingWave?.media === media && media ? recordingWave.loudest : 0;
  if (!(loudest > 0)) for (const value of media && !whole ? media.peaks(count) : raw) loudest = Math.max(loudest, value);
  const values = Float32Array.from(raw, (value) => (loudest > 0 ? Math.min(1, value / loudest) : 0));
  recordingWave = { media, count, from, to, loudest, values };
  return values;
}

// ── Sync score: the score follows YouTube and the Recording ──────────────
// The marks are kept per score and source (sessions.js syncKey) by a SyncSession
// (src/practice/quick-sync.js), which also fills them in from a tempo (quick sync). The controls
// are src/practice/ui/sync-bar.js; renderSync draws them.
const SYNC_FIRST = "Jumping to bars works with Sounds, or after Sync score.";
const syncNoun = () => (audioSource === "youtube" ? "video" : "recording");

// The storage key of the sync for the open score and the time source that plays, or null where
// there is nothing to sync: Sounds, no score, no video loaded yet, no recording ready yet. A
// session without sheet music has no score to sync: hasScore() is false, so it has none (no pill,
// no bar).
function syncStorageKey() {
  const scoreKey = hasScore() ? ytScoreKey() : null;
  if (!scoreKey) return null;
  let sourceKey = null;
  if (audioSource === "youtube") {
    const id = yt.videoId;
    if (id && ytVideo?.videoId === id && yt.isLoaded(id)) sourceKey = youTubeSourceKey(id);
  } else if (audioSource === "recording" && recordingReady()) {
    sourceKey = openRecordingKey();
  }
  return sourceKey ? syncKey(scoreKey, sourceKey) : null;
}

// A sync that counts a score's repeats (v 2) has a key of its own: builds from before repeats read v 1
// only, and would take a v 2 under the same key for no sync and write over it at their first tap.
// They keep the v 1 sync they can read; this build reads its own first, then theirs.
const playOrderSyncKey = (key) => "openstand-sync2:" + key.slice("openstand-sync:".length);

// The printed measure of each entry of a play order, as one string (activeSync's cache key), made once
// per order: playOrderOf gives a score the same order every time, and activeSync runs every frame
// while the score follows a recording.
const orderSignatures = new WeakMap();
function orderSignature(order) {
  let signature = orderSignatures.get(order);
  if (signature === undefined) orderSignatures.set(order, (signature = order.map((entry) => entry.measure).join()));
  return signature;
}

// The open score's sync with the source that plays (a SyncSession), read from storage when the
// score or the source changes; null where there is nothing to sync (syncStorageKey). loadScore names
// the new score (currentKey) before it becomes `score`, and a read in between (the key menu asks
// whether the score is synced) has the previous score's play order, which places the marks by its
// measures (parseSyncSession): loadScore drops that read once the score is `score`, and a play order
// that changes under the same key is read again too, compared by the printed measure of each entry
// (two scores can play as many measures). The same score in another key keeps its order, its
// session and its undo steps. Every change is saved at once (saveSync), so storage has them all.
function activeSync(key = syncStorageKey()) {
  if (!key) return null;
  // Sync score counts measures as the music plays them, through repeats (score.playOrder).
  const order = playOrderOf(score);
  const bars = orderSignature(order);
  if (syncEntry?.key !== key || syncEntry.bars !== bars) {
    let raw = null;
    try {
      raw = localStorage.getItem(playOrderSyncKey(key)) ?? localStorage.getItem(key);
    } catch {}
    syncEntry = { key, bars, session: SyncSession.fromStorage(raw, order) };
  }
  const { session } = syncEntry;
  session.setMeasures(order); // the same score engraved in another key
  session.setDuration(currentMedia()?.duration);
  return session;
}

// The sync the score follows: the active one once synced (two marks, or one and a tempo).
function followingSync() {
  const session = audioSource === "synth" ? null : activeSync();
  return session?.synced ? session : null;
}

// Every change is kept at once, a v 2 under its own key (playOrderSyncKey) and a v 1 under the
// shared one; a sync with nothing left is removed, in both forms.
function saveSync() {
  if (!syncEntry) return;
  const { key, session } = syncEntry;
  try {
    if (session.empty) {
      localStorage.removeItem(playOrderSyncKey(key));
      localStorage.removeItem(key);
      return;
    }
    const value = session.serialize();
    if (JSON.parse(value).v === 2) localStorage.setItem(playOrderSyncKey(key), value);
    else {
      localStorage.setItem(key, value);
      localStorage.removeItem(playOrderSyncKey(key));
    }
  } catch {}
}

// Why Sync score cannot start now.
function syncUnavailableText() {
  if (!score) return "Open a score to sync it.";
  if (audioSource === "synth") return "Sync score works with YouTube and Recording.";
  if (audioSource === "youtube") return "Wait for the video to load, then sync the score.";
  return recordingState.phase === "loading"
    ? "Wait for the recording to open, then sync the score."
    : "Choose an audio file, then sync the score.";
}

// Sync score: sync mode on or off (the docks' Sync score button). Returns whether it is on.
function toggleSyncMode() {
  if (syncing) {
    finishSync();
    return false;
  }
  return startSync();
}

// Sync mode: the sync bar comes up and taps mark downbeats. Marks already there stay; new taps
// refine them (Sync again).
function startSync() {
  const session = activeSync();
  if (!session) {
    message(syncUnavailableText());
    return false;
  }
  if (syncing) return true;
  // Started from the keyboard (focus on the dock's button or in its menu): focus moves to the bar,
  // so that Space plays and T or Enter tap, rather than pressing that button again.
  const focused = document.activeElement;
  const fromKeys = Boolean(focused) && (Object.values(syncUI.pills).includes(focused) || syncUI.menu.contains(focused));
  const again = session.synced;
  syncing = true;
  syncingKey = syncEntry.key;
  session.pickNext(null);
  tempoTapper.reset();
  syncUI.closeMenu();
  updateControls();
  updateTransport();
  syncFocusFromPlayer = false;
  if (fromKeys) syncUI.element.focus({ preventScroll: true });
  else syncKeepsKeys();
  const keys = !window.matchMedia("(pointer: coarse)").matches;
  message(
    again
      ? keys
        ? "Syncing again: press T where the score drifts, Esc when done."
        : "Syncing again: tap where the score drifts, then Done."
      : keys
        ? "Syncing: press T on the first beat of each measure, Esc when done."
        : "Syncing: tap on the first beat of each measure, then Done.",
  );
  return true;
}

// Leaves sync mode without drawing (renderSync does): the score or the source changed.
function endSyncMode() {
  syncing = false;
  syncingKey = null;
  syncEntry?.session.pickNext(null);
  tempoTapper.reset();
}

// Done or Esc: sync mode ends and the docks' button says what is synced ("Synced (49 measures)").
// quiet: no toast. Returns whether sync mode was on.
function finishSync({ quiet = false } = {}) {
  if (!syncing) return false;
  const session = syncEntry?.key === syncingKey ? syncEntry.session : null;
  const focused = document.activeElement;
  const focusInBar = $("sync-bar").contains(focused);
  const fromPlayer = focused === syncUI.element && syncFocusFromPlayer;
  endSyncMode();
  updateControls();
  updateTransport();
  // Focus on Done or in the BPM box would drop to the page with the bar: it goes to the dock's button
  // (so does the bar's own, after a start from the keyboard). Focus the bar took back from the
  // YouTube player goes to the page, where Space plays and pauses as it did before that click.
  if (fromPlayer) focused.blur();
  else if (focusInBar) syncUI.pills[audioSource]?.focus({ preventScroll: true });
  if (quiet || !session) return true;
  if (session.synced) message(`${session.syncLabel()} · The score follows the ${syncNoun()}`);
  else if (session.empty) message("Not synced");
  else
    message(
      session.quick
        ? "Not synced yet: tap the first beat of a measure."
        : "Not synced yet: tap two downbeats, or one and the tempo.",
    );
  return true;
}

// T or Enter while syncing, and the Tap button: a downbeat where the recording is now. The key's or
// the press's own time counts (event.timeStamp): the handler runs a little after it. Returns the
// mark ({ t, bar }), or null.
function syncTap(event) {
  if (!syncing) return null;
  const session = activeSync();
  const media = currentMedia();
  if (!session || !media) return null;
  let t = syncNow(media);
  if (mediaMoving(media) && event?.timeStamp > 0) {
    const late = (performance.now() - event.timeStamp) / 1000;
    if (late > 0 && late < 0.5) t -= late * (media.rate || 1);
  }
  const mark = session.tap(Math.max(0, t));
  if (!mark) return null;
  saveSync();
  syncUI.flash();
  updateTransport();
  syncUI.say(syncStatusText(session)); // "2 marks · ≈ 120 BPM": that the tap counted, from any focus
  return mark;
}

// Backspace while syncing, and Undo: takes back the last tap or tempo. Returns whether it did.
function syncUndo() {
  if (!syncing) return false;
  const session = activeSync();
  if (!session?.undo()) return false;
  tempoTapper.reset();
  saveSync();
  updateTransport();
  message("Undone");
  return true;
}

// A measure tapped on the score while syncing: the next tap marks it (repeats, a wrong measure).
function pickSyncBar(index) {
  const session = syncing ? activeSync() : null;
  if (!session || !Number.isInteger(index)) return false;
  const measure = Math.max(0, Math.min(index, score.measures.length - 1));
  // In the pass the music is in at the play head (pickMeasure).
  session.pickMeasure(measure, currentMedia()?.currentTime ?? 0);
  updateTransport();
  // Nothing is picked when the score's repeats never reach it (an ending for a pass that never comes)
  // nor any measure after it: the next tap marks the measure it would have marked anyway.
  message(
    syncPickText(session.picked, measure, {
      played: (bar) => passName(playOrderOf(score), bar),
      printed: (bar) => barName(score.measures, bar),
    }),
  );
  return true;
}

// Quick sync's tempo, typed: the recording's tempo at 100% speed, in the score's BPM (quarter notes
// a minute, as the Sounds tempo box). Returns whether it was set.
function setSyncTempo(value) {
  const session = syncing ? activeSync() : null;
  if (!session) return false;
  if (String(value ?? "").trim() === "") {
    updateTransport(); // the box shows the tempo again
    return false;
  }
  if (!session.setTempo(value)) {
    message(`Type a tempo from ${TEMPO_LIMITS.min} to ${TEMPO_LIMITS.max} BPM.`);
    updateTransport();
    return false;
  }
  tempoTapper.reset();
  saveSync();
  updateTransport();
  message(session.synced ? `${session.syncLabel()} · Tap again where it drifts` : "Now tap the first beat of a measure");
  return true;
}

// Quick sync's Tap tempo: taps on the meter's beat (eighths in 7/8, dotted quarters in 6/8, as
// the metronome counts), on its felt beats (3+2+2) or once a bar, at the speed the recording plays
// (quick-sync.js TempoTapper.read; the guide line says what to tap while the taps run). From the
// fourth tap or so the tempo follows them; one run of taps is one undo step. Returns the tempo set,
// or null.
function tapSyncTempo(event) {
  const session = syncing ? activeSync() : null;
  if (!session) return null;
  const now = (event?.timeStamp > 0 ? event.timeStamp : performance.now()) / 1000;
  tempoTapper.tap(now);
  const reading = tempoTapper.read(currentMedia()?.rate || 1, session.tapMeter());
  if (reading && session.setTempo(reading.bpm, { merge: syncTempoRun === tempoTapper.run })) {
    syncTempoRun = tempoTapper.run;
    saveSync();
  }
  // The count ("Tap tempo · 2 more") and the reading go once the run is over.
  clearTimeout(syncTempoTimer);
  syncTempoTimer = setTimeout(() => updateTransport(), TEMPO_TAP_RESET_SECONDS * 1000 + 50);
  updateTransport();
  syncUI.say(syncStatusText(session)); // the count ("Tap tempo · 2 more"), then the tempo read
  return reading ? reading.bpm : null;
}

// Sync again (the docks' menu once synced): sync mode with the marks kept; taps refine them.
function syncAgain() {
  return startSync();
}

// Clear sync… (the docks' menu): asks first, as the marks cannot come back.
function confirmClearSync() {
  const session = activeSync();
  if (!session || session.empty) return false;
  const box = document.createElement("div");
  const note = document.createElement("p");
  note.textContent = `The score stops following this ${syncNoun()}, and the marks you tapped are deleted.`;
  const row = document.createElement("div");
  row.className = "dialog-btn-row";
  const clear = document.createElement("button");
  clear.type = "button";
  clear.className = "tool-pill primary-pill";
  clear.textContent = "Clear sync";
  clear.onclick = () => {
    $("dialog").close();
    clearSync();
  };
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "secondary-button";
  cancel.textContent = "Cancel";
  cancel.autofocus = true; // the safe choice has focus
  cancel.onclick = () => $("dialog").close();
  row.append(clear, cancel);
  box.append(note, row);
  dialog("Clear sync?", box);
  return true;
}

// Deletes the sync of the score and the source that plays: the score stops following it.
function clearSync() {
  const session = activeSync();
  if (!session?.clear()) return false;
  tempoTapper.reset();
  if (syncing) endSyncMode();
  saveSync();
  updateControls();
  updateTransport();
  message("Sync cleared");
  return true;
}

// One measure back (d < 0) or on (d > 0) on any source: Previous and Next, and the keys Ctrl+← and
// Ctrl+→. On YouTube and Recording it goes by the recording's own bar lines (both passes of a
// repeat), which needs Sync score: before it, it says so and returns false. Returns whether the
// cursor moved.
function stepMeasure(d) {
  const direction = Math.sign(Number(d) || 0);
  if (!direction || !score) return false;
  if (audioSource === "synth") return stepBar(direction);
  const session = followingSync();
  const media = session && currentMedia();
  if (!media) {
    message(SYNC_FIRST);
    return false;
  }
  const time = session.timeForStep(media.currentTime, direction);
  if (time === null) return false;
  seekSeconds(time);
  revealCursor(hopMotion());
  return true;
}

// For the timeline's loops on YouTube and Recording: the bar line nearest to t (seconds) once the
// score is synced to the source that plays, else t itself.
function syncSnap(t) {
  const session = followingSync();
  return session ? session.snap(t) : t;
}

// The source's bar lines in time order ({ time, bar }; bar null: the end of the score), for the
// timeline's ticks. Empty until synced.
function syncBarLines() {
  const lines = followingSync()?.barLines() ?? [];
  if (!lines.length) return lines;
  // Sync score numbers the measures as they play (through repeats); the timeline and the score's
  // measure loops number them as printed.
  const order = playOrderOf(score);
  return lines.map((line) => (line.bar === null ? line : { ...line, bar: order[line.bar]?.measure ?? line.bar }));
}

// Where a synced recording is in the score now ({ beat, bar, state }), with the hidden Sounds
// position moved there for the cursor, the bar readout and the instrument view; null when the
// score does not follow (Sounds, or not synced). updateTransport calls it.
function followPosition() {
  const session = followingSync();
  const media = session && currentMedia();
  if (!media) return null;
  const where = session.displayPosition(syncNow(media), !media.playing);
  if (where && player.beat !== where.beat) player.beat = where.beat;
  return where;
}

// While a synced recording plays the score follows it every frame (the media report its time
// about 20 times a second on Recording and 8 on YouTube); while syncing, every frame notes the
// media's time for the next tap (syncNow).
function followFrames() {
  if (followFrame) return;
  followFrame = requestAnimationFrame(() => {
    followFrame = 0;
    const media = currentMedia();
    if (document.hidden || !media?.playing || !(syncing || followingSync())) return;
    if (followingSync()) updateTransport(); // which asks for the next frame
    else {
      syncNow(media);
      followFrames();
    }
  });
}

// The media's position now, in its own seconds: its latest time report, plus the time since that
// report came while it plays (a YouTube player reports its time a few times a second; a recording's
// clock moves on its own, so there it is the report itself). Seen every frame while syncing or
// following (followFrames).
function syncNow(media) {
  const time = media.currentTime;
  const at = performance.now();
  const moving = mediaMoving(media);
  if (!syncClock || syncClock.time !== time || !moving) syncClock = { time, at };
  const since = (at - syncClock.at) / 1000;
  return moving && since > 0 && since < 0.5 ? time + since * (media.rate || 1) : time;
}

// Whether the media's clock moves: it plays, and is not YouTube buffering (youtube.js counts that
// as playing, but the video's time stands still then).
const YT_BUFFERING = 3; // the IFrame API's player state while it buffers
function mediaMoving(media) {
  return Boolean(media?.playing) && !(media === ytMedia && yt.liveState() === YT_BUFFERING);
}

// The status line while syncing or synced.
function syncDeckStatus(playing) {
  if (syncing) return narrowScreen() ? "Syncing · Tap a bar to mark it next" : "Syncing · Tap a measure to mark it next";
  if (playing) return narrowScreen() ? "Playing · Tap a bar to jump" : "Playing · The score follows · Tap a measure to jump";
  return narrowScreen() ? "Synced · Tap a bar to jump" : "Synced · Tap a measure to jump there";
}

// The sync bar's second line: Tap tempo's count, the measure picked for the next tap, or progress.
function syncStatusText(session) {
  // While Tap tempo's taps run: the count, then what they were read as ("tapped 3+2+2").
  const tapping = tempoStatus(tempoTapper, performance.now() / 1000, session.tapMeter());
  if (tapping) return tapping;
  if (session.picked !== null) return `Next tap marks bar ${passName(playOrderOf(score), session.picked)}`;
  return session.progressLabel();
}

// Draws Sync score: the docks' button ("Sync score", or "Synced (16 measures)" with its menu), the
// sync bar while syncing, and the body classes sync.css reads ("syncing", and "score-follows" while
// the score follows a recording). Sync mode ends when the score or the recording it was for goes
// (another score, source, video or file).
function renderSync() {
  const key = syncStorageKey();
  if (syncing && key !== syncingKey) endSyncMode();
  const session = activeSync(key);
  const synced = Boolean(session?.synced);
  document.body.classList.toggle("syncing", syncing);
  document.body.classList.toggle("score-follows", synced);
  const label = session ? session.syncLabel() : "Sync score";
  const tempo = session?.quick ? session.bpm : session?.measuredBpm();
  // While Tap tempo's taps run, the guide line says what to tap ("Tap tempo: 7 to a bar, or 3+2+2").
  const meter = syncing && session ? session.tapMeter() : null;
  const tapping = Boolean(meter) && tempoTapper.active(performance.now() / 1000);
  syncUI.render({
    source: audioSource === "synth" ? null : audioSource,
    available: Boolean(session),
    syncing,
    synced,
    label,
    // Phones: "Synced" (its name, its title and its menu's line say "Synced (16 measures)").
    shortLabel: synced ? "Synced" : label,
    note: synced && tempo ? `${label} · ${session.quick ? "" : "≈ "}${Math.round(tempo)} BPM` : label,
    guide: tapping ? tempoGuide(meter) : SYNC_GUIDE,
    status: syncing && session ? syncStatusText(session) : "",
    tapBar: syncing && session ? barName(playOrderOf(score), session.nextBar(currentMedia()?.currentTime ?? 0)) : "",
    bpm: session?.bpm ?? null,
    bpmPlaceholder: score?.tempo || null,
    tempoHint: meter ? tempoHint(meter) : "",
    canUndo: Boolean(session?.canUndo),
  });
}

// ── Key on YouTube and Recording: the shift u, and per source the offset o and cents ──
// transposeSemitones is u. The score is engraved at o + u (clamped to ±12); the source's audio
// moves by u plus its cents. Sounds has no offset or cents.
const sourceOffset = (source = audioSource) => sourceTone[source]?.offset || 0;

// The transposition the score is engraved at for a shift.
function engravedShift(shift = transposeSemitones, source = audioSource) {
  return scoreShift({ shift, offset: sourceOffset(source) });
}

// The playing time source's audio follows the key; the other one is told on the next switch.
function applyAudioKey() {
  currentMedia()?.setKey(transposeSemitones, sourceTone[audioSource]?.cents || 0);
  applyAudioTone(); // and its EQ and focus
  if (audioSource === "recording") renderRecordingDock();
}

// The fine tune of YouTube or Recording, −50 to +50 cents (the Tone popover).
function setKeyCents(cents, source = audioSource) {
  const tone = sourceTone[source];
  if (!tone) return;
  tone.cents = clampCents(cents);
  if (source === audioSource) applyAudioKey();
  saveTone(source);
  updateControls();
}

// How many semitones YouTube's or the Recording's audio sounds above the written score, −12 to +12
// (the Tone popover). The score is engraved again at o + u; what is heard stays. That goes
// through setTranspose, as a key change does: its drawing is the keyChange a print and a TAB redraw
// wait for, and during a print the offset does not change at all (waitForPrint says why).
function setKeyOffset(offset, source = audioSource) {
  const tone = sourceTone[source];
  if (!tone) return;
  const next = clampOffset(offset);
  if (next === tone.offset) return;
  if (source === audioSource && score && waitForPrint()) return void updateControls(); // the popover shows the offset kept
  tone.offset = next;
  saveTone(source);
  if (source === audioSource) void setTranspose(transposeSemitones);
}

// The Key group's tag on YouTube and Recording: what the Key control moves, and the reason when it
// moves the score only. Sounds has none, and Recording none until a file is chosen.
function updateKeyTag() {
  let tag = null;
  if (audioSource === "youtube") tag = keyTag("youtube", youTubeKeyFollows(ytKey.view));
  else if (audioSource === "recording" && recordingMedia && /^(loading|ready)$/.test(recordingState.phase))
    tag = keyTag("recording", {
      audioFollows: recordingMedia.capabilities.key,
      reason: recordingMedia.fallbackReason,
    });
  const element = $("key-tag");
  const select = $("transpose-key");
  element.hidden = !tag;
  if (!tag) {
    delete element.dataset.follows;
    select.removeAttribute("aria-describedby");
    select.removeAttribute("title");
    return;
  }
  const label = element.querySelector(".key-tag-text");
  const why = element.querySelector(".key-tag-why");
  if (label.textContent !== tag.text) label.textContent = tag.text;
  // The menu's description reads "Score only. Key change for YouTube is switched off."
  const reason = tag.reason ? `. ${tag.reason}` : "";
  if (why.textContent !== reason) why.textContent = reason;
  if (tag.scoreOnly) delete element.dataset.follows;
  else element.dataset.follows = audioSource;
  select.setAttribute("aria-describedby", "key-tag");
  select.title =
    tag.reason ||
    (tag.scoreOnly
      ? "Key moves the score only"
      : `Key moves the ${audioSource === "youtube" ? "video" : "recording"} and the score`);
}

// ── Tone: the Tone popover beside Key, saved per score and source ────────
// The EQ and focus go to the source that plays with its key (applyAudioKey). Each YouTube video and
// each recording file keeps its own tone for each score: loaded when it comes (syncTone), saved on
// every change (saveTone). A session without sheet music keeps it per video or file alone
// (toneScoreKey gives NO_SCORE there).

// The EQ and focus preset of the source that plays, or of `tone` on `media`.
function applyAudioTone(media = currentMedia(), tone = sourceTone[audioSource]) {
  if (!media || !tone) return;
  media.setEq?.(tone.eq);
  media.setFocus?.(tone.focus);
}

const toneScoreKey = () => (hasScore() ? currentKey || score?.title || NO_SCORE : NO_SCORE);

// Where a time source's tone is saved now, or null while it has no video or file to keep it for.
function toneStorageKey(source) {
  let sourceKey = null;
  // The dock's video, once it is this score's (a switch back to YouTube may still hold the last score's).
  if (source === "youtube" && ytMatchedKey === ytScoreKey()) sourceKey = youTubeSourceKey(ytVideo?.videoId);
  else if (source === "recording") sourceKey = openRecordingKey();
  return sourceKey ? toneKey(toneScoreKey(), sourceKey) : null;
}

// Loads the tone saved for the video or file a time source has now, once per video or file (the
// defaults when none was saved, or there is none). Returns whether its offset changed.
function syncTone(source = audioSource) {
  const tone = sourceTone[source];
  if (!tone) return false;
  const key = toneStorageKey(source);
  if (key === toneLoaded[source]) return false;
  toneLoaded[source] = key;
  let saved = null;
  try {
    if (key) saved = localStorage.getItem(key);
  } catch {}
  const offset = tone.offset;
  Object.assign(tone, parseTone(saved));
  return tone.offset !== offset;
}

// Keeps a time source's tone for its video or file; the default tone leaves nothing behind. Only under
// the key it was loaded for, and only while the source still has that video or file: nothing is written
// while a file opens, after it failed, or for a video that was replaced.
function saveTone(source = audioSource) {
  const key = toneLoaded[source];
  const tone = sourceTone[source];
  if (!key || !tone || key !== toneStorageKey(source)) return;
  try {
    if (isDefaultTone(tone)) localStorage.removeItem(key);
    else localStorage.setItem(key, serializeTone(tone));
  } catch {}
}

// A new score starts both time sources at the default tone; each video or file then brings its own.
function resetSourceTones() {
  for (const source of Object.keys(sourceTone)) {
    Object.assign(sourceTone[source], toneSettings());
    toneLoaded[source] = null;
  }
}

// The tone of the video or file the source that plays has now: loaded if it changed, heard, shown.
function refreshTone() {
  const offsetChanged = syncTone();
  applyAudioKey();
  if (offsetChanged) engraveForTone();
  updateControls();
}

// The score engraved at o + u again for a loaded offset, once nothing holds it (a score that is still
// opening, or a print).
let toneEngraving = false;
function engraveForTone() {
  if (toneEngraving) return;
  toneEngraving = true;
  const run = () => {
    if (score && (opening || printing)) return void setTimeout(run, 100);
    toneEngraving = false;
    if (score && engravedShift() !== (score.semitones || 0)) void setTranspose(transposeSemitones);
  };
  run();
}

// What the Tone button and popover show now (src/practice/tone.js).
function currentToneView() {
  return toneView({
    source: audioSource,
    caps: currentCapabilities(),
    tone: sourceTone[audioSource],
    ready: audioSource === "youtube" ? Boolean(toneStorageKey("youtube")) : recordingReady(),
    loading: recordingState.phase === "loading",
    youtube: ytKey.view,
    fallbackReason: recordingMedia?.fallbackReason || "",
  });
}

function renderTone() {
  syncKeyMenu();
  return tonePopover.render(currentToneView());
}

// The Key menu names the key heard and shown, o + u (populateTransposeSelect): with "Score vs recording" at
// +2 over a D minor score, the original key reads "E minor (+2)". Where Key moves the audio, the choices past
// the score's +12 name the key they play ("E♭ minor (+13)"), so no two read the same (src/practice/tone.js
// keyMenuShift). Built again when those names change: the offset, or whether the audio follows Key.
let keyMenuNamed = "";
function keyMenuShifts() {
  const offset = sourceOffset();
  const audioFollows = currentCapabilities().keyMovesAudio;
  return Array.from({ length: 25 }, (_, i) => keyMenuShift({ shift: i - 12, offset, audioFollows }));
}
function syncKeyMenu() {
  if (keyMenuShifts().join() !== keyMenuNamed) populateTransposeSelect();
}

// The EQ of the source that plays: any of { bass, mid, treble } in dB, −12 to +12 (the Tone popover).
function setToneEq(eq, source = audioSource) {
  const tone = sourceTone[source];
  if (!tone) return;
  const next = { ...tone.eq };
  for (const band of Object.keys(next)) if (eq?.[band] !== undefined) next[band] = clampEq(eq[band]);
  tone.eq = next;
  if (source === audioSource) applyAudioTone();
  saveTone(source);
  updateControls();
}

// The focus preset: "off", "bouzouki" or "lessbass" (the Tone popover). It applies on top of the EQ.
function setToneFocus(name, source = audioSource) {
  const tone = sourceTone[source];
  if (!tone) return;
  tone.focus = toneSettings({ focus: name }).focus;
  if (source === audioSource) applyAudioTone();
  saveTone(source);
  updateControls();
}

// Reset in the Tone popover: the sound as recorded (fine tune 0, EQ flat, focus Off). "Score vs
// recording" stays: it says how the recording relates to the score, not how it sounds.
function resetTone(source = audioSource) {
  const tone = sourceTone[source];
  if (!tone) return;
  Object.assign(tone, { cents: 0, eq: toneSettings().eq, focus: "off" });
  if (source === audioSource) applyAudioKey();
  saveTone(source);
  updateControls();
}

// The Tone popover's "Change the video’s key" switch (localStorage openstand-yt-key). Off, nothing of
// YouTube's audio is touched: the injected code stays dormant (src/youtube-pitch.js). The toast (the app's
// live region) says what changed, which the popover's note shows too.
function setYouTubeKeyChange(on) {
  ytKey.setEnabled(on);
  updateControls();
  message(switchToastText(Boolean(on)));
}

// Shift+[ and Shift+]: the fine tune 5 cents down or up on the 5-cent grid
// (nudgeCents(-5), nudgeCents(5); −33 goes to −35 or −30); another step moves by that many cents. The
// toast says the new tune, or why it cannot change here.
function nudgeCents(delta) {
  const blocked = centsBlockedText(currentToneView(), ytKey.view);
  if (blocked) {
    message(blocked);
    return;
  }
  const now = sourceTone[audioSource].cents;
  const next = nudgedCents(now, delta);
  if (next !== now) setKeyCents(next);
  message(centsToastText(next));
}

// \: back to the original key with the fine tune at 0. The toast says so
// when anything changed. The fine tune goes to 0 only where it can change now, as with nudgeCents: not
// while a file opens (it is the last file's), with YouTube's key change off or on the <audio> player; what
// was saved for that video or file stays. Nothing changes while a score opens, and a print keeps its key.
// Without sheet music it is the session's audio that goes back: setTranspose(0) moves only it
// (transposeSession), and the fine tune goes to 0 the same way.
function resetKey() {
  if (!deckReady() || opening) return;
  const shifted = transposeSemitones !== 0;
  if (shifted && waitForPrint()) return;
  const cents = centsBlockedText(currentToneView(), ytKey.view) ? 0 : sourceTone[audioSource]?.cents || 0;
  const text = resetKeyText({ shifted, cents });
  if (cents) setKeyCents(0);
  if (shifted) void setTranspose(0);
  if (text) message(text);
}

// Opens the Tone popover with its first control focused, or closes it (no key does this). The
// toast says why where there is no Tone. Returns whether the popover is open.
function toggleTonePopover() {
  const view = renderTone();
  if (!view.visible) {
    message(toneUnavailableText(audioSource, ytKey.view));
    return false;
  }
  if (!tonePopover.canOpen()) {
    message(TONE_TEXT.noPopover);
    return false;
  }
  if (!$("tone-btn").getClientRects().length) {
    if (document.body.classList.contains("focus-mode")) message(TONE_TEXT.focusMode);
    return false;
  }
  return tonePopover.toggle({ focus: true });
}

// A loop in seconds on YouTube or Recording; on false keeps it without looping, and
// setTimeLoop(null) clears it. A play head outside a loop that is on jumps to A. Sounds keeps its
// measure loop (applyLoopRange). Returns whether the source that plays has the loop now.
function setTimeLoop(a, b, on = true) {
  const media = currentMedia();
  if (!media) return false;
  media.setLoop(a, b, on);
  updateControls();
  updateTransport();
  return a == null || b == null ? true : Boolean(media.loop);
}

// Moves YouTube's or the Recording's play head to a time in seconds (the timeline). A time outside
// a loop that is on turns the loop off.
function seekSeconds(seconds) {
  const media = currentMedia();
  if (!media || !Number.isFinite(seconds)) return;
  media.seek(seconds);
  markStartPoint(Math.max(0, seconds));
  updateTransport();
}

// ── Practice a new song (src/practice/ui/new-song.js) ──────────────────────────────────────────
let newSong = null; // the chooser in the dialog, if any

// The chooser: the library, a score file, an audio file, a YouTube search or a link. Its entry
// points: the top bar's New song (Open on phones), the library's first row, and the library's
// no-results state (which goes straight to the YouTube search).
function openNewSong() {
  newSong?.cancel();
  const closeFirst = (act) => (...args) => {
    if ($("dialog").open) $("dialog").close();
    act(...args);
  };
  newSong = createNewSongChooser({
    openLibrary: closeFirst(() => roomTab(true)),
    importScore: closeFirst(openFilePicker),
    openAudioFile: closeFirst(chooseAudioForNewSong),
    searchYouTube: searchYouTubeFromChooser,
    openYouTube: openYouTubeFromChooser,
    openAudioBlob: closeFirst(openRecordingFromChooser),
  });
  dialog("Practice a new song", newSong.element);
}

// The score file picker: the top bar's Open (on phones Open opens the chooser), and Ctrl+O.
function openFilePicker() {
  $("file").click();
}

// The chooser's "Open an audio file": a picker for audio files, whose file goes where a downloaded
// link's does.
function chooseAudioForNewSong() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.oga,.opus,.webm,.mp4";
  input.onchange = () => {
    const file = input.files?.[0];
    if (file) openRecordingFromChooser(file, file.name, "");
  };
  input.click();
}

// An audio file, or a link's download, from the chooser (and the library's Open an audio file): a
// session without sheet music with it (openAudioFile with attach: false). A download becomes a File
// with its name. A score file picked here (Android offers every file) opens as a score. sourceUrl,
// the link a download came from ("" for a local file), is not kept: a download is kept as its file.
function openRecordingFromChooser(blobOrFile, name, sourceUrl = "") {
  if (!blobOrFile) return;
  const label = String(name || blobOrFile.name || "").trim() || "Recording";
  const file = blobOrFile instanceof File ? blobOrFile : new File([blobOrFile], label, { type: blobOrFile.type || "" });
  if (isScoreFile(file)) return void openFile(file);
  void openAudioFile(file, { attach: false, name: label });
}

// The chooser's YouTube search (and the library's no-results offer): a result opens like a link.
function searchYouTubeFromChooser(query) {
  newSong?.cancel();
  const handover = $("dialog").open; // the chooser's field that had focus goes with its content
  showYouTubePicker({
    query,
    title: "Find on YouTube",
    pick: (video) => openYouTubeFromChooser(video.videoId, 0, video),
  });
  if (handover) {
    // Focus stays in the dialog, on its new title: no keyboard pops up on phones.
    $("dialog-title").tabIndex = -1;
    $("dialog-title").focus();
  }
}

// A YouTube link or search result from the chooser (and Find on YouTube): a session without sheet
// music with the video, large on the stage (the YouTube picker of a score's dock still attaches its
// pick to the score). start: seconds into the video.
async function openYouTubeFromChooser(videoId, start = 0, found = null) {
  if (!videoId) return;
  if ($("dialog").open) $("dialog").close();
  roomTab(false);
  // A link to a video seen before keeps its title (YouTube tells it only when a video loads anew).
  const video =
    found?.videoId === videoId
      ? found
      : knownVideo(videoId) || { videoId, title: `YouTube video (${videoId})`, channel: "Direct link", duration: "", direct: true };
  await openYouTubeSession(video, { start });
}

// ── Sessions without sheet music ───────────────────────────────────────────────────
// A YouTube video or an audio file practised on its own: score is null, scoreless is the session's
// entry and audioSource its kind. The stage shows the video large (src/styles/sessions.css) or the
// file's waveform with its A–B loop (#session-wave); what needs a score is hidden (metronome,
// count-in, instrument view, TAB, print, part sounds and the source switch). Speed, key, cents and
// the loop work on the recording. "Add sheet music" finds the song in the library and attaches the
// recording to the score picked. The recent sessions are kept (Library > Recordings), the last one
// opens again on start, and recording files are kept on this device (src/practice/session-store.js).

// Whether the deck has something to play: a score, or a session without sheet music.
function deckReady() {
  return Boolean(score) || Boolean(scoreless);
}

// Whether a session without sheet music may start now: not while a score opens or a print runs
// (it says so).
function canLeaveScore() {
  if (opening) {
    message("Wait for the score to open.");
    return false;
  }
  return !waitForPrint();
}

// Starts a session without sheet music: kind "youtube" or "recording", entry what it plays (a recent
// session's entry, or { kind, name } while a file opens). The score, its key and its loops go; the
// speed is 100% again. A YouTube session lets go of the recording; a recording session keeps the
// engine for the file that opens in it. Returns false, saying why, while a print or a score opens.
// The tools reset as loadScore resets them: the session's own loop and tone (kept under NO_SCORE for
// its video or file) come back when the video or file arrives (selectYouTubeVideo and
// youTubeVideoLoaded; openAudioFile), or at once for a file already open (openWithoutSheetMusic).
function leaveScore(kind, entry) {
  if (!canLeaveScore()) return false;
  sessionTicket++;
  endSheetMusic();
  transposeToken++; // a key change still being drawn is dropped
  pendingResume = false;
  player.pause();
  yt.pause();
  recordingMedia?.pause();
  starting = false;
  if (hasScore()) {
    score = null;
    currentKey = null;
    baseKeyInfo = null;
    demoUnchosen = false;
    scoreRecording = null;
  }
  waveform = Array(300).fill(0); // the deck's timeline is flat until a file's peaks
  lastBeat = undefined;
  lastAttach = null;
  player.change(() => {
    player.rate = 1;
  });
  transposeSemitones = 0;
  // A start waiting for its end, the timeline's zoom and the speed trainer were what was open before,
  // and so were the tones (offset, cents, EQ and focus, and the keys they were loaded from).
  armedLoop = null;
  loopDraft = null;
  timelineZoom = null;
  restoredYouTubeLoop = null;
  if (trainer.on) stopTrainer();
  resetSourceTones();
  populateTransposeSelect(); // "Key: 0", "Key: +1 st": there is no written key
  if (kind === "youtube") detachRecording();
  else {
    // The video belonged to what was open before; the next score looks for its own.
    ytSearchToken++;
    ytMatching = false;
    ytPlayWhenMatched = false;
    ytMatchedKey = null;
  }
  ytMedia.setLoop(null);
  audioSource = kind;
  lastPlaying = undefined;
  scoreless = entry;
  applySourceRate();
  applyAudioKey();
  applySessionLayout();
  updateTabAvailability();
  updateControls();
  updateTransport();
  roomTab(false);
  return true;
}

// A score opens (loadScore, once it is drawn): a session without sheet music that was open ends.
// adding: that session's entry when the score was picked with "Add sheet music": its recording
// becomes the score's Recording, or its video the score's YouTube pick, where it was, with its loop
// and tone (carried: sessionTools, read before loadScore's resets; adoptSessionTools). Otherwise the
// score's own Recording, kept with it, comes back once Recording plays (restoreScoreRecording).
function enterScore(key, adding, carried = null) {
  const fromSession = Boolean(scoreless);
  scoreless = null;
  endSheetMusic();
  showLibraryAttach();
  demoUnchosen = key === "demo" && !appStarted;
  if (appStarted) sessionStore.setLast(null); // the next start opens the demo, as it always did
  lastAttach = null;
  const scoreKey = ytScoreKey();
  if (adding?.kind === "recording") {
    scoreRecording = recordingMeta(adding);
    sessionStore.attach(scoreKey, scoreRecording);
  } else {
    scoreRecording = sessionStore.attached(scoreKey);
    recordingKept = null;
    // From a recording's session, a score with no recording of its own plays with Sounds.
    if (fromSession && audioSource === "recording" && !scoreRecording) audioSource = "synth";
  }
  if (adding?.kind === "youtube" && ytVideo?.videoId === adding.videoId) {
    if (scoreKey) savePref(`openstand-yt:${scoreKey}`, serializeYouTubePick(ytVideo));
    yt.videos = [ytVideo, ...(yt.videos || []).filter((v) => v.videoId !== ytVideo.videoId)];
    ytMatchedKey = scoreKey;
    ytCurrent = yt.currentTime();
    ytDuration = yt.duration() || 0;
    showYouTubeChoices();
  }
  applySessionLayout();
  // The video or file plays on as the score's: it does not arrive again, so its loop and tone are
  // set here.
  if (adding) adoptSessionTools(adding, carried);
}

// "Add sheet music" (loadScore): the loop and the tone of the session's video or file, read before
// the new score's resets, to go with it to the score (adoptSessionTools).
function sessionTools(kind) {
  const loop = (kind === "youtube" ? ytMedia : recordingMedia)?.loop;
  const tone = sourceTone[kind];
  return {
    loop: loop && Number.isFinite(loop.a) && Number.isFinite(loop.b) ? { a: loop.a, b: loop.b, on: Boolean(loop.on) } : null,
    // A session has no offset (the score is the one it would be against).
    tone: tone ? toneSettings({ ...tone, offset: 0 }) : null,
  };
}

// "Add sheet music": the session's video or file is now the score's. Loops and tones are kept per
// score and source: the score's own for this video or file win (restoreTimeLoop,
// refreshTone); without them the session's loop and tone stay on and are kept for the score too.
function adoptSessionTools(adding, carried) {
  const kind = adding.kind;
  const videoId = kind === "youtube" ? adding.videoId : undefined;
  const media =
    kind === "youtube"
      ? ytVideo?.videoId === videoId && yt.videoId === videoId && yt.isLoaded(videoId)
        ? ytMedia
        : null
      : recordingReady()
        ? recordingMedia
        : null;
  restoredYouTubeLoop = null;
  // A video still being cued gets the score's loop once it is (youTubeVideoLoaded).
  if (media) {
    if (savedLoop(kind, { duration: media.duration }, videoId)?.unit === "seconds") restoreTimeLoop(kind, media, videoId);
    else if (carried?.loop) {
      media.setLoop(carried.loop.a, carried.loop.b, carried.loop.on);
      saveLoop(kind, carried.loop); // the same loop sets nothing new on the media, so it is saved here
    }
    // youTubeVideoLoaded must not give this score's loop on this video back again.
    if (kind === "youtube") restoredYouTubeLoop = `${loopScoreKey()}\n${videoId}`;
  } else if (kind === "youtube") ytMedia.setLoop(null); // what loadScore would have cleared
  const key = toneStorageKey(kind);
  let ownTone = null;
  try {
    ownTone = key ? localStorage.getItem(key) : null;
  } catch {}
  if (key && ownTone === null && carried?.tone && !isDefaultTone(carried.tone)) {
    Object.assign(sourceTone[kind], carried.tone);
    toneLoaded[kind] = key;
    saveTone(kind);
  }
  if (audioSource === kind) refreshTone();
  else syncTone(kind);
}

// The page for the kind of session: body.scoreless and data-session "score", "youtube" or
// "recording" (sessions.css gives the stage to the video or the waveform and hides what needs a
// score), the large waveform, "Add sheet music" and the title area.
function applySessionLayout() {
  const kind = hasScore() || !scoreless ? "score" : scoreless.kind;
  document.body.classList.toggle("scoreless", kind !== "score");
  document.body.dataset.session = kind;
  $("session-wave").hidden = kind !== "recording";
  $("add-score").hidden = kind === "score";
  $("score-panel").setAttribute("aria-label", kind === "score" ? "Sheet music" : "No sheet music");
  // The Key group moves the score, or without one the video's or the recording's audio.
  document
    .querySelector(".key-group")
    .setAttribute("aria-label", kind === "score" ? "Transpose score" : `Key of the ${kind === "youtube" ? "video" : "recording"}`);
  text(
    "library-close",
    kind === "score" ? "Back to score" : kind === "youtube" ? "Back to the video" : "Back to the recording",
  );
  // The phone's More menu has no print or part sounds without sheet music (sessions.css).
  $("more-btn").title = kind === "score" ? "More: tuner, print, part sounds, settings, guide" : "More: tuner, settings, guide";
  showSessionTitle();
}

// The title area of a session without sheet music: the recording's title, and what it is.
function showSessionTitle() {
  if (hasScore() || !scoreless) return;
  const title = sessionTitle(scoreless);
  text("song", title);
  document.title = `${title} · OpenStand`;
  $("demo-tag").hidden = true;
  text("ensemble", sessionDetail(scoreless));
}

// The score bar's status line without sheet music.
function sessionStatusText(isPlaying) {
  if (opening) return "Opening score…";
  const narrow = narrowScreen();
  if (audioSource === "youtube") {
    if (isPlaying) return "Playing the video";
    if (!ytVideo) return narrow ? "Search for a video" : "Choose a video with Search";
    return narrow ? "YouTube · No sheet music" : "YouTube video · Add sheet music to read along";
  }
  const phase = recordingState.phase;
  if (phase === "loading") return "Opening the recording…";
  // Without the file's name, which the title and the dock give: a long one would pass the line's two rows,
  // and the tops of a third would show in the room deck.css leaves for the tails of the second.
  if (phase === "relink") return relinkLabel(null);
  if (phase !== "ready") return narrow ? "Choose an audio file" : "Choose an audio file to play";
  if (isPlaying) return "Playing your recording";
  // What a click and a drag on the waveform do is said under it (sessionWaveNote).
  return narrow ? "Recording · No sheet music" : "Recording · Add sheet music to read along";
}

// The session's hints say Tap on touch screens and Click with a mouse.
const touchScreen = window.matchMedia("(pointer: coarse)");
const tapWord = () => (touchScreen.matches ? "Tap" : "Click");

// What changes on the deck without sheet music (updateControls runs this each time, last): Previous
// and Next move 5 seconds, Key moves only the audio (and is off where the audio cannot change key; its
// tag says what it moves), and "Add sheet music" waits for the session's file.
function updateSessionControls() {
  const free = !hasScore();
  for (const [id, words] of [
    ["previous", free ? `Back ${SESSION_STEP_SECONDS} seconds` : "Previous measure"],
    ["next", free ? `Forward ${SESSION_STEP_SECONDS} seconds` : "Next measure"],
  ]) {
    if ($(id).getAttribute("aria-label") === words) continue;
    $(id).setAttribute("aria-label", words);
    $(id).title = words;
  }
  const keyOff = free && !currentCapabilities().key;
  $("transpose-key").disabled = keyOff;
  $("transpose-reset").disabled = keyOff;
  if (!free) return;
  if (keyOff) $("transpose-down").disabled = $("transpose-up").disabled = true;
  // The Key group's tag: what Key moves, the video or the recording (there is no score).
  const tag = $("key-tag");
  if (!tag.hidden) {
    const label = tag.querySelector(".key-tag-text");
    const words = keyOff ? "Off" : audioSource === "youtube" ? "Video" : "Recording";
    if (label.textContent !== words) label.textContent = words;
    if (!keyOff) $("transpose-key").title = `Key moves the ${audioSource === "youtube" ? "video" : "recording"}`;
  }
  $("add-score").disabled = !scoreless?.key;
  // Loop, Clear, the timeline's zoom and the speed trainer are the timeline's, as on YouTube and
  // Recording with a score (updateControls: loopToggleState, renderLoopExtras).
}

// Previous and Next (← and →) without sheet music, and later keys on any time source: the play head
// moves seconds back or on (sourceLength: the video's or the file's length). False on Sounds or while
// the length is unknown.
function seekBy(seconds) {
  const length = sourceLength();
  if (!currentMedia() || !(length > 0)) return false;
  seekSeconds(Math.min(length, Math.max(0, sourceTime() + seconds)));
  return true;
}

// Key without sheet music: the shift moves the recording's audio only (applyAudioKey); there is no
// score to engrave again.
function transposeSession(nextSemitones) {
  transposeSemitones = Math.max(-12, Math.min(12, Math.trunc(Number(nextSemitones) || 0)));
  applyAudioKey();
  updateControls();
}

// The large waveform of a Recording session without sheet music: the file's peaks, its loop and
// the play head, and under it what to do.
function drawSessionWave() {
  if (hasScore() || audioSource !== "recording") return;
  const media = recordingReady() ? recordingMedia : null;
  sessionWave.draw({
    peaks: media ? sessionPeaks : null,
    duration: media ? media.duration : 0,
    current: media ? media.currentTime : 0,
    loop: media ? currentLoop() : null, // the timeline's loop, as its grips drag it too
    note: sessionWaveNote(),
    colors: WAVE_COLORS[look.shown],
  });
}

// The stylesheets change with the look (Settings, or the system's own setting); the waveforms are drawn.
look.onChange(() => {
  drawWave();
  drawSessionWave();
});

// The file's peaks for the large waveform, the loudest at full height (one load each: the ticket).
function sessionPeaks(count) {
  if (sessionWavePeaks?.ticket === recordingTicket && sessionWavePeaks.count === count) return sessionWavePeaks.values;
  const raw = recordingMedia.peaks(count);
  let loudest = 0;
  for (const value of raw) loudest = Math.max(loudest, value);
  const values = Float32Array.from(raw, (value) => (loudest > 0 ? value / loudest : 0));
  sessionWavePeaks = { ticket: recordingTicket, count, values };
  return values;
}

function sessionWaveNote() {
  const phase = recordingState.phase;
  if (phase === "loading") return `Opening ${recordingState.name || "the recording"}…`;
  if (phase === "relink") return `${relinkLabel(recordingState)}: it isn’t kept on this device.`;
  if (phase === "error") return recordingState.error || "This file could not be played.";
  if (phase !== "ready") return "Choose an audio file to play.";
  return narrowScreen()
    ? `${tapWord()} to move the play head · Drag across to loop`
    : `${tapWord()} to move the play head · Drag across the waveform to loop a part`;
}

// A session without sheet music with a YouTube video: from the chooser's link or search, Find on
// YouTube, Library > Recordings and the last session on start. It starts at 100% speed, in its own
// key and without a loop, like a score just opened, and from its start even when it is the video
// in the player already. autoPlay: it plays at once (from a click), else it is cued; start: seconds
// into it.
async function openYouTubeSession(video, { autoPlay = true, start = 0 } = {}) {
  const entry = recentEntry({ ...video, kind: "youtube" });
  if (!entry) return;
  if ($("dialog").open) $("dialog").close();
  if (!leaveScore("youtube", entry)) return;
  yt.videos = [video];
  if (yt.videoId === video.videoId) yt.seekTo(start); // loaded already: YouTube keeps its place
  await selectYouTubeVideo(video, autoPlay, { start });
}

// The video a recent YouTube session plays.
const sessionVideo = (entry) => ({
  videoId: entry.videoId,
  title: entry.title,
  channel: entry.channel,
  duration: entry.duration,
});

// What is known of a video already (the one in the player, the dock's candidates, a recent
// session), so that its link pasted again keeps its title: YouTube tells it only when a video loads
// anew. null when nothing but its link is known.
function knownVideo(videoId) {
  const named = (video) => video?.videoId === videoId && !isPlaceholderVideoTitle(video.title);
  const found =
    [ytVideo, ...(yt.videos || [])].find(named) ||
    sessionStore.recents().find((entry) => entry.kind === "youtube" && named(entry));
  return found ? sessionVideo(found) : null;
}

// The YouTube dock shows a video in a YouTube session (selectYouTubeVideo): it is the session now.
// It is kept (first among the recent ones, and opened again on the next start) once YouTube cues or
// plays it (sessionVideoLoaded), so a video YouTube refuses is never kept; at once when it is the
// video YouTube has loaded already, which it does not announce again.
function sessionVideoChosen(video) {
  if (hasScore() || scoreless?.kind !== "youtube") return;
  const entry = recentEntry({ ...sessionVideo(video), kind: "youtube" });
  if (!entry) return;
  if (yt.isLoaded(video.videoId)) return void keepSessionVideo(video);
  scoreless = entry;
  showSessionTitle();
  markCurrentLibraryRow();
  $("add-score").disabled = false;
}

// YouTube cued or played the session's video, and may have told its own title (youTubeVideoLoaded).
function sessionVideoLoaded(video) {
  if (hasScore() || scoreless?.kind !== "youtube" || scoreless.videoId !== video.videoId) return;
  keepSessionVideo(video);
}

// The session's video is kept, with what is known of it: first among the recent sessions, and
// opened again on the next start.
function keepSessionVideo(video) {
  const session = { ...sessionVideo(video), kind: "youtube" };
  const entry = sessionStore.remember(session) || recentEntry(session);
  if (!entry) return;
  scoreless = entry;
  sessionStore.setLast(entry);
  showSessionTitle();
  markCurrentLibraryRow();
  $("add-score").disabled = false;
}

// A session's video YouTube refuses for good (removed, private, or not to be embedded): it is no
// longer kept among the recent sessions, nor opened again on start.
function forgetSessionVideo(videoId) {
  if (hasScore()) return;
  const key = recentEntry({ kind: "youtube", videoId })?.key;
  if (key) sessionStore.forget(key);
}

// A Recording session's file opened (openAudioFile): the session gets its entry, first among the
// recent ones and opened again on the next start.
function startRecordingSession(meta) {
  if (hasScore() || !meta) return;
  const entry =
    sessionStore.remember({ ...meta, kind: "recording" }) || recentEntry({ ...meta, kind: "recording" });
  if (!entry) return;
  scoreless = entry;
  sessionStore.setLast(entry);
  showSessionTitle();
  markCurrentLibraryRow();
}

// An audio file attached to the open score (openAudioFile): kept with the score (sessions.js
// recordingKey); what it replaced is remembered for "Open without sheet music instead".
function attachRecording(meta, ticket) {
  const scoreKey = ytScoreKey();
  if (!meta || !scoreKey) return;
  lastAttach = { ticket, scoreKey, previous: sessionStore.attachedRaw(scoreKey), meta };
  sessionStore.attach(scoreKey, meta);
  scoreRecording = meta;
}

// The toast's "Open without sheet music instead": the file just attached plays in a session of its
// own, where it is, and the score keeps the recording it had before (or none).
function openWithoutSheetMusic() {
  const attached = lastAttach;
  if (!attached || attached.ticket !== recordingTicket || !hasScore()) return;
  // Refused while a score opens or prints (leaveScore says why): the score keeps the file then.
  if (!leaveScore("recording", { kind: "recording", name: attached.meta.name })) return;
  sessionStore.restoreAttachment(attached.scoreKey, attached.previous);
  startRecordingSession(attached.meta);
  // As if the file had opened without sheet music (openAudioFile): the session's own loop and tone for
  // it (kept under NO_SCORE) come back, or none. The score's loop for the file goes from the player;
  // what the score keeps for the file stays kept with it.
  if (recordingReady()) {
    recordingMedia.setLoop(null);
    restoreTimeLoop("recording", recordingMedia);
  }
  refreshTone(); // loaded for the session, so its changes are kept under the session's key
  updateTransport();
  message(`“${sessionTitle(scoreless)}” without sheet music`);
}

// Keeps the open recording's file on this device (at most 60 MB a file and 200 MB in all, the least
// recently used dropped first), so it comes back next time; the dock says when it could not.
async function keepRecordingFile(meta, file, ticket) {
  const result = await sessionStore.keep(meta, file);
  const key = recentEntry({ ...meta, kind: "recording" })?.key;
  for (const dropped of result.evicted || []) keptRecordings.delete(dropped);
  if (result.stored && key) keptRecordings.add(key);
  if (ticket !== recordingTicket) return;
  recordingKept = result.stored ? true : result.reason;
  renderRecordingDock();
}

// The Recording dock's note when the file was not kept: it is asked for again next time.
function recordingKeepNote() {
  if (recordingKept === "too-large") return `Too large to keep (over ${Math.round(RECORDING_FILE_LIMIT / 1048576)} MB)`;
  return recordingKept && recordingKept !== true ? "Not kept on this device" : "";
}

// The open score's Recording comes back (loadScore, or the switch to Recording): its file from this
// device, or the dock asks for it again ("Choose <name> again").
async function restoreScoreRecording() {
  const ref = scoreRecording;
  if (!ref || !hasScore()) return null;
  const ticket = ++recordingTicket; // a file chosen meanwhile wins
  recordingAsked = true;
  recordingState = { phase: "loading", name: ref.name, stage: "reading" };
  updateControls();
  updateTransport();
  const file = await sessionStore.file(ref);
  if (ticket !== recordingTicket || scoreRecording !== ref) return null;
  if (file) return openAudioFile(file, { attach: true, name: ref.name, kept: true, quiet: true, fp: ref.fp });
  recordingState = { phase: "relink", name: ref.name, duration: ref.duration };
  recordingKept = null;
  updateControls();
  updateTransport();
  return null;
}

// A recent session from Library > Recordings: a video is cued; a recording opens with its file from
// this device, or asks for it again.
function openRecentSession(entry) {
  if (entry.kind === "youtube") return void openYouTubeSession(sessionVideo(entry), { autoPlay: false });
  void openRecentRecording(entry);
}

// A recent recording session: its file from this device; when it is not kept the session opens all
// the same and asks for it ("Choose <name> again"). quiet: no toast (on start).
async function openRecentRecording(entry, { quiet = false } = {}) {
  const ticket = ++sessionTicket;
  const file = await sessionStore.file(entry);
  if (ticket !== sessionTicket) return null; // something else was opened meanwhile
  if (file) return openAudioFile(file, { attach: false, name: entry.name, kept: true, quiet, fp: entry.fp });
  if (!leaveScore("recording", entry)) return null;
  closeRecordingEngine(); // the file of what was open before must not play here
  recordingState = { phase: "relink", name: entry.name, duration: entry.duration };
  recordingAsked = true;
  recordingKept = null;
  // Opened now: first among the recent sessions, and opened again on the next start.
  scoreless = sessionStore.remember(entry) || entry;
  sessionStore.setLast(scoreless);
  updateControls();
  updateTransport();
  if (!quiet) message(`${relinkLabel(entry)}: it isn’t kept on this device.`);
  return null;
}

// On start, once the demo is drawn: the session without sheet music that was open last comes back
// (a video cued, a recording from this device), unless a file was opened meanwhile ("Open with").
// Opening a score forgets it, so a score session starts on the demo as before.
function restoreOnStart(startTicket) {
  appStarted = true;
  const last = sessionStore.last();
  if (!last || sessionTicket !== startTicket + 1) return;
  if (last.kind === "youtube") void openYouTubeSession(sessionVideo(last), { autoPlay: false });
  else void openRecentRecording(last, { quiet: true });
}

// "Add sheet music": the library opens with its search filled in from the recording's title (the
// search that finds the fewest scores but some, scoreless.js); a score picked there, or opened from
// a file meanwhile, gets the recording (enterScore). Leaving the library without one cancels it.
// The button goes with the room, so the focus moves to the library: to its search when the button
// was pressed from the keyboard (keyboard), else to the note saying what to do (no phone keyboard
// pops up), from which Tab carries on through the library.
async function addSheetMusic({ keyboard = false } = {}) {
  if (hasScore() || !scoreless?.key) return;
  const session = scoreless;
  sheetMusicFor = { key: session.key };
  libraryCategory = "all";
  $("library-category").value = "all";
  showLibraryAttach();
  roomTab(true);
  $(keyboard ? "library-search" : "library-attach").focus({ preventScroll: true });
  await refreshLibrary();
  if (sheetMusicFor?.key !== session.key) return; // cancelled, or another session meanwhile
  sheetMusicSearch = pickSheetMusicQuery(sheetMusicQueries(sessionTitle(session)), countLibraryMatches);
  $("library-search").value = sheetMusicSearch;
  renderLibrary(true);
  $("library").scrollTop = 0;
}

// How many scores a library search finds (the demo, saved on this device and built in), as
// renderLibrary lists them, for addSheetMusic.
function countLibraryMatches(query) {
  const tokens = normalizeSearchText(query).split(" ").filter(Boolean);
  if (!tokens.length) return 0;
  let count = matchesSearch(normalizeSearchText(demoScore.title + " Demo song Bouzouki duet D minor"), tokens) ? 1 : 0;
  for (const row of library) if (matchesSearch(normalizeSearchText(row.title + " " + row.filename), tokens)) count++;
  for (const item of bundledCatalog.items) if (matchesSearch(item.search, tokens)) count++;
  return count;
}

// The library's note while "Add sheet music" picks a score, with Cancel.
function showLibraryAttach() {
  const note = $("library-attach");
  const session = sheetMusicFor && !hasScore() ? scoreless : null;
  note.hidden = !session;
  // The search field, which then picks the score, tells what it is for.
  if (session) $("library-search").setAttribute("aria-describedby", "library-attach");
  else $("library-search").removeAttribute("aria-describedby");
  if (!session) return void note.replaceChildren();
  const words = document.createElement("span");
  words.textContent = `Choose the sheet music for “${sessionTitle(session)}”: the ${
    session.kind === "youtube" ? "video" : "recording"
  } plays along with it.`;
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "text-button";
  cancel.textContent = "Cancel";
  cancel.setAttribute("aria-label", "Cancel adding sheet music"); // its own name among the library's buttons
  cancel.addEventListener("click", () => {
    cancelSheetMusic();
    roomTab(false);
  });
  note.replaceChildren(words, " ", cancel);
}

function cancelSheetMusic() {
  if (!sheetMusicFor) return;
  endSheetMusic();
  showLibraryAttach();
}

// "Add sheet music" ends (a score picked, Cancel, the library left, another session): the words it
// put in the library's search go with it, so the next visit lists everything again (Recordings too).
// Words the user typed there instead stay.
function endSheetMusic() {
  sheetMusicFor = null;
  if (sheetMusicSearch && $("library-search").value === sheetMusicSearch) {
    $("library-search").value = "";
    if (!$("library").hidden) renderLibrary(true);
  }
  sheetMusicSearch = "";
}

// Find on YouTube (the library): a free-text search whose result starts a session with the video.
function findOnYouTube(words = "") {
  searchYouTubeFromChooser(String(words).replace(/\s+/g, " ").trim().slice(0, 120));
}

// Library > Recordings: the recent sessions without sheet music that match the search, newest first.
function renderRecordings(tokens) {
  const matches = sessionStore
    .recents()
    .filter((entry) => matchesSearch(normalizeSearchText(sessionSearchText(entry)), tokens));
  filteredLibrary = []; // no pages of scores to add
  const list = $("library-list");
  list.replaceChildren(
    ...matches.map((entry) =>
      buildSessionRow(entry, {
        icon,
        kept: entry.kind !== "recording" || keptRecordings.has(entry.key),
        current: !hasScore() && scoreless?.key === entry.key,
        onOpen: openRecentSession,
      }),
    ),
  );
  $("library-more-wrap").hidden = true;
  $("library-meta").hidden = !matches.length;
  text("library-meta", `${matches.length} recording${matches.length === 1 ? "" : "s"}`);
  if (!matches.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = tokens.length
      ? "No recordings match your search."
      : "Videos and audio files you practice without sheet music appear here.";
    list.append(empty);
  }
}

// ── The A–B loop on every source ──────────────────────
// Sounds loops whole measures (player.first to player.last, applyLoopRange); YouTube and Recording
// loop seconds on their media (setTimeLoop), with A and B grips on the timeline. The actions below
// have these keys: A setLoopStartHere, B setLoopEndHere, R toggleLoop (also the Loop
// button), Shift+R clearLoop, Z toggleTimelineZoom, S toggleSpeedTrainer.

// syncSnap(t) and syncBarLines() are Sync score's (above): until a score is synced to the time source,
// a time snaps to itself and there are no bar lines. Once synced, loops snap to measures (A, B, Loop,
// a grip's drag), the grips' arrows move a bar, a loop drawn on the score loops those measures' times
// (applyLoopRange), and the words say "measures 5–8".

// Once synced, the measure ticks over YouTube's ruler and the Recording's peaks, with the measures'
// numbers where there is room, for the seconds the timeline shows (the zoom window too;
// timeline-canvas.js drawBarTicks). ctx: the timeline's canvas; view: its seconds; w, h: its size in
// px. The timeline says what it drew, for tests: data-bar-ticks (how many) and data-bar-numbers.
function drawSyncTicks(ctx, view, w, h) {
  const ticks = drawBarTicks(ctx, { lines: syncBarLines(), view, width: w, height: h, label: measureLabel, colors: WAVE_COLORS[look.shown] });
  const wave = $("waveform").parentElement;
  const count = String(ticks.length);
  const numbers = ticks.filter((tick) => tick.labelled).map((tick) => measureLabel(tick.bar)).join(" ");
  if (wave.dataset.barTicks !== count) wave.dataset.barTicks = count;
  if (wave.dataset.barNumbers !== numbers) wave.dataset.barNumbers = numbers;
}

// The length of the time source that plays, in seconds: 0 while unknown, and on Sounds.
function sourceLength() {
  if (audioSource === "youtube") return ytDuration || yt.duration() || 0;
  if (audioSource === "recording") return recordingReady() ? recordingMedia.duration : 0;
  return 0;
}

// The media a time loop can be set on now: YouTube with a video of known length, the Recording once
// its file is ready; else null (noLoopMediaText says why).
function loopMedia() {
  if (audioSource === "youtube") return yt.videoId && sourceLength() > 0 ? ytMedia : null;
  if (audioSource === "recording") return recordingReady() ? recordingMedia : null;
  return null;
}

function noLoopMediaText() {
  if (audioSource === "recording")
    return recordingState.phase === "loading" ? "The recording is still opening." : "Choose an audio file to loop a part of it.";
  return ytVideo || ytMatching ? "The video is still loading." : "Choose a YouTube recording first.";
}

// The loop of the source that plays, as the deck shows it: { a, b, on }, an armed { a, b: null, on:
// false } waiting for B, or null. Sounds: measure indices, and none while its loop is off. YouTube and
// Recording: seconds, a grip's draft while one is dragged.
function currentLoop() {
  if (audioSource !== "synth" && loopDraft) return loopDraft;
  if (armedLoop?.source === audioSource) return { a: armedLoop.a, b: null, on: false };
  if (audioSource === "synth") return player.loop ? { a: player.first, b: player.last, on: true } : null;
  return currentMedia()?.loop ?? null;
}

// The Sounds loop that is off but kept for R and Loop (soundsLoopMade), as { a, b, on: false }, else null.
const offSoundsLoop = () =>
  audioSource === "synth" && score && soundsLoopMade && !player.loop ? { a: player.first, b: player.last, on: false } : null;

// A measure's own number (its label in the score).
const measureLabel = (index) => String(score?.measures[index]?.label ?? index + 1);

// The measures a time loop spans once synced, else null.
const timeLoopMeasures = (loop) => (loop && loop.b !== null ? loopMeasures(loop, syncBarLines()) : null);

// The measures the loop that is on plays, as the score numbers them: Sounds' (bounds), or a synced
// time loop's bar lines. A loop over a 1st and a 2nd ending plays the repeat between them too.
function loopPlayedMeasures() {
  if (audioSource === "synth") return player.loop ? player.loopBars() : null;
  const loop = currentLoop();
  return loop?.on ? loopBars(loop, syncBarLines()) : null;
}

// "0:12.4–0:19.8", or "measures 5–8" once synced.
const timeLoopWords = (loop) => timeLoopSpan(loop, timeLoopMeasures(loop), measureLabel);

// Once synced, the measure the recording plays at t seconds (the bar line at or before it), or null:
// before the first line, after the end of the score, or until synced.
function syncedBarAt(t) {
  let bar = null;
  for (const line of syncBarLines()) {
    if (line.time > t + 0.001) break;
    bar = Number.isInteger(line.bar) ? line.bar : null;
  }
  return bar;
}

// A time on YouTube or Recording in words: "0:12.4", or "measure 5" once synced (A snaps to its line).
function timeWords(t) {
  const bar = syncedBarAt(t);
  return bar === null ? clockTime(t) : `measure ${measureLabel(bar)}`;
}

// The Loop button on the source that plays: pressed while a loop is on; "Set B" (amber) while a start
// waits for its end; Sounds names its measures ("Loop 5–8"), YouTube and Recording the loop's length
// ("A–B 11.5s", or "Loop 5–8" once synced).
function loopToggleState() {
  const loop = currentLoop();
  const armed = isArmed(loop);
  if (audioSource === "synth") {
    const on = Boolean(player.loop) && !armed;
    return {
      pressed: on,
      armed,
      label: armed ? "Set B" : on ? `Loop ${loopName()}` : "Loop",
      title: armed ? "Loop to this measure (R)" : "Loop measures (R) — drag handles on score to resize",
    };
  }
  return {
    pressed: Boolean(loop?.on) && !armed,
    armed,
    label: timeLoopButtonLabel(loop, timeLoopMeasures(loop), measureLabel),
    title: armed ? "Set the loop’s end here (R)" : "Loop a part (R) — drag A and B on the timeline to adjust",
  };
}

// What goes with the loop on the deck: Clear and the zoom button on YouTube and Recording, the speed
// trainer's button and panel, and the Sounds loop kept for this score.
function renderLoopExtras() {
  const time = audioSource !== "synth";
  const loop = currentLoop();
  const clear = $("loop-clear");
  const clearShown = time && Boolean(loop);
  if (clear.hidden === clearShown) {
    // Clear going away with focus on it hands focus to Loop.
    const focused = document.activeElement === clear;
    clear.hidden = !clearShown;
    if (focused && !clearShown) $("loop-toggle").focus({ preventScroll: true });
  }
  const zoom = $("wave-zoom");
  const zoomed = Boolean(timelineZoom);
  zoom.hidden = !(time && (zoomed || (Boolean(loop) && loop.b !== null)));
  if (zoom.getAttribute("aria-pressed") !== String(zoomed)) {
    zoom.setAttribute("aria-pressed", String(zoomed));
    zoom.innerHTML = icon(zoomed ? "ZoomOut" : "ZoomIn", 16);
    zoom.title = zoomed ? "Show the whole timeline" : "Zoom the timeline to the loop";
  }
  renderTrainer();
  keepSoundsLoop();
}

// The bar readout's invisible sizer (timeline.css): "" removes it.
function setBarSizer(sizer) {
  const label = $("bar-label");
  if ((label.dataset.sizer || "") === sizer) return;
  if (sizer) label.dataset.sizer = sizer;
  else delete label.dataset.sizer;
}

// The timeline's seek strip on YouTube and Recording, in seconds: the whole media, or the zoom window.
function setTimeSeek(length, now) {
  const view = timelineView(length, timelineZoom);
  const seek = $("seek");
  seek.min = length > 0 ? view.start : 0;
  seek.max = length > 0 ? view.end : 1;
  seek.value = length > 0 ? now : 0;
  seek.disabled = !(length > 0);
}

// The status line's words for a time loop, or null to say what plays (or what to do) instead
// (src/practice/timeline.js timeLoopStatus).
function timeLoopStatus(playing) {
  const loop = currentLoop();
  const phone = narrowScreen();
  // An armed start once synced: "measure 5", on phones "bar 5".
  const start = loop && loop.b === null ? timeWords(loop.a) : "";
  return timeLoopStatusText(loop, {
    playing,
    phone,
    span: loop && loop.b !== null ? timeLoopWords(loop) : "",
    start: phone ? start.replace(/^measure /, "bar ") : start,
    trainer: trainerStatusWords(),
  });
}

// The trainer's words for the status line. Phones (where the line has about 135px) get the short
// form, "Trainer 70% · loop 1/2"; the trainer's panel keeps the long one (trainer.status()).
function trainerStatusWords() {
  if (!trainer.on || !narrowScreen()) return trainer.status();
  if (trainer.done) return `Trainer done · ${trainer.percent}%`;
  return `Trainer ${trainer.percent}% · loop ${trainer.wraps + 1}/${trainer.settings.every}`;
}

// The same on Sounds, while its loop plays or a start waits for its end.
function soundsLoopStatus() {
  if (armedLoop?.source === "synth")
    return armedStatus(`${narrowScreen() ? "bar" : "measure"} ${measureLabel(armedLoop.a)}`, narrowScreen());
  if (trainer.on) return trainerStatusWords();
  return `Looping ${player.first === player.last ? "measure" : "measures"} ${loopName()}${narrowScreen() ? "" : " (drag handles to adjust)"}`;
}

// A: the loop starts here. Sounds: at the start of the current measure; YouTube and Recording: at the
// time now (a bar line once synced). With no loop yet, A waits for B and the Loop button reads "Set B".
// An A after B moves B along, keeping the loop's length (src/practice/loop.js setLoopStart).
function setLoopStartHere() {
  if (audioSource === "synth") {
    if (!score) return;
    const at = player.measureIndex();
    if (!player.loop) return armLoop(at, `measure ${measureLabel(at)}`, LOOP_END_KEY);
    const next = setLoopStart({ a: player.first, b: player.last, on: true }, at, {
      max: score.measures.length - 1,
      minLength: 0,
    });
    if (next) applyLoopRange(next.a, next.b, true);
    return;
  }
  const media = loopMedia();
  if (!media) return message(noLoopMediaText());
  const at = syncSnap(sourceTime());
  const loop = media.loop;
  if (!loop || armedLoop?.source === audioSource) return armLoop(at, timeWords(at), LOOP_END_KEY);
  const next = setLoopStart(loop, at, { duration: sourceLength() });
  if (next) commitTimeLoop(next);
}

// A with no loop: the start waits for B (Sounds keeps a measure index, YouTube and Recording seconds).
// then: how to set the end, in the words of what set the start (Loop again after Loop, B after A).
const LOOP_END_KEY = "Press B to set its end";
function armLoop(at, where, then = "Press Loop again to set its end") {
  armedLoop = { source: audioSource, a: at };
  updateControls();
  updateTransport();
  message(`Loop starts at ${where} · ${then}`);
}

// B: the loop ends here and plays. Sounds: at the end of the current measure; YouTube and Recording:
// at the time now. Without a start it runs from the beginning; an end before the start is refused.
function setLoopEndHere() {
  if (audioSource === "synth") {
    if (!score) return;
    const at = player.measureIndex();
    const armed = armedLoop?.source === "synth" ? { a: armedLoop.a, b: null, on: false } : null;
    const base = armed || (player.loop ? { a: player.first, b: player.last, on: true } : null);
    const next = setLoopEnd(base, at, { max: score.measures.length - 1, minLength: 0 });
    if (!next) return message(`The loop’s end can’t come before its start (measure ${measureLabel(base.a)}).`);
    armedLoop = null;
    applyLoopRange(next.a, next.b, true);
    message(`Looping ${player.first === player.last ? "measure" : "measures"} ${loopName()}`);
    return;
  }
  const media = loopMedia();
  if (!media) return message(noLoopMediaText());
  const at = syncSnap(sourceTime());
  const base = armedLoop?.source === audioSource ? { a: armedLoop.a, b: null, on: false } : media.loop;
  const next = setLoopEnd(base, at, { duration: sourceLength() });
  if (!next) return message(`The loop’s end can’t come before its start (${timeWords(base.a)}).`);
  commitTimeLoop(next);
  message(`Looping ${timeLoopWords(next)}`);
}

// Loop (R, and the Loop button), on every source. A start waiting for B gets its end here. A loop that
// is there turns off and on again: on Sounds the measures it had (soundsLoopMade); with none, Sounds
// loops the current measure and the next. YouTube and Recording with none: playing sets A (the next
// press sets B; the nearest bar line once synced) and paused loops the next 5 s from the play head
// (once synced, the bar under the play head, as the bar readout shows it, and the next;
// src/practice/loop.js newLoop, timeline.js pausedLoopTime).
function toggleLoop() {
  if (armedLoop?.source === audioSource) return setLoopEndHere();
  if (audioSource === "synth") {
    if (!score) return;
    if (!player.loop) {
      if (soundsLoopMade) return applyLoopRange(player.first, player.last, true);
      // A new loop right at the current measure (with draggable handles ready to expand)
      const cur = player.measureIndex();
      applyLoopRange(cur, Math.min(score.measures.length - 1, cur + 1), true);
    } else {
      applyLoopRange(player.first, player.last, false);
    }
    return;
  }
  const media = loopMedia();
  if (!media) return message(noLoopMediaText());
  const loop = media.loop;
  if (loop) return commitTimeLoop({ ...loop, on: !loop.on });
  const t = sourceTime();
  const bars = syncBarLines().map((line) => line.time);
  const next = newLoop(media.playing ? syncSnap(t) : pausedLoopTime(t, bars), {
    playing: media.playing,
    duration: sourceLength(),
    bars,
  });
  if (!next) return;
  if (next.b === null) return armLoop(next.a, timeWords(next.a));
  commitTimeLoop(next);
}

// A whole time loop on the source that plays (setTimeLoop). A loop that leaves the zoom window moves
// the window to it.
function commitTimeLoop(loop) {
  armedLoop = null;
  if (timelineZoom && (loop.a < timelineZoom.start || loop.b > timelineZoom.end))
    timelineZoom = zoomWindow(loop, sourceLength());
  setTimeLoop(loop.a, loop.b, loop.on);
}

// Clear (Shift+R, and the ✕ beside Loop on YouTube and Recording): the loop goes, with its saved copy,
// the timeline's zoom and the speed trainer.
function clearLoop() {
  const had = Boolean(currentLoop() || offSoundsLoop());
  armedLoop = null;
  loopDraft = null;
  timelineZoom = null;
  if (trainer.on) stopTrainer();
  if (audioSource === "synth") {
    if (score && player.loop) applyLoopRange(player.first, player.last, false);
    soundsLoopMade = false;
  } else if (currentMedia()) setTimeLoop(null);
  forgetLoop();
  updateControls();
  updateTransport();
  if (had) message("Loop cleared");
}

// A YouTube or Recording loop changed (set, moved, turned off or on, cleared). It is saved for this
// score and source; when it goes (Clear, another file or video), the zoom and the trainer go with it.
function onTimeLoopChange(source, loop) {
  if (source !== audioSource) return;
  if (loop) {
    if (armedLoop?.source === source) armedLoop = null;
    saveLoop(source, loop);
    return;
  }
  timelineZoom = null;
  if (trainer.on) stopTrainer("Speed trainer off");
}

// Another file or video on a time source: a start waiting for its end belonged to the one before,
// and so did a grip's draft and the timeline's zoom (the loop itself goes with the media).
function forgetTimeLoopState(source) {
  if (armedLoop?.source === source) armedLoop = null;
  if (audioSource !== source) return;
  loopDraft = null;
  timelineZoom = null;
}

// ── The grips (src/practice/ui/loop-grips.js) ──
// A drag moves a draft of the loop, drawn as it goes and kept inside the zoom window; let go, it is the
// loop. A key on a focused grip moves it at once: 0.1 s, Shift 1 s, Page Up/Down 5 s, Home/End to its
// limits (a bar, or four, once synced; src/practice/timeline.js). Once synced a grip stays on the bar
// lines, a bar from its partner at least (snapGrip).
function onGripGrab() {
  loopDraft = currentLoop();
}

function onGripDrag(which, t) {
  if (!loopDraft) return;
  const length = sourceLength();
  const at = snapGrip(syncBarLines(), loopDraft, which, t, length, timelineZoom) ?? syncSnap(t);
  loopDraft = moveGrip(loopDraft, which, at, length, timelineZoom);
  text("loop-btn-label", loopToggleState().label); // "A–B 7.4s" as it goes
  updateTransport();
}

function onGripDrop() {
  const draft = loopDraft;
  loopDraft = null;
  if (!draft) return;
  const loop = currentMedia()?.loop;
  // A flag pressed and let go where it was leaves the loop as it is (the engine plays on).
  const moved = !loop || draft.a !== loop.a || draft.b !== loop.b || draft.on !== loop.on;
  if (draft.b !== null && moved) return commitTimeLoop(draft);
  if (draft.b === null) armedLoop = { source: audioSource, a: draft.a };
  updateControls();
  updateTransport();
}

function onGripKey(which, move) {
  const loop = currentLoop();
  if (!loop || audioSource === "synth") return;
  const length = sourceLength();
  const lines = syncBarLines();
  const from = loop[which];
  let t = move.to
    ? gripRange(loop, which, length)[move.to]
    : lines.length
      ? (barLineFrom(lines, from, move.bars) ?? from)
      : from + move.by;
  if (lines.length) {
    // Synced: the line nearest that the grip may take, if it is that way; else the grip stays (a step
    // onto its partner stops a bar before it).
    const line = snapGrip(lines, loop, which, t, length);
    const way = move.to ? (move.to === "min" ? -1 : 1) : Math.sign(move.bars);
    if (line !== null) t = (line - from) * way > 0.0005 ? line : from;
  }
  const next = moveGrip(loop, which, t, length);
  if (next.b !== null) {
    if (next.a === loop.a && next.b === loop.b) return; // nothing moved: the loop plays on as it was
    return commitTimeLoop(next);
  }
  armedLoop = { source: audioSource, a: next.a };
  updateControls();
  updateTransport();
}

// A tap in a grip's box beside its flag is the timeline's (loop-grips.js): a seek there, in the strip's
// 0.01 s steps. Outside a loop that is on it turns the loop off, as a tap on the strip does.
function onGripTap(t) {
  if (audioSource !== "synth") seekSeconds(Math.round(t * 100) / 100);
}

// What a screen reader hears for a grip: "0:41.20", and ", bar 5" once synced.
function gripValueText(t) {
  const bar = syncedBarAt(t);
  return bar === null ? clockTime(t, 2) : `${clockTime(t, 2)}, bar ${measureLabel(bar)}`;
}

// The grips over the timeline (none on Sounds, whose loop has its handles on the score), and the
// timeline's state for styling and tests: data-mode, data-zoom, data-aligned (data-loop: loop-grips.js).
function renderGrips(view, width) {
  const wave = $("waveform").parentElement;
  const mode = audioSource === "synth" ? "measures" : audioSource === "youtube" ? "ruler" : "time";
  const aligned = String(audioSource !== "synth" && syncBarLines().length > 0);
  if (wave.dataset.mode !== mode) wave.dataset.mode = mode;
  if (wave.dataset.zoom !== (timelineZoom ? "loop" : "song")) wave.dataset.zoom = timelineZoom ? "loop" : "song";
  if (wave.dataset.aligned !== aligned) wave.dataset.aligned = aligned;
  const length = sourceLength();
  loopGrips.render({
    loop: audioSource !== "synth" && length > 0 ? currentLoop() : null,
    view,
    width,
    range: (which) => gripRange(currentLoop(), which, length),
    valueText: gripValueText,
  });
}

// Z (the zoom button beside the timeline): the timeline shows the loop with 15% to spare on each side
// (at least 4 s), or the whole media again (src/practice/loop.js zoomWindow). YouTube and Recording.
function toggleTimelineZoom() {
  if (timelineZoom) {
    timelineZoom = null;
    message("Whole timeline");
  } else {
    if (audioSource === "synth") return message("Zoom to the loop works on the YouTube and Recording timelines.");
    const loop = currentLoop();
    const span = loop && loop.b !== null ? zoomWindow(loop, sourceLength()) : null;
    if (!span || !(sourceLength() > 0)) return message("Make a loop first: press Loop.");
    timelineZoom = span;
    message("Timeline zoomed to the loop");
  }
  updateControls();
  updateTransport();
}

// ── Loops kept per score and source (sessions.js loopKey) ──
// Sounds keeps measures, YouTube and Recording seconds. A session without a score keeps its loops
// under NO_SCORE (hasScore() false): openstand-loop::yt:<id> or openstand-loop::rec:<bytes>:<ms>:<fp>.
function loopScoreKey() {
  return hasScore() ? ytScoreKey() : NO_SCORE;
}

function loopSourceKey(source = audioSource, videoId = yt.videoId) {
  if (source === "synth") return "synth";
  if (source === "youtube") return youTubeSourceKey(videoId);
  return openRecordingKey();
}

function loopStoreKey(source = audioSource, videoId) {
  const scoreKey = loopScoreKey();
  const sourceKey = loopSourceKey(source, videoId);
  return scoreKey == null || !sourceKey ? null : loopKey(scoreKey, sourceKey);
}

function saveLoop(source, loop) {
  const key = loopStoreKey(source);
  if (!key || !loop) return;
  savePref(key, serializeLoop({ unit: source === "synth" ? "measures" : "seconds", ...loop }));
  if (source === "youtube") keepYouTubePick();
}

// A loop kept on the recording the search found keeps that recording for the score, as a choice
// would: another search may rank a different one first, and the loop is this video's.
function keepYouTubePick() {
  const key = ytScoreKey();
  if (!hasScore() || !key || ytMatchedKey !== key || !ytVideo || ytVideo.videoId !== yt.videoId) return;
  if (savedYouTubePick(key)?.videoId !== ytVideo.videoId) savePref(`openstand-yt:${key}`, serializeYouTubePick(ytVideo));
}

function forgetLoop(source = audioSource) {
  const key = loopStoreKey(source);
  if (source === "synth") savedSoundsLoop = null;
  if (!key) return;
  try {
    localStorage.removeItem(key);
  } catch {}
}

function savedLoop(source, limits, videoId) {
  const key = loopStoreKey(source, videoId);
  if (!key) return null;
  try {
    return parseLoop(localStorage.getItem(key), limits);
  } catch {
    return null;
  }
}

// Sounds: the measure loop is kept while it is on, and forgotten when it is turned off (updateControls).
function keepSoundsLoop() {
  const key = loopStoreKey("synth");
  if (!key || !score) return;
  const value = player.loop ? serializeLoop({ unit: "measures", a: player.first, b: player.last, on: true }) : null;
  if (value === savedSoundsLoop) return;
  savedSoundsLoop = value;
  if (value) savePref(key, value);
  else
    try {
      localStorage.removeItem(key);
    } catch {}
}

// A new score gets its saved Sounds loop back (loadScore), with the cursor at its start.
function restoreSoundsLoop() {
  const loop = savedLoop("synth", { barCount: score.measures.length });
  savedSoundsLoop = loop?.unit === "measures" && loop.on ? serializeLoop(loop) : null;
  if (!savedSoundsLoop) return;
  player.first = loop.a;
  player.last = loop.b;
  player.loop = true;
  soundsLoopMade = true;
  player.seek(player.bounds()[0]);
}

// YouTube's or the Recording's saved loop for this score, when its video or file is ready.
function restoreTimeLoop(source, media, videoId) {
  const loop = savedLoop(source, { duration: media.duration }, videoId);
  if (loop?.unit === "seconds") media.setLoop(loop.a, loop.b, loop.on);
}

// YouTube: once per score and video, when the video is cued (youTubeVideoLoaded), or when YouTube is
// chosen again after the score was opened anew on Sounds (setAudioSource), the video staying cued.
function restoreYouTubeLoop(videoId) {
  const restoring = `${loopScoreKey()}\n${videoId}`;
  if (!videoId || restoredYouTubeLoop === restoring) return;
  restoredYouTubeLoop = restoring;
  restoreTimeLoop("youtube", ytMedia, videoId);
}

// ── The speed trainer (src/practice/speed.js SpeedTrainer) ──
// S, and the switch in its panel. It needs a loop (one that is off is turned on), starts at its start
// speed and changes speed only where the loop wraps, until it reaches its target. A speed set by hand,
// another source and Clear turn it off; a pause and a loop turned off keep it, waiting. Percent is of
// the original speed on every source.
function toggleSpeedTrainer() {
  if (trainer.on) return stopTrainer("Speed trainer off");
  const loop = currentLoop() || offSoundsLoop();
  if (!loop || loop.b === null) {
    message("The speed trainer needs a loop: press Loop first.");
    renderTrainer();
    return;
  }
  if (!loop.on) {
    if (audioSource === "synth") applyLoopRange(loop.a, loop.b, true);
    else commitTimeLoop({ ...loop, on: true });
  }
  trainer.configure(trainerSettingsFor());
  setTrainerSpeed(trainer.start(true));
  updateTransport();
  message(`Speed trainer on · ${trainerPlan(trainer.settings)}`);
}

function stopTrainer(note = "") {
  if (!trainer.on) return;
  trainer.stop();
  cancelTrainerStep();
  updateControls();
  updateTransport();
  if (note) message(note);
}

// The trainer's own speed changes: setSpeed without turning the trainer off.
function setTrainerSpeed(ratio) {
  if (typeof ratio !== "number") return;
  trainerSetting = true;
  try {
    setSpeed(ratio);
  } finally {
    trainerSetting = false;
  }
}

// Settings from the panel (whole numbers, kept in range: speed.js trainerSettings), saved for every
// score. A trainer that is on uses them from the next wrap. Returns them as kept.
function setTrainerSettings(values) {
  trainerChoice = trainerSettings(values);
  trainer.configure(trainerSettingsFor());
  savePref(TRAINER_KEY, serializeTrainer(trainerChoice));
  renderTrainer();
  updateTransport();
  return trainerChoice;
}

// The settings the trainer runs on this source: on YouTube, which plays 5% steps, the nearest on that
// grid, so the speed it names is the speed that plays (src/practice/timeline.js trainerOnGrid).
function trainerSettingsFor(source = audioSource) {
  return trainerOnGrid(trainerChoice, source === "youtube" ? YOUTUBE_SPEED_GRID : 1);
}

function readTrainerSettings() {
  try {
    return parseTrainer(localStorage.getItem(TRAINER_KEY));
  } catch {
    return parseTrainer(null);
  }
}

// The trainer's button (a dot while it is on, also on the gauge that opens the presets) and panel.
function renderTrainer() {
  const on = trainer.on;
  $("trainer-btn").classList.toggle("trainer-on", on);
  $("speed-presets-btn").classList.toggle("trainer-on", on);
  const name = on ? "Speed trainer, on" : "Speed trainer";
  if ($("trainer-btn").getAttribute("aria-label") !== name) $("trainer-btn").setAttribute("aria-label", name);
  const gauge = on ? "Speed presets and trainer, trainer on" : "Speed presets";
  if ($("speed-presets-btn").getAttribute("aria-label") !== gauge) $("speed-presets-btn").setAttribute("aria-label", gauge);
  // A Sounds loop turned off counts, as for toggleSpeedTrainer: the switch and S turn it on again.
  const loop = currentLoop() || offSoundsLoop();
  // On YouTube a plan off its 5% grid says what runs there instead.
  const plan = trainerPlan(trainerSettingsFor());
  const grid = plan === trainerPlan(trainerChoice) ? "" : ` YouTube plays 5% steps: here ${plan}.`;
  const note = on
    ? trainer.status()
    : `${trainerPlan(trainerChoice)}.${grid}${loop && loop.b !== null ? "" : " It needs a loop: press Loop first."}`;
  trainerPanel.render({ on, settings: trainerChoice, note });
}

// Sounds: the transport schedules the loop's next pass, up to 140 ms ahead (Transport.onLoopWrap). The
// speed the trainer will set at that wrap plays from the new pass on, but the trainer counts the wrap
// only once it is heard (onSoundsLoopPass): a pause or a change before then drops it with its speed.
function onSoundsLoopWrap() {
  if (!trainer.on || audioSource !== "synth" || !score) return undefined;
  const ratio = trainerRatioAtNextWrap(trainer);
  return ratio === null ? undefined : (clampSpeed(ratio, { source: "synth", tempo: score.tempo }) ?? undefined);
}

// Sounds: the wrap is heard (Transport.onLoopPass). The trainer counts it, and the deck shows the speed
// the new pass plays at, after the transport's own work.
function onSoundsLoopPass() {
  if (!trainer.on || audioSource !== "synth" || !score) return;
  const ratio = trainer.wrap();
  const next = ratio === null ? null : clampSpeed(ratio, { source: "synth", tempo: score.tempo });
  setTimeout(() => {
    if (next !== null && trainer.on && audioSource === "synth") {
      // The pass plays it already, unless the settings changed while the wrap was ahead.
      if (Math.abs(player.rate - next) > 1e-9) setTrainerSpeed(next);
      else applySourceRate();
    }
    updateControls();
    updateTransport();
  }, 0);
}

// YouTube and Recording: their loop wrapped (the media's loop event).
function onTimeLoopWrap(source) {
  if (!trainer.on || audioSource !== source) return;
  const due = trainerDue;
  trainerDue = null;
  const ratio = trainer.wrap();
  if (ratio !== null) {
    if (source === "recording" && due?.ratio === ratio) {
      // The engine started this speed right at the wrap (armTrainerStep): the deck and YouTube follow.
      player.change(() => {
        player.rate = ratio;
      });
      ytMedia.setRate(ratio);
    } else setTrainerSpeed(ratio);
  }
  updateControls();
  updateTransport();
}

// Recording: the trainer's next speed goes to the engine shortly before the wrap that brings it, so it
// starts exactly there (setRate atWrap). Not right after a start, a seek or a loop change (the engine
// would apply it at once then), and it is taken back when one comes before the wrap.
function armTrainerStep() {
  const media = recordingMedia;
  if (!trainer.on || trainerDue || audioSource !== "recording" || !media?.playing) return;
  const ratio = trainerRatioAtNextWrap(trainer);
  if (ratio === null || performance.now() < trainerQuietUntil) return;
  if (!trainerLeadDue(media.loop, media.currentTime, media.rate)) return;
  trainerDue = { ratio };
  media.setRate(playedRate(ratio, "recording"), { atWrap: true });
}

function cancelTrainerStep() {
  if (!trainerDue) return;
  trainerDue = null;
  recordingMedia?.setRate(playedRate(player.rate, "recording"));
}

// The trainer's panel: a popover above the Trainer button (or above the gauge when the button was in
// the presets' popover, which closes), or the app's dialog where there is no Popover API. Focus goes
// into it, and back to its opener when it is closed with Esc or its close button. In the Tab order it
// comes right after that button, or the gauge (showPopover's source: a source inside the presets'
// popover would close the panel with it).
let trainerOpener = null,
  trainerFocusBack = false;
function openTrainerPanel(opener = $("trainer-btn")) {
  renderTrainer();
  if (typeof trainerPop.showPopover !== "function") {
    dialog("Speed trainer", trainerPanel.element);
    trainerPanel.focusFirst();
    return;
  }
  trainerOpener = opener;
  if (popoverIsOpen(trainerPop)) return;
  const presets = $("speed-presets");
  const source = presets.contains(opener) && popoverIsOpen(presets) ? $("speed-presets-btn") : opener;
  trainerPop.showPopover(source?.isConnected && source.getClientRects().length ? { source } : undefined);
}

function closeTrainerPanel() {
  if (typeof trainerPop.showPopover !== "function") {
    if ($("dialog").open) $("dialog").close();
    return;
  }
  trainerFocusBack = true;
  if (popoverIsOpen(trainerPop)) trainerPop.hidePopover();
}

function placeTrainerPanel() {
  const shown = (element) => Boolean(element) && element.getClientRects().length > 0;
  const anchor = [$("trainer-btn"), $("speed-presets-btn"), $("tempo-input")].find(shown);
  if (!anchor) return;
  const spot = placePopover(
    anchor.getBoundingClientRect(),
    trainerPop.getBoundingClientRect(),
    { width: innerWidth, height: innerHeight },
    { side: "above" },
  );
  trainerPop.style.left = `${spot.left}px`;
  trainerPop.style.top = `${spot.top}px`;
}

async function loadScore(next, key, sourceXml = next.xml, filename = next.title) {
  // "Add sheet music": the session without sheet music this score was picked for (enterScore).
  const adding = !hasScore() && sheetMusicFor && sheetMusicFor.key === scoreless?.key ? scoreless : null;
  const ticket = ++sessionTicket;
  transposeToken++;
  pendingResume = false;
  player.pause();
  yt.pause();
  recordingMedia?.pause();
  starting = false;
  ytCurrent = 0;
  ytDuration = 0;
  updateTransport();
  // Engrave first: when OSMD cannot draw the score, setScore throws and the score on screen keeps its
  // own source, key menu and transposition.
  await view.setScore(next);
  // A score change that started while this one was drawn replaced it: that change sets the state.
  if (view.score !== next) return;
  // So does a session without sheet music (an audio file opened with the app while the demo it
  // starts with was drawn): it stays, and the score drawn under it waits for the next one.
  if (ticket !== sessionTicket && scoreless && scoreless !== adding) return;
  baseXml = sourceXml;
  baseFilename = filename;
  baseComposer = next.composer || "";
  baseKeyInfo = scoreBaseKey(sourceXml);
  currentKey = key;
  transposeSemitones = 0;
  // "Add sheet music": the session's loop and tone, before the resets below, to go with its video or
  // file to the score (enterScore).
  const carried = adding ? sessionTools(adding.kind) : null;
  // The recording, and the tone set for it and for YouTube's, belonged to the previous score (a
  // recording the score is added to stays: enterScore).
  if (adding?.kind !== "recording") detachRecording();
  // So did the loops: a start waiting for its end, the timeline's zoom and the speed trainer. The new
  // score's own saved loops come back (Sounds below, YouTube and Recording when they are ready).
  armedLoop = null;
  loopDraft = null;
  timelineZoom = null;
  restoredYouTubeLoop = null;
  if (trainer.on) stopTrainer();
  videoHidden = false; // V hid the previous score's video: this score's shows (updateControls)
  resetSourceTones();
  populateTransposeSelect();
  score = next;
  syncEntry = null; // read against the previous score's play order while this one was named (activeSync)
  setZoom(1);
  const keepCountIn = player.countIn;
  const keepMetro = player.metro;
  player.setScore(score);
  player.countIn = keepCountIn;
  player.metro = keepMetro;
  soundsLoopMade = false; // the last score's loop (its saved one comes back next)
  restoreSoundsLoop();
  applyVoicePreferences();
  lastBeat = undefined;
  lastPlaying = undefined;
  text("song", score.title);
  document.title = score.title + " · OpenStand";
  $("demo-tag").hidden = !isDemoKey(key);
  $("paper-scroll").scrollTop = 0;
  text(
    "ensemble",
    score.composer || [...new Set(score.parts.map((p) => p.name))].join(" & "),
  );
  updateKeyHeader();
  text("meter", score.timeSignature);
  text("measure-count", score.measures.length + " bars");
  makeWave();
  lightNotes(0);
  enterScore(key, adding, carried); // a session without sheet music ends; its recording may attach
  // A time loop on the video belonged to the previous score too, even when this score plays the
  // same video (loops are kept per score and source). Not a session's video the score is
  // added to: enterScore gave it its loop for this score.
  if (adding?.kind !== "youtube") ytMedia.setLoop(null);
  // A new score plays at its own tempo and key on every source.
  applySourceRate();
  applyAudioKey();
  updateControls();
  updateTransport();
  updateTabAvailability();
  roomTab(false);
  if (audioSource === "youtube" && adding?.kind !== "youtube") {
    void autoMatchYouTubeForScore(false);
  }
  // The score's own recording comes back (from this device, or "Choose <name> again").
  if (audioSource === "recording" && scoreRecording && !adding) void restoreScoreRecording();
  if (adding) message(`Playing along with ${score.title}`);
}

async function openFile(file) {
  if (!file || opening) return;
  // An audio file plays along with the open score as its Recording, or on its own when no score is
  // open or the score is the demo the app started with (openAudioFile); a score file opens as before.
  if (!isScoreFile(file) && isAudioFile(file)) {
    $("file").value = ""; // the same file can be chosen again
    void openAudioFile(file, { attach: "auto" });
    return;
  }
  if (waitForPrint()) {
    $("file").value = ""; // the same file can be chosen again once the print is done
    return;
  }
  opening = true;
  player.pause();
  yt.pause();
  recordingMedia?.pause();
  updateTransport();
  try {
    if (file.size > 32 * 1024 * 1024)
      throw new Error("Choose a score smaller than 32 MB.");
    const signature = new Uint8Array(await file.slice(0, 10).arrayBuffer());
    const sibelius = new TextDecoder().decode(signature.slice(1, 9)) === "SIBELIUS";
    let next;
    if (sibelius) {
      const { readSib } = await import("../native-import/index.mjs");
      next = parseMusicXML(
        await readSib(new Uint8Array(await file.arrayBuffer()), file.name),
        file.name,
      );
    } else next = await importScore(file);
    // The key the score gets in the library (saveScore below): reopened from Library > Saved on
    // device, it finds the YouTube recording chosen for it now, and its row shows as current. A
    // Sibelius file keeps the key it had before its repeats were read (openedScoreKey), so what was
    // kept for it stays with it and its row is replaced.
    const key = await openedScoreKey(next.xml, { sibelius }).catch(() => null);
    $("dialog").close();
    roomTab(false);
    await loadScore(next, key, next.xml, file.name);
    saving = saveScore(file, next, key).catch(() =>
      message(
        "Score opened. Device storage is unavailable for saving a library copy.",
      ),
    );
    if (next.importNotice) message(next.importNotice);
  } catch (error) {
    // Open takes scores and audio files: a file that is neither (by its name or type) is told so,
    // rather than read as a broken score.
    const neither = !isScoreFile(file) && !isAudioFile(file);
    dialog(
      neither ? "Couldn’t open this file" : "Couldn’t open this score",
      neither
        ? `“${file.name}” isn’t a score or an audio file. Open a Sibelius (.sib), MusicXML or MXL score, or an MP3, M4A, WAV, FLAC or OGG recording.`
        : error.message || "This file could not be read.",
    );
  } finally {
    opening = false;
    $("file").value = "";
    updateTransport();
  }
}

async function openBundledItem(item) {
  if (opening || waitForPrint()) return;
  opening = true;
  player.pause();
  yt.pause();
  recordingMedia?.pause();
  roomTab(false);
  updateTransport();
  try {
    const xml = await loadBundledScoreXml(item);
    const next = parseMusicXML(xml, item.filename);
    if (!next.composer) next.composer = item.composer;
    await loadScore(next, item.key, xml, item.filename);
  } catch (error) {
    dialog(
      "Couldn’t open this score",
      error.message || "This demo song could not be loaded.",
    );
  } finally {
    opening = false;
    updateTransport();
  }
}

async function togglePlay() {
  if (opening || !deckReady()) return;
  if (audioSource === "recording") {
    if (recordingMedia?.playing) {
      recordingMedia.pause();
      updateTransport();
      return;
    }
    if (!recordingReady()) {
      message(
        recordingState.phase === "loading"
          ? "The recording is still opening."
          : recordingState.phase === "relink"
            ? `${relinkLabel(recordingState)} to play it.`
            : hasScore()
              ? "Choose an audio file to play along with."
              : "Choose an audio file to play.", // nothing to play along with without sheet music
      );
      return;
    }
    // Straight from the click or key: the engine resumes the audio inside the gesture.
    recordingMedia.play().catch((error) => dialog("Playback unavailable", error?.message || "The recording didn’t play."));
    updateTransport();
    return;
  }
  if (audioSource === "youtube") {
    if (yt.playing) {
      yt.pause();
      updateTransport();
      return;
    }
    if (videoHidden) showVideo(); // a video plays where it is seen (V hid it)
    if (ytMatching && !ytVideo) {
      // This score's recording is still being found (the previous score's is gone): it plays
      // once found. Pressing Play again cancels that.
      ytPlayWhenMatched = !ytPlayWhenMatched;
      updateTransport();
      return;
    }
    try {
      if (!ytVideo) await autoMatchYouTubeForScore(true); // none found yet: search again
      else if (ytVideo.videoId !== yt.videoId) await selectYouTubeVideo(ytVideo, true);
      else if (ytError?.videoId === ytVideo.videoId && !ytError.retry) message(ytError.message); // refused embed
      else if (ytError?.videoId === ytVideo.videoId) {
        // Another try after a player error: the recording loads again, from the beginning unless
        // the timeline was moved since.
        ytError = null;
        yt.restart();
        showYouTubeSpeed();
        message("Starting the recording again.");
      } else await yt.play();
    } catch (err) {
      dialog("YouTube playback unavailable", err.message);
    }
    updateTransport();
    return;
  }

  if (player.playing || starting) {
    starting = false;
    player.pause();
    updateTransport();
    return;
  }
  starting = true;
  updateTransport();
  try {
    await player.play();
  } catch (error) {
    dialog("Playback unavailable", error.message);
  } finally {
    starting = false;
    updateTransport();
  }
}

// The library keeps its place between visits: where the list was scrolled, how many pages were
// loaded, and the rows themselves unless the catalog or the saved scores changed.
let libraryScroll = 0,
  libraryContents = "";

function roomTab(showLibrary) {
  const shelf = $("library");
  const entering = showLibrary && shelf.hidden;
  const leaving = !showLibrary && !shelf.hidden;
  // A score chosen in the list with the keyboard: carry on at Play instead of the top of the page.
  const refocus = leaving && shelf.contains(document.activeElement);
  if (leaving) libraryScroll = shelf.scrollTop; // hiding the list resets its scroll position
  $("room").hidden = showLibrary;
  shelf.hidden = !showLibrary;
  $("nav-library").classList.toggle("active", showLibrary);
  $("skip-to-controls").hidden = showLibrary;
  if (showLibrary) {
    player.pause();
    yt.pause();
    recordingMedia?.pause();
    starting = false;
    updateTransport();
    if (entering) {
      markCurrentLibraryRow();
      shelf.scrollTop = libraryScroll;
    }
    void refreshLibrary();
  } else {
    if (refocus) $("play").focus({ preventScroll: true });
    requestAnimationFrame(drawWave);
  }
}

function markCurrentLibraryRow() {
  for (const row of $("library-list").children) {
    // A score's row, or in Library > Recordings the session without sheet music that is open.
    const current =
      row.dataset.key !== undefined &&
      (row.dataset.key === String(currentKey) || (!hasScore() && row.dataset.key === scoreless?.key));
    row.classList.toggle("current", current);
    if (current) row.setAttribute("aria-current", "true");
    else row.removeAttribute("aria-current");
  }
}

function populateLibraryCategories() {
  const selectEl = $("library-category");
  const prev = libraryCategory;
  // The demo songs: Aegean Morning, built into the page, and those of the catalog.
  const demos = 1 + bundledCatalog.items.length;
  const totalCount = library.length + demos;
  selectEl.replaceChildren();
  selectEl.add(new Option(`All scores (${totalCount.toLocaleString()})`, "all"));
  if (library.length) {
    selectEl.add(
      new Option(`Saved on this device (${library.length})`, "__saved__"),
    );
  }
  // The recent sessions without sheet music (renderRecordings).
  const recents = sessionStore.recents().length;
  if (recents) selectEl.add(new Option(`Recordings (${recents})`, RECORDINGS_CATEGORY));
  selectEl.add(new Option(`Demo songs (${demos})`, "__demo__"));
  const hasPrev = Array.from(selectEl.options).some((opt) => opt.value === prev);
  libraryCategory = hasPrev ? prev : "all";
  selectEl.value = libraryCategory;
}

async function refreshLibrary() {
  try {
    const [, catalog] = await Promise.all([
      saving.catch(() => {}),
      loadBundledCatalog(),
    ]);
    bundledCatalog = catalog;
    library = await libraryRows().catch(() => []);
  } catch {
    library = [];
  }
  keptRecordings = await sessionStore.keptKeys(); // never rejects
  // Rebuild only when the catalog or the saved scores changed; the search, the category and the
  // pages already loaded stay as they were, and so does the scroll position. Library > Recordings
  // changes with the recent sessions and the files kept for them.
  const contents = [
    bundledCatalog.items.length,
    ...library.map((row) => `${row.key}@${row.saved}`),
    ...sessionStore.recents().map((entry) => `${entry.key}@${entry.opened}@${keptRecordings.has(entry.key)}`),
  ].join("|");
  if (contents === libraryContents) return;
  libraryContents = contents;
  const top = $("library").scrollTop;
  populateLibraryCategories();
  renderLibrary(false);
  $("library").scrollTop = top;
}

function buildLibraryRow(item) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "library-row" + (item.key === currentKey ? " current" : "");
  button.dataset.key = item.key;
  if (item.key === currentKey) button.setAttribute("aria-current", "true");
  button.innerHTML =
    '<span class="library-cover">' +
    (item.key === "demo"
      ? '<img alt="" src="./aegean.svg">'
      : icon("FileMusic", 20)) +
    '</span><span class="library-copy"><strong></strong><small></small></span>' +
    icon("ChevronRight", 16);
  button.querySelector("strong").textContent = item.title;
  button.querySelector("small").textContent =
    (item.subtitle || item.filename) + " · " + item.measures + " measures";
  button.onclick = async () => {
    if (item.bundled) {
      await openBundledItem(item);
      return;
    }
    // A saved score opens like a bundled one: one open at a time, and no transposition, playback or
    // print while it is drawn.
    if (opening || waitForPrint()) return;
    opening = true;
    roomTab(false);
    updateTransport();
    try {
      const xml = item.key === "demo" ? demoXml : item.xml;
      const parsed =
        item.key === "demo"
          ? parseMusicXML(demoXml, "Aegean Morning")
          : parseMusicXML(item.xml, item.filename);
      await loadScore(parsed, item.key, xml, item.filename);
    } catch (e) {
      dialog("Couldn’t open this score", e.message);
    } finally {
      opening = false;
      updateTransport();
    }
  };
  return button;
}

function appendLibrarySlice(from, to) {
  const fragment = document.createDocumentFragment();
  const end = Math.min(to, filteredLibrary.length);
  for (let i = from; i < end; i++) {
    fragment.append(buildLibraryRow(filteredLibrary[i]));
  }
  $("library-list").append(fragment);
  const shown = Math.min(libraryLimit, filteredLibrary.length);
  const total = filteredLibrary.length;
  $("library-meta").hidden = total === 0;
  text(
    "library-meta",
    shown < total
      ? `Showing ${shown.toLocaleString()} of ${total.toLocaleString()} scores`
      : `${total.toLocaleString()} score${total === 1 ? "" : "s"}`,
  );
  const moreRemaining = total - shown;
  $("library-more-wrap").hidden = moreRemaining <= 0;
  if (moreRemaining > 0) {
    text(
      "library-more",
      `Show more scores (${moreRemaining.toLocaleString()} remaining)`,
    );
  }
}

function renderLibrary(resetLimit = true) {
  if (resetLimit) libraryLimit = 80;
  const queryTokens = normalizeSearchText($("library-search").value)
    .split(" ")
    .filter(Boolean);
  const cat = libraryCategory;
  if (cat === RECORDINGS_CATEGORY) return renderRecordings(queryTokens);
  const matches = [];

  if (cat === "all" || cat === "__saved__") {
    for (const row of library) {
      const search = normalizeSearchText(row.title + " " + row.filename);
      if (matchesSearch(search, queryTokens)) {
        matches.push({
          ...row,
          subtitle: "Saved on device · " + row.filename,
        });
      }
    }
  }
  if (cat === "all" || cat === "__demo__") {
    const demoSearch = normalizeSearchText(
      demoScore.title + " Demo song Bouzouki duet D minor",
    );
    if (matchesSearch(demoSearch, queryTokens)) {
      matches.push({
        key: "demo",
        title: demoScore.title,
        measures: demoScore.measures.length,
        filename: "Aegean Morning",
        subtitle: "Demo song · Duet · D minor · 4/4",
      });
    }
    for (const item of bundledCatalog.items) if (matchesSearch(item.search, queryTokens)) matches.push(item);
  }

  // A score whose title is the search itself comes first ("Lanterns" before "Nine Lanterns", as "Add
  // sheet music" searches by a recording's title); the rest keep their order.
  const exact = queryTokens.join(" ");
  if (exact) {
    const first = matches.filter((item) => normalizeSearchText(item.title) === exact);
    if (first.length) matches.splice(0, matches.length, ...first, ...matches.filter((item) => !first.includes(item)));
  }
  filteredLibrary = matches;
  const list = $("library-list");
  list.replaceChildren();
  if (!matches.length) {
    $("library-meta").hidden = true;
    $("library-more-wrap").hidden = true;
    const p = document.createElement("p");
    p.className = "empty";
    p.textContent = "No scores match your search.";
    list.append(p);
    const words = $("library-search").value.replace(/\s+/g, " ").trim().slice(0, 120);
    if (words) list.append(youTubeSearchOffer(words, (query) => searchYouTubeFromChooser(query)));
    return;
  }
  appendLibrarySlice(0, libraryLimit);
}

function loadMoreLibrary() {
  if (libraryLimit >= filteredLibrary.length) return;
  const prev = libraryLimit;
  libraryLimit += 80;
  appendLibrarySlice(prev, libraryLimit);
}

// The printed subtitle: the score's own subtitle and, for a transposed score, the shift with both
// keys ("Transposed +2 semitones (A minor → B minor)"). Read from the score being printed, because
// the key menu changes before a transposed score is ready.
function printSubtitle(target) {
  const tonal =
    baseKeyInfo && (baseKeyInfo.mode === "major" || baseKeyInfo.mode === "minor");
  const from = tonal ? keyNameForFifths(baseKeyInfo.fifths, baseKeyInfo.mode) : "";
  const note = transpositionNote(target.semitones || 0, from, tonal ? target.key : "");
  return [target.subtitle, note].filter(Boolean).join("  ·  ");
}

// A print or PDF in progress locks the score: from the moment printing starts until the platform is
// done with the pages, nothing may replace the score on screen (a new key or another score), because
// its print copy is what gets printed. keyChange: the key change being drawn, which a print waits for.
let printing = false,
  keyChange = Promise.resolve();

// True, after telling the user, while a print or PDF is in progress (see printScore).
function waitForPrint() {
  if (!printing) return false;
  message("Wait for the print to finish.");
  return true;
}

// Lets the page paint a message before the print copy is drawn, which blocks it for a moment (up
// to several seconds for a big ensemble). The timeout covers a hidden window, which paints nothing.
const nextPaint = () =>
  new Promise((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve, 0));
    setTimeout(resolve, 150);
  });

// The paged print copy of the score on screen (ScoreView.preparePrint), drawn once per score and key
// and kept for the next print. If the score or its key changes while it is drawn, the new one is.
async function printPages() {
  for (let attempt = 0; attempt < 4 && score; attempt++) {
    const target = score;
    const pages = await view.preparePrint({
      score: target,
      title: target.title,
      subtitle: printSubtitle(target),
      composer: target.composer || "",
      onDraw: async () => {
        message("Preparing the full score for printing…");
        await nextPaint();
      },
    });
    if (pages && target === score) return pages;
    await new Promise((resolve) => setTimeout(resolve, 120)); // let the change finish
  }
  throw new Error("The score changed before its pages were ready. Try again.");
}

// Prints or saves every measure of the score (with any transposition) through Electron, the Android
// print service or the browser. The pages must be ready first: beforeprint is synchronous on every
// platform, so nothing can be engraved once printing has started.
async function printScore(kind = "print", paper) {
  if (!score || printing) return;
  if (opening) {
    message("Wait for the score to open, then print it.");
    return;
  }
  // The lock (see waitForPrint) holds until the platform is done: Electron's save and print calls
  // resolve then; Android lays its job out after the bridge call returns, and a browser's print()
  // may return early, so those wait for the page to hear the job is over (untilPrintDone). The view
  // keeps the pages mounted meanwhile, whatever happens (holdPrint).
  printing = true;
  view.holdPrint(true);
  pendingResume = false; // a key change still being drawn must not start playback again
  player.pause();
  yt.pause();
  recordingMedia?.pause();
  starting = false;
  updateTransport();
  try {
    await keyChange; // a key change already being drawn comes first: the pages show the new key
    const pages = await printPages();
    const stamp = view.printStamp();
    if (kind === "pdf" && window.openstand?.savePdf) {
      const result = await window.openstand.savePdf(score.title, paper);
      if (result?.saved && view.printStamp() !== stamp) {
        // Never claim pages that are not in the file: the score changed while the dialog was open.
        $("toast").hidden = true;
        dialog(
          "The score changed while saving",
          "The PDF has the score as it was before the change. Save it again to get the score on screen.",
        );
      } else if (result?.saved) message(`Saved ${pages}-page PDF`);
      else {
        $("toast").hidden = true;
        if (result?.error) dialog("Couldn’t save the PDF", result.error);
      }
    } else if (window.openstand?.printScore) {
      $("toast").hidden = true;
      const result = await window.openstand.printScore();
      // A print dialog closed with Cancel is not a failure.
      const reason = result?.printed === false ? String(result.failureReason || "") : "";
      if (reason && !/cancel/i.test(reason))
        dialog("Couldn’t print this score", `The printer reported: ${reason}.`);
    } else if (window.openstandAndroid?.printScore) {
      $("toast").hidden = true;
      // The bridge answers only OpenStand's own page, the one frame that knows this launch's token.
      await untilPrintDone(window, () =>
        window.openstandAndroid.printScore(score.title, window.__openstandBridgeToken || ""),
      );
    } else {
      $("toast").hidden = true;
      await untilPrintDone(window, () => window.print());
    }
  } catch (error) {
    dialog("Couldn’t print this score", error?.message || "Printing failed.");
  } finally {
    printing = false;
    view.holdPrint(false);
  }
}

// The paper last chosen for PDFs, or "" when none was.
function savedPdfPaper() {
  try {
    const paper = localStorage.getItem("openstand-pdf-paper");
    return paper === "A4" || paper === "Letter" ? paper : "";
  } catch {
    return "";
  }
}

function showPrintDialog() {
  if (!score || printing) return;
  if (opening) {
    message("Wait for the score to open, then print it.");
    return;
  }
  if (printWaitsForTab()) return;
  roomTab(false);
  if (!window.openstand?.savePdf) {
    void printScore("print");
    return;
  }
  const box = document.createElement("div");
  box.className = "print-options";
  const desc = document.createElement("p");
  const shift = score.semitones || 0;
  desc.textContent = `Print or export every measure of “${score.title}”${shift ? ` as transposed (${score.key || formatShift(shift) + " st"})` : ""}.`;
  const tabNote = tabPrintNote(view.tabReport); // the print copy carries the TAB on screen
  if (tabNote) desc.textContent = `${desc.textContent.slice(0, -1)}${shift ? "," : ""} ${tabNote}.`;
  // The PDF's paper: the last choice, else the size usual in this computer's region (the system
  // print dialog has its own choice). Every page fits both sizes.
  const paperRow = document.createElement("label");
  paperRow.className = "mix-row print-paper";
  const paperName = document.createElement("span");
  paperName.textContent = "PDF paper size";
  const paperWrap = document.createElement("span");
  paperWrap.className = "select-wrap";
  const paper = document.createElement("select");
  paper.add(new Option("A4", "A4"));
  paper.add(new Option("US Letter", "Letter"));
  const saved = savedPdfPaper();
  paper.value = saved || paperForLocale(navigator.language);
  if (!saved)
    window.openstand
      .paperSize?.()
      .then((size) => {
        if ((size === "A4" || size === "Letter") && !paper.dataset.chosen) paper.value = size;
      })
      .catch(() => {});
  paper.onchange = () => {
    paper.dataset.chosen = "true";
  };
  paperWrap.append(paper);
  paperWrap.insertAdjacentHTML("beforeend", icon("ChevronDown", 14));
  paperRow.append(paperName, paperWrap);
  const row = document.createElement("div");
  row.className = "dialog-btn-row";
  const pdfBtn = document.createElement("button");
  pdfBtn.type = "button";
  pdfBtn.className = "tool-pill primary-pill";
  pdfBtn.innerHTML = `${icon("FileMusic", 15)}<span>Save as PDF…</span>`;
  pdfBtn.onclick = () => {
    if (paper.dataset.chosen) savePref("openstand-pdf-paper", paper.value);
    $("dialog").close();
    void printScore("pdf", paper.value);
  };
  const printBtn = document.createElement("button");
  printBtn.type = "button";
  printBtn.className = "secondary-button";
  printBtn.innerHTML = `${icon("Printer", 15)} Print…`;
  printBtn.onclick = () => {
    $("dialog").close();
    void printScore("print");
  };
  row.append(pdfBtn, printBtn);
  box.append(desc, paperRow, row);
  dialog("Print or save PDF", box);
}

// ── Tuner ────────────────────────────────────────────────────────────────────
function readTunerSettings() {
  try {
    return tunerSettings({
      preset: localStorage.getItem("openstand-tuner-preset"),
      a4: localStorage.getItem("openstand-tuner-a4"),
      octave: localStorage.getItem("openstand-tuner-octave"),
    });
  } catch {
    return tunerSettings();
  }
}

// The display, tuning and input options (tunerOptions in src/audio/tuner.js), each under its own key.
// Called while main.js loads: it may only use what is declared above its first call.
function readTunerOptions() {
  try {
    const stored = (key) => localStorage.getItem(`openstand-tuner-${key}`);
    return tunerOptions(
      {
        mode: stored("mode"),
        transpose: stored("transpose"),
        temperament: stored("temperament"),
        root: stored("root"),
        calibration: stored("calibration"),
        boost: stored("boost"),
        readout: stored("readout"),
        wholeCents: stored("whole-cents"),
      },
      { isTemperament: (id) => Boolean(temperamentById(id)) },
    );
  } catch {
    return tunerOptions();
  }
}

function readTunerOffsets() {
  try {
    return stringOffsets(localStorage.getItem("openstand-tuner-offsets"));
  } catch {
    return {};
  }
}

function readTunerNotches() {
  try {
    return parseNotches(localStorage.getItem("openstand-tuner-noise"));
  } catch {
    return null;
  }
}

function readTunerColors() {
  try {
    return strobeColors(localStorage.getItem("openstand-tuner-colors"));
  } catch {
    return strobeColors(null);
  }
}

// The temperament's offsets with its tonic on the chosen root (all zeros in equal temperament).
function tunerTemperament() {
  return tunerOpts.temperament === "equal" ? null : temperamentOffsets(tunerOpts.temperament, tunerOpts.root);
}

// The pitch a peg's note is tuned to: Concert A, the transposition, the temperament and the string's
// own offset. Its reference tone plays it and the meter aims at it.
function tunerTargetHz(midi, label = null) {
  const cents = label ? tunerOffsets[tunerPreset]?.[label] || 0 : 0;
  return targetFrequency(midi, tunerA4, { offsets: tunerTemperament(), transpose: tunerOpts.transpose, cents });
}

// What analyzeFrequency aims with. Calibrating aims at plain equal temperament: the reference tone is
// measured as it is.
function tuningOptions() {
  if (tunerTask?.kind === "calibrate") return {};
  const held = tunerNow && performance.now() - tunerNow.at < TUNER_HOLD_MS ? tunerNow.reading.midi : null;
  return {
    offsets: tunerTemperament(),
    transpose: tunerOpts.transpose,
    stringOffsets: tunerOffsets[tunerPreset] || null,
    prefer: held,
  };
}

// Auto keeps naming the note it named this recently while the note heard stays near it.
const TUNER_HOLD_MS = 600;
// After the detector stops hearing a note, the strobe follows its ringing on this long.
const STROBE_TAIL_MS = 1500;
// The note shown counts as no longer heard, and goes dim, once the detector has not found it for this long.
// A string dying away drops out for a few looks and is found again: of 4,770 recorded bouzouki notes left to
// fade, one in 14 would go dim and bright again with 0.3 s, one in 56 with 0.4 s (nine in ten of those a D4 or
// a D♯4).
const TUNER_UNHEARD_MS = 400;

function stopReferenceTone() {
  referenceTone?.stop();
  referenceTone = null;
}

// Reference tones are synthesised at the exact pitch: the instrument samples are a few cents off,
// which is fine for playback but not for tuning by ear. False when the device has no audio.
function playReferenceTone(hz) {
  stopReferenceTone();
  // Unlocks audio inside this tap; the sample banks finish loading in the background.
  audio.start().catch(() => {});
  if (!audio.context) return false;
  referenceTone = scheduleReferenceTone(audio.context, audio.master || audio.context.destination, hz);
  return true;
}

// The tuner never keeps the microphone or a reference tone once it is out of sight. Out of sight only
// (the background, a locked screen) it keeps full screen, and listens again in it on return.
function stopTuner() {
  stopListening();
  stopReferenceTone();
}

// Closing the tuner also leaves full screen and stops the strobe's frames.
function closeTuner() {
  tunerStrobeView?.stop();
  stopTuner();
  exitTunerFullScreen();
}

function stopListening() {
  tunerMicTurn++;
  tunerTask?.cancel();
  tunerTask = null;
  activeTuner.stop();
  releaseMicRoute();
  tunerStrobe = null; // a report from this session must not pass for the next one's
  tunerStrobeView?.idle();
}

// On Android, opening the microphone makes WebView pick a communication device, and nothing lets go of
// it: a Bluetooth headset could stay in call mode after the tuner closes. PracticeActivity.micReleased
// takes OpenStand's pick back; called whenever the tuner stops listening, or a start ends without it.
function releaseMicRoute() {
  try {
    window.openstandAndroid?.micReleased?.(window.__openstandBridgeToken || "");
  } catch {}
}

const TUNER_OPENING = "Opening the microphone…";

// Says where the open tuner's microphone stands. With `retry` (refused, missing, busy, silent or lost),
// Try again shows under the status in place of the note line, the needle or the strobe and the input's
// switches (style.css, strobe.css), and the status stays through preset changes and peg taps. A screen
// reader hears each of these but the brief Opening (#tuner-said), and none of the readings, many a second.
function tunerMicStatus(status, { retry = false, refused = false } = {}) {
  tunerSaidUntil = 0; // the microphone's news replaces a line about a setting
  tunerMicTrouble = retry ? status : "";
  tunerMicRefused = refused;
  // A screen reader hears the news at once, in full screen too: full screen keeps the line it hears.
  if ($("tuner-said")) text("tuner-said", status === TUNER_OPENING ? "" : status);
  // Full screen has no room for the trouble and Try again. It closes before the meter is measured, so
  // Try again is laid out in the dialog and the meter keeps its height there, not the window's.
  if (retry) exitTunerFullScreen();
  const button = $("tuner-retry");
  const meter = button?.closest(".tuner-meter");
  const appears = Boolean(button && retry && button.hidden);
  const goes = Boolean(button && !retry && !button.hidden); // the microphone opens again, or is heard
  // The meter keeps the height it has as Try again appears, so the pegs below stay put (style.css), and
  // the dialog its scroll as Try again goes (below): both read before the message is written.
  const held = meter && appears ? meter.getBoundingClientRect().height : 0;
  const content = $("dialog-content");
  const top = goes ? content.scrollTop : 0;
  tunerStatusLine(status);
  if (button) {
    if (meter && appears) meter.style.minHeight = held + "px";
    else if (meter && !retry) meter.style.minHeight = "";
    button.hidden = !retry;
    meter?.classList.toggle("mic-trouble", retry);
    // As Try again goes the meter takes its own layout back, and the browser's scroll anchoring could
    // move the dialog with it: pressed on a phone held sideways, as far as the pegs. The dialog goes back
    // where the user's own scroll left it, without the tuner's scroll that brought Try again into view
    // (showTunerRetry), so a new message scrolls no further than it needs: the note is in view again if
    // it was there, and with the pegs scrolled to, the pegs are (unless a turn took that place away: the
    // resize listener below).
    if (goes) {
      content.scrollTop = tunerAutoScrolled ? tunerUserTop : top;
      tunerAutoScrolled = false;
    }
    // What the trouble hides (the note line, the readout, the input's switches, full screen's button, to
    // which leaving full screen gave the focus) may have had the focus: it goes to Try again, not to the page.
    const focus = document.activeElement;
    if (retry && focus !== button && meter?.contains(focus) && unseen(focus)) button.focus({ preventScroll: true });
    if (appears) showTunerRetry(button); // not again on a peg tap or a preset change
  }
  // Hidden meanwhile, the strobe stays idle: a silent microphone, still open, goes on reporting.
  if (retry) tunerStrobeView?.idle();
}

// Out of sight: not laid out (display: none, its own or above it) or not shown (visibility: hidden).
const unseen = (el) => !el.getClientRects().length || getComputedStyle(el).visibility !== "visible";

// On a short screen (a phone held sideways) Try again can be out of the dialog's view, below its fold
// or, with the pegs scrolled to, above it. The message, from its first line, then Try again with its
// touch area, are scrolled into view as it appears, only as far as that takes: the instrument menu above
// stays in view where it can. Try again gone, that scroll goes too (tunerMicStatus).
let tunerRetryInView = false; // Try again was in view where the user's own scroll last left the dialog
// The dialog's scroll where the user's own scroll left it: where the dialog was as Try again appeared
// (showTunerRetry), or where a scroll of the user's has left it since (the tuner opens at 0).
let tunerUserTop = 0;
let tunerAutoScrolled = false; // the tuner's own scroll has moved the dialog since
let tunerUserScroll = false; // a touch, wheel, key or click on the dialog: the scroll it makes is the user's
// The message from its first line, then Try again with its touch area, scrolled into view only as far as
// that takes. Whether that moved the dialog.
function scrollTunerRetryIntoView(button) {
  const content = $("dialog-content");
  const before = content.scrollTop;
  $("tuner-status")?.scrollIntoView({ block: "nearest" });
  button.scrollIntoView({ block: "nearest" });
  return content.scrollTop !== before;
}
function showTunerRetry(button) {
  tunerUserTop = $("dialog-content").scrollTop; // where the user left the dialog, scrolled while listening too
  tunerUserScroll = false; // this scroll is the tuner's, though a tap came before it
  if (scrollTunerRetryIntoView(button)) tunerAutoScrolled = true;
  tunerRetryInView = true;
}
// A text field in the dialog has the focus (an input that opens a keyboard, a text area, an editable
// element), so a resize may be the on-screen keyboard opening or closing.
const TYPED_INPUTS = new Set(["text", "number", "search", "tel", "url", "email", "password"]);
function typingInDialog() {
  const field = document.activeElement;
  if (!field || !$("dialog-content")?.contains(field)) return false;
  return field.isContentEditable || field.tagName === "TEXTAREA" || (field.tagName === "INPUT" && TYPED_INPUTS.has(field.type));
}
// A turn of the phone (or a resized window) with Try again in view keeps the message and Try again in
// view, as they came into view (showTunerRetry), from where the user's own scroll left the dialog:
// turned back upright, the scroll the phone held sideways needed goes again. That place is put back
// only where the tuner's own scroll had moved the dialog (tunerAutoScrolled): a turn to a size where
// the dialog has nothing to scroll takes it to its top, so a scroll of the user's that had left Try
// again in view is lost then (turned back, and listening again, the dialog stays at its top). Scrolled
// away from it, the user's own scroll stands. Only the user's own scrolls count, not the scroll a resize
// clamps or the tuner's own. While a text field in the dialog has the focus (a setting typed in), a
// resize scrolls nothing: the on-screen keyboard opening or closing changes the page's height, and the
// field stays where it is.
for (const type of ["touchstart", "wheel", "keydown", "pointerdown"])
  $("dialog-content").addEventListener(type, () => (tunerUserScroll = true), { passive: true });
$("dialog-content").addEventListener("scrollend", () => (tunerUserScroll = false));
$("dialog-content").addEventListener(
  "scroll",
  () => {
    const button = $("tuner-retry");
    if (!tunerUserScroll || !button || button.hidden) return;
    const content = $("dialog-content");
    tunerUserTop = content.scrollTop;
    tunerAutoScrolled = false;
    const box = button.getBoundingClientRect();
    const view = content.getBoundingClientRect();
    tunerRetryInView = box.top >= view.top - 1 && box.bottom <= view.bottom + 1;
  },
  { passive: true },
);
addEventListener("resize", () => {
  tunerUserScroll = false; // the clamp's scroll, a frame later, is not the user's
  if (typingInDialog()) return;
  const button = $("tuner-retry");
  if (!button || button.hidden || !tunerRetryInView) return;
  if (tunerAutoScrolled) $("dialog-content").scrollTop = tunerUserTop; // the tuner's own scroll undone first
  if (scrollTunerRetryIntoView(button)) tunerAutoScrolled = true;
});

// A line about the tuner's own settings (calibration, the hum filter, the offsets): on the status line,
// and to a screen reader. Readings leave it on screen for TUNER_SAY_MS (or for as long as a task runs),
// then their own status replaces it. With the microphone in trouble no reading comes: after that time
// the trouble comes back instead, on both lines (Try again is described by the one a screen reader
// hears). A live region says nothing when its text does not change, so the same line said again ends
// in a no-break space, or loses the one it had: the repeat is heard too.
const TUNER_SAY_MS = 6000;
let tunerSayTimer = 0;
function tunerSay(line) {
  tunerSaidUntil = performance.now() + TUNER_SAY_MS;
  tunerStatusLine(line);
  const said = $("tuner-said");
  if (said) said.textContent = said.textContent === line ? `${line}\u00a0` : line;
  clearTimeout(tunerSayTimer);
  if (!tunerMicTrouble) return;
  tunerSayTimer = setTimeout(() => {
    if (!tunerMicTrouble) return; // listening again meanwhile: its own status has taken over
    tunerStatusLine(tunerMicTrouble);
    if ($("tuner-said")) text("tuner-said", tunerMicTrouble);
  }, TUNER_SAY_MS);
}
// Whether the status line still shows a task's or a setting's own line.
const tunerStatusTaken = () => Boolean(tunerTask) || performance.now() < tunerSaidUntil;

// Writes the status line. Only a reading's own words ("In tune ✓") dim with the note (markTunerUnheard).
function tunerStatusLine(line, { reading = false } = {}) {
  const status = $("tuner-status");
  if (!status) return;
  text("tuner-status", line);
  status.classList.toggle("reading", reading);
}

const TUNER_PAUSED = "Microphone paused while OpenStand was in the background.";
const tunerListening = () => (tunerPreset === "chromatic" ? "Listening… Play a single note." : "Listening… Pluck a single string.");

// Opens the microphone for the tuner on screen and says how it went. The tuner has no microphone
// button: it listens whenever it is open and OpenStand is in view. That is as soon as it opens, again on
// coming back from the background, and on Try again after a refusal, a silent or a lost microphone.
async function startTunerMic() {
  if (!$("tuner-status") || activeTuner.active || activeTuner.starting) return; // no tuner, or listening or about to
  const turn = ++tunerMicTurn;
  // Try again hides while the microphone opens. If it had the focus, the focus comes back to it after
  // another failure, or goes to Close once listening, never to the page (unless the user moved it on).
  const retryFocused = document.activeElement === $("tuner-retry");
  const keepFocus = () => {
    if (!retryFocused || $("dialog").contains(document.activeElement)) return;
    const retry = $("tuner-retry");
    (retry && !retry.hidden ? retry : $("close-dialog")).focus({ preventScroll: true });
  };
  // A start that ends without listening lets go of the Android route it may have picked, unless a newer
  // start is under way or listening (its own stop lets go).
  const releaseUnlessNewer = () => {
    if (!activeTuner.active && !activeTuner.starting) releaseMicRoute();
  };
  resetTunerMeter();
  tunerMicStatus(TUNER_OPENING);
  try {
    const started = await activeTuner.start();
    if (!started || turn !== tunerMicTurn) {
      releaseUnlessNewer(); // closed or replaced meanwhile: whatever stopped it said so
      return;
    }
    if (document.hidden) {
      // It opened while OpenStand was in the background (say, after the permission prompt): let go now;
      // coming back listens again.
      stopTuner();
      tunerMicStatus(TUNER_PAUSED);
      keepFocus();
      return;
    }
    tunerMicStatus(tunerListening());
    keepFocus();
  } catch (err) {
    releaseUnlessNewer();
    if (turn !== tunerMicTurn) return; // a refusal or failure that comes after the tuner was closed or replaced
    const trouble = micTrouble(err, { canAsk: Boolean(navigator.mediaDevices?.getUserMedia), tap: tapWord() });
    tunerMicStatus(trouble.text, trouble);
    keepFocus();
  }
}

// Back to the idle meter, so a reading from another preset or an earlier session never lingers; in
// Manual the note it keeps to stays named. A changed setting while listening (`keepStrobe`) blanks
// nothing: the strobe goes on with the note heard, its tail too, and the next reading renames the note
// and moves the readout. So a note whose pitch did not change (a transposition only renames it) keeps
// its tenths without a break, where blanking would show dots or the detector's coarser reading for a
// moment. Not listening, or with the microphone in trouble (a silent one is still open), no reading
// comes: the idle meter takes the new setting at once, and a peg's line goes with the pitch it named.
function resetTunerMeter({ keepStrobe = false } = {}) {
  const noteEl = $("tuner-note");
  if (!noteEl) return;
  tunerNow = null;
  if (keepStrobe && activeTuner.active && !tunerMicTrouble) return;
  tunerHeardAt = 0;
  markTunerUnheard();
  if (!keepStrobe) activeTuner.setStrobeTarget(0, false);
  text("tuner-note", tunerLockedMidi === null ? "—" : noteLabel(tunerLockedMidi));
  noteEl.classList.remove("in-tune");
  text("tuner-cents", ""); // no note, no line: Concert A shows once, in the row above the note
  const needle = $("tuner-needle");
  needle.style.left = "50%";
  needle.classList.remove("in-tune");
  for (const peg of document.querySelectorAll(".tuner-peg.detected")) peg.classList.remove("detected");
  showTunerFine(null, { quiet: true });
  showTunerLevel(null);
}

// Whether the note the meter shows is no longer heard. Its number may be old by then: a string that has
// faded is followed by the strobe alone, which can miss a turn of its peg. So all
// the meter says about the note goes dim (.unheard in strobe.css), the green of a note in tune with it, and
// stays dim until the next note is heard or the meter is reset; the strobe's lanes dim by a rule of their
// own. While a number still stands, the readout's name for a screen reader says "Last heard".
const tunerUnheard = () => tunerHeardAt > 0 && performance.now() - tunerHeardAt > TUNER_UNHEARD_MS;
function markTunerUnheard() {
  const meter = $("tuner-note").closest(".tuner-meter");
  const unheard = tunerUnheard();
  if (meter.classList.contains("unheard") === unheard) return;
  meter.classList.toggle("unheard", unheard);
  if (unheard) tunerReadoutNaming.push(tunerShown); // "Last heard": a number that stands still is not named again
}

// The detector's reading, about 30 times a second: the note to name and aim the strobe at. info: the
// frame's peak level, for the level meter.
function updateTunerDisplay(hz, info) {
  const noteEl = $("tuner-note");
  if (!noteEl) return;
  showTunerLevel(info);
  // Calibrating measures the reference against the nearest equal-tempered note, as Chromatic names it,
  // whatever the preset: snapped to a string a few semitones away, it would read that far off.
  const calibrating = tunerTask?.kind === "calibrate";
  const preset = calibrating ? "chromatic" : tunerPreset;
  const reading = hz ? analyzeFrequency(hz, tunerA4, preset, calibrating ? null : tunerLockedMidi, tuningOptions()) : null;
  if (!reading) {
    // Nothing heard, or a note outside the tuner's range. The meter soon goes dim. The strobe follows a
    // ringing note a little longer; then its lanes dim too, and the readout shows its dots.
    markTunerUnheard();
    const tail = activeTuner.strobeState === "on" ? STROBE_TAIL_MS : 0;
    if (performance.now() - tunerHeardAt > tail) {
      activeTuner.setStrobeTarget(activeTuner.strobeTarget.hz, false);
      if (!strobeShowsNote()) showTunerFine(null);
    }
    return;
  }
  const now = performance.now();
  tunerHeardAt = now;
  markTunerUnheard();
  const goesOn = tunerNow && now - tunerNow.at < TUNER_HOLD_MS && tunerNow.reading.targetHz === reading.targetHz;
  tunerNow = { reading, at: now, before: goesOn ? tunerNow.reading : reading, level: goesOn ? tunerNow.level : 0 };
  activeTuner.setStrobeTarget(reading.targetHz, true);
  text("tuner-note", reading.label);
  for (const peg of document.querySelectorAll(".tuner-peg")) {
    peg.classList.toggle("detected", +peg.dataset.midi === reading.midi);
  }
  // The strobe's tenths of a cent once it has settled on this note; the detector's reading until then.
  tunerNow.fine = strobeShowsNote();
  showTunerFine(tunerNow.fine ? refineReading(reading, tunerStrobe.cents) : reading);
}

// Whether the latest strobe report measures the note the meter names now. After the note, what the
// strobe reads may be the room (a mains hum, say). So a number that comes once the last has broken off
// counts only if the detector has heard the note since, or if it is near the number shown or the
// detector's last but one (its last, as a tone is cut short, can be 20 cents out); until then the readout
// holds the note's last number. Near is wider while the strobe had no number yet as the detector last
// heard the note: a quiet pluck is heard only as it starts, and sharp. Further away it counts if three of
// the note's partials give it (`confirmed`) and it is about as loud as the string can still be
// (tunerNow.level): its peg was turned while a pair of strings beat, or it was plucked again, too softly for
// the detector. After a hand's stop, a string an octave lower that rings on gives its own number with as many
// partials, but is much quieter all at once (plucked softly now, it is taken for the note). Once the readout is
// back at its dots, no number comes after a break.
const STROBE_RESUME_CENTS = 8;
const STROBE_START_CENTS = 16;
const STROBE_RESUME_LEVEL = 1 / 3; // of tunerNow.level
const STROBE_LEVEL_FALL = 0.95; // from one report to the next at most, about 24 dB a second: a hand's stop is faster
const STROBE_HEARD_MS = 50; // since its last look (one every 33 ms), the detector hears the note still
function strobeShowsNote() {
  if (!tunerNow || !tunerStrobe || tunerStrobe.cents === null || !activeTuner.strobeCurrent(tunerStrobe)) return false;
  if (tunerHeardAt >= tunerStrobeBrokeAt) return true;
  if (tunerShown === null) return false;
  if (tunerStrobe.confirmed && tunerStrobe.level >= STROBE_RESUME_LEVEL * tunerNow.level) return true;
  const near = tunerNow.fine ? STROBE_RESUME_CENTS : STROBE_START_CENTS;
  return [tunerShown, tunerNow.before].some((reading) => Math.abs(tunerStrobe.cents - reading.centsExact) <= near);
}

// The strobe's report, about 60 times a second: it moves the waves, and refines the readout, the
// needle and the lamps to tenths of a cent.
function tunerStrobeReport(report) {
  if (report.broke) tunerStrobeBrokeAt = performance.now();
  tunerStrobe = report;
  if (!tunerMicTrouble) tunerStrobeView?.update(report); // in trouble the strobe is hidden, and idle (tunerMicStatus)
  if (!$("tuner-note")) return;
  const current = activeTuner.strobeCurrent(report);
  if (tunerTask?.kind === "calibrate") tunerTask.take(report, current);
  const shows = strobeShowsNote();
  if (shows || (tunerNow && current && performance.now() - tunerHeardAt < STROBE_HEARD_MS)) {
    tunerNow.level = Math.max(report.level, STROBE_LEVEL_FALL * tunerNow.level);
  }
  if (shows) showTunerFine(refineReading(tunerNow.reading, report.cents));
  else if (!report.signal && performance.now() - tunerHeardAt > STROBE_TAIL_MS) showTunerFine(null);
}

// The strobe started ('on'), or cannot run here ('unavailable'): no AudioWorklet, its module did not load
// or its node could not be made, or its processor stopped. Then, in the Strobe display, the message shows
// over the lanes; the strobe idles, and its last report refines nothing more: the needle and the readout
// go on from the detector. A calibration hears of either.
function tunerStrobeState(state) {
  const off = $("tuner-strobe-off");
  if (off) off.hidden = state !== "unavailable";
  if (state === "unavailable") {
    tunerStrobe = null;
    tunerStrobeView?.idle();
  }
  if (state === "on" || state === "unavailable") tunerTask?.strobe?.(state);
}

// The readout's name for a screen reader: the reading in words and what pressing does (readoutName). It
// follows the readout at most every READOUT_NAME_MS: the strobe reports about 60 times a second, and a
// screen reader on the readout may speak each change of its name. Nothing announces it otherwise: the
// readings never go to the live line (#tuner-said).
const READOUT_NAME_MS = 400;
const tunerReadoutNaming = atMostEvery(READOUT_NAME_MS, (reading) => {
  const readout = $("tuner-readout");
  if (!readout) return;
  const name = readoutName(reading, tunerOpts.readout, TUNER_READOUTS, { whole: tunerOpts.wholeCents, unheard: tunerUnheard() });
  if (readout.getAttribute("aria-label") !== name) readout.setAttribute("aria-label", name);
});

// The cents and what follows from them: the needle, the readout, the lamps, the colour of the note and
// the status line. `reading` null: no note measured, and they go back to rest together.
function showTunerFine(reading, { quiet = false } = {}) {
  const noteEl = $("tuner-note");
  if (!noteEl) return;
  tunerShown = reading;
  // The status keeps the room its line for no note needs (strobe.css), whatever it shows now, so the
  // pegs below stay put when a note starts or ends.
  const idle = tunerIdleLine();
  const statusEl = $("tuner-status");
  if (statusEl && statusEl.dataset.idle !== idle) statusEl.dataset.idle = idle;
  const lamp = lampFor(reading);
  $("tuner-flat")?.classList.toggle("lit", lamp === "flat");
  $("tuner-sharp")?.classList.toggle("lit", lamp === "sharp");
  const readout = $("tuner-readout");
  if (readout) {
    text("tuner-readout-value", readoutText(reading, tunerOpts.readout, { whole: tunerOpts.wholeCents }));
    readout.classList.toggle("in-tune", Boolean(reading?.inTune));
    tunerReadoutNaming.push(reading);
  }
  if (!reading) {
    noteEl.classList.remove("in-tune");
    // The needle and the line under it rest with the lamps, the line empty. With the microphone in
    // trouble that line may name the reference tone a peg plays; it stays.
    if (!tunerMicTrouble) text("tuner-cents", "");
    const needle = $("tuner-needle");
    if (needle) {
      if (needle.style.left !== "50%") needle.style.left = "50%";
      needle.classList.remove("in-tune");
    }
    if (quiet || tunerMicTrouble || tunerStatusTaken()) return;
    tunerStatusLine(idle);
    return;
  }
  noteEl.classList.toggle("in-tune", reading.inTune);
  // The needle stops at ±50 cents; the text gives the real distance and, far off, the note heard.
  const sign = reading.rawCents > 0 ? "+" : "";
  const heard = Math.abs(reading.rawCents) > 50 && reading.heard !== reading.label ? ` · hearing ${reading.heard}` : "";
  text("tuner-cents", `${sign}${reading.rawCents} cents · ${reading.hz.toFixed(1)} Hz${heard}`);
  const needle = $("tuner-needle");
  if (needle) {
    needle.style.left = `${50 + reading.cents}%`;
    needle.classList.toggle("in-tune", reading.inTune);
  }
  if (tunerStatusTaken()) return; // calibrating, learning the room, or saying how that went
  // A hint goes on a second line (white-space: pre-line); the status keeps room for two lines.
  const { status, hint } = tunerStatus(reading, { locked: tunerLockedMidi !== null });
  tunerStatusLine(hint ? `${status}\n${hint}` : status, { reading: true });
}

// The status line while nothing is heard: it also says what the pegs below do.
function tunerIdleLine() {
  const tap = tapWord().toLowerCase();
  return tunerPreset === "chromatic"
    ? `Play a note into your microphone, or ${tap} one below to hear it.`
    : `Play an open string into your microphone, or ${tap} one below to hear it.`;
}

// The level meter: one light more for every 5 dB; when the input clips, the last one red and a ring
// round the meter (held for a second by the tuner, CLIP_HOLD_MS).
function showTunerLevel(info) {
  const meter = $("tuner-level");
  if (!meter) return;
  const lit = levelLights(info?.level || 0);
  if (meter.dataset.lit === String(lit) && meter.classList.contains("clipped") === Boolean(info?.clipped)) return;
  meter.dataset.lit = String(lit);
  meter.classList.toggle("clipped", Boolean(info?.clipped));
  [...meter.children].forEach((light, i) => light.classList.toggle("on", i < lit));
}

// Full screen shows only the note with the strobe and its readout (in the Needle display, the needle and
// its line). Escape or the same button comes back. The rest of the dialog is under it, and inert
// meanwhile, so Tab and a screen reader stay in full screen; the focus goes to the way out, and comes
// back to the same button on leaving.
function enterTunerFullScreen(meter) {
  meter.classList.add("full");
  // Everything in the dialog but the meter: its neighbours, and theirs on the way up (the dialog's head).
  for (let el = meter; el.parentElement && el !== $("dialog"); el = el.parentElement) {
    for (const other of el.parentElement.children) {
      if (other === el || other.inert) continue;
      other.inert = true;
      tunerCovered.push(other);
    }
  }
  const button = meter.querySelector("#tuner-full");
  markTunerFull(button, true);
  button.focus({ preventScroll: true });
}

function exitTunerFullScreen() {
  // The rest of the dialog comes back first, even when the meter has gone with the dialog's content.
  for (const el of tunerCovered) el.inert = false;
  tunerCovered = [];
  const meter = document.querySelector(".tuner-meter.full");
  if (!meter) return false;
  meter.classList.remove("full");
  const button = $("tuner-full");
  if (button) {
    markTunerFull(button, false);
    // The focus was in full screen (or nowhere): back to the button.
    const focus = document.activeElement;
    if ($("dialog").open && (!focus || focus === document.body || focus === $("dialog") || meter.contains(focus))) {
      button.focus({ preventScroll: true });
    }
  }
  return true;
}

// The full-screen button says what pressing does, and its tooltip the same. As its name changes, it has
// no pressed state.
function markTunerFull(button, full) {
  const name = full ? "Leave full screen" : "Full screen";
  button.setAttribute("aria-label", name);
  button.title = name;
  button.innerHTML = icon(full ? "Minimize2" : "Maximize2", 16);
}

// Calibration: an accurate reference tone (a tone generator, or a tuning fork near its rated
// temperature) is measured against equal temperament at Concert A for four seconds, and the difference
// is what the device's clock is off. It corrects every reading and the strobe from then on, up to
// TUNER_CALIBRATION_RANGE, so a reference that is off itself would put its error into all of them. Only
// a steady reading counts: a reference that wavers, or a noisy room, must not become the correction.
const CALIBRATE_MS = 4000;
const CALIBRATE_SPREAD = 1; // cents, between the readings a tenth from either end over the last 2.5 s
const CALIBRATE_DRIFT = 0.2; // cents a second, the trend of those readings
// The strobe starts a moment after the microphone opens (at each opening, return from the background
// and Try again). A calibration asked for meanwhile begins at once, and its four seconds wait for the
// strobe this long at most.
const CALIBRATE_STROBE_WAIT_MS = 3000;
const NO_STROBE_TO_CALIBRATE = "Calibration measures with the strobe, which cannot run here.";

function calibrateTuner(onDone) {
  if (tunerTask) return;
  // A microphone in trouble is not listening, though a silent one is still open: it hears nothing.
  if (!activeTuner.active || tunerMicTrouble) {
    tunerSay("Calibration listens through the microphone: it needs the tuner listening.");
    return;
  }
  // A strobe still starting ('loading') is waited for, below; only one that cannot run is refused.
  const strobe = activeTuner.strobeState;
  if (strobe !== "on" && strobe !== "loading") {
    tunerSay(NO_STROBE_TO_CALIBRATE);
    return;
  }
  const samples = [];
  let timer = 0;
  let start = null; // when the four seconds started: once the strobe runs
  const finish = (line) => {
    clearTimeout(timer);
    tunerTask = null;
    tunerSay(line);
    onDone?.();
  };
  tunerTask = {
    kind: "calibrate",
    take(report, current) {
      if (current && report.signal && report.cents !== null) samples.push({ at: performance.now(), cents: report.cents });
    },
    // The strobe started (the four seconds start now), or cannot run: refused as above before it
    // started, and said if it stops while measuring (its processor threw).
    strobe(state) {
      if (state === "on") {
        if (start !== null) return;
        clearTimeout(timer);
        measure();
      } else if (start === null) finish(NO_STROBE_TO_CALIBRATE);
      else finish(`The strobe stopped, and calibration measures with it. The calibration stays at ${tunerCalibrationText()}.`);
    },
    cancel() {
      clearTimeout(timer);
      tunerTask = null;
      onDone?.();
    },
  };
  resetTunerMeter();
  tunerSay(`Calibrating… Play an accurate reference note, such as ${concertText(tunerA4)}, and hold it.`);
  onDone?.();
  // A strobe that never starts cannot hold the calibration up: it ends, saying so. Closing the tuner, or
  // the microphone in trouble, ends it meanwhile as it ends a calibration (cancel).
  if (strobe === "on") measure();
  else timer = setTimeout(() => finish(`The strobe has not started. The calibration stays at ${tunerCalibrationText()}.`), CALIBRATE_STROBE_WAIT_MS);

  // The four seconds, from the strobe's reports.
  function measure() {
    start = performance.now();
    timer = setTimeout(judge, CALIBRATE_MS);
  }
  function judge() {
    const keep = tunerCalibrationText();
    // The last 2.5 seconds: the note has settled by then.
    const window = samples.filter((s) => s.at - start >= CALIBRATE_MS - 2500);
    if (window.length < 60) {
      finish(`No steady tone heard. The calibration stays at ${keep}.`);
      return;
    }
    const steady = window.map((s) => s.cents);
    // The middle 80% of the readings: one stray report does not spoil a steady tone.
    const sorted = [...steady].sort((x, y) => x - y);
    const at = (share) => sorted[Math.round(share * (sorted.length - 1))];
    const spread = at(0.9) - at(0.1);
    const mean = at(0.5); // the median
    // The trend, in cents a second: a least-squares line through the readings.
    const meanAt = window.reduce((sum, s) => sum + s.at, 0) / window.length;
    let across = 0;
    let along = 0;
    for (const s of window) {
      across += (s.at - meanAt) * (s.cents - mean);
      along += (s.at - meanAt) ** 2;
    }
    const drift = along ? (across / along) * 1000 : 0;
    if (spread > CALIBRATE_SPREAD || Math.abs(drift) > CALIBRATE_DRIFT) {
      finish(`The tone was not steady enough to calibrate with. The calibration stays at ${keep}.`);
      return;
    }
    const cents = Math.round((tunerOpts.calibration - mean) * 100) / 100 || 0;
    if (cents < TUNER_CALIBRATION_RANGE[0] || cents > TUNER_CALIBRATION_RANGE[1]) {
      // The whole of the correction refused: the note as heard with no calibration. The strobe's reading
      // has the calibration set now applied, so with one set it is not the whole of it.
      const off = `${Math.abs(cents).toFixed(1)} cents ${cents > 0 ? "flat" : "sharp"} of equal temperament at ${concertText(tunerA4)}`;
      finish(
        `${tunerOpts.calibration ? "Without calibration, that" : "That"} note is ${off}, more than calibration corrects. Check Concert A. The calibration stays at ${keep}.`,
      );
      return;
    }
    setTunerCalibration(cents);
    finish(`Calibrated: ${tunerCalibrationText()}.`);
  }
}

function setTunerCalibration(cents) {
  tunerOpts.calibration = cents;
  savePref("openstand-tuner-calibration", cents);
  activeTuner.setCalibration(cents);
}

const tunerCalibrationText = () => calibrationText(tunerOpts.calibration);

// The hum filter: switched on, it listens to the room for four seconds (nothing may play) and then
// filters the steady tones it heard (hum, a fan) and the rumble under the lowest note. It stays on, with
// what it learnt, until switched off.
async function toggleNoiseFilter(onDone) {
  if (tunerTask) return;
  if (tunerNotches) {
    tunerNotches = null;
    savePref("openstand-tuner-noise", "");
    activeTuner.setNotches(null);
    tunerSay("Hum filter off.");
    onDone?.();
    return;
  }
  if (!activeTuner.active || tunerMicTrouble) {
    tunerSay("The hum filter learns the room through the microphone: it needs the tuner listening.");
    return;
  }
  let cancelled = false;
  tunerTask = {
    kind: "learn",
    cancel() {
      cancelled = true;
      tunerTask = null;
      onDone?.();
    },
  };
  onDone?.();
  tunerSay("Learning the room for four seconds… Keep quiet and leave the instrument still.");
  const result = await activeTuner.learnNoise({ isCancelled: () => cancelled });
  if (cancelled) return; // the tuner stopped meanwhile
  tunerTask = null;
  if (!result) {
    tunerSay("The hum filter could not listen to the room here.");
  } else if (result.loud) {
    tunerSay(`A note was playing (${Math.round(result.loud)} Hz). Keep quiet, then switch the hum filter on again.`);
  } else {
    tunerNotches = result.notches;
    savePref("openstand-tuner-noise", JSON.stringify(tunerNotches));
    activeTuner.setNotches(tunerNotches);
    const tones = tunerNotches.map((n) => Math.round(n.hz)).join(", ");
    tunerSay(tones ? `Hum filter on: filtering ${tones} Hz.` : "Hum filter on: no steady hum heard, low rumble filtered.");
  }
  onDone?.();
}

// A small labelled dropdown for the reference-tone settings.
function tunerPicker(id, label, name, values, current) {
  const wrap = document.createElement("label");
  wrap.className = "tuner-picker";
  const box = document.createElement("span");
  box.className = "select-wrap";
  const select = document.createElement("select");
  select.id = id;
  select.setAttribute("aria-label", name);
  for (const [value, caption] of values) select.add(new Option(caption, value));
  select.value = String(current);
  box.append(select);
  box.insertAdjacentHTML("beforeend", icon("ChevronDown", 12));
  wrap.append(label, box);
  return { wrap, select };
}

// A row of the tuner's settings: a label and its control.
function tunerSetting(label, ...controls) {
  const row = document.createElement("div");
  row.className = "tuner-setting";
  const name = document.createElement("span");
  name.className = "tuner-setting-name";
  name.textContent = label;
  row.append(name, ...controls);
  return row;
}

// A dropdown in the app's look, with its chevron.
function tunerSelect(select) {
  const box = document.createElement("span");
  box.className = "select-wrap";
  box.append(select);
  box.insertAdjacentHTML("beforeend", icon("ChevronDown", 12));
  return box;
}

function tunerButton(caption, onClick, className = "secondary-button") {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = caption;
  button.onclick = onClick;
  return button;
}

function showTuner() {
  player.pause();
  yt.pause();
  recordingMedia?.pause();
  updateTransport();

  const node = document.createElement("div");
  node.className = "tuner-modal";
  const span = ([low, high]) => Array.from({ length: high - low + 1 }, (_, i) => low + i);

  const topRow = document.createElement("div");
  topRow.className = "tuner-top";
  const presetWrap = document.createElement("div");
  presetWrap.className = "select-wrap";
  const presetSel = document.createElement("select");
  presetSel.id = "tuner-preset";
  presetSel.setAttribute("aria-label", "Instrument and tuning");
  for (const [k, v] of Object.entries(TUNING_PRESETS)) {
    presetSel.add(new Option(v.label, k));
  }
  presetSel.value = tunerPreset;
  presetWrap.append(presetSel);
  presetWrap.insertAdjacentHTML("beforeend", icon("ChevronDown", 14));
  // Needle or Strobe: two views of the same reading.
  const modes = document.createElement("div");
  modes.className = "tuner-modes";
  modes.setAttribute("role", "group");
  modes.setAttribute("aria-label", "Display");
  const modeButtons = ["needle", "strobe"].map((mode) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.mode = mode;
    button.textContent = mode === "needle" ? "Needle" : "Strobe";
    button.onclick = () => setMode(mode);
    modes.append(button);
    return button;
  });
  const settingsBtn = document.createElement("button");
  settingsBtn.type = "button";
  settingsBtn.className = "icon-button tuner-settings-btn";
  settingsBtn.id = "tuner-settings-btn";
  settingsBtn.setAttribute("aria-label", "Tuner settings");
  settingsBtn.title = "Tuner settings";
  settingsBtn.setAttribute("aria-expanded", "false");
  settingsBtn.setAttribute("aria-controls", "tuner-settings");
  settingsBtn.innerHTML = icon("Settings2", 17);
  // Needle or Strobe and the settings button keep together: on a phone they go under the preset as one.
  const topEnd = document.createElement("div");
  topEnd.className = "tuner-top-end";
  topEnd.append(modes, settingsBtn);
  topRow.append(presetWrap, topEnd);

  // No microphone button: the tuner listens while it is open and in view (startTunerMic). Try again
  // shows only after a refused, missing, busy, silent or lost microphone.
  const meter = document.createElement("div");
  meter.className = "tuner-meter";
  meter.innerHTML = `
    <div class="tuner-info">
      <button type="button" class="tuner-auto" id="tuner-auto" aria-describedby="tuner-auto-tip">Auto</button>
      <span class="openstand-vh" id="tuner-auto-tip"></span>
      <span id="tuner-concert"></span>
      <span id="tuner-transpose"></span>
      <button type="button" class="icon-button tuner-full" id="tuner-full" aria-label="Full screen" title="Full screen">${icon("Maximize2", 16)}</button>
    </div>
    <div class="tuner-noteline">
      <span class="tuner-lamp" id="tuner-flat" aria-hidden="true">♭</span>
      <button type="button" class="icon-button tuner-step" id="tuner-note-down" aria-label="Note down one semitone" title="Note down one semitone" hidden>${icon("ChevronLeft", 16)}</button>
      <div class="tuner-note" id="tuner-note">—</div>
      <button type="button" class="icon-button tuner-step" id="tuner-note-up" aria-label="Note up one semitone" title="Note up one semitone" hidden>${icon("ChevronRight", 16)}</button>
      <span class="tuner-lamp" id="tuner-sharp" aria-hidden="true">♯</span>
      <span class="openstand-vh" id="tuner-note-said" aria-live="polite"></span>
    </div>
    <div class="tuner-cents" id="tuner-cents"></div>
    <div class="tuner-scale">
      <span>♭ −50</span><span>0</span><span>+50 ♯</span>
      <div class="tuner-track"><i class="tuner-center"></i><b class="tuner-needle" id="tuner-needle" style="left:50%"></b></div>
    </div>
    <div class="tuner-strobe">
      <canvas id="tuner-strobe" aria-hidden="true"></canvas>
      <p class="tuner-strobe-off" id="tuner-strobe-off" hidden>The strobe cannot run here. The needle still works.</p>
    </div>
    <button type="button" class="tuner-readout" id="tuner-readout"><span id="tuner-readout-value">${NO_READOUT}</span></button>
    <div class="tuner-input">
      <span class="tuner-level" id="tuner-level" data-lit="0" aria-hidden="true">${"<i></i>".repeat(LEVEL_LIGHTS)}</span>
      <button type="button" class="tool-pill tuner-toggle" id="tuner-noise" aria-pressed="false">Hum filter</button>
      <button type="button" class="tool-pill tuner-toggle" id="tuner-boost" aria-pressed="false">Gain +24 dB</button>
    </div>
    <div class="tuner-status" id="tuner-status">${TUNER_OPENING}</div>
    <span class="openstand-vh" id="tuner-said" aria-live="polite"></span>
    <button type="button" class="tool-pill tuner-retry" id="tuner-retry" aria-describedby="tuner-said" hidden>${icon("Mic", 15)}<span>Try again</span></button>
  `;
  // A silent microphone is still open (onSilent): Try again lets it go and opens it anew, which on
  // Android shows its Unblock dialog again.
  meter.querySelector("#tuner-retry").onclick = () => {
    if (activeTuner.active) stopListening();
    startTunerMic();
  };
  const noteEl = meter.querySelector("#tuner-note");
  const strobeCanvas = meter.querySelector("#tuner-strobe");
  const readoutBtn = meter.querySelector("#tuner-readout");
  const autoBtn = meter.querySelector("#tuner-auto");
  const autoTip = meter.querySelector("#tuner-auto-tip");
  const stepBtns = [...meter.querySelectorAll(".tuner-step")]; // down, up
  const noteSaid = meter.querySelector("#tuner-note-said");
  const fullBtn = meter.querySelector("#tuner-full");
  const noiseBtn = meter.querySelector("#tuner-noise");
  const boostBtn = meter.querySelector("#tuner-boost");

  tunerStrobeView?.stop();
  tunerStrobeView = new StrobeView(strobeCanvas, { colors: tunerColors });

  // Reference tones: one peg per string (octave strings under their course), or the twelve notes
  // of an octave in Chromatic mode. Tapping a string's peg plays its pitch and locks the meter to
  // that string (Manual) until it is tapped again; a Chromatic note only plays its pitch.
  const refs = document.createElement("div");
  refs.className = "tuner-refs";
  const refsHead = document.createElement("div");
  refsHead.className = "tuner-refs-head";
  const refsTitle = document.createElement("h3");
  refsTitle.id = "tuner-refs-title";
  refsTitle.textContent = "Reference tones";
  const octavePicker = tunerPicker(
    "tuner-octave",
    "Octave",
    "Octave of the reference notes",
    span(TUNER_OCTAVE_RANGE).map((o) => [o, String(o)]),
    tunerOctave,
  );
  const refSettings = document.createElement("div");
  refSettings.className = "tuner-ref-settings";
  refSettings.append(octavePicker.wrap);
  refsHead.append(refsTitle, refSettings);

  const pegs = document.createElement("div");
  pegs.className = "tuner-pegs";
  pegs.setAttribute("role", "group");
  pegs.setAttribute("aria-labelledby", "tuner-refs-title");

  let lockable = false;
  let strings = []; // the preset's strings, low to high, for Manual's steps
  const manual = () => tunerLockedMidi !== null;
  const markLocked = () => {
    for (const el of pegs.querySelectorAll(".tuner-peg")) {
      const locked = +el.dataset.midi === tunerLockedMidi;
      el.classList.toggle("locked", locked);
      if (lockable) el.setAttribute("aria-pressed", String(locked));
      else el.removeAttribute("aria-pressed");
    }
    // The button shows the mode in use, so it has no pressed state: its tooltip and description say
    // what pressing does.
    autoBtn.textContent = manual() ? "Manual" : "Auto";
    autoBtn.classList.toggle("manual", manual());
    const tip = manual()
      ? "Switch to Auto: name the note heard"
      : "Switch to Manual: keep the meter to one note; drag the note, or use the arrow keys, to choose it";
    autoBtn.title = tip;
    autoTip.textContent = tip;
    noteSlider.enable(manual());
    if (manual()) noteSlider.show();
    // Chromatic has no string to tap: its Manual note also steps a semitone at a tap.
    for (const button of stepBtns) button.hidden = !manual() || lockable;
    if (!manual()) noteSaid.textContent = "";
  };

  const renderPegs = () => {
    const layout = tunerPegs(tunerPreset, tunerOctave);
    lockable = layout.lockable;
    strings = lockable ? [...layout.pegs].sort((a, b) => a.midi - b.midi) : [];
    if (lockable && tunerLockedMidi !== null && !layout.pegs.some((p) => p.midi === tunerLockedMidi)) tunerLockedMidi = null;
    pegs.replaceChildren();
    pegs.dataset.kind = layout.kind;
    pegs.style.setProperty("--peg-columns", String(layout.columns));
    octavePicker.wrap.hidden = layout.kind !== "chromatic";
    for (const s of layout.pegs) {
      const peg = document.createElement("button");
      peg.type = "button";
      peg.className = "tuner-peg" + (s.octaveOf ? " octave-string" : "");
      peg.dataset.midi = String(s.midi);
      if (s.column) {
        peg.style.gridColumn = String(s.column);
        peg.style.gridRow = String(s.row);
      }
      const targetHz = tunerTargetHz(s.midi, lockable ? s.label : null);
      const hz = targetHz.toFixed(1);
      const name = s.octaveOf ? "octave" : s.greek || "";
      peg.innerHTML = `<strong>${s.label}</strong><span class="peg-detail">${name ? `<span>${name}</span>` : ""}<span>${hz} Hz</span></span>`;
      if (s.octaveOf) peg.title = `Octave string of the ${s.octaveOf} course`;
      peg.onclick = () => {
        if (lockable) {
          tunerLockedMidi = tunerLockedMidi === s.midi ? null : s.midi;
          resetTunerMeter(); // afresh, as with Auto: the last note's number, and its dimness, are not this string's
          markLocked();
        }
        const sounding = playReferenceTone(targetHz);
        // A string's peg unlocks the meter as it locked it; a Chromatic note only plays, so a note kept
        // there is let go with Auto.
        const lockNote = lockable
          ? tunerLockedMidi === s.midi
            ? `\nMeter locked to ${s.label} · ${tapWord().toLowerCase()} again to unlock`
            : ""
          : manual()
            ? `\nLocked to ${noteLabel(tunerLockedMidi)} · switch to Auto to unlock`
            : "";
        const line = sounding ? `${s.label} reference · ${hz} Hz` : "Sound is not available here.";
        // With the microphone in trouble (refused, missing, busy, silent or lost), the status keeps
        // saying why, beside Try again.
        if (tunerMicTrouble) text("tuner-cents", line);
        else if (!activeTuner.active) tunerStatusLine(sounding ? line + lockNote : line);
      };
      pegs.append(peg);
    }
    markLocked();
  };

  // Manual: dragging the note (or the arrow keys on it) steps through the notes, or the strings.
  const noteRange = () => [TUNER_NOTE_RANGE[0] - tunerOpts.transpose, TUNER_NOTE_RANGE[1] - tunerOpts.transpose];
  const noteSlider = dragValue(noteEl, {
    label: "Manual note",
    min: () => (lockable ? 0 : noteRange()[0]),
    max: () => (lockable ? strings.length - 1 : noteRange()[1]),
    step: 1,
    page: () => (lockable ? 1 : 12),
    pixels: 28,
    get: () => (lockable ? Math.max(0, strings.findIndex((s) => s.midi === tunerLockedMidi)) : tunerLockedMidi ?? 69),
    set: (value) => {
      tunerLockedMidi = lockable ? strings[value].midi : value;
      stopReferenceTone();
      resetTunerMeter();
      markLocked();
    },
    text: (value) => (lockable ? strings[value]?.label || "—" : noteLabel(value)),
    enabled: false,
  });
  // Or a semitone down or up at a tap (Chromatic), for whoever cannot drag. The focus stays on the
  // button, and a screen reader hears the note it comes to (#tuner-note-said).
  stepBtns.forEach((button, i) => {
    button.onclick = () => {
      noteSlider.stepBy(i ? 1 : -1);
      if (manual()) noteSaid.textContent = `Manual note ${noteLabel(tunerLockedMidi)}`;
    };
  });

  autoBtn.onclick = () => {
    if (manual()) tunerLockedMidi = null;
    else {
      // Manual starts from the note named now: its string, or the nearest string; A4 with nothing heard.
      const named = tunerNow?.reading.midi ?? (lockable ? null : 69);
      tunerLockedMidi = lockable
        ? (strings.reduce((best, s) => (named !== null && Math.abs(s.midi - named) < Math.abs(best.midi - named) ? s : best), strings[0])).midi
        : named;
    }
    resetTunerMeter();
    markLocked();
  };

  // Concert A and the transposition change by dragging them, as in the settings.
  const concert = dragValue(meter.querySelector("#tuner-concert"), {
    label: "Concert A",
    min: TUNER_A4_RANGE[0],
    max: TUNER_A4_RANGE[1],
    step: 0.1,
    page: 10,
    pixels: 6,
    get: () => tunerA4,
    set: (value) => setConcertA(value),
    text: concertText,
  });
  const transposeSlider = dragValue(meter.querySelector("#tuner-transpose"), {
    label: "Transposition",
    min: TUNER_TRANSPOSE_RANGE[0],
    max: TUNER_TRANSPOSE_RANGE[1],
    step: 1,
    page: 12,
    pixels: 24,
    get: () => tunerOpts.transpose,
    set: (value) => setTranspose(value),
    text: transposeText,
  });

  readoutBtn.onclick = () => {
    tunerOpts.readout = nextReadout(tunerOpts.readout, TUNER_READOUTS);
    savePref("openstand-tuner-readout", tunerOpts.readout);
    showTunerFine(tunerShown, { quiet: true });
    tunerReadoutNaming.now(tunerShown); // pressed: its name says the new readout at once
  };

  fullBtn.onclick = () => {
    if (!exitTunerFullScreen()) enterTunerFullScreen(meter);
  };

  const markInput = () => {
    noiseBtn.setAttribute("aria-pressed", String(Boolean(tunerNotches) || tunerTask?.kind === "learn"));
    noiseBtn.classList.toggle("learning", tunerTask?.kind === "learn");
    boostBtn.setAttribute("aria-pressed", String(tunerOpts.boost));
  };
  noiseBtn.onclick = () => void toggleNoiseFilter(markInput);
  boostBtn.onclick = () => {
    tunerOpts.boost = !tunerOpts.boost;
    savePref("openstand-tuner-boost", tunerOpts.boost);
    activeTuner.setBoost(tunerOpts.boost);
    markInput();
  };

  // ── Settings ──
  const settings = document.createElement("section");
  settings.className = "tuner-settings";
  settings.id = "tuner-settings";
  settings.hidden = true;
  settings.setAttribute("aria-label", "Tuner settings");
  const settingsTitle = document.createElement("h3");
  settingsTitle.textContent = "Tuner settings";

  const wholeBox = document.createElement("input");
  wholeBox.type = "checkbox";
  wholeBox.id = "tuner-whole-cents";
  wholeBox.checked = tunerOpts.wholeCents;
  wholeBox.onchange = () => {
    tunerOpts.wholeCents = wholeBox.checked;
    savePref("openstand-tuner-whole-cents", tunerOpts.wholeCents);
  };
  const wholeLabel = document.createElement("label");
  wholeLabel.className = "tuner-check";
  wholeLabel.append(wholeBox, " Whole cents in the readout (no tenths)");

  const a4Input = document.createElement("input");
  a4Input.type = "number";
  a4Input.id = "tuner-a4";
  a4Input.min = String(TUNER_A4_RANGE[0]);
  a4Input.max = String(TUNER_A4_RANGE[1]);
  a4Input.step = "0.1";
  a4Input.value = tunerA4.toFixed(1);
  a4Input.setAttribute("aria-label", "Concert A in hertz");
  a4Input.onchange = () => {
    const hz = Math.round(Number(a4Input.value) * 10) / 10;
    if (a4Input.value.trim() === "" || !(hz >= TUNER_A4_RANGE[0] && hz <= TUNER_A4_RANGE[1])) {
      a4Input.value = tunerA4.toFixed(1); // out of range or not a number: back to the setting
      return;
    }
    setConcertA(hz);
  };
  const a4Unit = document.createElement("span");
  a4Unit.textContent = `Hz (${TUNER_A4_RANGE[0]}–${TUNER_A4_RANGE[1]})`;

  const transposeSel = document.createElement("select");
  transposeSel.id = "tuner-transpose-setting";
  transposeSel.setAttribute("aria-label", "Transposition in semitones");
  for (const n of span(TUNER_TRANSPOSE_RANGE)) transposeSel.add(new Option(transposeText(n), String(n)));
  transposeSel.value = String(tunerOpts.transpose);
  transposeSel.onchange = () => setTranspose(Number(transposeSel.value));

  // The temperament's name shows on the meter while it is not equal temperament; its tooltip says what
  // the name is, and on which tonic.
  const temperTag = document.createElement("span");
  temperTag.className = "tuner-temper-tag";
  temperTag.id = "tuner-temper-tag";
  meter.querySelector(".tuner-info").insertBefore(temperTag, fullBtn);
  const temperamentSel = document.createElement("select");
  temperamentSel.id = "tuner-temperament";
  temperamentSel.setAttribute("aria-label", "Temperament");
  // In the list's order, under its headings (meantone, well-tempered, …).
  let temperGroup = null;
  for (const t of TEMPERAMENTS) {
    if (t.group && t.group !== temperGroup?.label) {
      temperGroup = document.createElement("optgroup");
      temperGroup.label = t.group;
      temperamentSel.append(temperGroup);
    }
    (t.group ? temperGroup : temperamentSel).append(new Option(t.label, t.id));
  }
  temperamentSel.value = tunerOpts.temperament;
  const rootSel = document.createElement("select");
  rootSel.id = "tuner-root";
  rootSel.setAttribute("aria-label", "Temperament's tonic, in concert pitch");
  for (const pc of span([0, 11])) rootSel.add(new Option(noteLabel(60 + pc).replace(/-?\d+$/, ""), String(pc)));
  rootSel.value = String(tunerOpts.root);
  const markTemperament = () => {
    const equal = tunerOpts.temperament === "equal";
    rootSel.disabled = equal;
    temperTag.textContent = equal ? "" : temperamentById(tunerOpts.temperament).label;
    temperTag.title = equal ? "" : `Temperament: ${temperTag.textContent} on ${rootSel.selectedOptions[0]?.text}`;
  };
  temperamentSel.onchange = () => {
    tunerOpts.temperament = temperamentSel.value;
    savePref("openstand-tuner-temperament", tunerOpts.temperament);
    retune();
    markTemperament();
  };
  rootSel.onchange = () => {
    tunerOpts.root = Number(rootSel.value);
    savePref("openstand-tuner-root", tunerOpts.root);
    retune();
    markTemperament();
  };

  // Each string's own offset, in tenths of a cent: a string that sounds best a little off its note.
  const offsetsBox = document.createElement("div");
  offsetsBox.className = "tuner-offsets";
  const renderOffsets = () => {
    offsetsBox.replaceChildren();
    const preset = TUNING_PRESETS[tunerPreset];
    offsetsBox.hidden = !preset.strings.length;
    for (const s of preset.strings) {
      const field = document.createElement("label");
      field.className = "tuner-offset";
      const input = document.createElement("input");
      input.type = "number";
      input.min = String(TUNER_OFFSET_RANGE[0]);
      input.max = String(TUNER_OFFSET_RANGE[1]);
      input.step = "0.1";
      input.value = (tunerOffsets[tunerPreset]?.[s.label] || 0).toFixed(1);
      input.setAttribute("aria-label", `${s.label} offset in cents`);
      input.onchange = () => {
        const cents = Math.round(Number(input.value) * 10) / 10;
        const valid = Number.isFinite(cents) && cents >= TUNER_OFFSET_RANGE[0] && cents <= TUNER_OFFSET_RANGE[1];
        const own = { ...(tunerOffsets[tunerPreset] || {}) };
        if (valid && cents) own[s.label] = cents;
        else if (valid) delete own[s.label];
        else {
          input.value = (own[s.label] || 0).toFixed(1);
          return;
        }
        tunerOffsets = { ...tunerOffsets, [tunerPreset]: own };
        if (!Object.keys(own).length) delete tunerOffsets[tunerPreset];
        savePref("openstand-tuner-offsets", JSON.stringify(tunerOffsets));
        input.value = cents.toFixed(1);
        retune();
      };
      field.append(s.label, input, "¢");
      offsetsBox.append(field);
    }
    if (preset.strings.length) {
      offsetsBox.append(
        tunerButton("Reset offsets", () => {
          // The row is built anew, this button with it: the focus goes on to the new one rather than
          // to the page, and a screen reader hears what changed.
          const focused = offsetsBox.contains(document.activeElement);
          delete tunerOffsets[tunerPreset];
          savePref("openstand-tuner-offsets", JSON.stringify(tunerOffsets));
          renderOffsets();
          retune();
          if (focused) offsetsBox.querySelector("button")?.focus({ preventScroll: true });
          tunerSay("Offsets reset.");
        }),
      );
    }
  };

  const calValue = document.createElement("span");
  calValue.className = "tuner-cal-value";
  calValue.id = "tuner-calibration";
  const calBtn = tunerButton("Calibrate…", () => calibrateTuner(markCalibration));
  calBtn.id = "tuner-calibrate";
  const calReset = tunerButton("Reset", () => {
    if (tunerTask?.kind === "calibrate") return;
    setTunerCalibration(0);
    tunerSay(`Calibration reset to ${tunerCalibrationText()}.`);
    markCalibration();
  });
  calReset.id = "tuner-calibration-reset";
  const markCalibration = () => {
    const busy = tunerTask?.kind === "calibrate";
    calValue.textContent = tunerCalibrationText();
    calBtn.textContent = busy ? "Listening…" : "Calibrate…";
    calBtn.disabled = busy;
    calReset.disabled = busy;
  };

  const colorTitle = document.createElement("h3");
  colorTitle.textContent = "Colors";
  // Named for what they paint; the stored keys stay case, a and b.
  const colorInputs = [
    ["case", "Background"],
    ["a", "Waves"],
    ["b", "Lanes"],
  ].map(([key, name]) => {
    const input = document.createElement("input");
    input.type = "color";
    input.value = tunerColors[key];
    input.setAttribute("aria-label", name);
    input.oninput = () => setColors({ ...tunerColors, [key]: input.value });
    const field = document.createElement("label");
    field.className = "tuner-color";
    field.append(input, name);
    return { key, input, field };
  });
  const setColors = (colors) => {
    tunerColors = strobeColors(colors);
    savePref("openstand-tuner-colors", JSON.stringify(tunerColors));
    tunerStrobeView?.setColors(tunerColors);
    for (const { key, input } of colorInputs) input.value = tunerColors[key];
  };
  const colorRow = document.createElement("div");
  colorRow.className = "tuner-colors";
  colorRow.append(...colorInputs.map((c) => c.field), tunerButton("Default colors", () => setColors(STROBE_DEFAULT_COLORS)));

  settings.append(
    settingsTitle,
    wholeLabel,
    tunerSetting("Concert A", a4Input, a4Unit),
    tunerSetting("Transposition", tunerSelect(transposeSel)),
    tunerSetting("Temperament", tunerSelect(temperamentSel), tunerSelect(rootSel)),
    offsetsBox,
    tunerSetting("Calibration", calValue, calBtn, calReset),
    colorTitle,
    colorRow,
  );
  settingsBtn.onclick = () => {
    settings.hidden = !settings.hidden;
    settingsBtn.setAttribute("aria-expanded", String(!settings.hidden));
    if (!settings.hidden) settings.scrollIntoView({ block: "nearest", behavior: hopMotion() });
  };

  // A change to what the meter aims at: the pegs' pitches, and a fresh reading.
  const retune = () => {
    stopReferenceTone();
    renderPegs();
    resetTunerMeter({ keepStrobe: true });
  };
  const setConcertA = (a4) => {
    tunerA4 = a4;
    savePref("openstand-tuner-a4", tunerA4);
    a4Input.value = tunerA4.toFixed(1);
    concert.show();
    retune();
  };
  const setTranspose = (n) => {
    tunerOpts.transpose = n;
    savePref("openstand-tuner-transpose", n);
    transposeSel.value = String(n);
    transposeSlider.show();
    retune();
  };
  const setMode = (mode) => {
    tunerOpts.mode = mode;
    savePref("openstand-tuner-mode", mode);
    meter.dataset.mode = mode;
    for (const button of modeButtons) button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
    if (mode === "strobe") tunerStrobeView.start();
    else tunerStrobeView.stop();
  };

  presetSel.onchange = () => {
    tunerPreset = presetSel.value;
    savePref("openstand-tuner-preset", tunerPreset);
    tunerLockedMidi = null;
    stopReferenceTone();
    renderPegs();
    renderOffsets();
    resetTunerMeter(); // a refused or lost microphone stays said, with Try again; listening, the next reading speaks
  };
  octavePicker.select.onchange = () => {
    tunerOctave = Number(octavePicker.select.value);
    savePref("openstand-tuner-octave", tunerOctave);
    renderPegs();
  };

  tunerLockedMidi = null;
  renderPegs();
  renderOffsets();
  markTemperament();
  markInput();
  calValue.textContent = tunerCalibrationText();
  refs.append(refsHead, pegs);
  node.append(topRow, meter, settings, refs);
  dialog("Instrument tuner", node);
  tunerUserTop = 0;
  tunerAutoScrolled = false;
  tunerReadoutNaming.now(null); // the readout's name, in place of any still due from a tuner closed since
  setMode(tunerOpts.mode);
  tunerStrobeState(activeTuner.strobeState);
  // The tuner listens as soon as it opens: the tap or key that opened it lets the microphone start.
  startTunerMic();
}

// Escape leaves the tuner's full screen before it closes the dialog.
$("dialog").addEventListener("cancel", (e) => {
  if (exitTunerFullScreen()) e.preventDefault();
});

// The microphone is open only while the tuner is on screen: switching apps, minimising the window or
// locking the phone lets go of it, and coming back to the tuner still open listens again.
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    stopReferenceTone();
    // A start still waiting goes on: on Android it may be waiting on the permission prompt, and a new
    // request on return would ask twice. If it opens while OpenStand is hidden, it lets go at once. A
    // microphone reported silent is let go too, and stays said: only Try again opens it again, so
    // Android does not show its Unblock dialog on every return.
    if (activeTuner.active) {
      const silent = tunerMicRefused;
      stopTuner();
      if (!silent) tunerMicStatus(TUNER_PAUSED);
    }
  }
  // Only into the tuner still on screen (a closed dialog keeps its content, see dialog()), and never
  // after a refusal, which only Try again asks about again: no prompt on every return.
  else if ($("dialog").open && $("tuner-status") && !tunerMicRefused) startTunerMic();
});
window.addEventListener("pagehide", stopTuner);

function showMixer() {
  if (!score) return;
  const node = document.createElement("div");
  node.className = "mixer-modal";

  // Global Vocal part sound preference
  const vocalBox = document.createElement("div");
  vocalBox.className = "vocal-setting-box";
  const vocalHead = document.createElement("div");
  vocalHead.innerHTML = `<strong id="vocal-sound-name">Vocal staff sound</strong><p class="setting-sub" id="vocal-sound-note">Used for every vocal staff, in every song, including a vocal staff that is also the Lead.</p>`;
  const vocalWrap = document.createElement("span");
  vocalWrap.className = "select-wrap";
  const vocalSel = document.createElement("select");
  // Named by the heading above it (the menu has no label of its own), described by the line under it.
  vocalSel.setAttribute("aria-labelledby", "vocal-sound-name");
  vocalSel.setAttribute("aria-describedby", "vocal-sound-note");
  for (const [k, label] of [
    ["vocal", "Vocal (Choir)"],
    ["accordion", "Accordion"],
    ["bouzouki", "Bouzouki"],
    ["violin", "Violin"],
    ["piano", "Piano"],
    ["guitar", "Guitar"],
    ["", "Muted"],
  ]) {
    vocalSel.add(new Option(label, k));
  }
  vocalSel.value = preferredVocalSound;
  vocalSel.onchange = () => {
    preferredVocalSound = vocalSel.value;
    savePref("openstand-vocal-sound", preferredVocalSound);
    player.change(() => {
      for (const vid of score.vocalPartIds || []) {
        if (score.parts.length > 1) player.voices[vid] = preferredVocalSound;
      }
    });
    // Refresh individual part dropdowns below
    node.querySelectorAll("select[data-part-id]").forEach((s) => {
      s.value = player.voices[s.dataset.partId] || "";
    });
    updateControls();
  };
  vocalWrap.append(vocalSel);
  vocalWrap.insertAdjacentHTML("beforeend", icon("ChevronDown", 14));
  vocalBox.append(vocalHead, vocalWrap);
  node.append(vocalBox);

  const h3 = document.createElement("h3");
  h3.textContent = "Parts in this score";
  node.append(h3);

  for (const part of score.parts) {
    const label = document.createElement("label");
    label.className = "mix-row";
    const name = document.createElement("span");
    name.textContent = part.displayName || part.name;
    const wrap = document.createElement("span");
    wrap.className = "select-wrap";
    const sel = document.createElement("select");
    sel.dataset.partId = part.id;
    sel.append(
      ...Object.entries(instruments).map(([k, v]) => new Option(v, k)),
      new Option("Muted", ""),
    );
    sel.value = player.voices[part.id] || "";
    sel.setAttribute("aria-label", (part.displayName || part.name) + " sound");
    sel.onchange = () => {
      player.change(() => {
        player.voices[part.id] = sel.value;
      });
      // A Lead that is the vocal staff takes the pick for this song only (see leadSoundPick).
      if (part.id === score.leadPartId) {
        const pick = leadSoundPick(score, sel.value);
        if (pick.remember) rememberLeadSound(pick.sound);
      }
      updateControls();
    };
    wrap.append(sel);
    wrap.insertAdjacentHTML("beforeend", icon("ChevronDown", 14));
    label.append(name, wrap);
    node.append(label);
  }
  dialog("Part sounds", node); // the name of its button, its key (X) and the guide
}

// How the app looks: System, Light or Dark (src/look.js).
function showSettings() {
  dialog("Settings", createSettingsPanel({ look, icon }));
}

function showHelp() {
  const node = document.createElement("div");
  node.className = "practice-guide"; // ? and F1 open the sheet in its place (keyContext guideOpen)
  const ctrl = platformKeys("Ctrl", MAC_KEYS); // Cmd on a Mac
  // One guide for the three sources, sessions without sheet music and the tools.
  node.innerHTML =
    '<h3>Practicing a song</h3>' +
    '<p>Everything stays on one screen. A score plays with one of three sources (<kbd>' + ctrl + '</kbd> + <kbd>1</kbd> / <kbd>2</kbd> / <kbd>3</kbd>): <strong>Sounds</strong>, the app’s own instruments; the original <strong>YouTube</strong> recording; or a <strong>Recording</strong> of your own, an audio file. <strong>New song</strong> in the top bar (on a phone, <strong>Open</strong>) starts from a score in the library or a file, an audio file, a YouTube search or a pasted link.</p>' +
    '<p>Tap any measure to start there; double-tap a measure, or press <strong>Loop</strong>, and drag the blue handles on the score to loop measures. The metronome (<kbd>M</kbd>) and the count-in (<kbd>C</kbd>) work with <strong>Sounds</strong>. A YouTube recording or your own follows the tempo control (25% to 200%) and the timeline (drag it to move through the recording); the tag on the key menu says whether a key change reaches its sound. <strong>TAB</strong> (<kbd>Shift</kbd> + <kbd>T</kbd>), beside the instrument view (<kbd>I</kbd>), writes bouzouki tablature under the melody; the arrow next to it opens the options.</p>' +
    '<p><strong>Loop</strong> (<kbd>R</kbd>) works on every source. <kbd>A</kbd> and <kbd>B</kbd> set its start and its end where the music is, and <kbd>Shift</kbd> + <kbd>R</kbd> clears it. On YouTube and a Recording, press Loop while it plays to set the start, and again to set the end. Pressed while paused, Loop repeats the next 5 seconds, or the measure you are in and the next once the score is synced. Drag A and B on the timeline to change the loop, or Tab to them and use the arrow keys. The magnifier (<kbd>Z</kbd>) zooms the timeline to the loop, and ✕ clears it. The <strong>speed trainer</strong> (<kbd>S</kbd>), with the speed presets, starts the loop slower and speeds it up every few loops.</p>' +
    '<p><strong>Tone</strong>, beside the key, is for YouTube and your Recording. <strong>Fine tune</strong> in cents (<kbd>Shift</kbd> + <kbd>[</kbd> / <kbd>]</kbd>) is for a recording that is a little sharp or flat, and shows the pitch in Hz. <strong>Score vs recording</strong> is for one played in another key than the score. The <strong>EQ</strong> and <strong>Focus</strong> shape its sound. On YouTube its switch turns the key change for the video on or off. Each video and file keeps its loop and its tone for each score. <kbd>\\</kbd> brings back the original key, with the fine tune at 0.</p>' +
    '<p>To make the score follow a recording, press <strong>Sync score</strong> in its panel and tap on the first beat of each measure while it plays (<kbd>T</kbd> or <kbd>Enter</kbd>; <kbd>Backspace</kbd> undoes, <kbd>Esc</kbd> finishes). Or tap the first one and set the tempo. Then a tap on a measure jumps the recording there, the timeline shows the measures, loops snap to them, and a loop drawn on the score loops those measures in the recording.</p>' +
    '<p>A YouTube video or an audio file also plays on its own, without sheet music. Find it with <strong>New song</strong>, or open an audio file when no score is open or on the demo the app starts with. To play it again later, pick it under <strong>Recordings</strong> in the library. An audio file opened with a score you chose plays along with that score. To play it on its own instead, choose <strong>Open without sheet music instead</strong> in the message that says so. Speed, key, <strong>Tone</strong>, <strong>Loop</strong> and the speed trainer work on it, and the skip buttons move 5 seconds. On a file’s large waveform, a ' + tapWord().toLowerCase() + ' moves the play head and a drag loops a part. Sync score needs sheet music: <strong>Add sheet music</strong> finds its score in the library. The video or file then plays on with that score and keeps its loop and tone, unless the score already has its own for it.</p>' +
    '<p>On the keyboard, <kbd>Space</kbd> plays and pauses and <kbd>P</kbd> plays from where you put the cursor (or from the loop’s start). <kbd>←</kbd> / <kbd>→</kbd> step measures on Sounds and 5 seconds on YouTube and a Recording, where <kbd>' + ctrl + '</kbd> + <kbd>←</kbd> / <kbd>→</kbd> step measures once the score is synced. <kbd>−</kbd> / <kbd>+</kbd> change the speed and <kbd>[</kbd> / <kbd>]</kbd> the key. <kbd>Shift</kbd> + click on a measure loops from the current measure to it.</p>' +
    '<p><button type="button" class="text-button guide-shortcuts">All keyboard shortcuts</button> (<kbd>?</kbd> or <kbd>F1</kbd>)</p><p class="credits">Open supported Sibelius (.sib), MusicXML or MXL files, or a recording (MP3, M4A, WAV, FLAC or OGG) to play along with. Changing Lead sound to Bouzouki plays the treble melody staff, and Vocal staves can be set to Vocal or Accordion in <strong>Part sounds</strong>. <strong>Settings</strong> (the gear in the top bar, or in its menu on a phone) makes the app dark or light, or the same as this device.</p>';
  // Texts that ship with the app, shown in the dialog in the guide's place.
  const textButton = (label, title, path) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "text-button";
    button.textContent = label;
    button.onclick = async () => {
      try {
        const result = await fetch(new URL(path, document.baseURI));
        if (!result.ok) throw new Error();
        const body = document.createElement("div");
        body.className = "credits-text";
        body.textContent = await result.text();
        dialog(title, body);
      } catch {
        dialog(title, `See ${path} in the app files.`);
      }
    };
    return button;
  };
  const texts = document.createElement("p");
  texts.append(
    textButton("Sound credits", "Instrument recordings", "sounds/CREDITS.txt"),
    " · ",
    textButton("Open-source licenses", "Open-source licenses", "open-source-licenses.txt"),
  );
  // What a bug report asks for, and where to send it.
  const about = document.createElement("p");
  about.className = "credits";
  about.textContent = `OpenStand ${version} · github.com/tommykmusic/openstand`;
  node.append(texts, about);
  node.querySelector(".guide-shortcuts").addEventListener("click", showShortcuts);
  dialog("Practice guide", node);
}

function setZoom(value) {
  zoom = clampZoom(value);
  view.setZoom(zoom);
  const percent = Math.round(zoom * 100);
  text("zoom", percent + "%");
  $("zoom").setAttribute("aria-label", `${percent}% zoom. Reset to 100%`);
  // A button disabled under keyboard focus would drop the focus to the page: hand it to the level.
  for (const [id, atLimit] of [
    ["zoom-out", zoom <= ZOOM.min],
    ["zoom-in", zoom >= ZOOM.max],
  ]) {
    if (atLimit && document.activeElement === $(id)) $("zoom").focus();
    $(id).disabled = atLimit;
  }
}

// The zoom buttons keep the cursor's music on screen if it was showing: a reflow would otherwise
// show other bars.
function zoomTo(value) {
  if (!score || clampZoom(value) === zoom) return;
  const follow = cursorOnScreen();
  setZoom(value);
  if (follow) revealCursor();
}

const muted = new Option("Muted", "muted");
$("sound").add(muted);

// Phones have no room for New song in the top bar (links.css): Open opens the chooser there, whose
// "Import a score" opens the file picker.
const phoneTopBar = window.matchMedia("(max-width: 539.98px)");
const openLabel = $("open").getAttribute("aria-label");
const labelOpen = () =>
  $("open").setAttribute("aria-label", phoneTopBar.matches ? "Practice a new song" : openLabel);
phoneTopBar.addEventListener("change", labelOpen);
labelOpen();
on("open", "click", () => (phoneTopBar.matches ? openNewSong() : openFilePicker()));
on("new-song", "click", openNewSong);
on("library-new-song", "click", openNewSong);
on("file", "change", (e) => openFile(e.target.files[0]));
// The Recording's file chooser. Android offers every file there: a score opens as a score, and
// anything else goes to the engine, which says when it cannot play it.
on("recording-file", "change", (e) => {
  const file = e.target.files[0];
  e.target.value = ""; // the same file can be chosen again
  if (!file) return;
  if (isScoreFile(file)) void openFile(file);
  else void openAudioFile(file, { attach: true });
});
on("play", "click", togglePlay);
on("slower", "click", slower);
on("faster", "click", faster);
on("tempo-input", "change", (e) => setSpeedFromInput(e.target.value));
on("tempo-input", "keydown", (e) => {
  if (e.key === "Enter") e.target.blur();
});
document
  .querySelectorAll("[data-speed]")
  .forEach((b) => (b.onclick = () => setSpeedPreset(+b.dataset.speed)));

on("transpose-down", "click", () => setTranspose(transposeSemitones - 1));
on("transpose-up", "click", () => setTranspose(transposeSemitones + 1));
on("transpose-reset", "click", () => setTranspose(0));
on("transpose-key", "change", (e) => setTranspose(+e.target.value));

// Previous / Next (and ← / →): one measure back or on, with the score scrolled to the cursor. A
// source that cannot jump to bars (it shows a hint instead) leaves the score where the reader
// scrolled it. Returns whether the cursor moved. Without sheet music: 5 seconds back or on.
function stepBar(delta) {
  if (!hasScore()) return seekBy(delta * SESSION_STEP_SECONDS);
  if (audioSource !== "synth") return stepMeasure(delta); // by the recording's own bar lines
  // In the order the measures play, to that pass of the measure: on from the end of a repeat is the
  // start of its next pass. A step out of the loop as it plays turns the loop off (seekScoreBeat).
  return seekScoreBeat(player.stepStart(delta));
}
on("previous", "click", () => stepBar(-1));
on("next", "click", () => stepBar(1));
on("seek", "input", (e) => {
  const val = +e.target.value;
  if (audioSource !== "synth") {
    seekSeconds(val);
    return;
  }
  const [a, b] = player.bounds();
  if (player.loop && (val < a || val >= b)) {
    player.change(() => {
      player.loop = false;
    });
    updateControls();
  }
  player.seek(val);
  markStartPoint(player.beat);
  lightNotes();
  revealCursor(); // instant: a smooth scroll takes over a second to settle on a long jump
});

on("loop-toggle", "click", toggleLoop); // every source, with or without sheet music
on("loop-clear", "click", clearLoop);
on("wave-zoom", "click", toggleTimelineZoom);
on("trainer-btn", "click", () => openTrainerPanel($("trainer-btn")));

// The metronome (M) and the count-in (C) play with Sounds; YouTube and Recording say so (their
// buttons are off), and without sheet music there are none.
function toggleMetronome() {
  if (!hasScore()) return;
  if (audioSource !== "synth") return message("The metronome works with Sounds.");
  player.setMetronome(!player.metro);
  updateControls();
}
on("metro-toggle", "click", toggleMetronome);

function toggleCountIn() {
  if (!hasScore()) return;
  if (audioSource !== "synth") return message("The count-in works with Sounds.");
  player.countIn = !player.countIn;
  updateControls();
}
on("countin-toggle", "click", toggleCountIn);

on("source-synth", "click", setSourceSynth);
on("source-youtube", "click", setSourceYouTube);
on("source-recording", "click", setSourceRecording);
on("yt-pick", "click", showYouTubePicker);
on("yt-candidates", "change", (e) => {
  const video = (yt.videos || []).find((v) => v.videoId === e.target.value);
  // An explicit choice (saved for this score); it keeps playing if the recording was playing.
  if (video && video.videoId !== ytVideo?.videoId)
    void selectYouTubeVideo(video, yt.playing, { remember: true });
});

on("sound", "change", (e) => {
  if (!score) return;
  // Saved for later songs only when the Lead is an instrument staff: a pick for a Lead that is the
  // vocal staff (a voice over a bass-clef piano) is for this song only (see leadSoundPick).
  const pick = leadSoundPick(score, e.target.value === "muted" ? "" : e.target.value);
  if (pick.remember) rememberLeadSound(pick.sound);
  player.change(() => {
    player.voices[pick.partId] = pick.sound;
  });
  updateControls();
});

on("inst-view", "change", (e) => {
  const mode = e.target.value;
  visualizer.setMode(mode);
  savePref("openstand-inst-view", mode);
  if (score) lightNotes();
});
// I turns the instrument view off, and on again with the view it showed last (toggleInstrumentView).
on("inst-view", "change", (e) => {
  if (e.target.value !== "off") lastInstView = e.target.value;
});

// ── Bouzouki TAB ─────────────────────────────────────────
// The switch beside the instrument view and its options popover. tabChoice is the remembered choice
// (src/practice/tab-choice.js, localStorage "openstand-tab"); ScoreView draws it under the lead staff on
// every score it draws (a score opened, a transposition) and reports back through onTabReport.
let tabChoice = readTabChoice(storedTabChoice()),
  tabReport = null, // view.tabReport of the score on screen (null while the TAB is off)
  tabDrawing = 0, // TAB changes still being drawn
  tabTicket = 0, // the latest TAB change: only it is announced
  tabAvailable = true; // a score is open (updateTabAvailability)

function storedTabChoice() {
  try {
    return localStorage.getItem(TAB_STORAGE_KEY);
  } catch {
    return null;
  }
}

const tabControls = attachTabControls({
  split: $("tab-split"),
  toggle: $("tab-toggle"),
  optionsButton: $("tab-options-btn"),
  pop: $("tab-pop"),
  onToggle: () => toggleTab(),
  onPick: (name, value) => setTabOption(name, value),
  openInDialog: (node, title) => dialog(title, node),
  keepClear: $("toast"), // on phones the popover would cover the toast that answers a pick
});

function updateTabControls() {
  tabControls.render(tabChoice, tabStatusLine(tabChoice, tabReport, { drawing: tabDrawing > 0 }));
}

// ScoreView drew a score (onTabReport). A drawing the user did not ask for with a TAB change (a new
// key) says so when it has just worked out the file's own TAB again.
function showTabReport(report) {
  const news = tabDrawing ? "" : tabNews(tabReport, report);
  tabReport = report;
  updateTabControls();
  if (news) message(news);
}

// Draws a new TAB choice and remembers it. With no score open the choice is only kept, for the next
// score. A print locks the score (its print copy is what gets printed), so a change waits for it.
// The switch and the popover show the new choice at once: the score is drawn again after the next
// paint, because drawing a long score keeps the page busy for a second or more (a toast says so).
// changed: the option the user changed, which the toast names (tabAnnouncement).
async function applyTab(next, changed = "instrument") {
  if (waitForPrint()) {
    updateTabControls();
    return;
  }
  tabChoice = readTabChoice(next);
  savePref(TAB_STORAGE_KEY, serializeTabChoice(tabChoice));
  const options = tabOptionsFor(tabChoice); // null: off
  if (!score) {
    void view.setTab(options);
    updateTabControls();
    visualizer.setBouzoukiFrets(tabChoice.maxFret);
    return;
  }
  const ticket = ++tabTicket;
  tabDrawing++;
  updateTabControls();
  const note = tabDrawingNote(tabChoice, score.measures.length);
  if (note) message(note);
  const drawn = nextPaint().then(() => view.setTab(options));
  // A print started meanwhile waits for the TAB too, after any key change already being drawn.
  keyChange = Promise.all([keyChange, drawn.catch(() => {})]);
  try {
    await drawn;
    if (ticket === tabTicket) message(tabAnnouncement(tabChoice, view.tabReport, changed));
  } catch (error) {
    if (ticket === tabTicket) dialog("Couldn’t draw this score", error?.message || "Drawing failed.");
  } finally {
    tabDrawing--;
    updateTabControls();
    visualizer.setBouzoukiFrets(tabChoice.maxFret);
    if (score) lightNotes(); // the neck follows the TAB now on screen
  }
}

// The deck's TAB switch: on with the instrument chosen last (4-course at first), or off.
function toggleTab() {
  if (tabAvailable) void applyTab(toggleTabChoice(tabChoice));
}

// Shift+T: off, then 4-course, then 3-course, then off.
function cycleTab() {
  if (tabAvailable) void applyTab(cycleTabChoice(tabChoice));
}

// One option from the popover: "instrument", "melodyOnly", "octaveShift" or "maxFret".
function setTabOption(name, value) {
  if (tabAvailable) void applyTab(withTabOption(tabChoice, name, value), name);
}

// A print asked for while a TAB change is being drawn waits for it (showPrintDialog), so that its
// dialog names the TAB its pages will have. True when the dialog was put off until then.
let printAfterTab = false;
function printWaitsForTab() {
  if (tabDrawing === 0) return false;
  if (!printAfterTab) {
    printAfterTab = true;
    // keyChange holds the TAB being drawn; a frame after it, every TAB change has been drawn or is
    // waited for again.
    void keyChange.then(nextPaint).then(() => {
      printAfterTab = false;
      if (!$("dialog").open) showPrintDialog();
    });
  }
  return true;
}

// Opens the TAB options (the popover, or the dialog where there is no Popover API). No key opens
// them; Shift+T cycles TAB itself.
function openTabOptions() {
  if (tabAvailable) tabControls.open();
}

// Shows the TAB controls while a score is open and hides them otherwise (sessions without a score
// call this with false). Hidden, they apply nothing; the choice stays for the next score. The default
// asks the session (currentCapabilities().tab: hasScore()).
function updateTabAvailability(available = currentCapabilities().tab) {
  tabAvailable = Boolean(available);
  $("tab-split").hidden = !tabAvailable;
  if (!tabAvailable) tabControls.close();
}

void view.setTab(tabOptionsFor(tabChoice)); // before the first score is drawn, so it comes with its TAB
visualizer.setBouzoukiFrets(tabChoice.maxFret);
updateTabControls();

// "Restore score defaults": the score's own tempo, key, part sounds and 100% zoom, with loop,
// metronome and count-in off. One routine whether or not the score is transposed: the playback
// position and play/pause state stay, the vocal-staff preference stays, and the key goes back
// through setTranspose like any other key change.
async function restoreScoreDefaults() {
  // Refused as a whole during a print: the key change would be refused anyway (see waitForPrint).
  if (!score || opening || waitForPrint()) return;
  rememberLeadSound(null); // the Lead goes back to the score's own instrument, also next launch
  if (trainer.on) stopTrainer(); // it set the speed, which goes back to the score's own
  if (armedLoop?.source === "synth") armedLoop = null;
  soundsLoopMade = false; // the loop goes, also for R
  // A count-in that is sounding goes straight into the music, since count-in is now off.
  restorePracticeDefaults(player, score, applyVoicePreferences);
  // The written tempo exactly (rate 1, as when the score was opened; setTempo would round a
  // fractional BPM), and YouTube and the Recording back to normal speed.
  applySourceRate();
  const follow = zoom !== 1 && cursorOnScreen(); // as with the zoom buttons
  setZoom(1);
  updateControls();
  message("Practice settings restored");
  await setTranspose(0);
  if (follow) revealCursor();
}

on("reset", "click", restoreScoreDefaults);

on("volume", "input", (e) => setVolume(+e.target.value));
// The speaker beside the volume, and Shift+M (announce: the toast says the volume, which the key
// does not show).
function toggleMute(announce = false) {
  const v = +$("volume").value;
  if (v) previousVolume = v;
  setVolume(v ? 0 : previousVolume);
  if (announce) message(v ? "Muted" : `Volume ${$("volume").value}%`);
}
on("mute", "click", () => toggleMute());

on("zoom-out", "click", () => zoomTo(stepZoom(zoom, -1)));
on("zoom-in", "click", () => zoomTo(stepZoom(zoom, 1)));
on("zoom", "click", () => zoomTo(1));
// Distraction-free view. On phones it also hides the score bar (this button with it), so the deck
// has its own exit button; keyboard focus moves to whichever of the two is still shown.
function toggleFocusMode() {
  const expanded = document.body.classList.toggle("focus-mode");
  $("focus").setAttribute(
    "aria-label",
    expanded ? "Exit distraction-free view" : "Toggle distraction-free score",
  );
  $("focus").title = $("focus").getAttribute("aria-label");
  const active = document.activeElement;
  if ((active === $("focus") || active === $("focus-exit")) && !active.getClientRects().length) {
    const other = active === $("focus") ? $("focus-exit") : $("focus");
    (other.getClientRects().length ? other : $("play")).focus({ preventScroll: true });
  }
}
on("focus", "click", toggleFocusMode);
on("focus-exit", "click", toggleFocusMode);

// Popovers: the deck's speed presets and volume open above their button, the top bar's "More"
// menu below it. CSS keeps an opening popover invisible until it is placed here; a resize closes
// them (the layout they belong to may have changed).
const popoverIsOpen = (pop) => {
  try {
    return pop.matches(":popover-open");
  } catch {
    return false; // no Popover API: the panels just stay inline
  }
};
for (const [buttonId, popId, side] of [
  ["speed-presets-btn", "speed-presets", "above"],
  ["volume-btn", "volume-pop", "above"],
  ["more-btn", "topbar-more", "below"],
]) {
  const button = $(buttonId);
  const pop = $(popId);
  button.setAttribute("aria-expanded", "false");
  pop.addEventListener("beforetoggle", (e) => {
    button.setAttribute("aria-expanded", String(e.newState === "open"));
    if (e.newState === "open") pop.classList.add("placing");
  });
  pop.addEventListener("toggle", (e) => {
    if (e.newState !== "open") return;
    const spot = placePopover(
      button.getBoundingClientRect(),
      pop.getBoundingClientRect(),
      { width: innerWidth, height: innerHeight },
      { side },
    );
    pop.style.left = `${spot.left}px`;
    pop.style.top = `${spot.top}px`;
    pop.classList.remove("placing");
  });
  // Picking a speed, or a tool from the menu, closes it; the volume stays open for fine-tuning.
  if (popId !== "volume-pop")
    pop.addEventListener("click", (e) => {
      if (e.target.closest("button") && popoverIsOpen(pop)) pop.hidePopover();
    });
}
addEventListener("resize", () => {
  for (const id of ["speed-presets", "volume-pop", "topbar-more"])
    if (popoverIsOpen($(id))) $(id).hidePopover();
});
// The speed trainer's panel (openTrainerPanel) stays open on a resize, placed again.
trainerPop.addEventListener("beforetoggle", (e) => {
  $("trainer-btn").setAttribute("aria-expanded", String(e.newState === "open"));
  if (e.newState === "open") trainerPop.classList.add("placing");
});
trainerPop.addEventListener("toggle", (e) => {
  if (e.newState === "open") {
    placeTrainerPanel();
    trainerPop.classList.remove("placing");
    trainerPanel.focusFirst();
    return;
  }
  // Closed with Esc or its close button: focus goes back to what opened it (or the gauge, when that
  // was in the presets' popover). A press elsewhere keeps the focus it gave.
  const back = trainerFocusBack || trainerPop.contains(document.activeElement);
  trainerFocusBack = false;
  if (!back) return;
  const shown = (element) => Boolean(element) && element.getClientRects().length > 0;
  [trainerOpener, $("speed-presets-btn"), $("play")].find(shown)?.focus({ preventScroll: true });
});
trainerPop.addEventListener("keydown", (e) => {
  if (e.key === "Escape") trainerFocusBack = true;
});
addEventListener("resize", () => {
  if (popoverIsOpen(trainerPop)) placeTrainerPanel();
});

on("tuner-btn", "click", showTuner);
on("print-btn", "click", showPrintDialog);
on("mixer", "click", showMixer);
on("settings-btn", "click", showSettings);
on("help", "click", showHelp);

on("close-dialog", "click", (e) => {
  // The second click of a double click (detail 2) that lands on ✕ was aimed at what the dialog covered
  // or moved (Tuner in a phone's More menu, the tuner's settings button): it closes nothing. A key
  // (detail 0) closes, and so does a still mouse's third quick click (3).
  if (e.detail === 2) return;
  closeTuner();
  $("dialog").close();
});
// Every way of closing: ✕, Escape, backdrop. The event comes a frame later, so one that finds the dialog
// open again belongs to an earlier close: dialog() let go of that tuner when it opened (stopTuner).
$("dialog").addEventListener("close", () => {
  if (!$("dialog").open) closeTuner();
});
$("dialog").addEventListener("close", () => newSong?.cancel()); // a link's lookup or download stops
// A click inside the dialog's content can change its box in place (Leave full screen, the tuner's
// settings, the YouTube search's own Search): the backdrop waits after it too.
$("dialog-content").addEventListener("click", () => (dialogChangedAt = performance.now()), true);
on("dialog", "click", (e) => {
  // A click on the backdrop right after the dialog opened, took new content or took a click inside its
  // content, or the second click of a double click (detail 2), is the rest of a double click: it stays
  // open. A still mouse's third quick click there (detail 3) is the user's own once the half second has
  // passed.
  if (e.target === $("dialog") && e.detail !== 2 && e.timeStamp - dialogChangedAt >= DIALOG_SETTLE_MS) {
    const r = $("dialog").getBoundingClientRect();
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    ) {
      closeTuner();
      $("dialog").close();
    }
  }
});

on("nav-room", "click", () => roomTab(false));
on("library-close", "click", () => roomTab(false));
on("nav-library", "click", () => roomTab($("library").hidden));
on("piece-summary", "click", () => roomTab(true));
on("library-search", "input", () => renderLibrary(true));
on("library-category", "change", (e) => {
  libraryCategory = e.target.value;
  renderLibrary(true);
});
on("library-more", "click", loadMoreLibrary);
// Practising without sheet music: an audio file, or a video found on YouTube with the
// words in the search box.
on("library-open-audio", "click", chooseAudioForNewSong);
on("library-find-youtube", "click", () => findOnYouTube($("library-search").value));
on("add-score", "click", (e) => addSheetMusic({ keyboard: e.detail === 0 })); // detail 0: Enter or Space
// "Add sheet music" ends when the library is left without a score.
for (const id of ["nav-room", "library-close", "nav-library"])
  on(id, "click", () => $("library").hidden && cancelSheetMusic());
// The status line (and a session's waveform note) change their words with the window's width
// (narrowScreen) and the pointer (tapWord): a phone turned on its side, or a window made narrower, gets
// them anew, with a score as without one.
for (const query of [narrowQuery, touchScreen])
  query.addEventListener("change", () => {
    updateTransport();
    if (!hasScore()) drawSessionWave();
  });
if (typeof IntersectionObserver !== "undefined") {
  new IntersectionObserver(
    (entries) => {
      if (entries[0]?.isIntersecting && !$("library").hidden) loadMoreLibrary();
    },
    { rootMargin: "240px" },
  ).observe($("library-more-wrap"));
}

on("skip-to-controls", "click", (e) => {
  e.preventDefault();
  $("play").focus();
});

// A mouse or touch press must not leave focus on a button of the practice screen: Space would
// press it again instead of playing, and a dialog would hand focus back to its opener on close.
// Whatever had focus lets go of it as on a real focus change (that also commits a typed BPM).
// Score measures keep their focus (Space plays, arrows move on); dialogs and the library are left
// alone. Keyboard (Tab) focus is not affected.
document.addEventListener(
  "mousedown",
  (e) => {
    const button = e.target.closest?.("button");
    if (!button || !button.closest(".topbar, #room") || button.matches(".engraving-measure")) return;
    e.preventDefault();
    const focused = document.activeElement;
    if (focused && focused !== document.body) focused.blur();
  },
  true,
);
// Sliders need the press to drag and dropdowns to open, so they let go afterwards instead: a
// slider when released, a dropdown once a value is picked with the mouse or a finger. Otherwise
// Left/Right would keep moving the timeline, changing the key or switching the sound.
let pressedSlider = null,
  pressedSelect = null;
document.addEventListener(
  "pointerdown",
  (e) => {
    pressedSlider = e.target.closest?.('#room input[type="range"]') || null;
    pressedSelect = e.target.closest?.("#room select") || null;
  },
  true,
);
const releaseSlider = () => {
  const slider = pressedSlider;
  pressedSlider = null;
  if (slider) setTimeout(() => slider.blur(), 0);
};
document.addEventListener("pointerup", releaseSlider, true);
document.addEventListener("pointercancel", releaseSlider, true);
document.addEventListener("change", (e) => {
  if (!pressedSelect || e.target !== pressedSelect) return;
  pressedSelect = null;
  e.target.blur();
});
document.addEventListener("focusout", (e) => {
  if (e.target === pressedSelect) pressedSelect = null; // reached again with Tab: native keys
});

const anyPopoverOpen = () => {
  try {
    return Boolean(document.querySelector(":popover-open"));
  } catch {
    return false; // no Popover API
  }
};

// While syncing, T or Enter taps a downbeat, Backspace undoes the last tap and Esc finishes (an open
// popover closes first): the keyboard's handler below runs them (sync-tap, sync-undo, sync-done).
// While syncing, a click on the YouTube player (a page of its own, in a frame) takes the keyboard
// with it: T, Enter and Esc would go to YouTube and mark nothing. Focus comes back to the sync bar
// right after (the click still plays or pauses the video). A player reached with Tab keeps it, for
// YouTube's own keys.
function syncKeepsKeys() {
  const frame = document.activeElement;
  if (!syncing || frame?.tagName !== "IFRAME" || !$("youtube-dock").contains(frame)) return;
  if (performance.now() - syncTabAt < 1000) return;
  syncUI.element.focus({ preventScroll: true });
  syncFocusFromPlayer = true; // finishSync gives it back to the page
}
window.addEventListener("blur", () => {
  if (syncing) setTimeout(syncKeepsKeys, 0);
});

// ── The keyboard ─────────────────────────────────────────────────────────────────────
// One handler for every key on every source, with or without sheet music: keyboard.js actionFor
// reads the key in the app's context (keyContext) as an action, or null when the key is not ours
// (a field, a dropdown, the library, a dialog, Space on a control reached with the keyboard), and
// KEY_ACTIONS runs it. A key taken where it went (a loop grip's arrows, the instrument view's, Esc
// on a message's button) never gets here: the handler listens on the window, after them.
const focusOrigin = new FocusOrigin(); // Space presses a control reached with the keyboard, else plays
focusOrigin.watch(document);
const MAC_KEYS = macKeyboard(); // the sheet and the tooltips say Cmd for Ctrl

function keyContext(e) {
  return {
    source: audioSource,
    hasScore: hasScore(),
    synced: Boolean(followingSync()),
    syncing: Boolean(syncing && score),
    onTimeline: e.target === $("seek"),
    onMeasure: hasScore() && Boolean(e.target?.closest?.(".engraving-measure")), // none without sheet music
    loopOn: Boolean(currentLoop()?.on),
    dialogOpen: $("dialog").open,
    guideOpen: $("dialog").open && Boolean($("dialog-content").querySelector(".practice-guide")),
    libraryOpen: $("room").hidden,
    // A dropdown opened with the mouse and closed without a choice keeps focus (one where a value
    // was picked lets go). The shortcut keys still work there and make it let go; its own keys
    // (Up/Down, Home/End) still choose. While its list is open, keys go to the list.
    strayDropdown: e.target === pressedSelect,
    keyboardFocus: focusOrigin.keyboardFocus(e.target),
  };
}

// What the controls' key hints, the sheet and its notes depend on, besides the source. keyWhy and
// centsWhy: why [ ] and Shift+[ ] cannot change anything now, as their toasts say it ("" where they can).
function keysContext() {
  const keyWhy = keyOffText();
  const centsWhy = centsBlockedText(currentToneView(), ytKey.view);
  return {
    source: audioSource,
    hasScore: hasScore(),
    synced: Boolean(followingSync()),
    syncing: Boolean(syncing && score), // T taps then, and Esc finishes
    key: !keyWhy,
    keyWhy,
    cents: !centsWhy,
    centsWhy,
    // \ would set a fine tune to 0 that the key's 0 keeps: the 0 names no key then (keyboard.js).
    fineTuned: !centsWhy && Boolean(sourceTone[audioSource]?.cents),
    tab: tabAvailable,
    narrowTop: phoneTopBar.matches,
    mac: MAC_KEYS,
  };
}

// Why [ and ] cannot change the key, as the Key tag says it, or "" where they can: with a score they
// move it at least; a session's audio moves only where its player can change key.
function keyOffText() {
  if (hasScore() || currentCapabilities().key) return "";
  const reason = audioSource === "youtube" ? youTubeKeyFollows(ytKey.view).reason : recordingMedia?.fallbackReason;
  return reason || TONE_TEXT.noKeyChange;
}

window.addEventListener("keydown", (e) => {
  if (e.key === "Tab") syncTabAt = e.timeStamp; // focus may go into the YouTube player with it
  if (e.defaultPrevented) return; // taken where it went
  const ctx = keyContext(e);
  const action = actionFor(e, ctx);
  if (!action) return;
  // Esc closes an open popover first (the browser does, from this key); the next Esc acts.
  if ((action.id === "close-or-stop" || action.id === "sync-done") && anyPopoverOpen()) return;
  // Ctrl+O and Ctrl+P are always the app's, so the browser never opens a file or prints the screen;
  // they act where nothing covers the practice screen.
  const files = action.id === "open-file" || action.id === "print";
  if (!files && !deckReady()) return;
  e.preventDefault();
  if (ctx.strayDropdown) e.target.blur(); // and lets go
  if (e.repeat && !action.repeat) return; // a held key never repeats a toggle (Space, Loop, T…)
  if (files && (ctx.dialogOpen || ctx.libraryOpen)) return;
  KEY_ACTIONS[action.id](action, e, ctx);
});

// Every action of keyboard.js's map, to the function that does it (tests/keys-and-zoom.test.mjs
// checks that each id actionFor can return is here). Where an action does not apply, the function
// says why in a toast, or does nothing: in a session without sheet music V, I, X, M, C, Ctrl+1/2/3
// and the zoom keys, and Shift+T (no TAB).
const KEY_ACTIONS = {
  // Playback
  "play-pause": () => void togglePlay(),
  "play-from-start": () => playFromStart(),
  "close-or-stop": () => closeOrStop(),
  // Moving around
  "measure-prev": (action, e, ctx) => stepMeasureKey(-1, ctx),
  "measure-next": (action, e, ctx) => stepMeasureKey(1, ctx),
  "seek-back-1": (action) => seekKey(-1, action),
  "seek-forward-1": (action) => seekKey(1, action),
  "seek-back-5": (action) => seekKey(-SESSION_STEP_SECONDS, action),
  "seek-forward-5": (action) => seekKey(SESSION_STEP_SECONDS, action),
  "seek-back-10": (action) => seekKey(-10, action),
  "seek-forward-10": (action) => seekKey(10, action),
  "beat-prev": () => stepBeat(-1),
  "beat-next": () => stepBeat(1),
  "note-prev": () => stepNote(-1),
  "note-next": () => stepNote(1),
  "frame-prev": () => stepFrame(-1),
  "frame-next": () => stepFrame(1),
  "go-start": () => goStart(),
  "go-loop-start": () => goLoopStart(),
  "go-end": () => goEnd(),
  "jump-to-percent": (action) => jumpToPercent(action.value),
  "measure-above": () => measureLine(-1),
  "measure-below": () => measureLine(1),
  "measure-first": () => measureEdge(-1),
  "measure-last": () => measureEdge(1),
  // Loop
  "loop-start-here": () => setLoopStartHere(),
  "loop-end-here": () => setLoopEndHere(),
  "loop-toggle": () => toggleLoop(),
  "loop-clear": () => clearLoop(),
  "loop-zoom-toggle": () => toggleTimelineZoom(),
  "trainer-toggle": () => toggleSpeedTrainer(),
  // Speed and key
  "slower": () => slower(),
  "faster": () => faster(),
  "slower-5pct": () => slower5pct(),
  "faster-5pct": () => faster5pct(),
  "speed-normal": () => setSpeedPreset(100),
  "key-down": () => transposeBy(-1),
  "key-up": () => transposeBy(1),
  "cents-down": () => nudgeCents(-5),
  "cents-up": () => nudgeCents(5),
  "key-reset": () => resetKey(),
  // Sound
  "volume-up": () => stepVolume(5),
  "volume-down": () => stepVolume(-5),
  "metronome-toggle": () => toggleMetronome(),
  "count-in-toggle": () => toggleCountIn(),
  "mute-toggle": () => toggleMute(true),
  "source-synth": () => chooseSource("synth"),
  "source-youtube": () => chooseSource("youtube"),
  "source-recording": () => chooseSource("recording"),
  // View and tools
  "focus-toggle": () => toggleFocusMode(),
  "instrument-view-toggle": () => toggleInstrumentView(),
  "video-toggle": () => toggleVideo(),
  "tuner": () => showTuner(),
  "tab-cycle": () => cycleTab(),
  "mixer": () => showMixer(),
  "zoom-in": () => zoomTo(stepZoom(zoom, 1)),
  "zoom-out": () => zoomTo(stepZoom(zoom, -1)),
  "zoom-reset": () => zoomTo(1),
  "library-search": () => searchLibrary(),
  "youtube-find": () => findYouTubeRecording(),
  "shortcuts-help": () => showShortcuts(),
  // Files
  "open-file": () => openFilePicker(),
  "print": () => showPrintDialog(),
  // While syncing
  "sync-tap": (action, e) => syncTap(e),
  "sync-undo": () => syncUndo(),
  "sync-done": () => finishSync(),
};

// Where P plays from without a loop: the last place the cursor was put (a tapped measure, Home, a
// seek, a step) on this score or session, source, and video or file.
function startOwner() {
  const media = audioSource === "youtube" ? yt.videoId : audioSource === "recording" ? openRecordingKey() : "";
  return `${hasScore() ? currentKey : scoreless?.key}|${audioSource}|${media || ""}`;
}
function markStartPoint(at) {
  startPoint = { owner: startOwner(), at };
}

// Why a YouTube or Recording position cannot move yet, in the words of Play and Loop.
function noMediaText() {
  if (audioSource === "recording") {
    if (recordingState.phase === "loading") return "The recording is still opening.";
    if (recordingState.phase === "relink") return `${relinkLabel(recordingState)} to play it.`;
    return hasScore() ? "Choose an audio file to play along with." : "Choose an audio file to play.";
  }
  return ytVideo || ytMatching ? "The video is still loading." : "Choose a YouTube recording first.";
}

// YouTube and Recording to a time (clamped to the length); false while there is nothing to move.
function seekMediaTo(seconds) {
  const length = sourceLength();
  if (!currentMedia() || !(length > 0)) return false;
  seekSeconds(Math.min(length, Math.max(0, seconds)));
  return true;
}

// Sounds to a beat, as the timeline moves it: outside the loop the loop goes off. To the end it
// stops (playing on from there would start again at the beginning). mark: P plays from it next.
function seekScoreBeat(beat, { mark = true } = {}) {
  if (!score || !player.score || !Number.isFinite(beat)) return false;
  const target = Math.max(0, Math.min(beat, score.totalBeats));
  if (target >= score.totalBeats - 1e-6 && (player.playing || starting)) stopPlayback();
  const [a, b] = player.bounds();
  if (player.loop && (target < a || target >= b)) {
    player.change(() => {
      player.loop = false;
    });
    updateControls();
  }
  player.seek(target);
  if (mark) markStartPoint(player.beat);
  view.setPosition(player.beat);
  lightNotes();
  revealCursor(hopMotion());
  return true;
}

// Stops what plays: Esc, End, and the note and frame steps, which pause first.
function stopPlayback() {
  starting = false;
  pendingResume = false; // a key change still being drawn does not start it again
  ytPlayWhenMatched = false;
  player.pause();
  yt.pause();
  recordingMedia?.pause();
  updateTransport();
}

// P: plays from the loop's start while a loop is on, else from the start point (markStartPoint);
// pressed while playing, it starts again from there.
function playFromStart() {
  const loop = currentLoop();
  const kept = startPoint?.owner === startOwner() ? startPoint.at : 0;
  if (audioSource === "synth") {
    if (!score || !player.score) return;
    seekScoreBeat(loop?.on ? player.bounds()[0] : kept, { mark: false });
    if (!player.playing && !starting) void togglePlay();
    return;
  }
  const media = currentMedia();
  const length = sourceLength();
  if (media && length > 0) {
    media.seek(Math.min(length, Math.max(0, loop?.on ? loop.a : kept)));
    updateTransport();
    if (media.playing) return;
  }
  void togglePlay(); // it says why where nothing can play yet
}

// Esc, once no popover is open: leaves focus mode, else stops.
function closeOrStop() {
  if (document.body.classList.contains("focus-mode")) return toggleFocusMode();
  stopPlayback();
}

// Android's Back, which PracticeActivity.java hands to the page first: closes what lies on top, one thing
// at a time, as Esc does (a popover, the dialog or the tuner's full screen before it, sync mode, focus
// mode), and the library too. False when nothing was open: then Back leaves the app.
window.openstandBack = () => {
  const popover = anyPopoverOpen() && [...document.querySelectorAll(":popover-open")].at(-1);
  if (popover) popover.hidePopover();
  else if ($("dialog").open) {
    if ($("dialog").dispatchEvent(new Event("cancel", { cancelable: true }))) $("dialog").close();
  } else if ($("room").hidden) roomTab(false);
  else if (syncing) finishSync();
  else if (document.body.classList.contains("focus-mode")) toggleFocusMode();
  else return false;
  return true;
};

// ← and → (Ctrl+← and Ctrl+→ on a synced YouTube or Recording): Previous and Next. On a focused
// measure the focus follows the cursor, if it moved.
function stepMeasureKey(direction, { onMeasure }) {
  if (stepBar(direction) && onMeasure) view.focusCurrentMeasure();
}

// ↑ and ↓ on a focused measure: the measure above or below; Home and End there: the first or the
// last. The focus follows the cursor; where it cannot jump (seekBar says why), focus and scroll stay.
function measureLine(direction) {
  if (!seekBar(systemNeighbour(view.regions, player.measureIndex(), direction), "near")) return;
  revealCursor(hopMotion());
  view.focusCurrentMeasure();
}
function measureEdge(direction) {
  if (!seekBar(direction < 0 ? 0 : score.measures.length - 1, direction < 0 ? "first" : "last")) return;
  revealCursor(); // a long jump: instant
  view.focusCurrentMeasure();
}

// Seconds back or on: J and L (10), and on YouTube and Recording ← and → (5) and Shift+← and Shift+→
// (1). On Sounds J and L go 10 s at the written tempo. Unsynced, Ctrl+← and Ctrl+→ come here too
// (hint "sync-score"): the first time, a toast says what Sync score changes.
function seekKey(seconds, { hint } = {}) {
  if (audioSource === "synth") {
    if (score && player.score) seekScoreBeat(player.beatAt(player.seconds(player.beat) + seconds));
    return;
  }
  if (!seekBy(seconds)) return message(noMediaText());
  if (hint === "sync-score" && !syncStepHinted) {
    syncStepHinted = true;
    message(`Sync score to step by measure with ${platformKeys("Ctrl", MAC_KEYS)} + ← / →`);
  }
}

// Shift+← and Shift+→ on Sounds: the previous or next beat, as the bar readout counts them.
function stepBeat(direction) {
  if (!score || !player.score) return;
  const beat = pulseStep(playOrderOf(score), player.beat, direction, score.totalBeats);
  if (beat !== null) seekScoreBeat(beat);
}

// , and . on Sounds: the previous or next note of the lead part, paused.
function stepNote(direction) {
  if (!score || !player.score) return;
  if (player.playing || starting) stopPlayback();
  const beat = noteStep(score.events, player.beat, direction, score.leadPartId);
  if (beat !== null) seekScoreBeat(beat);
}

// , and . on YouTube and Recording: one frame (1/30 s) back or on, paused.
function stepFrame(direction) {
  const media = currentMedia();
  if (!media || !(sourceLength() > 0)) return message(noMediaText());
  if (media.playing) stopPlayback();
  seekMediaTo(media.currentTime + direction / 30);
}

// Home and Ctrl+[: the start, or while a loop is on the loop's start; End and Ctrl+]: the end, paused.
function goStart() {
  if (audioSource === "synth") return void seekScoreBeat(0);
  if (!seekMediaTo(0)) message(noMediaText());
}
function goLoopStart() {
  const loop = currentLoop();
  if (!loop?.on) return goStart();
  if (audioSource === "synth") return void seekScoreBeat(player.bounds()[0]);
  if (!seekMediaTo(loop.a)) message(noMediaText());
}
function goEnd() {
  if (audioSource === "synth") return void seekScoreBeat(score?.totalBeats);
  if (currentMedia()?.playing) stopPlayback();
  if (!seekMediaTo(sourceLength())) message(noMediaText());
}

// 0 to 9: 0% to 90% of the piece (on Sounds of its time at the written tempo).
function jumpToPercent(percent) {
  const share = Math.max(0, Math.min(90, Number(percent) || 0)) / 100;
  if (audioSource === "synth") {
    if (score && player.score) seekScoreBeat(player.beatAt(player.seconds(score.totalBeats) * share));
    return;
  }
  if (!seekMediaTo(sourceLength() * share)) message(noMediaText());
}

// [ and ]: the key a semitone down or up (setTranspose). Without sheet music it is the audio's key,
// which some videos and players cannot change: the toast says why (keyOffText), as the Key menu is off.
function transposeBy(delta) {
  const off = scoreless ? keyOffText() : "";
  if (off) return message(off);
  void setTranspose(transposeSemitones + delta);
}

// ↑ and ↓: the volume 5% up or down. The toast says where it is: on phones its slider is in a popover.
function stepVolume(delta) {
  setVolume(+$("volume").value + delta);
  message(`Volume ${$("volume").value}%`);
}

// Ctrl+1, Ctrl+2 and Ctrl+3: Sounds, YouTube or Recording (a session without sheet music has no switch).
function chooseSource(source) {
  if (!hasScore() || source === audioSource) return;
  if (source === "synth") setSourceSynth();
  else if (source === "youtube") setSourceYouTube();
  else setSourceRecording();
}

// I: the instrument view off, or back to the view it showed last (with a score; a session has none).
function toggleInstrumentView() {
  if (!hasScore()) return;
  const select = $("inst-view");
  if (select.value !== "off") lastInstView = select.value;
  select.value = select.value === "off" ? lastInstView : "off";
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

// V: the YouTube video hidden, with its dock, giving the score the room, or shown again (with a
// score; a YouTube session's video is its stage). Hiding pauses it: Play, or V, shows it again.
function toggleVideo() {
  if (!hasScore()) return;
  if (audioSource !== "youtube") return message("Hiding the video works with YouTube.");
  if (videoHidden) return showVideo();
  videoHidden = true;
  stopPlayback();
  updateControls();
  message("Video hidden · Press V or Play to show it again");
}
function showVideo() {
  if (!videoHidden) return;
  videoHidden = false;
  updateControls();
}

// /: the library, with its search field ready to type in.
function searchLibrary() {
  roomTab(true);
  $("library-search").focus({ preventScroll: true });
  $("library-search").select();
}

// Y: find a YouTube recording. With a score, YouTube's search for it (on YouTube: the dock's Search);
// in a YouTube session another video for it; in a Recording session Find on YouTube, as the library's.
// From Sounds or a Recording the score switches to YouTube for the search; closed without a choice
// (Esc, ✕), the search gives the score back to the source it came from.
function findYouTubeRecording() {
  if (!hasScore()) return audioSource === "youtube" ? showYouTubePicker() : findOnYouTube("");
  const back = audioSource === "youtube" ? null : audioSource;
  if (back) setSourceYouTube();
  showYouTubePicker();
  const picker = $("dialog-content").querySelector(".yt-picker");
  if (!back || !picker) return;
  $("dialog").addEventListener(
    "close",
    () => {
      // A video chosen (its row marks the picker), or another dialog in its place: YouTube stays.
      if (picker.dataset.picked || !$("dialog-content").contains(picker)) return;
      if (audioSource === "youtube") chooseSource(back);
    },
    { once: true },
  );
}

// ? and F1, and the Practice guide's "Keyboard shortcuts": the sheet of keys, what does not work on
// the source that plays marked. Esc closes it; the dialog gives the focus back where it was. From
// inside a popover, which the dialog closes, that is the popover's button (dialog()).
function showShortcuts() {
  const sheet = buildShortcutSheet(keysContext());
  dialog("Keyboard shortcuts", sheet);
  sheet.focus({ preventScroll: true }); // the arrow keys and Page Down scroll it
}

// The button that opened the popover an element is in (its popovertarget, or the trainer panel's
// opener), when one is on screen; else null.
function popoverOpener(element) {
  const pop = element?.closest?.("[popover]");
  if (!pop?.id || !popoverIsOpen(pop)) return null;
  const shown = (el) => Boolean(el) && el.getClientRects().length > 0;
  const buttons = [...document.querySelectorAll(`[popovertarget="${CSS.escape(pop.id)}"]`)];
  if (pop === trainerPop) buttons.unshift(trainerOpener, $("speed-presets-btn"));
  return buttons.find(shown) || null;
}

// The controls name their keys in their tooltips and aria-keyshortcuts (src/practice/ui/key-hints.js),
// for the source that plays (updateControls refreshes them) and the top bar (Open is New song on phones).
attachKeyHints(document, keysContext);
phoneTopBar.addEventListener("change", refreshKeyHints);

window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => {
  e.preventDefault();
  if (e.dataTransfer.files.length) openFile(e.dataTransfer.files[0]);
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden && (player.playing || starting)) {
    starting = false;
    player.pause();
    updateTransport();
  }
});
// The Recording pauses in the background too, as Sounds does.
document.addEventListener("visibilitychange", () => {
  if (document.hidden && recordingMedia?.playing) {
    recordingMedia.pause();
    updateTransport();
  }
});

new ResizeObserver(drawWave).observe($("waveform"));
// The toast floats just above the deck, whatever its height, and above a YouTube player docked
// under the score (style.css reads --deck-h, --inst-h and --yt-h; a hidden dock measures 0).
{
  const heightVars = new Map([
    [document.querySelector(".practice-deck"), "--deck-h"],
    [$("instrument-dock"), "--inst-h"],
    [$("youtube-dock"), "--yt-h"],
    [$("recording-dock"), "--rec-h"],
  ]);
  const observer = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const height = entry.borderBoxSize?.[0]?.blockSize ?? entry.target.offsetHeight;
      document.documentElement.style.setProperty(heightVars.get(entry.target), `${Math.round(height)}px`);
    }
  });
  for (const element of heightVars.keys()) observer.observe(element);
}

let volume = 75;
try {
  const stored = localStorage.getItem("openstand-volume");
  if (stored !== null && Number.isFinite(+stored)) volume = +stored;
  // A view this build doesn't have (stored by another version) falls back to the default.
  const storedView = knownViewMode(localStorage.getItem("openstand-inst-view"));
  $("inst-view").value = storedView;
  if ($("inst-view").value !== storedView) $("inst-view").value = "off";
  visualizer.setMode($("inst-view").value);
} catch {}
setVolume(volume);
const startTicket = sessionTicket; // a file opened while the demo is drawn ("Open with") wins
await loadScore(demoScore, "demo", demoXml, "Aegean Morning");
restoreOnStart(startTicket);
void loadBundledCatalog().then((catalog) => {
  bundledCatalog = catalog;
});
window.openstand?.onFile((name, bytes) => openFile(new File([bytes], name)));
