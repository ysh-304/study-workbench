import { useRef, useState } from 'react';
import { Bug, Download, RefreshCw, RotateCcw, Trash2, Upload } from 'lucide-react';
import { APP_VERSION } from '../../../constants/version';
import type { AppUpdaterController } from '../../../hooks/useAppUpdater';
import type { MediaBlobRecord, NativeWallpaperItem, StorageStats } from '../../../types/models';
import { formatBytes } from '../../../utils/dateStats';

interface DataBackupSectionProps {
  updater: AppUpdaterController;
  storageStats: StorageStats;
  nativeWallpapers: NativeWallpaperItem[];
  mediaBlobs: MediaBlobRecord[];
  isForceLockActive: boolean;
  onDeleteNativeWallpaper: (id: string) => void;
  onDeleteMediaBlob: (id: string) => void;
  onExportBackup: () => void;
  onImportBackupFile: (file?: File) => void;
  onOpenDiagnostics: () => void;
  onClearAllData: () => void;
}

/** 数据统计、备份导入导出、异常诊断入口及唯一「检查更新」按钮 */
export function DataBackupSection({
  updater,
  storageStats,
  nativeWallpapers,
  mediaBlobs,
  isForceLockActive,
  onDeleteNativeWallpaper,
  onDeleteMediaBlob,
  onExportBackup,
  onImportBackupFile,
  onOpenDiagnostics,
  onClearAllData,
}: DataBackupSectionProps) {
  const [confirmReset, setConfirmReset] = useState(false);
  const importRef = useRef<HTMLInputElement | null>(null);

  return (
    <section className="wb-card flex h-full min-h-0 flex-col overflow-hidden p-4 md:p-5">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 text-sm font-bold text-txt">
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

      <div className="wb-scroller min-h-0 flex-1 space-y-4 overflow-y-auto pt-3">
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
                onClick={() => onDeleteNativeWallpaper(item.id)}
                aria-label={`删除${item.title}`}
                className="shrink-0 p-1 text-rose-500"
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
                onClick={() => onDeleteMediaBlob(m.id)}
                aria-label={`删除${m.name}`}
                className="p-1 text-rose-500"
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
          onClick={onExportBackup}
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
            onImportBackupFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        <button
          type="button"
          onClick={onOpenDiagnostics}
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
                onClearAllData();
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
      </div>
    </section>
  );
}
