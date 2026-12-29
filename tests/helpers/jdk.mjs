import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";

function macHome() {
  const result = spawnSync("/usr/libexec/java_home", ["-F"], { encoding: "utf8", timeout: 5000 });
  return result.status === 0 ? result.stdout.trim() : "";
}

// Prefer JAVA_HOME, then PATH. Always take both tools from the same installation.
export function findJdk(folders, platform = process.platform, javaHome = macHome) {
  const exe = platform === "win32" ? ".exe" : "";
  for (let folder of folders) {
    if (!folder) continue;
    // macOS ships /usr/bin/java and javac launchers even with only a JRE or no Java.
    if (platform === "darwin" && resolve(folder) === "/usr/bin") {
      const home = javaHome();
      if (!home) continue;
      folder = join(home, "bin");
    }
    if (existsSync(join(folder, "javac" + exe)) && existsSync(join(folder, "java" + exe))) return folder;
  }
}

export function jdkTools() {
  const bin = findJdk([process.env.JAVA_HOME && join(process.env.JAVA_HOME, "bin"), ...(process.env.PATH || "").split(delimiter)]);
  if (!bin) return { skip: "no JDK on this computer" };
  const exe = process.platform === "win32" ? ".exe" : "";
  return { javac: join(bin, "javac" + exe), java: join(bin, "java" + exe), skip: false };
}
