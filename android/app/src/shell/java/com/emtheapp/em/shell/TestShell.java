package com.emtheapp.em.shell;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.os.Process;
import android.webkit.WebView;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URISyntaxException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Native selection and verified local assets, independent of the loaded JavaScript.
 *
 * Every server URL has its own WebView data directory. Android fixes a process's data directory when the first
 * WebView is created, so the selected build is chosen when the process starts, and choosing another build restarts
 * the process.
 */
final class TestShell {

    static final String MAIN_ADDRESS = "https://main.emthought.space";
    /** Network work for the switcher and the loading page, kept off the main thread. */
    static final ExecutorService background = Executors.newCachedThreadPool();

    private static final Pattern IPV4 = Pattern.compile("\\d{1,3}(\\.\\d{1,3}){3}");
    private static TestShell shared;
    private static boolean storageChosen;

    final List<ShellBuild> builds = new ArrayList<>();
    private final SharedPreferences preferences;
    private final File downloads;
    private String selectedAddress;
    /** The short SHA the selected build reported once it rendered, from em's `em-commit` meta tag. */
    private String runningCommit;

    /** A server and its optional verified download. Storage belongs to the normalized server URL. */
    static final class ShellBuild {

        final String address;
        final String storageId;
        String folder;
        String revision;
        /** The pull request a preview was opened from, for its row in the switcher. */
        Integer pr;
        /** A name for the switcher row: a pull request title or a dev server's branch. */
        String title;
        /** The commit a pull request's preview was built from, recorded when it was opened. */
        String commit;

        ShellBuild(String address) {
            this.address = address;
            this.storageId = storageIdentifier(address);
        }

        /** Copies the build, so a download can add its folder without changing the saved one. */
        ShellBuild copy() {
            ShellBuild copy = new ShellBuild(address);
            copy.folder = folder;
            copy.revision = revision;
            copy.pr = pr;
            copy.title = title;
            copy.commit = commit;
            return copy;
        }

        /** Serializes the native metadata. */
        JSONObject toJSON() throws JSONException {
            return new JSONObject()
                .put("address", address)
                .putOpt("folder", folder)
                .putOpt("revision", revision)
                .putOpt("pr", pr)
                .putOpt("title", title)
                .putOpt("commit", commit);
        }

        /** Restores a saved build; its storage is derived from the address again rather than stored. */
        static ShellBuild fromJSON(JSONObject json) throws JSONException {
            ShellBuild build = new ShellBuild(json.getString("address"));
            build.folder = json.optString("folder", null);
            build.revision = json.optString("revision", null);
            build.pr = json.has("pr") ? json.getInt("pr") : null;
            build.title = json.optString("title", null);
            build.commit = json.optString("commit", null);
            return build;
        }
    }

    /** What downloading a build reports as it goes. Called on a background thread. */
    interface MirrorListener {
        /** The manifest was read, listing this many files and bytes. */
        void manifest(int files, long bytes);

        /** A file was downloaded and matched the hash in the manifest. */
        void file(String path, int size);

        /** Nothing is downloaded, and the server is opened live for this reason. */
        void live(String reason);
    }

    /** A failure whose message is shown to the user as it is. */
    static final class ShellError extends Exception {

        ShellError(String message) {
            super(message);
        }
    }

    /**
     * Starts at published main and restores URL-based selections.
     *
     * Choosing a build leaves a marker naming the previous one. The restart that opens the chosen build is its first
     * launch; if it has not rendered em by the launch after that, the shell rolls back to the previous build.
     */
    private TestShell(Context context) {
        preferences = context.getSharedPreferences("shell", Context.MODE_PRIVATE);
        downloads = new File(context.getFilesDir(), "TestShell");
        try {
            JSONArray saved = new JSONArray(preferences.getString("shell.servers", "[]"));
            for (int i = 0; i < saved.length(); i++) builds.add(ShellBuild.fromJSON(saved.getJSONObject(i)));
        } catch (JSONException ignored) {
            builds.clear();
        }
        if (builds.stream().noneMatch(build -> build.address.equals(MAIN_ADDRESS))) builds.add(0, new ShellBuild(MAIN_ADDRESS));
        selectedAddress = preferences.getString("shell.selectedServer", MAIN_ADDRESS);
        String fallback = preferences.getString("shell.unconfirmedServer", null);
        if (fallback == null) return;
        if (preferences.getInt("shell.unconfirmedLaunches", 0) == 0) {
            preferences.edit().putInt("shell.unconfirmedLaunches", 1).commit();
            return;
        }
        try {
            ShellBuild previous = ShellBuild.fromJSON(new JSONObject(fallback));
            builds.removeIf(build -> build.address.equals(previous.address));
            builds.add(previous);
            selectedAddress = previous.address;
        } catch (JSONException ignored) {
            // An unreadable marker leaves the selection as it is.
        }
        preferences.edit().remove("shell.unconfirmedServer").remove("shell.unconfirmedLaunches").commit();
        save();
    }

    /** Returns the process's shell, created on first use. */
    static synchronized TestShell get(Context context) {
        if (shared == null) shared = new TestShell(context.getApplicationContext());
        return shared;
    }

    /** Returns the selected build, or main when the selection is missing. */
    ShellBuild selected() {
        return builds.stream().filter(build -> build.address.equals(selectedAddress)).findFirst().orElse(builds.get(0));
    }

    /** Returns the commit the selected build reported once it rendered, if any. */
    String runningCommit() {
        return runningCommit;
    }

    /**
     * Points this process's WebViews at the selected build's data directory. Chromium keeps cookies, localStorage,
     * IndexedDB, OPFS, Cache Storage and service workers there, so each server URL has separate data. It must run
     * before the process creates its first WebView, and only once.
     */
    void chooseStorage() {
        if (storageChosen) return;
        WebView.setDataDirectorySuffix("shell-" + selected().storageId);
        storageChosen = true;
    }

    /** Commits the selection and the rollback marker before the process restarts. */
    void select(ShellBuild build) {
        try {
            preferences
                .edit()
                .putString("shell.unconfirmedServer", selected().toJSON().toString())
                .putInt("shell.unconfirmedLaunches", 0)
                .commit();
        } catch (JSONException ignored) {
            // Without a marker the selection simply cannot roll back.
        }
        builds.removeIf(saved -> saved.address.equals(build.address));
        builds.add(build);
        selectedAddress = build.address;
        runningCommit = null;
        save();
    }

    /** Clears the launch marker only after the selected page has rendered em, and records the commit it reported. */
    void confirmLaunch(String commit) {
        preferences.edit().remove("shell.unconfirmedServer").remove("shell.unconfirmedLaunches").apply();
        runningCommit = commit == null || commit.isEmpty() || commit.equals("unknown") ? null : commit;
    }

    /** Saves only native metadata, never thoughtspace contents. Written synchronously, since a restart follows. */
    void save() {
        JSONArray saved = new JSONArray();
        try {
            for (ShellBuild build : builds) saved.put(build.toJSON());
        } catch (JSONException ignored) {
            return;
        }
        preferences.edit().putString("shell.servers", saved.toString()).putString("shell.selectedServer", selectedAddress).commit();
    }

    /** Recognizes literal local addresses without trusting public DNS names as private hosts. */
    static boolean isLocal(String host) {
        if (host == null) return false;
        if (host.equals("localhost") || host.endsWith(".local")) return true;
        if (!IPV4.matcher(host).matches()) return false;
        int[] parts = new int[4];
        String[] text = host.split("\\.");
        for (int i = 0; i < 4; i++) {
            parts[i] = Integer.parseInt(text[i]);
            if (parts[i] > 255) return false;
        }
        return (
            parts[0] == 127 ||
            parts[0] == 10 ||
            (parts[0] == 192 && parts[1] == 168) ||
            (parts[0] == 172 && parts[1] >= 16 && parts[1] <= 31) ||
            (parts[0] == 169 && parts[1] == 254)
        );
    }

    /** Accepts explicit em hosts and private development servers, refusing credentials and deep paths. */
    static String validate(String address) throws ShellError {
        URI uri;
        try {
            uri = new URI(address.trim());
        } catch (URISyntaxException error) {
            uri = null;
        }
        String scheme = uri == null || uri.getScheme() == null ? null : uri.getScheme().toLowerCase(Locale.ROOT);
        String host = uri == null || uri.getHost() == null ? null : uri.getHost().toLowerCase(Locale.ROOT);
        String path = uri == null ? null : uri.getRawPath();
        if (
            host == null ||
            uri.getRawUserInfo() != null ||
            uri.getRawQuery() != null ||
            uri.getRawFragment() != null ||
            !(path == null || path.isEmpty() || path.equals("/")) ||
            !(scheme.equals("http") || scheme.equals("https"))
        ) {
            throw new ShellError("Enter a root http(s) address, without credentials or query parameters.");
        }
        boolean preview = host.startsWith("em-") && host.endsWith("-cybersemics.vercel.app");
        if (!isLocal(host) && !(scheme.equals("https") && (host.equals("main.emthought.space") || preview))) {
            throw new ShellError(
                "Only main.emthought.space, em previews under cybersemics.vercel.app, and local network addresses are allowed."
            );
        }
        int port = uri.getPort();
        boolean defaultPort = (scheme.equals("https") && port == 443) || (scheme.equals("http") && port == 80);
        return scheme + "://" + host + (port == -1 || defaultPort ? "" : ":" + port);
    }

    /** Derives a stable storage identity from the complete normalized server origin, as the iOS shell does. */
    static String storageIdentifier(String address) {
        try {
            ByteBuffer bytes = ByteBuffer.wrap(MessageDigest.getInstance("SHA-256").digest(address.getBytes(StandardCharsets.UTF_8)));
            return new UUID(bytes.getLong(), bytes.getLong()).toString();
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }

    /** Creates a live selection using the same URL identity for main, previews, and dev servers. */
    ShellBuild live(String address) throws ShellError {
        return new ShellBuild(validate(address));
    }

    /** Downloads to an inactive directory, verifying every file before returning a selectable build. */
    ShellBuild mirror(ShellBuild build, MirrorListener progress) throws Exception {
        URI base = URI.create(validate(build.address));
        if (isLocal(base.getHost())) {
            progress.live("Dev servers always load live.");
            return build;
        }
        HttpURLConnection manifestConnection = connect(base, "build-manifest.json");
        int status = manifestConnection.getResponseCode();
        String type = manifestConnection.getContentType();
        // Existing deployments rewrite missing files to index.html; those remain live.
        if (status == 404 || (type != null && type.contains("text/html"))) {
            manifestConnection.disconnect();
            progress.live("This deployment has no build manifest, so it loads live and needs a network.");
            return build;
        }
        if (status != 200) {
            manifestConnection.disconnect();
            throw new ShellError("Manifest returned HTTP " + status + ".");
        }
        JSONObject manifest;
        JSONArray files;
        try {
            manifest = new JSONObject(new String(read(manifestConnection), StandardCharsets.UTF_8));
            files = manifest.getJSONArray("files");
        } catch (JSONException error) {
            throw new ShellError("Invalid build manifest.");
        }
        Set<String> paths = new HashSet<>();
        long total = 0;
        boolean valid = files.length() > 0 && files.length() < 2000;
        for (int i = 0; valid && i < files.length(); i++) {
            JSONObject file = files.getJSONObject(i);
            String path = file.getString("path");
            long size = file.getLong("size");
            total += size;
            valid = paths.add(path) && safePath(path) && size >= 0 && size < 50_000_000;
        }
        if (!valid || !paths.contains("index.html") || total >= 200_000_000) throw new ShellError("Invalid build manifest.");
        progress.manifest(files.length(), total);
        File folder = new File(downloads, UUID.randomUUID().toString().toUpperCase(Locale.ROOT));
        if (!folder.mkdirs()) throw new ShellError("Could not create a folder for the download.");
        try {
            for (int i = 0; i < files.length(); i++) {
                if (Thread.currentThread().isInterrupted()) throw new InterruptedException();
                JSONObject file = files.getJSONObject(i);
                String path = file.getString("path");
                int size = file.getInt("size");
                HttpURLConnection connection = connect(base, path);
                byte[] bytes = connection.getResponseCode() == 200 ? read(connection) : null;
                if (bytes == null || bytes.length != size || !sha256(bytes).equals(file.getString("sha256"))) {
                    throw new ShellError("Build verification failed: " + path);
                }
                File target = new File(folder, path);
                File parent = target.getParentFile();
                if (parent != null) parent.mkdirs();
                try (FileOutputStream output = new FileOutputStream(target)) {
                    output.write(bytes);
                }
                progress.file(path, size);
            }
        } catch (Exception error) {
            delete(folder);
            throw error;
        }
        ShellBuild mirrored = build.copy();
        mirrored.folder = folder.getName();
        mirrored.revision = manifest.optString("commit", null);
        return mirrored;
    }

    /** Keeps a manifest from escaping its staging folder or rewriting a remote URL. */
    static boolean safePath(String path) {
        if (
            path.isEmpty() ||
            path.startsWith("/") ||
            path.contains("\\") ||
            path.contains("%") ||
            path.contains(":") ||
            path.contains("?") ||
            path.contains("#")
        ) {
            return false;
        }
        for (String part : path.split("/", -1)) {
            if (part.isEmpty() || part.equals(".") || part.equals("..")) return false;
        }
        return true;
    }

    /** Resolves only shell-owned folder names, never a stored arbitrary filesystem path. */
    File localFolder(ShellBuild build) {
        if (build.folder == null) return null;
        try {
            UUID.fromString(build.folder);
        } catch (IllegalArgumentException error) {
            return null;
        }
        File folder = new File(downloads, build.folder);
        return new File(folder, "index.html").exists() ? folder : null;
    }

    /**
     * Opens the shell again in a new process, which picks up the newly selected build and its data directory.
     *
     * A process cannot reliably relaunch itself as it exits, so a short-lived activity in its own process kills this one
     * and starts the shell, as Jake Wharton's ProcessPhoenix does.
     */
    static void restart(Activity activity) {
        activity.startActivity(new Intent(activity, RestartActivity.class).putExtra("pid", Process.myPid()));
        activity.finish();
        Runtime.getRuntime().exit(0);
    }

    /** Runs in the `:shellrestart` process and relaunches the shell once its old process is gone. */
    public static final class RestartActivity extends Activity {

        @Override
        protected void onCreate(Bundle savedInstanceState) {
            super.onCreate(savedInstanceState);
            Process.killProcess(getIntent().getIntExtra("pid", -1));
            startActivity(new Intent(this, ShellActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
            finish();
            Runtime.getRuntime().exit(0);
        }
    }

    /** Opens a file under a server root, without following redirects off the selected origin. */
    private static HttpURLConnection connect(URI base, String path) throws IOException {
        try {
            URI target = new URI(base.getScheme(), null, base.getHost(), base.getPort(), "/" + path, null, null);
            HttpURLConnection connection = (HttpURLConnection) target.toURL().openConnection();
            // Keeps a download on its selected origin, including Vercel authentication redirects.
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(30_000);
            connection.setReadTimeout(30_000);
            return connection;
        } catch (URISyntaxException error) {
            throw new IOException(error);
        }
    }

    /** Reads a response body completely. */
    static byte[] read(HttpURLConnection connection) throws IOException {
        try (InputStream input = connection.getInputStream()) {
            return readAll(input);
        } finally {
            connection.disconnect();
        }
    }

    /** Reads a stream to its end. */
    static byte[] readAll(InputStream input) throws IOException {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] buffer = new byte[64 * 1024];
        for (int count; (count = input.read(buffer)) != -1; ) output.write(buffer, 0, count);
        return output.toByteArray();
    }

    /** Returns the lowercase hex SHA-256 of some bytes. */
    private static String sha256(byte[] bytes) throws NoSuchAlgorithmException {
        StringBuilder hex = new StringBuilder();
        for (byte value : MessageDigest.getInstance("SHA-256").digest(bytes)) hex.append(String.format("%02x", value));
        return hex.toString();
    }

    /** Removes a partial download. */
    private static void delete(File file) {
        File[] children = file.listFiles();
        if (children != null) for (File child : children) delete(child);
        file.delete();
    }
}
