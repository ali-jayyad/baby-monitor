import { normalizePairingCode } from './signaling';

export const LAST_CAMERA_STORAGE_KEY = 'local_nest_last_camera_v1';
export const VOX_SETTINGS_STORAGE_KEY = 'local_nest_vox_v1';
export const DEFAULT_VOX_THRESHOLD = 16;
export const DEFAULT_VOX_HANG_MS = 6_000;
const LAST_CAMERA_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface SavedCameraBookmark {
  code: string;
  savedAt: number;
}

export interface VoxSettings {
  enabled: boolean;
  threshold: number; // 8..45
}

export function loadSavedCameraBookmark(
  nowMs: number = Date.now(),
): SavedCameraBookmark | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LAST_CAMERA_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedCameraBookmark>;
    const code = typeof parsed.code === 'string' ? normalizePairingCode(parsed.code) : '';
    const savedAt = typeof parsed.savedAt === 'number' ? parsed.savedAt : 0;
    if (code.length !== 6 || savedAt <= 0 || nowMs - savedAt > LAST_CAMERA_MAX_AGE_MS) {
      return null;
    }
    return { code, savedAt };
  } catch {
    return null;
  }
}

export function saveCameraBookmark(
  rawCode: string,
  nowMs: number = Date.now(),
): SavedCameraBookmark | null {
  const code = normalizePairingCode(rawCode);
  if (code.length !== 6) return null;
  const entry: SavedCameraBookmark = { code, savedAt: nowMs };
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(LAST_CAMERA_STORAGE_KEY, JSON.stringify(entry));
    } catch {
      // ignore storage errors
    }
  }
  return entry;
}

export function clearCameraBookmark(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(LAST_CAMERA_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function clampVoxThreshold(val: number): number {
  if (!Number.isFinite(val)) return DEFAULT_VOX_THRESHOLD;
  return Math.min(45, Math.max(8, Math.round(val)));
}

export function loadVoxSettings(): VoxSettings {
  if (typeof localStorage === 'undefined') {
    return { enabled: false, threshold: DEFAULT_VOX_THRESHOLD };
  }
  try {
    const raw = localStorage.getItem(VOX_SETTINGS_STORAGE_KEY);
    if (!raw) return { enabled: false, threshold: DEFAULT_VOX_THRESHOLD };
    const parsed = JSON.parse(raw) as Partial<VoxSettings>;
    return {
      enabled: Boolean(parsed.enabled),
      threshold: clampVoxThreshold(
        typeof parsed.threshold === 'number' ? parsed.threshold : DEFAULT_VOX_THRESHOLD,
      ),
    };
  } catch {
    return { enabled: false, threshold: DEFAULT_VOX_THRESHOLD };
  }
}

export function saveVoxSettings(next: VoxSettings): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      VOX_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        enabled: Boolean(next.enabled),
        threshold: clampVoxThreshold(next.threshold),
      }),
    );
  } catch {
    // ignore
  }
}

export function computeVoxGateState(input: {
  voxEnabled: boolean;
  audioMuted: boolean;
  canListenAudio: boolean;
  soundLevel: number;
  threshold: number;
  hangUntilMs: number;
  nowMs: number;
  hangMs?: number;
}): {
  gateOpen: boolean;
  nextHangUntilMs: number;
  effectiveAudioMuted: boolean;
} {
  if (!input.canListenAudio || input.audioMuted) {
    return {
      gateOpen: false,
      nextHangUntilMs: 0,
      effectiveAudioMuted: true,
    };
  }
  if (!input.voxEnabled) {
    return {
      gateOpen: true,
      nextHangUntilMs: 0,
      effectiveAudioMuted: false,
    };
  }
  const hangMs = input.hangMs ?? DEFAULT_VOX_HANG_MS;
  const triggered = input.soundLevel >= clampVoxThreshold(input.threshold);
  const nextHangUntilMs = triggered ? input.nowMs + hangMs : input.hangUntilMs;
  const gateOpen = triggered || input.nowMs < nextHangUntilMs;
  return {
    gateOpen,
    nextHangUntilMs,
    effectiveAudioMuted: !gateOpen,
  };
}

export function shouldAutoWakeNightstand(input: {
  autoWakeEnabled: boolean;
  soundLevel: number;
  motionLevel: number;
  soundThreshold?: number;
  motionThreshold?: number;
}): boolean {
  if (!input.autoWakeEnabled) return false;
  const sThresh = input.soundThreshold ?? 28;
  const mThresh = input.motionThreshold ?? 22;
  return input.soundLevel >= sThresh || input.motionLevel >= mThresh;
}

export function formatCodeSpaced(code: string): string {
  const clean = normalizePairingCode(code);
  if (clean.length !== 6) return clean;
  return `${clean.slice(0, 3)} ${clean.slice(3)}`;
}
