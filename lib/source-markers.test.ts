import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it } from 'node:test';
import {
  classifySourceMarker,
  decorateSourceMarkersHtml,
  decorateSourceMarkerNodes,
  parseRefIndices,
} from './source-markers';

describe('parseRefIndices', () => {
  it('parses multiple indices', () => {
    assert.deepEqual(parseRefIndices('[参考文献 1,3]'), [1, 3]);
    assert.deepEqual(parseRefIndices('[参考文献 2、10]'), [2, 10]);
    assert.deepEqual(parseRefIndices('[参考文献 1a,1-3,2.4,3,3]'), [3]);
  });
});

describe('classifySourceMarker', () => {
  it('classifies literature refs', () => {
    const info = classifySourceMarker('[参考文献 10]');
    assert.equal(info.kind, 'ref');
    assert.equal(info.label, '文献 10');
    assert.deepEqual(info.refIndices, [10]);
  });

  it('classifies skill source', () => {
    const info = classifySourceMarker('[来源: Skill/内置知识（未核对最新版）]');
    assert.equal(info.kind, 'skill');
    assert.equal(info.label, 'Skill 内置');
  });

  it('classifies ungrounded / legacy expert source', () => {
    const info = classifySourceMarker('[来源: 证据不足/未核实]');
    assert.equal(info.kind, 'expert');
    assert.equal(info.label, '证据不足');
    const legacy = classifySourceMarker('[来源: 专家经验]');
    assert.equal(legacy.kind, 'expert');
    assert.equal(legacy.label, '证据不足');
  });
});

describe('decorateSourceMarkersHtml', () => {
  it('wraps markers as badges', () => {
    const html = decorateSourceMarkersHtml(
      '<p>监测 [参考文献 9] 与 [来源: Skill/内置知识（未核对最新版）]</p>'
    );
    assert.ok(html.includes('src-badge-ref'));
    assert.ok(html.includes('>文献 9</span>'));
    assert.ok(html.includes('src-badge-skill'));
    assert.ok(html.includes('>Skill 内置</span>'));
    assert.equal(/>\[参考文献 9\]</.test(html), false);
  });
});

it('keeps a complete source context across emphasized Markdown fragments', () => {
  const children = ['上文。', createElement('strong', { key: 'one' }, '死亡率'), '为2%。[参考文献 1]下一句。'];
  const html = renderToStaticMarkup(createElement('p', null, decorateSourceMarkerNodes(children, { onClick() {} })));
  assert.ok(html.includes('点击定位：死亡率为2%'));
  assert.ok(!html.includes('点击定位：下一句'));
});
