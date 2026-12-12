import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Info } from 'lucide-react';
import {
  bytesToBinary,
  bytesToHex,
  decodeCompactL0Payload,
  decodeSosLocationPayload,
  L2_CHUNK_BYTES,
  splitPayloadIntoChunks,
} from '../core/packet';
import { DualExperimentEngine } from '../core/simulationEngine';
import { DeliveryState, MessageLayer, QueuedMessageState, SchedulerPolicy } from '../core/types';

interface PacketExplorerPageProps {
  engine: DualExperimentEngine;
  tickVersion: number;
}

export const PacketExplorerPage: React.FC<PacketExplorerPageProps> = ({ engine }) => {
  const [selectedPolicy, setSelectedPolicy] = useState<SchedulerPolicy>(SchedulerPolicy.WINDOWWISE);
  const [layerFilter, setLayerFilter] = useState<'ALL' | MessageLayer>('ALL');
  const [selectedMsgId, setSelectedMsgId] = useState<number | null>(null);
  const [showAdvancedBytes, setShowAdvancedBytes] = useState<boolean>(false);

  const side = selectedPolicy === SchedulerPolicy.WINDOWWISE ? engine.windowwise : engine.fifo;
  const queue = side.sender.queue;

  const filtered = queue.filter((q) =>
    layerFilter === 'ALL' ? true : q.blueprint.layer === layerFilter
  );

  const selectedItem: QueuedMessageState | undefined =
    filtered.find((q) => q.blueprint.messageId === selectedMsgId) ?? filtered[0];

  const getBeginnerExplanation = (q: QueuedMessageState): string => {
    if (q.blueprint.layer === MessageLayer.L0) {
      if (q.blueprint.sos?.isLocationContinuation) {
        return 'Urgent GPS location packet linked to an SOS emergency. Travels right after the compact SOS alert with top priority.';
      }
      if (q.blueprint.sos) {
        return 'Compact 10-byte Human SOS alert. Bypasses normal sensor filtering and jumps to the front of the queue.';
      }
      return 'Critical flood emergency compressed into 10 application bytes so it fits inside even the briefest connectivity window.';
    }
    if (q.blueprint.layer === MessageLayer.L1) {
      return 'Live sensor trend update. Newer readings automatically replace older unsent ones, and stale readings expire instead of wasting bandwidth.';
    }
    return `Background historical data split into ${q.totalChunks} small 64-byte chunks so emergencies can pause it and resume later without losing progress.`;
  };

  const buildInspectionPacket = (item: QueuedMessageState) => {
    const bp = item.blueprint;
    const chunkSize = bp.layer === MessageLayer.L2 ? L2_CHUNK_BYTES : Math.max(bp.payloadBytes.length, 1);
    const chunks = splitPayloadIntoChunks(bp.payloadBytes, chunkSize);
    const inspectIdx = Math.min(item.nextChunkIndex, Math.max(0, chunks.length - 1));
    const appSlice = chunks[inspectIdx] ?? new Uint8Array(0);
    const inFlightSame =
      side.sender.inFlight?.packet.messageId === bp.messageId
        ? side.sender.inFlight.packet
        : null;

    if (inFlightSame) return inFlightSame;

    const totalLen = 2 + 8 + appSlice.length;
    const txCounter = Math.max(1, item.attempts);
    const frame = new Uint8Array(totalLen);
    const view = new DataView(frame.buffer);
    let flags = 0;
    if (chunks.length > 1) flags |= 0x02;
    if (bp.sos?.isLocationContinuation) flags |= 0x04;
    frame[0] = 0x57;
    frame[1] = (1 << 4) | (flags & 0x0f);
    view.setUint16(2, inspectIdx, false);
    view.setUint16(4, chunks.length, false);
    view.setUint16(6, txCounter, false);
    frame[8] = appSlice.length & 0xff;
    frame.set(appSlice, 9);
    let xor = 0;
    for (let i = 1; i < totalLen - 1; i++) xor ^= frame[i];
    frame[totalLen - 1] = xor;

    return {
      chunkIndex: inspectIdx,
      totalChunks: chunks.length,
      txCounter,
      applicationPayload: appSlice,
      rawFrame: frame,
      sizeBreakdown: {
        applicationPayloadBytes: appSlice.length,
        protocolHeaderBytes: 8,
        authOverheadBytes: 0,
        transportOverheadBytes: 2,
        totalTransmittedBytes: totalLen,
      },
    };
  };

  const inspected = selectedItem ? buildInspectionPacket(selectedItem) : null;

  const friendlyStateLabel = (state: DeliveryState) => {
    switch (state) {
      case DeliveryState.DELIVERED:
        return { text: 'Delivered (ACK Verified)', cls: 'text-emerald-700' };
      case DeliveryState.IN_FLIGHT:
        return { text: 'Transmitting', cls: 'text-blue-700' };
      case DeliveryState.PARTIAL:
        return { text: 'Partial (Paused)', cls: 'text-amber-700' };
      case DeliveryState.EXPIRED:
        return { text: 'Expired (Skipped)', cls: 'text-slate-400' };
      case DeliveryState.SUPERSEDED:
        return { text: 'Replaced by Newer', cls: 'text-slate-400' };
      default:
        return { text: 'Waiting in Queue', cls: 'text-slate-700' };
    }
  };

  const layerIndicator = (layer: MessageLayer) => {
    if (layer === MessageLayer.L0) return { label: 'L0 · Critical', cls: 'text-red-700 font-semibold' };
    if (layer === MessageLayer.L1) return { label: 'L1 · Trend', cls: 'text-amber-700 font-semibold' };
    return { label: 'L2 · History', cls: 'text-blue-700 font-semibold' };
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="text-xs font-medium text-teal-700">
            SIMULATED PACKET EXPLORER · t = {(engine.currentTick * 0.1).toFixed(1)} s · Seed{' '}
            <span className="font-mono tabular-nums">{engine.config.seed}</span>
          </div>
          <h1 className="mt-1 font-display text-2xl font-bold text-slate-950">
            Packet Explorer & Queue Inspector
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Click any message below to understand why it was prioritized and see its exact packet size breakdown.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1" role="group" aria-label="Scheduler policy">
            <button
              type="button"
              onClick={() => setSelectedPolicy(SchedulerPolicy.WINDOWWISE)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                selectedPolicy === SchedulerPolicy.WINDOWWISE
                  ? 'bg-white text-slate-950 shadow-sm'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              WindowWise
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
              FIFO
            </button>
          </div>

          <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1" role="group" aria-label="Layer filter">
            {(['ALL', MessageLayer.L0, MessageLayer.L1, MessageLayer.L2] as const).map((layer) => (
              <button
                key={layer}
                type="button"
                onClick={() => setLayerFilter(layer)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  layerFilter === layer
                    ? 'bg-white text-slate-950 shadow-sm'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                {layer}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Clean Data Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Message</th>
                <th className="px-4 py-3 font-semibold">Layer</th>
                <th className="px-4 py-3 font-semibold">Readable Details</th>
                <th className="px-4 py-3 font-semibold text-right">Age</th>
                <th className="px-4 py-3 font-semibold text-right">Payload</th>
                <th className="px-4 py-3 font-semibold text-right">Priority Score</th>
                <th className="px-4 py-3 font-semibold text-right">Attempts</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-right">Progress</th>
                <th className="px-4 py-3 font-semibold text-right">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-sm text-slate-500">
                    No packets match this filter yet. Run the simulator to populate messages.
                  </td>
                </tr>
              ) : (
                filtered.map((q) => {
                  const ageSec = ((engine.currentTick - q.blueprint.createdAtTick) * 0.1).toFixed(1);
                  const isSelected = selectedItem?.blueprint.messageId === q.blueprint.messageId;
                  const layerMeta = layerIndicator(q.blueprint.layer);
                  const stateMeta = friendlyStateLabel(q.state);
                  return (
                    <tr
                      key={q.blueprint.messageId}
                      className={isSelected ? 'bg-teal-50/40' : 'hover:bg-slate-50'}
                    >
                      <td className="px-4 py-3 font-mono font-semibold text-slate-950 tabular-nums">
                        #{q.blueprint.messageId}
                      </td>
                      <td className={`px-4 py-3 whitespace-nowrap ${layerMeta.cls}`}>
                        {layerMeta.label}
                      </td>
                      <td className="max-w-xs truncate px-4 py-3 text-slate-700" title={q.blueprint.summary}>
                        {q.blueprint.summary}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-600 tabular-nums whitespace-nowrap">
                        {ageSec} s
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                        {q.blueprint.payloadBytes.length} B
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-900 tabular-nums whitespace-nowrap">
                        {selectedPolicy === SchedulerPolicy.FIFO
                          ? 'Creation Order'
                          : q.scoreBreakdown.hardOverride
                          ? `Override (${q.lastScore.toFixed(2)})`
                          : q.lastScore.toFixed(3)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-600 tabular-nums whitespace-nowrap">
                        {q.attempts}
                      </td>
                      <td className={`px-4 py-3 font-medium whitespace-nowrap ${stateMeta.cls}`}>
                        {stateMeta.text}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-600 tabular-nums whitespace-nowrap">
                        {q.ackedChunks.length}/{q.totalChunks}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedMsgId(q.blueprint.messageId)}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Friendly Packet Inspection Panel */}
      {selectedItem && inspected && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-col gap-2 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-950">
                Packet Inspection · Message #{selectedItem.blueprint.messageId} (Chunk{' '}
                {inspected.chunkIndex + 1} of {inspected.totalChunks})
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                {selectedItem.blueprint.summary}
              </p>
            </div>
            <span className="font-mono text-xs text-slate-500">
              Device #{selectedItem.blueprint.deviceId} · {inspected.sizeBreakdown.totalTransmittedBytes} B wire packet
            </span>
          </div>

          {/* Beginner-Friendly Explanation */}
          <div className="mt-4 flex items-start gap-3 rounded-xl border border-blue-100 bg-blue-50/50 p-4 text-sm text-slate-800">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" aria-hidden="true" />
            <div className="space-y-1">
              <div className="font-semibold text-slate-950">What this packet does:</div>
              <p className="text-xs leading-relaxed text-slate-700">
                {getBeginnerExplanation(selectedItem)}
              </p>
              <p className="text-xs text-slate-600">
                <span className="font-medium text-slate-800">Why selected / classified:</span>{' '}
                {selectedItem.selectionReason || selectedItem.blueprint.classificationReason}
              </p>
            </div>
          </div>

          {/* Clear Size Breakdown */}
          <div className="mt-5 grid gap-4 sm:grid-cols-5">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="text-xs text-slate-500">Application Payload</div>
              <div className="mt-1 font-mono text-lg font-semibold text-slate-950 tabular-nums">
                {inspected.sizeBreakdown.applicationPayloadBytes} B
              </div>
              <div className="text-[11px] text-slate-500">Actual message data</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="text-xs text-slate-500">Protocol Header</div>
              <div className="mt-1 font-mono text-lg font-semibold text-slate-950 tabular-nums">
                {inspected.sizeBreakdown.protocolHeaderBytes} B
              </div>
              <div className="text-[11px] text-slate-500">Chunk ID & txCounter</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="text-xs text-slate-500">Auth Tag (Phase 3)</div>
              <div className="mt-1 font-mono text-lg font-semibold text-slate-950 tabular-nums">
                {inspected.sizeBreakdown.authOverheadBytes} B
              </div>
              <div className="text-[11px] text-slate-500">Plaintext in Phase 1</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="text-xs text-slate-500">Transport Framing</div>
              <div className="mt-1 font-mono text-lg font-semibold text-slate-950 tabular-nums">
                {inspected.sizeBreakdown.transportOverheadBytes} B
              </div>
              <div className="text-[11px] text-slate-500">Sync & checksum</div>
            </div>
            <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4">
              <div className="text-xs font-medium text-teal-800">Total Sent on Link</div>
              <div className="mt-1 font-mono text-lg font-bold text-teal-900 tabular-nums">
                {inspected.sizeBreakdown.totalTransmittedBytes} B
              </div>
              <div className="text-[11px] text-teal-700">Complete wire packet</div>
            </div>
          </div>

          {/* Decoded Readable Payload Fields */}
          {selectedItem.blueprint.layer === MessageLayer.L0 &&
            inspected.applicationPayload.length === 10 && (() => {
              const dec = decodeCompactL0Payload(inspected.applicationPayload);
              return (
                <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div className="text-xs font-semibold text-slate-800">
                    Decoded 10-Byte Compact L0 Payload Fields
                  </div>
                  <div className="mt-2 grid gap-2 text-xs text-slate-700 sm:grid-cols-6">
                    <div><span className="text-slate-500">Layer/Sev:</span> {dec.layer} / S{dec.severity}</div>
                    <div><span className="text-slate-500">Device:</span> #{dec.deviceId}</div>
                    <div><span className="text-slate-500">Msg ID:</span> #{dec.messageId}</div>
                    <div><span className="text-slate-500">Value:</span> {dec.sensorValue.toFixed(2)}</div>
                    <div><span className="text-slate-500">Rate/Chg:</span> {dec.rateOfChange.toFixed(2)}</div>
                    <div><span className="text-slate-500">Offset:</span> {dec.eventTimeOffsetTicks} ticks</div>
                  </div>
                </div>
              );
            })()}

          {selectedItem.blueprint.sos?.isLocationContinuation &&
            inspected.applicationPayload.length >= 20 && (() => {
              const loc = decodeSosLocationPayload(inspected.applicationPayload);
              return (
                <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div className="text-xs font-semibold text-slate-800">
                    Decoded SOS GPS Continuation Fields
                  </div>
                  <div className="mt-2 grid gap-2 text-xs text-slate-700 sm:grid-cols-5">
                    <div><span className="text-slate-500">Incident:</span> #{loc.incidentNum}</div>
                    <div><span className="text-slate-500">Latitude:</span> {loc.latitude.toFixed(6)}</div>
                    <div><span className="text-slate-500">Longitude:</span> {loc.longitude.toFixed(6)}</div>
                    <div><span className="text-slate-500">Accuracy:</span> ±{loc.accuracyMeters.toFixed(1)} m</div>
                    <div><span className="text-slate-500">Zone:</span> {loc.zoneId}</div>
                  </div>
                </div>
              );
            })()}

          {/* Expandable Advanced Raw Byte Inspection */}
          <div className="mt-5 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setShowAdvancedBytes((v) => !v)}
              aria-expanded={showAdvancedBytes}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-950"
            >
              {showAdvancedBytes ? (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              )}
              {showAdvancedBytes
                ? 'Hide Raw Hexadecimal & Binary Bytes'
                : 'Show Advanced Byte Inspection (Hexadecimal & Binary)'}
            </button>

            {showAdvancedBytes && (
              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <div>
                  <div className="mb-1.5 text-xs font-semibold text-slate-700">
                    Wire Frame Hexadecimal ({inspected.rawFrame.length} bytes)
                  </div>
                  <pre className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800 leading-relaxed">
                    {bytesToHex(inspected.rawFrame)}
                  </pre>
                </div>
                <div>
                  <div className="mb-1.5 text-xs font-semibold text-slate-700">
                    Application Payload Binary ({inspected.applicationPayload.length} bytes)
                  </div>
                  <pre className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800 leading-relaxed">
                    {bytesToBinary(inspected.applicationPayload)}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* L1 Supersession Audit Trail */}
      {side.sender.supersededAudit.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="font-display text-base font-semibold text-slate-950">
            Superseded L1 Trend Audit Log
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Older unsent trend messages replaced by fresher readings for the same device and signal.
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-4">Time</th>
                  <th className="py-2 pr-4">Replaced Msg</th>
                  <th className="py-2 pr-4">Newer Msg</th>
                  <th className="py-2 pr-4">Signal</th>
                  <th className="py-2">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {side.sender.supersededAudit.map((entry, idx) => (
                  <tr key={idx}>
                    <td className="py-2 pr-4 font-mono tabular-nums">{(entry.tick * 0.1).toFixed(1)}s</td>
                    <td className="py-2 pr-4 font-mono">#{entry.supersededMessageId}</td>
                    <td className="py-2 pr-4 font-mono text-teal-700">#{entry.supersededByMessageId}</td>
                    <td className="py-2 pr-4 font-mono">{entry.signalType}</td>
                    <td className="py-2 text-slate-600">{entry.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
