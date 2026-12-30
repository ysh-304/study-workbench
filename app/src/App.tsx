import { ToastOverlay } from './components/common/ToastOverlay';
import { UpdateModal } from './components/common/UpdateModal';
import { AppShell } from './components/layout/AppShell';
import { FocusProvider } from './context/FocusContext';
import { WorkbenchProvider, useWorkbench } from './context/WorkbenchContext';
import { useAppUpdater } from './hooks/useAppUpdater';
import { CheckinView } from './modules/checkin/CheckinView';
import { DashboardView } from './modules/dashboard/DashboardView';
import { FocusStudioView } from './modules/focus/FocusStudioView';
import { NotesView } from './modules/notes/NotesView';
import { SettingsView } from './modules/settings/SettingsView';
import { TodosView } from './modules/todos/TodosView';

function WorkbenchRouter() {
  const { ready, activeModule, pushToast } = useWorkbench();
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
        {activeModule === 'focus' && <FocusStudioView />}
        {activeModule === 'todos' && <TodosView />}
        {activeModule === 'notes' && <NotesView />}
        {activeModule === 'checkin' && <CheckinView />}
        {activeModule === 'settings' && <SettingsView updater={updater} />}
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
