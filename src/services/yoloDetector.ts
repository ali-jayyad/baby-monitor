import {
  COCO_CLASS_NAMES,
  type AcceleratorKind,
  type RawDetectionBox,
  matchAllowedCocoClass,
} from '../shared/coco';
import { withAppBase } from '../shared/basePath';

export const YOLO_INPUT_SIZE = 640;
export const YOLO_MODEL_URL = withAppBase('models/yolo26n.onnx');
export const YOLO_MODEL_LABEL = 'YOLO26n (640×640)';

export interface LetterboxTransform {
  inputSize: number;
  srcWidth: number;
  srcHeight: number;
  ratio: number;
  padX: number;
  padY: number;
  scaledWidth: number;
  scaledHeight: number;
}

export function computeLetterbox(
  srcWidth: number,
  srcHeight: number,
  inputSize = YOLO_INPUT_SIZE,
): LetterboxTransform {
  const safeW = Math.max(1, srcWidth);
  const safeH = Math.max(1, srcHeight);
  const ratio = Math.min(inputSize / safeW, inputSize / safeH);
  const scaledWidth = Math.round(safeW * ratio);
  const scaledHeight = Math.round(safeH * ratio);
  const padX = Math.floor((inputSize - scaledWidth) / 2);
  const padY = Math.floor((inputSize - scaledHeight) / 2);
  return {
    inputSize,
    srcWidth: safeW,
    srcHeight: safeH,
    ratio,
    padX,
    padY,
    scaledWidth,
    scaledHeight,
  };
}

/**
 * Converts RGBA pixels (inputSize * inputSize * 4) into normalized RGB CHW Float32 tensor [1, 3, H, W].
 */
export function rgbaToNchwFloat32(
  rgba: Uint8ClampedArray,
  inputSize: number,
  targetBuffer?: Float32Array,
): Float32Array {
  const planeSize = inputSize * inputSize;
  const out =
    targetBuffer && targetBuffer.length === planeSize * 3
      ? targetBuffer
      : new Float32Array(planeSize * 3);
  const inv255 = 1 / 255;
  for (let i = 0, p = 0; i < planeSize; i++, p += 4) {
    out[i] = rgba[p] * inv255;
    out[planeSize + i] = rgba[p + 1] * inv255;
    out[planeSize * 2 + i] = rgba[p + 2] * inv255;
  }
  return out;
}

/**
 * Decodes YOLO26n end-to-end [1, maxDet, 6] output ([x1, y1, x2, y2, score, classId])
 * and un-letterboxes coordinates back to upright source image pixels.
 */
export function decodeYolo26Output(
  outputData: Float32Array,
  dims: readonly number[],
  transform: LetterboxTransform,
  minScore = 0.1,
): RawDetectionBox[] {
  const rows = dims.length === 3 ? dims[1] : Math.floor(outputData.length / 6);
  const cols = dims.length === 3 ? dims[2] : 6;
  if (cols < 6 || rows <= 0) return [];

  const boxes: RawDetectionBox[] = [];
  const { ratio, padX, padY, srcWidth, srcHeight } = transform;

  for (let i = 0; i < rows; i++) {
    const offset = i * cols;
    const score = outputData[offset + 4];
    if (!Number.isFinite(score) || score < minScore) continue;

    const classId = Math.round(outputData[offset + 5]);
    const label = COCO_CLASS_NAMES[classId];
    if (!label) continue;
    // Only keep classes present in Local Nest allowlist (raw floor >= 0.10)
    if (!matchAllowedCocoClass(classId, label)) continue;

    const x1 = Math.max(0, Math.min(srcWidth, (outputData[offset] - padX) / ratio));
    const y1 = Math.max(0, Math.min(srcHeight, (outputData[offset + 1] - padY) / ratio));
    const x2 = Math.max(0, Math.min(srcWidth, (outputData[offset + 2] - padX) / ratio));
    const y2 = Math.max(0, Math.min(srcHeight, (outputData[offset + 3] - padY) / ratio));

    if (x2 - x1 < 2 || y2 - y1 < 2) continue;

    boxes.push({
      classId,
      label,
      confidence: score,
      x1,
      y1,
      x2,
      y2,
    });
  }

  return boxes;
}

export interface DetectionRunResult {
  boxes: RawDetectionBox[];
  inferenceMs: number;
  accelerator: AcceleratorKind;
}

export class Yolo26Detector {
  private worker: Worker | null = null;
  private ready = false;
  private accelerator: AcceleratorKind = 'Off';
  private loadPromise: Promise<void> | null = null;
  private running = false;
  private disposed = false;
  private nextRequestId = 1;
  private pending = new Map<
    number,
    {
      resolve: (val: unknown) => void;
      reject: (err: Error) => void;
    }
  >();

  // Reusable letterbox canvas fallback on main thread
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private bitmapOffscreenSupported =
    typeof createImageBitmap === 'function' && typeof OffscreenCanvas !== 'undefined';

  get isReady(): boolean {
    return this.ready && !this.disposed;
  }

  get isBusy(): boolean {
    return this.running;
  }

  get currentAccelerator(): AcceleratorKind {
    return this.accelerator;
  }

  private ensureWorker(): Worker {
    if (!this.worker) {
      const worker = new Worker(new URL('./yolo.worker.ts', import.meta.url), {
        type: 'module',
      });
      worker.onmessage = (event: MessageEvent<{ type: string; id: number; [key: string]: unknown }>) => {
        const msg = event.data;
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (msg.type === 'error') {
          entry.reject(new Error(String(msg.message || 'Worker error')));
        } else {
          entry.resolve(msg);
        }
      };
      worker.onerror = (err) => {
        for (const entry of this.pending.values()) {
          entry.reject(new Error(err.message || 'YOLO worker crashed'));
        }
        this.pending.clear();
      };
      this.worker = worker;
    }
    return this.worker;
  }

  private callWorker<T>(payload: Record<string, unknown>, transfer: Transferable[] = []): Promise<T> {
    const worker = this.ensureWorker();
    const id = this.nextRequestId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (val: unknown) => void,
        reject,
      });
      worker.postMessage({ ...payload, id }, transfer);
    });
  }

  async load(): Promise<AcceleratorKind> {
    if (this.ready) return this.accelerator;
    if (this.loadPromise) {
      await this.loadPromise;
      return this.accelerator;
    }

    this.loadPromise = (async () => {
      if (typeof window === 'undefined') return;
      const res = await this.callWorker<{ accelerator: AcceleratorKind }>({
        type: 'load',
        crossOriginIsolated: Boolean(self.crossOriginIsolated),
        hardwareConcurrency: navigator.hardwareConcurrency || 2,
      });
      if (!this.disposed) {
        this.accelerator = res.accelerator;
        this.ready = true;
      }
    })();

    try {
      await this.loadPromise;
    } finally {
      this.loadPromise = null;
    }
    return this.accelerator;
  }

  private ensureCanvas(): CanvasRenderingContext2D {
    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
      this.canvas.width = YOLO_INPUT_SIZE;
      this.canvas.height = YOLO_INPUT_SIZE;
      this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    }
    if (!this.ctx) {
      throw new Error('Could not acquire 2D canvas context for YOLO preprocessing');
    }
    return this.ctx;
  }

  async detect(
    source: CanvasImageSource,
    srcWidth: number,
    srcHeight: number,
  ): Promise<DetectionRunResult> {
    if (!this.ready || this.disposed) {
      throw new Error('YOLO26n model is not loaded');
    }
    if (this.running) {
      throw new Error('Inference already in progress');
    }
    this.running = true;
    try {
      if (this.bitmapOffscreenSupported) {
        try {
          const bitmap = await createImageBitmap(source);
          const res = await this.callWorker<{
            boxes: RawDetectionBox[];
            inferenceMs: number;
            accelerator: AcceleratorKind;
          }>(
            {
              type: 'detect-bitmap',
              bitmap,
              srcWidth,
              srcHeight,
            },
            [bitmap],
          );
          this.accelerator = res.accelerator;
          return {
            boxes: res.boxes,
            inferenceMs: res.inferenceMs,
            accelerator: res.accelerator,
          };
        } catch {
          // Disable worker OffscreenCanvas path if browser lacks worker 2D OffscreenCanvas support
          this.bitmapOffscreenSupported = false;
        }
      }

      const ctx = this.ensureCanvas();
      const transform = computeLetterbox(srcWidth, srcHeight, YOLO_INPUT_SIZE);
      ctx.fillStyle = 'rgb(114,114,114)';
      ctx.fillRect(0, 0, YOLO_INPUT_SIZE, YOLO_INPUT_SIZE);
      ctx.drawImage(
        source,
        0,
        0,
        srcWidth,
        srcHeight,
        transform.padX,
        transform.padY,
        transform.scaledWidth,
        transform.scaledHeight,
      );

      const imageData = ctx.getImageData(0, 0, YOLO_INPUT_SIZE, YOLO_INPUT_SIZE);
      // Transfer imageData.data.buffer directly with zero copy
      const buffer = imageData.data.buffer;
      const res = await this.callWorker<{
        boxes: RawDetectionBox[];
        inferenceMs: number;
        accelerator: AcceleratorKind;
      }>(
        {
          type: 'detect',
          rgbaBuffer: buffer,
          srcWidth,
          srcHeight,
        },
        [buffer],
      );
      this.accelerator = res.accelerator;
      return {
        boxes: res.boxes,
        inferenceMs: res.inferenceMs,
        accelerator: res.accelerator,
      };
    } finally {
      this.running = false;
    }
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    this.ready = false;
    if (this.worker) {
      try {
        await this.callWorker({ type: 'dispose' });
      } catch {
        // ignore cleanup error
      }
      this.worker.terminate();
      this.worker = null;
    }
  }
}
