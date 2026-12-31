import { useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink } from 'lucide-react';
import type { GlobalWallpaperSource, SystemWallpaperStatus } from '../../../types/models';

interface SystemLiveWallpaperSectionProps {
  selectedSource: GlobalWallpaperSource;
  systemWallpaperStatus: SystemWallpaperStatus;
  isForceLockActive: boolean;
  onTogglePassthrough: () => void;
  onOpenWallpaperEngine: () => void;
  onOpenLiveWallpaperChooser: () => void;
}

/** 分区 4：Android 系统动态壁纸透传与 Wallpaper Engine 联动 */
export function SystemLiveWallpaperSection({
  selectedSource,
  systemWallpaperStatus,
  isForceLockActive,
  onTogglePassthrough,
  onOpenWallpaperEngine,
  onOpenLiveWallpaperChooser,
}: SystemLiveWallpaperSectionProps) {
  const [romHelpOpen, setRomHelpOpen] = useState(false);

  return (
    <section className="space-y-3 border-t border-border-subtle pt-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-xs font-bold text-txt">系统动态壁纸透传（Wallpaper Engine 联动）</h2>
          <p className="text-[11px] text-txt-muted">
            直接透出底层正在运行的 Wallpaper Engine 2D/3D/粒子/交互场景
          </p>
        </div>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
            selectedSource === 'system-live'
              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
              : 'bg-elevated text-txt-muted'
          }`}
        >
          {selectedSource === 'system-live' ? '已开启' : '未开启'}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2 rounded-2xl border border-border-subtle bg-elevated/60 p-3 text-xs sm:grid-cols-2">
        <div className="space-y-0.5">
          <div className="text-txt-muted">Wallpaper Engine 客户端</div>
          <div className="font-semibold text-txt">
            {!systemWallpaperStatus.supported
              ? 'Web 预览环境（真机可用）'
              : systemWallpaperStatus.weInstalled
                ? '已安装'
                : '未检测到（仍可透传系统动态壁纸）'}
          </div>
        </div>
        <div className="space-y-0.5">
          <div className="text-txt-muted">当前系统壁纸</div>
          <div className="truncate font-semibold text-txt">
            {!systemWallpaperStatus.supported
              ? '将显示深空微光预览底'
              : systemWallpaperStatus.isLiveWallpaper
                ? systemWallpaperStatus.activeLabel ||
                  systemWallpaperStatus.activePackage ||
                  '动态壁纸运行中'
                : '静态壁纸或待检测'}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={isForceLockActive}
          onClick={onTogglePassthrough}
          className={`wb-btn h-9 px-3.5 text-xs ${
            selectedSource === 'system-live' ? 'wb-btn-outline' : 'wb-btn-primary'
          }`}
        >
          <span>
            {isForceLockActive
              ? '锁机中禁止切换透传'
              : selectedSource === 'system-live'
                ? '关闭透传并恢复纯色'
                : '启用系统动态壁纸透传'}
          </span>
        </button>

        {systemWallpaperStatus.supported && (
          <>
            <button
              type="button"
              onClick={onOpenWallpaperEngine}
              className="wb-btn wb-btn-outline h-9 px-3 text-xs"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              <span>打开 Wallpaper Engine</span>
            </button>
            <button
              type="button"
              onClick={onOpenLiveWallpaperChooser}
              className="wb-btn wb-btn-ghost h-9 px-3 text-xs"
            >
              <span>系统壁纸选择器</span>
            </button>
          </>
        )}
      </div>

      <button
        type="button"
        onClick={() => setRomHelpOpen((v) => !v)}
        className="flex w-full items-center justify-between rounded-xl bg-elevated/60 px-3 py-2 text-[11px] font-medium text-txt-secondary"
      >
        <span>国产系统（HyperOS / ColorOS / OriginOS / HarmonyOS）后台防暂停指引</span>
        {romHelpOpen ? (
          <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        )}
      </button>
      {romHelpOpen && (
        <div className="space-y-1 rounded-xl border border-border-subtle bg-elevated/40 px-3 py-2.5 text-[11px] leading-relaxed text-txt-secondary">
          <p>
            1. 透传切换时仅重启一次应用窗口以切换透明表面格式，日常切换内置/本地/文件夹壁纸无需重启。
          </p>
          <p>
            2. 透传与系统桌面共用同一张壁纸；若进入本应用后动态壁纸静止或降帧，请在系统设置中将
            Wallpaper Engine 设为「省电无限制 / 允许后台运行」，并在多任务界面加锁。
          </p>
          <p>3. 建议在 Wallpaper Engine 设置中将帧率控制在 30 FPS 以平衡平板续航与发热。</p>
        </div>
      )}
    </section>
  );
}
