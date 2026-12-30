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
import { applyThemeToDom } from '../core/themes';
import {
  dbDeleteMediaBlob,
  dbDeleteNote,
  dbDeleteSubjectAndMigrate,
  dbDeleteTask,
  dbReplaceFromBackup,
  dbClearWorkbenchData,
  dbSaveCheckin,
  dbSaveMediaBlob,
  dbSaveNote,
  dbSaveSession,
  dbSaveSettings,
  dbSaveSubject,
  dbSaveTask,
  estimateStorageStats,
  loadWorkbenchData,
  type LoadedWorkbenchData,
} from '../db/database';
import { createDefaultSettings } from '../db/defaults';
import type {
  ActiveFocusState,
  AppSettings,
  BackupPayload,
  CheckinRecord,
  FocusSession,
  MediaBlobKind,
  MediaBlobRecord,
  ModuleId,
  NoteItem,
  StorageStats,
  StudyTask,
  Subject,
} from '../types/models';

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'info' | 'success' | 'error';
}

interface WorkbenchContextValue {
  ready: boolean;
  settings: AppSettings;
  subjects: Subject[];
  subjectMap: Map<string, Subject>;
  tasks: StudyTask[];
  sessions: FocusSession[];
  checkins: CheckinRecord[];
  notes: NoteItem[];
  mediaBlobs: MediaBlobRecord[];
  mediaUrlMap: Map<string, string>;
  initialActiveFocus: ActiveFocusState | null;
  storageStats: StorageStats;
  effectiveTheme: 'light' | 'dark';
  activeModule: ModuleId;
  isImmersive: boolean;
  sidebarCollapsed: boolean;
  dashboardEditMode: boolean;
  commandPaletteOpen: boolean;
  pendingFocusTaskId: string | null;
  selectedNoteId: string | null;
  toasts: ToastMessage[];
  setActiveModule: (moduleId: ModuleId) => void;
  setIsImmersive: (immersive: boolean) => void;
  toggleSidebarCollapsed: () => void;
  setDashboardEditMode: (edit: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setSelectedNoteId: (id: string | null) => void;
  clearPendingFocusTask: () => void;
  startFocusForTask: (taskId: string) => void;
  pushToast: (text: string, tone?: ToastMessage['tone']) => void;
  dismissToast: (id: string) => void;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  updateFocusScreen: (patch: Partial<AppSettings['focusScreen']>) => Promise<void>;
  saveSubject: (subject: Subject) => Promise<void>;
  deleteSubject: (subjectId: string) => Promise<void>;
  saveTask: (task: StudyTask) => Promise<void>;
  deleteTask: (taskId: string) => Promise<void>;
  recordSession: (session: FocusSession) => Promise<void>;
  saveCheckin: (record: CheckinRecord) => Promise<void>;
  saveNote: (note: NoteItem) => Promise<void>;
  deleteNote: (noteId: string) => Promise<void>;
  openOrCreateNoteByTitle: (title: string) => Promise<NoteItem>;
  importMediaFile: (file: File, kind: MediaBlobKind) => Promise<MediaBlobRecord | null>;
  deleteMediaBlob: (id: string) => Promise<void>;
  getRawSnapshot: () => LoadedWorkbenchData;
  restoreFromBackup: (payload: BackupPayload) => Promise<void>;
  clearAllData: () => Promise<void>;
}

const WorkbenchContext = createContext<WorkbenchContextValue | null>(null);

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function WorkbenchProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(() => createDefaultSettings());
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [sessions, setSessions] = useState<FocusSession[]>([]);
  const [checkins, setCheckins] = useState<CheckinRecord[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [mediaBlobs, setMediaBlobs] = useState<MediaBlobRecord[]>([]);
  const [initialActiveFocus, setInitialActiveFocus] = useState<ActiveFocusState | null>(null);
  const [effectiveTheme, setEffectiveTheme] = useState<'light' | 'dark'>('light');
  const [activeModule, setActiveModuleState] = useState<ModuleId>('dashboard');
  const [isImmersive, setIsImmersive] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => typeof window !== 'undefined' && window.innerWidth >= 768 && window.innerWidth < 1024,
  );
  const [dashboardEditMode, setDashboardEditMode] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [pendingFocusTaskId, setPendingFocusTaskId] = useState<string | null>(null);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const urlRegistryRef = useRef<Map<string, string>>(new Map());
  const toastTimersRef = useRef<Map<string, number>>(new Map());

  const pushToast = useCallback((text: string, tone: ToastMessage['tone'] = 'info') => {
    const id = makeId('toast');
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
    let alive = true;
    loadWorkbenchData()
      .then((loaded) => {
        if (!alive) return;
        setSettings(loaded.settings);
        setSubjects(loaded.subjects);
        setTasks(loaded.tasks);
        setSessions(loaded.sessions);
        setCheckins(loaded.checkins);
        setNotes(loaded.notes);
        setMediaBlobs(loaded.mediaBlobs);
        setInitialActiveFocus(loaded.activeFocus);
        setSelectedNoteId(loaded.notes[0]?.id ?? null);
        setReady(true);
      })
      .catch(() => {
        if (!alive) return;
        pushToast('本地数据库初始化失败，请检查浏览器存储权限', 'error');
        setReady(true);
      });
    return () => {
      alive = false;
    };
  }, [pushToast]);

  useEffect(() => {
    const next = applyThemeToDom(settings.theme, settings.accentColor);
    setEffectiveTheme(next);
    if (settings.theme !== 'system' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => {
      setEffectiveTheme(applyThemeToDom('system', settings.accentColor));
    };
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, [settings.theme, settings.accentColor]);

  const mediaUrlMap = useMemo(() => {
    const registry = urlRegistryRef.current;
    const activeIds = new Set(mediaBlobs.map((item) => item.id));
    for (const [id, url] of registry.entries()) {
      if (!activeIds.has(id)) {
        URL.revokeObjectURL(url);
        registry.delete(id);
      }
    }
    const nextMap = new Map<string, string>();
    for (const item of mediaBlobs) {
      let url = registry.get(item.id);
      if (!url) {
        url = URL.createObjectURL(item.blob);
        registry.set(item.id, url);
      }
      nextMap.set(item.id, url);
    }
    return nextMap;
  }, [mediaBlobs]);

  useEffect(() => {
    return () => {
      for (const url of urlRegistryRef.current.values()) {
        URL.revokeObjectURL(url);
      }
      urlRegistryRef.current.clear();
      for (const timer of toastTimersRef.current.values()) {
        window.clearTimeout(timer);
      }
      toastTimersRef.current.clear();
    };
  }, []);

  const subjectMap = useMemo(() => {
    return new Map(subjects.map((item) => [item.id, item]));
  }, [subjects]);

  const setActiveModule = useCallback((moduleId: ModuleId) => {
    setActiveModuleState(moduleId);
    if (moduleId !== 'focus') {
      setIsImmersive(false);
    }
    if (moduleId !== 'dashboard') {
      setDashboardEditMode(false);
    }
  }, []);

  const updateSettings = useCallback(async (patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next: AppSettings = {
        ...prev,
        ...patch,
        updatedAt: Date.now(),
      };
      void dbSaveSettings(next);
      return next;
    });
  }, []);

  const updateFocusScreen = useCallback(async (patch: Partial<AppSettings['focusScreen']>) => {
    setSettings((prev) => {
      const next: AppSettings = {
        ...prev,
        focusScreen: {
          ...prev.focusScreen,
          ...patch,
        },
        updatedAt: Date.now(),
      };
      void dbSaveSettings(next);
      return next;
    });
  }, []);

  const saveSubject = useCallback(async (subject: Subject) => {
    await dbSaveSubject(subject);
    setSubjects((prev) => {
      const exists = prev.some((item) => item.id === subject.id);
      const next = exists
        ? prev.map((item) => (item.id === subject.id ? subject : item))
        : [...prev, subject];
      return next.sort((a, b) => a.sortOrder - b.sortOrder);
    });
  }, []);

  const deleteSubject = useCallback(async (subjectId: string) => {
    if (subjectId === 'other') return;
    await dbDeleteSubjectAndMigrate(subjectId, 'other');
    setSubjects((prev) => prev.filter((item) => item.id !== subjectId));
    setTasks((prev) => prev.map((t) => (t.subjectId === subjectId ? { ...t, subjectId: 'other' } : t)));
    setSessions((prev) => prev.map((s) => (s.subjectId === subjectId ? { ...s, subjectId: 'other' } : s)));
  }, []);

  const saveTask = useCallback(async (task: StudyTask) => {
    await dbSaveTask(task);
    setTasks((prev) => {
      const exists = prev.some((item) => item.id === task.id);
      const next = exists
        ? prev.map((item) => (item.id === task.id ? task : item))
        : [task, ...prev];
      return next.sort((a, b) => a.sortOrder - b.sortOrder || b.updatedAt - a.updatedAt);
    });
  }, []);

  const deleteTask = useCallback(async (taskId: string) => {
    await dbDeleteTask(taskId);
    setTasks((prev) => prev.filter((item) => item.id !== taskId));
  }, []);

  const recordSession = useCallback(async (session: FocusSession) => {
    await dbSaveSession(session);
    setSessions((prev) => [session, ...prev.filter((item) => item.id !== session.id)]);
  }, []);

  const saveCheckin = useCallback(async (record: CheckinRecord) => {
    await dbSaveCheckin(record);
    setCheckins((prev) =>
      [record, ...prev.filter((item) => item.dateKey !== record.dateKey)].sort((a, b) =>
        b.dateKey.localeCompare(a.dateKey),
      ),
    );
  }, []);

  const saveNote = useCallback(async (note: NoteItem) => {
    await dbSaveNote(note);
    setNotes((prev) => {
      const exists = prev.some((item) => item.id === note.id);
      const next = exists
        ? prev.map((item) => (item.id === note.id ? note : item))
        : [note, ...prev];
      return next.sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt);
    });
  }, []);

  const deleteNote = useCallback(async (noteId: string) => {
    await dbDeleteNote(noteId);
    setNotes((prev) => {
      const next = prev.filter((item) => item.id !== noteId);
      setSelectedNoteId((curr) => (curr === noteId ? next[0]?.id ?? null : curr));
      return next;
    });
  }, []);

  const openOrCreateNoteByTitle = useCallback(
    async (rawTitle: string): Promise<NoteItem> => {
      const title = rawTitle.trim();
      const found = notes.find((n) => n.title.trim().toLowerCase() === title.toLowerCase());
      if (found) {
        setSelectedNoteId(found.id);
        setActiveModuleState('notes');
        setIsImmersive(false);
        return found;
      }
      const now = Date.now();
      const created: NoteItem = {
        id: makeId('note'),
        title: title || '未命名笔记',
        folder: '收集箱',
        tags: [],
        content: `# ${title || '未命名笔记'}\n\n`,
        createdAt: now,
        updatedAt: now,
      };
      await saveNote(created);
      setSelectedNoteId(created.id);
      setActiveModuleState('notes');
      setIsImmersive(false);
      pushToast(`已创建笔记「${created.title}」`, 'success');
      return created;
    },
    [notes, pushToast, saveNote],
  );

  const importMediaFile = useCallback(
    async (file: File, kind: MediaBlobKind): Promise<MediaBlobRecord | null> => {
      const maxBytes = kind === 'wallpaper-video' ? 80 * 1024 * 1024 : 20 * 1024 * 1024;
      if (file.size > maxBytes) {
        pushToast(`文件过大，上限为 ${Math.round(maxBytes / 1024 / 1024)} MB`, 'error');
        return null;
      }
      const record: MediaBlobRecord = {
        id: `custom:${kind}:${makeId('media')}`,
        kind,
        name: file.name.replace(/\.[^.]+$/, '') || '自定义素材',
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        blob: file,
        createdAt: Date.now(),
      };
      await dbSaveMediaBlob(record);
      setMediaBlobs((prev) => [record, ...prev]);
      pushToast(`已导入「${record.name}」`, 'success');
      return record;
    },
    [pushToast],
  );

  const deleteMediaBlob = useCallback(async (id: string) => {
    await dbDeleteMediaBlob(id);
    setMediaBlobs((prev) => prev.filter((item) => item.id !== id));
    setSettings((prev) => {
      const patch: Partial<AppSettings['focusScreen']> = {};
      if (prev.focusScreen.sceneId === id) patch.sceneId = 'study-snow';
      if (prev.focusScreen.ambientSound === id) patch.ambientSound = 'none';
      if (Object.keys(patch).length === 0) return prev;
      const next: AppSettings = {
        ...prev,
        focusScreen: { ...prev.focusScreen, ...patch },
        updatedAt: Date.now(),
      };
      void dbSaveSettings(next);
      return next;
    });
  }, []);

  const getRawSnapshot = useCallback((): LoadedWorkbenchData => ({
    settings,
    subjects,
    tasks,
    sessions,
    checkins,
    notes,
    mediaBlobs,
    activeFocus: initialActiveFocus,
  }), [checkins, initialActiveFocus, mediaBlobs, notes, sessions, settings, subjects, tasks]);

  const restoreFromBackup = useCallback(async (payload: BackupPayload) => {
    await dbReplaceFromBackup(payload);
    const loaded = await loadWorkbenchData();
    setSettings(loaded.settings);
    setSubjects(loaded.subjects);
    setTasks(loaded.tasks);
    setSessions(loaded.sessions);
    setCheckins(loaded.checkins);
    setNotes(loaded.notes);
    setSelectedNoteId(loaded.notes[0]?.id ?? null);
    pushToast('备份已校验并恢复完成', 'success');
  }, [pushToast]);

  const clearAllData = useCallback(async () => {
    const loaded = await dbClearWorkbenchData();
    setSettings(loaded.settings);
    setSubjects(loaded.subjects);
    setTasks(loaded.tasks);
    setSessions(loaded.sessions);
    setCheckins(loaded.checkins);
    setNotes(loaded.notes);
    setSelectedNoteId(loaded.notes[0]?.id ?? null);
    pushToast('已清空全部学习数据并恢复默认设置', 'success');
  }, [pushToast]);

  const startFocusForTask = useCallback((taskId: string) => {
    setPendingFocusTaskId(taskId);
    setSettings((prev) => {
      if (prev.enabledModules.includes('focus')) return prev;
      const next = { ...prev, enabledModules: ['focus' as const, ...prev.enabledModules], updatedAt: Date.now() };
      void dbSaveSettings(next);
      return next;
    });
    setActiveModuleState('focus');
  }, []);

  const storageStats = useMemo(
    () =>
      estimateStorageStats({
        settings,
        subjects,
        tasks,
        sessions,
        checkins,
        notes,
        mediaBlobs,
        activeFocus: initialActiveFocus,
      }),
    [checkins, initialActiveFocus, mediaBlobs, notes, sessions, settings, subjects, tasks],
  );

  const value: WorkbenchContextValue = {
    ready,
    settings,
    subjects,
    subjectMap,
    tasks,
    sessions,
    checkins,
    notes,
    mediaBlobs,
    mediaUrlMap,
    initialActiveFocus,
    storageStats,
    effectiveTheme,
    activeModule,
    isImmersive,
    sidebarCollapsed,
    dashboardEditMode,
    commandPaletteOpen,
    pendingFocusTaskId,
    selectedNoteId,
    toasts,
    setActiveModule,
    setIsImmersive,
    toggleSidebarCollapsed: useCallback(() => setSidebarCollapsed((v) => !v), []),
    setDashboardEditMode,
    setCommandPaletteOpen,
    setSelectedNoteId,
    clearPendingFocusTask: useCallback(() => setPendingFocusTaskId(null), []),
    startFocusForTask,
    pushToast,
    dismissToast,
    updateSettings,
    updateFocusScreen,
    saveSubject,
    deleteSubject,
    saveTask,
    deleteTask,
    recordSession,
    saveCheckin,
    saveNote,
    deleteNote,
    openOrCreateNoteByTitle,
    importMediaFile,
    deleteMediaBlob,
    getRawSnapshot,
    restoreFromBackup,
    clearAllData,
  };

  return <WorkbenchContext.Provider value={value}>{children}</WorkbenchContext.Provider>;
}

export function useWorkbench() {
  const ctx = useContext(WorkbenchContext);
  if (!ctx) throw new Error('useWorkbench 必须在 WorkbenchProvider 内使用');
  return ctx;
}
