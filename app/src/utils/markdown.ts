export type InlineToken =
  | { type: 'text'; value: string }
  | { type: 'bold'; value: string }
  | { type: 'italic'; value: string }
  | { type: 'strike'; value: string }
  | { type: 'code'; value: string }
  | { type: 'wikilink'; target: string }
  | { type: 'link'; label: string; url: string };

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; text: string; slug: string }
  | { type: 'paragraph'; tokens: InlineToken[] }
  | { type: 'quote'; tokens: InlineToken[] }
  | { type: 'code'; lang: string; code: string }
  | { type: 'hr' }
  | { type: 'ul'; items: InlineToken[][] }
  | { type: 'ol'; items: InlineToken[][] }
  | { type: 'task'; items: Array<{ lineIndex: number; checked: boolean; tokens: InlineToken[] }> };

export interface OutlineEntry {
  level: 1 | 2 | 3 | 4;
  text: string;
  slug: string;
}

export function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function parseInlineTokens(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  const pattern = /(\[\[[^\[\]\n]+?\]\]|\[[^\]\n]+\]\([^\s)]+\)|`[^`\n]+`|\*\*[^*\n]+\*\*|~~[^~\n]+~~|\*[^*\n]+\*)/g;
  let lastIndex = 0;

  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > lastIndex) {
      tokens.push({ type: 'text', value: text.slice(lastIndex, index) });
    }
    const raw = match[0];
    if (raw.startsWith('[[') && raw.endsWith(']]')) {
      const target = raw.slice(2, -2).trim();
      if (target) {
        tokens.push({ type: 'wikilink', target });
      } else {
        tokens.push({ type: 'text', value: raw });
      }
    } else if (raw.startsWith('[')) {
      const split = raw.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (split && isSafeHttpUrl(split[2])) {
        tokens.push({ type: 'link', label: split[1], url: split[2].trim() });
      } else {
        tokens.push({ type: 'text', value: split ? split[1] : raw });
      }
    } else if (raw.startsWith('`')) {
      tokens.push({ type: 'code', value: raw.slice(1, -1) });
    } else if (raw.startsWith('**')) {
      tokens.push({ type: 'bold', value: raw.slice(2, -2) });
    } else if (raw.startsWith('~~')) {
      tokens.push({ type: 'strike', value: raw.slice(2, -2) });
    } else if (raw.startsWith('*')) {
      tokens.push({ type: 'italic', value: raw.slice(1, -1) });
    } else {
      tokens.push({ type: 'text', value: raw });
    }
    lastIndex = index + raw.length;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: 'text', value: text.slice(lastIndex) });
  }
  return tokens;
}

function makeSlug(text: string, idx: number): string {
  const base = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');
  return base ? `${base}-${idx}` : `sec-${idx}`;
}

export function parseMarkdown(source: string): {
  blocks: MarkdownBlock[];
  outline: OutlineEntry[];
} {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  const outline: OutlineEntry[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        buf.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push({ type: 'code', lang, code: buf.join('\n') });
      continue;
    }

    if (/^([-*_])\1{2,}$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4;
      const text = headingMatch[2].trim();
      const slug = makeSlug(text, outline.length + 1);
      outline.push({ level, text, slug });
      blocks.push({ type: 'heading', level, text, slug });
      i++;
      continue;
    }

    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({ type: 'quote', tokens: parseInlineTokens(quoteLines.join(' ')) });
      continue;
    }

    if (/^[-*]\s+\[[ xX]\]\s+/.test(trimmed)) {
      const items: Array<{ lineIndex: number; checked: boolean; tokens: InlineToken[] }> = [];
      while (i < lines.length) {
        const m = lines[i].trim().match(/^[-*]\s+\[([ xX])\]\s+(.+)$/);
        if (!m) break;
        items.push({
          lineIndex: i,
          checked: m[1].toLowerCase() === 'x',
          tokens: parseInlineTokens(m[2]),
        });
        i++;
      }
      blocks.push({ type: 'task', items });
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: InlineToken[][] = [];
      while (i < lines.length) {
        const m = lines[i].trim().match(/^[-*]\s+(.+)$/);
        if (!m || /^\[[ xX]\]\s+/.test(m[1])) break;
        items.push(parseInlineTokens(m[1]));
        i++;
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: InlineToken[][] = [];
      while (i < lines.length) {
        const m = lines[i].trim().match(/^\d+\.\s+(.+)$/);
        if (!m) break;
        items.push(parseInlineTokens(m[1]));
        i++;
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    const paraLines: string[] = [trimmed];
    i++;
    while (i < lines.length) {
      const next = lines[i].trim();
      if (
        !next ||
        next.startsWith('```') ||
        next.startsWith('>') ||
        /^#{1,4}\s+/.test(next) ||
        /^[-*]\s+/.test(next) ||
        /^\d+\.\s+/.test(next) ||
        /^([-*_])\1{2,}$/.test(next)
      ) {
        break;
      }
      paraLines.push(next);
      i++;
    }
    blocks.push({ type: 'paragraph', tokens: parseInlineTokens(paraLines.join(' ')) });
  }

  return { blocks, outline };
}

export function extractWikiLinks(content: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of content.matchAll(/\[\[([^\[\]\n]+?)\]\]/g)) {
    const target = m[1].trim();
    if (target && !seen.has(target)) {
      seen.add(target);
      out.push(target);
    }
  }
  return out;
}

export function buildBacklinksMap(
  notes: Array<{ id: string; title: string; content: string }>,
): Map<string, Array<{ id: string; title: string }>> {
  const byTitle = new Map<string, string>();
  for (const note of notes) {
    byTitle.set(note.title.trim().toLowerCase(), note.id);
  }
  const map = new Map<string, Array<{ id: string; title: string }>>();
  for (const src of notes) {
    for (const target of extractWikiLinks(src.content)) {
      const targetId = byTitle.get(target.toLowerCase());
      if (!targetId || targetId === src.id) continue;
      const list = map.get(targetId) ?? [];
      if (!list.some((item) => item.id === src.id)) {
        list.push({ id: src.id, title: src.title });
      }
      map.set(targetId, list);
    }
  }
  return map;
}

export function toggleTaskCheckboxInMarkdown(content: string, lineIndex: number): string {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  if (lineIndex < 0 || lineIndex >= lines.length) return content;
  const line = lines[lineIndex];
  const toggled = line.replace(/^(\s*[-*]\s+)\[([ xX])\](\s+)/, (_all, prefix: string, mark: string, space: string) => {
    return `${prefix}[${mark.toLowerCase() === 'x' ? ' ' : 'x'}]${space}`;
  });
  if (toggled === line) return content;
  lines[lineIndex] = toggled;
  return lines.join('\n');
}
