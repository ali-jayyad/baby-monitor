import test from 'node:test';
import assert from 'node:assert/strict';
import { MotionHeatmapTracker } from './motionHeatmap';

function makeSolidFrame(cols: number, rows: number, luma: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(cols * rows * 4);
  for (let i = 0; i < cols * rows; i++) {
    const off = i * 4;
    buf[off] = luma;
    buf[off + 1] = luma;
    buf[off + 2] = luma;
    buf[off + 3] = 255;
  }
  return buf;
}

test('MotionHeatmapTracker outputs zero motion on stationary frames and peaks on localized change', () => {
  const tracker = new MotionHeatmapTracker(4, 3);
  const dark = makeSolidFrame(4, 3, 40);

  const first = tracker.updateFromRgba(dark, 0.55);
  assert.equal(first.motionLevel, 0);
  assert.equal(Math.max(...first.heatmap.bins), 0);

  const stationary = tracker.updateFromRgba(dark, 0.55);
  assert.equal(stationary.motionLevel, 0);

  // Move one cell (row 1, col 2 => index 6) from luma 40 to 220
  const moved = new Uint8ClampedArray(dark);
  const idx = 6 * 4;
  moved[idx] = 220;
  moved[idx + 1] = 220;
  moved[idx + 2] = 220;

  const afterMove = tracker.updateFromRgba(moved, 0.55);
  assert.ok(afterMove.motionLevel > 20);
  assert.ok(afterMove.heatmap.bins[6] > 150);
  assert.equal(afterMove.heatmap.bins[0], 0);

  // Stationary frames decay heat and reset clears all heat
  const cooled = tracker.updateFromRgba(moved, 0.55);
  assert.ok(cooled.heatmap.bins[6] < afterMove.heatmap.bins[6]);

  tracker.reset();
  const afterReset = tracker.updateFromRgba(moved, 0.55);
  assert.equal(afterReset.motionLevel, 0);
  assert.equal(Math.max(...afterReset.heatmap.bins), 0);
});
