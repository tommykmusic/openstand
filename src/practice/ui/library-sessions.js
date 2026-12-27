// Library > Recordings: the recent sessions without sheet music, newest first, as rows
// like the scores' (.library-row, data-key = the session's key). main.js lists them (renderLibrary)
// and opens the one chosen (openRecentSession).
import { sessionDetail, sessionTitle } from "../scoreless.js";

// A row for a recent session. kept: whether a recording's file is kept on this device (a YouTube
// video needs nothing kept). current: it is the session open now.
export function buildSessionRow(entry, { icon, kept = true, current = false, onOpen }) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "library-row session-row" + (current ? " current" : "");
  button.dataset.key = entry.key;
  button.dataset.kind = entry.kind;
  if (current) button.setAttribute("aria-current", "true");
  button.innerHTML =
    `<span class="library-cover">${icon(entry.kind === "youtube" ? "Video" : "FileVolume2", 20)}</span>` +
    '<span class="library-copy"><strong></strong><small></small></span>' +
    icon("ChevronRight", 16);
  button.querySelector("strong").textContent = sessionTitle(entry);
  const detail = sessionDetail(entry);
  button.querySelector("small").textContent =
    entry.kind === "recording" && !kept ? `${detail} · Not kept on this device` : detail;
  button.addEventListener("click", () => onOpen?.(entry));
  return button;
}

// The words a recent session is found by: its title, the file's name or the video's channel.
export const sessionSearchText = (entry) =>
  [sessionTitle(entry), entry.kind === "recording" ? entry.name : entry.channel].filter(Boolean).join(" ");
