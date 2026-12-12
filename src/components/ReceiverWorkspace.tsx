import React, { useState } from 'react';
import { phase2Api } from '../core/apiClient';
import {
  BackendStateSnapshot,
  NetworkConfigPatch,
  NotificationChannel,
  NotificationChannelConfig,
  Phase2ScenarioType,
  Phase2ThresholdsConfig,
} from '../core/phase2Types';
import { LocalhostWarningBanner, SessionPairingBar } from './Phase2Common';
import {
  AlertsCentreTab,
  LiveMonitoringTab,
  SensorHistoryTab,
} from './ReceiverMonitoringTabs';
import {
  MeasuredResultsTab,
  NetworkSimulatorTab,
  TransmissionMonitorTab,
} from './ReceiverNetworkAndTxTabs';
import { ReceiverOverviewTab } from './ReceiverOverviewTab';

export type ReceiverTabId =
  | 'overview'
  | 'monitoring'
  | 'history'
  | 'alerts'
  | 'network'
  | 'transmission'
  | 'results';

export const ReceiverWorkspace: React.FC<{
  state: BackendStateSnapshot;
  wsConnected: boolean;
  onStateSync: (next: BackendStateSnapshot) => void;
  onJoinSession: (code: string) => Promise<void>;
}> = ({ state, wsConnected, onStateSync, onJoinSession }) => {
  const [activeTab, setActiveTab] = useState<ReceiverTabId>('overview');

  const tabs: Array<{ id: ReceiverTabId; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'monitoring', label: 'Live Monitoring' },
    { id: 'history', label: 'Sensor History' },
    { id: 'alerts', label: `Alerts (${state.alerts.length})` },
    { id: 'network', label: 'Network Simulator' },
    { id: 'transmission', label: 'Transmission Monitor' },
    { id: 'results', label: 'Measured Results' },
  ];

  const handleAck = async (alertId: string) => {
    const res = await phase2Api.acknowledgeAlert(alertId);
    onStateSync(res.state);
  };

  const handleThresholds = async (thresholds: Partial<Phase2ThresholdsConfig>) => {
    const next = await phase2Api.updateThresholds(thresholds);
    onStateSync(next);
  };

  const handleNotifConfig = async (patch: Partial<NotificationChannelConfig>) => {
    const next = await phase2Api.updateNotificationConfig(patch);
    onStateSync(next);
  };

  const handleTestNotif = async (channel?: NotificationChannel) => {
    const res = await phase2Api.testNotification(channel);
    onStateSync(res.state);
  };

  const handleNetworkPatch = async (patch: NetworkConfigPatch) => {
    const next = await phase2Api.updateNetworkConfig(patch);
    onStateSync(next);
  };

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

      {/* Receiver Sub-Tab Navigation */}
      <div className="flex items-center gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1.5">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              activeTab === tab.id
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'overview' && (
        <ReceiverOverviewTab state={state} onJumpTab={setActiveTab} />
      )}
      {activeTab === 'monitoring' && <LiveMonitoringTab state={state} />}
      {activeTab === 'history' && <SensorHistoryTab state={state} />}
      {activeTab === 'alerts' && (
        <AlertsCentreTab
          state={state}
          onAcknowledgeAlert={handleAck}
          onUpdateThresholds={handleThresholds}
          onUpdateNotificationConfig={handleNotifConfig}
          onTestNotification={handleTestNotif}
        />
      )}
      {activeTab === 'network' && (
        <NetworkSimulatorTab
          state={state}
          onUpdateNetwork={handleNetworkPatch}
          onToggleWindow={async () => onStateSync(await phase2Api.toggleManualWindow())}
          onStep={async (ticks) => onStateSync(await phase2Api.stepSimulation(ticks))}
          onRunToEnd={async () => onStateSync(await phase2Api.runToEnd())}
          onReset={async () => onStateSync(await phase2Api.resetSession())}
          onStartGuidedDemo={async (sc: Phase2ScenarioType) =>
            onStateSync(await phase2Api.startGuidedDemo(sc))
          }
        />
      )}
      {activeTab === 'transmission' && <TransmissionMonitorTab state={state} />}
      {activeTab === 'results' && <MeasuredResultsTab state={state} />}
    </div>
  );
};
