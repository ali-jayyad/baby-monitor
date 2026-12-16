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
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
          Person Detection &amp; Heat Map
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-1">
          Configure person-only detection and nursery motion heat map overlays. Settings save
          locally and apply to paired viewers.
        </p>
      </div>

      {/* Unified Settings Sheet */}
      <div className="rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100">
        {/* Person detection */}
        <section className="p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <label htmlFor="toggle-detection" className="text-sm font-semibold text-slate-900 block">
                Person detection
              </label>
              <p className="text-xs text-slate-500 mt-0.5">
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
              className={`shrink-0 min-h-[44px] min-w-[64px] px-3.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                settings.detectionEnabled
                  ? 'bg-teal-600 text-white hover:bg-teal-700'
                  : 'bg-slate-100 text-slate-600 border border-slate-200 hover:bg-slate-200'
              }`}
            >
              {settings.detectionEnabled ? 'On' : 'Off'}
            </button>
          </div>

          {settings.detectionEnabled && (
            <>
              <div className="pt-4 border-t border-slate-100 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="confidence-slider" className="text-sm font-medium text-slate-800">
                    Person confidence threshold
                  </label>
                  <span className="text-sm font-mono-tabular font-semibold text-teal-700">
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
                <div className="flex justify-between text-[11px] font-mono-tabular text-slate-400">
                  <span>10%</span>
                  <span>40% default</span>
                  <span>95%</span>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 space-y-3">
                <div>
                  <p className="text-sm font-medium text-slate-800">Bounding box sync</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Smooth video keeps full frame rate. Exact sync runs inference before drawing
                    each frame.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100">
                  {(['smooth', 'exact'] as OverlayMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={settings.overlayMode === mode}
                      onClick={() => updateSettings((prev) => ({ ...prev, overlayMode: mode }))}
                      className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        settings.overlayMode === mode
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-500 hover:text-slate-900'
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
        <section className="p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <label htmlFor="toggle-heatmap" className="text-sm font-semibold text-slate-900 block">
                Motion heat map
              </label>
              <p className="text-xs text-slate-500 mt-0.5">
                Highlights recent nursery movement in translucent cyan-to-amber over video.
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
              className={`shrink-0 min-h-[44px] min-w-[64px] px-3.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                settings.motionHeatmapEnabled
                  ? 'bg-sky-600 text-white hover:bg-sky-700'
                  : 'bg-slate-100 text-slate-600 border border-slate-200 hover:bg-slate-200'
              }`}
            >
              {settings.motionHeatmapEnabled ? 'On' : 'Off'}
            </button>
          </div>

          {settings.motionHeatmapEnabled && (
            <div className="pt-4 border-t border-slate-100 space-y-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="motion-sensitivity-slider" className="text-sm font-medium text-slate-800">
                    Motion sensitivity
                  </label>
                  <span className="text-sm font-mono-tabular font-semibold text-sky-700">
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
                <div className="flex justify-between text-[11px] font-mono-tabular text-slate-400">
                  <span>10% large moves</span>
                  <span>55% balanced</span>
                  <span>100% subtle</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <div className="flex items-center gap-3 text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-sky-500" />
                    Slight
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                    Active
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-red-500" />
                    High
                  </span>
                </div>

                <button
                  type="button"
                  onClick={clearMotionHeatmap}
                  className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-700 flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Clear heat trail</span>
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Nursery microphone audio */}
        <section className="p-5 sm:p-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <label htmlFor="toggle-audio" className="text-sm font-semibold text-slate-900 block">
                Nursery audio
              </label>
              <p className="text-xs text-slate-500 mt-0.5">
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
              className={`shrink-0 min-h-[44px] min-w-[64px] px-3.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                settings.audioEnabled
                  ? 'bg-teal-600 text-white hover:bg-teal-700'
                  : 'bg-slate-100 text-slate-600 border border-slate-200 hover:bg-slate-200'
              }`}
            >
              {settings.audioEnabled ? 'On' : 'Off'}
            </button>
          </div>
        </section>

        {/* Video resolution & frame rate */}
        <section className="p-5 sm:p-6 space-y-5">
          <div className="space-y-3">
            <div>
              <p className="text-sm font-semibold text-slate-900">Video resolution</p>
              <p className="text-xs text-slate-500 mt-0.5">
                Changing resolution restarts an active camera stream briefly.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100">
              {(['low', 'medium', 'high'] as ResolutionPreset[]).map((presetId) => {
                const spec = RESOLUTION_PRESETS[presetId];
                const active = settings.resolution === presetId;
                return (
                  <button
                    key={presetId}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updateSettings((prev) => ({ ...prev, resolution: presetId }))}
                    className={`min-h-[44px] px-2 py-2 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                      active
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    <span className="block font-semibold capitalize">{presetId}</span>
                    <span className="block text-[11px] font-mono-tabular text-slate-400">
                      {spec.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-3">
            <div>
              <p className="text-sm font-semibold text-slate-900">Camera frame rate</p>
              <p className="text-xs text-slate-500 mt-0.5">
                Auto allows longer exposure in dim rooms; Fixed 30 fps requests steady cadence.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100">
              {(['auto', 'fixed30'] as FrameRateMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={settings.frameRateMode === mode}
                  onClick={() => updateSettings((prev) => ({ ...prev, frameRateMode: mode }))}
                  className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    settings.frameRateMode === mode
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {mode === 'auto' ? 'Auto' : 'Fixed 30 fps'}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-3">
            <div>
              <p className="text-sm font-semibold text-slate-900">Camera lens</p>
              <p className="text-xs text-slate-500 mt-0.5">
                Choose rear camera for main mounting or front camera for bedside positioning.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100">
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
                  className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    settings.cameraFacing === lens.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {lens.label}
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
