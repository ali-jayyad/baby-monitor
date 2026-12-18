import React, { useEffect, useState } from 'react';
import {
  BatteryCharging,
  BatteryLow,
  BatteryMedium,
  Flashlight,
  Mic,
  Moon,
  Music,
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
import { LULLABY_TRACKS, type CameraFacing } from '../shared/coco';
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
    battery,
    lullaby,
    lullabyError,
    activeSourceElement,
    activeStream,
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
    updateLullaby,
  } = controller;

  const [dimmed, setDimmed] = useState(false);
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  );

  useEffect(() => {
    if (!cameraRunning) setDimmed(false);
  }, [cameraRunning]);

  const [ultraPowerSaver, setUltraPowerSaver] = useState(false);

  useEffect(() => {
    if (!dimmed) {
      setUltraPowerSaver(false);
      return;
    }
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
        : `${pairingState.sessions[0].peerLabel} + ${pairedCount - 1} · active`;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
      {dimmed && cameraRunning && (
        <div
          data-testid="bedside-dimmer"
          role="dialog"
          aria-modal="true"
          aria-label="Bedside dimmed screen"
          className={`fixed inset-0 z-50 transition-colors duration-300 flex flex-col items-center justify-between px-6 py-12 select-none ${
            ultraPowerSaver ? 'bg-black text-[#555C6E]' : 'bg-[#0E1220] text-[#8E96B0]'
          }`}
        >
          <div className="w-full max-w-sm flex items-center justify-between text-xs font-mono-tabular tracking-wide">
            <div className="flex items-center gap-2">
              <span className={`w-1.5 h-1.5 rounded-full ${ultraPowerSaver ? 'bg-[#335577]' : 'bg-[#7AC4FF]'}`} aria-hidden="true" />
              <span>{ultraPowerSaver ? 'Ultra power saver' : 'Monitor active'}</span>
              <span aria-hidden="true">·</span>
              <span>{pairedCount} viewer{pairedCount === 1 ? '' : 's'}</span>
            </div>
            <button
              type="button"
              onClick={() => setUltraPowerSaver((v) => !v)}
              className={`px-3 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                ultraPowerSaver
                  ? 'bg-[#111622] border-[#222E44] text-[#7AC4FF]'
                  : 'bg-black/30 border-white/10 text-white/70 hover:text-white'
              }`}
            >
              {ultraPowerSaver ? 'Normal Dim' : 'Ultra Black'}
            </button>
          </div>

          <div className="text-center space-y-3">
            <p className={`font-display text-5xl sm:text-6xl font-bold tracking-tight tabular-nums ${
              ultraPowerSaver ? 'text-[#3A4A66] font-mono' : 'text-[#B5C6E3]'
            }`}>
              {clockText}
            </p>
            {!ultraPowerSaver && (
              <p className="text-xs font-mono-tabular text-[#6F82A6]">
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
            )}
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
            className={`min-h-[48px] px-6 py-3 rounded-full border text-sm font-semibold flex items-center gap-2 cursor-pointer transition-colors ${
              ultraPowerSaver
                ? 'bg-black border-[#222E44] text-[#88AACC] hover:bg-[#111622]'
                : 'bg-[#1C263D] border-[#2F3E61] hover:bg-[#24324F] text-[#DCE7FA]'
            }`}
          >
            <Sun className="w-4 h-4" />
            Wake screen
          </button>
        </div>
      )}

      {/* Left column: Nursery Viewfinder + Telemetry + Action Controls */}
      <div className="lg:col-span-7 space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-[26px] font-extrabold tracking-tight text-[#1D2B44]">
              Nursery Monitor
            </h1>
            <p className="text-xs sm:text-sm text-[#566885] mt-0.5">
              On-device person detection &amp; gentle motion tracking in Safari.
            </p>
          </div>
          <div className="shrink-0 flex items-center gap-3 text-xs font-mono-tabular">
            {battery.supported && (
              <span
                title={battery.charging ? `Charging · ${battery.level}%` : `Battery ${battery.level}%`}
                className={`inline-flex items-center gap-1 font-semibold ${
                  !battery.charging && battery.level <= 20
                    ? 'text-[#9C2F35]'
                    : battery.charging
                      ? 'text-[#1D6B51]'
                      : 'text-[#566885]'
                }`}
              >
                {battery.charging ? (
                  <BatteryCharging className="w-3.5 h-3.5" />
                ) : battery.level <= 20 ? (
                  <BatteryLow className="w-3.5 h-3.5" />
                ) : (
                  <BatteryMedium className="w-3.5 h-3.5" />
                )}
                <span>{battery.level}%</span>
              </span>
            )}
            {viewerTalking && (
              <span className="inline-flex items-center gap-1.5 text-[#1B639E] font-sans font-bold">
                <Mic className="w-3.5 h-3.5" />
                <span>Viewer speaking</span>
              </span>
            )}
            <span className="flex items-center gap-1.5">
              {cameraRunning ? (
                <span className="relative flex w-2 h-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#49A0E8] opacity-75" />
                  <span className="relative inline-flex rounded-full w-2 h-2 bg-[#49A0E8]" />
                </span>
              ) : (
                <span className="w-2 h-2 rounded-full bg-[#7586A3]" />
              )}
              <span className={cameraRunning ? 'text-[#1B639E] font-bold' : 'text-[#7586A3]'}>
                {cameraRunning ? 'LIVE' : 'STANDBY'}
              </span>
            </span>
          </div>
        </div>

        <CanvasPreview
          videoStream={cameraRunning ? activeStream : null}
          sourceElement={activeSourceElement}
          liveOverlayRef={liveOverlayRef}
          sourceWidth={frameWidth}
          sourceHeight={frameHeight}
          detections={filteredDetections}
          roiPolygons={settings.roiPolygons}
          paused={dimmed}
          data-testid="monitor-canvas"
        />



        {/* Plush Nursery Action Bar */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          {!cameraRunning ? (
            <button
              type="button"
              onClick={() => void startMonitor()}
              className="flex-1 min-w-[165px] min-h-[48px] px-6 py-3 rounded-full bg-[#49A0E8] hover:bg-[#368CD6] active:scale-[0.99] text-white font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap shadow-[0_8px_20px_-6px_rgba(73,160,232,0.52)]"
            >
              <Play className="w-4 h-4 fill-current" />
              Start monitor
            </button>
          ) : (
            <button
              type="button"
              onClick={() => stopMonitor(null)}
              className="flex-1 min-w-[165px] min-h-[48px] px-6 py-3 rounded-full bg-[#E06469] hover:bg-[#CC5055] active:scale-[0.99] text-white font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap shadow-[0_8px_20px_-6px_rgba(224,100,105,0.44)]"
            >
              <Square className="w-4 h-4 fill-current" />
              Stop monitor
            </button>
          )}

          <div
            role="group"
            aria-label="Camera lens"
            className="min-h-[48px] p-1 rounded-full bg-[#EAF2FC] border border-[#D5E6F8] flex items-center gap-1"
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
                      ? 'bg-white text-[#1D2B44] shadow-xs'
                      : 'text-[#566885] hover:text-[#1D2B44]'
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
                ? 'bg-[#F0F5FB] border-[#DDE7F4] text-[#96A5BC] cursor-not-allowed'
                : torchOn
                  ? 'bg-[#FFF3DC] border-[#F2CF8D] text-[#7D4F12] cursor-pointer'
                  : 'bg-white border-[#D5E6F8] text-[#1D2B44] hover:bg-[#F3F8FF] cursor-pointer'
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
                ? 'bg-[#F0F5FB] border-[#DDE7F4] text-[#96A5BC] cursor-not-allowed'
                : 'bg-[#F1ECFC] border-[#D8CBF5] text-[#4A3882] hover:bg-[#E8E0FA] cursor-pointer'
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
            className="rounded-2xl border border-[#F5C5C7] bg-[#FFF1F2] p-4 text-xs sm:text-sm text-[#9B2C32]"
          >
            {cameraError}
          </div>
        )}

        {backgroundNotice && !cameraRunning && (
          <div className="rounded-2xl border border-[#DCEAF8] bg-white p-4 text-xs sm:text-sm text-[#566885]">
            {backgroundNotice}
          </div>
        )}

        {lullaby.playing && (
          <div className="rounded-2xl border border-[#D9CCF5] bg-[#F2EDFD] px-4 py-3 flex items-center justify-between gap-3 text-xs text-[#3A286B]">
            <div className="flex items-center gap-2 min-w-0">
              <Music className="w-4 h-4 text-[#6F52B8] shrink-0" />
              <span className="font-semibold truncate">
                Playing {LULLABY_TRACKS.find((t) => t.id === lullaby.track)?.label ?? lullaby.track}
                {lullaby.endsAt ? ` · ${Math.max(1, Math.ceil((lullaby.endsAt - Date.now()) / 60_000))}m left` : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void updateLullaby({ playing: false })}
              className="shrink-0 min-h-[36px] px-3.5 rounded-full bg-white border border-[#D9CCF5] hover:bg-[#E7DFFB] font-semibold text-[#3A286B] cursor-pointer"
            >
              Stop audio
            </button>
          </div>
        )}

        {lullabyError && (
          <div role="status" className="rounded-2xl border border-[#F2CF8D] bg-[#FFF7E6] p-3.5 text-xs text-[#7D4F12]">
            {lullabyError}
          </div>
        )}

        {modelError && (
          <div className="rounded-2xl border border-[#F2CF8D] bg-[#FFF7E6] p-4 text-xs sm:text-sm text-[#7D4F12]">
            {modelError}
          </div>
        )}
      </div>

      {/* Right column: Interactive 2x2 Light Pastel Status & Toggle Tiles */}
      <div className="lg:col-span-5 space-y-4">
        <div className="grid grid-cols-2 gap-3.5">
          {/* Tile 1: Room Sound (Soft Mint Pastel) */}
          <button
            type="button"
            aria-pressed={settings.audioEnabled}
            onClick={() =>
              updateSettings((prev) => ({ ...prev, audioEnabled: !prev.audioEnabled }))
            }
            className={`text-left rounded-[26px] border p-4.5 sm:p-5 space-y-2.5 transition-all cursor-pointer active:scale-[0.98] ${
              settings.audioEnabled
                ? 'bg-[#E8F8F2] border-[#BEEAD9] hover:border-[#9ADAC2] shadow-[0_8px_22px_-12px_rgba(31,122,92,0.2)]'
                : 'bg-[#F1F5FB] border-[#DCE6F2] hover:bg-[#E9F0F9]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-xs font-semibold ${
                  settings.audioEnabled ? 'text-[#1D6B51]' : 'text-[#566885]'
                }`}
              >
                Room sound
              </span>
              <span
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                  settings.audioEnabled
                    ? 'bg-white/90 text-[#289671]'
                    : 'bg-white/80 text-[#7586A3]'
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
                settings.audioEnabled ? 'text-[#144D3A]' : 'text-[#566885]'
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
              <div className="h-1.5 w-full rounded-full bg-white/80 overflow-hidden">
                <div
                  className="h-full w-full origin-left rounded-full bg-[#38AC84] transition-transform duration-150"
                  style={{ transform: `scaleX(${soundFillRatio})` }}
                />
              </div>
              <p className="text-[11px] text-[#566885]">
                {settings.audioEnabled ? 'Tap to mute' : 'Tap to enable'}
              </p>
            </div>
          </button>

          {/* Tile 2: Crib Motion (Soft Lavender Pastel) */}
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
                ? 'bg-[#F2EDFD] border-[#D9CCF5] hover:border-[#C2B0ED] shadow-[0_8px_22px_-12px_rgba(92,66,166,0.2)]'
                : 'bg-[#F1F5FB] border-[#DCE6F2] hover:bg-[#E9F0F9]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-xs font-semibold ${
                  settings.motionHeatmapEnabled ? 'text-[#523B91]' : 'text-[#566885]'
                }`}
              >
                Crib motion
              </span>
              <span
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                  settings.motionHeatmapEnabled
                    ? 'bg-white/90 text-[#6F52B8]'
                    : 'bg-white/80 text-[#7586A3]'
                }`}
              >
                <Waves className="w-4 h-4" />
              </span>
            </div>
            <p
              className={`font-display text-xl font-extrabold tabular-nums ${
                settings.motionHeatmapEnabled ? 'text-[#3A286B]' : 'text-[#566885]'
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
              <div className="h-1.5 w-full rounded-full bg-white/80 overflow-hidden">
                <div
                  className={`h-full w-full origin-left rounded-full transition-transform duration-150 ${
                    motionLevel >= 20 ? 'bg-[#E58D45]' : 'bg-[#866BD1]'
                  }`}
                  style={{ transform: `scaleX(${motionFillRatio})` }}
                />
              </div>
              <p className="text-[11px] text-[#566885]">
                {settings.motionHeatmapEnabled ? 'Tap to turn off' : 'Tap to enable'}
              </p>
            </div>
          </button>

          {/* Tile 3: Presence (Signature Baby Blue Pastel) */}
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
                ? 'bg-[#E5F3FF] border-[#BBE0FC] hover:border-[#95CEF9] shadow-[0_8px_22px_-12px_rgba(45,127,196,0.22)]'
                : 'bg-[#F1F5FB] border-[#DCE6F2] hover:bg-[#E9F0F9]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-xs font-semibold ${
                  settings.detectionEnabled ? 'text-[#1B5B91]' : 'text-[#566885]'
                }`}
              >
                Presence
              </span>
              <span
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                  settings.detectionEnabled
                    ? 'bg-white/90 text-[#49A0E8]'
                    : 'bg-white/80 text-[#7586A3]'
                }`}
              >
                <UserCheck className="w-4 h-4" />
              </span>
            </div>
            <p
              className={`font-display text-xl font-extrabold tabular-nums ${
                settings.detectionEnabled ? 'text-[#14436B]' : 'text-[#566885]'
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
            <p className="text-[11px] text-[#566885] tabular-nums">
              {settings.detectionEnabled
                ? `Min ${Math.round(settings.minConfidence * 100)}% · tap to pause`
                : 'Video only · tap to enable'}
            </p>
          </button>

          {/* Tile 4: Paired Devices & Status (Warm Peach-Apricot Pastel) */}
          <button
            type="button"
            onClick={onGoToCompanion}
            className="text-left rounded-[26px] bg-[#FFF1E6] border border-[#F5D3BA] hover:border-[#ECB994] p-4.5 sm:p-5 space-y-2 transition-all cursor-pointer active:scale-[0.98] shadow-[0_8px_22px_-12px_rgba(168,93,34,0.18)]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#8C4D1E]">Paired devices</span>
              <span className="w-8 h-8 rounded-xl bg-white/90 text-[#C86E2D] flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </span>
            </div>
            <p className="font-display text-xl font-extrabold text-[#663612] tabular-nums">
              {pairedCount === 0
                ? signalConnected
                  ? 'Ready'
                  : 'Syncing…'
                : `${pairedCount} active`}
            </p>
            <p className="text-[11px] text-[#8A542B] truncate">{pairedDeviceSummary}</p>
          </button>
        </div>

        {pairingError && (
          <p role="alert" className="text-xs text-[#9B2C32] bg-[#FFF1F2] border border-[#F5C5C7] rounded-2xl p-3.5">
            {pairingError}
          </p>
        )}
      </div>
    </div>
  );
};
