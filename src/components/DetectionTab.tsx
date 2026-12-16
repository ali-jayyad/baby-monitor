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
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1D2927]">
          Person Detection &amp; Heat Map
        </h1>
        <p className="text-xs sm:text-sm text-[#62706D] mt-1">
          Configure person-only detection and nursery motion heat map overlays. Settings save
          locally and apply to paired viewers.
        </p>
      </div>

      {/* Unified Settings Sheet */}
      <div className="rounded-3xl bg-white border border-[#E3E8E2] shadow-[0_6px_24px_-8px_rgba(29,41,39,0.06)] divide-y divide-[#EFF2EE]">
        {/* Person detection */}
        <section className="p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <label htmlFor="toggle-detection" className="text-sm font-semibold text-[#1D2927] block">
                Person detection
              </label>
              <p className="text-xs text-[#62706D] mt-0.5">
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
              className={`shrink-0 min-h-[44px] min-w-[68px] px-4 rounded-2xl text-xs font-semibold transition-colors cursor-pointer ${
                settings.detectionEnabled
                  ? 'bg-[#1E6868] text-white hover:bg-[#195757]'
                  : 'bg-[#EDF1EC] text-[#5B6966] border border-[#DDE3DC] hover:bg-[#E2E8E1]'
              }`}
            >
              {settings.detectionEnabled ? 'On' : 'Off'}
            </button>
          </div>

          {settings.detectionEnabled && (
            <>
              <div className="pt-4 border-t border-[#EFF2EE] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="confidence-slider" className="text-sm font-medium text-[#2F3D3A]">
                    Person confidence threshold
                  </label>
                  <span className="text-sm font-mono-tabular font-semibold text-[#1B5C57]">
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
                <div className="flex justify-between text-[11px] font-mono-tabular text-[#7D8A87]">
                  <span>10%</span>
                  <span>40% default</span>
                  <span>95%</span>
                </div>
              </div>

              <div className="pt-4 border-t border-[#EFF2EE] space-y-3">
                <div>
                  <p className="text-sm font-medium text-[#2F3D3A]">Bounding box sync</p>
                  <p className="text-xs text-[#62706D] mt-0.5">
                    Smooth video keeps full frame rate. Exact sync runs inference before drawing
                    each frame.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-[#EDF1EC]">
                  {(['smooth', 'exact'] as OverlayMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={settings.overlayMode === mode}
                      onClick={() => updateSettings((prev) => ({ ...prev, overlayMode: mode }))}
                      className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                        settings.overlayMode === mode
                          ? 'bg-white text-[#1D2927] shadow-xs'
                          : 'text-[#62706D] hover:text-[#1D2927]'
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
              <label htmlFor="toggle-heatmap" className="text-sm font-semibold text-[#1D2927] block">
                Motion heat map
              </label>
              <p className="text-xs text-[#62706D] mt-0.5">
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
              className={`shrink-0 min-h-[44px] min-w-[68px] px-4 rounded-2xl text-xs font-semibold transition-colors cursor-pointer ${
                settings.motionHeatmapEnabled
                  ? 'bg-[#2C7297] text-white hover:bg-[#235D7C]'
                  : 'bg-[#EDF1EC] text-[#5B6966] border border-[#DDE3DC] hover:bg-[#E2E8E1]'
              }`}
            >
              {settings.motionHeatmapEnabled ? 'On' : 'Off'}
            </button>
          </div>

          {settings.motionHeatmapEnabled && (
            <div className="pt-4 border-t border-[#EFF2EE] space-y-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="motion-sensitivity-slider" className="text-sm font-medium text-[#2F3D3A]">
                    Motion sensitivity
                  </label>
                  <span className="text-sm font-mono-tabular font-semibold text-[#225878]">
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
                <div className="flex justify-between text-[11px] font-mono-tabular text-[#7D8A87]">
                  <span>10% large moves</span>
                  <span>55% balanced</span>
                  <span>100% subtle</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#EFF2EE]">
                <div className="flex items-center gap-3 text-[11px] text-[#62706D]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#5BA4CF]" />
                    Slight
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#E2A453]" />
                    Active
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#D96857]" />
                    High
                  </span>
                </div>

                <button
                  type="button"
                  onClick={clearMotionHeatmap}
                  className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#EDF1EC] hover:bg-[#E2E8E1] text-xs font-medium text-[#2F3D3A] flex items-center gap-1.5 transition-colors cursor-pointer"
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
              <label htmlFor="toggle-audio" className="text-sm font-semibold text-[#1D2927] block">
                Nursery audio
              </label>
              <p className="text-xs text-[#62706D] mt-0.5">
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
              className={`shrink-0 min-h-[44px] min-w-[68px] px-4 rounded-2xl text-xs font-semibold transition-colors cursor-pointer ${
                settings.audioEnabled
                  ? 'bg-[#1E6868] text-white hover:bg-[#195757]'
                  : 'bg-[#EDF1EC] text-[#5B6966] border border-[#DDE3DC] hover:bg-[#E2E8E1]'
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
              <p className="text-sm font-semibold text-[#1D2927]">Video resolution</p>
              <p className="text-xs text-[#62706D] mt-0.5">
                Changing resolution restarts an active camera stream briefly.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-[#EDF1EC]">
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
                        ? 'bg-white text-[#1D2927] shadow-xs'
                        : 'text-[#62706D] hover:text-[#1D2927]'
                    }`}
                  >
                    <span className="block font-semibold capitalize">{presetId}</span>
                    <span className="block text-[11px] font-mono-tabular text-[#7D8A87]">
                      {spec.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-4 border-t border-[#EFF2EE] space-y-3">
            <div>
              <p className="text-sm font-semibold text-[#1D2927]">Camera frame rate</p>
              <p className="text-xs text-[#62706D] mt-0.5">
                Auto allows longer exposure in dim rooms; Fixed 30 fps requests steady cadence.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-[#EDF1EC]">
              {(['auto', 'fixed30'] as FrameRateMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={settings.frameRateMode === mode}
                  onClick={() => updateSettings((prev) => ({ ...prev, frameRateMode: mode }))}
                  className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    settings.frameRateMode === mode
                      ? 'bg-white text-[#1D2927] shadow-xs'
                      : 'text-[#62706D] hover:text-[#1D2927]'
                  }`}
                >
                  {mode === 'auto' ? 'Auto' : 'Fixed 30 fps'}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-[#EFF2EE] space-y-3">
            <div>
              <p className="text-sm font-semibold text-[#1D2927]">Camera lens</p>
              <p className="text-xs text-[#62706D] mt-0.5">
                Choose rear camera for main mounting or front camera for bedside positioning.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-[#EDF1EC]">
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
                  className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    settings.cameraFacing === lens.id
                      ? 'bg-white text-[#1D2927] shadow-xs'
                      : 'text-[#62706D] hover:text-[#1D2927]'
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
