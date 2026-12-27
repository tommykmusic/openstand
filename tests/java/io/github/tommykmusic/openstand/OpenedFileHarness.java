package io.github.tommykmusic.openstand;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;

// Runs the Android app's OpenedFile on a desktop JVM, for tests/android-opened-file-jvm.test.mjs.
// Each argument is one file the app is asked to open, "name|type|size" (the word null for a name or
// type the provider does not give, -1 for an unknown size); prints one JSON line for each. With
// "best" first instead, each argument is "intentType|providerType" and the line says bestType. With
// "capped" first, each argument is "limit|bytes|chunk": a file of that many bytes read through
// OpenedFile.Capped, chunk bytes at a time (0: one byte at a time), and the line says how many came.
public final class OpenedFileHarness {
    private static String orNull(String text) {
        return "null".equals(text) ? null : text;
    }

    private static String json(String text) {
        if (text == null) return "null";
        StringBuilder out = new StringBuilder("\"");
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (c == '"' || c == '\\') out.append('\\').append(c);
            else if (c < 0x20 || c > 0x7e) out.append(String.format("\\u%04x", (int) c));
            else out.append(c);
        }
        return out.append('"').toString();
    }

    private static long readCapped(long limit, int bytes, int chunk) throws IOException {
        try (InputStream in = new OpenedFile.Capped(new ByteArrayInputStream(new byte[bytes]), limit)) {
            long total = 0;
            if (chunk == 0) {
                while (in.read() >= 0) total++;
                return total;
            }
            byte[] buffer = new byte[chunk];
            for (int count; (count = in.read(buffer, 0, chunk)) >= 0; ) total += count;
            return total;
        }
    }

    public static void main(String[] args) throws IOException {
        boolean best = args.length > 0 && "best".equals(args[0]);
        boolean capped = args.length > 0 && "capped".equals(args[0]);
        for (int i = best || capped ? 1 : 0; i < args.length; i++) {
            String[] parts = args[i].split("\\|", -1);
            if (best) {
                System.out.println("{\"arg\":" + json(args[i]) + ",\"best\":"
                        + json(OpenedFile.bestType(orNull(parts[0]), orNull(parts[1]))) + "}");
                continue;
            }
            if (capped) {
                long read = readCapped(Long.parseLong(parts[0]), Integer.parseInt(parts[1]), Integer.parseInt(parts[2]));
                System.out.println("{\"arg\":" + json(args[i]) + ",\"read\":" + read + "}");
                continue;
            }
            String name = orNull(parts[0]);
            String type = orNull(parts[1]);
            long size = Long.parseLong(parts[2]);
            String kind = OpenedFile.kind(name, type);
            System.out.println("{\"arg\":" + json(args[i])
                    + ",\"kind\":" + json(kind)
                    + ",\"problem\":" + json(OpenedFile.problem(kind, size))
                    + ",\"pageName\":" + json(OpenedFile.pageName(kind, name))
                    + ",\"pageType\":" + json(OpenedFile.pageType(kind, type))
                    + ",\"unreadable\":" + json(OpenedFile.unreadable(kind))
                    + ",\"limit\":" + (kind == null ? "null" : String.valueOf(OpenedFile.limit(kind))) + "}");
        }
    }
}
