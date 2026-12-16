package dev.vedansh.twice;

import android.app.Activity;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Canvas;
import android.graphics.Insets;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowInsets;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

public final class MainActivity extends Activity {
    private static final int MINT = 0xff64ffe2, WHITE = 0xfff4faf9, MUTED = 0xffa1b9b9;
    private final Rhythm rhythm = new Rhythm();
    private TextView number, unit, prompt;
    private Pad pad;
    private long down = -1;
    private final Runnable expire = this::resetPad;

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private TextView text(String label, int size, int color, boolean bold) {
        TextView view = new TextView(this);
        view.setText(label);
        view.setTextSize(size);
        view.setTextColor(color);
        view.setGravity(Gravity.CENTER);
        view.setTypeface(Typeface.create("sans-serif", bold ? Typeface.BOLD : Typeface.NORMAL));
        return view;
    }

    private GradientDrawable shape(int color, int radius) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setColor(color);
        drawable.setCornerRadius(dp(radius));
        return drawable;
    }

    private void add(LinearLayout parent, View v, int top) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = dp(top);
        parent.addView(v, params);
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setDecorFitsSystemWindows(false);
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setOnApplyWindowInsetsListener((v, insets) -> {
            Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return insets;
        });
        LinearLayout body = new LinearLayout(this);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setGravity(Gravity.CENTER);
        body.setPadding(dp(24), dp(24), dp(24), dp(24));
        scroll.addView(body);

        LinearLayout brand = new LinearLayout(this);
        brand.setGravity(Gravity.CENTER_VERTICAL);
        ImageView mark = new ImageView(this);
        mark.setImageResource(R.drawable.pulse);
        mark.setBackground(shape(MINT, 24));
        brand.addView(mark, dp(40), dp(40));
        TextView title = text("Twice", 26, WHITE, true);
        title.setPadding(dp(12), 0, 0, 0);
        brand.addView(title);
        add(body, brand, 0);

        pad = new Pad();
        number = text("", 68, WHITE, true);
        number.setAutoSizeTextTypeUniformWithConfiguration(24, 68, 2, android.util.TypedValue.COMPLEX_UNIT_SP);
        number.setSingleLine(true);
        pad.addView(number, -1, dp(88));
        unit = text("", 16, MUTED, false);
        pad.addView(unit);
        pad.setOnTouchListener((v, e) -> {
            if (e.getActionMasked() == MotionEvent.ACTION_DOWN) down = e.getEventTime();
            if (e.getActionMasked() == MotionEvent.ACTION_CANCEL) down = -1;
            return false;
        });
        pad.setOnClickListener(v -> tap());
        add(body, pad, 32);

        prompt = text("", 23, WHITE, true);
        prompt.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        add(body, prompt, 18);
        add(body, text("Aim for " + Rhythm.TARGET_MS + " ms between taps.", 16, MUTED, false), 6);

        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(20), dp(18), dp(20), dp(18));
        panel.setBackground(shape(0xff121e20, 24));
        TextView heading = text("On your watch", 18, WHITE, true);
        heading.setGravity(Gravity.START);
        add(panel, heading, 0);
        TextView bodyText = text("Open Twice on your watch to test pinches. This phone measures screen taps only.", 15, MUTED, false);
        bodyText.setGravity(Gravity.START);
        bodyText.setLineSpacing(dp(3), 1);
        add(panel, bodyText, 7);
        TextView zepp = text("Open Zepp", 16, 0xff06251f, true);
        zepp.setBackground(new RippleDrawable(ColorStateList.valueOf(0x38000000), shape(MINT, 30), null));
        zepp.setMinHeight(dp(50));
        zepp.setOnClickListener(v -> openZepp());
        add(panel, zepp, 17);
        add(body, panel, 32);
        setContentView(scroll);
        resetPad();
    }

    private void openZepp() {
        Intent intent = getPackageManager().getLaunchIntentForPackage("com.huami.watch.hmwatchmanager");
        if (intent != null) startActivity(intent);
        else Toast.makeText(this, "Zepp is unavailable on this phone.", Toast.LENGTH_SHORT).show();
    }

    private void resetPad() {
        rhythm.reset();
        pad.removeCallbacks(expire);
        number.setText(String.valueOf(Rhythm.TARGET_MS));
        unit.setText("ms target");
        prompt.setText("Tap the circle twice");
        pad.setContentDescription("Practice a pair of taps, " + Rhythm.TARGET_MS + " milliseconds apart");
    }

    private void tap() {
        long gap = rhythm.tap(down >= 0 ? down : SystemClock.uptimeMillis());
        down = -1;
        pad.removeCallbacks(expire);
        if (gap == 0) {
            number.setText("1");
            unit.setText("of 2 taps");
            prompt.setText("Tap again");
            pad.setContentDescription("Tap again");
            pad.postDelayed(expire, Rhythm.TIMEOUT_MS);
            return;
        }
        long delta = gap - Rhythm.TARGET_MS;
        String feedback = delta == 0 ? "Right on target" :
                Math.abs(delta) + (delta < 0 ? " ms early" : " ms late");
        number.setText(String.valueOf(gap));
        unit.setText("ms between taps");
        prompt.setText(feedback);
        pad.setContentDescription(gap + " milliseconds. " + feedback + ". Tap twice to retry.");
    }

    @Override protected void onPause() {
        super.onPause();
        down = -1;
        resetPad();
    }

    private final class Pad extends LinearLayout {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);

        Pad() {
            super(MainActivity.this);
            setWillNotDraw(false);
            setOrientation(VERTICAL);
            setGravity(Gravity.CENTER);
            setPadding(dp(32), 0, dp(32), 0);
            setFocusable(true);
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_YES);
        }

        @Override protected void onMeasure(int widthSpec, int heightSpec) {
            int size = Math.min(dp(276), MeasureSpec.getSize(widthSpec));
            int exact = MeasureSpec.makeMeasureSpec(size, MeasureSpec.EXACTLY);
            super.onMeasure(exact, exact);
        }

        @Override protected void onDraw(Canvas canvas) {
            float r = getWidth() / 2f;
            canvas.save();
            canvas.translate(r, r);
            paint.setColor(isPressed() ? 0xff18413c : 0xff0e1c1d);
            canvas.drawCircle(0, 0, r - dp(20), paint);
            paint.setStrokeCap(Paint.Cap.ROUND);
            for (int k = 0; k < 60; k++) {
                boolean major = k % 5 == 0;
                paint.setColor(major ? MINT : 0xff39615d);
                paint.setStrokeWidth(dp(major ? 3 : 2));
                canvas.drawLine(0, dp(4) - r, 0, dp(major ? 15 : 10) - r, paint);
                canvas.rotate(6);
            }
            canvas.restore();
        }

        @Override protected void drawableStateChanged() {
            super.drawableStateChanged();
            invalidate();
        }
    }
}
