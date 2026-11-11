import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildFactCheckMessages,
  buildGapExtractMessages,
  buildGapSearchAgentInput,
  parseFactCheckResponse,
  parseGapSearchResponse,
} from './reply-fact-check';

describe('parseFactCheckResponse', () => {
  it('parses ok json', () => {
    const raw = JSON.stringify({
      status: 'ok',
      issues: [],
      content: '原文',
    });
    const out = parseFactCheckResponse(raw, '原文');
    assert.equal(out.status, 'ok');
    assert.equal(out.content, '原文');
  });

  it('parses fenced revised json', () => {
    const raw = `\`\`\`json
{"status":"revised","issues":[{"what":"剂量 999mg","action":"改为不确定表述"}],"content":"已修正正文"}
\`\`\``;
    const out = parseFactCheckResponse(raw, '草稿');
    assert.equal(out.status, 'revised');
    assert.equal(out.content, '已修正正文');
    assert.equal(out.issues.length, 1);
  });

  it('falls back on garbage', () => {
    const out = parseFactCheckResponse('不是json', '草稿');
    assert.equal(out.status, 'ok');
    assert.equal(out.content, '草稿');
  });
});

describe('parseGapSearchResponse', () => {
  it('parses gaps and queries', () => {
    const raw = JSON.stringify({
      gaps: [{ claim: '酚妥拉明剂量', query: 'pheochromocytoma phentolamine dose anesthesia' }],
      queries: ['pheochromocytoma phentolamine dose anesthesia'],
    });
    const out = parseGapSearchResponse(raw);
    assert.equal(out.queries.length, 1);
    assert.equal(out.gaps.length, 1);
    assert.ok(out.gaps[0].claim.includes('酚妥拉明'));
  });

  it('derives queries from gaps when queries empty', () => {
    const raw = JSON.stringify({
      gaps: [{ claim: '扩容目标', query: 'pheo preoperative volume expansion target' }],
      queries: [],
    });
    const out = parseGapSearchResponse(raw);
    assert.equal(out.queries[0], 'pheo preoperative volume expansion target');
  });
});

describe('buildGapExtractMessages', () => {
  it('includes draft and existing cites', () => {
    const msgs = buildGapExtractMessages({
      draft: '会诊意见…',
      existingCitations: [{ title: 'A', link: 'https://a', source: 'pubmed' }],
    });
    assert.equal(msgs[0].role, 'system');
    assert.ok(String(msgs[1].content).includes('[1]'));
    assert.ok(String(msgs[1].content).includes('会诊意见'));
  });
});

describe('buildGapSearchAgentInput', () => {
  it('lists claims and queries', () => {
    const text = buildGapSearchAgentInput({
      gaps: [{ claim: '血压目标', query: 'pheo BP target preoperative' }],
      queries: ['pheo BP target preoperative'],
      caseHint: '46岁嗜铬细胞瘤',
    });
    assert.ok(text.includes('血压目标'));
    assert.ok(text.includes('pheo BP'));
    assert.ok(text.includes('46岁'));
  });
});

describe('buildFactCheckMessages', () => {
  it('includes patient, cites, and Skill-as-valid-source note', () => {
    const msgs = buildFactCheckMessages({
      draft: '会诊意见…',
      patientInfo: '68岁 COPD',
      userQuestion: '请会诊',
      citations: [{ title: 'A', link: 'https://a', source: 'pubmed' }],
      didGapSearch: true,
    });
    assert.equal(msgs[0].role, 'system');
    assert.equal(msgs[1].role, 'user');
    const user = String(msgs[1].content);
    assert.ok(user.includes('68岁'));
    assert.ok(user.includes('[1]'));
    assert.ok(user.includes('补检索') || user.includes('补充'));
    assert.ok(String(msgs[0].content).includes('优先补证据') || String(msgs[0].content).includes('编号文献'));
  });
});
