package com.studyworkbench.app.focus;

import android.content.Context;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.LayoutInflater;
import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.studyworkbench.app.R;

/** 全屏锁屏遮罩（Pad 自动居中限宽 420dp，严禁 FLAG_KEEP_SCREEN_ON，3 次错误 15 秒单调冷却） */
public class FocusLockOverlayController {
    private static final String TAG = "FocusLockOverlay";
    private static final int MAX_PIN_FAILS = 3;
    private static final long PIN_COOLDOWN_MS = 15_000L;

    public interface Listener {
        void onReturnToApp();
        void onUnlockedByPin();
        void onLaunchAllowedApp(String packageName);
    }

    private final Context ctx;
    private final WindowManager windowManager;
    private final Listener listener;

    private FrameLayout overlayRoot;
    private TextView countdownText;
    private TextView pinDisplay;
    private TextView pinError;
    private View mainPanel;
    private View pinPanel;
    private FocusGuardConfig activeConfig;
    private final StringBuilder pinInput = new StringBuilder();
    private final Handler cooldownHandler = new Handler(Looper.getMainLooper());
    private int pinFailCount = 0;
    private long pinCooldownUntilElapsedMs = 0L;
    private String cooldownSessionId = "";

    private final Runnable cooldownTick = new Runnable() {
        @Override
        public void run() {
            long remainMs = pinCooldownUntilElapsedMs - SystemClock.elapsedRealtime();
            if (remainMs <= 0L) {
                pinCooldownUntilElapsedMs = 0L;
                pinFailCount = 0;
                if (pinError != null) pinError.setText("");
                return;
            }
            if (pinError != null) {
                long sec = (remainMs + 999L) / 1000L;
                pinError.setText("输错次数过多，请 " + sec + " 秒后再试");
            }
            cooldownHandler.postDelayed(this, 500L);
        }
    };

    public FocusLockOverlayController(Context ctx, Listener listener) {
        this.ctx = ctx;
        this.windowManager = (WindowManager) ctx.getSystemService(Context.WINDOW_SERVICE);
        this.listener = listener;
    }

    public boolean isShowing() {
        return overlayRoot != null;
    }

    public void updateCountdown(String remainText) {
        if (countdownText != null) countdownText.setText(remainText);
    }

    public void resetCooldownForSession(String sessionId) {
        String nextId = sessionId == null ? "" : sessionId;
        if (!nextId.equals(cooldownSessionId)) {
            cooldownSessionId = nextId;
            cooldownHandler.removeCallbacksAndMessages(null);
            pinFailCount = 0;
            pinCooldownUntilElapsedMs = 0L;
        }
    }

    public boolean show(FocusGuardConfig config, String remainText) {
        if (overlayRoot != null) {
            updateCountdown(remainText);
            return true;
        }
        if (windowManager == null || !FocusGuardSystemHelper.hasOverlayPermission(ctx)) {
            return false;
        }
        resetCooldownForSession(config.sessionId);
        this.activeConfig = config;

        try {
            FrameLayout container = new FrameLayout(ctx) {
                @Override
                public boolean dispatchKeyEvent(KeyEvent event) {
                    if (event.getKeyCode() == KeyEvent.KEYCODE_BACK || event.getKeyCode() == KeyEvent.KEYCODE_MENU) {
                        return true;
                    }
                    return super.dispatchKeyEvent(event);
                }
            };

            View content = LayoutInflater.from(ctx).inflate(R.layout.overlay_focus_lock, container, false);
            container.addView(content);

            bindViews(content, config, remainText);

            int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;

            WindowManager.LayoutParams params = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                type,
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN | WindowManager.LayoutParams.FLAG_FULLSCREEN,
                PixelFormat.TRANSLUCENT
            );
            params.gravity = Gravity.CENTER;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                params.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            }

            windowManager.addView(container, params);
            overlayRoot = container;
            return true;
        } catch (Throwable t) {
            Log.e(TAG, "弹出全屏锁屏遮罩失败", t);
            clearViewRefs();
            return false;
        }
    }

    public void hide() {
        cooldownHandler.removeCallbacksAndMessages(null);
        if (overlayRoot != null && windowManager != null) {
            try {
                windowManager.removeView(overlayRoot);
            } catch (Throwable ignored) {
            }
        }
        clearViewRefs();
    }

    private void clearViewRefs() {
        overlayRoot = null;
        countdownText = null;
        pinDisplay = null;
        pinError = null;
        mainPanel = null;
        pinPanel = null;
        activeConfig = null;
    }

    private void applyPanelMaxWidth(View panel) {
        if (panel == null) return;
        int maxPx = ctx.getResources().getDimensionPixelSize(R.dimen.lock_panel_max_width);
        if (maxPx <= 0) return;
        int screenWidth = ctx.getResources().getDisplayMetrics().widthPixels;
        int horizontalPad = FocusGuardSystemHelper.dpToPx(ctx, 48);
        int targetWidth = Math.min(Math.max(1, screenWidth - horizontalPad), maxPx);
        LinearLayout.LayoutParams lp = (LinearLayout.LayoutParams) panel.getLayoutParams();
        lp.width = targetWidth;
        lp.gravity = Gravity.CENTER_HORIZONTAL;
        panel.setLayoutParams(lp);
    }

    private void bindViews(View content, FocusGuardConfig config, String remainText) {
        TextView tvMotto = content.findViewById(R.id.lock_motto_text);
        TextView tvTitle = content.findViewById(R.id.lock_task_title);
        countdownText = content.findViewById(R.id.lock_countdown_text);
        mainPanel = content.findViewById(R.id.lock_main_panel);
        pinPanel = content.findViewById(R.id.lock_pin_panel);
        TextView tvPinHint = content.findViewById(R.id.lock_pin_hint);
        pinDisplay = content.findViewById(R.id.lock_pin_display);
        pinError = content.findViewById(R.id.lock_pin_error);

        // 平板大屏居中限宽 420dp，防止横屏拉伸
        applyPanelMaxWidth(mainPanel);
        applyPanelMaxWidth(pinPanel);

        tvMotto.setText(config.lockMotto);
        tvTitle.setText("专注中 · " + config.taskTitle);
        countdownText.setText(remainText);

        bindAllowedApps(content, config);

        if ("random".equals(config.pinMode) && !config.lockPin.isEmpty()) {
            tvPinHint.setText("请输入本次随机口令：" + config.lockPin);
        } else {
            tvPinHint.setText("请输入预设的 4~6 位专注锁屏密码");
        }

        pinInput.setLength(0);
        refreshPinDisplay();

        content.findViewById(R.id.lock_btn_back_app).setOnClickListener(v -> listener.onReturnToApp());
        content.findViewById(R.id.lock_btn_open_pin).setOnClickListener(v -> {
            pinInput.setLength(0);
            if (pinError != null) pinError.setText("");
            refreshPinDisplay();
            mainPanel.setVisibility(View.GONE);
            pinPanel.setVisibility(View.VISIBLE);
            if (isPinCoolingDown()) {
                cooldownHandler.removeCallbacks(cooldownTick);
                cooldownTick.run();
            }
        });
        content.findViewById(R.id.lock_pin_cancel).setOnClickListener(v -> {
            pinPanel.setVisibility(View.GONE);
            mainPanel.setVisibility(View.VISIBLE);
        });
        content.findViewById(R.id.lock_pin_confirm).setOnClickListener(v -> verifyPin());

        int[] digitIds = new int[]{
            R.id.pin_key_0, R.id.pin_key_1, R.id.pin_key_2, R.id.pin_key_3, R.id.pin_key_4,
            R.id.pin_key_5, R.id.pin_key_6, R.id.pin_key_7, R.id.pin_key_8, R.id.pin_key_9
        };
        for (int i = 0; i < digitIds.length; i++) {
            final String digit = String.valueOf(i);
            content.findViewById(digitIds[i]).setOnClickListener(v -> {
                if (isPinCoolingDown()) return;
                if (pinInput.length() < 6) {
                    pinInput.append(digit);
                    if (pinError != null) pinError.setText("");
                    refreshPinDisplay();
                }
            });
        }
        content.findViewById(R.id.pin_key_clear).setOnClickListener(v -> {
            if (isPinCoolingDown()) return;
            pinInput.setLength(0);
            if (pinError != null) pinError.setText("");
            refreshPinDisplay();
        });
        content.findViewById(R.id.pin_key_del).setOnClickListener(v -> {
            if (isPinCoolingDown()) return;
            if (pinInput.length() > 0) {
                pinInput.deleteCharAt(pinInput.length() - 1);
                refreshPinDisplay();
            }
        });
    }

    private void bindAllowedApps(View content, FocusGuardConfig config) {
        View allowedSection = content.findViewById(R.id.lock_allowed_apps_section);
        LinearLayout allowedContainer = content.findViewById(R.id.lock_allowed_apps_container);
        if (allowedSection == null || allowedContainer == null) return;

        allowedContainer.removeAllViews();
        if (config.allowedPkgList.isEmpty()) {
            allowedSection.setVisibility(View.GONE);
            return;
        }
        allowedSection.setVisibility(View.VISIBLE);
        int padH = FocusGuardSystemHelper.dpToPx(ctx, 14);
        int padV = FocusGuardSystemHelper.dpToPx(ctx, 8);
        int marginR = FocusGuardSystemHelper.dpToPx(ctx, 8);
        for (int i = 0; i < config.allowedPkgList.size(); i++) {
            final String pkg = config.allowedPkgList.get(i);
            final String label = config.allowedNameList.get(i);
            TextView btn = new TextView(ctx);
            btn.setText(label);
            btn.setTextColor(Color.parseColor("#E0F2FE"));
            btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
            btn.setBackgroundResource(R.drawable.focus_lock_secondary_btn);
            btn.setPadding(padH, padV, padH, padV);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            lp.setMargins(0, 0, marginR, 0);
            btn.setLayoutParams(lp);
            btn.setOnClickListener(v -> listener.onLaunchAllowedApp(pkg));
            allowedContainer.addView(btn);
        }
    }

    private void refreshPinDisplay() {
        if (pinDisplay == null) return;
        StringBuilder dots = new StringBuilder();
        for (int i = 0; i < pinInput.length(); i++) dots.append('●');
        pinDisplay.setText(dots.toString());
    }

    private boolean isPinCoolingDown() {
        return pinCooldownUntilElapsedMs > SystemClock.elapsedRealtime();
    }

    private void verifyPin() {
        if (activeConfig == null || isPinCoolingDown()) return;
        String entered = pinInput.toString();
        if (!activeConfig.lockPin.isEmpty() && activeConfig.lockPin.equals(entered)) {
            cooldownHandler.removeCallbacksAndMessages(null);
            pinFailCount = 0;
            pinCooldownUntilElapsedMs = 0L;
            listener.onUnlockedByPin();
            return;
        }
        if (activeConfig.lockPin.isEmpty()) {
            if (pinError != null) pinError.setText("未配置锁机密码");
            return;
        }
        pinInput.setLength(0);
        refreshPinDisplay();
        pinFailCount += 1;
        if (pinFailCount >= MAX_PIN_FAILS) {
            pinCooldownUntilElapsedMs = SystemClock.elapsedRealtime() + PIN_COOLDOWN_MS;
            cooldownHandler.removeCallbacks(cooldownTick);
            cooldownTick.run();
        } else if (pinError != null) {
            int leftTries = MAX_PIN_FAILS - pinFailCount;
            pinError.setText("密码错误，剩余 " + leftTries + " 次机会");
        }
        FocusGuardSystemHelper.vibratePattern(ctx, new long[]{0, 120});
    }
}
