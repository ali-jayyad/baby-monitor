import { useState } from 'react';
import { Camera, MonitorSmartphone, SlidersHorizontal, Users } from 'lucide-react';
import { useMonitorController } from './hooks/useMonitorController';
import { MonitorTab } from './components/MonitorTab';
import { DetectionTab } from './components/DetectionTab';
import { CompanionTab } from './components/CompanionTab';
import { CompanionViewer } from './components/CompanionViewer';
import { OfflineIndicator } from './components/OfflineInstallUI';
import { withAppBase } from './shared/basePath';

type PhoneTab = 'monitor' | 'detection' | 'companion';

function initialViewMode(): 'phone' | 'companion' {
  if (typeof window === 'undefined') return 'phone';
  const params = new URLSearchParams(window.location.search);
  if (params.get('view') === 'companion' || window.location.pathname === '/companion') {
    return 'companion';
  }
  return 'phone';
}

function PhoneMonitorShell({ onSwitchToCompanion }: { onSwitchToCompanion: () => void }) {
  const [activeTab, setActiveTab] = useState<PhoneTab>('monitor');
  const controller = useMonitorController();

  const switchTab = (tab: PhoneTab) => {
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-slate-900 flex flex-col">
      {/* Minimalist 3-zone Top Bar */}
      <header className="sticky top-0 z-30 h-12 md:h-14 px-4 sm:px-6 bg-white/90 backdrop-blur-md border-b border-slate-200 pt-safe">
        <div className="max-w-6xl mx-auto h-full flex items-center justify-between gap-8">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <img
              src={withAppBase('icon.svg?v=2')}
              alt=""
              width={28}
              height={28}
              className="w-7 h-7 rounded-lg shrink-0"
            />
            <span className="text-base sm:text-lg font-bold tracking-tight text-slate-900">
              Local Nest
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium" aria-label="Primary">
            {(
              [
                { id: 'monitor', label: 'Monitor' },
                { id: 'detection', label: 'Detection' },
                { id: 'companion', label: 'Companion' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => switchTab(item.id)}
                className={`py-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === item.id
                    ? 'text-slate-900 border-b-2 border-teal-600 font-semibold'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={onSwitchToCompanion}
              className="py-1.5 text-slate-500 hover:text-teal-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Viewer Mode
            </button>
          </nav>

          <div className="shrink-0">
            {!controller.cameraRunning ? (
              <button
                type="button"
                onClick={() => void controller.startMonitor()}
                className="min-h-[36px] md:min-h-[38px] px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Start monitor
              </button>
            ) : (
              <button
                type="button"
                onClick={() => controller.stopMonitor(null)}
                className="min-h-[36px] md:min-h-[38px] px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Stop monitor
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 pb-24 md:pb-12">
        {activeTab === 'monitor' && (
          <MonitorTab
            controller={controller}
            onGoToDetection={() => switchTab('detection')}
            onGoToCompanion={() => switchTab('companion')}
          />
        )}
        {activeTab === 'detection' && <DetectionTab controller={controller} />}
        {activeTab === 'companion' && <CompanionTab controller={controller} />}
      </main>

      {/* Mobile Fixed Thumb-Zone Bottom Tab Bar */}
      <nav
        aria-label="Mobile tabs"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
      >
        <div className="grid grid-cols-4 h-[60px]">
          <button
            type="button"
            onClick={() => switchTab('monitor')}
            aria-current={activeTab === 'monitor' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center min-h-[44px] cursor-pointer ${
              activeTab === 'monitor' ? 'text-teal-700 font-semibold' : 'text-slate-500'
            }`}
          >
            <Camera className="w-5 h-5" />
            <span className="text-[11px] mt-0.5">Monitor</span>
          </button>

          <button
            type="button"
            onClick={() => switchTab('detection')}
            aria-current={activeTab === 'detection' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center min-h-[44px] cursor-pointer ${
              activeTab === 'detection' ? 'text-teal-700 font-semibold' : 'text-slate-500'
            }`}
          >
            <SlidersHorizontal className="w-5 h-5" />
            <span className="text-[11px] mt-0.5">Detection</span>
          </button>

          <button
            type="button"
            onClick={() => switchTab('companion')}
            aria-current={activeTab === 'companion' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center min-h-[44px] cursor-pointer ${
              activeTab === 'companion' ? 'text-teal-700 font-semibold' : 'text-slate-500'
            }`}
          >
            <Users className="w-5 h-5" />
            <span className="text-[11px] mt-0.5">Companion</span>
          </button>

          <button
            type="button"
            onClick={onSwitchToCompanion}
            className="flex flex-col items-center justify-center min-h-[44px] text-slate-500 cursor-pointer"
          >
            <MonitorSmartphone className="w-5 h-5" />
            <span className="text-[11px] mt-0.5">Viewer</span>
          </button>
        </div>
      </nav>
      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  const [viewMode, setViewMode] = useState<'phone' | 'companion'>(() => initialViewMode());

  if (viewMode === 'companion') {
    return (
      <div className="min-h-screen bg-[#F7F8FA] text-slate-900">
        <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 bg-white/90 backdrop-blur-md border-b border-slate-200 pt-safe">
          <div className="max-w-6xl mx-auto h-full flex items-center justify-between gap-8">
            <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
              <img
                src={withAppBase('icon.svg?v=2')}
                alt=""
                width={28}
                height={28}
                className="w-7 h-7 rounded-lg shrink-0"
              />
              <span className="text-base sm:text-lg font-bold tracking-tight text-slate-900">
                Local Nest
              </span>
            </div>
            <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-500">
              <button
                type="button"
                onClick={() => setViewMode('phone')}
                className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Phone Monitor
              </button>
              <span className="text-slate-900 font-semibold border-b-2 border-teal-600 py-1.5 whitespace-nowrap shrink-0">
                Companion Viewer
              </span>
            </nav>
            <div className="shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('phone')}
                className="min-h-[38px] px-4 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Switch to Monitor
              </button>
            </div>
          </div>
        </header>
        <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
          <CompanionViewer onBackToMonitor={() => setViewMode('phone')} />
        </main>
      </div>
    );
  }

  return <PhoneMonitorShell onSwitchToCompanion={() => setViewMode('companion')} />;
}
