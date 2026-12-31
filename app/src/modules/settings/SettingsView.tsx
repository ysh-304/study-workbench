import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bug,
  Copy,
  Download,
  LockKeyhole,
  Palette,
  Puzzle,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { APP_VERSION } from '../../constants/version';
import {
  TOGGLEABLE_MODULE_IDS,
  getModuleById,
  moveModuleOrder,
  toggleModuleEnabled,
} from '../../core/moduleRegistry';
import { ACCENT_PRESETS } from '../../core/themes';
import { formatFrontendProbeSection } from '../../core/mediaProbe';
import {
  BUILTIN_THEME_WALLPAPERS,
  describeGlobalWallpaper,
  getOriginBadgeLabel,
} from '../../core/wallpapers';
import { DEFAULT_LOCK_MOTTO } from '../../db/defaults';
import { useFocusState } from '../../context/FocusContext';
import {
  useStudyData,
  useThemeWallpaper,
  useToastActions,
} from '../../context/WorkbenchContext';
import type {
  CrashDiagnosticsReport,
  GlobalWallpaperSource,
  StorageStats,
  ThemeMode,
} from '../../types/models';
import { wallpaperBridge } from '../../native/wallpaperBridge';
import { downloadBackupJson, validateBackupPayload } from '../../utils/backup';
import { formatBytes } from '../../utils/dateStats';
import { ModalDialog } from '../../components/common/ModalDialog';
import { PinLockModal } from '../../components/common/PinLockModal';
import { WallpaperTileCard } from '../../components/common/WallpaperTileCard';
import type { AppUpdaterController } from '../../hooks/useAppUpdater';
import { AllowedAppsModal } from '../focus/AllowedAppsModal';
import { LockMottoModal } from '../focus/LockMottoModal';

const WallpaperStudioModal = lazy(() =>
  import('./WallpaperStudioModal').then((m) => ({ default: m.WallpaperStudioModal })),
);

const EMPTY_STORAGE_STATS: StorageStats = {
  dataBytesEstimate: 0,
  mediaBytes: 0,
  nativeMediaBytes: 0,
  mediaCount: 0,
  taskCount: 0,
  noteCount: 0,
  sessionCount: 0,
  checkinCount: 0,
};

export function SettingsView({ updater }: { updater: AppUpdaterController }) {
  const {
    settings,
    effectiveTheme,
    nativeWallpapers,
    nativeStorageBytes,
    mediaBlobs,
    mediaUrlMap,
    folderWallpapers,
    updateSettings,
    selectGlobalWallpaper,
    deleteNativeWallpaper,
    deleteMediaBlob,
    ensureAllWebMediaLoaded,
  } = useThemeWallpaper();
  const {
    subjects,
    tasks,
    sessions,
    checkins,
    notes,
    getRawSnapshot,
    restoreFromBackup,
    clearAllData,
    computeStorageStatsAsync,
  } = useStudyData();
  const { pushToast } = useToastActions();

  const { isForceLockActive, perms, requestUsageAccess } = useFocusState();
  const [pinOpen, setPinOpen] = useState(false);
  const [mottoOpen, setMottoOpen] = useState(false);
  const [appsOpen, setAppsOpen] = useState(false);
  const [wallpaperOpen, setWallpaperOpen] = useState(false);
  const [diagOpen, setDiagOpen] = useState(false);
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagReport, setDiagReport] = useState<CrashDiagnosticsReport | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [storageStats, setStorageStats] = useState<StorageStats>(EMPTY_STORAGE_STATS);
  const importRef = useRef<HTMLInputElement | null>(null);

  const loadDiagnostics = async () => {
    setDiagLoading(true);
    try {
      const report = await wallpaperBridge.getCrashDiagnostics();
      const frontendSection = formatFrontendProbeSection();
      setDiagReport({
        ...report,
        reportText: `${report.reportText.trimEnd()}\n${frontendSection}`,
      });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '读取异常诊断失败', 'error');
    } finally {
      setDiagLoading(false);
    }
  };

  const handleOpenDiagnostics = () => {
    setDiagOpen(true);
    void loadDiagnostics();
  };

  const handleCopyDiagnostics = async () => {
    const text = diagReport?.reportText ?? '';
    if (!text) return;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        pushToast('诊断日志已复制到剪贴板', 'success');
        return;
      }
    } catch {
      // 回退至隐藏 textarea
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      pushToast('诊断日志已复制到剪贴板', 'success');
    } catch {
      pushToast('复制失败，请长按日志文本手动复制', 'error');
    }
  };

  useEffect(() => {
    void ensureAllWebMediaLoaded();
  }, [ensureAllWebMediaLoaded]);

  useEffect(() => {
    let alive = true;
    void computeStorageStatsAsync().then((s) => {
      if (alive) setStorageStats(s);
    });
    return () => {
      alive = false;
    };
  }, [
    checkins.length,
    computeStorageStatsAsync,
    mediaBlobs.length,
    nativeStorageBytes,
    nativeWallpapers.length,
    notes.length,
    sessions.length,
    subjects.length,
    tasks.length,
  ]);

  const wp = settings.wallpaper;
  const wpActive = wp.source !== 'none';
  const wpLabel = describeGlobalWallpaper(wp, mediaBlobs, folderWallpapers, nativeWallpapers);

  const quickWallpapers = (() => {
    const nativeItems = nativeWallpapers.map((item) => {
      const isVideo = item.mediaKind === 'video';
      const isAnimatedGif =
        (item.originTag === 'local-gif' || item.originTag === 'mpkg-gif') &&
        item.sizeBytes <= 4 * 1024 * 1024;
      return {
        key: `local:${item.id}`,
        source: 'local' as GlobalWallpaperSource,
        id: item.id,
        title: item.title,
        badge: getOriginBadgeLabel(item.originTag, item.mediaKind),
        optimized: item.optimized,
        isVideo,
        tone: 'dark' as const,
        previewCss: undefined as string | undefined,
        imageUrl: isAnimatedGif ? item.mediaUrl : item.thumbUrl,
        videoUrl: isVideo && !item.thumbUrl ? item.mediaUrl : null,
      };
    });

    const localItems = mediaBlobs
      .filter((m) => m.kind === 'wallpaper-image' || m.kind === 'wallpaper-video')
      .map((m) => {
        const isVideo = m.kind === 'wallpaper-video';
        const url = mediaUrlMap.get(m.id) ?? null;
        return {
          key: `local:${m.id}`,
          source: 'local' as GlobalWallpaperSource,
          id: m.id,
          title: m.name,
          badge: getOriginBadgeLabel(m.originTag, isVideo ? 'video' : 'image'),
          optimized: false,
          isVideo,
          tone: 'dark' as const,
          previewCss: undefined as string | undefined,
          imageUrl: m.thumbDataUrl ?? (!isVideo ? url : null),
          videoUrl: isVideo && !m.thumbDataUrl ? url : null,
        };
      });

    const folderItems = folderWallpapers.map((item) => {
      const isAnimatedGif =
        (item.originTag === 'folder-gif' || item.originTag === 'mpkg-gif') &&
        item.sizeBytes <= 4 * 1024 * 1024;
      return {
        key: `folder:${item.id}`,
        source: 'folder' as GlobalWallpaperSource,
        id: item.id,
        title: item.title,
        badge: getOriginBadgeLabel(item.originTag, item.mediaKind),
        optimized: Boolean(item.optimized),
        isVideo: item.mediaKind === 'video',
        tone: 'dark' as const,
        previewCss: undefined as string | undefined,
        imageUrl: isAnimatedGif ? item.mediaUrl : item.thumbUrl,
        videoUrl: null as string | null,
      };
    });

    const builtinItems = BUILTIN_THEME_WALLPAPERS.map((item) => ({
      key: `builtin:${item.id}`,
      source: 'builtin' as GlobalWallpaperSource,
      id: item.id,
      title: item.name,
      badge: item.tag,
      optimized: false,
      isVideo: false,
      tone: item.tone,
      previewCss: item.previewCss,
      imageUrl: null as string | null,
      videoUrl: null as string | null,
    }));

    const all = [...nativeItems, ...localItems, ...folderItems, ...builtinItems];
    const activeKey = `${wp.source}:${wp.selectedId}`;
    const activeIdx = all.findIndex((item) => item.key === activeKey);
    if (activeIdx >= 6) {
      const [hit] = all.splice(activeIdx, 1);
      all.unshift(hit);
    }
    return { items: all.slice(0, 6), total: all.length };
  })();

  const handleImport = async (file?: File) => {
    if (!file) return;
    const text = await file.text();
    const checked = validateBackupPayload(text, { isForceLockActive });
    if (!checked.ok) {
      pushToast(checked.error, 'error');
      return;
    }
    await restoreFromBackup(checked.payload);
  };

  return (
    <div className="space-y-4">
      {/* 可插拔模块管理 */}
      <section className="wb-card space-y-3 p-5">
        <div className="flex items-center gap-2 text-sm font-bold text-txt">
          <Puzzle className="h-4 w-4 text-accent" aria-hidden="true" />
          <span>模块开关与排序</span>
        </div>

        <div className="space-y-2">
          {settings.enabledModules.map((id, idx) => {
            const meta = getModuleById(id);
            return (
              <div
                key={id}
                className="flex items-center justify-between gap-2 rounded-2xl border border-border-subtle bg-elevated/60 px-3.5 py-2.5"
              >
                <span className="text-sm font-semibold text-txt">{meta.label}</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() =>
                      void updateSettings({
                        enabledModules: moveModuleOrder(settings.enabledModules, id, 'up'),
                      })
                    }
                    aria-label={`上移${meta.label}`}
                    className="wb-btn wb-btn-ghost h-8 w-8 p-0"
                  >
                    <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === settings.enabledModules.length - 1}
                    onClick={() =>
                      void updateSettings({
                        enabledModules: moveModuleOrder(settings.enabledModules, id, 'down'),
                      })
                    }
                    aria-label={`下移${meta.label}`}
                    className="wb-btn wb-btn-ghost h-8 w-8 p-0"
                  >
                    <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void updateSettings({
                        enabledModules: toggleModuleEnabled(settings.enabledModules, id),
                      })
                    }
                    className="wb-btn wb-btn-outline h-8 px-3 text-xs text-rose-600 dark:text-rose-400"
                  >
                    隐藏
                  </button>
                </div>
              </div>
            );
          })}

          {TOGGLEABLE_MODULE_IDS.filter((id) => !settings.enabledModules.includes(id)).map((id) => {
            const meta = getModuleById(id);
            return (
              <div
                key={id}
                className="flex items-center justify-between gap-2 rounded-2xl border border-dashed border-border-strong px-3.5 py-2.5"
              >
                <span className="text-sm font-medium text-txt-muted">{meta.label}</span>
                <button
                  type="button"
                  onClick={() =>
                    void updateSettings({
                      enabledModules: toggleModuleEnabled(settings.enabledModules, id),
                    })
                  }
                  className="wb-btn wb-btn-primary h-8 px-3 text-xs"
                >
                  启用
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* 外观与主题 */}
      <section className="wb-card space-y-4 p-5">
        <div className="flex items-center gap-2 text-sm font-bold text-txt">
          <Palette className="h-4 w-4 text-accent" aria-hidden="true" />
          <span>主题与强调色</span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ['light', '浅色'],
              ['dark', '深色'],
              ['system', '跟随系统'],
            ] as Array<[ThemeMode, string]>
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => void updateSettings({ theme: mode })}
              className={`rounded-xl border py-2.5 text-xs font-semibold transition ${
                settings.theme === mode
                  ? 'border-accent bg-accent-soft text-accent'
                  : 'border-border-subtle bg-elevated text-txt-secondary'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {ACCENT_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => void updateSettings({ accentColor: preset.id })}
              className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                settings.accentColor === preset.id
                  ? 'border-accent bg-accent-soft text-accent'
                  : 'border-border-subtle bg-elevated text-txt-secondary'
              }`}
            >
              <span
                className="h-4 w-4 shrink-0 rounded-full"
                style={{ backgroundColor: preset.swatch }}
              />
              <span>{preset.label}</span>
            </button>
          ))}
        </div>

        {/* 全局动态壁纸与液态玻璃快捷预览网格 */}
        <div className="space-y-3 rounded-2xl border border-border-subtle bg-elevated/70 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Sparkles className={`h-3.5 w-3.5 shrink-0 ${wpActive ? 'text-accent' : 'text-txt-muted'}`} aria-hidden="true" />
                <span className="text-xs font-bold text-txt">全局壁纸与液态玻璃</span>
                <span className="rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold text-accent">
                  {wpActive ? (effectiveTheme === 'dark' ? '深色玻璃' : '浅色玻璃') : '纯色'}
                </span>
              </div>
              <div className="mt-0.5 truncate text-[11px] text-txt-muted">{wpLabel}</div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {wpActive && (
                <button
                  type="button"
                  disabled={wp.source === 'system-live' && isForceLockActive}
                  onClick={() => void selectGlobalWallpaper('none', '', { isForceLockActive })}
                  className="wb-btn wb-btn-ghost h-8 px-2.5 text-xs"
                >
                  恢复纯色
                </button>
              )}
              <button
                type="button"
                onClick={() => setWallpaperOpen(true)}
                className="wb-btn wb-btn-primary h-8 px-3 text-xs"
              >
                {quickWallpapers.total > 6 ? `全部壁纸库（${quickWallpapers.total}）` : '打开壁纸库'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {quickWallpapers.items.map((item) => (
              <WallpaperTileCard
                key={item.key}
                title={item.title}
                badge={item.badge}
                optimized={item.optimized}
                tone={item.tone}
                isVideo={item.isVideo}
                previewCss={item.previewCss}
                imageUrl={item.imageUrl}
                videoUrl={item.videoUrl}
                selected={wp.source === item.source && wp.selectedId === item.id}
                ariaLabel={`快捷应用壁纸 ${item.title}`}
                onSelect={() =>
                  void selectGlobalWallpaper(item.source, item.id, { isForceLockActive })
                }
              />
            ))}
          </div>
        </div>
      </section>

      {/* 专注与锁机详设 */}
      <section className="wb-card space-y-3.5 p-5">
        <div className="flex items-center gap-2 text-sm font-bold text-txt">
          <LockKeyhole className="h-4 w-4 text-accent" aria-hidden="true" />
          <span>专注与锁机配置</span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
          <label className="space-y-1">
            <span className="text-txt-secondary">默认番茄分钟</span>
            <input
              type="number"
              min={1}
              max={240}
              value={settings.pomodoroFocusMin}
              onChange={(e) =>
                void updateSettings({
                  pomodoroFocusMin: Math.min(240, Math.max(1, Number(e.target.value) || 25)),
                })
              }
              className="wb-input tabular-nums"
            />
          </label>
          <label className="space-y-1">
            <span className="text-txt-secondary">每日目标分钟</span>
            <input
              type="number"
              min={10}
              max={600}
              value={settings.dailyGoalMin}
              onChange={(e) =>
                void updateSettings({
                  dailyGoalMin: Math.min(600, Math.max(10, Number(e.target.value) || 60)),
                })
              }
              className="wb-input tabular-nums"
            />
          </label>
          <label className="space-y-1">
            <span className="text-txt-secondary">切屏宽限秒数</span>
            <input
              type="number"
              min={5}
              max={60}
              value={settings.leaveGraceSec}
              onChange={(e) =>
                void updateSettings({
                  leaveGraceSec: Math.min(60, Math.max(5, Number(e.target.value) || 15)),
                })
              }
              className="wb-input tabular-nums"
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setPinOpen(true)} className="wb-btn wb-btn-outline h-10 px-4 text-xs">
            {settings.focusLockPin ? '修改锁屏密码' : '设置锁屏密码'}
          </button>
          <button type="button" onClick={() => setMottoOpen(true)} className="wb-btn wb-btn-outline h-10 px-4 text-xs">
            编辑激励语
          </button>
          <button type="button" onClick={() => setAppsOpen(true)} className="wb-btn wb-btn-outline h-10 px-4 text-xs">
            允许应用 · {settings.focusAllowedApps.length} 个
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs">
          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-border-subtle bg-elevated px-3 py-2.5">
            <span>结束提示音</span>
            <input
              type="checkbox"
              checked={settings.soundEnabled}
              onChange={(e) => void updateSettings({ soundEnabled: e.target.checked })}
              className="h-4 w-4"
            />
          </label>
          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-border-subtle bg-elevated px-3 py-2.5">
            <span>震动反馈</span>
            <input
              type="checkbox"
              checked={settings.vibrateEnabled}
              onChange={(e) => void updateSettings({ vibrateEnabled: e.target.checked })}
              className="h-4 w-4"
            />
          </label>
        </div>
      </section>

      {/* 导入素材与本地备份 */}
      <section className="wb-card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-bold text-txt">
          <div className="flex items-center gap-2">
            <span>数据与备份</span>
            <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent tabular-nums">
              v{APP_VERSION}
            </span>
          </div>
          <button
            type="button"
            disabled={updater.checkingUpdate}
            onClick={() => {
              if (updater.latestRelease?.hasUpdate) {
                updater.setUpdateModalOpen(true);
              } else {
                void updater.manualCheckUpdate();
              }
            }}
            className="wb-btn wb-btn-outline h-8 px-3 text-xs font-semibold"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${updater.checkingUpdate ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>
              {updater.checkingUpdate
                ? '检查中…'
                : updater.latestRelease?.hasUpdate
                  ? `发现新版本 v${updater.latestRelease.version}`
                  : '检查更新'}
            </span>
            {updater.latestRelease?.hasUpdate && !updater.checkingUpdate && (
              <span className="h-2 w-2 rounded-full bg-rose-500" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-4">
          <div className="rounded-xl bg-elevated p-3">
            <div className="text-txt-muted">结构数据</div>
            <div className="mt-1 font-bold text-txt tabular-nums">
              {formatBytes(storageStats.dataBytesEstimate)}
            </div>
          </div>
          <div className="rounded-xl bg-elevated p-3">
            <div className="text-txt-muted">媒体素材</div>
            <div className="mt-1 font-bold text-txt tabular-nums">
              {formatBytes(storageStats.mediaBytes)}
            </div>
          </div>
          <div className="rounded-xl bg-elevated p-3">
            <div className="text-txt-muted">笔记数量</div>
            <div className="mt-1 font-bold text-txt tabular-nums">{storageStats.noteCount} 篇</div>
          </div>
          <div className="rounded-xl bg-elevated p-3">
            <div className="text-txt-muted">专注记录</div>
            <div className="mt-1 font-bold text-txt tabular-nums">{storageStats.sessionCount} 次</div>
          </div>
        </div>

        {(nativeWallpapers.length > 0 || mediaBlobs.length > 0) && (
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-txt-secondary">已导入素材</div>
            {nativeWallpapers.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-elevated px-3 py-2 text-xs"
              >
                <span className="flex min-w-0 items-center gap-1.5 truncate text-txt">
                  <span className="truncate">
                    {item.title} · {formatBytes(item.sizeBytes)}
                  </span>
                  {item.optimized && item.mediaKind === 'video' && (
                    <span className="shrink-0 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                      已优化
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => void deleteNativeWallpaper(item.id)}
                  aria-label={`删除${item.title}`}
                  className="shrink-0 text-rose-500 p-1"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
            {mediaBlobs.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between rounded-xl bg-elevated px-3 py-2 text-xs"
              >
                <span className="truncate text-txt">
                  {m.name} · {formatBytes(m.sizeBytes)}
                </span>
                <button
                  type="button"
                  onClick={() => void deleteMediaBlob(m.id)}
                  aria-label={`删除${m.name}`}
                  className="text-rose-500 p-1"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => downloadBackupJson(getRawSnapshot())}
            className="wb-btn wb-btn-primary h-10 px-4 text-xs"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>导出备份</span>
          </button>

          <button
            type="button"
            disabled={isForceLockActive}
            onClick={() => importRef.current?.click()}
            className="wb-btn wb-btn-outline h-10 px-4 text-xs"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            <span>{isForceLockActive ? '锁机中禁止导入' : '导入恢复'}</span>
          </button>
          <input
            ref={importRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(e) => {
              void handleImport(e.target.files?.[0]);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            onClick={handleOpenDiagnostics}
            className="wb-btn wb-btn-outline h-10 px-4 text-xs"
          >
            <Bug className="h-4 w-4" aria-hidden="true" />
            <span>查看异常诊断</span>
          </button>

          {confirmReset ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setConfirmReset(false);
                  void clearAllData();
                }}
                className="wb-btn h-10 bg-rose-600 px-3 text-xs text-white"
              >
                确认清空
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="wb-btn wb-btn-outline h-10 px-3 text-xs"
              >
                取消
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={isForceLockActive}
              onClick={() => setConfirmReset(true)}
              className="wb-btn wb-btn-outline h-10 px-4 text-xs text-rose-600 dark:text-rose-400"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>清空全部数据</span>
            </button>
          )}
        </div>
      </section>

      <PinLockModal
        open={pinOpen}
        mode="setup"
        onClose={() => setPinOpen(false)}
        onSuccess={(pin) => {
          setPinOpen(false);
          void updateSettings({ focusLockPin: pin, focusLockPinMode: 'custom' });
          pushToast('锁屏密码已更新', 'success');
        }}
      />
      <LockMottoModal
        open={mottoOpen}
        value={settings.focusLockMotto || DEFAULT_LOCK_MOTTO}
        onClose={() => setMottoOpen(false)}
        onSave={(motto) => updateSettings({ focusLockMotto: motto })}
      />
      <AllowedAppsModal
        open={appsOpen}
        selected={settings.focusAllowedApps}
        usageStatsGranted={perms.usageStatsGranted}
        accessibilityGranted={perms.accessibilityGranted}
        onRequestUsageAccess={requestUsageAccess}
        onClose={() => setAppsOpen(false)}
        onSave={(apps) => updateSettings({ focusAllowedApps: apps })}
      />
      {wallpaperOpen && (
        <Suspense fallback={null}>
          <WallpaperStudioModal open={wallpaperOpen} onClose={() => setWallpaperOpen(false)} />
        </Suspense>
      )}
      <ModalDialog
        open={diagOpen}
        onClose={() => setDiagOpen(false)}
        title="最近异常与崩溃诊断"
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border-subtle bg-elevated/70 px-3.5 py-2.5">
            <span className="font-medium text-txt">
              {diagLoading
                ? '正在采集主进程与转码子进程诊断信息…'
                : diagReport?.summary ?? '点击刷新获取诊断日志'}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={diagLoading}
                onClick={() => void loadDiagnostics()}
                className="wb-btn wb-btn-ghost h-8 px-2.5 text-xs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${diagLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>刷新</span>
              </button>
              <button
                type="button"
                disabled={!diagReport?.reportText}
                onClick={() => void handleCopyDiagnostics()}
                className="wb-btn wb-btn-primary h-8 px-3 text-xs"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>一键复制日志</span>
              </button>
            </div>
          </div>

          <pre className="max-h-[55vh] overflow-auto whitespace-pre-wrap break-words rounded-2xl border border-border-subtle bg-elevated/60 p-3.5 font-mono text-[11px] leading-relaxed text-txt-secondary select-text">
            {diagReport?.reportText || (diagLoading ? '加载中…' : '暂无诊断信息')}
          </pre>
        </div>
      </ModalDialog>
    </div>
  );
}
