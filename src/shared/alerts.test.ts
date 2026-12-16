import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAudioLevelPercent,
  evaluateNurseryAlert,
  formatRelativeSeenTime,
  nextZoomPreset,
  summarizeNurseryActivity,
} from './alerts';

test('computeAudioLevelPercent returns 0 on silence and scales upward on loud signal', () => {
  const silent = new Uint8Array(64).fill(128);
  assert.equal(computeAudioLevelPercent(silent), 0);

  const loud = new Uint8Array(64);
  for (let i = 0; i < loud.length; i++) {
    loud[i] = i % 2 === 0 ? 185 : 71;
  }
  const loudPct = computeAudioLevelPercent(loud);
  assert.ok(loudPct >= 60 && loudPct <= 100, `Expected loud >= 60, got ${loudPct}`);
});

test('evaluateNurseryAlert enforces cooldown and prioritizes sound over motion and person', () => {
  const throttled = evaluateNurseryAlert({
    motionLevel: 65,
    soundLevel: 70,
    personCount: 1,
    motionThreshold: 25,
    soundThreshold: 35,
    nowMs: 5000,
    lastAlertMs: 1000,
    cooldownMs: 6000,
  });
  assert.equal(throttled, null);

  const soundEvent = evaluateNurseryAlert({
    motionLevel: 65,
    soundLevel: 70,
    personCount: 1,
    motionThreshold: 25,
    soundThreshold: 35,
    nowMs: 10000,
    lastAlertMs: 1000,
    cooldownMs: 6000,
  });
  assert.equal(soundEvent?.kind, 'sound');

  const motionEvent = evaluateNurseryAlert({
    motionLevel: 40,
    soundLevel: 10,
    personCount: 1,
    motionThreshold: 25,
    soundThreshold: 35,
    nowMs: 10000,
    lastAlertMs: 1000,
  });
  assert.equal(motionEvent?.kind, 'motion');

  const personEvent = evaluateNurseryAlert({
    motionLevel: 5,
    soundLevel: 5,
    personCount: 1,
    motionThreshold: 25,
    soundThreshold: 35,
    nowMs: 10000,
    lastAlertMs: 1000,
  });
  assert.equal(personEvent?.kind, 'person');
});

test('nextZoomPreset cycles cleanly through 1 -> 1.5 -> 2 -> 1', () => {
  assert.equal(nextZoomPreset(1), 1.5);
  assert.equal(nextZoomPreset(1.5), 2);
  assert.equal(nextZoomPreset(2), 1);
  assert.equal(nextZoomPreset(99), 1);
});

test('summarizeNurseryActivity classifies standby, quiet, stirring, and active states', () => {
  assert.deepEqual(
    summarizeNurseryActivity({ cameraRunning: false, motionLevel: 50, soundLevel: 80, soundEnabled: true }),
    { tone: 'standby', label: 'Standby' },
  );
  assert.deepEqual(
    summarizeNurseryActivity({ cameraRunning: true, motionLevel: 2, soundLevel: 4, soundEnabled: true }),
    { tone: 'quiet', label: 'Quiet' },
  );
  assert.deepEqual(
    summarizeNurseryActivity({ cameraRunning: true, motionLevel: 12, soundLevel: 3, soundEnabled: true }),
    { tone: 'stirring', label: 'Stirring' },
  );
  assert.deepEqual(
    summarizeNurseryActivity({ cameraRunning: true, motionLevel: 30, soundLevel: 10, soundEnabled: true }),
    { tone: 'active', label: 'Active' },
  );
  assert.deepEqual(
    summarizeNurseryActivity({ cameraRunning: true, motionLevel: 4, soundLevel: 42, soundEnabled: true }),
    { tone: 'active', label: 'Loud sound' },
  );
  assert.deepEqual(
    summarizeNurseryActivity({ cameraRunning: true, motionLevel: 4, soundLevel: 60, soundEnabled: false }),
    { tone: 'quiet', label: 'Quiet' },
  );
});

test('formatRelativeSeenTime formats live and elapsed person detection timestamps', () => {
  const now = 10_000_000;
  assert.equal(formatRelativeSeenTime(null, now, false), null);
  assert.equal(formatRelativeSeenTime(now - 120_000, now, true), 'Person in view');
  assert.equal(formatRelativeSeenTime(now - 15_000, now, false), 'Person detected just now');
  assert.equal(formatRelativeSeenTime(now - 2 * 60_000, now, false), 'Person detected 2m ago');
  assert.equal(formatRelativeSeenTime(now - 2 * 3600_000, now, false), 'Person detected 2h ago');
});

