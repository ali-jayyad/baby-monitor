import React, { useEffect, useState } from 'react';
import { Download, Pause, Play, RotateCcw, X } from 'lucide-react';
import { formatClockTime, type NurseryEvent } from '../shared/alerts';

interface AlertClipModalProps {
  event: NurseryEvent | null;
  onClose: () => void;
}

export const AlertClipModal: React.FC<AlertClipModalProps> = ({ event, onClose }) => {
  const frames = event?.clip?.frames ?? [];
  const [frameIndex, setFrameIndex] = useState(0);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    setFrameIndex(0);
    setPlaying(true);
  }, [event?.id]);

  useEffect(() => {
    if (!event) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [event, onClose]);

  useEffect(() => {
    if (!event || !playing || frames.length <= 1) return;
    const current = frames[frameIndex] ?? frames[0];
    const nextIdx = (frameIndex + 1) % frames.length;
    const next = frames[nextIdx];
    const delta =
      nextIdx === 0
        ? 450
        : Math.min(400, Math.max(80, (next?.timestamp ?? 0) - (current?.timestamp ?? 0)));

    const timer = window.setTimeout(() => {
      setFrameIndex(nextIdx);
    }, delta);
    return () => window.clearTimeout(timer);
  }, [event, playing, frameIndex, frames]);

  if (!event || !event.clip || frames.length === 0) return null;

  const safeIdx = Math.min(frameIndex, frames.length - 1);
  const currentFrame = frames[safeIdx];
  const firstTs = frames[0]?.timestamp ?? event.timestamp;
  const elapsedSec = Math.max(0, (currentFrame.timestamp - firstTs) / 1000);
  const totalSec = Math.max(0.1, event.clip.durationMs / 1000);

  const handleDownloadFrame = () => {
    const a = document.createElement('a');
    a.href = currentFrame.url;
    a.download = `local-nest-clip-${event.kind}-${new Date(currentFrame.timestamp).toISOString().replace(/[:.]/g, '-')}.jpg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="clip-modal-title"
      data-testid="alert-clip-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1D2B44]/60 backdrop-blur-xs p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-[30px] bg-white border border-[#DCEAF8] p-5 sm:p-6 space-y-4 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="clip-modal-title" className="font-display text-lg font-extrabold text-[#1D2B44]">
              {event.label}
            </h2>
            <p className="text-xs text-[#566885] mt-0.5 font-mono-tabular">
              {event.valueText} · {formatClockTime(event.timestamp)} · {frames.length} frames
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close clip replay"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-[#566885] hover:bg-[#EAF2FC] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="relative w-full aspect-[4/3] rounded-2xl overflow-hidden bg-[#151E33] border border-[#D5E6F8]">
          <img
            src={currentFrame.url}
            alt={`${event.label} lookback frame`}
            className="w-full h-full object-contain"
          />
          <span className="absolute bottom-3 left-3 px-2.5 py-1 rounded-full bg-[#151E33]/80 text-white text-[11px] font-mono-tabular">
            {elapsedSec.toFixed(1)}s / {totalSec.toFixed(1)}s
          </span>
        </div>

        <div className="space-y-3">
          <input
            type="range"
            aria-label="Scrub lookback clip"
            min={0}
            max={Math.max(0, frames.length - 1)}
            value={safeIdx}
            onChange={(e) => {
              setPlaying(false);
              setFrameIndex(Number(e.target.value));
            }}
            className="w-full nest-slider min-h-[32px]"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPlaying((v) => !v)}
                className="min-h-[42px] px-4 rounded-full bg-[#49A0E8] hover:bg-[#368CD6] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{playing ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setFrameIndex(0);
                  setPlaying(true);
                }}
                className="min-h-[42px] px-3.5 rounded-full bg-[#EAF2FC] hover:bg-[#DCEAF9] text-[#1D2B44] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Replay</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleDownloadFrame}
              className="min-h-[42px] px-4 rounded-full bg-white border border-[#D5E6F8] hover:bg-[#F3F8FF] text-[#1D2B44] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Save frame</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
