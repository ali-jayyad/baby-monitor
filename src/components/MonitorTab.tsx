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

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
      {dimmed && cameraRunning && (
        <div
          data-testid="bedside-dimmer"
          role="dialog"
          aria-modal="true"
          aria-label="Bedside dimmed screen"
          className="fixed inset-0 z-50 bg-[#0B100F] text-[#7D8C88] flex flex-col items-center justify-between px-6 py-12 select-none"
        >
          <div className="text-xs font-mono-tabular tracking-wide text-[#5B6966] flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-[#289288]" aria-hidden="true" />
            <span>Monitor active</span>
            <span aria-hidden="true">·</span>
            <span>{pairingState.sessions.length} viewer{pairingState.sessions.length === 1 ? '' : 's'}</span>
          </div>

          <div className="text-center space-y-3">
            <p className="text-5xl sm:text-6xl font-mono-tabular font-semibold tracking-tight text-[#859490]">
              {clockText}
            </p>
            <p className="text-xs font-mono-tabular text-[#5B6966]">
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
              <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#E2A453]">
                <Mic className="w-3.5 h-3.5" />
                <span>Viewer speaking</span>
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => setDimmed(false)}
            className="min-h-[48px] px-6 py-3 rounded-2xl bg-[#16201E] border border-[#253330] hover:bg-[#1E2B29] text-[#C8D3D0] text-sm font-medium flex items-center gap-2 cursor-pointer transition-colors"
          >
            <Sun className="w-4 h-4" />
            Wake screen
          </button>
        </div>
      )}

      {/* Left column: Viewfinder + Live Telemetry + Primary Actions */}
      <div className="lg:col-span-7 space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1D2927]">
              Baby Monitor
            </h1>
            <p className="text-xs sm:text-sm text-[#62706D] mt-0.5">
              On-device person detection &amp; motion heat map for calm bedside monitoring.
            </p>
          </div>
          <div className="shrink-0 flex items-center gap-3 text-xs font-mono-tabular">
            {viewerTalking && (
              <span className="inline-flex items-center gap-1.5 text-[#1B5C57] font-sans font-semibold">
                <Mic className="w-3.5 h-3.5" />
                <span>Viewer speaking</span>
              </span>
            )}
            <span className="flex items-center gap-1.5">
              {cameraRunning && (
                <span className="w-2 h-2 rounded-full bg-[#247D75]" aria-hidden="true" />
              )}
              <span className={cameraRunning ? 'text-[#1B5C57] font-semibold' : 'text-[#7D8A87]'}>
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
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-xs text-[#62706D] font-mono-tabular">
          <span>
            Video <strong className="text-[#1D2927] font-semibold">{videoFps}</strong> fps
          </span>
          <span aria-hidden="true" className="text-[#C8D1CA]">·</span>
          <span>
            Det <strong className="text-[#1D2927] font-semibold">{detectionFps}</strong> /s
          </span>
          <span aria-hidden="true" className="text-[#C8D1CA]">·</span>
          <span>
            Latency{' '}
            <strong className="text-[#1D2927] font-semibold">
              {inferenceMs !== null ? `${inferenceMs} ms` : '—'}
            </strong>
          </span>
          <span aria-hidden="true" className="text-[#C8D1CA]">·</span>
          <span>
            Motion{' '}
            <strong
              className={
                !settings.motionHeatmapEnabled
                  ? 'text-[#8C9895] font-medium'
                  : motionLevel >= 20
                    ? 'text-[#8A5316] font-semibold'
                    : 'text-[#1B5C57] font-semibold'
              }
            >
              {!settings.motionHeatmapEnabled
                ? 'Off'
                : !cameraRunning
                  ? '—'
                  : motionLevel < 5
                    ? 'Calm'
                    : `${motionLevel}%`}
            </strong>
          </span>
          <span aria-hidden="true" className="text-[#C8D1CA]">·</span>
          <span>
            Sound{' '}
            <strong className="text-[#1D2927] font-semibold">
              {!settings.audioEnabled
                ? 'Off'
                : !cameraRunning
                  ? '—'
                  : audioSupported
                    ? `${soundLevel}%`
                    : 'No mic'}
            </strong>
          </span>
          <span aria-hidden="true" className="text-[#C8D1CA]">·</span>
          <span>
            Model{' '}
            <strong className="text-[#1D2927] font-semibold">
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
              <span aria-hidden="true" className="text-[#C8D1CA]">·</span>
              <span className="text-[#1D2927] font-medium">
                {filteredDetections.length}{' '}
                {filteredDetections.length === 1 ? 'person' : 'people'}
              </span>
            </>
          )}
        </div>

        {/* Primary Action Bar */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          {!cameraRunning ? (
            <button
              type="button"
              onClick={() => void startMonitor()}
              className="flex-1 min-w-[160px] min-h-[48px] px-5 py-3 rounded-2xl bg-[#1E6868] hover:bg-[#195757] active:scale-[0.99] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap shadow-[0_6px_18px_-6px_rgba(30,104,104,0.45)]"
            >
              <Play className="w-4 h-4 fill-current" />
              Start monitor
            </button>
          ) : (
            <button
              type="button"
              onClick={() => stopMonitor(null)}
              className="flex-1 min-w-[160px] min-h-[48px] px-5 py-3 rounded-2xl bg-[#C94A4A] hover:bg-[#B23E3E] active:scale-[0.99] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap shadow-[0_6px_18px_-6px_rgba(201,74,74,0.38)]"
            >
              <Square className="w-4 h-4 fill-current" />
              Stop monitor
            </button>
          )}

          <div
            role="group"
            aria-label="Camera lens"
            className="min-h-[48px] p-1 rounded-2xl bg-[#EDF1EC] border border-[#E1E6DF] flex items-center gap-1"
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
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-white text-[#1D2927] shadow-xs'
                      : 'text-[#62706D] hover:text-[#1D2927]'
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
            className={`min-h-[48px] px-4 py-3 rounded-2xl border text-sm font-medium flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
              !cameraRunning || !torchSupported
                ? 'bg-[#EFF2EE] border-[#E3E8E2] text-[#98A6A3] cursor-not-allowed'
                : torchOn
                  ? 'bg-[#FFF6E9] border-[#E8C58E] text-[#8A5316] cursor-pointer'
                  : 'bg-white border-[#E1E6DF] text-[#2F3D3A] hover:bg-[#F8FAF7] cursor-pointer'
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
            className={`min-h-[48px] px-4 py-3 rounded-2xl border text-sm font-medium flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
              !cameraRunning
                ? 'bg-[#EFF2EE] border-[#E3E8E2] text-[#98A6A3] cursor-not-allowed'
                : 'bg-white border-[#E1E6DF] text-[#2F3D3A] hover:bg-[#F8FAF7] cursor-pointer'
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
            className="rounded-2xl border border-[#F2C7C7] bg-[#FDF2F2] p-3.5 text-xs sm:text-sm text-[#9F2E2E]"
          >
            {cameraError}
          </div>
        )}

        {backgroundNotice && !cameraRunning && (
          <div className="rounded-2xl border border-[#E3E8E2] bg-white p-3.5 text-xs sm:text-sm text-[#5B6966]">
            {backgroundNotice}
          </div>
        )}

        {modelError && (
          <div className="rounded-2xl border border-[#E8C58E] bg-[#FFF6E9] p-3.5 text-xs sm:text-sm text-[#7C4A12]">
            {modelError}
          </div>
        )}
      </div>

      {/* Right column: Unified Soft Control Sheet */}
      <div className="lg:col-span-5">
        <div className="rounded-3xl bg-white border border-[#E3E8E2] shadow-[0_6px_24px_-8px_rgba(29,41,39,0.06)] divide-y divide-[#EFF2EE]">
          {/* Section 1: Person & Motion */}
          <section className="p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#1D2927]">Person &amp; motion</h2>
                <p className="text-xs text-[#62706D] mt-0.5 tabular-nums">
                  {settings.detectionEnabled
                    ? `Person ${Math.round(settings.minConfidence * 100)}% min`
                    : 'Person detection off'}
                  {' · '}
                  {settings.motionHeatmapEnabled
                    ? `Heat map ${Math.round(settings.motionSensitivity * 100)}%`
                    : 'Heat map off'}
                </p>
              </div>
              <button
                type="button"
                onClick={onGoToDetection}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#EDF1EC] hover:bg-[#E2E8E1] text-xs font-medium text-[#1D2927] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#5B6966]" />
                Edit
              </button>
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
                className={`min-h-[44px] px-3.5 py-2 rounded-2xl text-xs font-semibold border flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  settings.detectionEnabled
                    ? 'bg-[#EBF5F3] border-[#B4D8D2] text-[#174E4A]'
                    : 'bg-white border-[#E1E6DF] text-[#62706D] hover:text-[#1D2927]'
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
                className={`min-h-[44px] px-3.5 py-2 rounded-2xl text-xs font-semibold border flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  settings.motionHeatmapEnabled
                    ? 'bg-[#EEF6FB] border-[#BCD8EA] text-[#225878]'
                    : 'bg-white border-[#E1E6DF] text-[#62706D] hover:text-[#1D2927]'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                <span>Motion heat map</span>
              </button>
            </div>

            {cameraRunning && (settings.detectionEnabled || settings.motionHeatmapEnabled) && (
              <div className="pt-2.5 border-t border-[#EFF2EE] flex flex-wrap items-center justify-between gap-2 text-xs font-mono-tabular">
                {settings.detectionEnabled && (
                  <span className="text-[#2F3D3A]">
                    {filteredDetections.length > 0
                      ? `Active: ${filteredDetections
                          .slice(0, 4)
                          .map((d) => `person ${Math.round(d.confidence * 100)}%`)
                          .join(' · ')}`
                      : 'No person in frame'}
                  </span>
                )}
                {settings.motionHeatmapEnabled && (
                  <span className={motionLevel >= 20 ? 'text-[#8A5316] font-semibold' : 'text-[#62706D]'}>
                    Activity {motionLevel}%
                  </span>
                )}
              </div>
            )}
          </section>

          {/* Section 2: Companion Viewers */}
          <section className="p-5 sm:p-6 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#1D2927]">Companion viewers</h2>
                <p className="text-xs text-[#62706D] mt-0.5 tabular-nums">
                  {pairingState.sessions.length === 0
                    ? 'No paired devices connected'
                    : `${pairingState.sessions.length} active ${
                        pairingState.sessions.length === 1 ? 'viewer' : 'viewers'
                      }`}
                </p>
              </div>
              <button
                type="button"
                onClick={onGoToCompanion}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#EDF1EC] hover:bg-[#E2E8E1] text-xs font-medium text-[#1D2927] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Users className="w-3.5 h-3.5 text-[#5B6966]" />
                Pair viewer
              </button>
            </div>

            <div className="text-xs text-[#62706D] flex items-center justify-between pt-1">
              <span>
                One-time pairing code{' '}
                <span className={signalConnected ? 'text-[#1B5C57]' : 'text-[#8A5316]'}>
                  ({signalConnected ? 'Firebase ready' : 'Connecting…'})
                </span>
              </span>
              <div className="flex items-center gap-2">
                <span className="font-mono-tabular text-sm font-bold tracking-widest text-[#1E6868]">
                  {pairingState.code}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyCode()}
                  aria-label="Copy pairing code"
                  className="min-h-[38px] min-w-[38px] px-2 rounded-xl bg-[#EDF1EC] hover:bg-[#E2E8E1] text-[#5B6966] flex items-center justify-center transition-colors cursor-pointer"
                >
                  {copiedCode ? (
                    <Check className="w-3.5 h-3.5 text-[#1E6868]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            {pairingError && (
              <p role="alert" className="text-xs text-[#9F2E2E] bg-[#FDF2F2] border border-[#F2C7C7] rounded-2xl p-2.5">
                {pairingError}
              </p>
            )}
          </section>

          {/* Section 3: Offline Storage */}
          <OfflineDownloadCard embeddedInSheet />
        </div>
      </div>
    </div>
  );
};
