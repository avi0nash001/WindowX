import React, { useEffect, useRef, useState } from 'react';
import {
  clearExperimentStorage,
  loadExperimentFromStorage,
  saveExperimentToStorage,
} from './core/persistence';
import { createDefaultConfig } from './core/scenarios';
import { DualExperimentEngine } from './core/simulationEngine';
import { DatasetPresetId, ReceiverCommandType, ScenarioType, SimulationConfig } from './core/types';
import { LandingPage } from './components/LandingPage';
import { SystemOverviewPage } from './components/SystemOverviewPage';
import { SimulatorPage } from './components/SimulatorPage';
import { PacketExplorerPage } from './components/PacketExplorerPage';
import { ResultsPage } from './components/ResultsPage';

export type AppPage = 'landing' | 'system' | 'simulator' | 'packets' | 'results';

export default function App() {
  const [page, setPage] = useState<AppPage>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') return 'simulator';
    }
    return 'landing';
  });

  const engineRef = useRef<DualExperimentEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current =
      loadExperimentFromStorage() ??
      new DualExperimentEngine(createDefaultConfig(ScenarioType.FLOOD));
  }
  const engine = engineRef.current;

  const [tickVersion, setTickVersion] = useState<number>(0);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [speedMultiplier, setSpeedMultiplier] = useState<number>(2);

  const bumpAndPersist = () => {
    saveExperimentToStorage(engine);
    setTickVersion((v) => v + 1);
  };

  useEffect(() => {
    if (!isRunning) return;
    const intervalMs = Math.max(25, Math.round(100 / speedMultiplier));
    const timer = window.setInterval(() => {
      if (engine.currentTick >= engine.config.durationTicks) {
        setIsRunning(false);
        return;
      }
      engine.step(1);
      bumpAndPersist();
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [isRunning, speedMultiplier, engine]);

  const handleReset = (newConfig?: SimulationConfig) => {
    setIsRunning(false);
    clearExperimentStorage();
    engine.reset(newConfig);
    bumpAndPersist();
  };

  const handleToggleManualWindow = () => {
    if (engine.manualActiveWindow) {
      engine.closeManualWindow();
    } else {
      engine.openManualWindow();
    }
    bumpAndPersist();
  };

  const navItems: Array<{ id: AppPage; label: string; mobileLabel: string }> = [
    { id: 'landing', label: 'Home', mobileLabel: 'Home' },
    { id: 'system', label: 'System Overview', mobileLabel: 'System' },
    { id: 'simulator', label: 'Simulator', mobileLabel: 'Simulator' },
    { id: 'packets', label: 'Packet Explorer', mobileLabel: 'Packets' },
    { id: 'results', label: 'Results', mobileLabel: 'Results' },
  ];

  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col">
      {/* Top Bar: Zone 1 Brand | Zone 2 Nav Links | Zone 3 Primary Action */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-6 px-4 py-3.5 sm:px-6 lg:px-8">
          <a
            href="#home"
            onClick={(e) => {
              e.preventDefault();
              setPage('landing');
            }}
            className="inline-flex items-center gap-2.5 font-display text-lg font-extrabold tracking-tight text-slate-950 whitespace-nowrap shrink-0"
          >
            <svg
              width="26"
              height="26"
              viewBox="0 0 28 28"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
              className="shrink-0"
            >
              <rect width="28" height="28" rx="7" fill="#0F172A" />
              <path
                d="M6 17.5H10.5L13 10.5L16.5 19.5L19 13H22"
                stroke="#14B8A6"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>WindowWise</span>
          </a>

          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6">
            {navItems.map((item) => {
              const active = page === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPage(item.id)}
                  className={`border-b-2 py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-teal-600 text-slate-950'
                      : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-950'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            {page === 'landing' ? (
              <button
                type="button"
                onClick={() => setPage('simulator')}
                className="rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-teal-700 whitespace-nowrap shrink-0"
              >
                Open Simulator
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleReset()}
                className="rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                Reset Run
              </button>
            )}
          </div>
        </div>

        {/* Responsive Mobile Nav Strip */}
        <nav
          aria-label="Mobile navigation"
          className="flex md:hidden items-center justify-between gap-1 border-t border-slate-100 px-2 py-1.5"
        >
          {navItems.map((item) => {
            const active = page === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setPage(item.id)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-teal-50 text-teal-800 font-semibold'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {item.mobileLabel}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content */}
      <main className="flex-1 bg-slate-50/40">
        {page === 'landing' && (
          <LandingPage
            onStartSimulation={() => setPage('simulator')}
            onViewArchitecture={() => setPage('system')}
          />
        )}
        {page === 'system' && (
          <SystemOverviewPage
            engine={engine}
            tickVersion={tickVersion}
            onToggleManualWindow={handleToggleManualWindow}
            onIssueCommand={(type: ReceiverCommandType, parameter: string) => {
              engine.issueReceiverCommand(type, parameter);
              bumpAndPersist();
            }}
            onOpenSimulator={() => setPage('simulator')}
          />
        )}
        {page === 'simulator' && (
          <SimulatorPage
            engine={engine}
            isRunning={isRunning}
            speedMultiplier={speedMultiplier}
            tickVersion={tickVersion}
            onStartPause={() => setIsRunning((r) => !r)}
            onStartLiveStream={() => {
              handleReset({
                ...engine.config,
                scenario: ScenarioType.FLOOD,
              });
              setSpeedMultiplier(2);
              setIsRunning(true);
            }}
            onStep={(ticks) => {
              engine.step(ticks);
              bumpAndPersist();
            }}
            onRunToEnd={() => {
              setIsRunning(false);
              engine.runToCompletion();
              bumpAndPersist();
            }}
            onReset={handleReset}
            onSpeedChange={setSpeedMultiplier}
            onToggleManualWindow={handleToggleManualWindow}
            onInjectHistorical={() => {
              engine.injectHistoricalBacklog();
              bumpAndPersist();
            }}
            onInjectFloodEmergency={() => {
              engine.injectFloodEmergency();
              bumpAndPersist();
            }}
            onInjectHumanSos={() => {
              engine.injectHumanSos('TRAPPED', true);
              bumpAndPersist();
            }}
            onNavigateResults={() => setPage('results')}
            onApplyPreset={(preset: DatasetPresetId) => {
              handleReset({
                ...engine.config,
                scenario: ScenarioType.FLOOD,
                datasetPreset: preset,
              });
            }}
            onLiveSample={(waterLevelM: number, isFaultSpike: boolean) => {
              engine.applyLiveSensorSample(waterLevelM, isFaultSpike);
              bumpAndPersist();
            }}
            onEditDatasetPoint={(tick: number, waterLevelM: number, isFaultSpike: boolean) => {
              engine.manipulateDatasetPoint(tick, waterLevelM, isFaultSpike);
              bumpAndPersist();
            }}
            onUpdateThresholds={(watchM: number, dangerM: number) => {
              engine.manipulateThresholds(watchM, dangerM);
              bumpAndPersist();
            }}
            onAddWindowAt={(startSec: number, durationSec: number) => {
              engine.addCustomWindow(startSec, durationSec);
              bumpAndPersist();
            }}
            onRemoveWindow={(windowId: string) => {
              engine.removeWindow(windowId);
              bumpAndPersist();
            }}
          />
        )}
        {page === 'packets' && (
          <PacketExplorerPage engine={engine} tickVersion={tickVersion} />
        )}
        {page === 'results' && (
          <ResultsPage
            engine={engine}
            tickVersion={tickVersion}
            onRunToEnd={() => {
              setIsRunning(false);
              engine.runToCompletion();
              bumpAndPersist();
            }}
          />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white px-4 py-4 text-center text-xs text-slate-500">
        WindowWise · Team Robo Rangers · Hacker Town · Phase 1 Browser Simulator (All data SIMULATED; state stored locally in browser storage)
      </footer>
    </div>
  );
}
