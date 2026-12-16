import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MONITOR_SETTINGS,
  StreamPacketAccumulator,
  decodeFrameEnvelope,
  encodeFrameEnvelope,
  filterDetections,
  frameStreamPacket,
  matchAllowedCocoClass,
} from './coco';

test('allowlist strictly keeps person (classId 0) and rejects non-person objects', () => {
  assert.equal(matchAllowedCocoClass(0, 'person')?.group, 'person');
  assert.equal(matchAllowedCocoClass(39, 'bottle'), null);
  assert.equal(matchAllowedCocoClass(41, 'cup'), null);
  assert.equal(matchAllowedCocoClass(63, 'laptop'), null);
  assert.equal(matchAllowedCocoClass(2, 'car'), null);
  assert.equal(matchAllowedCocoClass(0, 'bicycle'), null);
});

test('filterDetections enforces confidence threshold and person-only filter', () => {
  const raw = [
    { classId: 0, label: 'person', confidence: 0.82, x1: 10, y1: 10, x2: 100, y2: 200 },
    { classId: 0, label: 'person', confidence: 0.25, x1: 10, y1: 10, x2: 50, y2: 50 },
    { classId: 63, label: 'laptop', confidence: 0.91, x1: 40, y1: 40, x2: 120, y2: 100 },
  ];

  const defaultFiltered = filterDetections(raw, DEFAULT_MONITOR_SETTINGS);
  assert.deepEqual(
    defaultFiltered.map((d) => d.label),
    ['person'],
  );

  const disabledPerson = filterDetections(raw, {
    detectionEnabled: true,
    minConfidence: 0.2,
    groups: { person: false },
  });
  assert.equal(disabledPerson.length, 0);
});

test('binary envelope and chunked stream accumulator round-trip cleanly with motion heatmap', () => {
  const meta = {
    frameTimestamp: 1700000000123,
    detectionTimestamp: 1700000000110,
    width: 640,
    height: 480,
    generation: 3,
    videoFps: 29,
    detectionFps: 12,
    inferenceMs: 34,
    accelerator: 'WASM SIMD' as const,
    detections: [
      {
        classId: 0,
        label: 'person',
        group: 'person' as const,
        confidence: 0.91,
        x1: 20,
        y1: 30,
        x2: 200,
        y2: 400,
      },
    ],
    motionLevel: 18,
    motionHeatmap: {
      cols: 4,
      rows: 3,
      bins: [0, 0, 120, 200, 0, 10, 40, 80, 0, 0, 0, 0],
    },
  };
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9]);
  const envelope = encodeFrameEnvelope(meta, jpeg);
  const packet = frameStreamPacket(envelope);

  const acc = new StreamPacketAccumulator();
  const out1 = acc.push(packet.subarray(0, 17));
  assert.equal(out1.length, 0);
  const out2 = acc.push(packet.subarray(17));
  assert.equal(out2.length, 1);

  const decoded = decodeFrameEnvelope(out2[0]);
  assert.deepEqual(decoded.metadata, meta);
  assert.deepEqual(Array.from(decoded.jpegBytes), Array.from(jpeg));
});
