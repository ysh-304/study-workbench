import { useRef } from 'react';
import { ImagePlus, Music2, Sparkles, Trash2, Upload, Volume2, VolumeX } from 'lucide-react';
import {
  BUILTIN_AMBIENT_SOUNDS,
  BUILTIN_STUDY_SCENES,
  FOLLOW_GLOBAL_SCENE_ID,
} from '../../core/scenes';
import { describeGlobalWallpaper, inferWallpaperMediaKind } from '../../core/wallpapers';
import { useWorkbench } from '../../context/WorkbenchContext';
import type { AmbientParticlePreset, FocusHudPosition } from '../../types/models';
import { formatBytes } from '../../utils/dateStats';
import { ModalDialog } from '../../components/common/ModalDialog';

interface SceneAudioDrawerProps {
  open: boolean;
  onClose: () => void;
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

export function SceneAudioDrawer({ open, onClose }: SceneAudioDrawerProps) {
  const {
    settings,
    mediaBlobs,
    folderWallpapers,
    updateFocusScreen,
    importMediaFile,
    deleteMediaBlob,
  } = useWorkbench();
  const fs = settings.focusScreen;
  const wallInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

  const customWallpapers = mediaBlobs.filter(
    (m) => m.kind === 'wallpaper-image' || m.kind === 'wallpaper-video',
  );
  const customAudios = mediaBlobs.filter((m) => m.kind === 'audio');
  const globalDesc = describeGlobalWallpaper(settings.wallpaper, mediaBlobs, folderWallpapers);

  const handleImportWallpaper = async (file?: File) => {
    if (!file) return;
    const record = await importMediaFile(file, inferWallpaperMediaKind(file.name, file.type));
    if (record) {
      await updateFocusScreen({ sceneId: record.id });
    }
  };

  const handleImportAudio = async (file?: File) => {
    if (!file) return;
    const record = await importMediaFile(file, 'audio');
    if (record) {
      await updateFocusScreen({ ambientSound: record.id });
    }
  };

  return (
    <ModalDialog open={open} onClose={onClose} title="自习室场景与声音" maxWidthClass="max-w-lg">
      <div className="space-y-5">
        {/* 视觉场景 */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold text-txt-secondary">沉浸场景</h2>
            <button
              type="button"
              onClick={() => wallInputRef.current?.click()}
              className="wb-btn wb-btn-outline h-8 px-2.5 text-xs"
            >
              <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>导入壁纸或视频</span>
            </button>
            <input
              ref={wallInputRef}
              type="file"
              accept="image/*,video/mp4,video/webm,video/quicktime,video/x-matroska,.mp4,.webm,.mov,.mkv,.m4v,.gif,.webp,.avif"
              className="hidden"
              onChange={(e) => {
                void handleImportWallpaper(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => void updateFocusScreen({ sceneId: FOLLOW_GLOBAL_SCENE_ID })}
              className={`relative flex h-18 flex-col justify-between overflow-hidden rounded-2xl border p-2.5 text-left transition ${
                fs.sceneId === FOLLOW_GLOBAL_SCENE_ID
                  ? 'border-accent bg-accent-soft/80 text-accent ring-2 ring-accent/40'
                  : 'border-border-subtle bg-elevated text-txt'
              }`}
            >
              <div className="flex items-center gap-1 text-xs font-bold">
                <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>跟随全局壁纸</span>
              </div>
              <div className="truncate text-[10px] opacity-80">{globalDesc}</div>
            </button>
            {BUILTIN_STUDY_SCENES.map((scene) => {
              const active = fs.sceneId === scene.id;
              return (
                <button
                  key={scene.id}
                  type="button"
                  onClick={() => void updateFocusScreen({ sceneId: scene.id })}
                  className={`relative h-18 overflow-hidden rounded-2xl border p-2.5 text-left text-white transition ${
                    active ? 'border-accent ring-2 ring-accent/40' : 'border-border-subtle'
                  }`}
                  style={{ background: scene.backgroundCss }}
                >
                  <div className="text-xs font-bold">{scene.name}</div>
                  <div className="mt-0.5 text-[10px] text-white/75">{scene.tag}</div>
                </button>
              );
            })}
          </div>

          {customWallpapers.length > 0 && (
            <div className="space-y-1.5">
              {customWallpapers.map((item) => (
                <div
                  key={item.id}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                    fs.sceneId === item.id
                      ? 'border-accent bg-accent-soft/60'
                      : 'border-border-subtle bg-elevated'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void updateFocusScreen({ sceneId: item.id })}
                    className="min-w-0 flex-1 truncate text-left font-medium text-txt"
                  >
                    {item.name} · {formatBytes(item.sizeBytes)}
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
        </section>

        {/* 微粒与暗度 */}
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

          <label className="block space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-txt-secondary">背景压暗</span>
              <span className="font-semibold text-accent tabular-nums">
                {Math.round(fs.overlayDim * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={60}
              step={2}
              value={Math.round(fs.overlayDim * 100)}
              onChange={(e) => void updateFocusScreen({ overlayDim: Number(e.target.value) / 100 })}
              className="w-full"
            />
          </label>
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
