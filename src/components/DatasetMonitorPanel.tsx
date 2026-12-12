import React, { useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
  ReferenceArea,
} from 'recharts';
import {
  Activity,
  SlidersHorizontal,
  TrendingUp,
  AlertTriangle,
  Zap,
  Plus,
  Minus,
  ChevronDown,
  ChevronRight,
  Radio,
  Play,
} from 'lucide-react';
import { DualExperimentEngine } from '../core/simulationEngine';
import { DatasetPresetId, MessageLayer, ScenarioType } from '../core/types';

interface DatasetMonitorPanelProps {
  engine: DualExperimentEngine;
  isRunning: boolean;
  onStartLiveStream: () => void;
  onApplyPreset: (preset: DatasetPresetId) => void;
  onLiveSample: (waterLevelM: number, isFaultSpike: boolean) => void;
  onEditDatasetPoint: (tick: number, waterLevelM: number, isFaultSpike: boolean) => void;
  onUpdateThresholds: (watchM: number, dangerM: number) => void;
  onAddWindowAt: (startSec: number, durationSec: number) => void;
  onRemoveWindow: (windowId: string) => void;
}

type GraphViewMode = 'SENSOR' | 'DELIVERY' | 'THROUGHPUT';

export const DatasetMonitorPanel: React.FC<DatasetMonitorPanelProps> = ({
  engine,
  isRunning,
  onStartLiveStream,
  onApplyPreset,
  onLiveSample,
  onEditDatasetPoint,
  onUpdateThresholds,
  onAddWindowAt,
  onRemoveWindow,
}) => {
  const [graphMode, setGraphMode] = useState<GraphViewMode>('SENSOR');
  const [selectedTick, setSelectedTick] = useState<number>(180);
  const [pointWaterInput, setPointWaterInput] = useState<number>(3.8);
  const [pointIsFault, setPointIsFault] = useState<boolean>(false);
  const [liveWaterInput, setLiveWaterInput] = useState<number>(2.4);
  const [showTable, setShowTable] = useState<boolean>(false);

  const series = engine.getDatasetMonitorSeries();
  const readings = engine.environment.readings;
  const activeReading =
    readings.find((r) => r.tick === selectedTick) ??
    readings.find((r) => r.tick >= 180) ??
    readings[0];

  useEffect(() => {
    if (activeReading && activeReading.waterLevelM !== undefined) {
      setPointWaterInput(activeReading.waterLevelM);
      setPointIsFault(Boolean(activeReading.faultInjected));
    }
  }, [selectedTick, engine.environment.readings]);

  const latestObserved = [...readings]
    .reverse()
    .find((r) => r.tick <= engine.currentTick);

  useEffect(() => {
    if (latestObserved?.waterLevelM !== undefined && isRunning) {
      setLiveWaterInput(latestObserved.waterLevelM);
    }
  }, [engine.currentTick, isRunning]);

  const watchM = engine.config.thresholds.watchWaterLevelM;
  const dangerM = engine.config.thresholds.dangerWaterLevelM;
  const activePreset = engine.config.datasetPreset ?? 'STANDARD_STORM';

  const handleChartClick = (state: unknown) => {
    const s = state as { activePayload?: Array<{ payload?: { tick?: number; scheduledWaterLevelM?: number; faultInjected?: boolean } }> } | null;
    const payload = s?.activePayload?.[0]?.payload;
    if (payload && typeof payload.tick === 'number') {
      setSelectedTick(payload.tick);
      if (typeof payload.scheduledWaterLevelM === 'number') {
        setPointWaterInput(payload.scheduledWaterLevelM);
      }
      setPointIsFault(Boolean(payload.faultInjected));
    }
  };

  const renderWaterDot = (props: {
    cx?: number;
    cy?: number;
    payload?: { observed?: boolean; faultInjected?: boolean; layerTriggered?: MessageLayer; tick?: number };
  }) => {
    const { cx, cy, payload } = props;
    if (cx === undefined || cy === undefined || !payload?.observed) return <g key={`empty-${cx}-${cy}`} />;
    const isSelected = payload.tick === selectedTick;
    let fill = '#0d9488';
    let r = isSelected ? 6 : 3.5;
    if (payload.faultInjected) {
      fill = '#d97706';
      r = isSelected ? 6.5 : 5;
    } else if (payload.layerTriggered === MessageLayer.L0) {
      fill = '#dc2626';
      r = isSelected ? 7 : 5.5;
    }
    return (
      <circle
        key={`dot-${payload.tick}`}
        cx={cx}
        cy={cy}
        r={r}
        fill={fill}
        stroke={isSelected ? '#0f172a' : '#ffffff'}
        strokeWidth={isSelected ? 2 : 1.5}
      />
    );
  };

  const windowAreas = engine.getActiveWindows().map((w) => {
    const startPoint = series.find((p) => p.tick >= w.startTick) ?? series[0];
    const endPoint = [...series].reverse().find((p) => p.tick <= w.endTick) ?? series[series.length - 1];
    return {
      id: w.id,
      x1: startPoint?.timeSec,
      x2: endPoint?.timeSec,
      startSec: (w.startTick * 0.1).toFixed(1),
      endSec: (w.endTick * 0.1).toFixed(1),
    };
  });

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      {/* Studio Header & Presets */}
      <div className="flex flex-col gap-4 border-b border-slate-100 pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-teal-700">
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            <span>LIVE DATASET MONITOR & GRAPH STUDIO · SIMULATED</span>
          </div>
          <h2 className="mt-1 font-display text-lg font-bold text-slate-950">
            Real-Time Telemetry & Interactive Graph Dataset Controls
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Monitor incoming sensor readings, edit points directly on the graph, move threshold lines, or inject surges and connectivity windows live.
          </p>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onStartLiveStream}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-teal-700 whitespace-nowrap shrink-0"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            Stream Live Demo
          </button>

          <div>
            <label htmlFor="dataset-preset" className="sr-only">
              Dataset Preset
            </label>
            <select
              id="dataset-preset"
              value={activePreset}
              onChange={(e) => onApplyPreset(e.target.value as DatasetPresetId)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-900"
            >
              <option value="STANDARD_STORM">Dataset: Flash Flood Surge</option>
              <option value="GRADUAL_RISE">Dataset: Gradual River Rise</option>
              <option value="MULTI_SPIKE">Dataset: Multi-Spike Fault Test</option>
              <option value="HEAVY_BACKLOG">Dataset: Heavy L2 Backlog</option>
              <option value="MICRO_WINDOWS">Dataset: Micro-Windows (1–2s)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Main 2-Column Interactive Studio */}
      <div className="mt-5 grid gap-6 lg:grid-cols-12">
        {/* Left 7 Cols: Live Chart & Metrics */}
        <div className="space-y-4 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1" role="group" aria-label="Graph dataset mode">
              {([
                ['SENSOR', 'Sensor Stream'],
                ['DELIVERY', 'Queue & Delivery'],
                ['THROUGHPUT', 'Useful Bytes'],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setGraphMode(key)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    graphMode === key
                      ? 'bg-white text-slate-950 shadow-sm'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <span className="text-[11px] text-slate-500">
              Click any point on the graph to select &amp; edit its value
            </span>
          </div>

          {/* Interactive Recharts Canvas */}
          <div className="h-72 w-full rounded-xl border border-slate-200 bg-slate-50/40 p-3">
            {graphMode === 'SENSOR' && engine.config.scenario === ScenarioType.FLOOD ? (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={series} onClick={handleChartClick}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="timeSec" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis
                    domain={[0, 'auto']}
                    tick={{ fontSize: 11, fill: '#475569' }}
                    unit="m"
                  />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  {windowAreas.map(
                    (wa) =>
                      wa.x1 &&
                      wa.x2 && (
                        <ReferenceArea
                          key={wa.id}
                          x1={wa.x1}
                          x2={wa.x2}
                          fill="#10b981"
                          fillOpacity={0.12}
                        />
                      )
                  )}
                  <ReferenceLine
                    y={watchM}
                    stroke="#d97706"
                    strokeDasharray="4 4"
                    label={{ value: `Watch ${watchM.toFixed(1)}m`, position: 'insideTopRight', fontSize: 10, fill: '#b45309' }}
                  />
                  <ReferenceLine
                    y={dangerM}
                    stroke="#dc2626"
                    strokeDasharray="4 4"
                    label={{ value: `Danger ${dangerM.toFixed(1)}m`, position: 'insideTopRight', fontSize: 10, fill: '#b91c1c' }}
                  />
                  <Line
                    type="monotone"
                    dataKey="scheduledWaterLevelM"
                    name="Scheduled Dataset (m)"
                    stroke="#94a3b8"
                    strokeDasharray="4 4"
                    strokeWidth={1.5}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="waterLevelM"
                    name="Live Monitored Level (m)"
                    stroke="#0d9488"
                    strokeWidth={2.5}
                    connectNulls={false}
                    dot={renderWaterDot}
                    activeDot={{ r: 6, stroke: '#0f172a', strokeWidth: 2 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            ) : graphMode === 'DELIVERY' ? (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={series} onClick={handleChartClick}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="timeSec" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Area
                    type="monotone"
                    dataKey="fifoPending"
                    name="FIFO Pending"
                    stroke="#94a3b8"
                    fill="#e2e8f0"
                    fillOpacity={0.4}
                    connectNulls={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="fifoDelivered"
                    name="FIFO Delivered"
                    stroke="#475569"
                    strokeWidth={2}
                    dot={false}
                    connectNulls={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="wwDelivered"
                    name="WindowWise Delivered"
                    stroke="#0d9488"
                    strokeWidth={2.5}
                    dot={false}
                    connectNulls={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={series} onClick={handleChartClick}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="timeSec" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} unit=" B" />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Area
                    type="monotone"
                    dataKey="fifoUsefulBytes"
                    name="FIFO Useful Bytes"
                    stroke="#64748b"
                    fill="#cbd5e1"
                    fillOpacity={0.3}
                    strokeWidth={2}
                    connectNulls={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="wwUsefulBytes"
                    name="WindowWise Useful Bytes"
                    stroke="#0284c7"
                    fill="#bae6fd"
                    fillOpacity={0.35}
                    strokeWidth={2.5}
                    connectNulls={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>

          {/* 4 Live Readout Cards */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500">Live Water Level</div>
              <div className="mt-1 font-mono text-sm font-bold text-slate-950 tabular-nums">
                {latestObserved?.waterLevelM !== undefined
                  ? `${latestObserved.waterLevelM.toFixed(2)} m`
                  : `${latestObserved?.batteryPct.toFixed(0) ?? 82}% Bat`}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500">Rise Rate</div>
              <div className="mt-1 font-mono text-sm font-bold text-slate-950 tabular-nums">
                {latestObserved?.riseRateMPerMin !== undefined
                  ? `${latestObserved.riseRateMPerMin >= 0 ? '+' : ''}${latestObserved.riseRateMPerMin.toFixed(2)} m/m`
                  : 'N/A'}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500">Latest Signal Class</div>
              <div
                className={`mt-1 truncate font-mono text-xs font-bold ${
                  latestObserved?.layerTriggered === MessageLayer.L0
                    ? 'text-red-700'
                    : latestObserved?.faultInjected
                    ? 'text-amber-700'
                    : 'text-teal-700'
                }`}
              >
                {latestObserved?.faultInjected
                  ? 'FAULT ISOLATED'
                  : latestObserved?.layerTriggered
                  ? `${latestObserved.layerTriggered} TRIGGERED`
                  : 'L2 NORMAL'}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500">Scheduled Windows</div>
              <div className="mt-1 font-mono text-sm font-bold text-slate-950 tabular-nums">
                {engine.getActiveWindows().length} windows
              </div>
            </div>
          </div>
        </div>

        {/* Right 5 Cols: Interactive Graph Dataset Manipulation */}
        <div className="space-y-4 lg:col-span-5">
          {/* Control Box 1: Live Stream Injection at Current Tick */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-950">
                <Zap className="h-4 w-4 text-teal-600" aria-hidden="true" />
                <span>Inject Live Reading at t = {(engine.currentTick * 0.1).toFixed(1)}s</span>
              </div>
              <span className="font-mono text-xs font-bold text-teal-700 tabular-nums">
                {liveWaterInput.toFixed(2)} m
              </span>
            </div>

            <div className="mt-2.5 flex items-center gap-2">
              <input
                aria-label="Live sensor water level meters"
                type="range"
                min={0.5}
                max={7.0}
                step={0.1}
                value={liveWaterInput}
                onChange={(e) => setLiveWaterInput(Number(e.target.value))}
                className="w-full accent-teal-600"
              />
              <button
                type="button"
                onClick={() => onLiveSample(liveWaterInput, false)}
                className="rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 whitespace-nowrap shrink-0"
              >
                Inject Now
              </button>
            </div>

            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const next = Number(Math.min(7.0, liveWaterInput + 0.9).toFixed(2));
                  setLiveWaterInput(next);
                  onLiveSample(next, false);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-800 hover:bg-red-100"
              >
                <TrendingUp className="h-3 w-3" aria-hidden="true" />
                Surge +0.9m
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = Number(Math.max(0.5, liveWaterInput - 0.6).toFixed(2));
                  setLiveWaterInput(next);
                  onLiveSample(next, false);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                <Minus className="h-3 w-3" aria-hidden="true" />
                Drop -0.6m
              </button>
              <button
                type="button"
                onClick={() => {
                  const spikeVal = Number((liveWaterInput + 4.5).toFixed(2));
                  onLiveSample(spikeVal, true);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
              >
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                Glitch Spike (+4.5m)
              </button>
            </div>
          </div>

          {/* Control Box 2: Edit Selected Graph Point */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-950">
                <SlidersHorizontal className="h-4 w-4 text-blue-600" aria-hidden="true" />
                <span>Manipulate Graph Point (t = {(selectedTick * 0.1).toFixed(1)}s)</span>
              </div>
              <span className="font-mono text-xs font-bold text-blue-700 tabular-nums">
                {pointWaterInput.toFixed(2)} m
              </span>
            </div>

            <div className="mt-2.5 flex items-center gap-2">
              <input
                aria-label="Selected graph point water level meters"
                type="range"
                min={0.5}
                max={7.5}
                step={0.1}
                value={pointWaterInput}
                onChange={(e) => setPointWaterInput(Number(e.target.value))}
                className="w-full accent-blue-600"
              />
              <button
                type="button"
                onClick={() => onEditDatasetPoint(selectedTick, pointWaterInput, pointIsFault)}
                className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
              >
                Apply Point
              </button>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pointIsFault}
                  onChange={(e) => setPointIsFault(e.target.checked)}
                  className="rounded border-slate-300 accent-amber-600"
                />
                <span>Mark as sensor spike fault</span>
              </label>

              <button
                type="button"
                onClick={() => onAddWindowAt(selectedTick * 0.1, 3)}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                <Radio className="h-3 w-3" aria-hidden="true" />
                + Add 3s Window @ {(selectedTick * 0.1).toFixed(0)}s
              </button>
            </div>
          </div>

          {/* Control Box 3: Threshold Lines & Windows */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="text-xs font-semibold text-slate-950">
              Graph Threshold Lines (Re-evaluates L0 / L1 Live)
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="graph-watch" className="block text-[11px] text-slate-600">
                  Watch Line ({watchM.toFixed(1)} m)
                </label>
                <input
                  id="graph-watch"
                  type="range"
                  min={1.4}
                  max={3.2}
                  step={0.1}
                  value={watchM}
                  onChange={(e) => onUpdateThresholds(Number(e.target.value), dangerM)}
                  className="mt-1 w-full accent-amber-600"
                />
              </div>
              <div>
                <label htmlFor="graph-danger" className="block text-[11px] text-slate-600">
                  Danger Line ({dangerM.toFixed(1)} m)
                </label>
                <input
                  id="graph-danger"
                  type="range"
                  min={2.5}
                  max={4.8}
                  step={0.1}
                  value={dangerM}
                  onChange={(e) => onUpdateThresholds(watchM, Number(e.target.value))}
                  className="mt-1 w-full accent-red-600"
                />
              </div>
            </div>

            {engine.environment.windows.length > 0 && (
              <div className="mt-3 border-t border-slate-200 pt-2.5">
                <div className="text-[11px] font-medium text-slate-500">
                  Active Connectivity Windows (click × to remove):
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {engine.environment.windows.map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => onRemoveWindow(w.id)}
                      title="Click to remove this connectivity window from the graph"
                      className="rounded-md border border-emerald-200 bg-white px-2 py-0.5 font-mono text-[11px] text-emerald-800 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                    >
                      {(w.startTick * 0.1).toFixed(1)}–{(w.endTick * 0.1).toFixed(1)}s ×
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Expandable Editable Dataset Table */}
      <div className="mt-5 border-t border-slate-100 pt-4">
        <button
          type="button"
          onClick={() => setShowTable((v) => !v)}
          aria-expanded={showTable}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-950"
        >
          {showTable ? (
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          )}
          {showTable
            ? 'Hide Editable Sensor Dataset Table'
            : `Show & Edit Full Sensor Dataset Table (${readings.length} readings)`}
        </button>

        {showTable && (
          <div className="mt-3 max-h-64 overflow-x-auto overflow-y-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2 font-semibold">Time</th>
                  <th className="px-4 py-2 font-semibold text-right">Water (m)</th>
                  <th className="px-4 py-2 font-semibold text-right">Rise Rate</th>
                  <th className="px-4 py-2 font-semibold">Classification / Layer</th>
                  <th className="px-4 py-2 font-semibold text-right">Quick Manipulate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {readings.map((r) => (
                  <tr
                    key={r.tick}
                    className={
                      r.tick === selectedTick ? 'bg-blue-50/50' : 'hover:bg-slate-50'
                    }
                  >
                    <td className="px-4 py-2 font-mono tabular-nums text-slate-700">
                      {(r.tick * 0.1).toFixed(1)}s
                    </td>
                    <td className="px-4 py-2 text-right font-mono font-semibold tabular-nums text-slate-950">
                      {r.waterLevelM !== undefined ? `${r.waterLevelM.toFixed(2)} m` : 'N/A'}
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-600">
                      {r.riseRateMPerMin !== undefined ? `${r.riseRateMPerMin.toFixed(2)} m/m` : '—'}
                    </td>
                    <td className="px-4 py-2 text-slate-700">
                      {r.faultInjected
                        ? 'FAULT ISOLATED (L1)'
                        : r.layerTriggered
                        ? `${r.layerTriggered} · ${r.classification ?? 'Evaluated'}`
                        : 'Normal Variation'}
                    </td>
                    <td className="px-4 py-2 text-right">
                      {r.waterLevelM !== undefined && (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTick(r.tick);
                              onEditDatasetPoint(r.tick, Math.max(0.5, r.waterLevelM! - 0.5), false);
                            }}
                            className="inline-flex items-center rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-700 hover:bg-slate-100"
                            title="Decrease by 0.5m"
                          >
                            <Minus className="h-3 w-3" aria-hidden="true" />
                            0.5
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTick(r.tick);
                              onEditDatasetPoint(r.tick, r.waterLevelM! + 0.5, false);
                            }}
                            className="inline-flex items-center rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-700 hover:bg-slate-100"
                            title="Increase by 0.5m"
                          >
                            <Plus className="h-3 w-3" aria-hidden="true" />
                            0.5
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTick(r.tick);
                              onEditDatasetPoint(r.tick, r.waterLevelM! + 4.5, true);
                            }}
                            className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-mono text-[11px] text-amber-800 hover:bg-amber-100"
                            title="Inject sensor spike at this timestamp"
                          >
                            Spike
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
