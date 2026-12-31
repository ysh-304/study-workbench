import { useState } from 'react';
import { Check, ChevronDown, ChevronUp, RefreshCw } from 'lucide-react';
import type { InstalledMusicApp } from '../../../types/models';

interface ExternalMusicAppPickerProps {
  apps: InstalledMusicApp[];
  selectedPackage: string;
  selectedName: string;
  onSelect: (pkg: string, name: string) => void;
  onRefresh: () => void;
}

/** 外部音乐默认软件选择器：支持自动发现暴露媒体服务的本机音乐 App */
export function ExternalMusicAppPicker({
  apps,
  selectedPackage,
  selectedName,
  onSelect,
  onRefresh,
}: ExternalMusicAppPickerProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 rounded-xl border border-border-subtle bg-elevated px-2.5 py-1.5 text-[11px]">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-txt"
        >
          <span className="shrink-0 text-txt-muted">默认软件</span>
          <span className="truncate font-semibold text-txt">
            {selectedName || (apps[0]?.appName ?? '未检测到')}
          </span>
          {open ? (
            <ChevronUp className="h-3.5 w-3.5 shrink-0 text-txt-muted" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-txt-muted" aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          onClick={onRefresh}
          aria-label="刷新已安装音乐软件列表"
          className="shrink-0 rounded-lg p-1 text-txt-muted hover:bg-hover hover:text-txt"
        >
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
        </button>
      </div>

      {open && (
        <div className="wb-scroller max-h-32 space-y-1 overflow-y-auto rounded-xl border border-border-subtle bg-card p-1.5 shadow-sm">
          {apps.length === 0 ? (
            <div className="px-2 py-2 text-center text-[10px] text-txt-muted">
              未发现已安装的音乐软件，请点击右侧刷新重试
            </div>
          ) : (
            apps.map((app) => {
              const active = app.packageName === selectedPackage;
              return (
                <button
                  key={app.packageName}
                  type="button"
                  onClick={() => {
                    onSelect(app.packageName, app.appName);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] transition ${
                    active ? 'bg-accent-soft text-accent' : 'text-txt-secondary hover:bg-hover hover:text-txt'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{app.appName}</div>
                    <div className="truncate text-[9px] text-txt-muted">
                      {app.supportsBrowser
                        ? '支持后台媒体服务唤醒'
                        : app.supportsMediaButton
                          ? '支持媒体键唤醒'
                          : '支持自动拉起'}
                    </div>
                  </div>
                  {active && <Check className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
