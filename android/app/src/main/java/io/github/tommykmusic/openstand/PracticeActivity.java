package io.github.tommykmusic.openstand;

import android.Manifest;
import android.app.Activity;
import android.app.UiModeManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.OpenableColumns;
import android.view.View;
import android.view.Window;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.webkit.ScriptHandler;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

public final class PracticeActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/index.html";
    private static final String INCOMING = "/incoming-score/";
    private static final int PICK_FILE = 41;
    private static final int REQUEST_MIC = 42;
    // The same desktop Chrome User-Agent as desktop/main.mjs, so YouTube serves www.youtube.com.
    private static final String DESKTOP_USER_AGENT =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

    private WebView web;
    private boolean pageReady;
    private ValueCallback<Uri[]> picker;
    private PermissionRequest pendingMicRequest;
    private volatile Delivery delivery;

    // A file "Open with" hands over: a score, or an audio file the page opens as a recording
    // (OpenedFile). type: the MIME type of the File the page gets ("" to go by the name). limit: the
    // most bytes the page is handed (OpenedFile.Capped), and tooLarge what it says past them.
    private static final class Delivery {
        final Uri uri;
        final String name;
        final String type;
        final long limit;
        final String tooLarge;
        final String path = INCOMING + UUID.randomUUID();
        Delivery(Uri uri, String name, String type, String kind) {
            this.uri = uri;
            this.name = name;
            this.type = type;
            this.limit = OpenedFile.limit(kind);
            this.tooLarge = OpenedFile.problem(kind, limit + 1);
        }
    }

    // The bridge is visible to every frame, embedded YouTube players included, so a call must carry
    // this per-launch token, which onPageFinished hands to OpenStand's own page only. The /api/ routes
    // need it too (api below).
    private final String bridgeToken = UUID.randomUUID().toString();
    // The chooser's /api/fetch-audio (LinksProxy): https only, as the manifest allows.
    private final LinksProxy links = new LinksProxy(false, LinksProxy.AUDIO_LIMIT);
    // US Letter is the usual paper in these regions, A4 everywhere else (as in the desktop app).
    private static final List<String> LETTER_REGIONS = Arrays.asList("US", "CA", "MX", "PH", "CL", "CO", "VE", "PR");
    // The look (src/look.js): the choice in Settings, kept here too for the next start, and what the tablet
    // is set to, which the page asks for on System.
    private static final List<String> LOOKS = Arrays.asList("system", "light", "dark");
    private static final String LOOK = "look";
    private String look = "system"; // main thread only, like the next
    private int baseColor; // the app's background: the WebView's base colour and the bars' (showLook)
    private volatile boolean systemDark;
    private FrameLayout frame;
    private int printJobs; // open print jobs (main thread only)
    // Why key change for YouTube cannot work in this WebView ("old-webview" or "failed"), or null when it can.
    private volatile String ytPitchProblem = "failed";
    private String ytPitchScript; // the controller for YouTube's player (main thread only, like the next)
    private ScriptHandler ytPitchHandler; // while the controller is registered for YouTube's player

    private final class NativeBridge {
        // For src/youtube-pitch.js. It tells only whether YouTube key change works here, so unlike
        // printScore it needs no token.
        @JavascriptInterface
        public String ytPitchCapability() {
            String problem = ytPitchProblem;
            return problem == null ? "{\"available\":true}"
                    : "{\"available\":false,\"reason\":" + JSONObject.quote(problem) + "}";
        }

        // What the tablet is set to, "dark" or "light", for System. It tells nothing else, so it needs no
        // token either.
        @JavascriptInterface
        public String systemLook() {
            return systemDark ? "dark" : "light";
        }

        // "system", "light" or "dark", chosen in Settings.
        @JavascriptInterface
        public void setLook(final String choice, final String token) {
            if (!bridgeToken.equals(token) || !LOOKS.contains(choice)) return;
            runOnUiThread(() -> {
                if (web != null && !isDestroyed()) chooseLook(choice);
            });
        }

        // The tuner let go of the microphone (src/main.js releaseMicRoute). Run here, on the bridge
        // thread, so it keeps its order with the tuner's next opening.
        @JavascriptInterface
        public void micReleased(final String token) {
            if (!bridgeToken.equals(token)) return;
            releaseMicRoute();
        }

        @JavascriptInterface
        public void printScore(final String title, final String token) {
            if (!bridgeToken.equals(token)) return;
            runOnUiThread(() -> {
                if (web == null || isDestroyed()) return;
                PrintManager printManager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                if (printManager == null || !HOME.equals(web.getUrl())) {
                    tellPagePrintFinished(); // no job: the page must not wait for one
                    Toast.makeText(PracticeActivity.this, "Printing isn’t available on this device.", Toast.LENGTH_LONG).show();
                    return;
                }
                String jobName = (title == null || title.trim().isEmpty()) ? "OpenStand Score" : title.trim();
                PrintAttributes.MediaSize paper = LETTER_REGIONS.contains(Locale.getDefault().getCountry())
                        ? PrintAttributes.MediaSize.NA_LETTER
                        : PrintAttributes.MediaSize.ISO_A4;
                PrintAttributes attrs = new PrintAttributes.Builder().setMediaSize(paper).build();
                // A white base while printing: the app's own would show wherever the page paints nothing.
                web.setBackgroundColor(Color.WHITE);
                printJobs++;
                try {
                    printManager.print(jobName, new WhitePaperAdapter(web.createPrintDocumentAdapter(jobName)), attrs);
                } catch (RuntimeException error) {
                    printFinished();
                    Toast.makeText(PracticeActivity.this, "Printing isn’t available on this device.", Toast.LENGTH_LONG).show();
                }
            });
        }
    }

    // Opening the microphone, WebView asks Android for a communication device (Chromium's
    // AudioManagerAndroid, which MODIFY_AUDIO_SETTINGS lets it do) and never takes that back, so a
    // Bluetooth headset could stay in call mode, with music in call quality, after the tuner closed.
    // This takes OpenStand's request back and leaves other apps' alone. It must be the application
    // context's AudioManager, the instance WebView asked through. Android 12 and later; before that,
    // WebView only switched the speakerphone, which media playback ignores.
    private void releaseMicRoute() {
        if (Build.VERSION.SDK_INT < 31) return;
        AudioManager audio = (AudioManager) getApplicationContext().getSystemService(Context.AUDIO_SERVICE);
        if (audio != null) audio.clearCommunicationDevice();
    }

    // OpenStand's page keeps its score unchanged until a print job is over (main.js printScore), since
    // the WebView lays the job out after the bridge call returns: this tells it. Main thread only.
    private void tellPagePrintFinished() {
        if (web != null && !isDestroyed())
            web.evaluateJavascript("window.dispatchEvent(new Event('openstand-print-finished'));", null);
    }

    private void printFinished() {
        boolean last = --printJobs <= 0;
        tellPagePrintFinished();
        if (!last || web == null || isDestroyed()) return;
        printJobs = 0;
        web.setBackgroundColor(baseColor);
    }

    // The WebView's own print adapter, putting the app's own base back once the print job is over
    // (printed, saved or cancelled). The print framework calls all of these on the main thread.
    private final class WhitePaperAdapter extends PrintDocumentAdapter {
        private final PrintDocumentAdapter inner;
        private boolean finished;

        WhitePaperAdapter(PrintDocumentAdapter inner) {
            this.inner = inner;
        }

        @Override public void onStart() {
            inner.onStart();
        }

        @Override public void onLayout(PrintAttributes oldAttributes, PrintAttributes newAttributes,
                CancellationSignal cancellationSignal, LayoutResultCallback callback, Bundle extras) {
            inner.onLayout(oldAttributes, newAttributes, cancellationSignal, callback, extras);
        }

        @Override public void onWrite(PageRange[] pages, ParcelFileDescriptor destination,
                CancellationSignal cancellationSignal, WriteResultCallback callback) {
            inner.onWrite(pages, destination, cancellationSignal, callback);
        }

        @Override public void onFinish() {
            try {
                inner.onFinish();
            } finally {
                if (!finished) {
                    finished = true;
                    printFinished();
                }
            }
        }
    }

    private static boolean isNight(Configuration configuration) {
        return (configuration.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    // A choice in Settings.
    private void chooseLook(String choice) {
        if (choice.equals(look)) return;
        look = choice;
        getPreferences(MODE_PRIVATE).edit().putString(LOOK, choice).apply();
        tellAndroid();
        showLook();
    }

    // Android 12 and later keep the choice too: the launch screen shows it, and systemDark is then the
    // choice itself. MODE_NIGHT_AUTO gives the tablet's own setting back, whatever its description says of
    // the time of day (AOSP, UiModeManagerService.setApplicationNightMode), and onConfigurationChanged
    // hears of it a moment later. Told at every start as well, since Android can hold another choice than
    // the app: "Clear storage" on Android 12 empties only the app's, and a tablet updated from Android 11
    // has none yet.
    private void tellAndroid() {
        if (Build.VERSION.SDK_INT < 31) return;
        UiModeManager modes = getSystemService(UiModeManager.class);
        if (modes != null) modes.setApplicationNightMode("dark".equals(look) ? UiModeManager.MODE_NIGHT_YES
                : "light".equals(look) ? UiModeManager.MODE_NIGHT_NO : UiModeManager.MODE_NIGHT_AUTO);
    }

    // Everything around the page in the look that shows: the window, the bars and their icons, the WebView's
    // base colour, and by the theme Android's own dialogs. Main thread only.
    private void showLook() {
        boolean dark = "system".equals(look) ? systemDark : "dark".equals(look);
        baseColor = getColor(dark ? R.color.background_dark_look : R.color.background_light_look);
        setTheme(dark ? R.style.DarkLook : R.style.LightLook);
        Window window = getWindow();
        window.setBackgroundDrawable(new ColorDrawable(baseColor));
        window.setStatusBarColor(baseColor);
        window.setNavigationBarColor(baseColor);
        // Dark icons on the bars in the light look. Before Android 15 by the window's old flags, as in
        // androidx's WindowInsetsControllerCompat: Android 11 reads those too, and a light theme sets them.
        View decor = window.getDecorView();
        if (Build.VERSION.SDK_INT >= 35) {
            WindowInsetsController bars = decor.getWindowInsetsController();
            int darkIcons = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            if (bars != null) bars.setSystemBarsAppearance(dark ? 0 : darkIcons, darkIcons);
        } else {
            int darkIcons = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            int others = decor.getSystemUiVisibility() & ~darkIcons;
            decor.setSystemUiVisibility(dark ? others : others | darkIcons);
        }
        if (frame != null) frame.setBackgroundColor(baseColor);
        if (web != null && printJobs == 0) web.setBackgroundColor(baseColor);
    }

    // The tablet turned dark or light (at sunset, say), or the size or orientation changed. The activity is
    // not made again for any of them (android:configChanges), so the page and its music go on.
    @Override public void onConfigurationChanged(Configuration configuration) {
        super.onConfigurationChanged(configuration);
        if (isNight(configuration) == systemDark) return;
        systemDark = !systemDark;
        showLook();
        web.evaluateJavascript("window.dispatchEvent(new Event('openstand-system-look'));", null);
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        String saved = getPreferences(MODE_PRIVATE).getString(LOOK, "system");
        look = LOOKS.contains(saved) ? saved : "system";
        tellAndroid();
        systemDark = isNight(getResources().getConfiguration());
        showLook();
        web = new WebView(this);
        web.setBackgroundColor(baseColor);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.addJavascriptInterface(new NativeBridge(), "openstandAndroid");
        web.setWebViewClient(new LocalAssets());
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (picker != null) picker.onReceiveValue(null);
                Intent choose = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                choose.addCategory(Intent.CATEGORY_OPENABLE);
                choose.setType("*/*");
                picker = callback;
                try {
                    startActivityForResult(choose, PICK_FILE);
                } catch (android.content.ActivityNotFoundException error) {
                    picker = null;
                    callback.onReceiveValue(null);
                    Toast.makeText(PracticeActivity.this, "Install a document picker to open scores.", Toast.LENGTH_LONG).show();
                }
                return true;
            }

            @Override public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> {
                    boolean wantsAudio = false;
                    for (String res : request.getResources()) {
                        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                            wantsAudio = true;
                            break;
                        }
                    }
                    // Only OpenStand's own page (the tuner) may use the microphone, never an embedded video.
                    Uri origin = request.getOrigin();
                    boolean fromApp = origin != null && "https".equals(origin.getScheme()) && HOST.equals(origin.getHost());
                    if (!wantsAudio || !fromApp) {
                        request.deny();
                        return;
                    }
                    if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                        request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                    } else {
                        if (pendingMicRequest != null) pendingMicRequest.deny();
                        pendingMicRequest = request;
                        requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQUEST_MIC);
                    }
                });
            }
        });
        frame = new FrameLayout(this);
        frame.setBackgroundColor(baseColor);
        frame.addView(web);
        if (Build.VERSION.SDK_INT >= 35) {
            frame.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets bars = insets.getInsets(android.view.WindowInsets.Type.systemBars()
                        | android.view.WindowInsets.Type.displayCutout() | android.view.WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return insets;
            });
        }
        setContentView(frame);
        // A file handed over once: not again when the Activity is made again (after the system ended
        // the app in the background) or opened from Recents, which repeat the first intent.
        if (state == null && (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0) {
            receive(getIntent());
        }
        ytPitchProblem = prepareYouTubePitch();
        web.loadUrl(HOME);
    }

    // Key change for YouTube videos. The controller script, built into the web assets from
    // src/youtube-pitch/frame/, runs at the start of each youtube-nocookie document while it is registered,
    // before YouTube's own scripts, and stays dormant until OpenStand's page asks for another key. It is
    // registered only while the page's openstand-yt-key setting is on: src/youtube-pitch.js says which with
    // openstandYouTubeKey.postMessage("on" or "off"), before the page's first YouTube player and on every
    // switch. The WebView puts that object only into OpenStand's own page, from its first script on (so this
    // comes before the first loadUrl), and hands its messages to the main thread, where the frames the page
    // adds next are set up too: a player made after a switch loads as switched. Returns why key change
    // cannot work in this WebView, or null.
    private String prepareYouTubePitch() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
                || !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return "old-webview";
        try (InputStream in = getAssets().open("yt-pitch/inject.android.js")) {
            ByteArrayOutputStream script = new ByteArrayOutputStream();
            byte[] buffer = new byte[16384];
            for (int count; (count = in.read(buffer)) != -1; ) script.write(buffer, 0, count);
            ytPitchScript = script.toString("UTF-8");
            WebViewCompat.addWebMessageListener(web, "openstandYouTubeKey",
                    java.util.Collections.singleton("https://" + HOST),
                    (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
                        if (isMainFrame && message.getType() == WebMessageCompat.TYPE_STRING)
                            switchYouTubePitch("on".equals(message.getData()));
                    });
            return null;
        } catch (IOException | RuntimeException error) {
            return "failed";
        }
    }

    // Registers the controller for the YouTube documents that start loading from now on, or takes it away
    // from them; a document already loading keeps what it has (src/youtube-pitch.js replaces that player
    // when it must). Main thread only.
    private void switchYouTubePitch(boolean on) {
        if (ytPitchProblem != null || isDestroyed()) return;
        if (!on) {
            if (ytPitchHandler != null) ytPitchHandler.remove();
            ytPitchHandler = null;
        } else if (ytPitchHandler == null) {
            try {
                ytPitchHandler = WebViewCompat.addDocumentStartJavaScript(web, ytPitchScript,
                        java.util.Collections.singleton("https://www.youtube-nocookie.com"));
            } catch (RuntimeException error) {
                ytPitchProblem = "failed";
            }
        }
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQUEST_MIC && pendingMicRequest != null) {
            PermissionRequest req = pendingMicRequest;
            pendingMicRequest = null;
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                req.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
            } else {
                req.deny();
            }
        }
    }

    // Back closes what is open in the page: a menu, the tuner, the library, focus mode (openstandBack in
    // src/main.js). With nothing open it leaves the app.
    @Override public void onBackPressed() {
        web.evaluateJavascript("Boolean(window.openstandBack && window.openstandBack());", closed -> {
            if (!"true".equals(closed)) super.onBackPressed();
        });
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        receive(intent);
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK_FILE || picker == null) return;
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        picker.onReceiveValue(uri != null && "content".equals(uri.getScheme()) ? new Uri[]{uri} : null);
        picker = null;
    }

    private void receive(Intent intent) {
        Uri uri = intent == null ? null : intent.getData();
        if (uri == null || !Intent.ACTION_VIEW.equals(intent.getAction()) || !"content".equals(uri.getScheme())) return;
        String kind = null;
        try (Cursor cursor = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null)) {
            if (cursor == null || !cursor.moveToFirst()) throw new IOException();
            String name = cursor.getString(0);
            String providerType = null;
            try {
                providerType = getContentResolver().getType(uri);
            } catch (RuntimeException ignored) {}
            String type = OpenedFile.bestType(intent.getType(), providerType);
            // A score (by its extension, at most 32 MB) or an audio file (by extension or type, 150 MB).
            kind = OpenedFile.kind(name, type);
            String problem = OpenedFile.problem(kind, cursor.isNull(1) ? -1 : cursor.getLong(1));
            if (problem != null) {
                Toast.makeText(this, problem, Toast.LENGTH_LONG).show();
                return;
            }
            delivery = new Delivery(uri, OpenedFile.pageName(kind, name), OpenedFile.pageType(kind, type), kind);
            forwardIfReady();
        } catch (RuntimeException | IOException error) {
            Toast.makeText(this, OpenedFile.unreadable(kind), Toast.LENGTH_LONG).show();
        }
    }

    private void forwardIfReady() {
        Delivery item = delivery;
        if (!pageReady || item == null || !HOME.equals(web.getUrl())) return;
        String code = "(async()=>{const input=document.querySelector('input[type=file]');"
                + "if(!input)return;const response=await fetch(" + JSONObject.quote(item.path) + ");"
                + "if(!response.ok)throw Error();const blob=await response.blob();"
                + "if(blob.size>" + item.limit + "){alert(" + JSONObject.quote(item.tooLarge) + ");return;}"
                + "const transfer=new DataTransfer();transfer.items.add(new File([blob],"
                + JSONObject.quote(item.name) + ",{type:" + JSONObject.quote(item.type) + "}));input.files=transfer.files;"
                + "input.dispatchEvent(new Event('change',{bubbles:true}));})()"
                + ".catch(()=>alert('This file could not be read. Use Open to choose it again.'));";
        web.evaluateJavascript(code, null);
    }

    private final class LocalAssets extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (HOST.equals(uri.getHost())) return false;
            if (!request.isForMainFrame()) return false;
            // Only YouTube's own pages open in the system browser: https, youtube.com or one of its
            // subdomains (not evilyoutube.com), or youtu.be, with no port or user name, as on the desktop.
            String host = uri.getHost();
            if ("https".equals(uri.getScheme()) && host != null && uri.getPort() == -1 && uri.getUserInfo() == null
                    && (host.equals("youtube.com") || host.endsWith(".youtube.com") || host.equals("youtu.be"))) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (RuntimeException ignored) {}
            }
            return true;
        }

        @Override public void onPageFinished(WebView view, String url) {
            if (!HOME.equals(url)) return;
            // The bridge's token, for OpenStand's own page: this runs in the main frame only. The event is
            // for src/look.js.
            view.evaluateJavascript("window.__openstandBridgeToken=" + JSONObject.quote(bridgeToken)
                    + ";window.dispatchEvent(new Event('openstand-bridge-ready'));", null);
            pageReady = true;
            forwardIfReady();
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!HOST.equals(uri.getHost())) {
                // Allow HTTPS YouTube embed / API assets while blocking unexpected non-HTTPS requests
                return "https".equals(uri.getScheme()) ? null : missing();
            }
            if (!"https".equals(uri.getScheme()) || !"GET".equals(request.getMethod())) return missing();
            String path = uri.getPath();
            if (path == null || path.contains("..") || path.contains("\\")) return missing();
            try {
                if (path.startsWith("/api/")) return api(uri, path);
                if (path.startsWith(INCOMING)) {
                    Delivery item = delivery;
                    if (item == null || !item.path.equals(path)) return missing();
                    InputStream stream = getContentResolver().openInputStream(item.uri);
                    if (stream == null) return missing();
                    // At most one byte past the limit, also when the provider did not tell the size.
                    return new WebResourceResponse("application/octet-stream", null, 200, "OK",
                            java.util.Collections.singletonMap("Cache-Control", "no-store"),
                            new OpenedFile.Capped(stream, item.limit));
                }
                String name = path.equals("/") ? "index.html" : path.substring(1);
                String type = mimeType(name);
                return new WebResourceResponse(type, type.startsWith("text/") ? "UTF-8" : null, getAssets().open(name));
            } catch (IOException | RuntimeException error) {
                return missing();
            }
        }
    }

    // The /api/ routes answer OpenStand's own page only: an embedded YouTube frame can reach this host
    // too, so each request must carry the bridge token, which onPageFinished gives the main frame
    // alone. They run here, off the main thread; LinksProxy keeps the rules of desktop/links-proxy.mjs.
    private WebResourceResponse api(Uri uri, String path) {
        if (!bridgeToken.equals(uri.getQueryParameter("token"))) return answer(LinksProxy.error(403, "forbidden", null));
        switch (path) {
            case "/api/youtube-search": return youtubeSearch(uri.getQueryParameter("q"));
            case "/api/fetch-audio": return answer(links.fetchAudio(uri.getQueryParameter("url")));
            default: return answer(LinksProxy.error(404, "not-found", null));
        }
    }

    private static WebResourceResponse answer(LinksProxy.Answer answer) {
        String encoding = answer.mimeType.startsWith("application/json") ? "UTF-8" : null;
        return new WebResourceResponse(answer.mimeType, encoding, answer.status, answer.reason, answer.headers, answer.body);
    }

    // YouTube's results page, fetched exactly like the desktop app does: a phone User-Agent is
    // redirected to m.youtube.com, whose page the app cannot read. Upstream status codes (429 when
    // YouTube rate-limits, for example) are passed through so the app can explain them, and
    // X-YouTube-Final-Host names the host that answered (consent.youtube.com for the EU consent page).
    private static WebResourceResponse youtubeSearch(String query) {
        if (query == null || query.trim().isEmpty()) return status(400, "Bad Request");
        HttpURLConnection conn = null;
        try {
            String target = "https://www.youtube.com/results?search_query="
                    + URLEncoder.encode(query.trim(), "UTF-8") + "&hl=el";
            conn = (HttpURLConnection) new URL(target).openConnection();
            conn.setInstanceFollowRedirects(true);
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setRequestProperty("Accept-Language", "el,en;q=0.9");
            // Without a consent cookie, YouTube answers European visitors with its consent page.
            conn.setRequestProperty("Cookie", "SOCS=CAI");
            conn.setRequestProperty("User-Agent", DESKTOP_USER_AGENT);
            int code = conn.getResponseCode();
            // WebResourceResponse only accepts 100-599 without 3xx (an unfollowed redirect).
            if (code < 200 || code > 599 || (code >= 300 && code < 400)) {
                conn.disconnect();
                return status(502, "Bad Gateway");
            }
            InputStream body = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
            if (body == null) body = new ByteArrayInputStream(new byte[0]);
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-store");
            String finalHost = conn.getURL().getHost();
            if (finalHost != null) headers.put("X-YouTube-Final-Host", finalHost);
            return new WebResourceResponse("text/html", "UTF-8", code,
                    reasonPhrase(code, conn.getResponseMessage()), headers, body);
        } catch (IOException | RuntimeException error) {
            if (conn != null) conn.disconnect();
            return status(502, "Bad Gateway");
        }
    }

    // WebResourceResponse throws on an empty or non-ASCII reason phrase (HTTP/2 has none at all).
    private static String reasonPhrase(int code, String message) {
        String phrase = message == null ? "" : message.trim();
        boolean usable = !phrase.isEmpty();
        for (int i = 0; usable && i < phrase.length(); i++) {
            char c = phrase.charAt(i);
            usable = c >= 0x20 && c < 0x7F;
        }
        if (usable) return phrase;
        return code < 400 ? "OK" : "Error";
    }

    private static WebResourceResponse status(int code, String reason) {
        return new WebResourceResponse("text/plain", "UTF-8", code, reason,
                java.util.Collections.singletonMap("Cache-Control", "no-store"), new ByteArrayInputStream(new byte[0]));
    }

    private static String mimeType(String name) {
        String extension = name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        switch (extension) {
            case "html": return "text/html";
            case "js": case "mjs": return "text/javascript";
            case "css": return "text/css";
            case "svg": return "image/svg+xml";
            case "png": return "image/png";
            case "ico": return "image/x-icon";
            case "webmanifest": return "application/manifest+json";
            case "json": return "application/json";
            case "mp3": return "audio/mpeg";
            case "flac": return "audio/flac";
            case "woff": return "font/woff";
            case "woff2": return "font/woff2";
            case "ttf": return "font/ttf";
            case "xml": case "musicxml": return "application/xml";
            case "txt": return "text/plain";
            default: return "application/octet-stream";
        }
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
    }

    // The page lets go of the microphone when it goes to the background (visibilitychange), which takes
    // the route back too; this is the backstop. Android calls onStop just before the page hears it is
    // hidden, so this usually clears a route whose stream stops a moment later. The tuner opens the
    // microphone again on return.
    @Override protected void onStop() {
        super.onStop();
        releaseMicRoute();
    }

    @Override protected void onDestroy() {
        if (picker != null) picker.onReceiveValue(null);
        if (pendingMicRequest != null) pendingMicRequest.deny();
        web.destroy();
        super.onDestroy();
    }
}
