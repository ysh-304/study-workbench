package com.studyworkbench.app;

import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;
import com.studyworkbench.app.focus.FocusGuardPlugin;
import com.studyworkbench.app.focus.FocusGuardService;

public class MainActivity extends BridgeActivity {
    private static volatile boolean sAppInForeground = false;
    private static volatile long sLastForegroundedWallMs = 0L;

    public static boolean isAppInForeground() {
        return sAppInForeground;
    }

    public static long getLastForegroundedWallMs() {
        return sLastForegroundedWallMs;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(ApkUpdaterPlugin.class);
        registerPlugin(FocusGuardPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onResume() {
        super.onResume();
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
