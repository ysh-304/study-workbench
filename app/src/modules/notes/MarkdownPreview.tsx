import type { ReactNode } from 'react';
import { parseMarkdown, type InlineToken } from '../../utils/markdown';

interface MarkdownPreviewProps {
  content: string;
  onWikiLinkClick: (title: string) => void;
  onToggleTask: (lineIndex: number) => void;
}

function renderInline(
  tokens: InlineToken[],
  onWikiLinkClick: (title: string) => void,
): ReactNode[] {
  return tokens.map((tok, idx) => {
    if (tok.type === 'bold') return <strong key={idx} className="font-bold text-txt">{tok.value}</strong>;
    if (tok.type === 'italic') return <em key={idx} className="italic">{tok.value}</em>;
    if (tok.type === 'strike') return <del key={idx} className="text-txt-muted line-through">{tok.value}</del>;
    if (tok.type === 'code') {
      return (
        <code
          key={idx}
          className="rounded-md bg-elevated px-1.5 py-0.5 font-mono text-[0.85em] text-accent"
        >
          {tok.value}
        </code>
      );
    }
    if (tok.type === 'wikilink') {
      return (
        <button
          key={idx}
          type="button"
          onClick={() => onWikiLinkClick(tok.target)}
          className="inline rounded-md bg-accent-soft px-1.5 py-0.5 font-medium text-accent hover:underline"
        >
          [[{tok.target}]]
        </button>
      );
    }
    if (tok.type === 'link') {
      return (
        <a
          key={idx}
          href={tok.url}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-accent underline underline-offset-2"
        >
          {tok.label}
        </a>
      );
    }
    return <span key={idx}>{tok.value}</span>;
  });
}

export function MarkdownPreview({ content, onWikiLinkClick, onToggleTask }: MarkdownPreviewProps) {
  const { blocks } = parseMarkdown(content);

  if (blocks.length === 0) {
    return <div className="py-10 text-center text-sm text-txt-muted">暂无内容</div>;
  }

  return (
    <div className="space-y-3 text-sm leading-7 text-txt-secondary">
      {blocks.map((block, idx) => {
        if (block.type === 'heading') {
          const cls =
            block.level === 1
              ? 'text-xl font-bold text-txt pt-1'
              : block.level === 2
                ? 'text-lg font-bold text-txt pt-2'
                : 'text-base font-semibold text-txt pt-1';
          return (
            <div key={idx} id={block.slug} className={cls}>
              {block.text}
            </div>
          );
        }
        if (block.type === 'paragraph') {
          return <p key={idx}>{renderInline(block.tokens, onWikiLinkClick)}</p>;
        }
        if (block.type === 'quote') {
          return (
            <blockquote
              key={idx}
              className="rounded-r-xl border-l-4 border-accent bg-accent-soft/45 px-4 py-2 text-txt-secondary"
            >
              {renderInline(block.tokens, onWikiLinkClick)}
            </blockquote>
          );
        }
        if (block.type === 'code') {
          return (
            <pre
              key={idx}
              className="wb-scroller overflow-x-auto whitespace-pre-wrap break-words rounded-2xl border border-border-subtle bg-slate-950 px-4 py-3 text-xs leading-6 text-slate-100"
            >
              <code>{block.code}</code>
            </pre>
          );
        }
        if (block.type === 'hr') {
          return <hr key={idx} className="border-border-subtle" />;
        }
        if (block.type === 'ul') {
          return (
            <ul key={idx} className="list-disc space-y-1 pl-5">
              {block.items.map((item, i) => (
                <li key={i}>{renderInline(item, onWikiLinkClick)}</li>
              ))}
            </ul>
          );
        }
        if (block.type === 'ol') {
          return (
            <ol key={idx} className="list-decimal space-y-1 pl-5">
              {block.items.map((item, i) => (
                <li key={i}>{renderInline(item, onWikiLinkClick)}</li>
              ))}
            </ol>
          );
        }
        return (
          <div key={idx} className="space-y-1.5">
            {block.items.map((item) => (
              <label
                key={item.lineIndex}
                className="flex cursor-pointer items-start gap-2.5 rounded-xl px-2 py-1 hover:bg-hover/60"
              >
                <input
                  type="checkbox"
                  checked={item.checked}
                  onChange={() => onToggleTask(item.lineIndex)}
                  className="mt-1.5 h-4 w-4 shrink-0"
                />
                <span className={item.checked ? 'text-txt-muted line-through' : 'text-txt'}>
                  {renderInline(item.tokens, onWikiLinkClick)}
                </span>
              </label>
            ))}
          </div>
        );
      })}
    </div>
  );
}
