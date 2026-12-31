package com.studyworkbench.app.wallpaper;

import android.app.Activity;
import android.app.WallpaperInfo;
import android.app.WallpaperManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;

import com.getcapacitor.JSObject;
import com.studyworkbench.app.MainActivity;

/**
 * 系统动态壁纸透传与 Wallpaper Engine 客户端联动控制器。
 */
final class SystemWallpaperController {
    private static final String WE_PACKAGE = "io.wallpaperengine.weclient";

    private SystemWallpaperController() {}

    static JSObject getStatus(Context ctx, Activity act, SharedPreferences prefs) {
        boolean passthroughActive = (act instanceof MainActivity)
            ? ((MainActivity) act).isAppliedPassthrough()
            : prefs.getBoolean(MainActivity.KEY_PASSTHROUGH, false);

        boolean weInstalled = isWallpaperEngineInstalled(ctx);
        boolean isLive = false;
        String activePkg = null;
        String activeLabel = null;
        try {
            WallpaperManager wm = WallpaperManager.getInstance(ctx);
            WallpaperInfo info = wm != null ? wm.getWallpaperInfo() : null;
            if (info != null) {
                isLive = true;
                activePkg = info.getPackageName();
                CharSequence label = info.loadLabel(ctx.getPackageManager());
                activeLabel = label != null ? label.toString() : activePkg;
            }
        } catch (Throwable ignored) {
            // Android 13 权限差异时优雅降级
        }

        JSObject ret = new JSObject();
        ret.put("supported", true);
        ret.put("passthroughActive", passthroughActive);
        ret.put("weInstalled", weInstalled);
        ret.put("isLiveWallpaper", isLive);
        ret.put("activePackage", activePkg);
        ret.put("activeLabel", activeLabel);
        return ret;
    }

    static JSObject setPassthrough(
        Activity act,
        SharedPreferences prefs,
        boolean enabled,
        boolean isDark
    ) {
        prefs.edit()
            .putBoolean(MainActivity.KEY_PASSTHROUGH, enabled)
            .putBoolean(MainActivity.KEY_LAST_DARK, isDark)
            .commit();

        if (!(act instanceof MainActivity)) {
            JSObject ret = new JSObject();
            ret.put("changed", false);
            ret.put("applied", enabled);
            return ret;
        }
        MainActivity main = (MainActivity) act;
        boolean changed = main.isAppliedPassthrough() != enabled;

        if (changed) {
            main.runOnUiThread(() -> main.getWindow().getDecorView().postDelayed(() -> {
                if (!main.isFinishing() && !main.isDestroyed()) {
                    main.recreate();
                }
            }, 90L));
        } else {
            main.runOnUiThread(() -> main.applyWallpaperWindowState(enabled, isDark));
        }

        JSObject ret = new JSObject();
        ret.put("changed", changed);
        ret.put("applied", enabled);
        return ret;
    }

    static JSObject openWallpaperEngine(Context ctx) {
        try {
            Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(WE_PACKAGE);
            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(launch);
                JSObject ret = new JSObject();
                ret.put("opened", "wallpaper-engine");
                return ret;
            }
        } catch (Throwable ignored) {
            // 回退至系统选择器
        }
        return openLiveWallpaperChooser(ctx);
    }

    static JSObject openLiveWallpaperChooser(Context ctx) {
        Intent[] candidates = new Intent[] {
            new Intent(WallpaperManager.ACTION_LIVE_WALLPAPER_CHOOSER),
            new Intent(Intent.ACTION_SET_WALLPAPER),
        };
        for (Intent intent : candidates) {
            try {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
                JSObject ret = new JSObject();
                ret.put("opened", "system-chooser");
                return ret;
            } catch (Throwable ignored) {
                // 尝试下一项
            }
        }
        return null;
    }

    private static boolean isWallpaperEngineInstalled(Context ctx) {
        PackageManager pm = ctx.getPackageManager();
        if (pm.getLaunchIntentForPackage(WE_PACKAGE) != null) return true;
        try {
            pm.getPackageInfo(WE_PACKAGE, 0);
            return true;
        } catch (Throwable e) {
            return false;
        }
    }
}
