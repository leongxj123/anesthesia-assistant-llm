import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { detectSensitiveWord } from './sensitive-filter';

describe('detectSensitiveWord', () => {
  it('returns null for normal clinical text', () => {
    assert.equal(detectSensitiveWord('拟行全麻下腹腔镜手术，ASA III级'), null);
  });

  it('detects a known blocked term', () => {
    assert.equal(detectSensitiveWord('询问一夜情相关内容'), '一夜情');
  });
});
