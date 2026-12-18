import React from 'react';
import { Moon, RotateCcw, Sparkles } from 'lucide-react';
import { formatClockTime } from '../shared/alerts';
import {
  computeSleepSummary,
  formatDurationCompact,
  type SleepSessionState,
  type SleepStageKind,
} from '../shared/sleepTimeline';

interface SleepTimelineCardProps {
  session: SleepSessionState;
  nowMs: number;
  onClear: () => void;
}

const STAGE_STYLE: Record<
  SleepStageKind,
  { label: string; barColor: string; dotColor: string }
> = {
  quiet: {
    label: 'Quiet sleep',
    barColor: 'bg-[#38AC84]',
    dotColor: 'bg-[#38AC84]',
  },
  stirring: {
    label: 'Stirring',
    barColor: 'bg-[#49A0E8]',
    dotColor: 'bg-[#49A0E8]',
  },
  active: {
    label: 'Active',
    barColor: 'bg-[#E58A3C]',
    dotColor: 'bg-[#E58A3C]',
  },
  crying: {
    label: 'Crying / Loud',
    barColor: 'bg-[#E06469]',
    dotColor: 'bg-[#E06469]',
  },
};

export const SleepTimelineCard: React.FC<SleepTimelineCardProps> = ({
  session,
  nowMs,
  onClear,
}) => {
  const summary = computeSleepSummary(session, nowMs);
  const totalMs = Math.max(1, summary.totalMonitoredMs);

  return (
    <section
      aria-label="Tonight sleep timeline"
      data-testid="sleep-timeline-card"
      className="rounded-[28px] bg-white border border-[#DCEAF8] shadow-[0_12px_32px_-12px_rgba(30,74,122,0.08)] p-5 space-y-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-2xl bg-[#E8F8F2] text-[#1D6B51] flex items-center justify-center shrink-0">
            <Moon className="w-4 h-4" />
          </span>
          <div>
            <h2 className="font-display text-base font-extrabold text-[#1D2B44]">
              Sleep &amp; Activity Insights
            </h2>
            <p className="text-xs text-[#566885]">
              {summary.hasData
                ? `${summary.quietPercent}% quiet rest since ${formatClockTime(summary.startedAt)}`
                : 'Starts recording automatically once the live monitor is streaming.'}
            </p>
          </div>
        </div>

        {summary.hasData && (
          <button
            type="button"
            onClick={onClear}
            title="Reset sleep timeline"
            aria-label="Reset sleep timeline"
            className="min-h-[38px] px-3 rounded-full bg-[#F6FAFF] hover:bg-[#EAF2FC] border border-[#DCEAF8] text-[11px] font-semibold text-[#566885] hover:text-[#1D2B44] flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        )}
      </div>

      {/* Key Overnight Numbers */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-2xl bg-[#E8F8F2]/65 border border-[#BEEAD9] px-3 py-2.5">
          <p className="text-[11px] font-semibold text-[#1D6B51]">Quiet sleep</p>
          <p className="font-display text-lg font-extrabold text-[#144D3A] tabular-nums mt-0.5">
            {summary.hasData ? formatDurationCompact(summary.quietSleepMs) : '—'}
          </p>
        </div>
        <div className="rounded-2xl bg-[#E5F3FF]/70 border border-[#BBE0FC] px-3 py-2.5">
          <p className="text-[11px] font-semibold text-[#1B5B91]">Longest stretch</p>
          <p className="font-display text-lg font-extrabold text-[#14436B] tabular-nums mt-0.5">
            {summary.hasData ? formatDurationCompact(summary.longestQuietStretchMs) : '—'}
          </p>
        </div>
        <div className="rounded-2xl bg-[#FFF1E6]/75 border border-[#F5D3BA] px-3 py-2.5">
          <p className="text-[11px] font-semibold text-[#8C4D1E]">Wake / Stir</p>
          <p className="font-display text-lg font-extrabold text-[#663612] tabular-nums mt-0.5">
            {summary.hasData ? `${summary.wakeupCount} / ${summary.stirringCount}` : '—'}
          </p>
        </div>
      </div>

      {/* Proportional Overnight Timeline Bar */}
      {summary.hasData ? (
        <div className="space-y-2">
          <div
            role="img"
            aria-label={`Sleep timeline from ${formatClockTime(summary.startedAt)} to now: ${summary.quietPercent}% quiet`}
            className="h-4 w-full rounded-full overflow-hidden bg-[#EAF2FC] border border-[#DCEAF8] flex"
          >
            {session.segments.map((seg, idx) => {
              const dur = Math.max(1000, seg.endMs - seg.startMs);
              const pct = Math.max(0.6, (dur / totalMs) * 100);
              const st = STAGE_STYLE[seg.stage];
              return (
                <div
                  key={`${seg.startMs}-${idx}`}
                  style={{ width: `${pct}%` }}
                  title={`${st.label}: ${formatClockTime(seg.startMs)} – ${formatClockTime(seg.endMs)} (${formatDurationCompact(dur)})`}
                  className={`h-full ${st.barColor} transition-all duration-300`}
                />
              );
            })}
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[#7586A3]">
            <span>{formatClockTime(summary.startedAt)}</span>
            <span className="inline-flex items-center gap-1 font-sans text-[#566885]">
              <Sparkles className="w-3 h-3 text-[#38AC84]" />
              Current: {STAGE_STYLE[summary.currentStage].label} (
              {formatDurationCompact(summary.currentStageDurationMs)})
            </span>
            <span>Now</span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-[11px] text-[#566885]">
            {(['quiet', 'stirring', 'active', 'crying'] as SleepStageKind[]).map((kind) => (
              <span key={kind} className="inline-flex items-center gap-1.5">
                <span className={`w-2 h-2 rounded-full ${STAGE_STYLE[kind].dotColor}`} />
                <span>{STAGE_STYLE[kind].label}</span>
              </span>
            ))}
          </div>
        </div>
      ) : (
        <div className="h-3 w-full rounded-full bg-[#EAF2FC] border border-[#DCEAF8]" />
      )}
    </section>
  );
};
