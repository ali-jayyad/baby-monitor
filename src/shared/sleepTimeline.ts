import type { NurseryActivityTone } from './alerts';

export type SleepStageKind = 'quiet' | 'stirring' | 'active' | 'crying';

export interface SleepTimelineSegment {
  stage: SleepStageKind;
  startMs: number;
  endMs: number;
  peakMotion: number;
  peakSound: number;
}

export interface SleepSessionState {
  startedAt: number;
  updatedAt: number;
  segments: SleepTimelineSegment[];
}

export interface SleepSummary {
  hasData: boolean;
  startedAt: number;
  totalMonitoredMs: number;
  quietSleepMs: number;
  stirringMs: number;
  awakeOrActiveMs: number;
  quietPercent: number;
  longestQuietStretchMs: number;
  stirringCount: number;
  wakeupCount: number;
  currentStage: SleepStageKind;
  currentStageDurationMs: number;
}

export const SLEEP_TIMELINE_STORAGE_KEY = 'local_nest_sleep_timeline_v1';
const MAX_TIMELINE_AGE_MS = 16 * 60 * 60 * 1000; // 16 hours overnight window
const MAX_SEGMENTS = 240;
const MIN_STAGE_DWELL_MS = 4_000; // avoid noisy 1-frame flicker splits

export function mapActivityToSleepStage(input: {
  tone: NurseryActivityTone;
  soundLevel: number;
  motionLevel: number;
  soundEnabled: boolean;
}): SleepStageKind {
  const sound = input.soundEnabled ? input.soundLevel : 0;
  if (sound >= 35) return 'crying';
  if (input.tone === 'active' || input.motionLevel >= 25) return 'active';
  if (input.tone === 'stirring' || sound >= 14 || input.motionLevel >= 8) return 'stirring';
  return 'quiet';
}

export function createEmptySleepSession(nowMs: number = Date.now()): SleepSessionState {
  return {
    startedAt: nowMs,
    updatedAt: nowMs,
    segments: [],
  };
}

export function appendSleepSample(
  session: SleepSessionState,
  stage: SleepStageKind,
  nowMs: number,
  motionLevel: number,
  soundLevel: number,
): SleepSessionState {
  const cleanMotion = Math.max(0, Math.min(100, Math.round(motionLevel)));
  const cleanSound = Math.max(0, Math.min(100, Math.round(soundLevel)));
  const cutoff = nowMs - MAX_TIMELINE_AGE_MS;

  // Prune stale segments older than 16h and clamp boundaries
  const segments = session.segments
    .filter((seg) => seg.endMs > cutoff && seg.endMs >= seg.startMs)
    .map((seg) => ({
      ...seg,
      startMs: Math.max(cutoff, seg.startMs),
    }));

  if (segments.length === 0) {
    return {
      startedAt: nowMs,
      updatedAt: nowMs,
      segments: [
        {
          stage,
          startMs: nowMs,
          endMs: nowMs,
          peakMotion: cleanMotion,
          peakSound: cleanSound,
        },
      ],
    };
  }

  const last = segments[segments.length - 1];
  // If viewer disconnected for >10 minutes, start a fresh segment rather than stretching old state
  const gapMs = nowMs - last.endMs;
  if (gapMs > 10 * 60_000) {
    segments.push({
      stage,
      startMs: nowMs,
      endMs: nowMs,
      peakMotion: cleanMotion,
      peakSound: cleanSound,
    });
  } else if (last.stage === stage) {
    last.endMs = Math.max(last.endMs, nowMs);
    last.peakMotion = Math.max(last.peakMotion, cleanMotion);
    last.peakSound = Math.max(last.peakSound, cleanSound);
  } else {
    // Allow immediate escalation to active/crying, debounce brief dips back to quiet
    const isEscalation =
      stage === 'crying' ||
      (stage === 'active' && last.stage !== 'crying') ||
      (stage === 'stirring' && last.stage === 'quiet');
    const lastDuration = last.endMs - last.startMs;

    if (!isEscalation && lastDuration < MIN_STAGE_DWELL_MS) {
      // Short transient blip didn't settle — extend current segment or flip softly
      last.endMs = Math.max(last.endMs, nowMs);
    } else {
      last.endMs = Math.max(last.endMs, nowMs);
      segments.push({
        stage,
        startMs: nowMs,
        endMs: nowMs,
        peakMotion: cleanMotion,
        peakSound: cleanSound,
      });
    }
  }

  const trimmed =
    segments.length > MAX_SEGMENTS ? segments.slice(segments.length - MAX_SEGMENTS) : segments;

  return {
    startedAt: trimmed[0]?.startMs ?? nowMs,
    updatedAt: nowMs,
    segments: trimmed,
  };
}

export function computeSleepSummary(
  session: SleepSessionState,
  nowMs: number = Date.now(),
): SleepSummary {
  const segments = session.segments;
  if (segments.length === 0) {
    return {
      hasData: false,
      startedAt: nowMs,
      totalMonitoredMs: 0,
      quietSleepMs: 0,
      stirringMs: 0,
      awakeOrActiveMs: 0,
      quietPercent: 0,
      longestQuietStretchMs: 0,
      stirringCount: 0,
      wakeupCount: 0,
      currentStage: 'quiet',
      currentStageDurationMs: 0,
    };
  }

  let quietSleepMs = 0;
  let stirringMs = 0;
  let awakeOrActiveMs = 0;
  let longestQuietStretchMs = 0;
  let currentQuietRunMs = 0;
  let stirringCount = 0;
  let wakeupCount = 0;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const dur = Math.max(0, seg.endMs - seg.startMs);
    if (seg.stage === 'quiet') {
      quietSleepMs += dur;
      currentQuietRunMs += dur;
      if (currentQuietRunMs > longestQuietStretchMs) {
        longestQuietStretchMs = currentQuietRunMs;
      }
    } else {
      currentQuietRunMs = 0;
      if (seg.stage === 'stirring') {
        stirringMs += dur;
        stirringCount += 1;
      } else {
        awakeOrActiveMs += dur;
        wakeupCount += 1;
      }
    }
  }

  const totalMonitoredMs = quietSleepMs + stirringMs + awakeOrActiveMs;
  const quietPercent =
    totalMonitoredMs > 0 ? Math.round((quietSleepMs / totalMonitoredMs) * 100) : 0;
  const last = segments[segments.length - 1];

  return {
    hasData: true,
    startedAt: segments[0].startMs,
    totalMonitoredMs,
    quietSleepMs,
    stirringMs,
    awakeOrActiveMs,
    quietPercent,
    longestQuietStretchMs,
    stirringCount,
    wakeupCount,
    currentStage: last.stage,
    currentStageDurationMs: Math.max(0, Math.max(nowMs, last.endMs) - last.startMs),
  };
}

export function formatDurationCompact(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const totalSec = Math.floor(safe / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const totalMin = Math.floor(totalSec / 60);
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

export function loadSleepSession(nowMs: number = Date.now()): SleepSessionState {
  if (typeof localStorage === 'undefined') return createEmptySleepSession(nowMs);
  try {
    const raw = localStorage.getItem(SLEEP_TIMELINE_STORAGE_KEY);
    if (!raw) return createEmptySleepSession(nowMs);
    const parsed = JSON.parse(raw) as Partial<SleepSessionState>;
    if (!parsed || !Array.isArray(parsed.segments)) {
      return createEmptySleepSession(nowMs);
    }
    const cutoff = nowMs - MAX_TIMELINE_AGE_MS;
    const validStages = new Set<SleepStageKind>(['quiet', 'stirring', 'active', 'crying']);
    const segments: SleepTimelineSegment[] = [];
    for (const seg of parsed.segments) {
      if (
        seg &&
        typeof seg === 'object' &&
        validStages.has(seg.stage) &&
        typeof seg.startMs === 'number' &&
        typeof seg.endMs === 'number' &&
        Number.isFinite(seg.startMs) &&
        Number.isFinite(seg.endMs) &&
        seg.endMs >= seg.startMs &&
        seg.endMs > cutoff
      ) {
        segments.push({
          stage: seg.stage,
          startMs: Math.max(cutoff, seg.startMs),
          endMs: seg.endMs,
          peakMotion: typeof seg.peakMotion === 'number' ? seg.peakMotion : 0,
          peakSound: typeof seg.peakSound === 'number' ? seg.peakSound : 0,
        });
      }
    }
    if (segments.length === 0) return createEmptySleepSession(nowMs);
    return {
      startedAt: segments[0].startMs,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : nowMs,
      segments,
    };
  } catch {
    return createEmptySleepSession(nowMs);
  }
}

export function saveSleepSession(session: SleepSessionState): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(SLEEP_TIMELINE_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // ignore quota errors
  }
}

export function clearSleepSession(nowMs: number = Date.now()): SleepSessionState {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(SLEEP_TIMELINE_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  return createEmptySleepSession(nowMs);
}
