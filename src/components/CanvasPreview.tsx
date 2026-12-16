import React, { useEffect, useRef, useState } from 'react';
import type {
  DetectionGroupId,
  FilteredDetectionBox,
  MotionHeatmapGrid,
} from '../shared/coco';

export interface LiveOverlayState {
  detections: readonly FilteredDetectionBox[];
  motionHeatmap: MotionHeatmapGrid | null;
  width: number;
  height: number;
  version?: number;
}

interface CanvasPreviewProps {
  sourceElement: HTMLVideoElement | HTMLCanvasElement | ImageBitmap | null;
  videoStream?: MediaStream | null;
  liveOverlayRef?: React.RefObject<LiveOverlayState | null>;
  captureActionRef?: React.MutableRefObject<(() => Promise<boolean>) | null>;
  sourceWidth: number;
  sourceHeight: number;
  detections: readonly FilteredDetectionBox[];
  motionHeatmap?: MotionHeatmapGrid | null;
  showLabels?: boolean;
  zoom?: number;
  audioMuted?: boolean;
  paused?: boolean;
  emptyTitle?: string;
  emptySubtitle?: string;
  renderRevision?: number;
  fullViewport?: boolean;
  className?: string;
  'data-testid'?: string;
}

const GROUP_COLORS: Record<DetectionGroupId, { stroke: string; fill: string; text: string }> = {
  person: { stroke: '#4DA8EE', fill: 'rgba(27, 99, 158, 0.94)', text: '#FFFFFF' },
};

let sharedHeatCanvas: HTMLCanvasElement | null = null;
let sharedHeatCtx: CanvasRenderingContext2D | null = null;
let sharedHeatImageData: ImageData | null = null;

// Precomputed 256-entry RGBA lookup table eliminates per-cell array allocations
const HEAT_RGBA_LUT = (() => {
  const lut = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    if (t < 0.04) continue;
    let r = 0;
    let g = 0;
    let b = 0;
    if (t < 0.45) {
      const k = t / 0.45;
      r = Math.round(56 + (245 - 56) * k);
      g = Math.round(189 + (158 - 189) * k);
      b = Math.round(248 + (11 - 248) * k);
    } else {
      const k = (t - 0.45) / 0.55;
      r = Math.round(245 + (239 - 245) * k);
      g = Math.round(158 + (68 - 158) * k);
      b = Math.round(11 + (68 - 11) * k);
    }
    const off = i * 4;
    lut[off] = r;
    lut[off + 1] = g;
    lut[off + 2] = b;
    lut[off + 3] = Math.round(Math.min(145, 28 + t * 125));
  }
  return lut;
})();

function drawMotionHeatmapOverlay(
  ctx: CanvasRenderingContext2D,
  heatmap: MotionHeatmapGrid,
  offsetX: number,
  offsetY: number,
  drawW: number,
  drawH: number,
): void {
  if (heatmap.cols <= 0 || heatmap.rows <= 0 || heatmap.bins.length < heatmap.cols * heatmap.rows) {
    return;
  }

  let hasHeat = false;
  for (let i = 0; i < heatmap.bins.length; i++) {
    if (heatmap.bins[i] >= 10) {
      hasHeat = true;
      break;
    }
  }
  if (!hasHeat) return;

  if (typeof document === 'undefined') return;
  if (!sharedHeatCanvas) {
    sharedHeatCanvas = document.createElement('canvas');
    sharedHeatCtx = sharedHeatCanvas.getContext('2d');
  }
  if (sharedHeatCanvas.width !== heatmap.cols || sharedHeatCanvas.height !== heatmap.rows) {
    sharedHeatCanvas.width = heatmap.cols;
    sharedHeatCanvas.height = heatmap.rows;
    sharedHeatImageData = null;
  }
  const hCtx = sharedHeatCtx;
  if (!hCtx) return;

  if (
    !sharedHeatImageData ||
    sharedHeatImageData.width !== heatmap.cols ||
    sharedHeatImageData.height !== heatmap.rows
  ) {
    sharedHeatImageData = hCtx.createImageData(heatmap.cols, heatmap.rows);
  }
  const data = sharedHeatImageData.data;
  const bins = heatmap.bins;
  const total = heatmap.cols * heatmap.rows;
  for (let i = 0; i < total; i++) {
    const val = bins[i];
    const lutOff = (val < 0 ? 0 : val > 255 ? 255 : val | 0) * 4;
    const off = i * 4;
    data[off] = HEAT_RGBA_LUT[lutOff];
    data[off + 1] = HEAT_RGBA_LUT[lutOff + 1];
    data[off + 2] = HEAT_RGBA_LUT[lutOff + 2];
    data[off + 3] = HEAT_RGBA_LUT[lutOff + 3];
  }
  hCtx.putImageData(sharedHeatImageData, 0, 0);

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'medium';
  ctx.drawImage(sharedHeatCanvas, offsetX, offsetY, drawW, drawH);
  ctx.restore();
}

export function drawOverlayOnCanvas(
  ctx: CanvasRenderingContext2D,
  srcW: number,
  srcH: number,
  canvasW: number,
  canvasH: number,
  detections: readonly FilteredDetectionBox[],
  showLabels: boolean,
  motionHeatmap?: MotionHeatmapGrid | null,
): void {
  if (srcW <= 0 || srcH <= 0 || canvasW <= 0 || canvasH <= 0) return;

  const scale = Math.min(canvasW / srcW, canvasH / srcH);
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  const offsetX = (canvasW - drawW) / 2;
  const offsetY = (canvasH - drawH) / 2;

  if (motionHeatmap) {
    drawMotionHeatmapOverlay(ctx, motionHeatmap, offsetX, offsetY, drawW, drawH);
  }

  if (!detections.length) return;

  ctx.lineWidth = Math.max(2, Math.round(Math.min(canvasW, canvasH) / 240));
  ctx.font = '600 12px "Plus Jakarta Sans", -apple-system, sans-serif';
  ctx.textBaseline = 'top';

  for (const box of detections) {
    const palette = GROUP_COLORS[box.group] || GROUP_COLORS.person;
    const bx = offsetX + box.x1 * scale;
    const by = offsetY + box.y1 * scale;
    const bw = Math.max(2, (box.x2 - box.x1) * scale);
    const bh = Math.max(2, (box.y2 - box.y1) * scale);

    ctx.strokeStyle = palette.stroke;
    ctx.strokeRect(bx, by, bw, bh);

    if (showLabels) {
      const pct = Math.round(box.confidence * 100);
      const labelText = `${box.label} ${pct}%`;
      const metrics = ctx.measureText(labelText);
      const padX = 6;
      const boxH = 20;
      const boxW = metrics.width + padX * 2;
      const labelX = Math.max(offsetX, Math.min(bx, offsetX + drawW - boxW));
      const labelY = by - boxH >= offsetY ? by - boxH : by + 2;

      ctx.fillStyle = palette.fill;
      ctx.fillRect(labelX, labelY, boxW, boxH);
      ctx.fillStyle = palette.text;
      ctx.fillText(labelText, labelX + padX, labelY + 3);
    }
  }
}

export function drawDetectionsOnCanvas(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource | null,
  srcW: number,
  srcH: number,
  canvasW: number,
  canvasH: number,
  detections: readonly FilteredDetectionBox[],
  showLabels: boolean,
  motionHeatmap?: MotionHeatmapGrid | null,
): void {
  if (!source || srcW <= 0 || srcH <= 0) {
    ctx.fillStyle = '#EEF5FD';
    ctx.fillRect(0, 0, canvasW, canvasH);
    return;
  }

  ctx.fillStyle = '#151E33';
  ctx.fillRect(0, 0, canvasW, canvasH);

  // Fit source inside canvas preserving aspect ratio (contain / letterbox)
  const scale = Math.min(canvasW / srcW, canvasH / srcH);
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  const offsetX = (canvasW - drawW) / 2;
  const offsetY = (canvasH - drawH) / 2;

  ctx.drawImage(source, 0, 0, srcW, srcH, offsetX, offsetY, drawW, drawH);

  drawOverlayOnCanvas(
    ctx,
    srcW,
    srcH,
    canvasW,
    canvasH,
    detections,
    showLabels,
    motionHeatmap,
  );
}

function applyCanvasSize(
  canvas: HTMLCanvasElement,
  cssW: number,
  cssH: number,
  dpr: number,
): boolean {
  const targetW = Math.round(cssW * dpr);
  const targetH = Math.round(cssH * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
    return true;
  }
  return false;
}

export const CanvasPreview: React.FC<CanvasPreviewProps> = React.memo(({
  sourceElement,
  videoStream = null,
  liveOverlayRef,
  captureActionRef,
  sourceWidth,
  sourceHeight,
  detections,
  motionHeatmap = null,
  showLabels = true,
  zoom = 1,
  audioMuted = true,
  paused = false,
  emptyTitle = 'Camera in standby',
  emptySubtitle = 'Tap Start monitor to begin live capture with person detection and motion heat map.',
  renderRevision = 0,
  fullViewport = false,
  className = '',
  'data-testid': testId,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const cachedSizeRef = useRef<{ cssW: number; cssH: number; dpr: number }>({
    cssW: 320,
    cssH: 240,
    dpr: 1,
  });
  const [sizeTick, setSizeTick] = useState(0);
  const [videoDims, setVideoDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  // Keep latest props in a ref so imperative loops never restart on prop updates
  const latestPropsRef = useRef({
    sourceWidth,
    sourceHeight,
    detections,
    motionHeatmap,
    showLabels,
    paused,
  });
  latestPropsRef.current = {
    sourceWidth,
    sourceHeight,
    detections,
    motionHeatmap,
    showLabels,
    paused,
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const measure = (width?: number, height?: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      let cssW = width ?? 0;
      let cssH = height ?? 0;
      if (cssW <= 0 || cssH <= 0) {
        const rect = container.getBoundingClientRect();
        cssW = rect.width;
        cssH = rect.height;
      }
      const nextW = Math.max(1, Math.round(cssW));
      const nextH = Math.max(1, Math.round(cssH));
      const prev = cachedSizeRef.current;
      if (prev.cssW !== nextW || prev.cssH !== nextH || prev.dpr !== dpr) {
        cachedSizeRef.current = { cssW: nextW, cssH: nextH, dpr };
        setSizeTick((t) => t + 1);
      }
    };

    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        measure(entry.contentRect.width, entry.contentRect.height);
      } else {
        measure();
      }
    });
    ro.observe(container);
    return () => ro.disconnect();
  }, [fullViewport]);

  // Attach native WebRTC or local camera MediaStream to hardware-composited <video> element
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (!videoStream) {
      if (video.srcObject) {
        video.srcObject = null;
      }
      setVideoDims({ w: 0, h: 0 });
      return;
    }

    if (video.srcObject !== videoStream) {
      video.srcObject = videoStream;
      void video.play().catch(() => {
        // ignore browser autoplay rejection; muted inline playback succeeds on user interaction
      });
    }

    const updateDims = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        setVideoDims((prev) =>
          prev.w === video.videoWidth && prev.h === video.videoHeight
            ? prev
            : { w: video.videoWidth, h: video.videoHeight },
        );
      }
    };

    const resumeIfPaused = () => {
      if (video.paused && videoStream.active) {
        void video.play().catch(() => {
          // ignore autoplay restriction when still muted/unactivated
        });
      }
    };

    const handlePause = () => {
      window.setTimeout(resumeIfPaused, 60);
    };

    updateDims();
    video.addEventListener('loadedmetadata', updateDims);
    video.addEventListener('resize', updateDims);
    video.addEventListener('playing', updateDims);
    video.addEventListener('pause', handlePause);
    window.addEventListener('local-nest:resume-media', resumeIfPaused);
    return () => {
      video.removeEventListener('loadedmetadata', updateDims);
      video.removeEventListener('resize', updateDims);
      video.removeEventListener('playing', updateDims);
      video.removeEventListener('pause', handlePause);
      window.removeEventListener('local-nest:resume-media', resumeIfPaused);
    };
  }, [videoStream]);

  // Mode A (Static/Prop-driven): Native <video> stream without liveOverlayRef -> draw overlay only when props change
  useEffect(() => {
    if (!videoStream || liveOverlayRef || paused) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const { cssW, cssH, dpr } = cachedSizeRef.current;
    applyCanvasSize(canvas, cssW, cssH, dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssW, cssH);

    const srcW = videoDims.w || sourceWidth;
    const srcH = videoDims.h || sourceHeight;
    if (srcW > 0 && srcH > 0 && (detections.length > 0 || motionHeatmap)) {
      drawOverlayOnCanvas(ctx, srcW, srcH, cssW, cssH, detections, showLabels, motionHeatmap);
    }
    ctx.restore();
  }, [
    videoStream,
    liveOverlayRef,
    paused,
    videoDims,
    sourceWidth,
    sourceHeight,
    detections,
    motionHeatmap,
    showLabels,
    renderRevision,
    sizeTick,
    fullViewport,
  ]);

  // Mode A2 (Monitor live stream): Hardware-composited <video> + dirty-checked overlay-only RAF loop
  useEffect(() => {
    if (!videoStream || !liveOverlayRef || paused) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId: number | null = null;
    let cancelled = false;
    let lastDrawnVersion = -1;
    let lastHadOverlay = true;
    let lastW = 0;
    let lastH = 0;

    const drawOverlayIfDirty = () => {
      if (cancelled) return;
      const { cssW, cssH, dpr } = cachedSizeRef.current;
      const resized = applyCanvasSize(canvas, cssW, cssH, dpr);
      const live = liveOverlayRef.current;
      const fallback = latestPropsRef.current;
      const version = live?.version ?? 0;

      if (resized || version !== lastDrawnVersion || cssW !== lastW || cssH !== lastH) {
        lastDrawnVersion = version;
        lastW = cssW;
        lastH = cssH;

        const dets = live ? live.detections : fallback.detections;
        const heat = live ? live.motionHeatmap : fallback.motionHeatmap;
        const hasOverlay = dets.length > 0 || Boolean(heat);

        if (hasOverlay || lastHadOverlay || resized) {
          lastHadOverlay = hasOverlay;
          ctx.save();
          ctx.scale(dpr, dpr);
          ctx.clearRect(0, 0, cssW, cssH);
          const srcW = videoDims.w || live?.width || fallback.sourceWidth;
          const srcH = videoDims.h || live?.height || fallback.sourceHeight;
          if (hasOverlay && srcW > 0 && srcH > 0) {
            drawOverlayOnCanvas(ctx, srcW, srcH, cssW, cssH, dets, fallback.showLabels, heat);
          }
          ctx.restore();
        }
      }
      rafId = requestAnimationFrame(drawOverlayIfDirty);
    };

    rafId = requestAnimationFrame(drawOverlayIfDirty);
    return () => {
      cancelled = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [videoStream, liveOverlayRef, paused, videoDims, sizeTick]);

  // Mode B (Legacy fallback if HTMLVideoElement passed without videoStream)
  useEffect(() => {
    if (videoStream || paused) return;
    if (typeof HTMLVideoElement === 'undefined' || !(sourceElement instanceof HTMLVideoElement)) {
      return;
    }

    let rafId: number | null = null;
    let cancelled = false;

    const drawFrame = () => {
      if (cancelled) return;
      const canvas = canvasRef.current;
      if (canvas) {
        const { cssW, cssH, dpr } = cachedSizeRef.current;
        applyCanvasSize(canvas, cssW, cssH, dpr);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const live = liveOverlayRef?.current;
          const fallback = latestPropsRef.current;
          const srcW =
            sourceElement.videoWidth > 0
              ? sourceElement.videoWidth
              : (live?.width || fallback.sourceWidth);
          const srcH =
            sourceElement.videoHeight > 0
              ? sourceElement.videoHeight
              : (live?.height || fallback.sourceHeight);

          ctx.save();
          ctx.scale(dpr, dpr);
          drawDetectionsOnCanvas(
            ctx,
            sourceElement.readyState >= 2 && srcW > 0 && srcH > 0 ? sourceElement : null,
            srcW,
            srcH,
            cssW,
            cssH,
            live ? live.detections : fallback.detections,
            fallback.showLabels,
            live ? live.motionHeatmap : fallback.motionHeatmap,
          );
          ctx.restore();
        }
      }
      rafId = requestAnimationFrame(drawFrame);
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => {
      cancelled = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [videoStream, sourceElement, liveOverlayRef, paused]);

  // Mode C: Prop-driven static / WebSocket-relay ImageBitmap / standby draw
  useEffect(() => {
    if (videoStream) return;
    if (typeof HTMLVideoElement !== 'undefined' && sourceElement instanceof HTMLVideoElement) {
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;

    const { cssW, cssH, dpr } = cachedSizeRef.current;
    applyCanvasSize(canvas, cssW, cssH, dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    drawDetectionsOnCanvas(
      ctx,
      sourceElement,
      sourceWidth,
      sourceHeight,
      cssW,
      cssH,
      detections,
      showLabels,
      motionHeatmap,
    );
    ctx.restore();
  }, [
    videoStream,
    sourceElement,
    sourceWidth,
    sourceHeight,
    detections,
    motionHeatmap,
    showLabels,
    renderRevision,
    sizeTick,
    fullViewport,
  ]);

  useEffect(() => {
    if (!captureActionRef) return;
    captureActionRef.current = async () => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!canvas) return false;

      let outCanvas: HTMLCanvasElement;
      if (videoStream && video && video.readyState >= 2 && video.videoWidth > 0) {
        outCanvas = document.createElement('canvas');
        outCanvas.width = video.videoWidth;
        outCanvas.height = video.videoHeight;
        const ctx = outCanvas.getContext('2d');
        if (!ctx) return false;
        ctx.drawImage(video, 0, 0, outCanvas.width, outCanvas.height);
        drawOverlayOnCanvas(
          ctx,
          outCanvas.width,
          outCanvas.height,
          outCanvas.width,
          outCanvas.height,
          latestPropsRef.current.detections,
          latestPropsRef.current.showLabels,
          latestPropsRef.current.motionHeatmap,
        );
      } else if (sourceElement && sourceWidth > 0 && sourceHeight > 0) {
        outCanvas = canvas;
      } else {
        return false;
      }

      const blob = await new Promise<Blob | null>((resolve) =>
        outCanvas.toBlob(resolve, 'image/png'),
      );
      if (!blob) return false;

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `local-nest-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      return true;
    };

    return () => {
      captureActionRef.current = null;
    };
  }, [captureActionRef, videoStream, sourceElement, sourceWidth, sourceHeight]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = audioMuted;
    if (!audioMuted && videoStream) {
      void video.play().catch(() => {});
    }
  }, [audioMuted, videoStream]);

  const effectiveVideoW = videoDims.w || sourceWidth;
  const effectiveVideoH = videoDims.h || sourceHeight;
  const hasFrame = Boolean(
    (videoStream && effectiveVideoW > 0 && effectiveVideoH > 0) ||
      (!videoStream && sourceElement && sourceWidth > 0 && sourceHeight > 0),
  );

  const zoomClass =
    zoom >= 2 ? 'scale-[2]' : zoom >= 1.5 ? 'scale-150' : 'scale-100';

  return (
    <div
      ref={containerRef}
      className={`relative overflow-hidden transition-colors ${
        fullViewport
          ? 'w-full h-full rounded-none border-0 bg-[#101728]'
          : `w-full aspect-[4/3] rounded-[32px] border ${
              hasFrame
                ? 'bg-[#151E33] border-[#C9DDF2] shadow-[0_18px_42px_-14px_rgba(30,74,122,0.22)]'
                : 'bg-gradient-to-br from-[#EAF4FF] via-[#F4F9FF] to-[#FFF2EA] border-[#D5E6F8] shadow-[0_12px_32px_-14px_rgba(30,74,122,0.1)]'
            }`
      } ${className}`}
    >
      <div
        className={`relative w-full h-full origin-center transition-transform duration-200 ease-out ${
          hasFrame ? zoomClass : 'scale-100'
        }`}
      >
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={audioMuted}
          className={
            videoStream && hasFrame
              ? 'block w-full h-full object-contain bg-[#151E33]'
              : 'hidden'
          }
        />
        <canvas
          ref={canvasRef}
          data-testid={testId}
          className={
            videoStream
              ? 'pointer-events-none absolute inset-0 block w-full h-full'
              : 'block w-full h-full'
          }
          aria-label={
            hasFrame ? 'Live baby monitor video with person and motion overlay' : emptyTitle
          }
        />
      </div>
      {!hasFrame && (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center pointer-events-none">
          <div className="w-16 h-16 rounded-3xl bg-white/95 border border-[#D5E6F8] shadow-[0_10px_24px_-8px_rgba(73,160,232,0.28)] flex items-center justify-center mb-4 text-[#49A0E8]">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
              <path d="M19 3v4" />
              <path d="M21 5h-4" />
            </svg>
          </div>
          <p className="font-display text-base font-bold text-[#1D2B44]">{emptyTitle}</p>
          <p className="mt-1.5 text-xs text-[#566885] max-w-xs leading-relaxed">{emptySubtitle}</p>
        </div>
      )}
    </div>
  );
});
