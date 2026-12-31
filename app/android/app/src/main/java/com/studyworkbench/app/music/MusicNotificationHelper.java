package com.studyworkbench.app.music;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.drawable.Icon;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.SystemClock;
import com.studyworkbench.app.MainActivity;
import com.studyworkbench.app.R;
import com.studyworkbench.app.music.MusicTrackModel.MusicTrack;

/**
 * 音乐前台服务通知渠道、Notification.MediaStyle 构建与 MediaSession 元数据同步助手。
 */
final class MusicNotificationHelper {
    static final String CHANNEL_ID = "swb_music_playback";
    static final int NOTIF_ID = 5201;

    private MusicNotificationHelper() {}

    static void createChannel(Context ctx, NotificationManager nm) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || nm == null) return;
        NotificationChannel ch = new NotificationChannel(
            CHANNEL_ID, ctx.getString(R.string.music_playback_channel_name), NotificationManager.IMPORTANCE_LOW
        );
        ch.setShowBadge(false);
        ch.setSound(null, null);
        nm.createNotificationChannel(ch);
    }

    static void updateMediaSession(
        Context ctx, MediaSession mediaSession, MusicTrack track, boolean playing, long positionMs, long durationMs
    ) {
        if (mediaSession == null) return;
        if (track != null) {
            Bitmap cover = MusicLibraryManager.loadCoverBitmap(ctx, track.coverFileName);
            MediaMetadata.Builder mb = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, track.title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, track.artist.isEmpty() ? "本机离线曲库" : track.artist)
                .putLong(MediaMetadata.METADATA_KEY_DURATION, durationMs);
            if (cover != null) mb.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, cover);
            mediaSession.setMetadata(mb.build());
        }
        long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE
            | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SEEK_TO;
        PlaybackState state = new PlaybackState.Builder()
            .setActions(actions)
            .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, positionMs, playing ? 1f : 0f, SystemClock.elapsedRealtime())
            .build();
        mediaSession.setPlaybackState(state);
    }

    static Notification buildNotification(Context ctx, MediaSession mediaSession, MusicTrack track, boolean playing) {
        Intent openIntent = new Intent(ctx, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent contentIntent = PendingIntent.getActivity(ctx, 5200, openIntent, piFlags);
        PendingIntent prevPi = servicePi(ctx, 5202, MusicPlaybackService.ACTION_PREV, piFlags);
        PendingIntent togglePi = servicePi(ctx, 5203, MusicPlaybackService.ACTION_TOGGLE, piFlags);
        PendingIntent nextPi = servicePi(ctx, 5204, MusicPlaybackService.ACTION_NEXT, piFlags);

        Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(ctx, CHANNEL_ID)
            : new Notification.Builder(ctx);

        String title = track != null ? track.title : "学习工作台音乐";
        String sub = track != null && !track.artist.isEmpty() ? track.artist : "本机离线曲库";
        b.setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(title)
            .setContentText(sub)
            .setContentIntent(contentIntent)
            .setOngoing(playing)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(new Notification.Action.Builder(Icon.createWithResource(ctx, android.R.drawable.ic_media_previous), "上一首", prevPi).build())
            .addAction(new Notification.Action.Builder(Icon.createWithResource(ctx, playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play), playing ? "暂停" : "播放", togglePi).build())
            .addAction(new Notification.Action.Builder(Icon.createWithResource(ctx, android.R.drawable.ic_media_next), "下一首", nextPi).build());
        if (track != null) {
            Bitmap cover = MusicLibraryManager.loadCoverBitmap(ctx, track.coverFileName);
            if (cover != null) b.setLargeIcon(cover);
        }
        Notification.MediaStyle style = new Notification.MediaStyle().setShowActionsInCompactView(0, 1, 2);
        if (mediaSession != null) style.setMediaSession(mediaSession.getSessionToken());
        b.setStyle(style);
        return b.build();
    }

    private static PendingIntent servicePi(Context ctx, int reqCode, String action, int flags) {
        Intent i = new Intent(ctx, MusicPlaybackService.class);
        i.setAction(action);
        return PendingIntent.getService(ctx, reqCode, i, flags);
    }
}
