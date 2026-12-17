import type { AlertClipData, AlertClipFrame } from './alerts';

export interface BufferedFrameEntry {
  timestamp: number;
  url: string;
}

export type UrlRevoker = (url: string) => void;

const defaultRevoker: UrlRevoker = (url) => {
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }
};

/**
 * Bounded circular frame buffer for short pre/post-event lookback clips.
 * Tracks ownership of every object URL so evicted frames are safely revoked
 * without breaking active saved clips.
 */
export class RollingFrameBuffer {
  private readonly maxFrames: number;
  private readonly maxAgeMs: number;
  private readonly revokeUrl: UrlRevoker;
  private frames: BufferedFrameEntry[] = [];
  private retainedCounts = new Map<string, number>();

  constructor(
    opts?: {
      maxFrames?: number;
      maxAgeMs?: number;
      revokeUrl?: UrlRevoker;
    },
  ) {
    this.maxFrames = opts?.maxFrames ?? 40;
    this.maxAgeMs = opts?.maxAgeMs ?? 10_000;
    this.revokeUrl = opts?.revokeUrl ?? defaultRevoker;
  }

  private retain(url: string): void {
    this.retainedCounts.set(url, (this.retainedCounts.get(url) ?? 0) + 1);
  }

  private release(url: string): void {
    const count = this.retainedCounts.get(url) ?? 0;
    if (count <= 1) {
      this.retainedCounts.delete(url);
      this.revokeUrl(url);
    } else {
      this.retainedCounts.set(url, count - 1);
    }
  }

  pushFrame(entry: BufferedFrameEntry): void {
    this.frames.push(entry);
    this.retain(entry.url);
    this.prune(entry.timestamp);
  }

  private prune(nowMs: number): void {
    while (this.frames.length > this.maxFrames) {
      const removed = this.frames.shift();
      if (removed) this.release(removed.url);
    }
    while (
      this.frames.length > 1 &&
      nowMs - this.frames[0].timestamp > this.maxAgeMs
    ) {
      const removed = this.frames.shift();
      if (removed) this.release(removed.url);
    }
  }

  /**
   * Captures frames within [startMs, endMs] and retains their object URLs for a saved clip.
   */
  extractClip(startMs: number, endMs: number): AlertClipData | null {
    const selected: AlertClipFrame[] = [];
    for (const f of this.frames) {
      if (f.timestamp >= startMs && f.timestamp <= endMs) {
        this.retain(f.url);
        selected.push({ timestamp: f.timestamp, url: f.url });
      }
    }
    if (selected.length === 0) return null;
    const durationMs =
      selected.length > 1
        ? Math.max(0, selected[selected.length - 1].timestamp - selected[0].timestamp)
        : 0;
    return {
      frames: selected,
      posterUrl: selected[Math.floor(selected.length / 2)].url,
      durationMs,
    };
  }

  releaseClip(clip: AlertClipData | null | undefined): void {
    if (!clip) return;
    for (const frame of clip.frames) {
      this.release(frame.url);
    }
  }

  get size(): number {
    return this.frames.length;
  }

  clearAll(): void {
    for (const f of this.frames) {
      this.release(f.url);
    }
    this.frames = [];
  }
}
