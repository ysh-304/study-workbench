import type {
  AppSettings,
  CheckinRecord,
  DashboardCardConfig,
  FocusSession,
  NoteItem,
  StudyTask,
  Subject,
} from '../types/models';
import { DEFAULT_WALLPAPER_SETTINGS, FOLLOW_GLOBAL_SCENE_ID } from '../core/wallpapers';
import { DEFAULT_MUSIC_PLAYER_SETTINGS } from '../core/musicPlayer';
import { DEFAULT_LAYOUT_SNAP_OPTIONS } from '../core/freeLayoutEngine';
import { createDefaultPageLayouts } from '../core/pageLayouts';

export const CURRENT_SCHEMA_VERSION = 2;

export const SUBJECT_COLOR_PRESETS = [
  '#0284c7',
  '#4f46e5',
  '#059669',
  '#d97706',
  '#dc2626',
  '#7c3aed',
  '#0891b2',
  '#475569',
];

export const SUBJECT_ICON_OPTIONS = [
  'Calculator',
  'BookOpen',
  'GraduationCap',
  'FileText',
  'Code2',
  'Languages',
  'FlaskConical',
  'Brain',
  'PenTool',
  'Target',
  'Sunrise',
  'Layers',
] as const;

export const DEFAULT_LOCK_MOTTO = '此刻稳住心神，离目标就更近一步';

export const LOCK_MOTTO_PRESETS: string[] = [
  '此刻稳住心神，离目标就更近一步',
  '少一次分心，多一分上岸底气',
  '再坚持这一轮，今天就能安心休息',
  '别刷手机了，你的未来正在等你',
  '顶峰相见，先拿下眼前这道题',
  '深度思考的每一分钟都有回响',
];

export const WEB_PRESET_ALLOWED_APPS = [
  { packageName: 'com.eusoft.eudic', appName: '欧路词典' },
  { packageName: 'com.jiongji.andriod.card', appName: '百词斩' },
  { packageName: 'com.orion.notein.global', appName: 'Notein 笔记' },
  { packageName: 'cn.wps.moffice_eng', appName: 'WPS 文档' },
  { packageName: 'com.android.calculator2', appName: '计算器' },
  { packageName: 'com.miui.notes', appName: '便签' },
];

export const DEFAULT_DASHBOARD_CARDS: DashboardCardConfig[] = [
  { id: 'builtin:focus', visible: true, span: 6, rows: 1 },
  { id: 'builtin:checkin', visible: true, span: 6, rows: 1 },
  { id: 'builtin:todos', visible: true, span: 6, rows: 2 },
  { id: 'builtin:notes', visible: true, span: 6, rows: 2 },
  { id: 'builtin:heatmap', visible: true, span: 12, rows: 1 },
];

export function createDefaultSettings(now = Date.now()): AppSettings {
  return {
    id: 'singleton',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    theme: 'system',
    accentColor: 'sky',
    wallpaper: { ...DEFAULT_WALLPAPER_SETTINGS },
    enabledModules: ['focus', 'todos', 'notes', 'checkin'],
    dashboard: {
      showKpi: true,
      cards: DEFAULT_DASHBOARD_CARDS.map((card) => ({ ...card })),
    },
    pageLayouts: createDefaultPageLayouts(),
    layoutSnap: { ...DEFAULT_LAYOUT_SNAP_OPTIONS },
    focusScreen: {
      sceneId: FOLLOW_GLOBAL_SCENE_ID,
      particleOverride: 'auto',
      ambientSound: 'none',
      ambientVolume: 0.42,
      overlayDim: 0.16,
      hudPosition: 'center',
      showClock: true,
      showCountdown: true,
      showTopic: true,
      showMotto: true,
      autoEnterImmersive: false,
    },
    defaultFocusMode: 'pomodoro',
    pomodoroFocusMin: 25,
    pomodoroShortBreakMin: 5,
    pomodoroLongBreakMin: 15,
    customCountdownMin: 45,
    dailyGoalMin: 60,
    strictModeDefault: true,
    forceLockDefault: false,
    focusLockPinMode: 'custom',
    focusLockPin: '',
    focusLockMotto: DEFAULT_LOCK_MOTTO,
    focusAllowedApps: [],
    leaveGraceSec: 15,
    soundEnabled: true,
    vibrateEnabled: true,
    musicPlayer: { ...DEFAULT_MUSIC_PLAYER_SETTINGS },
    updatedAt: now,
  };
}

export function createDefaultSubjects(now = Date.now()): Subject[] {
  return [
    { id: 'math', name: '高数与专业课', color: '#0284c7', icon: 'Calculator', sortOrder: 1, createdAt: now, updatedAt: now },
    { id: 'english', name: '英语备考', color: '#0891b2', icon: 'Languages', sortOrder: 2, createdAt: now, updatedAt: now },
    { id: 'exam', name: '考试冲刺', color: '#4f46e5', icon: 'GraduationCap', sortOrder: 3, createdAt: now, updatedAt: now },
    { id: 'coding', name: '编程与实践', color: '#059669', icon: 'Code2', sortOrder: 4, createdAt: now, updatedAt: now },
    { id: 'reading', name: '阅读与复盘', color: '#d97706', icon: 'BookOpen', sortOrder: 5, createdAt: now, updatedAt: now },
    { id: 'other', name: '不分类', color: '#64748b', icon: 'Layers', sortOrder: 99, isDefault: true, createdAt: now, updatedAt: now },
  ];
}

export function createEmptyWorkbenchData(now = Date.now()): {
  settings: AppSettings;
  subjects: Subject[];
  tasks: StudyTask[];
  notes: NoteItem[];
  checkins: CheckinRecord[];
  sessions: FocusSession[];
} {
  return {
    settings: createDefaultSettings(now),
    subjects: createDefaultSubjects(now),
    tasks: [],
    notes: [],
    checkins: [],
    sessions: [],
  };
}

const LEGACY_SEED_TASK_IDS = new Set(['task-seed-1', 'task-seed-2', 'task-seed-3']);
const LEGACY_SEED_NOTE_IDS = new Set(['note-seed-1', 'note-seed-2']);
const LEGACY_SEED_SESSION_ID_RE = /^sess-seed-\d+$/;
const LEGACY_SEED_CHECKIN_REFLECTION_RE = /^完成 \d+ 分钟有效学习$/;

export function findLegacySeedKeysToDelete(data: {
  tasks: StudyTask[];
  notes: NoteItem[];
  sessions: FocusSession[];
  checkins: CheckinRecord[];
}): {
  taskIds: string[];
  noteIds: string[];
  sessionIds: string[];
  checkinDateKeys: string[];
} {
  const taskIds = data.tasks.filter((t) => LEGACY_SEED_TASK_IDS.has(t.id)).map((t) => t.id);
  const noteIds = data.notes.filter((n) => LEGACY_SEED_NOTE_IDS.has(n.id)).map((n) => n.id);
  const sessionIds: string[] = [];
  const seedSessionTsByDate = new Map<string, number>();

  for (const s of data.sessions) {
    if (LEGACY_SEED_SESSION_ID_RE.test(s.id)) {
      sessionIds.push(s.id);
      seedSessionTsByDate.set(s.dateKey, s.createdAt);
    }
  }

  const checkinDateKeys = data.checkins
    .filter((c) => {
      const expectedTs = seedSessionTsByDate.get(c.dateKey);
      return (
        expectedTs !== undefined &&
        c.createdAt === expectedTs &&
        c.updatedAt === expectedTs &&
        LEGACY_SEED_CHECKIN_REFLECTION_RE.test(c.reflection)
      );
    })
    .map((c) => c.dateKey);

  return { taskIds, noteIds, sessionIds, checkinDateKeys };
}
