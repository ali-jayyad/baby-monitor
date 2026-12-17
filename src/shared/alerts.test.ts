import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAudioLevelPercent,
  computeRoiMotionLevel,
  evaluateNurseryAlert,
  filterDetectionsByRoi,
  filterHeatmapByRoi,
  formatRelativeSeenTime,
  isPointInAnyPolygon,
  isPointInPolygon,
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

test('isPointInPolygon and isPointInAnyPolygon correctly classify interior points', () => {
  const square = [
    { x: 0.2, y: 0.2 },
    { x: 0.8, y: 0.2 },
    { x: 0.8, y: 0.8 },
    { x: 0.2, y: 0.8 },
  ];
  assert.equal(isPointInPolygon({ x: 0.5, y: 0.5 }, square), true);
  assert.equal(isPointInPolygon({ x: 0.1, y: 0.5 }, square), false);
  assert.equal(isPointInPolygon({ x: 0.9, y: 0.9 }, square), false);
  assert.equal(isPointInPolygon({ x: 0.5, y: 0.5 }, [{ x: 0, y: 0 }, { x: 1, y: 1 }]), false);

  assert.equal(isPointInAnyPolygon({ x: 0.5, y: 0.5 }, [square]), true);
  assert.equal(isPointInAnyPolygon({ x: 0.05, y: 0.05 }, [square]), false);
});

test('computeRoiMotionLevel isolates motion within drawn ROI shapes', () => {
  // 4x4 grid (16 bins)
  // Crib zone in top-left quadrant [0..0.5, 0..0.5]
  const zone = [
    { x: 0, y: 0 },
    { x: 0.5, y: 0 },
    { x: 0.5, y: 0.5 },
    { x: 0, y: 0.5 },
  ];

  // Motion outside zone (bottom right, row 3 col 3 = index 15)
  const outsideHeatmap = {
    cols: 4,
    rows: 4,
    bins: new Array(16).fill(0),
  };
  outsideHeatmap.bins[15] = 200; // heavy motion outside

  const outsideLevel = computeRoiMotionLevel(outsideHeatmap, [zone], 0);
  assert.equal(outsideLevel, 0, `Expected 0 motion inside zone, got ${outsideLevel}`);

  // Motion inside zone (top left, row 0 col 0 = index 0)
  const insideHeatmap = {
    cols: 4,
    rows: 4,
    bins: new Array(16).fill(0),
  };
  insideHeatmap.bins[0] = 200; // heavy motion inside

  const insideLevel = computeRoiMotionLevel(insideHeatmap, [zone], 0);
  assert.ok(insideLevel >= 60, `Expected strong motion >= 60 in zone, got ${insideLevel}`);
});

test('filterDetectionsByRoi and evaluateNurseryAlert with ROI active', () => {
  const cribPoly = [
    { x: 0.1, y: 0.1 },
    { x: 0.6, y: 0.1 },
    { x: 0.6, y: 0.6 },
    { x: 0.1, y: 0.6 },
  ];

  const detections = [
    {
      classId: 0,
      label: 'person',
      confidence: 0.9,
      x1: 150,
      y1: 150,
      x2: 250,
      y2: 250,
      group: 'person' as const,
    },
    {
      classId: 0,
      label: 'person',
      confidence: 0.85,
      x1: 700,
      y1: 700,
      x2: 800,
      y2: 800,
      group: 'person' as const,
    },
  ];

  const filtered = filterDetectionsByRoi(detections, [cribPoly], 1000, 1000);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].x1, 150);

  const zoneAlert = evaluateNurseryAlert({
    motionLevel: 55,
    soundLevel: 10,
    personCount: 1,
    motionThreshold: 25,
    soundThreshold: 35,
    nowMs: 20000,
    lastAlertMs: 1000,
    isRoiActive: true,
  });

  assert.equal(zoneAlert?.kind, 'motion');
  assert.equal(zoneAlert?.label, 'Zone movement detected');
  assert.ok(zoneAlert?.valueText.includes('in zone'));
});

test('filterHeatmapByRoi zeroes out bins outside active ROI polygons', () => {
  const cribZone = [
    { x: 0, y: 0 },
    { x: 0.5, y: 0 },
    { x: 0.5, y: 0.5 },
    { x: 0, y: 0.5 },
  ];

  // 4x4 grid: index 0 is at (0.125, 0.125) inside zone, index 15 is at (0.875, 0.875) outside zone
  const heatmap = {
    cols: 4,
    rows: 4,
    bins: new Array(16).fill(0),
  };
  heatmap.bins[0] = 180;
  heatmap.bins[15] = 220;

  const filtered = filterHeatmapByRoi(heatmap, [cribZone]);
  assert.ok(filtered);
  assert.equal(filtered.bins[0], 180, 'Expected inside bin to be preserved');
  assert.equal(filtered.bins[15], 0, 'Expected outside bin to be zeroed out');
});

