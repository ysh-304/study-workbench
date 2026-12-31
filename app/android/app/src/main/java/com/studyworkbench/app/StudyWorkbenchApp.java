package com.studyworkbench.app;

import android.app.Application;

/**
 * 轻量 Application 入口：仅注册主进程与 :transcoder 子进程的全局异常诊断记录器，
 * 严禁在此执行任何耗时或重型初始化操作。
 */
public class StudyWorkbenchApp extends Application {
    @Override
    public void onCreate() {
        super.onCreate();
        CrashDiagnostics.installGlobalHandler(this);
    }
}
