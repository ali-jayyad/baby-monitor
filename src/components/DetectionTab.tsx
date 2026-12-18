import React from 'react';
import { RotateCcw } from 'lucide-react';
import {
  RESOLUTION_PRESETS,
  type CameraFacing,
  type FrameRateMode,
  type OverlayMode,
  type ResolutionPreset,
} from '../shared/coco';
import type { MonitorController } from '../hooks/useMonitorController';
import { OfflineDownloadCard } from './OfflineInstallUI';

interface DetectionTabProps {
  controller: MonitorController;
}

export const DetectionTab: React.FC<DetectionTabProps> = ({ controller }) => {
  const { settings, updateSettings, clearMotionHeatmap } = controller;
  const confidencePct = Math.round(settings.minConfidence * 100);
  const sensitivityPct = Math.round(settings.motionSensitivity * 100);

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-[26px] font-extrabold tracking-tight text-[#1D2B44]">
          Settings
        </h1>
        <p className="text-xs sm:text-sm text-[#566885] mt-1">
          Configure person detection, motion heat map sensitivity, camera quality, and offline
          storage.
        </p>
      </div>

      {/* Soft Nursery Settings Sheet */}
      <div className="rounded-[30px] bg-white border border-[#DCEAF8] shadow-[0_12px_32px_-12px_rgba(30,74,122,0.08)] divide-y divide-[#EDF3FA]">
        {/* Person detection */}
        <section className="p-5 sm:p-7 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <label htmlFor="toggle-detection" className="font-display text-base font-bold text-[#1D2B44] block">
                Person detection
              </label>
              <p className="text-xs text-[#566885] mt-0.5">
                Detect people on-device with YOLO26n. Turn off to stream video only.
              </p>
            </div>
            <button
              id="toggle-detection"
              type="button"
              role="switch"
              aria-checked={settings.detectionEnabled}
              onClick={() =>
                updateSettings((prev) => ({ ...prev, detectionEnabled: !prev.detectionEnabled }))
              }
              className={`shrink-0 relative inline-flex h-8 w-14 items-center rounded-full transition-colors cursor-pointer ${
                settings.detectionEnabled ? 'bg-[#49A0E8]' : 'bg-[#D3DFEE]'
              }`}
            >
              <span className="sr-only">{settings.detectionEnabled ? 'On' : 'Off'}</span>
              <span
                className={`inline-block h-6 w-6 transform rounded-full bg-white shadow-sm transition-transform ${
                  settings.detectionEnabled ? 'translate-x-7' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {settings.detectionEnabled && (
            <>
              <div className="pt-4 border-t border-[#EDF3FA] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="confidence-slider" className="text-sm font-semibold text-[#1D2B44]">
                    Person confidence threshold
                  </label>
                  <span className="text-sm font-mono-tabular font-bold text-[#1B639E]">
                    {confidencePct}%
                  </span>
                </div>
                <input
                  id="confidence-slider"
                  type="range"
                  min={10}
                  max={95}
                  step={5}
                  value={confidencePct}
                  onChange={(e) => {
                    const val = Number(e.target.value) / 100;
                    updateSettings((prev) => ({ ...prev, minConfidence: val }));
                  }}
                  className="w-full nest-slider min-h-[36px]"
                />
                <div className="flex justify-between text-[11px] font-mono-tabular text-[#7586A3]">
                  <span>10%</span>
                  <span>40% default</span>
                  <span>95%</span>
                </div>
              </div>

              <div className="pt-4 border-t border-[#EDF3FA] space-y-3">
                <div>
                  <p className="text-sm font-semibold text-[#1D2B44]">Bounding box sync</p>
                  <p className="text-xs text-[#566885] mt-0.5">
                    Smooth video keeps full frame rate. Exact sync runs inference before drawing
                    each frame.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[#EAF2FC] border border-[#D5E6F8]">
                  {(['smooth', 'exact'] as OverlayMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={settings.overlayMode === mode}
                      onClick={() => updateSettings((prev) => ({ ...prev, overlayMode: mode }))}
                      className={`min-h-[42px] px-3 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                        settings.overlayMode === mode
                          ? 'bg-white text-[#1D2B44] shadow-xs'
                          : 'text-[#566885] hover:text-[#1D2B44]'
                      }`}
                    >
                      {mode === 'smooth' ? 'Smooth video' : 'Exact sync'}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </section>

        {/* Motion heat map */}
        <section className="p-5 sm:p-7 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <label htmlFor="toggle-heatmap" className="font-display text-base font-bold text-[#1D2B44] block">
                Motion heat map
              </label>
              <p className="text-xs text-[#566885] mt-0.5">
                Highlights recent nursery movement in translucent sky-to-honey over video.
              </p>
            </div>
            <button
              id="toggle-heatmap"
              type="button"
              role="switch"
              aria-checked={settings.motionHeatmapEnabled}
              onClick={() =>
                updateSettings((prev) => ({
                  ...prev,
                  motionHeatmapEnabled: !prev.motionHeatmapEnabled,
                }))
              }
              className={`shrink-0 relative inline-flex h-8 w-14 items-center rounded-full transition-colors cursor-pointer ${
                settings.motionHeatmapEnabled ? 'bg-[#866BD1]' : 'bg-[#D3DFEE]'
              }`}
            >
              <span className="sr-only">{settings.motionHeatmapEnabled ? 'On' : 'Off'}</span>
              <span
                className={`inline-block h-6 w-6 transform rounded-full bg-white shadow-sm transition-transform ${
                  settings.motionHeatmapEnabled ? 'translate-x-7' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {settings.motionHeatmapEnabled && (
            <div className="pt-4 border-t border-[#EDF3FA] space-y-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="motion-sensitivity-slider" className="text-sm font-semibold text-[#1D2B44]">
                    Motion sensitivity
                  </label>
                  <span className="text-sm font-mono-tabular font-bold text-[#523B91]">
                    {sensitivityPct}%
                  </span>
                </div>
                <input
                  id="motion-sensitivity-slider"
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={sensitivityPct}
                  onChange={(e) => {
                    const val = Number(e.target.value) / 100;
                    updateSettings((prev) => ({ ...prev, motionSensitivity: val }));
                  }}
                  className="w-full nest-slider min-h-[36px]"
                />
                <div className="flex justify-between text-[11px] font-mono-tabular text-[#7586A3]">
                  <span>10% large moves</span>
                  <span>55% balanced</span>
                  <span>100% subtle</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#EDF3FA]">
                <div className="flex items-center gap-3 text-[11px] text-[#566885]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#49A0E8]" />
                    Slight
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#E8A554]" />
                    Active
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#E06469]" />
                    High
                  </span>
                </div>

                <button
                  type="button"
                  onClick={clearMotionHeatmap}
                  className="min-h-[40px] px-4 py-1.5 rounded-full bg-[#F2EDFD] hover:bg-[#E7DFFB] text-xs font-semibold text-[#4A3882] flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Clear heat trail</span>
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Nursery microphone audio */}
        <section className="p-5 sm:p-7">
          <div className="flex items-center justify-between gap-4">
            <div>
              <label htmlFor="toggle-audio" className="font-display text-base font-bold text-[#1D2B44] block">
                Nursery audio
              </label>
              <p className="text-xs text-[#566885] mt-0.5">
                Stream room sound over WebRTC and track ambient sound levels on paired viewers.
              </p>
            </div>
            <button
              id="toggle-audio"
              type="button"
              role="switch"
              aria-checked={settings.audioEnabled}
              onClick={() =>
                updateSettings((prev) => ({
                  ...prev,
                  audioEnabled: !prev.audioEnabled,
                }))
              }
              className={`shrink-0 relative inline-flex h-8 w-14 items-center rounded-full transition-colors cursor-pointer ${
                settings.audioEnabled ? 'bg-[#38AC84]' : 'bg-[#D3DFEE]'
              }`}
            >
              <span className="sr-only">{settings.audioEnabled ? 'On' : 'Off'}</span>
              <span
                className={`inline-block h-6 w-6 transform rounded-full bg-white shadow-sm transition-transform ${
                  settings.audioEnabled ? 'translate-x-7' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </section>

        {/* Video resolution & frame rate */}
        <section className="p-5 sm:p-7 space-y-5">
          <div className="space-y-3">
            <div>
              <p className="font-display text-base font-bold text-[#1D2B44]">Video resolution</p>
              <p className="text-xs text-[#566885] mt-0.5">
                Changing resolution restarts an active camera stream briefly.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-[#EAF2FC] border border-[#D5E6F8]">
              {(['low', 'medium', 'high'] as ResolutionPreset[]).map((presetId) => {
                const spec = RESOLUTION_PRESETS[presetId];
                const active = settings.resolution === presetId;
                return (
                  <button
                    key={presetId}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updateSettings((prev) => ({ ...prev, resolution: presetId }))}
                    className={`min-h-[44px] px-2 py-2 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                      active
                        ? 'bg-white text-[#1D2B44] shadow-xs'
                        : 'text-[#566885] hover:text-[#1D2B44]'
                    }`}
                  >
                    <span className="block font-bold capitalize">{presetId}</span>
                    <span className="block text-[11px] font-mono-tabular text-[#7586A3]">
                      {spec.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-4 border-t border-[#EDF3FA] space-y-3">
            <div>
              <p className="font-display text-base font-bold text-[#1D2B44]">Camera frame rate</p>
              <p className="text-xs text-[#566885] mt-0.5">
                Auto allows longer exposure in dim rooms; Fixed 30 fps requests steady cadence.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[#EAF2FC] border border-[#D5E6F8]">
              {(['auto', 'fixed30'] as FrameRateMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={settings.frameRateMode === mode}
                  onClick={() => updateSettings((prev) => ({ ...prev, frameRateMode: mode }))}
                  className={`min-h-[42px] px-3 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                    settings.frameRateMode === mode
                      ? 'bg-white text-[#1D2B44] shadow-xs'
                      : 'text-[#566885] hover:text-[#1D2B44]'
                  }`}
                >
                  {mode === 'auto' ? 'Auto' : 'Fixed 30 fps'}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-[#EDF3FA] space-y-3">
            <div>
              <p className="font-display text-base font-bold text-[#1D2B44]">Camera lens</p>
              <p className="text-xs text-[#566885] mt-0.5">
                Choose rear camera for main mounting or front camera for bedside positioning.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[#EAF2FC] border border-[#D5E6F8]">
              {(
                [
                  { id: 'environment', label: 'Rear camera' },
                  { id: 'user', label: 'Front camera' },
                ] as { id: CameraFacing; label: string }[]
              ).map((lens) => (
                <button
                  key={lens.id}
                  type="button"
                  aria-pressed={settings.cameraFacing === lens.id}
                  onClick={() => updateSettings((prev) => ({ ...prev, cameraFacing: lens.id }))}
                  className={`min-h-[42px] px-3 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                    settings.cameraFacing === lens.id
                      ? 'bg-white text-[#1D2B44] shadow-xs'
                      : 'text-[#566885] hover:text-[#1D2B44]'
                  }`}
                >
                  {lens.label}
                </button>
              ))}
            </div>
          </div>
        </section>

      </div>

      <OfflineDownloadCard />
    </div>
  );
};
