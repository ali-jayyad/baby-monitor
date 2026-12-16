import { Suspense, lazy, useState } from 'react';
import { Camera, MonitorSmartphone, SlidersHorizontal, Users } from 'lucide-react';
import { useMonitorController } from './hooks/useMonitorController';
import { MonitorTab } from './components/MonitorTab';
import { OfflineIndicator } from './components/OfflineInstallUI';
import { withAppBase } from './shared/basePath';

const DetectionTab = lazy(() =>
  import('./components/DetectionTab').then((m) => ({ default: m.DetectionTab })),
);
const CompanionTab = lazy(() =>
  import('./components/CompanionTab').then((m) => ({ default: m.CompanionTab })),
);
const CompanionViewer = lazy(() =>
  import('./components/CompanionViewer').then((m) => ({ default: m.CompanionViewer })),
);

function RouteFallback() {
  return (
    <div className="max-w-3xl mx-auto py-12 flex items-center justify-center">
      <div className="px-5 py-2.5 rounded-full bg-white border border-[#DCEAF8] text-xs font-semibold text-[#566885] shadow-xs">
        Loading view…
      </div>
    </div>
  );
}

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
    <div className="min-h-screen text-[#1D2B44] flex flex-col">
      {/* Airy Baby-Blue Top Bar */}
      <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 bg-[#F6FAFF]/88 backdrop-blur-xl border-b border-[#DCEAF8] pt-safe">
        <div className="max-w-6xl mx-auto h-full flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
            <img
              src={withAppBase('icon.svg?v=3')}
              alt=""
              width={34}
              height={34}
              className="w-8.5 h-8.5 rounded-2xl shrink-0 shadow-[0_4px_12px_-2px_rgba(73,160,232,0.34)]"
            />
            <span className="font-display text-lg sm:text-xl font-extrabold tracking-tight text-[#1D2B44]">
              Local Nest
            </span>
          </div>

          <nav
            className="hidden md:flex items-center gap-1.5 p-1 rounded-full bg-[#EAF2FC] border border-[#D5E6F8] text-sm font-medium"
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
                    ? 'bg-white text-[#1B639E] font-bold shadow-[0_2px_8px_-2px_rgba(30,74,122,0.12)]'
                    : 'text-[#566885] hover:text-[#1D2B44]'
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={onSwitchToCompanion}
              className="px-4 py-1.5 rounded-full text-[#566885] hover:text-[#1B639E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Viewer Mode
            </button>
            <button
              type="button"
              onClick={() => switchTab('settings')}
              className={`px-4 py-1.5 rounded-full transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'settings'
                  ? 'bg-white text-[#1B639E] font-bold shadow-[0_2px_8px_-2px_rgba(30,74,122,0.12)]'
                  : 'text-[#566885] hover:text-[#1D2B44]'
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
                className="min-h-[40px] px-5 py-2 rounded-full bg-[#49A0E8] hover:bg-[#368CD6] text-white text-xs font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-[0_6px_16px_-4px_rgba(73,160,232,0.5)]"
              >
                Start monitor
              </button>
            ) : (
              <button
                type="button"
                onClick={() => controller.stopMonitor(null)}
                className="min-h-[40px] px-5 py-2 rounded-full bg-[#E06469] hover:bg-[#CC5055] text-white text-xs font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-[0_6px_16px_-4px_rgba(224,100,105,0.42)]"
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
        {activeTab !== 'monitor' && (
          <Suspense fallback={<RouteFallback />}>
            {activeTab === 'settings' && <DetectionTab controller={controller} />}
            {activeTab === 'companion' && <CompanionTab controller={controller} />}
          </Suspense>
        )}
      </main>

      {/* Mobile Fixed Thumb-Zone Bottom Tab Bar */}
      <nav
        aria-label="Mobile tabs"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#FFFFFF]/92 backdrop-blur-xl border-t border-[#DCEAF8] pb-safe shadow-[0_-8px_24px_-12px_rgba(30,74,122,0.08)]"
      >
        <div className="grid grid-cols-4 h-[64px] px-2">
          <button
            type="button"
            onClick={() => switchTab('monitor')}
            aria-current={activeTab === 'monitor' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center min-h-[44px] rounded-2xl transition-colors cursor-pointer ${
              activeTab === 'monitor'
                ? 'text-[#1B639E] font-bold'
                : 'text-[#6B7E9B] hover:text-[#1D2B44]'
            }`}
          >
            <span
              className={`px-3.5 py-1 rounded-full transition-colors ${
                activeTab === 'monitor' ? 'bg-[#E3F2FF]' : ''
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
                ? 'text-[#1B639E] font-bold'
                : 'text-[#6B7E9B] hover:text-[#1D2B44]'
            }`}
          >
            <span
              className={`px-3.5 py-1 rounded-full transition-colors ${
                activeTab === 'companion' ? 'bg-[#E3F2FF]' : ''
              }`}
            >
              <Users className="w-4.5 h-4.5" />
            </span>
            <span className="text-[11px] mt-0.5">Companion</span>
          </button>

          <button
            type="button"
            onClick={onSwitchToCompanion}
            className="flex flex-col items-center justify-center min-h-[44px] rounded-2xl text-[#6B7E9B] hover:text-[#1D2B44] transition-colors cursor-pointer"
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
                ? 'text-[#1B639E] font-bold'
                : 'text-[#6B7E9B] hover:text-[#1D2B44]'
            }`}
          >
            <span
              className={`px-3.5 py-1 rounded-full transition-colors ${
                activeTab === 'settings' ? 'bg-[#E3F2FF]' : ''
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
      <div className="min-h-screen text-[#1D2B44]">
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 bg-[#F6FAFF]/88 backdrop-blur-xl border-b border-[#DCEAF8] pt-safe">
          <div className="max-w-6xl mx-auto h-full flex items-center justify-between gap-6">
            <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
              <img
                src={withAppBase('icon.svg?v=3')}
                alt=""
                width={34}
                height={34}
                className="w-8.5 h-8.5 rounded-2xl shrink-0 shadow-[0_4px_12px_-2px_rgba(73,160,232,0.34)]"
              />
              <span className="font-display text-lg sm:text-xl font-extrabold tracking-tight text-[#1D2B44]">
                Local Nest
              </span>
            </div>
            <nav className="hidden md:flex items-center gap-1.5 p-1 rounded-full bg-[#EAF2FC] border border-[#D5E6F8] text-sm font-medium">
              <button
                type="button"
                onClick={() => setViewMode('phone')}
                className="px-4 py-1.5 rounded-full text-[#566885] hover:text-[#1D2B44] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Phone Monitor
              </button>
              <span className="px-4 py-1.5 rounded-full bg-white text-[#1B639E] font-bold shadow-[0_2px_8px_-2px_rgba(30,74,122,0.12)] whitespace-nowrap shrink-0">
                Companion Viewer
              </span>
            </nav>
            <div className="shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('phone')}
                className="min-h-[40px] px-4 py-1.5 rounded-full bg-[#EAF2FC] hover:bg-[#DCEAF9] text-xs font-bold text-[#1D2B44] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Switch to Monitor
              </button>
            </div>
          </div>
        </header>
        <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
          <Suspense fallback={<RouteFallback />}>
            <CompanionViewer onBackToMonitor={() => setViewMode('phone')} />
          </Suspense>
        </main>
      </div>
    );
  }

  return <PhoneMonitorShell onSwitchToCompanion={() => setViewMode('companion')} />;
}
