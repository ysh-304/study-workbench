import { useCallback, useEffect, useState } from 'react';
import { Copy, RefreshCw } from 'lucide-react';
import { formatFrontendProbeSection } from '../../../core/mediaProbe';
import { useToastActions } from '../../../context/WorkbenchContext';
import { wallpaperBridge } from '../../../native/wallpaperBridge';
import type { CrashDiagnosticsReport } from '../../../types/models';
import { ModalDialog } from '../../../components/common/ModalDialog';

interface CrashDiagnosticsModalProps {
  open: boolean;
  onClose: () => void;
}

/** 异常与崩溃诊断日志弹窗（主进程 / `:transcoder` 子进程 / 前端探针合集） */
export function CrashDiagnosticsModal({ open, onClose }: CrashDiagnosticsModalProps) {
  const { pushToast } = useToastActions();
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagReport, setDiagReport] = useState<CrashDiagnosticsReport | null>(null);

  const loadDiagnostics = useCallback(async () => {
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
  }, [pushToast]);

  useEffect(() => {
    if (open) void loadDiagnostics();
  }, [loadDiagnostics, open]);

  const handleCopy = async () => {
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

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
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
              <RefreshCw
                className={`h-3.5 w-3.5 ${diagLoading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>刷新</span>
            </button>
            <button
              type="button"
              disabled={!diagReport?.reportText}
              onClick={() => void handleCopy()}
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
  );
}
