package io.github.tommykmusic.openstand;

import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;

// A file another app asks OpenStand to open ("Open with", a VIEW intent): a score, or an audio file,
// which the page opens as a recording. The rules of desktop/open-file.mjs: the name's
// extension decides first (Downloads labels most files application/octet-stream), then for audio
// the MIME type, as src/practice/sessions.js decides on the page. Scores still need their extension.
// Plain Java, for tests/android-opened-file-jvm.test.mjs.
final class OpenedFile {
    static final String SCORE = "score";
    static final String AUDIO = "audio";
    static final long SCORE_LIMIT = 32L * 1024 * 1024;
    // As large as a downloaded link's audio may be.
    static final long AUDIO_LIMIT = LinksProxy.AUDIO_LIMIT;

    private static final List<String> SCORE_EXTENSIONS = Arrays.asList("sib", "mxl", "xml", "musicxml");
    private static final List<String> AUDIO_EXTENSIONS =
            Arrays.asList("mp3", "m4a", "aac", "wav", "flac", "ogg", "oga", "opus", "webm", "mp4");

    private OpenedFile() {}

    private static String extension(String name) {
        if (name == null) return "";
        int dot = name.lastIndexOf('.');
        return dot < 0 ? "" : name.substring(dot + 1).toLowerCase(Locale.ROOT);
    }

    private static String bareType(String type) {
        if (type == null) return "";
        int semicolon = type.indexOf(';');
        return (semicolon < 0 ? type : type.substring(0, semicolon)).trim().toLowerCase(Locale.ROOT);
    }

    // An audio type a browser can play: audio/* but MIDI and playlists, Ogg, and the audio in video.
    static boolean isAudioType(String type) {
        String bare = bareType(type);
        if (bare.equals("application/ogg") || bare.equals("video/mp4") || bare.equals("video/webm")) return true;
        return bare.startsWith("audio/") && bare.length() > 6
                && !bare.matches("audio/(x-)?(midi|mid|mpegurl|scpls)");
    }

    // The type to go by: the intent's, unless it has none, or only a wildcard ("audio/*") where the
    // provider names a precise audio type.
    static String bestType(String intentType, String providerType) {
        if (intentType == null) return providerType;
        if (intentType.contains("*") && providerType != null && !providerType.contains("*") && isAudioType(providerType)) {
            return providerType;
        }
        return intentType;
    }

    // SCORE, AUDIO, or null for a file OpenStand does not open. name: the provider's display name
    // (may be null); type: the intent's or the provider's MIME type (may be null).
    static String kind(String name, String type) {
        String extension = extension(name);
        if (SCORE_EXTENSIONS.contains(extension)) return SCORE;
        if (AUDIO_EXTENSIONS.contains(extension)) return AUDIO;
        return isAudioType(type) ? AUDIO : null;
    }

    // Why the file cannot be opened, or null when it can. size: bytes, or -1 when the provider does
    // not say (the file is read then, and refused past its limit: Capped).
    static String problem(String kind, long size) {
        if (kind == null) return "Choose a score or an audio file.";
        if (AUDIO.equals(kind)) return size > AUDIO_LIMIT ? "Choose a recording smaller than 150 MB." : null;
        return size > SCORE_LIMIT ? "Choose a score smaller than 32 MB." : null;
    }

    // The most bytes OpenStand opens of a file of this kind (problem).
    static long limit(String kind) {
        return AUDIO.equals(kind) ? AUDIO_LIMIT : SCORE_LIMIT;
    }

    // The file as the page reads it: it ends after limit + 1 bytes, so a file whose provider did not
    // tell its size never fills the WebView's memory, and the page sees it is over the limit
    // (PracticeActivity.forwardIfReady).
    static final class Capped extends FilterInputStream {
        private long left;

        Capped(InputStream in, long limit) {
            super(in);
            left = limit + 1;
        }

        @Override public int read() throws IOException {
            if (left <= 0) return -1;
            int value = super.read();
            if (value >= 0) left--;
            return value;
        }

        @Override public int read(byte[] buffer, int offset, int length) throws IOException {
            if (left <= 0) return -1;
            int count = super.read(buffer, offset, (int) Math.min(length, left));
            if (count > 0) left -= count;
            return count;
        }

        @Override public long skip(long count) throws IOException {
            long skipped = super.skip(Math.min(count, left));
            left -= skipped;
            return skipped;
        }

        @Override public int available() throws IOException {
            return (int) Math.min(super.available(), left);
        }

        @Override public boolean markSupported() {
            return false;
        }
    }

    // The name the page gets: the display name, or "Recording" for audio that has none.
    static String pageName(String kind, String name) {
        if (name != null && !name.trim().isEmpty()) return name;
        return AUDIO.equals(kind) ? "Recording" : "";
    }

    // The MIME type of the File the page gets: for audio, the provider's when it is an audio type
    // (audio/ogg for application/ogg, which the page does not take as audio), else "" (the page goes
    // by the name). A score's is "" as before.
    static String pageType(String kind, String type) {
        if (!AUDIO.equals(kind) || !isAudioType(type)) return "";
        String bare = bareType(type);
        return bare.equals("application/ogg") ? "audio/ogg" : bare;
    }

    // The toast when the file could not be read at all.
    static String unreadable(String kind) {
        return AUDIO.equals(kind)
                ? "Open the recording with OpenStand’s file picker."
                : "Open the score with OpenStand’s file picker.";
    }
}
