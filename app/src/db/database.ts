import type {
  ActiveFocusState,
  AppSettings,
  BackupPayload,
  CheckinRecord,
  FocusSession,
  MediaBlobRecord,
  NoteItem,
  StorageStats,
  StudyTask,
  Subject,
} from '../types/models';
import {
  CURRENT_SCHEMA_VERSION,
  createDefaultSettings,
  createEmptyWorkbenchData,
  findLegacySeedKeysToDelete,
} from './defaults';
import { normalizeWallpaperSettings } from '../core/wallpapers';
import { normalizeMusicPlayerSettings } from '../core/musicPlayer';
import { normalizeLayoutSnapOptions } from '../core/freeLayoutEngine';
import { normalizePageLayoutsMap } from '../core/pageLayouts';

const DB_NAME = 'study_workbench_db';
const DB_VERSION = 1;

const STORES = {
  settings: 'settings',
  subjects: 'subjects',
  tasks: 'tasks',
  sessions: 'sessions',
  checkins: 'checkins',
  notes: 'notes',
  mediaBlobs: 'mediaBlobs',
  activeFocus: 'activeFocus',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.settings)) {
        db.createObjectStore(STORES.settings, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.subjects)) {
        db.createObjectStore(STORES.subjects, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.tasks)) {
        db.createObjectStore(STORES.tasks, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.sessions)) {
        db.createObjectStore(STORES.sessions, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.checkins)) {
        db.createObjectStore(STORES.checkins, { keyPath: 'dateKey' });
      }
      if (!db.objectStoreNames.contains(STORES.notes)) {
        db.createObjectStore(STORES.notes, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.mediaBlobs)) {
        db.createObjectStore(STORES.mediaBlobs, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.activeFocus)) {
        db.createObjectStore(STORES.activeFocus, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('打开本地数据库失败'));
    };
  });
  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('数据库读写失败'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('数据库事务失败'));
    tx.onabort = () => reject(tx.error ?? new Error('数据库事务已中止'));
  });
}

async function getAll<T>(storeName: string): Promise<T[]> {
  const db = await openDatabase();
  const tx = db.transaction(storeName, 'readonly');
  const rows = await reqToPromise<T[]>(tx.objectStore(storeName).getAll());
  return Array.isArray(rows) ? rows : [];
}

async function getByKey<T>(storeName: string, key: IDBValidKey): Promise<T | null> {
  const db = await openDatabase();
  const tx = db.transaction(storeName, 'readonly');
  const row = await reqToPromise<T | undefined>(tx.objectStore(storeName).get(key));
  return row ?? null;
}

async function putRow<T>(storeName: string, row: T): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).put(row);
  await txDone(tx);
}

async function deleteByKey(storeName: string, key: IDBValidKey): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).delete(key);
  await txDone(tx);
}

export interface LoadedWorkbenchData {
  settings: AppSettings;
  subjects: Subject[];
  tasks: StudyTask[];
  sessions: FocusSession[];
  checkins: CheckinRecord[];
  notes: NoteItem[];
  mediaBlobs: MediaBlobRecord[];
  activeFocus: ActiveFocusState | null;
}

export async function loadWorkbenchData(): Promise<LoadedWorkbenchData> {
  let settings = await getByKey<AppSettings>(STORES.settings, 'singleton');
  if (!settings) {
    const initial = createEmptyWorkbenchData();
    const db = await openDatabase();
    const tx = db.transaction([STORES.settings, STORES.subjects], 'readwrite');
    tx.objectStore(STORES.settings).put(initial.settings);
    for (const s of initial.subjects) tx.objectStore(STORES.subjects).put(s);
    await txDone(tx);
    settings = initial.settings;
  }

  let [subjects, tasks, sessions, checkins, notes, activeFocus] = await Promise.all([
    getAll<Subject>(STORES.subjects),
    getAll<StudyTask>(STORES.tasks),
    getAll<FocusSession>(STORES.sessions),
    getAll<CheckinRecord>(STORES.checkins),
    getAll<NoteItem>(STORES.notes),
    getByKey<ActiveFocusState>(STORES.activeFocus, 'active'),
  ]);

  // 延迟加载 IndexedDB 媒体：首屏仅按需加载当前激活壁纸 / 白噪音引用的 custom:* 条目，避免启动时全量加载大 Blob
  const activeMediaIds = new Set<string>();
  const wp = settings.wallpaper;
  if (wp?.source === 'local' && wp.selectedId.startsWith('custom:')) {
    activeMediaIds.add(wp.selectedId);
  }
  const fs = settings.focusScreen;
  if (fs?.sceneId?.startsWith('custom:')) {
    activeMediaIds.add(fs.sceneId);
  }
  if (fs?.ambientSound?.startsWith('custom:')) {
    activeMediaIds.add(fs.ambientSound);
  }
  const mediaBlobs = (
    await Promise.all(
      Array.from(activeMediaIds).map((id) => getByKey<MediaBlobRecord>(STORES.mediaBlobs, id)),
    )
  ).filter((item): item is MediaBlobRecord => Boolean(item));

  if ((settings.schemaVersion ?? 1) < CURRENT_SCHEMA_VERSION) {
    const toDelete = findLegacySeedKeysToDelete({ tasks, notes, sessions, checkins });
    const migratedSettings: AppSettings = {
      ...settings,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      updatedAt: Date.now(),
    };
    const db = await openDatabase();
    const tx = db.transaction(
      [STORES.settings, STORES.tasks, STORES.notes, STORES.sessions, STORES.checkins],
      'readwrite',
    );
    tx.objectStore(STORES.settings).put(migratedSettings);
    for (const id of toDelete.taskIds) tx.objectStore(STORES.tasks).delete(id);
    for (const id of toDelete.noteIds) tx.objectStore(STORES.notes).delete(id);
    for (const id of toDelete.sessionIds) tx.objectStore(STORES.sessions).delete(id);
    for (const dateKey of toDelete.checkinDateKeys) tx.objectStore(STORES.checkins).delete(dateKey);
    await txDone(tx);

    const delTasks = new Set(toDelete.taskIds);
    const delNotes = new Set(toDelete.noteIds);
    const delSessions = new Set(toDelete.sessionIds);
    const delCheckins = new Set(toDelete.checkinDateKeys);
    settings = migratedSettings;
    tasks = tasks.filter((t) => !delTasks.has(t.id));
    notes = notes.filter((n) => !delNotes.has(n.id));
    sessions = sessions.filter((s) => !delSessions.has(s.id));
    checkins = checkins.filter((c) => !delCheckins.has(c.dateKey));
  }

  const mergedDashboard = {
    ...createDefaultSettings().dashboard,
    ...(settings.dashboard ?? {}),
  };
  const mergedLayoutSnap = normalizeLayoutSnapOptions(settings.layoutSnap);

  const mergedSettings: AppSettings = {
    ...createDefaultSettings(),
    ...settings,
    wallpaper: normalizeWallpaperSettings(settings.wallpaper),
    dashboard: mergedDashboard,
    layoutSnap: mergedLayoutSnap,
    pageLayouts: normalizePageLayoutsMap(settings.pageLayouts, mergedDashboard, mergedLayoutSnap),
    focusScreen: {
      ...createDefaultSettings().focusScreen,
      ...(settings.focusScreen ?? {}),
    },
    musicPlayer: normalizeMusicPlayerSettings(settings.musicPlayer),
  };

  return {
    settings: mergedSettings,
    subjects: subjects.sort((a, b) => a.sortOrder - b.sortOrder),
    tasks: tasks.sort((a, b) => a.sortOrder - b.sortOrder || b.updatedAt - a.updatedAt),
    sessions: sessions.sort((a, b) => b.startedAt - a.startedAt),
    checkins: checkins.sort((a, b) => b.dateKey.localeCompare(a.dateKey)),
    notes: notes.sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt),
    mediaBlobs: mediaBlobs.sort((a, b) => b.createdAt - a.createdAt),
    activeFocus,
  };
}

export const dbSaveSettings = (settings: AppSettings) => putRow(STORES.settings, settings);
export const dbSaveSubject = (subject: Subject) => putRow(STORES.subjects, subject);
export const dbDeleteSubject = (id: string) => deleteByKey(STORES.subjects, id);
export const dbSaveTask = (task: StudyTask) => putRow(STORES.tasks, task);
export const dbDeleteTask = (id: string) => deleteByKey(STORES.tasks, id);
export const dbSaveSession = (session: FocusSession) => putRow(STORES.sessions, session);
export const dbDeleteSession = (id: string) => deleteByKey(STORES.sessions, id);
export const dbSaveCheckin = (record: CheckinRecord) => putRow(STORES.checkins, record);
export const dbSaveNote = (note: NoteItem) => putRow(STORES.notes, note);
export const dbDeleteNote = (id: string) => deleteByKey(STORES.notes, id);
export const dbSaveMediaBlob = (record: MediaBlobRecord) => putRow(STORES.mediaBlobs, record);
export const dbDeleteMediaBlob = (id: string) => deleteByKey(STORES.mediaBlobs, id);
export const dbGetMediaBlobById = (id: string) => getByKey<MediaBlobRecord>(STORES.mediaBlobs, id);
export const dbGetAllMediaBlobs = async (): Promise<MediaBlobRecord[]> => {
  const rows = await getAll<MediaBlobRecord>(STORES.mediaBlobs);
  return rows.sort((a, b) => b.createdAt - a.createdAt);
};
export const dbSaveActiveFocus = (state: ActiveFocusState) => putRow(STORES.activeFocus, state);
export const dbClearActiveFocus = () => deleteByKey(STORES.activeFocus, 'active');

export async function dbEstimateMediaStats(): Promise<{ mediaBytes: number; mediaCount: number }> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.mediaBlobs, 'readonly');
    const store = tx.objectStore(STORES.mediaBlobs);
    let mediaBytes = 0;
    let mediaCount = 0;
    const req = store.openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) {
        resolve({ mediaBytes, mediaCount });
        return;
      }
      const val = cursor.value as Partial<MediaBlobRecord> | undefined;
      if (val) {
        mediaBytes += typeof val.sizeBytes === 'number' ? val.sizeBytes : 0;
        mediaCount += 1;
      }
      cursor.continue();
    };
    req.onerror = () => reject(req.error ?? new Error('统计媒体空间失败'));
  });
}

export async function dbDeleteSubjectAndMigrate(subjectId: string, fallbackId = 'other'): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction([STORES.subjects, STORES.tasks, STORES.sessions], 'readwrite');
  const taskStore = tx.objectStore(STORES.tasks);
  const sessStore = tx.objectStore(STORES.sessions);

  const [tasks, sessions] = await Promise.all([
    reqToPromise<StudyTask[]>(taskStore.getAll()),
    reqToPromise<FocusSession[]>(sessStore.getAll()),
  ]);

  for (const t of tasks) {
    if (t.subjectId === subjectId) {
      taskStore.put({ ...t, subjectId: fallbackId, updatedAt: Date.now() });
    }
  }
  for (const s of sessions) {
    if (s.subjectId === subjectId) {
      sessStore.put({ ...s, subjectId: fallbackId });
    }
  }
  tx.objectStore(STORES.subjects).delete(subjectId);
  await txDone(tx);
}

export async function dbReplaceFromBackup(payload: BackupPayload): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(
    [STORES.settings, STORES.subjects, STORES.tasks, STORES.sessions, STORES.checkins, STORES.notes],
    'readwrite',
  );
  tx.objectStore(STORES.settings).clear();
  tx.objectStore(STORES.subjects).clear();
  tx.objectStore(STORES.tasks).clear();
  tx.objectStore(STORES.sessions).clear();
  tx.objectStore(STORES.checkins).clear();
  tx.objectStore(STORES.notes).clear();

  tx.objectStore(STORES.settings).put(payload.data.settings);
  for (const item of payload.data.subjects) tx.objectStore(STORES.subjects).put(item);
  for (const item of payload.data.tasks) tx.objectStore(STORES.tasks).put(item);
  for (const item of payload.data.sessions) tx.objectStore(STORES.sessions).put(item);
  for (const item of payload.data.checkins) tx.objectStore(STORES.checkins).put(item);
  for (const item of payload.data.notes) tx.objectStore(STORES.notes).put(item);
  await txDone(tx);
}

export async function dbClearWorkbenchData(): Promise<LoadedWorkbenchData> {
  const initial = createEmptyWorkbenchData();
  const db = await openDatabase();
  const tx = db.transaction(
    [STORES.settings, STORES.subjects, STORES.tasks, STORES.sessions, STORES.checkins, STORES.notes, STORES.activeFocus],
    'readwrite',
  );
  Object.values(STORES).forEach((name) => {
    if (name !== STORES.mediaBlobs) {
      tx.objectStore(name).clear();
    }
  });
  tx.objectStore(STORES.settings).put(initial.settings);
  for (const s of initial.subjects) tx.objectStore(STORES.subjects).put(s);
  await txDone(tx);
  return loadWorkbenchData();
}

export function estimateStorageStats(data: LoadedWorkbenchData): StorageStats {
  const encoder = new TextEncoder();
  const dataJson = JSON.stringify({
    settings: data.settings,
    subjects: data.subjects,
    tasks: data.tasks,
    sessions: data.sessions,
    checkins: data.checkins,
    notes: data.notes,
  });
  const mediaBytes = data.mediaBlobs.reduce((sum, item) => sum + item.sizeBytes, 0);
  return {
    dataBytesEstimate: encoder.encode(dataJson).byteLength,
    mediaBytes,
    mediaCount: data.mediaBlobs.length,
    taskCount: data.tasks.length,
    noteCount: data.notes.length,
    sessionCount: data.sessions.length,
    checkinCount: data.checkins.length,
  };
}

export async function estimateStorageStatsAsync(
  data: Omit<LoadedWorkbenchData, 'mediaBlobs' | 'activeFocus'>,
  nativeStats?: { bytes: number; nativeCount: number },
): Promise<StorageStats> {
  const encoder = new TextEncoder();
  const dataJson = JSON.stringify({
    settings: data.settings,
    subjects: data.subjects,
    tasks: data.tasks,
    sessions: data.sessions,
    checkins: data.checkins,
    notes: data.notes,
  });
  const idbStats = await dbEstimateMediaStats().catch(() => ({ mediaBytes: 0, mediaCount: 0 }));
  const nativeBytes = nativeStats?.bytes ?? 0;
  const nativeCount = nativeStats?.nativeCount ?? 0;
  return {
    dataBytesEstimate: encoder.encode(dataJson).byteLength,
    mediaBytes: idbStats.mediaBytes + nativeBytes,
    nativeMediaBytes: nativeBytes,
    mediaCount: idbStats.mediaCount + nativeCount,
    taskCount: data.tasks.length,
    noteCount: data.notes.length,
    sessionCount: data.sessions.length,
    checkinCount: data.checkins.length,
  };
}
