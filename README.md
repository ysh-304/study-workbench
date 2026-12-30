# 学习工作台（Study Workbench）

面向 **Android Pad 与 Android 手机** 的 100% 本地离线个人学习工作台（Capacitor 7 + React 19 + TypeScript + Tailwind CSS v4 + IndexedDB + Android 原生 FocusGuard）。

## 核心特性

- **可插拔模块与 12 列自定义 Bento 首页**：自由开关并重排「沉浸自习室 / 待办与科目 / 知识笔记 / 打卡热力图」，首页卡片支持显隐、排序、半宽/全宽与 1/2 格高度切换。
- **全局动态壁纸中心与自适应液态玻璃（Liquid Glass）**：统一收口 6 款内置轻量微光壁纸、本地壁纸导入（MP4/M4V/WebM/MOV/MKV/3GP/OGV/GIF/WebP/APNG/AVIF/HEIC 及 Wallpaper Engine `.mpkg`/`.pkg` 包）、Android 公共文件夹 3 层 SAF 扫描（零复制切片解析 `.mpkg`/`.pkg` 内置视频/NEST `scene.pkg`/`TEXB` 媒体/动图封面，并兼容 PC Steam Workshop 目录，内置 `127.0.0.1` + Token + `HTTP 206` Range 本地流服务）以及 Android 系统动态壁纸透传（Wallpaper Engine 联动，含安装检测与一键跳转）；设置页与壁纸库全分区统一小方框预览网格，开启任意壁纸后自动切换为跟随浅色/深色主题的液态玻璃质感。
- **沉浸自习室**：支持「跟随全局壁纸」或独立覆盖 6 款程序化书房场景 + Canvas 氛围微粒（飘雪 / 樱瓣 / 细雨 / 光尘 / 星芒）+ Web Audio 合成 6 款自然白噪音（默认静音），支持导入本地图片/视频壁纸与音频、切后台自动暂停省电、自定义背景压暗及 HUD 位置/显隐。
- **Android 原生强制锁机与允许应用白名单**：
  - 支持番茄钟（1~240 分钟自定义）、倒计时、正计时、5 分钟起步；
  - 严格专注切屏监测（5~60 秒宽限、分心次数与时长统计）；
  - 强制锁机仅支持 4~6 位自定义纯数字密码或每次随机 6 位防冲动口令，连错 3 次触发 15 秒冷却；
  - 基于 `SystemClock.elapsedRealtime()` 单调时钟防改时间破锁，`AlarmManager.setAlarmClock()` + `FOREGROUND_SERVICE_IMMEDIATE` 防后台冻结；
  - 扫描本机已安装应用并配置允许白名单（可选 `FocusAccessibilityService`，严格声明 `canRetrieveWindowContent="false"`）；
  - 实时预览锁屏激励语、OLED 纯黑常亮防烧屏桌钟（60 秒微移）、平板 `420dp` 居中防拉伸与分屏防绕过。
- **双链 Markdown 笔记**：纯 React VDOM 渲染（无 `innerHTML`），支持标题大纲、`[[双链]]` 出链与反向链接、任务复选框点击写回正文。
- **待办、科目与打卡热力图**：自定义科目增删改与迁移、每日重复与子任务、一键直达自习室专注、每日打卡与主题色联动热力图。
- **应用内 7 源并发自动更新**：国内多高速节点并发竞速取最高版本（支持冷启动与切回前台 60 秒节流检测与红点提示），原生下载并执行体积、`PK\x03\x04` 包头、`SHA-256`、包名与签名证书五重校验，配套转发到 QQ 与存到 Download 目录双备用通道。

## 下载与安装

- Releases 页面：<https://github.com/ysh-304/study-workbench/releases>
- 最新版本清单：`https://edgeone.gh-proxy.org/https://raw.githubusercontent.com/ysh-304/study-workbench/main/version.json`
- 应用包名：`com.studyworkbench.app`（Android 6.0+，100% 本地离线存储）

## 本地构建

```bash
cd app
npm install
npm test
npm run build
npx cap sync android
```

说明：发布版 Android 签名证书仅在本地保管，不包含在本仓库内；自行打包请准备本地 `app/android/keystore/keystore.properties`。
