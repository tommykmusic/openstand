// The Recording dock (#recording-dock, where the YouTube dock is): the file that plays, its loading
// progress, errors and notes, and the button that chooses a file. It keeps no app state: main.js
// passes the dock's state to render() (fields: src/practice/recording-status.js) and hears the
// button through onPick. Room is left in .rec-actions for Sync score.
import { recordingDockText } from "../recording-status.js";

export function createRecordingDock(section, { icon, onPick }) {
  section.dataset.state = "empty";
  section.innerHTML =
    `<span class="rec-badge" aria-hidden="true">${icon("FileVolume2", 13)}<span class="rec-badge-label">Recording</span></span>` +
    `<div class="rec-info">` +
    `<strong id="rec-title" class="rec-title"></strong>` +
    `<span id="rec-status" class="rec-sub"></span>` +
    `<progress id="rec-progress" class="rec-progress" max="100" value="0" aria-label="Loading the recording" hidden></progress>` +
    `</div>` +
    `<div class="rec-actions">` +
    `<button type="button" id="rec-pick" class="tool-pill rec-pick">${icon("FolderOpen", 15)}<span class="rec-pick-label"></span></button>` +
    `</div>`;
  const $ = (selector) => section.querySelector(selector);
  const title = $("#rec-title");
  const status = $("#rec-status");
  const progress = $("#rec-progress");
  const pick = $("#rec-pick");
  const pickLabel = $(".rec-pick-label");
  pick.addEventListener("click", () => onPick?.());

  const set = (node, value) => {
    if (node.textContent !== value) node.textContent = value;
  };

  return {
    element: section,
    // state: see recording-status.js. Returns the words drawn, for tests and the caller.
    render(state) {
      const words = recordingDockText(state);
      section.dataset.state = words.phase;
      set(title, words.title);
      set(status, words.status);
      // Both lines ellipsize on small screens: hovering shows them in full.
      title.title = words.title;
      status.title = words.status;
      progress.hidden = words.percent === null;
      if (words.percent !== null) progress.value = words.percent;
      set(pickLabel, words.pick);
      // The label hides on phones (the icon stays): the name stays on the button.
      const name = words.primary ? words.pick : "Choose another audio file";
      if (pick.getAttribute("aria-label") !== name) pick.setAttribute("aria-label", name);
      pick.title = name;
      pick.classList.toggle("primary-pill", words.primary);
      return words;
    },
  };
}
