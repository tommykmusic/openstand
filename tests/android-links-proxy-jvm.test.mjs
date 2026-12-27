// The Android app's LinksProxy.java run on this computer's Java (skipped when there is none): its
// redirect checks with names looked up, one time limit for the headers across redirects and
// lookups, redirects read as a browser reads them, and gzip or deflate answers. A server on
// 127.0.0.1 answers for every made-up name as the JVM's HTTP proxy, and the harness
// (tests/java/) looks names up in a table of its own, so nothing goes to the network.
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { deflateSync, gzipSync } from "node:zlib";
import { ipBytes, isPrivateHost } from "../desktop/links-proxy.mjs";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const run = promisify(execFile);

// A JDK's bin folder: JAVA_HOME's, else the first on PATH with javac; null when there is none.
// java is taken from the same folder as javac.
const exe = process.platform === "win32" ? ".exe" : "";
const jdkBin = [process.env.JAVA_HOME && join(process.env.JAVA_HOME, "bin"), ...(process.env.PATH || "").split(delimiter)]
  .filter(Boolean)
  .find((folder) => existsSync(join(folder, "javac" + exe)) && existsSync(join(folder, "java" + exe)));
const javac = jdkBin && join(jdkBin, "javac" + exe);
const java = jdkBin && join(jdkBin, "java" + exe);
const skip = !jdkBin && "no Java on this computer";

const audio = Buffer.from(Array.from({ length: 4000 }, (_, i) => (i * 7) % 256));
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const audioHeaders = (body, more = {}) => ({ "Content-Type": "audio/mpeg", "Content-Length": body.length, ...more });

// The made-up web: every request is logged as host + path + query.
function startServer() {
  const log = [];
  const server = createServer((req, res) => {
    const url = new URL(/^http:\/\//i.test(req.url) ? req.url : `http://${req.headers.host}${req.url}`);
    log.push(url.hostname + url.pathname + url.search);
    const port = server.address().port;
    const redirect = (location) => {
      res.writeHead(302, { Location: location, "Content-Length": 0 });
      res.end();
    };
    const path = url.pathname;
    if (path === "/tone.mp3" || path === "/my%20song.mp3") return void res.writeHead(200, audioHeaders(audio)).end(audio);
    if (path === "/gzip.mp3" || path === "/deflate.mp3") {
      const gzip = path === "/gzip.mp3";
      const body = gzip ? gzipSync(audio) : deflateSync(audio);
      return void res.writeHead(200, audioHeaders(body, { "Content-Encoding": gzip ? "gzip" : "deflate" })).end(body);
    }
    const hop = /^\/hop\/(\d+)$/.exec(path);
    if (hop) return Number(hop[1]) > 0 ? redirect(`/hop/${Number(hop[1]) - 1}`) : void res.writeHead(200, audioHeaders(audio)).end(audio);
    const slow = /^\/slow-hop\/(\d+)$/.exec(path);
    if (slow) return void setTimeout(() => redirect(`/slow-hop/${Number(slow[1]) + 1}`), 300);
    if (path === "/stall") return; // never answers
    const to = {
      "/to-mapped": `http://[::ffff:7f00:1]:${port}/tone.mp3?from=mapped`,
      "/to-evil": "http://evil.test/tone.mp3?from=evil",
      "/to-mapped-name": "http://mapped.test/tone.mp3?from=mapped-name",
      "/to-ula": "http://ula.test/tone.mp3?from=ula",
      "/to-mixed": "http://mixed.test/tone.mp3?from=mixed",
      "/to-unknown": "http://nowhere.test/tone.mp3?from=unknown",
      "/to-cdn": "http://cdn.test/tone.mp3?from=cdn",
      "/to-bucket": "http://my_bucket.test/tone.mp3?from=bucket",
      "/to-spaced": "/my song.mp3",
      "/to-lan": "http://lan.test/tone.mp3?from=lan",
      "/to-slow-name": "http://slow.test/tone.mp3?from=slow",
    }[path];
    if (to) return redirect(to);
    res.writeHead(404, { "Content-Length": 0 }).end();
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, log, port: server.address().port })));
}

test("Android links on a JVM: LinksProxy.java keeps the desktop app's rules", { skip, timeout: 120000 }, async (t) => {
  const classes = await mkdtemp(join(tmpdir(), "openstand-links-jvm-"));
  t.after(() => rm(classes, { recursive: true, force: true }));
  await run(javac, ["-encoding", "UTF-8", "-nowarn", "-d", classes,
    join(root, "android/app/src/main/java/io/github/tommykmusic/openstand/LinksProxy.java"),
    join(root, "tests/java/io/github/tommykmusic/openstand/LinksProxyHarness.java")], { timeout: 60000 });
  const { server, log, port } = await startServer();
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const harness = async (args) => {
    const { stdout } = await run(java, [`-Dhttp.proxyHost=127.0.0.1`, `-Dhttp.proxyPort=${port}`, "-cp", classes,
      "io.github.tommykmusic.openstand.LinksProxyHarness", ...args], { timeout: 30000 });
    return stdout.trim().split(/\r?\n/).map((line) => JSON.parse(line));
  };
  const fetchAll = async (cleartext, connect, idle, links) => {
    const lines = await harness([String(cleartext), String(connect), String(idle), String(1024 * 1024), ...links]);
    return Object.fromEntries(lines.map((line) => [line.link, line]));
  };
  const errorOf = (answer) => (answer.text ? JSON.parse(answer.text).error : null);
  const audioOk = (answer, what) => {
    assert.equal(answer.status, 200, `${what}: ${answer.text || ""}`);
    assert.equal(answer.type, "audio/mpeg", what);
    assert.equal(answer.bytes, audio.length, what);
    assert.equal(answer.sha256, sha256(audio), what);
    assert.equal(answer.failed, undefined, what);
  };

  await t.test("addresses are read as on the desktop, in every IPv4 and IPv6 form", async () => {
    const hosts = ["127.0.0.1", "[::ffff:7f00:1]", "[::ffff:127.0.0.1]", "[::7f00:1]", "[64:ff9b::7f00:1]", "[64:ff9b:1::1]",
      "[2002:c0a8:101::1]", "[2002:808:808::1]", "[::1]", "[::]", "[fd00::1]", "[fe80::1%25eth0]", "[fec0::1]", "[ff02::1]",
      "[2001:db8::1]", "[::ffff:808:808]", "[1:2:3:4:5:6:7:8]", "[1::2::3]", "[12345::]", "[::ffff:1.2.3]", "[1:2:3:4:5:6:7:8:9]",
      "8.8.8.8", "10.1.2.3", "172.16.0.1", "172.32.0.1", "192.168.0.1", "169.254.1.1", "100.64.0.1", "100.128.0.1", "224.0.0.1",
      "255.255.255.255", "0.0.0.0", "256.1.1.1", "1.2.3.4.5", "localhost", "a.localhost", "printer.local", "evil.test.", "example.org"];
    const lines = await harness(["addresses", ...hosts]);
    assert.equal(lines.length, hosts.length);
    for (const line of lines) {
      assert.deepEqual(line.bytes, ipBytes(line.text), `bytes of ${line.text}`);
      assert.equal(line.privateHost, isPrivateHost(line.text), `isPrivateHost(${line.text})`);
    }
    assert.ok(lines.find((line) => line.text === "[::ffff:7f00:1]").privateHost);
  });

  await t.test("a public link may not redirect to this computer or the local network, by address or by name", async () => {
    const links = ["tone.mp3", "to-mapped", "to-evil", "to-mapped-name", "to-ula", "to-mixed", "to-unknown", "to-cdn", "to-bucket"]
      .map((path) => `http://public.test/${path}`);
    // evil.test resolves to 127.0.0.1, but the link is not written as this computer: still public.
    links.push("http://evil.test/to-mapped?first=evil");
    const answers = await fetchAll(true, 4000, 4000, links);
    const plain = answers["http://public.test/tone.mp3"];
    audioOk(plain, "a link with no redirect");
    assert.equal(plain.headers["X-OpenStand-Length"], String(audio.length));
    assert.deepEqual(plain.asked, [], "no lookups without a redirect");
    for (const [path, blocked] of [["to-mapped", "mapped"], ["to-evil", "evil"], ["to-mapped-name", "mapped-name"], ["to-ula", "ula"], ["to-mixed", "mixed"]]) {
      const answer = answers[`http://public.test/${path}`];
      assert.equal(answer.status, 502, path);
      assert.equal(errorOf(answer), "redirect-blocked", path);
      assert.ok(!log.some((entry) => entry.endsWith(`?from=${blocked}`)), `${path}: the blocked link is never asked for`);
    }
    assert.deepEqual(answers["http://public.test/to-mapped"].asked, [], "an address is read, not looked up");
    assert.deepEqual(answers["http://public.test/to-evil"].asked, ["evil.test"], "the redirect's name is looked up, not the link's");
    const named = answers["http://evil.test/to-mapped?first=evil"];
    assert.equal(errorOf(named), "redirect-blocked", "a link whose name resolves to this computer is still public");
    assert.ok(log.includes("evil.test/to-mapped?first=evil"));
    const unknown = answers["http://public.test/to-unknown"];
    assert.equal(unknown.status, 502);
    assert.equal(errorOf(unknown), "network", "a name that can't be looked up is not followed");
    assert.ok(!log.some((entry) => entry.endsWith("?from=unknown")));
    audioOk(answers["http://public.test/to-cdn"], "a public name is followed");
    assert.deepEqual(answers["http://public.test/to-cdn"].asked, ["cdn.test"]);
    assert.ok(log.includes("cdn.test/tone.mp3?from=cdn"));
    audioOk(answers["http://public.test/to-bucket"], "a name with an underscore, through a redirect");
    assert.ok(log.includes("my_bucket.test/tone.mp3?from=bucket"));
  });

  await t.test("a local link may redirect to the local network; five redirects, a raw space and an underscore are followed", async () => {
    const local = `http://127.0.0.1:${port}/to-lan`;
    const links = [local, "http://public.test/hop/5", "http://public.test/hop/6", "http://public.test/to-spaced", "http://under_score.test/tone.mp3"];
    const answers = await fetchAll(true, 4000, 4000, links);
    audioOk(answers[local], "a link to this computer redirecting to the local network");
    assert.deepEqual(answers[local].asked, [], "nothing to look up: the link is an address of this computer");
    assert.ok(log.includes("lan.test/tone.mp3?from=lan"));
    audioOk(answers["http://public.test/hop/5"], "five redirects");
    assert.equal(errorOf(answers["http://public.test/hop/6"]), "too-many-redirects");
    const spaced = answers["http://public.test/to-spaced"];
    audioOk(spaced, "a redirect with a raw space");
    assert.equal(spaced.headers["X-OpenStand-Name"], "my%20song.mp3");
    assert.ok(log.includes("public.test/my%20song.mp3"));
    audioOk(answers["http://under_score.test/tone.mp3"], "a name with an underscore");
  });

  await t.test("gzip and deflate answers reach the page decoded, without the compressed length", async () => {
    const answers = await fetchAll(true, 4000, 4000, ["http://public.test/gzip.mp3", "http://public.test/deflate.mp3"]);
    for (const answer of Object.values(answers)) {
      audioOk(answer, answer.link);
      assert.equal(answer.headers["X-OpenStand-Length"], undefined, answer.link);
    }
  });

  await t.test("the app downloads https:// links only", async () => {
    const answers = await fetchAll(false, 4000, 4000, ["http://public.test/tone.mp3?only=https"]);
    const answer = answers["http://public.test/tone.mp3?only=https"];
    assert.equal(answer.status, 400);
    assert.equal(errorOf(answer), "insecure");
    assert.ok(!log.some((entry) => entry.endsWith("?only=https")));
  });

  await t.test("one time limit covers the answer's headers, the redirects and the lookups", async () => {
    // 0.7 s for the headers, 8 s without data: each case ends well before the 8 s.
    const links = ["http://public.test/stall", "http://public.test/slow-hop/0", "http://public.test/to-slow-name"];
    const answers = await fetchAll(true, 700, 8000, links);
    for (const link of links) {
      const answer = answers[link];
      assert.equal(answer.status, 504, link);
      assert.equal(errorOf(answer), "timeout", link);
      assert.ok(answer.ms < 4000, `${link} gave up after ${answer.ms} ms`);
    }
    assert.ok(log.includes("public.test/slow-hop/1"), "the first slow redirect was followed");
    assert.ok(answers["http://public.test/to-slow-name"].asked.includes("slow.test"));
  });
});
