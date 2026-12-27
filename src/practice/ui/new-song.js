// "Practice a new song": one place to start on a song. A
// score from the library, a score file, an audio file, a YouTube search, or a pasted link
// (src/practice/links.js decides what a link does: a YouTube video or a direct audio file opens,
// any other link gets one line saying OpenStand can't open its audio). The chooser holds no app
// state: main.js passes the actions that do the work.
//
//   createNewSongChooser(actions, options) → { element, cancel() }
//   actions: { openLibrary(), importScore(), openAudioFile(), searchYouTube(query),
//              openYouTube(videoId, start), openAudioBlob(blob, name, sourceUrl) }
//   options: { native } (default: net.js nativeLinksAvailable()), and downloadAudio in place of
//     net.js's (tests).
//   cancel() stops a download that is running; main.js calls it when the dialog closes.
import { icon } from "../../layout.js";
import { downloadProgressText, linkPlan } from "../links.js";
import { downloadAudio, linkErrorText, nativeLinksAvailable } from "../net.js";

const CHOICES = [
  ["openLibrary", "library", "LibraryBig", "Choose from the library", "Built-in and saved scores"],
  ["importScore", "score", "FileMusic", "Import a score", "Sibelius or MusicXML file"],
  ["openAudioFile", "audio", "AudioLines", "Open an audio file", "MP3, WAV, FLAC or another recording"],
];

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

// A labelled field with its button, in the YouTube picker's search row.
function field(id, label, button, primary, inputAttributes) {
  const form = make("form", "new-song-field");
  form.noValidate = true;
  const caption = make("label", "", label);
  caption.htmlFor = id;
  const row = make("div", "yt-search-row");
  const input = make("input");
  input.id = id;
  input.autocomplete = "off";
  for (const [name, value] of Object.entries(inputAttributes)) input.setAttribute(name, value);
  const submit = make("button", "tool-pill" + (primary ? " primary-pill" : ""), button);
  submit.type = "submit";
  row.append(input, submit);
  form.append(caption, row);
  return { form, input, submit };
}

export function createNewSongChooser(actions, options = {}) {
  const native = options.native ?? nativeLinksAvailable();
  const download = options.downloadAudio || downloadAudio;
  const element = make("div", "new-song");

  const choices = make("div", "new-song-choices");
  for (const [action, key, symbol, title, detail] of CHOICES) {
    const choice = make("button", "new-song-choice");
    choice.type = "button";
    choice.dataset.choice = key;
    choice.innerHTML = `<span class="new-song-icon">${icon(symbol, 20)}</span><span class="new-song-copy"><strong></strong><small></small></span>${icon("ChevronRight", 16)}`;
    const name = choice.querySelector("strong");
    const why = choice.querySelector("small");
    name.textContent = title;
    name.id = `new-song-${key}-name`;
    why.textContent = detail;
    why.id = `new-song-${key}-detail`;
    choice.setAttribute("aria-labelledby", name.id);
    choice.setAttribute("aria-describedby", why.id);
    choice.onclick = () => run(actions[action]);
    choices.append(choice);
  }

  // A text field with the search key, not type=search: Esc in that clears the words first, here it
  // closes the dialog at once, as in the link field.
  const search = field("new-song-search", "Search YouTube", "Search", true, {
    type: "text",
    inputmode: "search",
    placeholder: "Song title or artist",
    enterkeyhint: "search",
  });
  const link = field("new-song-link", "Paste a link", "Open", false, {
    type: "text",
    inputmode: "url",
    placeholder: "YouTube video or MP3 file",
    enterkeyhint: "go",
    autocapitalize: "off",
    autocorrect: "off",
    spellcheck: "false",
  });

  // The download's progress, with Cancel.
  const progress = make("div", "new-song-progress");
  progress.id = "new-song-progress";
  progress.hidden = true;
  const bar = make("progress");
  const progressText = make("span", "", "Downloading…");
  progressText.id = "new-song-progress-text";
  bar.setAttribute("aria-labelledby", progressText.id);
  const cancelButton = make("button", "secondary-button", "Cancel");
  cancelButton.type = "button";
  cancelButton.setAttribute("aria-label", "Cancel the download");
  cancelButton.onclick = () => {
    stop();
    say(linkErrorText("aborted"), "info");
    link.input.focus();
  };
  progress.append(bar, progressText, cancelButton);

  const status = make("p", "new-song-status");
  status.id = "new-song-status";
  status.setAttribute("role", "status");

  element.append(choices, search.form, link.form, progress, status);

  // ── Running work: one download at a time ──
  let ticket = 0;
  let controller = null;
  const current = (mine) => mine === ticket && element.isConnected;
  function stop() {
    ticket++;
    controller?.abort();
    controller = null;
    progress.hidden = true;
    element.removeAttribute("aria-busy");
  }
  function begin() {
    stop();
    controller = new AbortController();
    element.setAttribute("aria-busy", "true");
    return { mine: ticket, signal: controller.signal };
  }
  // An action of the app's: whatever runs here stops first.
  function run(action, ...args) {
    stop();
    say("");
    action?.(...args);
  }

  function say(text, tone = "info") {
    status.textContent = text;
    status.classList.toggle("error", Boolean(text) && tone === "error");
    if (text) status.scrollIntoView?.({ block: "nearest" });
  }

  function showProgress({ received = 0, total = 0 } = {}) {
    progress.hidden = false;
    if (total > 0) {
      bar.max = total;
      bar.value = Math.min(received, total);
    } else bar.removeAttribute("value"); // size unknown: an indeterminate bar
    progressText.textContent = downloadProgressText(received, total);
  }

  async function downloadSong(plan) {
    const { mine, signal } = begin();
    say("");
    showProgress();
    try {
      const file = await download(plan.url, {
        signal,
        onProgress: (step) => {
          if (!element.isConnected) stop(); // the dialog shows something else now
          else if (mine === ticket) showProgress(step);
        },
      });
      if (!current(mine)) return;
      stop();
      run(actions.openAudioBlob, file.blob, file.name, plan.url);
    } catch (error) {
      if (!current(mine)) return;
      stop();
      say(error?.message || linkErrorText(error?.code), error?.code === "aborted" ? "info" : "error");
    }
  }

  function follow(plan) {
    switch (plan.action) {
      case "youtube":
        return run(actions.openYouTube, plan.videoId, plan.start);
      case "search":
        return run(actions.searchYouTube, plan.query);
      case "download":
        return void downloadSong(plan);
      default: {
        // Only words: a download that runs goes on.
        say(plan.text, plan.tone);
        const target = plan.focus === "search" ? search.input : link.input;
        // A link OpenStand can't open hands over to an empty Search YouTube field:
        // nothing from the link, and no words left from before, are searched.
        if (target === search.input) search.input.value = "";
        target.focus();
        if (target === link.input) target.select();
      }
    }
  }

  search.form.onsubmit = (event) => {
    event.preventDefault();
    const words = search.input.value.replace(/\s+/g, " ").trim();
    if (!words) {
      say("Type a song title or artist.", "error"); // a download that runs goes on
      return search.input.focus();
    }
    // A link typed or pasted here works as it does under Paste a link.
    follow(linkPlan(words, { native }));
  };
  link.form.onsubmit = (event) => {
    event.preventDefault();
    follow(linkPlan(link.input.value, { native }));
  };

  // With the on-screen keyboard up the dialog is short: keep the field being typed in on screen.
  const keepInView = () => {
    if (!element.isConnected) return globalThis.visualViewport?.removeEventListener("resize", keepInView);
    const active = document.activeElement;
    if (active?.matches?.("input") && element.contains(active)) active.closest("form").scrollIntoView({ block: "nearest" });
  };
  for (const input of [search.input, link.input]) input.addEventListener("focus", () => requestAnimationFrame(keepInView));
  globalThis.visualViewport?.addEventListener("resize", keepInView);

  return {
    element,
    cancel() {
      stop();
      globalThis.visualViewport?.removeEventListener("resize", keepInView);
    },
  };
}

// The library's no-results state: the same words, searched on YouTube.
export function youTubeSearchOffer(words, onSearch) {
  const button = make("button", "secondary-button library-youtube-offer");
  button.type = "button";
  button.id = "library-youtube-offer";
  button.innerHTML = icon("Search", 15);
  button.append(make("span", "", `Search YouTube for “${words}”`));
  button.onclick = () => onSearch(words);
  return button;
}
