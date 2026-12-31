import { useEffect, useRef } from 'react';
import { ChevronRight, Music2, Palette, Trash2, Upload, Volume2, VolumeX } from 'lucide-react';
import { BUILTIN_AMBIENT_SOUNDS } from '../../core/scenes';
import { describeGlobalWallpaper } from '../../core/wallpapers';
import { useThemeSettings, useWallpaperLibrary } from '../../context/WorkbenchContext';
import type { AmbientParticlePreset, FocusHudPosition } from '../../types/models';
import { ModalDialog } from '../../components/common/ModalDialog';

interface SceneAudioDrawerProps {
  open: boolean;
  onClose: () => void;
  onOpenGlobalWallpaper: () => void;
}

const PARTICLE_OPTIONS: Array<{ id: 'auto' | AmbientParticlePreset; label: string }> = [
  { id: 'auto', label: '跟随场景' },
  { id: 'none', label: '关闭' },
  { id: 'snow', label: '飘雪' },
  { id: 'sakura', label: '樱瓣' },
  { id: 'rain', label: '细雨' },
  { id: 'sunmotes', label: '光尘' },
  { id: 'stars', label: '星芒' },
];

const HUD_POS_OPTIONS: Array<{ id: FocusHudPosition; label: string }> = [
  { id: 'center', label: '居中' },
  { id: 'bottom-left', label: '左下' },
  { id: 'top-left', label: '左上' },
];

export function SceneAudioDrawer({ open, onClose, onOpenGlobalWallpaper }: SceneAudioDrawerProps) {
  const { settings, updateFocusScreen, updateWallpaper } = useThemeSettings();
  const {
    nativeWallpapers,
    mediaBlobs,
    folderWallpapers,
    ensureAllWebMediaLoaded,
    importMediaFile,
    deleteMediaBlob,
  } = useWallpaperLibrary();
  const fs = settings.focusScreen;
  const wp = settings.wallpaper;
  const audioInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) void ensureAllWebMediaLoaded();
  }, [ensureAllWebMediaLoaded, open]);

  const customAudios = mediaBlobs.filter((m) => m.kind === 'audio');
  const globalDesc = describeGlobalWallpaper(
    wp,
    mediaBlobs,
    folderWallpapers,
    nativeWallpapers,
  );

  const handleImportAudio = async (file?: File) => {
    if (!file) return;
    const record = await importMediaFile(file, 'audio');
    if (record) {
      await updateFocusScreen({ ambientSound: record.id });
    }
  };

  return (
    <ModalDialog open={open} onClose={onClose} title="氛围、声音与全局壁纸" maxWidthClass="max-w-lg">
      <div className="space-y-5">
        {/* 全局壁纸摘要（全应用统一） */}
        <section className="space-y-3">
          <div className="text-xs font-bold text-txt-secondary">全局壁纸（全应用统一）</div>
          <button
            type="button"
            onClick={onOpenGlobalWallpaper}
            className="flex w-full items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-elevated px-3.5 py-3 text-left transition hover:bg-hover"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                <Palette className="h-4.5 w-4.5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-txt">{globalDesc}</div>
                <div className="text-[11px] text-txt-muted">
                  自习室与全应用共用同一壁纸与液态玻璃材质
                </div>
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-accent">
              <span>前往壁纸中心</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </button>

          {wp.source !== 'none' && (
            <label className="block space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-txt-secondary">全局背景压暗</span>
                <span className="font-semibold text-accent tabular-nums">
                  {Math.round(wp.backdropDim * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={75}
                step={2}
                value={Math.round(wp.backdropDim * 100)}
                onChange={(e) => void updateWallpaper({ backdropDim: Number(e.target.value) / 100 })}
                className="w-full"
              />
            </label>
          )}
        </section>

        {/* 氛围微粒 */}
        <section className="space-y-3 border-t border-border-subtle pt-4">
          <div>
            <div className="mb-2 text-xs font-bold text-txt-secondary">氛围微粒</div>
            <div className="flex flex-wrap gap-1.5">
              {PARTICLE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => void updateFocusScreen({ particleOverride: opt.id })}
                  className={`rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                    fs.particleOverride === opt.id
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-border-subtle bg-elevated text-txt-secondary'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* 自然白噪音 */}
        <section className="space-y-3 border-t border-border-subtle pt-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold text-txt-secondary">环境白噪音</h2>
            <button
              type="button"
              onClick={() => audioInputRef.current?.click()}
              className="wb-btn wb-btn-outline h-8 px-2.5 text-xs"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>导入音频</span>
            </button>
            <input
              ref={audioInputRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                void handleImportAudio(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => void updateFocusScreen({ ambientSound: 'none' })}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium ${
                fs.ambientSound === 'none'
                  ? 'border-accent bg-accent-soft text-accent'
                  : 'border-border-subtle bg-elevated text-txt-secondary'
              }`}
            >
              <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
              静音
            </button>
            <button
              type="button"
              onClick={() => void updateFocusScreen({ ambientSound: 'auto' })}
              className={`rounded-xl border px-2.5 py-1.5 text-xs font-medium ${
                fs.ambientSound === 'auto'
                  ? 'border-accent bg-accent-soft text-accent'
                  : 'border-border-subtle bg-elevated text-txt-secondary'
              }`}
            >
              跟随场景
            </button>
            {BUILTIN_AMBIENT_SOUNDS.map((sound) => (
              <button
                key={sound.id}
                type="button"
                onClick={() => void updateFocusScreen({ ambientSound: sound.id })}
                className={`rounded-xl border px-2.5 py-1.5 text-xs font-medium ${
                  fs.ambientSound === sound.id
                    ? 'border-accent bg-accent-soft text-accent'
                    : 'border-border-subtle bg-elevated text-txt-secondary'
                }`}
              >
                {sound.label}
              </button>
            ))}
          </div>

          {customAudios.length > 0 && (
            <div className="space-y-1.5">
              {customAudios.map((item) => (
                <div
                  key={item.id}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                    fs.ambientSound === item.id
                      ? 'border-accent bg-accent-soft/60'
                      : 'border-border-subtle bg-elevated'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void updateFocusScreen({ ambientSound: item.id })}
                    className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-left font-medium text-txt"
                  >
                    <Music2 className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
                    <span className="truncate">{item.name}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteMediaBlob(item.id)}
                    aria-label={`删除${item.name}`}
                    className="rounded-lg p-1 text-txt-muted hover:text-rose-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <label className="block space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1 font-bold text-txt-secondary">
                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                音量
              </span>
              <span className="font-semibold text-accent tabular-nums">
                {Math.round(fs.ambientVolume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={2}
              value={Math.round(fs.ambientVolume * 100)}
              onChange={(e) => void updateFocusScreen({ ambientVolume: Number(e.target.value) / 100 })}
              className="w-full"
            />
          </label>
        </section>

        {/* 全屏 HUD 定制 */}
        <section className="space-y-3 border-t border-border-subtle pt-4">
          <div className="text-xs font-bold text-txt-secondary">沉浸 HUD 布局</div>
          <div className="grid grid-cols-3 gap-1.5">
            {HUD_POS_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => void updateFocusScreen({ hudPosition: opt.id })}
                className={`rounded-xl border py-2 text-xs font-semibold ${
                  fs.hudPosition === opt.id
                    ? 'border-accent bg-accent-soft text-accent'
                    : 'border-border-subtle bg-elevated text-txt-secondary'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            {(
              [
                ['showClock', '当前时间'],
                ['showCountdown', '倒计时'],
                ['showTopic', '专注主题'],
                ['showMotto', '锁屏激励语'],
                ['autoEnterImmersive', '开始即沉浸'],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-border-subtle bg-elevated px-3 py-2.5"
              >
                <span className="font-medium text-txt">{label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(fs[key])}
                  onChange={(e) => void updateFocusScreen({ [key]: e.target.checked })}
                  className="h-4 w-4"
                />
              </label>
            ))}
          </div>
        </section>
      </div>
    </ModalDialog>
  );
}
