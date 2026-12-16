import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  HardDriveDownload,
  RefreshCw,
  Share,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import {
  OFFLINE_UPDATED_EVENT,
  downloadAllAssetsOffline,
  inspectOfflineCache,
  resetOfflineServiceWorkerAndReload,
  type DownloadProgress,
  type OfflineCacheSummary,
} from '../services/offlineCache';
import { getAppBasePath } from '../shared/basePath';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 md:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2 text-xs font-semibold text-amber-900 shadow-sm"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0 text-amber-700" />
      <span>Offline mode — running locally from device cache</span>
    </div>
  );
};

function formatMb(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1);
}

function getDirectAppUrl(): string {
  const base = getAppBasePath();
  if (typeof window === 'undefined') return base;
  return `${window.location.origin}${base}`;
}

function checkEmbeddedFrame(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

interface InstallModalProps {
  open: boolean;
  onClose: () => void;
  summary: OfflineCacheSummary | null;
  downloading: boolean;
  progress: DownloadProgress | null;
  error: string | null;
  onDownloadOffline: () => void;
}

const IOSInstallModal: React.FC<InstallModalProps> = ({
  open,
  onClose,
  summary,
  downloading,
  progress,
  error,
  onDownloadOffline,
}) => {
  const [copiedLink, setCopiedLink] = useState(false);

  if (!open || typeof document === 'undefined') return null;

  const isEmbedded = checkEmbeddedFrame();
  const directUrl = getDirectAppUrl();
  const pct =
    progress && progress.totalBytes > 0
      ? Math.min(100, Math.round((progress.downloadedBytes / progress.totalBytes) * 100))
      : 0;

  const handleCopyDirectUrl = async () => {
    try {
      await navigator.clipboard.writeText(directUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ios-install-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 backdrop-blur-xs p-4 overflow-y-auto"
    >
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-6 shadow-xl my-auto divide-y divide-slate-100">
        <div className="flex items-start justify-between gap-3 pb-4">
          <div>
            <h2 id="ios-install-title" className="text-base font-bold text-slate-900">
              Save &amp; run offline on iPhone
            </h2>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Open the standalone link in Safari first so Add to Home Screen saves Local Nest, not
              AI Studio.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close offline guide"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="py-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-800 font-semibold">1. Open direct app link in Safari</span>
            {isEmbedded && <span className="text-[11px] font-medium text-teal-700">Preview frame</span>}
          </div>
          <div className="flex items-center gap-2">
            <a
              href={directUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              <span>Open direct app tab</span>
            </a>
            <button
              type="button"
              onClick={() => void handleCopyDirectUrl()}
              aria-label="Copy direct app link"
              className="min-h-[44px] px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-800 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              {copiedLink ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy URL</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="py-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-800 font-semibold">2. Download model &amp; runtime files</span>
            <span className="font-mono-tabular text-slate-500">
              {summary ? `${summary.cachedCount}/${summary.totalCount} saved` : 'Checking…'}
            </span>
          </div>

          {downloading && progress && (
            <div className="space-y-1">
              <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-teal-600 transition-all duration-150"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500 font-mono-tabular">
                {progress.currentLabel} · {formatMb(progress.downloadedBytes)} /{' '}
                {formatMb(progress.totalBytes)} MB ({pct}%)
              </p>
            </div>
          )}

          {error && (
            <div role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl p-2.5 space-y-2">
              <p>{error}</p>
              {!isEmbedded && (
                <button
                  type="button"
                  onClick={() => void resetOfflineServiceWorkerAndReload()}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white border border-red-200 hover:bg-red-100 text-red-800 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Refresh session &amp; reload</span>
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            disabled={downloading}
            onClick={onDownloadOffline}
            className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-900 text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {summary?.allReady ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>All files saved locally (Re-verify)</span>
              </>
            ) : (
              <>
                <HardDriveDownload className="w-4 h-4 text-teal-600" />
                <span>
                  {downloading
                    ? `Downloading (${pct}%)…`
                    : `Download offline files (~${summary?.totalApproxMb ?? 25} MB)`}
                </span>
              </>
            )}
          </button>
        </div>

        <div className="pt-4 space-y-1.5 text-xs text-slate-600">
          <p className="font-semibold text-slate-900">3. Add standalone tab to Home Screen</p>
          <ol className="list-decimal list-inside space-y-1">
            <li>
              Confirm Safari&apos;s address bar shows <strong className="text-slate-900">run.app</strong>.
            </li>
            <li>
              Tap Safari&apos;s{' '}
              <strong className="text-slate-900 inline-flex items-center gap-1">
                <Share className="w-3 h-3" /> Share
              </strong>{' '}
              button → <strong className="text-slate-900">Add to Home Screen</strong>.
            </li>
          </ol>
        </div>
      </div>
    </div>,
    document.body,
  );
};

function useOfflineDownloader() {
  const [summary, setSummary] = useState<OfflineCacheSummary | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshSummary = useCallback(async () => {
    try {
      const next = await inspectOfflineCache();
      setSummary(next);
    } catch {
      // ignore cache inspect errors
    }
  }, []);

  useEffect(() => {
    void refreshSummary();
    const handleSync = (evt: Event) => {
      const custom = evt as CustomEvent<OfflineCacheSummary>;
      if (custom.detail) {
        setSummary(custom.detail);
      } else {
        void refreshSummary();
      }
    };
    window.addEventListener(OFFLINE_UPDATED_EVENT, handleSync);
    return () => window.removeEventListener(OFFLINE_UPDATED_EVENT, handleSync);
  }, [refreshSummary]);

  const startDownload = useCallback(async () => {
    setDownloading(true);
    setError(null);
    try {
      const next = await downloadAllAssetsOffline((p) => {
        setProgress(p);
      });
      setSummary(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save offline files');
    } finally {
      setDownloading(false);
    }
  }, []);

  return {
    summary,
    downloading,
    progress,
    error,
    refreshSummary,
    startDownload,
  };
}

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const { summary, downloading, progress, error, refreshSummary, startDownload } =
    useOfflineDownloader();

  if (isInstalled) {
    return null;
  }

  return (
    <>
      {isInstallable ? (
        <button
          type="button"
          onClick={() => void install()}
          className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-800 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-teal-600" />
          <span>Install app</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => {
            void refreshSummary();
            setShowGuide(true);
          }}
          className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-800 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Smartphone className="w-3.5 h-3.5 text-teal-600" />
          <span>{isIOS ? 'Save on iPhone' : 'Offline App'}</span>
        </button>
      )}

      <IOSInstallModal
        open={showGuide}
        onClose={() => setShowGuide(false)}
        summary={summary}
        downloading={downloading}
        progress={progress}
        error={error}
        onDownloadOffline={() => void startDownload()}
      />
    </>
  );
};

export const OfflineDownloadCard: React.FC<{ embeddedInSheet?: boolean }> = ({
  embeddedInSheet = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { summary, downloading, progress, error, startDownload } = useOfflineDownloader();
  const [showGuide, setShowGuide] = useState(false);
  const isEmbedded = checkEmbeddedFrame();
  const directUrl = getDirectAppUrl();

  const pct =
    progress && progress.totalBytes > 0
      ? Math.min(100, Math.round((progress.downloadedBytes / progress.totalBytes) * 100))
      : 0;

  return (
    <section
      className={
        embeddedInSheet
          ? 'p-5 space-y-3'
          : 'rounded-2xl bg-white border border-slate-200 p-5 space-y-3'
      }
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Offline storage &amp; iPhone app</h2>
          <p className="text-xs text-slate-500 mt-0.5 font-mono-tabular">
            {summary?.allReady
              ? `Ready offline · ${summary.cachedCount}/${summary.totalCount} files cached`
              : summary
                ? `${summary.cachedCount}/${summary.totalCount} files cached (~${summary.totalApproxMb} MB total)`
                : 'Checking device storage…'}
          </p>
        </div>
        {summary?.allReady && (
          <CheckCircle2
            className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5"
            aria-label="Offline ready"
          />
        )}
      </div>

      {isEmbedded && (
        <div className="flex items-center justify-between gap-2 text-xs text-slate-600 pt-1">
          <span>Open standalone tab before downloading offline files or adding to Home Screen</span>
          <a
            href={directUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 px-3 py-1.5 rounded-lg bg-slate-900 text-white font-semibold inline-flex items-center gap-1 whitespace-nowrap"
          >
            <ExternalLink className="w-3 h-3" />
            <span>Open</span>
          </a>
        </div>
      )}

      {downloading && progress && (
        <div className="space-y-1">
          <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full bg-teal-600 transition-all duration-150"
              style={{ width: `${pct}%` }}
            />
          </div>
          <p className="text-[11px] text-slate-500 font-mono-tabular">
            {progress.currentLabel} · {formatMb(progress.downloadedBytes)} /{' '}
            {formatMb(progress.totalBytes)} MB ({pct}%)
          </p>
        </div>
      )}

      {error && (
        <div role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl p-2.5 space-y-2">
          <p>{error}</p>
          {!isEmbedded && (
            <button
              type="button"
              onClick={() => void resetOfflineServiceWorkerAndReload()}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white border border-red-200 hover:bg-red-100 text-red-800 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh session &amp; reload</span>
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          disabled={downloading}
          onClick={() => void startDownload()}
          className="flex-1 min-w-[170px] min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-xs font-semibold text-slate-900 flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
        >
          <HardDriveDownload className="w-4 h-4 text-teal-600 shrink-0" />
          <span>
            {downloading
              ? `Downloading (${pct}%)…`
              : summary?.allReady
                ? 'Verify offline cache'
                : 'Download offline files'}
          </span>
        </button>

        {!isInstalled && (
          <button
            type="button"
            onClick={() => {
              if (isInstallable) {
                void install();
              } else {
                setShowGuide(true);
              }
            }}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Smartphone className="w-3.5 h-3.5 text-teal-600" />
            <span>{isIOS ? 'iPhone Home Screen' : 'Install guide'}</span>
          </button>
        )}
      </div>

      <IOSInstallModal
        open={showGuide}
        onClose={() => setShowGuide(false)}
        summary={summary}
        downloading={downloading}
        progress={progress}
        error={error}
        onDownloadOffline={() => void startDownload()}
      />
    </section>
  );
};
