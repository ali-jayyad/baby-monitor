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
        dark: '#1D2927',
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
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1D2927]">
            Companion Pairing
          </h1>
          <p className="text-xs sm:text-sm text-[#62706D] mt-1">
            Watch the live nursery feed on another phone, tablet, or laptop over Wi-Fi.
          </p>
        </div>
        <div className="flex items-center gap-1.5 text-xs font-mono-tabular pt-1">
          <Wifi className={`w-3.5 h-3.5 ${signalConnected ? 'text-[#1E6868]' : 'text-[#8A5316]'}`} />
          <span className={signalConnected ? 'text-[#1B5C57] font-medium' : 'text-[#8A5316]'}>
            {signalConnected ? 'Ready to pair' : 'Connecting…'}
          </span>
        </div>
      </div>

      {pairingError && (
        <div role="alert" className="rounded-2xl border border-[#F2C7C7] bg-[#FDF2F2] p-3.5 text-xs text-[#9F2E2E]">
          {pairingError}
        </div>
      )}

      <div className="rounded-3xl bg-white border border-[#E3E8E2] shadow-[0_6px_24px_-8px_rgba(29,41,39,0.06)] divide-y divide-[#EFF2EE]">
        {/* QR + 6-digit Wi-Fi P2P Pairing */}
        <section className="p-5 sm:p-6">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-6 items-center">
            <div className="sm:col-span-5 flex flex-col items-center justify-center py-2">
              <div className="p-3 rounded-2xl bg-[#F6F7F4] border border-[#E3E8E2]">
                {qrSvg ? (
                  <img
                    src={qrSvg}
                    alt="QR code for companion viewer"
                    referrerPolicy="no-referrer"
                    className="w-40 h-40 object-contain rounded-xl"
                  />
                ) : (
                  <div className="w-40 h-40 flex items-center justify-center text-xs text-[#7D8A87]">
                    Generating QR…
                  </div>
                )}
              </div>
              <span className="mt-2.5 text-[11px] text-[#62706D] text-center">
                Scan with camera or Viewer Mode
              </span>
            </div>

            <div className="sm:col-span-7 space-y-4">
              <div>
                <p className="text-xs font-medium text-[#62706D]">One-time pairing code</p>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                  <span
                    data-testid="pairing-code"
                    className="text-3xl font-mono-tabular font-bold tracking-[0.22em] text-[#1E6868]"
                  >
                    {pairingState.code}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyCode()}
                      aria-label="Copy 6-digit pairing code"
                      className="min-h-[44px] px-3.5 py-2 rounded-2xl bg-[#EDF1EC] hover:bg-[#E2E8E1] text-xs font-medium text-[#1D2927] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {copiedCode ? (
                        <Check className="w-3.5 h-3.5 text-[#1E6868]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedCode ? 'Copied' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      onClick={regenerateCode}
                      className="min-h-[44px] px-3.5 py-2 rounded-2xl bg-[#EDF1EC] hover:bg-[#E2E8E1] text-xs font-medium text-[#1D2927] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Regenerate
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-[#7D8A87] mt-1 font-mono-tabular">
                  Rotates after use · expires in ~{expiresMins} min · max 4 viewers
                </p>
              </div>

              <div className="pt-3 border-t border-[#EFF2EE] space-y-2">
                <p className="text-xs font-medium text-[#62706D]">Direct viewer link</p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    aria-label="Companion URL"
                    value={companionUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    className="flex-1 min-w-0 h-11 px-3.5 rounded-2xl bg-[#F6F7F4] border border-[#DCE3DA] text-xs font-mono-tabular text-[#2F3D3A] focus:outline-none focus:border-[#247D75]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyUrl()}
                    aria-label="Copy companion URL"
                    className="min-h-[44px] min-w-[44px] px-3 rounded-2xl bg-[#EDF1EC] hover:bg-[#E2E8E1] text-[#2F3D3A] flex items-center justify-center transition-colors cursor-pointer"
                  >
                    {copiedUrl ? <Check className="w-4 h-4 text-[#1E6868]" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-[#7D8A87]">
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
              <h2 className="text-base font-semibold text-[#1D2927]">Paired viewers</h2>
              <p className="text-xs text-[#62706D] mt-0.5 tabular-nums">
                {pairingState.sessions.length} of 4 slots active
              </p>
            </div>
            {pairingState.sessions.length > 0 && (
              <button
                type="button"
                onClick={revokeAllCompanions}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#FDF2F2] border border-[#F2C7C7] hover:bg-[#FCE8E8] text-xs font-medium text-[#9F2E2E] cursor-pointer whitespace-nowrap"
              >
                Revoke all
              </button>
            )}
          </div>

          {pairingState.sessions.length === 0 ? (
            <p className="text-xs text-[#7D8A87] pt-1">
              No active viewer sessions. Stopping the monitor automatically revokes all sessions.
            </p>
          ) : (
            <div className="divide-y divide-[#EFF2EE] border-t border-[#EFF2EE]">
              {pairingState.sessions.map((session) => (
                <div key={session.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#1D2927] truncate">{session.peerLabel}</p>
                    <p className="text-xs text-[#62706D] font-mono-tabular">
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
                    className="min-h-[44px] px-3.5 rounded-2xl bg-[#EDF1EC] hover:bg-[#FDF2F2] hover:text-[#9F2E2E] text-xs font-medium text-[#2F3D3A] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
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

      <div className="flex items-start gap-2.5 px-1 text-xs text-[#62706D] leading-relaxed">
        <ShieldAlert className="w-4 h-4 text-[#7D8A87] shrink-0 mt-0.5" />
        <p>
          Devices pair automatically using the 6-digit code or QR scan and stream video directly
          peer-to-peer over WebRTC. Keep the camera phone open in Safari while monitoring.
        </p>
      </div>
    </div>
  );
};
