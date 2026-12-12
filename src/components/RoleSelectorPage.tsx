import React, { useState } from 'react';
import {
  ArrowRight,
  Laptop,
  Play,
  Plus,
  Radio,
  Server,
  Upload,
} from 'lucide-react';
import { getPhase2ScenarioLabel } from '../core/phase2Classifier';
import { BackendStateSnapshot, Phase2ScenarioType } from '../core/phase2Types';
import { LocalhostWarningBanner, SessionPairingBar } from './Phase2Common';

export const RoleSelectorPage: React.FC<{
  state: BackendStateSnapshot;
  wsConnected: boolean;
  onCreateSession: (label: string, scenario: Phase2ScenarioType) => Promise<void>;
  onJoinSession: (code: string) => Promise<void>;
  onEnterSender: () => void;
  onEnterReceiver: () => void;
  onStartGuidedDemo: (scenario: Phase2ScenarioType) => Promise<void>;
  onBackToPhase1: () => void;
}> = ({
  state,
  wsConnected,
  onCreateSession,
  onJoinSession,
  onEnterSender,
  onEnterReceiver,
  onStartGuidedDemo,
  onBackToPhase1,
}) => {
  const [newLabel, setNewLabel] = useState('');
  const [newScenario, setNewScenario] = useState<Phase2ScenarioType>(state.selectedScenario);
  const [creating, setCreating] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [demoScenario, setDemoScenario] = useState<Phase2ScenarioType>(state.selectedScenario);
  const [startingDemo, setStartingDemo] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await onCreateSession(newLabel.trim() || 'Field Monitoring Session', newScenario);
      setNewLabel('');
    } finally {
      setCreating(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setJoining(true);
    try {
      await onJoinSession(joinCode.trim().toUpperCase());
      setJoinCode('');
    } finally {
      setJoining(false);
    }
  };

  const handleGuidedDemo = async () => {
    setStartingDemo(true);
    try {
      await onStartGuidedDemo(demoScenario);
      onEnterReceiver();
    } finally {
      setStartingDemo(false);
    }
  };

  const sessions = state.availableSessions ?? [];

  return (
    <div className="space-y-6">
      <LocalhostWarningBanner sessionId={state.sessionId} />

      <SessionPairingBar
        sessionId={state.sessionId}
        sessionLabel={state.sessionLabel}
        scenario={state.selectedScenario}
        wsConnected={wsConnected}
        onJoinSession={onJoinSession}
      />

      {/* Hero Header */}
      <section className="rounded-2xl border border-slate-200 bg-white p-8">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="max-w-2xl">
            <div className="text-xs font-semibold text-teal-700">
              Phase 2 · Two-Laptop Live Telemetry & Scheduling Platform
            </div>
            <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">
              Pair Laptop B Sender & Laptop A Receiver
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Stream real CSV or JSON telemetry across Flood Monitoring, Air Quality Monitoring, and
              Smart Waste Monitoring sessions backed by SQLite persistence and live WebSocket sync.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Guided demo scenario"
              value={demoScenario}
              onChange={(e) => setDemoScenario(e.target.value as Phase2ScenarioType)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700"
            >
              <option value="FLOOD">Flood Monitoring</option>
              <option value="AIR_QUALITY">Air Quality Monitoring</option>
              <option value="SMART_WASTE">Smart Waste Monitoring</option>
            </select>
            <button
              type="button"
              onClick={handleGuidedDemo}
              disabled={startingDemo}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-700 disabled:opacity-50 whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5" />
              {startingDemo ? 'Starting...' : 'Start Guided Demo'}
            </button>
          </div>
        </div>
      </section>

      {/* Laptop B vs Laptop A Cards */}
      <section className="grid gap-6 md:grid-cols-2">
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-blue-700">Laptop B · Field Device</span>
              <Upload className="h-4 w-4 text-blue-600" />
            </div>
            <h2 className="mt-2 text-xl font-bold text-slate-900">Remote Sender Workspace</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Join a paired Session Code, download CSV/JSON templates, validate uploads with
              duplicate detection, and submit single records or live dataset replays across Flood,
              Air Quality, and Smart Waste streams.
            </p>
          </div>

          <div className="mt-6 flex items-center justify-between border-t border-slate-200 pt-4">
            <span className="font-mono text-xs text-slate-500">/submit?session={state.sessionId}</span>
            <button
              type="button"
              onClick={onEnterSender}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
            >
              Open Laptop B Sender
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-teal-700">Laptop A · Control Center</span>
              <Laptop className="h-4 w-4 text-teal-600" />
            </div>
            <h2 className="mt-2 text-xl font-bold text-slate-900">Main Receiver Dashboard</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Monitor live scenario graphs, inspect searchable history, tune per-scenario thresholds,
              manage expiring L0/L1/L2 alerts and Email/SMS/WhatsApp notifications, and compare FIFO
              vs WindowWise over intermittent links.
            </p>
          </div>

          <div className="mt-6 flex items-center justify-between border-t border-slate-200 pt-4">
            <span className="font-mono text-xs text-slate-500">
              /dashboard?session={state.sessionId}
            </span>
            <button
              type="button"
              onClick={onEnterReceiver}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
            >
              Open Laptop A Receiver
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* Session Management (SQLite) */}
      <section className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-5">
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">Create New Session</h2>
              <Plus className="h-4 w-4 text-teal-600" />
            </div>
            <div>
              <label
                htmlFor="new-session-label"
                className="block text-xs font-medium text-slate-600"
              >
                Session Name
              </label>
              <input
                id="new-session-label"
                type="text"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="e.g., Harbor Flood & Air Monitor"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="new-session-scenario"
                className="block text-xs font-medium text-slate-600"
              >
                Default Scenario
              </label>
              <select
                id="new-session-scenario"
                value={newScenario}
                onChange={(e) => setNewScenario(e.target.value as Phase2ScenarioType)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="FLOOD">Flood Monitoring</option>
                <option value="AIR_QUALITY">Air Quality Monitoring</option>
                <option value="SMART_WASTE">Smart Waste Monitoring</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={creating}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-teal-700 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              {creating ? 'Creating Session...' : 'Generate Shareable Session Code'}
            </button>
          </form>

          <form onSubmit={handleJoin} className="border-t border-slate-200 pt-4">
            <label htmlFor="hub-join-code" className="block text-xs font-medium text-slate-600">
              Join Existing Session Code
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="hub-join-code"
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="WW-XXXXXX"
                className="flex-1 rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
              />
              <button
                type="submit"
                disabled={joining || !joinCode.trim()}
                className="rounded-lg border border-slate-200 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50"
              >
                {joining ? 'Joining...' : 'Join'}
              </button>
            </div>
          </form>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">Persisted SQLite Sessions</h2>
              <p className="text-xs text-slate-500">
                Sessions survive page reloads and server restarts. Click any session to activate it.
              </p>
            </div>
            <Server className="h-4 w-4 text-slate-400" />
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-medium">Code</th>
                  <th className="px-3 py-2 font-medium">Label</th>
                  <th className="px-3 py-2 font-medium">Scenario</th>
                  <th className="px-3 py-2 text-right font-medium">Records</th>
                  <th className="px-3 py-2 text-right font-medium">Alerts</th>
                  <th className="px-3 py-2 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sessions.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-6 text-center text-slate-400">
                      No saved sessions found yet.
                    </td>
                  </tr>
                ) : (
                  sessions.map((s) => {
                    const active = s.sessionId === state.sessionId;
                    return (
                      <tr key={s.sessionId} className={active ? 'bg-teal-50/50' : 'hover:bg-slate-50'}>
                        <td className="px-3 py-2.5 font-mono font-semibold text-slate-900 tabular-nums">
                          {s.sessionId}
                        </td>
                        <td className="px-3 py-2.5 text-slate-700">{s.label}</td>
                        <td className="px-3 py-2.5 text-slate-600">
                          {getPhase2ScenarioLabel(s.scenario)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {s.recordCount}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {s.alertCount}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {active ? (
                            <span className="inline-flex items-center gap-1 font-medium text-teal-700">
                              <Radio className="h-3 w-3" />
                              Active
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onJoinSession(s.sessionId)}
                              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                            >
                              Switch
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-4 text-xs text-slate-500">
        <span>Need the standalone offline simulator?</span>
        <button
          type="button"
          onClick={onBackToPhase1}
          className="font-medium text-slate-700 hover:text-slate-900"
        >
          Return to Phase 1 Standalone Simulator
        </button>
      </footer>
    </div>
  );
};
