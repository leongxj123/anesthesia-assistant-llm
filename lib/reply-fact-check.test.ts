import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  annotateFactCheckIssues,
  applyFactCheckUnderlines,
  buildEvidenceAlignMessages,
  buildFactCheckMessages,
  buildGapExtractMessages,
  buildGapSearchAgentInput,
  extractLocateCandidates,
  locateIssueSpan,
  parseEvidenceAlignResponse,
  parseFactCheckResponse,
  parseGapSearchResponse,
  unmatchedFactCheckIssues,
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

describe('locateIssueSpan / annotateFactCheckIssues', () => {
  const body =
    '嗜铬细胞瘤未充分α阻滞时死亡率曾高达24%~50%，规范准备后降至0~2.9%。切除后低血糖可达43%。目标坐位血压<120/80 mmHg。';

  it('locates by exact quote', () => {
    const span = locateIssueSpan(body, {
      quote: '24%~50%',
      what: '死亡率区间无据',
      action: '核对摘录',
    });
    assert.ok(span);
    assert.ok(span!.includes('24%'));
  });

  it('locates by number hint when quote is paraphrased', () => {
    const span = locateIssueSpan(body, {
      quote: '死亡率约百分之二十四到五十',
      what: '无文献支撑的24%-50%死亡率',
      action: '改为证据不足',
    });
    assert.ok(span);
    assert.ok(/24/.test(span!));
  });

  it('annotates locally without rewriting surrounding text', () => {
    const { content, resolvedQuotes } = annotateFactCheckIssues(body, [
      { quote: '43%', what: '低血糖发生率无据', action: '核对' },
      { quote: '<120/80', what: '血压目标未核实', action: '核对共识' },
    ]);
    assert.equal(content.includes('⟪'), true);
    assert.equal(resolvedQuotes.filter(Boolean).length, 2);
    assert.equal(content.includes('嗜铬细胞瘤未充分'), true);
    assert.equal((content.match(/⟪/g) || []).length, 2);
  });

  it('underlines only first occurrence of a span', () => {
    const text = '华法林5天停药；再次提及华法林5天。';
    const out = applyFactCheckUnderlines(text, [
      { quote: '华法林5天', what: '时窗', action: '核对' },
    ]);
    assert.equal((out.match(/⟪华法林5天⟫/g) || []).length, 1);
  });

  it('skips spans that are only source markers', () => {
    const out = applyFactCheckUnderlines('见[参考文献 1]', [
      { quote: '[参考文献 1]', what: '假引用', action: '删除' },
    ]);
    assert.equal(out.includes('⟪'), false);
  });
});

describe('extractLocateCandidates', () => {
  it('pulls anchors from what/quote', () => {
    const c = extractLocateCandidates({
      quote: '约24%到50%',
      what: '死亡率24%~50%无据',
      action: 'x',
    });
    assert.ok(c.some((x) => /24/.test(x)));
  });
});

describe('unmatchedFactCheckIssues', () => {
  it('keeps issues whose anchors are missing from body', () => {
    const out = unmatchedFactCheckIssues('正文只有别的句子', [
      { quote: '华法林5天', what: '时窗无据', action: '核对' },
      { quote: '正文只有别的句子', what: '命中', action: 'ok' },
    ]);
    assert.equal(out.length, 1);
    assert.equal(out[0].what, '时窗无据');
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
      gaps: [{ claim: '扩容目标', query: 'pheo volume expansion target' }],
      queries: [],
    });
    const out = parseGapSearchResponse(raw);
    assert.equal(out.queries[0], 'pheo volume expansion target');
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
