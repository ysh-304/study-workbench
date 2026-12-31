package com.studyworkbench.app;

import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.ColorDrawable;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewParent;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import com.studyworkbench.app.focus.FocusGuardPlugin;
import com.studyworkbench.app.focus.FocusGuardService;
import com.studyworkbench.app.music.MusicPlayerPlugin;
import com.studyworkbench.app.wallpaper.LocalMediaStreamServer;
import com.studyworkbench.app.wallpaper.WallpaperBridgePlugin;

public class MainActivity extends BridgeActivity {
    public static final String PREFS_WALLPAPER = "study_workbench_wallpaper";
    public static final String KEY_PASSTHROUGH = "passthrough_enabled";
    public static final String KEY_LAST_DARK = "last_dark_mode";

    private static volatile boolean sAppInForeground = false;
    private static volatile long sLastForegroundedWallMs = 0L;

    private boolean appliedPassthrough = false;
    private boolean lastDarkHint = false;

    public static boolean isAppInForeground() {
        return sAppInForeground;
    }

    public static long getLastForegroundedWallMs() {
        return sLastForegroundedWallMs;
    }

    public boolean isAppliedPassthrough() {
        return appliedPassthrough;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SharedPreferences prefs = getSharedPreferences(PREFS_WALLPAPER, MODE_PRIVATE);
        appliedPassthrough = prefs.getBoolean(KEY_PASSTHROUGH, false);
        lastDarkHint = prefs.getBoolean(KEY_LAST_DARK, false);
        if (appliedPassthrough) {
            prepareTransparentWindow();
        }

        registerPlugin(ApkUpdaterPlugin.class);
        registerPlugin(FocusGuardPlugin.class);
        registerPlugin(WallpaperBridgePlugin.class);
        registerPlugin(MusicPlayerPlugin.class);
        super.onCreate(savedInstanceState);

        if (this.bridge != null) {
            this.bridge.setWebViewClient(new BridgeWebViewClient(this.bridge) {
                @Override
                public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                    WebResourceResponse intercepted =
                        LocalMediaStreamServer.getInstance(MainActivity.this).interceptRequest(request);
                    if (intercepted != null) {
                        return intercepted;
                    }
                    return super.shouldInterceptRequest(view, request);
                }
            });
        }

        applyWallpaperWindowState(appliedPassthrough, lastDarkHint);
    }

    @Override
    public void onStart() {
        super.onStart();
        if (appliedPassthrough) {
            applyWallpaperWindowState(true, lastDarkHint);
        }
    }

    private void prepareTransparentWindow() {
        Window window = getWindow();
        if (window == null) return;
        window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WALLPAPER);
        window.clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
        window.setFormat(PixelFormat.TRANSLUCENT);
        window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
    }

    public void applyWallpaperWindowState(boolean passthrough, boolean darkHint) {
        lastDarkHint = darkHint;
        Window window = getWindow();
        if (window == null) return;

        WebView webView = (bridge != null) ? bridge.getWebView() : null;
        if (passthrough) {
            prepareTransparentWindow();
            View decor = window.getDecorView();
            if (decor != null) {
                decor.setBackgroundColor(Color.TRANSPARENT);
            }
            View content = findViewById(android.R.id.content);
            if (content != null) {
                content.setBackgroundColor(Color.TRANSPARENT);
            }
            if (webView != null) {
                webView.setBackgroundColor(Color.TRANSPARENT);
                webView.setBackground(null);
                ViewParent parent = webView.getParent();
                while (parent instanceof View) {
                    View p = (View) parent;
                    p.setBackgroundColor(Color.TRANSPARENT);
                    if (p.getId() == android.R.id.content) {
                        break;
                    }
                    parent = p.getParent();
                }
            }
        } else {
            window.clearFlags(WindowManager.LayoutParams.FLAG_SHOW_WALLPAPER);
            int solid = darkHint ? Color.parseColor("#0B1120") : Color.parseColor("#F4F6FA");
            window.setBackgroundDrawable(new ColorDrawable(solid));
            View decor = window.getDecorView();
            if (decor != null) {
                decor.setBackgroundColor(solid);
            }
            if (webView != null) {
                webView.setBackgroundColor(solid);
            }
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        if (appliedPassthrough) {
            applyWallpaperWindowState(true, lastDarkHint);
        }
        long now = System.currentTimeMillis();
        boolean multiWin = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && isInMultiWindowMode();
        sAppInForeground = !multiWin;
        if (!multiWin) {
            sLastForegroundedWallMs = now;
        }
        FocusGuardService.notifyAppVisibility(!multiWin, now);
    }

    @Override
    public void onPause() {
        super.onPause();
        long now = System.currentTimeMillis();
        sAppInForeground = false;
        FocusGuardService.notifyAppVisibility(false, now);
    }

    @Override
    public void onMultiWindowModeChanged(boolean isInMultiWindowMode, Configuration newConfig) {
        super.onMultiWindowModeChanged(isInMultiWindowMode, newConfig);
        long now = System.currentTimeMillis();
        if (isInMultiWindowMode) {
            sAppInForeground = false;
            FocusGuardService.notifyAppVisibility(false, now);
        } else {
            sAppInForeground = true;
            sLastForegroundedWallMs = now;
            FocusGuardService.notifyAppVisibility(true, now);
        }
    }
}
