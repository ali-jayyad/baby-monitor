import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendSleepSample,
  computeSleepSummary,
  createEmptySleepSession,
  formatDurationCompact,
  mapActivityToSleepStage,
} from './sleepTimeline';

test('mapActivityToSleepStage classifies quiet, stirring, active, and crying states', () => {
  assert.equal(
    mapActivityToSleepStage({ tone: 'quiet', soundLevel: 3, motionLevel: 2, soundEnabled: true }),
    'quiet',
  );
  assert.equal(
    mapActivityToSleepStage({ tone: 'stirring', soundLevel: 18, motionLevel: 4, soundEnabled: true }),
    'stirring',
  );
  assert.equal(
    mapActivityToSleepStage({ tone: 'active', soundLevel: 10, motionLevel: 30, soundEnabled: true }),
    'active',
  );
  assert.equal(
    mapActivityToSleepStage({ tone: 'active', soundLevel: 42, motionLevel: 10, soundEnabled: true }),
    'crying',
  );
  assert.equal(
    mapActivityToSleepStage({ tone: 'active', soundLevel: 50, motionLevel: 28, soundEnabled: false }),
    'active',
  );
});

test('appendSleepSample merges contiguous stages and computeSleepSummary calculates stretches', () => {
  const t0 = 1_700_000_000_000;
  let session = createEmptySleepSession(t0);
  // Sample every 5 minutes (continuous monitoring, <10m disconnect threshold)
  for (let m = 0; m <= 30; m += 5) {
    session = appendSleepSample(session, 'quiet', t0 + m * 60_000, 1, 2);
  }
  session = appendSleepSample(session, 'stirring', t0 + 30 * 60_000 + 10_000, 12, 18);
  session = appendSleepSample(session, 'stirring', t0 + 35 * 60_000, 10, 15);
  session = appendSleepSample(session, 'crying', t0 + 36 * 60_000, 22, 48);
  session = appendSleepSample(session, 'crying', t0 + 39 * 60_000, 18, 40);
  for (let m = 40; m <= 85; m += 5) {
    session = appendSleepSample(session, 'quiet', t0 + m * 60_000, 1, 2);
  }

  const summary = computeSleepSummary(session, t0 + 85 * 60_000);
  assert.equal(summary.hasData, true);
  assert.equal(session.segments.length, 4);
  assert.equal(summary.quietSleepMs, 75 * 60_000 + 10_000);
  assert.equal(summary.totalMonitoredMs, 85 * 60_000);
  assert.equal(summary.longestQuietStretchMs, 45 * 60_000);
  assert.equal(summary.stirringCount, 1);
  assert.equal(summary.wakeupCount, 1);
  assert.equal(summary.currentStage, 'quiet');
  assert.equal(summary.currentStageDurationMs, 45 * 60_000);
  assert.equal(formatDurationCompact(summary.longestQuietStretchMs), '45m');
  assert.equal(formatDurationCompact(134 * 60_000), '2h 14m');
});

test('appendSleepSample splits segments across >10m offline gaps so unmonitored time is not counted', () => {
  const t0 = 1_700_000_000_000;
  let session = createEmptySleepSession(t0);
  session = appendSleepSample(session, 'quiet', t0, 1, 2);
  session = appendSleepSample(session, 'quiet', t0 + 5 * 60_000, 1, 2);
  // 30-minute unmonitored offline gap
  session = appendSleepSample(session, 'quiet', t0 + 35 * 60_000, 1, 2);
  session = appendSleepSample(session, 'quiet', t0 + 40 * 60_000, 1, 2);

  const summary = computeSleepSummary(session, t0 + 40 * 60_000);
  assert.equal(session.segments.length, 2);
  assert.equal(summary.quietSleepMs, 10 * 60_000);
});
