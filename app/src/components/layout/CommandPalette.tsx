import { useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  FileText,
  Maximize2,
  Moon,
  Play,
  Search,
  Sun,
} from 'lucide-react';
import { getModuleById, getOrderedEnabledModules } from '../../core/moduleRegistry';
import { useStudyData, useThemeWallpaper, useUiNav } from '../../context/WorkbenchContext';
import { ModalDialog } from '../common/ModalDialog';

interface PaletteAction {
  id: string;
  group: string;
  label: string;
  meta?: string;
  icon: typeof Search;
  onRun: () => void;
}

export function CommandPalette() {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    setActiveModule,
    setIsImmersive,
    setSelectedNoteId,
  } = useUiNav();
  const { settings, effectiveTheme, updateSettings } = useThemeWallpaper();
  const { notes, tasks, startFocusForTask } = useStudyData();

  const [query, setQuery] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(!commandPaletteOpen);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commandPaletteOpen, setCommandPaletteOpen]);

  useEffect(() => {
    if (commandPaletteOpen) setQuery('');
  }, [commandPaletteOpen]);

  const actions = useMemo<PaletteAction[]>(() => {
    const list: PaletteAction[] = [];

    const navModules = [
      getModuleById('dashboard'),
      ...getOrderedEnabledModules(settings.enabledModules),
      getModuleById('settings'),
    ];
    for (const m of navModules) {
      list.push({
        id: `nav:${m.id}`,
        group: '导航',
        label: `前往${m.label}`,
        icon: m.icon,
        onRun: () => setActiveModule(m.id),
      });
    }

    list.push({
      id: 'cmd:immersive',
      group: '快捷操作',
      label: '进入全屏沉浸自习室',
      icon: Maximize2,
      onRun: () => {
        setActiveModule('focus');
        setIsImmersive(true);
      },
    });
    list.push({
      id: 'cmd:theme',
      group: '快捷操作',
      label: effectiveTheme === 'dark' ? '切换为浅色主题' : '切换为深色主题',
      icon: effectiveTheme === 'dark' ? Sun : Moon,
      onRun: () => void updateSettings({ theme: effectiveTheme === 'dark' ? 'light' : 'dark' }),
    });

    for (const n of notes.slice(0, 12)) {
      list.push({
        id: `note:${n.id}`,
        group: '笔记',
        label: n.title,
        meta: n.folder,
        icon: FileText,
        onRun: () => {
          setSelectedNoteId(n.id);
          setActiveModule('notes');
        },
      });
    }

    for (const t of tasks.filter((x) => !x.completed).slice(0, 10)) {
      list.push({
        id: `task:${t.id}`,
        group: '待办',
        label: t.title,
        meta: `${t.estimatedMinutes} 分钟`,
        icon: CheckSquare,
        onRun: () => startFocusForTask(t.id),
      });
    }

    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        (item.meta ?? '').toLowerCase().includes(q),
    );
  }, [
    effectiveTheme,
    notes,
    query,
    setActiveModule,
    setIsImmersive,
    setSelectedNoteId,
    settings.enabledModules,
    startFocusForTask,
    tasks,
    updateSettings,
  ]);

  return (
    <ModalDialog
      open={commandPaletteOpen}
      onClose={() => setCommandPaletteOpen(false)}
      title="全局检索"
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-3">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-txt-muted"
            aria-hidden="true"
          />
          <input
            type="search"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索模块、笔记或待办…"
            className="wb-input pl-10"
          />
        </div>

        <div className="max-h-80 space-y-1 overflow-y-auto wb-scroller">
          {actions.length === 0 ? (
            <div className="py-10 text-center text-sm text-txt-muted">未找到匹配项</div>
          ) : (
            actions.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setCommandPaletteOpen(false);
                    item.onRun();
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition hover:bg-hover"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-elevated text-txt-secondary">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium text-txt">{item.label}</span>
                  {item.meta ? (
                    <span className="shrink-0 text-xs text-txt-muted">{item.meta}</span>
                  ) : item.group === '待办' ? (
                    <Play className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
                  ) : (
                    <span className="shrink-0 text-xs text-txt-muted">{item.group}</span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </ModalDialog>
  );
}
