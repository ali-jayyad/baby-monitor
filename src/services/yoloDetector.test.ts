import test from 'node:test';
import assert from 'node:assert/strict';
import {
  YOLO_INPUT_SIZE,
  computeLetterbox,
  decodeYolo26Output,
  rgbaToNchwFloat32,
} from './yoloDetector';

test('computeLetterbox preserves aspect ratio and centers padding', () => {
  const lb = computeLetterbox(640, 480, YOLO_INPUT_SIZE);
  assert.equal(lb.ratio, 1);
  assert.equal(lb.padX, 0);
  assert.equal(lb.padY, 80);
});

test('rgbaToNchwFloat32 packs normalized RGB channels in CHW order', () => {
  const size = 2;
  const rgba = new Uint8ClampedArray([
    255, 0, 0, 255,
    0, 255, 0, 255,
    0, 0, 255, 255,
    255, 255, 255, 255,
  ]);
  const out = rgbaToNchwFloat32(rgba, size);
  assert.equal(out.length, 3 * 4);
  assert.equal(out[0], 1);
  assert.equal(out[1], 0);
  assert.equal(out[4 + 1], 1);
  assert.equal(out[8 + 2], 1);
  assert.equal(out[8 + 3], 1);
});

test('decodeYolo26Output un-letterboxes coordinates and keeps only person class', () => {
  const lb = computeLetterbox(640, 480, 640);
  const rowCount = 3;
  const data = new Float32Array(rowCount * 6);

  // Row 0: person (class 0) in 640x640 letterboxed space -> y shifted by -80
  data.set([64, 180, 320, 460, 0.88, 0], 0);
  // Row 1: bottle (class 39) -> excluded in person-only baby monitor mode
  data.set([100, 120, 180, 260, 0.92, 39], 6);
  // Row 2: car (class 2) -> excluded
  data.set([10, 100, 200, 300, 0.95, 2], 12);

  const boxes = decodeYolo26Output(data, [1, rowCount, 6], lb, 0.1);
  assert.equal(boxes.length, 1);
  assert.equal(boxes[0].label, 'person');
  assert.equal(boxes[0].x1, 64);
  assert.equal(boxes[0].y1, 100);
  assert.equal(boxes[0].x2, 320);
  assert.equal(boxes[0].y2, 380);
});
