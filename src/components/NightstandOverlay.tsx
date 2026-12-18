import React, { useEffect, useState } from 'react';
import {
  Eye,
  Mic,
  Moon,
  Music,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { formatDurationCompact } from '../shared/sleepTimeline';

interface NightstandOverlayProps {
  open: boolean;
  woken: boolean;
  wakeReason: string | null;
  cameraRunning: boolean;
  activityLabel: string;
  quietSleepMs: number;
  soundLevel: number;
  motionLevel: number;
  canListenAudio: boolean;
  audioMuted: boolean;
  voxEnabled: boolean;
  voxGateOpen: boolean;
  voxThreshold: number;
  autoWakeEnabled: boolean;
  canPushToTalk: boolean;
  talking: boolean;
  lullabyPlaying: boolean;
  onToggleAudioMuted: () => void;
  onToggleVox: () => void;
  onChangeVoxThreshold: (threshold: number) => void;
  onToggleAutoWake: () => void;
  onToggleTalk: () => void;
  onOpenLullaby: () => void;
  onPeekLive: () => void;
  onDimNow: () => void;
  onClose: () => void;
}

export const NightstandOverlay: React.FC<NightstandOverlayProps> = ({
  open,
  woken,
  wakeReason,
  cameraRunning,
  activityLabel,
  quietSleepMs,
  soundLevel,
  motionLevel,
  canListenAudio,
  audioMuted,
  voxEnabled,
  voxGateOpen,
  voxThreshold,
  autoWakeEnabled,
  canPushToTalk,
  talking,
  lullabyPlaying,
  onToggleAudioMuted,
  onToggleVox,
  onChangeVoxThreshold,
  onToggleAutoWake,
  onToggleTalk,
  onOpenLullaby,
  onPeekLive,
  onDimNow,
  onClose,
}) => {
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  );
  const [controlsOpen, setControlsOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const update = () =>
      setClockText(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    update();
    const id = window.setInterval(update, 15_000);
    return () => window.clearInterval(id);
  }, [open]);

  // Keep parent bedside screen awake softly when Nightstand mode is active
  useEffect(() => {
    if (!open) return;
    let sentinel: { release?: () => Promise<void> } | null = null;
    let cancelled = false;

    const acquire = async () => {
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release?: () => Promise<void> }> };
        };
        if (nav.wakeLock?.request && document.visibilityState === 'visible') {
          const lock = await nav.wakeLock.request('screen');
          if (cancelled) {
            void lock.release?.().catch(() => {});
          } else {
            sentinel = lock;
          }
        }
      } catch {
        // wake lock optional
      }
    };

    void acquire();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && !sentinel) {
        void acquire();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      void sentinel?.release?.().catch(() => {});
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const voxStatusText = !canListenAudio
    ? 'Audio unavailable'
    : audioMuted
      ? 'Speaker muted'
      : voxEnabled
        ? voxGateOpen
          ? `VOX open · sound ${soundLevel}%`
          : `VOX quiet gate (opens at ${voxThreshold}%)`
        : 'Continuous audio';

  if (woken) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Nightstand auto-woken view"
        data-testid="nightstand-woken-overlay"
        className="fixed inset-0 z-50 pointer-events-none flex flex-col justify-between p-4 sm:p-6 bg-[#070B14]/25"
      >
        <div className="pointer-events-auto flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-[#11192B]/88 backdrop-blur-xl border border-[#F4B860]/35 px-4 py-3 text-white shadow-2xl">
          <div className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#F4B860] animate-pulse" />
            <div>
              <p className="text-xs font-bold text-[#FCDCA4]">
                {wakeReason || 'Nursery activity detected'}
              </p>
              <p className="text-[11px] text-white/75 font-mono-tabular">
                {clockText} · Sound {soundLevel}% · Motion {motionLevel}%
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onDimNow}
              className="min-h-[42px] px-3.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Moon className="w-3.5 h-3.5 text-[#7AC4FF]" />
              <span>Dim screen</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Exit nightstand mode"
              className="min-h-[42px] min-w-[42px] rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="pointer-events-auto mx-auto flex flex-wrap items-center justify-center gap-2 p-2 rounded-full bg-[#11192B]/90 backdrop-blur-xl border border-white/15 shadow-2xl">
          <button
            type="button"
            disabled={!canListenAudio}
            onClick={onToggleAudioMuted}
            className={`min-h-[44px] px-4 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40 whitespace-nowrap ${
              !audioMuted && canListenAudio
                ? 'bg-[#49A0E8]/35 text-[#B4DEFF] border border-[#7AC4FF]/45'
                : 'text-white/80 hover:bg-white/10'
            }`}
          >
            {audioMuted || !canListenAudio ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            <span>{audioMuted ? 'Listen' : voxEnabled ? 'VOX on' : 'Sound on'}</span>
          </button>

          <button
            type="button"
            disabled={!canPushToTalk}
            onClick={onToggleTalk}
            className={`min-h-[44px] px-4 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40 whitespace-nowrap ${
              talking
                ? 'bg-[#7AC4FF] text-[#11192B]'
                : 'text-white/85 hover:bg-white/10'
            }`}
          >
            <Mic className="w-4 h-4" />
            <span>{talking ? 'Stop talk' : 'Talk'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenLullaby}
            className={`min-h-[44px] px-4 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              lullabyPlaying
                ? 'bg-[#866BD1]/40 text-[#E0D6FB] border border-[#B5A0EE]/45'
                : 'text-white/85 hover:bg-white/10'
            }`}
          >
            <Music className="w-4 h-4" />
            <span>Lullaby</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Nightstand dimmed bedside viewer"
      data-testid="nightstand-dimmed-overlay"
      className="fixed inset-0 z-50 bg-[#05070D]/96 text-[#8C9AB3] flex flex-col items-center justify-between px-6 py-10 select-none"
    >
      {/* Top quiet header */}
      <div className="w-full max-w-md flex items-center justify-between text-xs">
        <div className="flex items-center gap-2">
          <span
            className={`w-2 h-2 rounded-full ${
              cameraRunning ? 'bg-[#38AC84]/75' : 'bg-[#64748B]'
            }`}
          />
          <span className="font-medium text-[#A2B1CA]">
            Nightstand · {activityLabel}
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] px-3.5 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-[#B9C6DD] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <X className="w-3.5 h-3.5" />
          <span>Exit</span>
        </button>
      </div>

      {/* Center ultra-dim bedside clock & rest summary */}
      <div className="text-center space-y-4 max-w-sm">
        <p className="font-mono-tabular text-6xl sm:text-7xl font-light tracking-tight text-[#B5C6E3]">
          {clockText}
        </p>

        <div className="space-y-1.5">
          <p className="text-sm font-semibold text-[#8EA2C4]">
            {quietSleepMs > 0
              ? `${formatDurationCompact(quietSleepMs)} quiet rest tonight`
              : 'Monitoring nursery quietly'}
          </p>
          <p className="text-xs text-[#6B7B96]">{voxStatusText}</p>
        </div>

        {/* Subtle dual meter bars */}
        <div className="mx-auto max-w-[240px] grid grid-cols-2 gap-3 pt-2">
          <div className="space-y-1">
            <div className="flex justify-between text-[10px] text-[#6B7B96] font-mono-tabular">
              <span>Sound</span>
              <span>{soundLevel}%</span>
            </div>
            <div className="h-1 rounded-full bg-white/8 overflow-hidden">
              <div
                className="h-full bg-[#38AC84]/75 transition-all duration-200"
                style={{ width: `${Math.min(100, soundLevel)}%` }}
              />
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[10px] text-[#6B7B96] font-mono-tabular">
              <span>Motion</span>
              <span>{motionLevel}%</span>
            </div>
            <div className="h-1 rounded-full bg-white/8 overflow-hidden">
              <div
                className="h-full bg-[#49A0E8]/75 transition-all duration-200"
                style={{ width: `${Math.min(100, motionLevel)}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Bottom bedside quick controls */}
      <div className="w-full max-w-md space-y-3">
        {controlsOpen && (
          <div className="rounded-3xl bg-[#0D1322] border border-white/10 p-4 space-y-4 text-xs">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-semibold text-[#C2D0E8]">VOX audio squelch</p>
                <p className="text-[11px] text-[#70809C]">
                  Silences fan/room hum until baby noise crosses threshold.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={voxEnabled}
                onClick={onToggleVox}
                className={`shrink-0 relative inline-flex h-7 w-12 items-center rounded-full transition-colors cursor-pointer ${
                  voxEnabled ? 'bg-[#38AC84]' : 'bg-white/15'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                    voxEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {voxEnabled && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[#8899B5]">Open speaker above</span>
                  <span className="font-mono-tabular text-[#6AD1AC] font-semibold">
                    {voxThreshold}% sound
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="VOX squelch sound threshold"
                  min={8}
                  max={45}
                  step={2}
                  value={voxThreshold}
                  onChange={(e) => onChangeVoxThreshold(Number(e.target.value))}
                  className="w-full nest-slider min-h-[30px]"
                />
              </div>
            )}

            <div className="pt-2 border-t border-white/8 flex items-center justify-between gap-3">
              <div>
                <p className="font-semibold text-[#C2D0E8]">Auto-wake on cry or motion</p>
                <p className="text-[11px] text-[#70809C]">
                  Illuminates live baby video automatically when needed.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoWakeEnabled}
                onClick={onToggleAutoWake}
                className={`shrink-0 relative inline-flex h-7 w-12 items-center rounded-full transition-colors cursor-pointer ${
                  autoWakeEnabled ? 'bg-[#49A0E8]' : 'bg-white/15'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                    autoWakeEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            disabled={!canListenAudio}
            onClick={onToggleAudioMuted}
            className={`min-h-[44px] px-4 rounded-full border text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-35 whitespace-nowrap ${
              !audioMuted && canListenAudio
                ? 'bg-[#1D352E] border-[#38AC84]/45 text-[#88DEC0]'
                : 'bg-white/5 border-white/10 text-[#9FB0CC] hover:bg-white/10'
            }`}
          >
            {audioMuted || !canListenAudio ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            <span>{audioMuted ? 'Listen' : voxEnabled ? 'VOX Active' : 'Sound On'}</span>
          </button>

          <button
            type="button"
            onClick={onPeekLive}
            className="min-h-[44px] px-4 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-[#B9C6DD] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Eye className="w-4 h-4 text-[#7AC4FF]" />
            <span>Peek live</span>
          </button>

          <button
            type="button"
            onClick={() => setControlsOpen((v) => !v)}
            aria-expanded={controlsOpen}
            className={`min-h-[44px] px-4 rounded-full border text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              controlsOpen
                ? 'bg-[#1A2A44] border-[#49A0E8]/45 text-[#A5D4FA]'
                : 'bg-white/5 border-white/10 text-[#9FB0CC] hover:bg-white/10'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>VOX &amp; Wake</span>
          </button>
        </div>
      </div>
    </div>
  );
};
