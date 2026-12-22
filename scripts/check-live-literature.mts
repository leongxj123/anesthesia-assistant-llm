/** 需先启动应用。仅向本机接口提交指定公开指南及其页图，实际调用识图模型，会消耗 API 额度。 */
import assert from 'node:assert/strict';
import { fetchSearchJson } from '../lib/search-request';
import { dedupeCitationsByUrl } from '../lib/citation-quality';
import { type EvidenceDocuments, writingEvidence } from '../lib/evidence-documents';
import { originalQuote, unsupportedDetails } from '../lib/evidence-safety';
import { VISION_MODEL } from '../lib/constants';

const port = Number(process.argv[2] || 3000);
assert.ok(Number.isInteger(port) && port > 0 && port < 65536, '请提供本机应用端口');
const endpoint = 'http://127.0.0.1:' + port + '/api/';
const query = '请核对《日间手术麻醉指南》推荐意见 23、24 的表述及等级';
const index = 'https://www.hnysfww.com/mobile/article.php?id=3963';
const direct = 'https://www.hnysfww.com/data/article/1715035822839781865.pdf';

function post<T>(route: string, body: unknown, timeout = 22_000) {
  return fetchSearchJson<T>(endpoint + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }, timeout);
}

type DocumentData = EvidenceDocuments extends Map<string, infer T> ? T : never;
const [article, file] = await Promise.all([index, direct].map(url =>
  post<DocumentData>('literature-pdf', { url })));
assert.equal(article.fingerprint, file.fingerprint, '索引与直链文件不同，需人工确认是否换版');
assert.equal(article.doi, '10.3760/cma.j.cn112137-20230803-00151');
assert.equal(article.doi, file.doi);
assert.ok(file.title && file.pages.length);
const sources = dedupeCitationsByUrl([article, file].map((pdf, i) => ({
  title: pdf.title!, doi: pdf.doi, link: i ? direct : index, pdfUrl: pdf.url, pdfStatus: 'read' as const,
})));
assert.equal(sources.length, 1);
const docs: EvidenceDocuments = new Map([[file.url, file]]);
const excerpt = writingEvidence(sources, docs, query)[0].snippet || '';
const page = file.pages.find(p => p.text.replace(/\s+/g, '').includes('推荐意见23:'));
assert.ok(page && page.page === 6 && excerpt.replace(/\s+/g, '').includes('推荐意见23:'));
const lines = page.text.replace(/\s+/g, '');
assert.match(lines, /推荐意见23:.*?高危患者.*?1B.*?推荐意见24:.*?止吐治疗.*?1A/);
assert.ok(excerpt.replace(/\s+/g, '').includes('推荐意见24:'));
const render = await post<{ imageDataUrl: string; fingerprint: string; page: number }>(
  'literature-pdf', { url: file.url, page: page.page });
assert.equal(render.fingerprint, file.fingerprint);
assert.equal(render.page, page.page);
assert.match(render.imageDataUrl, /^data:image\/jpeg;base64,/);
const vision = await post<{ content: string }>('fact-check', {
  model: VISION_MODEL,
  messages: [{ role: 'user', content: [
    { type: 'image_url', image_url: { url: render.imageDataUrl, detail: 'high' } },
    { type: 'text', text: '仅据图片输出三行。第一行先写“推荐意见23”，再抄录其推荐级别。第二行先写“推荐意见24”，再抄录其推荐级别。第三行按原文抄录包含“诱导及维持麻醉”的完整短句。看不清的项目写无法确认，不要猜测。' },
  ] }],
}, 52_000);
const read = vision.content.normalize('NFKC').replace(/\s+/g, '');
assert.match(read, /23.*?1B.*?24.*?1A/);
const phrase = read.match(/优先使用.{2,18}诱导及维持麻醉/)?.[0];
assert.ok(phrase, '页图未读到对应短句');
const quote = originalQuote(page.text, phrase);
assert.ok(quote, '识图与 PDF 文字层未能相互印证');
assert.equal(unsupportedDetails(phrase, quote), undefined);
console.log('已实查索引、PDF 直链、DOI、去重、推荐意见 23 与 24、原页图像及药名。');
console.log(file.title, file.doi, 'PDF 第', page.page, '页，识图与文字一致。');
