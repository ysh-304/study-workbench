import { describe, expect, it } from 'vitest';
import { findActiveLyricIndex, normalizeLyricTrackKey, parseLrc } from './lyrics';

describe('lyrics core parser and lookup', () => {
  it('parses standard, multi-timestamp, enhanced word tags, and bilingual LRC lines', () => {
    const raw = [
      '\uFEFF[ti:晴天]',
      '[ar:周杰伦]',
      '[offset:500]',
      '[00:01.00][00:10.00]Hello <00:01.20>world',
      '[00:01.04]你好世界',
      '[00:05.250]Second line',
      '[01:02:03.50]Long track line',
      '[00:15.00]//',
    ].join('\n');

    const res = parseLrc(raw);
    expect(res.hasTimestamps).toBe(true);
    expect(res.lines).toEqual([
      { timeMs: 500, text: 'Hello world', translation: '你好世界' },
      { timeMs: 4750, text: 'Second line' },
      { timeMs: 9500, text: 'Hello world' },
      { timeMs: 3723000, text: 'Long track line' },
    ]);
  });

  it('handles plain text without timestamps safely', () => {
    const res = parseLrc('第一行歌词\n\n第二行歌词');
    expect(res.hasTimestamps).toBe(false);
    expect(res.lines).toEqual([]);
    expect(res.plainText).toBe('第一行歌词\n第二行歌词');
    expect(parseLrc('   ')).toEqual({ lines: [], plainText: '', hasTimestamps: false });
  });

  it('performs binary search with offset and boundary handling', () => {
    const lines = [
      { timeMs: 1000, text: 'A' },
      { timeMs: 4000, text: 'B' },
      { timeMs: 9000, text: 'C' },
    ];
    expect(findActiveLyricIndex([], 2000)).toBe(-1);
    expect(findActiveLyricIndex(lines, 500)).toBe(-1);
    expect(findActiveLyricIndex(lines, 1000)).toBe(0);
    expect(findActiveLyricIndex(lines, 3999)).toBe(0);
    expect(findActiveLyricIndex(lines, 4000)).toBe(1);
    expect(findActiveLyricIndex(lines, 3500, 500)).toBe(1);
    expect(findActiveLyricIndex(lines, 99000)).toBe(2);
    expect(normalizeLyricTrackKey('external', 'pkg.A', ' Song ', ' Artist ')).toBe(
      'external|pkg.a|song|artist',
    );
  });
});
