import {
  cp,
  mkdir,
  rename,
  writeFile,
  access,
  rm,
  readFile,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
// The path of electron.exe. The package downloads the program the first time somebody asks for it.
import electron from "electron";
import { rcedit } from "rcedit";
import { disableFuses, readFuses } from "./electron-fuses.mjs";
const project = dirname(dirname(fileURLToPath(import.meta.url)));
const { version } = JSON.parse(await readFile(join(project, "package.json"), "utf8"));
const release = join(project, "release");
const output = join(release, "OpenStand-Windows");
await access(join(project, "dist", "index.html"));
// Start from an empty folder, so that nothing taken out of dist/, desktop/ or Electron stays in the
// package. OpenStand.exe goes first: while it runs from this folder Windows refuses to delete it, and the
// script stops there before anything else is deleted.
try {
  await rm(join(output, "OpenStand.exe"), { force: true });
} catch (error) {
  if (error.code !== "EPERM" && error.code !== "EBUSY") throw error;
  throw new Error(`Close OpenStand before packaging: ${join(output, "OpenStand.exe")} is in use.`, {
    cause: error,
  });
}
await rm(output, { recursive: true, force: true, maxRetries: 3 });
await mkdir(output, { recursive: true });
await cp(dirname(electron), output, { recursive: true });
const exe = join(output, "OpenStand.exe");
await rm(exe, { force: true });
await rename(join(output, "electron.exe"), exe);
// Its sizes from 16 to 36 pixels are drawings of their own, so Windows need not shrink the big one.
const ico = join(project, "public", "openstand.ico");
await rcedit(exe, {
  icon: ico,
  "product-version": version,
  "file-version": version,
  "version-string": {
    ProductName: "OpenStand",
    FileDescription: "OpenStand Practice Player",
    OriginalFilename: "OpenStand.exe",
    InternalName: "OpenStand",
    CompanyName: "OpenStand",
    LegalCopyright: "Copyright (c) 2026 Tommy Kavounidis, MIT License",
  },
});
// With these fuses off, ELECTRON_RUN_AS_NODE, NODE_OPTIONS and --inspect can no longer turn
// OpenStand.exe into a plain Node runtime, and a page from file:// gets no more than a browser would give
// it (OpenStand loads none: it serves dist through openstand://, which reads the files in the main process).
// After rcedit, which rewrites the file (and before any code signing, which would have to come after this).
const fused = disableFuses(await readFile(exe), [
  "RunAsNode",
  "EnableNodeOptionsEnvironmentVariable",
  "EnableNodeCliInspectArguments",
  "GrantFileProtocolExtraPrivileges",
]);
await writeFile(exe, fused);
console.log(`Electron fuses: ${readFuses(fused).wire}`);
const app = join(output, "resources", "app");
await mkdir(app, { recursive: true });
await rm(join(output, "resources", "default_app.asar"), { force: true });
await cp(join(project, "desktop"), join(app, "desktop"), { recursive: true });
await cp(join(project, "dist"), join(app, "dist"), { recursive: true });
await cp(
  join(project, "native-import", "COMPATIBILITY.md"),
  join(output, "Sibelius files.md"),
);
// Electron's own licence keeps a name of its own (Chromium's is LICENSES.chromium.html). The licences of
// the libraries are in dist/open-source-licenses.txt, which the practice guide shows.
await rename(join(output, "LICENSE"), join(output, "LICENSE.electron.txt"));
await cp(join(project, "LICENSE"), join(output, "LICENSE.txt"));
await writeFile(
  join(app, "package.json"),
  JSON.stringify({
    name: "openstand",
    productName: "OpenStand",
    version,
    main: "desktop/main.mjs",
    type: "module",
  }),
);
const archive = join(release, "OpenStand-Windows.zip");
await rm(archive, { force: true });
// Windows' own bsdtar writes the zip (-a picks the format from the .zip name). A GNU tar earlier on
// PATH, such as Git for Windows', reads "C:" as a remote host and can't write zips.
execFileSync(
  join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe"),
  ["-a", "-cf", archive, "-C", release, "OpenStand-Windows"],
  { stdio: "inherit" },
);
console.log(resolve(exe));
