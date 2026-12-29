// E2E runs: Electron's windows stay hidden and silent. Loaded in Electron's main process before the
// app's desktop/main.mjs, by the app folder tests/e2e/hidden-launch.mjs writes. Every window opens
// without being shown, is then shown inactive far off-screen without a taskbar button (so page
// screenshots still work but nothing appears on the desktop), and has its audio muted.
import { app, BrowserWindow, nativeTheme } from "electron";

// An off-screen window must still paint and run its timers.
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
app.commandLine.appendSwitch("disable-renderer-backgrounding");
// The tuner listens as soon as it opens: runs hear Chromium's fake microphone (its beep, or the WAV a
// suite passes with --use-file-for-fake-audio-capture), never this computer's.
app.commandLine.appendSwitch("use-fake-device-for-media-stream");

// BrowserWindow reads options.show: an options object without its own "show" (the app's) reads
// false here, so the window starts hidden. Assigning show anywhere still works as usual.
Object.defineProperty(Object.prototype, "show", {
  configurable: true,
  get() {
    return false;
  },
  set(value) {
    Object.defineProperty(this, "show", { value, writable: true, configurable: true, enumerable: true });
  },
});

// Off-screen, Windows sizes the window's frame differently: setContentSize(1440, 900) gives a page
// of 1455×938. The window is resized until the page has the size asked for.
const setContentSize = BrowserWindow.prototype.setContentSize;
BrowserWindow.prototype.setContentSize = function (width, height, ...rest) {
  setContentSize.call(this, width, height, ...rest);
  for (let i = 0; i < 4; i++) {
    const [contentWidth, contentHeight] = this.getContentSize();
    if (contentWidth === width && contentHeight === height) break;
    const [windowWidth, windowHeight] = this.getSize();
    this.setSize(windowWidth + width - contentWidth, windowHeight + height - contentHeight);
  }
};

app.on("browser-window-created", (_event, win) => {
  win.webContents.setAudioMuted(true);
  win.setSkipTaskbar(true);
  win.setPosition(-12000, -12000);
  win.showInactive();
  win.on("show", () => win.setPosition(-12000, -12000));
  // The look the window opened in, before its page has loaded (look.e2e.mjs).
  setImmediate(() => {
    if (!win.isDestroyed()) globalThis.openedWith = { look: nativeTheme.themeSource, background: win.getBackgroundColor().toLowerCase() };
  });
});
