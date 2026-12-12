import React, { useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  StepForward,
  FastForward,
  Radio,
  AlertTriangle,
  Archive,
  Sliders,
  CheckCircle2,
  Sparkles,
  Cpu,
  Server,
  Send,
  RefreshCw,
  Clock,
  HelpCircle,
  Wifi,
  WifiOff,
  Package,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { DualExperimentEngine, PolicySimulationSide } from '../core/simulationEngine';
import {
  DatasetPresetId,
  DeliveryState,
  MessageLayer,
  RetryProfile,
  ScenarioType,
  SimulationConfig,
} from '../core/types';
import { DatasetMonitorPanel } from './DatasetMonitorPanel';

interface SimulatorPageProps {
  engine: DualExperimentEngine;
  isRunning: boolean;
  speedMultiplier: number;
  tickVersion: number;
  onStartPause: () => void;
  onStartLiveStream: () => void;
  onStep: (ticks: number) => void;
  onRunToEnd: () => void;
  onReset: (newConfig?: SimulationConfig) => void;
  onSpeedChange: (speed: number) => void;
  onToggleManualWindow: () => void;
  onInjectHistorical: () => void;
  onInjectFloodEmergency: () => void;
  onInjectHumanSos: () => void;
  onNavigateResults: () => void;
  onApplyPreset: (preset: DatasetPresetId) => void;
  onLiveSample: (waterLevelM: number, isFaultSpike: boolean) => void;
  onEditDatasetPoint: (tick: number, waterLevelM: number, isFaultSpike: boolean) => void;
  onUpdateThresholds: (watchM: number, dangerM: number) => void;
  onAddWindowAt: (startSec: number, durationSec: number) => void;
  onRemoveWindow: (windowId: string) => void;
}

export const SimulatorPage: React.FC<SimulatorPageProps> = ({
  engine,
  isRunning,
  speedMultiplier,
  onStartPause,
  onStartLiveStream,
  onStep,
  onRunToEnd,
  onReset,
  onSpeedChange,
  onToggleManualWindow,
  onInjectHistorical,
  onInjectFloodEmergency,
  onInjectHumanSos,
  onNavigateResults,
  onApplyPreset,
  onLiveSample,
  onEditDatasetPoint,
  onUpdateThresholds,
  onAddWindowAt,
  onRemoveWindow,
}) => {
  const [seedInput, setSeedInput] = useState<string>(String(engine.config.seed));
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);
  const [showTuning, setShowTuning] = useState<boolean>(false);
  const [eventFilter, setEventFilter] = useState<'ALL' | 'CRITICAL' | 'LOSSES'>('ALL');
  const [demoNotice, setDemoNotice] = useState<string>(
    'Press "Start" or "Run Guided Demo" to compare how FIFO and WindowWise handle identical emergency alerts and network blackouts.'
  );

  const cfg = engine.config;
  const progressPct = Math.min(100, Math.round((engine.currentTick / cfg.durationTicks) * 100));
  const isFinished = engine.currentTick >= cfg.durationTicks;
  const windowOpen = engine.isWindowOpenAt(engine.currentTick);

  const latestReading = [...engine.environment.readings]
    .reverse()
    .find((r) => r.tick <= engine.currentTick);

  const applyConfigUpdate = (partial: Partial<SimulationConfig>) => {
    const next: SimulationConfig = { ...cfg, ...partial };
    setSeedInput(String(next.seed));
    onReset(next);
  };

  const handleSeedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(seedInput, 10);
    if (!Number.isNaN(parsed) && parsed > 0) {
      applyConfigUpdate({ seed: parsed });
    }
  };

  // Guided Demo: advances cleanly through the first flood emergency and preemption windows
  const handleRunGuidedDemo = () => {
    const demoConfig: SimulationConfig = {
      ...cfg,
      scenario: ScenarioType.FLOOD,
      seed: 202604,
      windowMode: 'AUTO_SEEDED',
    };
    setSeedInput('202604');
    onReset(demoConfig);
    onStep(300);
    setDemoNotice(
      'Guided Demo paused at 30.0s: Both schedulers received identical flood alerts at 18.0s. WindowWise delivered the L0 emergency right away, while FIFO is still working through older historical L2 logs. Click "Resume" or "Run to End" to finish.'
    );
  };

  const combinedEvents = engine.getCombinedTimeline().filter((ev) => {
    if (eventFilter === 'CRITICAL') {
      return (
        ev.layer === MessageLayer.L0 ||
        ev.type === 'L0_PREEMPTION' ||
        ev.type === 'L2_RESUMPTION' ||
        ev.type === 'WINDOW_OPEN' ||
        ev.type === 'WINDOW_CLOSE'
      );
    }
    if (eventFilter === 'LOSSES') {
      return (
        ev.type === 'PACKET_LOST' ||
        ev.type === 'ACK_LOST' ||
        ev.type === 'RETRY_TIMEOUT' ||
        ev.type === 'DUPLICATE_DETECTED'
      );
    }
    return true;
  });

  // Build real live chart series from actual queue delivery & generation ticks up to currentTick
  const chartData = (() => {
    const maxTick = Math.max(engine.currentTick, 10);
    const numPoints = 12;
    const step = Math.max(5, Math.floor(maxTick / numPoints));
    const rows: Array<{
      timeLabel: string;
      fifoDelivered: number;
      wwDelivered: number;
      fifoPending: number;
      wwPending: number;
    }> = [];

    for (let t = 0; t <= maxTick; t += step) {
      const fifoDel = engine.fifo.sender.queue.filter(
        (m) => m.state === DeliveryState.DELIVERED && (m.deliveredAtTick ?? Infinity) <= t
      ).length;
      const wwDel = engine.windowwise.sender.queue.filter(
        (m) => m.state === DeliveryState.DELIVERED && (m.deliveredAtTick ?? Infinity) <= t
      ).length;

      const fifoGen = engine.fifo.sender.queue.filter((m) => m.blueprint.createdAtTick <= t).length;
      const wwGen = engine.windowwise.sender.queue.filter(
        (m) => m.blueprint.createdAtTick <= t
      ).length;

      rows.push({
        timeLabel: `${(t * 0.1).toFixed(0)}s`,
        fifoDelivered: fifoDel,
        wwDelivered: wwDel,
        fifoPending: Math.max(0, fifoGen - fifoDel),
        wwPending: Math.max(0, wwGen - wwDel),
      });
    }
    return rows;
  })();

  const getAckStatusMeta = (side: PolicySimulationSide) => {
    const inFlight = side.sender.inFlight;
    const lastEvent = side.events[side.events.length - 1];
    const recentAck = [...side.events]
      .reverse()
      .find((e) => e.type === 'ACK_RECEIVED' && engine.currentTick - e.tick <= 8);
    const recentAckLost = [...side.events]
      .reverse()
      .find((e) => (e.type === 'ACK_LOST' || e.type === 'RETRY_TIMEOUT') && engine.currentTick - e.tick <= 6);

    if (inFlight) {
      const remainingTicks = Math.max(0, inFlight.timeoutTick - engine.currentTick);
      return {
        label: `Waiting for ACK (${(remainingTicks * 0.1).toFixed(1)}s timeout)`,
        tone: 'text-blue-700 bg-blue-50 border-blue-200',
      };
    }
    if (recentAckLost && (!recentAck || recentAckLost.tick > recentAck.tick)) {
      return {
        label: `ACK Missed — Retrying safely`,
        tone: 'text-amber-700 bg-amber-50 border-amber-200',
      };
    }
    if (recentAck) {
      return {
        label: `ACK Received (#${recentAck.messageId})`,
        tone: 'text-emerald-700 bg-emerald-50 border-emerald-200',
      };
    }
    if (lastEvent && lastEvent.type === 'PACKET_LOST' && engine.currentTick - lastEvent.tick <= 6) {
      return {
        label: `Link Blocked / Packet Lost`,
        tone: 'text-red-700 bg-red-50 border-red-200',
      };
    }
    return {
      label: 'Idle (No Active ACK Wait)',
      tone: 'text-slate-600 bg-slate-50 border-slate-200',
    };
  };

  // Purely event-driven packet transit telemetry (zero fake timers or looping CSS animations)
  const getEventDrivenTransit = (side: PolicySimulationSide) => {
    const inFlight = side.sender.inFlight;
    const recentAck = [...side.events]
      .reverse()
      .find((e) => e.type === 'ACK_RECEIVED' && engine.currentTick - e.tick <= 4);
    const recentLoss = [...side.events]
      .reverse()
      .find((e) => (e.type === 'PACKET_LOST' || e.type === 'ACK_LOST') && engine.currentTick - e.tick <= 3);

    if (inFlight) {
      const span = Math.max(1, inFlight.timeoutTick - inFlight.sentAtTick);
      const elapsed = Math.max(0, engine.currentTick - inFlight.sentAtTick);
      const pct = Math.min(82, Math.max(18, Math.round((elapsed / span) * 75) + 15));
      return {
        active: true,
        direction: 'FORWARD' as const,
        positionPct: pct,
        label: `${inFlight.packet.layer} #${inFlight.packet.messageId} (c${inFlight.packet.chunkIndex + 1}/${inFlight.packet.totalChunks})`,
        badgeClass:
          inFlight.packet.layer === MessageLayer.L0
            ? 'bg-red-600 text-white border-red-700'
            : inFlight.packet.layer === MessageLayer.L1
            ? 'bg-amber-600 text-white border-amber-700'
            : 'bg-blue-600 text-white border-blue-700',
      };
    }

    if (recentAck) {
      const age = engine.currentTick - recentAck.tick;
      const pct = Math.max(14, 82 - age * 18);
      return {
        active: true,
        direction: 'RETURN_ACK' as const,
        positionPct: pct,
        label: `ACK #${recentAck.messageId}`,
        badgeClass: 'bg-teal-600 text-white border-teal-700',
      };
    }

    if (recentLoss) {
      return {
        active: true,
        direction: 'DROPPED' as const,
        positionPct: 50,
        label: recentLoss.type === 'ACK_LOST' ? 'ACK Dropped' : 'Packet Dropped',
        badgeClass: 'bg-red-50 text-red-700 border-red-300',
      };
    }

    return {
      active: false,
      direction: 'IDLE' as const,
      positionPct: 0,
      label: windowOpen ? 'Link Ready' : 'Waiting for Signal',
      badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
    };
  };

  const getPlainEnglishStatus = (side: PolicySimulationSide): string => {
    const inFlight = side.sender.inFlight;
    const queue = side.sender.queue;
    const pendingL0 = queue.filter(
      (m) => m.blueprint.layer === MessageLayer.L0 && m.state !== DeliveryState.DELIVERED
    );
    const deliveredL0 = queue.filter(
      (m) => m.blueprint.layer === MessageLayer.L0 && m.state === DeliveryState.DELIVERED
    );

    if (inFlight) {
      const p = inFlight.packet;
      if (p.layer === MessageLayer.L0) {
        return `Transmitting critical L0 alert #${p.messageId} (${windowOpen ? 'network available' : 'signal closed — waiting to retry'}).`;
      }
      if (pendingL0.length > 0 && side.policy === 'FIFO') {
        return `Sending older ${p.layer} #${p.messageId} (chunk ${p.chunkIndex + 1}/${p.totalChunks}) while ${pendingL0.length} emergency L0 alert waits behind it.`;
      }
      return `Sending ${p.layer} #${p.messageId} (chunk ${p.chunkIndex + 1}/${p.totalChunks}) and awaiting receiver ACK.`;
    }

    if (deliveredL0.length > 0 && pendingL0.length === 0) {
      const first = deliveredL0[0];
      const lat = (((first.deliveredAtTick ?? 0) - first.blueprint.createdAtTick) * 0.1).toFixed(1);
      return `Critical L0 alert delivered in ${lat}s. ${
        queue.some((m) => m.state === DeliveryState.PARTIAL || m.state === DeliveryState.QUEUED)
          ? 'Resuming lower-priority backlog during open windows.'
          : 'All queued messages delivered.'
      }`;
    }

    if (pendingL0.length > 0) {
      return side.policy === 'WINDOWWISE'
        ? 'Emergency L0 promoted to front of queue—will transmit first as soon as signal opens.'
        : 'Emergency L0 waiting in creation order behind older background messages.';
    }

    return 'Queue idle or waiting for the next connectivity window.';
  };

  const renderPolicyColumn = (
    title: string,
    sideLabel: string,
    subtitle: string,
    side: PolicySimulationSide,
    accent: 'slate' | 'teal'
  ) => {
    const inFlight = side.sender.inFlight;
    const queue = side.sender.queue;
    const pendingMsgs = queue.filter(
      (q) =>
        q.state !== DeliveryState.DELIVERED &&
        q.state !== DeliveryState.EXPIRED &&
        q.state !== DeliveryState.SUPERSEDED
    );
    const deliveredMsgs = queue.filter((q) => q.state === DeliveryState.DELIVERED);
    const l0Msgs = queue.filter((m) => m.blueprint.layer === MessageLayer.L0);
    const l0Delivered = l0Msgs.filter((m) => m.state === DeliveryState.DELIVERED);
    const l2Msgs = queue.filter((m) => m.blueprint.layer === MessageLayer.L2);
    const l2TotalChunks = l2Msgs.reduce((acc, m) => acc + m.totalChunks, 0);
    const l2AckedChunks = l2Msgs.reduce((acc, m) => acc + m.ackedChunks.length, 0);
    const l2Pct = l2TotalChunks > 0 ? Math.round((l2AckedChunks / l2TotalChunks) * 100) : 0;

    const firstL0 = l0Delivered[0];
    const firstL0Latency = firstL0
      ? `${(((firstL0.deliveredAtTick ?? 0) - firstL0.blueprint.createdAtTick) * 0.1).toFixed(1)} s`
      : isFinished && l0Msgs.length > 0
      ? 'NEVER'
      : 'Pending';

    const currentPacketText = inFlight
      ? `${inFlight.packet.layer} #${inFlight.packet.messageId} (${inFlight.packet.chunkIndex + 1}/${inFlight.packet.totalChunks})`
      : 'None (Idle)';

    const ackMeta = getAckStatusMeta(side);
    const transit = getEventDrivenTransit(side);

    const ordered = [...queue].sort((a, b) => {
      if (side.policy === 'FIFO') {
        return a.blueprint.createdAtTick - b.blueprint.createdAtTick;
      }
      const rankState = (s: DeliveryState) =>
        s === DeliveryState.IN_FLIGHT
          ? 0
          : s === DeliveryState.QUEUED || s === DeliveryState.PARTIAL
          ? 1
          : 2;
      const rDiff = rankState(a.state) - rankState(b.state);
      if (rDiff !== 0) return rDiff;
      if (a.blueprint.layer !== b.blueprint.layer) {
        const lRank = { L0: 0, L1: 1, L2: 2 };
        return lRank[a.blueprint.layer] - lRank[b.blueprint.layer];
      }
      return b.lastScore - a.lastScore;
    });

    return (
      <section
        className={`flex flex-col rounded-2xl border bg-white shadow-sm ${
          accent === 'teal' ? 'border-teal-200' : 'border-slate-200'
        }`}
      >
        {/* Panel Title */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div>
            <div className="flex items-center gap-2">
              <span
                className={`font-mono text-xs font-bold uppercase tracking-wider ${
                  accent === 'teal' ? 'text-teal-700' : 'text-slate-500'
                }`}
              >
                {sideLabel}
              </span>
            </div>
            <h2 className="mt-0.5 font-display text-lg font-bold text-slate-950">{title}</h2>
            <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
          </div>
          <div className="text-right shrink-0">
            <div className="flex items-center justify-end gap-1 text-xs text-slate-500">
              <span>First L0 Delivery</span>
              <span title="Time from emergency creation until the receiver verified delivery with an ACK">
                <HelpCircle className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              </span>
            </div>
            <div
              className={`mt-0.5 font-mono text-lg font-bold tabular-nums ${
                firstL0
                  ? 'text-emerald-700'
                  : firstL0Latency === 'NEVER'
                  ? 'text-red-700'
                  : 'text-amber-700'
              }`}
            >
              {firstL0Latency}
            </div>
          </div>
        </div>

        {/* Plain-English Live Status */}
        <div className="border-b border-slate-100 bg-slate-50/80 px-6 py-3 text-xs font-medium text-slate-800">
          {getPlainEnglishStatus(side)}
        </div>

        {/* Required 7 Operational Telemetry Readouts */}
        <div className="grid grid-cols-2 gap-3 border-b border-slate-100 px-6 py-4 sm:grid-cols-3">
          <div
            className="rounded-xl border border-slate-200 bg-slate-50 p-3"
            title="The message packet currently on the wire waiting for acknowledgement"
          >
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
              <Package className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
              <span>Current Packet</span>
            </div>
            <div className="mt-1 truncate font-mono text-xs font-semibold text-slate-950 tabular-nums">
              {currentPacketText}
            </div>
          </div>

          <div
            className="rounded-xl border border-slate-200 bg-slate-50 p-3"
            title="Total messages in sender buffer (queued + completed)"
          >
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
              <Clock className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
              <span>Queue Size</span>
            </div>
            <div className="mt-1 font-mono text-xs font-semibold text-slate-950 tabular-nums">
              {queue.length} msgs total
            </div>
          </div>

          <div
            className="rounded-xl border border-slate-200 bg-slate-50 p-3"
            title="Messages fully acknowledged by receiver"
          >
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              <span>Delivered</span>
            </div>
            <div className="mt-1 font-mono text-xs font-semibold text-emerald-700 tabular-nums">
              {deliveredMsgs.length} {deliveredMsgs.length === 1 ? 'msg' : 'msgs'}
            </div>
          </div>

          <div
            className="rounded-xl border border-slate-200 bg-slate-50 p-3"
            title="Messages still waiting to finish transmission"
          >
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
              <Send className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
              <span>Pending</span>
            </div>
            <div className="mt-1 font-mono text-xs font-semibold text-amber-700 tabular-nums">
              {pendingMsgs.length} {pendingMsgs.length === 1 ? 'msg' : 'msgs'}
            </div>
          </div>

          <div
            className="rounded-xl border border-slate-200 bg-slate-50 p-3"
            title="Number of automatic stop-and-wait retransmissions after packet or ACK loss"
          >
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
              <RefreshCw className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
              <span>Retries</span>
            </div>
            <div className="mt-1 font-mono text-xs font-semibold text-slate-950 tabular-nums">
              {side.sender.retries} {side.sender.retries === 1 ? 'attempt' : 'attempts'}
            </div>
          </div>

          <div
            className={`rounded-xl border p-3 ${
              windowOpen
                ? 'border-emerald-200 bg-emerald-50/60'
                : 'border-red-200 bg-red-50/60'
            }`}
            title="Actual link availability observed on the channel (hidden from the sender)"
          >
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
              {windowOpen ? (
                <Wifi className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <WifiOff className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
              )}
              <span>Network</span>
            </div>
            <div
              className={`mt-1 font-mono text-xs font-bold ${
                windowOpen ? 'text-emerald-700' : 'text-red-700'
              }`}
            >
              {windowOpen ? 'Available' : 'Unavailable'}
            </div>
          </div>
        </div>

        {/* ACK Status & Event-Driven Packet Transit Track */}
        <div className="space-y-4 border-b border-slate-100 px-6 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-600">ACK Status:</span>
            <span className={`rounded-lg border px-2.5 py-1 font-mono text-xs font-medium ${ackMeta.tone}`}>
              {ackMeta.label}
            </span>
          </div>

          {/* Event-Driven Link Visual: moves strictly with actual simulation events */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
              <span className="inline-flex items-center gap-1">
                <Cpu className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                Sender
              </span>
              <span className="font-mono">
                {transit.active ? transit.label : 'Channel Idle — No packet in motion'}
              </span>
              <span className="inline-flex items-center gap-1">
                Receiver
                <Server className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
              </span>
            </div>

            <div className="relative mt-2.5 h-6 flex items-center">
              <div
                className={`h-1 w-full rounded-full ${
                  windowOpen ? 'bg-emerald-200' : 'bg-slate-200'
                }`}
              />
              {transit.active && (
                <div
                  className={`absolute -translate-x-1/2 rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold shadow-sm transition-all duration-100 ${transit.badgeClass}`}
                  style={{ left: `${transit.positionPct}%` }}
                >
                  {transit.direction === 'RETURN_ACK'
                    ? '← ACK'
                    : transit.direction === 'DROPPED'
                    ? '✕ LOST'
                    : 'PKT →'}
                </div>
              )}
            </div>
          </div>

          {/* Visual Queue Order Strip */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span className="font-medium">Queue Order (Next to Send →)</span>
              <span className="font-mono text-[11px] text-slate-500">
                Red L0 · Amber L1 · Blue L2
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {ordered.slice(0, 10).map((q) => {
                const isDone = q.state === DeliveryState.DELIVERED;
                const isSkipped =
                  q.state === DeliveryState.EXPIRED || q.state === DeliveryState.SUPERSEDED;
                const isActive = q.state === DeliveryState.IN_FLIGHT;

                const colorClass = isDone
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : isSkipped
                  ? 'border-slate-200 bg-slate-100 text-slate-400 line-through'
                  : q.blueprint.layer === MessageLayer.L0
                  ? 'border-red-500 bg-red-600 text-white'
                  : q.blueprint.layer === MessageLayer.L1
                  ? 'border-amber-300 bg-amber-100 text-amber-900'
                  : 'border-blue-200 bg-blue-50 text-blue-900';

                return (
                  <div
                    key={q.blueprint.messageId}
                    title={`${q.blueprint.layer} #${q.blueprint.messageId}: ${q.blueprint.summary} (${q.state})`}
                    className={`flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-xs font-semibold ${colorClass} ${
                      isActive ? 'ring-2 ring-slate-900 ring-offset-1' : ''
                    }`}
                  >
                    <span>{q.blueprint.layer}</span>
                    <span>#{q.blueprint.messageId}</span>
                    {q.totalChunks > 1 && (
                      <span className="opacity-80">
                        ({q.ackedChunks.length}/{q.totalChunks})
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* L2 Resumable Chunk Progress */}
          <div>
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>Historical L2 Chunk Progress (64 B resumable)</span>
              <span className="font-mono tabular-nums">
                {l2AckedChunks}/{l2TotalChunks} chunks ({l2Pct}%)
              </span>
            </div>
            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full bg-blue-600 transition-all duration-150"
                style={{ width: `${l2Pct}%` }}
              />
            </div>
          </div>
        </div>

        {/* Clean Queue Detail Table */}
        <div className="flex-1 overflow-x-auto px-6 py-4">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="pb-2 pr-2 font-semibold">Msg</th>
                <th className="pb-2 pr-2 font-semibold">Layer</th>
                <th className="pb-2 pr-2 font-semibold">Description</th>
                <th className="pb-2 pr-2 font-semibold text-right">Chunks</th>
                <th className="pb-2 font-semibold text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {queue.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-500">
                    Queue is empty.
                  </td>
                </tr>
              ) : (
                ordered.slice(0, 7).map((q) => (
                  <tr key={q.blueprint.messageId}>
                    <td className="py-2 pr-2 font-mono font-medium text-slate-900 tabular-nums">
                      #{q.blueprint.messageId}
                    </td>
                    <td
                      className={`py-2 pr-2 font-mono font-bold ${
                        q.blueprint.layer === MessageLayer.L0
                          ? 'text-red-700'
                          : q.blueprint.layer === MessageLayer.L1
                          ? 'text-amber-700'
                          : 'text-blue-700'
                      }`}
                    >
                      {q.blueprint.layer}
                    </td>
                    <td
                      className="max-w-[180px] truncate py-2 pr-2 text-slate-700"
                      title={q.blueprint.summary}
                    >
                      {q.blueprint.summary}
                    </td>
                    <td className="py-2 pr-2 text-right font-mono text-slate-600 tabular-nums">
                      {q.ackedChunks.length}/{q.totalChunks}
                    </td>
                    <td
                      className={`py-2 text-right font-mono font-semibold ${
                        q.state === DeliveryState.DELIVERED
                          ? 'text-emerald-700'
                          : q.state === DeliveryState.IN_FLIGHT
                          ? 'text-blue-700'
                          : q.state === DeliveryState.PARTIAL
                          ? 'text-amber-700'
                          : q.state === DeliveryState.EXPIRED || q.state === DeliveryState.SUPERSEDED
                          ? 'text-slate-400'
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
      </section>
    );
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      {/* Simulator Control Header */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-mono font-semibold text-teal-700">SIMULATED EXPERIMENT</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                t = {(engine.currentTick * 0.1).toFixed(1)} s / {(cfg.durationTicks * 0.1).toFixed(1)} s ({progressPct}%)
              </span>
              {latestReading?.waterLevelM !== undefined && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    Water: {latestReading.waterLevelM.toFixed(2)} m · Battery:{' '}
                    {latestReading.batteryPct.toFixed(0)}%
                  </span>
                </>
              )}
            </div>
            <h1 className="mt-1 font-display text-2xl font-bold text-slate-950">
              Side-by-Side FIFO vs WindowWise Simulator
            </h1>
          </div>

          {/* Primary Playback Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRunGuidedDemo}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Guided Demo
            </button>

            <button
              type="button"
              onClick={onStartPause}
              disabled={isFinished}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-teal-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isRunning ? (
                <>
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  Pause
                </>
              ) : engine.currentTick > 0 && !isFinished ? (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  Resume
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  Start
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => onStep(5)}
              disabled={isRunning || isFinished}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <StepForward className="h-3.5 w-3.5" aria-hidden="true" />
              Step 0.5s
            </button>

            <button
              type="button"
              onClick={onRunToEnd}
              disabled={isFinished}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <FastForward className="h-3.5 w-3.5" aria-hidden="true" />
              Run to End
            </button>

            <button
              type="button"
              onClick={() => onReset()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset
            </button>

            {isFinished && (
              <button
                type="button"
                onClick={onNavigateResults}
                className="rounded-xl bg-slate-950 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                View Results
              </button>
            )}
          </div>
        </div>

        {/* Beginner Walkthrough Tip */}
        <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50/60 px-4 py-2.5 text-xs text-slate-800">
          {demoNotice}
        </div>

        {/* Scenario, Injection & Signal Gate Row */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <div>
              <label htmlFor="sim-scenario" className="sr-only">
                Scenario
              </label>
              <select
                id="sim-scenario"
                value={cfg.scenario}
                onChange={(e) => applyConfigUpdate({ scenario: e.target.value as ScenarioType })}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-900"
              >
                <option value={ScenarioType.FLOOD}>Scenario: Flood Monitoring</option>
                <option value={ScenarioType.HUMAN_SOS}>Scenario: Human SOS (+ GPS)</option>
              </select>
            </div>
            <button
              type="button"
              onClick={onInjectHistorical}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Archive className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
              + Add Old Logs (L2)
            </button>
            <button
              type="button"
              onClick={onInjectFloodEmergency}
              className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100 whitespace-nowrap shrink-0"
            >
              <AlertTriangle className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
              + Trigger Flood Alert (L0)
            </button>
            <button
              type="button"
              onClick={onInjectHumanSos}
              className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100 whitespace-nowrap shrink-0"
            >
              <AlertTriangle className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
              + Trigger Human SOS (L0)
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 text-xs">
              <Radio
                className={`h-4 w-4 ${windowOpen ? 'text-emerald-600' : 'text-slate-400'}`}
                aria-hidden="true"
              />
              <span className="text-slate-600">Signal Gate:</span>
              <span
                className={`font-mono font-bold ${
                  windowOpen ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {windowOpen ? 'OPEN' : 'CLOSED'}
              </span>
            </div>
            <button
              type="button"
              onClick={onToggleManualWindow}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 ${
                engine.manualActiveWindow
                  ? 'bg-red-600 hover:bg-red-700'
                  : 'bg-slate-900 hover:bg-slate-800'
              }`}
            >
              {engine.manualActiveWindow ? 'Close Window' : 'Open Window'}
            </button>
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
              {showAdvanced ? 'Hide Settings' : 'Network & Seed'}
            </button>
          </div>
        </div>

        {/* Collapsible Advanced Settings */}
        {showAdvanced && (
          <div className="mt-4 space-y-4 border-t border-slate-200 pt-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <form onSubmit={handleSeedSubmit}>
                <label htmlFor="sim-seed" className="block text-xs font-medium text-slate-700">
                  Random Seed
                </label>
                <div className="mt-1 flex gap-1.5">
                  <input
                    id="sim-seed"
                    type="number"
                    min={1}
                    value={seedInput}
                    onChange={(e) => setSeedInput(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 tabular-nums"
                  />
                  <button
                    type="submit"
                    className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
                  >
                    Set
                  </button>
                </div>
              </form>

              <div>
                <label htmlFor="sim-window-mode" className="block text-xs font-medium text-slate-700">
                  Connectivity Windows (1–10s)
                </label>
                <div className="mt-1 flex gap-1.5">
                  <select
                    id="sim-window-mode"
                    value={cfg.windowMode}
                    onChange={(e) =>
                      applyConfigUpdate({
                        windowMode: e.target.value as 'AUTO_SEEDED' | 'MANUAL',
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900"
                  >
                    <option value="AUTO_SEEDED">
                      Auto ({cfg.minWindowSec}–{cfg.maxWindowSec}s)
                    </option>
                    <option value="MANUAL">Manual Gate</option>
                  </select>
                  {cfg.windowMode === 'AUTO_SEEDED' && (
                    <select
                      aria-label="Max window duration seconds"
                      value={cfg.maxWindowSec}
                      onChange={(e) => {
                        const maxSec = Number(e.target.value);
                        applyConfigUpdate({
                          minWindowSec: Math.min(cfg.minWindowSec, maxSec),
                          maxWindowSec: maxSec,
                        });
                      }}
                      className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs text-slate-900"
                    >
                      {[2, 3, 4, 5, 6, 8, 10].map((s) => (
                        <option key={s} value={s}>
                          ≤{s}s
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="sim-pkt-loss" className="block text-xs font-medium text-slate-700">
                  Packet Loss ({Math.round(cfg.packetLossRate * 100)}%)
                </label>
                <input
                  id="sim-pkt-loss"
                  type="range"
                  min={0}
                  max={40}
                  step={2}
                  value={Math.round(cfg.packetLossRate * 100)}
                  onChange={(e) =>
                    applyConfigUpdate({ packetLossRate: Number(e.target.value) / 100 })
                  }
                  className="mt-2 w-full accent-teal-600"
                />
              </div>

              <div>
                <label htmlFor="sim-ack-loss" className="block text-xs font-medium text-slate-700">
                  ACK Loss ({Math.round(cfg.ackLossRate * 100)}%)
                </label>
                <input
                  id="sim-ack-loss"
                  type="range"
                  min={0}
                  max={40}
                  step={2}
                  value={Math.round(cfg.ackLossRate * 100)}
                  onChange={(e) =>
                    applyConfigUpdate({ ackLossRate: Number(e.target.value) / 100 })
                  }
                  className="mt-2 w-full accent-teal-600"
                />
              </div>

              <div>
                <label htmlFor="sim-retry-profile" className="block text-xs font-medium text-slate-700">
                  Retry Timeout / Speed
                </label>
                <div className="mt-1 flex gap-1.5">
                  <select
                    id="sim-retry-profile"
                    value={cfg.retryProfile}
                    onChange={(e) =>
                      applyConfigUpdate({ retryProfile: e.target.value as RetryProfile })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900"
                  >
                    <option value={RetryProfile.ADAPTIVE}>Adaptive</option>
                    <option value={RetryProfile.EMERGENCY}>Emergency (500ms)</option>
                    <option value={RetryProfile.NORMAL}>Normal (900ms)</option>
                    <option value={RetryProfile.LOW_BATTERY}>Low Bat (2000ms)</option>
                  </select>
                  <select
                    aria-label="Simulation speed"
                    value={speedMultiplier}
                    onChange={(e) => onSpeedChange(Number(e.target.value))}
                    className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs text-slate-900"
                  >
                    <option value={1}>1x</option>
                    <option value={2}>2x</option>
                    <option value={5}>5x</option>
                    <option value={10}>10x</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 pt-3">
              <span className="text-xs text-slate-500">
                Prototype sensor thresholds: Watch {cfg.thresholds.watchWaterLevelM.toFixed(1)} m ·
                Danger {cfg.thresholds.dangerWaterLevelM.toFixed(1)} m (demonstration settings, not
                official safety standards).
              </span>
              <button
                type="button"
                onClick={() => setShowTuning((v) => !v)}
                className="text-xs font-medium text-teal-700 hover:underline"
              >
                {showTuning ? 'Hide Scoring Weights' : 'Adjust Scoring Weights'}
              </button>
            </div>

            {showTuning && (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label htmlFor="w-sev" className="block text-xs text-slate-600">
                    Severity Weight ({cfg.weights.severity.toFixed(2)})
                  </label>
                  <input
                    id="w-sev"
                    type="range"
                    min={0.1}
                    max={0.7}
                    step={0.05}
                    value={cfg.weights.severity}
                    onChange={(e) =>
                      applyConfigUpdate({
                        weights: { ...cfg.weights, severity: Number(e.target.value) },
                      })
                    }
                    className="mt-1 w-full accent-teal-600"
                  />
                </div>
                <div>
                  <label htmlFor="w-urg" className="block text-xs text-slate-600">
                    Urgency Weight ({cfg.weights.urgency.toFixed(2)})
                  </label>
                  <input
                    id="w-urg"
                    type="range"
                    min={0.05}
                    max={0.6}
                    step={0.05}
                    value={cfg.weights.urgency}
                    onChange={(e) =>
                      applyConfigUpdate({
                        weights: { ...cfg.weights, urgency: Number(e.target.value) },
                      })
                    }
                    className="mt-1 w-full accent-teal-600"
                  />
                </div>
                <div>
                  <label htmlFor="w-fresh" className="block text-xs text-slate-600">
                    Freshness Weight ({cfg.weights.freshness.toFixed(2)})
                  </label>
                  <input
                    id="w-fresh"
                    type="range"
                    min={0.05}
                    max={0.5}
                    step={0.05}
                    value={cfg.weights.freshness}
                    onChange={(e) =>
                      applyConfigUpdate({
                        weights: { ...cfg.weights, freshness: Number(e.target.value) },
                      })
                    }
                    className="mt-1 w-full accent-teal-600"
                  />
                </div>
                <div>
                  <label htmlFor="t-danger" className="block text-xs text-slate-600">
                    Prototype Danger Level ({cfg.thresholds.dangerWaterLevelM.toFixed(1)} m)
                  </label>
                  <input
                    id="t-danger"
                    type="range"
                    min={2.8}
                    max={4.5}
                    step={0.1}
                    value={cfg.thresholds.dangerWaterLevelM}
                    onChange={(e) =>
                      applyConfigUpdate({
                        thresholds: {
                          ...cfg.thresholds,
                          dangerWaterLevelM: Number(e.target.value),
                        },
                      })
                    }
                    className="mt-1 w-full accent-teal-600"
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Live Dataset Monitor & Interactive Graph Manipulation */}
      <DatasetMonitorPanel
        engine={engine}
        isRunning={isRunning}
        onStartLiveStream={onStartLiveStream}
        onApplyPreset={onApplyPreset}
        onLiveSample={onLiveSample}
        onEditDatasetPoint={onEditDatasetPoint}
        onUpdateThresholds={onUpdateThresholds}
        onAddWindowAt={onAddWindowAt}
        onRemoveWindow={onRemoveWindow}
      />

      {/* Side-by-Side Comparison: LEFT FIFO vs RIGHT WINDOWWISE */}
      <div className="grid gap-6 lg:grid-cols-2">
        {renderPolicyColumn(
          'FIFO Scheduler',
          'LEFT · BASELINE (FIFO)',
          'Transmits in creation order · Urgent L0 alerts wait behind old logs',
          engine.fifo,
          'slate'
        )}
        {renderPolicyColumn(
          'WindowWise Scheduler',
          'RIGHT · INTELLIGENT (WINDOWWISE)',
          'Sends L0 alerts first · Pauses & resumes L2 chunks seamlessly',
          engine.windowwise,
          'teal'
        )}
      </div>

      {/* Live Analytics Chart + Connectivity Timeline */}
      <div className="grid gap-6 lg:grid-cols-5">
        {/* Live Progress Chart */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-2">
          <h2 className="font-display text-base font-semibold text-slate-950">
            Live Delivery Progress
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Cumulative messages verified by receiver ACKs over elapsed simulation time
          </p>
          <div className="mt-4 h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="timeLabel" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Area
                  type="monotone"
                  dataKey="fifoDelivered"
                  name="FIFO Delivered"
                  stroke="#64748b"
                  fill="#cbd5e1"
                  fillOpacity={0.35}
                  strokeWidth={2}
                />
                <Area
                  type="monotone"
                  dataKey="wwDelivered"
                  name="WindowWise Delivered"
                  stroke="#0d9488"
                  fill="#99f6e4"
                  fillOpacity={0.35}
                  strokeWidth={2.5}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Connectivity Windows Bar & Event Stream */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-3">
          <div className="flex flex-col gap-3 border-b border-slate-100 pb-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-950">
                Connectivity Windows & Event Log
              </h2>
              <p className="text-xs text-slate-500">
                Green intervals show brief network openings (unknown in advance to either sender)
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
              {([
                ['ALL', 'All'],
                ['CRITICAL', 'Windows & L0/L2'],
                ['LOSSES', 'Losses & Retries'],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setEventFilter(key)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    eventFilter === key
                      ? 'bg-white text-slate-950 shadow-sm'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4">
            <div className="mb-1.5 flex items-center justify-between text-xs text-slate-500">
              <span>Signal Timeline (Green = Available, Gray = Blackout)</span>
              <span className="font-mono tabular-nums">
                0s → {(cfg.durationTicks * 0.1).toFixed(0)}s
              </span>
            </div>
            <div className="relative h-6 w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
              {engine.getActiveWindows().map((w) => {
                const leftPct = Math.min(100, (w.startTick / cfg.durationTicks) * 100);
                const endClamped = Math.min(cfg.durationTicks, w.endTick);
                const widthPct = Math.max(
                  0.6,
                  ((endClamped - w.startTick) / cfg.durationTicks) * 100
                );
                return (
                  <div
                    key={w.id}
                    title={`${w.id}: ${(w.startTick * 0.1).toFixed(1)}s – ${(endClamped * 0.1).toFixed(1)}s`}
                    className="absolute top-0 h-full border-x border-emerald-500/60 bg-emerald-400/50"
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                  />
                );
              })}
              <div
                className="absolute top-0 h-full w-0.5 bg-slate-950"
                style={{ left: `${progressPct}%` }}
              />
            </div>
          </div>

          <div className="mt-4 max-h-52 divide-y divide-slate-100 overflow-y-auto text-xs">
            {combinedEvents.length === 0 ? (
              <div className="py-8 text-center text-slate-500">
                Press Start or Guided Demo to observe live packet transmissions and acknowledgements.
              </div>
            ) : (
              [...combinedEvents]
                .reverse()
                .slice(0, 60)
                .map((ev) => (
                  <div key={ev.id} className="flex flex-wrap items-baseline gap-2 py-2">
                    <span className="w-12 shrink-0 font-mono text-slate-500 tabular-nums">
                      {(ev.tick * 0.1).toFixed(1)}s
                    </span>
                    <span
                      className={`w-24 shrink-0 font-mono font-semibold ${
                        ev.policy === 'ENV'
                          ? 'text-teal-700'
                          : ev.policy === 'WINDOWWISE'
                          ? 'text-blue-700'
                          : 'text-slate-600'
                      }`}
                    >
                      {ev.policy}
                    </span>
                    <span
                      className={`w-36 shrink-0 font-mono font-semibold ${
                        ev.type === 'L0_PREEMPTION' ||
                        ev.type === 'PACKET_LOST' ||
                        ev.type === 'ACK_LOST'
                          ? 'text-red-700'
                          : ev.type === 'ACK_RECEIVED' || ev.type === 'WINDOW_OPEN'
                          ? 'text-emerald-700'
                          : ev.type === 'L2_RESUMPTION' || ev.type === 'RETRY_TIMEOUT'
                          ? 'text-amber-700'
                          : 'text-slate-700'
                      }`}
                    >
                      {ev.type}
                    </span>
                    <span className="text-slate-700">{ev.detail}</span>
                  </div>
                ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
