import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  Download,
  Mail,
  MessageSquare,
  Save,
  Send,
  SlidersHorizontal,
} from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { getHistoryExportUrl } from '../core/apiClient';
import { getPhase2ScenarioLabel } from '../core/phase2Classifier';
import {
  BackendStateSnapshot,
  NotificationChannel,
  NotificationChannelConfig,
  Phase2ScenarioType,
  Phase2ThresholdsConfig,
} from '../core/phase2Types';
import { MessageLayer } from '../core/types';

export const LiveMonitoringTab: React.FC<{
  state: BackendStateSnapshot;
}> = ({ state }) => {
  const [stationFilter, setStationFilter] = useState<string>('ALL');
  const scenario = state.selectedScenario;

  const scenarioRecords = useMemo(() => {
    return state.ingestedRecords.filter((r) => {
      if (r.scenario !== scenario) return false;
      if (stationFilter !== 'ALL' && r.stationId !== stationFilter) return false;
      return true;
    });
  }, [state.ingestedRecords, scenario, stationFilter]);

  const latest =
    scenarioRecords.length > 0 ? scenarioRecords[scenarioRecords.length - 1] : null;

  const chartData = scenarioRecords.slice(-40).map((r) => ({
    label: `${r.stationId} #${r.sequenceId}`,
    water: r.waterLevelM ?? null,
    rain: r.rainfallMmHr ?? null,
    pm25: r.pm25Ugm3 ?? null,
    aqi: r.aqi ?? null,
    fill: r.fillLevelPct ?? null,
    methane: r.methanePpm ?? null,
    baseline: r.baselineValue,
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Live Telemetry — {getPhase2ScenarioLabel(scenario)}
          </h2>
          <p className="text-xs text-slate-500">
            Real-time scenario metrics updated as Laptop B submits or replays records.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="live-station-filter" className="text-xs font-medium text-slate-600">
            Station
          </label>
          <select
            id="live-station-filter"
            value={stationFilter}
            onChange={(e) => setStationFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-800"
          >
            <option value="ALL">All Stations ({state.stations.length})</option>
            {state.stations.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Scenario-Specific KPIs */}
      {scenario === 'FLOOD' && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Latest Water Level</div>
            <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {latest?.waterLevelM !== undefined ? `${latest.waterLevelM.toFixed(2)} m` : '—'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Rise Rate</div>
            <div className="mt-1 font-mono text-2xl font-bold text-blue-700 tabular-nums">
              {latest?.riseRateMPerMin !== undefined
                ? `${latest.riseRateMPerMin >= 0 ? '+' : ''}${latest.riseRateMPerMin.toFixed(2)} m/min`
                : '—'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Rainfall Intensity</div>
            <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {latest?.rainfallMmHr !== undefined ? `${latest.rainfallMmHr.toFixed(1)} mm/hr` : '—'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Rolling Baseline</div>
            <div className="mt-1 font-mono text-2xl font-bold text-teal-700 tabular-nums">
              {latest ? `${latest.baselineValue.toFixed(2)} m` : '—'}
            </div>
          </div>
        </div>
      )}

      {scenario === 'AIR_QUALITY' && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Latest PM2.5</div>
            <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {latest?.pm25Ugm3 !== undefined ? `${latest.pm25Ugm3.toFixed(1)} µg/m³` : '—'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">AQI Index</div>
            <div className="mt-1 font-mono text-2xl font-bold text-amber-700 tabular-nums">
              {latest?.aqi !== undefined ? Math.round(latest.aqi) : '—'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Carbon Monoxide (CO)</div>
            <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {latest?.coPpm !== undefined ? `${latest.coPpm.toFixed(1)} ppm` : '—'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">PM2.5 Baseline</div>
            <div className="mt-1 font-mono text-2xl font-bold text-teal-700 tabular-nums">
              {latest ? `${latest.baselineValue.toFixed(1)} µg/m³` : '—'}
            </div>
          </div>
        </div>
      )}

      {scenario === 'SMART_WASTE' && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Bin Fill Level</div>
            <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {latest?.fillLevelPct !== undefined ? `${latest.fillLevelPct.toFixed(1)}%` : '—'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Methane (CH4)</div>
            <div className="mt-1 font-mono text-2xl font-bold text-amber-700 tabular-nums">
              {latest?.methanePpm !== undefined ? `${Math.round(latest.methanePpm)} ppm` : '—'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Internal Temp</div>
            <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {latest?.temperatureC !== undefined ? `${latest.temperatureC.toFixed(1)} °C` : '—'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Fill Baseline</div>
            <div className="mt-1 font-mono text-2xl font-bold text-teal-700 tabular-nums">
              {latest ? `${latest.baselineValue.toFixed(1)}%` : '—'}
            </div>
          </div>
        </div>
      )}

      {/* Scenario Telemetry Chart */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <h3 className="text-sm font-bold text-slate-900">Live Time-Series Telemetry</h3>
        {chartData.length === 0 ? (
          <div className="flex h-64 items-center justify-center text-xs text-slate-400">
            No ingested records for {getPhase2ScenarioLabel(scenario)} yet. Submit or replay data
            from Laptop B.
          </div>
        ) : (
          <div className="mt-4 h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip />
                <Legend />
                {scenario === 'FLOOD' && (
                  <>
                    <Line
                      type="monotone"
                      dataKey="water"
                      name="Water Level (m)"
                      stroke="#2563eb"
                      strokeWidth={2}
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="baseline"
                      name="Rolling Baseline (m)"
                      stroke="#0d9488"
                      strokeDasharray="4 4"
                      isAnimationActive={false}
                    />
                  </>
                )}
                {scenario === 'AIR_QUALITY' && (
                  <>
                    <Line
                      type="monotone"
                      dataKey="pm25"
                      name="PM2.5 (µg/m³)"
                      stroke="#d97706"
                      strokeWidth={2}
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="aqi"
                      name="AQI"
                      stroke="#dc2626"
                      strokeWidth={2}
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="baseline"
                      name="PM2.5 Baseline"
                      stroke="#0d9488"
                      strokeDasharray="4 4"
                      isAnimationActive={false}
                    />
                  </>
                )}
                {scenario === 'SMART_WASTE' && (
                  <>
                    <Line
                      type="monotone"
                      dataKey="fill"
                      name="Fill Level (%)"
                      stroke="#2563eb"
                      strokeWidth={2}
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="baseline"
                      name="Fill Baseline (%)"
                      stroke="#0d9488"
                      strokeDasharray="4 4"
                      isAnimationActive={false}
                    />
                  </>
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
};

export const SensorHistoryTab: React.FC<{
  state: BackendStateSnapshot;
}> = ({ state }) => {
  const [stationFilter, setStationFilter] = useState('ALL');
  const [scenarioFilter, setScenarioFilter] = useState<string>('ALL');

  const filtered = useMemo(() => {
    return state.ingestedRecords
      .filter((r) => {
        if (stationFilter !== 'ALL' && r.stationId !== stationFilter) return false;
        if (scenarioFilter !== 'ALL' && r.scenario !== scenarioFilter) return false;
        return true;
      })
      .slice()
      .reverse();
  }, [state.ingestedRecords, stationFilter, scenarioFilter]);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">Ingested Sensor History</h2>
          <p className="text-xs text-slate-500">
            SQLite-persisted telemetry across stations and monitoring scenarios.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by scenario"
            value={scenarioFilter}
            onChange={(e) => setScenarioFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
          >
            <option value="ALL">All Scenarios</option>
            <option value="FLOOD">Flood Monitoring</option>
            <option value="AIR_QUALITY">Air Quality Monitoring</option>
            <option value="SMART_WASTE">Smart Waste Monitoring</option>
          </select>

          <select
            aria-label="Filter by station"
            value={stationFilter}
            onChange={(e) => setStationFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs"
          >
            <option value="ALL">All Stations</option>
            {state.stations.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <a
            href={getHistoryExportUrl({
              stationId: stationFilter,
              scenario: scenarioFilter,
            })}
            download
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </a>
        </div>
      </div>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500">
            <tr>
              <th className="px-3 py-2 font-medium">Seq</th>
              <th className="px-3 py-2 font-medium">Station</th>
              <th className="px-3 py-2 font-medium">Scenario</th>
              <th className="px-3 py-2 font-medium">Tier</th>
              <th className="px-3 py-2 font-medium">Measurements</th>
              <th className="px-3 py-2 font-medium">Reason</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-slate-400">
                  No records match the current filter.
                </td>
              </tr>
            ) : (
              filtered.slice(0, 80).map((r) => {
                const metricsText =
                  r.scenario === 'FLOOD'
                    ? `Water ${r.waterLevelM ?? '—'}m · Rise ${r.riseRateMPerMin ?? '—'}m/m`
                    : r.scenario === 'AIR_QUALITY'
                    ? `PM2.5 ${r.pm25Ugm3 ?? '—'}µg/m³ · AQI ${r.aqi ?? '—'} · CO ${r.coPpm ?? '—'}ppm`
                    : `Fill ${r.fillLevelPct ?? '—'}% · CH4 ${r.methanePpm ?? '—'}ppm · ${r.temperatureC ?? '—'}°C`;
                return (
                  <tr key={r.sequenceId}>
                    <td className="px-3 py-2 font-mono text-slate-500 tabular-nums">
                      #{r.sequenceId}
                    </td>
                    <td className="px-3 py-2 font-mono font-medium text-slate-900">
                      {r.stationId}
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      {getPhase2ScenarioLabel(r.scenario)}
                    </td>
                    <td
                      className={`px-3 py-2 font-semibold ${
                        r.layerTriggered === MessageLayer.L0
                          ? 'text-red-700'
                          : r.layerTriggered === MessageLayer.L1
                          ? 'text-amber-700'
                          : 'text-blue-700'
                      }`}
                    >
                      {r.layerTriggered}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-800 tabular-nums">
                      {metricsText}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{r.reason}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const AlertsCentreTab: React.FC<{
  state: BackendStateSnapshot;
  onAcknowledgeAlert: (alertId: string) => Promise<void>;
  onUpdateThresholds: (thresholds: Partial<Phase2ThresholdsConfig>) => Promise<void>;
  onUpdateNotificationConfig: (patch: Partial<NotificationChannelConfig>) => Promise<void>;
  onTestNotification: (channel?: NotificationChannel) => Promise<void>;
}> = ({
  state,
  onAcknowledgeAlert,
  onUpdateThresholds,
  onUpdateNotificationConfig,
  onTestNotification,
}) => {
  const [thresholdDraft, setThresholdDraft] = useState<Phase2ThresholdsConfig>(state.thresholds);
  const [thresholdScenario, setThresholdScenario] = useState<Phase2ScenarioType>(
    state.selectedScenario
  );
  const [savingThresholds, setSavingThresholds] = useState(false);
  const [thresholdSavedMsg, setThresholdSavedMsg] = useState<string | null>(null);

  const [notifDraft, setNotifDraft] = useState<NotificationChannelConfig>(
    state.notifications.config
  );
  const [savingNotif, setSavingNotif] = useState(false);
  const [testingNotif, setTestingNotif] = useState(false);

  useEffect(() => {
    setThresholdDraft(state.thresholds);
  }, [state.thresholds]);

  useEffect(() => {
    setNotifDraft(state.notifications.config);
  }, [state.notifications.config]);

  const handleSaveThresholds = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingThresholds(true);
    setThresholdSavedMsg(null);
    try {
      await onUpdateThresholds(thresholdDraft);
      setThresholdSavedMsg('Saved scenario thresholds.');
      setTimeout(() => setThresholdSavedMsg(null), 2500);
    } finally {
      setSavingThresholds(false);
    }
  };

  const toggleChannel = (channel: NotificationChannel) => {
    setNotifDraft((prev) => {
      const exists = prev.enabledChannels.includes(channel);
      return {
        ...prev,
        enabledChannels: exists
          ? prev.enabledChannels.filter((c) => c !== channel)
          : [...prev.enabledChannels, channel],
      };
    });
  };

  const handleSaveNotif = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingNotif(true);
    try {
      await onUpdateNotificationConfig(notifDraft);
    } finally {
      setSavingNotif(false);
    }
  };

  const handleTestNotif = async () => {
    setTestingNotif(true);
    try {
      await onUpdateNotificationConfig(notifDraft);
      await onTestNotification();
    } finally {
      setTestingNotif(false);
    }
  };

  const envAvail = state.notifications.envAvailability;

  return (
    <div className="space-y-6">
      {/* Alert Feed with Expiry & Acknowledge */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Alerts Centre & Event Expiry Tracking
            </h2>
            <p className="text-xs text-slate-500">
              Acknowledging an alert marks operator receipt only; physical emergency clearance
              depends on subsequent telemetry and event expiry.
            </p>
          </div>
          <Bell className="h-4 w-4 text-red-600" />
        </div>

        <div className="mt-4 space-y-3">
          {state.alerts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-400">
              No alerts recorded yet. Submit telemetry from Laptop B or run Guided Demo.
            </div>
          ) : (
            state.alerts.slice(0, 30).map((alert) => (
              <div
                key={alert.alertId}
                className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-slate-900">
                      {alert.alertId}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span
                      className={`font-semibold ${
                        alert.layer === MessageLayer.L0
                          ? 'text-red-700'
                          : alert.layer === MessageLayer.L1
                          ? 'text-amber-700'
                          : 'text-blue-700'
                      }`}
                    >
                      {alert.layer} {alert.severityLabel}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono text-slate-700">{alert.stationId}</span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span
                      className={`font-medium ${
                        alert.expiryStatus === 'ACTIVE' ? 'text-emerald-700' : 'text-slate-500'
                      }`}
                    >
                      {alert.expiryStatus} (expires{' '}
                      {new Date(alert.expiresAtIso).toLocaleTimeString()})
                    </span>
                  </div>
                  <p className="text-sm font-medium text-slate-900">{alert.reason}</p>
                  <p className="font-mono text-xs text-slate-600">{alert.evidence}</p>
                </div>

                <div className="shrink-0">
                  {alert.notificationStatus === 'ACKNOWLEDGED' ? (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Acknowledged
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void onAcknowledgeAlert(alert.alertId)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Acknowledge
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Configurable Thresholds + Demo Disclaimer */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Configurable Scenario Thresholds
            </h2>
            <p className="text-xs text-slate-500">
              Adjust L0 critical and L1 warning boundaries and alert expiry durations per scenario.
            </p>
          </div>
          <SlidersHorizontal className="h-4 w-4 text-teal-600" />
        </div>

        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <span>
              <strong>Demo / Prototype Threshold Disclaimer:</strong> Default thresholds are
              calibrated for demonstration telemetry streams. Validate and calibrate domain-specific
              safety margins with certified local authorities before production emergency use.
            </span>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {(['FLOOD', 'AIR_QUALITY', 'SMART_WASTE'] as const).map((sc) => (
            <button
              key={sc}
              type="button"
              onClick={() => setThresholdScenario(sc)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                thresholdScenario === sc
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {getPhase2ScenarioLabel(sc)}
            </button>
          ))}
        </div>

        <form onSubmit={handleSaveThresholds} className="mt-4 space-y-4">
          {thresholdScenario === 'FLOOD' && (
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-slate-600">
                  Critical Water Level (m)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={thresholdDraft.flood.dangerLevelM}
                  onChange={(e) =>
                    setThresholdDraft((d) => ({
                      ...d,
                      flood: { ...d.flood, dangerLevelM: Number(e.target.value) },
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">
                  Warning Water Level (m)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={thresholdDraft.flood.warningLevelM}
                  onChange={(e) =>
                    setThresholdDraft((d) => ({
                      ...d,
                      flood: { ...d.flood, warningLevelM: Number(e.target.value) },
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">
                  Alert Expiry (minutes)
                </label>
                <input
                  type="number"
                  value={thresholdDraft.flood.expiryMinutes}
                  onChange={(e) =>
                    setThresholdDraft((d) => ({
                      ...d,
                      flood: { ...d.flood, expiryMinutes: Number(e.target.value) },
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-sm"
                />
              </div>
            </div>
          )}

          {thresholdScenario === 'AIR_QUALITY' && (
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-slate-600">
                  Critical PM2.5 (µg/m³)
                </label>
                <input
                  type="number"
                  value={thresholdDraft.airQuality.criticalPm25}
                  onChange={(e) =>
                    setThresholdDraft((d) => ({
                      ...d,
                      airQuality: { ...d.airQuality, criticalPm25: Number(e.target.value) },
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Critical AQI</label>
                <input
                  type="number"
                  value={thresholdDraft.airQuality.criticalAqi}
                  onChange={(e) =>
                    setThresholdDraft((d) => ({
                      ...d,
                      airQuality: { ...d.airQuality, criticalAqi: Number(e.target.value) },
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">
                  Alert Expiry (minutes)
                </label>
                <input
                  type="number"
                  value={thresholdDraft.airQuality.expiryMinutes}
                  onChange={(e) =>
                    setThresholdDraft((d) => ({
                      ...d,
                      airQuality: { ...d.airQuality, expiryMinutes: Number(e.target.value) },
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-sm"
                />
              </div>
            </div>
          )}

          {thresholdScenario === 'SMART_WASTE' && (
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-slate-600">
                  Critical Fill Level (%)
                </label>
                <input
                  type="number"
                  value={thresholdDraft.smartWaste.criticalFillPct}
                  onChange={(e) =>
                    setThresholdDraft((d) => ({
                      ...d,
                      smartWaste: { ...d.smartWaste, criticalFillPct: Number(e.target.value) },
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">
                  Critical Methane (ppm)
                </label>
                <input
                  type="number"
                  value={thresholdDraft.smartWaste.criticalMethanePpm}
                  onChange={(e) =>
                    setThresholdDraft((d) => ({
                      ...d,
                      smartWaste: { ...d.smartWaste, criticalMethanePpm: Number(e.target.value) },
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">
                  Alert Expiry (minutes)
                </label>
                <input
                  type="number"
                  value={thresholdDraft.smartWaste.expiryMinutes}
                  onChange={(e) =>
                    setThresholdDraft((d) => ({
                      ...d,
                      smartWaste: { ...d.smartWaste, expiryMinutes: Number(e.target.value) },
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-sm"
                />
              </div>
            </div>
          )}

          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={savingThresholds}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {savingThresholds ? 'Saving...' : 'Save Thresholds'}
            </button>
            {thresholdSavedMsg && (
              <span className="text-xs font-medium text-emerald-700">{thresholdSavedMsg}</span>
            )}
          </div>
        </form>
      </section>

      {/* External Notifications (Email / SMS / WhatsApp) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              External Alert Notifications (Email / SMS / WhatsApp)
            </h2>
            <p className="text-xs text-slate-500">
              Server-side dispatch via Resend (Email) and Twilio (SMS / WhatsApp). Unconfigured
              provider secrets report explicitly without faking delivery.
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-600">
            <span>Email: {envAvail.EMAIL ? 'Ready' : 'Not configured'}</span>
            <span aria-hidden="true">·</span>
            <span>SMS: {envAvail.SMS ? 'Ready' : 'Not configured'}</span>
            <span aria-hidden="true">·</span>
            <span>WhatsApp: {envAvail.WHATSAPP ? 'Ready' : 'Not configured'}</span>
          </div>
        </div>

        <form onSubmit={handleSaveNotif} className="mt-4 space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={notifDraft.enabledChannels.includes('EMAIL')}
                  onChange={() => toggleChannel('EMAIL')}
                  className="accent-teal-600"
                />
                <Mail className="h-3.5 w-3.5 text-slate-500" />
                Email Recipient
              </label>
              <input
                type="email"
                value={notifDraft.recipientEmail}
                onChange={(e) =>
                  setNotifDraft((d) => ({ ...d, recipientEmail: e.target.value }))
                }
                placeholder="ops@agency.org"
                className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
              />
            </div>

            <div>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={notifDraft.enabledChannels.includes('SMS')}
                  onChange={() => toggleChannel('SMS')}
                  className="accent-teal-600"
                />
                <MessageSquare className="h-3.5 w-3.5 text-slate-500" />
                SMS Number (E.164)
              </label>
              <input
                type="text"
                value={notifDraft.recipientSms}
                onChange={(e) =>
                  setNotifDraft((d) => ({ ...d, recipientSms: e.target.value }))
                }
                placeholder="+15551234567"
                className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs"
              />
            </div>

            <div>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={notifDraft.enabledChannels.includes('WHATSAPP')}
                  onChange={() => toggleChannel('WHATSAPP')}
                  className="accent-teal-600"
                />
                <MessageSquare className="h-3.5 w-3.5 text-emerald-600" />
                WhatsApp Number
              </label>
              <input
                type="text"
                value={notifDraft.recipientWhatsApp}
                onChange={(e) =>
                  setNotifDraft((d) => ({ ...d, recipientWhatsApp: e.target.value }))
                }
                placeholder="+15551234567"
                className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={notifDraft.autoDispatchOnL0}
                onChange={(e) =>
                  setNotifDraft((d) => ({ ...d, autoDispatchOnL0: e.target.checked }))
                }
                className="accent-teal-600"
              />
              Auto-dispatch enabled channels on new L0 Critical alert
            </label>

            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={savingNotif}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Save className="h-3.5 w-3.5" />
                Save Channels
              </button>
              <button
                type="button"
                disabled={testingNotif}
                onClick={() => void handleTestNotif()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {testingNotif ? 'Testing...' : 'Test Notification'}
              </button>
            </div>
          </div>
        </form>

        {/* Delivery Log */}
        <div className="mt-5 overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-3 py-2 font-medium">ID</th>
                <th className="px-3 py-2 font-medium">Channel</th>
                <th className="px-3 py-2 font-medium">Recipient</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Delivery Message</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {state.notifications.logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-5 text-center text-slate-400">
                    No notification dispatches recorded yet. Click Test Notification to inspect
                    server integration status.
                  </td>
                </tr>
              ) : (
                state.notifications.logs.slice(0, 15).map((log) => (
                  <tr key={log.notificationId}>
                    <td className="px-3 py-2 font-mono text-slate-600">{log.notificationId}</td>
                    <td className="px-3 py-2 font-medium text-slate-800">{log.channel}</td>
                    <td className="px-3 py-2 font-mono text-slate-600">{log.recipient}</td>
                    <td
                      className={`px-3 py-2 font-semibold ${
                        log.status === 'SENT'
                          ? 'text-emerald-700'
                          : log.status === 'NOT_CONFIGURED'
                          ? 'text-amber-700'
                          : 'text-red-700'
                      }`}
                    >
                      {log.status}
                    </td>
                    <td className="px-3 py-2 text-slate-700">{log.message}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
