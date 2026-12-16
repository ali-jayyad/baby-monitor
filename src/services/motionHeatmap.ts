import { clampSensitivity, type MotionHeatmapGrid } from '../shared/coco';

export const MOTION_GRID_COLS = 24;
export const MOTION_GRID_ROWS = 18;

export interface MotionFrameResult {
  motionLevel: number; // 0..100
  heatmap: MotionHeatmapGrid;
  hasHeat?: boolean;
}

const ZERO_BINS_CACHE = new Map<number, readonly number[]>();
function getZeroBins(count: number): number[] {
  let cached = ZERO_BINS_CACHE.get(count);
  if (!cached) {
    cached = Object.freeze(new Array<number>(count).fill(0));
    ZERO_BINS_CACHE.set(count, cached);
  }
  return cached as number[];
}

/**
 * Pure grayscale frame-to-frame motion heat map accumulator.
 * Maintains an exponentially decaying heat grid across frames using pre-allocated
 * luma ping-pong buffers to avoid per-frame typed array allocations.
 */
export class MotionHeatmapTracker {
  readonly cols: number;
  readonly rows: number;
  private hasPrev = false;
  private prevLuma: Float32Array;
  private currLuma: Float32Array;
  private heat: Float32Array;

  constructor(cols = MOTION_GRID_COLS, rows = MOTION_GRID_ROWS) {
    this.cols = cols;
    this.rows = rows;
    const count = cols * rows;
    this.prevLuma = new Float32Array(count);
    this.currLuma = new Float32Array(count);
    this.heat = new Float32Array(count);
  }

  reset(): void {
    this.hasPrev = false;
    this.prevLuma.fill(0);
    this.currLuma.fill(0);
    this.heat.fill(0);
  }

  /**
   * Accepts an RGBA buffer whose dimensions equal `cols * rows * 4` (e.g. 24x18).
   */
  updateFromRgba(rgba: Uint8ClampedArray, sensitivityInput: number): MotionFrameResult {
    const count = this.cols * this.rows;
    if (rgba.length < count * 4) {
      return {
        motionLevel: 0,
        heatmap: { cols: this.cols, rows: this.rows, bins: getZeroBins(count) },
        hasHeat: false,
      };
    }

    const sensitivity = clampSensitivity(sensitivityInput);
    // Higher sensitivity lowers noise floor and boosts impulse gain
    const noiseFloor = 22 - sensitivity * 15; // ~7..20.5 luma units out of 255
    const gain = 1.1 + sensitivity * 2.2;
    const decay = 0.88;

    const curr = this.currLuma;
    for (let i = 0, base = 0; i < count; i++, base += 4) {
      curr[i] = rgba[base] * 0.299 + rgba[base + 1] * 0.587 + rgba[base + 2] * 0.114;
    }

    if (!this.hasPrev) {
      this.hasPrev = true;
      const tmp = this.prevLuma;
      this.prevLuma = this.currLuma;
      this.currLuma = tmp;
      return {
        motionLevel: 0,
        heatmap: { cols: this.cols, rows: this.rows, bins: getZeroBins(count) },
        hasHeat: false,
      };
    }

    const prev = this.prevLuma;
    let activeSum = 0;
    let peakHeat = 0;

    for (let i = 0; i < count; i++) {
      const diff = Math.abs(curr[i] - prev[i]);
      const impulse = diff > noiseFloor ? Math.min(1, ((diff - noiseFloor) / 80) * gain) : 0;
      const next = Math.min(1, this.heat[i] * decay + impulse * (1 - this.heat[i] * 0.35));
      this.heat[i] = next < 0.015 ? 0 : next;
      activeSum += impulse;
      if (this.heat[i] > peakHeat) peakHeat = this.heat[i];
    }

    // Ping-pong swap luma buffers with zero allocation
    this.prevLuma = curr;
    this.currLuma = prev;

    const hasHeat = peakHeat >= 0.04;
    let bins: number[];
    if (!hasHeat && activeSum === 0) {
      bins = getZeroBins(count);
    } else {
      bins = new Array<number>(count);
      for (let i = 0; i < count; i++) {
        bins[i] = Math.round(this.heat[i] * 255);
      }
    }

    // Combine average active area and peak movement so localized baby motion still reads clearly
    const avgImpulse = activeSum / count;
    const motionLevel = Math.min(
      100,
      Math.round(Math.max(avgImpulse * 280, peakHeat * 65)),
    );

    return {
      motionLevel,
      heatmap: {
        cols: this.cols,
        rows: this.rows,
        bins,
      },
      hasHeat,
    };
  }
}

/**
 * Samples an HTMLVideoElement or HTMLCanvasElement onto a small 24x18 offscreen canvas
 * and updates the provided `MotionHeatmapTracker`.
 */
export class CanvasMotionSampler {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  readonly tracker = new MotionHeatmapTracker();

  reset(): void {
    this.tracker.reset();
  }

  sample(
    source: HTMLVideoElement | HTMLCanvasElement,
    sensitivity: number,
  ): MotionFrameResult {
    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
      this.canvas.width = this.tracker.cols;
      this.canvas.height = this.tracker.rows;
      this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    }
    const ctx = this.ctx;
    if (!ctx) {
      return {
        motionLevel: 0,
        heatmap: {
          cols: this.tracker.cols,
          rows: this.tracker.rows,
          bins: new Array(this.tracker.cols * this.tracker.rows).fill(0),
        },
      };
    }
    ctx.drawImage(source, 0, 0, this.tracker.cols, this.tracker.rows);
    const imgData = ctx.getImageData(0, 0, this.tracker.cols, this.tracker.rows);
    return this.tracker.updateFromRgba(imgData.data, sensitivity);
  }
}
