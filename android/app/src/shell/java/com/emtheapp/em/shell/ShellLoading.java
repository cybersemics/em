package com.emtheapp.em.shell;

import android.app.Activity;
import android.graphics.Typeface;
import android.text.format.Formatter;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import androidx.appcompat.widget.Toolbar;
import java.util.concurrent.Callable;
import java.util.concurrent.Future;
import java.util.concurrent.FutureTask;
import java.util.function.Consumer;

/** Shows a build being found, downloaded and verified file by file, then opens it. */
final class ShellLoading {

    private enum State {
        PENDING,
        ACTIVE,
        DONE,
        SKIPPED,
        FAILED,
    }

    private static final class Step {

        final String title;
        State state = State.PENDING;
        /** What a finished step found, or why it was skipped or failed. */
        String detail;

        Step(String title) {
            this.title = title;
        }
    }

    private final Activity activity;
    private final String subject;
    private final String firstStep;
    private final Callable<TestShell.ShellBuild> prepare;
    private final Consumer<TestShell.ShellBuild> onReady;
    private final Runnable onBack;
    private final Step[] steps = new Step[4];
    private Toolbar toolbar;
    private View cancel;
    private LinearLayout stepsSection;
    private LinearLayout filesSection;
    private View filesHeader;
    private ProgressBar bar;
    private TextView barLabel;
    private Future<?> task;
    private boolean finished;
    private int expectedFiles = -1;
    private long expectedBytes;
    private int receivedFiles;
    private long receivedBytes;

    /**
     * Prepares a loading page.
     *
     * @param activity The activity the page is shown in.
     * @param subject What is being loaded, shown as the page's heading.
     * @param firstStep The first step's title, which says whether a preview is looked up or an address checked.
     * @param prepare Finds the server to load, on a background thread.
     * @param onReady Opens the verified build.
     * @param onBack Returns to the switcher.
     */
    ShellLoading(
        Activity activity,
        String subject,
        String firstStep,
        Callable<TestShell.ShellBuild> prepare,
        Consumer<TestShell.ShellBuild> onReady,
        Runnable onBack
    ) {
        this.activity = activity;
        this.subject = subject;
        this.firstStep = firstStep;
        this.prepare = prepare;
        this.onReady = onReady;
        this.onBack = onBack;
    }

    /** Runs every step from the beginning. */
    void start() {
        steps[0] = new Step(firstStep);
        steps[1] = new Step("Read the build manifest");
        steps[2] = new Step("Download and verify files");
        steps[3] = new Step("Open the build");
        expectedFiles = -1;
        receivedFiles = 0;
        receivedBytes = 0;
        finished = false;
        toolbar = ShellUI.toolbar(activity, "Loading Build");
        cancel = ShellUI.toolbarButton(activity, toolbar, "Cancel", false, view -> back());
        LinearLayout column = ShellUI.page(activity, toolbar);
        column.addView(ShellUI.header(activity, subject, false));
        stepsSection = ShellUI.section(activity);
        column.addView(stepsSection);
        filesHeader = ShellUI.header(activity, "Verified Files", false);
        filesHeader.setVisibility(View.GONE);
        column.addView(filesHeader);
        filesSection = ShellUI.section(activity);
        column.addView(filesSection);
        bar = new ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(1000);
        barLabel = new TextView(activity);
        renderSteps();
        task = TestShell.background.submit(this::run);
    }

    /** Leaving the page abandons the download; its partial folder is removed. */
    void back() {
        finished = true;
        if (task != null) task.cancel(true);
        onBack.run();
    }

    /** Finds the server, downloads its files if it publishes a manifest, and hands the build back to open. */
    private void run() {
        TestShell shell = TestShell.get(activity);
        try {
            set(0, State.ACTIVE, null);
            TestShell.ShellBuild template = prepare.call();
            set(0, State.DONE, ShellUI.hostAndPort(template.address));
            // A preview deployment never changes, so one already downloaded opens without the network.
            TestShell.ShellBuild saved = template.pr == null ? null : onMain(() -> savedDownload(shell, template.address));
            if (saved != null && template.pr.equals(saved.pr) && template.commit != null && template.commit.equals(saved.revision)) {
                set(1, State.SKIPPED, "Already downloaded.");
                set(2, State.SKIPPED, "Already downloaded.");
                open(saved);
                return;
            }
            set(1, State.ACTIVE, null);
            // The manifest's file count, recorded on this thread, since the page's copy is set on the main thread.
            int[] manifestFiles = { -1 };
            TestShell.ShellBuild build = shell.mirror(template, null, new TestShell.MirrorListener() {
                @Override
                public void manifest(int files, long bytes) {
                    manifestFiles[0] = files;
                    activity.runOnUiThread(() -> {
                        steps[1].state = State.DONE;
                        steps[1].detail = files + " files, " + Formatter.formatShortFileSize(activity, bytes) + ".";
                        steps[2].state = State.ACTIVE;
                        expectedFiles = files;
                        expectedBytes = bytes;
                        renderSteps();
                    });
                }

                @Override
                public void file(String path, int size) {
                    activity.runOnUiThread(() -> addFile(path, size));
                }

                @Override
                public void live(String reason) {
                    activity.runOnUiThread(() -> {
                        steps[1].state = State.SKIPPED;
                        steps[1].detail = reason;
                        steps[2].state = State.SKIPPED;
                        steps[2].detail = "Nothing to download.";
                        renderSteps();
                    });
                }
            });
            if (Thread.currentThread().isInterrupted()) return;
            if (manifestFiles[0] >= 0) set(2, State.DONE, manifestFiles[0] + " files verified.");
            open(build);
        } catch (Exception error) {
            if (Thread.currentThread().isInterrupted() || error instanceof InterruptedException) return;
            String message = ShellGitHub.message(error);
            activity.runOnUiThread(() -> fail(message));
        }
    }

    /** Returns the saved, already downloaded copy of an address, if there is one. */
    private static TestShell.ShellBuild savedDownload(TestShell shell, String address) {
        return shell.builds
            .stream()
            .filter(build -> build.address.equals(address) && shell.localFolder(build) != null)
            .findFirst()
            .orElse(null);
    }

    /** Runs a lookup on the main thread, which owns the shell's saved builds, and waits for it. */
    private <T> T onMain(Callable<T> lookup) throws Exception {
        FutureTask<T> future = new FutureTask<>(lookup);
        activity.runOnUiThread(future);
        return future.get();
    }

    /** Shows the last step as done, then hands the build back, since the shell restarts as the build opens. */
    private void open(TestShell.ShellBuild build) {
        activity.runOnUiThread(() -> {
            if (finished) return;
            finished = true;
            steps[3].state = State.DONE;
            renderSteps();
            onReady.accept(build);
        });
    }

    /** Marks the step that was running as failed and offers Back and Try Again. */
    private void fail(String message) {
        if (finished) return;
        for (Step step : steps) {
            if (step.state == State.ACTIVE) {
                step.state = State.FAILED;
                step.detail = message;
                break;
            }
        }
        renderSteps();
        toolbar.removeView(cancel);
        ShellUI.toolbarButton(activity, toolbar, "Back", false, view -> back());
        ShellUI.toolbarButton(activity, toolbar, "Try Again", true, view -> start());
    }

    /** Updates one step from the background task and redraws the steps. */
    private void set(int index, State state, String detail) {
        activity.runOnUiThread(() -> {
            if (finished) return;
            steps[index].state = state;
            steps[index].detail = detail;
            renderSteps();
        });
    }

    /** Adds a verified file at the top of its list and advances the progress bar. */
    private void addFile(String path, int size) {
        if (finished) return;
        receivedFiles++;
        receivedBytes += size;
        updateProgress();
        filesHeader.setVisibility(View.VISIBLE);
        LinearLayout row = new LinearLayout(activity);
        row.setGravity(Gravity.CENTER_VERTICAL);
        int padding = ShellUI.dp(activity, 12);
        row.setPadding(ShellUI.dp(activity, 16), padding, ShellUI.dp(activity, 16), padding);
        row.addView(icon(new ShellUI.Glyph(ShellUI.Glyph.Shape.CHECK, ShellUI.GREEN), 16));
        LinearLayout text = new LinearLayout(activity);
        text.setOrientation(LinearLayout.VERTICAL);
        TextView name = new TextView(activity);
        name.setText(path);
        name.setTextColor(ShellUI.LABEL);
        name.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        name.setTypeface(Typeface.MONOSPACE);
        text.addView(name);
        TextView bytes = new TextView(activity);
        bytes.setText(Formatter.formatShortFileSize(activity, size));
        bytes.setTextColor(ShellUI.SECONDARY);
        bytes.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        text.addView(bytes);
        row.addView(text, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        // The newest file goes first; a separator divides it from the one it pushes down.
        if (filesSection.getChildCount() > 0) {
            View separator = new View(activity);
            separator.setBackgroundColor(ShellUI.SEPARATOR);
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 1);
            params.leftMargin = ShellUI.dp(activity, 44);
            filesSection.addView(separator, 0, params);
        }
        filesSection.addView(row, 0);
    }

    /** Shows the share of bytes received, with a count of files and bytes. */
    private void updateProgress() {
        if (expectedFiles < 0) return;
        float fraction = expectedBytes > 0 ? (float) receivedBytes / expectedBytes : (float) receivedFiles / Math.max(expectedFiles, 1);
        bar.setProgress(Math.round(fraction * 1000));
        barLabel.setText(
            receivedFiles +
            " of " +
            expectedFiles +
            " files · " +
            Formatter.formatShortFileSize(activity, receivedBytes) +
            " of " +
            Formatter.formatShortFileSize(activity, expectedBytes)
        );
    }

    /** Redraws the steps, with the progress bar under the download step once the manifest is read. */
    private void renderSteps() {
        stepsSection.removeAllViews();
        for (int i = 0; i < steps.length; i++) {
            ShellUI.add(stepsSection, stepRow(steps[i]));
            if (i == 2 && expectedFiles >= 0) ShellUI.add(stepsSection, progressRow());
        }
    }

    /** Shows a step with an icon for its state and, when it has one, what it found or why it stopped. */
    private View stepRow(Step step) {
        LinearLayout row = new LinearLayout(activity);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setMinimumHeight(ShellUI.dp(activity, 54));
        int padding = ShellUI.dp(activity, 12);
        row.setPadding(ShellUI.dp(activity, 16), padding, ShellUI.dp(activity, 16), padding);
        // Indexed by State: pending, active, done, skipped, failed.
        ShellUI.Glyph.Shape shape = new ShellUI.Glyph.Shape[] {
            ShellUI.Glyph.Shape.CIRCLE,
            ShellUI.Glyph.Shape.CIRCLE,
            ShellUI.Glyph.Shape.CHECK,
            ShellUI.Glyph.Shape.MINUS,
            ShellUI.Glyph.Shape.CROSS,
        }[step.state.ordinal()];
        int color = new int[] { ShellUI.TERTIARY, ShellUI.TINT, ShellUI.GREEN, ShellUI.SECONDARY, ShellUI.RED }[step.state.ordinal()];
        row.addView(icon(new ShellUI.Glyph(shape, color), 22));
        LinearLayout text = new LinearLayout(activity);
        text.setOrientation(LinearLayout.VERTICAL);
        TextView title = new TextView(activity);
        title.setText(step.title);
        title.setTextColor(step.state == State.PENDING ? ShellUI.SECONDARY : ShellUI.LABEL);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        text.addView(title);
        if (step.detail != null && step.state != State.ACTIVE) {
            TextView detail = new TextView(activity);
            detail.setText(step.detail);
            detail.setTextColor(step.state == State.FAILED ? ShellUI.RED : ShellUI.SECONDARY);
            detail.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
            text.addView(detail);
        }
        row.addView(text, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        if (step.state == State.ACTIVE) {
            ProgressBar spinner = new ProgressBar(activity);
            spinner.setIndeterminate(true);
            row.addView(spinner, new LinearLayout.LayoutParams(ShellUI.dp(activity, 20), ShellUI.dp(activity, 20)));
        }
        return row;
    }

    /** A progress bar with a count of files and bytes beneath it. */
    private View progressRow() {
        if (bar.getParent() != null) ((ViewGroup) bar.getParent()).removeAllViews();
        LinearLayout row = new LinearLayout(activity);
        row.setOrientation(LinearLayout.VERTICAL);
        int padding = ShellUI.dp(activity, 16);
        row.setPadding(padding, ShellUI.dp(activity, 14), padding, ShellUI.dp(activity, 12));
        barLabel.setTextColor(ShellUI.SECONDARY);
        barLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        barLabel.setPadding(0, ShellUI.dp(activity, 8), 0, 0);
        row.addView(bar);
        row.addView(barLabel);
        updateProgress();
        return row;
    }

    /** Sizes a state icon. */
    private ImageView icon(ShellUI.Glyph glyph, int size) {
        ImageView icon = new ImageView(activity);
        icon.setImageDrawable(glyph);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(ShellUI.dp(activity, size), ShellUI.dp(activity, size));
        params.rightMargin = ShellUI.dp(activity, 14);
        icon.setLayoutParams(params);
        return icon;
    }
}
