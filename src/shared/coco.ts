export type DetectionGroupId = 'person';

export type ResolutionPreset = 'low' | 'medium' | 'high';
export type OverlayMode = 'smooth' | 'exact';
export type FrameRateMode = 'auto' | 'fixed30';
export type CameraFacing = 'environment' | 'user';
export type AcceleratorKind = 'WebGPU' | 'WASM SIMD' | 'Off';

export interface ResolutionSpec {
  id: ResolutionPreset;
  label: string;
  width: number;
  height: number;
  jpegQuality: number;
}

export const RESOLUTION_PRESETS: Record<ResolutionPreset, ResolutionSpec> = {
  low: { id: 'low', label: '320×240', width: 320, height: 240, jpegQuality: 0.7 },
  medium: { id: 'medium', label: '640×480', width: 640, height: 480, jpegQuality: 0.7 },
  high: { id: 'high', label: '1280×720', width: 1280, height: 720, jpegQuality: 0.6 },
};

export interface DetectionGroupsEnabled {
  person: boolean;
}

export interface MonitorSettings {
  detectionEnabled: boolean;
  motionHeatmapEnabled: boolean;
  motionSensitivity: number; // 0.10 to 1.00
  audioEnabled: boolean;
  overlayMode: OverlayMode;
  resolution: ResolutionPreset;
  frameRateMode: FrameRateMode;
  cameraFacing: CameraFacing;
  groups: DetectionGroupsEnabled;
  minConfidence: number; // 0.10 to 0.95
  roiPolygons?: { x: number; y: number }[][];
}

export const DEFAULT_MONITOR_SETTINGS: MonitorSettings = {
  detectionEnabled: true,
  motionHeatmapEnabled: true,
  motionSensitivity: 0.55,
  audioEnabled: true,
  overlayMode: 'smooth',
  resolution: 'medium',
  frameRateMode: 'auto',
  cameraFacing: 'environment',
  groups: {
    person: true,
  },
  minConfidence: 0.4,
};

// Standard 80 COCO class names ordered by class ID (0..79)
export const COCO_CLASS_NAMES: readonly string[] = [
  'person', 'bicycle', 'car', 'motorcycle', 'airplane', 'bus', 'train', 'truck', 'boat', 'traffic light',
  'fire hydrant', 'stop sign', 'parking meter', 'bench', 'bird', 'cat', 'dog', 'horse', 'sheep', 'cow',
  'elephant', 'bear', 'zebra', 'giraffe', 'backpack', 'umbrella', 'handbag', 'tie', 'suitcase', 'frisbee',
  'skis', 'snowboard', 'sports ball', 'kite', 'baseball bat', 'baseball glove', 'skateboard', 'surfboard',
  'tennis racket', 'bottle', 'wine glass', 'cup', 'fork', 'knife', 'spoon', 'bowl', 'banana', 'apple',
  'sandwich', 'orange', 'broccoli', 'carrot', 'hot dog', 'pizza', 'donut', 'cake', 'chair', 'couch',
  'potted plant', 'bed', 'dining table', 'toilet', 'tv', 'laptop', 'mouse', 'remote', 'keyboard',
  'cell phone', 'microwave', 'oven', 'toaster', 'sink', 'refrigerator', 'book', 'clock', 'vase',
  'scissors', 'teddy bear', 'hair drier', 'toothbrush',
];

export interface AllowedCocoClass {
  classId: number;
  label: string;
  group: DetectionGroupId;
}

// Baby monitor mode: strictly allow person detection (classId 0) only
export const ALLOWED_COCO_CLASSES: readonly AllowedCocoClass[] = [
  { classId: 0, label: 'person', group: 'person' },
];

export interface GroupDefinition {
  id: DetectionGroupId;
  title: string;
  labels: string[];
}

export const DETECTION_GROUPS: readonly GroupDefinition[] = [
  {
    id: 'person',
    title: 'Person',
    labels: ['person'],
  },
];

const ALLOWLIST_BY_ID = new Map<number, AllowedCocoClass>(
  ALLOWED_COCO_CLASSES.map((entry) => [entry.classId, entry]),
);

export interface RawDetectionBox {
  classId: number;
  label: string;
  confidence: number;
  // Upright image pixel coordinates
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface FilteredDetectionBox extends RawDetectionBox {
  group: DetectionGroupId;
}

export interface MotionHeatmapGrid {
  cols: number;
  rows: number;
  // Quantized heat intensity per cell (0..255)
  bins: number[];
}

export function matchAllowedCocoClass(classId: number, label?: string): AllowedCocoClass | null {
  const entry = ALLOWLIST_BY_ID.get(classId);
  if (!entry) return null;
  if (label !== undefined && label !== entry.label) return null;
  return entry;
}

export function filterDetections(
  rawBoxes: readonly RawDetectionBox[],
  settings: Pick<MonitorSettings, 'detectionEnabled' | 'groups' | 'minConfidence'>,
): FilteredDetectionBox[] {
  if (!settings.detectionEnabled) return [];
  const threshold = clampConfidence(settings.minConfidence);
  const filtered: FilteredDetectionBox[] = [];
  for (const box of rawBoxes) {
    if (!Number.isFinite(box.confidence) || box.confidence < threshold) continue;
    const allowed = matchAllowedCocoClass(box.classId, box.label);
    if (!allowed) continue;
    if (!settings.groups[allowed.group]) continue;
    if (box.x2 <= box.x1 || box.y2 <= box.y1) continue;
    filtered.push({
      classId: allowed.classId,
      label: allowed.label,
      group: allowed.group,
      confidence: box.confidence,
      x1: box.x1,
      y1: box.y1,
      x2: box.x2,
      y2: box.y2,
    });
  }
  return filtered;
}

export function clampConfidence(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_MONITOR_SETTINGS.minConfidence;
  return Math.min(0.95, Math.max(0.1, Math.round(value * 100) / 100));
}

export function clampSensitivity(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_MONITOR_SETTINGS.motionSensitivity;
  return Math.min(1, Math.max(0.1, Math.round(value * 100) / 100));
}

export interface MonitorBatteryStatus {
  supported: boolean;
  level: number; // 0..100 integer percentage
  charging: boolean;
  updatedAt: number;
}

export type LullabyTrackId =
  | 'white_noise'
  | 'rain'
  | 'shushing'
  | 'lullaby'
  | 'twinkle'
  | 'cradle_harp'
  | 'moonlight'
  | 'kalimba';

export interface LullabyTrackInfo {
  id: LullabyTrackId;
  label: string;
  subtitle: string;
  category: 'lullaby' | 'ambient';
}

export const LULLABY_TRACKS: readonly LullabyTrackInfo[] = [
  { id: 'lullaby', label: 'Brahms Lullaby', subtitle: 'Classic music box', category: 'lullaby' },
  { id: 'twinkle', label: 'Twinkle Star', subtitle: 'Soft celesta chime', category: 'lullaby' },
  { id: 'cradle_harp', label: 'Cradle Harp', subtitle: 'Warm plucked arpeggio', category: 'lullaby' },
  { id: 'moonlight', label: 'Moonlight Waltz', subtitle: 'Slow sleepy chimes', category: 'lullaby' },
  { id: 'kalimba', label: 'Dream Kalimba', subtitle: 'Cozy thumb piano', category: 'lullaby' },
  { id: 'white_noise', label: 'White noise', subtitle: 'Soft fan hum', category: 'ambient' },
  { id: 'rain', label: 'Warm rain', subtitle: 'Gentle rainfall', category: 'ambient' },
  { id: 'shushing', label: 'Shushing', subtitle: 'Steady hush', category: 'ambient' },
];

export interface LullabyState {
  playing: boolean;
  track: LullabyTrackId;
  volume: number; // 0.05..1
  timerMinutes: number | null;
  endsAt: number | null;
}

export const DEFAULT_LULLABY_STATE: LullabyState = {
  playing: false,
  track: 'white_noise',
  volume: 0.45,
  timerMinutes: 30,
  endsAt: null,
};

export function clampLullabyVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_LULLABY_STATE.volume;
  return Math.min(1, Math.max(0.05, Math.round(value * 100) / 100));
}

export function sanitizeLullabyCommand(
  cmd: unknown,
  prev: LullabyState,
  nowMs: number = Date.now(),
): LullabyState {
  if (!cmd || typeof cmd !== 'object') return prev;
  const raw = cmd as Partial<LullabyState>;

  const validTrack = LULLABY_TRACKS.some((t) => t.id === raw.track)
    ? (raw.track as LullabyTrackId)
    : prev.track;

  const playing = typeof raw.playing === 'boolean' ? raw.playing : prev.playing;
  const volume =
    typeof raw.volume === 'number' ? clampLullabyVolume(raw.volume) : prev.volume;

  let timerMinutes = prev.timerMinutes;
  if (raw.timerMinutes === null) {
    timerMinutes = null;
  } else if (
    typeof raw.timerMinutes === 'number' &&
    Number.isFinite(raw.timerMinutes) &&
    raw.timerMinutes >= 1 &&
    raw.timerMinutes <= 240
  ) {
    timerMinutes = Math.round(raw.timerMinutes);
  }

  let endsAt: number | null = null;
  if (playing) {
    if (timerMinutes !== null) {
      const shouldResetTimer =
        !prev.playing || raw.timerMinutes !== undefined || prev.endsAt === null;
      endsAt = shouldResetTimer ? nowMs + timerMinutes * 60_000 : prev.endsAt;
    } else {
      endsAt = null;
    }
  }

  return {
    playing,
    track: validTrack,
    volume,
    timerMinutes,
    endsAt,
  };
}

export function sanitizeRemoteSettingsPatch(patch: unknown): Partial<MonitorSettings> {
  if (!patch || typeof patch !== 'object') return {};
  const raw = patch as Record<string, unknown>;
  const clean: Partial<MonitorSettings> = {};

  if (typeof raw.detectionEnabled === 'boolean') {
    clean.detectionEnabled = raw.detectionEnabled;
  }
  if (typeof raw.motionHeatmapEnabled === 'boolean') {
    clean.motionHeatmapEnabled = raw.motionHeatmapEnabled;
  }
  if (typeof raw.motionSensitivity === 'number') {
    clean.motionSensitivity = clampSensitivity(raw.motionSensitivity);
  }
  if (typeof raw.audioEnabled === 'boolean') {
    clean.audioEnabled = raw.audioEnabled;
  }
  if (typeof raw.minConfidence === 'number') {
    clean.minConfidence = clampConfidence(raw.minConfidence);
  }
  if (raw.overlayMode === 'smooth' || raw.overlayMode === 'exact') {
    clean.overlayMode = raw.overlayMode;
  }
  if (raw.resolution === 'low' || raw.resolution === 'medium' || raw.resolution === 'high') {
    clean.resolution = raw.resolution;
  }
  if (raw.frameRateMode === 'auto' || raw.frameRateMode === 'fixed30') {
    clean.frameRateMode = raw.frameRateMode;
  }
  if (raw.cameraFacing === 'environment' || raw.cameraFacing === 'user') {
    clean.cameraFacing = raw.cameraFacing;
  }
  if (Array.isArray(raw.roiPolygons)) {
    clean.roiPolygons = (raw.roiPolygons as unknown[])
      .filter((poly): poly is { x: number; y: number }[] => Array.isArray(poly))
      .map((poly) =>
        poly
          .filter(
            (pt): pt is { x: number; y: number } =>
              Boolean(pt) &&
              typeof pt === 'object' &&
              typeof (pt as { x?: unknown }).x === 'number' &&
              typeof (pt as { y?: unknown }).y === 'number',
          )
          .map((pt) => ({
            x: Math.min(1, Math.max(0, pt.x)),
            y: Math.min(1, Math.max(0, pt.y)),
          })),
      )
      .slice(0, 5);
  }
  return clean;
}

export interface FrameMetadata {
  frameTimestamp: number;
  detectionTimestamp: number | null;
  width: number;
  height: number;
  generation: number;
  videoFps: number;
  detectionFps: number;
  inferenceMs: number | null;
  accelerator: AcceleratorKind;
  detections: FilteredDetectionBox[];
  motionLevel?: number; // 0..100
  soundLevel?: number; // 0..100
  motionHeatmap?: MotionHeatmapGrid | null;
}

export interface MonitorStatusSnapshot {
  version: string;
  cameraRunning: boolean;
  sourceKind: 'camera' | 'none';
  torchSupported: boolean;
  torchOn: boolean;
  torchPending: boolean;
  audioSupported?: boolean;
  streamReady: boolean;
  modelState: 'idle' | 'loading' | 'ready' | 'error';
  modelName: string;
  modelError: string | null;
  cameraError: string | null;
  accelerator: AcceleratorKind;
  videoFps: number;
  detectionFps: number;
  inferenceMs: number | null;
  motionLevel?: number;
  soundLevel?: number;
  lastFrameTimestamp: number | null;
  settings: MonitorSettings;
  battery?: MonitorBatteryStatus | null;
  lullaby?: LullabyState;
  transports: string[];
}

/**
 * Encodes `[4-byte BE JSON length][UTF-8 JSON][JPEG bytes]`.
 */
export function encodeFrameEnvelope(metadata: FrameMetadata, jpegBytes: Uint8Array): Uint8Array {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(metadata));
  const out = new Uint8Array(4 + jsonBytes.byteLength + jpegBytes.byteLength);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  view.setUint32(0, jsonBytes.byteLength, false);
  out.set(jsonBytes, 4);
  out.set(jpegBytes, 4 + jsonBytes.byteLength);
  return out;
}

/**
 * Decodes `[4-byte BE JSON length][UTF-8 JSON][JPEG bytes]`.
 */
export function decodeFrameEnvelope(envelope: Uint8Array): {
  metadata: FrameMetadata;
  jpegBytes: Uint8Array;
} {
  if (envelope.byteLength < 8) {
    throw new Error('Frame envelope too short');
  }
  const view = new DataView(envelope.buffer, envelope.byteOffset, envelope.byteLength);
  const jsonLen = view.getUint32(0, false);
  if (4 + jsonLen > envelope.byteLength) {
    throw new Error('Corrupt frame envelope length');
  }
  const jsonSlice = envelope.subarray(4, 4 + jsonLen);
  const metadata = JSON.parse(new TextDecoder().decode(jsonSlice)) as FrameMetadata;
  const jpegBytes = envelope.subarray(4 + jsonLen);
  return { metadata, jpegBytes };
}

/**
 * Wraps an envelope with `[4-byte BE envelope length][envelope]` for continuous HTTP streaming.
 */
export function frameStreamPacket(envelope: Uint8Array): Uint8Array {
  const packet = new Uint8Array(4 + envelope.byteLength);
  const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
  view.setUint32(0, envelope.byteLength, false);
  packet.set(envelope, 4);
  return packet;
}

/**
 * Incremental parser for `[4-byte BE envelope length][envelope]` across arbitrary chunk boundaries.
 */
export class StreamPacketAccumulator {
  private buffer: Uint8Array = new Uint8Array(0);

  push(chunk: Uint8Array): Uint8Array[] {
    if (chunk.byteLength === 0) return [];
    const merged = new Uint8Array(this.buffer.byteLength + chunk.byteLength);
    merged.set(this.buffer, 0);
    merged.set(chunk, this.buffer.byteLength);
    this.buffer = merged;

    const packets: Uint8Array[] = [];
    let offset = 0;
    while (this.buffer.byteLength - offset >= 4) {
      const view = new DataView(this.buffer.buffer, this.buffer.byteOffset + offset, 4);
      const packetLen = view.getUint32(0, false);
      if (packetLen === 0 || packetLen > 16 * 1024 * 1024) {
        throw new Error(`Invalid stream packet length: ${packetLen}`);
      }
      if (this.buffer.byteLength - offset - 4 < packetLen) {
        break;
      }
      const packet = this.buffer.slice(offset + 4, offset + 4 + packetLen);
      packets.push(packet);
      offset += 4 + packetLen;
    }

    if (offset > 0) {
      this.buffer = this.buffer.slice(offset);
    }
    return packets;
  }

  reset(): void {
    this.buffer = new Uint8Array(0);
  }
}
