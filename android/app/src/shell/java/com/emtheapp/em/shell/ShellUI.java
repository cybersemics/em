package com.emtheapp.em.shell;

import android.app.Activity;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.AbsoluteSizeSpan;
import android.text.style.ForegroundColorSpan;
import android.text.style.StyleSpan;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import androidx.appcompat.widget.Toolbar;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import java.net.URI;

/**
 * Colors, rows and sections shared by the switcher and the loading page. The shell is always dark, on a pure black
 * background, with grouped sections like the iOS shell's inset grouped lists.
 */
final class ShellUI {

    static final int BACKGROUND = 0xFF000000;
    static final int SURFACE = 0xFF1C1C1E;
    static final int SEPARATOR = 0xFF38383A;
    static final int LABEL = 0xFFFFFFFF;
    static final int SECONDARY = 0x99EBEBF5;
    static final int TERTIARY = 0x4DEBEBF5;
    static final int TINT = 0xFF0A84FF;
    static final int GREEN = 0xFF30D158;
    static final int PURPLE = 0xFFBF5AF2;
    static final int INDIGO = 0xFF5E5CE6;
    static final int GRAY = 0xFF8E8E93;
    static final int RED = 0xFFFF453A;
    /** Where row text starts: the icon's inset, its width and the gap after it. */
    static final int TEXT_INSET = 16 + 30 + 12;

    private ShellUI() {}

    /** What a build row's icon shows. */
    enum Kind {
        BRANCH(GREEN, Glyph.Shape.BRANCH),
        PULL(PURPLE, Glyph.Shape.PULL),
        SERVER(INDIGO, Glyph.Shape.SERVER),
        LINK(GRAY, Glyph.Shape.LINK);

        final int color;
        final Glyph.Shape shape;

        Kind(int color, Glyph.Shape shape) {
            this.color = color;
            this.shape = shape;
        }
    }

    /** Everything a build row shows. */
    static final class Row {

        Kind kind;
        Integer number;
        String title;
        String status;
        /** A commit's short SHA, or a dev server's host and port, shown under the title. */
        String detail;
        boolean selected;
        /** Main has a newer commit than this build is running or has downloaded; choosing it loads the new one. */
        boolean update;
    }

    /** Converts density-independent pixels to pixels. */
    static int dp(Context context, float value) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, context.getResources().getDisplayMetrics()));
    }

    /** Formats a server as its host and port, without the scheme. */
    static String hostAndPort(String address) {
        URI uri = URI.create(address);
        return uri.getHost() == null ? address : uri.getHost() + (uri.getPort() == -1 ? "" : ":" + uri.getPort());
    }

    /**
     * Shows a page: a toolbar above a scrolling column. The column is padded clear of the system bars, which the app
     * draws behind on Android 15 and later.
     */
    static LinearLayout page(Activity activity, Toolbar toolbar) {
        LinearLayout column = new LinearLayout(activity);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setPadding(dp(activity, 16), 0, dp(activity, 16), dp(activity, 24));
        ScrollView scroll = new ScrollView(activity);
        scroll.setFillViewport(true);
        scroll.addView(column);
        LinearLayout root = new LinearLayout(activity);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(BACKGROUND);
        root.addView(toolbar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        root.addView(scroll, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        activity.setContentView(root);
        // The window sends its insets only when they change, so a page that replaces another asks for them again.
        ViewCompat.requestApplyInsets(root);
        return column;
    }

    /** Creates a toolbar with a centered title, in the shell's colors. */
    static Toolbar toolbar(Activity activity, String title) {
        Toolbar toolbar = new Toolbar(activity);
        toolbar.setBackgroundColor(BACKGROUND);
        toolbar.setPadding(0, 0, dp(activity, 4), 0);
        TextView label = new TextView(activity);
        label.setText(title);
        label.setTextColor(LABEL);
        label.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        label.setTypeface(Typeface.DEFAULT_BOLD);
        label.setAccessibilityHeading(true);
        Toolbar.LayoutParams params = new Toolbar.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        params.gravity = Gravity.CENTER;
        toolbar.addView(label, params);
        return toolbar;
    }

    /** Adds a text button to a toolbar's leading or trailing edge. */
    static TextView toolbarButton(Activity activity, Toolbar toolbar, String title, boolean trailing, View.OnClickListener onClick) {
        TextView button = new TextView(activity);
        button.setText(title);
        button.setTextColor(TINT);
        button.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        if (trailing) button.setTypeface(Typeface.DEFAULT_BOLD);
        button.setPadding(dp(activity, 12), dp(activity, 12), dp(activity, 12), dp(activity, 12));
        button.setOnClickListener(onClick);
        button.setBackground(ripple(activity));
        Toolbar.LayoutParams params = new Toolbar.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        params.gravity = trailing ? Gravity.END : Gravity.START;
        toolbar.addView(button, params);
        return button;
    }

    /** A prominent section title, with a spinner while nearby servers are still being looked for. */
    static View header(Context context, String title, boolean searching) {
        LinearLayout header = new LinearLayout(context);
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setPadding(dp(context, 4), dp(context, 24), dp(context, 4), dp(context, 8));
        TextView label = new TextView(context);
        label.setText(title);
        label.setTextColor(LABEL);
        label.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        label.setTypeface(Typeface.DEFAULT_BOLD);
        header.addView(label, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        if (searching) {
            ProgressBar spinner = new ProgressBar(context);
            spinner.setIndeterminate(true);
            header.addView(spinner, new LinearLayout.LayoutParams(dp(context, 20), dp(context, 20)));
        }
        return header;
    }

    /** Creates a rounded section whose rows are separated by lines inset to the row text. */
    static LinearLayout section(Context context) {
        LinearLayout section = new LinearLayout(context);
        section.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable background = new GradientDrawable();
        background.setColor(SURFACE);
        background.setCornerRadius(dp(context, 12));
        section.setBackground(background);
        section.setClipToOutline(true);
        return section;
    }

    /** Appends a row to a section, after a separator if it is not the first. */
    static void add(LinearLayout section, View row) {
        Context context = section.getContext();
        if (section.getChildCount() > 0) {
            View separator = new View(context);
            separator.setBackgroundColor(SEPARATOR);
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Math.max(1, dp(context, 0.5f)));
            params.leftMargin = dp(context, TEXT_INSET);
            section.addView(separator, params);
        }
        section.addView(row);
    }

    /** A build with its icon and title. Every line wraps rather than truncating. */
    static View buildRow(Context context, Row row, View.OnClickListener onClick) {
        LinearLayout view = new LinearLayout(context);
        view.setGravity(Gravity.CENTER_VERTICAL);
        view.setMinimumHeight(dp(context, 54));
        view.setPadding(dp(context, 16), dp(context, 12), dp(context, 16), dp(context, 12));

        ImageView tile = new ImageView(context);
        GradientDrawable tileBackground = new GradientDrawable();
        tileBackground.setColor(row.kind.color);
        tileBackground.setCornerRadius(dp(context, 8));
        tile.setBackground(tileBackground);
        tile.setImageDrawable(new Glyph(row.kind.shape, LABEL));
        int inset = dp(context, 6);
        tile.setPadding(inset, inset, inset, inset);
        LinearLayout.LayoutParams tileParams = new LinearLayout.LayoutParams(dp(context, 30), dp(context, 30));
        tileParams.rightMargin = dp(context, 12);
        view.addView(tile, tileParams);

        LinearLayout text = new LinearLayout(context);
        text.setOrientation(LinearLayout.VERTICAL);
        TextView title = new TextView(context);
        SpannableStringBuilder titleText = new SpannableStringBuilder();
        if (row.number != null) append(titleText, "#" + row.number + " ", SECONDARY, true, 17);
        append(titleText, row.title, LABEL, true, 17);
        if (row.status != null) append(titleText, " " + row.status, row.update ? TINT : SECONDARY, false, 15);
        title.setText(titleText);
        text.addView(title);
        if (row.detail != null) {
            TextView detail = new TextView(context);
            detail.setText(row.detail);
            detail.setTextColor(SECONDARY);
            detail.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
            detail.setTypeface(Typeface.MONOSPACE);
            detail.setPadding(0, dp(context, 4), 0, 0);
            text.addView(detail);
        }
        view.addView(text, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));

        if (row.selected) {
            TextView check = new TextView(context);
            check.setText("✓");
            check.setTextColor(TINT);
            check.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
            check.setTypeface(Typeface.DEFAULT_BOLD);
            check.setContentDescription("Selected");
            check.setPadding(dp(context, 12), 0, 0, 0);
            view.addView(check);
        }
        clickable(view, onClick);
        return view;
    }

    /** Creates a plain row whose text lines up with the build titles. */
    static TextView textRow(Context context, String text, int color, View.OnClickListener onClick) {
        TextView view = new TextView(context);
        view.setText(text);
        view.setTextColor(color);
        view.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        view.setMinHeight(dp(context, 48));
        view.setGravity(Gravity.CENTER_VERTICAL);
        view.setPadding(dp(context, TEXT_INSET), dp(context, 12), dp(context, 16), dp(context, 12));
        if (onClick != null) clickable(view, onClick);
        return view;
    }

    /** Makes a row respond to touches with the platform's ripple. */
    static void clickable(View view, View.OnClickListener onClick) {
        view.setOnClickListener(onClick);
        view.setForeground(ripple(view.getContext()));
    }

    /** Returns the platform's bounded ripple. */
    static Drawable ripple(Context context) {
        TypedValue value = new TypedValue();
        context.getTheme().resolveAttribute(android.R.attr.selectableItemBackground, value, true);
        return context.getDrawable(value.resourceId);
    }

    /** Appends styled text. */
    private static void append(SpannableStringBuilder builder, String text, int color, boolean bold, int sp) {
        int start = builder.length();
        builder.append(text);
        int end = builder.length();
        builder.setSpan(new ForegroundColorSpan(color), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        builder.setSpan(new AbsoluteSizeSpan(sp, true), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        if (bold) builder.setSpan(new StyleSpan(Typeface.BOLD), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
    }

    /**
     * Strokes the shell's icons on an 18-unit grid, as the design's icons and the iOS shell's are drawn. Android has no
     * SF Symbols, so the desktop, link and action icons are drawn here too.
     */
    static final class Glyph extends Drawable {

        enum Shape {
            BRANCH,
            PULL,
            SERVER,
            LINK,
            SCAN,
            NUMBER,
            CHECK,
            CROSS,
            CLOSE,
            MINUS,
            CIRCLE,
        }

        private final Shape shape;
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        /** The size the icon asks for, in pixels, or -1 to fill whatever bounds it is given. */
        private final int size;

        Glyph(Shape shape, int color) {
            this(shape, color, -1);
        }

        Glyph(Shape shape, int color, int size) {
            this.shape = shape;
            this.size = size;
            paint.setColor(color);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(1.8f);
            paint.setStrokeCap(Paint.Cap.ROUND);
            paint.setStrokeJoin(Paint.Join.ROUND);
        }

        @Override
        public void draw(Canvas canvas) {
            canvas.save();
            float scale = Math.min(getBounds().width(), getBounds().height()) / 18f;
            canvas.translate(getBounds().left, getBounds().top);
            canvas.scale(scale, scale);
            Path path = new Path();
            switch (shape) {
                case BRANCH -> {
                    path.moveTo(5, 6);
                    path.lineTo(5, 12);
                    path.moveTo(13, 7);
                    path.cubicTo(13, 10.5f, 5, 9.5f, 5, 12);
                    nodes(path, 5, 4, 5, 14, 13, 5);
                }
                case PULL -> {
                    path.moveTo(5, 6);
                    path.lineTo(5, 12);
                    path.moveTo(13, 12);
                    path.lineTo(13, 7.5f);
                    path.arcTo(new RectF(8, 5, 13, 10), 0, -90);
                    path.lineTo(8, 5);
                    path.moveTo(10, 2.8f);
                    path.lineTo(8, 5);
                    path.lineTo(10, 7.2f);
                    nodes(path, 5, 4, 5, 14, 13, 14);
                }
                case SERVER -> {
                    path.addRoundRect(new RectF(2.5f, 3.5f, 15.5f, 12), 1.5f, 1.5f, Path.Direction.CW);
                    path.moveTo(9, 12);
                    path.lineTo(9, 14.5f);
                    path.moveTo(6, 14.5f);
                    path.lineTo(12, 14.5f);
                }
                case LINK -> {
                    canvas.rotate(-45, 9, 9);
                    path.addRoundRect(new RectF(1.5f, 6.5f, 10, 11.5f), 2.5f, 2.5f, Path.Direction.CW);
                    path.addRoundRect(new RectF(8, 6.5f, 16.5f, 11.5f), 2.5f, 2.5f, Path.Direction.CW);
                }
                case SCAN -> {
                    path.moveTo(2, 6);
                    path.lineTo(2, 2);
                    path.lineTo(6, 2);
                    path.moveTo(12, 2);
                    path.lineTo(16, 2);
                    path.lineTo(16, 6);
                    path.moveTo(16, 12);
                    path.lineTo(16, 16);
                    path.lineTo(12, 16);
                    path.moveTo(6, 16);
                    path.lineTo(2, 16);
                    path.lineTo(2, 12);
                    path.addRect(new RectF(6, 6, 12, 12), Path.Direction.CW);
                }
                case NUMBER -> {
                    path.moveTo(7.5f, 2.5f);
                    path.lineTo(5.5f, 15.5f);
                    path.moveTo(12.5f, 2.5f);
                    path.lineTo(10.5f, 15.5f);
                    path.moveTo(3, 6.5f);
                    path.lineTo(15.5f, 6.5f);
                    path.moveTo(2.5f, 11.5f);
                    path.lineTo(15, 11.5f);
                }
                case CHECK -> {
                    path.addCircle(9, 9, 7.5f, Path.Direction.CW);
                    path.moveTo(5.5f, 9.2f);
                    path.lineTo(8, 11.6f);
                    path.lineTo(12.6f, 6.6f);
                }
                case CROSS -> {
                    path.addCircle(9, 9, 7.5f, Path.Direction.CW);
                    path.moveTo(6.2f, 6.2f);
                    path.lineTo(11.8f, 11.8f);
                    path.moveTo(11.8f, 6.2f);
                    path.lineTo(6.2f, 11.8f);
                }
                case CLOSE -> {
                    path.moveTo(4, 4);
                    path.lineTo(14, 14);
                    path.moveTo(14, 4);
                    path.lineTo(4, 14);
                }
                case MINUS -> {
                    path.addCircle(9, 9, 7.5f, Path.Direction.CW);
                    path.moveTo(5.5f, 9);
                    path.lineTo(12.5f, 9);
                }
                case CIRCLE -> path.addCircle(9, 9, 7.5f, Path.Direction.CW);
            }
            canvas.drawPath(path, paint);
            canvas.restore();
        }

        /** Adds ringed nodes at the given coordinate pairs. */
        private static void nodes(Path path, float... points) {
            for (int i = 0; i < points.length; i += 2) path.addCircle(points[i], points[i + 1], 2, Path.Direction.CW);
        }

        @Override
        public int getIntrinsicWidth() {
            return size;
        }

        @Override
        public int getIntrinsicHeight() {
            return size;
        }

        @Override
        public void setAlpha(int alpha) {
            paint.setAlpha(alpha);
        }

        @Override
        public void setColorFilter(ColorFilter colorFilter) {
            paint.setColorFilter(colorFilter);
        }

        @Override
        public int getOpacity() {
            return PixelFormat.TRANSLUCENT;
        }
    }
}
