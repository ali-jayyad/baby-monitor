import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, RefreshCw, ShieldAlert, Trash2, Wifi } from 'lucide-react';
import type { MonitorController } from '../hooks/useMonitorController';

interface CompanionTabProps {
  controller: MonitorController;
}

export const CompanionTab: React.FC<CompanionTabProps> = ({ controller }) => {
  const {
    pairingState,
    pairingError,
    signalConnected,
    companionUrl,
    regenerateCode,
    revokeCompanion,
    revokeAllCompanions,
  } = controller;

  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [qrSvg, setQrSvg] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(companionUrl, {
      margin: 1,
      width: 220,
      color: {
        dark: '#0F172A',
        light: '#FFFFFF',
      },
    })
      .then((dataUrl) => {
        if (!cancelled) setQrSvg(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setQrSvg('');
      });
    return () => {
      cancelled = true;
    };
  }, [companionUrl]);

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(companionUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(pairingState.code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const expiresMins = Math.max(
    0,
    Math.ceil((pairingState.codeExpiresAt - Date.now()) / 60_000),
  );

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Companion Pairing
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Watch the live nursery feed on another phone, tablet, or laptop over Wi-Fi.
          </p>
        </div>
        <div className="flex items-center gap-1.5 text-xs font-mono-tabular pt-1">
          <Wifi className={`w-3.5 h-3.5 ${signalConnected ? 'text-emerald-600' : 'text-amber-600'}`} />
          <span className={signalConnected ? 'text-emerald-700 font-medium' : 'text-amber-700'}>
            {signalConnected ? 'Ready to pair' : 'Connecting…'}
          </span>
        </div>
      </div>

      {pairingError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800">
          {pairingError}
        </div>
      )}

      <div className="rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100">
        {/* QR + 6-digit Wi-Fi P2P Pairing */}
        <section className="p-5 sm:p-6">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-6 items-center">
            <div className="sm:col-span-5 flex flex-col items-center justify-center py-2">
              {qrSvg ? (
                <img
                  src={qrSvg}
                  alt="QR code for companion viewer"
                  referrerPolicy="no-referrer"
                  className="w-44 h-44 object-contain"
                />
              ) : (
                <div className="w-44 h-44 flex items-center justify-center text-xs text-slate-400">
                  Generating QR…
                </div>
              )}
              <span className="mt-2 text-[11px] text-slate-500 text-center">
                Scan with camera or Viewer Mode
              </span>
            </div>

            <div className="sm:col-span-7 space-y-4">
              <div>
                <p className="text-xs font-medium text-slate-500">One-time pairing code</p>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                  <span
                    data-testid="pairing-code"
                    className="text-3xl font-mono-tabular font-bold tracking-[0.22em] text-teal-700"
                  >
                    {pairingState.code}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyCode()}
                      aria-label="Copy 6-digit pairing code"
                      className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-800 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {copiedCode ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedCode ? 'Copied' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      onClick={regenerateCode}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-800 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Regenerate
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-slate-400 mt-1 font-mono-tabular">
                  Rotates after use · expires in ~{expiresMins} min · max 4 viewers
                </p>
              </div>

              <div className="pt-3 border-t border-slate-100 space-y-2">
                <p className="text-xs font-medium text-slate-500">Direct viewer link</p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    aria-label="Companion URL"
                    value={companionUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    className="flex-1 min-w-0 h-11 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono-tabular text-slate-700 focus:outline-none focus:border-teal-600"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyUrl()}
                    aria-label="Copy companion URL"
                    className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center transition-colors cursor-pointer"
                  >
                    {copiedUrl ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-slate-400">
                  Open Viewer Mode on your second device and enter the 6-digit code or scan the QR code.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Paired sessions list */}
        <section className="p-5 sm:p-6 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Paired viewers</h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {pairingState.sessions.length} of 4 slots active
              </p>
            </div>
            {pairingState.sessions.length > 0 && (
              <button
                type="button"
                onClick={revokeAllCompanions}
                className="min-h-[40px] px-3 py-1.5 rounded-lg bg-red-50 border border-red-200 hover:bg-red-100 text-xs font-medium text-red-700 cursor-pointer whitespace-nowrap"
              >
                Revoke all
              </button>
            )}
          </div>

          {pairingState.sessions.length === 0 ? (
            <p className="text-xs text-slate-400 pt-1">
              No active viewer sessions. Stopping the monitor automatically revokes all sessions.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 border-t border-slate-100">
              {pairingState.sessions.map((session) => (
                <div key={session.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{session.peerLabel}</p>
                    <p className="text-xs text-slate-500 font-mono-tabular">
                      Streams: {session.activeStreams} · Paired{' '}
                      {new Date(session.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => revokeCompanion(session.id)}
                    aria-label={`Revoke ${session.peerLabel}`}
                    className="min-h-[44px] px-3 rounded-xl bg-slate-100 hover:bg-red-50 hover:text-red-700 text-xs font-medium text-slate-700 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Revoke
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <div className="flex items-start gap-2.5 px-1 text-xs text-slate-500 leading-relaxed">
        <ShieldAlert className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
        <p>
          Devices pair automatically using the 6-digit code or QR scan and stream video directly
          peer-to-peer over WebRTC. Keep the camera phone open in Safari while monitoring.
        </p>
      </div>
    </div>
  );
};
