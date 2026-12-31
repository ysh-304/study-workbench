import { DEFAULT_WALLPAPER_SETTINGS } from '../../../core/wallpapers';
import type { GlobalWallpaperSettings } from '../../../types/models';

interface LiquidGlassControlsProps {
  wallpaper: GlobalWallpaperSettings;
  onUpdate: (patch: Partial<GlobalWallpaperSettings>) => void;
}

/** 分区 5：液态玻璃质感滑块与省电去模糊模式 */
export function LiquidGlassControls({ wallpaper: wp, onUpdate }: LiquidGlassControlsProps) {
  return (
    <section className="space-y-3 border-t border-border-subtle pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xs font-bold text-txt">液态玻璃质感调节</h2>
          <p className="text-[11px] text-txt-muted">
            开启任意壁纸后自动启用，严格跟随当前浅色/深色主题
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            onUpdate({
              backdropDim: DEFAULT_WALLPAPER_SETTINGS.backdropDim,
              glassBlurPx: DEFAULT_WALLPAPER_SETTINGS.glassBlurPx,
              glassOpacity: DEFAULT_WALLPAPER_SETTINGS.glassOpacity,
              reduceBlur: false,
            })
          }
          className="wb-btn wb-btn-ghost h-7 px-2.5 text-[11px]"
        >
          恢复推荐参数
        </button>
      </div>

      <div className="space-y-3 rounded-2xl border border-border-subtle bg-elevated/60 p-3.5 text-xs">
        <label className="block space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-medium text-txt-secondary">背景压暗（提升文字对比度）</span>
            <span className="font-semibold text-accent tabular-nums">
              {Math.round(wp.backdropDim * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={75}
            step={1}
            value={Math.round(wp.backdropDim * 100)}
            onChange={(e) => onUpdate({ backdropDim: Number(e.target.value) / 100 })}
            className="w-full"
          />
        </label>

        <label className="block space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-medium text-txt-secondary">玻璃模糊半径</span>
            <span className="font-semibold text-accent tabular-nums">
              {wp.reduceBlur ? '0 px（已省电关闭）' : `${wp.glassBlurPx} px`}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={28}
            step={1}
            disabled={wp.reduceBlur}
            value={wp.glassBlurPx}
            onChange={(e) => onUpdate({ glassBlurPx: Number(e.target.value) })}
            className="w-full disabled:opacity-50"
          />
        </label>

        <label className="block space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-medium text-txt-secondary">卡片不透明度</span>
            <span className="font-semibold text-accent tabular-nums">
              {Math.round(wp.glassOpacity * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={28}
            max={88}
            step={1}
            value={Math.round(wp.glassOpacity * 100)}
            onChange={(e) => onUpdate({ glassOpacity: Number(e.target.value) / 100 })}
            className="w-full"
          />
        </label>

        <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-border-subtle bg-card/70 px-3 py-2">
          <div>
            <div className="font-semibold text-txt">省电去模糊模式</div>
            <div className="text-[11px] text-txt-muted">关闭高斯模糊，仅保留半透明折射层次</div>
          </div>
          <input
            type="checkbox"
            checked={wp.reduceBlur}
            onChange={(e) => onUpdate({ reduceBlur: e.target.checked })}
            className="h-4 w-4 shrink-0"
          />
        </label>
      </div>
    </section>
  );
}
