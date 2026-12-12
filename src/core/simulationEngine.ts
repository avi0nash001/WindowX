import {
  calculatePacketSizeBreakdown,
  chunkPayloadBytes,
  decodeTextPayload,
} from './packet';
import { buildScenarioTimeline, Phase1PresetId } from './scenarios';
import {
  AcceptedMessageRecord,
  AckEvent,
  DeliveryState,
  EnvironmentEvent,
  GeneratedMessageBlueprint,
  MessageLayer,
  PacketFrame,
  QueuedMessage,
  RetryProfile,
  SchedulingPolicy,
  ScoreBreakdown,
  SensorReading,
  SideEvent,
  SimulationConfig,
  SimulationMetrics,
  WindowSlot,
} from './types';

function createPrng(seed: number): () => number {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function deterministicRoll(seed: number, saltA: number, saltB: number): number {
  let x = (seed ^ Math.imul(saltA + 1, 0x9e3779b1) ^ Math.imul(saltB + 7, 0x85ebca6b)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  x ^= x >>> 16;
  return x / 4294967296;
}

export function generateSeededWindows(
  config: SimulationConfig,
  fromTick = 0,
  startWindowId = 1
): WindowSlot[] {
  if (config.windowMode === 'MANUAL') return [];
  const rand = createPrng(config.seed + fromTick * 17);
  const windows: WindowSlot[] = [];
  const minTicks = Math.max(5, Math.round((config.minWindowSec * 1000) / config.tickMs));
  const maxTicks = Math.max(minTicks, Math.round((config.maxWindowSec * 1000) / config.tickMs));

  let cursor = fromTick + Math.round(minTicks * 0.6);
  let nextId = startWindowId;
  while (cursor < config.durationTicks) {
    const duration = minTicks + Math.floor(rand() * (maxTicks - minTicks + 1));
    const endTick = Math.min(config.durationTicks, cursor + duration);
    windows.push({
      id: nextId++,
      startTick: cursor,
      endTick,
      source: 'SEEDED',
    });
    const gap = Math.max(18, Math.round(duration * (1.8 + rand() * 1.4)));
    cursor = endTick + gap;
  }
  return windows;
}

export function computeWindowWiseScore(
  item: QueuedMessage,
  currentTick: number,
  config: SimulationConfig
): { breakdown: ScoreBreakdown; reason: string } {
  const bp = item.blueprint;
  const layerBase =
    bp.layer === MessageLayer.L0 ? 1000 : bp.layer === MessageLayer.L1 ? 240 : 40;
  const severityWeight = Math.round(bp.severityNorm * 120);

  const totalLife = Math.max(1, bp.deadlineTick - bp.createdAtTick);
  const remaining = Math.max(0, bp.deadlineTick - currentTick);
  const deadlinePressure = 1 - Math.min(1, remaining / totalLife);
  const urgencyWeight = Math.round((bp.urgencyNorm * 0.5 + deadlinePressure * 0.5) * 140);

  const retryBoost = Math.min(80, item.attempts * 18);
  const ageBoost = Math.min(60, Math.floor(Math.max(0, currentTick - bp.createdAtTick) / 8));
  const remainingChunks = Math.max(1, item.totalChunks - item.ackedChunks.length);
  const sizePenalty = Math.min(70, (remainingChunks - 1) * 12);

  const battery = config.batteryPct ?? 85;
  const batteryPenalty =
    bp.layer === MessageLayer.L2 &&
    (battery < 30 || config.retryProfile === RetryProfile.LOW_BATTERY)
      ? 90
      : 0;

  const totalScore = Number(
    (
      layerBase +
      severityWeight +
      urgencyWeight +
      retryBoost +
      ageBoost -
      sizePenalty -
      batteryPenalty
    ).toFixed(1)
  );

  const reason =
    bp.layer === MessageLayer.L0
      ? `L0 emergency priority (${totalScore} pts) preempts background queue`
      : bp.layer === MessageLayer.L1
      ? `L1 warning priority (${totalScore} pts) ahead of L2 backlog`
      : `L2 archival chunk ${item.nextChunkIndex + 1}/${item.totalChunks} (${totalScore} pts)`;

  return {
    breakdown: {
      layerBase,
      severityWeight,
      urgencyWeight,
      retryBoost,
      ageBoost,
      sizePenalty,
      batteryPenalty,
      totalScore,
    },
    reason,
  };
}

export interface PolicySimulationSide {
  policy: SchedulingPolicy;
  sender: {
    queue: QueuedMessage[];
    inFlight: { packet: PacketFrame; sentAtTick: number } | null;
    retries: number;
    totalBytesTransmitted: number;
  };
  receiver: {
    acceptedMessages: Map<number, AcceptedMessageRecord>;
    duplicateEvents: Array<{ messageId: number; chunkIndex: number; tick: number }>;
    ackHistory: AckEvent[];
  };
  events: SideEvent[];
  lastPacket: PacketFrame | null;
  txCounterSeq: number;
  busyUntilTick: number;
  rawChunksByMessageId: Map<number, Uint8Array[]>;
}

function createSide(policy: SchedulingPolicy): PolicySimulationSide {
  return {
    policy,
    sender: {
      queue: [],
      inFlight: null,
      retries: 0,
      totalBytesTransmitted: 0,
    },
    receiver: {
      acceptedMessages: new Map(),
      duplicateEvents: [],
      ackHistory: [],
    },
    events: [],
    lastPacket: null,
    txCounterSeq: 1,
    busyUntilTick: 0,
    rawChunksByMessageId: new Map(),
  };
}

export class DualExperimentEngine {
  public config: SimulationConfig;
  public currentTick = 0;
  public manualActiveWindow: WindowSlot | null = null;
  public seededWindows: WindowSlot[] = [];
  public manualWindowsHistory: WindowSlot[] = [];
  public injectedMessages: GeneratedMessageBlueprint[] = [];
  public envEvents: EnvironmentEvent[] = [];
  public environment: {
    messages: GeneratedMessageBlueprint[];
    readings: SensorReading[];
  } = { messages: [], readings: [] };

  public fifo: PolicySimulationSide = createSide('FIFO');
  public windowwise: PolicySimulationSide = createSide('WINDOWWISE');

  private activePresetId?: Phase1PresetId;

  constructor(config: SimulationConfig, presetId?: Phase1PresetId) {
    this.config = {
      ...config,
      thresholds: { ...config.thresholds },
    };
    this.activePresetId = presetId;
    this.initFromConfig();
  }

  private initFromConfig(): void {
    this.currentTick = 0;
    this.manualActiveWindow = null;
    this.manualWindowsHistory = [];
    this.injectedMessages = [];
    this.seededWindows = generateSeededWindows(this.config, 0, 1);

    const timeline = buildScenarioTimeline(this.config, this.activePresetId);
    this.environment = {
      messages: timeline.messages,
      readings: timeline.readings,
    };
    this.envEvents = [...timeline.events];

    for (const w of this.seededWindows) {
      this.envEvents.push({
        id: `win-open-${w.id}`,
        tick: w.startTick,
        type: 'WINDOW_OPEN',
        detail: `Link window #${w.id} open (${((w.endTick - w.startTick) * this.config.tickMs / 1000).toFixed(1)}s)`,
      });
    }
    this.envEvents.sort((a, b) => a.tick - b.tick);

    this.fifo = createSide('FIFO');
    this.windowwise = createSide('WINDOWWISE');
  }

  public reset(newConfig?: SimulationConfig, presetId?: Phase1PresetId): void {
    if (newConfig) {
      this.config = {
        ...newConfig,
        thresholds: { ...newConfig.thresholds },
      };
    }
    if (presetId !== undefined) {
      this.activePresetId = presetId;
    }
    this.initFromConfig();
  }

  public ensureDurationHeadroom(targetTick: number): void {
    if (targetTick <= this.config.durationTicks) return;
    const prevEnd = this.config.durationTicks;
    this.config.durationTicks = Math.max(targetTick + 120, prevEnd + 200);
    if (this.config.windowMode === 'AUTO_SEEDED') {
      const lastEnd =
        this.seededWindows.length > 0
          ? this.seededWindows[this.seededWindows.length - 1].endTick
          : prevEnd;
      const nextId = this.seededWindows.length + 1;
      const extra = generateSeededWindows(this.config, Math.max(prevEnd, lastEnd + 10), nextId);
      this.seededWindows.push(...extra);
    }
  }

  public enqueueCustomMessage(bp: GeneratedMessageBlueprint, tick: number): void {
    const normalized: GeneratedMessageBlueprint = {
      ...bp,
      createdAtTick: tick,
    };
    this.injectedMessages.push(normalized);
    this.enqueueIntoSide(this.fifo, normalized, tick);
    this.enqueueIntoSide(this.windowwise, normalized, tick);
  }

  private enqueueIntoSide(
    side: PolicySimulationSide,
    bp: GeneratedMessageBlueprint,
    tick: number
  ): void {
    const chunks = chunkPayloadBytes(bp.payloadBytes);
    side.rawChunksByMessageId.set(bp.messageId, chunks);

    // WindowWise coalescing: newer unstarted L1/L2 update for same signal supersedes stale unstarted one
    if (
      side.policy === 'WINDOWWISE' &&
      (bp.layer === MessageLayer.L1 || bp.layer === MessageLayer.L2)
    ) {
      for (const existing of side.sender.queue) {
        if (
          existing.blueprint.signalType === bp.signalType &&
          existing.state === DeliveryState.QUEUED &&
          existing.ackedChunks.length === 0 &&
          existing.blueprint.messageId !== bp.messageId
        ) {
          existing.state = DeliveryState.SUPERSEDED;
          existing.supersededByMessageId = bp.messageId;
          side.events.push({
            id: `sup-${existing.blueprint.messageId}-${tick}`,
            tick,
            type: 'SUPERSEDE',
            messageId: existing.blueprint.messageId,
            layer: existing.blueprint.layer,
            detail: `Older ${existing.blueprint.layer} #${existing.blueprint.messageId} superseded by fresher #${bp.messageId}`,
          });
        }
      }
    }

    const queued: QueuedMessage = {
      blueprint: bp,
      state: DeliveryState.QUEUED,
      totalChunks: chunks.length,
      ackedChunks: [],
      sentChunksPendingAck: [],
      nextChunkIndex: 0,
      attempts: 0,
      lastAttemptTick: null,
      nextRetryTick: tick,
      lastScore: 0,
      scoreBreakdown: null,
      selectionReason:
        side.policy === 'FIFO'
          ? 'FIFO arrival order'
          : 'Awaiting WindowWise priority evaluation',
      deliveredAtTick: null,
    };

    if (side.policy === 'WINDOWWISE') {
      const scored = computeWindowWiseScore(queued, tick, this.config);
      queued.lastScore = scored.breakdown.totalScore;
      queued.scoreBreakdown = scored.breakdown;
      queued.selectionReason = scored.reason;
    }

    side.sender.queue.push(queued);
  }

  public openManualWindow(): void {
    if (this.manualActiveWindow) return;
    const w: WindowSlot = {
      id: 900 + this.manualWindowsHistory.length + 1,
      startTick: this.currentTick,
      endTick: this.currentTick + 50,
      source: 'MANUAL',
    };
    this.manualActiveWindow = w;
    this.envEvents.push({
      id: `man-open-${this.currentTick}`,
      tick: this.currentTick,
      type: 'WINDOW_OPEN',
      detail: 'Manual connectivity window opened',
    });
  }

  public closeManualWindow(): void {
    if (!this.manualActiveWindow) return;
    const closed: WindowSlot = {
      ...this.manualActiveWindow,
      endTick: this.currentTick,
    };
    this.manualWindowsHistory.push(closed);
    this.manualActiveWindow = null;
    this.envEvents.push({
      id: `man-close-${this.currentTick}`,
      tick: this.currentTick,
      type: 'WINDOW_CLOSE',
      detail: 'Manual connectivity window closed',
    });
  }

  public getActiveWindows(): WindowSlot[] {
    const list =
      this.config.windowMode === 'AUTO_SEEDED'
        ? [...this.seededWindows]
        : [...this.manualWindowsHistory];
    if (this.manualActiveWindow) {
      list.push(this.manualActiveWindow);
    }
    return list;
  }

  public isWindowOpenAt(tick: number): boolean {
    if (this.manualActiveWindow && tick >= this.manualActiveWindow.startTick) {
      return true;
    }
    if (this.config.windowMode === 'AUTO_SEEDED') {
      return this.seededWindows.some((w) => tick >= w.startTick && tick < w.endTick);
    }
    return this.manualWindowsHistory.some((w) => tick >= w.startTick && tick < w.endTick);
  }

  public step(ticks = 1): void {
    const count = Math.max(1, Math.round(ticks));
    for (let i = 0; i < count; i++) {
      this.stepSingleTick();
    }
  }

  public runToCompletion(): void {
    const remaining = Math.max(0, this.config.durationTicks - this.currentTick);
    if (remaining > 0) {
      this.step(remaining);
    }
  }

  private stepSingleTick(): void {
    const tick = this.currentTick;

    // Enqueue any scheduled environment messages created at this tick
    for (const bp of this.environment.messages) {
      if (bp.createdAtTick === tick) {
        this.enqueueIntoSide(this.fifo, bp, tick);
        this.enqueueIntoSide(this.windowwise, bp, tick);
      }
    }

    const windowOpen = this.isWindowOpenAt(tick);
    this.advanceSide(this.fifo, tick, windowOpen);
    this.advanceSide(this.windowwise, tick, windowOpen);

    this.currentTick += 1;
  }

  private getRetryDelayTicks(layer: MessageLayer, attempts: number): number {
    const profile = this.config.retryProfile;
    if (profile === RetryProfile.EMERGENCY || layer === MessageLayer.L0) {
      return Math.min(4, 1 + Math.floor(attempts / 2));
    }
    if (profile === RetryProfile.LOW_BATTERY) {
      return Math.min(18, 4 + attempts * 3);
    }
    if (profile === RetryProfile.NORMAL) {
      return Math.min(10, 2 + attempts * 2);
    }
    // ADAPTIVE
    return layer === MessageLayer.L1 ? Math.min(6, 2 + attempts) : Math.min(14, 3 + attempts * 2);
  }

  private advanceSide(
    side: PolicySimulationSide,
    tick: number,
    windowOpen: boolean
  ): void {
    // 1. Expire overdue non-delivered items
    for (const item of side.sender.queue) {
      if (
        item.state === DeliveryState.QUEUED ||
        item.state === DeliveryState.PARTIAL ||
        item.state === DeliveryState.IN_FLIGHT
      ) {
        const hardExpiry = item.blueprint.createdAtTick + item.blueprint.lifetimeTicks;
        if (tick > hardExpiry && item.ackedChunks.length < item.totalChunks) {
          item.state = DeliveryState.EXPIRED;
          if (side.sender.inFlight?.packet.messageId === item.blueprint.messageId) {
            side.sender.inFlight = null;
          }
          side.events.push({
            id: `exp-${item.blueprint.messageId}-${tick}`,
            tick,
            type: 'EXPIRE',
            messageId: item.blueprint.messageId,
            layer: item.blueprint.layer,
            detail: `${item.blueprint.layer} #${item.blueprint.messageId} expired before delivery`,
          });
        }
      }
    }

    // 2. Refresh WindowWise dynamic priority scores for queued/partial items
    if (side.policy === 'WINDOWWISE') {
      for (const item of side.sender.queue) {
        if (item.state === DeliveryState.QUEUED || item.state === DeliveryState.PARTIAL) {
          const scored = computeWindowWiseScore(item, tick, this.config);
          item.lastScore = scored.breakdown.totalScore;
          item.scoreBreakdown = scored.breakdown;
          item.selectionReason = scored.reason;
        }
      }
    }

    // 3. Resolve in-flight packet at receiver + ACK path
    if (side.sender.inFlight && tick >= side.busyUntilTick) {
      const { packet, sentAtTick } = side.sender.inFlight;
      side.sender.inFlight = null;
      const queuedItem = side.sender.queue.find(
        (q) => q.blueprint.messageId === packet.messageId
      );

      if (!windowOpen) {
        if (queuedItem && queuedItem.state === DeliveryState.IN_FLIGHT) {
          queuedItem.state =
            queuedItem.ackedChunks.length > 0 ? DeliveryState.PARTIAL : DeliveryState.QUEUED;
          queuedItem.nextRetryTick = tick + 1;
        }
      } else {
        const pktRoll = deterministicRoll(this.config.seed, packet.txCounter, sentAtTick);
        if (pktRoll < this.config.packetLossRate) {
          side.sender.retries += 1;
          if (queuedItem && queuedItem.state !== DeliveryState.EXPIRED) {
            queuedItem.state =
              queuedItem.ackedChunks.length > 0 ? DeliveryState.PARTIAL : DeliveryState.QUEUED;
            queuedItem.nextRetryTick =
              tick + this.getRetryDelayTicks(queuedItem.blueprint.layer, queuedItem.attempts);
          }
          side.events.push({
            id: `drop-pkt-${packet.txCounter}-${tick}`,
            tick,
            type: 'DROP_PKT',
            messageId: packet.messageId,
            layer: packet.layer,
            detail: `Packet #${packet.messageId} (chunk ${packet.chunkIndex + 1}/${packet.totalChunks}) dropped on channel`,
          });
        } else {
          // Receiver accepts packet chunk (deduplicated)
          let rec = side.receiver.acceptedMessages.get(packet.messageId);
          const allChunks = side.rawChunksByMessageId.get(packet.messageId) ?? [];
          if (!rec) {
            rec = {
              messageId: packet.messageId,
              layer: packet.layer,
              totalChunks: packet.totalChunks,
              receivedChunks: [],
              isComplete: false,
              firstReceivedAtTick: tick,
              completedAtTick: null,
              summary: packet.summary,
              decodedPayloadPreview: decodeTextPayload(
                queuedItem?.blueprint.payloadBytes ?? packet.payloadChunk
              ),
            };
            side.receiver.acceptedMessages.set(packet.messageId, rec);
          }
          if (rec.receivedChunks.includes(packet.chunkIndex)) {
            side.receiver.duplicateEvents.push({
              messageId: packet.messageId,
              chunkIndex: packet.chunkIndex,
              tick,
            });
            side.events.push({
              id: `dup-${packet.txCounter}-${tick}`,
              tick,
              type: 'DUPLICATE',
              messageId: packet.messageId,
              layer: packet.layer,
              detail: `Duplicate chunk ${packet.chunkIndex + 1} suppressed for #${packet.messageId}`,
            });
          } else {
            rec.receivedChunks.push(packet.chunkIndex);
            rec.receivedChunks.sort((a, b) => a - b);
            if (rec.receivedChunks.length >= rec.totalChunks) {
              rec.isComplete = true;
              rec.completedAtTick = tick;
              if (allChunks.length > 0) {
                const combined = new Uint8Array(
                  allChunks.reduce((acc, c) => acc + c.length, 0)
                );
                let off = 0;
                for (const c of allChunks) {
                  combined.set(c, off);
                  off += c.length;
                }
                rec.decodedPayloadPreview = decodeTextPayload(combined);
              }
            }
          }

          // Return ACK path
          const ackRoll = deterministicRoll(
            this.config.seed + 991,
            packet.txCounter,
            tick
          );
          const ackDelivered = ackRoll >= this.config.ackLossRate;
          side.receiver.ackHistory.push({
            messageId: packet.messageId,
            chunkIndex: packet.chunkIndex,
            tick,
            deliveredToSender: ackDelivered,
            policy: side.policy,
          });

          if (ackDelivered) {
            if (queuedItem) {
              if (!queuedItem.ackedChunks.includes(packet.chunkIndex)) {
                queuedItem.ackedChunks.push(packet.chunkIndex);
                queuedItem.ackedChunks.sort((a, b) => a - b);
              }
              if (queuedItem.ackedChunks.length >= queuedItem.totalChunks) {
                queuedItem.state = DeliveryState.DELIVERED;
                queuedItem.deliveredAtTick = tick;
              } else {
                queuedItem.nextChunkIndex = queuedItem.ackedChunks.length;
                queuedItem.state = DeliveryState.PARTIAL;
              }
            }
            side.events.push({
              id: `ack-${packet.txCounter}-${tick}`,
              tick,
              type: 'ACK',
              messageId: packet.messageId,
              layer: packet.layer,
              detail: `ACK confirmed #${packet.messageId} chunk ${packet.chunkIndex + 1}/${packet.totalChunks}`,
            });
          } else {
            side.sender.retries += 1;
            if (queuedItem && queuedItem.state !== DeliveryState.EXPIRED) {
              queuedItem.state =
                queuedItem.ackedChunks.length > 0 ? DeliveryState.PARTIAL : DeliveryState.QUEUED;
              queuedItem.nextRetryTick =
                tick + this.getRetryDelayTicks(queuedItem.blueprint.layer, queuedItem.attempts);
            }
            side.events.push({
              id: `drop-ack-${packet.txCounter}-${tick}`,
              tick,
              type: 'DROP_ACK',
              messageId: packet.messageId,
              layer: packet.layer,
              detail: `ACK lost returning from receiver for #${packet.messageId} (retry scheduled)`,
            });
          }
        }
      }
    }

    // 4. Start next transmission if window open and channel idle
    if (!windowOpen || side.sender.inFlight || tick < side.busyUntilTick) {
      return;
    }

    const candidates = side.sender.queue.filter(
      (item) =>
        (item.state === DeliveryState.QUEUED || item.state === DeliveryState.PARTIAL) &&
        item.nextRetryTick <= tick &&
        item.ackedChunks.length < item.totalChunks
    );

    if (candidates.length === 0) return;

    let selected: QueuedMessage;
    if (side.policy === 'FIFO') {
      // Strictly creation/queue arrival order
      candidates.sort((a, b) => {
        if (a.blueprint.createdAtTick !== b.blueprint.createdAtTick) {
          return a.blueprint.createdAtTick - b.blueprint.createdAtTick;
        }
        return a.blueprint.messageId - b.blueprint.messageId;
      });
      selected = candidates[0];
    } else {
      // Highest WindowWise priority score first; break ties by earliest deadline then messageId
      candidates.sort((a, b) => {
        if (b.lastScore !== a.lastScore) return b.lastScore - a.lastScore;
        if (a.blueprint.deadlineTick !== b.blueprint.deadlineTick) {
          return a.blueprint.deadlineTick - b.blueprint.deadlineTick;
        }
        return a.blueprint.messageId - b.blueprint.messageId;
      });
      selected = candidates[0];
    }

    // Determine next unacked chunk index
    let chunkIdx = 0;
    while (chunkIdx < selected.totalChunks && selected.ackedChunks.includes(chunkIdx)) {
      chunkIdx++;
    }
    if (chunkIdx >= selected.totalChunks) {
      selected.state = DeliveryState.DELIVERED;
      selected.deliveredAtTick = tick;
      return;
    }

    const chunks = side.rawChunksByMessageId.get(selected.blueprint.messageId) ?? [new Uint8Array(0)];
    const payloadChunk = chunks[chunkIdx] ?? new Uint8Array(0);
    const sizeBreakdown = calculatePacketSizeBreakdown(payloadChunk.length);

    const frame: PacketFrame = {
      messageId: selected.blueprint.messageId,
      deviceId: selected.blueprint.deviceId,
      layer: selected.blueprint.layer,
      category: selected.blueprint.category,
      chunkIndex: chunkIdx,
      totalChunks: selected.totalChunks,
      txCounter: side.txCounterSeq++,
      sentAtTick: tick,
      summary: selected.blueprint.summary,
      payloadChunk,
      sizeBreakdown,
    };

    const bytesPerTick = Math.max(25, Math.round((this.config.linkBitrateBps / 8) * (this.config.tickMs / 1000)));
    const txDurationTicks = Math.max(1, Math.ceil(sizeBreakdown.totalTransmittedBytes / bytesPerTick));

    selected.state = DeliveryState.IN_FLIGHT;
    selected.attempts += 1;
    selected.lastAttemptTick = tick;
    selected.nextChunkIndex = chunkIdx;

    side.sender.inFlight = { packet: frame, sentAtTick: tick };
    side.sender.totalBytesTransmitted += sizeBreakdown.totalTransmittedBytes;
    side.lastPacket = frame;
    side.busyUntilTick = tick + txDurationTicks;

    side.events.push({
      id: `tx-${frame.txCounter}-${tick}`,
      tick,
      type: 'TX',
      messageId: frame.messageId,
      layer: frame.layer,
      detail: `${side.policy} sent ${frame.layer} #${frame.messageId} chunk ${chunkIdx + 1}/${frame.totalChunks} (${sizeBreakdown.totalTransmittedBytes}B)`,
    });
  }

  public computeMetrics(side: PolicySimulationSide): SimulationMetrics {
    const queue = side.sender.queue;
    const l0Items = queue.filter((q) => q.blueprint.layer === MessageLayer.L0);
    const l1Items = queue.filter((q) => q.blueprint.layer === MessageLayer.L1);
    const l2Items = queue.filter((q) => q.blueprint.layer === MessageLayer.L2);

    const l0DeliveredItems = l0Items.filter((q) => q.state === DeliveryState.DELIVERED);
    const l0Latencies = l0DeliveredItems
      .filter((q) => q.deliveredAtTick !== null)
      .map((q) => Math.max(0, (q.deliveredAtTick ?? 0) - q.blueprint.createdAtTick));

    const l0MeanLatencyTicks =
      l0Latencies.length > 0
        ? Number((l0Latencies.reduce((a, b) => a + b, 0) / l0Latencies.length).toFixed(1))
        : null;

    const l0DeliveryRatePct =
      l0Items.length > 0
        ? Number(((l0DeliveredItems.length / l0Items.length) * 100).toFixed(1))
        : 100;

    // Critical bytes share = bytes from L0 + L1 accepted messages relative to total transmitted bytes
    let criticalBytes = 0;
    for (const q of queue) {
      if (q.blueprint.layer === MessageLayer.L0 || q.blueprint.layer === MessageLayer.L1) {
        const chunks = side.rawChunksByMessageId.get(q.blueprint.messageId) ?? [];
        for (const cIdx of q.ackedChunks) {
          const b = calculatePacketSizeBreakdown((chunks[cIdx] ?? new Uint8Array(0)).length);
          criticalBytes += b.totalTransmittedBytes;
        }
      }
    }
    const criticalBytesSharePct =
      side.sender.totalBytesTransmitted > 0
        ? Number(
            Math.min(100, (criticalBytes / side.sender.totalBytesTransmitted) * 100).toFixed(1)
          )
        : 0;

    return {
      totalMessages: queue.length,
      deliveredMessages: queue.filter((q) => q.state === DeliveryState.DELIVERED).length,
      l0Total: l0Items.length,
      l0Delivered: l0DeliveredItems.length,
      l0DeliveryRatePct,
      l0MeanLatencyTicks,
      l1Total: l1Items.length,
      l1Delivered: l1Items.filter((q) => q.state === DeliveryState.DELIVERED).length,
      l2Total: l2Items.length,
      l2Delivered: l2Items.filter((q) => q.state === DeliveryState.DELIVERED).length,
      expiredCount: queue.filter((q) => q.state === DeliveryState.EXPIRED).length,
      l0ExpiredCount: l0Items.filter((q) => q.state === DeliveryState.EXPIRED).length,
      retries: side.sender.retries,
      duplicates: side.receiver.duplicateEvents.length,
      totalBytesTransmitted: side.sender.totalBytesTransmitted,
      criticalBytesSharePct,
      acksReceived: side.receiver.ackHistory.filter((a) => a.deliveredToSender).length,
    };
  }
}
