package com.studyworkbench.app.music;

import android.service.notification.NotificationListenerService;

/**
 * 空实现 NotificationListenerService：
 * 仅用于向 Android MediaSessionManager 证明授权以读取外部音乐会话元信息与播放状态；
 * 严格遵循隐私红线：绝不覆写 onNotificationPosted / onNotificationRemoved，零读取任何聊天或系统通知内容。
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
    }
}
