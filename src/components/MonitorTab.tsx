import React, { useEffect, useState } from 'react';
import {
  Flashlight,
  Mic,
  Moon,
  Play,
  Square,
  Sun,
  SwitchCamera,
  UserCheck,
  Users,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react';
import type { CameraFacing } from '../shared/coco';
import type { MonitorController } from '../hooks/useMonitorController';
import { CanvasPreview } from './CanvasPreview';

interface MonitorTabProps {
  controller: MonitorController;
  onGoToCompanion: () => void;
}

export const MonitorTab: React.FC<MonitorTabProps> = ({
  controller,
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

  const soundFillRatio =
    cameraRunning && settings.audioEnabled && audioSupported
      ? Math.min(1, Math.max(0, soundLevel / 100))
      : 0;
  const motionFillRatio =
    cameraRunning && settings.motionHeatmapEnabled
      ? Math.min(1, Math.max(0, motionLevel / 100))
      : 0;

  const pairedCount = pairingState.sessions.length;
  const pairedDeviceSummary =
    pairedCount === 0
      ? signalConnected
        ? 'No devices · tap to pair'
        : 'Connecting signaling…'
      : pairedCount === 1
        ? `${pairingState.sessions[0].peerLabel} · active`
        : `${pairingState.sessions[0].peerLabel} + ${pairedCount - 1} more`;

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
            <span>{pairedCount} viewer{pairedCount === 1 ? '' : 's'}</span>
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

      {/* Right column: Interactive 2x2 Nursery Status & Toggle Tiles */}
      <div className="lg:col-span-5 space-y-4">
        <div className="grid grid-cols-2 gap-3.5">
          {/* Tile 1: Room Sound (Clickable toggle for nursery audio) */}
          <button
            type="button"
            aria-pressed={settings.audioEnabled}
            onClick={() =>
              updateSettings((prev) => ({ ...prev, audioEnabled: !prev.audioEnabled }))
            }
            className={`text-left rounded-[26px] border p-4.5 sm:p-5 space-y-2.5 transition-all cursor-pointer active:scale-[0.98] ${
              settings.audioEnabled
                ? 'bg-[#E9F2FB] border-[#C5DCF3] hover:border-[#A4C8ED] shadow-[0_8px_22px_-12px_rgba(35,76,115,0.22)]'
                : 'bg-[#F7F3EB] border-[#E5DDD0] hover:bg-[#F2ECE2]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-xs font-semibold ${
                  settings.audioEnabled ? 'text-[#234C73]' : 'text-[#5D647B]'
                }`}
              >
                Room sound
              </span>
              <span
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                  settings.audioEnabled
                    ? 'bg-white/85 text-[#2B669B]'
                    : 'bg-white/70 text-[#737A91]'
                }`}
              >
                {settings.audioEnabled ? (
                  <Volume2 className="w-4 h-4" />
                ) : (
                  <VolumeX className="w-4 h-4" />
                )}
              </span>
            </div>
            <p
              className={`font-display text-xl font-extrabold tabular-nums ${
                settings.audioEnabled ? 'text-[#1D3C5C]' : 'text-[#5D647B]'
              }`}
            >
              {!settings.audioEnabled
                ? 'Off'
                : !cameraRunning
                  ? 'Standby'
                  : audioSupported
                    ? `${soundLevel}%`
                    : 'No mic'}
            </p>
            <div className="space-y-1.5">
              <div className="h-1.5 w-full rounded-full bg-white/75 overflow-hidden">
                <div
                  className="h-full w-full origin-left rounded-full bg-[#4A8BC2] transition-transform duration-150"
                  style={{ transform: `scaleX(${soundFillRatio})` }}
                />
              </div>
              <p className="text-[11px] text-[#5D647B]">
                {settings.audioEnabled ? 'Tap to mute' : 'Tap to enable'}
              </p>
            </div>
          </button>

          {/* Tile 2: Crib Motion (Clickable toggle for motion heat map) */}
          <button
            type="button"
            aria-pressed={settings.motionHeatmapEnabled}
            onClick={() =>
              updateSettings((prev) => ({
                ...prev,
                motionHeatmapEnabled: !prev.motionHeatmapEnabled,
              }))
            }
            className={`text-left rounded-[26px] border p-4.5 sm:p-5 space-y-2.5 transition-all cursor-pointer active:scale-[0.98] ${
              settings.motionHeatmapEnabled
                ? 'bg-[#EFEAF8] border-[#D3C7EC] hover:border-[#BBA9E4] shadow-[0_8px_22px_-12px_rgba(69,56,117,0.22)]'
                : 'bg-[#F7F3EB] border-[#E5DDD0] hover:bg-[#F2ECE2]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-xs font-semibold ${
                  settings.motionHeatmapEnabled ? 'text-[#453875]' : 'text-[#5D647B]'
                }`}
              >
                Crib motion
              </span>
              <span
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                  settings.motionHeatmapEnabled
                    ? 'bg-white/85 text-[#5B4899]'
                    : 'bg-white/70 text-[#737A91]'
                }`}
              >
                <Waves className="w-4 h-4" />
              </span>
            </div>
            <p
              className={`font-display text-xl font-extrabold tabular-nums ${
                settings.motionHeatmapEnabled ? 'text-[#33275C]' : 'text-[#5D647B]'
              }`}
            >
              {!settings.motionHeatmapEnabled
                ? 'Off'
                : !cameraRunning
                  ? 'Standby'
                  : motionLevel < 5
                    ? 'Calm'
                    : `${motionLevel}%`}
            </p>
            <div className="space-y-1.5">
              <div className="h-1.5 w-full rounded-full bg-white/75 overflow-hidden">
                <div
                  className={`h-full w-full origin-left rounded-full transition-transform duration-150 ${
                    motionLevel >= 20 ? 'bg-[#D9822B]' : 'bg-[#7A63B8]'
                  }`}
                  style={{ transform: `scaleX(${motionFillRatio})` }}
                />
              </div>
              <p className="text-[11px] text-[#5D647B]">
                {settings.motionHeatmapEnabled ? 'Tap to turn off' : 'Tap to enable'}
              </p>
            </div>
          </button>

          {/* Tile 3: Presence (Clickable toggle for person detection) */}
          <button
            type="button"
            aria-pressed={settings.detectionEnabled}
            onClick={() =>
              updateSettings((prev) => ({
                ...prev,
                detectionEnabled: !prev.detectionEnabled,
              }))
            }
            className={`text-left rounded-[26px] border p-4.5 sm:p-5 space-y-2 transition-all cursor-pointer active:scale-[0.98] ${
              settings.detectionEnabled
                ? 'bg-[#E7F4F0] border-[#BBE0D5] hover:border-[#97CFC0] shadow-[0_8px_22px_-12px_rgba(23,78,70,0.22)]'
                : 'bg-[#F7F3EB] border-[#E5DDD0] hover:bg-[#F2ECE2]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-xs font-semibold ${
                  settings.detectionEnabled ? 'text-[#174E46]' : 'text-[#5D647B]'
                }`}
              >
                Presence
              </span>
              <span
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                  settings.detectionEnabled
                    ? 'bg-white/85 text-[#2D7D71]'
                    : 'bg-white/70 text-[#737A91]'
                }`}
              >
                <UserCheck className="w-4 h-4" />
              </span>
            </div>
            <p
              className={`font-display text-xl font-extrabold tabular-nums ${
                settings.detectionEnabled ? 'text-[#123D37]' : 'text-[#5D647B]'
              }`}
            >
              {!settings.detectionEnabled
                ? 'Off'
                : !cameraRunning
                  ? 'Ready'
                  : filteredDetections.length > 0
                    ? `${filteredDetections.length} ${filteredDetections.length === 1 ? 'person' : 'people'}`
                    : 'Clear'}
            </p>
            <p className="text-[11px] text-[#5D647B] tabular-nums">
              {settings.detectionEnabled
                ? `Min ${Math.round(settings.minConfidence * 100)}% · tap to pause`
                : 'Video only · tap to enable'}
            </p>
          </button>

          {/* Tile 4: Paired Devices & Status (Opens Companion pairing screen) */}
          <button
            type="button"
            onClick={onGoToCompanion}
            className="text-left rounded-[26px] bg-[#FDF0E4] border border-[#F0D1B4] hover:border-[#E5B890] p-4.5 sm:p-5 space-y-2 transition-all cursor-pointer active:scale-[0.98] shadow-[0_8px_22px_-12px_rgba(122,68,20,0.2)]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#7A4414]">Paired devices</span>
              <span className="w-8 h-8 rounded-xl bg-white/85 text-[#8C4E18] flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </span>
            </div>
            <p className="font-display text-xl font-extrabold text-[#5C310C] tabular-nums">
              {pairedCount === 0
                ? signalConnected
                  ? 'Ready'
                  : 'Syncing…'
                : `${pairedCount} active`}
            </p>
            <p className="text-[11px] text-[#855122] truncate">{pairedDeviceSummary}</p>
          </button>
        </div>

        {pairingError && (
          <p role="alert" className="text-xs text-[#952C2C] bg-[#FDF1F1] border border-[#F1C5C5] rounded-2xl p-3.5">
            {pairingError}
          </p>
        )}
      </div>
    </div>
  );
};
