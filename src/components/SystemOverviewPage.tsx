import React, { useState } from 'react';
import {
  Cpu,
  ListOrdered,
  Radio,
  Server,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  Clock,
  WifiOff,
  Wifi,
  Send,
} from 'lucide-react';
import { DualExperimentEngine } from '../core/simulationEngine';
import {
  DeliveryState,
  MessageLayer,
  ReceiverCommandType,
  SchedulerPolicy,
} from '../core/types';

interface SystemOverviewPageProps {
  engine: DualExperimentEngine;
  tickVersion: number;
  onToggleManualWindow: () => void;
  onIssueCommand: (type: ReceiverCommandType, parameter: string) => void;
  onOpenSimulator: () => void;
}

export const SystemOverviewPage: React.FC<SystemOverviewPageProps> = ({
  engine,
  onToggleManualWindow,
  onIssueCommand,
  onOpenSimulator,
}) => {
  const [selectedPolicy, setSelectedPolicy] = useState<SchedulerPolicy>(SchedulerPolicy.WINDOWWISE);
  const [cmdType, setCmdType] = useState<ReceiverCommandType>(ReceiverCommandType.SEND_HISTORICAL);
  const [cmdParam, setCmdParam] = useState<string>('last_10_samples');

  const side = selectedPolicy === SchedulerPolicy.WINDOWWISE ? engine.windowwise : engine.fifo;
  const sender = side.sender;
  const receiver = side.receiver;
  const windowOpen = engine.isWindowOpenAt(engine.currentTick);

  const pendingCount = sender.queue.filter(
    (m) =>
      m.state === DeliveryState.QUEUED ||
      m.state === DeliveryState.PARTIAL ||
      m.state === DeliveryState.IN_FLIGHT
  ).length;
  const deliveredCount = sender.queue.filter((m) => m.state === DeliveryState.DELIVERED).length;
  const inFlight = sender.inFlight;

  const recentAckReceived = [...side.events]
    .reverse()
    .find((e) => e.type === 'ACK_RECEIVED' && engine.currentTick - e.tick <= 12);

  const acceptedMessages = Array.from(receiver.acceptedMessages.values());

  const handleSendCommand = (e: React.FormEvent) => {
    e.preventDefault();
    onIssueCommand(cmdType, cmdParam.trim() || 'default');
  };

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="text-xs font-medium text-teal-700">
            SIMULATED SYSTEM MONITOR · t = {(engine.currentTick * 0.1).toFixed(1)} s
          </div>
          <h1 className="mt-1 font-display text-2xl font-bold text-slate-950">
            System Overview & Receiver Architecture
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Live architecture view driven by actual Phase 1 simulation state—from sender queue to unstable link and verified receiver acknowledgements.
          </p>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 shrink-0">
          <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1" role="group" aria-label="Scheduler monitor selector">
            <button
              type="button"
              onClick={() => setSelectedPolicy(SchedulerPolicy.WINDOWWISE)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                selectedPolicy === SchedulerPolicy.WINDOWWISE
                  ? 'bg-white text-slate-950 shadow-sm'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              WindowWise Path
            </button>
            <button
              type="button"
              onClick={() => setSelectedPolicy(SchedulerPolicy.FIFO)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                selectedPolicy === SchedulerPolicy.FIFO
                  ? 'bg-white text-slate-950 shadow-sm'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              FIFO Path
            </button>
          </div>
          <button
            type="button"
            onClick={onOpenSimulator}
            className="rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-teal-700 whitespace-nowrap shrink-0"
          >
            Go to Simulator
          </button>
        </div>
      </div>

      {/* Live 5-Stage Network Architecture Diagram */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-2 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-950">
              End-to-End Packet & ACK Architecture ({selectedPolicy})
            </h2>
            <p className="text-xs text-slate-600">
              The sender never sees the link availability state. It transmits one packet, waits for its matching ACK, and retries on timeout.
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleManualWindow}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors whitespace-nowrap shrink-0 ${
              engine.manualActiveWindow
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-slate-900 hover:bg-slate-800'
            }`}
          >
            {windowOpen ? <Wifi className="h-3.5 w-3.5" aria-hidden="true" /> : <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />}
            {engine.manualActiveWindow ? 'Close Receiver Link' : 'Open Receiver Link'}
          </button>
        </div>

        {/* 4 Nodes Across */}
        <div className="mt-6 grid gap-4 lg:grid-cols-7 lg:items-stretch">
          {/* 1. Sender Device */}
          <div className="h-full rounded-xl border border-slate-200 bg-slate-50 p-4 lg:col-span-1">
            <div className="flex items-center gap-2 text-blue-700 whitespace-nowrap">
              <Cpu className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="text-xs font-semibold uppercase tracking-wide">Sender</span>
            </div>
            <div className="mt-2 text-sm font-semibold text-slate-950">Field Sensor #12</div>
            <div className="mt-1 font-mono text-xs text-slate-600 tabular-nums">
              {deliveredCount} delivered
            </div>
            <div className="mt-2 text-xs text-slate-500">
              {inFlight ? 'State: Transmitting' : 'State: Ready'}
            </div>
          </div>

          <div className="hidden lg:flex items-center justify-center text-slate-400">
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </div>

          {/* 2. Message Queue */}
          <div className="h-full rounded-xl border border-slate-200 bg-slate-50 p-4 lg:col-span-1">
            <div className="flex items-center gap-2 text-amber-700 whitespace-nowrap">
              <ListOrdered className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="text-xs font-semibold uppercase tracking-wide">Queue</span>
            </div>
            <div className="mt-2 text-sm font-semibold text-slate-950">
              {pendingCount} Pending
            </div>
            <div className="mt-1 font-mono text-xs text-slate-600 tabular-nums">
              L0: {sender.queue.filter((m) => m.blueprint.layer === MessageLayer.L0 && m.state !== DeliveryState.DELIVERED).length} · L1:{' '}
              {sender.queue.filter((m) => m.blueprint.layer === MessageLayer.L1 && m.state !== DeliveryState.DELIVERED).length} · L2:{' '}
              {sender.queue.filter((m) => m.blueprint.layer === MessageLayer.L2 && m.state !== DeliveryState.DELIVERED).length}
            </div>
            <div className="mt-2 text-xs text-slate-500">
              {pendingCount > 0 ? 'Message pending' : 'Queue clear'}
            </div>
          </div>

          <div className="hidden lg:flex items-center justify-center text-slate-400">
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </div>

          {/* 3. Unstable Communication Link */}
          <div
            className={`h-full rounded-xl border p-4 lg:col-span-1 ${
              windowOpen
                ? 'border-emerald-200 bg-emerald-50/50'
                : 'border-red-200 bg-red-50/50'
            }`}
          >
            <div
              className={`flex items-center gap-2 whitespace-nowrap ${
                windowOpen ? 'text-emerald-700' : 'text-red-700'
              }`}
            >
              <Radio className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="text-xs font-semibold uppercase tracking-wide">Link</span>
            </div>
            <div className="mt-2 text-sm font-semibold text-slate-950">
              {windowOpen ? 'Network Available' : 'Network Unavailable'}
            </div>
            <div className="mt-1 font-mono text-xs text-slate-600 tabular-nums">
              Loss: {Math.round(engine.config.packetLossRate * 100)}% pkt / {Math.round(engine.config.ackLossRate * 100)}% ack
            </div>
            <div className="mt-2 text-xs text-slate-600">
              {inFlight
                ? `In transit: ${inFlight.packet.layer} #${inFlight.packet.messageId}`
                : 'No packet in transit'}
            </div>
          </div>

          <div className="hidden lg:flex items-center justify-center text-slate-400">
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </div>

          {/* 4. Receiver Device */}
          <div className="h-full rounded-xl border border-slate-200 bg-slate-50 p-4 lg:col-span-1">
            <div className="flex items-center gap-2 text-teal-700 whitespace-nowrap">
              <Server className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="text-xs font-semibold uppercase tracking-wide">Receiver</span>
            </div>
            <div className="mt-2 text-sm font-semibold text-slate-950">
              {acceptedMessages.length} Accepted
            </div>
            <div className="mt-1 font-mono text-xs text-slate-600 tabular-nums">
              {receiver.duplicateEvents.length} duplicates · {receiver.rejectedPackets.length} rejected
            </div>
            <div className="mt-2 text-xs text-slate-500">
              {receiver.ackHistory.length} ACKs sent
            </div>
          </div>
        </div>

        {/* Returning ACK Path */}
        <div className="mt-5 flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-xs text-slate-700">
            <ArrowLeft className="h-4 w-4 text-teal-600 shrink-0" aria-hidden="true" />
            <span className="font-semibold">Returning Acknowledgement Path:</span>
            <span>
              {recentAckReceived
                ? `ACK received for #${recentAckReceived.messageId} (verified at t=${(recentAckReceived.tick * 0.1).toFixed(1)}s)`
                : inFlight
                ? `Sender waiting for ACK on #${inFlight.packet.messageId} (timeout @ ${(inFlight.timeoutTick * 0.1).toFixed(1)}s)`
                : 'A message is only marked delivered once its matching ACK returns to the sender.'}
            </span>
          </div>
          <span className="font-mono text-xs text-slate-500">Stop-and-wait ARQ</span>
        </div>

        {/* Clear Visual State Legend (reflecting live states) */}
        <div className="mt-5 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-5">
          <div className="flex items-center gap-2 text-xs">
            <Wifi className={`h-4 w-4 ${windowOpen ? 'text-emerald-600' : 'text-slate-300'}`} aria-hidden="true" />
            <span className={windowOpen ? 'font-semibold text-emerald-700' : 'text-slate-500'}>
              Network available
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <WifiOff className={`h-4 w-4 ${!windowOpen ? 'text-red-600' : 'text-slate-300'}`} aria-hidden="true" />
            <span className={!windowOpen ? 'font-semibold text-red-700' : 'text-slate-500'}>
              Network unavailable
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <Clock className={`h-4 w-4 ${pendingCount > 0 ? 'text-amber-600' : 'text-slate-300'}`} aria-hidden="true" />
            <span className={pendingCount > 0 ? 'font-semibold text-amber-700' : 'text-slate-500'}>
              Message pending ({pendingCount})
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <Send className={`h-4 w-4 ${inFlight ? 'text-blue-600' : 'text-slate-300'}`} aria-hidden="true" />
            <span className={inFlight ? 'font-semibold text-blue-700' : 'text-slate-500'}>
              Message transmitted
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <CheckCircle2 className={`h-4 w-4 ${deliveredCount > 0 ? 'text-teal-600' : 'text-slate-300'}`} aria-hidden="true" />
            <span className={deliveredCount > 0 ? 'font-semibold text-teal-700' : 'text-slate-500'}>
              ACK received ({deliveredCount})
            </span>
          </div>
        </div>
      </section>

      {/* Two-Way Receiver Command + Accepted Messages */}
      <div className="grid gap-6 lg:grid-cols-3">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-1">
          <h2 className="font-display text-base font-semibold text-slate-950">
            Receiver Control Commands
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            Send a small control command back to the sender piggybacked inside the next outgoing ACK packet.
          </p>
          <form onSubmit={handleSendCommand} className="mt-4 space-y-3">
            <div>
              <label htmlFor="sys-cmd-type" className="block text-xs font-medium text-slate-700">
                Command Type
              </label>
              <select
                id="sys-cmd-type"
                value={cmdType}
                onChange={(e) => setCmdType(e.target.value as ReceiverCommandType)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              >
                <option value={ReceiverCommandType.SEND_HISTORICAL}>Send Historical Data</option>
                <option value={ReceiverCommandType.CHANGE_THRESHOLD}>Change Threshold (m)</option>
                <option value={ReceiverCommandType.REQUEST_RECORD}>Request Specific Record</option>
              </select>
            </div>
            <div>
              <label htmlFor="sys-cmd-param" className="block text-xs font-medium text-slate-700">
                Parameter
              </label>
              <input
                id="sys-cmd-param"
                type="text"
                value={cmdParam}
                onChange={(e) => setCmdParam(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
            >
              Queue Command on Next ACK
            </button>
          </form>

          {receiver.issuedCommands.length > 0 && (
            <div className="mt-4 border-t border-slate-100 pt-3">
              <div className="text-xs font-semibold text-slate-700">Issued Commands</div>
              <ul className="mt-2 space-y-1.5 text-xs font-mono">
                {receiver.issuedCommands.map((c) => (
                  <li key={c.commandId} className="flex items-center justify-between text-slate-600">
                    <span>{c.type}({c.parameter})</span>
                    <span className={c.acknowledgedAtTick !== undefined ? 'text-emerald-700' : 'text-amber-700'}>
                      {c.acknowledgedAtTick !== undefined
                        ? `ACKED @ ${(c.acknowledgedAtTick * 0.1).toFixed(1)}s`
                        : 'Pending'}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-950">
                Receiver Inbox ({selectedPolicy})
              </h2>
              <p className="text-xs text-slate-500">
                Accepted messages, partial chunk progress, SOS GPS verification, and duplicate protection
              </p>
            </div>
            <span className="font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap shrink-0">
              {acceptedMessages.filter((m) => m.isComplete).length} complete ·{' '}
              {acceptedMessages.filter((m) => !m.isComplete).length} partial
            </span>
          </div>

          <div className="max-h-80 overflow-x-auto overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Msg</th>
                  <th className="px-4 py-2.5 font-semibold">Layer</th>
                  <th className="px-4 py-2.5 font-semibold">Status</th>
                  <th className="px-4 py-2.5 font-semibold">Chunks</th>
                  <th className="px-4 py-2.5 font-semibold">Readable Content</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {acceptedMessages.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      No packets received yet. Launch the simulator and open a connectivity window.
                    </td>
                  </tr>
                ) : (
                  acceptedMessages.map((rec) => (
                    <tr key={rec.messageId} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">
                        #{rec.messageId}
                      </td>
                      <td
                        className={`px-4 py-2.5 font-mono font-bold ${
                          rec.layer === MessageLayer.L0
                            ? 'text-red-700'
                            : rec.layer === MessageLayer.L1
                            ? 'text-amber-700'
                            : 'text-blue-700'
                        }`}
                      >
                        {rec.layer}
                      </td>
                      <td
                        className={`px-4 py-2.5 font-mono font-medium ${
                          rec.isComplete ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {rec.isComplete ? 'COMPLETE' : `PARTIAL (missing ${rec.missingChunks.map((c) => c + 1).join(', ')})`}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-600 tabular-nums">
                        {rec.receivedChunks.length}/{rec.totalChunks}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">
                        {rec.decodedPayloadPreview}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* ACK History & Duplicate Log */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-6 py-4">
          <h2 className="font-display text-base font-semibold text-slate-950">
            Recent Acknowledgements & Duplicate Handling
          </h2>
        </div>
        <div className="max-h-64 overflow-x-auto overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Time</th>
                <th className="px-4 py-2.5 font-semibold">Message & Chunk</th>
                <th className="px-4 py-2.5 font-semibold">Transmission #</th>
                <th className="px-4 py-2.5 font-semibold">Duplicate Packet?</th>
                <th className="px-4 py-2.5 font-semibold">ACK Verified by Sender</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {receiver.ackHistory.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                    No acknowledgements recorded yet.
                  </td>
                </tr>
              ) : (
                [...receiver.ackHistory].reverse().slice(0, 25).map((ack, idx) => (
                  <tr key={idx} className="hover:bg-slate-50">
                    <td className="px-4 py-2 font-mono tabular-nums">{(ack.tick * 0.1).toFixed(1)}s</td>
                    <td className="px-4 py-2 font-mono">
                      {ack.layer} #{ack.messageId} · chunk {ack.chunkIndex + 1}
                    </td>
                    <td className="px-4 py-2 font-mono tabular-nums">tx#{ack.txCounter}</td>
                    <td className="px-4 py-2">
                      {ack.wasDuplicate ? 'Yes — ignored storage, re-sent ACK' : 'No'}
                    </td>
                    <td className={`px-4 py-2 font-mono font-medium ${ack.deliveredToSender ? 'text-emerald-700' : 'text-red-700'}`}>
                      {ack.deliveredToSender ? 'Verified' : 'Lost on return path'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Rejected Packets & Lost Return ACKs */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-950">
              Rejected Packets &amp; Lost Return ACKs ({selectedPolicy})
            </h2>
            <p className="text-xs text-slate-500">
              Corrupted or invalid wire frames rejected before storage, plus return ACKs dropped before reaching the sender.
            </p>
          </div>
          <span className="font-mono text-xs text-slate-600 tabular-nums">
            {receiver.rejectedPackets.length} rejected frames ·{' '}
            {receiver.ackHistory.filter((a) => !a.deliveredToSender).length} unverified ACKs
          </span>
        </div>
        <div className="max-h-56 overflow-x-auto overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Time</th>
                <th className="px-4 py-2.5 font-semibold">Type</th>
                <th className="px-4 py-2.5 font-semibold">Packet Identifier</th>
                <th className="px-4 py-2.5 font-semibold">Reason / Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {receiver.rejectedPackets.length === 0 &&
              receiver.ackHistory.filter((a) => !a.deliveredToSender).length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                    No corrupted frames rejected or return ACKs lost yet.
                  </td>
                </tr>
              ) : (
                <>
                  {[...receiver.rejectedPackets].reverse().map((rej, idx) => (
                    <tr key={`rej-${idx}`} className="bg-red-50/40">
                      <td className="px-4 py-2 font-mono tabular-nums">{(rej.tick * 0.1).toFixed(1)}s</td>
                      <td className="px-4 py-2 font-mono font-semibold text-red-700">REJECTED PACKET</td>
                      <td className="px-4 py-2 font-mono">
                        Dev #{rej.deviceId} · #{rej.messageId} · chunk {rej.chunkIndex + 1} · tx#{rej.txCounter}
                      </td>
                      <td className="px-4 py-2 text-red-800">{rej.reason}</td>
                    </tr>
                  ))}
                  {[...receiver.ackHistory]
                    .filter((a) => !a.deliveredToSender)
                    .reverse()
                    .slice(0, 15)
                    .map((ack, idx) => (
                      <tr key={`lost-ack-${idx}`} className="hover:bg-slate-50">
                        <td className="px-4 py-2 font-mono tabular-nums">{(ack.tick * 0.1).toFixed(1)}s</td>
                        <td className="px-4 py-2 font-mono font-semibold text-amber-700">ACK UNVERIFIED</td>
                        <td className="px-4 py-2 font-mono">
                          {ack.layer} #{ack.messageId} · chunk {ack.chunkIndex + 1} · tx#{ack.txCounter}
                        </td>
                        <td className="px-4 py-2 text-slate-600">
                          Receiver stored payload and issued ACK, but return ACK did not reach sender (retry pending).
                        </td>
                      </tr>
                    ))}
                </>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
