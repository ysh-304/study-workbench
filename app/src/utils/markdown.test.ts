import { describe, expect, it } from 'vitest';
import {
  buildBacklinksMap,
  extractWikiLinks,
  isSafeHttpUrl,
  parseInlineTokens,
  parseMarkdown,
  toggleTaskCheckboxInMarkdown,
} from './markdown';

describe('markdown parser & wikilinks', () => {
  it('extracts outline and parses task items', () => {
    const md = `# 标题一\n\n## 标题二\n- [ ] 待办 A\n- [x] 已办 B\n`;
    const { blocks, outline } = parseMarkdown(md);
    expect(outline).toHaveLength(2);
    expect(outline[0].level).toBe(1);
    expect(outline[1].level).toBe(2);
    const taskBlock = blocks.find((b) => b.type === 'task');
    expect(taskBlock?.type).toBe('task');
    if (taskBlock?.type === 'task') {
      expect(taskBlock.items[0].checked).toBe(false);
      expect(taskBlock.items[1].checked).toBe(true);
    }
  });

  it('toggles task checkbox line immutably', () => {
    const src = '# 清单\n- [ ] 第一项\n- [x] 第二项';
    const next = toggleTaskCheckboxInMarkdown(src, 1);
    expect(next).toBe('# 清单\n- [x] 第一项\n- [x] 第二项');
  });

  it('builds wikilinks and backlinks index', () => {
    const notes = [
      { id: '1', title: '总览', content: '参考 [[锁机策略]] 与 [[复习方法]]' },
      { id: '2', title: '锁机策略', content: '返回 [[总览]]' },
    ];
    expect(extractWikiLinks(notes[0].content)).toEqual(['锁机策略', '复习方法']);
    const backlinks = buildBacklinksMap(notes);
    expect(backlinks.get('2')).toEqual([{ id: '1', title: '总览' }]);
    expect(backlinks.get('1')).toEqual([{ id: '2', title: '锁机策略' }]);
  });

  it('rejects javascript: urls and leaves raw html as inert text tokens', () => {
    expect(isSafeHttpUrl('https://example.com')).toBe(true);
    expect(isSafeHttpUrl('http://example.com/a')).toBe(true);
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpUrl('data:text/html,<script>alert(1)</script>')).toBe(false);

    const dangerous = parseInlineTokens('[点我](javascript:alert(1)) <script>alert(1)</script>');
    expect(dangerous.some((t) => t.type === 'link')).toBe(false);
    expect(dangerous.some((t) => t.type === 'text' && t.value.includes('<script>'))).toBe(true);
  });
});
