import { ArrowRight, CheckCircle2, Circle, FileText, Play, Plus } from 'lucide-react';
import type { NoteItem, StudyTask, Subject } from '../../types/models';
import { SubjectBadge } from '../../components/common/SubjectBadge';

interface DashboardTodosListProps {
  todayTasks: StudyTask[];
  subjectMap: Map<string, Subject>;
  quickTask: string;
  onQuickTaskChange: (value: string) => void;
  onQuickAdd: () => void;
  onToggleComplete: (task: StudyTask) => void;
  onStartFocus: (taskId: string) => void;
}

/** 首页今日待办列表（编辑态与正常态共享复用） */
export function DashboardTodosList({
  todayTasks,
  subjectMap,
  quickTask,
  onQuickTaskChange,
  onQuickAdd,
  onToggleComplete,
  onStartFocus,
}: DashboardTodosListProps) {
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex gap-2">
        <input
          type="text"
          value={quickTask}
          onChange={(e) => onQuickTaskChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onQuickAdd();
          }}
          placeholder="新增一条今日待办…"
          className="wb-input h-9 py-1.5 text-xs"
        />
        <button
          type="button"
          onClick={onQuickAdd}
          aria-label="添加待办"
          className="wb-btn wb-btn-primary h-9 w-9 shrink-0 rounded-xl p-0"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="wb-scroller min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-0.5">
        {todayTasks.length === 0 ? (
          <div className="flex h-full min-h-[120px] flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border-subtle bg-elevated/35 text-center text-xs text-txt-muted">
            <span>暂无今日待办</span>
            <span className="text-[11px] opacity-80">在上方输入标题即可快速添加</span>
          </div>
        ) : (
          todayTasks.slice(0, 8).map((task) => (
            <div
              key={task.id}
              className="flex items-center gap-2.5 rounded-xl border border-border-subtle bg-elevated/50 px-3 py-2 transition hover:bg-elevated/80"
            >
              <button
                type="button"
                onClick={() => onToggleComplete(task)}
                aria-label={task.completed ? '设为未完成' : '设为已完成'}
                className="shrink-0 text-accent"
              >
                {task.completed ? (
                  <CheckCircle2 className="h-[18px] w-[18px]" aria-hidden="true" />
                ) : (
                  <Circle className="h-[18px] w-[18px] text-txt-muted" aria-hidden="true" />
                )}
              </button>
              <div className="min-w-0 flex-1">
                <div
                  className={`truncate text-sm font-medium ${
                    task.completed ? 'text-txt-muted line-through' : 'text-txt'
                  }`}
                >
                  {task.title}
                </div>
                <div className="mt-0.5 flex items-center gap-1.5">
                  <SubjectBadge subject={subjectMap.get(task.subjectId)} />
                  <span className="whitespace-nowrap text-[11px] text-txt-muted tabular-nums">
                    {task.estimatedMinutes} 分钟
                  </span>
                </div>
              </div>
              {!task.completed && (
                <button
                  type="button"
                  onClick={() => onStartFocus(task.id)}
                  aria-label={`开始专注${task.title}`}
                  className="wb-btn wb-btn-ghost h-8 w-8 shrink-0 p-0 text-accent"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

interface DashboardNotesListProps {
  notes: NoteItem[];
  onOpenNotesModule: () => void;
  onOpenNote: (noteId: string) => void;
}

/** 首页最近笔记列表（编辑态与正常态共享复用） */
export function DashboardNotesList({
  notes,
  onOpenNotesModule,
  onOpenNote,
}: DashboardNotesListProps) {
  return (
    <div className="wb-scroller flex h-full min-h-0 flex-col gap-2 overflow-y-auto pr-0.5">
      {notes.length === 0 ? (
        <div className="flex h-full min-h-[110px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border-subtle bg-elevated/35 text-center text-xs text-txt-muted">
          <span>暂无笔记</span>
          <button
            type="button"
            onClick={onOpenNotesModule}
            className="wb-btn wb-btn-outline h-7 px-3 text-xs"
          >
            去记录
          </button>
        </div>
      ) : (
        notes.slice(0, 6).map((note) => (
          <button
            key={note.id}
            type="button"
            onClick={() => onOpenNote(note.id)}
            className="flex items-start gap-2.5 rounded-xl border border-border-subtle bg-elevated/50 px-3 py-2.5 text-left transition hover:bg-hover"
          >
            <FileText
              className="mt-0.5 h-4 w-4 shrink-0 text-violet-500 dark:text-violet-400"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-txt">{note.title}</div>
              <div className="mt-0.5 flex items-center gap-2 text-xs text-txt-muted">
                <span>{note.folder}</span>
                {note.tags.length > 0 && <span>#{note.tags[0]}</span>}
              </div>
            </div>
            <ArrowRight className="mt-1 h-3.5 w-3.5 shrink-0 text-txt-muted" aria-hidden="true" />
          </button>
        ))
      )}
    </div>
  );
}
