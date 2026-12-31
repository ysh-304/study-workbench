import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Copy, Home, RotateCcw } from 'lucide-react';

export interface ErrorBoundaryProps {
  scopeLabel: string;
  resetKey?: string;
  reloadOnRetry?: boolean;
  onReturnHome?: () => void;
  children: ReactNode;
}

export interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  errorStack: string;
}

const INITIAL_STATE: ErrorBoundaryState = {
  hasError: false,
  errorMessage: '',
  errorStack: '',
};

async function copyErrorSummary(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 回退至隐藏 textarea
  }
  if (typeof document === 'undefined') return false;
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/** 根级与模块级 React 渲染异常边界：杜绝单个模块报错引发整站白屏。 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = INITIAL_STATE;

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    if (error instanceof Error) {
      return {
        hasError: true,
        errorMessage: error.message || error.name || '未知渲染错误',
        errorStack: (error.stack ?? '').slice(0, 1800),
      };
    }
    const text =
      typeof error === 'string'
        ? error
        : error === null || error === undefined
          ? '未知渲染错误'
          : String(error);
    return {
      hasError: true,
      errorMessage: text || '未知渲染错误',
      errorStack: '',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    const componentStack = (info.componentStack ?? '').slice(0, 800);
    if (componentStack) {
      this.setState((prev) => ({
        ...prev,
        errorStack: prev.errorStack ? `${prev.errorStack}\n${componentStack}` : componentStack,
      }));
    }
    console.error(`[ErrorBoundary:${this.props.scopeLabel}]`, error);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState(INITIAL_STATE);
    }
  }

  private handleRetry = (): void => {
    if (this.props.reloadOnRetry && typeof window !== 'undefined') {
      window.location.reload();
      return;
    }
    this.setState(INITIAL_STATE);
  };

  private handleReturnHome = (): void => {
    this.setState(INITIAL_STATE);
    this.props.onReturnHome?.();
  };

  private handleCopy = (): void => {
    const summary = [
      `范围: ${this.props.scopeLabel}`,
      `时间: ${new Date().toISOString()}`,
      `错误: ${this.state.errorMessage}`,
      this.state.errorStack ? `堆栈:\n${this.state.errorStack}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    void copyErrorSummary(summary);
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        className="flex min-h-[260px] w-full items-center justify-center p-4"
      >
        <div className="wb-card w-full max-w-md space-y-3 p-5 text-xs">
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className="mt-0.5 h-5 w-5 shrink-0 text-amber-500"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <h2 className="text-sm font-bold text-txt">
                「{this.props.scopeLabel}」发生异常
              </h2>
              <p className="break-words leading-relaxed text-txt-secondary">
                {this.state.errorMessage || '当前视图渲染中断，本地学习数据未受影响。'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleRetry}
              className="wb-btn wb-btn-primary h-9 px-3.5 text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>重载当前页</span>
            </button>
            <button
              type="button"
              onClick={this.handleCopy}
              className="wb-btn wb-btn-outline h-9 px-3.5 text-xs"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>复制错误摘要</span>
            </button>
            {this.props.onReturnHome && (
              <button
                type="button"
                onClick={this.handleReturnHome}
                className="wb-btn wb-btn-ghost h-9 px-3 text-xs"
              >
                <Home className="h-3.5 w-3.5" aria-hidden="true" />
                <span>返回首页</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
