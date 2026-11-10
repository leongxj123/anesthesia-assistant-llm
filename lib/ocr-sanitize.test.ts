import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { looksLikeOcrLeak, sanitizeOcrText } from './ocr-sanitize';

describe('sanitizeOcrText', () => {
  it('passes clean clinical text through', () => {
    const raw = '患者，女，46岁，拟行腹腔镜右侧肾上腺切除术（嗜铬细胞瘤）。';
    assert.equal(sanitizeOcrText(raw), raw);
    assert.equal(looksLikeOcrLeak(raw), false);
  });

  it('strips instruction echo and chain-of-thought after case text', () => {
    const raw = `我们需要回答用户。需要提取图片文字，按原文排列，只输出提取文本。需要仔细读图。图片有蓝色背景白字。文本内容大概：

患者，女，46岁，拟行腹腔镜右侧肾上腺切除术（嗜铬细胞瘤）。既往史：阵发性头痛。请出具麻醉科会诊意见，重点评估术前药物准备是否充分、诱导与术中血压剧烈波动应对、低血糖/低血糖风险与术后监护要点（注明依据）。

需要确认细节：酚苄明? 原文……让我们放大 mentally：文字行……`;
    const out = sanitizeOcrText(raw);
    assert.equal(looksLikeOcrLeak(raw), true);
    assert.match(out, /^患者，女，46岁/);
    assert.match(out, /请出具麻醉科会诊意见/);
    assert.equal(out.includes('我们需要回答用户'), false);
    assert.equal(out.includes('需要确认细节'), false);
    assert.equal(out.includes('让我们放大'), false);
  });
});
