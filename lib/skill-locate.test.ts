import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  extractLocateTerms,
  locateSkillPassages,
  splitHighlightedText,
  wrapHitsForDisplay,
} from './skill-locate';
import { extractMarkerContext } from './source-markers';

describe('extractMarkerContext', () => {
  it('cuts the host sentence around a marker', () => {
    const text =
      '术前应使用α阻滞。酚苄明扩容≥2周后再手术 [来源: Skill/内置知识（未核对最新版）]。术中备血管活性药。';
    const marker = '[来源: Skill/内置知识（未核对最新版）]';
    const idx = text.indexOf(marker);
    const ctx = extractMarkerContext(text, idx, marker.length);
    assert.ok(ctx.includes('酚苄明'));
    assert.equal(ctx.includes('术中备'), false);
    assert.equal(ctx.includes('来源'), false);
  });
});

describe('locateSkillPassages', () => {
  it('finds pheochromocytoma block from context', () => {
    const skill = `# 内分泌
**嗜铬细胞瘤**
- 术前准备：α受体阻滞剂（酚苄明）扩容≥2周；血压/心率达标后再手术
- 风险：高血压危象

**甲状腺功能减退**
- 优甲乐服用至手术当日
`;
    const passages = locateSkillPassages(
      skill,
      '嗜铬细胞瘤术前酚苄明扩容准备是否充分',
      3
    );
    assert.ok(passages.length >= 1);
    assert.ok(/嗜铬|酚苄明/.test(passages[0].text));
    assert.ok(passages[0].hitTerms.some((t) => /嗜铬|酚苄/.test(t)));
  });
});

describe('highlight helpers', () => {
  it('wraps and splits hits', () => {
    const wrapped = wrapHitsForDisplay('酚苄明扩容2周', ['酚苄明', '2周']);
    assert.ok(wrapped.includes('⟦酚苄明⟧'));
    const parts = splitHighlightedText(wrapped);
    assert.ok(parts.some((p) => p.hit && p.text === '酚苄明'));
  });

  it('extracts terms', () => {
    const terms = extractLocateTerms('嗜铬细胞瘤 酚苄明 10mg');
    assert.ok(terms.includes('嗜铬细胞瘤') || terms.some((t) => t.includes('嗜铬')));
    assert.ok(terms.some((t) => /10mg/i.test(t)));
  });
});
