import type { LyricLine, MusicLyricsSource } from '../types/models';

export interface ParsedLyricsResult {
  lines: LyricLine[];
  plainText: string;
  hasTimestamps: boolean;
}

const TIME_TAG_RE = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const HOUR_TIME_TAG_RE = /\[(\d{1,2}):(\d{2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const OFFSET_TAG_RE = /^\s*\[offset:\s*([+-]?\d+)\s*\]\s*$/i;
const META_TAG_RE = /^\s*\[(?:ti|ar|al|by|au|re|ve|length|id|hash|sign|qq|total):.*\]\s*$/i;
const ENHANCED_WORD_TAG_RE = /<\d{1,2}:\d{2}(?:[.:]\d{1,3})?>/g;
const BILINGUAL_MERGE_TOLERANCE_MS = 60;

function parseFracMs(rawFrac?: string): number {
  if (!rawFrac) return 0;
  if (rawFrac.length === 1) return Number(rawFrac) * 100;
  if (rawFrac.length === 2) return Number(rawFrac) * 10;
  return Number(rawFrac.slice(0, 3));
}

function cleanLyricText(raw: string): string {
  return raw.replace(ENHANCED_WORD_TAG_RE, '').replace(/\s{2,}/g, ' ').trim();
}

/**
 * 解析标准 / 增强 / 双语 LRC 或纯文本歌词：
 * - 支持 `[mm:ss.xx]`、`[mm:ss.xxx]`、`[mm:ss]`、`[hh:mm:ss.xx]`
 * - 展开同一行的多个时间戳并按时间排序
 * - 应用 `[offset:ms]`（按 LRC 标准：正值提前显示）
 * - 相邻时间戳差值 <= 60ms 时合并为 `text` + `translation` 双语行
 */
export function parseLrc(rawText?: string | null): ParsedLyricsResult {
  const input = (rawText ?? '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!input.trim()) {
    return { lines: [], plainText: '', hasTimestamps: false };
  }

  const rawRows = input.split('\n');
  let offsetMs = 0;
  const entries: Array<{ timeMs: number; text: string; order: number }> = [];
  const plainRows: string[] = [];
  let order = 0;

  for (const row of rawRows) {
    const trimmed = row.trim();
    if (!trimmed) continue;

    const offsetMatch = trimmed.match(OFFSET_TAG_RE);
    if (offsetMatch) {
      const parsed = Number(offsetMatch[1]);
      if (Number.isFinite(parsed)) offsetMs = parsed;
      continue;
    }

    if (META_TAG_RE.test(trimmed)) continue;

    const times: number[] = [];
    let stripped = trimmed;

    HOUR_TIME_TAG_RE.lastIndex = 0;
    stripped = stripped.replace(HOUR_TIME_TAG_RE, (_m, hh: string, mm: string, ss: string, frac?: string) => {
      times.push(Number(hh) * 3_600_000 + Number(mm) * 60_000 + Number(ss) * 1000 + parseFracMs(frac));
      return '';
    });

    TIME_TAG_RE.lastIndex = 0;
    stripped = stripped.replace(TIME_TAG_RE, (_m, mm: string, ss: string, frac?: string) => {
      times.push(Number(mm) * 60_000 + Number(ss) * 1000 + parseFracMs(frac));
      return '';
    });

    const text = cleanLyricText(stripped);
    if (times.length > 0) {
      if (!text || text === '//') continue;
      for (const t of times) {
        entries.push({ timeMs: t, text, order: order++ });
      }
    } else if (text && !/^\[[^\]]+\]$/.test(text)) {
      plainRows.push(text);
    }
  }

  if (entries.length === 0) {
    const plainText = plainRows.join('\n').trim();
    return { lines: [], plainText, hasTimestamps: false };
  }

  const shifted = entries
    .map((item) => ({
      timeMs: Math.max(0, Math.round(item.timeMs - offsetMs)),
      text: item.text,
      order: item.order,
    }))
    .sort((a, b) => a.timeMs - b.timeMs || a.order - b.order);

  const merged: LyricLine[] = [];
  for (const item of shifted) {
    const prev = merged[merged.length - 1];
    if (prev && Math.abs(prev.timeMs - item.timeMs) <= BILINGUAL_MERGE_TOLERANCE_MS) {
      if (prev.text === item.text) continue;
      if (!prev.translation) {
        prev.translation = item.text;
        continue;
      }
    }
    merged.push({ timeMs: item.timeMs, text: item.text });
  }

  return {
    lines: merged,
    plainText: merged.map((l) => (l.translation ? `${l.text}\n${l.translation}` : l.text)).join('\n'),
    hasTimestamps: true,
  };
}

/** O(log n) 二分查找当前播放进度命中的歌词行索引；首句前返回 -1 */
export function findActiveLyricIndex(
  lines: LyricLine[],
  positionMs: number,
  offsetMs = 0,
): number {
  if (lines.length === 0) return -1;
  const target = positionMs + offsetMs;
  if (target < lines[0].timeMs) return -1;

  let lo = 0;
  let hi = lines.length - 1;
  let ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (lines[mid].timeMs <= target) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

export function normalizeLyricTrackKey(
  source: 'local' | 'external',
  idOrPkg: string,
  title: string,
  artist: string,
): string {
  const norm = (s: string) => s.toLowerCase().trim().replace(/\s+/g, ' ');
  return `${source}|${norm(idOrPkg)}|${norm(title)}|${norm(artist)}`;
}

export function formatLyricsSourceLabel(source: MusicLyricsSource): string {
  switch (source) {
    case 'local-lrc':
      return '本地 LRC';
    case 'embedded':
      return '内嵌歌词';
    case 'online-lrclib':
      return 'LRCLIB';
    case 'online-netease':
      return '联网 LRC';
    case 'status-bar':
      return '状态栏实时';
    default:
      return '暂无歌词';
  }
}
