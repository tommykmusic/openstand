package io.github.tommykmusic.openstand;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

// Runs the Android app's LinksProxy.fetchAudio on a desktop JVM, for
// tests/android-links-proxy-jvm.test.mjs. Arguments: whether http:// links are allowed, the time
// limits for the headers and for no data (ms), the size limit, then the links. Prints one JSON line
// per link. Names are looked up in the table below, never with DNS; the test's server on 127.0.0.1
// stands in for the web as the HTTP proxy, so nothing leaves this computer.
// With "addresses" first instead, prints how LinksProxy reads each host that follows (ipBytes and
// isPrivateHost), to compare with desktop/links-proxy.mjs.
public final class LinksProxyHarness {
    private static final Map<String, String> NAMES = new HashMap<>();
    private static final List<String> ASKED = Collections.synchronizedList(new ArrayList<String>());

    static {
        NAMES.put("public.test", "203.0.113.10");
        NAMES.put("cdn.test", "203.0.113.11,2001:db8::11");
        NAMES.put("my_bucket.test", "203.0.113.12");
        NAMES.put("evil.test", "127.0.0.1");
        NAMES.put("lan.test", "192.168.1.20");
        NAMES.put("mixed.test", "203.0.113.13,10.0.0.7");
        NAMES.put("mapped.test", "::ffff:7f00:1");
        NAMES.put("ula.test", "fd12:3456::1");
    }

    private static InetAddress[] lookup(String host) throws IOException {
        String name = host.toLowerCase(Locale.ROOT);
        ASKED.add(name);
        if (name.equals("slow.test")) {
            try {
                Thread.sleep(6000);
            } catch (InterruptedException error) {
                throw new IOException(error);
            }
            return new InetAddress[] {InetAddress.getByName("203.0.113.14")};
        }
        String found = NAMES.get(name);
        if (found == null) throw new UnknownHostException(host);
        String[] parts = found.split(",");
        InetAddress[] addresses = new InetAddress[parts.length];
        for (int i = 0; i < parts.length; i++) addresses[i] = InetAddress.getByName(parts[i]); // literals only
        return addresses;
    }

    public static void main(String[] args) throws Exception {
        if (args[0].equals("addresses")) {
            for (int i = 1; i < args.length; i++) {
                byte[] bytes = LinksProxy.ipBytes(args[i]);
                StringBuilder line = new StringBuilder("{\"text\":").append(LinksProxy.quote(args[i])).append(",\"bytes\":");
                if (bytes == null) line.append("null");
                else {
                    line.append('[');
                    for (int b = 0; b < bytes.length; b++) line.append(b > 0 ? "," : "").append(bytes[b] & 255);
                    line.append(']');
                }
                System.out.println(line.append(",\"privateHost\":").append(LinksProxy.isPrivateHost(args[i])).append('}'));
            }
            System.exit(0);
        }
        boolean cleartext = Boolean.parseBoolean(args[0]);
        int connect = Integer.parseInt(args[1]), idle = Integer.parseInt(args[2]);
        LinksProxy proxy = new LinksProxy(cleartext, Long.parseLong(args[3]), LinksProxyHarness::lookup, connect, idle);
        for (int i = 4; i < args.length; i++) {
            ASKED.clear();
            long start = System.nanoTime();
            LinksProxy.Answer answer = proxy.fetchAudio(args[i]);
            long ms = (System.nanoTime() - start) / 1_000_000L;
            List<String> asked = new ArrayList<>(ASKED);
            ByteArrayOutputStream body = new ByteArrayOutputStream();
            String failed = null;
            try (InputStream in = answer.body) {
                byte[] buffer = new byte[8192];
                for (int count; (count = in.read(buffer)) != -1; ) body.write(buffer, 0, count);
            } catch (IOException error) {
                failed = error.toString();
            }
            StringBuilder line = new StringBuilder("{");
            line.append("\"link\":").append(LinksProxy.quote(args[i]));
            line.append(",\"status\":").append(answer.status);
            line.append(",\"type\":").append(LinksProxy.quote(answer.mimeType));
            line.append(",\"ms\":").append(ms);
            line.append(",\"headers\":{");
            boolean comma = false;
            for (Map.Entry<String, String> header : answer.headers.entrySet()) {
                if (comma) line.append(',');
                line.append(LinksProxy.quote(header.getKey())).append(':').append(LinksProxy.quote(header.getValue()));
                comma = true;
            }
            line.append("},\"asked\":[");
            for (int a = 0; a < asked.size(); a++) line.append(a > 0 ? "," : "").append(LinksProxy.quote(asked.get(a)));
            line.append("],\"bytes\":").append(body.size());
            line.append(",\"sha256\":").append(LinksProxy.quote(sha256(body.toByteArray())));
            if ("application/json".equals(answer.mimeType))
                line.append(",\"text\":").append(LinksProxy.quote(new String(body.toByteArray(), StandardCharsets.UTF_8)));
            if (failed != null) line.append(",\"failed\":").append(LinksProxy.quote(failed));
            System.out.println(line.append('}'));
        }
        System.exit(0);
    }

    private static String sha256(byte[] bytes) throws Exception {
        StringBuilder hex = new StringBuilder();
        for (byte b : MessageDigest.getInstance("SHA-256").digest(bytes)) hex.append(String.format(Locale.ROOT, "%02x", b & 255));
        return hex.toString();
    }
}
