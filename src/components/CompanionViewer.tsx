import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  BatteryCharging,
  BatteryLow,
  BatteryMedium,
  Bell,
  BellOff,
  Camera,
  Check,
  Eye,
  EyeOff,
  Flashlight,
  LogOut,
  Maximize2,
  Mic,
  Minimize2,
  Moon,
  Music,
  Pentagon,
  PictureInPicture2,
  Play,
  QrCode,
  RefreshCw,
  Scan,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UserCheck,
  Volume2,
  VolumeX,
  Waves,
  Wifi,
  WifiOff,
  X,
  Gauge,
} from 'lucide-react';
import {
  DEFAULT_LULLABY_STATE,
  LULLABY_TRACKS,
  decodeFrameEnvelope,
  type FrameMetadata,
  type LullabyState,
  type MonitorSettings,
  type MonitorStatusSnapshot,
} from '../shared/coco';
import {
  computeRoiMotionLevel,
  evaluateBatteryAlert,
  evaluateNurseryAlert,
  filterDetectionsByRoi,
  filterHeatmapByRoi,
  formatClockTime,
  formatRelativeSeenTime,
  nextZoomPreset,
  summarizeNurseryActivity,
  type NurseryEvent,
} from '../shared/alerts';
import { RollingFrameBuffer } from '../shared/clips';
import {
  ICE_DISCONNECT_GRACE_MS,
  MAX_AUTO_RECONNECT_ATTEMPTS,
  isPermanentPairingRejection,
  shouldAutoReconnect,
  type ViewerLinkHealth,
} from '../shared/reconnect';
import { normalizePairingCode, parseQrCodePayload } from '../shared/signaling';
import {
  DataChannelFrameAssembler,
  createPeerConnection,
  waitForIceGathering,
} from '../services/serverlessRtc';
import {
  createSignalId,
  deleteSignalPeerDoc,
  joinSignalRoomAsViewer,
  parseIceCandidates,
  subscribePeerDoc,
  updateViewerIce,
  writeViewerAnswer,
} from '../services/firebaseSignaling';
import {
  clearCameraBookmark,
  clampVoxThreshold,
  computeVoxGateState,
  formatCodeSpaced,
  loadSavedCameraBookmark,
  loadVoxSettings,
  saveCameraBookmark,
  saveVoxSettings,
  shouldAutoWakeNightstand,
  type SavedCameraBookmark,
  type VoxSettings,
} from '../shared/bedside';
import {
  appendSleepSample,
  clearSleepSession,
  computeSleepSummary,
  loadSleepSession,
  mapActivityToSleepStage,
  saveSleepSession,
  type SleepSessionState,
  type SleepStageKind,
} from '../shared/sleepTimeline';
import { CanvasPreview, type LiveOverlayState } from './CanvasPreview';
import { AlertClipModal } from './AlertClipModal';
import { LullabyControlModal, RemoteMonitorModal } from './ViewerRemoteModals';
import { SleepTimelineCard } from './SleepTimelineCard';
import { NightstandOverlay } from './NightstandOverlay';
import { withAppBase } from '../shared/basePath';

interface CompanionViewerProps {
  onBackToMonitor: () => void;
}

export const CompanionViewer: React.FC<CompanionViewerProps> = ({ onBackToMonitor }) => {
  // Memory-only session state (reloading requires re-pairing)
  const [token, setToken] = useState<string | null>(null);
  const [transportKind, setTransportKind] = useState<'webrtc' | 'relay' | 'disconnected'>(
    'disconnected',
  );

  const initialUrlCodeRef = useRef<string>(
    typeof window === 'undefined'
      ? ''
      : normalizePairingCode(new URLSearchParams(window.location.search).get('code') || ''),
  );
  const autoPairedRef = useRef(false);

  const [codeInput, setCodeInput] = useState<string>(() => initialUrlCodeRef.current);
  const [pairBusy, setPairBusy] = useState(false);
  const [pairStatusNote, setPairStatusNote] = useState<string | null>(null);
  const [pairError, setPairError] = useState<string | null>(null);

  // QR Scanner modal state
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerError, setScannerError] = useState<string | null>(null);
  const scanVideoRef = useRef<HTMLVideoElement | null>(null);
  const scanCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [status, setStatus] = useState<MonitorStatusSnapshot | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [showBoxes, setShowBoxes] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [torchBusy, setTorchBusy] = useState(false);
  const [audioMuted, setAudioMuted] = useState(true);
  const [talking, setTalking] = useState(false);
  const [talkStage, setTalkStage] = useState<'idle' | 'connecting' | 'speaking'>('idle');
  const [talkError, setTalkError] = useState<string | null>(null);
  const [talkNotice, setTalkNotice] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [activeAlert, setActiveAlert] = useState<NurseryEvent | null>(null);
  const [activityLog, setActivityLog] = useState<NurseryEvent[]>([]);
  const [snapshotSaved, setSnapshotSaved] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [displayMenuOpen, setDisplayMenuOpen] = useState(false);
  const [showStreamStats, setShowStreamStats] = useState(false);
  const [showActivityLog, setShowActivityLog] = useState(false);
  const [roiModeEnabled, setRoiModeEnabled] = useState(false);
  const [roiPolygons, setRoiPolygons] = useState<{ x: number; y: number }[][]>([]);
  const roiPolygonsRef = useRef(roiPolygons);
  roiPolygonsRef.current = roiPolygons;
  const [currentRoiPoints, setCurrentRoiPoints] = useState<{ x: number; y: number }[]>([]);
  const [lastPersonSeenAt, setLastPersonSeenAt] = useState<number | null>(null);
  const [relativeTick, setRelativeTick] = useState(() => Date.now());
  const [savedBookmark, setSavedBookmark] = useState<SavedCameraBookmark | null>(() =>
    loadSavedCameraBookmark(),
  );
  const [sleepSession, setSleepSession] = useState<SleepSessionState>(() => loadSleepSession());
  const [voxSettings, setVoxSettings] = useState<VoxSettings>(() => loadVoxSettings());
  const [voxNowTick, setVoxNowTick] = useState(() => Date.now());
  const voxHangUntilRef = useRef(0);
  const [nightstandOpen, setNightstandOpen] = useState(false);
  const [autoWakeEnabled, setAutoWakeEnabled] = useState(true);
  const [nightstandWoken, setNightstandWoken] = useState(false);
  const [nightstandWakeReason, setNightstandWakeReason] = useState<string | null>(null);
  const nightstandWakeTimerRef = useRef<number | null>(null);
  const [pipActive, setPipActive] = useState(false);

  const [currentBitmap, setCurrentBitmap] = useState<ImageBitmap | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [frameMeta, setFrameMeta] = useState<FrameMetadata | null>(null);
  const [renderRevision, setRenderRevision] = useState(0);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const viewerContainerRef = useRef<HTMLDivElement>(null);
  const displayMenuRef = useRef<HTMLDivElement>(null);
  const fsDisplayMenuRef = useRef<HTMLDivElement>(null);
  const captureActionRef = useRef<(() => Promise<boolean>) | null>(null);
  const pipActionRef = useRef<(() => Promise<boolean>) | null>(null);
  const lastSleepStageRef = useRef<SleepStageKind | null>(null);
  const lastSleepSampleAtRef = useRef(0);
  const lastEventLoggedAtRef = useRef(0);
  const hudTimerRef = useRef<number | null>(null);
  const decodingBusyRef = useRef(false);
  const latestEnvelopeRef = useRef<Uint8Array | null>(null);
  const currentBitmapRef = useRef<ImageBitmap | null>(null);
  const viewerOverlayRef = useRef<LiveOverlayState | null>(null);
  const viewerOverlayVersionRef = useRef(0);
  const lastMetaUiSyncRef = useRef(0);
  const lastDetCountRef = useRef(-1);
  const latestMetaRef = useRef<FrameMetadata | null>(null);
  const displayFlagsRef = useRef({ showBoxes: true, showHeatmap: true });
  displayFlagsRef.current = { showBoxes, showHeatmap };

  const [linkHealth, setLinkHealth] = useState<ViewerLinkHealth>('connected');
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const [reconnectMessage, setReconnectMessage] = useState<string | null>(null);
  const [isBrowserOnline, setIsBrowserOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );

  const tokenRef = useRef<string | null>(null);
  tokenRef.current = token;
  const reconnectCodeRef = useRef<string>(initialUrlCodeRef.current);
  const userDisconnectedRef = useRef(false);
  const revokedByMonitorRef = useRef(false);
  const reconnectAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const iceDisconnectTimerRef = useRef<number | null>(null);
  const pcGenRef = useRef(0);
  const startPairingRef = useRef<
    ((rawCode: string, opts?: { isReconnect?: boolean }) => Promise<void>) | null
  >(null);
  const scheduleReconnectRef = useRef<
    ((reason: string, permanentRejection?: boolean) => void) | null
  >(null);

  const signalUnsubRef = useRef<(() => void) | null>(null);
  const peerCleanupTimerRef = useRef<number | null>(null);
  const activeSignalRef = useRef<{ code: string; peerId: string } | null>(null);
  const rtcPcRef = useRef<RTCPeerConnection | null>(null);
  const rtcDcRef = useRef<RTCDataChannel | null>(null);
  const rtcMetaDcRef = useRef<RTCDataChannel | null>(null);
  const rtcTalkSenderRef = useRef<RTCRtpSender | null>(null);
  const rtcAudioTransceiverRef = useRef<RTCRtpTransceiver | null>(null);
  const talkRenegotiatedRef = useRef(false);
  const talkStreamRef = useRef<MediaStream | null>(null);
  const talkWantedRef = useRef(false);
  const talkStartingRef = useRef(false);
  const [lullabyModalOpen, setLullabyModalOpen] = useState(false);
  const [lullabyBusy, setLullabyBusy] = useState(false);
  const [lullabyError, setLullabyError] = useState<string | null>(null);
  const lullabyInFlightRef = useRef(false);
  const pendingLullabyCmdRef = useRef<Partial<LullabyState> | null>(null);
  const [remoteMonitorOpen, setRemoteMonitorOpen] = useState(false);
  const [remoteSettingsBusy, setRemoteSettingsBusy] = useState(false);
  const [remoteSettingsError, setRemoteSettingsError] = useState<string | null>(null);
  const remoteSettingsInFlightRef = useRef(false);
  const pendingRemotePatchRef = useRef<Partial<MonitorSettings> | null>(null);
  const [selectedClipEvent, setSelectedClipEvent] = useState<NurseryEvent | null>(null);

  const frameCaptureRef = useRef<(() => Promise<Blob | null>) | null>(null);
  const clipBufferRef = useRef<RollingFrameBuffer>(
    new RollingFrameBuffer({ maxFrames: 42, maxAgeMs: 12_000 }),
  );
  const clipFinalizeTimersRef = useRef<Set<number>>(new Set());
  const activityLogRef = useRef<NurseryEvent[]>([]);
  const prevBatteryRef = useRef<MonitorStatusSnapshot['battery']>(null);
  const lastBatteryAlertMsRef = useRef(0);

  const pendingTorchResolvers = useRef<
    Map<string, { resolve: (s: MonitorStatusSnapshot) => void; reject: (e: Error) => void }>
  >(new Map());
  const pendingSettingsResolvers = useRef<
    Map<
      string,
      {
        resolve: (res: { status: MonitorStatusSnapshot; error?: string }) => void;
        reject: (e: Error) => void;
      }
    >
  >(new Map());
  const pendingLullabyResolvers = useRef<
    Map<
      string,
      {
        resolve: (res: { status: MonitorStatusSnapshot; error?: string }) => void;
        reject: (e: Error) => void;
      }
    >
  >(new Map());
  const pendingRtcAnswerResolvers = useRef<
    Map<string, { resolve: (sdp: string) => void; reject: (e: Error) => void }>
  >(new Map());

  const decodeLatestEnvelope = useCallback(async () => {
    if (decodingBusyRef.current) return;
    const envelope = latestEnvelopeRef.current;
    if (!envelope) return;
    latestEnvelopeRef.current = null;
    decodingBusyRef.current = true;
    try {
      const { metadata, jpegBytes } = decodeFrameEnvelope(envelope);
      const blob = new Blob([jpegBytes as unknown as BlobPart], { type: 'image/jpeg' });
      const bitmap = await createImageBitmap(blob);
      const prev = currentBitmapRef.current;
      currentBitmapRef.current = bitmap;
      setCurrentBitmap(bitmap);
      setFrameMeta(metadata);
      setRenderRevision((r) => r + 1);
      prev?.close();
    } catch {
      // skip corrupt frame
    } finally {
      decodingBusyRef.current = false;
      if (latestEnvelopeRef.current) {
        void decodeLatestEnvelope();
      }
    }
  }, []);

  const enqueueEnvelope = useCallback(
    (rawBytes: Uint8Array) => {
      latestEnvelopeRef.current = rawBytes;
      void decodeLatestEnvelope();
    },
    [decodeLatestEnvelope],
  );

  const stopTalkHardware = useCallback(() => {
    talkWantedRef.current = false;
    setTalking(false);
    setTalkStage('idle');
    if (rtcDcRef.current?.readyState === 'open') {
      try {
        rtcDcRef.current.send(JSON.stringify({ type: 'talk:state', active: false }));
      } catch {
        // ignore
      }
    }
    if (rtcTalkSenderRef.current) {
      void rtcTalkSenderRef.current.replaceTrack(null).catch(() => {});
    }
    if (talkStreamRef.current) {
      for (const track of talkStreamRef.current.getTracks()) {
        track.stop();
      }
      talkStreamRef.current = null;
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('local-nest:resume-media'));
      }
    }
  }, []);

  const commitActivityLog = useCallback(
    (computeNext: (prev: NurseryEvent[]) => NurseryEvent[]) => {
      const prev = activityLogRef.current;
      const next = computeNext(prev);
      activityLogRef.current = next;
      setActivityLog(next);
      const nextById = new Map(next.map((item) => [item.id, item]));
      for (const oldItem of prev) {
        const replacement = nextById.get(oldItem.id);
        if (oldItem.clip && (!replacement || replacement.clip !== oldItem.clip)) {
          clipBufferRef.current.releaseClip(oldItem.clip);
        }
      }
    },
    [],
  );

  const clearSavedClipsOnly = useCallback(() => {
    for (const tid of clipFinalizeTimersRef.current) {
      window.clearTimeout(tid);
    }
    clipFinalizeTimersRef.current.clear();
    for (const item of activityLogRef.current) {
      if (item.clip) {
        clipBufferRef.current.releaseClip(item.clip);
      }
    }
    activityLogRef.current = [];
    setActivityLog([]);
    setSelectedClipEvent(null);
  }, []);

  const cleanupConnections = useCallback(() => {
    pcGenRef.current += 1;
    if (iceDisconnectTimerRef.current !== null) {
      window.clearTimeout(iceDisconnectTimerRef.current);
      iceDisconnectTimerRef.current = null;
    }
    stopTalkHardware();
    for (const pending of pendingTorchResolvers.current.values()) {
      pending.reject(new Error('Connection closed.'));
    }
    pendingTorchResolvers.current.clear();
    for (const pending of pendingSettingsResolvers.current.values()) {
      pending.reject(new Error('Connection closed.'));
    }
    pendingSettingsResolvers.current.clear();
    pendingRemotePatchRef.current = null;
    remoteSettingsInFlightRef.current = false;
    for (const pending of pendingLullabyResolvers.current.values()) {
      pending.reject(new Error('Connection closed.'));
    }
    pendingLullabyResolvers.current.clear();
    pendingLullabyCmdRef.current = null;
    lullabyInFlightRef.current = false;
    for (const pending of pendingRtcAnswerResolvers.current.values()) {
      pending.reject(new Error('Connection closed.'));
    }
    pendingRtcAnswerResolvers.current.clear();
    if (peerCleanupTimerRef.current !== null) {
      window.clearTimeout(peerCleanupTimerRef.current);
      peerCleanupTimerRef.current = null;
    }
    signalUnsubRef.current?.();
    signalUnsubRef.current = null;
    activeSignalRef.current = null;
    rtcMetaDcRef.current?.close();
    rtcDcRef.current?.close();
    rtcPcRef.current?.close();
    rtcMetaDcRef.current = null;
    rtcDcRef.current = null;
    rtcPcRef.current = null;
    rtcTalkSenderRef.current = null;
    rtcAudioTransceiverRef.current = null;
    talkRenegotiatedRef.current = false;
    setRemoteStream(null);
  }, [stopTalkHardware]);

  useEffect(() => {
    const clipBuffer = clipBufferRef.current;
    const finalizeTimers = clipFinalizeTimersRef.current;
    return () => {
      if (hudTimerRef.current !== null) window.clearTimeout(hudTimerRef.current);
      if (reconnectTimerRef.current !== null) window.clearTimeout(reconnectTimerRef.current);
      if (iceDisconnectTimerRef.current !== null) window.clearTimeout(iceDisconnectTimerRef.current);
      if (nightstandWakeTimerRef.current !== null) window.clearTimeout(nightstandWakeTimerRef.current);
      for (const tid of finalizeTimers) {
        window.clearTimeout(tid);
      }
      finalizeTimers.clear();
      for (const item of activityLogRef.current) {
        if (item.clip) clipBuffer.releaseClip(item.clip);
      }
      activityLogRef.current = [];
      clipBuffer.clearAll();
      currentBitmapRef.current?.close();
      cleanupConnections();
    };
  }, [cleanupConnections]);

  const bumpFullscreenHud = useCallback(() => {
    setHudVisible(true);
    if (hudTimerRef.current !== null) window.clearTimeout(hudTimerRef.current);
    hudTimerRef.current = window.setTimeout(() => {
      setHudVisible(false);
    }, 3500);
  }, []);

  useEffect(() => {
    if (!isFullscreen) {
      if (hudTimerRef.current !== null) window.clearTimeout(hudTimerRef.current);
      setHudVisible(true);
      return;
    }
    bumpFullscreenHud();
  }, [isFullscreen, bumpFullscreenHud]);

  useEffect(() => {
    const latest = latestMetaRef.current;
    if (!latest) return;
    const activePolys = roiPolygons.filter((p) => p.length >= 3);
    const isRoiActive = activePolys.length > 0;
    const rawDets = showBoxes ? latest.detections : [];
    const filteredDets =
      isRoiActive && latest.width > 0 && latest.height > 0
        ? filterDetectionsByRoi(rawDets, activePolys, latest.width, latest.height)
        : rawDets;
    const rawHeat = showHeatmap ? (latest.motionHeatmap ?? null) : null;
    const filteredHeat =
      isRoiActive && rawHeat ? filterHeatmapByRoi(rawHeat, activePolys) : rawHeat;

    viewerOverlayVersionRef.current += 1;
    viewerOverlayRef.current = {
      detections: filteredDets,
      motionHeatmap: filteredHeat,
      width: latest.width,
      height: latest.height,
      version: viewerOverlayVersionRef.current,
    };
  }, [showBoxes, showHeatmap, roiPolygons]);

  useEffect(() => {
    if (!displayMenuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      const inStandard = displayMenuRef.current?.contains(target);
      const inFullscreen = fsDisplayMenuRef.current?.contains(target);
      if (!inStandard && !inFullscreen) {
        setDisplayMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDisplayMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKey);
    };
  }, [displayMenuOpen]);

  useEffect(() => {
    const activeRoiPolygons = roiPolygons.filter((p) => p.length >= 3);
    const isRoiFilterActive = activeRoiPolygons.length > 0;
    const count =
      isRoiFilterActive && frameMeta && (frameMeta.width ?? 0) > 0 && (frameMeta.height ?? 0) > 0
        ? filterDetectionsByRoi(frameMeta.detections, activeRoiPolygons, frameMeta.width, frameMeta.height).length
        : (frameMeta?.detections.length ?? 0);
    if (status?.cameraRunning && count > 0) {
      const now = Date.now();
      setLastPersonSeenAt(now);
      setRelativeTick(now);
    }
  }, [status?.cameraRunning, frameMeta, roiPolygons]);

  useEffect(() => {
    if (!token) return;
    const id = window.setInterval(() => {
      setRelativeTick(Date.now());
    }, 15_000);
    return () => window.clearInterval(id);
  }, [token]);

  useEffect(() => {
    if (!token || audioMuted || !voxSettings.enabled) return;
    const id = window.setInterval(() => {
      setVoxNowTick(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [token, audioMuted, voxSettings.enabled]);

  const sendBrowserNotification = useCallback((evt: NurseryEvent) => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;
    if (!document.hidden && document.hasFocus()) return;
    try {
      const note = new Notification(evt.label, {
        body: `${evt.valueText} · ${formatClockTime(evt.timestamp)}`,
        tag: `local-nest-${evt.kind}`,
      });
      window.setTimeout(() => note.close(), 8000);
    } catch {
      // ignore notification errors on restricted browsers
    }
  }, []);

  const toggleAlertsWithNotifications = useCallback(() => {
    setAlertsEnabled((prev) => {
      const next = !prev;
      if (
        next &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'default'
      ) {
        void Notification.requestPermission().catch(() => {});
      }
      return next;
    });
  }, []);

  const playAlertChime = useCallback(() => {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate([140, 80, 140]);
      }
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const master = ctx.createGain();
      master.gain.setValueAtTime(0.22, now);
      master.connect(ctx.destination);

      const notes = [659.25, 880, 1046.5];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        const t0 = now + idx * 0.13;
        osc.type = idx === 2 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, t0);
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.exponentialRampToValueAtTime(0.9, t0 + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.34);
        osc.connect(env);
        env.connect(master);
        osc.start(t0);
        osc.stop(t0 + 0.36);
      });
      window.setTimeout(() => void ctx.close().catch(() => {}), 850);
    } catch {
      // ignore audio chime error
    }
  }, []);

  // Rolling circular frame buffer for 10-12s lookback clips on alerts
  useEffect(() => {
    if (!token || !status?.cameraRunning || linkHealth !== 'connected') return;
    let cancelled = false;
    let sampling = false;

    const sampleFrame = async () => {
      if (cancelled || sampling || !frameCaptureRef.current) return;
      sampling = true;
      try {
        const blob = await frameCaptureRef.current();
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        clipBufferRef.current.pushFrame({
          timestamp: Date.now(),
          url,
        });
      } catch {
        // ignore transient frame read errors
      } finally {
        sampling = false;
      }
    };

    void sampleFrame();
    const id = window.setInterval(() => {
      void sampleFrame();
    }, 300);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [token, status?.cameraRunning, linkHealth]);

  // Monitor battery & charging alerts (unplugged or <=20% battery)
  useEffect(() => {
    if (!token || !status?.battery) return;
    const now = Date.now();
    const evt = evaluateBatteryAlert(
      status.battery,
      prevBatteryRef.current,
      lastBatteryAlertMsRef.current,
      now,
    );
    prevBatteryRef.current = status.battery;
    if (!evt) return;

    lastBatteryAlertMsRef.current = evt.timestamp;
    commitActivityLog((prev) => [evt, ...prev].slice(0, 8));
    setActiveAlert(evt);
    playAlertChime();
    sendBrowserNotification(evt);
  }, [token, status?.battery, commitActivityLog, playAlertChime, sendBrowserNotification]);

  // Evaluate nursery sound/motion/person alerts & attach pre/post lookback clips
  useEffect(() => {
    if (!token || !status?.cameraRunning || !frameMeta) return;

    const activeRoiPolygons = roiPolygons.filter((p) => p.length >= 3);
    const isRoiFilterActive = activeRoiPolygons.length > 0;

    const effectiveMotionLevel = isRoiFilterActive
      ? computeRoiMotionLevel(frameMeta.motionHeatmap, activeRoiPolygons, 0)
      : (frameMeta.motionLevel ?? 0);

    const effectiveDetections =
      isRoiFilterActive && (frameMeta.width ?? 0) > 0 && (frameMeta.height ?? 0) > 0
        ? filterDetectionsByRoi(frameMeta.detections, activeRoiPolygons, frameMeta.width, frameMeta.height)
        : frameMeta.detections;

    const evt = evaluateNurseryAlert({
      motionLevel: effectiveMotionLevel,
      soundLevel: frameMeta.soundLevel ?? 0,
      personCount: effectiveDetections.length,
      motionThreshold: 25,
      soundThreshold: 35,
      nowMs: Date.now(),
      lastAlertMs: lastEventLoggedAtRef.current,
      cooldownMs: 8000,
      isRoiActive: isRoiFilterActive,
    });
    if (!evt) return;

    lastEventLoggedAtRef.current = evt.timestamp;
    const preClip = clipBufferRef.current.extractClip(evt.timestamp - 8000, evt.timestamp);
    const initialEvt: NurseryEvent = { ...evt, clip: preClip };
    commitActivityLog((prev) => [initialEvt, ...prev].slice(0, 8));

    const postTimer = window.setTimeout(() => {
      clipFinalizeTimersRef.current.delete(postTimer);
      if (!tokenRef.current) return;
      const fullClip = clipBufferRef.current.extractClip(
        evt.timestamp - 8000,
        evt.timestamp + 3500,
      );
      if (!fullClip) return;
      const existsInLog = activityLogRef.current.some((item) => item.id === evt.id);
      if (!existsInLog) {
        clipBufferRef.current.releaseClip(fullClip);
        return;
      }
      commitActivityLog((prev) =>
        prev.map((item) => (item.id === evt.id ? { ...item, clip: fullClip } : item)),
      );
      setSelectedClipEvent((sel) =>
        sel && sel.id === evt.id ? { ...sel, clip: fullClip } : sel,
      );
    }, 3500);
    clipFinalizeTimersRef.current.add(postTimer);

    if (alertsEnabled) {
      setActiveAlert(initialEvt);
      playAlertChime();
      sendBrowserNotification(initialEvt);
    }
  }, [
    token,
    status?.cameraRunning,
    frameMeta,
    alertsEnabled,
    roiPolygons,
    commitActivityLog,
    playAlertChime,
    sendBrowserNotification,
  ]);

  // Record tonight's sleep & baby activity timeline segments cleanly in localStorage
  useEffect(() => {
    if (!token || !status?.cameraRunning || linkHealth !== 'connected' || !frameMeta) return;
    const activeRoiPolygons = roiPolygons.filter((p) => p.length >= 3);
    const isRoiFilterActive = activeRoiPolygons.length > 0;
    const curMotion = isRoiFilterActive
      ? computeRoiMotionLevel(frameMeta.motionHeatmap, activeRoiPolygons, 0)
      : (frameMeta.motionLevel ?? 0);
    const curSound = frameMeta.soundLevel ?? status?.soundLevel ?? 0;
    const curAudioEnabled = status?.settings.audioEnabled !== false;
    const activity = summarizeNurseryActivity({
      cameraRunning: true,
      motionLevel: curMotion,
      soundLevel: curSound,
      soundEnabled: curAudioEnabled,
    });
    const stage = mapActivityToSleepStage({
      tone: activity.tone,
      soundLevel: curSound,
      motionLevel: curMotion,
      soundEnabled: curAudioEnabled,
    });
    const now = Date.now();
    if (
      stage !== lastSleepStageRef.current ||
      now - lastSleepSampleAtRef.current >= 5000
    ) {
      lastSleepStageRef.current = stage;
      lastSleepSampleAtRef.current = now;
      setSleepSession((prev) => {
        const next = appendSleepSample(prev, stage, now, curMotion, curSound);
        saveSleepSession(next);
        return next;
      });
    }
  }, [token, status?.cameraRunning, status?.soundLevel, status?.settings.audioEnabled, linkHealth, frameMeta, roiPolygons]);

  // Auto-wake Nightstand screen when cry or nursery movement spikes
  useEffect(() => {
    if (!nightstandOpen || !autoWakeEnabled || !status?.cameraRunning || !frameMeta) return;
    const activeRoiPolygons = roiPolygons.filter((p) => p.length >= 3);
    const isRoiFilterActive = activeRoiPolygons.length > 0;
    const curMotion = isRoiFilterActive
      ? computeRoiMotionLevel(frameMeta.motionHeatmap, activeRoiPolygons, 0)
      : (frameMeta.motionLevel ?? 0);
    const curSound = frameMeta.soundLevel ?? status?.soundLevel ?? 0;

    if (
      shouldAutoWakeNightstand({
        autoWakeEnabled,
        soundLevel: curSound,
        motionLevel: curMotion,
      })
    ) {
      setNightstandWoken(true);
      setNightstandWakeReason(
        curSound >= 28
          ? `Nursery sound spike (${Math.round(curSound)}%)`
          : `Nursery movement (${Math.round(curMotion)}%)`,
      );
      if (nightstandWakeTimerRef.current !== null) {
        window.clearTimeout(nightstandWakeTimerRef.current);
      }
      nightstandWakeTimerRef.current = window.setTimeout(() => {
        nightstandWakeTimerRef.current = null;
        setNightstandWoken(false);
        setNightstandWakeReason(null);
      }, 20_000);
    }
  }, [nightstandOpen, autoWakeEnabled, status?.cameraRunning, status?.soundLevel, frameMeta, roiPolygons]);

  const startPairingWithCode = useCallback(
    async (rawCode: string, opts?: { isReconnect?: boolean }) => {
      const isReconnect = Boolean(opts?.isReconnect);
      const cleaned = normalizePairingCode(rawCode);
      if (cleaned.length !== 6) {
        if (!isReconnect) {
          setPairError('Enter the 6-digit pairing code shown on the camera phone.');
        } else {
          scheduleReconnectRef.current?.('Invalid pairing code for reconnect.', true);
        }
        return;
      }

      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }

      reconnectCodeRef.current = cleaned;
      if (!isReconnect) {
        userDisconnectedRef.current = false;
        revokedByMonitorRef.current = false;
        reconnectAttemptRef.current = 0;
        setReconnectAttempt(0);
        setReconnectMessage(null);
      } else {
        setLinkHealth('reconnecting');
      }

      cleanupConnections();
      const myGen = pcGenRef.current;
      setPairBusy(true);
      setPairError(null);
      setPairStatusNote(isReconnect ? 'Reconnecting to monitor…' : 'Checking pairing code…');

      const peerId = createSignalId('vw');
      const uaLabel =
        typeof navigator !== 'undefined' && /iPhone|iPad|Android/i.test(navigator.userAgent)
          ? 'Mobile Viewer'
          : 'Browser Viewer';

      let joinResult: { ok: true } | { ok: false; error: string };
      try {
        joinResult = await joinSignalRoomAsViewer(cleaned, peerId, uaLabel);
      } catch (err) {
        if (pcGenRef.current !== myGen) return;
        setPairBusy(false);
        setPairStatusNote(null);
        const msg =
          err instanceof Error
            ? 'Unable to reach Firebase signaling. Check your connection and try again.'
            : 'Unable to reach Firebase signaling.';
        if (isReconnect) {
          scheduleReconnectRef.current?.(msg, false);
        } else {
          setPairError(msg);
        }
        return;
      }

      if (pcGenRef.current !== myGen) return;

      if (!joinResult.ok) {
        setPairBusy(false);
        setPairStatusNote(null);
        if (isReconnect) {
          scheduleReconnectRef.current?.(
            joinResult.error,
            isPermanentPairingRejection(joinResult.error),
          );
        } else {
          setPairError(joinResult.error);
        }
        return;
      }

      activeSignalRef.current = { code: cleaned, peerId };
      let handshakeStage = isReconnect
        ? 'Restoring link via Firebase…'
        : 'Waiting for camera monitor in Firebase…';
      setPairStatusNote(handshakeStage);

      const pc = createPeerConnection();
      rtcPcRef.current = pc;
      const assembler = new DataChannelFrameAssembler();
      const localIce: RTCIceCandidateInit[] = [];
      let sentIceCount = 0;
      let latestMonitorIce: string[] = [];
      let appliedMonitorIceCount = 0;
      let settingRemoteOffer = false;
      let remoteDescriptionSet = false;
      let answerSent = false;
      let connected = false;
      let disposed = false;
      let sawPeerDoc = false;
      let iceFlushTimer: number | null = null;

      const isStale = () => disposed || pcGenRef.current !== myGen;

      const flushLocalIce = () => {
        if (!answerSent || isStale() || localIce.length <= sentIceCount) return;
        const capped = localIce.slice(0, 30);
        sentIceCount = capped.length;
        void updateViewerIce(cleaned, peerId, capped);
      };

      const applyPendingMonitorIce = () => {
        if (!remoteDescriptionSet || latestMonitorIce.length <= appliedMonitorIceCount) return;
        const newIce = parseIceCandidates(latestMonitorIce.slice(appliedMonitorIceCount));
        appliedMonitorIceCount = latestMonitorIce.length;
        for (const cand of newIce) {
          void pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        }
      };

      const buildFailureDetail = (prefix: string) => {
        if (!remoteDescriptionSet) {
          return `${prefix}: Firebase room found, but monitor did not respond with an offer (stage: "${handshakeStage}"). Keep the monitor tab open and active on your camera device.`;
        }
        if (!answerSent) {
          return `${prefix}: Received offer from Firebase, but failed to send answer (stage: "${handshakeStage}").`;
        }
        return `${prefix}: Firebase Offer & Answer exchanged, but WebRTC ICE timed out (ICE: ${pc.iceConnectionState}, connection: ${pc.connectionState}, local ICE: ${localIce.length}, remote ICE: ${latestMonitorIce.length}). Keep both devices on the same Wi-Fi without strict VPN/client isolation.`;
      };

      const failTimeout = window.setTimeout(() => {
        if (!connected && !isStale()) {
          disposed = true;
          if (iceFlushTimer !== null) window.clearTimeout(iceFlushTimer);
          void deleteSignalPeerDoc(cleaned, peerId);
          cleanupConnections();
          setPairBusy(false);
          setPairStatusNote(null);
          const msg = buildFailureDetail('Timed out establishing peer-to-peer link');
          if (isReconnect) {
            scheduleReconnectRef.current?.('Timed out restoring connection', false);
          } else {
            setPairError(msg);
          }
        }
      }, 22_000);

      pc.onicecandidate = (evt) => {
        if (isStale()) return;
        if (!evt.candidate) {
          flushLocalIce();
          return;
        }
        if (localIce.length < 30) {
          localIce.push(evt.candidate.toJSON());
        }
        if (answerSent && localIce.length > sentIceCount) {
          if (iceFlushTimer !== null) window.clearTimeout(iceFlushTimer);
          iceFlushTimer = window.setTimeout(() => {
            iceFlushTimer = null;
            flushLocalIce();
          }, 200);
        }
      };

      const failIceConnection = () => {
        if (isStale() || connected) return;
        disposed = true;
        window.clearTimeout(failTimeout);
        if (iceFlushTimer !== null) window.clearTimeout(iceFlushTimer);
        void deleteSignalPeerDoc(cleaned, peerId);
        cleanupConnections();
        setPairBusy(false);
        setPairStatusNote(null);
        const msg = buildFailureDetail('Direct WebRTC peer connection failed');
        if (isReconnect) {
          scheduleReconnectRef.current?.('Connection failed — retrying…', false);
        } else {
          setPairError(msg);
        }
      };

      const handlePostConnectDrop = (reason: string) => {
        if (isStale() || !connected) return;
        disposed = true;
        if (iceDisconnectTimerRef.current !== null) {
          window.clearTimeout(iceDisconnectTimerRef.current);
          iceDisconnectTimerRef.current = null;
        }
        cleanupConnections();
        setTransportKind('disconnected');
        if (userDisconnectedRef.current) return;
        if (revokedByMonitorRef.current) {
          setLinkHealth('disconnected');
          setReconnectMessage('Monitor stopped or ended this viewer session.');
          return;
        }
        scheduleReconnectRef.current?.(reason, false);
      };

      pc.oniceconnectionstatechange = () => {
        if (isStale()) return;
        if (!connected) {
          if (pc.iceConnectionState === 'checking') {
            handshakeStage = 'Firebase signaling complete · checking peer path…';
            setPairStatusNote(handshakeStage);
          } else if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
            handshakeStage = 'Peer path found · opening media & control channel…';
            setPairStatusNote(handshakeStage);
          } else if (pc.iceConnectionState === 'failed') {
            failIceConnection();
          }
          return;
        }

        // Connected-phase Wi-Fi drop detection with short grace period
        if (pc.iceConnectionState === 'disconnected') {
          setLinkHealth('reconnecting');
          setReconnectMessage('Connection interrupted — restoring link…');
          if (iceDisconnectTimerRef.current === null) {
            iceDisconnectTimerRef.current = window.setTimeout(() => {
              iceDisconnectTimerRef.current = null;
              if (
                !isStale() &&
                connected &&
                (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed')
              ) {
                handlePostConnectDrop('Wi-Fi connection lost — reconnecting…');
              }
            }, ICE_DISCONNECT_GRACE_MS);
          }
        } else if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
          if (iceDisconnectTimerRef.current !== null) {
            window.clearTimeout(iceDisconnectTimerRef.current);
            iceDisconnectTimerRef.current = null;
          }
          setLinkHealth('connected');
          setReconnectMessage(null);
          reconnectAttemptRef.current = 0;
          setReconnectAttempt(0);
        } else if (pc.iceConnectionState === 'failed') {
          handlePostConnectDrop('Connection lost — reconnecting…');
        }
      };

      pc.onconnectionstatechange = () => {
        if (isStale()) return;
        if (!connected) {
          if (pc.connectionState === 'connecting') {
            handshakeStage = 'Establishing direct WebRTC P2P link…';
            setPairStatusNote(handshakeStage);
          } else if (pc.connectionState === 'failed') {
            failIceConnection();
          }
          return;
        }

        if (pc.connectionState === 'disconnected') {
          setLinkHealth('reconnecting');
          setReconnectMessage('Connection interrupted — restoring link…');
          if (iceDisconnectTimerRef.current === null) {
            iceDisconnectTimerRef.current = window.setTimeout(() => {
              iceDisconnectTimerRef.current = null;
              if (
                !isStale() &&
                connected &&
                (pc.connectionState === 'disconnected' || pc.connectionState === 'failed')
              ) {
                handlePostConnectDrop('Wi-Fi connection lost — reconnecting…');
              }
            }, ICE_DISCONNECT_GRACE_MS);
          }
        } else if (pc.connectionState === 'connected') {
          if (iceDisconnectTimerRef.current !== null) {
            window.clearTimeout(iceDisconnectTimerRef.current);
            iceDisconnectTimerRef.current = null;
          }
          setLinkHealth('connected');
          setReconnectMessage(null);
          reconnectAttemptRef.current = 0;
          setReconnectAttempt(0);
        } else if (pc.connectionState === 'failed') {
          handlePostConnectDrop('Connection lost — reconnecting…');
        }
      };

      const inboundStream = new MediaStream();
      pc.ontrack = (event) => {
        if (isStale()) return;
        const incoming = event.streams[0];
        if (incoming) {
          for (const t of incoming.getTracks()) {
            if (!inboundStream.getTracks().some((existing) => existing.id === t.id)) {
              inboundStream.addTrack(t);
            }
          }
        } else if (!inboundStream.getTracks().some((existing) => existing.id === event.track.id)) {
          inboundStream.addTrack(event.track);
        }
        setRemoteStream(new MediaStream(inboundStream.getTracks()));
      };

      pc.ondatachannel = (event) => {
        if (isStale()) return;
        const dc = event.channel;

        if (dc.label === 'local_nest_meta') {
          rtcMetaDcRef.current = dc;
          dc.onmessage = (msgEvt) => {
            if (isStale() || typeof msgEvt.data !== 'string') return;
            try {
              const parsed = JSON.parse(msgEvt.data) as {
                type: string;
                payload?: FrameMetadata;
              };
              if (parsed.type === 'meta' && parsed.payload) {
                const payload = parsed.payload;
                latestMetaRef.current = payload;
                const flags = displayFlagsRef.current;
                const activePolys = roiPolygonsRef.current.filter((p) => p.length >= 3);
                const isRoiActive = activePolys.length > 0;
                const rawDets = flags.showBoxes ? payload.detections : [];
                const filteredDets =
                  isRoiActive && payload.width > 0 && payload.height > 0
                    ? filterDetectionsByRoi(rawDets, activePolys, payload.width, payload.height)
                    : rawDets;
                const rawHeat = flags.showHeatmap ? (payload.motionHeatmap ?? null) : null;
                const filteredHeat =
                  isRoiActive && rawHeat ? filterHeatmapByRoi(rawHeat, activePolys) : rawHeat;

                viewerOverlayVersionRef.current += 1;
                viewerOverlayRef.current = {
                  detections: filteredDets,
                  motionHeatmap: filteredHeat,
                  width: payload.width,
                  height: payload.height,
                  version: viewerOverlayVersionRef.current,
                };

                const now = performance.now();
                const detCount = filteredDets.length;
                const shouldSyncUi =
                  lastMetaUiSyncRef.current === 0 ||
                  detCount !== lastDetCountRef.current ||
                  now - lastMetaUiSyncRef.current >= 250;
                if (shouldSyncUi) {
                  lastMetaUiSyncRef.current = now;
                  lastDetCountRef.current = detCount;
                  setFrameMeta(payload);
                }
              }
            } catch {
              // ignore malformed metadata packet
            }
          };
          return;
        }

        dc.binaryType = 'arraybuffer';
        rtcDcRef.current = dc;

        const markChannelOpen = () => {
          if (connected || isStale()) return;
          connected = true;
          window.clearTimeout(failTimeout);
          if (iceFlushTimer !== null) {
            window.clearTimeout(iceFlushTimer);
            iceFlushTimer = null;
          }
          if (iceDisconnectTimerRef.current !== null) {
            window.clearTimeout(iceDisconnectTimerRef.current);
            iceDisconnectTimerRef.current = null;
          }
          if (reconnectTimerRef.current !== null) {
            window.clearTimeout(reconnectTimerRef.current);
            reconnectTimerRef.current = null;
          }
          // Stop listening to Firestore signaling once WebRTC DataChannels are open
          signalUnsubRef.current?.();
          signalUnsubRef.current = null;
          // Auto-delete peer handshake doc once both sides are connected P2P
          if (peerCleanupTimerRef.current !== null) {
            window.clearTimeout(peerCleanupTimerRef.current);
          }
          peerCleanupTimerRef.current = window.setTimeout(() => {
            peerCleanupTimerRef.current = null;
            void deleteSignalPeerDoc(cleaned, peerId);
          }, 2500);
          revokedByMonitorRef.current = false;
          reconnectAttemptRef.current = 0;
          setReconnectAttempt(0);
          setLinkHealth('connected');
          setReconnectMessage(null);
          setPairBusy(false);
          setPairStatusNote(null);
          setTransportKind('webrtc');
          setToken(`p2p-${cleaned}`);
          const saved = saveCameraBookmark(cleaned);
          if (saved) setSavedBookmark(saved);
          setCodeInput('');
          setStreamError(null);
          setTalkError(null);
        };

        dc.onopen = markChannelOpen;
        if (dc.readyState === 'open') {
          markChannelOpen();
        }

        dc.onmessage = (msgEvt) => {
          if (isStale()) return;
          if (msgEvt.data instanceof ArrayBuffer) {
            const assembled = assembler.push(new Uint8Array(msgEvt.data));
            if (assembled) enqueueEnvelope(assembled);
          } else if (typeof msgEvt.data === 'string') {
            try {
              const parsed = JSON.parse(msgEvt.data) as {
                type: string;
                payload?: MonitorStatusSnapshot;
                requestId?: string;
                status?: MonitorStatusSnapshot;
                sdp?: string;
                error?: string;
                code?: string;
                reason?: string;
              };
              if (parsed.type === 'status' && parsed.payload) {
                setStatus(parsed.payload);
              } else if (parsed.type === 'reconnect:code' && parsed.code) {
                const nextCode = normalizePairingCode(parsed.code);
                if (nextCode.length === 6) {
                  reconnectCodeRef.current = nextCode;
                  const nextSaved = saveCameraBookmark(nextCode);
                  if (nextSaved) setSavedBookmark(nextSaved);
                }
              } else if (parsed.type === 'session:revoked') {
                revokedByMonitorRef.current = true;
                setLinkHealth('disconnected');
                setReconnectMessage(
                  parsed.reason || 'Monitor stopped or ended this viewer session.',
                );
              } else if (parsed.type === 'torch:result' && parsed.requestId) {
                const pending = pendingTorchResolvers.current.get(parsed.requestId);
                if (pending) {
                  pendingTorchResolvers.current.delete(parsed.requestId);
                  if (parsed.error) pending.reject(new Error(parsed.error));
                  else if (parsed.status) pending.resolve(parsed.status);
                }
              } else if (parsed.type === 'settings:result' && parsed.requestId) {
                const pending = pendingSettingsResolvers.current.get(parsed.requestId);
                if (pending) {
                  pendingSettingsResolvers.current.delete(parsed.requestId);
                  if (parsed.status) {
                    pending.resolve({ status: parsed.status, error: parsed.error });
                  } else {
                    pending.reject(new Error(parsed.error || 'Failed to update monitor settings.'));
                  }
                }
              } else if (parsed.type === 'lullaby:result' && parsed.requestId) {
                const pending = pendingLullabyResolvers.current.get(parsed.requestId);
                if (pending) {
                  pendingLullabyResolvers.current.delete(parsed.requestId);
                  if (parsed.status) {
                    pending.resolve({ status: parsed.status, error: parsed.error });
                  } else {
                    pending.reject(new Error(parsed.error || 'Failed to update soothing sound.'));
                  }
                }
              } else if (parsed.type === 'rtc:answer' && parsed.requestId) {
                const pending = pendingRtcAnswerResolvers.current.get(parsed.requestId);
                if (pending) {
                  pendingRtcAnswerResolvers.current.delete(parsed.requestId);
                  if (parsed.error) pending.reject(new Error(parsed.error));
                  else if (parsed.sdp) pending.resolve(parsed.sdp);
                  else pending.reject(new Error('Missing SDP answer from monitor.'));
                }
              }
            } catch {
              // ignore
            }
          }
        };

        dc.onclose = () => {
          if (isStale()) return;
          stopTalkHardware();
          setRemoteStream(null);
          setTransportKind('disconnected');
          if (userDisconnectedRef.current) return;
          if (revokedByMonitorRef.current) {
            setLinkHealth('disconnected');
            setReconnectMessage((prev) => prev || 'Monitor stopped or ended this session.');
            return;
          }
          if (tokenRef.current) {
            scheduleReconnectRef.current?.('Connection lost — reconnecting…', false);
          } else {
            setPairError('Monitor disconnected or stopped.');
          }
        };
      };

      signalUnsubRef.current = subscribePeerDoc(
        cleaned,
        peerId,
        async (peerDoc) => {
          if (isStale()) return;

          if (!peerDoc) {
            if (sawPeerDoc && !connected) {
              disposed = true;
              window.clearTimeout(failTimeout);
              if (iceFlushTimer !== null) window.clearTimeout(iceFlushTimer);
              cleanupConnections();
              setPairBusy(false);
              setPairStatusNote(null);
              if (isReconnect) {
                scheduleReconnectRef.current?.('Monitor session reset — retrying…', false);
              } else {
                setPairError('Monitor closed the pairing session.');
              }
            }
            return;
          }
          sawPeerDoc = true;

          if (peerDoc.status === 'rejected') {
            disposed = true;
            window.clearTimeout(failTimeout);
            if (iceFlushTimer !== null) window.clearTimeout(iceFlushTimer);
            void deleteSignalPeerDoc(cleaned, peerId);
            cleanupConnections();
            setPairBusy(false);
            setPairStatusNote(null);
            const msg = peerDoc.error || 'Pairing rejected by monitor.';
            if (isReconnect) {
              scheduleReconnectRef.current?.(msg, isPermanentPairingRejection(msg));
            } else {
              setPairError(msg);
            }
            return;
          }

          if (peerDoc.status === 'closed' && !connected) {
            disposed = true;
            window.clearTimeout(failTimeout);
            if (iceFlushTimer !== null) window.clearTimeout(iceFlushTimer);
            void deleteSignalPeerDoc(cleaned, peerId);
            cleanupConnections();
            setPairBusy(false);
            setPairStatusNote(null);
            if (isReconnect) {
              scheduleReconnectRef.current?.('Monitor closed the room — retrying…', false);
            } else {
              setPairError('Monitor closed the pairing session.');
            }
            return;
          }

          if (Array.isArray(peerDoc.monitorIce)) {
            latestMonitorIce = peerDoc.monitorIce;
          }

          if (
            (peerDoc.status === 'offered' || peerDoc.status === 'answered') &&
            peerDoc.offerSdp &&
            !remoteDescriptionSet &&
            !settingRemoteOffer
          ) {
            settingRemoteOffer = true;
            try {
              handshakeStage = 'Offer received from Firebase · creating answer…';
              setPairStatusNote(handshakeStage);
              await pc.setRemoteDescription(
                new RTCSessionDescription({ type: 'offer', sdp: peerDoc.offerSdp }),
              );
              if (isStale()) return;
              remoteDescriptionSet = true;
              applyPendingMonitorIce();

              let audioTransceiver = pc.getTransceivers().find(
                (t) => t.receiver.track?.kind === 'audio' || t.sender.track?.kind === 'audio',
              );
              if (!audioTransceiver) {
                audioTransceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });
              } else {
                audioTransceiver.direction = 'sendrecv';
              }
              rtcAudioTransceiverRef.current = audioTransceiver;
              rtcTalkSenderRef.current = audioTransceiver.sender;
              talkRenegotiatedRef.current = false;

              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              await waitForIceGathering(pc, 1800);
              if (isStale()) return;

              const answerSdp = pc.localDescription?.sdp || answer.sdp || '';
              const initialIce = localIce.slice(0, 30);
              sentIceCount = initialIce.length;
              await writeViewerAnswer(cleaned, peerId, answerSdp, initialIce);
              answerSent = true;
              flushLocalIce();
              handshakeStage = 'Answer sent via Firebase · connecting peer-to-peer…';
              setPairStatusNote(handshakeStage);
            } catch (err) {
              disposed = true;
              window.clearTimeout(failTimeout);
              if (iceFlushTimer !== null) window.clearTimeout(iceFlushTimer);
              void deleteSignalPeerDoc(cleaned, peerId);
              cleanupConnections();
              setPairBusy(false);
              setPairStatusNote(null);
              const msg = err instanceof Error ? err.message : 'Failed to create P2P answer.';
              if (isReconnect) {
                scheduleReconnectRef.current?.(msg, false);
              } else {
                setPairError(msg);
              }
            }
          } else if (remoteDescriptionSet) {
            applyPendingMonitorIce();
          }
        },
        (err) => {
          if (isStale()) return;
          disposed = true;
          window.clearTimeout(failTimeout);
          if (iceFlushTimer !== null) window.clearTimeout(iceFlushTimer);
          cleanupConnections();
          setPairBusy(false);
          setPairStatusNote(null);
          if (isReconnect) {
            scheduleReconnectRef.current?.(err.message, false);
          } else {
            setPairError(err.message);
          }
        },
      );
    },
    [cleanupConnections, enqueueEnvelope, stopTalkHardware],
  );

  startPairingRef.current = startPairingWithCode;

  const scheduleAutoReconnect = useCallback(
    (reason: string, permanentRejection = false) => {
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
      const decision = shouldAutoReconnect({
        hasSession: Boolean(tokenRef.current),
        revokedByMonitor: revokedByMonitorRef.current,
        userDisconnected: userDisconnectedRef.current,
        attempt: reconnectAttemptRef.current,
        isOnline,
        permanentRejection,
      });

      if (decision.action === 'stop') {
        setLinkHealth('disconnected');
        setReconnectMessage(
          permanentRejection || revokedByMonitorRef.current
            ? reason
            : 'Unable to reconnect automatically. Tap Reconnect to try again.',
        );
        return;
      }

      if (decision.action === 'wait_online') {
        setLinkHealth('reconnecting');
        setReconnectMessage('Wi-Fi offline — will reconnect automatically when back online.');
        return;
      }

      const nextAttempt = reconnectAttemptRef.current + 1;
      reconnectAttemptRef.current = nextAttempt;
      setReconnectAttempt(nextAttempt);
      setLinkHealth('reconnecting');
      setReconnectMessage(
        `${reason} (attempt ${nextAttempt}/${MAX_AUTO_RECONNECT_ATTEMPTS})`,
      );
      reconnectTimerRef.current = window.setTimeout(() => {
        reconnectTimerRef.current = null;
        if (!tokenRef.current || userDisconnectedRef.current || revokedByMonitorRef.current) return;
        void startPairingRef.current?.(reconnectCodeRef.current, { isReconnect: true });
      }, decision.delayMs);
    },
    [],
  );

  scheduleReconnectRef.current = scheduleAutoReconnect;

  const triggerManualReconnect = useCallback(() => {
    if (!reconnectCodeRef.current || reconnectCodeRef.current.length !== 6) return;
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (iceDisconnectTimerRef.current !== null) {
      window.clearTimeout(iceDisconnectTimerRef.current);
      iceDisconnectTimerRef.current = null;
    }
    revokedByMonitorRef.current = false;
    userDisconnectedRef.current = false;
    reconnectAttemptRef.current = 0;
    setReconnectAttempt(0);
    setLinkHealth('reconnecting');
    setReconnectMessage('Reconnecting to camera monitor…');
    void startPairingRef.current?.(reconnectCodeRef.current, { isReconnect: true });
  }, []);

  // Automatically pause/resume reconnection when device Wi-Fi goes offline and comes back online
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOffline = () => {
      setIsBrowserOnline(false);
      if (tokenRef.current && !userDisconnectedRef.current && !revokedByMonitorRef.current) {
        if (reconnectTimerRef.current !== null) {
          window.clearTimeout(reconnectTimerRef.current);
          reconnectTimerRef.current = null;
        }
        setLinkHealth('reconnecting');
        setReconnectMessage('Wi-Fi offline — waiting to reconnect automatically…');
      }
    };
    const handleOnline = () => {
      setIsBrowserOnline(true);
      if (!tokenRef.current || userDisconnectedRef.current || revokedByMonitorRef.current) {
        return;
      }
      const dcOpen = rtcDcRef.current?.readyState === 'open';
      const pc = rtcPcRef.current;
      const pcHealthy =
        Boolean(pc) &&
        (pc?.connectionState === 'connected' ||
          pc?.iceConnectionState === 'connected' ||
          pc?.iceConnectionState === 'completed');
      if (!dcOpen || !pcHealthy) {
        triggerManualReconnect();
      } else {
        setLinkHealth('connected');
        setReconnectMessage(null);
      }
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [triggerManualReconnect]);

  // Auto-pair if opened via QR code URL (?view=companion&code=XXXXXX)
  useEffect(() => {
    if (
      initialUrlCodeRef.current.length === 6 &&
      !autoPairedRef.current &&
      !token
    ) {
      autoPairedRef.current = true;
      void startPairingWithCode(initialUrlCodeRef.current);
    }
  }, [startPairingWithCode, token]);

  // Camera QR scanner effect when modal is open
  useEffect(() => {
    if (!scannerOpen) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let rafId: number | null = null;

    const startScanner = async () => {
      setScannerError(null);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setScannerError('Camera access requires HTTPS or localhost.');
        return;
      }
      try {
        const [{ default: jsQR }, mediaStream] = await Promise.all([
          import('jsqr'),
          navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' } },
            audio: false,
          }),
        ]);
        stream = mediaStream;
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = scanVideoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();

        const scanTick = () => {
          if (cancelled) return;
          const v = scanVideoRef.current;
          const c = scanCanvasRef.current;
          if (v && c && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
            if (c.width !== v.videoWidth || c.height !== v.videoHeight) {
              c.width = v.videoWidth;
              c.height = v.videoHeight;
            }
            const ctx = c.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, c.width, c.height);
              const imgData = ctx.getImageData(0, 0, c.width, c.height);
              const qr = jsQR(imgData.data, imgData.width, imgData.height);
              if (qr?.data) {
                const extractedCode = parseQrCodePayload(qr.data);
                if (extractedCode) {
                  setScannerOpen(false);
                  setCodeInput(extractedCode);
                  void startPairingWithCode(extractedCode);
                  return;
                }
              }
            }
          }
          rafId = requestAnimationFrame(scanTick);
        };
        rafId = requestAnimationFrame(scanTick);
      } catch (err) {
        if (!cancelled) {
          setScannerError(
            err instanceof Error
              ? `Camera unavailable (${err.message}). Enter the 6-digit code manually.`
              : 'Camera unavailable. Enter the 6-digit code manually.',
          );
        }
      }
    };

    void startScanner();

    return () => {
      cancelled = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [scannerOpen, startPairingWithCode]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        if (document.fullscreenElement) void document.exitFullscreen();
        else setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen]);

  const toggleFullscreen = async () => {
    const el = viewerContainerRef.current;
    if (!isFullscreen) {
      if (el?.requestFullscreen) {
        try {
          await el.requestFullscreen();
          setIsFullscreen(true);
          return;
        } catch {
          // fallback (iOS Safari non-video elements don't always allow requestFullscreen)
        }
      }
      setIsFullscreen(true);
    } else {
      if (document.fullscreenElement) {
        try {
          await document.exitFullscreen();
        } catch {
          // ignore
        }
      }
      setIsFullscreen(false);
    }
  };

  const handlePairSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await startPairingWithCode(codeInput);
  };

  const handleTorchToggle = async () => {
    if (!token || !status || torchBusy) return;
    setTorchBusy(true);
    const requestId = Math.random().toString(36).slice(2);
    const desired = !status.torchOn;

    try {
      const confirmed = await new Promise<MonitorStatusSnapshot>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          pendingTorchResolvers.current.delete(requestId);
          reject(new Error('Flashlight command timed out.'));
        }, 6000);

        pendingTorchResolvers.current.set(requestId, {
          resolve: (s) => {
            window.clearTimeout(timer);
            resolve(s);
          },
          reject: (e) => {
            window.clearTimeout(timer);
            reject(e);
          },
        });

        if (transportKind === 'webrtc' && rtcDcRef.current?.readyState === 'open') {
          rtcDcRef.current.send(JSON.stringify({ type: 'torch:set', requestId, on: desired }));
        } else {
          window.clearTimeout(timer);
          pendingTorchResolvers.current.delete(requestId);
          reject(new Error('Companion link is disconnected.'));
        }
      });
      setStatus(confirmed);
      setStreamError(null);
    } catch (err) {
      setStreamError(err instanceof Error ? err.message : 'Flashlight toggle failed.');
    } finally {
      setTorchBusy(false);
    }
  };

  const sendRemoteSettingsPatch = async (patch: Partial<MonitorSettings>) => {
    if (!tokenRef.current) return;
    if (remoteSettingsInFlightRef.current) {
      pendingRemotePatchRef.current = {
        ...(pendingRemotePatchRef.current ?? {}),
        ...patch,
      };
      return;
    }

    remoteSettingsInFlightRef.current = true;
    setRemoteSettingsBusy(true);
    setRemoteSettingsError(null);
    let currentPatch: Partial<MonitorSettings> | null = patch;

    try {
      while (currentPatch && tokenRef.current) {
        const requestId = Math.random().toString(36).slice(2);
        const res = await new Promise<{ status: MonitorStatusSnapshot; error?: string }>(
          (resolve, reject) => {
            const timer = window.setTimeout(() => {
              pendingSettingsResolvers.current.delete(requestId);
              reject(new Error('Monitor settings request timed out.'));
            }, 8000);

            pendingSettingsResolvers.current.set(requestId, {
              resolve: (payload) => {
                window.clearTimeout(timer);
                resolve(payload);
              },
              reject: (e) => {
                window.clearTimeout(timer);
                reject(e);
              },
            });

            if (rtcDcRef.current?.readyState === 'open') {
              rtcDcRef.current.send(
                JSON.stringify({ type: 'settings:update', requestId, patch: currentPatch }),
              );
            } else {
              window.clearTimeout(timer);
              pendingSettingsResolvers.current.delete(requestId);
              reject(new Error('Companion link is disconnected.'));
            }
          },
        );
        setStatus(res.status);
        if (res.error) setRemoteSettingsError(res.error);

        currentPatch = pendingRemotePatchRef.current;
        pendingRemotePatchRef.current = null;
      }
    } catch (err) {
      pendingRemotePatchRef.current = null;
      setRemoteSettingsError(
        err instanceof Error ? err.message : 'Unable to apply remote monitor setting.',
      );
    } finally {
      remoteSettingsInFlightRef.current = false;
      setRemoteSettingsBusy(false);
    }
  };

  const sendLullabyCommand = async (command: Partial<LullabyState>) => {
    if (!tokenRef.current) return;
    if (lullabyInFlightRef.current) {
      pendingLullabyCmdRef.current = {
        ...(pendingLullabyCmdRef.current ?? {}),
        ...command,
      };
      return;
    }

    lullabyInFlightRef.current = true;
    setLullabyBusy(true);
    setLullabyError(null);
    let currentCmd: Partial<LullabyState> | null = command;

    try {
      while (currentCmd && tokenRef.current) {
        const requestId = Math.random().toString(36).slice(2);
        const res = await new Promise<{ status: MonitorStatusSnapshot; error?: string }>(
          (resolve, reject) => {
            const timer = window.setTimeout(() => {
              pendingLullabyResolvers.current.delete(requestId);
              reject(new Error('Soothing audio request timed out.'));
            }, 6000);

            pendingLullabyResolvers.current.set(requestId, {
              resolve: (payload) => {
                window.clearTimeout(timer);
                resolve(payload);
              },
              reject: (e) => {
                window.clearTimeout(timer);
                reject(e);
              },
            });

            if (rtcDcRef.current?.readyState === 'open') {
              rtcDcRef.current.send(
                JSON.stringify({ type: 'lullaby:set', requestId, command: currentCmd }),
              );
            } else {
              window.clearTimeout(timer);
              pendingLullabyResolvers.current.delete(requestId);
              reject(new Error('Companion link is disconnected.'));
            }
          },
        );
        setStatus(res.status);
        if (res.error) setLullabyError(res.error);

        currentCmd = pendingLullabyCmdRef.current;
        pendingLullabyCmdRef.current = null;
      }
    } catch (err) {
      pendingLullabyCmdRef.current = null;
      setLullabyError(
        err instanceof Error ? err.message : 'Unable to control soothing audio on monitor.',
      );
    } finally {
      lullabyInFlightRef.current = false;
      setLullabyBusy(false);
    }
  };

  const initializedRoiFromMonitorRef = useRef(false);
  const lastSyncedRoiRef = useRef<string>('');
  const lastMonitorDetectionEnabledRef = useRef<boolean | null>(null);
  const lastMonitorHeatmapEnabledRef = useRef<boolean | null>(null);

  useEffect(() => {
    const monSettings = status?.settings;
    if (!monSettings || remoteSettingsInFlightRef.current) return;

    if (monSettings.detectionEnabled !== lastMonitorDetectionEnabledRef.current) {
      lastMonitorDetectionEnabledRef.current = monSettings.detectionEnabled;
      setShowBoxes(monSettings.detectionEnabled);
    }
    if (monSettings.motionHeatmapEnabled !== lastMonitorHeatmapEnabledRef.current) {
      lastMonitorHeatmapEnabledRef.current = monSettings.motionHeatmapEnabled;
      setShowHeatmap(monSettings.motionHeatmapEnabled);
    }

    const incomingRoi = (monSettings.roiPolygons ?? []).filter((p) => p.length >= 3);
    const serialized = JSON.stringify(incomingRoi);
    if (!initializedRoiFromMonitorRef.current) {
      initializedRoiFromMonitorRef.current = true;
      lastSyncedRoiRef.current = serialized;
      setRoiPolygons(incomingRoi);
    } else if (!roiModeEnabled && serialized !== lastSyncedRoiRef.current) {
      lastSyncedRoiRef.current = serialized;
      setRoiPolygons(incomingRoi);
    }
  }, [status?.settings, roiModeEnabled]);

  useEffect(() => {
    if (!token || !initializedRoiFromMonitorRef.current) return;
    const active = roiPolygons.filter((p) => p.length >= 3);
    const serialized = JSON.stringify(active);
    if (serialized === lastSyncedRoiRef.current) return;
    lastSyncedRoiRef.current = serialized;
    void sendRemoteSettingsPatch({ roiPolygons: active });
  }, [roiPolygons, token]);

  const handleSnapshot = async () => {
    if (!captureActionRef.current) return;
    const ok = await captureActionRef.current();
    if (ok) {
      setSnapshotSaved(true);
      window.setTimeout(() => setSnapshotSaved(false), 1800);
    }
  };

  const renegotiateTalkTransceiver = useCallback(async () => {
    const pc = rtcPcRef.current;
    const dc = rtcDcRef.current;
    const transceiver = rtcAudioTransceiverRef.current;
    if (!pc || !dc || dc.readyState !== 'open' || !transceiver) return;

    transceiver.direction = 'sendrecv';
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    const offerSdp = pc.localDescription?.sdp || offer.sdp || '';
    if (!offerSdp) return;

    const requestId = Math.random().toString(36).slice(2);
    const answerSdp = await new Promise<string>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        pendingRtcAnswerResolvers.current.delete(requestId);
        reject(new Error('Timed out activating talkback channel.'));
      }, 4500);
      pendingRtcAnswerResolvers.current.set(requestId, {
        resolve: (sdp) => {
          window.clearTimeout(timer);
          resolve(sdp);
        },
        reject: (err) => {
          window.clearTimeout(timer);
          reject(err);
        },
      });
      dc.send(JSON.stringify({ type: 'rtc:offer', requestId, sdp: offerSdp }));
    });
    await pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp: answerSdp }));
    talkRenegotiatedRef.current = true;
  }, []);

  const startTalking = useCallback(async () => {
    if (talkWantedRef.current || talkStartingRef.current) return;
    if (transportKind !== 'webrtc' || !rtcTalkSenderRef.current || rtcDcRef.current?.readyState !== 'open') {
      setTalkError('Push-to-talk requires an active direct WebRTC connection.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setTalkError('Microphone access requires HTTPS or localhost.');
      return;
    }

    talkWantedRef.current = true;
    talkStartingRef.current = true;
    setTalkError(null);
    setTalkNotice(null);
    setTalking(true);
    setTalkStage('connecting');

    const acquireStartedAt = Date.now();
    try {
      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      if (!talkWantedRef.current || !rtcTalkSenderRef.current) {
        for (const track of micStream.getTracks()) track.stop();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event('local-nest:resume-media'));
        }
        if (Date.now() - acquireStartedAt > 450) {
          setTalkNotice('Microphone ready — press and hold to talk.');
        }
        return;
      }
      const micTrack = micStream.getAudioTracks()[0];
      if (!micTrack) {
        for (const track of micStream.getTracks()) track.stop();
        throw new Error('No microphone track available.');
      }
      micTrack.enabled = true;
      talkStreamRef.current = micStream;

      const sender = rtcTalkSenderRef.current as RTCRtpSender & {
        setStreams?: (...streams: MediaStream[]) => void;
      };
      sender.setStreams?.(micStream);
      await sender.replaceTrack(micTrack);

      const dir = rtcAudioTransceiverRef.current?.currentDirection;
      if (!talkRenegotiatedRef.current || (dir !== 'sendrecv' && dir !== 'sendonly')) {
        await renegotiateTalkTransceiver();
      }
      if (!talkWantedRef.current) {
        stopTalkHardware();
        return;
      }
      try {
        rtcDcRef.current?.send(JSON.stringify({ type: 'talk:state', active: true }));
      } catch {
        // ignore
      }
      setTalkStage('speaking');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('local-nest:resume-media'));
      }
    } catch (err) {
      stopTalkHardware();
      const msg =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Microphone permission denied. Allow mic access in browser settings to talk.'
          : err instanceof Error
            ? err.message
            : 'Unable to access microphone.';
      setTalkError(msg);
    } finally {
      talkStartingRef.current = false;
    }
  }, [renegotiateTalkTransceiver, stopTalkHardware, transportKind]);

  const stopTalking = useCallback(() => {
    stopTalkHardware();
  }, [stopTalkHardware]);

  const canPushToTalk = transportKind === 'webrtc' && Boolean(rtcTalkSenderRef.current);

  const toggleTalk = useCallback(() => {
    if (!canPushToTalk) return;
    if (talking || talkStage === 'connecting') {
      stopTalking();
    } else {
      void startTalking();
    }
  }, [canPushToTalk, talking, talkStage, startTalking, stopTalking]);

  useEffect(() => {
    if (!talking) return;
    const handleGlobalRelease = () => {
      stopTalkHardware();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        stopTalkHardware();
      }
    };
    window.addEventListener('blur', handleGlobalRelease);
    window.addEventListener('pointercancel', handleGlobalRelease);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('blur', handleGlobalRelease);
      window.removeEventListener('pointercancel', handleGlobalRelease);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [stopTalkHardware, talking]);

  const handleDisconnect = () => {
    userDisconnectedRef.current = true;
    revokedByMonitorRef.current = false;
    reconnectAttemptRef.current = 0;
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (iceDisconnectTimerRef.current !== null) {
      window.clearTimeout(iceDisconnectTimerRef.current);
      iceDisconnectTimerRef.current = null;
    }
    stopTalkHardware();
    if (transportKind === 'webrtc' && rtcDcRef.current?.readyState === 'open') {
      rtcDcRef.current.send(JSON.stringify({ type: 'session:leave' }));
    }
    if (activeSignalRef.current) {
      void deleteSignalPeerDoc(activeSignalRef.current.code, activeSignalRef.current.peerId);
    }
    cleanupConnections();
    setToken(null);
    setTransportKind('disconnected');
    setLinkHealth('connected');
    setReconnectAttempt(0);
    setReconnectMessage(null);
    setPairBusy(false);
    setPairStatusNote(null);
    setPairError(null);
    setStatus(null);
    setFrameMeta(null);
    latestMetaRef.current = null;
    viewerOverlayRef.current = null;
    lastMetaUiSyncRef.current = 0;
    lastDetCountRef.current = -1;
    setActiveAlert(null);
    clearSavedClipsOnly();
    clipBufferRef.current.clearAll();
    prevBatteryRef.current = null;
    lastBatteryAlertMsRef.current = 0;
    setLullabyModalOpen(false);
    setLullabyError(null);
    setRemoteMonitorOpen(false);
    setRemoteSettingsError(null);
    setZoom(1);
    setAudioMuted(true);
    setNightstandOpen(false);
    setNightstandWoken(false);
    setPipActive(false);
    setTalkError(null);
    setTalkNotice(null);
    setDisplayMenuOpen(false);
    setRoiModeEnabled(false);
    setRoiPolygons([]);
    setCurrentRoiPoints([]);
    initializedRoiFromMonitorRef.current = false;
    lastSyncedRoiRef.current = '';
    lastMonitorDetectionEnabledRef.current = null;
    lastMonitorHeatmapEnabledRef.current = null;
    setLastPersonSeenAt(null);
    currentBitmapRef.current?.close();
    currentBitmapRef.current = null;
    setCurrentBitmap(null);
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    }
    setIsFullscreen(false);
  };

  if (!token) {
    return (
      <div className="max-w-md mx-auto py-6 space-y-5">
        <button
          type="button"
          onClick={onBackToMonitor}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#566885] hover:text-[#1D2B44] cursor-pointer min-h-[40px]"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Phone Monitor
        </button>

        <div className="rounded-[32px] bg-white border border-[#DCEAF8] shadow-[0_14px_36px_-12px_rgba(30,74,122,0.1)] p-6 sm:p-8 space-y-6">
          <div className="flex items-start gap-3.5">
            <img
              src={withAppBase('icon.svg?v=3')}
              alt=""
              width={44}
              height={44}
              className="w-11 h-11 rounded-2xl shrink-0 shadow-[0_6px_16px_-4px_rgba(73,160,232,0.34)]"
            />
            <div>
              <h1 className="font-display text-xl font-extrabold tracking-tight text-[#1D2B44]">
                Pair Companion Viewer
              </h1>
              <p className="text-xs sm:text-sm text-[#566885] mt-0.5">
                Enter the 6-digit code shown on your camera phone, or scan its QR code.
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void handlePairSubmit(e)} className="space-y-4">
            <div>
              <label
                htmlFor="pair-code-input"
                className="block text-xs font-semibold text-[#1D2B44] mb-2"
              >
                6-digit pairing code
              </label>
              <input
                id="pair-code-input"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                autoComplete="one-time-code"
                placeholder="000000"
                value={codeInput}
                onChange={(e) => setCodeInput(normalizePairingCode(e.target.value))}
                className="w-full h-14 px-4 rounded-2xl bg-[#F6FAFF] border border-[#D5E6F8] text-2xl font-mono-tabular tracking-[0.28em] text-center text-[#3B91DB] font-bold placeholder:text-[#B9CAE0] focus:outline-none focus:border-[#49A0E8]"
              />
            </div>

            {pairStatusNote && (
              <p
                role="status"
                className="text-xs text-[#184C78] bg-[#E5F3FF] border border-[#BBE0FC] rounded-2xl p-3"
              >
                {pairStatusNote}
              </p>
            )}

            {pairError && (
              <p
                role="alert"
                className="text-xs text-[#9C2F35] bg-[#FFF2F2] border border-[#F5C5C7] rounded-2xl p-3"
              >
                {pairError}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <button
                type="submit"
                disabled={pairBusy}
                className="min-h-[48px] px-5 py-3 rounded-full bg-[#49A0E8] hover:bg-[#368CD6] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shadow-[0_8px_20px_-6px_rgba(73,160,232,0.5)]"
              >
                <ShieldCheck className="w-4 h-4" />
                {pairBusy ? 'Pairing…' : 'Pair device'}
              </button>

              <button
                type="button"
                disabled={pairBusy}
                onClick={() => setScannerOpen(true)}
                className="min-h-[48px] px-5 py-3 rounded-full bg-[#FFF1E6] hover:bg-[#FFE6D4] border border-[#F5D3BA] text-[#7A4414] font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                <QrCode className="w-4 h-4" />
                Scan QR code
              </button>
            </div>
          </form>

          {savedBookmark && (
            <div
              data-testid="remembered-camera-card"
              className="rounded-2xl bg-[#EAF4FF] border border-[#C6E1FB] p-3.5 flex items-center justify-between gap-2.5"
            >
              <button
                type="button"
                disabled={pairBusy}
                onClick={() => {
                  setCodeInput(savedBookmark.code);
                  void startPairingWithCode(savedBookmark.code);
                }}
                className="flex-1 text-left min-h-[40px] flex items-center gap-2.5 cursor-pointer disabled:opacity-60"
              >
                <span className="w-8 h-8 rounded-xl bg-white text-[#1B639E] flex items-center justify-center shrink-0 shadow-xs">
                  <RefreshCw className={`w-4 h-4 ${pairBusy ? 'animate-spin' : ''}`} />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#14436B]">
                    Reconnect to last camera
                  </p>
                  <p className="text-[11px] font-mono-tabular text-[#1B639E]">
                    Code {formatCodeSpaced(savedBookmark.code)} · One-tap join
                  </p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  clearCameraBookmark();
                  setSavedBookmark(null);
                }}
                aria-label="Forget saved camera code"
                title="Forget saved camera"
                className="min-h-[38px] min-w-[38px] rounded-full text-[#566885] hover:bg-white/80 hover:text-[#1D2B44] flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <p className="text-[11px] text-[#7586A3] leading-relaxed pt-1">
            Video streams directly over WebRTC P2P. Last paired code stays saved on this device for quick reconnect.
          </p>
        </div>

        {/* In-browser QR Scanner Modal */}
        {scannerOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="qr-scanner-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#1D2B44]/55 backdrop-blur-xs p-4"
          >
            <div className="w-full max-w-sm rounded-[30px] bg-white border border-[#DCEAF8] p-5 space-y-4 shadow-2xl">
              <div className="flex items-center justify-between gap-2">
                <h2 id="qr-scanner-title" className="font-display text-base font-bold text-[#1D2B44]">
                  Scan Monitor QR Code
                </h2>
                <button
                  type="button"
                  onClick={() => setScannerOpen(false)}
                  aria-label="Close QR scanner"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-[#566885] hover:bg-[#EAF2FC] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="relative w-full aspect-square rounded-3xl overflow-hidden bg-[#172136] border border-[#D5E6F8]">
                <video
                  ref={scanVideoRef}
                  playsInline
                  muted
                  autoPlay
                  className="w-full h-full object-cover"
                />
                <canvas ref={scanCanvasRef} className="hidden" />
                <div className="pointer-events-none absolute inset-8 rounded-3xl border-2 border-[#7AC4FF]/85" />
              </div>

              {scannerError ? (
                <p role="alert" className="text-xs text-[#9C2F35] bg-[#FFF2F2] border border-[#F5C5C7] rounded-2xl p-2.5">
                  {scannerError}
                </p>
              ) : (
                <p className="text-xs text-[#566885] text-center">
                  Point your camera at the QR code on the Companion tab of your monitor phone.
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }


  const torchDisabled = !status?.cameraRunning || !status?.torchSupported || torchBusy;

  const activeWebRtcStream =
    transportKind === 'webrtc' && status?.cameraRunning ? remoteStream : null;
  const activeRelayBitmap = transportKind === 'relay' ? currentBitmap : null;
  const hasStreamMedia = Boolean(
    (activeWebRtcStream && (frameMeta?.width ?? 0) > 0) ||
      (activeRelayBitmap && (frameMeta?.width ?? 0) > 0),
  );
  const canListenAudio =
    transportKind === 'webrtc' &&
    Boolean(status?.cameraRunning) &&
    status?.settings.audioEnabled !== false &&
    status?.audioSupported !== false;
  const audioDisabledTitle =
    transportKind === 'relay'
      ? 'Live audio requires direct WebRTC P2P link'
      : status?.settings.audioEnabled === false
        ? 'Nursery audio turned off on camera phone'
        : status?.audioSupported === false
          ? 'Camera phone has no active microphone'
          : 'Camera in standby';
  const soundLevel = frameMeta?.soundLevel ?? status?.soundLevel ?? 0;
  const rawMotionLevel = frameMeta?.motionLevel ?? 0;
  const activeRoiPolygons = roiPolygons.filter((p) => p.length >= 3);
  const isRoiFilterActive = activeRoiPolygons.length > 0;

  const rawDetections = showBoxes ? (frameMeta?.detections ?? []) : [];
  const displayedDetections =
    isRoiFilterActive && frameMeta && frameMeta.width > 0 && frameMeta.height > 0
      ? filterDetectionsByRoi(rawDetections, activeRoiPolygons, frameMeta.width, frameMeta.height)
      : rawDetections;

  const rawHeatmap = showHeatmap ? (frameMeta?.motionHeatmap ?? null) : null;
  const displayedHeatmap =
    isRoiFilterActive && rawHeatmap ? filterHeatmapByRoi(rawHeatmap, activeRoiPolygons) : rawHeatmap;

  const effectiveRoiMotionLevel = isRoiFilterActive
    ? computeRoiMotionLevel(frameMeta?.motionHeatmap, activeRoiPolygons, 0)
    : rawMotionLevel;
  const motionLevel = isRoiFilterActive ? effectiveRoiMotionLevel : rawMotionLevel;
  const nurseryAudioActive = status?.settings.audioEnabled !== false;
  const nurseryActivity = summarizeNurseryActivity({
    cameraRunning: Boolean(status?.cameraRunning),
    motionLevel,
    soundLevel,
    soundEnabled: nurseryAudioActive,
  });
  const personSeenText = formatRelativeSeenTime(
    lastPersonSeenAt,
    relativeTick,
    Boolean(status?.cameraRunning && displayedDetections.length > 0),
  );
  const linkLabel =
    linkHealth === 'reconnecting'
      ? !isBrowserOnline
        ? 'Network offline'
        : 'Reconnecting…'
      : linkHealth === 'disconnected'
        ? 'Offline'
        : transportKind === 'webrtc'
          ? 'Direct WebRTC'
          : 'Connecting…';

  const voxGate = computeVoxGateState({
    voxEnabled: voxSettings.enabled,
    audioMuted,
    canListenAudio,
    soundLevel,
    threshold: voxSettings.threshold,
    hangUntilMs: voxHangUntilRef.current,
    nowMs: Math.max(voxNowTick, relativeTick, Date.now()),
  });
  voxHangUntilRef.current = voxGate.nextHangUntilMs;
  const effectiveAudioMuted = voxGate.effectiveAudioMuted;

  const sleepSummary = computeSleepSummary(sleepSession, relativeTick);
  const pipSupported =
    typeof document !== 'undefined' && Boolean(document.pictureInPictureEnabled);

  const handleTogglePip = async () => {
    if (!pipActionRef.current) return;
    await pipActionRef.current();
  };

  const handleToggleVox = () => {
    setVoxSettings((prev) => {
      const next = { ...prev, enabled: !prev.enabled };
      saveVoxSettings(next);
      return next;
    });
    if (audioMuted && canListenAudio) {
      setAudioMuted(false);
    }
  };

  const handleChangeVoxThreshold = (nextThresh: number) => {
    setVoxSettings((prev) => {
      const next = { ...prev, threshold: clampVoxThreshold(nextThresh) };
      saveVoxSettings(next);
      return next;
    });
  };

  const openNightstand = () => {
    setDisplayMenuOpen(false);
    setNightstandWoken(false);
    setNightstandWakeReason(null);
    setNightstandOpen(true);
  };

  const nightstandOverlayElement = (
    <NightstandOverlay
      open={nightstandOpen}
      woken={nightstandWoken}
      wakeReason={nightstandWakeReason}
      cameraRunning={Boolean(status?.cameraRunning)}
      activityLabel={nurseryActivity.label}
      quietSleepMs={sleepSummary.quietSleepMs}
      soundLevel={soundLevel}
      motionLevel={motionLevel}
      canListenAudio={canListenAudio}
      audioMuted={audioMuted}
      voxEnabled={voxSettings.enabled}
      voxGateOpen={voxGate.gateOpen}
      voxThreshold={voxSettings.threshold}
      autoWakeEnabled={autoWakeEnabled}
      canPushToTalk={canPushToTalk}
      talking={talking}
      lullabyPlaying={Boolean(status?.lullaby?.playing)}
      onToggleAudioMuted={() => setAudioMuted((v) => !v)}
      onToggleVox={handleToggleVox}
      onChangeVoxThreshold={handleChangeVoxThreshold}
      onToggleAutoWake={() => setAutoWakeEnabled((v) => !v)}
      onToggleTalk={toggleTalk}
      onOpenLullaby={() => {
        setLullabyError(null);
        setLullabyModalOpen(true);
      }}
      onPeekLive={() => {
        setNightstandWakeReason('Manual live preview');
        setNightstandWoken(true);
      }}
      onDimNow={() => {
        if (nightstandWakeTimerRef.current !== null) {
          window.clearTimeout(nightstandWakeTimerRef.current);
          nightstandWakeTimerRef.current = null;
        }
        setNightstandWoken(false);
        setNightstandWakeReason(null);
      }}
      onClose={() => {
        if (nightstandWakeTimerRef.current !== null) {
          window.clearTimeout(nightstandWakeTimerRef.current);
          nightstandWakeTimerRef.current = null;
        }
        setNightstandOpen(false);
        setNightstandWoken(false);
      }}
    />
  );

  const renderDisplayPopover = (darkSurface: boolean) => (
    <div
      role="dialog"
      aria-label="Display and stream options"
      className={
        darkSurface
          ? 'w-72 rounded-3xl bg-[#162035]/92 backdrop-blur-xl border border-white/15 p-4 shadow-2xl text-white space-y-3'
          : 'w-72 sm:w-80 rounded-[28px] bg-white border border-[#DCEAF8] p-4 shadow-[0_16px_36px_-10px_rgba(30,74,122,0.16)] text-[#1D2B44] space-y-3.5'
      }
    >
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className={darkSurface ? 'text-white/75 font-medium' : 'text-[#566885] font-semibold'}>
            Zoom
          </span>
          <span className={darkSurface ? 'text-white/55 font-mono-tabular' : 'text-[#7586A3] font-mono-tabular'}>
            {zoom}x
          </span>
        </div>
        <div
          className={`grid grid-cols-3 gap-1 p-1 rounded-full ${
            darkSurface ? 'bg-white/10' : 'bg-[#EAF2FC]'
          }`}
        >
          {[1, 1.5, 2].map((preset) => {
            const active = zoom === preset;
            return (
              <button
                key={preset}
                type="button"
                aria-pressed={active}
                onClick={() => setZoom(preset)}
                className={`min-h-[38px] rounded-full text-xs font-mono-tabular font-semibold transition-colors cursor-pointer ${
                  active
                    ? darkSurface
                      ? 'bg-[#7AC4FF] text-[#11192B]'
                      : 'bg-white text-[#1D2B44] shadow-xs'
                    : darkSurface
                      ? 'text-white/70 hover:text-white'
                      : 'text-[#566885] hover:text-[#1D2B44]'
                }`}
              >
                {preset}x
              </button>
            );
          })}
        </div>
      </div>

      <div className={`pt-2.5 border-t space-y-1 ${darkSurface ? 'border-white/10' : 'border-[#EDF3FA]'}`}>
        <button
          type="button"
          role="switch"
          aria-checked={showHeatmap}
          onClick={() => {
            const next = !showHeatmap;
            setShowHeatmap(next);
            lastMonitorHeatmapEnabledRef.current = next;
            void sendRemoteSettingsPatch({ motionHeatmapEnabled: next });
          }}
          className={`w-full min-h-[44px] px-3 rounded-2xl flex items-center justify-between text-xs font-medium transition-colors cursor-pointer ${
            darkSurface ? 'hover:bg-white/10 text-white' : 'hover:bg-[#F6FAFF] text-[#1D2B44]'
          }`}
        >
          <span className="flex items-center gap-2">
            <Activity className={`w-3.5 h-3.5 ${darkSurface ? 'text-purple-300' : 'text-[#866BD1]'}`} />
            <span>Motion heat map</span>
          </span>
          <span
            className={`font-semibold ${
              showHeatmap
                ? darkSurface
                  ? 'text-purple-300'
                  : 'text-[#523B91]'
                : darkSurface
                  ? 'text-white/40'
                  : 'text-[#91A1BA]'
            }`}
          >
            {showHeatmap ? 'On' : 'Off'}
          </span>
        </button>

        <button
          type="button"
          role="switch"
          aria-checked={showBoxes}
          onClick={() => {
            const next = !showBoxes;
            setShowBoxes(next);
            lastMonitorDetectionEnabledRef.current = next;
            void sendRemoteSettingsPatch({ detectionEnabled: next });
          }}
          className={`w-full min-h-[44px] px-3 rounded-2xl flex items-center justify-between text-xs font-medium transition-colors cursor-pointer ${
            darkSurface ? 'hover:bg-white/10 text-white' : 'hover:bg-[#F6FAFF] text-[#1D2B44]'
          }`}
        >
          <span className="flex items-center gap-2">
            <Scan className={`w-3.5 h-3.5 ${darkSurface ? 'text-[#7AC4FF]' : 'text-[#49A0E8]'}`} />
            <span>Person boxes</span>
          </span>
          <span
            className={`font-semibold ${
              showBoxes
                ? darkSurface
                  ? 'text-[#7AC4FF]'
                  : 'text-[#1B639E]'
                : darkSurface
                  ? 'text-white/40'
                  : 'text-[#91A1BA]'
            }`}
          >
            {showBoxes ? 'On' : 'Off'}
          </span>
        </button>

        <button
          type="button"
          role="switch"
          aria-checked={showLabels}
          disabled={!showBoxes}
          onClick={() => setShowLabels((v) => !v)}
          className={`w-full min-h-[44px] px-3 rounded-2xl flex items-center justify-between text-xs font-medium transition-colors ${
            !showBoxes
              ? darkSurface
                ? 'text-white/30 cursor-not-allowed'
                : 'text-[#91A1BA] cursor-not-allowed'
              : darkSurface
                ? 'hover:bg-white/10 text-white cursor-pointer'
                : 'hover:bg-[#F6FAFF] text-[#1D2B44] cursor-pointer'
          }`}
        >
          <span className="flex items-center gap-2">
            {showLabels ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>Confidence labels</span>
          </span>
          <span className="font-semibold">{showLabels && showBoxes ? 'On' : 'Off'}</span>
        </button>

        <button
          type="button"
          role="switch"
          aria-checked={roiModeEnabled}
          onClick={() => {
            handleToggleRoiDrawing();
            setDisplayMenuOpen(false);
          }}
          className={`w-full min-h-[44px] px-3 rounded-2xl flex items-center justify-between text-xs font-medium transition-colors cursor-pointer ${
            darkSurface ? 'hover:bg-white/10 text-white' : 'hover:bg-[#F6FAFF] text-[#1D2B44]'
          }`}
        >
          <span className="flex items-center gap-2">
            <Pentagon className={`w-3.5 h-3.5 ${darkSurface ? 'text-[#7AC4FF]' : 'text-[#49A0E8]'}`} />
            <span>Draw detection zones</span>
          </span>
          <span
            className={`font-semibold ${
              roiModeEnabled || activeRoiPolygons.length > 0
                ? darkSurface
                  ? 'text-[#7AC4FF]'
                  : 'text-[#1B639E]'
                : darkSurface
                  ? 'text-white/40'
                  : 'text-[#91A1BA]'
            }`}
          >
            {roiModeEnabled
              ? 'Drawing'
              : activeRoiPolygons.length > 0
                ? `${activeRoiPolygons.length} active`
                : 'Off'}
          </span>
        </button>

        <button
          type="button"
          role="switch"
          aria-checked={voxSettings.enabled}
          onClick={handleToggleVox}
          className={`w-full min-h-[44px] px-3 rounded-2xl flex items-center justify-between text-xs font-medium transition-colors cursor-pointer ${
            darkSurface ? 'hover:bg-white/10 text-white' : 'hover:bg-[#F6FAFF] text-[#1D2B44]'
          }`}
        >
          <span className="flex items-center gap-2">
            <Volume2 className={`w-3.5 h-3.5 ${darkSurface ? 'text-[#6AD1AC]' : 'text-[#38AC84]'}`} />
            <span>VOX squelch</span>
          </span>
          <span
            className={`font-semibold ${
              voxSettings.enabled
                ? darkSurface
                  ? 'text-[#6AD1AC]'
                  : 'text-[#1D6B51]'
                : darkSurface
                  ? 'text-white/40'
                  : 'text-[#91A1BA]'
            }`}
          >
            {voxSettings.enabled ? `>${voxSettings.threshold}%` : 'Off'}
          </span>
        </button>

        <button
          type="button"
          role="switch"
          aria-checked={showStreamStats}
          onClick={() => setShowStreamStats((v) => !v)}
          className={`w-full min-h-[44px] px-3 rounded-2xl flex items-center justify-between text-xs font-medium transition-colors cursor-pointer ${
            darkSurface ? 'hover:bg-white/10 text-white' : 'hover:bg-[#F6FAFF] text-[#1D2B44]'
          }`}
        >
          <span className="flex items-center gap-2">
            <Gauge className="w-3.5 h-3.5 opacity-70" />
            <span>Stream stats</span>
          </span>
          <span
            className={`font-semibold ${
              showStreamStats
                ? darkSurface
                  ? 'text-[#7AC4FF]'
                  : 'text-[#1B639E]'
                : darkSurface
                  ? 'text-white/40'
                  : 'text-[#91A1BA]'
            }`}
          >
            {showStreamStats ? 'Shown' : 'Hidden'}
          </span>
        </button>
      </div>

      <div className={`pt-2 border-t ${darkSurface ? 'border-white/10' : 'border-[#EDF3FA]'}`}>
        <button
          type="button"
          onClick={() => void handleSnapshot()}
          disabled={!hasStreamMedia}
          className={`w-full min-h-[44px] px-4 rounded-full text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
            !hasStreamMedia
              ? darkSurface
                ? 'bg-white/5 text-white/30 cursor-not-allowed'
                : 'bg-[#F0F5FB] text-[#9AA9C0] cursor-not-allowed'
              : snapshotSaved
                ? darkSurface
                  ? 'bg-[#49A0E8]/35 text-[#B4DEFF] cursor-pointer'
                  : 'bg-[#E5F3FF] border border-[#BBE0FC] text-[#184C78] cursor-pointer'
                : darkSurface
                  ? 'bg-white/10 hover:bg-white/15 text-white cursor-pointer'
                  : 'bg-[#EAF2FC] hover:bg-[#DCEAF9] text-[#1D2B44] cursor-pointer'
          }`}
        >
          {snapshotSaved ? <Check className="w-3.5 h-3.5" /> : <Camera className="w-3.5 h-3.5" />}
          <span>{snapshotSaved ? 'Snapshot saved' : 'Save snapshot'}</span>
        </button>
      </div>
    </div>
  );

  const handleAddRoiPoint = (pt: { x: number; y: number }) => {
    setCurrentRoiPoints((prev) => {
      if (prev.length >= 8) return prev;
      const next = [...prev, pt];
      if (next.length >= 3) {
        const first = next[0];
        const dx = pt.x - first.x;
        const dy = pt.y - first.y;
        if (Math.hypot(dx, dy) < 0.08 && next.length >= 4) {
          const completed = next.slice(0, -1);
          setRoiPolygons((polyPrev) => {
            if (polyPrev.length >= 5) return polyPrev;
            return [...polyPrev, completed];
          });
          return [];
        }
      }
      return next;
    });
  };

  const handleCloseCurrentRoi = () => {
    if (currentRoiPoints.length < 3) return;
    const pendingPoly = currentRoiPoints;
    setRoiPolygons((polyPrev) =>
      polyPrev.length >= 5 ? polyPrev : [...polyPrev, pendingPoly],
    );
    setCurrentRoiPoints([]);
  };

  const handleUndoRoiPoint = () => {
    setCurrentRoiPoints((prev) => prev.slice(0, -1));
  };

  const handleRemoveRoiZone = (index: number) => {
    setRoiPolygons((prev) => prev.filter((_, i) => i !== index));
  };

  const handleResetRoi = () => {
    setRoiPolygons([]);
    setCurrentRoiPoints([]);
  };

  const handleDoneRoi = () => {
    if (currentRoiPoints.length >= 3) {
      const pendingPoly = currentRoiPoints;
      setRoiPolygons((polyPrev) =>
        polyPrev.length >= 5 ? polyPrev : [...polyPrev, pendingPoly],
      );
    }
    setRoiModeEnabled(false);
    setCurrentRoiPoints([]);
  };

  const handleToggleRoiDrawing = () => {
    if (roiModeEnabled) {
      handleDoneRoi();
    } else {
      setRoiModeEnabled(true);
      setCurrentRoiPoints([]);
    }
  };

  const renderRoiDrawingBanner = (fullscreenLayout: boolean) => (
    <div
      onClick={(e) => e.stopPropagation()}
      className={
        fullscreenLayout
          ? 'fixed top-16 left-1/2 -translate-x-1/2 z-50 w-[min(92vw,680px)] flex flex-col gap-2 bg-[#162035]/92 backdrop-blur-xl border border-white/20 px-4 py-2.5 rounded-2xl text-xs text-white shadow-2xl'
          : 'absolute top-3 left-3 right-3 z-30 flex flex-col gap-2 bg-[#162035]/92 backdrop-blur-md border border-white/20 px-4 py-2.5 rounded-2xl text-xs text-white shadow-xl'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Pentagon className="w-4 h-4 text-[#7AC4FF]" />
          <span className="font-semibold">
            Draw Detection Zones ({activeRoiPolygons.length}/5 zones)
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {currentRoiPoints.length >= 3 && (
            <button
              type="button"
              onClick={handleCloseCurrentRoi}
              className="px-3 py-1.5 rounded-full bg-[#49A0E8] hover:bg-[#368CD6] text-white font-semibold transition-colors cursor-pointer"
            >
              Close zone
            </button>
          )}
          {currentRoiPoints.length > 0 && (
            <button
              type="button"
              onClick={handleUndoRoiPoint}
              className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white font-semibold transition-colors cursor-pointer"
            >
              Undo point
            </button>
          )}
          <button
            type="button"
            onClick={handleResetRoi}
            className="px-3 py-1.5 rounded-full bg-red-500/20 hover:bg-red-500/30 text-red-200 font-semibold transition-colors cursor-pointer flex items-center gap-1"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
          <button
            type="button"
            onClick={handleDoneRoi}
            className="px-3.5 py-1.5 rounded-full bg-[#49A0E8] hover:bg-[#368CD6] text-white font-bold transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>

      {activeRoiPolygons.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/10">
          <span className="text-[11px] text-white/65 mr-1">Active zones:</span>
          {roiPolygons.map((poly, idx) =>
            poly.length >= 3 ? (
              <button
                key={`zone-chip-${idx}`}
                type="button"
                onClick={() => handleRemoveRoiZone(idx)}
                title={`Remove Zone ${idx + 1}`}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 hover:bg-red-500/25 text-[11px] font-semibold text-white hover:text-red-100 transition-colors cursor-pointer"
              >
                <span>Zone {idx + 1}</span>
                <X className="w-3 h-3" />
              </button>
            ) : null,
          )}
        </div>
      )}
    </div>
  );

  if (isFullscreen) {
    return (
      <div
        ref={viewerContainerRef}
        data-testid="fullscreen-viewer"
        onMouseMove={bumpFullscreenHud}
        onTouchStart={bumpFullscreenHud}
        onClick={bumpFullscreenHud}
        className="fixed inset-0 z-50 bg-[#11192B] flex items-center justify-center overflow-hidden select-none"
      >
        <CanvasPreview
          videoStream={activeWebRtcStream}
          sourceElement={activeRelayBitmap}
          liveOverlayRef={activeWebRtcStream ? viewerOverlayRef : undefined}
          captureActionRef={captureActionRef}
          frameCaptureRef={frameCaptureRef}
          pipActionRef={pipActionRef}
          onPipStateChange={setPipActive}
          sourceWidth={frameMeta?.width ?? 0}
          sourceHeight={frameMeta?.height ?? 0}
          detections={displayedDetections}
          motionHeatmap={displayedHeatmap}
          showLabels={showLabels}
          zoom={zoom}
          audioMuted={effectiveAudioMuted}
          renderRevision={renderRevision}
          roiModeEnabled={roiModeEnabled}
          roiPolygons={roiPolygons}
          currentRoiPoints={currentRoiPoints}
          onAddRoiPoint={handleAddRoiPoint}
          onResetRoi={handleResetRoi}
          onUndoRoiPoint={handleUndoRoiPoint}
          fullViewport
          emptyTitle={status?.cameraRunning ? 'Waiting for first frame…' : 'Camera in standby'}
          emptySubtitle={
            status?.cameraRunning
              ? 'Connected directly to monitor. Receiving stream.'
              : 'Tap Start monitor on the camera phone to begin streaming.'
          }
          data-testid="companion-canvas"
        />

        {roiModeEnabled && renderRoiDrawingBanner(true)}

        {/* Subtle top-left parent-friendly live status HUD */}
        <div
          className={`fixed top-4 left-4 z-50 flex items-center gap-2 rounded-full bg-[#162035]/82 backdrop-blur-xl border border-white/15 px-4 py-2 text-xs text-white transition-opacity duration-200 ${
            hudVisible || displayMenuOpen || roiModeEnabled || linkHealth !== 'connected'
              ? 'opacity-100'
              : 'opacity-0 pointer-events-none'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              linkHealth === 'reconnecting'
                ? 'bg-[#F4B860] animate-pulse'
                : linkHealth === 'disconnected'
                  ? 'bg-[#E06469]'
                  : nurseryActivity.tone === 'active'
                    ? 'bg-[#F4B860]'
                    : status?.cameraRunning
                      ? 'bg-[#7AC4FF]'
                      : 'bg-slate-400'
            }`}
            aria-hidden="true"
          />
          <span className="font-semibold">
            {linkHealth === 'reconnecting'
              ? 'Reconnecting…'
              : linkHealth === 'disconnected'
                ? 'Offline'
                : nurseryActivity.label}
          </span>
          {linkHealth !== 'connected' && (
            <button
              type="button"
              onClick={triggerManualReconnect}
              disabled={pairBusy}
              className="ml-1 px-2.5 py-0.5 rounded-full bg-[#49A0E8] hover:bg-[#368CD6] text-white font-semibold cursor-pointer disabled:opacity-60 flex items-center gap-1"
            >
              <RefreshCw className={`w-3 h-3 ${pairBusy ? 'animate-spin' : ''}`} />
              <span>Reconnect</span>
            </button>
          )}
          {linkHealth === 'connected' && personSeenText && (
            <>
              <span className="text-white/40" aria-hidden="true">·</span>
              <span className="text-white/80">{personSeenText}</span>
            </>
          )}
          {linkHealth === 'connected' && showStreamStats && (
            <>
              <span className="text-white/40" aria-hidden="true">·</span>
              <span className="font-mono-tabular text-white/75">
                {frameMeta?.videoFps ?? status?.videoFps ?? 0} fps
              </span>
            </>
          )}
          {linkHealth === 'connected' && status?.battery?.supported && (
            <>
              <span className="text-white/40" aria-hidden="true">·</span>
              <span
                className={`inline-flex items-center gap-1 font-mono-tabular ${
                  !status.battery.charging && status.battery.level <= 20
                    ? 'text-[#F89E9E] font-bold'
                    : 'text-white/80'
                }`}
              >
                {status.battery.charging ? (
                  <BatteryCharging className="w-3.5 h-3.5 text-[#66D1A9]" />
                ) : status.battery.level <= 20 ? (
                  <BatteryLow className="w-3.5 h-3.5 text-[#F89E9E]" />
                ) : (
                  <BatteryMedium className="w-3.5 h-3.5 text-white/75" />
                )}
                <span>{status.battery.level}%</span>
              </span>
            </>
          )}
        </div>

        {/* Streamlined floating bottom bedside controls + Display popover */}
        <div
          ref={fsDisplayMenuRef}
          className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-50 flex flex-col items-center gap-2.5 transition-opacity duration-200 ${
            hudVisible || displayMenuOpen || roiModeEnabled ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          {displayMenuOpen && renderDisplayPopover(true)}

          <div
            role="toolbar"
            aria-label="Fullscreen viewer controls"
            className="flex items-center gap-1 p-1.5 rounded-full bg-[#162035]/88 backdrop-blur-xl border border-white/15 shadow-2xl"
          >
            <button
              type="button"
              onClick={() => setAudioMuted((v) => !v)}
              disabled={!canListenAudio}
              aria-pressed={!audioMuted && canListenAudio}
              aria-label={audioMuted ? 'Unmute nursery audio' : 'Mute nursery audio'}
              title={!canListenAudio ? audioDisabledTitle : audioMuted ? 'Unmute audio' : 'Mute audio'}
              className={`min-w-[44px] h-10 px-3 rounded-full flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                !canListenAudio
                  ? 'text-white/25 cursor-not-allowed'
                  : !audioMuted
                    ? 'bg-[#49A0E8]/35 text-[#B4DEFF] border border-[#7AC4FF]/45 cursor-pointer'
                    : 'text-white/80 hover:text-white hover:bg-white/10 cursor-pointer'
              }`}
            >
              {audioMuted || !canListenAudio ? (
                <VolumeX className="w-4 h-4 shrink-0" />
              ) : (
                <Volume2 className="w-4 h-4 shrink-0" />
              )}
              <span className="hidden sm:inline">{audioMuted ? 'Listen' : 'Sound on'}</span>
            </button>

            <button
              type="button"
              disabled={!canPushToTalk}
              aria-pressed={talking}
              aria-label={talking ? 'Stop talking to nursery' : 'Tap to talk to nursery'}
              title={
                !canPushToTalk
                  ? 'Push-to-talk requires direct WebRTC link'
                  : talking
                    ? 'Tap to stop talking'
                    : 'Tap to talk to the monitor phone'
              }
              onClick={toggleTalk}
              className={`min-w-[44px] h-10 px-3 rounded-full flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap select-none ${
                !canPushToTalk
                  ? 'text-white/25 cursor-not-allowed'
                  : talking
                    ? 'bg-[#7AC4FF] text-[#11192B] border border-[#B4DEFF] cursor-pointer'
                    : 'text-white/85 hover:text-white hover:bg-white/10 cursor-pointer'
              }`}
            >
              <Mic className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">
                {talkStage === 'connecting' ? 'Starting…' : talking ? 'Speaking…' : 'Tap to talk'}
              </span>
            </button>

            <button
              type="button"
              onClick={toggleAlertsWithNotifications}
              aria-pressed={alertsEnabled}
              aria-label={alertsEnabled ? 'Turn alerts off' : 'Turn alerts on'}
              title={alertsEnabled ? 'Alerts on' : 'Alerts off'}
              className={`min-w-[44px] h-10 px-3 rounded-full flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                alertsEnabled
                  ? 'bg-[#F4B860]/30 text-[#FCDCA4] border border-[#F4B860]/45'
                  : 'text-white/75 hover:text-white hover:bg-white/10'
              }`}
            >
              {alertsEnabled ? <Bell className="w-4 h-4 shrink-0" /> : <BellOff className="w-4 h-4 shrink-0" />}
              <span className="hidden sm:inline">{alertsEnabled ? 'Alerts on' : 'Alerts'}</span>
            </button>

            <button
              type="button"
              onClick={openNightstand}
              aria-label="Open Nightstand dimmed mode"
              title="Nightstand bedside mode"
              className="min-w-[44px] h-10 px-3 rounded-full flex items-center justify-center gap-1.5 text-xs font-semibold text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Moon className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Night</span>
            </button>

            <button
              type="button"
              onClick={() => void handleTorchToggle()}
              disabled={torchDisabled}
              aria-pressed={Boolean(status?.torchOn)}
              aria-label={status?.torchOn ? 'Turn flashlight off' : 'Turn flashlight on'}
              title={
                !status?.cameraRunning
                  ? 'Camera in standby'
                  : !status?.torchSupported
                    ? 'Flashlight unsupported'
                    : status?.torchOn
                      ? 'Flashlight on'
                      : 'Flashlight off'
              }
              className={`min-w-[44px] h-10 px-3 rounded-full flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                torchDisabled
                  ? 'text-white/25 cursor-not-allowed'
                  : status?.torchOn
                    ? 'bg-[#F4B860]/35 text-[#FCDCA4] border border-[#F4B860]/50 cursor-pointer'
                    : 'text-white/80 hover:text-white hover:bg-white/10 cursor-pointer'
              }`}
            >
              <Flashlight className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">{status?.torchOn ? 'Light on' : 'Light'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setDisplayMenuOpen(false);
                handleToggleRoiDrawing();
              }}
              aria-pressed={roiModeEnabled}
              aria-label={roiModeEnabled ? 'Stop drawing detection zones' : 'Draw or edit detection zones'}
              title={roiModeEnabled ? 'Finish drawing zones' : 'Draw or edit detection zones'}
              className={`min-w-[44px] h-10 px-3 rounded-full flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                roiModeEnabled
                  ? 'bg-[#49A0E8]/35 text-[#B4DEFF] border border-[#7AC4FF]/45'
                  : activeRoiPolygons.length > 0
                    ? 'bg-white/12 text-[#B4DEFF] hover:bg-white/18'
                    : 'text-white/80 hover:text-white hover:bg-white/10'
              }`}
            >
              <Pentagon className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">
                {roiModeEnabled ? 'Drawing' : 'Zones'}
              </span>
              {activeRoiPolygons.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#49A0E8]/35 text-[#B4DEFF] font-bold text-[10px]">
                  {activeRoiPolygons.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setDisplayMenuOpen((v) => !v)}
              aria-expanded={displayMenuOpen}
              aria-haspopup="dialog"
              aria-label="Display and stream options"
              className={`min-w-[44px] h-10 px-3 rounded-full flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                displayMenuOpen || zoom > 1
                  ? 'bg-[#49A0E8]/35 text-[#B4DEFF] border border-[#7AC4FF]/45'
                  : 'text-white/80 hover:text-white hover:bg-white/10'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">{zoom > 1 ? `Display · ${zoom}x` : 'Display'}</span>
            </button>

            <div className="w-px h-5 bg-white/15 mx-0.5" aria-hidden="true" />

            <button
              type="button"
              onClick={() => {
                setDisplayMenuOpen(false);
                void toggleFullscreen();
              }}
              aria-label="Exit full screen"
              title="Exit full screen"
              className="min-w-[44px] h-10 px-3 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
            >
              <Minimize2 className="w-4 h-4" />
            </button>
          </div>
        </div>
        {nightstandOverlayElement}
      </div>
    );
  }

  const activityToneText =
    nurseryActivity.tone === 'active'
      ? 'text-[#9A531C]'
      : nurseryActivity.tone === 'stirring'
        ? 'text-[#1B639E]'
        : nurseryActivity.tone === 'quiet'
          ? 'text-[#165941]'
          : 'text-[#566885]';
  const activityDotColor =
    nurseryActivity.tone === 'active'
      ? 'bg-[#E58A3C]'
      : nurseryActivity.tone === 'stirring'
        ? 'bg-[#49A0E8]'
        : nurseryActivity.tone === 'quiet'
          ? 'bg-[#38AC84]'
          : 'bg-[#9AA9C0]';

  const soundFillRatio = status?.cameraRunning && nurseryAudioActive ? Math.min(1, Math.max(0, soundLevel / 100)) : 0;
  const motionFillRatio = status?.cameraRunning ? Math.min(1, Math.max(0, motionLevel / 100)) : 0;

  return (
    <div ref={viewerContainerRef} className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
      {/* Left column: Nursery Viewfinder + Overlaid Controls + Action Bar */}
      <div className="lg:col-span-7 space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-[26px] font-extrabold tracking-tight text-[#1D2B44]">
              Companion Live View
            </h1>
            <p className="text-xs sm:text-sm text-[#566885] mt-0.5">
              <span className={`font-semibold ${activityToneText}`}>{nurseryActivity.label}</span>
              <span aria-hidden="true" className="mx-1.5 text-[#C7D7EC]">·</span>
              <span>{linkLabel}</span>
              {personSeenText && (
                <>
                  <span aria-hidden="true" className="mx-1.5 text-[#C7D7EC]">·</span>
                  <span className="text-[#1D2B44] font-semibold tabular-nums">{personSeenText}</span>
                </>
              )}
            </p>
          </div>
          <div className="shrink-0 flex items-center gap-3 text-xs font-mono-tabular">
            {status?.battery?.supported && (
              <span
                data-testid="viewer-battery-badge"
                title={
                  status.battery.charging
                    ? `Monitor charging (${status.battery.level}%)`
                    : `Monitor on battery (${status.battery.level}%)`
                }
                className={`inline-flex items-center gap-1 font-semibold ${
                  status.battery.charging
                    ? 'text-[#1D6B51]'
                    : status.battery.level <= 20
                      ? 'text-[#9C2F35]'
                      : 'text-[#566885]'
                }`}
              >
                {status.battery.charging ? (
                  <BatteryCharging className="w-3.5 h-3.5 text-[#38AC84]" />
                ) : status.battery.level <= 20 ? (
                  <BatteryLow className="w-3.5 h-3.5 text-[#E06469]" />
                ) : (
                  <BatteryMedium className="w-3.5 h-3.5 text-[#566885]" />
                )}
                <span>{status.battery.level}%</span>
              </span>
            )}
            {talking && (
              <span className="inline-flex items-center gap-1.5 text-[#1B639E] font-sans font-bold">
                <Mic className="w-3.5 h-3.5 animate-pulse" />
                <span>Speaking live</span>
              </span>
            )}
            <span className="flex items-center gap-1.5">
              {linkHealth === 'reconnecting' ? (
                <>
                  <span className="relative flex w-2 h-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#E58A3C] opacity-75" />
                    <span className="relative inline-flex rounded-full w-2 h-2 bg-[#E58A3C]" />
                  </span>
                  <span className="text-[#9A531C] font-bold">RECONNECTING</span>
                </>
              ) : linkHealth === 'disconnected' ? (
                <>
                  <span className="w-2 h-2 rounded-full bg-[#E06469]" />
                  <span className="text-[#9C2F35] font-bold">OFFLINE</span>
                </>
              ) : status?.cameraRunning ? (
                <>
                  <span className="relative flex w-2 h-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#49A0E8] opacity-75" />
                    <span className="relative inline-flex rounded-full w-2 h-2 bg-[#49A0E8]" />
                  </span>
                  <span className="text-[#1B639E] font-bold">LIVE</span>
                </>
              ) : (
                <>
                  <span className="w-2 h-2 rounded-full bg-[#7586A3]" />
                  <span className="text-[#7586A3]">STANDBY</span>
                </>
              )}
            </span>
          </div>
        </div>

        {(linkHealth !== 'connected' || !isBrowserOnline) && (
          <div
            role="status"
            data-testid="viewer-reconnect-banner"
            className={`rounded-3xl border px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs ${
              linkHealth === 'disconnected'
                ? 'border-[#F5C5C7] bg-[#FFF2F2] text-[#9C2F35]'
                : 'border-[#F5D3BA] bg-[#FFF1E6] text-[#7A4414]'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {linkHealth === 'disconnected' || !isBrowserOnline ? (
                <WifiOff className="w-4 h-4 shrink-0" />
              ) : (
                <Wifi className="w-4 h-4 shrink-0 animate-pulse" />
              )}
              <span className="font-semibold">
                {reconnectMessage ||
                  (!isBrowserOnline
                    ? 'Wi-Fi offline — will reconnect automatically when back online.'
                    : reconnectAttempt > 0
                      ? `Reconnecting to monitor (attempt ${reconnectAttempt}/${MAX_AUTO_RECONNECT_ATTEMPTS})…`
                      : 'Connection interrupted — restoring link…')}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={triggerManualReconnect}
                disabled={pairBusy}
                className="min-h-[38px] px-4 rounded-full bg-[#49A0E8] hover:bg-[#368CD6] text-white font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${pairBusy ? 'animate-spin' : ''}`} />
                <span>{pairBusy ? 'Reconnecting…' : 'Reconnect'}</span>
              </button>
              {linkHealth === 'disconnected' && (
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="min-h-[38px] px-4 rounded-full bg-white border border-[#DCEAF8] hover:bg-[#F3F8FF] text-[#1D2B44] font-semibold cursor-pointer whitespace-nowrap"
                >
                  New code
                </button>
              )}
            </div>
          </div>
        )}

        {activeAlert && (
          <div
            role="alert"
            className={`rounded-3xl border px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-xs ${
              activeAlert.kind === 'battery'
                ? 'border-[#F5C5C7] bg-[#FFF2F2] text-[#9C2F35]'
                : 'border-[#F5D3BA] bg-[#FFF1E6] text-[#7A4414]'
            }`}
          >
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              {activeAlert.kind === 'battery' ? (
                <BatteryLow className="w-4 h-4 text-[#C93B42] shrink-0 mt-0.5 sm:mt-0" />
              ) : (
                <Bell className="w-4 h-4 text-[#C86E2D] shrink-0 mt-0.5 sm:mt-0" />
              )}
              <div className="flex flex-col sm:flex-row sm:items-center gap-0.5 sm:gap-2.5 min-w-0">
                <span
                  className={`font-bold ${
                    activeAlert.kind === 'battery' ? 'text-[#7A1E23]' : 'text-[#61340D]'
                  }`}
                >
                  {activeAlert.label}
                </span>
                <span className="font-mono-tabular whitespace-nowrap">
                  {activeAlert.valueText} · {formatClockTime(activeAlert.timestamp)}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveAlert(null)}
              className={`shrink-0 min-h-[38px] px-4 rounded-full bg-white border font-semibold cursor-pointer whitespace-nowrap ${
                activeAlert.kind === 'battery'
                  ? 'border-[#F5C5C7] hover:bg-[#FFE6E7] text-[#9C2F35]'
                  : 'border-[#F5D3BA] hover:bg-[#FFE6D4] text-[#7A4414]'
              }`}
            >
              Dismiss
            </button>
          </div>
        )}

        <div
          className={
            nightstandOpen && nightstandWoken
              ? 'fixed inset-0 z-40 bg-[#070B14] flex items-center justify-center'
              : 'relative w-full'
          }
        >
          <CanvasPreview
            videoStream={activeWebRtcStream}
            sourceElement={activeRelayBitmap}
            liveOverlayRef={activeWebRtcStream ? viewerOverlayRef : undefined}
            captureActionRef={captureActionRef}
            frameCaptureRef={frameCaptureRef}
            pipActionRef={pipActionRef}
            onPipStateChange={setPipActive}
            sourceWidth={frameMeta?.width ?? 0}
            sourceHeight={frameMeta?.height ?? 0}
            detections={displayedDetections}
            motionHeatmap={displayedHeatmap}
            showLabels={showLabels}
            zoom={zoom}
            audioMuted={effectiveAudioMuted}
            renderRevision={renderRevision}
            roiModeEnabled={roiModeEnabled}
            roiPolygons={roiPolygons}
            currentRoiPoints={currentRoiPoints}
            onAddRoiPoint={handleAddRoiPoint}
            onResetRoi={handleResetRoi}
            onUndoRoiPoint={handleUndoRoiPoint}
            fullViewport={nightstandOpen && nightstandWoken}
            emptyTitle={status?.cameraRunning ? 'Waiting for first frame…' : 'Camera in standby'}
            emptySubtitle={
              status?.cameraRunning
                ? 'Connected directly to monitor. Receiving stream.'
                : 'Tap Start monitor on the camera phone to begin streaming.'
            }
            data-testid="companion-canvas"
          />

          {/* Overlaid on feed display: Zoom, PiP & Full screen buttons */}
          <div className="absolute bottom-3 right-3 z-20 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setZoom((z) => nextZoomPreset(z))}
              aria-label={`Current zoom ${zoom}x. Tap to toggle.`}
              className="min-h-[36px] px-3.5 py-1.5 rounded-full bg-[#151E33]/75 hover:bg-[#151E33]/90 text-white backdrop-blur-md border border-white/20 text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-md active:scale-95"
              title="Zoom video (1x, 1.5x, 2x)"
            >
              <Scan className="w-3.5 h-3.5 text-[#7AC4FF]" />
              <span>{zoom}x</span>
            </button>

            {pipSupported && (
              <button
                type="button"
                disabled={!activeWebRtcStream}
                onClick={() => void handleTogglePip()}
                aria-pressed={pipActive}
                aria-label={pipActive ? 'Exit floating Picture-in-Picture' : 'Open floating Picture-in-Picture'}
                title={!activeWebRtcStream ? 'Picture-in-Picture requires live WebRTC stream' : pipActive ? 'Close floating window' : 'Float video (Picture-in-Picture)'}
                className={`min-h-[36px] min-w-[36px] px-3 py-1.5 rounded-full backdrop-blur-md border text-xs font-bold flex items-center gap-1.5 transition-all shadow-md ${
                  !activeWebRtcStream
                    ? 'bg-[#151E33]/40 border-white/10 text-white/35 cursor-not-allowed'
                    : pipActive
                      ? 'bg-[#49A0E8] border-[#7AC4FF] text-white cursor-pointer'
                      : 'bg-[#151E33]/75 hover:bg-[#151E33]/90 border-white/20 text-white cursor-pointer active:scale-95'
                }`}
              >
                <PictureInPicture2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{pipActive ? 'Floating' : 'PiP'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              aria-label="Toggle full screen"
              className="min-h-[36px] min-w-[36px] p-2 rounded-full bg-[#151E33]/75 hover:bg-[#151E33]/90 text-white backdrop-blur-md border border-white/20 text-xs font-bold flex items-center justify-center transition-all cursor-pointer shadow-md active:scale-95"
              title="Full screen view"
            >
              <Maximize2 className="w-3.5 h-3.5 text-white" />
            </button>
          </div>

          {/* Overlaid on feed display: Snapshot capture button */}
          <div className="absolute top-3 right-3 z-20 flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSnapshot()}
              disabled={!hasStreamMedia}
              aria-label="Save snapshot"
              className={`min-h-[36px] px-3.5 py-1.5 rounded-full backdrop-blur-md border text-xs font-semibold flex items-center gap-1.5 transition-all shadow-md ${
                !hasStreamMedia
                  ? 'bg-[#151E33]/40 border-white/10 text-white/40 cursor-not-allowed'
                  : snapshotSaved
                    ? 'bg-[#49A0E8] border-[#49A0E8] text-white cursor-pointer'
                    : 'bg-[#151E33]/75 hover:bg-[#151E33]/90 border-white/20 text-white cursor-pointer active:scale-95'
              }`}
              title="Save video snapshot"
            >
              {snapshotSaved ? <Check className="w-3.5 h-3.5 text-white" /> : <Camera className="w-3.5 h-3.5 text-[#7AC4FF]" />}
              <span>{snapshotSaved ? 'Saved' : 'Snapshot'}</span>
            </button>
          </div>

          {/* ROI Drawing Overlay Banner */}
          {roiModeEnabled && renderRoiDrawingBanner(false)}
        </div>

        {/* Clean Symmetrical Action Bar below feed */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
          <button
            type="button"
            role="switch"
            aria-checked={roiModeEnabled}
            onClick={handleToggleRoiDrawing}
            className={`min-h-[46px] px-3.5 py-2 rounded-full border text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
              roiModeEnabled
                ? 'bg-[#E5F3FF] border-[#BBE0FC] text-[#184C78] shadow-xs'
                : 'bg-white border-[#D5E6F8] text-[#1D2B44] hover:bg-[#F3F8FF]'
            }`}
          >
            <Pentagon className={`w-4 h-4 shrink-0 ${roiModeEnabled ? 'text-[#1B639E]' : 'text-[#49A0E8]'}`} />
            <span>{roiModeEnabled ? 'Drawing zones' : 'Draw zones'}</span>
            {activeRoiPolygons.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-[#49A0E8]/20 text-[#1B639E] font-bold text-[10px]">
                {activeRoiPolygons.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={toggleAlertsWithNotifications}
            aria-pressed={alertsEnabled}
            className={`min-h-[46px] px-3.5 py-2 rounded-full border text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap transition-colors ${
              alertsEnabled
                ? 'bg-[#FFF1E6] border-[#F5D3BA] text-[#7A4414]'
                : 'bg-white border-[#D5E6F8] text-[#1D2B44] hover:bg-[#F6FAFF]'
            }`}
          >
            {alertsEnabled ? (
              <Bell className="w-4 h-4 text-[#C86E2D] shrink-0" />
            ) : (
              <BellOff className="w-4 h-4 text-[#7586A3] shrink-0" />
            )}
            <span>{alertsEnabled ? 'Alerts on' : 'Alerts off'}</span>
          </button>

          <button
            type="button"
            onClick={openNightstand}
            data-testid="viewer-nightstand-btn"
            className={`min-h-[46px] px-3.5 py-2 rounded-full border text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap transition-colors ${
              nightstandOpen
                ? 'bg-[#151E33] border-[#2E3C5C] text-white'
                : 'bg-white border-[#D5E6F8] text-[#1D2B44] hover:bg-[#F6FAFF]'
            }`}
          >
            <Moon className="w-4 h-4 text-[#49A0E8] shrink-0" />
            <span>Nightstand</span>
          </button>

          <button
            type="button"
            onClick={() => void handleTorchToggle()}
            disabled={torchDisabled}
            aria-pressed={Boolean(status?.torchOn)}
            className={`min-h-[46px] px-3.5 py-2 rounded-full border text-xs font-semibold flex items-center justify-center gap-2 whitespace-nowrap transition-colors ${
              !status?.cameraRunning || !status?.torchSupported
                ? 'bg-[#F0F5FB] border-[#DCEAF8] text-[#9AA9C0] cursor-not-allowed'
                : status.torchOn
                  ? 'bg-[#FFF3DC] border-[#F2CF8D] text-[#7D4F12] cursor-pointer'
                  : 'bg-white border-[#D5E6F8] text-[#1D2B44] hover:bg-[#F6FAFF] cursor-pointer'
            }`}
          >
            <Flashlight className="w-4 h-4 shrink-0" />
            <span>{torchBusy ? 'Updating…' : status?.torchOn ? 'Light on' : 'Flashlight'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setLullabyError(null);
              setLullabyModalOpen(true);
            }}
            aria-pressed={Boolean(status?.lullaby?.playing)}
            data-testid="viewer-lullaby-btn"
            className={`min-h-[46px] px-3.5 py-2 rounded-full border text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap transition-colors ${
              status?.lullaby?.playing
                ? 'bg-[#F2EDFD] border-[#C2B0ED] text-[#3A286B]'
                : 'bg-white border-[#D5E6F8] text-[#1D2B44] hover:bg-[#F6FAFF]'
            }`}
          >
            <Music
              className={`w-4 h-4 shrink-0 ${
                status?.lullaby?.playing ? 'text-[#6F52B8] animate-pulse' : 'text-[#6F52B8]'
              }`}
            />
            <span>
              {status?.lullaby?.playing
                ? LULLABY_TRACKS.find((t) => t.id === status.lullaby?.track)?.label ?? 'Lullaby'
                : 'Lullaby'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setRemoteSettingsError(null);
              setRemoteMonitorOpen(true);
            }}
            disabled={!status}
            data-testid="viewer-remote-monitor-btn"
            className={`min-h-[46px] px-3.5 py-2 rounded-full border text-xs font-semibold flex items-center justify-center gap-2 whitespace-nowrap transition-colors ${
              !status
                ? 'bg-[#F0F5FB] border-[#DCEAF8] text-[#9AA9C0] cursor-not-allowed'
                : 'bg-white border-[#D5E6F8] text-[#1D2B44] hover:bg-[#F6FAFF] cursor-pointer'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4 text-[#49A0E8] shrink-0" />
            <span>Camera settings</span>
          </button>

          <button
            type="button"
            onClick={triggerManualReconnect}
            disabled={pairBusy}
            title="Reconnect peer-to-peer link"
            className={`min-h-[46px] px-3.5 py-2 rounded-full border text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap transition-colors disabled:opacity-60 ${
              linkHealth !== 'connected'
                ? 'bg-[#E5F3FF] border-[#BBE0FC] text-[#184C78] hover:bg-[#D5EBFF]'
                : 'bg-white border-[#D5E6F8] hover:bg-[#F3F8FF] text-[#1D2B44]'
            }`}
          >
            <RefreshCw className={`w-4 h-4 shrink-0 ${pairBusy ? 'animate-spin' : ''}`} />
            <span>{pairBusy ? 'Reconnecting…' : 'Reconnect'}</span>
          </button>

          <button
            type="button"
            onClick={handleDisconnect}
            className="min-h-[46px] px-3.5 py-2 rounded-full bg-white border border-[#D5E6F8] hover:bg-[#FFF2F2] hover:text-[#9C2F35] hover:border-[#F5C5C7] text-xs font-semibold text-[#1D2B44] flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap transition-colors"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Disconnect</span>
          </button>
        </div>

        {(streamError || talkError) && (
          <div role="status" className="rounded-2xl border border-[#F5D3BA] bg-[#FFF1E6] p-3.5 text-xs text-[#7A4414]">
            {talkError || streamError}
          </div>
        )}

        {!talkError && !streamError && talkNotice && (
          <div role="status" className="rounded-2xl border border-[#BBE0FC] bg-[#E5F3FF] p-3.5 text-xs text-[#184C78]">
            {talkNotice}
          </div>
        )}
      </div>

      {/* Right column: 4 Same-Sized Interactive Status & Action Cards (2x2 Grid) */}
      <div className="lg:col-span-5 space-y-4">
        <div className="grid grid-cols-2 gap-3.5">
          {/* Tile 1: Persons Detected / Presence (Signature Baby Blue Pastel) */}
          <button
            type="button"
            aria-pressed={showBoxes}
            onClick={() => {
              const next = !showBoxes;
              setShowBoxes(next);
              lastMonitorDetectionEnabledRef.current = next;
              void sendRemoteSettingsPatch({ detectionEnabled: next });
            }}
            className={`text-left rounded-[26px] border p-4.5 sm:p-5 space-y-2.5 transition-all cursor-pointer active:scale-[0.98] flex flex-col justify-between min-h-[160px] ${
              showBoxes
                ? 'bg-[#E5F3FF] border-[#BBE0FC] hover:border-[#95CEF9] shadow-[0_8px_22px_-12px_rgba(45,127,196,0.22)]'
                : 'bg-[#F1F5FB] border-[#DCE6F2] hover:bg-[#E9F0F9]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-xs font-semibold ${
                  showBoxes ? 'text-[#1B5B91]' : 'text-[#566885]'
                }`}
              >
                Presence
              </span>
              <span
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                  showBoxes
                    ? 'bg-white/90 text-[#49A0E8]'
                    : 'bg-white/80 text-[#7586A3]'
                }`}
              >
                <UserCheck className="w-4 h-4" />
              </span>
            </div>
            <p
              className={`font-display text-xl font-extrabold tabular-nums ${
                showBoxes ? 'text-[#14436B]' : 'text-[#566885]'
              }`}
            >
              {!showBoxes
                ? 'Off'
                : !status?.cameraRunning
                  ? 'Standby'
                  : displayedDetections.length > 0
                    ? `${displayedDetections.length} ${displayedDetections.length === 1 ? 'person' : 'people'}`
                    : 'Clear'}
            </p>
            <div className="space-y-1.5">
              <div className="h-1.5 w-full rounded-full bg-white/80 overflow-hidden">
                <div
                  className={`h-full w-full origin-left rounded-full bg-[#49A0E8] transition-transform duration-150 ${
                    showBoxes && displayedDetections.length > 0 ? 'scale-x-100' : 'scale-x-0'
                  }`}
                />
              </div>
              <p className="text-[11px] text-[#566885]">
                {showBoxes ? 'Boxes on · tap to pause' : 'Detection off · tap to enable'}
              </p>
            </div>
          </button>

          {/* Tile 2: Room Sound (Soft Mint Pastel) */}
          <button
            type="button"
            aria-pressed={!audioMuted && canListenAudio}
            onClick={() => setAudioMuted((v) => !v)}
            className={`text-left rounded-[26px] border p-4.5 sm:p-5 space-y-2.5 transition-all cursor-pointer active:scale-[0.98] flex flex-col justify-between min-h-[160px] ${
              !audioMuted && canListenAudio
                ? 'bg-[#E8F8F2] border-[#BEEAD9] hover:border-[#9ADAC2] shadow-[0_8px_22px_-12px_rgba(31,122,92,0.2)]'
                : 'bg-[#F1F5FB] border-[#DCE6F2] hover:bg-[#E9F0F9]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-xs font-semibold ${
                  !audioMuted && canListenAudio ? 'text-[#1D6B51]' : 'text-[#566885]'
                }`}
              >
                Room sound
              </span>
              <span
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                  !audioMuted && canListenAudio
                    ? 'bg-white/90 text-[#289671]'
                    : 'bg-white/80 text-[#7586A3]'
                }`}
              >
                {!audioMuted && canListenAudio ? (
                  <Volume2 className="w-4 h-4" />
                ) : (
                  <VolumeX className="w-4 h-4" />
                )}
              </span>
            </div>
            <p
              className={`font-display text-xl font-extrabold tabular-nums ${
                !audioMuted && canListenAudio ? 'text-[#144D3A]' : 'text-[#566885]'
              }`}
            >
              {!status?.cameraRunning
                ? 'Standby'
                : !canListenAudio
                  ? 'No audio'
                  : audioMuted
                    ? 'Muted'
                    : `${soundLevel}%`}
            </p>
            <div className="space-y-1.5">
              <div className="h-1.5 w-full rounded-full bg-white/80 overflow-hidden">
                <div
                  className="h-full w-full origin-left rounded-full bg-[#38AC84] transition-transform duration-150"
                  style={{ transform: `scaleX(${soundFillRatio})` }}
                />
              </div>
              <p className="text-[11px] text-[#566885]">
                {!canListenAudio
                  ? linkHealth === 'reconnecting'
                    ? 'Reconnecting link'
                    : linkHealth === 'disconnected'
                      ? 'Link offline'
                      : !status?.cameraRunning
                        ? 'Camera in standby'
                        : status?.settings.audioEnabled === false
                          ? 'Audio off on monitor'
                          : 'No microphone'
                  : audioMuted
                    ? 'Muted · tap to listen'
                    : voxSettings.enabled
                      ? voxGate.gateOpen
                        ? `VOX open (>${voxSettings.threshold}%)`
                        : `VOX quiet (>${voxSettings.threshold}%)`
                      : 'Live · tap to mute'}
              </p>
            </div>
          </button>

          {/* Tile 3: Heat Map (Soft Lavender Pastel) */}
          <button
            type="button"
            aria-pressed={showHeatmap}
            onClick={() => {
              const next = !showHeatmap;
              setShowHeatmap(next);
              lastMonitorHeatmapEnabledRef.current = next;
              void sendRemoteSettingsPatch({ motionHeatmapEnabled: next });
            }}
            className={`text-left rounded-[26px] border p-4.5 sm:p-5 space-y-2.5 transition-all cursor-pointer active:scale-[0.98] flex flex-col justify-between min-h-[160px] ${
              showHeatmap
                ? 'bg-[#F2EDFD] border-[#D9CCF5] hover:border-[#C2B0ED] shadow-[0_8px_22px_-12px_rgba(92,66,166,0.2)]'
                : 'bg-[#F1F5FB] border-[#DCE6F2] hover:bg-[#E9F0F9]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-xs font-semibold ${
                  showHeatmap ? 'text-[#523B91]' : 'text-[#566885]'
                }`}
              >
                {isRoiFilterActive ? 'Zone motion' : 'Heat map'}
              </span>
              <span
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                  showHeatmap
                    ? 'bg-white/90 text-[#6F52B8]'
                    : 'bg-white/80 text-[#7586A3]'
                }`}
              >
                <Waves className="w-4 h-4" />
              </span>
            </div>
            <p
              className={`font-display text-xl font-extrabold tabular-nums ${
                showHeatmap ? 'text-[#3A286B]' : 'text-[#566885]'
              }`}
            >
              {!showHeatmap
                ? 'Off'
                : !status?.cameraRunning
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
                {showHeatmap ? 'Heatmap on · tap to turn off' : 'Tap to show heatmap'}
              </p>
            </div>
          </button>

          {/* Tile 4: Push to Talk (Warm Peach Pastel) - One tap to enable, again tap to disable */}
          <button
            type="button"
            aria-pressed={talking}
            disabled={!canPushToTalk}
            onClick={toggleTalk}
            className={`text-left rounded-[26px] border p-4.5 sm:p-5 space-y-2.5 transition-all cursor-pointer active:scale-[0.98] flex flex-col justify-between min-h-[160px] ${
              !canPushToTalk
                ? 'bg-[#F1F5FB] border-[#DCE6F2] opacity-70 cursor-not-allowed'
                : talking
                  ? 'bg-[#FFF1E6] border-[#F5D3BA] hover:border-[#ECB994] shadow-[0_8px_22px_-12px_rgba(168,93,34,0.18)] ring-2 ring-[#49A0E8]/50'
                  : 'bg-[#F1F5FB] border-[#DCE6F2] hover:bg-[#E9F0F9]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-xs font-semibold ${
                  talking ? 'text-[#8C4D1E]' : 'text-[#566885]'
                }`}
              >
                Push to talk
              </span>
              <span
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                  talking
                    ? 'bg-white/90 text-[#C86E2D] ring-2 ring-[#49A0E8]/40'
                    : 'bg-white/80 text-[#7586A3]'
                }`}
              >
                <Mic className={`w-4 h-4 ${talking ? 'animate-pulse text-[#49A0E8]' : ''}`} />
              </span>
            </div>
            <p
              className={`font-display text-xl font-extrabold tabular-nums ${
                talking ? 'text-[#663612]' : 'text-[#566885]'
              }`}
            >
              {talkStage === 'connecting'
                ? 'Connecting…'
                : talking
                  ? 'Speaking live'
                  : !canPushToTalk
                    ? linkHealth === 'reconnecting'
                      ? 'Reconnecting'
                      : linkHealth === 'disconnected'
                        ? 'Offline'
                        : 'Connecting'
                    : 'Tap to talk'}
            </p>
            <div className="space-y-1.5">
              <div className="h-1.5 w-full rounded-full bg-white/80 overflow-hidden">
                <div
                  className={`h-full w-full origin-left rounded-full transition-transform duration-150 ${
                    talking ? 'bg-[#49A0E8] animate-pulse scale-x-100' : 'bg-[#C7D7EC] scale-x-0'
                  }`}
                />
              </div>
              <p className="text-[11px] text-[#566885]">
                {!canPushToTalk
                  ? linkHealth === 'reconnecting'
                    ? 'Waiting for Wi-Fi link'
                    : linkHealth === 'disconnected'
                      ? 'Tap Reconnect to restore'
                      : 'Waiting for audio channel'
                  : talking
                    ? 'Mic active · tap to stop'
                    : 'Tap to speak to baby'}
              </p>
            </div>
          </button>
        </div>

        {/* Stream Telemetry Stats */}
        <div className="pt-1 px-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[#566885] font-mono-tabular">
          <span>
            Video <strong className="text-[#1D2B44] font-semibold">{frameMeta?.videoFps ?? status?.videoFps ?? 0}</strong> fps
          </span>
          <span aria-hidden="true" className="text-[#C7D7EC]">·</span>
          <span>
            Det <strong className="text-[#1D2B44] font-semibold">{frameMeta?.detectionFps ?? status?.detectionFps ?? 0}</strong> /s
          </span>
          <span aria-hidden="true" className="text-[#C7D7EC]">·</span>
          <span>
            Inference{' '}
            <strong className="text-[#1D2B44] font-semibold">
              {frameMeta?.inferenceMs !== null && frameMeta?.inferenceMs !== undefined
                ? `${frameMeta.inferenceMs} ms`
                : '—'}
            </strong>
          </span>
          <span aria-hidden="true" className="text-[#C7D7EC]">·</span>
          <span>{frameMeta?.accelerator ?? status?.accelerator ?? 'Off'}</span>
        </div>

        {/* Sleep Timeline & Baby Activity Insights */}
        <SleepTimelineCard
          session={sleepSession}
          nowMs={relativeTick}
          onClear={() => setSleepSession(clearSleepSession())}
        />

        {/* Collapsible Recent Activity Section */}
        <div className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <button
              type="button"
              onClick={() => setShowActivityLog((v) => !v)}
              className="text-xs font-semibold text-[#566885] hover:text-[#1D2B44] flex items-center gap-1.5 cursor-pointer min-h-[38px]"
            >
              <span>{showActivityLog ? 'Hide recent activity' : `Show recent activity (${activityLog.length})`}</span>
            </button>
            {showActivityLog && activityLog.length > 0 && (
              <button
                type="button"
                onClick={clearSavedClipsOnly}
                className="text-xs font-semibold text-[#566885] hover:text-[#1D2B44] cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          {showActivityLog && (
            <section
              aria-label="Recent nursery activity"
              className="rounded-[28px] bg-white border border-[#DCEAF8] shadow-[0_12px_32px_-12px_rgba(30,74,122,0.08)] px-5 py-4 space-y-2.5 animate-fadeIn"
            >
              {activityLog.length === 0 ? (
                <p className="text-xs text-[#7586A3] py-1">No recent nursery events recorded yet.</p>
              ) : (
                <div className="divide-y divide-[#EDF3FA]">
                  {activityLog.map((item) => (
                    <div
                      key={item.id}
                      className="py-2.5 flex items-center justify-between gap-3 text-xs font-mono-tabular"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {item.clip && (
                          <button
                            type="button"
                            onClick={() => setSelectedClipEvent(item)}
                            aria-label={`Replay ${item.label} clip`}
                            className="relative w-14 h-10 rounded-xl overflow-hidden bg-[#151E33] border border-[#D5E6F8] shrink-0 group cursor-pointer"
                          >
                            <img
                              src={item.clip.posterUrl}
                              alt=""
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                            />
                            <span className="absolute inset-0 bg-[#151E33]/35 flex items-center justify-center">
                              <Play className="w-3.5 h-3.5 text-white fill-current" />
                            </span>
                          </button>
                        )}
                        <div className="min-w-0">
                          <div className="text-[#1D2B44] font-sans font-semibold truncate">
                            {item.label}
                          </div>
                          <div className="text-[#566885] text-[11px]">
                            {item.valueText} · {formatClockTime(item.timestamp)}
                          </div>
                        </div>
                      </div>
                      {item.clip && (
                        <button
                          type="button"
                          onClick={() => setSelectedClipEvent(item)}
                          data-testid={`replay-clip-${item.id}`}
                          className="shrink-0 min-h-[34px] px-3 rounded-full bg-[#EAF2FC] hover:bg-[#DCEAF9] text-[#1B639E] font-sans font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          <span>Replay</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      </div>

      <LullabyControlModal
        open={lullabyModalOpen}
        lullaby={status?.lullaby ?? DEFAULT_LULLABY_STATE}
        busy={lullabyBusy}
        disabled={transportKind !== 'webrtc'}
        error={lullabyError}
        onUpdate={sendLullabyCommand}
        onClose={() => setLullabyModalOpen(false)}
      />

      <RemoteMonitorModal
        open={remoteMonitorOpen}
        settings={status?.settings ?? null}
        cameraRunning={Boolean(status?.cameraRunning)}
        busy={remoteSettingsBusy}
        disabled={transportKind !== 'webrtc'}
        error={remoteSettingsError}
        onPatchSettings={sendRemoteSettingsPatch}
        onClose={() => setRemoteMonitorOpen(false)}
      />

      <AlertClipModal
        event={selectedClipEvent}
        onClose={() => setSelectedClipEvent(null)}
      />

      {nightstandOverlayElement}
    </div>
  );
};
