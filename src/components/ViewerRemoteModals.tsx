import React, { useEffect, useState } from 'react';
import {
  Camera,
  Music,
  SlidersHorizontal,
  Square,
  Play,
  Volume2,
  X,
} from 'lucide-react';
import {
  LULLABY_TRACKS,
  RESOLUTION_PRESETS,
  type CameraFacing,
  type FrameRateMode,
  type LullabyState,
  type MonitorSettings,
  type ResolutionPreset,
} from '../shared/coco';

interface LullabyControlModalProps {
  open: boolean;
  lullaby: LullabyState;
  busy: boolean;
  disabled: boolean;
  error: string | null;
  onUpdate: (command: Partial<LullabyState>) => Promise<void>;
  onClose: () => void;
}

const TIMER_OPTIONS: { label: string; minutes: number | null }[] = [
  { label: 'Continuous', minutes: null },
  { label: '15m', minutes: 15 },
  { label: '30m', minutes: 30 },
  { label: '60m', minutes: 60 },
];

export const LullabyControlModal: React.FC<LullabyControlModalProps> = ({
  open,
  lullaby,
  busy,
  disabled,
  error,
  onUpdate,
  onClose,
}) => {
  const [draftVolume, setDraftVolume] = useState(lullaby.volume);

  useEffect(() => {
    setDraftVolume(lullaby.volume);
  }, [lullaby.volume]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const remainingMin =
    lullaby.playing && lullaby.endsAt
      ? Math.max(1, Math.ceil((lullaby.endsAt - Date.now()) / 60_000))
      : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="lullaby-modal-title"
      data-testid="lullaby-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1D2B44]/55 backdrop-blur-xs p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-[30px] bg-white border border-[#DCEAF8] p-5 sm:p-6 space-y-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-2xl bg-[#F2EDFD] text-[#6F52B8] flex items-center justify-center shrink-0">
              <Music className="w-4 h-4" />
            </span>
            <div>
              <h2 id="lullaby-modal-title" className="font-display text-lg font-extrabold text-[#1D2B44]">
                Nursery Soothing Sounds
              </h2>
              <p className="text-xs text-[#566885]">
                Plays gently from the camera phone speaker.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close soothing sounds"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-[#566885] hover:bg-[#EAF2FC] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3.5">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#1D2B44]">Lullabies</span>
              <span className="text-[11px] font-medium text-[#566885]">5 melodies</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {LULLABY_TRACKS.filter((t) => t.category === 'lullaby').map((item, idx, arr) => {
                const selected = lullaby.track === item.id;
                const spanFull = arr.length % 2 === 1 && idx === arr.length - 1;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={disabled || busy}
                    aria-pressed={selected}
                    onClick={() =>
                      void onUpdate({
                        track: item.id,
                        playing: true,
                      })
                    }
                    className={`text-left rounded-2xl border p-3 transition-colors cursor-pointer disabled:opacity-50 ${
                      spanFull ? 'col-span-2' : ''
                    } ${
                      selected
                        ? 'bg-[#F2EDFD] border-[#C2B0ED] text-[#3A286B]'
                        : 'bg-[#F6FAFF] border-[#DCEAF8] text-[#1D2B44] hover:bg-[#EDF4FC]'
                    }`}
                  >
                    <div className="text-xs font-bold">{item.label}</div>
                    <div className="text-[11px] text-[#566885] mt-0.5">{item.subtitle}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-semibold text-[#1D2B44] block">Soothing sounds</span>
            <div className="grid grid-cols-3 gap-2">
              {LULLABY_TRACKS.filter((t) => t.category === 'ambient').map((item) => {
                const selected = lullaby.track === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={disabled || busy}
                    aria-pressed={selected}
                    onClick={() =>
                      void onUpdate({
                        track: item.id,
                        playing: true,
                      })
                    }
                    className={`text-left rounded-2xl border p-2.5 transition-colors cursor-pointer disabled:opacity-50 ${
                      selected
                        ? 'bg-[#F2EDFD] border-[#C2B0ED] text-[#3A286B]'
                        : 'bg-[#F6FAFF] border-[#DCEAF8] text-[#1D2B44] hover:bg-[#EDF4FC]'
                    }`}
                  >
                    <div className="text-xs font-bold leading-tight">{item.label}</div>
                    <div className="text-[10px] text-[#566885] mt-0.5 leading-tight">{item.subtitle}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#1D2B44] flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5 text-[#6F52B8]" />
              Speaker volume
            </span>
            <span className="font-mono-tabular font-bold text-[#523B91]">
              {Math.round(draftVolume * 100)}%
            </span>
          </div>
          <input
            type="range"
            aria-label="Lullaby speaker volume"
            min={5}
            max={100}
            step={5}
            disabled={disabled}
            value={Math.round(draftVolume * 100)}
            onChange={(e) => {
              const nextVol = Number(e.target.value) / 100;
              setDraftVolume(nextVol);
              void onUpdate({ volume: nextVol });
            }}
            className="w-full nest-slider min-h-[34px] disabled:opacity-50"
          />
          <p className="text-[11px] text-[#566885]">
            Also raise the hardware volume buttons on the camera phone for max loudness.
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#1D2B44]">Auto fade-out timer</span>
            {remainingMin !== null && (
              <span className="font-mono-tabular text-[#523B91] font-semibold">
                {remainingMin}m left
              </span>
            )}
          </div>
          <div className="grid grid-cols-4 gap-1 p-1 rounded-full bg-[#EAF2FC] border border-[#D5E6F8]">
            {TIMER_OPTIONS.map((opt) => {
              const active = lullaby.timerMinutes === opt.minutes;
              return (
                <button
                  key={opt.label}
                  type="button"
                  disabled={disabled || busy}
                  aria-pressed={active}
                  onClick={() => void onUpdate({ timerMinutes: opt.minutes })}
                  className={`min-h-[36px] rounded-full text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                    active ? 'bg-white text-[#1D2B44] shadow-xs' : 'text-[#566885] hover:text-[#1D2B44]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {error && (
          <p role="alert" className="text-xs text-[#9C2F35] bg-[#FFF2F2] border border-[#F5C5C7] rounded-2xl p-3">
            {error}
          </p>
        )}

        <div className="pt-1 flex items-center gap-2.5">
          <button
            type="button"
            disabled={disabled || busy}
            onClick={() => void onUpdate({ playing: !lullaby.playing })}
            className={`flex-1 min-h-[46px] px-5 rounded-full text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 ${
              lullaby.playing
                ? 'bg-[#E06469] hover:bg-[#CC5055] text-white'
                : 'bg-[#6F52B8] hover:bg-[#5B40A0] text-white'
            }`}
          >
            {lullaby.playing ? <Square className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            <span>
              {busy
                ? 'Updating…'
                : lullaby.playing
                  ? 'Stop soothing audio'
                  : 'Play on camera phone'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface RemoteMonitorModalProps {
  open: boolean;
  settings: MonitorSettings | null;
  cameraRunning: boolean;
  busy: boolean;
  disabled: boolean;
  error: string | null;
  onPatchSettings: (patch: Partial<MonitorSettings>) => Promise<void>;
  onClose: () => void;
}

export const RemoteMonitorModal: React.FC<RemoteMonitorModalProps> = ({
  open,
  settings,
  cameraRunning,
  busy,
  disabled,
  error,
  onPatchSettings,
  onClose,
}) => {
  const [draftConfidence, setDraftConfidence] = useState(
    settings?.minConfidence ?? 0.4,
  );
  const [draftSensitivity, setDraftSensitivity] = useState(
    settings?.motionSensitivity ?? 0.5,
  );

  useEffect(() => {
    if (settings) {
      setDraftConfidence(settings.minConfidence);
      setDraftSensitivity(settings.motionSensitivity);
    }
  }, [settings?.minConfidence, settings?.motionSensitivity]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open || !settings) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="remote-monitor-title"
      data-testid="remote-monitor-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1D2B44]/55 backdrop-blur-xs p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-[30px] bg-white border border-[#DCEAF8] p-5 sm:p-6 space-y-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-2xl bg-[#E5F3FF] text-[#1B639E] flex items-center justify-center shrink-0">
              <Camera className="w-4 h-4" />
            </span>
            <div>
              <h2 id="remote-monitor-title" className="font-display text-lg font-extrabold text-[#1D2B44]">
                Remote Monitor Controls
              </h2>
              <p className="text-xs text-[#566885]">
                {cameraRunning
                  ? 'Changes apply directly on the nursery camera phone.'
                  : 'Changes will apply when the monitor starts.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close remote monitor controls"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-[#566885] hover:bg-[#EAF2FC] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Camera lens */}
        <div className="space-y-2">
          <span className="text-xs font-semibold text-[#1D2B44] block">Camera lens</span>
          <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[#EAF2FC] border border-[#D5E6F8]">
            {(
              [
                { id: 'environment', label: 'Rear camera' },
                { id: 'user', label: 'Front camera' },
              ] as { id: CameraFacing; label: string }[]
            ).map((lens) => {
              const active = settings.cameraFacing === lens.id;
              return (
                <button
                  key={lens.id}
                  type="button"
                  disabled={disabled || busy}
                  aria-pressed={active}
                  onClick={() => void onPatchSettings({ cameraFacing: lens.id })}
                  className={`min-h-[38px] rounded-full text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                    active ? 'bg-white text-[#1D2B44] shadow-xs' : 'text-[#566885] hover:text-[#1D2B44]'
                  }`}
                >
                  {lens.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Stream Resolution */}
        <div className="space-y-2">
          <span className="text-xs font-semibold text-[#1D2B44] block">
            Video quality (lower saves battery &amp; heat)
          </span>
          <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[#EAF2FC] border border-[#D5E6F8]">
            {(['low', 'medium', 'high'] as ResolutionPreset[]).map((preset) => {
              const spec = RESOLUTION_PRESETS[preset];
              const active = settings.resolution === preset;
              const shortLabel = preset === 'low' ? 'Low 240p' : preset === 'medium' ? 'Med 480p' : 'HD 720p';
              return (
                <button
                  key={preset}
                  type="button"
                  disabled={disabled || busy}
                  aria-pressed={active}
                  title={spec.label}
                  onClick={() => void onPatchSettings({ resolution: preset })}
                  className={`min-h-[38px] rounded-full text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                    active ? 'bg-white text-[#1D2B44] shadow-xs' : 'text-[#566885] hover:text-[#1D2B44]'
                  }`}
                >
                  {shortLabel}
                </button>
              );
            })}
          </div>
        </div>

        {/* Frame rate */}
        <div className="space-y-2">
          <span className="text-xs font-semibold text-[#1D2B44] block">Frame rate</span>
          <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[#EAF2FC] border border-[#D5E6F8]">
            {(
              [
                { id: 'auto', label: 'Auto (coolest)' },
                { id: 'fixed30', label: '30 fps smooth' },
              ] as { id: FrameRateMode; label: string }[]
            ).map((mode) => {
              const active = settings.frameRateMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  disabled={disabled || busy}
                  aria-pressed={active}
                  onClick={() => void onPatchSettings({ frameRateMode: mode.id })}
                  className={`min-h-[38px] rounded-full text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                    active ? 'bg-white text-[#1D2B44] shadow-xs' : 'text-[#566885] hover:text-[#1D2B44]'
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Monitor-side detection & microphone toggles */}
        <div className="pt-2 border-t border-[#EDF3FA] space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[#1D2B44]">Nursery microphone</p>
              <p className="text-[11px] text-[#566885]">Stream room audio from camera phone</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-label="Toggle nursery microphone on monitor"
              aria-checked={settings.audioEnabled}
              disabled={disabled || busy}
              onClick={() => void onPatchSettings({ audioEnabled: !settings.audioEnabled })}
              className={`shrink-0 relative inline-flex h-7 w-12 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                settings.audioEnabled ? 'bg-[#38AC84]' : 'bg-[#D3DFEE]'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                  settings.audioEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[#1D2B44]">On-device person AI</p>
              <p className="text-[11px] text-[#566885]">Turn off to lower phone heat &amp; battery</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-label="Toggle person AI detection on monitor"
              aria-checked={settings.detectionEnabled}
              disabled={disabled || busy}
              onClick={() => void onPatchSettings({ detectionEnabled: !settings.detectionEnabled })}
              className={`shrink-0 relative inline-flex h-7 w-12 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                settings.detectionEnabled ? 'bg-[#49A0E8]' : 'bg-[#D3DFEE]'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                  settings.detectionEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {settings.detectionEnabled && (
            <div className="space-y-1.5 pl-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-[#566885] font-medium">Person confidence</span>
                <span className="font-mono-tabular font-bold text-[#1B639E]">
                  {Math.round(draftConfidence * 100)}%
                </span>
              </div>
              <input
                type="range"
                aria-label="Remote person confidence threshold"
                min={10}
                max={95}
                step={5}
                disabled={disabled}
                value={Math.round(draftConfidence * 100)}
                onChange={(e) => {
                  const nextConf = Number(e.target.value) / 100;
                  setDraftConfidence(nextConf);
                  void onPatchSettings({ minConfidence: nextConf });
                }}
                className="w-full nest-slider min-h-[30px] disabled:opacity-50"
              />
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[#1D2B44]">Motion heat map engine</p>
              <p className="text-[11px] text-[#566885]">Track pixel motion on monitor phone</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-label="Toggle motion heat map on monitor"
              aria-checked={settings.motionHeatmapEnabled}
              disabled={disabled || busy}
              onClick={() =>
                void onPatchSettings({ motionHeatmapEnabled: !settings.motionHeatmapEnabled })
              }
              className={`shrink-0 relative inline-flex h-7 w-12 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                settings.motionHeatmapEnabled ? 'bg-[#866BD1]' : 'bg-[#D3DFEE]'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                  settings.motionHeatmapEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {settings.motionHeatmapEnabled && (
            <div className="space-y-1.5 pl-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-[#566885] font-medium">Motion sensitivity</span>
                <span className="font-mono-tabular font-bold text-[#523B91]">
                  {Math.round(draftSensitivity * 100)}%
                </span>
              </div>
              <input
                type="range"
                aria-label="Remote motion sensitivity"
                min={10}
                max={100}
                step={5}
                disabled={disabled}
                value={Math.round(draftSensitivity * 100)}
                onChange={(e) => {
                  const nextSens = Number(e.target.value) / 100;
                  setDraftSensitivity(nextSens);
                  void onPatchSettings({ motionSensitivity: nextSens });
                }}
                className="w-full nest-slider min-h-[30px] disabled:opacity-50"
              />
            </div>
          )}
        </div>

        {busy && (
          <div className="rounded-2xl border border-[#BBE0FC] bg-[#E5F3FF] p-3 text-xs text-[#184C78] flex items-center gap-2">
            <SlidersHorizontal className="w-3.5 h-3.5 animate-pulse shrink-0" />
            <span>Applying settings on camera phone…</span>
          </div>
        )}

        {error && (
          <p role="alert" className="text-xs text-[#9C2F35] bg-[#FFF2F2] border border-[#F5C5C7] rounded-2xl p-3">
            {error}
          </p>
        )}
      </div>
    </div>
  );
};
