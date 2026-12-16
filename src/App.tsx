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
    <div className="min-h-screen bg-[#F6F7F4] text-[#1D2927] flex flex-col">
      {/* Airy 3-zone Top Bar */}
      <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 bg-[#FBFBF9]/85 backdrop-blur-xl border-b border-[#E3E8E2] pt-safe">
        <div className="max-w-6xl mx-auto h-full flex items-center justify-between gap-6">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <img
              src={withAppBase('icon.svg?v=2')}
              alt=""
              width={30}
              height={30}
              className="w-7.5 h-7.5 rounded-xl shrink-0 shadow-[0_2px_8px_-2px_rgba(30,104,104,0.28)]"
            />
            <span className="text-base sm:text-lg font-bold tracking-tight text-[#1D2927]">
              Local Nest
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium" aria-label="Primary">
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
                className={`py-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                  activeTab === item.id
                    ? 'text-[#1B5C57] border-[#247D75] font-semibold'
                    : 'text-[#62706D] border-transparent hover:text-[#1D2927]'
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={onSwitchToCompanion}
              className="py-2 text-[#62706D] border-b-2 border-transparent hover:text-[#1B5C57] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Viewer Mode
            </button>
          </nav>

          <div className="shrink-0">
            {!controller.cameraRunning ? (
              <button
                type="button"
                onClick={() => void controller.startMonitor()}
                className="min-h-[38px] md:min-h-[40px] px-4 py-1.5 rounded-xl bg-[#1E6868] hover:bg-[#195757] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-[0_2px_10px_-3px_rgba(30,104,104,0.45)]"
              >
                Start monitor
              </button>
            ) : (
              <button
                type="button"
                onClick={() => controller.stopMonitor(null)}
                className="min-h-[38px] md:min-h-[40px] px-4 py-1.5 rounded-xl bg-[#C94A4A] hover:bg-[#B23E3E] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-[0_2px_10px_-3px_rgba(201,74,74,0.4)]"
              >
                Stop monitor
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-7 pb-24 md:pb-12">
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
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#FBFBF9]/92 backdrop-blur-xl border-t border-[#E3E8E2] pb-safe"
      >
        <div className="grid grid-cols-4 h-[62px] px-2">
          <button
            type="button"
            onClick={() => switchTab('monitor')}
            aria-current={activeTab === 'monitor' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center min-h-[44px] rounded-xl transition-colors cursor-pointer ${
              activeTab === 'monitor'
                ? 'text-[#1B5C57] font-semibold'
                : 'text-[#6D7B78] hover:text-[#1D2927]'
            }`}
          >
            <Camera className="w-5 h-5" />
            <span className="text-[11px] mt-0.5">Monitor</span>
          </button>

          <button
            type="button"
            onClick={() => switchTab('detection')}
            aria-current={activeTab === 'detection' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center min-h-[44px] rounded-xl transition-colors cursor-pointer ${
              activeTab === 'detection'
                ? 'text-[#1B5C57] font-semibold'
                : 'text-[#6D7B78] hover:text-[#1D2927]'
            }`}
          >
            <SlidersHorizontal className="w-5 h-5" />
            <span className="text-[11px] mt-0.5">Detection</span>
          </button>

          <button
            type="button"
            onClick={() => switchTab('companion')}
            aria-current={activeTab === 'companion' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center min-h-[44px] rounded-xl transition-colors cursor-pointer ${
              activeTab === 'companion'
                ? 'text-[#1B5C57] font-semibold'
                : 'text-[#6D7B78] hover:text-[#1D2927]'
            }`}
          >
            <Users className="w-5 h-5" />
            <span className="text-[11px] mt-0.5">Companion</span>
          </button>

          <button
            type="button"
            onClick={onSwitchToCompanion}
            className="flex flex-col items-center justify-center min-h-[44px] rounded-xl text-[#6D7B78] hover:text-[#1D2927] transition-colors cursor-pointer"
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
      <div className="min-h-screen bg-[#F6F7F4] text-[#1D2927]">
        <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 bg-[#FBFBF9]/85 backdrop-blur-xl border-b border-[#E3E8E2] pt-safe">
          <div className="max-w-6xl mx-auto h-full flex items-center justify-between gap-6">
            <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
              <img
                src={withAppBase('icon.svg?v=2')}
                alt=""
                width={30}
                height={30}
                className="w-7.5 h-7.5 rounded-xl shrink-0 shadow-[0_2px_8px_-2px_rgba(30,104,104,0.28)]"
              />
              <span className="text-base sm:text-lg font-bold tracking-tight text-[#1D2927]">
                Local Nest
              </span>
            </div>
            <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#62706D]">
              <button
                type="button"
                onClick={() => setViewMode('phone')}
                className="py-2 border-b-2 border-transparent hover:text-[#1D2927] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Phone Monitor
              </button>
              <span className="text-[#1B5C57] font-semibold border-b-2 border-[#247D75] py-2 whitespace-nowrap shrink-0">
                Companion Viewer
              </span>
            </nav>
            <div className="shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('phone')}
                className="min-h-[40px] px-4 py-1.5 rounded-xl bg-[#EDF1EC] hover:bg-[#E2E8E1] text-xs font-semibold text-[#1D2927] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Switch to Monitor
              </button>
            </div>
          </div>
        </header>
        <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-7">
          <CompanionViewer onBackToMonitor={() => setViewMode('phone')} />
        </main>
      </div>
    );
  }

  return <PhoneMonitorShell onSwitchToCompanion={() => setViewMode('companion')} />;
}
