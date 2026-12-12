import React from 'react';
import {
  ArrowRight,
  Play,
  ShieldAlert,
  TrendingUp,
  Archive,
  Radio,
  Cpu,
  CheckCircle2,
  Clock,
  Layers,
  Zap,
} from 'lucide-react';

interface LandingPageProps {
  onStartSimulation: () => void;
  onViewArchitecture: () => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  onStartSimulation,
  onViewArchitecture,
}) => {
  return (
    <div className="bg-white">
      {/* Hero Section */}
      <section className="mx-auto max-w-6xl px-4 pt-12 pb-14 sm:px-6 lg:px-8 lg:pt-16">
        <div className="grid items-center gap-12 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-7">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
              <span className="text-teal-700 font-semibold">Team Robo Rangers</span>
              <span aria-hidden="true">·</span>
              <span>Hacker Town</span>
              <span aria-hidden="true">·</span>
              <span>SIMULATED Phase 1 Prototype</span>
            </div>

            <h1 className="font-display text-4xl font-extrabold tracking-tight text-slate-950 sm:text-5xl [text-wrap:balance] leading-[1.12]">
              When the network opens, every byte matters.
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
              In disaster zones and remote regions, network links may appear for only a few seconds
              before disconnecting again. WindowWise schedules emergency alerts ahead of routine
              historical logs so critical messages arrive during the shortest connectivity windows.
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <button
                type="button"
                onClick={onStartSimulation}
                className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-6 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-700 whitespace-nowrap shrink-0"
              >
                <Play className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                Start Simulation
              </button>
              <button
                type="button"
                onClick={onViewArchitecture}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-5 py-3 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                View System Overview
                <ArrowRight className="h-4 w-4 text-slate-500" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Sender -> Intermittent Network -> Receiver Visual Card */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <span className="text-xs font-semibold text-slate-900">
                  Communication Flow
                </span>
                <span className="font-mono text-xs text-slate-500">SIMULATED</span>
              </div>

              <div className="mt-5 space-y-4">
                <div className="flex items-start gap-3.5 rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
                    <Cpu className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-slate-950">Sender Device</div>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                      Sorts pending messages into L0 (Emergency), L1 (Trend), and L2 (Archive) without knowing future network windows.
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-center gap-2 text-xs font-medium text-slate-500">
                  <ArrowRight className="h-4 w-4 rotate-90 text-teal-600" strokeWidth={2} aria-hidden="true" />
                  <span>Unpredictable 1–10s connectivity bursts</span>
                </div>

                <div className="flex items-start gap-3.5 rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
                    <Radio className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-slate-950">Intermittent Network</div>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                      Unstable link with packet loss and ACK loss. Controlled independently outside the sender.
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-center gap-2 text-xs font-medium text-slate-500">
                  <ArrowRight className="h-4 w-4 rotate-90 text-teal-600" strokeWidth={2} aria-hidden="true" />
                  <span>Verified packets + returning ACKs</span>
                </div>

                <div className="flex items-start gap-3.5 rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                    <CheckCircle2 className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-slate-950">Receiver Station</div>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                      Deduplicates retries, reassembles 64-byte chunks, and verifies delivery with matching ACKs.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Three Information Layers: L0, L1, L2 */}
      <section className="border-t border-slate-100 bg-slate-50/70 py-14">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <h2 className="font-display text-2xl font-bold text-slate-950">
              Three Priority Layers Built for Short Windows
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Every message is classified automatically with an explicit explanation so urgent alerts never wait behind background telemetry.
            </p>
          </div>

          <div className="mt-8 grid gap-6 md:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-50 text-red-600">
                  <ShieldAlert className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                </div>
                <span className="font-mono text-xs font-bold text-red-700">L0 · CRITICAL ALERT</span>
              </div>
              <h3 className="mt-4 font-display text-lg font-semibold text-slate-950">
                Always Sent First
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Flood danger thresholds, rapid surges, and Human SOS alerts (with GPS coordinates). Encoded into a compact 10-byte application payload.
              </p>
              <div className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
                Never dropped · Preempts L2 between chunks
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                  <TrendingUp className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                </div>
                <span className="font-mono text-xs font-bold text-amber-700">L1 · TREND DATA</span>
              </div>
              <h3 className="mt-4 font-display text-lg font-semibold text-slate-950">
                Freshness-Aware Updates
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Gradual rise alerts, rate-of-change readings, and isolated sensor faults. Newer readings supersede older unsent ones automatically.
              </p>
              <div className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
                Expired trends skipped · Frozen Watch baseline
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                  <Archive className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                </div>
                <span className="font-mono text-xs font-bold text-blue-700">L2 · HISTORICAL LOGS</span>
              </div>
              <h3 className="mt-4 font-display text-lg font-semibold text-slate-950">
                64-Byte Resumable Chunks
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Historical sensor archives and device network metadata transmitted in background gaps without blocking urgent traffic.
              </p>
              <div className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
                Resumes from last ACK · Cannot overtake L0
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FIFO vs WindowWise Comparison + Key Benefits */}
      <section className="py-14">
        <div className="mx-auto max-w-6xl space-y-12 px-4 sm:px-6 lg:px-8">
          <div className="grid gap-6 md:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 shadow-sm">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-slate-950">
                  Traditional FIFO Queue
                </h3>
                <span className="font-mono text-xs font-semibold text-slate-500">BASELINE</span>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Sends every message strictly in creation order. If 25 historical records are queued before a flood alert occurs, the alert waits at the back of the line while brief connectivity windows close.
              </p>
              <div className="mt-5 flex flex-wrap items-center gap-2 font-mono text-xs">
                <span className="rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-blue-800">L2 Chunk 1</span>
                <span className="text-slate-400">→</span>
                <span className="rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-blue-800">L2 Chunk 2</span>
                <span className="text-slate-400">→</span>
                <span className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 font-semibold text-red-700">L0 Emergency Waiting</span>
              </div>
            </div>

            <div className="rounded-2xl border border-teal-200 bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-slate-950">
                  WindowWise Priority Scheduler
                </h3>
                <span className="font-mono text-xs font-semibold text-teal-700">INTELLIGENT</span>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Finishes any in-flight packet safely, then immediately promotes L0 emergencies to the front. After receiving its ACK, L2 resumes from its exact last acknowledged 64-byte chunk.
              </p>
              <div className="mt-5 flex flex-wrap items-center gap-2 font-mono text-xs">
                <span className="rounded-lg bg-red-600 px-2.5 py-1.5 font-semibold text-white">L0 Emergency Sent 1st</span>
                <span className="text-slate-400">→</span>
                <span className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-amber-900">L1 Trend</span>
                <span className="text-slate-400">→</span>
                <span className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-blue-800">L2 Resumes</span>
              </div>
            </div>
          </div>

          {/* Key Benefits */}
          <div>
            <h2 className="font-display text-xl font-bold text-slate-950">
              Key Engineering Benefits
            </h2>
            <div className="mt-5 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-5">
                <Clock className="h-5 w-5 text-teal-600" strokeWidth={1.75} aria-hidden="true" />
                <h3 className="mt-3 text-sm font-semibold text-slate-950">Faster Critical Delivery</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  L0 overrides all background queues so life-safety alerts fit into short 1–10s windows.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-5">
                <Layers className="h-5 w-5 text-blue-600" strokeWidth={1.75} aria-hidden="true" />
                <h3 className="mt-3 text-sm font-semibold text-slate-950">Zero Wasted Progress</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Chunk-level ACKs ensure interrupted L2 transfers resume cleanly without re-sending old chunks.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-5">
                <CheckCircle2 className="h-5 w-5 text-teal-600" strokeWidth={1.75} aria-hidden="true" />
                <h3 className="mt-3 text-sm font-semibold text-slate-950">Duplicate-Safe Receiver</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Lost ACKs trigger safe retries that the receiver re-acknowledges without storing duplicate records.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-5">
                <Zap className="h-5 w-5 text-blue-600" strokeWidth={1.75} aria-hidden="true" />
                <h3 className="mt-3 text-sm font-semibold text-slate-950">Fair Seeded Benchmarks</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Identical timestamps, packet loss, and hidden window schedules drive both FIFO and WindowWise.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
