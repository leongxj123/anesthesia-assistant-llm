import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  annotateFactCheckIssues,
  applyFactCheckUnderlines,
  buildFactCheckMessages,
  buildGapExtractMessages,
  buildGapSearchAgentInput,
  extractLocateCandidates,
  locateIssueSpan,
  parseFactCheckResponse,
  parseGapSearchResponse,
  unmatchedFactCheckIssues,
} from './reply-fact-check';
import { isDraftProsePreserved } from './draft-stability';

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

  it('never passes an invalid, missing or contradictory review', () => {
    for (const raw of ['', '不是json', '{}', '{"status":"ok"}', '{"status":"ok","issues":[null]}',
      '[{"status":"ok","issues":[]}]', '示例 {"status":"ok","issues":[]}',
      '{"status":"revised","issues":[]}', '{"status":"error","issues":[]}']) {
      const out = parseFactCheckResponse(raw, '草稿');
      assert.equal(out.status, 'incomplete');
      assert.equal(out.content, '草稿');
    }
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
    assert.ok(body.includes(span!));
    assert.ok(span!.includes('24%'));
  });

  it('locates by number hint when quote is paraphrased', () => {
    const span = locateIssueSpan(body, {
      quote: '死亡率约百分之二十四到五十',
      what: '无文献支撑的24%-50%死亡率',
      action: '改为证据不足',
    });
    assert.ok(span);
    assert.ok(body.includes(span!));
    assert.ok(/24/.test(span!));
  });

  it('annotates with exact substrings only (prose preserved)', () => {
    const { content, resolvedQuotes } = annotateFactCheckIssues(body, [
      { quote: '43%', what: '低血糖发生率无据', action: '核对' },
      { quote: '<120/80', what: '血压目标未核实', action: '核对共识' },
    ]);
    assert.equal(isDraftProsePreserved(body, content), true);
    assert.equal(resolvedQuotes.filter(Boolean).length, 2);
    for (const q of resolvedQuotes) {
      if (q) assert.equal(body.includes(q), true);
    }
  });

  it('underlines only first occurrence of a span', () => {
    const text = '华法林5天停药；再次提及华法林5天。';
    const out = applyFactCheckUnderlines(text, [
      { quote: '华法林5天', what: '时窗', action: '核对' },
    ]);
    assert.equal(isDraftProsePreserved(text, out), true);
    assert.equal((out.match(/⟪华法林5天⟫/g) || []).length, 1);
  });

  it('avoids nested marks and preserves identical words inside source badges', () => {
    const text = '见[来源: 测试指南示例]。测试指南示例中的数值。';
    const out = applyFactCheckUnderlines(text, [
      { quote: '测试指南示例中的数值', what: '待核', action: '核对' },
      { quote: '测试指南示例', what: '待核', action: '核对' },
    ]);
    assert.equal(out, '见[来源: 测试指南示例]。⟪测试指南示例中的数值⟫。');
  });

  it('skips spans that are only source markers', () => {
    const out = applyFactCheckUnderlines('见[参考文献 1]', [
      { quote: '[参考文献 1]', what: '假引用', action: '删除' },
    ]);
    assert.equal(out.includes('⟪'), false);
    assert.equal(out, '见[参考文献 1]');
  });

  it('does not invent span text by stripping markers mid-clause', () => {
    const text = '死亡率24%~50%[参考文献 1]，规范后改善。';
    const span = locateIssueSpan(text, {
      quote: '24%~50%',
      what: '死亡率',
      action: '核对',
    });
    assert.ok(span);
    assert.equal(text.includes(span!), true);
    assert.equal(/参考文献/.test(span!), false);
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
  it('distinguishes invalid results from an explicit empty scan', () => {
    for (const raw of ['', 'invalid', '{}', '{"queries":[null],"gaps":[]}']) {
      assert.equal(parseGapSearchResponse(raw).valid, false);
    }
    assert.equal(parseGapSearchResponse('{"queries":[],"gaps":[]}').valid, true);
  });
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
  it('includes patient, cites, and no-rewrite note', () => {
    const msgs = buildFactCheckMessages({
      draft: '会诊意见…',
      patientInfo: '68岁 COPD',
      userQuestion: '请会诊',
      citations: [{ title: 'A', link: 'https://a', source: 'pubmed' }],
      didGapSearch: true,
    });
    assert.equal(msgs[0].role, 'system');
    const user = String(msgs[1].content);
    assert.ok(user.includes('68岁'));
    assert.ok(user.includes('[1]'));
    assert.ok(user.includes('未改写') || String(msgs[0].content).includes('不改写'));
  });
});
