import {
  buildWireFrame,
  decodeCompactL0Payload,
  decodeSosLocationPayload,
  L2_CHUNK_BYTES,
  splitPayloadIntoChunks,
  verifyWireFrame,
} from './packet';
import { selectNextMessage } from './schedulers';
import { SenderTransport } from './transport';
import {
  AcceptedMessageRecord,
  AckHistoryEntry,
  AckPacket,
  DeliveryState,
  DuplicatePacketEvent,
  GeneratedMessageBlueprint,
  MessageLayer,
  PacketCategory,
  QueuedMessageState,
  ReceiverCommand,
  ReceiverCommandType,
  RejectedPacketEvent,
  RetryProfile,
  SchedulerPolicy,
  ScoringWeights,
  SupersededAuditEntry,
  TimelineEvent,
  WirePacket,
} from './types';

export function resolveAckTimeoutTicks(
  profile: RetryProfile,
  hasPendingL0: boolean,
  batteryPct: number,
  customAckTimeoutMs?: number,
  tickMs = 100
): number {
  if (customAckTimeoutMs && customAckTimeoutMs > 0) {
    return Math.max(2, Math.round(customAckTimeoutMs / tickMs));
  }
  switch (profile) {
    case RetryProfile.EMERGENCY:
      return Math.max(2, Math.round(500 / tickMs)); // 500ms = 5 ticks
    case RetryProfile.NORMAL:
      return Math.max(2, Math.round(900 / tickMs)); // 900ms = 9 ticks
    case RetryProfile.LOW_BATTERY:
      return Math.max(2, Math.round(2000 / tickMs)); // 2000ms = 20 ticks
    case RetryProfile.ADAPTIVE:
    default:
      if (hasPendingL0) return Math.max(2, Math.round(500 / tickMs));
      if (batteryPct < 30) return Math.max(2, Math.round(2000 / tickMs));
      return Math.max(2, Math.round(900 / tickMs));
  }
}

export function calculateTxDurationTicks(
  totalBytes: number,
  bitrateBps: number,
  tickMs = 100
): number {
  const safeBitrate = Math.max(300, bitrateBps);
  const txMs = (totalBytes * 8 * 1000) / safeBitrate;
  return Math.max(1, Math.ceil(txMs / tickMs));
}

export class ReceiverEngine {
  private acceptedChunkKeys = new Set<string>();
  public acceptedMessages = new Map<number, AcceptedMessageRecord>();
  private messagePayloads = new Map<number, Map<number, Uint8Array>>();
  public duplicateEvents: DuplicatePacketEvent[] = [];
  public rejectedPackets: RejectedPacketEvent[] = [];
  public ackHistory: AckHistoryEntry[] = [];
  private pendingCommands: ReceiverCommand[] = [];
  public issuedCommands: ReceiverCommand[] = [];

  public queueCommand(type: ReceiverCommandType, parameter: string, issuedAtTick: number): ReceiverCommand {
    const cmd: ReceiverCommand = {
      commandId: `CMD-${this.issuedCommands.length + 1}-${issuedAtTick}`,
      type,
      parameter,
      issuedAtTick,
    };
    this.pendingCommands.push(cmd);
    this.issuedCommands.push(cmd);
    return cmd;
  }

  public markCommandAcknowledged(commandId: string, tick: number): void {
    const cmd = this.issuedCommands.find((c) => c.commandId === commandId);
    if (cmd && cmd.acknowledgedAtTick === undefined) {
      cmd.acknowledgedAtTick = tick;
    }
  }

  public receivePacket(
    packet: WirePacket,
    arrivalTick: number,
    blueprintLookup: (messageId: number) => GeneratedMessageBlueprint | undefined
  ): AckPacket | null {
    const verification = verifyWireFrame(packet.rawFrame);
    if (!verification.valid || !verification.header || !verification.applicationPayload) {
      this.rejectedPackets.push({
        tick: arrivalTick,
        deviceId: packet.deviceId,
        messageId: packet.messageId,
        chunkIndex: packet.chunkIndex,
        txCounter: packet.txCounter,
        reason: verification.reason ?? 'Invalid packet frame',
      });
      return null;
    }

    const chunkKey = `${packet.deviceId}:${packet.messageId}:${packet.chunkIndex}`;
    const isDuplicate = this.acceptedChunkKeys.has(chunkKey);

    if (isDuplicate) {
      this.duplicateEvents.push({
        tick: arrivalTick,
        deviceId: packet.deviceId,
        messageId: packet.messageId,
        layer: packet.layer,
        chunkIndex: packet.chunkIndex,
        txCounter: packet.txCounter,
        reason: `Duplicate chunk ${packet.chunkIndex + 1}/${packet.totalChunks} (txCounter=${packet.txCounter}); ignored storage and re-sent ACK.`,
      });
    } else {
      this.acceptedChunkKeys.add(chunkKey);

      if (!this.messagePayloads.has(packet.messageId)) {
        this.messagePayloads.set(packet.messageId, new Map());
      }
      this.messagePayloads
        .get(packet.messageId)!
        .set(packet.chunkIndex, verification.applicationPayload);

      const bp = blueprintLookup(packet.messageId);
      let existing = this.acceptedMessages.get(packet.messageId);
      if (!existing) {
        existing = {
          deviceId: packet.deviceId,
          messageId: packet.messageId,
          layer: packet.layer,
          category: packet.category,
          totalChunks: packet.totalChunks,
          receivedChunks: [],
          missingChunks: [],
          isComplete: false,
          firstReceivedAtTick: arrivalTick,
          summary: packet.summary,
          sos: bp?.sos,
          decodedPayloadPreview: '',
        };
        this.acceptedMessages.set(packet.messageId, existing);
      }

      if (!existing.receivedChunks.includes(packet.chunkIndex)) {
        existing.receivedChunks.push(packet.chunkIndex);
        existing.receivedChunks.sort((a, b) => a - b);
      }

      const missing: number[] = [];
      for (let i = 0; i < existing.totalChunks; i++) {
        if (!existing.receivedChunks.includes(i)) missing.push(i);
      }
      existing.missingChunks = missing;
      existing.isComplete = missing.length === 0;
      if (existing.isComplete && existing.completedAtTick === undefined) {
        existing.completedAtTick = arrivalTick;
      }

      existing.decodedPayloadPreview = this.decodePreview(
        packet,
        verification.applicationPayload
      );

      // Update SOS GPS continuation status if this is a continuation packet
      if (bp?.sos?.isLocationContinuation && bp.sos.parentMessageId !== undefined) {
        const parent = this.acceptedMessages.get(bp.sos.parentMessageId);
        if (parent) {
          parent.sosLocationDelivered = true;
        }
      }
      // Or if parent arrives after continuation
      if (bp?.sos && !bp.sos.isLocationContinuation && bp.sos.hasGps) {
        const hasCont = Array.from(this.acceptedMessages.values()).some(
          (m) =>
            m.sos?.isLocationContinuation &&
            m.sos.incidentId === bp.sos?.incidentId &&
            m.isComplete
        );
        existing.sosLocationDelivered = hasCont;
      }
    }

    // Piggyback a pending receiver command if any
    const piggybackedCommand = this.pendingCommands.shift();

    const ack: AckPacket = {
      deviceId: packet.deviceId,
      messageId: packet.messageId,
      layer: packet.layer,
      chunkIndex: packet.chunkIndex,
      txCounter: packet.txCounter,
      receivedAtTick: arrivalTick,
      piggybackedCommand,
    };

    this.ackHistory.push({
      tick: arrivalTick,
      deviceId: packet.deviceId,
      messageId: packet.messageId,
      layer: packet.layer,
      chunkIndex: packet.chunkIndex,
      txCounter: packet.txCounter,
      wasDuplicate: isDuplicate,
      deliveredToSender: false, // Updated when sender verifies ACK
      piggybackedCommand,
    });

    return ack;
  }

  private decodePreview(packet: WirePacket, payload: Uint8Array): string {
    try {
      if (packet.isSosLocationContinuation && payload.length >= 20) {
        const loc = decodeSosLocationPayload(payload);
        return `SOS GPS Location (Incident #${loc.incidentNum}): ${loc.latitude.toFixed(5)}, ${loc.longitude.toFixed(5)} (±${loc.accuracyMeters.toFixed(1)} m)`;
      }
      if (packet.layer === MessageLayer.L0 && payload.length === 10) {
        const decoded = decodeCompactL0Payload(payload);
        if (decoded.category === PacketCategory.HUMAN_SOS) {
          return `HUMAN SOS ALERT (10 B binary): Device ${decoded.deviceId}, Msg #${decoded.messageId}, Zone ${Math.floor(decoded.rateOfChange)}`;
        }
        return `CRITICAL FLOOD ALERT (10 B binary): Water ${decoded.sensorValue.toFixed(2)} m (+${decoded.rateOfChange.toFixed(2)} m/min rise)`;
      }
      if (packet.layer === MessageLayer.L2) {
        return `Historical archive chunk ${packet.chunkIndex + 1} of ${packet.totalChunks} (${payload.length} B data)`;
      }
      const text = new TextDecoder().decode(payload);
      try {
        const parsed = JSON.parse(text) as Record<string, unknown>;
        if (parsed.type === 'TREND') {
          return `Water trend: ${parsed.lvl} m (+${parsed.roc} m/min) · Baseline ${parsed.mean} m${parsed.frozen ? ' (frozen)' : ''}`;
        }
        if (parsed.type === 'FAULT') {
          return `Sensor fault isolated: ${parsed.val} m spike rejected (baseline ${parsed.baseline} m)`;
        }
        if (parsed.bat !== undefined) {
          return `Responder node vitals: Battery ${parsed.bat}%, Signal ${parsed.rssi} dBm`;
        }
      } catch {
        // non-JSON text fallback
      }
      return text.slice(0, 96);
    } catch {
      return `Binary payload (${payload.length} B)`;
    }
  }

  public getAcceptedUniqueKeys(): string[] {
    return Array.from(this.acceptedChunkKeys);
  }
}

export interface InFlightState {
  packet: WirePacket;
  sentAtTick: number;
  timeoutTick: number;
}

export class SenderEngine {
  public policy: SchedulerPolicy;
  public queue: QueuedMessageState[] = [];
  public supersededAudit: SupersededAuditEntry[] = [];
  public inFlight: InFlightState | null = null;
  public txCounterSeq = 0;
  public totalBytesTransmitted = 0;
  public retries = 0;
  public activeTxTicks = 0;
  public activeRxWaitTicks = 0;
  public idleTicks = 0;
  public receivedCommands: ReceiverCommand[] = [];
  public lastSelectedMessageId: number | null = null;
  public lastSelectedLayer: MessageLayer | null = null;
  public activeThresholdOverride: number | null = null;

  private transport: SenderTransport;
  private onEvent: (ev: Omit<TimelineEvent, 'id'>) => void;
  private onCommandAcked: (commandId: string, tick: number) => void;

  constructor(params: {
    policy: SchedulerPolicy;
    transport: SenderTransport;
    onEvent: (ev: Omit<TimelineEvent, 'id'>) => void;
    onCommandAcked: (commandId: string, tick: number) => void;
  }) {
    this.policy = params.policy;
    this.transport = params.transport;
    this.onEvent = params.onEvent;
    this.onCommandAcked = params.onCommandAcked;
  }

  public enqueueMessage(bp: GeneratedMessageBlueprint, nowTick: number): void {
    if (this.queue.some((q) => q.blueprint.messageId === bp.messageId)) {
      return;
    }
    // Supersession rule for L1: newer unsent L1 for same device + signalType supersedes older unsent L1
    // Exception: never supersede essential SOS location or fault records silently without keeping audit
    if (
      bp.layer === MessageLayer.L1 &&
      bp.category !== PacketCategory.SOS_LOCATION &&
      bp.category !== PacketCategory.SENSOR_FAULT
    ) {
      for (const existing of this.queue) {
        if (
          existing.blueprint.layer === MessageLayer.L1 &&
          existing.blueprint.deviceId === bp.deviceId &&
          existing.blueprint.signalType === bp.signalType &&
          existing.state === DeliveryState.QUEUED &&
          existing.attempts === 0
        ) {
          existing.state = DeliveryState.SUPERSEDED;
          existing.supersededByMessageId = bp.messageId;
          this.supersededAudit.push({
            supersededMessageId: existing.blueprint.messageId,
            supersededByMessageId: bp.messageId,
            deviceId: bp.deviceId,
            signalType: bp.signalType,
            tick: nowTick,
            reason: `Superseded by fresher L1 reading #${bp.messageId} for ${bp.signalType}.`,
          });
          this.onEvent({
            tick: nowTick,
            policy: this.policy,
            type: 'L1_SUPERSEDED',
            messageId: existing.blueprint.messageId,
            layer: MessageLayer.L1,
            detail: `L1 #${existing.blueprint.messageId} superseded by #${bp.messageId} (${bp.signalType})`,
          });
        }
      }
    }

    const chunkSize = bp.layer === MessageLayer.L2 ? L2_CHUNK_BYTES : Math.max(bp.payloadBytes.length, 1);
    const chunks = splitPayloadIntoChunks(bp.payloadBytes, chunkSize);

    this.queue.push({
      blueprint: bp,
      state: DeliveryState.QUEUED,
      totalChunks: chunks.length,
      ackedChunks: [],
      nextChunkIndex: 0,
      attempts: 0,
      lastScore: bp.layer === MessageLayer.L0 ? 1.5 : 0.5,
      scoreBreakdown: {
        severity: bp.severityNorm,
        urgency: bp.urgencyNorm,
        freshness: 1,
        waitingTime: 0,
        hardOverride: bp.layer === MessageLayer.L0,
      },
      selectionReason: 'Waiting in queue',
    });

    this.onEvent({
      tick: nowTick,
      policy: this.policy,
      type: 'MESSAGE_CREATED',
      messageId: bp.messageId,
      layer: bp.layer,
      detail: `${bp.layer} #${bp.messageId}: ${bp.summary}`,
    });
  }

  public stepTick(params: {
    nowTick: number;
    tickMs: number;
    linkBitrateBps: number;
    retryProfile: RetryProfile;
    customAckTimeoutMs?: number;
    batteryPct: number;
    weights: ScoringWeights;
  }): void {
    const { nowTick, tickMs, linkBitrateBps, retryProfile, customAckTimeoutMs, batteryPct, weights } = params;

    // 1. Mark expired L1 messages (only if not currently in-flight or already delivered)
    for (const msg of this.queue) {
      if (
        msg.blueprint.layer === MessageLayer.L1 &&
        (msg.state === DeliveryState.QUEUED || msg.state === DeliveryState.PARTIAL) &&
        nowTick >= msg.blueprint.createdAtTick + msg.blueprint.lifetimeTicks
      ) {
        if (this.inFlight?.packet.messageId === msg.blueprint.messageId) continue;
        msg.state = DeliveryState.EXPIRED;
        msg.expiredAtTick = nowTick;
        this.onEvent({
          tick: nowTick,
          policy: this.policy,
          type: 'L1_EXPIRED',
          messageId: msg.blueprint.messageId,
          layer: MessageLayer.L1,
          detail: `L1 #${msg.blueprint.messageId} expired (age >= ${(msg.blueprint.lifetimeTicks * tickMs / 1000).toFixed(1)}s)`,
        });
      }
    }

    // 2. Check for incoming ACK from Transport (Sender never knows window state!)
    const ack = this.transport.receiveAck(nowTick);
    if (ack && this.inFlight) {
      const p = this.inFlight.packet;
      const matchesPending =
        ack.deviceId === p.deviceId &&
        ack.messageId === p.messageId &&
        ack.layer === p.layer &&
        ack.chunkIndex === p.chunkIndex &&
        ack.txCounter === p.txCounter;

      if (matchesPending) {
        const msg = this.queue.find((m) => m.blueprint.messageId === p.messageId);
        if (msg) {
          if (!msg.ackedChunks.includes(p.chunkIndex)) {
            msg.ackedChunks.push(p.chunkIndex);
            msg.ackedChunks.sort((a, b) => a - b);
          }
          msg.nextChunkIndex = msg.ackedChunks.length;
          // Ensure nextChunkIndex finds first unacked chunk
          for (let i = 0; i < msg.totalChunks; i++) {
            if (!msg.ackedChunks.includes(i)) {
              msg.nextChunkIndex = i;
              break;
            }
          }
          if (msg.ackedChunks.length >= msg.totalChunks) {
            msg.state = DeliveryState.DELIVERED;
            msg.deliveredAtTick = nowTick;
          } else {
            msg.state = DeliveryState.PARTIAL;
          }
        }

        this.onEvent({
          tick: nowTick,
          policy: this.policy,
          type: 'ACK_RECEIVED',
          messageId: ack.messageId,
          layer: ack.layer,
          chunkIndex: ack.chunkIndex,
          txCounter: ack.txCounter,
          detail: `ACK verified for ${ack.layer} #${ack.messageId} chunk ${ack.chunkIndex + 1}/${p.totalChunks} (tx#${ack.txCounter})`,
        });

        if (ack.piggybackedCommand) {
          this.receivedCommands.push(ack.piggybackedCommand);
          this.onCommandAcked(ack.piggybackedCommand.commandId, nowTick);
          if (ack.piggybackedCommand.type === ReceiverCommandType.CHANGE_THRESHOLD) {
            const parsed = Number(ack.piggybackedCommand.parameter);
            if (!Number.isNaN(parsed)) {
              this.activeThresholdOverride = parsed;
            }
          }
          this.onEvent({
            tick: nowTick,
            policy: this.policy,
            type: 'COMMAND_ACKED',
            messageId: ack.messageId,
            detail: `Receiver command executed: ${ack.piggybackedCommand.type}(${ack.piggybackedCommand.parameter})`,
          });
        }

        this.inFlight = null;
      }
    }

    // 3. If packet is still in flight, check timeout (Wait for ACK or timeout — never corrupt in-flight!)
    if (this.inFlight) {
      if (nowTick < this.inFlight.packet.arrivalTick) {
        this.activeTxTicks++;
      } else {
        this.activeRxWaitTicks++;
      }

      if (nowTick >= this.inFlight.timeoutTick) {
        const failedPacket = this.inFlight.packet;
        const msg = this.queue.find((m) => m.blueprint.messageId === failedPacket.messageId);

        this.onEvent({
          tick: nowTick,
          policy: this.policy,
          type: 'RETRY_TIMEOUT',
          messageId: failedPacket.messageId,
          layer: failedPacket.layer,
          chunkIndex: failedPacket.chunkIndex,
          txCounter: failedPacket.txCounter,
          detail: `ACK timeout for ${failedPacket.layer} #${failedPacket.messageId} chunk ${failedPacket.chunkIndex + 1}/${failedPacket.totalChunks} (tx#${failedPacket.txCounter})`,
        });

        // Stop-and-wait retry with NEW txCounter
        // Check if L1 expired during wait; L0 and L2 stay eligible (L0 never dropped)
        if (
          msg &&
          msg.blueprint.layer === MessageLayer.L1 &&
          nowTick >= msg.blueprint.createdAtTick + msg.blueprint.lifetimeTicks
        ) {
          msg.state = DeliveryState.EXPIRED;
          msg.expiredAtTick = nowTick;
          this.inFlight = null;
          return;
        }

        if (msg) {
          this.retries++;
          this.transmitChunk({
            msg,
            chunkIndex: failedPacket.chunkIndex,
            nowTick,
            tickMs,
            linkBitrateBps,
            retryProfile,
            customAckTimeoutMs,
            batteryPct,
            reason: `Retry after ACK timeout (${msg.selectionReason})`,
            score: failedPacket.selectionScore,
          });
        } else {
          this.inFlight = null;
        }
      }
      return;
    }

    // 4. Safe packet boundary: select next packet using scheduler
    const decision = selectNextMessage(this.policy, this.queue, nowTick, weights);
    if (!decision) {
      this.idleTicks++;
      return;
    }

    const { selected, score, scoreBreakdown, reason } = decision;
    selected.lastScore = score;
    selected.scoreBreakdown = scoreBreakdown;
    selected.selectionReason = reason;

    // Detect L0 preemption of L2 background work between chunks
    const previousIncompleteL2 = this.queue.find(
      (m) =>
        m.blueprint.layer === MessageLayer.L2 &&
        m.state === DeliveryState.PARTIAL &&
        m.blueprint.messageId !== selected.blueprint.messageId
    );

    if (
      this.policy === SchedulerPolicy.WINDOWWISE &&
      selected.blueprint.layer === MessageLayer.L0 &&
      previousIncompleteL2 &&
      this.lastSelectedMessageId === previousIncompleteL2.blueprint.messageId
    ) {
      this.onEvent({
        tick: nowTick,
        policy: this.policy,
        type: 'L0_PREEMPTION',
        messageId: selected.blueprint.messageId,
        layer: MessageLayer.L0,
        detail: `L0 #${selected.blueprint.messageId} preempted L2 #${previousIncompleteL2.blueprint.messageId} at safe packet boundary (chunk ${previousIncompleteL2.ackedChunks.length}/${previousIncompleteL2.totalChunks} saved)`,
      });
    }

    // Detect L2 resumption after interruption
    if (
      selected.blueprint.layer === MessageLayer.L2 &&
      selected.nextChunkIndex > 0 &&
      this.lastSelectedMessageId !== selected.blueprint.messageId
    ) {
      this.onEvent({
        tick: nowTick,
        policy: this.policy,
        type: 'L2_RESUMPTION',
        messageId: selected.blueprint.messageId,
        layer: MessageLayer.L2,
        chunkIndex: selected.nextChunkIndex,
        detail: `L2 #${selected.blueprint.messageId} resumed from chunk ${selected.nextChunkIndex + 1}/${selected.totalChunks}`,
      });
    }

    this.lastSelectedMessageId = selected.blueprint.messageId;
    this.lastSelectedLayer = selected.blueprint.layer;

    this.transmitChunk({
      msg: selected,
      chunkIndex: selected.nextChunkIndex,
      nowTick,
      tickMs,
      linkBitrateBps,
      retryProfile,
      customAckTimeoutMs,
      batteryPct,
      reason,
      score,
    });
  }

  private transmitChunk(params: {
    msg: QueuedMessageState;
    chunkIndex: number;
    nowTick: number;
    tickMs: number;
    linkBitrateBps: number;
    retryProfile: RetryProfile;
    customAckTimeoutMs?: number;
    batteryPct: number;
    reason: string;
    score: number;
  }): void {
    const {
      msg,
      chunkIndex,
      nowTick,
      tickMs,
      linkBitrateBps,
      retryProfile,
      customAckTimeoutMs,
      batteryPct,
      reason,
      score,
    } = params;
    const bp = msg.blueprint;
    const chunkSize = bp.layer === MessageLayer.L2 ? L2_CHUNK_BYTES : Math.max(bp.payloadBytes.length, 1);
    const chunks = splitPayloadIntoChunks(bp.payloadBytes, chunkSize);
    const chunkPayload = chunks[chunkIndex] ?? new Uint8Array(0);

    this.txCounterSeq++;
    const txCounter = this.txCounterSeq;

    const { rawFrame, sizeBreakdown } = buildWireFrame({
      applicationPayload: chunkPayload,
      chunkIndex,
      totalChunks: chunks.length,
      txCounter,
      overflowFlag: false,
      isSosLocationContinuation: Boolean(bp.sos?.isLocationContinuation),
    });

    const txDurationTicks = calculateTxDurationTicks(
      sizeBreakdown.totalTransmittedBytes,
      linkBitrateBps,
      tickMs
    );
    const arrivalTick = nowTick + txDurationTicks;

    const hasPendingL0 = this.queue.some(
      (m) =>
        m.blueprint.layer === MessageLayer.L0 &&
        m.state !== DeliveryState.DELIVERED
    );

    const ackTimeoutTicks = resolveAckTimeoutTicks(
      retryProfile,
      hasPendingL0,
      batteryPct,
      customAckTimeoutMs,
      tickMs
    );

    const wirePacket: WirePacket = {
      version: 1,
      deviceId: bp.deviceId,
      messageId: bp.messageId,
      layer: bp.layer,
      category: bp.category,
      chunkIndex,
      totalChunks: chunks.length,
      txCounter,
      sentAtTick: nowTick,
      arrivalTick,
      overflowFlag: false,
      isSosLocationContinuation: Boolean(bp.sos?.isLocationContinuation),
      applicationPayload: chunkPayload,
      rawFrame,
      sizeBreakdown,
      summary: bp.summary,
      selectionScore: score,
      selectionReason: reason,
    };

    msg.attempts++;
    if (msg.state === DeliveryState.QUEUED) {
      msg.state = DeliveryState.IN_FLIGHT;
    }

    this.totalBytesTransmitted += sizeBreakdown.totalTransmittedBytes;
    this.activeTxTicks++;

    this.inFlight = {
      packet: wirePacket,
      sentAtTick: nowTick,
      timeoutTick: arrivalTick + ackTimeoutTicks,
    };

    this.transport.transmit(wirePacket, nowTick);

    this.onEvent({
      tick: nowTick,
      policy: this.policy,
      type: 'PACKET_SENT',
      messageId: bp.messageId,
      layer: bp.layer,
      chunkIndex,
      txCounter,
      detail: `TX ${bp.layer} #${bp.messageId} chunk ${chunkIndex + 1}/${chunks.length} (${sizeBreakdown.totalTransmittedBytes} B wire, tx#${txCounter})`,
    });
  }
}
