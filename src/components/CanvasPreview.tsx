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
  emptyTitle?: string;
  emptySubtitle?: string;
  renderRevision?: number;
  fullViewport?: boolean;
  className?: string;
  'data-testid'?: string;
}

const GROUP_COLORS: Record<DetectionGroupId, { stroke: string; fill: string; text: string }> = {
  person: { stroke: '#289288', fill: 'rgba(30, 104, 104, 0.94)', text: '#FFFFFF' },
};

let sharedHeatCanvas: HTMLCanvasElement | null = null;
let sharedHeatImageData: ImageData | null = null;

function heatColorRgba(intensity: number): [number, number, number, number] {
  // intensity in 1..255
  const t = intensity / 255;
  if (t < 0.04) return [0, 0, 0, 0];

  let r = 0;
  let g = 0;
  let b = 0;
  if (t < 0.45) {
    const k = t / 0.45;
    // Cool cyan (#38BDF8) -> amber (#F59E0B)
    r = Math.round(56 + (245 - 56) * k);
    g = Math.round(189 + (158 - 189) * k);
    b = Math.round(248 + (11 - 248) * k);
  } else {
    const k = (t - 0.45) / 0.55;
    // Amber (#F59E0B) -> coral red (#EF4444)
    r = Math.round(245 + (239 - 245) * k);
    g = Math.round(158 + (68 - 158) * k);
    b = Math.round(11 + (68 - 11) * k);
  }
  const alpha = Math.round(Math.min(145, 28 + t * 125));
  return [r, g, b, alpha];
}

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
  }
  if (sharedHeatCanvas.width !== heatmap.cols || sharedHeatCanvas.height !== heatmap.rows) {
    sharedHeatCanvas.width = heatmap.cols;
    sharedHeatCanvas.height = heatmap.rows;
    sharedHeatImageData = null;
  }
  const hCtx = sharedHeatCanvas.getContext('2d');
  if (!hCtx) return;

  if (
    !sharedHeatImageData ||
    sharedHeatImageData.width !== heatmap.cols ||
    sharedHeatImageData.height !== heatmap.rows
  ) {
    sharedHeatImageData = hCtx.createImageData(heatmap.cols, heatmap.rows);
  }
  const data = sharedHeatImageData.data;
  const total = heatmap.cols * heatmap.rows;
  for (let i = 0; i < total; i++) {
    const [r, g, b, a] = heatColorRgba(heatmap.bins[i]);
    const off = i * 4;
    data[off] = r;
    data[off + 1] = g;
    data[off + 2] = b;
    data[off + 3] = a;
  }
  hCtx.putImageData(sharedHeatImageData, 0, 0);

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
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
    ctx.fillStyle = '#F2ECE3';
    ctx.fillRect(0, 0, canvasW, canvasH);
    return;
  }

  ctx.fillStyle = '#1B2034';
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

function syncCanvasResolution(
  container: HTMLDivElement,
  canvas: HTMLCanvasElement,
): { cssW: number; cssH: number; dpr: number } {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = container.getBoundingClientRect();
  const cssW = Math.max(1, Math.round(rect.width));
  const cssH = Math.max(1, Math.round(rect.height));
  const targetW = Math.round(cssW * dpr);
  const targetH = Math.round(cssH * dpr);

  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  return { cssW, cssH, dpr };
}

export const CanvasPreview: React.FC<CanvasPreviewProps> = ({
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
  const [sizeTick, setSizeTick] = useState(0);
  const [videoDims, setVideoDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  // Keep latest props in a ref so the imperative RAF loop never restarts on prop updates
  const latestPropsRef = useRef({
    sourceWidth,
    sourceHeight,
    detections,
    motionHeatmap,
    showLabels,
  });
  latestPropsRef.current = {
    sourceWidth,
    sourceHeight,
    detections,
    motionHeatmap,
    showLabels,
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      setSizeTick((t) => t + 1);
    });
    ro.observe(container);
    return () => ro.disconnect();
  }, []);

  // Attach native WebRTC MediaStream to hardware-composited <video> element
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

  // Mode A: Native <video> stream (companion viewer) -> draw transparent overlay only when needed
  useEffect(() => {
    if (!videoStream) return;
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const { cssW, cssH, dpr } = syncCanvasResolution(container, canvas);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssW, cssH);

    const srcW = videoDims.w || sourceWidth;
    const srcH = videoDims.h || sourceHeight;
    if (srcW > 0 && srcH > 0) {
      drawOverlayOnCanvas(ctx, srcW, srcH, cssW, cssH, detections, showLabels, motionHeatmap);
    }
    ctx.restore();
  }, [
    videoStream,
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

  // Mode B: Imperative RAF rendering for local HTMLVideoElement monitor preview (zero 60Hz React re-renders)
  useEffect(() => {
    if (videoStream) return;
    if (typeof HTMLVideoElement === 'undefined' || !(sourceElement instanceof HTMLVideoElement)) {
      return;
    }

    let rafId: number | null = null;
    let cancelled = false;

    const drawFrame = () => {
      if (cancelled) return;
      const container = containerRef.current;
      const canvas = canvasRef.current;
      if (container && canvas) {
        const { cssW, cssH, dpr } = syncCanvasResolution(container, canvas);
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
  }, [videoStream, sourceElement, liveOverlayRef]);

  // Mode C: Prop-driven static / WebSocket-relay ImageBitmap / standby draw
  useEffect(() => {
    if (videoStream) return;
    if (typeof HTMLVideoElement !== 'undefined' && sourceElement instanceof HTMLVideoElement) {
      return;
    }

    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const { cssW, cssH, dpr } = syncCanvasResolution(container, canvas);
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
          ? 'w-full h-full rounded-none border-0 bg-[#121626]'
          : `w-full aspect-[4/3] rounded-[32px] border ${
              hasFrame
                ? 'bg-[#1B2034] border-[#D7CFC2] shadow-[0_18px_42px_-14px_rgba(35,41,70,0.22)]'
                : 'bg-gradient-to-br from-[#F4EFE6] via-[#EFEAE1] to-[#E5EFEA] border-[#E4DDD0] shadow-[0_12px_32px_-14px_rgba(35,41,70,0.08)]'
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
              ? 'block w-full h-full object-contain bg-[#1B2034]'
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
          <div className="w-16 h-16 rounded-3xl bg-white/90 border border-[#E4DDD0] shadow-[0_10px_24px_-8px_rgba(45,125,113,0.22)] flex items-center justify-center mb-4 text-[#2D7D71]">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
              <path d="M19 3v4" />
              <path d="M21 5h-4" />
            </svg>
          </div>
          <p className="font-display text-base font-bold text-[#232946]">{emptyTitle}</p>
          <p className="mt-1.5 text-xs text-[#5D647B] max-w-xs leading-relaxed">{emptySubtitle}</p>
        </div>
      )}
    </div>
  );
};
