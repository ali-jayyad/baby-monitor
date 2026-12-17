import test from 'node:test';
import assert from 'node:assert/strict';
import { RollingFrameBuffer } from './clips';

test('RollingFrameBuffer evicts oldest frames beyond maxFrames and maxAgeMs and revokes released URLs', () => {
  const revoked: string[] = [];
  const buffer = new RollingFrameBuffer({
    maxFrames: 4,
    maxAgeMs: 5000,
    revokeUrl: (url) => revoked.push(url),
  });

  buffer.pushFrame({ timestamp: 1000, url: 'blob:1' });
  buffer.pushFrame({ timestamp: 2000, url: 'blob:2' });
  buffer.pushFrame({ timestamp: 3000, url: 'blob:3' });
  buffer.pushFrame({ timestamp: 4000, url: 'blob:4' });
  assert.equal(buffer.size, 4);
  assert.deepEqual(revoked, []);

  // Exceed maxFrames
  buffer.pushFrame({ timestamp: 5000, url: 'blob:5' });
  assert.equal(buffer.size, 4);
  assert.deepEqual(revoked, ['blob:1']);

  // Exceed maxAgeMs (10500 - 2000 > 5000, 10500 - 3000 > 5000, 10500 - 4000 > 5000, 10500 - 5000 > 5000)
  buffer.pushFrame({ timestamp: 10500, url: 'blob:6' });
  assert.equal(buffer.size, 1);
  assert.deepEqual(revoked, ['blob:1', 'blob:2', 'blob:3', 'blob:4', 'blob:5']);

  buffer.clearAll();
  assert.deepEqual(revoked, ['blob:1', 'blob:2', 'blob:3', 'blob:4', 'blob:5', 'blob:6']);
});

test('RollingFrameBuffer retains extracted clip URLs after buffer eviction until releaseClip', () => {
  const revoked: string[] = [];
  const buffer = new RollingFrameBuffer({
    maxFrames: 3,
    maxAgeMs: 10_000,
    revokeUrl: (url) => revoked.push(url),
  });

  buffer.pushFrame({ timestamp: 1000, url: 'blob:a' });
  buffer.pushFrame({ timestamp: 2000, url: 'blob:b' });
  buffer.pushFrame({ timestamp: 3000, url: 'blob:c' });

  const clip = buffer.extractClip(1500, 3500);
  assert.ok(clip);
  assert.equal(clip.frames.length, 2);
  assert.equal(clip.durationMs, 1000);
  assert.equal(clip.posterUrl, 'blob:c');

  // Evict all original frames from buffer — blob:b and blob:c MUST stay un-revoked!
  buffer.pushFrame({ timestamp: 4000, url: 'blob:d' });
  buffer.pushFrame({ timestamp: 5000, url: 'blob:e' });
  buffer.pushFrame({ timestamp: 6000, url: 'blob:f' });

  assert.deepEqual(revoked, ['blob:a']);

  // Now releasing the saved clip revokes blob:b and blob:c cleanly
  buffer.releaseClip(clip);
  assert.deepEqual(revoked, ['blob:a', 'blob:b', 'blob:c']);
});
