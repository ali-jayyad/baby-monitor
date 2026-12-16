export type NurseryEventKind = 'motion' | 'sound' | 'person';

export interface NurseryEvent {
  id: string;
  kind: NurseryEventKind;
  label: string;
  valueText: string;
  timestamp: number;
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
      label: 'Movement spike',
      valueText: `${Math.round(input.motionLevel)}% motion`,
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

