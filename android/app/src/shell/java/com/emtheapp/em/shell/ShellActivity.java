package com.emtheapp.em.shell;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.webkit.SslErrorHandler;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import androidx.core.content.pm.ShortcutInfoCompat;
import androidx.core.content.pm.ShortcutManagerCompat;
import androidx.core.graphics.drawable.IconCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.emtheapp.em.MainActivity;
import com.emtheapp.em.R;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import com.getcapacitor.CapConfig;
import com.getcapacitor.ServerPath;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Locale;
import java.util.concurrent.Future;
import org.json.JSONObject;

/**
 * The development build's bridge activity replaces {@link MainActivity} after the launcher checks for updates.
 * It loads the build selected in the switcher, live from its server or from a verified download, in that
 * build's own WebView data directory.
 */
public class ShellActivity extends MainActivity {

    static final String ACTION_CHANGE_BUILD = "com.emtheapp.em.shell.CHANGE_BUILD";

    /** Waits for a verified update before BridgeActivity creates its WebView. */
    public static final class Launcher extends Activity {
        private final Handler handler = new Handler(Looper.getMainLooper());
        private Future<?> update;
        private final Runnable timeout = () -> open(null);

        @Override
        protected void onCreate(Bundle state) {
            super.onCreate(state);
            TestShell shell = TestShell.get(this);
            TestShell.ShellBuild current = shell.selected();
            if (shell.skipUpdate || (current.pr == null && !shell.mainAddress.equals(current.address))) {
                open(null);
                return;
            }
            FrameLayout frame = new FrameLayout(this);
            // Keep a cached launch quiet until the manifest confirms there's something to download.
            ProgressBar spinner = new ProgressBar(this);
            if (shell.localFolder(current) != null) spinner.setVisibility(View.GONE);
            frame.addView(spinner, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
            setContentView(frame);
            handler.postDelayed(timeout, 30_000);
            update = TestShell.background.submit(() -> {
                try {
                    TestShell.ShellBuild next = shell.launchUpdate(current, (files, bytes) ->
                        handler.post(() -> spinner.setVisibility(View.VISIBLE)));
                    handler.post(() -> open(next));
                } catch (Exception ignored) {
                    handler.post(timeout);
                }
            });
        }

        /** Discards late responses after a timeout or a Change Build shortcut. */
        private void open(TestShell.ShellBuild next) {
            if (isFinishing() || isDestroyed()) return;
            TestShell shell = TestShell.get(this);
            if (update == null || !shell.skipUpdate) {
                if (next != null) shell.select(next, false);
                startActivity(new Intent(this, ShellActivity.class));
            }
            finish();
        }

        @Override
        protected void onDestroy() {
            handler.removeCallbacksAndMessages(null);
            if (update != null) update.cancel(true);
            super.onDestroy();
        }
    }

    /** Reports the running commit, which em's build names in a meta tag, once em has rendered. */
    private static final String READY_SCRIPT = """
        (() => {
            if (window.top !== window) return;
            const ready = () => document.querySelector('[data-app="em"]')?.children.length > 0;
            const report = () => shellReady.postMessage(document.querySelector('meta[name="em-commit"]')?.content ?? '');
            const observer = new MutationObserver(() => {
                if (ready()) { observer.disconnect(); report(); }
            });
            observer.observe(document, { childList: true, subtree: true });
        })();
        """;

    /** Chooses the selected build's storage and address before Capacitor creates its bridge. */
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        TestShell shell = TestShell.get(this);
        shell.skipUpdate = true;
        TestShell.ShellBuild selected = shell.selected();
        shell.chooseStorage();
        File folder = shell.localFolder(selected);
        config = shellConfig(folder == null ? selected.address : null);
        if (folder != null) bridgeBuilder.setServerPath(new ServerPath(ServerPath.PathType.BASE_PATH, folder.getAbsolutePath()));
        super.onCreate(savedInstanceState);
        // MainActivity trusts every certificate in debuggable builds; the shell trusts self-signed ones only on local hosts.
        // No page has loaded far enough to meet a certificate before this replacement.
        bridge.setWebViewClient(new LocalCertificateClient(bridge));
        ShortcutManagerCompat.setDynamicShortcuts(
            this,
            Collections.singletonList(
                new ShortcutInfoCompat.Builder(this, "shell.changeBuild")
                    .setShortLabel("Change Build")
                    .setIcon(IconCompat.createWithResource(this, R.drawable.shell_change_build))
                    .setIntent(new Intent(ACTION_CHANGE_BUILD).setClass(this, ShellActivity.class))
                    .build()
            )
        );
    }

    /** Installs the readiness report on the WebView the layout created, before the bridge loads the first page. */
    @Override
    protected void load() {
        WebView webView = findViewById(com.getcapacitor.android.R.id.webview);
        TestShell shell = TestShell.get(this);
        if (shell.localFolder(shell.selected()) != null) {
            // The verified folder owns offline loading. A worker could serve the previous commit on first navigation.
            webView.getSettings().setCacheMode(android.webkit.WebSettings.LOAD_NO_CACHE);
            if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
                WebViewCompat.addDocumentStartJavaScript(webView,
                    "delete Navigator.prototype.serviceWorker", Collections.singleton("https://localhost"));
            }
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addWebMessageListener(webView, "shellReady", Collections.singleton("*"), (view, message, origin, isMainFrame, reply) -> {
                if (isMainFrame) TestShell.get(this).confirmLaunch(message.getData());
            });
            WebViewCompat.addDocumentStartJavaScript(webView, READY_SCRIPT, Collections.singleton("*"));
        } else {
            // Without a way to hear from the page, a launch cannot be checked, so it is not rolled back.
            TestShell.get(this).confirmLaunch(null);
        }
        super.load();
    }

    /** Opens the switcher from the launcher shortcut; the app itself shows no build controls. */
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (intent != null && ACTION_CHANGE_BUILD.equals(intent.getAction())) {
            startActivity(new Intent(this, ShellSwitcherActivity.class));
        }
    }

    /**
     * Writes Capacitor's packaged configuration with the selected server, or without a server to serve a download from
     * disk, and loads it. Everything else, such as plugin settings, stays as packaged.
     */
    private CapConfig shellConfig(String address) {
        try (InputStream input = getAssets().open("capacitor.config.json")) {
            JSONObject json = new JSONObject(new String(TestShell.readAll(input), StandardCharsets.UTF_8));
            JSONObject server = json.optJSONObject("server") != null ? json.getJSONObject("server") : new JSONObject();
            if (address != null) server.put("url", address);
            else server.remove("url");
            json.put("server", server);
            File directory = new File(getFilesDir(), "shell-config");
            directory.mkdirs();
            try (FileOutputStream output = new FileOutputStream(new File(directory, "capacitor.config.json"))) {
                output.write(json.toString().getBytes(StandardCharsets.UTF_8));
            }
            return CapConfig.loadFromFile(this, directory.getPath());
        } catch (Exception error) {
            throw new IllegalStateException("The test shell could not prepare Capacitor's configuration.", error);
        }
    }

    /** Accepts self-signed certificates for local development hosts only, and refuses them everywhere else. */
    private static final class LocalCertificateClient extends BridgeWebViewClient {

        LocalCertificateClient(Bridge bridge) {
            super(bridge);
        }

        @Override
        public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
            String host = Uri.parse(error.getUrl()).getHost();
            if (host != null && TestShell.isLocal(host.toLowerCase(Locale.ROOT))) handler.proceed();
            else handler.cancel();
        }
    }
}
