package com.emtheapp.em.shell;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Reads the open pull requests and their preview deployments from GitHub, without credentials.
 *
 * GitHub limits requests without a token per network, so the list is refreshed at most once a minute and kept across
 * launches, and launch checks skip deployment lookup for unchanged downloads. Every method that reaches the network
 * blocks, so callers run it on {@link TestShell#background}.
 */
final class ShellGitHub {

    private static final String API = "https://api.github.com/repos/cybersemics/em/";
    private static ShellGitHub shared;

    private final SharedPreferences preferences;
    /** The commit at the head of main, read over git rather than the API, so it needs none of the hourly limit. */
    volatile String mainSHA;
    volatile List<Pull> pulls;
    volatile String pullsError;
    private volatile long pullsLoadedAt;

    /** An open pull request and the commit its preview deployment is built from. */
    static final class Pull {

        final int number;
        final String title;
        final String headSHA;

        Pull(int number, String title, String headSHA) {
            this.number = number;
            this.title = title;
            this.headSHA = headSHA;
        }

        /** Reads a pull request from GitHub's response, or from the copy kept on the device. */
        static Pull fromJSON(JSONObject json) throws JSONException {
            String sha = json.has("head") ? json.getJSONObject("head").getString("sha") : json.getString("headSHA");
            return new Pull(json.getInt("number"), json.getString("title"), sha);
        }
    }

    /** Shows the last list straight away; it stays when GitHub's limit or the network stops a refresh. */
    private ShellGitHub(Context context) {
        preferences = context.getSharedPreferences("shell", Context.MODE_PRIVATE);
        mainSHA = preferences.getString("shell.github.main", null);
        String saved = preferences.getString("shell.github.pulls", null);
        try {
            pulls = saved == null ? null : parsePulls(new JSONArray(saved));
        } catch (JSONException ignored) {
            pulls = null;
        }
    }

    /** Returns the process's GitHub reader, created on first use. */
    static synchronized ShellGitHub get(Context context) {
        if (shared == null) shared = new ShellGitHub(context.getApplicationContext());
        return shared;
    }

    /** Refreshes the most recently updated open pull requests. */
    void loadPulls() {
        if (pullsLoadedAt != 0 && System.currentTimeMillis() - pullsLoadedAt < 60_000) return;
        pullsLoadedAt = System.currentTimeMillis();
        try {
            JSONArray response = new JSONArray(get("pulls?state=open&sort=updated&direction=desc&per_page=20"));
            pulls = parsePulls(response);
            JSONArray saved = new JSONArray();
            for (Pull pull : pulls) saved.put(new JSONObject().put("number", pull.number).put("title", pull.title).put("headSHA", pull.headSHA));
            preferences.edit().putString("shell.github.pulls", saved.toString()).apply();
            pullsError = null;
        } catch (Exception error) {
            pullsLoadedAt = 0;
            if (pulls == null) pullsError = message(error);
        }
    }

    /** Asks GitHub's git endpoint for main's head with a protocol v2 `ls-refs`, as `git ls-remote` does. */
    void loadMainSHA() {
        try {
            HttpURLConnection connection = (HttpURLConnection) new URL("https://github.com/cybersemics/em.git/git-upload-pack").openConnection();
            connection.setRequestMethod("POST");
            connection.setDoOutput(true);
            connection.setRequestProperty("Git-Protocol", "version=2");
            connection.setRequestProperty("Content-Type", "application/x-git-upload-pack-request");
            try (OutputStream output = connection.getOutputStream()) {
                // Packet lines: a four-digit hex length that counts itself, the payload, then a delimiter and a flush.
                output.write("0014command=ls-refs\n0001001fref-prefix refs/heads/main\n0000".getBytes(StandardCharsets.UTF_8));
            }
            String text = new String(TestShell.read(connection), StandardCharsets.UTF_8);
            if (text.length() < 44 || !text.contains(" refs/heads/main")) return;
            String sha = text.substring(4, 44);
            if (!sha.matches("[0-9a-f]{40}")) return;
            mainSHA = sha;
            preferences.edit().putString("shell.github.main", sha).apply();
        } catch (Exception ignored) {
            // The SHA only decorates main's row, so a failure leaves the last one in place.
        }
    }

    /** Clears a failed refresh, so the list is requested again straight away. */
    void retryPulls() {
        pullsError = null;
        pullsLoadedAt = 0;
    }

    /** Looks up a single pull request, open or closed. */
    Pull pull(int number) throws Exception {
        return Pull.fromJSON(new JSONObject(get("pulls/" + number)));
    }

    /** Only a Vercel preview can take over a PR's persistent store. */
    TestShell.ShellBuild preview(Pull pull) throws Exception {
        String address = TestShell.validate(previewAddress(pull.headSHA), null);
        if (!new URL(address).getHost().endsWith("-cybersemics.vercel.app")) {
            throw new TestShell.ShellError("Unexpected preview address.");
        }
        TestShell.ShellBuild build = new TestShell.ShellBuild(address);
        build.pr = pull.number;
        build.title = pull.title;
        build.commit = pull.headSHA;
        return build;
    }

    /** Finds the address of the newest successful preview deployment of a commit. */
    private String previewAddress(String sha) throws Exception {
        JSONArray deployments = new JSONArray(get("deployments?environment=Preview&sha=" + sha));
        for (int i = 0; i < deployments.length(); i++) {
            JSONArray statuses = new JSONArray(get("deployments/" + deployments.getJSONObject(i).getLong("id") + "/statuses"));
            for (int j = 0; j < statuses.length(); j++) {
                JSONObject status = statuses.getJSONObject(j);
                if (status.optString("state").equals("success")) {
                    String url = status.optString("environment_url", "");
                    if (!url.isEmpty() && !url.equals("null")) return url;
                    break;
                }
            }
        }
        throw new TestShell.ShellError("This commit has no finished preview deployment yet.");
    }

    /** Describes a failure for the switcher: GitHub's own message, or the network error. */
    static String message(Exception error) {
        return error.getMessage() != null ? error.getMessage() : error.toString();
    }

    /** Requests a repository API path, passing on GitHub's own message when it fails. */
    private static String get(String path) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(API + path).openConnection();
        connection.setUseCaches(false);
        connection.setRequestProperty("Accept", "application/vnd.github+json");
        connection.setConnectTimeout(6_000);
        connection.setReadTimeout(6_000);
        int status = connection.getResponseCode();
        if (status == 200) return new String(TestShell.read(connection), StandardCharsets.UTF_8);
        String message = null;
        try (InputStream error = connection.getErrorStream()) {
            if (error != null) message = new JSONObject(new String(TestShell.readAll(error), StandardCharsets.UTF_8)).optString("message", null);
        } catch (JSONException ignored) {
            // Not GitHub's JSON error, so the status is reported instead.
        } finally {
            connection.disconnect();
        }
        throw new TestShell.ShellError(message != null ? message : "GitHub returned HTTP " + status + ".");
    }

    /** Reads a list of pull requests. */
    private static List<Pull> parsePulls(JSONArray array) throws JSONException {
        List<Pull> result = new ArrayList<>();
        for (int i = 0; i < array.length(); i++) result.add(Pull.fromJSON(array.getJSONObject(i)));
        return Collections.unmodifiableList(result);
    }
}
