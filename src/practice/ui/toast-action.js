// A message with one action in the toast (#toast, the app's role="status" live region): "Playing along
// with <title>" and its "Open without sheet music instead". main.js's message() shows it
// and replaces it with the next message. The toast lets clicks through to the score (style.css): only
// the button takes them. Such a message stays `duration` ms, and for as long as the pointer is on its
// button or the button has the keyboard focus; Escape there dismisses it. The button is the page's
// last Tab stop: each Tab pressed while it shows gives it `duration` ms again, so it waits for
// someone Tabbing to it, and its time does not run out while the page is hidden.
//
//   const shown = showToastAction(toast, { text, label, onAction, onClose });
//   shown.close();   // gone at once (onClose(hadFocus) runs)

export const TOAST_ACTION_MS = 10000;

export function showToastAction(toast, { text, label, onAction, onClose, duration = TOAST_ACTION_MS }) {
  const words = document.createElement("span");
  words.className = "toast-text";
  words.textContent = text;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "toast-action";
  button.textContent = label;
  // The region reads the message and its action as two sentences ("Playing along with Aegean Morning.
  // Open without sheet music instead"): a full stop that only screen readers get, then a space.
  const stop = document.createElement("span");
  stop.className = "openstand-vh"; // visually hidden (foundation.css)
  stop.textContent = /[.!?…:]$/.test(String(text).trim()) ? "" : ".";
  toast.replaceChildren(words, stop, " ", button);

  let timer = 0;
  let held = false;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    document.removeEventListener("keydown", onTab, true);
    document.removeEventListener("visibilitychange", onVisible);
    const hadFocus = toast.contains(document.activeElement);
    // A message that replaced this one is not taken away with it.
    if (button.isConnected) toast.replaceChildren();
    onClose?.(hadFocus);
  };
  const arm = (ms) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      // A hidden page keeps it until it is shown again (onVisible).
      if (!held && !document.hidden) close();
    }, ms);
  };
  const onTab = (event) => {
    if (event.key === "Tab" && !held) arm(duration);
  };
  const onVisible = () => {
    if (!document.hidden && !held) arm(duration);
  };
  document.addEventListener("keydown", onTab, true);
  document.addEventListener("visibilitychange", onVisible);
  const hold = () => {
    held = true;
    clearTimeout(timer);
  };
  // Let go of: a little longer to read it again before it goes.
  const release = () => {
    held = button.matches(":hover") || document.activeElement === button;
    if (!held) arm(3000);
  };
  button.addEventListener("pointerenter", hold);
  button.addEventListener("pointerleave", release);
  button.addEventListener("focus", hold);
  button.addEventListener("blur", release);
  button.addEventListener("click", () => {
    close();
    onAction?.();
  });
  button.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation(); // not the app's Escape (leaving focus mode)
    close();
  });
  arm(duration);
  return { close, button, isOpen: () => !closed };
}
