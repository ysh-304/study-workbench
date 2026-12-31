import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bold,
  CheckSquare,
  Code2,
  Heading2,
  Link2,
  Pin,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { EditableCardGrid } from '../../components/common/EditableCardGrid';
import { useStudyData, useToastActions, useUiNav } from '../../context/WorkbenchContext';
import type { NoteItem } from '../../types/models';
import {
  buildBacklinksMap,
  extractWikiLinks,
  parseMarkdown,
  toggleTaskCheckboxInMarkdown,
} from '../../utils/markdown';
import { MarkdownPreview } from './MarkdownPreview';
import { NoteLinksFooter } from './NoteLinksFooter';

export function NotesView() {
  const { notes, saveNote, deleteNote, openOrCreateNoteByTitle } = useStudyData();
  const { selectedNoteId, setSelectedNoteId } = useUiNav();
  const { pushToast } = useToastActions();

  const [query, setQuery] = useState('');
  const [viewMode, setViewMode] = useState<'split' | 'edit' | 'read'>('split');

  const selectedNote = useMemo(
    () => notes.find((n) => n.id === selectedNoteId) ?? notes[0] ?? null,
    [notes, selectedNoteId],
  );

  const [draftTitle, setDraftTitle] = useState(selectedNote?.title ?? '');
  const [draftFolder, setDraftFolder] = useState(selectedNote?.folder ?? '收集箱');
  const [draftContent, setDraftContent] = useState(selectedNote?.content ?? '');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const listCardRef = useRef<HTMLElement | null>(null);
  const editorCardRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setDraftTitle(selectedNote?.title ?? '');
    setDraftFolder(selectedNote?.folder ?? '收集箱');
    setDraftContent(selectedNote?.content ?? '');
  }, [selectedNote?.id]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  const scheduleSave = (next: NoteItem) => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void saveNote(next);
    }, 320);
  };

  const handleFieldChange = (patch: Partial<Pick<NoteItem, 'title' | 'folder' | 'content'>>) => {
    if (!selectedNote) return;
    const title = patch.title ?? draftTitle;
    const folder = patch.folder ?? draftFolder;
    const content = patch.content ?? draftContent;
    if (patch.title !== undefined) setDraftTitle(title);
    if (patch.folder !== undefined) setDraftFolder(folder);
    if (patch.content !== undefined) setDraftContent(content);
    scheduleSave({
      ...selectedNote,
      title: title.trim() || '未命名笔记',
      folder: folder.trim() || '收集箱',
      content,
      updatedAt: Date.now(),
    });
  };

  const filteredNotes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.folder.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q),
    );
  }, [notes, query]);

  const backlinksMap = useMemo(() => buildBacklinksMap(notes), [notes]);
  const outline = useMemo(() => parseMarkdown(draftContent).outline, [draftContent]);
  const outLinks = useMemo(() => extractWikiLinks(draftContent), [draftContent]);
  const backlinks = selectedNote ? backlinksMap.get(selectedNote.id) ?? [] : [];

  const scrollToEditorOnCompact = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      editorCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const scrollToListOnCompact = () => {
    listCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleCreateNote = async () => {
    const now = Date.now();
    const created: NoteItem = {
      id: `note-${now.toString(36)}`,
      title: `新笔记 ${notes.length + 1}`,
      folder: '收集箱',
      tags: [],
      content: `# 新笔记 ${notes.length + 1}\n\n`,
      createdAt: now,
      updatedAt: now,
    };
    await saveNote(created);
    setSelectedNoteId(created.id);
    pushToast('已创建笔记', 'success');
    window.requestAnimationFrame(scrollToEditorOnCompact);
  };

  const insertSnippet = (snippet: string) => {
    const el = textareaRef.current;
    if (!el) {
      handleFieldChange({ content: draftContent + snippet });
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const next = draftContent.slice(0, start) + snippet + draftContent.slice(end);
    handleFieldChange({ content: next });
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + snippet.length, start + snippet.length);
    });
  };

  return (
    <EditableCardGrid
      pageId="notes"
      items={[
        {
          id: 'notes:list',
          title: '笔记目录列表',
          render: () => (
            <aside
              ref={listCardRef}
              className="wb-card flex h-full min-h-0 flex-col gap-3 overflow-hidden p-3.5"
            >
              <div className="flex shrink-0 items-center gap-2">
                <div className="relative flex-1">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-txt-muted"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="搜笔记…"
                    className="wb-input h-9 pl-8 text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void handleCreateNote()}
                  aria-label="新建笔记"
                  className="wb-btn wb-btn-primary h-9 w-9 shrink-0 p-0"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="wb-scroller min-h-0 flex-1 space-y-1.5 overflow-y-auto">
                {filteredNotes.length === 0 ? (
                  <div className="py-8 text-center text-xs text-txt-muted">
                    {query.trim() ? '无匹配笔记' : '暂无笔记，点右上角 + 新建'}
                  </div>
                ) : (
                  filteredNotes.map((note) => {
                    const active = note.id === selectedNote?.id;
                    return (
                      <button
                        key={note.id}
                        type="button"
                        onClick={() => {
                          setSelectedNoteId(note.id);
                          scrollToEditorOnCompact();
                        }}
                        className={`w-full rounded-xl border px-3 py-2.5 text-left transition ${
                          active
                            ? 'border-accent bg-accent-soft/70 text-accent'
                            : 'border-transparent bg-elevated/60 text-txt hover:bg-hover'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-semibold">{note.title}</span>
                          {note.pinned && <Pin className="h-3 w-3 shrink-0" aria-hidden="true" />}
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[11px] text-txt-muted">
                          <span>{note.folder}</span>
                          <span className="tabular-nums">
                            {new Date(note.updatedAt).toLocaleDateString('zh-CN')}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </aside>
          ),
        },
        {
          id: 'notes:editor',
          title: '双链 Markdown 编辑与预览',
          render: () => (
            <section
              ref={editorCardRef}
              className="wb-card flex h-full min-h-0 flex-col gap-3 overflow-hidden p-4"
            >
              {!selectedNote ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center text-sm text-txt-muted">
                  <span>暂无笔记，点击下方按钮开始记录</span>
                  <button
                    type="button"
                    onClick={() => void handleCreateNote()}
                    className="wb-btn wb-btn-primary h-9 px-4 text-xs"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>新建笔记</span>
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border-subtle pb-3">
                    <button
                      type="button"
                      onClick={scrollToListOnCompact}
                      aria-label="滚动至笔记列表"
                      className="wb-btn wb-btn-ghost h-9 w-9 p-0 md:hidden"
                    >
                      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    </button>

                    <input
                      type="text"
                      value={draftTitle}
                      onChange={(e) => handleFieldChange({ title: e.target.value })}
                      placeholder="笔记标题"
                      className="min-w-[140px] flex-1 bg-transparent text-base font-bold text-txt outline-none"
                    />

                    <div className="flex shrink-0 items-center gap-1.5">
                      <input
                        type="text"
                        value={draftFolder}
                        onChange={(e) => handleFieldChange({ folder: e.target.value })}
                        aria-label="笔记分类"
                        className="h-8 w-20 rounded-lg border border-border-subtle bg-elevated px-2 text-xs text-txt outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void saveNote({
                            ...selectedNote,
                            pinned: !selectedNote.pinned,
                            updatedAt: Date.now(),
                          })
                        }
                        aria-label={selectedNote.pinned ? '取消置顶' : '置顶笔记'}
                        className={`wb-btn wb-btn-ghost h-8 w-8 p-0 ${
                          selectedNote.pinned ? 'text-accent' : ''
                        }`}
                      >
                        <Pin className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteNote(selectedNote.id)}
                        aria-label="删除笔记"
                        className="wb-btn wb-btn-ghost h-8 w-8 p-0 text-rose-500"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="wb-scroller flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
                    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1">
                        {[
                          { label: '标题', icon: Heading2, snip: '\n## 小标题\n' },
                          { label: '加粗', icon: Bold, snip: '**重点**' },
                          { label: '清单', icon: CheckSquare, snip: '\n- [ ] 待完成事项\n' },
                          { label: '代码', icon: Code2, snip: '\n```text\n内容\n```\n' },
                          { label: '双链', icon: Link2, snip: '[[笔记标题]]' },
                        ].map((tool) => {
                          const Icon = tool.icon;
                          return (
                            <button
                              key={tool.label}
                              type="button"
                              onClick={() => insertSnippet(tool.snip)}
                              className="wb-btn wb-btn-outline h-8 px-2.5 text-xs"
                            >
                              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{tool.label}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="inline-flex rounded-xl bg-elevated p-0.5 text-xs">
                        {(
                          [
                            ['edit', '编辑'],
                            ['split', '分屏'],
                            ['read', '预览'],
                          ] as const
                        ).map(([k, label]) => (
                          <button
                            key={k}
                            type="button"
                            onClick={() => setViewMode(k)}
                            className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                              viewMode === k ? 'bg-card text-accent shadow-sm' : 'text-txt-secondary'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div
                      className={`grid min-h-[220px] flex-1 gap-3 ${
                        viewMode === 'split' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
                      }`}
                    >
                      {(viewMode === 'edit' || viewMode === 'split') && (
                        <textarea
                          ref={textareaRef}
                          value={draftContent}
                          onChange={(e) => handleFieldChange({ content: e.target.value })}
                          placeholder="支持 Markdown 与 [[双链]]…"
                          className="wb-scroller min-h-[200px] h-full w-full resize-none rounded-2xl border border-border-subtle bg-elevated/60 p-4 font-mono text-sm leading-7 text-txt outline-none focus:border-accent"
                        />
                      )}

                      {(viewMode === 'read' || viewMode === 'split') && (
                        <div className="wb-scroller min-h-[200px] overflow-y-auto rounded-2xl border border-border-subtle bg-elevated/35 p-4">
                          <MarkdownPreview
                            content={draftContent}
                            onWikiLinkClick={(target) => void openOrCreateNoteByTitle(target)}
                            onToggleTask={(lineIdx) => {
                              const next = toggleTaskCheckboxInMarkdown(draftContent, lineIdx);
                              handleFieldChange({ content: next });
                            }}
                          />
                        </div>
                      )}
                    </div>

                    <NoteLinksFooter
                      outline={outline}
                      outLinks={outLinks}
                      backlinks={backlinks}
                      onOpenWikiLink={(target) => void openOrCreateNoteByTitle(target)}
                      onSelectNote={(id) => setSelectedNoteId(id)}
                    />
                  </div>
                </>
              )}
            </section>
          ),
        },
      ]}
    />
  );
}
