import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Flame,
  Layers,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  SlidersHorizontal,
  StepForward,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  buildFloodEmergencyMessage,
  buildHumanSosMessage,
  createDefaultConfig,
  PHASE1_PRESETS,
  Phase1PresetId,
} from '../core/scenarios';
import { DualExperimentEngine } from '../core/simulationEngine';
import {
  DeliveryState,
  MessageLayer,
  RetryProfile,
  ScenarioType,
  SimulationConfig,
} from '../core/types';
import { LandingPage } from './LandingPage';

type Phase1Tab = 'overview' | 'simulator' | 'packets' | 'analytics';

function layerBadgeClass(layer: MessageLayer): string {
  if (layer === MessageLayer.L0) return 'text-red-700 font-semibold';
  if (layer === MessageLayer.L1) return 'text-amber-700 font-semibold';
  return 'text-blue-700 font-semibold';
}

function stateBadgeClass(state: DeliveryState): string {
  if (state === DeliveryState.DELIVERED) return 'text-emerald-700 font-medium';
  if (state === DeliveryState.EXPIRED) return 'text-red-700 font-medium';
  if (state === DeliveryState.SUPERSEDED) return 'text-slate-400 font-medium';
  if (state === DeliveryState.IN_FLIGHT) return 'text-blue-700 font-medium';
  return 'text-slate-700';
}

export const Phase1Workspace: React.FC<{
  onOpenPhase2: () => void;
}> = ({ onOpenPhase2 }) => {
  const [activeTab, setActiveTab] = useState<Phase1Tab>('overview');
  const [selectedPreset, setSelectedPreset] = useState<Phase1PresetId>('STANDARD_STORM');
  const [config, setConfig] = useState<SimulationConfig>(() => ({
    ...createDefaultConfig(ScenarioType.FLOOD),
    ...PHASE1_PRESETS[0].patch,
  }));
  const engineRef = useRef<DualExperimentEngine>(
    new DualExperimentEngine(config, 'STANDARD_STORM')
  );
  const [version, setVersion] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const injectCounterRef = useRef(8000);

  const engine = engineRef.current;

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      const eng = engineRef.current;
      if (eng.currentTick >= eng.config.durationTicks) {
        setIsPlaying(false);
        return;
      }
      eng.step(2);
      setVersion((v) => v + 1);
    }, 140);
    return () => window.clearInterval(timer);
  }, [isPlaying]);

  const snapshot = useMemo(() => {
    void version;
    return {
      currentTick: engine.currentTick,
      durationTicks: engine.config.durationTicks,
      windowOpenNow: engine.isWindowOpenAt(engine.currentTick),
      manualOpen: Boolean(engine.manualActiveWindow),
      windows: engine.getActiveWindows(),
      fifoQueue: [...engine.fifo.sender.queue],
      wwQueue: [...engine.windowwise.sender.queue],
      fifoAccepted: Array.from(engine.fifo.receiver.acceptedMessages.values()),
      wwAccepted: Array.from(engine.windowwise.receiver.acceptedMessages.values()),
      fifoEvents: engine.fifo.events.slice(-14).reverse(),
      wwEvents: engine.windowwise.events.slice(-14).reverse(),
      fifoMetrics: engine.computeMetrics(engine.fifo),
      wwMetrics: engine.computeMetrics(engine.windowwise),
      lastWwPacket: engine.windowwise.lastPacket,
    };
  }, [engine, version]);

  const applyPreset = (presetId: Phase1PresetId) => {
    const preset = PHASE1_PRESETS.find((p) => p.id === presetId) ?? PHASE1_PRESETS[0];
    setIsPlaying(false);
    setSelectedPreset(presetId);
    const nextCfg: SimulationConfig = {
      ...createDefaultConfig(preset.scenario),
      ...preset.patch,
    };
    setConfig(nextCfg);
    engine.reset(nextCfg, presetId);
    setVersion((v) => v + 1);
  };

  const updateConfigAndReset = (patch: Partial<SimulationConfig>) => {
    setIsPlaying(false);
    const nextCfg: SimulationConfig = { ...config, ...patch };
    if (nextCfg.maxWindowSec < nextCfg.minWindowSec) {
      nextCfg.maxWindowSec = nextCfg.minWindowSec;
    }
    setConfig(nextCfg);
    engine.reset(nextCfg, selectedPreset);
    setVersion((v) => v + 1);
  };

  const handleInjectFloodEmergency = () => {
    const msg = buildFloodEmergencyMessage({
      messageId: injectCounterRef.current++,
      deviceId: 205,
      createdAtTick: engine.currentTick,
      waterLevelM: 3.88,
      riseRateMPerMin: 0.55,
      reason: 'Manual operator flood spike injected during simulation.',
    });
    engine.ensureDurationHeadroom(engine.currentTick + 160);
    engine.enqueueCustomMessage(msg, engine.currentTick);
    setVersion((v) => v + 1);
  };

  const handleInjectSos = () => {
    const msg = buildHumanSosMessage({
      messageId: injectCounterRef.current++,
      deviceId: 309,
      createdAtTick: engine.currentTick,
      heartRateBpm: 168,
      batteryPct: 38,
      reason: 'Manual Human SOS distress beacon injected during simulation.',
    });
    engine.ensureDurationHeadroom(engine.currentTick + 160);
    engine.enqueueCustomMessage(msg, engine.currentTick);
    setVersion((v) => v + 1);
  };

  const handleToggleManualWindow = () => {
    if (engine.manualActiveWindow) {
      engine.closeManualWindow();
    } else {
      engine.openManualWindow();
    }
    setVersion((v) => v + 1);
  };

  const handleStep = (ticks = 10) => {
    setIsPlaying(false);
    engine.step(ticks);
    setVersion((v) => v + 1);
  };

  const handleRunToEnd = () => {
    setIsPlaying(false);
    engine.runToCompletion();
    setVersion((v) => v + 1);
  };

  const handleReset = () => {
    setIsPlaying(false);
    engine.reset(config, selectedPreset);
    setVersion((v) => v + 1);
  };

  const chartData = [
    {
      metric: 'L0 Delivery (%)',
      FIFO: snapshot.fifoMetrics.l0DeliveryRatePct,
      WindowWise: snapshot.wwMetrics.l0DeliveryRatePct,
    },
    {
      metric: 'Critical Bytes (%)',
      FIFO: snapshot.fifoMetrics.criticalBytesSharePct,
      WindowWise: snapshot.wwMetrics.criticalBytesSharePct,
    },
    {
      metric: 'L0 Mean Latency (ticks)',
      FIFO: snapshot.fifoMetrics.l0MeanLatencyTicks ?? 0,
      WindowWise: snapshot.wwMetrics.l0MeanLatencyTicks ?? 0,
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Three-Zone Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-4 py-3.5 sm:px-6">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            WindowWise
          </button>

          <nav className="flex items-center gap-5 overflow-x-auto text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'overview'
                  ? 'border-teal-600 text-slate-900'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('simulator')}
              className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'simulator'
                  ? 'border-teal-600 text-slate-900'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Simulator
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('packets')}
              className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'packets'
                  ? 'border-teal-600 text-slate-900'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Packets & Queue
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('analytics')}
              className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'analytics'
                  ? 'border-teal-600 text-slate-900'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Analytics
            </button>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => {
                setActiveTab('simulator');
                setIsPlaying(true);
              }}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              Run Simulation
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        {activeTab === 'overview' && (
          <LandingPage
            windowOpenNow={snapshot.windowOpenNow}
            fifoMetrics={snapshot.fifoMetrics}
            wwMetrics={snapshot.wwMetrics}
            onStartSimulation={() => {
              setActiveTab('simulator');
              setIsPlaying(true);
            }}
            onInspectPackets={() => setActiveTab('packets')}
            onOpenPhase2={onOpenPhase2}
          />
        )}

        {activeTab === 'simulator' && (
          <div className="space-y-6">
            {/* Presets & Event Triggers */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <h1 className="text-lg font-bold text-slate-900">
                    Fair Dual-Scheduler Simulator (Phase 1)
                  </h1>
                  <p className="text-xs text-slate-500">
                    Identical queue arrivals, link windows, bitrate, and deterministic drops for
                    both FIFO and WindowWise.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleInjectFloodEmergency}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 whitespace-nowrap"
                  >
                    <Flame className="h-3.5 w-3.5" />
                    Inject Flood L0
                  </button>
                  <button
                    type="button"
                    onClick={handleInjectSos}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 transition-colors hover:bg-amber-100 whitespace-nowrap"
                  >
                    <Activity className="h-3.5 w-3.5" />
                    Inject Human SOS L0
                  </button>
                </div>
              </div>

              {/* Scenario Presets */}
              <div className="mt-4 flex flex-wrap gap-2">
                {PHASE1_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyPreset(p.id)}
                    className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                      selectedPreset === p.id
                        ? 'border-teal-600 bg-teal-50 text-teal-900 font-semibold'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              {/* Playback & Network Controls */}
              <div className="mt-5 grid gap-4 border-t border-slate-200 pt-4 lg:grid-cols-12">
                <div className="flex flex-wrap items-center gap-2 lg:col-span-6">
                  <button
                    type="button"
                    onClick={() => setIsPlaying((p) => !p)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-700 whitespace-nowrap"
                  >
                    {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {isPlaying ? 'Pause' : 'Play'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStep(10)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                  >
                    <StepForward className="h-3.5 w-3.5" />
                    Step 10 ticks
                  </button>
                  <button
                    type="button"
                    onClick={handleRunToEnd}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                    Run to End
                  </button>
                  <button
                    type="button"
                    onClick={handleReset}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleManualWindow}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                      snapshot.manualOpen
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {snapshot.manualOpen ? (
                      <Wifi className="h-3.5 w-3.5" />
                    ) : (
                      <WifiOff className="h-3.5 w-3.5" />
                    )}
                    {snapshot.manualOpen ? 'Close Manual Window' : 'Open Manual Window'}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:col-span-6">
                  <div>
                    <label
                      htmlFor="p1-pkt-loss"
                      className="block text-[11px] font-medium text-slate-500"
                    >
                      Packet Loss ({Math.round(config.packetLossRate * 100)}%)
                    </label>
                    <input
                      id="p1-pkt-loss"
                      type="range"
                      min={0}
                      max={40}
                      value={Math.round(config.packetLossRate * 100)}
                      onChange={(e) =>
                        updateConfigAndReset({ packetLossRate: Number(e.target.value) / 100 })
                      }
                      className="mt-1 w-full accent-teal-600"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="p1-ack-loss"
                      className="block text-[11px] font-medium text-slate-500"
                    >
                      ACK Loss ({Math.round(config.ackLossRate * 100)}%)
                    </label>
                    <input
                      id="p1-ack-loss"
                      type="range"
                      min={0}
                      max={40}
                      value={Math.round(config.ackLossRate * 100)}
                      onChange={(e) =>
                        updateConfigAndReset({ ackLossRate: Number(e.target.value) / 100 })
                      }
                      className="mt-1 w-full accent-teal-600"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="p1-bitrate"
                      className="block text-[11px] font-medium text-slate-500"
                    >
                      Bitrate (bps)
                    </label>
                    <select
                      id="p1-bitrate"
                      value={config.linkBitrateBps}
                      onChange={(e) =>
                        updateConfigAndReset({ linkBitrateBps: Number(e.target.value) })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-xs"
                    >
                      <option value={1200}>1,200 bps</option>
                      <option value={2400}>2,400 bps</option>
                      <option value={4800}>4,800 bps</option>
                      <option value={9600}>9,600 bps</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="p1-retry"
                      className="block text-[11px] font-medium text-slate-500"
                    >
                      Retry Profile
                    </label>
                    <select
                      id="p1-retry"
                      value={config.retryProfile}
                      onChange={(e) =>
                        updateConfigAndReset({ retryProfile: e.target.value as RetryProfile })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs"
                    >
                      <option value={RetryProfile.ADAPTIVE}>Adaptive</option>
                      <option value={RetryProfile.EMERGENCY}>Emergency</option>
                      <option value={RetryProfile.NORMAL}>Normal</option>
                      <option value={RetryProfile.LOW_BATTERY}>Low Battery</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Connectivity Window Timeline */}
              <div className="mt-4 border-t border-slate-200 pt-4">
                <div className="mb-1.5 flex items-center justify-between text-xs text-slate-500">
                  <span>
                    Connectivity Windows · Tick{' '}
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {snapshot.currentTick} / {snapshot.durationTicks}
                    </span>
                  </span>
                  <span
                    className={`font-medium ${
                      snapshot.windowOpenNow ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {snapshot.windowOpenNow ? 'Link Available' : 'Link Disconnected'}
                  </span>
                </div>
                <div className="relative h-5 w-full overflow-hidden rounded-md border border-slate-200 bg-slate-100">
                  {snapshot.windows.map((w) => {
                    const leftPct = Math.min(100, (w.startTick / snapshot.durationTicks) * 100);
                    const widthPct = Math.max(
                      1,
                      Math.min(100 - leftPct, ((w.endTick - w.startTick) / snapshot.durationTicks) * 100)
                    );
                    return (
                      <div
                        key={w.id}
                        className="absolute top-0 bottom-0 bg-emerald-400/55"
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                        title={`Window #${w.id}: tick ${w.startTick}-${w.endTick}`}
                      />
                    );
                  })}
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-slate-900"
                    style={{
                      left: `${Math.min(100, (snapshot.currentTick / snapshot.durationTicks) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Side-by-Side FIFO vs WindowWise */}
            <div className="grid gap-6 lg:grid-cols-2">
              {[
                {
                  title: 'FIFO Scheduler (Baseline)',
                  accent: 'text-slate-800',
                  metrics: snapshot.fifoMetrics,
                  queue: snapshot.fifoQueue,
                  events: snapshot.fifoEvents,
                },
                {
                  title: 'WindowWise Priority Scheduler',
                  accent: 'text-teal-800',
                  metrics: snapshot.wwMetrics,
                  queue: snapshot.wwQueue,
                  events: snapshot.wwEvents,
                },
              ].map((panel) => (
                <div
                  key={panel.title}
                  className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5"
                >
                  <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                    <h2 className={`text-base font-bold ${panel.accent}`}>{panel.title}</h2>
                    <span className="font-mono text-xs text-slate-600 tabular-nums">
                      L0: {panel.metrics.l0Delivered}/{panel.metrics.l0Total} · Delivered:{' '}
                      {panel.metrics.deliveredMessages}/{panel.metrics.totalMessages}
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-4 gap-2 text-xs">
                    <div className="rounded-lg bg-slate-50 p-2.5">
                      <div className="text-slate-500">L0 Delivery</div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums">
                        {panel.metrics.l0DeliveryRatePct}%
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2.5">
                      <div className="text-slate-500">L0 Latency</div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums">
                        {panel.metrics.l0MeanLatencyTicks !== null
                          ? `${panel.metrics.l0MeanLatencyTicks}t`
                          : '—'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2.5">
                      <div className="text-slate-500">Retries</div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums">
                        {panel.metrics.retries}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2.5">
                      <div className="text-slate-500">Expired</div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums">
                        {panel.metrics.expiredCount}
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 max-h-64 overflow-y-auto rounded-lg border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-slate-50 text-slate-500">
                        <tr>
                          <th className="px-3 py-2 font-medium">Msg</th>
                          <th className="px-3 py-2 font-medium">Layer</th>
                          <th className="px-3 py-2 font-medium">Chunks</th>
                          <th className="px-3 py-2 font-medium">State</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {panel.queue.slice(0, 14).map((q) => (
                          <tr key={q.blueprint.messageId} className="hover:bg-slate-50/70">
                            <td className="px-3 py-2 font-mono text-slate-700 tabular-nums">
                              #{q.blueprint.messageId}
                            </td>
                            <td className={`px-3 py-2 ${layerBadgeClass(q.blueprint.layer)}`}>
                              {q.blueprint.layer}
                            </td>
                            <td className="px-3 py-2 font-mono tabular-nums">
                              {q.ackedChunks.length}/{q.totalChunks}
                            </td>
                            <td className={`px-3 py-2 ${stateBadgeClass(q.state)}`}>
                              {q.state}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="mt-4">
                    <div className="text-xs font-medium text-slate-500">Recent Link Events</div>
                    <ul className="mt-1.5 max-h-32 space-y-1 overflow-y-auto text-xs text-slate-600">
                      {panel.events.length === 0 ? (
                        <li className="text-slate-400">Step or Play simulation to observe packets.</li>
                      ) : (
                        panel.events.map((ev) => (
                          <li key={ev.id} className="flex items-baseline gap-2">
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                              t={ev.tick}
                            </span>
                            <span>{ev.detail}</span>
                          </li>
                        ))
                      )}
                    </ul>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'packets' && (
          <div className="space-y-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-lg font-bold text-slate-900">
                    Packetization, Priority Scoring & Receiver ACKs
                  </h1>
                  <p className="mt-1 text-xs text-slate-500">
                    Inspect WindowWise score breakdowns, 12B protocol + 8B transport framing, and
                    receiver reconstruction.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="h-4 w-4 text-slate-400" />
                  <span className="font-mono text-xs text-slate-600 tabular-nums">
                    {snapshot.wwAccepted.length} messages accepted by receiver
                  </span>
                </div>
              </div>

              <div className="mt-5 overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">ID</th>
                      <th className="px-3 py-2.5 font-medium">Tier</th>
                      <th className="px-3 py-2.5 font-medium">Summary</th>
                      <th className="px-3 py-2.5 text-right font-medium">Payload</th>
                      <th className="px-3 py-2.5 text-right font-medium">Score</th>
                      <th className="px-3 py-2.5 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {snapshot.wwQueue.map((item) => (
                      <tr key={item.blueprint.messageId} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2 font-mono text-slate-800 tabular-nums">
                          #{item.blueprint.messageId}
                        </td>
                        <td className={`px-3 py-2 ${layerBadgeClass(item.blueprint.layer)}`}>
                          {item.blueprint.layer}
                        </td>
                        <td className="px-3 py-2 text-slate-700">{item.blueprint.summary}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {item.blueprint.payloadBytes.length}B ({item.totalChunks}c)
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold text-teal-700 tabular-nums">
                          {item.lastScore.toFixed(1)}
                        </td>
                        <td className={`px-3 py-2 ${stateBadgeClass(item.state)}`}>
                          {item.state}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-6">
              <h2 className="text-base font-bold text-slate-900">
                Receiver Accepted & Decoded Payloads (WindowWise)
              </h2>
              <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">Msg</th>
                      <th className="px-3 py-2.5 font-medium">Layer</th>
                      <th className="px-3 py-2.5 font-medium">Chunks</th>
                      <th className="px-3 py-2.5 font-medium">Decoded Frame Preview</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {snapshot.wwAccepted.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-3 py-6 text-center text-slate-400">
                          No frames received yet. Run simulation to decode incoming packets.
                        </td>
                      </tr>
                    ) : (
                      snapshot.wwAccepted.map((rec) => (
                        <tr key={rec.messageId}>
                          <td className="px-3 py-2 font-mono text-slate-800 tabular-nums">
                            #{rec.messageId}
                          </td>
                          <td className={`px-3 py-2 ${layerBadgeClass(rec.layer)}`}>
                            {rec.layer}
                          </td>
                          <td className="px-3 py-2 font-mono tabular-nums">
                            {rec.receivedChunks.length}/{rec.totalChunks}{' '}
                            {rec.isComplete ? '(Complete)' : '(Partial)'}
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                            {rec.decodedPayloadPreview}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'analytics' && (
          <div className="space-y-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-lg font-bold text-slate-900">
                    FIFO vs WindowWise Measured Comparison
                  </h1>
                  <p className="mt-1 text-xs text-slate-500">
                    Quantitative comparison at tick {snapshot.currentTick} under identical link and
                    packet-loss parameters.
                  </p>
                </div>
                <BarChart3 className="h-5 w-5 text-teal-600" />
              </div>

              <div className="mt-6 h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="metric" tick={{ fontSize: 12, fill: '#475569' }} />
                    <YAxis tick={{ fontSize: 12, fill: '#475569' }} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="FIFO" fill="#94a3b8" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="WindowWise" fill="#0d9488" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
