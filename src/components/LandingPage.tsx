import React from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Clock,
  Layers,
  Radio,
  ShieldAlert,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { SimulationMetrics } from '../core/types';

export const LandingPage: React.FC<{
  windowOpenNow: boolean;
  fifoMetrics: SimulationMetrics;
  wwMetrics: SimulationMetrics;
  onStartSimulation: () => void;
  onInspectPackets: () => void;
  onOpenPhase2: () => void;
}> = ({
  windowOpenNow,
  fifoMetrics,
  wwMetrics,
  onStartSimulation,
  onInspectPackets,
  onOpenPhase2,
}) => {
  return (
    <div className="space-y-12">
      {/* Hero Section */}
      <section className="rounded-2xl border border-slate-200 bg-white p-8 shadow-xs md:p-10">
        <div className="grid items-stretch gap-8 lg:grid-cols-12">
          <div className="flex flex-col justify-between lg:col-span-7">
            <div>
              <p className="text-xs font-semibold tracking-wide text-teal-700">
                Phase 1 · Browser-Based Intermittent Network Simulator
              </p>
              <h1
                className="mt-3 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl lg:text-[2.6rem] lg:leading-[1.12]"
                style={{ textWrap: 'balance' }}
              >
                When the network opens, every byte matters.
              </h1>
              <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-600">
                In disaster zones and remote sensor fields, connectivity may appear for only a few
                seconds before dropping again. WindowWise replaces first-in-first-out queues with
                an urgency-aware priority scheduler so critical flood spikes and human SOS beacons
                never wait behind bulky historical logs.
              </p>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={onStartSimulation}
                className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-700 whitespace-nowrap"
              >
                Start Simulation
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onInspectPackets}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
              >
                Inspect Queue & Packets
              </button>
            </div>
          </div>

          {/* Sender -> Intermittent Link -> Receiver Architecture Visual */}
          <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50 p-6 lg:col-span-5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Live Architecture State</span>
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                {windowOpenNow ? (
                  <>
                    <Wifi className="h-3.5 w-3.5 text-emerald-600" />
                    Window Open
                  </>
                ) : (
                  <>
                    <WifiOff className="h-3.5 w-3.5 text-amber-600" />
                    Link Disconnected
                  </>
                )}
              </span>
            </div>

            <div className="my-6 space-y-3">
              <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-4 py-3">
                <div>
                  <div className="text-xs text-slate-500">01 · Edge Sender</div>
                  <div className="text-sm font-semibold text-slate-900">
                    L0 / L1 / L2 Priority Queue
                  </div>
                </div>
                <span className="font-mono text-xs font-semibold text-blue-700 tabular-nums">
                  {wwMetrics.totalMessages} msgs
                </span>
              </div>

              <div className="flex items-center justify-center gap-2 text-xs text-slate-500">
                <div className="h-px flex-1 bg-slate-200" />
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                  <Radio className="h-3.5 w-3.5 text-teal-600" />
                  2–4s Intermittent RF / Sat Link
                </span>
                <div className="h-px flex-1 bg-slate-200" />
              </div>

              <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-4 py-3">
                <div>
                  <div className="text-xs text-slate-500">02 · Base Receiver</div>
                  <div className="text-sm font-semibold text-slate-900">
                    ACK & Duplicate Suppression
                  </div>
                </div>
                <span className="font-mono text-xs font-semibold text-emerald-700 tabular-nums">
                  {wwMetrics.acksReceived} ACKs
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-4 text-xs">
              <div>
                <div className="text-slate-500">FIFO L0 Delivery</div>
                <div className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums">
                  {fifoMetrics.l0DeliveryRatePct}%
                </div>
              </div>
              <div>
                <div className="text-slate-500">WindowWise L0 Delivery</div>
                <div className="mt-0.5 font-mono text-base font-semibold text-teal-700 tabular-nums">
                  {wwMetrics.l0DeliveryRatePct}%
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* L0 / L1 / L2 Priority Tiers */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              Three-Tier Information Architecture
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Every sensor reading and distress event is classified at the edge before entering the
              transmission scheduler.
            </p>
          </div>
          <span className="text-xs text-slate-500">
            Preemption · Coalescing · Chunked Resumption
          </span>
        </div>

        <div className="grid gap-5 md:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-red-700">Layer 0 · Critical</span>
              <ShieldAlert className="h-4 w-4 text-red-600" />
            </div>
            <h3 className="mt-2 text-base font-semibold text-slate-900">
              Flood Emergencies & Human SOS
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Compact 10-byte binary frames with highest base score and short retry delays. Preempts
              all background archives the instant a window opens.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-amber-700">Layer 1 · Elevated</span>
              <Activity className="h-4 w-4 text-amber-600" />
            </div>
            <h3 className="mt-2 text-base font-semibold text-slate-900">
              Sensor Trends & Fault Isolation
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Captures rising water anomalies, vitals spikes, and physical outlier faults while
              coalescing stale unstarted updates for the same signal.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-blue-700">Layer 2 · Background</span>
              <Layers className="h-4 w-4 text-blue-600" />
            </div>
            <h3 className="mt-2 text-base font-semibold text-slate-900">
              Historical Archives & Logs
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Multi-chunk JSON batches split into 96-byte frames that pause cleanly when windows
              close or when an L0 emergency arrives.
            </p>
          </div>
        </div>
      </section>

      {/* FIFO vs WindowWise Summary */}
      <section className="rounded-2xl border border-slate-200 bg-white p-8">
        <div className="grid gap-8 md:grid-cols-2">
          <div>
            <div className="text-xs font-semibold text-slate-500">Baseline Comparison</div>
            <h2 className="mt-1 text-xl font-bold text-slate-900">
              FIFO Queue vs WindowWise Scheduler
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Both schedulers receive identical events, connectivity windows, bitrate constraints,
              and deterministic packet/ACK loss in real time. Only the transmission ordering policy
              differs.
            </p>
            <div className="mt-5 space-y-2.5 text-sm text-slate-700">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-600" />
                <span>L0 critical alerts skip ahead of queued L2 archival chunks</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-600" />
                <span>Chunk-level ACKs avoid retransmitting entire batches on drops</span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 shrink-0 text-teal-600" />
                <span>Deadline-aware aging prevents starvation during repeated outages</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="text-xs text-slate-500">Delivered Messages</div>
              <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {wwMetrics.deliveredMessages} / {wwMetrics.totalMessages}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                FIFO: {fifoMetrics.deliveredMessages} / {fifoMetrics.totalMessages}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="text-xs text-slate-500">L0 Mean Latency</div>
              <div className="mt-2 font-mono text-2xl font-bold text-teal-700 tabular-nums">
                {wwMetrics.l0MeanLatencyTicks !== null
                  ? `${(wwMetrics.l0MeanLatencyTicks * 0.1).toFixed(1)}s`
                  : 'Pending'}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                FIFO:{' '}
                {fifoMetrics.l0MeanLatencyTicks !== null
                  ? `${(fifoMetrics.l0MeanLatencyTicks * 0.1).toFixed(1)}s`
                  : 'Pending'}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="text-xs text-slate-500">Critical Byte Share</div>
              <div className="mt-2 font-mono text-2xl font-bold text-blue-700 tabular-nums">
                {wwMetrics.criticalBytesSharePct}%
              </div>
              <div className="mt-1 text-xs text-slate-500">
                FIFO: {fifoMetrics.criticalBytesSharePct}%
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="text-xs text-slate-500">Expired L0 Alerts</div>
              <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {wwMetrics.l0ExpiredCount}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                FIFO: {fifoMetrics.l0ExpiredCount}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Discreet Phase 2 entry footer */}
      <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-6 text-xs text-slate-500">
        <span>WindowWise · Team Robo Rangers · Standalone Phase 1 Browser Simulator</span>
        <button
          type="button"
          onClick={onOpenPhase2}
          className="inline-flex items-center gap-1.5 font-medium text-teal-700 transition-colors hover:text-teal-800"
        >
          Open Phase 2 Two-Laptop Live System
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </footer>
    </div>
  );
};
