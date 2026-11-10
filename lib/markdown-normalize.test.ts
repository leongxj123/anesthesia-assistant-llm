import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { micromark } from 'micromark';
import { gfm, gfmHtml } from 'micromark-extension-gfm';
import { normalizeMarkdownEmphasis } from './markdown-normalize';

function toHtml(md: string): string {
  return micromark(normalizeMarkdownEmphasis(md), {
    extensions: [gfm()],
    htmlExtensions: [gfmHtml()],
  });
}

describe('normalizeMarkdownEmphasis', () => {
  it('pads **≥6个月** so CommonMark can bold it', () => {
    const html = toHtml('国内共识对新一代DES建议**≥6个月**, 传统DES≥12个月');
    assert.match(html, /<strong>≥6个月<\/strong>/);
    assert.equal(html.includes('**≥6个月**'), false);
  });

  it('pads **【重要】** starting with punctuation', () => {
    const html = toHtml('请注意**【重要】**事项');
    assert.match(html, /<strong>【重要】<\/strong>/);
  });

  it('leaves normal Chinese bold unchanged for parser', () => {
    const out = normalizeMarkdownEmphasis('这是**核心问题**说明');
    assert.equal(out, '这是**核心问题**说明');
    assert.match(toHtml(out), /<strong>核心问题<\/strong>/);
  });

  it('does not alter fenced or inline code', () => {
    const src = '见下：\n```\n**≥6个月**\n```\n代码`**≥6个月**`与正文**≥6个月**';
    const out = normalizeMarkdownEmphasis(src);
    assert.equal(out.includes('```\n**≥6个月**\n```'), true);
    assert.equal(out.includes('`**≥6个月**`'), true);
    assert.match(toHtml(out), /<strong>≥6个月<\/strong>/);
  });

  it('fixes italic *≥6*', () => {
    const html = toHtml('约*≥6*个月');
    assert.match(html, /<em>≥6<\/em>/);
  });

  it('fixes strikethrough ~~≥12个月~~', () => {
    const html = toHtml('旧标准~~≥12个月~~已改');
    assert.match(html, /<del>≥12个月<\/del>/);
  });

  it('fixes strikethrough ~~《旧版》~~', () => {
    const html = toHtml('见~~《旧版》~~说明');
    assert.match(html, /<del>《旧版》<\/del>/);
  });

  it('normalizes fullwidth asterisks to ASCII then bolds', () => {
    const html = toHtml('建议＊＊≥6个月＊＊');
    assert.match(html, /<strong>≥6个月<\/strong>/);
  });

  it('handles ≤ ± % and book-title marks', () => {
    assert.match(toHtml('目标**≤130/80**即可'), /<strong>≤130\/80<\/strong>/);
    assert.match(toHtml('波动**±20%**属正常'), /<strong>±20%<\/strong>/);
    assert.match(toHtml('控制在**50%**左右'), /<strong>50%<\/strong>/);
    assert.match(toHtml('见**《指南》**摘要'), /<strong>《指南》<\/strong>/);
  });

  it('converts range tildes so 2~4周 / 5~15天 are not eaten as strikethrough', () => {
    const md =
      '术前准备时长有2~4周推荐，也有5~15天的报道；血压约130~140/80~90 mmHg；死亡率约1.82%~4.30%。';
    const out = normalizeMarkdownEmphasis(md);
    assert.equal(out.includes('2～4周'), true);
    assert.equal(out.includes('5～15天'), true);
    assert.equal(out.includes('130～140/80～90'), true);
    assert.equal(out.includes('1.82%～4.30%'), true);

    // 默认 GFM singleTilde=true 时，未规范化会被误解析成 <del>
    const dirty = micromark(md, {
      extensions: [gfm()],
      htmlExtensions: [gfmHtml()],
    });
    assert.match(dirty, /<del>/);

    const clean = toHtml(md);
    assert.equal(clean.includes('<del>'), false);
    assert.match(clean, /2～4周/);
    assert.match(clean, /5～15天/);
  });

  it('converts Roman and Chinese-unit ranges (III~IV, 2周~3个月)', () => {
    const md = 'ASA III~IV级，急性 → IV~V；约2周~3个月极高风险；I:E 1:2~1:3';
    const out = normalizeMarkdownEmphasis(md);
    assert.equal(out.includes('III～IV'), true);
    assert.equal(out.includes('IV～V'), true);
    assert.equal(out.includes('2周～3个月'), true);
    assert.equal(out.includes('1:2～1:3'), true);

    const dirty = micromark(md, {
      extensions: [gfm()],
      htmlExtensions: [gfmHtml()],
    });
    assert.match(dirty, /<del>/);

    const clean = toHtml(md);
    assert.equal(clean.includes('<del>'), false);
  });

  it('keeps intentional ~~strikethrough~~ after range normalization', () => {
    const html = toHtml('范围2~4周，旧标准~~已废止~~');
    assert.match(html, /2～4周/);
    assert.match(html, /<del>已废止<\/del>/);
  });
});
