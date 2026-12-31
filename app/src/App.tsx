import { lazy, Suspense } from 'react';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { ToastOverlay } from './components/common/ToastOverlay';
import { UpdateModal } from './components/common/UpdateModal';
import { AppShell } from './components/layout/AppShell';
import { FocusProvider } from './context/FocusContext';
import { MusicPlayerProvider } from './context/MusicPlayerContext';
import { WorkbenchProvider, useStudyData, useToastActions, useUiNav } from './context/WorkbenchContext';
import { useAppUpdater } from './hooks/useAppUpdater';
import { DashboardView } from './modules/dashboard/DashboardView';
import type { ModuleId } from './types/models';

const MODULE_LABELS: Record<ModuleId, string> = {
  dashboard: '工作台首页',
  focus: '沉浸自习室',
  todos: '待办与科目',
  notes: '知识笔记',
  checkin: '打卡与热力图',
  settings: '系统设置',
};

// 非首屏重型视图按需懒加载，缩短 Android 冷启动主包解析耗时
const FocusStudioView = lazy(() =>
  import('./modules/focus/FocusStudioView').then((m) => ({ default: m.FocusStudioView })),
);
const TodosView = lazy(() =>
  import('./modules/todos/TodosView').then((m) => ({ default: m.TodosView })),
);
const NotesView = lazy(() =>
  import('./modules/notes/NotesView').then((m) => ({ default: m.NotesView })),
);
const CheckinView = lazy(() =>
  import('./modules/checkin/CheckinView').then((m) => ({ default: m.CheckinView })),
);
const SettingsView = lazy(() =>
  import('./modules/settings/SettingsView').then((m) => ({ default: m.SettingsView })),
);

function RouteLoadingFallback() {
  return (
    <div className="flex min-h-[240px] items-center justify-center rounded-2xl border border-border-subtle bg-card/60 text-xs font-medium text-txt-muted">
      正在加载模块…
    </div>
  );
}

function WorkbenchRouter() {
  const { ready } = useStudyData();
  const { activeModule, setActiveModule } = useUiNav();
  const { pushToast } = useToastActions();
  const updater = useAppUpdater(pushToast);

  if (!ready) {
    return (
      <div className="flex h-dvh items-center justify-center bg-app text-sm font-medium text-txt-muted">
        加载工作台中…
      </div>
    );
  }

  return (
    <>
      <AppShell hasUpdateBadge={updater.hasUpdateBadge}>
        <ErrorBoundary
          scopeLabel={MODULE_LABELS[activeModule]}
          resetKey={activeModule}
          onReturnHome={activeModule === 'dashboard' ? undefined : () => setActiveModule('dashboard')}
        >
          {activeModule === 'dashboard' && <DashboardView />}
          {activeModule !== 'dashboard' && (
            <Suspense fallback={<RouteLoadingFallback />}>
              {activeModule === 'focus' && <FocusStudioView />}
              {activeModule === 'todos' && <TodosView />}
              {activeModule === 'notes' && <NotesView />}
              {activeModule === 'checkin' && <CheckinView />}
              {activeModule === 'settings' && <SettingsView updater={updater} />}
            </Suspense>
          )}
        </ErrorBoundary>
      </AppShell>
      <UpdateModal
        open={updater.updateModalOpen}
        info={updater.latestRelease}
        onClose={() => updater.setUpdateModalOpen(false)}
        onNotify={pushToast}
        onIgnoreThisVersion={updater.ignoreVersion}
      />
    </>
  );
}

export function App() {
  return (
    <ErrorBoundary scopeLabel="应用根视图" reloadOnRetry>
      <WorkbenchProvider>
        <MusicPlayerProvider>
          <FocusProvider>
            <WorkbenchRouter />
            <ToastOverlay />
          </FocusProvider>
        </MusicPlayerProvider>
      </WorkbenchProvider>
    </ErrorBoundary>
  );
}

export default App;
