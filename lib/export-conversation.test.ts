import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildConversationMarkdown,
  buildConversationPrintHtml,
  buildMessagePrintHtml,
  defaultExportFilename,
} from './export-conversation';

describe('buildConversationMarkdown', () => {
  it('includes user and assistant turns with citations', () => {
    const md = buildConversationMarkdown({
      title: 'DES病例',
      mode: 'consultation',
      messages: [
        { id: '1', role: 'user', content: '拟行腔镜胆囊切除', timestamp: 1 },
        {
          id: '2',
          role: 'assistant',
          content: '建议推迟择期手术[参考文献 1]',
          timestamp: 2,
          citations: [
            {
              title: 'ACC/AHA guideline postpone elective surgery',
              link: 'https://example.com',
              source: 'pubmed',
              snippet: '建议推迟择期手术 until optimization of cardiac status',
            },
          ],
        },
      ],
    });
    assert.equal(md.includes('# DES病例'), true);
    assert.equal(md.includes('会诊模式'), true);
    assert.equal(md.includes('拟行腔镜胆囊切除'), true);
    assert.equal(md.includes('建议推迟择期手术'), true);
    assert.equal(md.includes('ACC/AHA guideline'), true);
  });

  it('drops unused citations and remaps body refs to dense 1..k', () => {
    const md = buildConversationMarkdown({
      title: '嗜铬',
      mode: 'consultation',
      messages: [
        {
          id: '2',
          role: 'assistant',
          content: '充分术前准备[参考文献 3]；容量扩容达标[参考文献 12]',
          timestamp: 2,
          citations: Array.from({ length: 12 }, (_, i) => ({
            title: `Paper-${i + 1}-title`,
            link: `https://ex.com/${i + 1}`,
            source: 'pubmed' as const,
            snippet:
              i + 1 === 3
                ? '充分术前准备 preoperative preparation pheochromocytoma'
                : i + 1 === 12
                  ? '容量扩容达标 volume expansion daily intake'
                  : `unrelated abstract ${i + 1}`,
          })),
        },
      ],
    });
    assert.equal(md.includes('[参考文献 1]'), true);
    assert.equal(md.includes('[参考文献 2]'), true);
    assert.equal(md.includes('[参考文献 12]'), false);
    assert.equal(md.includes('1. **[PubMed]**'), true);
    assert.equal(md.includes('2. **[PubMed]**'), true);
    assert.equal(md.includes('Paper-3-title'), true);
    assert.equal(md.includes('Paper-12-title'), true);
    assert.equal(md.includes('Paper-1-title'), false);
    assert.equal(md.includes('Paper-2-title'), false);
  });
});

describe('buildConversationPrintHtml', () => {
  it('renders markdown to html instead of raw asterisks', () => {
    const html = buildConversationPrintHtml({
      title: '髋置换',
      mode: 'consultation',
      messages: [
        {
          id: '1',
          role: 'assistant',
          content: '# 麻醉科会诊意见\n\n**ASA 分级 III 级**\n\n- 华法林管理',
          timestamp: 1,
        },
      ],
    });
    assert.equal(html.includes('<h1'), true);
    assert.equal(html.includes('<strong>'), true);
    assert.equal(html.includes('**ASA'), false);
    assert.equal(html.includes('# 麻醉科会诊意见'), false);
    assert.match(html, /<li>.*华法林/);
  });

  it('allows page breaks inside long turns (no blank first page)', () => {
    const html = buildConversationPrintHtml({
      title: 't',
      mode: 'consultation',
      messages: [{ id: '1', role: 'assistant', content: 'x', timestamp: 1 }],
    });
    // 整段 .turn 若 avoid，长会诊会把整块推到第 2 页
    assert.equal(/\.turn\s*\{[^}]*page-break-inside:\s*avoid/.test(html), false);
    assert.equal(/\.turn,\s*\.turn-body[\s\S]*?page-break-inside:\s*auto/.test(html), true);
  });
});

describe('buildMessagePrintHtml', () => {
  it('renders bold and citations', () => {
    const html = buildMessagePrintHtml({
      content: '**重要**：停药 **≥5天**[参考文献 1]',
      citations: [
        {
          title: 'Guide warfarin hold 5 days',
          link: 'https://ex.com',
          source: 'pubmed',
          snippet: '停药至少5天 before elective surgery warfarin',
        },
      ],
    });
    assert.equal(html.includes('<strong>'), true);
    assert.equal(html.includes('参考文献'), true);
    assert.equal(html.includes('**重要**'), false);
  });

  it('does not strikethrough Roman/numeric ranges in print HTML', () => {
    const html = buildMessagePrintHtml({
      content: 'ASA III~IV；准备2~4周，亦有5~15天；血压130~140/80~90',
    });
    assert.equal(html.includes('<del>'), false);
    assert.match(html, /III～IV/);
    assert.match(html, /2～4周/);
    assert.match(html, /130～140/);
  });
});

describe('defaultExportFilename', () => {
  it('sanitizes unsafe characters', () => {
    const name = defaultExportFilename('a/b:c*');
    assert.equal(name.includes('/'), false);
    assert.equal(name.endsWith('.md'), true);
  });
});
