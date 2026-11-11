import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildFactCheckMessages,
  parseFactCheckResponse,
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

describe('buildFactCheckMessages', () => {
  it('includes patient, cites, and Skill-as-valid-source note', () => {
    const msgs = buildFactCheckMessages({
      draft: '会诊意见…',
      patientInfo: '68岁 COPD',
      userQuestion: '请会诊',
      citations: [{ title: 'A', link: 'https://a', source: 'pubmed' }],
    });
    assert.equal(msgs[0].role, 'system');
    assert.equal(msgs[1].role, 'user');
    const user = String(msgs[1].content);
    assert.ok(user.includes('68岁'));
    assert.ok(user.includes('[1]'));
    assert.ok(user.includes('Skill'));
    assert.ok(String(msgs[0].content).includes('内置知识'));
  });
});
