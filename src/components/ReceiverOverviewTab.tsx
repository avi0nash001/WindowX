import React from 'react';
import {
  Activity,
  ArrowRight,
  Bell,
  Database,
  Radio,
  ShieldAlert,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { getPhase2ScenarioLabel } from '../core/phase2Classifier';
import { BackendStateSnapshot } from '../core/phase2Types';

export const ReceiverOverviewTab: React.FC<{
  state: BackendStateSnapshot;
  onJumpTab: (
    tab:
      | 'overview'
      | 'monitoring'
      | 'history'
      | 'alerts'
      | 'network'
      | 'transmission'
      | 'results'
  ) => void;
}> = ({ state, onJumpTab }) => {
  const activeAlerts = state.alerts.filter((a) => a.expiryStatus === 'ACTIVE');
  const unackedL0 = activeAlerts.filter(
    (a) => a.layer === 'L0' && a.notificationStatus === 'UNACKNOWLEDGED'
  );
  const fifo = state.simulation.metrics.fifo;
  const ww = state.simulation.metrics.windowwise;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Ingested Telemetry</span>
            <Database className="h-4 w-4 text-blue-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {state.ingestedRecords.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {state.stations.length} active {state.stations.length === 1 ? 'station' : 'stations'} ·{' '}
            {getPhase2ScenarioLabel(state.selectedScenario)}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Active Alerts</span>
            <Bell className="h-4 w-4 text-red-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {activeAlerts.length}
          </div>
          <div className="mt-1 text-xs text-red-700 font-medium">
            {unackedL0.length} unacknowledged L0 critical
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Wireless Link Status</span>
            {state.simulation.windowOpenNow ? (
              <Wifi className="h-4 w-4 text-emerald-600" />
            ) : (
              <WifiOff className="h-4 w-4 text-amber-600" />
            )}
          </div>
          <div className="mt-2 text-lg font-bold text-slate-900">
            {state.simulation.windowOpenNow ? 'Window Open' : 'Disconnected'}
          </div>
          <div className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
            Tick {state.simulation.currentTick} · Replay {state.replay.status}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>WindowWise vs FIFO (L0)</span>
            <ShieldAlert className="h-4 w-4 text-teal-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-teal-700 tabular-nums">
            {ww.l0DeliveryRatePct}%
          </div>
          <div className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
            FIFO baseline: {fifo.l0DeliveryRatePct}%
          </div>
        </div>
      </div>

      {/* Live Two-Laptop Pipeline */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="text-base font-bold text-slate-900">
          End-to-End Two-Laptop Ingestion & Priority Architecture
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Records submitted from Laptop B are validated, classified against active scenario
          thresholds, persisted in SQLite, and fed simultaneously to FIFO and WindowWise.
        </p>

        <div className="mt-5 grid gap-4 md:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="text-xs font-semibold text-blue-700">1. Laptop B Sender</div>
            <div className="mt-1 text-sm font-bold text-slate-900">CSV / JSON Replay</div>
            <div className="mt-1 text-xs text-slate-600">
              {state.replay.submittedRecords}/{state.replay.totalRecords} rows dispatched
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="text-xs font-semibold text-slate-700">2. Edge Classifier</div>
            <div className="mt-1 text-sm font-bold text-slate-900">L0 / L1 / L2 + Spike Guard</div>
            <div className="mt-1 text-xs text-slate-600">
              Rolling baseline & outlier fault isolation
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="text-xs font-semibold text-teal-700">3. Priority Scheduler</div>
            <div className="mt-1 text-sm font-bold text-slate-900">WindowWise Queue</div>
            <div className="mt-1 text-xs text-slate-600">
              {state.simulation.windowwise.pendingCount} pending ·{' '}
              {state.simulation.windowwise.deliveredCount} delivered
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="text-xs font-semibold text-emerald-700">4. Laptop A Receiver</div>
            <div className="mt-1 text-sm font-bold text-slate-900">Alerts & Analytics</div>
            <div className="mt-1 text-xs text-slate-600">
              {state.alerts.length} recorded events with expiry
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => onJumpTab('monitoring')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
          >
            <Activity className="h-3.5 w-3.5" />
            Live Sensor Monitoring
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onJumpTab('alerts')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Bell className="h-3.5 w-3.5" />
            Alerts, Thresholds & Notifications
          </button>
          <button
            type="button"
            onClick={() => onJumpTab('transmission')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Radio className="h-3.5 w-3.5" />
            FIFO vs WindowWise Monitor
          </button>
        </div>
      </div>
    </div>
  );
};
