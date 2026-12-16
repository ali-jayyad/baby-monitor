import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeSignalToken, encodeSignalToken } from './serverlessRtc';

test('decodeSignalToken accepts raw tokens and full P2P companion URLs', () => {
  const sample = { type: 'offer' as const, sdp: 'v=0\r\no=- 123 2 IN IP4 127.0.0.1\r\n' };
  const token = encodeSignalToken(sample);

  assert.deepEqual(decodeSignalToken(token), sample);
  assert.deepEqual(
    decodeSignalToken(`https://example.run.app/?view=companion&offer=${encodeURIComponent(token)}`),
    sample,
  );
});
