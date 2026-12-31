package com.studyworkbench.app.music;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.session.MediaSession;
import android.net.Uri;
import android.os.Build;
import android.os.IBinder;
import com.getcapacitor.JSObject;
import com.studyworkbench.app.music.MusicTrackModel.MusicTrack;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;

/**
 * 本机离线曲库后台前台媒体服务（FOREGROUND_SERVICE_MEDIA_PLAYBACK）：
 * 原生 MediaPlayer + AudioFocus（防叠音/支持 duck）+ 拔耳机自动暂停 + MediaSession。
 */
public class MusicPlaybackService extends Service {
    public static final String CHANNEL_ID = MusicNotificationHelper.CHANNEL_ID;
    public static final int NOTIF_ID = MusicNotificationHelper.NOTIF_ID;

    public static final String ACTION_PLAY_TRACK = "com.studyworkbench.app.music.PLAY_TRACK";
    public static final String ACTION_TOGGLE = "com.studyworkbench.app.music.TOGGLE";
    public static final String ACTION_PAUSE = "com.studyworkbench.app.music.PAUSE";
    public static final String ACTION_NEXT = "com.studyworkbench.app.music.NEXT";
    public static final String ACTION_PREV = "com.studyworkbench.app.music.PREV";
    public static final String ACTION_SEEK = "com.studyworkbench.app.music.SEEK";
    public static final String ACTION_STOP = "com.studyworkbench.app.music.STOP";

    interface StateListener { void onLocalStateChanged(JSObject state); }

    private static final Object LOCK = new Object();
    private static List<MusicTrack> sQueue = new ArrayList<>();
    private static int sCurrentIndex = -1;
    private static String sPlayMode = MusicTrackModel.MODE_ORDER;
    private static float sVolume = 0.8f;
    private static boolean sIsPlaying = false;
    private static long sPositionMs = 0L;
    private static long sDurationMs = 0L;
    private static long sUpdatedAtWallMs = 0L;
    private static String sLastError = "";
    private static StateListener sListener = null;
    private static volatile MusicPlaybackService sActiveInstance = null;

    static void setQueue(List<MusicTrack> tracks) {
        synchronized (LOCK) {
            String currentId = (sCurrentIndex >= 0 && sCurrentIndex < sQueue.size()) ? sQueue.get(sCurrentIndex).id : "";
            sQueue = tracks != null ? new ArrayList<>(tracks) : new ArrayList<>();
            if (sQueue.isEmpty()) sCurrentIndex = -1;
            else if (!currentId.isEmpty()) {
                int idx = findIndexByIdLocked(currentId);
                sCurrentIndex = idx >= 0 ? idx : Math.min(sCurrentIndex, sQueue.size() - 1);
            } else if (sCurrentIndex >= sQueue.size()) sCurrentIndex = sQueue.size() - 1;
        }
    }

    static void setPlayMode(String mode) {
        synchronized (LOCK) { sPlayMode = MusicTrackModel.normalizePlayMode(mode); }
        emitStaticState();
    }

    static void setVolume(float vol) {
        synchronized (LOCK) { sVolume = MusicTrackModel.clampVolume(vol); }
        MusicPlaybackService inst = sActiveInstance;
        if (inst != null) inst.applyPlayerVolume();
        emitStaticState();
    }

    static void setListener(StateListener listener) {
        synchronized (LOCK) { sListener = listener; }
    }

    static JSObject getSnapshot() {
        synchronized (LOCK) {
            JSObject o = new JSObject();
            String trackId = (sCurrentIndex >= 0 && sCurrentIndex < sQueue.size()) ? sQueue.get(sCurrentIndex).id : "";
            o.put("currentTrackId", trackId);
            o.put("isPlaying", sIsPlaying);
            o.put("positionMs", sPositionMs);
            o.put("durationMs", sDurationMs);
            o.put("updatedAtWallMs", sUpdatedAtWallMs);
            o.put("playMode", sPlayMode);
            o.put("volume", sVolume);
            o.put("error", sLastError);
            return o;
        }
    }

    private static int findIndexByIdLocked(String trackId) {
        if (trackId == null || trackId.isEmpty()) return -1;
        for (int i = 0; i < sQueue.size(); i++) {
            if (trackId.equals(sQueue.get(i).id)) return i;
        }
        return -1;
    }

    private static void emitStaticState() {
        StateListener l;
        synchronized (LOCK) { l = sListener; }
        if (l != null) l.onLocalStateChanged(getSnapshot());
    }

    private final Random random = new Random();
    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;
    private MediaSession mediaSession;
    private MediaPlayer mediaPlayer;
    private NotificationManager notificationManager;
    private boolean noisyRegistered = false;
    private boolean isDucking = false;
    private boolean pausedByTransientFocus = false;
    private int consecutiveErrors = 0;
    private boolean prepared = false;
    private boolean startOnPrepared = false;

    private final BroadcastReceiver noisyReceiver = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) pauseInternal(false);
        }
    };

    private final AudioManager.OnAudioFocusChangeListener focusListener = change -> {
        if (change == AudioManager.AUDIOFOCUS_LOSS) {
            pausedByTransientFocus = false;
            pauseInternal(false);
        } else if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            if (isPlayerActuallyPlaying()) { pausedByTransientFocus = true; pauseInternal(true); }
        } else if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
            isDucking = true;
            applyPlayerVolume();
        } else if (change == AudioManager.AUDIOFOCUS_GAIN) {
            isDucking = false;
            applyPlayerVolume();
            if (pausedByTransientFocus) { pausedByTransientFocus = false; resumeInternal(); }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        sActiveInstance = this;
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        notificationManager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        MusicNotificationHelper.createChannel(this, notificationManager);
        initMediaSession();
        registerNoisyReceiver();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || intent.getAction() == null) return START_NOT_STICKY;
        switch (intent.getAction()) {
            case ACTION_PLAY_TRACK: playById(intent.getStringExtra("trackId")); break;
            case ACTION_TOGGLE: togglePlayPause(); break;
            case ACTION_PAUSE: pauseInternal(false); break;
            case ACTION_NEXT: skip(1, false); break;
            case ACTION_PREV: skip(-1, false); break;
            case ACTION_SEEK: seekTo(intent.getLongExtra("positionMs", 0L)); break;
            case ACTION_STOP: stopPlaybackAndSelf(); break;
            default: break;
        }
        return START_NOT_STICKY;
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override
    public void onDestroy() {
        if (sActiveInstance == this) sActiveInstance = null;
        releasePlayer();
        abandonAudioFocus();
        unregisterNoisyReceiver();
        if (mediaSession != null) {
            try { mediaSession.setActive(false); mediaSession.release(); } catch (Throwable ignored) {}
            mediaSession = null;
        }
        synchronized (LOCK) { sIsPlaying = false; sUpdatedAtWallMs = System.currentTimeMillis(); }
        emitStaticState();
        super.onDestroy();
    }

    private void playById(String trackId) {
        MusicTrack target = null;
        synchronized (LOCK) {
            int idx = findIndexByIdLocked(trackId);
            if (idx < 0 && !sQueue.isEmpty()) idx = 0;
            if (idx >= 0) { sCurrentIndex = idx; target = sQueue.get(idx); sLastError = ""; }
        }
        if (target == null) return;
        startForegroundSafe(target, true);
        startTrack(target);
    }

    private void startTrack(MusicTrack track) {
        if (!requestAudioFocus()) {
            synchronized (LOCK) { sIsPlaying = false; sLastError = "音频焦点被占用"; sUpdatedAtWallMs = System.currentTimeMillis(); }
            emitStaticState();
            return;
        }
        releasePlayer();
        prepared = false;
        startOnPrepared = true;
        try {
            MediaPlayer mp = new MediaPlayer();
            mp.setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build());
            Uri uri = Uri.parse(track.uri);
            if ("file".equals(uri.getScheme())) mp.setDataSource(uri.getPath());
            else mp.setDataSource(this, uri);
            mp.setOnPreparedListener(player -> {
                prepared = true;
                consecutiveErrors = 0;
                long dur = Math.max(0L, player.getDuration());
                synchronized (LOCK) {
                    sDurationMs = dur > 0L ? dur : track.durationMs;
                    sPositionMs = 0L;
                    sUpdatedAtWallMs = System.currentTimeMillis();
                }
                applyPlayerVolume();
                if (startOnPrepared) {
                    player.start();
                    synchronized (LOCK) { sIsPlaying = true; sUpdatedAtWallMs = System.currentTimeMillis(); }
                    syncSession(track, true);
                    startForegroundSafe(track, true);
                } else {
                    synchronized (LOCK) { sIsPlaying = false; sUpdatedAtWallMs = System.currentTimeMillis(); }
                    syncSession(track, false);
                }
                emitStaticState();
            });
            mp.setOnCompletionListener(player -> skip(1, true));
            mp.setOnErrorListener((player, what, extra) -> {
                consecutiveErrors++;
                synchronized (LOCK) { sIsPlaying = false; sLastError = "音频解码失败 (" + what + ")"; sUpdatedAtWallMs = System.currentTimeMillis(); }
                emitStaticState();
                int size;
                synchronized (LOCK) { size = sQueue.size(); }
                if (size > 1 && consecutiveErrors < Math.min(3, size)) skip(1, true);
                else stopForeground(false);
                return true;
            });
            mediaPlayer = mp;
            synchronized (LOCK) { sPositionMs = 0L; sDurationMs = track.durationMs; sUpdatedAtWallMs = System.currentTimeMillis(); }
            syncSession(track, true);
            mp.prepareAsync();
        } catch (Throwable t) {
            synchronized (LOCK) { sIsPlaying = false; sLastError = "无法播放该音频文件"; sUpdatedAtWallMs = System.currentTimeMillis(); }
            emitStaticState();
            stopForeground(false);
        }
    }

    private void togglePlayPause() {
        if (isPlayerActuallyPlaying()) pauseInternal(false);
        else if (mediaPlayer != null && prepared) resumeInternal();
        else { MusicTrack cur = getCurrentTrack(); if (cur != null) startTrack(cur); }
    }

    private void resumeInternal() {
        if (mediaPlayer == null || !prepared || !requestAudioFocus()) return;
        try {
            applyPlayerVolume();
            mediaPlayer.start();
            long pos = Math.max(0L, mediaPlayer.getCurrentPosition());
            synchronized (LOCK) { sIsPlaying = true; sPositionMs = pos; sUpdatedAtWallMs = System.currentTimeMillis(); sLastError = ""; }
            MusicTrack cur = getCurrentTrack();
            syncSession(cur, true);
            startForegroundSafe(cur, true);
            emitStaticState();
        } catch (Throwable ignored) {}
    }

    private void pauseInternal(boolean keepFocus) {
        startOnPrepared = false;
        long pos;
        synchronized (LOCK) { pos = sPositionMs; }
        if (mediaPlayer != null && prepared) {
            try {
                if (mediaPlayer.isPlaying()) mediaPlayer.pause();
                pos = Math.max(0L, mediaPlayer.getCurrentPosition());
            } catch (Throwable ignored) {}
        }
        if (!keepFocus) abandonAudioFocus();
        synchronized (LOCK) { sIsPlaying = false; sPositionMs = pos; sUpdatedAtWallMs = System.currentTimeMillis(); }
        MusicTrack cur = getCurrentTrack();
        syncSession(cur, false);
        notifyCurrent(cur, false);
        stopForeground(false);
        emitStaticState();
    }

    private void skip(int direction, boolean autoAdvance) {
        MusicTrack next = null;
        synchronized (LOCK) {
            int size = sQueue.size();
            if (size == 0) return;
            int nextIdx = MusicTrackModel.computeNextIndex(sCurrentIndex, size, sPlayMode, direction, autoAdvance, random.nextInt(size));
            if (nextIdx >= 0 && nextIdx < size) { sCurrentIndex = nextIdx; next = sQueue.get(nextIdx); }
        }
        if (next != null) { startForegroundSafe(next, true); startTrack(next); }
    }

    private void seekTo(long rawPosMs) {
        long clamped;
        synchronized (LOCK) { clamped = MusicTrackModel.clampPosition(rawPosMs, sDurationMs); sPositionMs = clamped; sUpdatedAtWallMs = System.currentTimeMillis(); }
        if (mediaPlayer != null && prepared) { try { mediaPlayer.seekTo((int) clamped); } catch (Throwable ignored) {} }
        syncSession(getCurrentTrack(), isPlayerActuallyPlaying());
        emitStaticState();
    }

    private void stopPlaybackAndSelf() {
        releasePlayer();
        abandonAudioFocus();
        synchronized (LOCK) { sIsPlaying = false; sPositionMs = 0L; sUpdatedAtWallMs = System.currentTimeMillis(); }
        emitStaticState();
        stopForeground(true);
        stopSelf();
    }

    private void applyPlayerVolume() {
        if (mediaPlayer == null) return;
        float base;
        synchronized (LOCK) { base = sVolume; }
        float effective = isDucking ? base * 0.3f : base;
        try { mediaPlayer.setVolume(effective, effective); } catch (Throwable ignored) {}
    }

    private boolean isPlayerActuallyPlaying() {
        try { return mediaPlayer != null && prepared && mediaPlayer.isPlaying(); } catch (Throwable t) { return false; }
    }

    private MusicTrack getCurrentTrack() {
        synchronized (LOCK) { return (sCurrentIndex >= 0 && sCurrentIndex < sQueue.size()) ? sQueue.get(sCurrentIndex) : null; }
    }

    private void syncSession(MusicTrack track, boolean playing) {
        MusicNotificationHelper.updateMediaSession(this, mediaSession, track, playing, sPositionMs, sDurationMs);
    }

    private boolean requestAudioFocus() {
        if (audioManager == null) return true;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (focusRequest == null) {
                    focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                        .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
                        .setOnAudioFocusChangeListener(focusListener)
                        .setWillPauseWhenDucked(false).build();
                }
                return audioManager.requestAudioFocus(focusRequest) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
            }
            return audioManager.requestAudioFocus(focusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        } catch (Throwable t) { return true; }
    }

    private void abandonAudioFocus() {
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && focusRequest != null) audioManager.abandonAudioFocusRequest(focusRequest);
            else audioManager.abandonAudioFocus(focusListener);
        } catch (Throwable ignored) {}
    }

    private void initMediaSession() {
        mediaSession = new MediaSession(this, "StudyWorkbenchMusic");
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { resumeInternal(); }
            @Override public void onPause() { pauseInternal(false); }
            @Override public void onSkipToNext() { skip(1, false); }
            @Override public void onSkipToPrevious() { skip(-1, false); }
            @Override public void onSeekTo(long pos) { seekTo(pos); }
            @Override public void onStop() { stopPlaybackAndSelf(); }
        });
        mediaSession.setActive(true);
    }

    private void startForegroundSafe(MusicTrack track, boolean playing) {
        try {
            Notification n = MusicNotificationHelper.buildNotification(this, mediaSession, track, playing);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            else startForeground(NOTIF_ID, n);
        } catch (Throwable ignored) {}
    }

    private void notifyCurrent(MusicTrack track, boolean playing) {
        try {
            if (notificationManager != null) notificationManager.notify(NOTIF_ID, MusicNotificationHelper.buildNotification(this, mediaSession, track, playing));
        } catch (Throwable ignored) {}
    }

    private void registerNoisyReceiver() {
        if (noisyRegistered) return;
        try { registerReceiver(noisyReceiver, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY)); noisyRegistered = true; } catch (Throwable ignored) {}
    }

    private void unregisterNoisyReceiver() {
        if (!noisyRegistered) return;
        try { unregisterReceiver(noisyReceiver); } catch (Throwable ignored) {}
        noisyRegistered = false;
    }

    private void releasePlayer() {
        prepared = false;
        if (mediaPlayer != null) {
            try { mediaPlayer.reset(); mediaPlayer.release(); } catch (Throwable ignored) {}
            mediaPlayer = null;
        }
    }
}
