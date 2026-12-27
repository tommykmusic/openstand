// The Android app's /api/ routes (PracticeActivity.java and LinksProxy.java), read as text since
// the activity cannot run here (javac checks that it compiles; LinksProxy itself also runs on a JVM
// in android-links-proxy-jvm.test.mjs): the same rules as the desktop app's
// desktop/links-proxy.mjs, and the token check in front of every /api/ route.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { AUDIO_EXTENSIONS, AUDIO_LIMIT, MAX_REDIRECTS, TIMEOUTS, USER_AGENT } from "../desktop/links-proxy.mjs";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (path) => readFile(join(root, path), "utf8");
const folder = "android/app/src/main/java/io/github/tommykmusic/openstand/";
const activity = await read(folder + "PracticeActivity.java");
const links = await read(folder + "LinksProxy.java");
const desktop = await read("desktop/links-proxy.mjs");

// A Java method's text, from its declaration to the closing brace at the same indent (the
// activity's WebViewClient methods sit one level deeper, after @Override).
function method(java, name) {
  const found = new RegExp(`^( +)(?:@Override\\s+)?(?:(?:private|public|static|final) )*[\\w.<>\\[\\]]+ ${name}\\(`, "m").exec(java);
  assert.ok(found, `${name} is there`);
  const close = `\n${found[1]}}\n`;
  const end = java.indexOf(close, found.index);
  assert.ok(end > found.index, `${name} ends`);
  return java.slice(found.index, end + close.length);
}

// Java source without its // and /* */ comments, so words in comments do not count.
const code = (java) => java.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"])\/\/.*$/gm, "$1");

test("Android links: the same limits, endings, User-Agent and types as the desktop app", () => {
  assert.match(links, /static final long AUDIO_LIMIT = 150L \* 1024 \* 1024;/);
  assert.equal(AUDIO_LIMIT, 150 * 1024 * 1024);
  assert.match(links, new RegExp(`static final int MAX_REDIRECTS = ${MAX_REDIRECTS};`));
  assert.match(links, new RegExp(`static final String USER_AGENT = "${USER_AGENT}";`));
  assert.deepEqual(Object.keys(TIMEOUTS), ["connect", "idle"]);
  assert.match(links, new RegExp(`static final int CONNECT_TIMEOUT = ${TIMEOUTS.connect}, IDLE_TIMEOUT = ${TIMEOUTS.idle};`));
  const endings = links.match(/AUDIO_EXTENSIONS = Arrays\.asList\(([^)]*)\)/)[1].match(/"(\w+)"/g).map((s) => s.slice(1, -1));
  assert.deepEqual(endings, AUDIO_EXTENSIONS);
  const notAudio = links.match(/NOT_AUDIO = Pattern\.compile\("([^"]+)"\)/)[1];
  assert.equal(desktop.match(/const NOT_AUDIO = \/(.+)\/;/)[1].replaceAll("\\/", "/"), notAudio);
});

test("Android links: no streaming service is looked up or opened (no oEmbed, Spotify or SoundCloud)", () => {
  for (const java of [code(links), code(activity)]) assert.doesNotMatch(java, /oembed|spotify|soundcloud/i);
});

test("Android links: requests carry no cookies or compression, never follow redirects on their own and time out", () => {
  const open = method(links, "open");
  assert.match(open, /setInstanceFollowRedirects\(false\)/);
  assert.match(open, /setUseCaches\(false\)/);
  assert.match(open, /setConnectTimeout\(connectTimeout\)/);
  assert.match(open, /setReadTimeout\(readTimeout\)/);
  assert.match(open, /setRequestProperty\("User-Agent", USER_AGENT\)/);
  assert.match(open, /setRequestProperty\("Accept-Encoding", "identity"\)/);
  assert.doesNotMatch(code(links), /Cookie/, "no cookies are set or forwarded, and no cookie store is installed");
  const fetch = method(links, "fetchAudio");
  assert.match(fetch, /if \(chain\.size\(\) > MAX_REDIRECTS\) return error\(502, "too-many-redirects", null\);/);
  assert.match(fetch, /checkWebUrl\(resolve\(current, location\)\)/, "each redirect is checked again");
  // A public link may not lead here: the link and each redirect's host are read, and names looked up.
  assert.match(fetch, /boolean firstPrivate = isPrivateHost\(hostOf\(first\)\);/);
  assert.match(fetch, /Boolean target = leadsPrivate\(hostOf\(next\), deadline\);\s+if \(target == null\) return error\(502, "network", null\);\s+if \(target\) return error\(502, "redirect-blocked", null\);/);
  // One time limit for the headers, redirects and lookups included.
  assert.match(fetch, /long deadline = System\.nanoTime\(\) \+ connectTimeout \* 1_000_000L;/);
  assert.match(fetch, /int code = statusBy\(conn, deadline\);/);
  assert.match(fetch, /if \(length > limit\)/);
  assert.match(fetch, /if \(length >= 0 && !encoded\) headers\.put\("X-OpenStand-Length"/);
  assert.match(fetch, /new CappedStream\(body, conn, limit\)/);
});

test("Android links: every /api/ route needs the bridge token, which only OpenStand’s page gets", async () => {
  const intercept = method(activity, "shouldInterceptRequest");
  assert.match(intercept, /if \(path\.startsWith\("\/api\/"\)\) return api\(uri, path\);/);
  assert.doesNotMatch(intercept, /youtubeSearch\(/, "the YouTube search is behind the token too");
  const api = method(activity, "api");
  const tokenCheck = api.indexOf('if (!bridgeToken.equals(uri.getQueryParameter("token"))) return answer(LinksProxy.error(403, "forbidden", null));');
  assert.ok(tokenCheck > 0, "the token is checked");
  for (const route of ['case "/api/youtube-search": return youtubeSearch(uri.getQueryParameter("q"));', 'case "/api/fetch-audio": return answer(links.fetchAudio(uri.getQueryParameter("url")));'])
    assert.ok(api.indexOf(route) > tokenCheck, route);
  // These two are all: any other /api/ path (/api/oembed included) is not found.
  assert.equal(api.match(/case "/g).length, 2);
  assert.match(api, /default: return answer\(LinksProxy\.error\(404, "not-found", null\)\);/);
  assert.match(activity, /new LinksProxy\(false, LinksProxy\.AUDIO_LIMIT\)/, "https only, as the manifest allows no cleartext");
  assert.match(await read("android/app/src/main/AndroidManifest.xml"), /android:usesCleartextTraffic="false"/);
  // The token reaches the main frame only, from onPageFinished.
  assert.equal(activity.match(/__openstandBridgeToken/g).length, 1);
  assert.match(method(activity, "onPageFinished"), /if \(!HOME\.equals\(url\)\) return;[\s\S]*evaluateJavascript\("window\.__openstandBridgeToken="/);
});

test("Android links: only YouTube pages open outside the app", () => {
  const override = method(activity, "shouldOverrideUrlLoading");
  // youtube.com, its subdomains and youtu.be, over https with no port or user name: not a host that
  // only ends in "youtube.com" (evilyoutube.com).
  assert.match(override, /"https"\.equals\(uri\.getScheme\(\)\) && host != null && uri\.getPort\(\) == -1 && uri\.getUserInfo\(\) == null/);
  assert.match(override, /&& \(host\.equals\("youtube\.com"\) \|\| host\.endsWith\("\.youtube\.com"\) \|\| host\.equals\("youtu\.be"\)\)\) \{/);
  assert.doesNotMatch(override, /endsWith\("youtube\.com"\)/);
  assert.match(override, /startActivity\(new Intent\(Intent\.ACTION_VIEW, uri\)\)/);
});
