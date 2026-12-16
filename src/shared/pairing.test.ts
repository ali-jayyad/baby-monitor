import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_COMPANION_SESSIONS,
  MAX_PAIR_ATTEMPTS_PER_MIN,
  PAIRING_CODE_TTL_MS,
  PairingManager,
  SESSION_TTL_MS,
} from './pairing';

test('pairing succeeds once, rotates code, and enforces 4-session cap', () => {
  let now = 1_000_000;
  const manager = new PairingManager(() => now);
  const tokens: string[] = [];

  for (let i = 0; i < MAX_COMPANION_SESSIONS; i++) {
    const before = manager.getSnapshot().code;
    const res = manager.attemptPair(before, `Viewer ${i + 1}`);
    assert.equal(res.ok, true);
    if (res.ok) {
      tokens.push(res.token);
    }
    const after = manager.getSnapshot().code;
    assert.notEqual(after, before);
  }

  // 5th session must be rejected
  const extraCode = manager.getSnapshot().code;
  const fifth = manager.attemptPair(extraCode, 'Viewer 5');
  assert.equal(fifth.ok, false);
  if (!fifth.ok) assert.equal(fifth.status, 409);

  // Revoking one frees a slot
  const sess = manager.validateToken(tokens[0]);
  assert.ok(sess);
  assert.equal(manager.revokeById(sess.id), true);
  assert.equal(manager.validateToken(tokens[0]), null);
});

test('pairing enforces 5-min code expiry, 8-hour session expiry, and 10/min rate limit', () => {
  let now = 2_000_000;
  const manager = new PairingManager(() => now);
  const initialCode = manager.getSnapshot().code;

  now += PAIRING_CODE_TTL_MS + 1;
  const expiredRes = manager.attemptPair(initialCode, 'Late');
  assert.equal(expiredRes.ok, false);

  const validCode = manager.getSnapshot().code;
  const okRes = manager.attemptPair(validCode, 'Timely');
  assert.equal(okRes.ok, true);
  const token = okRes.ok ? okRes.token : '';
  assert.ok(manager.validateToken(token));

  // Advance past 8 hours
  now += SESSION_TTL_MS + 1;
  assert.equal(manager.validateToken(token), null);

  // Exhaust 10 attempts per minute
  const manager2 = new PairingManager(() => now);
  for (let i = 0; i < MAX_PAIR_ATTEMPTS_PER_MIN; i++) {
    const bad = manager2.attemptPair('000000', 'Guess');
    assert.equal(bad.ok, false);
  }
  const locked = manager2.attemptPair(manager2.getSnapshot().code, 'Locked');
  assert.equal(locked.ok, false);
  if (!locked.ok) assert.equal(locked.status, 429);
});
