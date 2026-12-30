import type {
  AppSettings,
  CheckinRecord,
  DashboardCardConfig,
  FocusSession,
  NoteItem,
  StudyTask,
  Subject,
} from '../types/models';
import { addDaysToKey, getLocalDateKey } from '../utils/dateStats';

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
    schemaVersion: 1,
    theme: 'system',
    accentColor: 'sky',
    enabledModules: ['focus', 'todos', 'notes', 'checkin'],
    dashboard: {
      showKpi: true,
      cards: DEFAULT_DASHBOARD_CARDS.map((card) => ({ ...card })),
    },
    focusScreen: {
      sceneId: 'study-snow',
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

export function createSeedData(now = Date.now()): {
  settings: AppSettings;
  subjects: Subject[];
  tasks: StudyTask[];
  notes: NoteItem[];
  checkins: CheckinRecord[];
  sessions: FocusSession[];
} {
  const today = getLocalDateKey(new Date(now));
  const settings = createDefaultSettings(now);
  const subjects = createDefaultSubjects(now);

  const tasks: StudyTask[] = [
    {
      id: 'task-seed-1',
      title: '完成线代特征值习题 10 道',
      subjectId: 'math',
      dateKey: today,
      estimatedMinutes: 45,
      priority: 'high',
      completed: false,
      repeatDaily: false,
      subtasks: [
        { id: 'st-1', title: '复习相似对角化判定定理', done: true },
        { id: 'st-2', title: '独立演算前 5 道计算题', done: false },
        { id: 'st-3', title: '整理错题至双链笔记', done: false },
      ],
      sortOrder: 1,
      createdAt: now - 3600_000,
      updatedAt: now - 1800_000,
    },
    {
      id: 'task-seed-2',
      title: '精读英语阅读真题 2 篇',
      subjectId: 'english',
      dateKey: today,
      estimatedMinutes: 35,
      priority: 'medium',
      completed: false,
      repeatDaily: true,
      subtasks: [
        { id: 'st-4', title: '限时做题并标出长难句', done: false },
        { id: 'st-5', title: '生词录入词典白名单', done: false },
      ],
      sortOrder: 2,
      createdAt: now - 3000_000,
      updatedAt: now - 1200_000,
    },
    {
      id: 'task-seed-3',
      title: '晚间 15 分钟复盘与打卡',
      subjectId: 'reading',
      dateKey: today,
      estimatedMinutes: 15,
      priority: 'low',
      completed: true,
      completedAt: now - 900_000,
      repeatDaily: true,
      subtasks: [],
      sortOrder: 3,
      createdAt: now - 7200_000,
      updatedAt: now - 900_000,
    },
  ];

  const notes: NoteItem[] = [
    {
      id: 'note-seed-1',
      title: '本周学习计划',
      folder: '计划',
      tags: ['总览', '习惯'],
      pinned: true,
      content: `# 本周学习计划

围绕主线科目稳住每日节奏，开启沉浸自习室时配合 [[防分心与锁机策略]] 使用。

## 今日重点
- [x] 整理线性代数章节框架
- [ ] 完成特征值专项练习
- [ ] 英语真题长难句精析

## 节奏安排
1. 上午 2 轮 45 分钟深度倒计时
2. 下午 3 轮 25 分钟番茄钟交替休息
3. 晚间用 15 分钟记录打卡与复盘

> 少一次无意识切屏，就多留一段完整思考时间。`,
      createdAt: now - 86400_000 * 2,
      updatedAt: now - 1800_000,
    },
    {
      id: 'note-seed-2',
      title: '防分心与锁机策略',
      folder: '方法论',
      tags: ['专注', '工作流'],
      pinned: false,
      content: `# 防分心与锁机策略

返回总览：[[本周学习计划]]

## 三级专注配置
- **日常轻量任务**：使用番茄钟与严格切屏提示，保留 15 秒宽限。
- **高难度刷题**：开启强制锁机并选用每次随机 6 位口令。
- **查词与看讲义**：提前在允许应用白名单加入词典与文档软件。

## 执行清单
- [x] 配置自定义锁屏激励语
- [x] 选择常用学习白名单应用
- [ ] 睡前检查明日 3 件核心待办

\`\`\`text
提示：平板横屏使用时，进入强制锁机后若拉起分屏会被自动拦截。
\`\`\``,
      createdAt: now - 86400_000,
      updatedAt: now - 3600_000,
    },
  ];

  const patternMin = [0, 35, 50, 25, 80, 45, 0, 65, 90, 40, 75, 110, 55, 25];
  const checkins: CheckinRecord[] = [];
  const sessions: FocusSession[] = [];

  for (let i = 13; i >= 0; i--) {
    const dayKey = addDaysToKey(today, -i);
    const mins = patternMin[13 - i];
    if (mins <= 0) continue;
    const baseMs = now - i * 86400_000;
    sessions.push({
      id: `sess-seed-${i}`,
      taskTitleSnapshot: i % 2 === 0 ? '高数与专业课专注' : '英语阅读精练',
      subjectId: i % 2 === 0 ? 'math' : 'english',
      dateKey: dayKey,
      mode: i % 3 === 0 ? 'countdown' : 'pomodoro',
      targetDurationSec: mins * 60,
      effectiveDurationSec: mins * 60,
      startedAt: baseMs - mins * 60_000,
      endedAt: baseMs,
      pausedTotalSec: 0,
      strictMode: true,
      forceLock: i % 4 === 0,
      distractionCount: i % 5 === 0 ? 1 : 0,
      distractionTotalSec: i % 5 === 0 ? 18 : 0,
      status: 'completed',
      createdAt: baseMs,
    });
    if (i > 0) {
      checkins.push({
        dateKey: dayKey,
        mood: i % 3 === 0 ? 'happy' : i % 2 === 0 ? 'focused' : 'calm',
        reflection: `完成 ${mins} 分钟有效学习`,
        createdAt: baseMs,
        updatedAt: baseMs,
      });
    }
  }

  return { settings, subjects, tasks, notes, checkins, sessions };
}
