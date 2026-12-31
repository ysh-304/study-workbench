import { lazy, Suspense } from 'react';
import { ToastOverlay } from './components/common/ToastOverlay';
import { UpdateModal } from './components/common/UpdateModal';
import { AppShell } from './components/layout/AppShell';
import { FocusProvider } from './context/FocusContext';
import { WorkbenchProvider, useStudyData, useToastActions, useUiNav } from './context/WorkbenchContext';
import { useAppUpdater } from './hooks/useAppUpdater';
import { DashboardView } from './modules/dashboard/DashboardView';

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
  const { activeModule } = useUiNav();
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
    <WorkbenchProvider>
      <FocusProvider>
        <WorkbenchRouter />
        <ToastOverlay />
      </FocusProvider>
    </WorkbenchProvider>
  );
}

export default App;
