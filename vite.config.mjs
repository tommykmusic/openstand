import { defineConfig } from "vite";
import { readFile } from "node:fs/promises";

// The npm packages in the app, for their notices. OpenSheetMusicDisplay's file holds those from vexflow to
// setimmediate.
const distributions = [
  "opensheetmusicdisplay",
  "vexflow",
  "jszip",
  "loglevel",
  "typescript-collections",
  "pako",
  "lie",
  "immediate",
  "setimmediate",
  "fflate",
  "lucide",
  "@fontsource-variable/manrope",
  "signalsmith-stretch",
];

// signalsmith-stretch ships no licence file (its package.json says MIT, by Geraint Luff). Its notice is the
// one kept beside the worklet bundle that contains it.
const licenseOverrides = {
  "signalsmith-stretch": "./public/worklets/stretch/LICENSE-signalsmith-stretch.txt",
};

// Dev/preview stand-in for the app's YouTube search proxy (desktop/main.mjs, PracticeActivity.java):
// YouTube's status passes through (429 when rate-limited) and X-YouTube-Final-Host names the host
// that answered after redirects (consent.youtube.com for the EU consent page).
function youtubeSearchMiddleware(req, res, next) {
  if (!req.url?.startsWith("/api/youtube-search")) return next();
  const parsed = new URL(req.url, "http://127.0.0.1");
  const q = (parsed.searchParams.get("q") || "").trim();
  if (!q) {
    res.statusCode = 400;
    res.end("");
    return;
  }
  fetch(
    "https://www.youtube.com/results?search_query=" +
      encodeURIComponent(q) +
      "&hl=el",
    {
      headers: {
        "Accept-Language": "el,en;q=0.9",
        // Without a consent cookie, YouTube answers European visitors with its consent page.
        Cookie: "SOCS=CAI",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
      },
    },
  )
    .then(async (upstream) => {
      const body = await upstream.text();
      res.statusCode = upstream.status;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-YouTube-Final-Host", new URL(upstream.url).hostname);
      res.end(body);
    })
    .catch(() => {
      res.statusCode = 502;
      res.end("");
    });
}

export default defineConfig({
  base: "./",
  plugins: [
    {
      name: "youtube-search-proxy",
      configureServer(server) {
        server.middlewares.use(youtubeSearchMiddleware);
      },
      configurePreviewServer(server) {
        server.middlewares.use(youtubeSearchMiddleware);
      },
    },
    {
      name: "bundle-licenses",
      async generateBundle(options, bundle) {
        for (const module of Object.values(bundle).flatMap((file) => file.moduleIds ?? [])) {
          const name = module.replaceAll("\\", "/").match(/.*\/node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1];
          if (name && !distributions.includes(name))
            this.error(`${name} is new in the app: add it to the packages at the top of vite.config.mjs, for its licence notice.`);
        }
        const notices = await Promise.all(
          distributions.map(async (name) => {
            const filename =
              {
                jszip: "LICENSE.markdown",
                loglevel: "LICENSE-MIT",
                lie: "license.md",
                immediate: "LICENSE.txt",
                setimmediate: "LICENSE.txt",
              }[name] || "LICENSE";
            const license = await readFile(
              new URL(
                licenseOverrides[name] ||
                  "./node_modules/" + name + "/" + filename,
                import.meta.url,
              ),
              "utf8",
            );
            return name + "\n\n" + license;
          }),
        );
        const own = (path) => readFile(new URL(path, import.meta.url), "utf8");
        this.emitFile({
          type: "asset",
          fileName: "open-source-licenses.txt",
          source: [
            "OpenStand\n\n" + (await own("./LICENSE")),
            ...notices,
            await own("./licenses/android-libraries.txt"),
          ].join("\n\n"),
        });
      },
    },
  ],
  build: { target: "es2022", chunkSizeWarningLimit: 1800 },
});
