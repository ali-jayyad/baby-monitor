import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeVoxGateState,
  formatCodeSpaced,
  shouldAutoWakeNightstand,
} from './bedside';

test('computeVoxGateState gates quiet floor and holds open for hang window after cry spike', () => {
  const t0 = 10_000;
  // Below threshold initially -> muted
  const quiet = computeVoxGateState({
    voxEnabled: true,
    audioMuted: false,
    canListenAudio: true,
    soundLevel: 6,
    threshold: 16,
    hangUntilMs: 0,
    nowMs: t0,
    hangMs: 6000,
  });
  assert.equal(quiet.gateOpen, false);
  assert.equal(quiet.effectiveAudioMuted, true);

  // Sound crosses threshold -> opens gate + sets hang deadline
  const triggered = computeVoxGateState({
    voxEnabled: true,
    audioMuted: false,
    canListenAudio: true,
    soundLevel: 24,
    threshold: 16,
    hangUntilMs: quiet.nextHangUntilMs,
    nowMs: t0 + 500,
    hangMs: 6000,
  });
  assert.equal(triggered.gateOpen, true);
  assert.equal(triggered.effectiveAudioMuted, false);
  assert.equal(triggered.nextHangUntilMs, t0 + 6500);

  // Sound drops 2s later -> stays open inside hang window
  const hanging = computeVoxGateState({
    voxEnabled: true,
    audioMuted: false,
    canListenAudio: true,
    soundLevel: 5,
    threshold: 16,
    hangUntilMs: triggered.nextHangUntilMs,
    nowMs: t0 + 2500,
    hangMs: 6000,
  });
  assert.equal(hanging.gateOpen, true);
  assert.equal(hanging.effectiveAudioMuted, false);

  // After hang window expires -> closes gate cleanly
  const expired = computeVoxGateState({
    voxEnabled: true,
    audioMuted: false,
    canListenAudio: true,
    soundLevel: 5,
    threshold: 16,
    hangUntilMs: triggered.nextHangUntilMs,
    nowMs: t0 + 7000,
    hangMs: 6000,
  });
  assert.equal(expired.gateOpen, false);
  assert.equal(expired.effectiveAudioMuted, true);
});

test('shouldAutoWakeNightstand and formatCodeSpaced behave accurately', () => {
  assert.equal(
    shouldAutoWakeNightstand({ autoWakeEnabled: true, soundLevel: 10, motionLevel: 8 }),
    false,
  );
  assert.equal(
    shouldAutoWakeNightstand({ autoWakeEnabled: true, soundLevel: 30, motionLevel: 4 }),
    true,
  );
  assert.equal(
    shouldAutoWakeNightstand({ autoWakeEnabled: false, soundLevel: 80, motionLevel: 80 }),
    false,
  );
  assert.equal(formatCodeSpaced('482910'), '482 910');
});
