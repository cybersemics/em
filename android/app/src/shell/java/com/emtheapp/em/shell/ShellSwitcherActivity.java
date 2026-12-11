package com.emtheapp.em.shell;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Bundle;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AlertDialog;
import androidx.appcompat.app.AppCompatActivity;
import androidx.appcompat.widget.Toolbar;
import com.google.mlkit.common.MlKitException;
import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning;
import java.net.Inet4Address;
import java.net.URI;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.concurrent.Callable;

/**
 * A native switcher that remains available even if the loaded web build cannot start. It opens only from the launcher
 * icon's Change Build shortcut, over the running build.
 */
public class ShellSwitcherActivity extends AppCompatActivity {

    private final Map<String, String> discovered = new TreeMap<>();
    /** Found services wait here, since Android resolves one service at a time before Android 14. */
    private final ArrayDeque<NsdServiceInfo> unresolved = new ArrayDeque<>();
    private NsdManager nsd;
    private NsdManager.DiscoveryListener discovery;
    private boolean resolving;
    private boolean showAllRecents;
    private boolean showAllPulls;
    private ShellLoading loading;
    private LinearLayout column;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (loading != null) loading.back();
                else finish();
            }
        });
        showSwitcher();
        discover();
        ShellGitHub github = ShellGitHub.get(this);
        refreshInBackground(github::loadPulls);
        refreshInBackground(github::loadMainSHA);
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        if (discovery != null) {
            try {
                nsd.stopServiceDiscovery(discovery);
            } catch (IllegalArgumentException ignored) {
                // Discovery never started.
            }
        }
    }

    /** Shows the switcher page, leaving any loading page. */
    private void showSwitcher() {
        loading = null;
        Toolbar toolbar = ShellUI.toolbar(this, "Change Build");
        toolbar.setNavigationIcon(new ShellUI.Glyph(ShellUI.Glyph.Shape.CLOSE, ShellUI.LABEL, ShellUI.dp(this, 22)));
        toolbar.setNavigationContentDescription("Close");
        toolbar.setNavigationOnClickListener(view -> finish());
        column = ShellUI.page(this, toolbar);
        reload();
    }

    /** Runs a GitHub refresh off the main thread, then redraws. */
    private void refreshInBackground(Runnable refresh) {
        TestShell.background.execute(() -> {
            refresh.run();
            runOnUiThread(this::reload);
        });
    }

    /** Rebuilds the sections from the saved builds, nearby servers and GitHub's pull requests. */
    private void reload() {
        if (loading != null || isFinishing()) return;
        column.removeAllViews();
        column.addView(actions());
        TestShell shell = TestShell.get(this);
        String selected = shell.selected().address;

        // Main always leads; the selected build is checked wherever else it is listed.
        TestShell.ShellBuild main = shell.builds.stream().filter(build -> build.address.equals(TestShell.MAIN_ADDRESS)).findFirst().get();
        LinearLayout mainSection = ShellUI.section(this);
        ShellUI.add(mainSection, buildRow(main));
        LinearLayout.LayoutParams mainParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        mainParams.topMargin = ShellUI.dp(this, 20);
        column.addView(mainSection, mainParams);

        if (!discovered.isEmpty()) {
            column.addView(ShellUI.header(this, "Nearby Dev Servers", true));
            LinearLayout nearby = ShellUI.section(this);
            discovered.forEach((name, address) -> {
                ShellUI.Row row = new ShellUI.Row();
                row.kind = ShellUI.Kind.SERVER;
                row.title = branch(name);
                row.detail = ShellUI.hostAndPort(address);
                row.selected = address.equals(selected);
                ShellUI.add(nearby, ShellUI.buildRow(this, row, view -> load(branch(name), false, () -> live(address, null, branch(name), null))));
            });
            column.addView(nearby);
        }

        // Selecting a build moves it to the end of the list, so the selected build leads Recents unless it is main.
        // Each deployment of a pull request has its own address, so only its newest one is listed.
        // Dev servers are listed under Nearby while they run; the selected one stays here once it stops advertising.
        Set<Integer> seen = new HashSet<>();
        List<TestShell.ShellBuild> recents = new ArrayList<>();
        for (int i = shell.builds.size() - 1; i >= 0; i--) {
            TestShell.ShellBuild build = shell.builds.get(i);
            boolean local = TestShell.isLocal(URI.create(build.address).getHost());
            boolean nearby = discovered.containsValue(build.address);
            if (
                !build.address.equals(TestShell.MAIN_ADDRESS) &&
                (!local || (build.address.equals(selected) && !nearby)) &&
                (build.pr == null || seen.add(build.pr))
            ) {
                recents.add(build);
            }
        }
        if (!recents.isEmpty()) {
            column.addView(ShellUI.header(this, "Recents", false));
            LinearLayout section = ShellUI.section(this);
            for (TestShell.ShellBuild build : showAllRecents ? recents : recents.subList(0, Math.min(3, recents.size()))) {
                ShellUI.add(section, buildRow(build));
            }
            if (!showAllRecents && recents.size() > 3) {
                ShellUI.add(section, ShellUI.textRow(this, "Show More", ShellUI.TINT, view -> {
                    showAllRecents = true;
                    reload();
                }));
            }
            column.addView(section);
        }

        column.addView(ShellUI.header(this, "Recently Updated PRs", false));
        LinearLayout pullSection = ShellUI.section(this);
        ShellGitHub github = ShellGitHub.get(this);
        List<ShellGitHub.Pull> pulls = github.pulls;
        if (pulls != null) {
            for (ShellGitHub.Pull pull : showAllPulls ? pulls : pulls.subList(0, Math.min(3, pulls.size()))) {
                ShellUI.Row row = new ShellUI.Row();
                row.kind = ShellUI.Kind.PULL;
                row.number = pull.number;
                row.title = pull.title;
                row.detail = pull.headSHA.substring(0, Math.min(7, pull.headSHA.length()));
                row.selected = shell.selected().pr != null && shell.selected().pr == pull.number;
                ShellUI.add(pullSection, ShellUI.buildRow(this, row, view -> load("#" + pull.number + " " + pull.title, true, () -> preview(pull))));
            }
            if (!showAllPulls && pulls.size() > 3) {
                ShellUI.add(pullSection, ShellUI.textRow(this, "Show More", ShellUI.TINT, view -> {
                    showAllPulls = true;
                    reload();
                }));
            }
            if (pulls.isEmpty()) ShellUI.add(pullSection, ShellUI.textRow(this, "No open pull requests.", ShellUI.SECONDARY, null));
        } else if (github.pullsError != null) {
            ShellUI.add(pullSection, ShellUI.textRow(this, github.pullsError, ShellUI.SECONDARY, null));
            ShellUI.add(pullSection, ShellUI.textRow(this, "Retry", ShellUI.TINT, view -> {
                github.retryPulls();
                reload();
                refreshInBackground(github::loadPulls);
            }));
        } else {
            ShellUI.add(pullSection, ShellUI.textRow(this, "Loading…", ShellUI.SECONDARY, null));
        }
        column.addView(pullSection);
    }

    /** Describes a saved build and opens it when tapped. */
    private View buildRow(TestShell.ShellBuild build) {
        TestShell shell = TestShell.get(this);
        boolean main = build.address.equals(TestShell.MAIN_ADDRESS);
        String host = URI.create(build.address).getHost();
        boolean local = TestShell.isLocal(host);
        boolean selected = build.address.equals(shell.selected().address);
        // The commit this build would show: a downloaded copy's own, else what the running page reported.
        String current = shortSHA(
            build.revision != null ? build.revision : selected && shell.runningCommit() != null ? shell.runningCommit() : build.commit
        );
        // Main can fall behind its branch: a download stays on its commit, and a live page keeps running until reloaded.
        String latest = main ? shortSHA(ShellGitHub.get(this).mainSHA) : null;
        boolean update = current != null && latest != null && !current.equals(latest);
        ShellUI.Row row = new ShellUI.Row();
        row.kind = main ? ShellUI.Kind.BRANCH : build.pr != null ? ShellUI.Kind.PULL : local ? ShellUI.Kind.SERVER : ShellUI.Kind.LINK;
        row.number = build.pr;
        row.title = main ? "main" : build.title != null ? build.title : host;
        row.status = update ? "Update Available" : build.folder != null ? "Cached" : null;
        row.detail = local ? ShellUI.hostAndPort(build.address) : update ? current + " → " + latest : current != null ? current : latest;
        row.selected = selected;
        row.update = update;
        return ShellUI.buildRow(this, row, view -> {
            // Previously downloaded files remain usable offline; live servers reload their published content.
            if (shell.localFolder(build) != null && !update) activate(build);
            else {
                String subject = (build.pr != null ? "#" + build.pr + " " : "") + row.title;
                load(subject, false, () -> live(build.address, build.pr, build.title, build.commit));
            }
        });
    }

    /** Builds the Scan QR, Enter PR and Enter URL buttons above the lists. */
    private View actions() {
        LinearLayout row = new LinearLayout(this);
        row.setPadding(0, ShellUI.dp(this, 8), 0, 0);
        row.addView(actionButton("Scan QR", ShellUI.Glyph.Shape.SCAN, view -> scan()), actionParams(false));
        row.addView(actionButton("Enter PR", ShellUI.Glyph.Shape.NUMBER, view -> enterPR()), actionParams(true));
        row.addView(actionButton("Enter URL", ShellUI.Glyph.Shape.LINK, view -> enterURL()), actionParams(true));
        return row;
    }

    /** Spaces the action buttons equally. */
    private LinearLayout.LayoutParams actionParams(boolean gap) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1);
        if (gap) params.leftMargin = ShellUI.dp(this, 10);
        return params;
    }

    /** Creates a tinted button with its icon above its label, like the actions on a Contacts card. */
    private View actionButton(String title, ShellUI.Glyph.Shape shape, View.OnClickListener onClick) {
        LinearLayout button = ShellUI.section(this);
        button.setGravity(Gravity.CENTER_HORIZONTAL);
        button.setPadding(ShellUI.dp(this, 6), ShellUI.dp(this, 14), ShellUI.dp(this, 6), ShellUI.dp(this, 11));
        ImageView icon = new ImageView(this);
        icon.setImageDrawable(new ShellUI.Glyph(shape, ShellUI.TINT));
        LinearLayout.LayoutParams iconParams = new LinearLayout.LayoutParams(ShellUI.dp(this, 24), ShellUI.dp(this, 24));
        iconParams.bottomMargin = ShellUI.dp(this, 6);
        button.addView(icon, iconParams);
        TextView label = new TextView(this);
        label.setText(title);
        label.setTextColor(ShellUI.TINT);
        label.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        label.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        label.setGravity(Gravity.CENTER);
        button.addView(label);
        button.setContentDescription(title);
        ShellUI.clickable(button, onClick);
        return button;
    }

    /**
     * Reads the URL encoded by em's preview QR code with Google's code scanner and loads it like Enter URL, which
     * validates it against the allow-list. Play services draws the camera view in its own process, so the shell needs
     * no camera permission.
     */
    private void scan() {
        GmsBarcodeScannerOptions options = new GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build();
        // A cancelled scan calls neither listener, so cancelling returns to the switcher with nothing to do.
        GmsBarcodeScanning.getClient(this, options)
            .startScan()
            .addOnSuccessListener(barcode -> {
                String address = barcode.getRawValue();
                // A code that holds binary data rather than text has no raw value, and no address to load.
                if (isFinishing() || address == null) return;
                load(address, false, () -> live(address, null, null, null));
            })
            .addOnFailureListener(error -> {
                if (isFinishing()) return;
                // Play services downloads the scanner on demand, and starting it before the download finishes fails.
                boolean downloading = error instanceof MlKitException && ((MlKitException) error).getErrorCode() == MlKitException.UNAVAILABLE;
                new AlertDialog.Builder(this)
                    .setTitle("Scan QR")
                    .setMessage(downloading ? "The scanner is still downloading. Try again in a moment." : error.getMessage())
                    .setPositiveButton("OK", null)
                    .show();
            });
    }

    /** Opens the newest preview deployment of a pull request by number. */
    private void enterPR() {
        EditText field = field("6526", InputType.TYPE_CLASS_NUMBER);
        new AlertDialog.Builder(this)
            .setTitle("Enter PR")
            .setMessage("Open the latest preview of a pull request.")
            .setView(fieldContainer(field))
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Open", (dialog, which) -> {
                String text = field.getText().toString().replace("#", "").trim();
                int number;
                try {
                    number = Integer.parseInt(text);
                } catch (NumberFormatException error) {
                    showError("Enter a pull request number.");
                    return;
                }
                load("#" + number, true, () -> preview(ShellGitHub.get(this).pull(number)));
            })
            .show();
    }

    /** Accepts a server address; storage is selected automatically. */
    private void enterURL() {
        EditText field = field("https://…", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        new AlertDialog.Builder(this)
            .setTitle("Enter URL")
            .setMessage("Enter an em build or dev server address.")
            .setView(fieldContainer(field))
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Load", (dialog, which) -> {
                String address = field.getText().toString();
                load(address, false, () -> live(address, null, null, null));
            })
            .show();
    }

    /** Creates a single-line text field for a dialog. */
    private EditText field(String hint, int inputType) {
        EditText field = new EditText(this);
        field.setHint(hint);
        field.setInputType(inputType);
        field.setSingleLine(true);
        return field;
    }

    /** Insets a dialog's text field to line up with its message. */
    private View fieldContainer(EditText field) {
        FrameLayout container = new FrameLayout(this);
        int inset = ShellUI.dp(this, 20);
        container.setPadding(inset, 0, inset, 0);
        container.addView(field);
        return container;
    }

    /** Validates an address and attaches what the switcher knows about it. */
    private TestShell.ShellBuild live(String address, Integer pr, String title, String commit) throws TestShell.ShellError {
        TestShell.ShellBuild build = TestShell.get(this).live(address);
        build.pr = pr;
        build.title = title;
        build.commit = commit;
        return build;
    }

    /** Finds the preview deployment of a pull request's newest commit. */
    private TestShell.ShellBuild preview(ShellGitHub.Pull pull) throws Exception {
        String address = ShellGitHub.get(this).previewAddress(pull.headSHA);
        return live(address, pull.number, pull.title, pull.headSHA);
    }

    /** Shows the build being found, downloaded and verified on a page of its own, then opens it. */
    private void load(String subject, boolean findingPreview, Callable<TestShell.ShellBuild> prepare) {
        loading = new ShellLoading(
            this,
            subject,
            findingPreview ? "Find the preview deployment" : "Check the address",
            prepare,
            this::activate,
            this::showSwitcher
        );
        loading.start();
    }

    /** Displays actionable native failures without discarding the current build. */
    private void showError(String message) {
        new AlertDialog.Builder(this).setTitle("Couldn’t load build").setMessage(message).setPositiveButton("OK", null).show();
    }

    /** Selects a build and restarts the shell into it, since a process's WebView storage cannot change in place. */
    private void activate(TestShell.ShellBuild build) {
        TestShell.get(this).select(build);
        TestShell.restart(this);
    }

    /** Looks for dev servers that `scripts/start-test-shell-dev.sh` advertises on the local network. */
    private void discover() {
        nsd = (NsdManager) getSystemService(Context.NSD_SERVICE);
        discovery = new NsdManager.DiscoveryListener() {
            @Override
            public void onServiceFound(NsdServiceInfo service) {
                runOnUiThread(() -> {
                    unresolved.add(service);
                    resolveNext();
                });
            }

            @Override
            public void onServiceLost(NsdServiceInfo service) {
                runOnUiThread(() -> {
                    discovered.remove(service.getServiceName());
                    reload();
                });
            }

            @Override
            public void onDiscoveryStarted(String serviceType) {}

            @Override
            public void onDiscoveryStopped(String serviceType) {}

            @Override
            public void onStartDiscoveryFailed(String serviceType, int errorCode) {}

            @Override
            public void onStopDiscoveryFailed(String serviceType, int errorCode) {}
        };
        nsd.discoverServices("_em-dev._tcp", NsdManager.PROTOCOL_DNS_SD, discovery);
    }

    /**
     * Resolves found services one at a time. A server is listed by its IPv4 address, which the shell's allow-list
     * accepts as a private host, rather than its `.local` name, which Android's resolver does not look up.
     */
    @SuppressWarnings("deprecation")
    private void resolveNext() {
        if (resolving || unresolved.isEmpty()) return;
        resolving = true;
        nsd.resolveService(unresolved.poll(), new NsdManager.ResolveListener() {
            @Override
            public void onServiceResolved(NsdServiceInfo service) {
                runOnUiThread(() -> {
                    if (service.getHost() instanceof Inet4Address && service.getPort() > 0) {
                        discovered.put(service.getServiceName(), "https://" + service.getHost().getHostAddress() + ":" + service.getPort());
                        reload();
                    }
                    resolving = false;
                    resolveNext();
                });
            }

            @Override
            public void onResolveFailed(NsdServiceInfo service, int errorCode) {
                runOnUiThread(() -> {
                    resolving = false;
                    resolveNext();
                });
            }
        });
    }

    /** Reads the branch from a dev server's advertised name, which the dev server script sets to "em (branch)". */
    private static String branch(String name) {
        return name.startsWith("em (") && name.endsWith(")") ? name.substring(4, name.length() - 1) : name;
    }

    /** Shortens a commit to seven characters. */
    private static String shortSHA(String sha) {
        return sha == null ? null : sha.substring(0, Math.min(7, sha.length()));
    }
}
