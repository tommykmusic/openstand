const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("openstand", {
  onFile(callback) {
    ipcRenderer.on("score-opened", (_event, name, bytes) =>
      callback(name, bytes),
    );
    ipcRenderer.send("reader-ready");
  },
  // paper: "A4" or "Letter". Resolves { saved, filePath } or { saved: false, error }.
  savePdf(defaultName, paper) {
    return ipcRenderer.invoke("save-pdf", defaultName, paper);
  },
  // Resolves { printed, failureReason } once the system print dialog is done.
  printScore() {
    return ipcRenderer.invoke("print-score");
  },
  // "A4" or "Letter": the paper usual in this computer's region.
  paperSize() {
    return ipcRenderer.invoke("paper-size");
  },
  // Key change for YouTube (desktop/youtube-pitch.mjs): while on, the main process puts its controller into
  // each new YouTube player; while off, or until the page has said, it puts nothing there.
  setYouTubeKeyChange(on) {
    ipcRenderer.send("youtube-key-change", on === true);
  },
  // "system", "light" or "dark", chosen in Settings (src/look.js), for the title bar and the window.
  setLook(look) {
    ipcRenderer.send("look", look);
  },
  // This launch's token for the app's /api/ routes (desktop/links-proxy.mjs): "" for anything but
  // OpenStand's own page.
  apiToken() {
    return ipcRenderer.invoke("api-token");
  },
});
