import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LULLABY_STATE,
  LULLABY_TRACKS,
  sanitizeLullabyCommand,
  sanitizeRemoteSettingsPatch,
} from './coco';
import { evaluateBatteryAlert } from './alerts';

test('sanitizeRemoteSettingsPatch validates and clamps monitor settings updates', () => {
  const clean = sanitizeRemoteSettingsPatch({
    detectionEnabled: false,
    motionHeatmapEnabled: true,
    motionSensitivity: 1.4,
    audioEnabled: false,
    minConfidence: 0.02,
    resolution: 'low',
    frameRateMode: 'fixed30',
    cameraFacing: 'user',
    roiPolygons: [[{ x: 0.1, y: 0.2 }, { x: 0.8, y: 0.9 }, { x: 0.1, y: 0.9 }]],
    unknownField: 'evil',
  });

  assert.deepEqual(clean, {
    detectionEnabled: false,
    motionHeatmapEnabled: true,
    motionSensitivity: 1,
    audioEnabled: false,
    minConfidence: 0.1,
    resolution: 'low',
    frameRateMode: 'fixed30',
    cameraFacing: 'user',
    roiPolygons: [[{ x: 0.1, y: 0.2 }, { x: 0.8, y: 0.9 }, { x: 0.1, y: 0.9 }]],
  });

  const invalid = sanitizeRemoteSettingsPatch({
    resolution: '4k',
    cameraFacing: 'sideways',
    detectionEnabled: 'yes',
  });
  assert.deepEqual(invalid, {});
});

test('sanitizeLullabyCommand manages track, volume bounds, and sleep timer deadlines', () => {
  const lullabyMelodies = LULLABY_TRACKS.filter((t) => t.category === 'lullaby');
  assert.equal(lullabyMelodies.length, 5);

  for (const track of lullabyMelodies) {
    const selected = sanitizeLullabyCommand(
      { playing: true, track: track.id },
      DEFAULT_LULLABY_STATE,
      100_000,
    );
    assert.equal(selected.track, track.id);
    assert.equal(selected.playing, true);
  }

  const started = sanitizeLullabyCommand(
    { playing: true, track: 'rain', volume: 2.5, timerMinutes: 15 },
    DEFAULT_LULLABY_STATE,
    100_000,
  );
  assert.equal(started.playing, true);
  assert.equal(started.track, 'rain');
  assert.equal(started.volume, 1);
  assert.equal(started.timerMinutes, 15);
  assert.equal(started.endsAt, 100_000 + 15 * 60_000);

  // Unknown track ID falls back cleanly to previous track
  const invalidTrack = sanitizeLullabyCommand(
    { track: 'nonexistent_track' as never },
    started,
    120_000,
  );
  assert.equal(invalidTrack.track, 'rain');

  // Adjusting volume while playing preserves existing timer deadline
  const volChange = sanitizeLullabyCommand({ volume: 0.01 }, started, 150_000);
  assert.equal(volChange.volume, 0.05);
  assert.equal(volChange.endsAt, started.endsAt);

  // Continuous mode (timerMinutes: null) clears endsAt
  const continuous = sanitizeLullabyCommand({ timerMinutes: null }, started, 160_000);
  assert.equal(continuous.timerMinutes, null);
  assert.equal(continuous.endsAt, null);

  // Stopping clears endsAt
  const stopped = sanitizeLullabyCommand({ playing: false }, started, 170_000);
  assert.equal(stopped.playing, false);
  assert.equal(stopped.endsAt, null);
});

test('evaluateBatteryAlert catches unplugged transitions and <=20% thresholds without false alerts', () => {
  // Unsupported battery API never triggers
  assert.equal(
    evaluateBatteryAlert(
      { supported: false, level: 0, charging: false, updatedAt: 1000 },
      null,
      0,
      2000,
    ),
    null,
  );

  // Charging suppresses alerts
  assert.equal(
    evaluateBatteryAlert(
      { supported: true, level: 12, charging: true, updatedAt: 1000 },
      { supported: true, level: 11, charging: false, updatedAt: 500 },
      0,
      2000,
    ),
    null,
  );

  // Unplugged transition alerts immediately even at high battery
  const unplugged = evaluateBatteryAlert(
    { supported: true, level: 82, charging: false, updatedAt: 2000 },
    { supported: true, level: 82, charging: true, updatedAt: 1000 },
    0,
    2000,
  );
  assert.ok(unplugged);
  assert.equal(unplugged.kind, 'battery');
  assert.match(unplugged.label, /unplugged/i);

  // Low battery <=20% alerts on threshold crossing, respects cooldown, and re-alerts at <=10%
  const low20 = evaluateBatteryAlert(
    { supported: true, level: 20, charging: false, updatedAt: 3000 },
    { supported: true, level: 21, charging: false, updatedAt: 2500 },
    0,
    3000,
  );
  assert.ok(low20);
  assert.match(low20.label, /low/i);

  // Still 19% within cooldown does not spam
  assert.equal(
    evaluateBatteryAlert(
      { supported: true, level: 19, charging: false, updatedAt: 4000 },
      { supported: true, level: 20, charging: false, updatedAt: 3000 },
      3000,
      4000,
    ),
    null,
  );

  // Drops to critical <=10% alerts immediately
  const crit10 = evaluateBatteryAlert(
    { supported: true, level: 10, charging: false, updatedAt: 5000 },
    { supported: true, level: 11, charging: false, updatedAt: 4500 },
    3000,
    5000,
  );
  assert.ok(crit10);
  assert.match(crit10.label, /critical/i);
});
