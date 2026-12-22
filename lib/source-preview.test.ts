import assert from 'node:assert/strict';
import { it } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import SourcePreviewModal, { type SourcePreviewState } from '../components/SourcePreviewModal';
import { classifySourceMarker } from './source-markers';

const preview: SourcePreviewState = {
  info: { ...classifySourceMarker('[参考文献 1,2,3,4]'), contextHint: '对应句子' },
  citations: [
    {
      title: '文献标题', source: 'pubmed', link: 'https://pubmed.ncbi.nlm.nih.gov/111/',
      pmid: '111', doi: '10.1234/ABC', publicationTypes: ['Review'],
      abstract: '摘要开始' + 'x'.repeat(400) + '完整摘要末尾',
    },
    { title: '网页标题', link: 'https://example.org/', snippet: '检索到的网页片段' },
    { title: '文献题录', link: 'https://pubmed.ncbi.nlm.nih.gov/222/' },
  ],
};

function render(state: SourcePreviewState) {
  return renderToStaticMarkup(createElement(SourcePreviewModal, { preview: state, onClose() {} }));
}

it('shows citation context, abstracts, snippets, missing records and metadata-only notices separately', () => {
  const html = render(preview);
  for (const text of ['对应句子', 'DOI 10.1234/abc', 'Review', 'PMID 111', '展开完整摘要',
    '完整摘要末尾', '检索摘录', '检索到的网页片段', '仅有题录', '缺少编号为 4']) {
    assert.ok(html.includes(text), text);
  }
});

it('limits review cards to references linked to this issue', () => {
  const html = render({
    ...preview,
    info: { ...preview.info, kind: 'expert', refIndices: [2] },
    factCheckIssue: { quote: '待核句子', what: '待核问题', action: '核对来源' },
  });
  assert.match(html, /待核句子.*待核问题.*核对来源.*检索到的网页片段/);
  assert.doesNotMatch(html, /文献标题|文献题录/);
});

it('shows the verbatim passage that matched the clicked claim', () => {
  const html = render({
    info: { ...classifySourceMarker('[参考文献 1]'), contextHint: '死亡率为2%' },
    citations: [{ title: 'Mortality analysis', link: 'https://example.org/abc',
      abstract: 'We examined two groups. Mortality was 2%. Other outcomes differed.' }],
  });
  assert.match(html, /匹配片段.*<blockquote[^>]*>Mortality was 2%.<\/blockquote>/);
});
