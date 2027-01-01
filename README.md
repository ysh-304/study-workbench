# 学习工作台（Study Workbench）

面向 **Android Pad 与 Android 手机** 的 100% 本地离线个人学习工作台（Capacitor 7 + React 19 + TypeScript + Tailwind CSS v4 + IndexedDB + Android 原生 FocusGuard）。

## 核心特性

- **可插拔模块与全应用 PecoFence 式自由卡片布局**：自由开关并重排「沉浸自习室 / 待办与科目 / 知识笔记 / 打卡热力图」；覆盖工作台首页（7 张独立卡片，支持隐藏与恢复胶囊）及自习室普通态、待办、笔记、打卡、设置其余 5 页（共 20 张卡片），支持非交互区 `400ms` 长按选中顺滑续拖、**连续像素 1:1 跟手定位**（告别离散跳格）、**四边+四角 8 向实时缩放**（反侧边锚定）、智能磁吸齐平与两端渐隐激光参考线（按住 `Alt` 临时自由微调）、缩放碰壁精确停在 `14px` 间距处不推飞邻居、拖动邻居静止并圆角白框预告欧氏最近空位、可选「磁吸对齐 / 允许重叠」开关与置顶层级，宽屏（`>= 768px` 非破坏性比例投影）与手机竖屏独立持久化，并无损兼容 `v0.7.0` / `v0.8.0` 存档与 JSON 备份。
- **全局动态壁纸中心与自适应液态玻璃（Liquid Glass）**：统一收口 6 款内置轻量微光壁纸、本地壁纸导入（Android 端直存私有仓库 `filesDir/wallpapers/`，绕开 IndexedDB 80 MB 上限；转码运行于独立 `:transcoder` 子进程，优先 **AndroidX Media3 Transformer** 硬件转码，失败自动降级至精简 16KB 页对齐 **FFmpeg `libx264`** 软解兜底并限制线程/内存峰值，带实时进度条与取消按钮；Web 预览端通过 `core/mpkgParser.ts` 与 IndexedDB 降级支持）、Android 公共文件夹 3 层 SAF 扫描（零复制切片解析 `.mpkg`/`.pkg` 与 PC Steam Workshop 目录，通过同源 HTTPS 进程内拦截 `https://localhost/__swb_media__/` 提供 `HTTP 206` Range 流与缩略图（默认启用 0-offset 契约 + O(1) `seek`/`FileChannel.position` 瞬时 `skip()` 并附带启动 5ms `/__swb_media__/selftest` 内核自检，消除 Mixed Content 与 Chromium 双重跳过问题）；缩略图优先从已转码视频抽帧；对未优化文件夹视频提供 0.1s 原生前置快检与 3s 加载超时守卫（含「继续等待」），加载中/失败时用透明 `poster` 与静态封面过渡消除 WebView 默认大黑圆播放图标；播放失败时弹出带真实错误码、WebView `canPlayType()` 与 `Range(0-63)` 探测结果的操作浮卡，支持「转码修复 / 强制 FFmpeg 重转 / 转为 WebM / 恢复纯色壁纸 / 暂不处理」，严禁冷启动静默自动转码并内置崩溃熔断器与异常诊断日志）；全局壁纸与自习室独立壁纸统一复用原生资产模型，保留 WebView `<video>` 渲染确保跟随浅色/深色主题的液态玻璃毛玻璃模糊效果完整可用。
- **模块化分层、容错与静态防线**：前端原生桥接统一收口至 `src/native/`，状态拆分为 `UiNavContext`、`ThemeSettingsContext`、`WallpaperLibraryContext`（含独立 `TranscodeProgressContext`）与 `StudyDataContext`（无聚合 `useWorkbench`），根级与模块级接入 `ErrorBoundary`；Android 原生 `wallpaper/` 拆为薄路由 `WallpaperBridgePlugin` + 4 个业务协调器 + 公共流/IO/缩略图组件；`npm run check` 强制执行类型检查、安全与分层/文件体积守卫；非首屏重型视图采用 `React.lazy` 按需分包。
- **沉浸自习室**：全面接入全应用统一的全局壁纸与自适应浅/深色液态玻璃材质（在「氛围与壁纸」抽屉可一键直达全局壁纸中心），保留 Canvas 氛围微粒（飘雪 / 樱瓣 / 细雨 / 光尘 / 星芒）+ Web Audio 合成 6 款自然白噪音（默认静音）与本地音频导入、切后台自动暂停省电及沉浸 HUD 位置/显隐。
- **自习室常驻音乐卡片与双通道实时歌词**：移除悬浮拖拽弹窗遮挡与隐藏态，普通态常驻嵌入计时器正下方、沉浸态常驻计时卡下方并自适应浅/深色主题与液态玻璃；**本机离线曲库**支持 Android SAF 扫描目录、单文件导入私有目录、ID3 元数据与内嵌专辑封面解析、进度/音量/顺序单曲随机控制、跨页与息屏原生前台续播（`FOREGROUND_SERVICE_MEDIA_PLAYBACK` + 通知栏/锁屏控播卡片），并离线支持同目录同名 `.lrc`、MP3/FLAC/M4A 内嵌歌词（`USLT` / Vorbis `LYRICS` / MP4 `©lyr`）与手动导入 `.lrc`；**外部音乐模式**支持自动发现并选择默认已安装音乐应用（网易云/QQ 音乐手机与平板版、vivo/OriginOS 音乐、汽水、Apple Music、Spotify 等），无论是否已有活跃会话均常驻显示 `|< ▶ >|` 控播键，点击播放按三阶自动唤醒（活跃 `MediaSession` 直播 → 绑定 `MediaBrowserService` 与定向 `ACTION_MEDIA_BUTTON` 纯后台唤醒 → 若 1.5 秒内被系统冻结拦截且不在锁机禁区，自动冷启拉起并在具备悬浮窗权限时自动切回自习室），通过**双通道实时歌词**（白名单仅限音乐 App 的状态栏实时歌词捕获，忽略微信/QQ/短信/系统等一切其他通知 + 可选联网 LRCLIB/网易云 LRC 多行滚动补全与本地缓存，支持双通道切换、点击歌词跳转与 `±0.5s` 偏移微调）；音乐与白噪音可独立音量混音，本机与外部音乐通过 `AudioFocus` 自动互斥；强制锁机期间允许卡内控播，冷启兜底与「打开 App」严格遵守允许应用白名单；OLED 桌钟仅播放中展示低亮度微移控播条与当前 1 句歌词。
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
npm run check
npm test
npm run build
npx cap sync android
```

说明：发布版 Android 签名证书仅在本地保管，不包含在本仓库内；自行打包请准备本地 `app/android/keystore/keystore.properties`。
