package com.studyworkbench.app.wallpaper;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.List;

/**
 * 原生持久化转码崩溃熔断器（仅在主进程读写）：
 * - 转码启动前同步 commit() 写入 transcode_in_flight_id / transcode_in_flight_at；
 * - 正常完成、失败或取消后同步清除；
 * - 冷启动若检测到未清除的 in-flight ID，自动记入 transcode_failed_ids、写入待消费恢复事件并清扫所有残留临时文件，
 *   让前端自动安全回退纯色壁纸（零清除其他学习数据）。
 */
public final class TranscodeCircuitBreaker {
    private static final String PREFS_NAME = "study_workbench_transcode_guard";
    private static final String KEY_IN_FLIGHT_ID = "transcode_in_flight_id";
    private static final String KEY_IN_FLIGHT_TITLE = "transcode_in_flight_title";
    private static final String KEY_IN_FLIGHT_AT = "transcode_in_flight_at";
    private static final String KEY_FAILED_IDS = "transcode_failed_ids";
    private static final String KEY_PENDING_RECOVERY = "pending_crash_recovery";
    private static final int MAX_FAILED_RECORDS = 32;

    private final SharedPreferences prefs;

    public static final class FailedRecord {
        public final String id;
        public final String title;
        public final String reason;
        public final long failedAt;

        public FailedRecord(String id, String title, String reason, long failedAt) {
            this.id = id;
            this.title = title;
            this.reason = reason;
            this.failedAt = failedAt;
        }
    }

    public static final class RecoveryInfo {
        public final boolean recovered;
        public final String crashedId;
        public final String title;
        public final String reason;
        public final long crashedAt;

        private RecoveryInfo(boolean recovered, String crashedId, String title, String reason, long crashedAt) {
            this.recovered = recovered;
            this.crashedId = crashedId;
            this.title = title;
            this.reason = reason;
            this.crashedAt = crashedAt;
        }

        public static RecoveryInfo none() {
            return new RecoveryInfo(false, "", "", "", 0L);
        }

        public static RecoveryInfo recovered(String id, String title, String reason, long crashedAt) {
            return new RecoveryInfo(true, id, title, reason, crashedAt);
        }
    }

    public TranscodeCircuitBreaker(Context context) {
        this.prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public synchronized void markInFlightSync(String id, String title) {
        prefs.edit()
            .putString(KEY_IN_FLIGHT_ID, id != null ? id : "")
            .putString(KEY_IN_FLIGHT_TITLE, title != null ? title : "")
            .putLong(KEY_IN_FLIGHT_AT, System.currentTimeMillis())
            .commit();
    }

    public synchronized void clearInFlightSync() {
        prefs.edit()
            .remove(KEY_IN_FLIGHT_ID)
            .remove(KEY_IN_FLIGHT_TITLE)
            .remove(KEY_IN_FLIGHT_AT)
            .commit();
    }

    public synchronized void recordFailureSync(String id, String title, String reason) {
        if (id == null || id.isEmpty()) return;
        List<FailedRecord> list = listFailedRecords();
        list.removeIf(r -> id.equals(r.id));
        String safeReason = (reason != null && !reason.trim().isEmpty()) ? reason.trim() : "转码异常失败";
        if (safeReason.length() > 300) safeReason = safeReason.substring(0, 300);
        list.add(0, new FailedRecord(
            id,
            title != null && !title.trim().isEmpty() ? title.trim() : id,
            safeReason,
            System.currentTimeMillis()
        ));
        if (list.size() > MAX_FAILED_RECORDS) {
            list = new ArrayList<>(list.subList(0, MAX_FAILED_RECORDS));
        }
        saveFailedListSync(list);
    }

    public synchronized void clearFailureSync(String id) {
        if (id == null || id.isEmpty()) return;
        List<FailedRecord> list = listFailedRecords();
        if (list.removeIf(r -> id.equals(r.id))) {
            saveFailedListSync(list);
        }
    }

    public synchronized List<FailedRecord> listFailedRecords() {
        List<FailedRecord> out = new ArrayList<>();
        String raw = prefs.getString(KEY_FAILED_IDS, "[]");
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                String id = o.optString("id", "");
                if (id.isEmpty()) continue;
                out.add(new FailedRecord(
                    id,
                    o.optString("title", id),
                    o.optString("reason", "未知异常"),
                    o.optLong("failedAt", 0L)
                ));
            }
        } catch (Throwable ignored) {
            // 损坏时安全回退空列表
        }
        return out;
    }

    /** 应用冷启动自愈：检测上次未正常结束的转码任务并清扫残留临时文件 */
    public synchronized void recoverOnStartup(Context ctx, NativeWallpaperRepository repo) {
        try {
            String inFlightId = prefs.getString(KEY_IN_FLIGHT_ID, "");
            if (inFlightId != null && !inFlightId.isEmpty()) {
                String title = prefs.getString(KEY_IN_FLIGHT_TITLE, inFlightId);
                long at = prefs.getLong(KEY_IN_FLIGHT_AT, System.currentTimeMillis());
                String reason = "上次转码期间应用进程异常终止，已触发熔断自动跳过";
                recordFailureSync(inFlightId, title, reason);
                try {
                    JSONObject pending = new JSONObject();
                    pending.put("id", inFlightId);
                    pending.put("title", title != null ? title : inFlightId);
                    pending.put("reason", reason);
                    pending.put("crashedAt", at);
                    prefs.edit()
                        .putString(KEY_PENDING_RECOVERY, pending.toString())
                        .remove(KEY_IN_FLIGHT_ID)
                        .remove(KEY_IN_FLIGHT_TITLE)
                        .remove(KEY_IN_FLIGHT_AT)
                        .commit();
                } catch (Throwable ignored) {
                    clearInFlightSync();
                }
            }
        } catch (Throwable ignored) {
            // ignore
        }

        // 无条件清扫提取与转码残留临时文件（兼容 v0.5.0 闪退后升级覆盖安装）
        sweepTempFiles(new File(ctx.getCacheDir(), "wp_transcode_in"), true);
        if (repo != null) {
            sweepTempFiles(repo.getWallpapersDir(), false);
            sweepTempFiles(repo.getTranscodeCacheDir(), false);
        }
    }

    public synchronized RecoveryInfo consumePendingRecovery() {
        String raw = prefs.getString(KEY_PENDING_RECOVERY, "");
        if (raw == null || raw.isEmpty()) return RecoveryInfo.none();
        prefs.edit().remove(KEY_PENDING_RECOVERY).commit();
        try {
            JSONObject o = new JSONObject(raw);
            String id = o.optString("id", "");
            if (id.isEmpty()) return RecoveryInfo.none();
            return RecoveryInfo.recovered(
                id,
                o.optString("title", id),
                o.optString("reason", "上次转码异常崩溃，已自动跳过"),
                o.optLong("crashedAt", System.currentTimeMillis())
            );
        } catch (Throwable ignored) {
            return RecoveryInfo.none();
        }
    }

    private void saveFailedListSync(List<FailedRecord> list) {
        JSONArray arr = new JSONArray();
        for (FailedRecord r : list) {
            try {
                JSONObject o = new JSONObject();
                o.put("id", r.id);
                o.put("title", r.title);
                o.put("reason", r.reason);
                o.put("failedAt", r.failedAt);
                arr.put(o);
            } catch (Throwable ignored) {
                // ignore
            }
        }
        prefs.edit().putString(KEY_FAILED_IDS, arr.toString()).commit();
    }

    private static void sweepTempFiles(File dir, boolean deleteAll) {
        if (dir == null || !dir.exists() || !dir.isDirectory()) return;
        File[] files = dir.listFiles();
        if (files == null) return;
        for (File f : files) {
            if (!f.isFile()) continue;
            String name = f.getName();
            if (deleteAll || name.endsWith(".tmp.mp4") || name.endsWith(".tmp") || name.endsWith(".part")) {
                NativeWallpaperRepository.deleteQuietly(f);
            }
        }
    }
}
