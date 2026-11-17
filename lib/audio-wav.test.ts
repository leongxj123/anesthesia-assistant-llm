import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { encodeWavPcm16, resampleLinear, concatFloat32 } from './audio-wav';

describe('audio-wav', () => {
  it('encodeWavPcm16 writes valid RIFF/WAVE header', () => {
    const samples = new Float32Array([0, 0.5, -0.5, 1, -1]);
    const blob = encodeWavPcm16(samples, 16000);
    assert.equal(blob.type, 'audio/wav');
    assert.equal(blob.size, 44 + samples.length * 2);
  });

  it('resampleLinear halves length when rate doubles', () => {
    const input = new Float32Array([0, 1, 0, -1, 0, 1, 0, -1]);
    const out = resampleLinear(input, 32000, 16000);
    assert.equal(out.length, 4);
  });

  it('concatFloat32 joins chunks', () => {
    const out = concatFloat32([new Float32Array([1, 2]), new Float32Array([3])]);
    assert.deepEqual([...out], [1, 2, 3]);
  });
});
