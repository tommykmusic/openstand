// The app's look, dark or light, and the choice behind it in Settings: Dark, Light, or System, which
// follows the computer's or tablet's own setting and changes with it.
//
// <html data-look> holds the look that shows: the stylesheets' light-dark() colours go by it (style.css),
// and onChange tells what is drawn on canvases (the waveforms). The choice is kept in the page. The app
// around the page is told too, for what the page cannot colour: on Windows the title bar, and the window
// before its page has loaded (desktop/look.mjs); on Android the system bars, the launch screen and
// Android's own dialogs (PracticeActivity.java).

export const LOOK_KEY = "openstand-look"; // nothing saved: System
export const LOOKS = ["system", "light", "dark"];
const BACKGROUND = { light: "#f9f8f6", dark: "#222831" }; // --bg in style.css

export function createLook(win = window) {
  const root = win.document.documentElement;
  const systemIsDark = win.matchMedia("(prefers-color-scheme: dark)");
  // On Android the app says what the tablet's look is: a WebView takes prefers-color-scheme from the app's
  // theme, and nothing promises that an open page hears of a change.
  const android = typeof win.openstandAndroid?.systemLook === "function" ? win.openstandAndroid : null;
  const listeners = new Set();
  let choice = "system";
  let shown = "";
  try {
    const saved = win.localStorage.getItem(LOOK_KEY);
    if (LOOKS.includes(saved)) choice = saved;
  } catch {}

  const systemLook = () => {
    if (android) return android.systemLook() === "light" ? "light" : "dark";
    return systemIsDark.matches ? "dark" : "light";
  };

  function show() {
    const next = choice === "system" ? systemLook() : choice;
    if (next === shown) return;
    shown = next;
    root.dataset.look = next;
    win.document.querySelector('meta[name="theme-color"]')?.setAttribute("content", BACKGROUND[next]);
    for (const listener of [...listeners]) listener(next);
  }

  function tellApp() {
    if (android) android.setLook(choice, win.__openstandBridgeToken || "");
    else win.openstand?.setLook?.(choice);
  }

  // Going back to System from Light or Dark, both apps still report the look that was forced for a
  // moment, then the system's own: these bring it.
  systemIsDark.addEventListener("change", show);
  win.addEventListener("openstand-system-look", show);
  // Android takes a choice only with the page's token, which comes when the page has loaded: what was
  // chosen before that, or saved without the app hearing of it, is told then.
  win.addEventListener("openstand-bridge-ready", tellApp);
  // Chosen in another copy of the app: on Android, a file opened from the Files app starts a second one.
  win.addEventListener("storage", (event) => {
    if (event.key !== LOOK_KEY) return;
    choice = LOOKS.includes(event.newValue) ? event.newValue : "system";
    tellApp();
    shown = ""; // the listeners hear of it even if the same look goes on: an open Settings ticks the choice
    show();
  });
  show();
  tellApp();

  return {
    // What is chosen in Settings: "system", "light" or "dark".
    get choice() {
      return choice;
    },
    // What shows: "light" or "dark".
    get shown() {
      return shown;
    },
    choose(next) {
      if (!LOOKS.includes(next) || next === choice) return;
      choice = next;
      try {
        if (next === "system") win.localStorage.removeItem(LOOK_KEY);
        else win.localStorage.setItem(LOOK_KEY, next);
      } catch {}
      tellApp();
      show();
    },
    // listener(shown) on every change of the look that shows, and of the choice in another copy of the
    // app. Returns a function that ends it.
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
