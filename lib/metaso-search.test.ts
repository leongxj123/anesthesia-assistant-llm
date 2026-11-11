import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildMetasoSearchBody,
  formatMetasoScholarsContent,
  mapMetasoResponseToCitations,
  mapMetasoScholarsToCitations,
  normalizeMetasoScopes,
} from './metaso-search';

describe('normalizeMetasoScopes', () => {
  it('defaults to scholar+document and drops junk', () => {
    assert.deepEqual(normalizeMetasoScopes(undefined), ['scholar', 'document']);
    assert.deepEqual(normalizeMetasoScopes(['image', 'bogus', 'image', 'video']), [
      'image',
      'video',
    ]);
  });
});

describe('mapMetasoScholarsToCitations', () => {
  it('maps scholars and drops empty title/link', () => {
    const out = mapMetasoScholarsToCitations([
      {
        title: '经口气管插管与经鼻气管插管',
        link: 'https://example.com/1',
        snippet: '比较经口与经鼻',
        authors: ['毛秀莲'],
        date: '2004-03-20',
      },
      { title: '', link: 'https://example.com/2' },
      { title: '无链接', link: '' },
    ]);
    assert.equal(out.length, 1);
    assert.equal(out[0].source, 'metaso');
    assert.equal(out[0].metasoScope, 'scholar');
    assert.equal(out[0].authors?.[0], '毛秀莲');
    assert.ok((out[0].snippet || '').includes('比较'));
  });
});

describe('mapMetasoResponseToCitations', () => {
  it('maps document / image / video payloads', () => {
    const docs = mapMetasoResponseToCitations(
      {
        documents: [
          {
            title: '气管插管术',
            link: 'https://ex.com/a.pdf',
            snippet: '适应症',
            authors: ['安徽医学高等专科学校'],
          },
        ],
      },
      'document'
    );
    assert.equal(docs[0].metasoScope, 'document');
    assert.equal(docs[0].journal, '秘塔文库');

    const images = mapMetasoResponseToCitations(
      {
        images: [
          {
            title: '插管示意图',
            imageUrl: 'https://cdn.ex.com/a.jpg',
            imageWidth: 800,
            imageHeight: 600,
          },
        ],
      },
      'image'
    );
    assert.equal(images[0].link, 'https://cdn.ex.com/a.jpg');
    assert.equal(images[0].metasoScope, 'image');
    assert.equal(images[0].thumbnailUrl, 'https://cdn.ex.com/a.jpg');
    assert.ok((images[0].snippet || '').includes('800'));

    const videos = mapMetasoResponseToCitations(
      {
        videos: [
          {
            title: '气管插管技术',
            link: 'https://www.bilibili.com/video/av1',
            snippet: '喉镜打开气道',
            duration: '662',
            coverImage: 'https://i0.hdslb.com/bfs/cover.png',
          },
        ],
      },
      'video'
    );
    assert.equal(videos[0].metasoScope, 'video');
    assert.equal(videos[0].thumbnailUrl, 'https://i0.hdslb.com/bfs/cover.png');
    assert.ok((videos[0].snippet || '').includes('喉镜'));
  });
});

describe('buildMetasoSearchBody', () => {
  it('matches official scholar search shape', () => {
    const body = buildMetasoSearchBody('气管插管', 'scholar', 10);
    assert.equal(body.q, '气管插管');
    assert.equal(body.scope, 'scholar');
    assert.equal(body.includeSummary, false);
    assert.equal(body.conciseSnippet, true);
    assert.equal(body.size, '10');
  });

  it('supports document scope', () => {
    assert.equal(buildMetasoSearchBody('q', 'document').scope, 'document');
  });
});

describe('formatMetasoScholarsContent', () => {
  it('lists titles and snippets with kind', () => {
    const text = formatMetasoScholarsContent([
      { title: 'A', link: 'https://a', snippet: '摘要A', metasoScope: 'scholar' },
      { title: 'B', link: 'https://b', metasoScope: 'document' },
    ]);
    assert.ok(text.includes('1. [秘塔学术] A'));
    assert.ok(text.includes('摘要A'));
    assert.ok(text.includes('2. [秘塔文库] B'));
  });
});
