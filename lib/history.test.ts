import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateTitle, stripImagesForStorage } from './history';
import type { ChatMessage } from './types';

describe('stripImagesForStorage', () => {
  it('removes images but keeps OCR text content', () => {
    const messages: ChatMessage[] = [
      {
        id: '1',
        role: 'user',
        content: '[图片OCR: a.jpg]\n血糖 6.1',
        images: [{ name: 'a.jpg', dataUrl: 'data:image/jpeg;base64,AAAA' }],
        timestamp: 1,
      },
    ];
    const out = stripImagesForStorage(messages);
    assert.equal(out[0].content.includes('血糖'), true);
    assert.equal(out[0].images, undefined);
  });
});

describe('generateTitle', () => {
  it('uses first user message trimmed', () => {
    const title = generateTitle([
      { id: '1', role: 'user', content: '拟行腹腔镜胆囊切除，DES支架术后', timestamp: 1 },
    ]);
    assert.equal(title.includes('腹腔镜'), true);
  });

  it('strips patient markers', () => {
    const title = generateTitle([
      {
        id: '1',
        role: 'user',
        content: '[患者资料]\n[图片OCR: x.png]\n高血压患者拟行手术',
        timestamp: 1,
      },
    ]);
    assert.equal(title.includes('高血压'), true);
    assert.equal(title.includes('患者资料'), false);
  });

  it('prefers first line and avoids mid-word truncation markers like CO...', () => {
    const title = generateTitle(
      [
        {
          id: '1',
          role: 'user',
          content:
            '患者，女，72岁，拟行右上肺叶切除术（肺癌）。\n既往史：COPD 8年，间歇喘息',
          timestamp: 1,
        },
      ],
      48
    );
    assert.equal(title.includes('肺叶切除'), true);
    assert.equal(title.includes('COPD 8年'), false);
  });

  it('skips OCR instruction noise when choosing title', () => {
    const title = generateTitle([
      {
        id: '1',
        role: 'user',
        content:
          '[患者资料]\n[图片OCR: shot.png]\n我们需要回答用户。需要提取图片文字，按原文排列\n患者，女，46岁，拟行腹腔镜右侧肾上腺切除术（嗜铬细胞瘤）。',
        timestamp: 1,
      },
    ]);
    assert.equal(title.includes('我们需要回答'), false);
    assert.equal(title.includes('嗜铬细胞瘤') || title.includes('肾上腺'), true);
  });
});
