import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ChatMessage } from './types';
import {
  buildConversationMarkdown,
  buildConversationPrintHtml,
  buildMessagePrintHtml,
  buildMessageCopyText,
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

describe('message export parity', () => {
  const message: ChatMessage = {
    id: 'reply', role: 'assistant', timestamp: 2,
    content: '**正文** ⟪待复核原句⟫[参考文献 2]',
    generation: 'interrupted', generationError: '网络中断',
    retrievalWarnings: ['学术检索暂缓（HTTP 429）'],
    factCheck: {
      status: 'incomplete', note: '请人工核对相关资料',
      issues: [{ quote: '⟪待复核原句⟫', what: '原文未提及', action: '核对补检资料[参考文献 3]' }],
    },
    reasoning: '思考文本',
    citations: [
      { title: '未使用资料', link: 'https://example.org/drop' },
      { title: '正文资料', link: 'https://example.org/a', source: 'pubmed', doi: '10.1000/example',
        abstract: '已获取的摘要', publicationTypes: ['Meta-Analysis'] },
    ],
    reviewCitations: [{ title: '补充资料', link: 'https://example.org/b', snippet: '补充摘录' }],
    mediaCitations: [{ title: '示例视频', link: 'https://example.org/media', source: 'metaso', metasoScope: 'video' }],
  };
  const options = { title: '对话', mode: 'consultation' as const, messages: [message] };

  it('retains generation, review and retrieval warnings plus grouped evidence in every output', () => {
    const copy = buildMessageCopyText(message);
    const markdown = buildConversationMarkdown(options);
    const print = buildMessagePrintHtml({ ...message, title: '单条回复' });
    const conversation = buildConversationPrintHtml(options);
    for (const value of [copy, markdown, print, conversation]) {
      for (const text of ['生成中断', '网络中断', '学术检索暂缓', '复核未完成', '请人工核对相关资料',
        '原句', '待复核原句', '原文未提及', '核对补检资料[参考文献 2]', '正文资料', '10.1000/example',
        '已获取的摘要', 'Meta-Analysis', '补检文献', '补充资料', '补充摘录', '示例视频', 'https://example.org/media']) {
        assert.ok(value.includes(text), 'missing ' + text);
      }
      assert.doesNotMatch(value, /⟪|⟫|未使用资料|参考文献 3/);
    }
    assert.match(copy, /1\. \*\*\[PubMed\]\*\*/);
    assert.match(markdown, /2\. \*\*\[其他\]\*\*/);
    assert.match(print, /<li value="2">/);
    assert.match(print, /<title>单条回复<\/title>/);
    assert.doesNotMatch(copy + print, /思考文本/);
    assert.match(conversation, /思考文本/);
    assert.equal(message.content, '**正文** ⟪待复核原句⟫[参考文献 2]');
  });

  it('retains supplemental references without any body citation and marks stopped messages', () => {
    const result = buildMessageCopyText({
      ...message, content: '未完成', generation: 'stopped', citations: [], factCheck: {
        status: 'revised', issues: [{ what: '待核事实', action: '参考[参考文献 1]' }],
      },
    });
    assert.match(result, /已停止生成/);
    assert.match(result, /待核对问题/);
    assert.match(result, /参考\[参考文献 1\]/);
    assert.match(result, /1\. \*\*\[其他\]\*\*/);
  });

  it('escapes untrusted fields and does not automatically fetch attachments or external media', () => {
    const unsafe: ChatMessage = {
      ...message, content: '<script>bad()</script>\n\n[unsafe](javascript:bad)\n\n![demo](https://example.org/image)',
      images: [{ dataUrl: 'data:image/png;base64,hidden-original', name: 'x' }],
      reviewCitations: [{ title: '<b>test</b>', link: 'javascript:bad', abstract: '<iframe>data</iframe>' }],
      retrievalWarnings: ['<input>'], reasoning: '</details><script>bad()</script>',
      factCheck: { status: 'revised', issues: [{ quote: '<script>', what: '<img>', action: '<form>' }] },
    };
    const html = buildConversationPrintHtml({ ...options, messages: [unsafe] });
    const md = buildConversationMarkdown({ ...options, messages: [unsafe] });
    for (const output of [html, md]) {
      assert.doesNotMatch(output, /<script>|<iframe>|<input>|<img\b|javascript:bad|hidden-original|!\[demo\]/i);
      assert.match(output, /&lt;script&gt;/);
      assert.match(output, /https:\/\/example.org\/image/);
      assert.match(output, /图片附件/);
    }
  });
});
