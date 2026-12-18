import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_LULLABY_STATE,
  DEFAULT_MONITOR_SETTINGS,
  RESOLUTION_PRESETS,
  clampConfidence,
  clampSensitivity,
  filterDetections,
  sanitizeLullabyCommand,
  sanitizeRemoteSettingsPatch,
  type AcceleratorKind,
  type DetectionGroupId,
  type FilteredDetectionBox,
  type FrameMetadata,
  type LullabyState,
  type MonitorBatteryStatus,
  type MonitorSettings,
  type MonitorStatusSnapshot,
  type MotionHeatmapGrid,
  type RawDetectionBox,
} from '../shared/coco';
import { PairingManager, type PairingStateSnapshot } from '../shared/pairing';
import { YOLO_MODEL_LABEL, Yolo26Detector } from '../services/yoloDetector';
import { CanvasMotionSampler } from '../services/motionHeatmap';
import { LullabySynthPlayer } from '../services/lullabyPlayer';
import {
  createPeerConnection,
  waitForIceGathering,
} from '../services/serverlessRtc';
import {
  closeMonitorSignalRoom,
  createSignalId,
  deleteSignalPeerDoc,
  parseIceCandidates,
  registerMonitorSignalRoom,
  rejectMonitorPeer,
  subscribePeerDoc,
  subscribeRoomPeers,
  updateMonitorIce,
  updatePeerStatus,
  writeMonitorOffer,
  type SignalPeerDoc,
} from '../services/firebaseSignaling';
import {
  computeAudioLevelPercent,
  computeRoiMotionLevel,
  filterDetectionsByRoi,
  filterHeatmapByRoi,
} from '../shared/alerts';
import { withAppBase } from '../shared/basePath';
import type { LiveOverlayState } from '../components/CanvasPreview';

const SETTINGS_STORAGE_KEY = 'local_nest_settings_v1';
const UI_TELEMETRY_INTERVAL_MS = 250; // 4 Hz React HUD updates
const META_SEND_INTERVAL_MS = 66; // ~15 Hz metadata over unreliable DataChannel
const CALM_INFERENCE_INTERVAL_MS = 900; // ~1 Hz YOLO heartbeat when scene motion < 3%
// 1-sample silent PCM WAV to unlock HTMLAudioElement playback inside a user gesture on Android Chrome & iOS Safari
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

async function probeTorchSupport(track: MediaStreamTrack | null): Promise<boolean> {
  if (!track || track.readyState !== 'live') return false;
  try {
    const caps = (track.getCapabilities?.() ?? {}) as { torch?: boolean };
    if (caps.torch) return true;
  } catch {
    // ignore capability read error
  }
  try {
    const ImgCapture = (
      window as unknown as {
        ImageCapture?: new (t: MediaStreamTrack) => {
          getPhotoCapabilities?: () => Promise<{ fillLightMode?: string[]; torch?: boolean }>;
        };
      }
    ).ImageCapture;
    if (ImgCapture) {
      const cap = await new ImgCapture(track).getPhotoCapabilities?.();
      if (
        cap &&
        (cap.torch ||
          cap.fillLightMode?.includes('torch') ||
          cap.fillLightMode?.includes('flash'))
      ) {
        return true;
      }
    }
  } catch {
    // ImageCapture not supported or unavailable on this lens
  }
  return false;
}

function loadSavedSettings(): MonitorSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_MONITOR_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<MonitorSettings>;
    return {
      detectionEnabled:
        typeof parsed.detectionEnabled === 'boolean'
          ? parsed.detectionEnabled
          : DEFAULT_MONITOR_SETTINGS.detectionEnabled,
      motionHeatmapEnabled:
        typeof parsed.motionHeatmapEnabled === 'boolean'
          ? parsed.motionHeatmapEnabled
          : DEFAULT_MONITOR_SETTINGS.motionHeatmapEnabled,
      motionSensitivity: clampSensitivity(
        typeof parsed.motionSensitivity === 'number'
          ? parsed.motionSensitivity
          : DEFAULT_MONITOR_SETTINGS.motionSensitivity,
      ),
      audioEnabled:
        typeof parsed.audioEnabled === 'boolean'
          ? parsed.audioEnabled
          : DEFAULT_MONITOR_SETTINGS.audioEnabled,
      overlayMode:
        parsed.overlayMode === 'exact' || parsed.overlayMode === 'smooth'
          ? parsed.overlayMode
          : DEFAULT_MONITOR_SETTINGS.overlayMode,
      resolution:
        parsed.resolution === 'low' || parsed.resolution === 'medium' || parsed.resolution === 'high'
          ? parsed.resolution
          : DEFAULT_MONITOR_SETTINGS.resolution,
      frameRateMode:
        parsed.frameRateMode === 'fixed30' || parsed.frameRateMode === 'auto'
          ? parsed.frameRateMode
          : DEFAULT_MONITOR_SETTINGS.frameRateMode,
      cameraFacing:
        parsed.cameraFacing === 'user' || parsed.cameraFacing === 'environment'
          ? parsed.cameraFacing
          : DEFAULT_MONITOR_SETTINGS.cameraFacing,
      groups: {
        person:
          typeof parsed.groups?.person === 'boolean'
            ? parsed.groups.person
            : DEFAULT_MONITOR_SETTINGS.groups.person,
      },
      minConfidence: clampConfidence(
        typeof parsed.minConfidence === 'number'
          ? parsed.minConfidence
          : DEFAULT_MONITOR_SETTINGS.minConfidence,
      ),
      roiPolygons: sanitizeRemoteSettingsPatch({ roiPolygons: parsed.roiPolygons }).roiPolygons,
    };
  } catch {
    return DEFAULT_MONITOR_SETTINGS;
  }
}

interface RtcPeerEntry {
  sessionId: string;
  peerId: string;
  roomCode: string;
  token: string;
  pc: RTCPeerConnection;
  ctrlDc: RTCDataChannel | null;
  metaDc: RTCDataChannel | null;
  videoSender: RTCRtpSender | null;
  audioSender: RTCRtpSender | null;
  talkTrack: MediaStreamTrack | null;
  talking: boolean;
  appliedViewerIceCount: number;
  remoteDescriptionSet: boolean;
  unsubSignal: (() => void) | null;
  handshakeTimer: number | null;
  cleanupTimer: number | null;
}

export interface MonitorController {
  settings: MonitorSettings;
  cameraRunning: boolean;
  sourceKind: 'camera' | 'none';
  torchSupported: boolean;
  torchOn: boolean;
  torchPending: boolean;
  audioSupported: boolean;
  soundLevel: number;
  viewerTalking: boolean;
  wakeLockActive: boolean;
  modelState: 'idle' | 'loading' | 'ready' | 'error';
  modelError: string | null;
  cameraError: string | null;
  backgroundNotice: string | null;
  accelerator: AcceleratorKind;
  videoFps: number;
  detectionFps: number;
  inferenceMs: number | null;
  motionLevel: number;
  motionHeatmap: MotionHeatmapGrid | null;
  battery: MonitorBatteryStatus;
  lullaby: LullabyState;
  lullabyError: string | null;
  activeSourceElement: HTMLVideoElement | null;
  activeStream: MediaStream | null;
  liveOverlayRef: React.RefObject<LiveOverlayState | null>;
  frameWidth: number;
  frameHeight: number;
  renderRevision: number;
  filteredDetections: FilteredDetectionBox[];
  pairingState: PairingStateSnapshot;
  pairingError: string | null;
  signalConnected: boolean;
  companionUrl: string;
  startMonitor: () => Promise<void>;
  stopMonitor: (reasonNotice?: string | null) => void;
  toggleTorch: () => Promise<void>;
  updateSettings: (updater: (prev: MonitorSettings) => MonitorSettings) => void;
  updateLullaby: (command: Partial<LullabyState>) => Promise<void>;
  toggleGroup: (group: DetectionGroupId) => void;
  clearMotionHeatmap: () => void;
  regenerateCode: () => void;
  revokeCompanion: (sessionId: string) => void;
  revokeAllCompanions: () => void;
}

export function useMonitorController(): MonitorController {
  const [settings, setSettings] = useState<MonitorSettings>(() => loadSavedSettings());
  const settingsRef = useRef<MonitorSettings>(settings);

  const [cameraRunning, setCameraRunning] = useState(false);
  const [sourceKind, setSourceKind] = useState<'camera' | 'none'>('none');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [torchPending, setTorchPending] = useState(false);
  const [audioSupported, setAudioSupported] = useState(false);
  const [soundLevel, setSoundLevel] = useState(0);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [modelState, setModelState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [modelError, setModelError] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [backgroundNotice, setBackgroundNotice] = useState<string | null>(null);
  const [accelerator, setAccelerator] = useState<AcceleratorKind>('Off');

  const [videoFps, setVideoFps] = useState(0);
  const [detectionFps, setDetectionFps] = useState(0);
  const [inferenceMs, setInferenceMs] = useState<number | null>(null);
  const [motionLevel, setMotionLevel] = useState(0);
  const [activeStream, setActiveStream] = useState<MediaStream | null>(null);
  const [frameWidth, setFrameWidth] = useState(0);
  const [frameHeight, setFrameHeight] = useState(0);
  const [rawDetections, setRawDetections] = useState<RawDetectionBox[]>([]);

  const pairingManagerRef = useRef<PairingManager>(new PairingManager());
  const [pairingState, setPairingState] = useState<PairingStateSnapshot>(() =>
    pairingManagerRef.current.getSnapshot(),
  );
  const [pairingError, setPairingError] = useState<string | null>(null);
  const [signalConnected, setSignalConnected] = useState(false);
  const [signalRefreshTick, setSignalRefreshTick] = useState(0);
  const [viewerTalking, setViewerTalking] = useState(false);
  const lastSyncedCodeRef = useRef<string>(pairingState.code);

  const [battery, setBattery] = useState<MonitorBatteryStatus>({
    supported: false,
    level: 0,
    charging: false,
    updatedAt: 0,
  });
  const batteryRef = useRef<MonitorBatteryStatus>(battery);
  const [lullaby, setLullaby] = useState<LullabyState>(DEFAULT_LULLABY_STATE);
  const lullabyRef = useRef<LullabyState>(lullaby);
  const [lullabyError, setLullabyError] = useState<string | null>(null);
  const lullabyPlayerRef = useRef<LullabySynthPlayer | null>(null);
  const lullabyFadeTimerRef = useRef<number | null>(null);
  const lullabyStopTimerRef = useRef<number | null>(null);
  const lastCameraErrorRef = useRef<string | null>(null);

  const monitorIdRef = useRef<string>(createSignalId('mon'));
  const activeRoomCodeRef = useRef<string | null>(null);
  const handledPeersRef = useRef<Set<string>>(new Set());
  const rtcPeersRef = useRef<Map<string, RtcPeerEntry>>(new Map()); // keyed by sessionId
  const peerIdToSessionRef = useRef<Map<string, string>>(new Map());

  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const talkAudioElRef = useRef<HTMLAudioElement | null>(null);
  const talkAudioUnlockedRef = useRef(false);
  const talkUnDuckTimerRef = useRef<number | null>(null);
  const torchProbeTimersRef = useRef<number[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const videoTrackRef = useRef<MediaStreamTrack | null>(null);
  const audioTrackRef = useRef<MediaStreamTrack | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioSamplesRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const latestSoundRef = useRef(0);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const detectorRef = useRef<Yolo26Detector | null>(null);
  const motionSamplerRef = useRef<CanvasMotionSampler>(new CanvasMotionSampler());
  const latestMotionRef = useRef<{
    level: number;
    heatmap: MotionHeatmapGrid | null;
    hasHeat: boolean;
  }>({
    level: 0,
    heatmap: null,
    hasHeat: false,
  });
  const liveOverlayRef = useRef<LiveOverlayState | null>(null);
  const overlayVersionRef = useRef(0);
  const lastSentHadHeatRef = useRef(false);

  const runningRef = useRef(false);
  const sourceKindRef = useRef<'camera' | 'none'>('none');
  const generationRef = useRef(0);
  const rafIdRef = useRef<number | null>(null);

  const latestRawRef = useRef<{
    boxes: RawDetectionBox[];
    timestamp: number;
    generation: number;
    inferenceMs: number | null;
  }>({ boxes: [], timestamp: 0, generation: 0, inferenceMs: null });

  const frameTimestampsRef = useRef<number[]>([]);
  const detectionTimestampsRef = useRef<number[]>([]);
  const lastUiSyncTimeRef = useRef(0);
  const lastInferenceStartRef = useRef(0);
  const lastMetaSendTimeRef = useRef(0);
  const lastMetaDetTimestampRef = useRef<number | null>(null);
  const pairedSessionCountRef = useRef(0);
  const knownFrameDimsRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });

  useEffect(() => {
    pairedSessionCountRef.current = pairingState.sessions.length;
  }, [pairingState.sessions.length]);

  const statusSnapshotRef = useRef<MonitorStatusSnapshot>({
    version: '1.0',
    cameraRunning: false,
    sourceKind: 'none',
    torchSupported: false,
    torchOn: false,
    torchPending: false,
    audioSupported: false,
    streamReady: false,
    modelState: 'idle',
    modelName: YOLO_MODEL_LABEL,
    modelError: null,
    cameraError: null,
    accelerator: 'Off',
    videoFps: 0,
    detectionFps: 0,
    inferenceMs: null,
    soundLevel: 0,
    lastFrameTimestamp: null,
    settings,
    battery: batteryRef.current,
    lullaby: lullabyRef.current,
    transports: ['webrtc-media'],
  });

  const syncPairingSnapshot = useCallback(() => {
    const snap = pairingManagerRef.current.getSnapshot();
    pairedSessionCountRef.current = snap.sessions.length;
    setPairingState(snap);
  }, []);

  useEffect(() => {
    settingsRef.current = settings;
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // ignore storage quota error
    }
    if (liveOverlayRef.current) {
      overlayVersionRef.current += 1;
      const rawDets = filterDetections(latestRawRef.current.boxes, settings);
      const activePolys = settings.roiPolygons?.filter((p) => p.length >= 3);
      const isRoiActive = Boolean(activePolys && activePolys.length > 0);
      const width = frameWidth;
      const height = frameHeight;
      const dets =
        isRoiActive && width > 0 && height > 0
          ? filterDetectionsByRoi(rawDets, activePolys!, width, height)
          : rawDets;
      const rawHeat =
        settings.motionHeatmapEnabled && latestMotionRef.current.hasHeat
          ? latestMotionRef.current.heatmap
          : null;
      const heat = isRoiActive && rawHeat ? filterHeatmapByRoi(rawHeat, activePolys!) : rawHeat;

      liveOverlayRef.current = {
        ...liveOverlayRef.current,
        detections: dets,
        motionHeatmap: heat,
        version: overlayVersionRef.current,
      };
    }
  }, [settings, frameWidth, frameHeight]);

  const filteredDetections = useMemo(() => {
    const raw = filterDetections(rawDetections, settings);
    const polys = settings.roiPolygons?.filter((p) => p.length >= 3);
    if (polys && polys.length > 0 && frameWidth > 0 && frameHeight > 0) {
      return filterDetectionsByRoi(raw, polys, frameWidth, frameHeight);
    }
    return raw;
  }, [rawDetections, settings, frameWidth, frameHeight]);

  const pushStatusToPeers = useCallback((override?: Partial<MonitorStatusSnapshot>) => {
    const next: MonitorStatusSnapshot = {
      ...statusSnapshotRef.current,
      ...override,
      settings: settingsRef.current,
      battery: batteryRef.current,
      lullaby: lullabyRef.current,
    };
    statusSnapshotRef.current = next;
    const jsonMsg = JSON.stringify({ type: 'status', payload: next });

    for (const peer of rtcPeersRef.current.values()) {
      if (peer.ctrlDc && peer.ctrlDc.readyState === 'open') {
        peer.ctrlDc.send(jsonMsg);
      }
    }
  }, []);

  // Monitor phone Battery Status API (Android / Chrome / Edge)
  useEffect(() => {
    if (typeof navigator === 'undefined') return;
    const navWithBattery = navigator as Navigator & {
      getBattery?: () => Promise<{
        level: number;
        charging: boolean;
        addEventListener: (ev: string, fn: () => void) => void;
        removeEventListener: (ev: string, fn: () => void) => void;
      }>;
    };
    if (typeof navWithBattery.getBattery !== 'function') {
      return;
    }

    let cancelled = false;
    let cleanupListeners: (() => void) | null = null;

    void navWithBattery
      .getBattery()
      .then((bm) => {
        if (cancelled) return;
        const sync = () => {
          const nextBat: MonitorBatteryStatus = {
            supported: true,
            level: Math.max(0, Math.min(100, Math.round(bm.level * 100))),
            charging: Boolean(bm.charging),
            updatedAt: Date.now(),
          };
          batteryRef.current = nextBat;
          setBattery(nextBat);
          pushStatusToPeers({ battery: nextBat });
        };
        sync();
        bm.addEventListener('levelchange', sync);
        bm.addEventListener('chargingchange', sync);
        cleanupListeners = () => {
          bm.removeEventListener('levelchange', sync);
          bm.removeEventListener('chargingchange', sync);
        };
      })
      .catch(() => {
        // Battery API blocked or unsupported
      });

    return () => {
      cancelled = true;
      cleanupListeners?.();
    };
  }, [pushStatusToPeers]);

  // Push discrete status changes immediately; high-frequency FPS/motion/sound metrics piggyback on metaDc
  useEffect(() => {
    pushStatusToPeers({
      cameraRunning,
      sourceKind,
      torchSupported,
      torchOn,
      torchPending,
      audioSupported,
      streamReady: cameraRunning && frameWidth > 0,
      modelState,
      modelError,
      cameraError,
      accelerator,
      battery,
      lullaby,
    });
  }, [
    cameraRunning,
    sourceKind,
    torchSupported,
    torchOn,
    torchPending,
    audioSupported,
    frameWidth,
    modelState,
    modelError,
    cameraError,
    accelerator,
    settings,
    battery,
    lullaby,
    pushStatusToPeers,
  ]);

  const syncRtcMediaTracks = useCallback(
    async (videoTrack: MediaStreamTrack | null, audioTrack: MediaStreamTrack | null) => {
      const updates: Promise<void>[] = [];
      for (const peer of rtcPeersRef.current.values()) {
        if (peer.videoSender) {
          updates.push(
            peer.videoSender.replaceTrack(videoTrack).catch(() => {
              // ignore closed sender errors
            }),
          );
        }
        if (peer.audioSender) {
          updates.push(
            peer.audioSender.replaceTrack(audioTrack).catch(() => {
              // ignore closed sender errors
            }),
          );
        }
      }
      if (updates.length > 0) {
        await Promise.all(updates);
      }
    },
    [],
  );

  const cleanupAudioAnalyser = useCallback(() => {
    analyserRef.current = null;
    audioSamplesRef.current = null;
    latestSoundRef.current = 0;
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  }, []);

  const setupAudioAnalyser = useCallback(
    (audioTrack: MediaStreamTrack | null) => {
      cleanupAudioAnalyser();
      if (!audioTrack || typeof window === 'undefined') return;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      try {
        const ctx = new AudioCtx();
        const stream = new MediaStream([audioTrack]);
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.6;
        source.connect(analyser);
        audioCtxRef.current = ctx;
        analyserRef.current = analyser;
        audioSamplesRef.current = new Uint8Array(
          new ArrayBuffer(analyser.frequencyBinCount),
        );
      } catch {
        cleanupAudioAnalyser();
      }
    },
    [cleanupAudioAnalyser],
  );

  const releaseWakeLock = useCallback(async () => {
    const sentinel = wakeLockRef.current;
    wakeLockRef.current = null;
    setWakeLockActive(false);
    if (sentinel) {
      await sentinel.release().catch(() => {});
    }
  }, []);

  const acquireWakeLock = useCallback(async () => {
    if (typeof navigator === 'undefined') return;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (!nav.wakeLock?.request) return;
    try {
      const sentinel = await nav.wakeLock.request('screen');
      wakeLockRef.current = sentinel;
      setWakeLockActive(true);
    } catch {
      setWakeLockActive(false);
    }
  }, []);

  const applyTorchHardware = useCallback(async (desired: boolean): Promise<boolean> => {
    const track = videoTrackRef.current;
    if (!track || !runningRef.current) {
      throw new Error('Camera monitor is not running.');
    }
    const supported = await probeTorchSupport(track);
    if (supported) {
      setTorchSupported(true);
    }
    setTorchPending(true);
    try {
      try {
        await track.applyConstraints({
          advanced: [{ torch: desired } as MediaTrackConstraintSet],
        });
      } catch (firstErr) {
        // Fallback for browsers/drivers expecting top-level torch constraint
        try {
          await track.applyConstraints({ torch: desired } as unknown as MediaTrackConstraints);
        } catch {
          if (!supported) {
            setTorchSupported(false);
            setTorchOn(false);
            throw new Error(
              'Flashlight is not supported by this browser or lens. Switch to the Rear camera if available.',
            );
          }
          throw firstErr;
        }
      }
      setTorchSupported(true);
      const applied = (track.getSettings?.() as { torch?: boolean } | undefined)?.torch;
      const confirmed = typeof applied === 'boolean' ? applied : desired;
      setTorchOn(confirmed);
      return confirmed;
    } finally {
      setTorchPending(false);
    }
  }, []);

  const handleIncomingTorchCommand = useCallback(
    async (
      desired: boolean,
      reply: (payload: { status: MonitorStatusSnapshot; error?: string }) => void,
    ) => {
      try {
        const confirmed = await applyTorchHardware(desired);
        const nextStatus = {
          ...statusSnapshotRef.current,
          torchOn: confirmed,
          torchPending: false,
        };
        statusSnapshotRef.current = nextStatus;
        pushStatusToPeers(nextStatus);
        reply({ status: nextStatus });
      } catch (err) {
        reply({
          status: statusSnapshotRef.current,
          error: err instanceof Error ? err.message : 'Torch command failed',
        });
      }
    },
    [applyTorchHardware, pushStatusToPeers],
  );

  const hasPendingHandshakeOnRoom = useCallback((roomCode: string) => {
    for (const peer of rtcPeersRef.current.values()) {
      if (peer.roomCode === roomCode && peer.ctrlDc?.readyState !== 'open') {
        return true;
      }
    }
    return false;
  }, []);

  const closeRoomIfRotatedAndIdle = useCallback(
    (roomCode: string) => {
      if (
        roomCode &&
        roomCode !== activeRoomCodeRef.current &&
        !hasPendingHandshakeOnRoom(roomCode)
      ) {
        void closeMonitorSignalRoom(roomCode);
      }
    },
    [hasPendingHandshakeOnRoom],
  );

  const ensureTalkAudioEl = useCallback((): HTMLAudioElement | null => {
    if (typeof document === 'undefined') return null;
    if (!talkAudioElRef.current) {
      const a = document.createElement('audio');
      a.autoplay = true;
      a.muted = false;
      a.volume = 1;
      a.setAttribute('playsinline', '');
      a.className = 'fixed -left-[9999px] w-px h-px opacity-0 pointer-events-none';
      document.body.appendChild(a);
      talkAudioElRef.current = a;
    }
    return talkAudioElRef.current;
  }, []);

  const syncTalkAudioOutput = useCallback(() => {
    const el = ensureTalkAudioEl();
    if (!el) return;
    const activeTracks: MediaStreamTrack[] = [];
    for (const peer of rtcPeersRef.current.values()) {
      if (peer.talkTrack && peer.talkTrack.readyState === 'live') {
        activeTracks.push(peer.talkTrack);
      }
    }
    if (activeTracks.length > 0) {
      if (el.hasAttribute('src')) {
        el.removeAttribute('src');
      }
      // Always assign a fresh MediaStream so Chromium/Android & Safari rebind the audio sink
      el.srcObject = new MediaStream(activeTracks);
      el.muted = false;
      el.volume = 1;
      void el.play().catch(() => {});
    } else {
      el.srcObject = null;
    }
  }, [ensureTalkAudioEl]);

  const unlockTalkAudioElement = useCallback(() => {
    const el = ensureTalkAudioEl();
    if (!el || talkAudioUnlockedRef.current) return;
    // Never interrupt an active remote WebRTC audio stream
    for (const peer of rtcPeersRef.current.values()) {
      if (peer.talkTrack && peer.talkTrack.readyState === 'live') {
        void el.play().catch(() => {});
        return;
      }
    }
    el.src = SILENT_WAV_DATA_URI;
    el.muted = false;
    el.volume = 1;
    void el
      .play()
      .then(() => {
        talkAudioUnlockedRef.current = true;
        window.setTimeout(() => {
          if (el.getAttribute('src') === SILENT_WAV_DATA_URI) {
            el.pause();
            el.removeAttribute('src');
            syncTalkAudioOutput();
          }
        }, 40);
      })
      .catch(() => {
        el.removeAttribute('src');
      });
  }, [ensureTalkAudioEl, syncTalkAudioOutput]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleFirstGesture = () => {
      unlockTalkAudioElement();
      if (!lullabyPlayerRef.current) {
        lullabyPlayerRef.current = new LullabySynthPlayer();
      }
      void lullabyPlayerRef.current.prime();
      if (talkAudioUnlockedRef.current) {
        window.removeEventListener('pointerdown', handleFirstGesture);
        window.removeEventListener('keydown', handleFirstGesture);
      }
    };
    window.addEventListener('pointerdown', handleFirstGesture, { passive: true });
    window.addEventListener('keydown', handleFirstGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
    };
  }, [unlockTalkAudioElement]);

  const syncViewerTalkingState = useCallback(() => {
    let anyTalking = false;
    for (const peer of rtcPeersRef.current.values()) {
      if (peer.talking) {
        anyTalking = true;
        break;
      }
    }
    setViewerTalking(anyTalking);
    lullabyPlayerRef.current?.setDucked(anyTalking);
    if (talkUnDuckTimerRef.current !== null) {
      window.clearTimeout(talkUnDuckTimerRef.current);
      talkUnDuckTimerRef.current = null;
    }
    if (audioTrackRef.current) {
      if (anyTalking) {
        // Immediately mute outbound nursery mic while parent speaks to avoid speaker echo loop
        audioTrackRef.current.enabled = false;
      } else {
        // Brief tail delay lets Android/iOS speaker playout drain before re-enabling nursery mic
        talkUnDuckTimerRef.current = window.setTimeout(() => {
          talkUnDuckTimerRef.current = null;
          if (audioTrackRef.current) {
            audioTrackRef.current.enabled = settingsRef.current.audioEnabled;
          }
        }, 220);
      }
    }
  }, []);

  const removePeerTalkTrack = useCallback((peer: RtcPeerEntry) => {
    peer.talkTrack = null;
    peer.talking = false;
  }, []);

  const closeAllRtcPeers = useCallback(
    (notifyRevoke = false) => {
      for (const peer of rtcPeersRef.current.values()) {
        if (peer.handshakeTimer !== null) {
          window.clearTimeout(peer.handshakeTimer);
        }
        if (peer.cleanupTimer !== null) {
          window.clearTimeout(peer.cleanupTimer);
        }
        removePeerTalkTrack(peer);
        peer.unsubSignal?.();
        try {
          if (notifyRevoke && peer.ctrlDc?.readyState === 'open') {
            peer.ctrlDc.send(
              JSON.stringify({
                type: 'session:revoked',
                reason: 'Monitor stopped or ended this viewer session.',
              }),
            );
          }
          peer.metaDc?.close();
          peer.ctrlDc?.close();
          peer.pc.close();
        } catch {
          // ignore
        }
      }
      rtcPeersRef.current.clear();
      peerIdToSessionRef.current.clear();
      syncTalkAudioOutput();
      syncViewerTalkingState();
    },
    [removePeerTalkTrack, syncTalkAudioOutput, syncViewerTalkingState],
  );

  const revokeAllCompanions = useCallback(
    (notifyRevoke = true) => {
      const roomsToCheck = new Set<string>();
      for (const peer of rtcPeersRef.current.values()) {
        roomsToCheck.add(peer.roomCode);
        void deleteSignalPeerDoc(peer.roomCode, peer.peerId);
      }
      pairingManagerRef.current.revokeAll();
      closeAllRtcPeers(notifyRevoke);
      for (const roomCode of roomsToCheck) {
        closeRoomIfRotatedAndIdle(roomCode);
      }
      syncPairingSnapshot();
    },
    [closeAllRtcPeers, closeRoomIfRotatedAndIdle, syncPairingSnapshot],
  );

  const revokeCompanion = useCallback(
    (sessionId: string, notifyRevoke = true) => {
      pairingManagerRef.current.revokeById(sessionId);
      const rtc = rtcPeersRef.current.get(sessionId);
      if (rtc) {
        if (rtc.handshakeTimer !== null) {
          window.clearTimeout(rtc.handshakeTimer);
        }
        if (rtc.cleanupTimer !== null) {
          window.clearTimeout(rtc.cleanupTimer);
        }
        removePeerTalkTrack(rtc);
        rtc.unsubSignal?.();
        void deleteSignalPeerDoc(rtc.roomCode, rtc.peerId);
        peerIdToSessionRef.current.delete(rtc.peerId);
        try {
          if (notifyRevoke && rtc.ctrlDc?.readyState === 'open') {
            rtc.ctrlDc.send(
              JSON.stringify({
                type: 'session:revoked',
                reason: 'Monitor ended this viewer session.',
              }),
            );
          }
          rtc.metaDc?.close();
          rtc.ctrlDc?.close();
          rtc.pc.close();
        } catch {
          // ignore
        }
        rtcPeersRef.current.delete(sessionId);
        syncTalkAudioOutput();
        syncViewerTalkingState();
        closeRoomIfRotatedAndIdle(rtc.roomCode);
      }
      syncPairingSnapshot();
    },
    [
      closeRoomIfRotatedAndIdle,
      removePeerTalkTrack,
      syncPairingSnapshot,
      syncTalkAudioOutput,
      syncViewerTalkingState,
    ],
  );

  const regenerateCode = useCallback(() => {
    pairingManagerRef.current.regenerateCode();
    syncPairingSnapshot();
  }, [syncPairingSnapshot]);

  const handleIncomingViewerJoin = useCallback(
    async (roomCode: string, peerDoc: SignalPeerDoc) => {
      const peerId = peerDoc.peerId;
      // Prune any dead/failed WebRTC peer entries before checking session cap
      for (const [staleId, staleEntry] of Array.from(rtcPeersRef.current.entries())) {
        const pcState = staleEntry.pc.connectionState;
        const iceState = staleEntry.pc.iceConnectionState;
        if (pcState === 'failed' || pcState === 'closed' || iceState === 'failed') {
          revokeCompanion(staleId, false);
        }
      }

      const res = pairingManagerRef.current.attemptPair(
        roomCode,
        peerDoc.peerLabel || 'Wi-Fi Companion',
      );
      syncPairingSnapshot();

      if (!res.ok) {
        await rejectMonitorPeer(roomCode, peerId, res.error).catch(() => {});
        return;
      }

      setPairingError(null);
      const sessionId = res.session.id;
      const pc = createPeerConnection();
      // Reliable ordered channel for status, torch control, and session lifecycle
      const ctrlDc = pc.createDataChannel('local_nest_ctrl', { ordered: true });
      // Unordered drop-on-loss channel for telemetry & overlays (zero head-of-line blocking)
      const metaDc = pc.createDataChannel('local_nest_meta', {
        ordered: false,
        maxRetransmits: 0,
      });

      let videoSender: RTCRtpSender | null = null;
      let audioSender: RTCRtpSender | null = null;
      if (streamRef.current && videoTrackRef.current) {
        videoSender = pc.addTrack(videoTrackRef.current, streamRef.current);
      } else {
        videoSender = pc.addTransceiver('video', { direction: 'sendonly' }).sender;
      }
      if (streamRef.current && audioTrackRef.current) {
        audioSender = pc.addTrack(audioTrackRef.current, streamRef.current);
        const audioTransceiver = pc.getTransceivers().find((t) => t.sender === audioSender);
        if (audioTransceiver) {
          audioTransceiver.direction = 'sendrecv';
        }
      } else {
        audioSender = pc.addTransceiver('audio', { direction: 'sendrecv' }).sender;
      }

      const localIce: RTCIceCandidateInit[] = [];
      let sentIceCount = 0;
      let offerSent = false;
      let iceFlushTimer: number | null = null;
      let latestViewerIce: string[] = [];

      const flushLocalIce = () => {
        if (!offerSent || localIce.length <= sentIceCount) return;
        const capped = localIce.slice(0, 30);
        sentIceCount = capped.length;
        void updateMonitorIce(roomCode, peerId, capped);
      };

      const entry: RtcPeerEntry = {
        sessionId,
        peerId,
        roomCode,
        token: res.token,
        pc,
        ctrlDc,
        metaDc,
        videoSender,
        audioSender,
        talkTrack: null,
        talking: false,
        appliedViewerIceCount: 0,
        remoteDescriptionSet: false,
        unsubSignal: null,
        handshakeTimer: null,
        cleanupTimer: null,
      };
      rtcPeersRef.current.set(sessionId, entry);
      peerIdToSessionRef.current.set(peerId, sessionId);

      entry.handshakeTimer = window.setTimeout(() => {
        if (ctrlDc.readyState !== 'open') {
          revokeCompanion(sessionId, false);
        }
      }, 30_000);

      pc.ontrack = (trackEvt) => {
        if (trackEvt.track.kind !== 'audio') return;
        trackEvt.track.enabled = true;
        entry.talkTrack = trackEvt.track;
        syncTalkAudioOutput();
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          if (rtcPeersRef.current.has(sessionId)) {
            revokeCompanion(sessionId, false);
          }
        }
      };

      pc.onicecandidate = (iceEvt) => {
        if (!iceEvt.candidate) {
          flushLocalIce();
          return;
        }
        if (localIce.length < 30) {
          localIce.push(iceEvt.candidate.toJSON());
        }
        if (offerSent && localIce.length > sentIceCount) {
          if (iceFlushTimer !== null) window.clearTimeout(iceFlushTimer);
          iceFlushTimer = window.setTimeout(() => {
            iceFlushTimer = null;
            flushLocalIce();
          }, 200);
        }
      };

      ctrlDc.binaryType = 'arraybuffer';
      ctrlDc.onopen = () => {
        if (entry.handshakeTimer !== null) {
          window.clearTimeout(entry.handshakeTimer);
          entry.handshakeTimer = null;
        }
        if (iceFlushTimer !== null) {
          window.clearTimeout(iceFlushTimer);
          iceFlushTimer = null;
        }
        entry.unsubSignal?.();
        entry.unsubSignal = null;
        void updatePeerStatus(roomCode, peerId, 'connected');
        // Delete handshake doc shortly after both sides enter P2P mode
        if (entry.cleanupTimer !== null) {
          window.clearTimeout(entry.cleanupTimer);
        }
        entry.cleanupTimer = window.setTimeout(() => {
          entry.cleanupTimer = null;
          void deleteSignalPeerDoc(roomCode, peerId).then(() => {
            closeRoomIfRotatedAndIdle(roomCode);
          });
        }, 2500);
        ctrlDc.send(JSON.stringify({ type: 'status', payload: statusSnapshotRef.current }));
        ctrlDc.send(
          JSON.stringify({
            type: 'reconnect:code',
            code: pairingManagerRef.current.getSnapshot().code,
          }),
        );
      };

      ctrlDc.onmessage = (dcEvt) => {
        if (typeof dcEvt.data !== 'string') return;
        try {
          const payload = JSON.parse(dcEvt.data) as {
            type: string;
            requestId?: string;
            on?: boolean;
            active?: boolean;
            sdp?: string;
            patch?: unknown;
            command?: unknown;
          };
          if (payload.type === 'torch:set' && payload.requestId) {
            void handleIncomingTorchCommand(Boolean(payload.on), ({ status, error }) => {
              if (ctrlDc.readyState === 'open') {
                ctrlDc.send(
                  JSON.stringify({
                    type: 'torch:result',
                    requestId: payload.requestId,
                    status,
                    error,
                  }),
                );
              }
            });
          } else if (payload.type === 'settings:update' && payload.requestId) {
            const reqId = payload.requestId;
            void applyRemoteSettingsRef.current(payload.patch).then(({ status, error }) => {
              if (ctrlDc.readyState === 'open') {
                ctrlDc.send(
                  JSON.stringify({
                    type: 'settings:result',
                    requestId: reqId,
                    status,
                    error,
                  }),
                );
              }
            });
          } else if (payload.type === 'lullaby:set' && payload.requestId) {
            const reqId = payload.requestId;
            void updateLullabyRef.current(payload.command).then(({ status, error }) => {
              if (ctrlDc.readyState === 'open') {
                ctrlDc.send(
                  JSON.stringify({
                    type: 'lullaby:result',
                    requestId: reqId,
                    status,
                    error,
                  }),
                );
              }
            });
          } else if (payload.type === 'talk:state') {
            entry.talking = Boolean(payload.active);
            syncViewerTalkingState();
            if (entry.talking) {
              syncTalkAudioOutput();
            }
          } else if (payload.type === 'rtc:offer' && payload.sdp && payload.requestId) {
            const reqId = payload.requestId;
            void pc
              .setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: payload.sdp }))
              .then(async () => {
                // Keep monitor outbound tracks attached and audio sendrecv after renegotiation
                for (const t of pc.getTransceivers()) {
                  if (t.sender === entry.audioSender) {
                    t.direction = 'sendrecv';
                  }
                }
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                if (ctrlDc.readyState === 'open') {
                  ctrlDc.send(
                    JSON.stringify({
                      type: 'rtc:answer',
                      requestId: reqId,
                      sdp: pc.localDescription?.sdp || answer.sdp || '',
                    }),
                  );
                }
                syncTalkAudioOutput();
              })
              .catch(() => {
                if (ctrlDc.readyState === 'open') {
                  ctrlDc.send(
                    JSON.stringify({
                      type: 'rtc:answer',
                      requestId: reqId,
                      error: 'Failed to renegotiate audio track on monitor.',
                    }),
                  );
                }
              });
          } else if (payload.type === 'session:leave') {
            revokeCompanion(sessionId);
          }
        } catch {
          // ignore
        }
      };

      ctrlDc.onclose = () => {
        if (entry.handshakeTimer !== null) {
          window.clearTimeout(entry.handshakeTimer);
          entry.handshakeTimer = null;
        }
        if (entry.cleanupTimer !== null) {
          window.clearTimeout(entry.cleanupTimer);
          entry.cleanupTimer = null;
        }
        removePeerTalkTrack(entry);
        entry.unsubSignal?.();
        entry.unsubSignal = null;
        void deleteSignalPeerDoc(roomCode, peerId).then(() => {
          closeRoomIfRotatedAndIdle(roomCode);
        });
        if (rtcPeersRef.current.has(sessionId)) {
          pairingManagerRef.current.revokeById(sessionId);
          rtcPeersRef.current.delete(sessionId);
          peerIdToSessionRef.current.delete(peerId);
          syncTalkAudioOutput();
          syncViewerTalkingState();
          syncPairingSnapshot();
        }
      };

      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await waitForIceGathering(pc, 1800);
        const offerSdp = pc.localDescription?.sdp || offer.sdp || '';
        const initialIce = localIce.slice(0, 30);
        sentIceCount = initialIce.length;
        await writeMonitorOffer(roomCode, peerId, offerSdp, initialIce);
        offerSent = true;
        flushLocalIce();

        let settingRemoteAnswer = false;
        const applyPendingViewerIce = () => {
          if (!entry.remoteDescriptionSet || latestViewerIce.length <= entry.appliedViewerIceCount) {
            return;
          }
          const newIce = parseIceCandidates(
            latestViewerIce.slice(entry.appliedViewerIceCount),
          );
          entry.appliedViewerIceCount = latestViewerIce.length;
          for (const cand of newIce) {
            void pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          }
        };

        entry.unsubSignal = subscribePeerDoc(
          roomCode,
          peerId,
          (updated) => {
            if (ctrlDc.readyState === 'open') return;
            if (!updated || updated.status === 'rejected' || updated.status === 'closed') {
              revokeCompanion(sessionId);
              return;
            }
            if (Array.isArray(updated.viewerIce)) {
              latestViewerIce = updated.viewerIce;
            }
            if (
              updated.status === 'answered' &&
              updated.answerSdp &&
              !entry.remoteDescriptionSet &&
              !settingRemoteAnswer
            ) {
              settingRemoteAnswer = true;
              void pc
                .setRemoteDescription(
                  new RTCSessionDescription({ type: 'answer', sdp: updated.answerSdp }),
                )
                .then(() => {
                  entry.remoteDescriptionSet = true;
                  applyPendingViewerIce();
                })
                .catch((err) => {
                  setPairingError(
                    err instanceof Error ? err.message : 'Failed to apply viewer answer.',
                  );
                });
            } else if (entry.remoteDescriptionSet) {
              applyPendingViewerIce();
            }
          },
          (err) => {
            setPairingError(err.message);
          },
        );
      } catch (err) {
        if (iceFlushTimer !== null) window.clearTimeout(iceFlushTimer);
        setPairingError(err instanceof Error ? err.message : 'Failed to start P2P handshake.');
        revokeCompanion(sessionId);
      }
    },
    [
      closeRoomIfRotatedAndIdle,
      handleIncomingTorchCommand,
      removePeerTalkTrack,
      revokeCompanion,
      syncPairingSnapshot,
      syncTalkAudioOutput,
      syncViewerTalkingState,
    ],
  );

  // Firebase Firestore signaling for 6-digit code & QR code WebRTC P2P pairing
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let disposed = false;
    let unsubPeers: (() => void) | null = null;
    let retryTimer: number | null = null;

    const currentCode = pairingState.code;
    const currentExpiresAt = pairingState.codeExpiresAt;
    const prevCode = activeRoomCodeRef.current;
    activeRoomCodeRef.current = currentCode;

    if (prevCode && prevCode !== currentCode && !hasPendingHandshakeOnRoom(prevCode)) {
      void closeMonitorSignalRoom(prevCode);
    }

    const setupRoom = async () => {
      if (disposed) return;
      const reg = await registerMonitorSignalRoom(
        currentCode,
        monitorIdRef.current,
        currentExpiresAt,
      );
      if (disposed) return;

      if (!reg.ok) {
        if (reg.collision) {
          pairingManagerRef.current.regenerateCode();
          syncPairingSnapshot();
          return;
        }
        setSignalConnected(false);
        retryTimer = window.setTimeout(() => {
          void setupRoom();
        }, 3000);
        return;
      }

      setSignalConnected(true);
      setPairingError(null);

      unsubPeers = subscribeRoomPeers(
        currentCode,
        (peers) => {
          if (disposed) return;
          for (const peerDoc of peers) {
            if (peerDoc.status === 'joining' && !handledPeersRef.current.has(peerDoc.peerId)) {
              handledPeersRef.current.add(peerDoc.peerId);
              void handleIncomingViewerJoin(currentCode, peerDoc);
            }
          }
        },
        (err) => {
          if (!disposed) {
            setSignalConnected(false);
            setPairingError(err.message);
          }
        },
      );
    };

    void setupRoom();

    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible' || disposed) return;
      void registerMonitorSignalRoom(
        currentCode,
        monitorIdRef.current,
        pairingManagerRef.current.getSnapshot().codeExpiresAt,
      ).then((res) => {
        if (!disposed) setSignalConnected(res.ok);
      });
    };
    const onOnline = () => {
      if (disposed) return;
      setSignalRefreshTick((n) => n + 1);
    };
    const onOffline = () => {
      if (!disposed) setSignalConnected(false);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      unsubPeers?.();
    };
  }, [
    pairingState.code,
    pairingState.codeExpiresAt,
    signalRefreshTick,
    handleIncomingViewerJoin,
    hasPendingHandshakeOnRoom,
    syncPairingSnapshot,
  ]);

  // Broadcast rotated/refreshed pairing code to connected viewers so auto-reconnect stays current
  useEffect(() => {
    lastSyncedCodeRef.current = pairingState.code;
    const msg = JSON.stringify({ type: 'reconnect:code', code: pairingState.code });
    for (const peer of rtcPeersRef.current.values()) {
      if (peer.ctrlDc && peer.ctrlDc.readyState === 'open') {
        try {
          peer.ctrlDc.send(msg);
        } catch {
          // ignore
        }
      }
    }
  }, [pairingState.code]);

  // Periodically sync expiry state (5-min code expiry) & close room on unmount / tab close
  useEffect(() => {
    const expiryTimer = window.setInterval(() => {
      const snap = pairingManagerRef.current.getSnapshot();
      if (snap.code !== lastSyncedCodeRef.current) {
        syncPairingSnapshot();
      }
    }, 15_000);

    const handlePageHide = () => {
      if (activeRoomCodeRef.current) {
        void closeMonitorSignalRoom(activeRoomCodeRef.current);
      }
    };
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.clearInterval(expiryTimer);
      window.removeEventListener('pagehide', handlePageHide);
      if (activeRoomCodeRef.current) {
        void closeMonitorSignalRoom(activeRoomCodeRef.current);
      }
    };
  }, [syncPairingSnapshot]);

  const stopMonitor = useCallback(
    (reasonNotice: string | null = null) => {
      runningRef.current = false;
      sourceKindRef.current = 'none';
      generationRef.current += 1;

      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      for (const tid of torchProbeTimersRef.current) {
        window.clearTimeout(tid);
      }
      torchProbeTimersRef.current = [];

      void syncRtcMediaTracks(null, null);
      cleanupAudioAnalyser();
      void releaseWakeLock();

      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
        streamRef.current = null;
      }
      videoTrackRef.current = null;
      audioTrackRef.current = null;

      if (videoElRef.current) {
        videoElRef.current.srcObject = null;
      }

      knownFrameDimsRef.current = { w: 0, h: 0 };
      liveOverlayRef.current = null;

      if (lullabyFadeTimerRef.current !== null) {
        window.clearTimeout(lullabyFadeTimerRef.current);
        lullabyFadeTimerRef.current = null;
      }
      if (lullabyStopTimerRef.current !== null) {
        window.clearTimeout(lullabyStopTimerRef.current);
        lullabyStopTimerRef.current = null;
      }
      lullabyPlayerRef.current?.stop();
      const stoppedLullaby: LullabyState = {
        ...lullabyRef.current,
        playing: false,
        endsAt: null,
      };
      lullabyRef.current = stoppedLullaby;
      setLullaby(stoppedLullaby);

      setCameraRunning(false);
      setActiveStream(null);
      setSourceKind('none');
      setTorchSupported(false);
      setTorchOn(false);
      setTorchPending(false);
      setAudioSupported(false);
      setSoundLevel(0);
      setVideoFps(0);
      setDetectionFps(0);
      setInferenceMs(null);
      setMotionLevel(0);
      motionSamplerRef.current.reset();
      latestMotionRef.current = { level: 0, heatmap: null, hasHeat: false };
      lastSentHadHeatRef.current = false;
      setFrameWidth(0);
      setFrameHeight(0);
      setRawDetections([]);
      latestRawRef.current = {
        boxes: [],
        timestamp: 0,
        generation: generationRef.current,
        inferenceMs: null,
      };
      frameTimestampsRef.current = [];
      detectionTimestampsRef.current = [];

      revokeAllCompanions();

      if (reasonNotice !== undefined) {
        setBackgroundNotice(reasonNotice);
      }
    },
    [cleanupAudioAnalyser, releaseWakeLock, revokeAllCompanions, syncRtcMediaTracks],
  );

  const ensureModelLoaded = useCallback(async () => {
    if (!detectorRef.current) {
      detectorRef.current = new Yolo26Detector();
    }
    if (detectorRef.current.isReady) {
      setModelState('ready');
      setAccelerator(detectorRef.current.currentAccelerator);
      return;
    }
    setModelState('loading');
    setModelError(null);
    try {
      const accel = await detectorRef.current.load();
      setAccelerator(accel);
      setModelState('ready');
    } catch (err) {
      setModelState('error');
      setModelError(
        err instanceof Error
          ? `Person detector failed to load (${err.message}). Video stream remains active.`
          : 'Person detector failed to load. Video stream remains active.',
      );
    }
  }, []);

  const broadcastFrame = useCallback(
    (
      _source: HTMLVideoElement | HTMLCanvasElement,
      width: number,
      height: number,
      filtered: FilteredDetectionBox[],
      detectionTimestamp: number | null,
      infMs: number | null,
      vFps: number,
      dFps: number,
      mLevel: number,
      mHeatmap: MotionHeatmapGrid | null,
    ) => {
      if (pairedSessionCountRef.current === 0) return;

      let hasMetaChannel = false;
      for (const peer of rtcPeersRef.current.values()) {
        if (peer.metaDc && peer.metaDc.readyState === 'open') {
          hasMetaChannel = true;
          break;
        }
      }
      if (!hasMetaChannel) return;

      const now = performance.now();
      const detChanged = detectionTimestamp !== lastMetaDetTimestampRef.current;
      const shouldSendMeta =
        detChanged || now - lastMetaSendTimeRef.current >= META_SEND_INTERVAL_MS;

      if (!shouldSendMeta) return;

      const hasHeat = Boolean(mHeatmap && latestMotionRef.current.hasHeat);
      let outgoingHeatmap: MotionHeatmapGrid | null = null;
      if (hasHeat) {
        outgoingHeatmap = mHeatmap;
        lastSentHadHeatRef.current = true;
      } else if (lastSentHadHeatRef.current) {
        outgoingHeatmap = null;
        lastSentHadHeatRef.current = false;
      }

      const meta: FrameMetadata = {
        frameTimestamp: Date.now(),
        detectionTimestamp,
        width,
        height,
        generation: generationRef.current,
        videoFps: vFps,
        detectionFps: dFps,
        inferenceMs: infMs,
        accelerator: detectorRef.current?.currentAccelerator ?? 'Off',
        detections: filtered,
        motionLevel: mLevel,
        soundLevel: latestSoundRef.current,
        motionHeatmap: outgoingHeatmap,
      };

      lastMetaSendTimeRef.current = now;
      lastMetaDetTimestampRef.current = detectionTimestamp;
      const json = JSON.stringify({ type: 'meta', payload: meta });
      for (const peer of rtcPeersRef.current.values()) {
        if (
          peer.metaDc &&
          peer.metaDc.readyState === 'open' &&
          peer.metaDc.bufferedAmount < 64 * 1024
        ) {
          peer.metaDc.send(json);
        }
      }
    },
    [],
  );

  const startPipelineLoop = useCallback(() => {
    const myGen = generationRef.current;
    let exactInferenceBusy = false;
    let lastVideoTime = -1;
    let lastAudioSampleMs = 0;
    let cachedDetTimestamp = -1;
    let cachedDetSettings: MonitorSettings | null = null;
    let cachedDetDims = { w: 0, h: 0 };
    let cachedFiltered: FilteredDetectionBox[] = [];

    const getCachedFiltered = (
      boxes: RawDetectionBox[],
      detTimestamp: number,
      curSettings: MonitorSettings,
    ): FilteredDetectionBox[] => {
      const fw = knownFrameDimsRef.current.w || (videoElRef.current?.videoWidth ?? 0);
      const fh = knownFrameDimsRef.current.h || (videoElRef.current?.videoHeight ?? 0);
      if (
        cachedDetTimestamp === detTimestamp &&
        cachedDetSettings === curSettings &&
        cachedDetDims.w === fw &&
        cachedDetDims.h === fh
      ) {
        return cachedFiltered;
      }
      cachedDetTimestamp = detTimestamp;
      cachedDetSettings = curSettings;
      cachedDetDims = { w: fw, h: fh };
      let filtered = filterDetections(boxes, curSettings);
      const activePolys = curSettings.roiPolygons?.filter((p) => p.length >= 3);
      if (activePolys && activePolys.length > 0 && fw > 0 && fh > 0) {
        filtered = filterDetectionsByRoi(filtered, activePolys, fw, fh);
      }
      cachedFiltered = filtered;
      return cachedFiltered;
    };

    const recordDetectionTimestamp = (dNow: number): number => {
      const tsArr = detectionTimestampsRef.current;
      while (tsArr.length > 0 && dNow - tsArr[0] > 1000) {
        tsArr.shift();
      }
      tsArr.push(dNow);
      return tsArr.length;
    };

    const syncHudIfDue = (
      nowMs: number,
      width: number,
      height: number,
      currentVideoFps: number,
      dFps: number,
      infMs: number | null,
      boxes: RawDetectionBox[],
      force = false,
    ) => {
      const firstFrame = knownFrameDimsRef.current.w === 0 && width > 0;
      if (!force && !firstFrame && nowMs - lastUiSyncTimeRef.current < UI_TELEMETRY_INTERVAL_MS) {
        return;
      }
      lastUiSyncTimeRef.current = nowMs;
      if (knownFrameDimsRef.current.w !== width || knownFrameDimsRef.current.h !== height) {
        knownFrameDimsRef.current = { w: width, h: height };
        setFrameWidth(width);
        setFrameHeight(height);
      }
      setVideoFps(currentVideoFps);
      setDetectionFps(dFps);
      setInferenceMs(infMs);
      setRawDetections((prev) => (boxes.length === 0 && prev.length === 0 ? prev : boxes));
      setMotionLevel(latestMotionRef.current.level);
      setSoundLevel(latestSoundRef.current);
    };

    const tick = async () => {
      if (!runningRef.current || generationRef.current !== myGen) return;

      let source: HTMLVideoElement | null = null;
      let width = 0;
      let height = 0;

      const video = videoElRef.current;
      if (video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        source = video;
        width = video.videoWidth;
        height = video.videoHeight;
      }

      if (source && width > 0 && height > 0) {
        if (knownFrameDimsRef.current.w !== width || knownFrameDimsRef.current.h !== height) {
          knownFrameDimsRef.current = { w: width, h: height };
        }
        const nowMs = performance.now();
        const isNewVideoFrame = source.currentTime !== lastVideoTime;
        if (isNewVideoFrame) {
          lastVideoTime = source.currentTime;
          const frameTs = frameTimestampsRef.current;
          while (frameTs.length > 0 && nowMs - frameTs[0] > 1000) {
            frameTs.shift();
          }
          frameTs.push(nowMs);
        }
        const currentVideoFps = frameTimestampsRef.current.length;

        const curSettings = settingsRef.current;
        const detector = detectorRef.current;

        if (nowMs - lastAudioSampleMs >= 60) {
          lastAudioSampleMs = nowMs;
          if (curSettings.audioEnabled && analyserRef.current && audioSamplesRef.current) {
            analyserRef.current.getByteTimeDomainData(audioSamplesRef.current);
            latestSoundRef.current = computeAudioLevelPercent(audioSamplesRef.current);
          } else {
            latestSoundRef.current = 0;
          }
        }

        let overlayChanged = false;
        if (curSettings.motionHeatmapEnabled) {
          if (isNewVideoFrame) {
            const motionRes = motionSamplerRef.current.sample(
              source,
              curSettings.motionSensitivity,
            );
            const hadHeat = latestMotionRef.current.hasHeat;
            const nowHasHeat = Boolean(motionRes.hasHeat);
            const activePolys = curSettings.roiPolygons?.filter((p) => p.length >= 3);
            const isRoiActive = Boolean(activePolys && activePolys.length > 0);
            const effectiveHeatmap =
              isRoiActive && motionRes.heatmap
                ? filterHeatmapByRoi(motionRes.heatmap, activePolys!)
                : motionRes.heatmap;
            const effectiveMotionLevel = isRoiActive
              ? computeRoiMotionLevel(motionRes.heatmap, activePolys!, motionRes.motionLevel)
              : motionRes.motionLevel;
            const roiHasHeat =
              isRoiActive && effectiveHeatmap
                ? effectiveHeatmap.bins.some((v) => v >= 10)
                : nowHasHeat;

            latestMotionRef.current = {
              level: effectiveMotionLevel,
              heatmap: effectiveHeatmap,
              hasHeat: roiHasHeat,
            };
            if (hadHeat || roiHasHeat) {
              overlayChanged = true;
            }
          }
        } else if (latestMotionRef.current.heatmap !== null) {
          motionSamplerRef.current.reset();
          latestMotionRef.current = { level: 0, heatmap: null, hasHeat: false };
          overlayChanged = true;
        }

        if (!curSettings.detectionEnabled) {
          if (overlayChanged || !liveOverlayRef.current || liveOverlayRef.current.detections.length > 0) {
            overlayVersionRef.current += 1;
            liveOverlayRef.current = {
              detections: [],
              motionHeatmap:
                curSettings.motionHeatmapEnabled && latestMotionRef.current.hasHeat
                  ? latestMotionRef.current.heatmap
                  : null,
              width,
              height,
              version: overlayVersionRef.current,
            };
          }
          syncHudIfDue(nowMs, width, height, currentVideoFps, 0, null, []);
          broadcastFrame(
            source,
            width,
            height,
            [],
            null,
            null,
            currentVideoFps,
            0,
            latestMotionRef.current.level,
            latestMotionRef.current.heatmap,
          );
        } else if (curSettings.overlayMode === 'exact') {
          if (isNewVideoFrame && detector?.isReady && !exactInferenceBusy && !detector.isBusy) {
            exactInferenceBusy = true;
            lastInferenceStartRef.current = nowMs;
            try {
              const res = await detector.detect(source, width, height);
              if (!runningRef.current || generationRef.current !== myGen) return;
              const dNow = performance.now();
              const dFps = recordDetectionTimestamp(dNow);
              const detTs = Date.now();
              latestRawRef.current = {
                boxes: res.boxes,
                timestamp: detTs,
                generation: myGen,
                inferenceMs: res.inferenceMs,
              };
              const filtered = getCachedFiltered(res.boxes, detTs, settingsRef.current);
              overlayVersionRef.current += 1;
              liveOverlayRef.current = {
                detections: filtered,
                motionHeatmap:
                  settingsRef.current.motionHeatmapEnabled && latestMotionRef.current.hasHeat
                    ? latestMotionRef.current.heatmap
                    : null,
                width,
                height,
                version: overlayVersionRef.current,
              };
              setAccelerator(res.accelerator);
              syncHudIfDue(
                dNow,
                width,
                height,
                currentVideoFps,
                dFps,
                res.inferenceMs,
                res.boxes,
              );
              broadcastFrame(
                source,
                width,
                height,
                filtered,
                detTs,
                res.inferenceMs,
                currentVideoFps,
                dFps,
                latestMotionRef.current.level,
                latestMotionRef.current.heatmap,
              );
            } catch (err) {
              setModelState('error');
              setModelError(err instanceof Error ? err.message : 'Inference error');
            } finally {
              exactInferenceBusy = false;
            }
          } else if (!detector?.isReady) {
            if (overlayChanged || !liveOverlayRef.current) {
              overlayVersionRef.current += 1;
              liveOverlayRef.current = {
                detections: [],
                motionHeatmap:
                  curSettings.motionHeatmapEnabled && latestMotionRef.current.hasHeat
                    ? latestMotionRef.current.heatmap
                    : null,
                width,
                height,
                version: overlayVersionRef.current,
              };
            }
            syncHudIfDue(nowMs, width, height, currentVideoFps, 0, null, []);
            broadcastFrame(
              source,
              width,
              height,
              [],
              null,
              null,
              currentVideoFps,
              0,
              latestMotionRef.current.level,
              latestMotionRef.current.heatmap,
            );
          } else if (overlayChanged) {
            const latest = latestRawRef.current;
            const filtered = getCachedFiltered(latest.boxes, latest.timestamp, curSettings);
            overlayVersionRef.current += 1;
            liveOverlayRef.current = {
              detections: filtered,
              motionHeatmap:
                curSettings.motionHeatmapEnabled && latestMotionRef.current.hasHeat
                  ? latestMotionRef.current.heatmap
                  : null,
              width,
              height,
              version: overlayVersionRef.current,
            };
          }
        } else {
          // Smooth mode: motion-gated adaptive YOLO scheduling (reduces thermal load when baby is still)
          const isCalm = curSettings.motionHeatmapEnabled && latestMotionRef.current.level < 3;
          const hasInitialDet =
            latestRawRef.current.generation === myGen && latestRawRef.current.timestamp > 0;
          const minIntervalMs = isCalm && hasInitialDet ? CALM_INFERENCE_INTERVAL_MS : 0;

          if (
            isNewVideoFrame &&
            detector?.isReady &&
            !detector.isBusy &&
            nowMs - lastInferenceStartRef.current >= minIntervalMs
          ) {
            lastInferenceStartRef.current = nowMs;
            detector
              .detect(source, width, height)
              .then((res) => {
                if (!runningRef.current || generationRef.current !== myGen) return;
                const dNow = performance.now();
                const dFps = recordDetectionTimestamp(dNow);
                const detTs = Date.now();
                latestRawRef.current = {
                  boxes: res.boxes,
                  timestamp: detTs,
                  generation: myGen,
                  inferenceMs: res.inferenceMs,
                };
                setAccelerator(res.accelerator);
                const latestFiltered = getCachedFiltered(res.boxes, detTs, settingsRef.current);
                overlayVersionRef.current += 1;
                liveOverlayRef.current = {
                  detections: latestFiltered,
                  motionHeatmap:
                    settingsRef.current.motionHeatmapEnabled && latestMotionRef.current.hasHeat
                      ? latestMotionRef.current.heatmap
                      : null,
                  width,
                  height,
                  version: overlayVersionRef.current,
                };
                syncHudIfDue(
                  dNow,
                  width,
                  height,
                  frameTimestampsRef.current.length,
                  dFps,
                  res.inferenceMs,
                  res.boxes,
                );
              })
              .catch((err) => {
                if (!runningRef.current || generationRef.current !== myGen) return;
                setModelState('error');
                setModelError(err instanceof Error ? err.message : 'Inference error');
              });
          }

          const latest = latestRawRef.current;
          const isFresh =
            latest.generation === myGen && Date.now() - latest.timestamp <= 2000;
          const boxesForFrame = isFresh ? latest.boxes : [];
          const filtered = isFresh
            ? getCachedFiltered(boxesForFrame, latest.timestamp, curSettings)
            : [];

          const prevHadDet = (liveOverlayRef.current?.detections.length ?? 0) > 0;
          if (overlayChanged || !liveOverlayRef.current || (!isFresh && prevHadDet)) {
            overlayVersionRef.current += 1;
            liveOverlayRef.current = {
              detections: filtered,
              motionHeatmap:
                curSettings.motionHeatmapEnabled && latestMotionRef.current.hasHeat
                  ? latestMotionRef.current.heatmap
                  : null,
              width,
              height,
              version: overlayVersionRef.current,
            };
          }

          syncHudIfDue(
            nowMs,
            width,
            height,
            currentVideoFps,
            detectionTimestampsRef.current.length,
            isFresh ? latest.inferenceMs : null,
            boxesForFrame,
          );

          broadcastFrame(
            source,
            width,
            height,
            filtered,
            isFresh && latest.timestamp > 0 ? latest.timestamp : null,
            isFresh ? latest.inferenceMs : null,
            currentVideoFps,
            detectionTimestampsRef.current.length,
            latestMotionRef.current.level,
            latestMotionRef.current.heatmap,
          );
        }
      }

      if (runningRef.current && generationRef.current === myGen) {
        rafIdRef.current = requestAnimationFrame(tick);
      }
    };

    rafIdRef.current = requestAnimationFrame(tick);
  }, [broadcastFrame]);

  const startMonitor = useCallback(async () => {
    runningRef.current = false;
    sourceKindRef.current = 'none';
    generationRef.current += 1;
    const myGen = generationRef.current;
    knownFrameDimsRef.current = { w: 0, h: 0 };
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    setActiveStream(null);
    videoTrackRef.current = null;
    audioTrackRef.current = null;
    cleanupAudioAnalyser();

    lastCameraErrorRef.current = null;
    setCameraError(null);
    setBackgroundNotice(null);

    // Prime talkback & lullaby audio playback inside the Start Monitor user gesture for Android Chrome & iOS Safari
    unlockTalkAudioElement();
    if (!lullabyPlayerRef.current) {
      lullabyPlayerRef.current = new LullabySynthPlayer();
    }
    void lullabyPlayerRef.current.prime();

    if (settingsRef.current.detectionEnabled) {
      void ensureModelLoaded();
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const msg = 'Camera capture requires HTTPS or localhost. Open this URL over HTTPS on your device.';
      lastCameraErrorRef.current = msg;
      setCameraError(msg);
      return;
    }

    const spec = RESOLUTION_PRESETS[settingsRef.current.resolution];
    const baseVideoConstraints: MediaTrackConstraints = {
      facingMode: { ideal: settingsRef.current.cameraFacing },
      width: { ideal: spec.width },
      height: { ideal: spec.height },
    };
    const audioConstraint: boolean | MediaTrackConstraints = settingsRef.current.audioEnabled
      ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      : false;

    let stream: MediaStream | null = null;
    const openVideoStream = async (withAudio: boolean | MediaTrackConstraints) => {
      if (settingsRef.current.frameRateMode === 'fixed30') {
        try {
          return await navigator.mediaDevices.getUserMedia({
            video: { ...baseVideoConstraints, frameRate: { exact: 30, ideal: 30 } },
            audio: withAudio,
          });
        } catch {
          return await navigator.mediaDevices.getUserMedia({
            video: baseVideoConstraints,
            audio: withAudio,
          });
        }
      }
      return await navigator.mediaDevices.getUserMedia({
        video: baseVideoConstraints,
        audio: withAudio,
      });
    };

    try {
      try {
        stream = await openVideoStream(audioConstraint);
      } catch (audioErr) {
        // Fall back to video-only if microphone access is unavailable or denied
        if (audioConstraint) {
          stream = await openVideoStream(false);
        } else {
          throw audioErr;
        }
      }
    } catch (err) {
      if (generationRef.current !== myGen) return;
      const message =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Camera permission was denied. Allow camera access in your browser settings and try again.'
          : err instanceof DOMException && err.name === 'NotFoundError'
            ? 'No camera found on this device.'
            : err instanceof Error
              ? `Unable to start camera: ${err.message}`
              : 'Unable to start camera.';
      lastCameraErrorRef.current = message;
      setCameraError(message);
      return;
    }

    if (generationRef.current !== myGen) {
      for (const t of stream.getTracks()) t.stop();
      return;
    }

    const track = stream.getVideoTracks()[0];
    if (!track) {
      for (const t of stream.getTracks()) t.stop();
      const msg = 'Camera stream opened without a video track.';
      lastCameraErrorRef.current = msg;
      setCameraError(msg);
      return;
    }
    const audioTrack = stream.getAudioTracks()[0] ?? null;

    if (!videoElRef.current) {
      const v = document.createElement('video');
      v.playsInline = true;
      v.muted = true;
      v.autoplay = true;
      videoElRef.current = v;
    }
    videoElRef.current.srcObject = stream;
    try {
      await videoElRef.current.play();
    } catch {
      // ignore iOS autoplay promise
    }

    if (generationRef.current !== myGen) {
      for (const t of stream.getTracks()) t.stop();
      return;
    }

    streamRef.current = stream;
    setActiveStream(stream);
    videoTrackRef.current = track;
    audioTrackRef.current = audioTrack;
    setAudioSupported(Boolean(audioTrack));
    if (audioTrack) {
      setupAudioAnalyser(audioTrack);
    }
    void syncRtcMediaTracks(track, audioTrack);
    void acquireWakeLock();

    const refreshTorchCapability = () => {
      if (generationRef.current !== myGen || videoTrackRef.current !== track) return;
      void probeTorchSupport(track).then((hasTorch) => {
        if (generationRef.current !== myGen || videoTrackRef.current !== track) return;
        setTorchSupported(hasTorch);
      });
    };
    setTorchSupported(false);
    setTorchOn(false);
    refreshTorchCapability();
    // Android Camera2 populates torch capabilities asynchronously after frame flow begins
    videoElRef.current.addEventListener('playing', refreshTorchCapability, { once: true });
    for (const tid of torchProbeTimersRef.current) {
      window.clearTimeout(tid);
    }
    torchProbeTimersRef.current = [
      window.setTimeout(refreshTorchCapability, 350),
      window.setTimeout(refreshTorchCapability, 1100),
    ];

    runningRef.current = true;
    sourceKindRef.current = 'camera';
    setCameraRunning(true);
    setSourceKind('camera');
    startPipelineLoop();
  }, [
    acquireWakeLock,
    cleanupAudioAnalyser,
    ensureModelLoaded,
    setupAudioAnalyser,
    startPipelineLoop,
    syncRtcMediaTracks,
    unlockTalkAudioElement,
  ]);

  useEffect(() => {
    const handleVisibility = () => {
      if (
        document.visibilityState === 'hidden' &&
        runningRef.current &&
        sourceKindRef.current === 'camera'
      ) {
        stopMonitor('Monitoring paused when moved to background. Tap Start monitor to resume.');
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [stopMonitor]);

  useEffect(() => {
    return () => {
      stopMonitor(null);
      closeAllRtcPeers();
      if (talkUnDuckTimerRef.current !== null) {
        window.clearTimeout(talkUnDuckTimerRef.current);
        talkUnDuckTimerRef.current = null;
      }
      if (talkAudioElRef.current) {
        talkAudioElRef.current.pause();
        talkAudioElRef.current.srcObject = null;
        talkAudioElRef.current.remove();
        talkAudioElRef.current = null;
      }
      if (lullabyFadeTimerRef.current !== null) {
        window.clearTimeout(lullabyFadeTimerRef.current);
        lullabyFadeTimerRef.current = null;
      }
      if (lullabyStopTimerRef.current !== null) {
        window.clearTimeout(lullabyStopTimerRef.current);
        lullabyStopTimerRef.current = null;
      }
      lullabyPlayerRef.current?.dispose();
      lullabyPlayerRef.current = null;
      void detectorRef.current?.dispose();
    };
  }, [closeAllRtcPeers, stopMonitor]);

  const toggleTorch = useCallback(async () => {
    if (!runningRef.current || torchPending) return;
    try {
      await applyTorchHardware(!torchOn);
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : 'Flashlight control failed');
    }
  }, [applyTorchHardware, torchOn, torchPending]);

  const updateSettings = useCallback(
    (updater: (prev: MonitorSettings) => MonitorSettings) => {
      setSettings((prev) => {
        const next = updater(prev);
        const needsRestart =
          runningRef.current &&
          sourceKindRef.current === 'camera' &&
          (next.resolution !== prev.resolution ||
            next.frameRateMode !== prev.frameRateMode ||
            next.cameraFacing !== prev.cameraFacing ||
            next.audioEnabled !== prev.audioEnabled);
        settingsRef.current = next;
        if (needsRestart) {
          window.setTimeout(() => {
            void startMonitor();
          }, 50);
        }
        return next;
      });
    },
    [startMonitor],
  );

  const applyRemoteSettings = useCallback(
    async (rawPatch: unknown): Promise<{ status: MonitorStatusSnapshot; error?: string }> => {
      const cleanPatch = sanitizeRemoteSettingsPatch(rawPatch);
      if (Object.keys(cleanPatch).length === 0) {
        return { status: statusSnapshotRef.current };
      }

      const prev = settingsRef.current;
      const next: MonitorSettings = { ...prev, ...cleanPatch };
      const needsRestart =
        runningRef.current &&
        sourceKindRef.current === 'camera' &&
        (next.resolution !== prev.resolution ||
          next.frameRateMode !== prev.frameRateMode ||
          next.cameraFacing !== prev.cameraFacing ||
          next.audioEnabled !== prev.audioEnabled);

      settingsRef.current = next;
      setSettings(next);

      if (needsRestart) {
        await startMonitor();
      }

      const snapshot: MonitorStatusSnapshot = {
        ...statusSnapshotRef.current,
        cameraRunning: runningRef.current,
        sourceKind: sourceKindRef.current,
        audioSupported: Boolean(audioTrackRef.current),
        settings: settingsRef.current,
        battery: batteryRef.current,
        lullaby: lullabyRef.current,
      };
      statusSnapshotRef.current = snapshot;
      pushStatusToPeers(snapshot);
      return { status: snapshot, error: lastCameraErrorRef.current ?? undefined };
    },
    [pushStatusToPeers, startMonitor],
  );

  const applyRemoteSettingsRef = useRef(applyRemoteSettings);
  applyRemoteSettingsRef.current = applyRemoteSettings;

  const updateLullaby = useCallback(
    async (rawCmd: unknown): Promise<{ status: MonitorStatusSnapshot; error?: string }> => {
      if (lullabyFadeTimerRef.current !== null) {
        window.clearTimeout(lullabyFadeTimerRef.current);
        lullabyFadeTimerRef.current = null;
      }
      if (lullabyStopTimerRef.current !== null) {
        window.clearTimeout(lullabyStopTimerRef.current);
        lullabyStopTimerRef.current = null;
      }

      const next = sanitizeLullabyCommand(rawCmd, lullabyRef.current, Date.now());
      if (!lullabyPlayerRef.current) {
        lullabyPlayerRef.current = new LullabySynthPlayer();
      }

      let error: string | undefined;
      if (next.playing) {
        try {
          setLullabyError(null);
          await lullabyPlayerRef.current.start(next.track, next.volume);
        } catch (err) {
          error =
            err instanceof Error
              ? err.message
              : 'Tap Start monitor on the camera phone to allow audio playback.';
          setLullabyError(error);
          const reverted: LullabyState = { ...next, playing: false, endsAt: null };
          lullabyRef.current = reverted;
          setLullaby(reverted);
          pushStatusToPeers({ lullaby: reverted });
          return { status: statusSnapshotRef.current, error };
        }

        if (next.endsAt !== null) {
          const remainingMs = Math.max(0, next.endsAt - Date.now());
          if (remainingMs > 4500) {
            lullabyFadeTimerRef.current = window.setTimeout(() => {
              lullabyFadeTimerRef.current = null;
              lullabyPlayerRef.current?.setVolume(Math.max(0.05, next.volume * 0.25));
            }, remainingMs - 4000);
          }
          lullabyStopTimerRef.current = window.setTimeout(() => {
            lullabyStopTimerRef.current = null;
            lullabyPlayerRef.current?.stop();
            const ended: LullabyState = {
              ...lullabyRef.current,
              playing: false,
              endsAt: null,
            };
            lullabyRef.current = ended;
            setLullaby(ended);
            pushStatusToPeers({ lullaby: ended });
          }, remainingMs);
        }
      } else {
        setLullabyError(null);
        lullabyPlayerRef.current.stop();
      }

      lullabyRef.current = next;
      setLullaby(next);
      pushStatusToPeers({ lullaby: next });
      return { status: statusSnapshotRef.current, error };
    },
    [pushStatusToPeers],
  );

  const updateLullabyRef = useRef(updateLullaby);
  updateLullabyRef.current = updateLullaby;

  const updateLullabyPublic = useCallback(
    async (command: Partial<LullabyState>) => {
      await updateLullaby(command);
    },
    [updateLullaby],
  );

  const toggleGroup = useCallback(
    (group: DetectionGroupId) => {
      updateSettings((prev) => ({
        ...prev,
        groups: {
          ...prev.groups,
          [group]: !prev.groups[group],
        },
      }));
    },
    [updateSettings],
  );

  useEffect(() => {
    if (cameraRunning && settings.detectionEnabled) {
      void ensureModelLoaded();
    }
  }, [cameraRunning, settings.detectionEnabled, ensureModelLoaded]);

  const clearMotionHeatmap = useCallback(() => {
    motionSamplerRef.current.reset();
    latestMotionRef.current = { level: 0, heatmap: null, hasHeat: false };
    lastSentHadHeatRef.current = false;
    if (liveOverlayRef.current) {
      overlayVersionRef.current += 1;
      liveOverlayRef.current = {
        ...liveOverlayRef.current,
        motionHeatmap: null,
        version: overlayVersionRef.current,
      };
    }
    setMotionLevel(0);
  }, []);

  const companionUrl = useMemo(() => {
    const rel = withAppBase(`?view=companion&code=${pairingState.code}`);
    if (typeof window === 'undefined') return rel;
    return `${window.location.origin}${rel}`;
  }, [pairingState.code]);

  const activeSourceElement = sourceKind === 'camera' ? videoElRef.current : null;

  return {
    settings,
    cameraRunning,
    sourceKind,
    torchSupported,
    torchOn,
    torchPending,
    audioSupported,
    soundLevel,
    viewerTalking,
    wakeLockActive,
    modelState,
    modelError,
    cameraError,
    backgroundNotice,
    accelerator,
    videoFps,
    detectionFps,
    inferenceMs,
    motionLevel,
    motionHeatmap: null,
    battery,
    lullaby,
    lullabyError,
    activeSourceElement,
    activeStream,
    liveOverlayRef,
    frameWidth,
    frameHeight,
    renderRevision: 0,
    filteredDetections,
    pairingState,
    pairingError,
    signalConnected,
    companionUrl,
    startMonitor,
    stopMonitor,
    toggleTorch,
    updateSettings,
    updateLullaby: updateLullabyPublic,
    toggleGroup,
    clearMotionHeatmap,
    regenerateCode,
    revokeCompanion,
    revokeAllCompanions,
  };
}
