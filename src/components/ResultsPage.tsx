import React from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  LineChart,
  Line,
} from 'recharts';
import {
  Download,
  Play,
  Clock,
  ShieldCheck,
  Database,
  Zap,
  HelpCircle,
  CheckCircle2,
} from 'lucide-react';
import { DualExperimentEngine } from '../core/simulationEngine';
import { DeliveryState } from '../core/types';

interface ResultsPageProps {
  engine: DualExperimentEngine;
  tickVersion: number;
  onRunToEnd: () => void;
}

export const ResultsPage: React.FC<ResultsPageProps> = ({ engine, onRunToEnd }) => {
  const fifo = engine.computeMetrics(engine.fifo);
  const ww = engine.computeMetrics(engine.windowwise);
  const isFinished = engine.currentTick >= engine.config.durationTicks;

  const handleDownloadCsv = () => {
    const csv = engine.exportResultsToCsv();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `windowwise-seed-${engine.config.seed}-${engine.config.scenario.toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const bytesChartData = [
    {
      metric: 'Useful Bytes',
      FIFO: fifo.usefulBytesDelivered,
      WindowWise: ww.usefulBytesDelivered,
    },
    {
      metric: 'Total Wire Bytes',
      FIFO: fifo.totalBytesTransmitted,
      WindowWise: ww.totalBytesTransmitted,
    },
    {
      metric: 'Energy (mJ)',
      FIFO: Math.round(fifo.estimatedEnergyMj),
      WindowWise: Math.round(ww.estimatedEnergyMj),
    },
  ];

  // Build actual delivery progression timeline from ACK timestamps
  const timelineBuckets: Array<{
    timeSec: string;
    fifoMsgs: number;
    wwMsgs: number;
    waterLevel?: number;
  }> = [];

  const maxTick = Math.max(engine.currentTick, 10);
  const stepBucket = Math.max(20, Math.floor(maxTick / 12));
  for (let t = 0; t <= maxTick; t += stepBucket) {
    const fifoDone = engine.fifo.sender.queue.filter(
      (q) => q.state === DeliveryState.DELIVERED && (q.deliveredAtTick ?? Infinity) <= t
    ).length;
    const wwDone = engine.windowwise.sender.queue.filter(
      (q) => q.state === DeliveryState.DELIVERED && (q.deliveredAtTick ?? Infinity) <= t
    ).length;
    const reading = [...engine.environment.readings].reverse().find((r) => r.tick <= t);

    timelineBuckets.push({
      timeSec: `${(t * 0.1).toFixed(0)}s`,
      fifoMsgs: fifoDone,
      wwMsgs: wwDone,
      waterLevel: reading?.waterLevelM,
    });
  }

  const formatMsOrNever = (val: number | null) => {
    if (val === null) return 'NEVER';
    return `${(val / 1000).toFixed(2)} s`;
  };

  const metricRows: Array<{
    label: string;
    fifoVal: string;
    wwVal: string;
    note: string;
    tooltip: string;
  }> = [
    {
      label: 'Critical Delivery Time (First L0)',
      fifoVal:
        fifo.timeToFirstCriticalMs === null
          ? 'NEVER'
          : `${(fifo.timeToFirstCriticalMs / 1000).toFixed(2)} s (${fifo.timeToFirstCriticalMs} ms)`,
      wwVal:
        ww.timeToFirstCriticalMs === null
          ? 'NEVER'
          : `${(ww.timeToFirstCriticalMs / 1000).toFixed(2)} s (${ww.timeToFirstCriticalMs} ms)`,
      note: 'Displays NEVER if no L0 message received a verified ACK before run end',
      tooltip: 'Elapsed time from when the critical L0 alert was created until its ACK returned.',
    },
    {
      label: 'Critical Messages Delivered Before Deadline',
      fifoVal: `${fifo.criticalDeliveredBeforeDeadline} / ${fifo.criticalTotal}`,
      wwVal: `${ww.criticalDeliveredBeforeDeadline} / ${ww.criticalTotal}`,
      note:
        fifo.sosTotal > 0
          ? `SOS w/ GPS full delivery: FIFO ${fifo.sosFullyDelivered}/${fifo.sosTotal}, WW ${ww.sosFullyDelivered}/${ww.sosTotal}`
          : 'Measured strictly against each L0 message deadline',
      tooltip: 'Count of L0 emergency alerts verified at the receiver before their emergency deadline.',
    },
    {
      label: 'Useful Bytes Delivered',
      fifoVal: `${fifo.usefulBytesDelivered} B`,
      wwVal: `${ww.usefulBytesDelivered} B`,
      note: 'Unique application payload bytes verified at the receiver',
      tooltip: 'Excludes packet headers, framing overhead, retries, and duplicate bytes.',
    },
    {
      label: 'Total Bytes Transmitted',
      fifoVal: `${fifo.totalBytesTransmitted} B`,
      wwVal: `${ww.totalBytesTransmitted} B`,
      note: 'All framed wire bytes transmitted (including headers & retries)',
      tooltip: 'Every byte sent over the radio link including 8B header, 2B framing, and retransmissions.',
    },
    {
      label: 'Average Information Age (AoI)',
      fifoVal:
        fifo.averageAgeOfInformationMs !== null
          ? `${(fifo.averageAgeOfInformationMs / 1000).toFixed(2)} s`
          : 'N/A',
      wwVal:
        ww.averageAgeOfInformationMs !== null
          ? `${(ww.averageAgeOfInformationMs / 1000).toFixed(2)} s`
          : 'N/A',
      note: 'Mean (ACK reception time minus message creation time)',
      tooltip: 'Lower AoI means information reaches the receiver fresher on average.',
    },
    {
      label: 'Retries',
      fifoVal: String(fifo.retries),
      wwVal: String(ww.retries),
      note: 'Automatic stop-and-wait retransmissions triggered on ACK timeout',
      tooltip: 'Occurs when either the forward packet or returning ACK is lost or cut off by window closure.',
    },
    {
      label: 'Duplicates Blocked at Receiver',
      fifoVal: String(fifo.duplicateTransmissions),
      wwVal: String(ww.duplicateTransmissions),
      note: 'Suppressed without double-storage; matching ACK re-sent',
      tooltip: 'When an ACK is lost, the sender retries safely and the receiver ignores duplicate storage.',
    },
    {
      label: 'Delivered & Undelivered Messages',
      fifoVal: `${fifo.totalMessages - fifo.undeliveredMessages} del · ${fifo.undeliveredMessages} undel`,
      wwVal: `${ww.totalMessages - ww.undeliveredMessages} del · ${ww.undeliveredMessages} undel`,
      note: `Out of ${ww.totalMessages} generated or manually injected messages`,
      tooltip: 'Delivered counts ACK-verified messages; undelivered includes queued, partial, expired L1, or superseded messages.',
    },
    {
      label: 'Estimated Energy Consumption (Analytical)',
      fifoVal: `${fifo.estimatedEnergyMj.toFixed(1)} mJ`,
      wwVal: `${ww.estimatedEnergyMj.toFixed(1)} mJ`,
      note: 'Analytical radio model based on TX / RX-wait / Idle ticks (see assumptions)',
      tooltip: 'Calculated mathematically from active radio ticks, not measured from physical hardware.',
    },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="text-xs font-medium text-teal-700">
            SIMULATED ANALYTICS · Scenario: {engine.config.scenario} · Seed{' '}
            <span className="font-mono tabular-nums">{engine.config.seed}</span>
          </div>
          <h1 className="mt-1 font-display text-2xl font-bold text-slate-950">
            Experiment Results & Performance Comparison
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Side-by-side metrics collected from identical simulated network conditions (t ={' '}
            <span className="font-mono tabular-nums">{(engine.currentTick * 0.1).toFixed(1)}s</span>{' '}
            / <span className="font-mono tabular-nums">{(engine.config.durationTicks * 0.1).toFixed(1)}s</span>).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {!isFinished && (
            <button
              type="button"
              onClick={onRunToEnd}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-teal-700 whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              Complete Simulation Run
            </button>
          )}
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 shadow-sm hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Plain-English Takeaway Card */}
      <section className="rounded-2xl border border-teal-200 bg-teal-50/40 px-6 py-4 text-sm text-slate-800 shadow-sm">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-teal-700" aria-hidden="true" />
          <div>
            <span className="font-semibold text-slate-950">Plain-English Takeaway: </span>
            {ww.timeToFirstCriticalMs === null && fifo.timeToFirstCriticalMs === null ? (
              <span>
                No critical L0 alert has been acknowledged yet. Run the simulation further or open a connectivity window.
              </span>
            ) : ww.timeToFirstCriticalMs !== null && fifo.timeToFirstCriticalMs === null ? (
              <span>
                WindowWise delivered the first critical L0 emergency in{' '}
                <strong className="font-mono">{(ww.timeToFirstCriticalMs / 1000).toFixed(2)} s</strong>, while FIFO never delivered the critical alert during the simulated windows (<strong className="font-mono">NEVER</strong>).
              </span>
            ) : ww.timeToFirstCriticalMs !== null && fifo.timeToFirstCriticalMs !== null ? (
              <span>
                Under identical seed <span className="font-mono">{engine.config.seed}</span> conditions, WindowWise delivered the first critical L0 alert in{' '}
                <strong className="font-mono">{(ww.timeToFirstCriticalMs / 1000).toFixed(2)} s</strong> vs FIFO&apos;s{' '}
                <strong className="font-mono">{(fifo.timeToFirstCriticalMs / 1000).toFixed(2)} s</strong> (deadlines met: WindowWise{' '}
                <strong className="font-mono">{ww.criticalDeliveredBeforeDeadline}/{ww.criticalTotal}</strong> vs FIFO{' '}
                <strong className="font-mono">{fifo.criticalDeliveredBeforeDeadline}/{fifo.criticalTotal}</strong>).
              </span>
            ) : (
              <span>
                FIFO delivered the first L0 alert in{' '}
                <strong className="font-mono">{((fifo.timeToFirstCriticalMs ?? 0) / 1000).toFixed(2)} s</strong>, while WindowWise has not yet delivered L0.
              </span>
            )}
          </div>
        </div>
      </section>

      {/* Top KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Critical Delivery Time</span>
            <Clock className="h-4 w-4 text-blue-600" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div className="mt-3 flex items-baseline justify-between font-mono text-sm">
            <span className="text-slate-500">FIFO</span>
            <span
              className={
                fifo.timeToFirstCriticalMs === null
                  ? 'font-bold text-red-700'
                  : 'font-semibold text-slate-900'
              }
            >
              {formatMsOrNever(fifo.timeToFirstCriticalMs)}
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline justify-between font-mono text-sm">
            <span className="font-semibold text-teal-700">WindowWise</span>
            <span
              className={
                ww.timeToFirstCriticalMs === null
                  ? 'font-bold text-red-700'
                  : 'font-bold text-emerald-700'
              }
            >
              {formatMsOrNever(ww.timeToFirstCriticalMs)}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>L0 Within Deadline</span>
            <ShieldCheck className="h-4 w-4 text-teal-600" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div className="mt-3 flex items-baseline justify-between font-mono text-sm">
            <span className="text-slate-500">FIFO</span>
            <span className="font-semibold text-slate-900 tabular-nums">
              {fifo.criticalDeliveredBeforeDeadline} / {fifo.criticalTotal}
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline justify-between font-mono text-sm">
            <span className="font-semibold text-teal-700">WindowWise</span>
            <span className="font-bold text-slate-950 tabular-nums">
              {ww.criticalDeliveredBeforeDeadline} / {ww.criticalTotal}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Useful / Total Bytes</span>
            <Database className="h-4 w-4 text-blue-600" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div className="mt-3 flex items-baseline justify-between font-mono text-sm">
            <span className="text-slate-500">FIFO</span>
            <span className="font-semibold text-slate-900 tabular-nums">
              {fifo.usefulBytesDelivered} / {fifo.totalBytesTransmitted} B
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline justify-between font-mono text-sm">
            <span className="font-semibold text-teal-700">WindowWise</span>
            <span className="font-bold text-slate-950 tabular-nums">
              {ww.usefulBytesDelivered} / {ww.totalBytesTransmitted} B
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Estimated Radio Energy</span>
            <Zap className="h-4 w-4 text-amber-600" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div className="mt-3 flex items-baseline justify-between font-mono text-sm">
            <span className="text-slate-500">FIFO</span>
            <span className="font-semibold text-slate-900 tabular-nums">
              {fifo.estimatedEnergyMj.toFixed(1)} mJ
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline justify-between font-mono text-sm">
            <span className="font-semibold text-teal-700">WindowWise</span>
            <span className="font-bold text-slate-950 tabular-nums">
              {ww.estimatedEnergyMj.toFixed(1)} mJ
            </span>
          </div>
        </div>
      </div>

      {/* Comparison Charts */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="font-display text-base font-semibold text-slate-950">
            Bytes & Energy Comparison
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Useful application bytes delivered vs total link bytes transmitted and estimated energy
          </p>
          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={bytesChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="metric" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="FIFO" fill="#64748b" radius={[4, 4, 0, 0]} />
                <Bar dataKey="WindowWise" fill="#0d9488" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="font-display text-base font-semibold text-slate-950">
            Cumulative Messages Delivered Over Time
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Verified ACK deliveries across identical intermittent connectivity windows
          </p>
          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={timelineBuckets}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="timeSec" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line
                  type="monotone"
                  dataKey="fifoMsgs"
                  name="FIFO Delivered"
                  stroke="#64748b"
                  strokeWidth={2}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="wwMsgs"
                  name="WindowWise Delivered"
                  stroke="#0284c7"
                  strokeWidth={2.5}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Complete 9-Metric Table */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-6 py-4">
          <h2 className="font-display text-base font-semibold text-slate-950">
            All 9 Comparative Benchmark Metrics
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Hover any help icon for a beginner-friendly explanation of how the metric is measured.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-6 py-3 font-semibold">Metric</th>
                <th className="px-4 py-3 font-semibold text-right">FIFO</th>
                <th className="px-4 py-3 font-semibold text-right">WindowWise</th>
                <th className="px-6 py-3 font-semibold">Plain-English Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {metricRows.map((row) => (
                <tr key={row.label} className="hover:bg-slate-50">
                  <td className="px-6 py-3 font-medium text-slate-900">
                    <span className="inline-flex items-center gap-1.5">
                      <span>{row.label}</span>
                      <span title={row.tooltip}>
                        <HelpCircle className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      </span>
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums">
                    {row.fifoVal}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold text-teal-800 tabular-nums">
                    {row.wwVal}
                  </td>
                  <td className="px-6 py-3 text-slate-500">{row.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Configuration & Energy Assumptions */}
      <div className="grid gap-6 md:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="font-display text-sm font-semibold text-slate-950">
            Reproducible Experiment Configuration
          </h2>
          <dl className="mt-3 grid grid-cols-2 gap-y-2.5 text-xs">
            <dt className="text-slate-500">Scenario</dt>
            <dd className="font-mono text-slate-900">{engine.config.scenario}</dd>
            <dt className="text-slate-500">PRNG Seed</dt>
            <dd className="font-mono text-slate-900 tabular-nums">{engine.config.seed}</dd>
            <dt className="text-slate-500">Packet / ACK Loss</dt>
            <dd className="font-mono text-slate-900 tabular-nums">
              {Math.round(engine.config.packetLossRate * 100)}% /{' '}
              {Math.round(engine.config.ackLossRate * 100)}%
            </dd>
            <dt className="text-slate-500">Link Bitrate / Retry Profile</dt>
            <dd className="font-mono text-slate-900 tabular-nums">
              {engine.config.linkBitrateBps} bps · {engine.config.retryProfile}
            </dd>
          </dl>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="font-display text-sm font-semibold text-slate-950">
            Energy Model Assumptions (Not Measured Hardware Power)
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            {ww.energyAssumptions.note}
          </p>
          <div className="mt-3 flex flex-wrap gap-4 font-mono text-xs text-slate-700 tabular-nums">
            <span>TX Active: {ww.energyAssumptions.txPowerMw} mW</span>
            <span>RX Wait: {ww.energyAssumptions.rxWaitPowerMw} mW</span>
            <span>Idle MCU: {ww.energyAssumptions.idlePowerMw} mW</span>
          </div>
        </section>
      </div>
    </div>
  );
};
