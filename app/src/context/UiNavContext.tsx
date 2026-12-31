import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { EditablePageId, ModuleId } from '../types/models';

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'info' | 'success' | 'error';
}

interface ToastActionsValue {
  pushToast: (text: string, tone?: ToastMessage['tone']) => void;
  dismissToast: (id: string) => void;
}

interface UiNavContextValue {
  activeModule: ModuleId;
  isImmersive: boolean;
  sidebarCollapsed: boolean;
  editingLayoutPage: EditablePageId | null;
  dashboardEditMode: boolean;
  commandPaletteOpen: boolean;
  pendingFocusTaskId: string | null;
  selectedNoteId: string | null;
  setActiveModule: (moduleId: ModuleId) => void;
  setIsImmersive: (immersive: boolean) => void;
  toggleSidebarCollapsed: () => void;
  setEditingLayoutPage: (page: EditablePageId | null) => void;
  setDashboardEditMode: (edit: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setSelectedNoteId: (id: string | null) => void;
  setPendingFocusTaskId: (id: string | null) => void;
  clearPendingFocusTask: () => void;
}

const ToastStateContext = createContext<ToastMessage[]>([]);
const ToastActionsContext = createContext<ToastActionsValue | null>(null);
const StudySurfaceContext = createContext<boolean>(false);
const UiNavContext = createContext<UiNavContextValue | null>(null);

function makeToastId(): string {
  return `toast-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function UiNavProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [activeModule, setActiveModuleState] = useState<ModuleId>('dashboard');
  const [isImmersive, setIsImmersiveState] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => typeof window !== 'undefined' && window.innerWidth >= 768 && window.innerWidth < 1024,
  );
  const [editingLayoutPage, setEditingLayoutPage] = useState<EditablePageId | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [pendingFocusTaskId, setPendingFocusTaskId] = useState<string | null>(null);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);

  const toastTimersRef = useRef<Map<string, number>>(new Map());

  const pushToast = useCallback((text: string, tone: ToastMessage['tone'] = 'info') => {
    const id = makeToastId();
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    const timer = window.setTimeout(() => {
      toastTimersRef.current.delete(id);
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 2800);
    toastTimersRef.current.set(id, timer);
  }, []);

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  useEffect(() => {
    return () => {
      for (const timer of toastTimersRef.current.values()) {
        window.clearTimeout(timer);
      }
      toastTimersRef.current.clear();
    };
  }, []);

  const setIsImmersive = useCallback((immersive: boolean) => {
    setIsImmersiveState(immersive);
    if (immersive) setEditingLayoutPage(null);
  }, []);

  const setActiveModule = useCallback((moduleId: ModuleId) => {
    setActiveModuleState(moduleId);
    if (moduleId !== 'focus') setIsImmersiveState(false);
    setEditingLayoutPage(null);
  }, []);

  const dashboardEditMode = editingLayoutPage === 'dashboard';
  const setDashboardEditMode = useCallback((edit: boolean) => {
    setEditingLayoutPage(edit ? 'dashboard' : null);
  }, []);

  const toggleSidebarCollapsed = useCallback(() => setSidebarCollapsed((v) => !v), []);
  const clearPendingFocusTask = useCallback(() => setPendingFocusTaskId(null), []);

  const isStudySurface = activeModule === 'focus' || isImmersive;

  const toastActions = useMemo<ToastActionsValue>(
    () => ({ pushToast, dismissToast }),
    [dismissToast, pushToast],
  );

  const navValue = useMemo<UiNavContextValue>(
    () => ({
      activeModule,
      isImmersive,
      sidebarCollapsed,
      editingLayoutPage,
      dashboardEditMode,
      commandPaletteOpen,
      pendingFocusTaskId,
      selectedNoteId,
      setActiveModule,
      setIsImmersive,
      toggleSidebarCollapsed,
      setEditingLayoutPage,
      setDashboardEditMode,
      setCommandPaletteOpen,
      setSelectedNoteId,
      setPendingFocusTaskId,
      clearPendingFocusTask,
    }),
    [
      activeModule,
      clearPendingFocusTask,
      commandPaletteOpen,
      dashboardEditMode,
      editingLayoutPage,
      isImmersive,
      pendingFocusTaskId,
      selectedNoteId,
      setActiveModule,
      setDashboardEditMode,
      setIsImmersive,
      sidebarCollapsed,
      toggleSidebarCollapsed,
    ],
  );

  return (
    <ToastActionsContext.Provider value={toastActions}>
      <ToastStateContext.Provider value={toasts}>
        <StudySurfaceContext.Provider value={isStudySurface}>
          <UiNavContext.Provider value={navValue}>{children}</UiNavContext.Provider>
        </StudySurfaceContext.Provider>
      </ToastStateContext.Provider>
    </ToastActionsContext.Provider>
  );
}

export function useToastActions(): ToastActionsValue {
  const ctx = useContext(ToastActionsContext);
  if (!ctx) throw new Error('useToastActions 必须在 UiNavProvider 内使用');
  return ctx;
}

export function useToast(): { toasts: ToastMessage[]; dismissToast: (id: string) => void } {
  const toasts = useContext(ToastStateContext);
  const { dismissToast } = useToastActions();
  return useMemo(() => ({ toasts, dismissToast }), [dismissToast, toasts]);
}

export function useStudySurface(): boolean {
  return useContext(StudySurfaceContext);
}

export function useUiNav(): UiNavContextValue {
  const ctx = useContext(UiNavContext);
  if (!ctx) throw new Error('useUiNav 必须在 UiNavProvider 内使用');
  return ctx;
}
