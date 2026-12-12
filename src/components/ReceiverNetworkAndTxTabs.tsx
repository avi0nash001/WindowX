import React, { useState } from 'react';
import {
  Play,
  RotateCcw,
  SkipForward,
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
  BackendStateSnapshot,
  NetworkConfigPatch,
  Phase2ScenarioType,
} from '../core/phase2Types';
import { DeliveryState, MessageLayer, RetryProfile } from '../core/types';

export const NetworkSimulatorTab: React.FC<{
  state: BackendStateSnapshot;
  onUpdateNetwork: (patch: NetworkConfigPatch) => Promise<void>;
  onToggleWindow: () => Promise<void>;
  onStep: (ticks: number) => Promise<void>;
  onRunToEnd: () => Promise<void>;
  onReset: () => Promise<void>;
  onStartGuidedDemo: (scenario: Phase2ScenarioType) => Promise<void>;
}> = ({
  state,
  onUpdateNetwork,
  onToggleWindow,
  onStep,
  onRunToEnd,
  onReset,
  onStartGuidedDemo,
}) => {
  const [busy, setBusy] = useState(false);
  const sim = state.simulation;
  const cfg = sim.config;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Intermittent Wireless Link & Window Controls
            </h2>
            <p className="text-xs text-slate-500">
              Adjust packet loss, ACK loss, link bitrate, and manual connectivity windows for the
              active Phase 2 telemetry session.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => onStartGuidedDemo(state.selectedScenario))}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            Run Guided Demo ({state.selectedScenario.replace('_', ' ')})
          </button>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="p2-pkt-loss" className="block text-xs font-medium text-slate-600">
              Packet Loss ({Math.round(cfg.packetLossRate * 100)}%)
            </label>
            <input
              id="p2-pkt-loss"
              type="range"
              min={0}
              max={50}
              value={Math.round(cfg.packetLossRate * 100)}
              onChange={(e) =>
                void onUpdateNetwork({ packetLossRate: Number(e.target.value) / 100 })
              }
              className="mt-2 w-full accent-teal-600"
            />
          </div>

          <div>
            <label htmlFor="p2-ack-loss" className="block text-xs font-medium text-slate-600">
              ACK Return Loss ({Math.round(cfg.ackLossRate * 100)}%)
            </label>
            <input
              id="p2-ack-loss"
              type="range"
              min={0}
              max={50}
              value={Math.round(cfg.ackLossRate * 100)}
              onChange={(e) =>
                void onUpdateNetwork({ ackLossRate: Number(e.target.value) / 100 })
              }
              className="mt-2 w-full accent-teal-600"
            />
          </div>

          <div>
            <label htmlFor="p2-bitrate" className="block text-xs font-medium text-slate-600">
              Link Bitrate (bps)
            </label>
            <select
              id="p2-bitrate"
              value={cfg.linkBitrateBps}
              onChange={(e) => void onUpdateNetwork({ linkBitrateBps: Number(e.target.value) })}
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
            >
              <option value={1200}>1,200 bps</option>
              <option value={2400}>2,400 bps</option>
              <option value={4800}>4,800 bps</option>
              <option value={9600}>9,600 bps</option>
              <option value={19200}>19,200 bps</option>
            </select>
          </div>

          <div>
            <label htmlFor="p2-retry" className="block text-xs font-medium text-slate-600">
              Retry Profile
            </label>
            <select
              id="p2-retry"
              value={cfg.retryProfile}
              onChange={(e) =>
                void onUpdateNetwork({ retryProfile: e.target.value as RetryProfile })
              }
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
            >
              <option value={RetryProfile.ADAPTIVE}>Adaptive</option>
              <option value={RetryProfile.EMERGENCY}>Emergency</option>
              <option value={RetryProfile.NORMAL}>Normal</option>
              <option value={RetryProfile.LOW_BATTERY}>Low Battery</option>
            </select>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-4">
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => onStep(10))}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <StepForward className="h-3.5 w-3.5" />
            Step 10 ticks
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => run(onRunToEnd)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <SkipForward className="h-3.5 w-3.5" />
            Run to End
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => run(onToggleWindow)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold ${
              sim.manualWindowOpen
                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            {sim.manualWindowOpen ? (
              <Wifi className="h-3.5 w-3.5" />
            ) : (
              <WifiOff className="h-3.5 w-3.5" />
            )}
            {sim.manualWindowOpen ? 'Close Manual Window' : 'Open Manual Window'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => run(onReset)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Session Data
          </button>
        </div>
      </div>
    </div>
  );
};

export const TransmissionMonitorTab: React.FC<{
  state: BackendStateSnapshot;
}> = ({ state }) => {
  const { fifo, windowwise } = state.simulation;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {[
        { title: 'FIFO Baseline Queue & Receiver', side: fifo, highlight: 'text-slate-900' },
        { title: 'WindowWise Priority Queue & Receiver', side: windowwise, highlight: 'text-teal-800' },
      ].map(({ title, side, highlight }) => (
        <div key={title} className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h2 className={`text-base font-bold ${highlight}`}>{title}</h2>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {side.deliveredCount}/{side.queueSize} delivered · {side.retries} retries
            </span>
          </div>

          <p className="mt-2 text-xs text-slate-600">{side.lastAckStatus}</p>

          <div className="mt-3 max-h-64 overflow-y-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-medium">Msg</th>
                  <th className="px-3 py-2 font-medium">Tier</th>
                  <th className="px-3 py-2 font-medium">Chunks</th>
                  <th className="px-3 py-2 text-right font-medium">Score</th>
                  <th className="px-3 py-2 font-medium">State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {side.queue.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-6 text-center text-slate-400">
                      Queue is empty. Submit records from Laptop B or run Guided Demo.
                    </td>
                  </tr>
                ) : (
                  side.queue.slice(0, 20).map((q) => (
                    <tr key={q.messageId}>
                      <td className="px-3 py-2 font-mono tabular-nums">#{q.messageId}</td>
                      <td
                        className={`px-3 py-2 font-semibold ${
                          q.layer === MessageLayer.L0
                            ? 'text-red-700'
                            : q.layer === MessageLayer.L1
                            ? 'text-amber-700'
                            : 'text-blue-700'
                        }`}
                      >
                        {q.layer}
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums">
                        {q.ackedChunksCount}/{q.totalChunks}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {q.lastScore.toFixed(0)}
                      </td>
                      <td
                        className={`px-3 py-2 font-medium ${
                          q.state === DeliveryState.DELIVERED
                            ? 'text-emerald-700'
                            : q.state === DeliveryState.EXPIRED
                            ? 'text-red-700'
                            : 'text-slate-700'
                        }`}
                      >
                        {q.state}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
};

export const MeasuredResultsTab: React.FC<{
  state: BackendStateSnapshot;
}> = ({ state }) => {
  const { fifo, windowwise } = state.simulation.metrics;

  const data = [
    { name: 'L0 Delivery %', FIFO: fifo.l0DeliveryRatePct, WindowWise: windowwise.l0DeliveryRatePct },
    {
      name: 'Critical Bytes %',
      FIFO: fifo.criticalBytesSharePct,
      WindowWise: windowwise.criticalBytesSharePct,
    },
    {
      name: 'L0 Latency (ticks)',
      FIFO: fifo.l0MeanLatencyTicks ?? 0,
      WindowWise: windowwise.l0MeanLatencyTicks ?? 0,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="text-base font-bold text-slate-900">
          Measured FIFO vs WindowWise Performance
        </h2>
        <div className="mt-4 h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#475569' }} />
              <YAxis tick={{ fontSize: 12, fill: '#475569' }} />
              <Tooltip />
              <Legend />
              <Bar dataKey="FIFO" fill="#94a3b8" radius={[6, 6, 0, 0]} isAnimationActive={false} />
              <Bar dataKey="WindowWise" fill="#0d9488" radius={[6, 6, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white p-6">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500">
            <tr>
              <th className="px-3 py-2 font-medium">Metric</th>
              <th className="px-3 py-2 text-right font-medium">FIFO</th>
              <th className="px-3 py-2 text-right font-medium">WindowWise</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
            <tr>
              <td className="px-3 py-2.5 font-sans font-medium text-slate-800">
                L0 Critical Delivered
              </td>
              <td className="px-3 py-2.5 text-right">
                {fifo.l0Delivered} / {fifo.l0Total} ({fifo.l0DeliveryRatePct}%)
              </td>
              <td className="px-3 py-2.5 text-right font-semibold text-teal-700">
                {windowwise.l0Delivered} / {windowwise.l0Total} ({windowwise.l0DeliveryRatePct}%)
              </td>
            </tr>
            <tr>
              <td className="px-3 py-2.5 font-sans font-medium text-slate-800">
                L0 Mean Latency
              </td>
              <td className="px-3 py-2.5 text-right">
                {fifo.l0MeanLatencyTicks !== null ? `${fifo.l0MeanLatencyTicks} ticks` : '—'}
              </td>
              <td className="px-3 py-2.5 text-right font-semibold text-teal-700">
                {windowwise.l0MeanLatencyTicks !== null
                  ? `${windowwise.l0MeanLatencyTicks} ticks`
                  : '—'}
              </td>
            </tr>
            <tr>
              <td className="px-3 py-2.5 font-sans font-medium text-slate-800">
                Critical Bytes Share
              </td>
              <td className="px-3 py-2.5 text-right">{fifo.criticalBytesSharePct}%</td>
              <td className="px-3 py-2.5 text-right font-semibold text-teal-700">
                {windowwise.criticalBytesSharePct}%
              </td>
            </tr>
            <tr>
              <td className="px-3 py-2.5 font-sans font-medium text-slate-800">Total Bytes Sent</td>
              <td className="px-3 py-2.5 text-right">{fifo.totalBytesTransmitted} B</td>
              <td className="px-3 py-2.5 text-right">{windowwise.totalBytesTransmitted} B</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
};
