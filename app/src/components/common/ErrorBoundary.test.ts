import { describe, expect, it } from 'vitest';
import { ErrorBoundary } from './ErrorBoundary';

describe('ErrorBoundary', () => {
  it('normalizes Error instances into fallback state', () => {
    const err = new Error('模块渲染崩溃');
    const state = ErrorBoundary.getDerivedStateFromError(err);
    expect(state.hasError).toBe(true);
    expect(state.errorMessage).toBe('模块渲染崩溃');
    expect(typeof state.errorStack).toBe('string');
  });

  it('normalizes string and unknown thrown values safely', () => {
    expect(ErrorBoundary.getDerivedStateFromError('网络异常')).toEqual({
      hasError: true,
      errorMessage: '网络异常',
      errorStack: '',
    });
    expect(ErrorBoundary.getDerivedStateFromError(null)).toEqual({
      hasError: true,
      errorMessage: '未知渲染错误',
      errorStack: '',
    });
  });
});
