import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Smartphone,
  X,
} from 'lucide-react';
import { WEB_PRESET_ALLOWED_APPS } from '../../db/defaults';
import {
  listInstalledAndroidApps,
  type InstalledAppInfo,
} from '../../native/focusGuardBridge';
import { isNativePlatform } from '../../native/platform';
import type { AllowedAppItem } from '../../types/models';
import { filterInstalledApps } from '../../utils/focusGuard';
import { ModalDialog } from '../../components/common/ModalDialog';

interface AllowedAppsModalProps {
  open: boolean;
  selected: AllowedAppItem[];
  usageStatsGranted: boolean;
  accessibilityGranted: boolean;
  onRequestUsageAccess: () => Promise<boolean>;
  onClose: () => void;
  onSave: (apps: AllowedAppItem[]) => Promise<void> | void;
}

const AVATAR_COLORS = [
  'bg-sky-600',
  'bg-indigo-600',
  'bg-emerald-600',
  'bg-amber-600',
  'bg-violet-600',
  'bg-cyan-600',
];

function colorFor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

export function AllowedAppsModal({
  open,
  selected,
  usageStatsGranted,
  accessibilityGranted,
  onRequestUsageAccess,
  onClose,
  onSave,
}: AllowedAppsModalProps) {
  const isNative = isNativePlatform();
  const [draft, setDraft] = useState<AllowedAppItem[]>(selected);
  const [installedApps, setInstalledApps] = useState<InstalledAppInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'user' | 'system' | 'all'>('user');
  const [manualName, setManualName] = useState('');
  const [manualPkg, setManualPkg] = useState('');
  const [saving, setSaving] = useState(false);

  const loadApps = useCallback(async () => {
    if (!isNative) return;
    setLoading(true);
    setLoadError('');
    try {
      const list = await listInstalledAndroidApps();
      setInstalledApps(list);
      if (list.length === 0) setLoadError('未读取到可启动应用');
    } catch {
      setLoadError('读取已安装应用失败');
    } finally {
      setLoading(false);
    }
  }, [isNative]);

  const prevOpenRef = useRef(false);
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setDraft(selected);
      setQuery('');
      setCategory('user');
      if (isNative) void loadApps();
    }
    prevOpenRef.current = open;
  }, [isNative, loadApps, open, selected]);

  const selectedSet = useMemo(() => new Set(draft.map((a) => a.packageName)), [draft]);
  const filteredApps = useMemo(
    () => filterInstalledApps(installedApps, query, category),
    [category, installedApps, query],
  );

  const toggleApp = (app: AllowedAppItem) => {
    setDraft((prev) =>
      prev.some((x) => x.packageName === app.packageName)
        ? prev.filter((x) => x.packageName !== app.packageName)
        : [...prev, { packageName: app.packageName, appName: app.appName }],
    );
  };

  const handleAddManual = () => {
    const pkg = manualPkg.trim();
    const name = manualName.trim() || pkg;
    if (!pkg) return;
    setDraft((prev) =>
      prev.some((x) => x.packageName === pkg) ? prev : [...prev, { packageName: pkg, appName: name }],
    );
    setManualName('');
    setManualPkg('');
  };

  const handleSave = async () => {
    try {
      setSaving(true);
      await onSave(draft);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalDialog open={open} onClose={onClose} title="锁机允许使用的应用" maxWidthClass="max-w-lg">
      <div className="space-y-3.5">
        {isNative && !usageStatsGranted && !accessibilityGranted && (
          <div className="flex items-start justify-between gap-2.5 rounded-2xl border border-amber-300/60 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
            <div className="flex items-start gap-2">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
              <span>需开启无障碍或使用情况权限以在退出白名单时自动复锁。</span>
            </div>
            <button
              type="button"
              onClick={() => void onRequestUsageAccess()}
              className="shrink-0 rounded-xl bg-amber-600 px-2.5 py-1.5 font-semibold text-white hover:bg-amber-700"
            >
              去开启
            </button>
          </div>
        )}

        <div className="rounded-2xl bg-elevated p-3">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="font-semibold text-txt">已选 {draft.length} 个</span>
            {draft.length > 0 && (
              <button
                type="button"
                onClick={() => setDraft([])}
                className="font-medium text-rose-600 hover:underline dark:text-rose-400"
              >
                清空
              </button>
            )}
          </div>
          {draft.length === 0 ? (
            <div className="text-xs text-txt-muted">暂未选择允许应用</div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {draft.map((app) => (
                <span
                  key={app.packageName}
                  className="inline-flex items-center gap-1 rounded-full border border-border-subtle bg-card px-2.5 py-1 text-xs font-medium text-txt"
                >
                  <span className="max-w-[140px] truncate">{app.appName}</span>
                  <button
                    type="button"
                    onClick={() => toggleApp(app)}
                    aria-label={`移除${app.appName}`}
                    className="rounded-full p-0.5 text-txt-muted hover:text-rose-500"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {isNative ? (
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-txt-muted" aria-hidden="true" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜索应用名称或包名…"
                  className="wb-input h-10 pl-9"
                />
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadApps()}
                aria-label="刷新应用列表"
                className="wb-btn wb-btn-outline h-10 w-10 shrink-0 p-0"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1 rounded-xl bg-elevated p-1">
              {(
                [
                  ['user', '用户应用'],
                  ['system', '系统工具'],
                  ['all', '全部'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setCategory(k)}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                    category === k ? 'bg-card text-accent shadow-sm' : 'text-txt-secondary'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="wb-scroller max-h-64 space-y-1.5 overflow-y-auto pr-0.5">
              {loading ? (
                <div className="flex flex-col items-center gap-2 py-8 text-xs text-txt-muted">
                  <Loader2 className="h-5 w-5 animate-spin text-accent" aria-hidden="true" />
                  <span>读取设备应用中…</span>
                </div>
              ) : loadError ? (
                <div className="py-8 text-center text-xs text-txt-muted">{loadError}</div>
              ) : filteredApps.length === 0 ? (
                <div className="py-8 text-center text-xs text-txt-muted">无匹配应用</div>
              ) : (
                filteredApps.map((app) => {
                  const checked = selectedSet.has(app.packageName);
                  return (
                    <button
                      key={app.packageName}
                      type="button"
                      onClick={() => toggleApp({ packageName: app.packageName, appName: app.appName })}
                      className={`flex w-full items-center gap-3 rounded-2xl border px-3 py-2 text-left transition ${
                        checked
                          ? 'border-accent bg-accent-soft/60'
                          : 'border-border-subtle bg-card hover:bg-hover'
                      }`}
                    >
                      {app.iconDataUrl ? (
                        <img src={app.iconDataUrl} alt="" className="h-9 w-9 shrink-0 rounded-xl object-cover" />
                      ) : (
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white ${colorFor(app.appName)}`}
                        >
                          {app.appName.slice(0, 1)}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-bold text-txt">{app.appName}</div>
                        <div className="truncate text-[11px] text-txt-muted">{app.packageName}</div>
                      </div>
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                          checked ? 'border-accent bg-accent text-white' : 'border-border-strong'
                        }`}
                      >
                        {checked && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3 rounded-2xl border border-dashed border-border-strong bg-elevated/60 p-3.5">
            <div className="flex items-center gap-2 text-xs text-txt-secondary">
              <Smartphone className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
              <span>当前为网页预览模式，安装安卓包后将自动扫描设备应用图标。</span>
            </div>

            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {WEB_PRESET_ALLOWED_APPS.map((preset) => {
                const checked = selectedSet.has(preset.packageName);
                return (
                  <button
                    key={preset.packageName}
                    type="button"
                    onClick={() => toggleApp(preset)}
                    className={`flex items-center justify-between gap-1 rounded-xl border px-2.5 py-2 text-xs font-medium transition ${
                      checked
                        ? 'border-accent bg-accent-soft text-accent'
                        : 'border-border-subtle bg-card text-txt-secondary hover:bg-hover'
                    }`}
                  >
                    <span className="truncate">{preset.appName}</span>
                    {checked && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={manualName}
                onChange={(e) => setManualName(e.target.value)}
                placeholder="应用名"
                className="wb-input h-9 w-1/3 py-1 text-xs"
              />
              <input
                type="text"
                value={manualPkg}
                onChange={(e) => setManualPkg(e.target.value)}
                placeholder="包名"
                className="wb-input h-9 min-w-0 flex-1 py-1 text-xs"
              />
              <button
                type="button"
                onClick={handleAddManual}
                aria-label="添加应用"
                className="wb-btn wb-btn-primary h-9 w-9 shrink-0 p-0"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button type="button" onClick={onClose} className="wb-btn wb-btn-outline h-11">
            取消
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="wb-btn wb-btn-primary h-11"
          >
            {saving ? '保存中…' : `保存列表 · ${draft.length}`}
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
