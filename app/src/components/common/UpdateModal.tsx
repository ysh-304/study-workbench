import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FolderDown,
  HelpCircle,
  Share2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { APP_VERSION } from '../../constants/version';
import {
  downloadVerifiedApkInApp,
  getCachedApkForVersion,
  openExternalDownload,
  saveVerifiedApkToPhoneDownloads,
  shareVerifiedApkToQQ,
  triggerNativeApkInstall,
  type CachedApkResult,
  type RemoteReleaseInfo,
} from '../../utils/updater';
import { ModalDialog } from './ModalDialog';

interface UpdateModalProps {
  open: boolean;
  info: RemoteReleaseInfo | null;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  onIgnoreThisVersion?: (version: string) => void;
}

export function UpdateModal({
  open,
  info,
  onClose,
  onNotify,
  onIgnoreThisVersion,
}: UpdateModalProps) {
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stageText, setStageText] = useState('');
  const [cachedApk, setCachedApk] = useState<CachedApkResult | null>(null);
  const [showBypassGuide, setShowBypassGuide] = useState(false);

  useEffect(() => {
    if (!open || !info) return;
    setCachedApk(getCachedApkForVersion(info.version));
    setDownloading(false);
    setProgress(0);
    setStageText('');
  }, [info, open]);

  if (!info) return null;

  const ensureDownloaded = async (): Promise<CachedApkResult | null> => {
    if (cachedApk && cachedApk.version === info.version) return cachedApk;
    setDownloading(true);
    setProgress(2);
    setStageText('正在连接更新节点…');
    const res = await downloadVerifiedApkInApp(info, (pct, stage) => {
      setProgress(pct);
      setStageText(stage);
    });
    setDownloading(false);
    if (!res.ok) {
      onNotify(res.message, 'error');
      return null;
    }
    setCachedApk(res.cached);
    return res.cached;
  };

  const handleDirectInstall = async () => {
    if (downloading) return;
    const ready = await ensureDownloaded();
    if (!ready) return;
    const res = await triggerNativeApkInstall(ready.filePath);
    onNotify(res.message, res.ok ? 'success' : 'error');
  };

  const handleShareToQQ = async () => {
    if (downloading) return;
    const ready = await ensureDownloaded();
    if (!ready) return;
    const res = await shareVerifiedApkToQQ(ready);
    onNotify(res.message, res.ok ? 'info' : 'error');
  };

  const handleSaveToDownloads = async () => {
    if (downloading) return;
    const ready = await ensureDownloaded();
    if (!ready) return;
    const res = await saveVerifiedApkToPhoneDownloads(ready);
    onNotify(res.message, res.ok ? 'success' : 'error');
  };

  const isNewer = info.hasUpdate;
  const title = isNewer ? `发现新版本 v${info.version}` : `应用内自动更新 v${APP_VERSION}`;

  return (
    <ModalDialog open={open} onClose={onClose} title={title} maxWidthClass="max-w-md">
      <div className="space-y-3.5">
        <div className="flex items-center gap-3 rounded-2xl bg-elevated p-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 text-xs">
            <div className="font-bold text-txt tabular-nums">
              当前 v{APP_VERSION} · {isNewer ? `目标 v${info.version}` : '已是最新版本'}
            </div>
            {info.publishedAt && (
              <div className="mt-0.5 text-txt-muted tabular-nums">发布日期 {info.publishedAt}</div>
            )}
          </div>
        </div>

        <div className="wb-scroller max-h-40 overflow-y-auto rounded-2xl border border-border-subtle bg-elevated/60 p-3.5">
          <div className="mb-1.5 text-xs font-semibold text-txt-muted">更新内容</div>
          <div className="whitespace-pre-line text-xs leading-relaxed text-txt-secondary">
            {info.notes || '性能优化与功能更新'}
          </div>
        </div>

        <div className="flex items-start gap-2 rounded-2xl border border-border-subtle bg-accent-soft/45 px-3 py-2.5 text-xs leading-relaxed text-txt-secondary">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          <span>安卓客户端应用内下载并执行体积、包头、SHA-256、包名与签名证书五重校验，覆盖升级保留全部本地数据。</span>
        </div>

        {downloading && (
          <div className="space-y-1.5 rounded-2xl border border-border-subtle bg-elevated p-3">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-accent">
              <span className="truncate">{stageText || '正在下载更新包…'}</span>
              <span className="shrink-0 tabular-nums">{progress}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-border-subtle">
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-150"
                style={{ width: `${Math.max(4, progress)}%` }}
              />
            </div>
          </div>
        )}

        {!downloading && cachedApk && (
          <div className="flex items-center gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="tabular-nums">
              已校验就绪 · {(cachedApk.sizeBytes / 1048576).toFixed(2)} MB
            </span>
          </div>
        )}

        <div className="space-y-2">
          <button
            type="button"
            disabled={downloading}
            onClick={() => void handleDirectInstall()}
            className="wb-btn wb-btn-primary h-11 w-full"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>
              {downloading
                ? `下载校验中 ${progress}%`
                : cachedApk
                  ? '立即调起系统覆盖安装'
                  : isNewer
                    ? '应用内下载并直接安装'
                    : '重新下载校验安装包'}
            </span>
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleShareToQQ()}
              className="wb-btn wb-btn-outline h-10 px-2 text-xs"
            >
              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>转发到 QQ 安装</span>
            </button>
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleSaveToDownloads()}
              className="wb-btn wb-btn-outline h-10 px-2 text-xs"
            >
              <FolderDown className="h-3.5 w-3.5" aria-hidden="true" />
              <span>存到 Download</span>
            </button>
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-border-subtle">
          <button
            type="button"
            onClick={() => setShowBypassGuide((v) => !v)}
            className="flex w-full items-center justify-between gap-2 bg-elevated/70 px-3.5 py-2.5 text-xs font-medium text-txt-secondary"
          >
            <span className="inline-flex items-center gap-1.5">
              <HelpCircle className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
              系统安装拦截放行指引
            </span>
            {showBypassGuide ? (
              <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
          </button>

          {showBypassGuide && (
            <div className="space-y-1.5 border-t border-border-subtle bg-card px-3.5 py-3 text-xs leading-relaxed text-txt-secondary">
              <div>华为 / 荣耀：设置 → 系统和更新 → 纯净模式，关闭增强防护后选择仍要安装。</div>
              <div>小米 / 红米：安装界面右上角设置关闭安全守护，或选择单次授权安装。</div>
              <div>OPPO / vivo：弹窗点更多详情 → 了解风险 → 继续安装。</div>
              <div>备用方式：转发到 QQ 我的电脑，从聊天窗点击安装包覆盖升级。</div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between px-1 pt-1 text-xs">
          <button
            type="button"
            onClick={() => openExternalDownload(info.releasePageUrl)}
            className="inline-flex items-center gap-1 text-txt-muted hover:text-accent"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            <span>GitHub 发布页</span>
          </button>

          {isNewer && onIgnoreThisVersion && (
            <button
              type="button"
              onClick={() => {
                onIgnoreThisVersion(info.version);
                onClose();
              }}
              className="text-txt-muted hover:text-txt"
            >
              忽略此版本
            </button>
          )}
        </div>
      </div>
    </ModalDialog>
  );
}
