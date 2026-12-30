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
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { applyThemeToDom, resolveEffectiveTheme } from '../core/themes';
import {
  DEFAULT_WALLPAPER_SETTINGS,
  guessMimeType,
  inferWallpaperMediaKind,
  isGifMedia,
  isMpkgFile,
  normalizeWallpaperSettings,
} from '../core/wallpapers';
import { parseMpkgFile } from '../core/mpkgParser';
import {
  DEFAULT_SYSTEM_WALLPAPER_STATUS,
  wallpaperBridge,
} from '../native/wallpaperBridge';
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
  FolderWallpaperItem,
  GlobalWallpaperSettings,
  GlobalWallpaperSource,
  MediaBlobKind,
  MediaBlobRecord,
  ModuleId,
  NoteItem,
  StorageStats,
  StudyTask,
  Subject,
  SystemWallpaperStatus,
  WallpaperFolderBinding,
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
  folderBindings: WallpaperFolderBinding[];
  folderWallpapers: FolderWallpaperItem[];
  folderLoading: boolean;
  systemWallpaperStatus: SystemWallpaperStatus;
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
  updateWallpaper: (patch: Partial<GlobalWallpaperSettings>) => Promise<void>;
  selectGlobalWallpaper: (
    source: GlobalWallpaperSource,
    selectedId: string,
    options?: { isForceLockActive?: boolean },
  ) => Promise<void>;
  pickWallpaperFolder: () => Promise<void>;
  refreshWallpaperFolders: () => Promise<void>;
  removeWallpaperFolder: (folderId: string) => Promise<void>;
  openWallpaperEngine: () => Promise<void>;
  openLiveWallpaperChooser: () => Promise<void>;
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
  const [folderBindings, setFolderBindings] = useState<WallpaperFolderBinding[]>([]);
  const [folderWallpapers, setFolderWallpapers] = useState<FolderWallpaperItem[]>([]);
  const [folderLoading, setFolderLoading] = useState(false);
  const [systemWallpaperStatus, setSystemWallpaperStatus] = useState<SystemWallpaperStatus>(
    DEFAULT_SYSTEM_WALLPAPER_STATUS,
  );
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
  const settingsRef = useRef<AppSettings>(settings);
  settingsRef.current = settings;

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
    const next = applyThemeToDom(
      settings.theme,
      settings.accentColor,
      settings.wallpaper,
      systemWallpaperStatus.passthroughActive,
    );
    setEffectiveTheme(next);
    if (settings.theme !== 'system' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => {
      setEffectiveTheme(
        applyThemeToDom(
          'system',
          settings.accentColor,
          settings.wallpaper,
          systemWallpaperStatus.passthroughActive,
        ),
      );
    };
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, [
    settings.theme,
    settings.accentColor,
    settings.wallpaper,
    systemWallpaperStatus.passthroughActive,
  ]);

  useEffect(() => {
    if (!ready) return;
    let alive = true;
    const syncNativeWallpaper = async () => {
      const [status, scanned] = await Promise.all([
        wallpaperBridge.getSystemWallpaperStatus(),
        wallpaperBridge.listFolderWallpapers(),
      ]);
      if (!alive) return;
      setSystemWallpaperStatus(status);
      setFolderBindings(scanned.bindings);
      setFolderWallpapers(scanned.items);
    };
    void syncNativeWallpaper();

    if (!Capacitor.isNativePlatform()) {
      return () => {
        alive = false;
      };
    }
    const listenerPromise = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) return;
      void wallpaperBridge.getSystemWallpaperStatus().then((status) => {
        if (alive) setSystemWallpaperStatus(status);
      });
    });
    return () => {
      alive = false;
      void listenerPromise.then((h) => h.remove());
    };
  }, [ready]);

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

  const updateWallpaper = useCallback(async (patch: Partial<GlobalWallpaperSettings>) => {
    setSettings((prev) => {
      const merged = normalizeWallpaperSettings({
        ...(prev.wallpaper ?? DEFAULT_WALLPAPER_SETTINGS),
        ...patch,
      });
      const next: AppSettings = {
        ...prev,
        wallpaper: merged,
        updatedAt: Date.now(),
      };
      void dbSaveSettings(next);
      return next;
    });
  }, []);

  const selectGlobalWallpaper = useCallback(
    async (
      source: GlobalWallpaperSource,
      selectedId: string,
      options?: { isForceLockActive?: boolean },
    ) => {
      const prev = settingsRef.current;
      const currentSource = prev.wallpaper?.source ?? 'none';
      const touchesPassthrough = currentSource === 'system-live' || source === 'system-live';
      if (touchesPassthrough && options?.isForceLockActive) {
        pushToast('强制锁机专注期间禁止切换系统动态壁纸透传', 'error');
        return;
      }

      const nextWallpaper = normalizeWallpaperSettings({
        ...(prev.wallpaper ?? DEFAULT_WALLPAPER_SETTINGS),
        source,
        selectedId,
      });
      const next: AppSettings = {
        ...prev,
        wallpaper: nextWallpaper,
        updatedAt: Date.now(),
      };
      settingsRef.current = next;
      setSettings(next);
      await dbSaveSettings(next);

      if (Capacitor.isNativePlatform() && touchesPassthrough) {
        const isDark = resolveEffectiveTheme(next.theme) === 'dark';
        const targetEnabled = source === 'system-live';
        try {
          const res = await wallpaperBridge.setSystemWallpaperPassthrough(targetEnabled, isDark);
          if (res.changed) {
            pushToast(
              targetEnabled ? '正在开启系统动态壁纸透传…' : '正在恢复纯色窗口…',
              'info',
            );
          } else {
            setSystemWallpaperStatus((s) => ({ ...s, passthroughActive: res.applied }));
          }
        } catch {
          pushToast('切换系统动态壁纸透传失败', 'error');
        }
      } else if (source === 'system-live') {
        pushToast('当前为 Web 预览环境，已启用液态玻璃模拟底；Android 真机将透传系统动态壁纸', 'info');
      }
    },
    [pushToast],
  );

  const pickWallpaperFolder = useCallback(async () => {
    setFolderLoading(true);
    try {
      const res = await wallpaperBridge.pickWallpaperFolder();
      if (res.cancelled) return;
      setFolderBindings(res.bindings);
      setFolderWallpapers(res.items);
      const added = res.bindings.find((b) => b.folderId === res.addedFolderId);
      if (added) {
        const sceneHint =
          added.skippedSceneCount > 0
            ? `（已跳过 ${added.skippedSceneCount} 个 3D 场景包）`
            : '';
        pushToast(`已扫描「${added.displayName}」，共识别 ${added.itemCount} 项媒体${sceneHint}`, 'success');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '选择文件夹失败';
      pushToast(msg, 'error');
    } finally {
      setFolderLoading(false);
    }
  }, [pushToast]);

  const refreshWallpaperFolders = useCallback(async () => {
    setFolderLoading(true);
    try {
      const res = await wallpaperBridge.refreshWallpaperFolders();
      setFolderBindings(res.bindings);
      setFolderWallpapers(res.items);
      pushToast(`已刷新壁纸目录，共 ${res.items.length} 项媒体`, 'success');
    } catch {
      pushToast('刷新壁纸目录失败', 'error');
    } finally {
      setFolderLoading(false);
    }
  }, [pushToast]);

  const removeWallpaperFolder = useCallback(
    async (folderId: string) => {
      setFolderLoading(true);
      try {
        const res = await wallpaperBridge.removeWallpaperFolder(folderId);
        setFolderBindings(res.bindings);
        setFolderWallpapers(res.items);
        const cur = settingsRef.current.wallpaper;
        if (
          cur?.source === 'folder' &&
          !res.items.some((item) => item.id === cur.selectedId)
        ) {
          const next: AppSettings = {
            ...settingsRef.current,
            wallpaper: { ...cur, source: 'none', selectedId: '' },
            updatedAt: Date.now(),
          };
          settingsRef.current = next;
          setSettings(next);
          await dbSaveSettings(next);
        }
        pushToast('已移除壁纸目录绑定', 'info');
      } catch {
        pushToast('移除目录失败', 'error');
      } finally {
        setFolderLoading(false);
      }
    },
    [pushToast],
  );

  const openWallpaperEngine = useCallback(async () => {
    try {
      const res = await wallpaperBridge.openWallpaperEngine();
      if (res.opened === 'system-chooser') {
        pushToast('未检测到 Wallpaper Engine，已打开系统动态壁纸选择器', 'info');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '无法打开 Wallpaper Engine', 'error');
    }
  }, [pushToast]);

  const openLiveWallpaperChooser = useCallback(async () => {
    try {
      await wallpaperBridge.openLiveWallpaperChooser();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '无法打开系统动态壁纸选择器', 'error');
    }
  }, [pushToast]);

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
      if (kind !== 'audio' && isMpkgFile(file.name)) {
        const parsed = await parseMpkgFile(file, file.name);
        if (!parsed.ok) {
          pushToast(parsed.message, 'error');
          return null;
        }
        const maxBytes = parsed.mediaKind === 'wallpaper-video' ? 80 * 1024 * 1024 : 20 * 1024 * 1024;
        if (parsed.sizeBytes > maxBytes) {
          pushToast(`提取的媒体过大，上限为 ${Math.round(maxBytes / 1024 / 1024)} MB`, 'error');
          return null;
        }
        const record: MediaBlobRecord = {
          id: `custom:${parsed.mediaKind}:${makeId('media')}`,
          kind: parsed.mediaKind,
          name: parsed.title,
          mimeType: parsed.mimeType,
          sizeBytes: parsed.sizeBytes,
          blob: parsed.blob,
          thumbDataUrl: parsed.thumbDataUrl,
          originTag: parsed.originTag,
          createdAt: Date.now(),
        };
        await dbSaveMediaBlob(record);
        setMediaBlobs((prev) => [record, ...prev]);
        pushToast(`已从 MPKG 解析导入「${record.name}」`, 'success');
        return record;
      }

      const resolvedKind: MediaBlobKind =
        kind === 'audio' ? 'audio' : inferWallpaperMediaKind(file.name, file.type);
      const maxBytes = resolvedKind === 'wallpaper-video' ? 80 * 1024 * 1024 : 20 * 1024 * 1024;
      if (file.size > maxBytes) {
        pushToast(`文件过大，上限为 ${Math.round(maxBytes / 1024 / 1024)} MB`, 'error');
        return null;
      }
      const fallbackMime =
        resolvedKind === 'audio'
          ? 'audio/mpeg'
          : guessMimeType(file.name, resolvedKind === 'wallpaper-video' ? 'video' : 'image');
      const originTag =
        resolvedKind === 'wallpaper-video'
          ? 'local-video'
          : resolvedKind === 'wallpaper-image'
            ? isGifMedia(file.name, file.type)
              ? 'local-gif'
              : 'local-image'
            : undefined;
      const record: MediaBlobRecord = {
        id: `custom:${resolvedKind}:${makeId('media')}`,
        kind: resolvedKind,
        name: file.name.replace(/\.[^.]+$/, '') || '自定义素材',
        mimeType: file.type && file.type !== 'application/octet-stream' ? file.type : fallbackMime,
        sizeBytes: file.size,
        blob: file,
        originTag,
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
      const fsPatch: Partial<AppSettings['focusScreen']> = {};
      if (prev.focusScreen.sceneId === id) fsPatch.sceneId = 'study-snow';
      if (prev.focusScreen.ambientSound === id) fsPatch.ambientSound = 'none';
      const wpReset = prev.wallpaper?.source === 'local' && prev.wallpaper.selectedId === id;
      if (Object.keys(fsPatch).length === 0 && !wpReset) return prev;
      const next: AppSettings = {
        ...prev,
        focusScreen: { ...prev.focusScreen, ...fsPatch },
        wallpaper: wpReset
          ? { ...prev.wallpaper, source: 'none', selectedId: '' }
          : prev.wallpaper,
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
    if (
      Capacitor.isNativePlatform() &&
      systemWallpaperStatus.passthroughActive &&
      loaded.settings.wallpaper.source !== 'system-live'
    ) {
      void wallpaperBridge.setSystemWallpaperPassthrough(
        false,
        resolveEffectiveTheme(loaded.settings.theme) === 'dark',
      );
    }
    pushToast('备份已校验并恢复完成', 'success');
  }, [pushToast, systemWallpaperStatus.passthroughActive]);

  const clearAllData = useCallback(async () => {
    const loaded = await dbClearWorkbenchData();
    setSettings(loaded.settings);
    setSubjects(loaded.subjects);
    setTasks(loaded.tasks);
    setSessions(loaded.sessions);
    setCheckins(loaded.checkins);
    setNotes(loaded.notes);
    setSelectedNoteId(loaded.notes[0]?.id ?? null);
    if (Capacitor.isNativePlatform() && systemWallpaperStatus.passthroughActive) {
      void wallpaperBridge.setSystemWallpaperPassthrough(
        false,
        resolveEffectiveTheme(loaded.settings.theme) === 'dark',
      );
    }
    pushToast('已清空全部学习数据并恢复默认设置', 'success');
  }, [pushToast, systemWallpaperStatus.passthroughActive]);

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
    folderBindings,
    folderWallpapers,
    folderLoading,
    systemWallpaperStatus,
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
    updateWallpaper,
    selectGlobalWallpaper,
    pickWallpaperFolder,
    refreshWallpaperFolders,
    removeWallpaperFolder,
    openWallpaperEngine,
    openLiveWallpaperChooser,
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
