import * as ort from 'onnxruntime-web';
import {
  YOLO_INPUT_SIZE,
  YOLO_MODEL_URL,
  computeLetterbox,
  decodeYolo26Output,
  rgbaToNchwFloat32,
} from './yoloDetector';
import type { AcceleratorKind, RawDetectionBox } from '../shared/coco';
import { withAppBase } from '../shared/basePath';

type WorkerRequest =
  | { type: 'load'; id: number; crossOriginIsolated: boolean; hardwareConcurrency: number }
  | {
      type: 'detect';
      id: number;
      rgbaBuffer: ArrayBuffer;
      srcWidth: number;
      srcHeight: number;
    }
  | {
      type: 'detect-bitmap';
      id: number;
      bitmap: ImageBitmap;
      srcWidth: number;
      srcHeight: number;
    }
  | { type: 'dispose'; id: number };

type WorkerResponse =
  | { type: 'loaded'; id: number; accelerator: AcceleratorKind }
  | {
      type: 'result';
      id: number;
      boxes: RawDetectionBox[];
      inferenceMs: number;
      accelerator: AcceleratorKind;
    }
  | { type: 'disposed'; id: number }
  | { type: 'error'; id: number; message: string };

let session: ort.InferenceSession | null = null;
let inputName = 'images';
let outputName = 'output0';
let accelerator: AcceleratorKind = 'Off';
const tensorBuffer = new Float32Array(3 * YOLO_INPUT_SIZE * YOLO_INPUT_SIZE);
let workerCanvas: OffscreenCanvas | null = null;
let workerCtx: OffscreenCanvasRenderingContext2D | null = null;

function ensureWorkerCtx(): OffscreenCanvasRenderingContext2D {
  if (!workerCanvas) {
    if (typeof OffscreenCanvas === 'undefined') {
      throw new Error('OffscreenCanvas unavailable in worker');
    }
    workerCanvas = new OffscreenCanvas(YOLO_INPUT_SIZE, YOLO_INPUT_SIZE);
    workerCtx = workerCanvas.getContext('2d', { willReadFrequently: true });
  }
  if (!workerCtx) {
    throw new Error('OffscreenCanvas 2D context unavailable in worker');
  }
  return workerCtx;
}

function looksLikeHtmlBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength === 0) return true;
  let i = 0;
  while (i < bytes.length && i < 32 && (bytes[i] === 0x20 || bytes[i] === 0x09 || bytes[i] === 0x0a || bytes[i] === 0x0d)) {
    i++;
  }
  return bytes[i] === 0x3c; // '<' (<!DOCTYPE / <html)
}

async function readModelFromIdb(path: string): Promise<Uint8Array | null> {
  if (typeof self.indexedDB === 'undefined') return null;
  try {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = self.indexedDB.open('local-nest-offline-idb', 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('assets')) {
          req.result.createObjectStore('assets');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return await new Promise<Uint8Array | null>((resolve) => {
      const tx = db.transaction('assets', 'readonly');
      const req = tx.objectStore('assets').get(path);
      req.onsuccess = async () => {
        db.close();
        const entry = req.result as { blob?: Blob; contentType?: string } | undefined;
        if (entry?.blob && !(entry.contentType || '').toLowerCase().includes('text/html')) {
          const bytes = new Uint8Array(await entry.blob.arrayBuffer());
          resolve(looksLikeHtmlBytes(bytes) ? null : bytes);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    });
  } catch {
    return null;
  }
}

async function loadCachedModelBytes(): Promise<Uint8Array | null> {
  try {
    if (typeof self.caches !== 'undefined') {
      const match = await self.caches.match(YOLO_MODEL_URL);
      if (match?.ok) {
        const ct = (match.headers.get('content-type') || '').toLowerCase();
        if (!ct.includes('text/html')) {
          const bytes = new Uint8Array(await match.arrayBuffer());
          if (!looksLikeHtmlBytes(bytes)) {
            return bytes;
          }
        }
        // Purge poisoned cached HTML entry
        const names = await self.caches.keys();
        for (const name of names) {
          const c = await self.caches.open(name);
          await c.delete(YOLO_MODEL_URL, { ignoreSearch: true }).catch(() => false);
        }
      }
    }
  } catch {
    // ignore CacheStorage read errors
  }
  return readModelFromIdb(YOLO_MODEL_URL);
}

async function handleLoad(
  crossOriginIsolated: boolean,
  hardwareConcurrency: number,
): Promise<AcceleratorKind> {
  if (session) return accelerator;

  if (import.meta.env.PROD) {
    ort.env.wasm.wasmPaths = withAppBase('ort/');
  }
  ort.env.wasm.numThreads = crossOriginIsolated
    ? Math.min(4, hardwareConcurrency || 2)
    : 1;
  ort.env.logLevel = 'error';

  let hasWebGpu = false;
  try {
    const gpu = (self.navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } })
      ?.gpu;
    if (gpu) {
      const adapter = await gpu.requestAdapter();
      hasWebGpu = Boolean(adapter);
    }
  } catch {
    hasWebGpu = false;
  }

  const attempts: Array<{ ep: 'webgpu' | 'wasm'; label: AcceleratorKind }> = hasWebGpu
    ? [
        { ep: 'webgpu', label: 'WebGPU' },
        { ep: 'wasm', label: 'WASM SIMD' },
      ]
    : [{ ep: 'wasm', label: 'WASM SIMD' }];

  const cachedModel = await loadCachedModelBytes();
  let lastErr: unknown = null;
  for (const attempt of attempts) {
    try {
      const created = cachedModel
        ? await ort.InferenceSession.create(cachedModel, {
            executionProviders: [attempt.ep],
            graphOptimizationLevel: 'all',
          })
        : await ort.InferenceSession.create(YOLO_MODEL_URL, {
            executionProviders: [attempt.ep],
            graphOptimizationLevel: 'all',
          });
      session = created;
      inputName = created.inputNames[0] || 'images';
      outputName = created.outputNames[0] || 'output0';
      accelerator = attempt.label;
      return accelerator;
    } catch (err) {
      lastErr = err;
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error('Unable to initialize YOLO26n ONNX session');
}

async function runInferenceOnRgba(
  rgba: Uint8ClampedArray,
  srcWidth: number,
  srcHeight: number,
): Promise<{ boxes: RawDetectionBox[]; inferenceMs: number }> {
  if (!session) {
    throw new Error('YOLO26n model is not loaded');
  }
  const t0 = performance.now();
  const nchw = rgbaToNchwFloat32(rgba, YOLO_INPUT_SIZE, tensorBuffer);
  const inputTensor = new ort.Tensor('float32', nchw, [
    1,
    3,
    YOLO_INPUT_SIZE,
    YOLO_INPUT_SIZE,
  ]);
  const outputs = await session.run({ [inputName]: inputTensor });
  const outTensor = outputs[outputName];
  const outData = outTensor.data as Float32Array;
  const transform = computeLetterbox(srcWidth, srcHeight, YOLO_INPUT_SIZE);
  const boxes = decodeYolo26Output(outData, outTensor.dims, transform, 0.1);
  const inferenceMs = Math.round(performance.now() - t0);

  inputTensor.dispose();
  outTensor.dispose();
  return { boxes, inferenceMs };
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === 'load') {
      const accel = await handleLoad(msg.crossOriginIsolated, msg.hardwareConcurrency);
      const resp: WorkerResponse = { type: 'loaded', id: msg.id, accelerator: accel };
      self.postMessage(resp);
      return;
    }

    if (msg.type === 'detect-bitmap') {
      try {
        const ctx = ensureWorkerCtx();
        const transform = computeLetterbox(msg.srcWidth, msg.srcHeight, YOLO_INPUT_SIZE);
        ctx.fillStyle = 'rgb(114,114,114)';
        ctx.fillRect(0, 0, YOLO_INPUT_SIZE, YOLO_INPUT_SIZE);
        ctx.drawImage(
          msg.bitmap,
          0,
          0,
          msg.srcWidth,
          msg.srcHeight,
          transform.padX,
          transform.padY,
          transform.scaledWidth,
          transform.scaledHeight,
        );
        msg.bitmap.close();
        const imageData = ctx.getImageData(0, 0, YOLO_INPUT_SIZE, YOLO_INPUT_SIZE);
        const { boxes, inferenceMs } = await runInferenceOnRgba(
          imageData.data,
          msg.srcWidth,
          msg.srcHeight,
        );
        const resp: WorkerResponse = {
          type: 'result',
          id: msg.id,
          boxes,
          inferenceMs,
          accelerator,
        };
        self.postMessage(resp);
      } catch (err) {
        try {
          msg.bitmap.close();
        } catch {
          // ignore
        }
        throw err;
      }
      return;
    }

    if (msg.type === 'detect') {
      const rgba = new Uint8ClampedArray(msg.rgbaBuffer);
      const { boxes, inferenceMs } = await runInferenceOnRgba(
        rgba,
        msg.srcWidth,
        msg.srcHeight,
      );

      const resp: WorkerResponse = {
        type: 'result',
        id: msg.id,
        boxes,
        inferenceMs,
        accelerator,
      };
      self.postMessage(resp);
      return;
    }

    if (msg.type === 'dispose') {
      if (session) {
        await session.release();
        session = null;
      }
      const resp: WorkerResponse = { type: 'disposed', id: msg.id };
      self.postMessage(resp);
    }
  } catch (err) {
    const resp: WorkerResponse = {
      type: 'error',
      id: msg.id,
      message: err instanceof Error ? err.message : 'Worker inference error',
    };
    self.postMessage(resp);
  }
};
