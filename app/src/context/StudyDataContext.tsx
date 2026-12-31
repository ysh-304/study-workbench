import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  dbClearWorkbenchData,
  dbDeleteNote,
  dbDeleteSubjectAndMigrate,
  dbDeleteTask,
  dbReplaceFromBackup,
  dbSaveCheckin,
  dbSaveNote,
  dbSaveSession,
  dbSaveSubject,
  dbSaveTask,
  estimateStorageStatsAsync,
  loadWorkbenchData,
  type LoadedWorkbenchData,
} from '../db/database';
import type {
  ActiveFocusState,
  BackupPayload,
  CheckinRecord,
  FocusSession,
  NoteItem,
  StorageStats,
  StudyTask,
  Subject,
} from '../types/models';
import { useThemeSettings } from './ThemeSettingsContext';
import { useToastActions, useUiNav } from './UiNavContext';
import { useWallpaperLibrary } from './WallpaperLibraryContext';

interface StudyDataContextValue {
  ready: boolean;
  subjects: Subject[];
  subjectMap: Map<string, Subject>;
  tasks: StudyTask[];
  sessions: FocusSession[];
  checkins: CheckinRecord[];
  notes: NoteItem[];
  initialActiveFocus: ActiveFocusState | null;
  hydrateStudyData: (loaded: LoadedWorkbenchData) => void;
  saveSubject: (subject: Subject) => Promise<void>;
  deleteSubject: (subjectId: string) => Promise<void>;
  saveTask: (task: StudyTask) => Promise<void>;
  deleteTask: (taskId: string) => Promise<void>;
  recordSession: (session: FocusSession) => Promise<void>;
  saveCheckin: (record: CheckinRecord) => Promise<void>;
  saveNote: (note: NoteItem) => Promise<void>;
  deleteNote: (noteId: string) => Promise<void>;
  openOrCreateNoteByTitle: (title: string) => Promise<NoteItem>;
  startFocusForTask: (taskId: string) => void;
  getRawSnapshot: () => LoadedWorkbenchData;
  restoreFromBackup: (payload: BackupPayload) => Promise<void>;
  clearAllData: () => Promise<void>;
  computeStorageStatsAsync: () => Promise<StorageStats>;
}

const StudyDataContext = createContext<StudyDataContextValue | null>(null);

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function StudyDataProvider({
  ready,
  children,
}: {
  ready: boolean;
  children: ReactNode;
}) {
  const { pushToast } = useToastActions();
  const { setActiveModule, setIsImmersive, setSelectedNoteId, setPendingFocusTaskId } = useUiNav();
  const { settings, hydrateSettings, ensureFocusModuleEnabled } = useThemeSettings();
  const {
    mediaBlobs,
    hydrateWebMediaBlobs,
    syncPassthroughAfterRestore,
    refreshNativeStorageStats,
  } = useWallpaperLibrary();

  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [sessions, setSessions] = useState<FocusSession[]>([]);
  const [checkins, setCheckins] = useState<CheckinRecord[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [initialActiveFocus, setInitialActiveFocus] = useState<ActiveFocusState | null>(null);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const mediaBlobsRef = useRef(mediaBlobs);
  mediaBlobsRef.current = mediaBlobs;

  const hydrateStudyData = useCallback(
    (loaded: LoadedWorkbenchData) => {
      setSubjects(loaded.subjects);
      setTasks(loaded.tasks);
      setSessions(loaded.sessions);
      setCheckins(loaded.checkins);
      setNotes(loaded.notes);
      setInitialActiveFocus(loaded.activeFocus);
      setSelectedNoteId(loaded.notes[0]?.id ?? null);
    },
    [setSelectedNoteId],
  );

  const subjectMap = useMemo(() => new Map(subjects.map((item) => [item.id, item])), [subjects]);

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
      return next.sort(
        (a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt,
      );
    });
  }, []);

  const deleteNote = useCallback(
    async (noteId: string) => {
      await dbDeleteNote(noteId);
      setNotes((prev) => {
        const next = prev.filter((item) => item.id !== noteId);
        setSelectedNoteId(next[0]?.id ?? null);
        return next;
      });
    },
    [setSelectedNoteId],
  );

  const openOrCreateNoteByTitle = useCallback(
    async (rawTitle: string): Promise<NoteItem> => {
      const title = rawTitle.trim();
      const found = notes.find((n) => n.title.trim().toLowerCase() === title.toLowerCase());
      if (found) {
        setSelectedNoteId(found.id);
        setActiveModule('notes');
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
      setActiveModule('notes');
      setIsImmersive(false);
      pushToast(`已创建笔记「${created.title}」`, 'success');
      return created;
    },
    [notes, pushToast, saveNote, setActiveModule, setIsImmersive, setSelectedNoteId],
  );

  const startFocusForTask = useCallback(
    (taskId: string) => {
      setPendingFocusTaskId(taskId);
      ensureFocusModuleEnabled();
      setActiveModule('focus');
    },
    [ensureFocusModuleEnabled, setActiveModule, setPendingFocusTaskId],
  );

  const getRawSnapshot = useCallback(
    (): LoadedWorkbenchData => ({
      settings: settingsRef.current,
      subjects,
      tasks,
      sessions,
      checkins,
      notes,
      mediaBlobs: mediaBlobsRef.current,
      activeFocus: initialActiveFocus,
    }),
    [checkins, initialActiveFocus, notes, sessions, subjects, tasks],
  );

  const restoreFromBackup = useCallback(
    async (payload: BackupPayload) => {
      await dbReplaceFromBackup(payload);
      const loaded = await loadWorkbenchData();
      hydrateSettings(loaded.settings);
      hydrateWebMediaBlobs(loaded.mediaBlobs);
      hydrateStudyData(loaded);
      syncPassthroughAfterRestore(loaded.settings);
      pushToast('备份已校验并恢复完成', 'success');
    },
    [hydrateSettings, hydrateStudyData, hydrateWebMediaBlobs, pushToast, syncPassthroughAfterRestore],
  );

  const clearAllData = useCallback(async () => {
    const loaded = await dbClearWorkbenchData();
    hydrateSettings(loaded.settings);
    hydrateWebMediaBlobs(loaded.mediaBlobs);
    hydrateStudyData(loaded);
    syncPassthroughAfterRestore(loaded.settings);
    pushToast('已清空全部学习数据并恢复默认设置', 'success');
  }, [hydrateSettings, hydrateStudyData, hydrateWebMediaBlobs, pushToast, syncPassthroughAfterRestore]);

  const computeStorageStatsAsync = useCallback(async (): Promise<StorageStats> => {
    const nativeStats = await refreshNativeStorageStats();
    return estimateStorageStatsAsync(
      {
        settings: settingsRef.current,
        subjects,
        tasks,
        sessions,
        checkins,
        notes,
      },
      nativeStats,
    );
  }, [checkins, notes, refreshNativeStorageStats, sessions, subjects, tasks]);

  const value = useMemo<StudyDataContextValue>(
    () => ({
      ready,
      subjects,
      subjectMap,
      tasks,
      sessions,
      checkins,
      notes,
      initialActiveFocus,
      hydrateStudyData,
      saveSubject,
      deleteSubject,
      saveTask,
      deleteTask,
      recordSession,
      saveCheckin,
      saveNote,
      deleteNote,
      openOrCreateNoteByTitle,
      startFocusForTask,
      getRawSnapshot,
      restoreFromBackup,
      clearAllData,
      computeStorageStatsAsync,
    }),
    [
      checkins,
      clearAllData,
      computeStorageStatsAsync,
      deleteNote,
      deleteSubject,
      deleteTask,
      getRawSnapshot,
      hydrateStudyData,
      initialActiveFocus,
      notes,
      openOrCreateNoteByTitle,
      ready,
      recordSession,
      restoreFromBackup,
      saveCheckin,
      saveNote,
      saveSubject,
      saveTask,
      sessions,
      startFocusForTask,
      subjectMap,
      subjects,
      tasks,
    ],
  );

  return <StudyDataContext.Provider value={value}>{children}</StudyDataContext.Provider>;
}

export function useStudyData(): StudyDataContextValue {
  const ctx = useContext(StudyDataContext);
  if (!ctx) throw new Error('useStudyData 必须在 StudyDataProvider 内使用');
  return ctx;
}
