import { useState } from 'react';
import { Camera, MonitorSmartphone, SlidersHorizontal, Users } from 'lucide-react';
import { useMonitorController } from './hooks/useMonitorController';
import { MonitorTab } from './components/MonitorTab';
import { DetectionTab } from './components/DetectionTab';
import { CompanionTab } from './components/CompanionTab';
import { CompanionViewer } from './components/CompanionViewer';
import { OfflineIndicator } from './components/OfflineInstallUI';
import { withAppBase } from './shared/basePath';

type PhoneTab = 'monitor' | 'settings' | 'companion';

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
    <div className="min-h-screen text-[#232946] flex flex-col">
      {/* Soft Nursery 3-zone Top Bar */}
      <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 bg-[#FBF8F3]/85 backdrop-blur-xl border-b border-[#EAE3D8] pt-safe">
        <div className="max-w-6xl mx-auto h-full flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
            <img
              src={withAppBase('icon.svg?v=2')}
              alt=""
              width={34}
              height={34}
              className="w-8.5 h-8.5 rounded-2xl shrink-0 shadow-[0_4px_12px_-2px_rgba(30,104,104,0.28)]"
            />
            <span className="font-display text-lg sm:text-xl font-extrabold tracking-tight text-[#232946]">
              Local Nest
            </span>
          </div>

          <nav
            className="hidden md:flex items-center gap-1.5 p-1 rounded-full bg-[#F1ECE3] border border-[#E5DDD0] text-sm font-medium"
            aria-label="Primary"
          >
            {(
              [
                { id: 'monitor', label: 'Monitor' },
                { id: 'companion', label: 'Companion' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => switchTab(item.id)}
                className={`px-4 py-1.5 rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === item.id
                    ? 'bg-white text-[#1D5C54] font-bold shadow-[0_2px_8px_-2px_rgba(35,41,70,0.12)]'
                    : 'text-[#5D647B] hover:text-[#232946]'
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={onSwitchToCompanion}
              className="px-4 py-1.5 rounded-full text-[#5D647B] hover:text-[#1D5C54] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Viewer Mode
            </button>
            <button
              type="button"
              onClick={() => switchTab('settings')}
              className={`px-4 py-1.5 rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'settings'
                  ? 'bg-white text-[#1D5C54] font-bold shadow-[0_2px_8px_-2px_rgba(35,41,70,0.12)]'
                  : 'text-[#5D647B] hover:text-[#232946]'
              }`}
            >
              Settings
            </button>
          </nav>

          <div className="shrink-0">
            {!controller.cameraRunning ? (
              <button
                type="button"
                onClick={() => void controller.startMonitor()}
                className="min-h-[40px] px-5 py-2 rounded-full bg-[#2D7D71] hover:bg-[#23655B] text-white text-xs font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-[0_6px_16px_-4px_rgba(45,125,113,0.45)]"
              >
                Start monitor
              </button>
            ) : (
              <button
                type="button"
                onClick={() => controller.stopMonitor(null)}
                className="min-h-[40px] px-5 py-2 rounded-full bg-[#D15959] hover:bg-[#BA4848] text-white text-xs font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-[0_6px_16px_-4px_rgba(209,89,89,0.4)]"
              >
                Stop monitor
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 pb-24 md:pb-12">
        {activeTab === 'monitor' && (
          <MonitorTab
            controller={controller}
            onGoToCompanion={() => switchTab('companion')}
          />
        )}
        {activeTab === 'settings' && <DetectionTab controller={controller} />}
        {activeTab === 'companion' && <CompanionTab controller={controller} />}
      </main>

      {/* Mobile Fixed Thumb-Zone Bottom Tab Bar */}
      <nav
        aria-label="Mobile tabs"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#FFFDF9]/92 backdrop-blur-xl border-t border-[#EAE3D8] pb-safe shadow-[0_-8px_24px_-12px_rgba(35,41,70,0.08)]"
      >
        <div className="grid grid-cols-4 h-[64px] px-2">
          <button
            type="button"
            onClick={() => switchTab('monitor')}
            aria-current={activeTab === 'monitor' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center min-h-[44px] rounded-2xl transition-colors cursor-pointer ${
              activeTab === 'monitor'
                ? 'text-[#1D5C54] font-bold'
                : 'text-[#737A91] hover:text-[#232946]'
            }`}
          >
            <span
              className={`px-3.5 py-1 rounded-full transition-colors ${
                activeTab === 'monitor' ? 'bg-[#E7F4F0]' : ''
              }`}
            >
              <Camera className="w-4.5 h-4.5" />
            </span>
            <span className="text-[11px] mt-0.5">Monitor</span>
          </button>

          <button
            type="button"
            onClick={() => switchTab('companion')}
            aria-current={activeTab === 'companion' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center min-h-[44px] rounded-2xl transition-colors cursor-pointer ${
              activeTab === 'companion'
                ? 'text-[#1D5C54] font-bold'
                : 'text-[#737A91] hover:text-[#232946]'
            }`}
          >
            <span
              className={`px-3.5 py-1 rounded-full transition-colors ${
                activeTab === 'companion' ? 'bg-[#E7F4F0]' : ''
              }`}
            >
              <Users className="w-4.5 h-4.5" />
            </span>
            <span className="text-[11px] mt-0.5">Companion</span>
          </button>

          <button
            type="button"
            onClick={onSwitchToCompanion}
            className="flex flex-col items-center justify-center min-h-[44px] rounded-2xl text-[#737A91] hover:text-[#232946] transition-colors cursor-pointer"
          >
            <span className="px-3.5 py-1 rounded-full">
              <MonitorSmartphone className="w-4.5 h-4.5" />
            </span>
            <span className="text-[11px] mt-0.5">Viewer</span>
          </button>

          <button
            type="button"
            onClick={() => switchTab('settings')}
            aria-current={activeTab === 'settings' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center min-h-[44px] rounded-2xl transition-colors cursor-pointer ${
              activeTab === 'settings'
                ? 'text-[#1D5C54] font-bold'
                : 'text-[#737A91] hover:text-[#232946]'
            }`}
          >
            <span
              className={`px-3.5 py-1 rounded-full transition-colors ${
                activeTab === 'settings' ? 'bg-[#E7F4F0]' : ''
              }`}
            >
              <SlidersHorizontal className="w-4.5 h-4.5" />
            </span>
            <span className="text-[11px] mt-0.5">Settings</span>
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
      <div className="min-h-screen text-[#232946]">
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 bg-[#FBF8F3]/85 backdrop-blur-xl border-b border-[#EAE3D8] pt-safe">
          <div className="max-w-6xl mx-auto h-full flex items-center justify-between gap-6">
            <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
              <img
                src={withAppBase('icon.svg?v=2')}
                alt=""
                width={34}
                height={34}
                className="w-8.5 h-8.5 rounded-2xl shrink-0 shadow-[0_4px_12px_-2px_rgba(30,104,104,0.28)]"
              />
              <span className="font-display text-lg sm:text-xl font-extrabold tracking-tight text-[#232946]">
                Local Nest
              </span>
            </div>
            <nav className="hidden md:flex items-center gap-1.5 p-1 rounded-full bg-[#F1ECE3] border border-[#E5DDD0] text-sm font-medium">
              <button
                type="button"
                onClick={() => setViewMode('phone')}
                className="px-4 py-1.5 rounded-full text-[#5D647B] hover:text-[#232946] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Phone Monitor
              </button>
              <span className="px-4 py-1.5 rounded-full bg-white text-[#1D5C54] font-bold shadow-[0_2px_8px_-2px_rgba(35,41,70,0.12)] whitespace-nowrap shrink-0">
                Companion Viewer
              </span>
            </nav>
            <div className="shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('phone')}
                className="min-h-[40px] px-4 py-1.5 rounded-full bg-[#EFE9DF] hover:bg-[#E4DDD0] text-xs font-bold text-[#232946] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Switch to Monitor
              </button>
            </div>
          </div>
        </header>
        <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
          <CompanionViewer onBackToMonitor={() => setViewMode('phone')} />
        </main>
      </div>
    );
  }

  return <PhoneMonitorShell onSwitchToCompanion={() => setViewMode('companion')} />;
}
