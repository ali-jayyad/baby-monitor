import React, { useEffect, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Flashlight,
  Mic,
  Moon,
  Play,
  SlidersHorizontal,
  Square,
  Sun,
  SwitchCamera,
  UserCheck,
  Users,
  Volume2,
  Waves,
} from 'lucide-react';
import type { CameraFacing } from '../shared/coco';
import type { MonitorController } from '../hooks/useMonitorController';
import { CanvasPreview } from './CanvasPreview';
import { OfflineDownloadCard } from './OfflineInstallUI';

interface MonitorTabProps {
  controller: MonitorController;
  onGoToDetection: () => void;
  onGoToCompanion: () => void;
}

export const MonitorTab: React.FC<MonitorTabProps> = ({
  controller,
  onGoToDetection,
  onGoToCompanion,
}) => {
  const {
    settings,
    cameraRunning,
    torchSupported,
    torchOn,
    torchPending,
    audioSupported,
    soundLevel,
    viewerTalking,
    modelState,
    modelError,
    cameraError,
    backgroundNotice,
    accelerator,
    videoFps,
    detectionFps,
    inferenceMs,
    motionLevel,
    motionHeatmap,
    activeSourceElement,
    liveOverlayRef,
    frameWidth,
    frameHeight,
    filteredDetections,
    pairingState,
    pairingError,
    signalConnected,
    startMonitor,
    stopMonitor,
    toggleTorch,
    updateSettings,
  } = controller;

  const [dimmed, setDimmed] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  );

  useEffect(() => {
    if (!cameraRunning) setDimmed(false);
  }, [cameraRunning]);

  useEffect(() => {
    if (!dimmed) return;
    const updateClock = () =>
      setClockText(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    updateClock();
    const id = window.setInterval(updateClock, 15_000);
    return () => window.clearInterval(id);
  }, [dimmed]);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(pairingState.code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const soundFillRatio =
    cameraRunning && settings.audioEnabled && audioSupported
      ? Math.min(1, Math.max(0, soundLevel / 100))
      : 0;
  const motionFillRatio =
    cameraRunning && settings.motionHeatmapEnabled
      ? Math.min(1, Math.max(0, motionLevel / 100))
      : 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
      {dimmed && cameraRunning && (
        <div
          data-testid="bedside-dimmer"
          role="dialog"
          aria-modal="true"
          aria-label="Bedside dimmed screen"
          className="fixed inset-0 z-50 bg-[#0E1220] text-[#8E96B0] flex flex-col items-center justify-between px-6 py-12 select-none"
        >
          <div className="text-xs font-mono-tabular tracking-wide text-[#6A728D] flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-[#4ECDC4]" aria-hidden="true" />
            <span>Monitor active</span>
            <span aria-hidden="true">·</span>
            <span>{pairingState.sessions.length} viewer{pairingState.sessions.length === 1 ? '' : 's'}</span>
          </div>

          <div className="text-center space-y-3">
            <p className="font-display text-5xl sm:text-6xl font-bold tracking-tight text-[#A5AEC9] tabular-nums">
              {clockText}
            </p>
            <p className="text-xs font-mono-tabular text-[#6A728D]">
              Motion {settings.motionHeatmapEnabled ? `${motionLevel}%` : 'Off'}
              <span className="mx-2" aria-hidden="true">·</span>
              Sound {settings.audioEnabled && audioSupported ? `${soundLevel}%` : 'Off'}
              {settings.detectionEnabled && (
                <>
                  <span className="mx-2" aria-hidden="true">·</span>
                  {filteredDetections.length} {filteredDetections.length === 1 ? 'person' : 'people'}
                </>
              )}
            </p>
            {viewerTalking && (
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F4B860]">
                <Mic className="w-3.5 h-3.5" />
                <span>Viewer speaking</span>
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => setDimmed(false)}
            className="min-h-[48px] px-6 py-3 rounded-full bg-[#1C2238] border border-[#2F3756] hover:bg-[#252D49] text-[#D7DDF0] text-sm font-semibold flex items-center gap-2 cursor-pointer transition-colors"
          >
            <Sun className="w-4 h-4" />
            Wake screen
          </button>
        </div>
      )}

      {/* Left column: Nursery Viewfinder + Telemetry + Plush Action Controls */}
      <div className="lg:col-span-7 space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-[26px] font-extrabold tracking-tight text-[#232946]">
              Nursery Monitor
            </h1>
            <p className="text-xs sm:text-sm text-[#5D647B] mt-0.5">
              On-device person detection &amp; gentle motion tracking in Safari.
            </p>
          </div>
          <div className="shrink-0 flex items-center gap-3 text-xs font-mono-tabular">
            {viewerTalking && (
              <span className="inline-flex items-center gap-1.5 text-[#1D5C54] font-sans font-bold">
                <Mic className="w-3.5 h-3.5" />
                <span>Viewer speaking</span>
              </span>
            )}
            <span className="flex items-center gap-1.5">
              {cameraRunning && (
                <span className="w-2 h-2 rounded-full bg-[#2D7D71]" aria-hidden="true" />
              )}
              <span className={cameraRunning ? 'text-[#1D5C54] font-bold' : 'text-[#737A91]'}>
                {cameraRunning ? 'LIVE' : 'STANDBY'}
              </span>
            </span>
          </div>
        </div>

        <CanvasPreview
          sourceElement={activeSourceElement}
          liveOverlayRef={liveOverlayRef}
          sourceWidth={frameWidth}
          sourceHeight={frameHeight}
          detections={filteredDetections}
          motionHeatmap={settings.motionHeatmapEnabled ? motionHeatmap : null}
          data-testid="monitor-canvas"
        />

        {/* Unboxed inline live telemetry */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1.5 text-xs text-[#5D647B] font-mono-tabular">
          <span>
            Video <strong className="text-[#232946] font-semibold">{videoFps}</strong> fps
          </span>
          <span aria-hidden="true" className="text-[#CFC6B8]">·</span>
          <span>
            Det <strong className="text-[#232946] font-semibold">{detectionFps}</strong> /s
          </span>
          <span aria-hidden="true" className="text-[#CFC6B8]">·</span>
          <span>
            Latency{' '}
            <strong className="text-[#232946] font-semibold">
              {inferenceMs !== null ? `${inferenceMs} ms` : '—'}
            </strong>
          </span>
          <span aria-hidden="true" className="text-[#CFC6B8]">·</span>
          <span>
            Model{' '}
            <strong className="text-[#232946] font-semibold">
              {!settings.detectionEnabled
                ? 'Bypassed'
                : modelState === 'loading'
                  ? 'Loading…'
                  : modelState === 'ready'
                    ? accelerator
                    : modelState === 'error'
                      ? 'Unavailable'
                      : 'Idle'}
            </strong>
          </span>
          {cameraRunning && settings.detectionEnabled && (
            <>
              <span aria-hidden="true" className="text-[#CFC6B8]">·</span>
              <span className="text-[#1D5C54] font-semibold">
                {filteredDetections.length}{' '}
                {filteredDetections.length === 1 ? 'person' : 'people'}
              </span>
            </>
          )}
        </div>

        {/* Plush Nursery Action Bar */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          {!cameraRunning ? (
            <button
              type="button"
              onClick={() => void startMonitor()}
              className="flex-1 min-w-[165px] min-h-[48px] px-6 py-3 rounded-full bg-[#2D7D71] hover:bg-[#23655B] active:scale-[0.99] text-white font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap shadow-[0_8px_20px_-6px_rgba(45,125,113,0.48)]"
            >
              <Play className="w-4 h-4 fill-current" />
              Start monitor
            </button>
          ) : (
            <button
              type="button"
              onClick={() => stopMonitor(null)}
              className="flex-1 min-w-[165px] min-h-[48px] px-6 py-3 rounded-full bg-[#D15959] hover:bg-[#BA4848] active:scale-[0.99] text-white font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap shadow-[0_8px_20px_-6px_rgba(209,89,89,0.42)]"
            >
              <Square className="w-4 h-4 fill-current" />
              Stop monitor
            </button>
          )}

          <div
            role="group"
            aria-label="Camera lens"
            className="min-h-[48px] p-1 rounded-full bg-[#F1ECE3] border border-[#E4DDD0] flex items-center gap-1"
          >
            {(
              [
                { id: 'environment', label: 'Rear' },
                { id: 'user', label: 'Front' },
              ] as { id: CameraFacing; label: string }[]
            ).map((lens) => {
              const active = settings.cameraFacing === lens.id;
              return (
                <button
                  key={lens.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    updateSettings((prev) => ({
                      ...prev,
                      cameraFacing: lens.id,
                    }))
                  }
                  className={`min-h-[38px] px-4 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-white text-[#232946] shadow-xs'
                      : 'text-[#5D647B] hover:text-[#232946]'
                  }`}
                >
                  {lens.id === 'environment' && <SwitchCamera className="w-3.5 h-3.5" />}
                  <span>{lens.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => void toggleTorch()}
            disabled={!cameraRunning || !torchSupported || torchPending}
            aria-pressed={torchOn}
            className={`min-h-[48px] px-4 py-3 rounded-full border text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
              !cameraRunning || !torchSupported
                ? 'bg-[#F4EFE7] border-[#E7E0D4] text-[#9A9FA8] cursor-not-allowed'
                : torchOn
                  ? 'bg-[#FDF0E0] border-[#ECC592] text-[#7A4414] cursor-pointer'
                  : 'bg-white border-[#E4DDD0] text-[#232946] hover:bg-[#FAF6EE] cursor-pointer'
            }`}
            title={
              !cameraRunning
                ? 'Start monitor to control flashlight'
                : !torchSupported
                  ? 'Flashlight not exposed by this lens or browser'
                  : 'Toggle camera flashlight'
            }
          >
            <Flashlight className="w-4 h-4" />
            <span>{torchPending ? 'Updating…' : torchOn ? 'Light on' : 'Flashlight'}</span>
          </button>

          <button
            type="button"
            onClick={() => setDimmed(true)}
            disabled={!cameraRunning}
            className={`min-h-[48px] px-4 py-3 rounded-full border text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
              !cameraRunning
                ? 'bg-[#F4EFE7] border-[#E7E0D4] text-[#9A9FA8] cursor-not-allowed'
                : 'bg-[#EFEAF8] border-[#D8CEEE] text-[#3D326B] hover:bg-[#E6DFF4] cursor-pointer'
            }`}
            title={
              !cameraRunning
                ? 'Start monitor to dim bedside screen'
                : 'Dim screen for bedside monitoring'
            }
          >
            <Moon className="w-4 h-4" />
            <span>Dim screen</span>
          </button>
        </div>

        {cameraError && (
          <div
            role="alert"
            className="rounded-2xl border border-[#F1C5C5] bg-[#FDF1F1] p-4 text-xs sm:text-sm text-[#952C2C]"
          >
            {cameraError}
          </div>
        )}

        {backgroundNotice && !cameraRunning && (
          <div className="rounded-2xl border border-[#E4DDD0] bg-white p-4 text-xs sm:text-sm text-[#5D647B]">
            {backgroundNotice}
          </div>
        )}

        {modelError && (
          <div className="rounded-2xl border border-[#ECC592] bg-[#FDF5E6] p-4 text-xs sm:text-sm text-[#7A4414]">
            {modelError}
          </div>
        )}
      </div>

      {/* Right column: Soft Pastel Nursery Cards + Controls Sheet */}
      <div className="lg:col-span-5 space-y-4">
        {/* 2x2 Dribbble-style Pastel Nursery Telemetry Tiles */}
        <div className="grid grid-cols-2 gap-3.5">
          {/* Tile 1: Room Sound (Soft Powder Sky) */}
          <div className="rounded-[26px] bg-[#E9F2FB] border border-[#D4E4F5] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#234C73]">Room sound</span>
              <span className="w-8 h-8 rounded-xl bg-white/80 text-[#2B669B] flex items-center justify-center shrink-0">
                <Volume2 className="w-4 h-4" />
              </span>
            </div>
            <p className="font-display text-xl font-extrabold text-[#1D3C5C] tabular-nums">
              {!settings.audioEnabled
                ? 'Off'
                : !cameraRunning
                  ? 'Standby'
                  : audioSupported
                    ? `${soundLevel}%`
                    : 'No mic'}
            </p>
            <div className="h-1.5 w-full rounded-full bg-white/75 overflow-hidden">
              <div
                className="h-full w-full origin-left rounded-full bg-[#4A8BC2] transition-transform duration-150"
                style={{ transform: `scaleX(${soundFillRatio})` }}
              />
            </div>
          </div>

          {/* Tile 2: Crib Motion (Soft Lavender) */}
          <div className="rounded-[26px] bg-[#EFEAF8] border border-[#DFD6F0] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#453875]">Crib motion</span>
              <span className="w-8 h-8 rounded-xl bg-white/80 text-[#5B4899] flex items-center justify-center shrink-0">
                <Waves className="w-4 h-4" />
              </span>
            </div>
            <p className="font-display text-xl font-extrabold text-[#33275C] tabular-nums">
              {!settings.motionHeatmapEnabled
                ? 'Off'
                : !cameraRunning
                  ? 'Standby'
                  : motionLevel < 5
                    ? 'Calm'
                    : `${motionLevel}%`}
            </p>
            <div className="h-1.5 w-full rounded-full bg-white/75 overflow-hidden">
              <div
                className={`h-full w-full origin-left rounded-full transition-transform duration-150 ${
                  motionLevel >= 20 ? 'bg-[#D9822B]' : 'bg-[#7A63B8]'
                }`}
                style={{ transform: `scaleX(${motionFillRatio})` }}
              />
            </div>
          </div>

          {/* Tile 3: Nursery Presence (Soft Mint Sage) */}
          <div className="rounded-[26px] bg-[#E7F4F0] border border-[#CBE5DD] p-4 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#174E46]">Presence</span>
              <span className="w-8 h-8 rounded-xl bg-white/80 text-[#2D7D71] flex items-center justify-center shrink-0">
                <UserCheck className="w-4 h-4" />
              </span>
            </div>
            <p className="font-display text-xl font-extrabold text-[#123D37] tabular-nums">
              {!settings.detectionEnabled
                ? 'Video only'
                : !cameraRunning
                  ? 'Ready'
                  : filteredDetections.length > 0
                    ? `${filteredDetections.length} ${filteredDetections.length === 1 ? 'person' : 'people'}`
                    : 'Clear'}
            </p>
            <p className="text-[11px] text-[#2F685F] tabular-nums">
              {settings.detectionEnabled
                ? `Min ${Math.round(settings.minConfidence * 100)}% confidence`
                : 'AI detection paused'}
            </p>
          </div>

          {/* Tile 4: Companion Pairing Code (Soft Warm Apricot) */}
          <div className="rounded-[26px] bg-[#FDF0E4] border border-[#F2D9C2] p-4 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#7A4414]">Pair code</span>
              <button
                type="button"
                onClick={() => void handleCopyCode()}
                aria-label="Copy pairing code"
                className="w-8 h-8 rounded-xl bg-white/85 hover:bg-white text-[#8C4E18] flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                {copiedCode ? <Check className="w-4 h-4 text-[#2D7D71]" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
            <p className="font-mono-tabular text-xl font-bold tracking-[0.14em] text-[#5C310C]">
              {pairingState.code}
            </p>
            <p className="text-[11px] text-[#855122] tabular-nums">
              {pairingState.sessions.length} viewer{pairingState.sessions.length === 1 ? '' : 's'}
              {' · '}
              {signalConnected ? 'Ready' : 'Connecting…'}
            </p>
          </div>
        </div>

        {/* Soft White Nursery Controls Sheet */}
        <div className="rounded-[28px] bg-white border border-[#EAE3D8] shadow-[0_12px_32px_-12px_rgba(35,41,70,0.08)] divide-y divide-[#F3EDE3]">
          {/* Section 1: Overlays & Quick Actions */}
          <section className="p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-[#232946]">Smart overlays</h2>
                <p className="text-xs text-[#5D647B] mt-0.5 tabular-nums">
                  Tune sensitivity, camera quality, or pair another screen.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onGoToDetection}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-full bg-[#F3EEE5] hover:bg-[#E9E2D5] text-xs font-semibold text-[#232946] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#5D647B]" />
                  Tune
                </button>
                <button
                  type="button"
                  onClick={onGoToCompanion}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-full bg-[#E7F4F0] hover:bg-[#D7ECE6] text-xs font-semibold text-[#174E46] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Users className="w-3.5 h-3.5" />
                  Pair
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2" role="group" aria-label="Baby monitor overlays">
              <button
                type="button"
                aria-pressed={settings.detectionEnabled}
                onClick={() =>
                  updateSettings((prev) => ({
                    ...prev,
                    detectionEnabled: !prev.detectionEnabled,
                  }))
                }
                className={`min-h-[44px] px-4 py-2 rounded-full text-xs font-semibold border flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  settings.detectionEnabled
                    ? 'bg-[#E7F4F0] border-[#B6DBD1] text-[#14453E]'
                    : 'bg-white border-[#E4DDD0] text-[#5D647B] hover:text-[#232946]'
                }`}
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>Person detection</span>
              </button>

              <button
                type="button"
                aria-pressed={settings.motionHeatmapEnabled}
                onClick={() =>
                  updateSettings((prev) => ({
                    ...prev,
                    motionHeatmapEnabled: !prev.motionHeatmapEnabled,
                  }))
                }
                className={`min-h-[44px] px-4 py-2 rounded-full text-xs font-semibold border flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  settings.motionHeatmapEnabled
                    ? 'bg-[#EFEAF8] border-[#CFC3EC] text-[#3D326B]'
                    : 'bg-white border-[#E4DDD0] text-[#5D647B] hover:text-[#232946]'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                <span>Motion heat map</span>
              </button>
            </div>

            {pairingError && (
              <p role="alert" className="text-xs text-[#952C2C] bg-[#FDF1F1] border border-[#F1C5C5] rounded-2xl p-3">
                {pairingError}
              </p>
            )}
          </section>

          {/* Section 2: Offline Storage */}
          <OfflineDownloadCard embeddedInSheet />
        </div>
      </div>
    </div>
  );
};
