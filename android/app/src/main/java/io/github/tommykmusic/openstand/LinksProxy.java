package io.github.tommykmusic.openstand;

import java.io.ByteArrayInputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.UnsupportedEncodingException;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.FutureTask;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.GZIPInputStream;
import java.util.zip.InflaterInputStream;

// The Android app's /api/fetch-audio route for the "Practice a new song" chooser (there is no other
// link route: OpenStand opens no audio from Spotify, SoundCloud or other streaming services), with
// the rules of desktop/links-proxy.mjs (see there): http(s) links without a user or password,
// at most 5 redirects checked one by one (a link not written as this computer or the local
// network may not lead there, by any address or name: names are looked up), 20 s for the
// answer's headers with the redirects, 30 s without data, a 150 MB cap, audio types only, no
// cookies and a generic User-Agent. One difference: this app allows no cleartext traffic (the
// manifest's usesCleartextTraffic="false"), so it downloads https:// links only ("insecure"
// otherwise).
// PracticeActivity checks the page's token and calls fetchAudio off the main thread; an Answer
// becomes its WebResourceResponse. Plain Java, so the rules can be tried on a desktop JVM
// (tests/android-links-proxy-jvm.test.mjs).
final class LinksProxy {
    static final long AUDIO_LIMIT = 150L * 1024 * 1024;
    static final int MAX_REDIRECTS = 5;
    static final String USER_AGENT = "OpenStand";
    // The same endings as src/practice/links.js AUDIO_LINK_EXTENSIONS.
    static final List<String> AUDIO_EXTENSIONS = Arrays.asList("mp3", "m4a", "aac", "ogg", "oga", "opus", "wav", "flac");
    // connect: until the answer's headers arrive, redirects included; idle: no data while
    // downloading. As desktop/links-proxy.mjs TIMEOUTS.
    static final int CONNECT_TIMEOUT = 20000, IDLE_TIMEOUT = 30000;
    private static final Pattern NOT_AUDIO = Pattern.compile("^audio/(?:x-)?(?:midi|mid|mpegurl|scpls)$");
    private static final Pattern IPV4 = Pattern.compile("^(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})$");
    private static final Pattern IPV6_GROUP = Pattern.compile("^[0-9a-f]{1,4}$");
    // A host name java.net.URI leaves without a host (one with an underscore), with its port.
    private static final Pattern REGISTRY_HOST =
            Pattern.compile("^((?:[a-z0-9_-]+\\.)*[a-z0-9_-]+\\.?)(?::\\d{1,5})?$", Pattern.CASE_INSENSITIVE);

    // A host name's addresses: InetAddress.getAllByName in the app (tests pass their own).
    interface Resolver {
        InetAddress[] resolve(String host) throws IOException;
    }

    // Closes connections whose time is up (Alarm), from a thread of its own.
    private static final ScheduledThreadPoolExecutor WATCHDOG = watchdog();

    private static ScheduledThreadPoolExecutor watchdog() {
        ScheduledThreadPoolExecutor executor = new ScheduledThreadPoolExecutor(1, task -> {
            Thread thread = new Thread(task, "openstand-links-watchdog");
            thread.setDaemon(true);
            return thread;
        });
        executor.setRemoveOnCancelPolicy(true);
        return executor;
    }

    // An answer for the page: status, its reason phrase, media type, headers and body.
    static final class Answer {
        final int status;
        final String reason;
        final String mimeType;
        final Map<String, String> headers;
        final InputStream body;

        Answer(int status, String reason, String mimeType, Map<String, String> headers, InputStream body) {
            this.status = status;
            this.reason = reason;
            this.mimeType = mimeType;
            this.headers = headers;
            this.body = body;
        }
    }

    private final boolean cleartext;
    private final long limit;
    private final Resolver resolver;
    private final int connectTimeout, idleTimeout;

    // cleartext: whether http:// links may be fetched (false in the app); limit: the size cap.
    LinksProxy(boolean cleartext, long limit) {
        this(cleartext, limit, InetAddress::getAllByName, CONNECT_TIMEOUT, IDLE_TIMEOUT);
    }

    // For tests: another resolver, and shorter timeouts.
    LinksProxy(boolean cleartext, long limit, Resolver resolver, int connectTimeout, int idleTimeout) {
        this.cleartext = cleartext;
        this.limit = limit;
        this.resolver = resolver;
        this.connectTimeout = connectTimeout;
        this.idleTimeout = idleTimeout;
    }

    // ── Checks ──────────────────────────────────────────────────────────────────────────────────
    // An http(s) link with a host and no user name or password, without its #fragment; null otherwise.
    static URI checkWebUrl(String raw) {
        if (raw == null || raw.isEmpty() || raw.length() > 4096) return null;
        try {
            URI uri = new URI(lenient(raw.trim()));
            String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
            if (!scheme.equals("http") && !scheme.equals("https")) return null;
            String host = hostOf(uri);
            if (uri.getRawUserInfo() != null || host == null || host.isEmpty()) return null;
            String path = uri.getRawPath() == null || uri.getRawPath().isEmpty() ? "/" : uri.getRawPath();
            return new URI(scheme + "://" + uri.getRawAuthority() + path + (uri.getRawQuery() == null ? "" : "?" + uri.getRawQuery()));
        } catch (URISyntaxException | IllegalArgumentException error) {
            return null;
        }
    }

    // A link's host. java.net.URI gives none for a name with an underscore, which browsers and the
    // desktop app allow ("my_bucket.s3.amazonaws.com"): that is read from the authority, which then
    // has no user name or password.
    static String hostOf(URI uri) {
        if (uri.getHost() != null) return uri.getHost();
        String authority = uri.getRawAuthority();
        if (authority == null) return null;
        Matcher name = REGISTRY_HOST.matcher(authority);
        return name.matches() ? name.group(1) : null;
    }

    // The characters a browser leaves in a link's query that java.net.URI refuses, escaped.
    private static String lenient(String raw) {
        StringBuilder out = new StringBuilder(raw.length());
        for (int i = 0; i < raw.length(); i++) {
            char c = raw.charAt(i);
            if ("|{}^`\\\" <>".indexOf(c) >= 0) out.append(String.format(Locale.ROOT, "%%%02X", (int) c));
            else out.append(c);
        }
        return out.toString();
    }

    // The bytes of an IP address written as text: 4 for a dotted IPv4 address, 16 for an IPv6 address
    // (with or without brackets or a %zone, and with any embedded IPv4 part); null for anything else.
    // As desktop/links-proxy.mjs ipBytes.
    static byte[] ipBytes(String text) {
        String host = text == null ? "" : text.toLowerCase(Locale.ROOT);
        if (host.startsWith("[") && host.endsWith("]")) host = host.substring(1, host.length() - 1);
        int zone = host.indexOf('%');
        if (zone >= 0) host = host.substring(0, zone);
        return host.indexOf(':') >= 0 ? ipv6Bytes(host) : ipv4Bytes(host);
    }

    private static byte[] ipv4Bytes(String text) {
        Matcher parts = IPV4.matcher(text);
        if (!parts.matches()) return null;
        byte[] bytes = new byte[4];
        for (int i = 0; i < 4; i++) {
            int part = Integer.parseInt(parts.group(i + 1));
            if (part > 255) return null;
            bytes[i] = (byte) part;
        }
        return bytes;
    }

    private static byte[] ipv6Bytes(String text) {
        String host = text;
        // An IPv4 address at the end ("::ffff:127.0.0.1") stands for the last two groups.
        String tail = host.substring(host.lastIndexOf(':') + 1);
        if (tail.indexOf('.') >= 0) {
            byte[] v4 = ipv4Bytes(tail);
            if (v4 == null) return null;
            host = host.substring(0, host.length() - tail.length())
                    + Integer.toHexString(((v4[0] & 255) << 8) | (v4[1] & 255)) + ":"
                    + Integer.toHexString(((v4[2] & 255) << 8) | (v4[3] & 255));
        }
        int gap = host.indexOf("::");
        if (gap >= 0 && host.indexOf("::", gap + 1) >= 0) return null;
        String[] head = groups(gap < 0 ? host : host.substring(0, gap));
        String[] rest = gap < 0 ? new String[0] : groups(host.substring(gap + 2));
        int missing = 8 - head.length - rest.length;
        if (gap < 0 ? head.length != 8 : missing < 1) return null;
        byte[] bytes = new byte[16];
        int at = 0;
        for (String group : head) if (!putGroup(bytes, at++, group)) return null;
        if (gap >= 0) at += missing;
        for (String group : rest) if (!putGroup(bytes, at++, group)) return null;
        return bytes;
    }

    private static String[] groups(String part) {
        return part.isEmpty() ? new String[0] : part.split(":", -1);
    }

    private static boolean putGroup(byte[] bytes, int index, String group) {
        if (!IPV6_GROUP.matcher(group).matches()) return false;
        int value = Integer.parseInt(group, 16);
        bytes[index * 2] = (byte) (value >> 8);
        bytes[index * 2 + 1] = (byte) value;
        return true;
    }

    // Whether an address is this computer, the local network or no public web host at all:
    // unspecified, loopback, private, shared (100.64/10), link-local, site-local, unique local,
    // multicast or reserved. IPv6 addresses that carry an IPv4 address (mapped, compatible, NAT64
    // and 6to4) are judged by that address. As desktop/links-proxy.mjs privateBytes.
    static boolean privateBytes(byte[] b) {
        if (b == null) return true;
        if (b.length == 4) {
            int a = b[0] & 255, c = b[1] & 255;
            return a == 0 || a == 10 || a == 127 || (a == 169 && c == 254) || (a == 172 && c >= 16 && c <= 31)
                    || (a == 192 && c == 168) || (a == 100 && c >= 64 && c <= 127) || a >= 224;
        }
        if (b.length != 16) return true;
        if (zero(b, 0, 10) && (b[10] & 255) == 0xff && (b[11] & 255) == 0xff) return privateBytes(Arrays.copyOfRange(b, 12, 16));
        if (zero(b, 0, 12)) return privateBytes(Arrays.copyOfRange(b, 12, 16)); // ::, ::1 and ::a.b.c.d
        if (b[0] == 0 && (b[1] & 255) == 0x64 && (b[2] & 255) == 0xff && (b[3] & 255) == 0x9b) {
            if (zero(b, 4, 12)) return privateBytes(Arrays.copyOfRange(b, 12, 16)); // NAT64
            if (b[4] == 0 && b[5] == 1) return true; // 64:ff9b:1::/48, NAT64 for local use
        }
        if ((b[0] & 255) == 0x20 && (b[1] & 255) == 0x02) return privateBytes(Arrays.copyOfRange(b, 2, 6)); // 6to4
        int first = b[0] & 255, second = b[1] & 255;
        return (first & 0xfe) == 0xfc || (first == 0xfe && second >= 0x80) || first == 0xff;
    }

    private static boolean zero(byte[] bytes, int from, int to) {
        for (int i = from; i < to; i++) if (bytes[i] != 0) return false;
        return true;
    }

    // Whether a link's host is this computer or the local network by its name or address: localhost,
    // a .localhost or .local name, or an address privateBytes refuses. Names are looked up as well
    // before a redirect is followed (leadsPrivate).
    static boolean isPrivateHost(String hostname) {
        String host = hostname == null ? "" : hostname.toLowerCase(Locale.ROOT);
        if (host.startsWith("[") && host.endsWith("]")) host = host.substring(1, host.length() - 1);
        if (host.endsWith(".")) host = host.substring(0, host.length() - 1);
        if (host.isEmpty() || host.equals("localhost") || host.endsWith(".localhost") || host.endsWith(".local")) return true;
        byte[] bytes = ipBytes(host);
        return bytes != null && privateBytes(bytes);
    }

    // Whether a host is, or stands for, this computer or the local network: TRUE or FALSE, or null
    // when its name can't be looked up. A lookup still running at the deadline is a timeout. (The
    // connection looks the name up again: a name that changes its answer in between is not caught.)
    Boolean leadsPrivate(String host, long deadline) throws SocketTimeoutException {
        if (isPrivateHost(host)) return Boolean.TRUE;
        if (ipBytes(host) != null) return Boolean.FALSE;
        int left = remaining(deadline);
        FutureTask<InetAddress[]> lookup = new FutureTask<>(() -> resolver.resolve(host));
        Thread thread = new Thread(lookup, "openstand-links-lookup");
        thread.setDaemon(true);
        thread.start();
        InetAddress[] addresses;
        try {
            addresses = lookup.get(left, TimeUnit.MILLISECONDS);
        } catch (TimeoutException error) {
            lookup.cancel(true);
            throw new SocketTimeoutException("no answer in time");
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            return null;
        } catch (ExecutionException | RuntimeException error) {
            return null;
        }
        if (addresses == null || addresses.length == 0) return null;
        for (InetAddress address : addresses) if (privateBytes(address.getAddress())) return Boolean.TRUE;
        return Boolean.FALSE;
    }

    static boolean hasAudioExtension(URI uri) {
        String path = uri.getPath() == null ? "" : uri.getPath(); // decoded
        int dot = path.lastIndexOf('.');
        if (dot < 0 || path.indexOf('/', dot) >= 0) return false;
        return AUDIO_EXTENSIONS.contains(path.substring(dot + 1).toLowerCase(Locale.ROOT));
    }

    static String mediaType(String contentType) {
        if (contentType == null) return "";
        int semicolon = contentType.indexOf(';');
        return (semicolon < 0 ? contentType : contentType.substring(0, semicolon)).trim().toLowerCase(Locale.ROOT);
    }

    // audio/* (but not a playlist or MIDI); or application/octet-stream or video/mp4 (or no type)
    // when the link, or a link it redirected through, ends in an audio file's ending.
    static boolean audioTypeAllowed(String contentType, List<URI> chain) {
        String type = mediaType(contentType);
        if (type.matches("^audio/[a-z0-9.+-]+$")) return !NOT_AUDIO.matcher(type).matches();
        if (!type.isEmpty() && !type.equals("application/octet-stream") && !type.equals("video/mp4")) return false;
        for (URI uri : chain) if (hasAudioExtension(uri)) return true;
        return false;
    }

    // The downloaded file's name: Content-Disposition's, else the last part of the final link's path.
    static String fileNameFor(URI uri, String disposition) {
        String name = "";
        if (disposition != null) {
            Matcher star = Pattern.compile("filename\\*\\s*=\\s*(?:UTF-8|utf-8)?''([^;]+)").matcher(disposition);
            Matcher plain = Pattern.compile("filename\\s*=\\s*(?:\"([^\"]*)\"|([^;]+))").matcher(disposition);
            if (star.find()) name = decode(star.group(1).trim().replace("+", "%2B"));
            if (name.isEmpty() && plain.find()) name = (plain.group(1) != null ? plain.group(1) : plain.group(2)).trim();
        }
        if (name.isEmpty()) {
            String path = uri.getPath() == null ? "" : uri.getPath();
            String[] parts = path.split("/");
            for (int i = parts.length - 1; i >= 0 && name.isEmpty(); i--) name = parts[i];
        }
        name = name.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f\\x7f]+", " ").replaceAll("\\s+", " ").trim();
        return name.length() > 120 ? name.substring(0, 120) : name;
    }

    // ── /api/fetch-audio ────────────────────────────────────────────────────────────────────────
    private static final String ACCEPT_AUDIO = "audio/*, application/octet-stream;q=0.9, */*;q=0.5";

    Answer fetchAudio(String raw) {
        URI first = checkWebUrl(raw);
        if (first == null) return error(400, "bad-url", null);
        if (!allowed(first)) return error(400, "insecure", null);
        List<URI> chain = new ArrayList<>();
        chain.add(first);
        // A link written as this computer or the local network (an address, localhost, a .local
        // name) may redirect there. A name is not looked up for this: one that only resolves there
        // is a public link, so its answer can't open the way.
        boolean firstPrivate = isPrivateHost(hostOf(first));
        // One time limit for the answer's headers, redirects and lookups included.
        long deadline = System.nanoTime() + connectTimeout * 1_000_000L;
        HttpURLConnection conn = null;
        try {
            for (;;) {
                URI current = chain.get(chain.size() - 1);
                conn = open(current, ACCEPT_AUDIO, remaining(deadline), idleTimeout);
                int code = statusBy(conn, deadline);
                if (code >= 300 && code < 400 && code != 304) {
                    String location = conn.getHeaderField("Location");
                    conn.disconnect();
                    conn = null;
                    URI next = location == null ? null : checkWebUrl(resolve(current, location));
                    if (next == null) return error(502, "redirect-blocked", null);
                    if (!allowed(next)) return error(502, "insecure", null);
                    if (chain.size() > MAX_REDIRECTS) return error(502, "too-many-redirects", null);
                    if (!firstPrivate) {
                        Boolean target = leadsPrivate(hostOf(next), deadline);
                        if (target == null) return error(502, "network", null);
                        if (target) return error(502, "redirect-blocked", null);
                    }
                    chain.add(next);
                    continue;
                }
                if (code < 200 || code > 299) {
                    conn.disconnect();
                    return error(502, "http-error", "\"status\":" + code);
                }
                String type = conn.getContentType();
                if (!audioTypeAllowed(type, chain)) {
                    conn.disconnect();
                    return error(415, "not-audio", "\"type\":" + quote(mediaType(type)));
                }
                long length = conn.getContentLengthLong();
                if (length > limit) {
                    conn.disconnect();
                    return error(413, "too-large", "\"limit\":" + limit);
                }
                // Compression was not asked for, but a site may send gzip or deflate anyway: that is
                // undone here, and its length is not the file's, so the page gets none.
                String coding = conn.getContentEncoding() == null ? "" : conn.getContentEncoding().trim().toLowerCase(Locale.ROOT);
                boolean encoded = !coding.isEmpty() && !coding.equals("identity");
                InputStream body = conn.getInputStream();
                if (coding.equals("gzip") || coding.equals("x-gzip")) body = new GZIPInputStream(body);
                else if (coding.equals("deflate")) body = new InflaterInputStream(body);
                Map<String, String> headers = new HashMap<>();
                headers.put("Cache-Control", "no-store");
                headers.put("X-OpenStand-Name", encode(fileNameFor(current, conn.getHeaderField("Content-Disposition"))).replace("+", "%20"));
                headers.put("X-OpenStand-Limit", String.valueOf(limit));
                if (length >= 0 && !encoded) headers.put("X-OpenStand-Length", String.valueOf(length));
                String mime = mediaType(type);
                return new Answer(200, "OK", mime.isEmpty() ? "application/octet-stream" : mime, headers,
                        new CappedStream(body, conn, limit));
            }
        } catch (SocketTimeoutException error) {
            if (conn != null) conn.disconnect();
            return error(504, "timeout", null);
        } catch (IOException | RuntimeException error) {
            if (conn != null) conn.disconnect();
            return error(502, "network", null);
        }
    }

    private boolean allowed(URI uri) {
        return cleartext || "https".equals(uri.getScheme());
    }

    // A redirect's link, read as a browser reads it (a raw space or | in it is escaped).
    private static String resolve(URI base, String location) {
        try {
            return base.resolve(new URI(lenient(location.trim()))).toString();
        } catch (URISyntaxException | IllegalArgumentException error) {
            return null;
        }
    }

    // The milliseconds left until the deadline (System.nanoTime), or a timeout once it has passed.
    private static int remaining(long deadline) throws SocketTimeoutException {
        long left = (deadline - System.nanoTime()) / 1_000_000L;
        if (left <= 0) throw new SocketTimeoutException("no answer in time");
        return (int) Math.min(Integer.MAX_VALUE, left);
    }

    // The status of a connection's answer, waited for until the deadline: the connection is closed
    // then (its own timeouts count per connection and per read, not in all).
    private static int statusBy(HttpURLConnection conn, long deadline) throws IOException {
        Alarm alarm = new Alarm(conn, deadline - System.nanoTime());
        int code;
        try {
            code = conn.getResponseCode();
        } catch (IOException | RuntimeException error) {
            if (alarm.stop()) throw new SocketTimeoutException("no answer in time");
            throw error;
        }
        if (alarm.stop()) throw new SocketTimeoutException("no answer in time");
        return code;
    }

    // Closes a connection from the watchdog thread when its time is up, which ends a wait for its
    // answer on the thread using it, unless stopped first.
    private static final class Alarm {
        private final AtomicBoolean done = new AtomicBoolean();
        private final ScheduledFuture<?> task;

        Alarm(HttpURLConnection conn, long nanos) {
            task = WATCHDOG.schedule(() -> {
                if (done.compareAndSet(false, true)) conn.disconnect();
            }, Math.max(0L, nanos), TimeUnit.NANOSECONDS);
        }

        // Stops the alarm: true if it went off first (the connection is closed).
        boolean stop() {
            if (!done.compareAndSet(false, true)) return true;
            task.cancel(false);
            return false;
        }
    }

    // The body, ended after the part that crosses the limit (the page tells a file over the limit
    // by its size), and the connection closed with it: the WebView closes the stream when the page
    // aborts, which cancels the download.
    static final class CappedStream extends FilterInputStream {
        private final HttpURLConnection conn;
        private final long limit;
        private long received;
        private boolean over;

        CappedStream(InputStream body, HttpURLConnection conn, long limit) {
            super(body);
            this.conn = conn;
            this.limit = limit;
        }

        @Override public int read() throws IOException {
            byte[] one = new byte[1];
            int count = read(one, 0, 1);
            return count < 0 ? -1 : one[0] & 0xff;
        }

        @Override public int read(byte[] buffer, int offset, int length) throws IOException {
            if (over) return -1;
            int count = super.read(buffer, offset, length);
            if (count > 0) {
                received += count;
                if (received > limit) {
                    over = true;
                    conn.disconnect();
                }
            }
            return count;
        }

        @Override public void close() throws IOException {
            try {
                super.close();
            } finally {
                conn.disconnect();
            }
        }
    }

    // ── Helpers ─────────────────────────────────────────────────────────────────────────────────
    // A GET with no cookies (the app installs no CookieHandler), no caches, no automatic redirects
    // or compression, and only these headers.
    private static HttpURLConnection open(URI uri, String accept, int connectTimeout, int readTimeout) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) uri.toURL().openConnection();
        conn.setInstanceFollowRedirects(false);
        conn.setUseCaches(false);
        conn.setConnectTimeout(connectTimeout);
        conn.setReadTimeout(readTimeout);
        conn.setRequestMethod("GET");
        conn.setRequestProperty("User-Agent", USER_AGENT);
        conn.setRequestProperty("Accept", accept);
        conn.setRequestProperty("Accept-Encoding", "identity");
        return conn;
    }

    static Answer json(int status, String json) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        return new Answer(status, reasonFor(status), "application/json", headers,
                new ByteArrayInputStream(json.getBytes(StandardCharsets.UTF_8)));
    }

    static Answer error(int status, String code, String extra) {
        return json(status, "{\"error\":" + quote(code) + (extra == null ? "" : "," + extra) + "}");
    }

    private static String reasonFor(int status) {
        switch (status) {
            case 200: return "OK";
            case 400: return "Bad Request";
            case 403: return "Forbidden";
            case 404: return "Not Found";
            case 413: return "Payload Too Large";
            case 415: return "Unsupported Media Type";
            case 502: return "Bad Gateway";
            case 504: return "Gateway Timeout";
            default: return status < 400 ? "OK" : "Error";
        }
    }

    // A JSON string literal.
    static String quote(String text) {
        StringBuilder out = new StringBuilder("\"");
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (c == '"' || c == '\\') out.append('\\').append(c);
            else if (c < 0x20 || c == 0x2028 || c == 0x2029) out.append(String.format(Locale.ROOT, "\\u%04x", (int) c));
            else out.append(c);
        }
        return out.append('"').toString();
    }

    private static String encode(String text) {
        try {
            return URLEncoder.encode(text, "UTF-8");
        } catch (UnsupportedEncodingException error) {
            throw new IllegalStateException(error);
        }
    }

    private static String decode(String text) {
        try {
            return URLDecoder.decode(text, "UTF-8");
        } catch (UnsupportedEncodingException | IllegalArgumentException error) {
            return "";
        }
    }
}
