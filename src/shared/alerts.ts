import type { FilteredDetectionBox, MonitorBatteryStatus, MotionHeatmapGrid } from './coco';

export type NurseryEventKind = 'motion' | 'sound' | 'person' | 'battery';

export interface AlertClipFrame {
  timestamp: number;
  url: string;
}

export interface AlertClipData {
  frames: AlertClipFrame[];
  posterUrl: string;
  durationMs: number;
}

export interface NurseryEvent {
  id: string;
  kind: NurseryEventKind;
  label: string;
  valueText: string;
  timestamp: number;
  clip?: AlertClipData | null;
}

export interface AlertEvaluationInput {
  motionLevel: number;
  soundLevel: number;
  personCount: number;
  motionThreshold: number;
  soundThreshold: number;
  nowMs: number;
  lastAlertMs: number;
  cooldownMs?: number;
  isRoiActive?: boolean;
}

export interface RoiPoint {
  x: number;
  y: number;
}

/**
 * Standard ray-casting point-in-polygon check with normalized (0..1) coordinates.
 */
export function isPointInPolygon(
  point: RoiPoint,
  polygon: readonly RoiPoint[],
): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersect =
      yi > point.y !== yj > point.y &&
      point.x < ((xj - xi) * (point.y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Returns true if point lies inside ANY of the provided polygons.
 */
export function isPointInAnyPolygon(
  point: RoiPoint,
  polygons: readonly (readonly RoiPoint[])[],
): boolean {
  for (const poly of polygons) {
    if (poly.length >= 3 && isPointInPolygon(point, poly)) {
      return true;
    }
  }
  return false;
}

/**
 * Computes motion activity level (0..100) specifically inside the active ROI polygons
 * using the motion heatmap grid.
 */
export function computeRoiMotionLevel(
  heatmap: MotionHeatmapGrid | null | undefined,
  polygons: readonly (readonly RoiPoint[])[],
  fallbackMotionLevel: number = 0,
): number {
  const activePolys = polygons.filter((p) => p.length >= 3);
  if (activePolys.length === 0) {
    return fallbackMotionLevel;
  }
  if (!heatmap || heatmap.cols <= 0 || heatmap.rows <= 0 || !heatmap.bins) {
    return fallbackMotionLevel;
  }

  let maxInside = 0;
  let sumInside = 0;
  let countInside = 0;

  const cols = heatmap.cols;
  const rows = heatmap.rows;
  const bins = heatmap.bins;

  for (let r = 0; r < rows; r++) {
    const cy = (r + 0.5) / rows;
    for (let c = 0; c < cols; c++) {
      const cx = (c + 0.5) / cols;
      if (isPointInAnyPolygon({ x: cx, y: cy }, activePolys)) {
        const val = bins[r * cols + c] || 0;
        if (val > maxInside) maxInside = val;
        sumInside += val;
        countInside++;
      }
    }
  }

  if (countInside === 0) {
    for (const poly of activePolys) {
      for (const pt of poly) {
        const c = Math.min(cols - 1, Math.max(0, Math.floor(pt.x * cols)));
        const r = Math.min(rows - 1, Math.max(0, Math.floor(pt.y * rows)));
        const val = bins[r * cols + c] || 0;
        if (val > maxInside) maxInside = val;
        sumInside += val;
        countInside++;
      }
    }
  }

  if (countInside === 0) return 0;
  // Scaled 0..100 motion level in ROI
  const maxScaled = Math.min(100, Math.round((maxInside / 255) * 100));
  const avgScaled = Math.min(100, Math.round((sumInside / countInside / 255) * 100 * 2));
  return Math.max(maxScaled, avgScaled);
}

/**
 * Keeps only detection boxes whose center lies inside any active ROI polygon.
 */
export function filterDetectionsByRoi(
  detections: readonly FilteredDetectionBox[],
  polygons: readonly (readonly RoiPoint[])[],
  frameWidth: number,
  frameHeight: number,
): FilteredDetectionBox[] {
  const activePolys = polygons.filter((p) => p.length >= 3);
  if (activePolys.length === 0 || frameWidth <= 0 || frameHeight <= 0) {
    return [...detections];
  }
  return detections.filter((det) => {
    const cx = (det.x1 + det.x2) / 2 / frameWidth;
    const cy = (det.y1 + det.y2) / 2 / frameHeight;
    return isPointInAnyPolygon({ x: cx, y: cy }, activePolys);
  });
}

export const ZOOM_PRESETS = [1, 1.5, 2] as const;

export function nextZoomPreset(current: number): number {
  const idx = ZOOM_PRESETS.indexOf(current as (typeof ZOOM_PRESETS)[number]);
  if (idx === -1) return ZOOM_PRESETS[0];
  return ZOOM_PRESETS[(idx + 1) % ZOOM_PRESETS.length];
}

/**
 * Converts Web Audio `getByteTimeDomainData` (centered at 128) into a
 * smooth perceptual 0..100 nursery sound activity percentage.
 */
export function computeAudioLevelPercent(samples: Uint8Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const centered = (samples[i] - 128) / 128;
    sumSq += centered * centered;
  }
  const rms = Math.sqrt(sumSq / samples.length);
  // Perceptual curve: quiet room (~0.008 RMS) stays <5%, speech/crying (~0.15-0.4) hits 45-95%
  const scaled = Math.min(1, Math.max(0, (rms - 0.006) / 0.28));
  return Math.round(Math.pow(scaled, 0.72) * 100);
}

/**
 * Evaluates live motion, sound, and person count against thresholds with cooldown gating.
 */
export function evaluateNurseryAlert(input: AlertEvaluationInput): NurseryEvent | null {
  const cooldown = input.cooldownMs ?? 6000;
  if (input.nowMs - input.lastAlertMs < cooldown) {
    return null;
  }

  if (input.soundLevel >= input.soundThreshold) {
    return {
      id: `sound-${input.nowMs}`,
      kind: 'sound',
      label: 'Nursery sound detected',
      valueText: `${Math.round(input.soundLevel)}% level`,
      timestamp: input.nowMs,
    };
  }

  if (input.motionLevel >= input.motionThreshold) {
    return {
      id: `motion-${input.nowMs}`,
      kind: 'motion',
      label: input.isRoiActive ? 'Zone movement detected' : 'Movement spike',
      valueText: input.isRoiActive
        ? `${Math.round(input.motionLevel)}% in zone`
        : `${Math.round(input.motionLevel)}% motion`,
      timestamp: input.nowMs,
    };
  }

  if (input.personCount > 0) {
    return {
      id: `person-${input.nowMs}`,
      kind: 'person',
      label: input.personCount === 1 ? 'Person in crib view' : `${input.personCount} people in view`,
      valueText: `${input.personCount} detected`,
      timestamp: input.nowMs,
    };
  }

  return null;
}

export function formatClockTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export type NurseryActivityTone = 'standby' | 'quiet' | 'stirring' | 'active';

export interface NurseryActivitySummary {
  tone: NurseryActivityTone;
  label: string;
}

export function summarizeNurseryActivity(input: {
  cameraRunning: boolean;
  motionLevel: number;
  soundLevel: number;
  soundEnabled: boolean;
}): NurseryActivitySummary {
  if (!input.cameraRunning) {
    return { tone: 'standby', label: 'Standby' };
  }
  const sound = input.soundEnabled ? input.soundLevel : 0;
  if (sound >= 35) {
    return { tone: 'active', label: 'Loud sound' };
  }
  if (input.motionLevel >= 25) {
    return { tone: 'active', label: 'Active' };
  }
  if (sound >= 14 || input.motionLevel >= 8) {
    return { tone: 'stirring', label: 'Stirring' };
  }
  return { tone: 'quiet', label: 'Quiet' };
}

export function formatRelativeSeenTime(
  lastSeenMs: number | null,
  nowMs: number,
  personCurrentlyVisible: boolean,
): string | null {
  if (personCurrentlyVisible) {
    return 'Person in view';
  }
  if (!lastSeenMs || lastSeenMs <= 0) {
    return null;
  }
  const elapsedSec = Math.max(0, Math.floor((nowMs - lastSeenMs) / 1000));
  if (elapsedSec < 45) {
    return 'Person detected just now';
  }
  const mins = Math.floor(elapsedSec / 60);
  if (mins < 60) {
    return `Person detected ${mins}m ago`;
  }
  const hours = Math.floor(mins / 60);
  return `Person detected ${hours}h ago`;
}

/**
 * Evaluates monitor phone battery status for unplugged transitions or low battery warnings.
 */
export function evaluateBatteryAlert(
  battery: MonitorBatteryStatus | null | undefined,
  prevBattery: MonitorBatteryStatus | null | undefined,
  lastBatteryAlertMs: number,
  nowMs: number,
  cooldownMs: number = 300_000,
): NurseryEvent | null {
  if (!battery || !battery.supported || battery.charging) {
    return null;
  }

  const level = Math.max(0, Math.min(100, Math.round(battery.level)));
  const wasCharging = Boolean(prevBattery?.supported && prevBattery.charging);
  const crossedLowThreshold =
    level <= 20 &&
    (prevBattery === null ||
      prevBattery === undefined ||
      prevBattery.level > 20 ||
      (level <= 10 && prevBattery.level > 10));

  if (wasCharging) {
    return {
      id: `battery-unplugged-${nowMs}`,
      kind: 'battery',
      label: level <= 20 ? 'Monitor unplugged & low battery' : 'Monitor charger unplugged',
      valueText: `${level}% battery`,
      timestamp: nowMs,
    };
  }

  if (level <= 20 && (crossedLowThreshold || nowMs - lastBatteryAlertMs >= cooldownMs)) {
    return {
      id: `battery-low-${nowMs}`,
      kind: 'battery',
      label: level <= 10 ? 'Monitor battery critical' : 'Monitor battery low',
      valueText: `${level}% remaining`,
      timestamp: nowMs,
    };
  }

  return null;
}

/**
 * Masks out motion heatmap bins falling outside active ROI polygons.
 */
export function filterHeatmapByRoi(
  heatmap: MotionHeatmapGrid | null | undefined,
  polygons: readonly (readonly RoiPoint[])[],
): MotionHeatmapGrid | null {
  if (!heatmap || !heatmap.bins) return heatmap ?? null;
  const activePolys = polygons.filter((p) => p.length >= 3);
  if (activePolys.length === 0) return heatmap;
  const cols = heatmap.cols;
  const rows = heatmap.rows;
  const newBins = new Array(heatmap.bins.length).fill(0);
  let includedAny = false;
  for (let r = 0; r < rows; r++) {
    const cy = (r + 0.5) / rows;
    for (let c = 0; c < cols; c++) {
      const cx = (c + 0.5) / cols;
      if (isPointInAnyPolygon({ x: cx, y: cy }, activePolys)) {
        const idx = r * cols + c;
        newBins[idx] = heatmap.bins[idx] || 0;
        includedAny = true;
      }
    }
  }
  if (!includedAny) {
    for (const poly of activePolys) {
      for (const pt of poly) {
        const c = Math.min(cols - 1, Math.max(0, Math.floor(pt.x * cols)));
        const r = Math.min(rows - 1, Math.max(0, Math.floor(pt.y * rows)));
        const idx = r * cols + c;
        newBins[idx] = heatmap.bins[idx] || 0;
      }
    }
  }
  return { ...heatmap, bins: newBins };
}
