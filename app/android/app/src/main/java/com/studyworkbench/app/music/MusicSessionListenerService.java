package com.studyworkbench.app.music;

import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

/**
 * 外部音乐会话与状态栏歌词白名单监听服务：
 * - 用于向 Android MediaSessionManager 证明授权以读取外部音乐会话元信息与播放状态；
 * - onNotificationPosted / onNotificationRemoved 仅向 ExternalLyricCapture 转发，
 *   并在第一行严格校验白名单（仅限音乐 App，忽略微信/QQ/短信/系统等一切其他通知）。
 */
public class MusicSessionListenerService extends NotificationListenerService {
    @Override
    public void onListenerConnected() {
        super.onListenerConnected();
        ExternalMediaSessionBridge.notifyListenerConnectionChanged(getApplicationContext(), true);
    }

    @Override
    public void onListenerDisconnected() {
        super.onListenerDisconnected();
        ExternalMediaSessionBridge.notifyListenerConnectionChanged(getApplicationContext(), false);
        ExternalLyricCapture.clear();
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        ExternalLyricCapture.handleNotificationPosted(getPackageName(), sbn);
    }

    @Override
    public void onNotificationRemoved(StatusBarNotification sbn) {
        ExternalLyricCapture.handleNotificationRemoved(getPackageName(), sbn);
    }
}
