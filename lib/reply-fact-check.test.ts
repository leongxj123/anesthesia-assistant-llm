import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyFactCheckUnderlines,
  buildEvidenceAlignMessages,
  buildFactCheckMessages,
  buildGapExtractMessages,
  buildGapSearchAgentInput,
  parseEvidenceAlignResponse,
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

  it('keeps draft body and ignores model rewrite', () => {
    const raw = `\`\`\`json
{"status":"revised","issues":[{"quote":"999mg","what":"剂量无据","action":"改为证据不足/未核实"}],"content":"已修正正文"}
\`\`\``;
    const out = parseFactCheckResponse(raw, '草稿含999mg剂量');
    assert.equal(out.status, 'revised');
    assert.equal(out.content, '草稿含999mg剂量');
    assert.equal(out.issues.length, 1);
    assert.equal(out.issues[0].quote, '999mg');
  });

  it('falls back on garbage', () => {
    const out = parseFactCheckResponse('不是json', '草稿');
    assert.equal(out.status, 'ok');
    assert.equal(out.content, '草稿');
  });
});

describe('applyFactCheckUnderlines', () => {
  it('wraps matching quotes', () => {
    const out = applyFactCheckUnderlines('停华法林5天并桥接', [
      { quote: '华法林5天', what: '时窗无据', action: '请核对指南' },
    ]);
    assert.equal(out.includes('⟪华法林5天⟫'), true);
    assert.equal(out.startsWith('停'), true);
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
    assert.ok(String(msgs[0].content).includes('不改写') || String(msgs[0].content).includes('编号文献'));
  });
});

describe('buildEvidenceAlignMessages', () => {
  it('includes draft, cites, and gaps', () => {
    const msgs = buildEvidenceAlignMessages({
      draft: '扩容达标[来源: 证据不足/未核实]',
      citations: [
        {
          title: 'Volume expansion in pheo',
          link: 'https://ex.com/1',
          source: 'pubmed',
          snippet: 'volume expansion preoperative',
        },
      ],
      gaps: [{ claim: '扩容达标', query: 'pheo volume expansion' }],
    });
    assert.equal(msgs[0].role, 'system');
    const user = String(msgs[1].content);
    assert.ok(user.includes('扩容达标'));
    assert.ok(user.includes('[1]'));
    assert.ok(user.includes('pheo volume'));
  });
});

describe('parseEvidenceAlignResponse', () => {
  it('returns markdown body and falls back when too short', () => {
    const draft = 'A'.repeat(200);
    assert.equal(parseEvidenceAlignResponse('短', draft), draft);
    const ok = parseEvidenceAlignResponse('```md\n' + 'B'.repeat(120) + '\n```', draft);
    assert.equal(ok, 'B'.repeat(120));
  });
});
