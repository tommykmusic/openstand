import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeTheme,
  net,
  protocol,
  session,
  shell,
} from "electron";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
} from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readFile, stat, writeFile } from "node:fs/promises";
import { installYouTubePitch } from "./youtube-pitch.mjs";
import { createLinksProxy, newApiToken, opensExternally } from "./links-proxy.mjs";
import { fileArgument, openProblem, problemTitle } from "./open-file.mjs";
import { BACKGROUND, LOOKS, readLook, saveLook } from "./look.mjs";

const appDir = dirname(dirname(fileURLToPath(import.meta.url)));
const assets = join(appDir, "dist");
const origin = "openstand://practice";
protocol.registerSchemesAsPrivileged([
  {
    scheme: "openstand",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);
app.setName("OpenStand");
app.setAppUserModelId("io.github.tommykmusic.openstand");
let win,
  ready = false;
// The /api/ routes answer only requests with this launch's token, which only OpenStand's own page
// gets (the "api-token" IPC below): see desktop/links-proxy.mjs.
const apiToken = newApiToken();
const links = createLinksProxy({ net, token: apiToken });
let queued = scoreArgument(process.argv);
// A score, or an audio file that opens as a recording (desktop/open-file.mjs).
function scoreArgument(argv) {
  return fileArgument(argv);
}
async function deliver() {
  if (!queued || !ready || !win) return;
  const path = queued;
  queued = null;
  try {
    const info = await stat(path);
    const problem = openProblem(path, { size: info.size, isFile: info.isFile() });
    if (problem) throw new Error(problem);
    win.webContents.send("score-opened", basename(path), await readFile(path));
  } catch (error) {
    dialog.showErrorBox(problemTitle(path), error.message);
  }
}
// YouTube's results page for the in-app search (parsed by the page). The status passes through
// (429 when YouTube rate-limits), and X-YouTube-Final-Host names the host that answered after
// redirects (consent.youtube.com when YouTube asks European visitors for cookie consent).
// net.request rather than net.fetch: net.fetch's Response has no URL, so redirects can't be seen,
// and with the session's cookie jar it replaces the Cookie header below with YouTube's own
// cookies after the first search (pinning one results layout to this install). With
// credentials "omit", net.request sends exactly these headers and keeps no cookies.
function youtubeSearch(url) {
  const q = (url.searchParams.get("q") || "").trim();
  if (!q) return new Response("", { status: 400 });
  return new Promise((resolvePage) => {
    let finalUrl =
      "https://www.youtube.com/results?search_query=" +
      encodeURIComponent(q) +
      "&hl=el";
    let timer;
    const done = (response) => {
      clearTimeout(timer);
      resolvePage(response);
    };
    const fail = () => done(new Response("", { status: 502 }));
    const request = net.request({
      url: finalUrl,
      redirect: "manual",
      credentials: "omit",
    });
    request.setHeader("Accept-Language", "el,en;q=0.9");
    // Without a consent cookie, YouTube answers European visitors with its consent page.
    request.setHeader("Cookie", "SOCS=CAI");
    request.setHeader(
      "User-Agent",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
    );
    request.on("redirect", (_status, _method, redirectUrl) => {
      finalUrl = redirectUrl;
      request.followRedirect();
    });
    request.on("response", (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("error", fail);
      response.on("end", () => {
        try {
          done(
            new Response(Buffer.concat(chunks), {
              status: response.statusCode,
              headers: {
                "Content-Type": "text/html; charset=utf-8",
                "Cache-Control": "no-store",
                "X-YouTube-Final-Host": new URL(finalUrl).hostname,
              },
            }),
          );
        } catch {
          fail();
        }
      });
    });
    request.on("error", fail);
    timer = setTimeout(() => {
      request.abort();
      fail();
    }, 15000);
    request.end();
  });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", (_event, argv) => {
    queued = scoreArgument(argv) || queued;
    if (win?.isMinimized()) win.restore();
    win?.focus();
    void deliver();
  });
  app.whenReady().then(async () => {
    protocol.handle("openstand", async (request) => {
      const url = new URL(request.url);
      if (url.host !== "practice" || request.method !== "GET")
        return new Response(null, { status: 403 });
      const api = links.route(url, { "/api/youtube-search": youtubeSearch }, request.signal);
      if (api) return api;
      let pathname;
      try {
        pathname =
          decodeURIComponent(url.pathname).replace(/^[/\\]+/, "") ||
          "index.html";
      } catch {
        return new Response(null, { status: 400 }); // a malformed %-escape
      }
      const path = resolve(assets, pathname);
      const rel = relative(assets, path);
      if (rel.startsWith("..") || isAbsolute(rel))
        return new Response(null, { status: 403 });
      return net.fetch(pathToFileURL(path).href);
    });

    // Fullscreen for the YouTube player's fullscreen button. The microphone solely for the built-in
    // instrument tuner on OpenStand's own page: embedded YouTube frames never get it, nor a camera.
    // Everything else is refused.
    session.defaultSession.setPermissionRequestHandler(
      (_contents, permission, callback, details = {}) => {
        if (permission === "fullscreen") return callback(true);
        const fromApp =
          details.isMainFrame === true &&
          String(details.requestingUrl || "").startsWith(origin + "/");
        const types = details.mediaTypes || [];
        const audioOnly =
          types.length > 0 && types.every((type) => type === "audio");
        callback(permission === "media" && fromApp && audioOnly);
      },
    );
    // The same answers for permission checks (navigator.permissions.query and friends), which
    // otherwise report every permission as granted. Electron passes the origin with a trailing
    // slash ("openstand://practice/").
    session.defaultSession.setPermissionCheckHandler(
      (_contents, permission, requestingOrigin, details = {}) =>
        permission === "fullscreen" ||
        (permission === "media" &&
          (requestingOrigin === origin + "/" || requestingOrigin === origin) &&
          details.isMainFrame !== false &&
          details.mediaType !== "video"),
    );

    // YouTube's embedded player refuses to play (error 153) unless the embed page is requested
    // with an HTTPS Referer identifying the embedding app, and openstand:// pages send none. Only
    // that request needs one: the player's own requests carry the embed's origin.
    session.defaultSession.webRequest.onBeforeSendHeaders(
      {
        urls: [
          "https://www.youtube-nocookie.com/embed/*",
          "https://www.youtube.com/embed/*",
        ],
      },
      (details, callback) => {
        if (details.resourceType === "subFrame")
          details.requestHeaders["Referer"] = "https://io.github.tommykmusic.openstand/";
        callback({ requestHeaders: details.requestHeaders });
      },
    );

    // Dark, light, or as Windows is set (Settings in the page, src/look.js). This colours what the page
    // cannot, the title bar and the menus, and is what prefers-color-scheme says in the page.
    const lookFile = join(app.getPath("userData"), "look.txt");
    nativeTheme.themeSource = readLook(lookFile);
    const background = () => BACKGROUND[nativeTheme.shouldUseDarkColors ? "dark" : "light"];
    let whitePaper = 0; // print jobs that want a white window meanwhile (onWhitePaper)

    win = new BrowserWindow({
      title: "OpenStand",
      width: 1440,
      height: 940,
      minWidth: 450,
      minHeight: 500,
      backgroundColor: background(),
      autoHideMenuBar: true,
      icon: join(appDir, "dist", process.platform === "win32" ? "openstand.ico" : "openstand.png"),
      webPreferences: {
        preload: join(appDir, "desktop", "preload.cjs"),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    win.removeMenu();
    // YouTube pages (the dock's "Open on YouTube") open in the system browser.
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (opensExternally(url)) void shell.openExternal(url);
      return { action: "deny" };
    });
    win.webContents.on("will-navigate", (e, url) => {
      if (url !== origin + "/index.html") e.preventDefault();
    });
    win.webContents.on("will-attach-webview", (e) => e.preventDefault());
    // Key change for YouTube videos: see desktop/youtube-pitch.mjs.
    installYouTubePitch(win.webContents, assets, ipcMain);

    ipcMain.on("reader-ready", (event) => {
      if (
        event.senderFrame !== win?.webContents.mainFrame ||
        event.senderFrame.url !== origin + "/index.html"
      )
        return;
      ready = true;
      void deliver();
    });

    const fromApp = (event) =>
      Boolean(win) &&
      event.senderFrame === win.webContents.mainFrame &&
      event.senderFrame.url === origin + "/index.html";

    // The look, from the page: when it is chosen in Settings, and as the page starts.
    ipcMain.on("look", (event, look) => {
      if (!fromApp(event) || !LOOKS.includes(look) || look === nativeTheme.themeSource) return;
      nativeTheme.themeSource = look;
      saveLook(lookFile, look);
    });
    // Also when Windows itself turns dark or light, on System.
    nativeTheme.on("updated", () => {
      if (!whitePaper && win && !win.isDestroyed()) win.setBackgroundColor(background());
    });

    // The token for the /api/ routes, for OpenStand's own page only.
    ipcMain.handle("api-token", (event) => (fromApp(event) ? apiToken : ""));

    // Paper for PDFs: US Letter in the regions that use it, A4 elsewhere (Windows: Settings > Region).
    const LETTER_REGIONS = ["US", "CA", "MX", "PH", "CL", "CO", "VE", "PR"];
    const regionPaper = () =>
      LETTER_REGIONS.includes(app.getLocaleCountryCode()) ? "Letter" : "A4";
    ipcMain.handle("paper-size", (event) => (fromApp(event) ? regionPaper() : "A4"));

    // The window's background colour can be painted behind printed pages: print on white.
    async function onWhitePaper(task) {
      whitePaper++;
      win.setBackgroundColor("#ffffff");
      try {
        return await task();
      } finally {
        whitePaper--;
        if (!whitePaper && win && !win.isDestroyed()) win.setBackgroundColor(background());
      }
    }

    const writeError = (error) =>
      ["EBUSY", "EPERM", "EACCES"].includes(error?.code)
        ? "The file is open in another program or is read-only. Close it, or save under another name."
        : error?.code === "ENOENT"
          ? "That folder is no longer there. Choose another folder."
          : error?.code === "ENOSPC"
            ? "The disk is full."
            : String(error?.message || error || "The PDF could not be written.");

    // paper: "A4" or "Letter" from the Save as PDF dialog (else the region's usual size). The page
    // prints only the prepared print copy; its CSS sets 10 mm margins, which win over these.
    ipcMain.handle("save-pdf", async (event, defaultName, paper) => {
      if (!fromApp(event)) return { saved: false };
      const safeBase =
        String(defaultName || "Score")
          .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
          .trim()
          .slice(0, 120) || "Score";
      try {
        const { canceled, filePath } = await dialog.showSaveDialog(win, {
          title: "Save score as PDF",
          defaultPath: join(app.getPath("documents"), `${safeBase}.pdf`),
          filters: [{ name: "PDF Document", extensions: ["pdf"] }],
        });
        if (canceled || !filePath) return { saved: false };
        const pdfBytes = await win.webContents.printToPDF({
          pageSize: paper === "A4" || paper === "Letter" ? paper : regionPaper(),
          // No backgrounds: the window's background colour would fill the page margins.
          printBackground: false,
          margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 },
        });
        await writeFile(filePath, pdfBytes);
        return { saved: true, filePath };
      } catch (error) {
        return { saved: false, error: writeError(error) };
      }
    });

    // Resolves when the system print dialog is done: { printed, failureReason } ("cancelled" when
    // the user closed it).
    ipcMain.handle("print-score", async (event) => {
      if (!fromApp(event)) return { printed: false };
      return onWhitePaper(
        () =>
          new Promise((resolvePrint) => {
            try {
              win.webContents.print(
                { printBackground: false },
                (printed, failureReason) =>
                  resolvePrint({ printed, failureReason: failureReason || "" }),
              );
            } catch (error) {
              resolvePrint({ printed: false, failureReason: String(error?.message || error) });
            }
          }),
      );
    });

    await win.loadURL(origin + "/index.html");
    app.on("window-all-closed", () => app.quit());
  });
}
