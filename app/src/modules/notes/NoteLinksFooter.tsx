import type { OutlineEntry } from '../../utils/markdown';

interface NoteLinksFooterProps {
  outline: OutlineEntry[];
  outLinks: string[];
  backlinks: Array<{ id: string; title: string }>;
  onOpenWikiLink: (target: string) => void;
  onSelectNote: (noteId: string) => void;
}

/** 笔记编辑器底部：大纲、出链与反链卡片 */
export function NoteLinksFooter({
  outline,
  outLinks,
  backlinks,
  onOpenWikiLink,
  onSelectNote,
}: NoteLinksFooterProps) {
  return (
    <div className="grid shrink-0 grid-cols-1 gap-3 border-t border-border-subtle pt-3 text-xs sm:grid-cols-3">
      <div className="rounded-xl bg-elevated/60 p-3">
        <div className="mb-1.5 font-bold text-txt-secondary">大纲 · {outline.length}</div>
        {outline.length === 0 ? (
          <div className="text-txt-muted">无标题</div>
        ) : (
          <div className="space-y-1">
            {outline.map((entry) => (
              <div
                key={entry.slug}
                style={{ paddingLeft: `${(entry.level - 1) * 10}px` }}
                className="truncate text-txt-secondary"
              >
                {entry.text}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-xl bg-elevated/60 p-3">
        <div className="mb-1.5 font-bold text-txt-secondary">出链 · {outLinks.length}</div>
        {outLinks.length === 0 ? (
          <div className="text-txt-muted">无出链</div>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {outLinks.map((target) => (
              <button
                key={target}
                type="button"
                onClick={() => onOpenWikiLink(target)}
                className="rounded-md bg-accent-soft px-2 py-0.5 font-medium text-accent hover:underline"
              >
                {target}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-xl bg-elevated/60 p-3">
        <div className="mb-1.5 font-bold text-txt-secondary">反链 · {backlinks.length}</div>
        {backlinks.length === 0 ? (
          <div className="text-txt-muted">无反链</div>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {backlinks.map((src) => (
              <button
                key={src.id}
                type="button"
                onClick={() => onSelectNote(src.id)}
                className="rounded-md border border-border-subtle bg-card px-2 py-0.5 font-medium text-txt hover:border-accent"
              >
                {src.title}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
