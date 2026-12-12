import { ReceiverEngine, SenderEngine } from './protocol';
import {
  buildFloodEmergencyMessage,
  buildHistoricalBatchMessage,
  buildHumanSosMessages,
  createDefaultConfig,
  evaluateFloodReadingsDataset,
  generateEnvironment,
} from './scenarios';
import { SensorIntelligenceTracker } from './sensorIntelligence';
import { SimulatedNetworkOracle, SimulatedTransport } from './transport';
import {
  DeliveryState,
  EnergyModelAssumptions,
  ExperimentMetrics,
  GeneratedEnvironment,
  GeneratedMessageBlueprint,
  MessageLayer,
  NetworkWindow,
  PacketCategory,
  ReceiverCommandType,
  SchedulerPolicy,
  SensorClassification,
  SensorReading,
  SimulationConfig,
  TimelineEvent,
  WirePacket,
} from './types';
import { encodeTextPayload } from './packet';

export const DEFAULT_ENERGY_ASSUMPTIONS: EnergyModelAssumptions = {
  txPowerMw: 120,
  rxWaitPowerMw: 45,
  idlePowerMw: 2,
  note: 'Analytical radio power estimate (120 mW TX, 45 mW RX-wait, 2 mW idle). Not measured hardware power.',
};

export interface PolicySimulationSide {
  policy: SchedulerPolicy;
  sender: SenderEngine;
  receiver: ReceiverEngine;
  transport: SimulatedTransport;
  events: TimelineEvent[];
  lastPacket: WirePacket | null;
}

export class DualExperimentEngine {
  public config: SimulationConfig;
  public environment: GeneratedEnvironment;
  public currentTick = 0;
  public manualWindows: NetworkWindow[] = [];
  public manualActiveWindow: NetworkWindow | null = null;
  public customWindows: NetworkWindow[] | null = null;
  public customReadings: SensorReading[] | null = null;
  public injectedMessages: GeneratedMessageBlueprint[] = [];
  public envEvents: TimelineEvent[] = [];

  public fifo: PolicySimulationSide;
  public windowwise: PolicySimulationSide;

  private blueprintById = new Map<number, GeneratedMessageBlueprint>();
  private nextDynamicMessageId = 5000;
  private nextDynamicIncidentNum = 900;
  private lastWindowOpenState = false;
  private eventSeq = 0;

  constructor(config?: SimulationConfig) {
    this.config = config ?? createDefaultConfig();
    this.environment = generateEnvironment(this.config);
    this.manualWindows = [];
    this.rebuildBlueprintIndex();
    this.fifo = this.createSide(SchedulerPolicy.FIFO);
    this.windowwise = this.createSide(SchedulerPolicy.WINDOWWISE);
    this.enqueueMessagesForTick(0);
  }

  private rebuildBlueprintIndex(): void {
    this.blueprintById.clear();
    for (const msg of this.environment.messages) {
      this.blueprintById.set(msg.messageId, msg);
    }
    for (const msg of this.injectedMessages) {
      this.blueprintById.set(msg.messageId, msg);
    }
  }

  public isWindowOpenAt(tick: number): boolean {
    if (this.config.windowMode === 'MANUAL') {
      if (this.manualActiveWindow && tick >= this.manualActiveWindow.startTick) {
        return true;
      }
      return this.manualWindows.some((w) => tick >= w.startTick && tick < w.endTick);
    }
    if (this.manualActiveWindow && tick >= this.manualActiveWindow.startTick) {
      return true;
    }
    return this.environment.windows.some((w) => tick >= w.startTick && tick < w.endTick);
  }

  public getActiveWindows(): NetworkWindow[] {
    const base =
      this.config.windowMode === 'MANUAL'
        ? [...this.manualWindows]
        : [...this.environment.windows];
    if (this.manualActiveWindow) {
      base.push(this.manualActiveWindow);
    }
    return base;
  }

  private createOracle(): SimulatedNetworkOracle {
    return {
      isWindowOpen: (tick: number) => this.isWindowOpenAt(tick),
      nextPacketLossRoll: (idx: number) =>
        this.environment.packetLossRolls[idx % this.environment.packetLossRolls.length] ?? 0.5,
      nextAckLossRoll: (idx: number) =>
        this.environment.ackLossRolls[idx % this.environment.ackLossRolls.length] ?? 0.5,
      packetLossRate: this.config.packetLossRate,
      ackLossRate: this.config.ackLossRate,
    };
  }

  private createSide(policy: SchedulerPolicy): PolicySimulationSide {
    const events: TimelineEvent[] = [];
    const receiver = new ReceiverEngine();

    const addEvent = (ev: Omit<TimelineEvent, 'id'>) => {
      events.push({
        ...ev,
        id: `${policy}-${++this.eventSeq}`,
      });
    };

    const sideRef: { sender?: SenderEngine; lastPacket: WirePacket | null } = {
      lastPacket: null,
    };

    const transport = new SimulatedTransport({
      oracle: this.createOracle(),
      onPacketDeliveredToReceiver: (packet, arrivalTick) => {
        return receiver.receivePacket(packet, arrivalTick, (id) =>
          this.blueprintById.get(id)
        );
      },
      onOutcomeObserved: ({ tick, kind, packet, ack }) => {
        if (kind === 'PACKET_BLOCKED') {
          addEvent({
            tick,
            policy,
            type: 'PACKET_LOST',
            messageId: packet.messageId,
            layer: packet.layer,
            chunkIndex: packet.chunkIndex,
            txCounter: packet.txCounter,
            detail: `Packet blocked (network window closed) for ${packet.layer} #${packet.messageId}`,
          });
        } else if (kind === 'PACKET_LOST') {
          addEvent({
            tick,
            policy,
            type: 'PACKET_LOST',
            messageId: packet.messageId,
            layer: packet.layer,
            chunkIndex: packet.chunkIndex,
            txCounter: packet.txCounter,
            detail: `Channel packet loss on ${packet.layer} #${packet.messageId} chunk ${packet.chunkIndex + 1}/${packet.totalChunks} (tx#${packet.txCounter})`,
          });
        } else if (kind === 'PACKET_DELIVERED') {
          addEvent({
            tick,
            policy,
            type: 'PACKET_DELIVERED_RX',
            messageId: packet.messageId,
            layer: packet.layer,
            chunkIndex: packet.chunkIndex,
            txCounter: packet.txCounter,
            detail: `Receiver accepted ${packet.layer} #${packet.messageId} chunk ${packet.chunkIndex + 1}/${packet.totalChunks}`,
          });
        } else if (kind === 'ACK_BLOCKED' || kind === 'ACK_LOST') {
          addEvent({
            tick,
            policy,
            type: 'ACK_LOST',
            messageId: packet.messageId,
            layer: packet.layer,
            chunkIndex: packet.chunkIndex,
            txCounter: packet.txCounter,
            detail:
              kind === 'ACK_BLOCKED'
                ? `ACK blocked by window close for #${packet.messageId} (receiver already stored chunk)`
                : `ACK lost on return path for #${packet.messageId} (receiver already stored chunk)`,
          });
        }
        if (ack && receiver.duplicateEvents.some((d) => d.txCounter === ack.txCounter && d.messageId === ack.messageId)) {
          addEvent({
            tick,
            policy,
            type: 'DUPLICATE_DETECTED',
            messageId: packet.messageId,
            layer: packet.layer,
            chunkIndex: packet.chunkIndex,
            txCounter: packet.txCounter,
            detail: `Duplicate suppressed at receiver for #${packet.messageId} chunk ${packet.chunkIndex + 1}; re-ACK sent`,
          });
        }
      },
    });

    const sender = new SenderEngine({
      policy,
      transport,
      onEvent: (ev) => {
        if (ev.type === 'ACK_RECEIVED') {
          const hist = receiver.ackHistory.find(
            (a) =>
              a.messageId === ev.messageId &&
              a.chunkIndex === ev.chunkIndex &&
              a.txCounter === ev.txCounter
          );
          if (hist) hist.deliveredToSender = true;
        }
        addEvent(ev);
      },
      onCommandAcked: (cmdId, tick) => {
        receiver.markCommandAcknowledged(cmdId, tick);
      },
    });

    const originalTransmit = transport.transmit.bind(transport);
    transport.transmit = (packet, nowTick) => {
      sideRef.lastPacket = packet;
      side.lastPacket = packet;
      originalTransmit(packet, nowTick);
    };

    const side: PolicySimulationSide = {
      policy,
      sender,
      receiver,
      transport,
      events,
      lastPacket: null,
    };
    return side;
  }

  public reset(newConfig?: SimulationConfig): void {
    if (newConfig) {
      this.config = { ...newConfig };
    }
    this.customReadings = null;
    this.customWindows = null;
    this.environment = generateEnvironment(this.config);
    this.currentTick = 0;
    this.manualWindows = [];
    this.manualActiveWindow = null;
    this.injectedMessages = [];
    this.envEvents = [];
    this.lastWindowOpenState = false;
    this.nextDynamicMessageId = 5000;
    this.rebuildBlueprintIndex();
    this.fifo = this.createSide(SchedulerPolicy.FIFO);
    this.windowwise = this.createSide(SchedulerPolicy.WINDOWWISE);
    this.enqueueMessagesForTick(0);
  }

  private replayFromEnvironment(targetTick: number, preservedReadings: SensorReading[], preservedWindows: NetworkWindow[]): void {
    const initialL2 = this.environment.messages.filter(
      (m) => m.category === PacketCategory.HISTORICAL_LOG && m.createdAtTick < 60
    );
    const evaluated =
      this.config.scenario === 'FLOOD'
        ? evaluateFloodReadingsDataset({
            rawReadings: preservedReadings,
            config: this.config,
            deviceId: 12,
            startMessageId: 1001 + initialL2.length,
          })
        : { readings: preservedReadings, messages: this.environment.messages.filter((m) => !initialL2.includes(m)) };

    this.customReadings = evaluated.readings;
    this.customWindows = [...preservedWindows];
    this.environment = {
      ...this.environment,
      config: this.config,
      windows: [...preservedWindows],
      readings: evaluated.readings,
      messages:
        this.config.scenario === 'FLOOD'
          ? [...initialL2, ...evaluated.messages]
          : this.environment.messages,
    };

    this.currentTick = 0;
    this.manualWindows = [];
    this.manualActiveWindow = null;
    this.injectedMessages = [];
    this.envEvents = [];
    this.lastWindowOpenState = false;
    this.nextDynamicMessageId = 5000;
    this.rebuildBlueprintIndex();
    this.fifo = this.createSide(SchedulerPolicy.FIFO);
    this.windowwise = this.createSide(SchedulerPolicy.WINDOWWISE);
    this.enqueueMessagesForTick(0);
    if (targetTick > 0) {
      this.step(targetTick);
    }
  }

  /**
   * Manipulates a reading at a specific tick on the graph dataset and authentically
   * re-evaluates SensorIntelligenceTracker + replays up to the current tick.
   */
  public manipulateDatasetPoint(tick: number, waterLevelM: number, isFaultSpike = false): void {
    const clampedLevel = Number(Math.max(0.2, Math.min(12, waterLevelM)).toFixed(2));
    const currentList = [...this.environment.readings];
    const existingIdx = currentList.findIndex((r) => r.tick === tick);
    const baseBattery =
      existingIdx >= 0
        ? currentList[existingIdx].batteryPct
        : currentList[currentList.length - 1]?.batteryPct ?? this.config.initialBatteryPct;

    const updatedReading: SensorReading = {
      tick,
      timestampMs: tick * this.config.tickMs,
      deviceId: 12,
      waterLevelM: clampedLevel,
      rainfallMmHr: clampedLevel >= this.config.thresholds.dangerWaterLevelM ? 82 : 36,
      batteryPct: baseBattery,
      faultInjected: isFaultSpike,
    };

    if (existingIdx >= 0) {
      currentList[existingIdx] = updatedReading;
    } else {
      currentList.push(updatedReading);
      currentList.sort((a, b) => a.tick - b.tick);
    }

    this.replayFromEnvironment(this.currentTick, currentList, this.environment.windows);
  }

  /**
   * Live-streams a new manipulated reading directly at the current tick without resetting.
   */
  public applyLiveSensorSample(waterLevelM: number, isFaultSpike = false): void {
    const tick = this.currentTick;
    const clampedLevel = Number(Math.max(0.2, Math.min(12, waterLevelM)).toFixed(2));

    // Replay tracker across prior readings up to current tick so baseline & freeze state are exact
    const tracker = new SensorIntelligenceTracker(this.config.thresholds);
    const priorReadings = this.environment.readings
      .filter((r) => r.tick < tick && r.waterLevelM !== undefined)
      .sort((a, b) => a.tick - b.tick);

    for (const r of priorReadings) {
      tracker.evaluateReading(r.waterLevelM!, r.tick, this.config.tickMs);
    }

    const evalResult = tracker.evaluateReading(clampedLevel, tick, this.config.tickMs);
    const isFault = isFaultSpike || evalResult.classification === SensorClassification.IMPOSSIBLE_SENSOR_SPIKE;

    let layerTriggered: MessageLayer | undefined = undefined;
    let liveMsg: GeneratedMessageBlueprint | null = null;

    if (isFault) {
      layerTriggered = MessageLayer.L1;
      liveMsg = {
        messageId: this.nextDynamicMessageId++,
        deviceId: 12,
        layer: MessageLayer.L1,
        category: PacketCategory.SENSOR_FAULT,
        signalType: 'sensor_fault',
        createdAtTick: tick,
        deadlineTick: tick + 200,
        lifetimeTicks: 240,
        severityNorm: evalResult.severityNorm,
        urgencyNorm: evalResult.urgencyNorm,
        sensorValue: clampedLevel,
        rateOfChange: 0,
        summary: `Live Manipulated Spike Isolated: ${clampedLevel.toFixed(2)} m rejected from L0`,
        classification: SensorClassification.IMPOSSIBLE_SENSOR_SPIKE,
        classificationReason: evalResult.reason,
        payloadBytes: encodeTextPayload(
          JSON.stringify({
            type: 'FAULT',
            val: clampedLevel,
            baseline: Number(evalResult.rollingMean.toFixed(2)),
          })
        ),
      };
    } else if (evalResult.layer === MessageLayer.L0) {
      layerTriggered = MessageLayer.L0;
      liveMsg = buildFloodEmergencyMessage({
        messageId: this.nextDynamicMessageId++,
        deviceId: 12,
        createdAtTick: tick,
        waterLevelM: clampedLevel,
        riseRateMPerMin: evalResult.rateOfChangeMPerMin,
        reason: `Live dataset manipulation triggered L0: ${evalResult.reason}`,
      });
    } else if (evalResult.layer === MessageLayer.L1) {
      layerTriggered = MessageLayer.L1;
      liveMsg = {
        messageId: this.nextDynamicMessageId++,
        deviceId: 12,
        layer: MessageLayer.L1,
        category: PacketCategory.SENSOR_TREND,
        signalType: 'water_level_trend',
        createdAtTick: tick,
        deadlineTick: tick + 140,
        lifetimeTicks: 140,
        severityNorm: evalResult.severityNorm,
        urgencyNorm: evalResult.urgencyNorm,
        sensorValue: clampedLevel,
        rateOfChange: evalResult.rateOfChangeMPerMin,
        summary: `Live Water Trend: ${clampedLevel.toFixed(2)} m (${evalResult.rateOfChangeMPerMin >= 0 ? '+' : ''}${evalResult.rateOfChangeMPerMin.toFixed(2)} m/min)`,
        classification: evalResult.classification,
        classificationReason: evalResult.reason,
        payloadBytes: encodeTextPayload(
          JSON.stringify({
            type: 'TREND',
            lvl: clampedLevel,
            roc: Number(evalResult.rateOfChangeMPerMin.toFixed(2)),
            mean: Number(evalResult.rollingMean.toFixed(2)),
            frozen: evalResult.baselineFrozen,
          })
        ),
      };
    } else {
      layerTriggered = MessageLayer.L2;
      liveMsg = buildHistoricalBatchMessage({
        messageId: this.nextDynamicMessageId++,
        deviceId: 12,
        createdAtTick: tick,
        recordCount: 12,
        scenario: this.config.scenario,
      });
    }

    const latestBattery =
      priorReadings[priorReadings.length - 1]?.batteryPct ?? this.config.initialBatteryPct;

    const liveReading: SensorReading = {
      tick,
      timestampMs: tick * this.config.tickMs,
      deviceId: 12,
      waterLevelM: clampedLevel,
      riseRateMPerMin: Number(evalResult.rateOfChangeMPerMin.toFixed(2)),
      rainfallMmHr: clampedLevel >= this.config.thresholds.dangerWaterLevelM ? 85 : 32,
      batteryPct: latestBattery,
      faultInjected: isFault,
      classification: isFault ? SensorClassification.IMPOSSIBLE_SENSOR_SPIKE : evalResult.classification,
      layerTriggered,
      baselineM: Number(evalResult.rollingMean.toFixed(2)),
    };

    const existingIdx = this.environment.readings.findIndex((r) => r.tick === tick);
    if (existingIdx >= 0) {
      this.environment.readings[existingIdx] = liveReading;
    } else {
      this.environment.readings.push(liveReading);
      this.environment.readings.sort((a, b) => a.tick - b.tick);
    }
    this.customReadings = [...this.environment.readings];

    if (liveMsg) {
      this.injectedMessages.push(liveMsg);
      this.blueprintById.set(liveMsg.messageId, liveMsg);
      this.fifo.sender.enqueueMessage(liveMsg, tick);
      this.windowwise.sender.enqueueMessage(liveMsg, tick);
    }
  }

  public manipulateThresholds(watchWaterLevelM: number, dangerWaterLevelM: number): void {
    this.config = {
      ...this.config,
      thresholds: {
        ...this.config.thresholds,
        watchWaterLevelM: Number(watchWaterLevelM.toFixed(2)),
        dangerWaterLevelM: Number(Math.max(watchWaterLevelM + 0.3, dangerWaterLevelM).toFixed(2)),
      },
    };
    this.replayFromEnvironment(this.currentTick, this.environment.readings, this.environment.windows);
  }

  public addCustomWindow(startSec: number, durationSec: number): void {
    const startTick = Math.max(0, Math.min(this.config.durationTicks - 10, Math.round(startSec * 10)));
    const endTick = Math.min(
      this.config.durationTicks,
      startTick + Math.max(10, Math.min(100, Math.round(durationSec * 10)))
    );
    const nextWindows = [
      ...this.environment.windows,
      {
        id: `USR-${this.environment.windows.length + 1}`,
        startTick,
        endTick,
      },
    ].sort((a, b) => a.startTick - b.startTick);
    this.replayFromEnvironment(this.currentTick, this.environment.readings, nextWindows);
  }

  public removeWindow(windowId: string): void {
    const nextWindows = this.environment.windows.filter((w) => w.id !== windowId);
    this.replayFromEnvironment(this.currentTick, this.environment.readings, nextWindows);
  }

  public getDatasetMonitorSeries(): Array<{
    tick: number;
    timeSec: string;
    observed: boolean;
    waterLevelM: number | null;
    scheduledWaterLevelM: number | null;
    baselineM: number | null;
    riseRateMPerMin: number;
    faultInjected: boolean;
    layerTriggered?: MessageLayer;
    windowOpen: boolean;
    fifoDelivered: number | null;
    wwDelivered: number | null;
    fifoPending: number | null;
    wwPending: number | null;
    fifoUsefulBytes: number | null;
    wwUsefulBytes: number | null;
  }> {
    const ticksSet = new Set<number>();
    for (const r of this.environment.readings) ticksSet.add(r.tick);
    if (!ticksSet.has(this.currentTick) && this.currentTick <= this.config.durationTicks) {
      ticksSet.add(this.currentTick);
    }

    const sortedTicks = Array.from(ticksSet).sort((a, b) => a - b);
    return sortedTicks.map((t) => {
      const reading =
        this.environment.readings.find((r) => r.tick === t) ??
        [...this.environment.readings].reverse().find((r) => r.tick <= t);
      const isObserved = t <= this.currentTick;

      const fifoDelivered = isObserved
        ? this.fifo.sender.queue.filter(
            (q) => q.state === DeliveryState.DELIVERED && (q.deliveredAtTick ?? Infinity) <= t
          ).length
        : null;
      const wwDelivered = isObserved
        ? this.windowwise.sender.queue.filter(
            (q) => q.state === DeliveryState.DELIVERED && (q.deliveredAtTick ?? Infinity) <= t
          ).length
        : null;

      const fifoGenerated = isObserved
        ? this.fifo.sender.queue.filter((q) => q.blueprint.createdAtTick <= t).length
        : 0;
      const wwGenerated = isObserved
        ? this.windowwise.sender.queue.filter((q) => q.blueprint.createdAtTick <= t).length
        : 0;

      const fifoUsefulBytes = isObserved
        ? this.fifo.sender.queue
            .filter((q) => q.state === DeliveryState.DELIVERED && (q.deliveredAtTick ?? Infinity) <= t)
            .reduce((acc, q) => acc + q.blueprint.payloadBytes.length, 0)
        : null;
      const wwUsefulBytes = isObserved
        ? this.windowwise.sender.queue
            .filter((q) => q.state === DeliveryState.DELIVERED && (q.deliveredAtTick ?? Infinity) <= t)
            .reduce((acc, q) => acc + q.blueprint.payloadBytes.length, 0)
        : null;

      return {
        tick: t,
        timeSec: `${(t * 0.1).toFixed(1)}s`,
        observed: isObserved,
        waterLevelM: isObserved ? reading?.waterLevelM ?? null : null,
        scheduledWaterLevelM: reading?.waterLevelM ?? null,
        baselineM: isObserved ? reading?.baselineM ?? null : null,
        riseRateMPerMin: reading?.riseRateMPerMin ?? 0,
        faultInjected: Boolean(reading?.faultInjected),
        layerTriggered: reading?.layerTriggered,
        windowOpen: this.isWindowOpenAt(t),
        fifoDelivered,
        wwDelivered,
        fifoPending:
          fifoDelivered === null ? null : Math.max(0, fifoGenerated - fifoDelivered),
        wwPending:
          wwDelivered === null ? null : Math.max(0, wwGenerated - wwDelivered),
        fifoUsefulBytes,
        wwUsefulBytes,
      };
    });
  }

  private enqueueMessagesForTick(tick: number): void {
    const due = this.environment.messages.filter((m) => m.createdAtTick === tick);
    for (const bp of due) {
      this.fifo.sender.enqueueMessage(bp, tick);
      this.windowwise.sender.enqueueMessage(bp, tick);
    }
  }

  public injectHistoricalBacklog(): void {
    const msg = buildHistoricalBatchMessage({
      messageId: this.nextDynamicMessageId++,
      deviceId: 12,
      createdAtTick: this.currentTick,
      recordCount: 18,
      scenario: this.config.scenario,
    });
    this.injectedMessages.push(msg);
    this.blueprintById.set(msg.messageId, msg);
    this.fifo.sender.enqueueMessage(msg, this.currentTick);
    this.windowwise.sender.enqueueMessage(msg, this.currentTick);
  }

  public injectFloodEmergency(): void {
    const msg = buildFloodEmergencyMessage({
      messageId: this.nextDynamicMessageId++,
      deviceId: 12,
      createdAtTick: this.currentTick,
      waterLevelM: Math.max(3.85, this.config.thresholds.dangerWaterLevelM + 0.35),
      riseRateMPerMin: 0.62,
      reason: 'Manual Hackathon Demo / Operator Flood Danger Trigger crossed threshold; L0 hard override.',
    });
    this.injectedMessages.push(msg);
    this.blueprintById.set(msg.messageId, msg);
    this.fifo.sender.enqueueMessage(msg, this.currentTick);
    this.windowwise.sender.enqueueMessage(msg, this.currentTick);
  }

  public injectHumanSos(subtype: 'MEDICAL' | 'TRAPPED' | 'LOST' | 'DANGER' = 'TRAPPED', hasGps = true): void {
    const msgs = buildHumanSosMessages({
      alertMessageId: this.nextDynamicMessageId++,
      locationMessageId: this.nextDynamicMessageId++,
      deviceId: 12,
      createdAtTick: this.currentTick,
      incidentNum: this.nextDynamicIncidentNum++,
      sosSubtype: subtype,
      hasGps,
      latitude: hasGps ? 12.9716 : undefined,
      longitude: hasGps ? 77.5946 : undefined,
      accuracyMeters: 4.8,
    });
    for (const msg of msgs) {
      this.injectedMessages.push(msg);
      this.blueprintById.set(msg.messageId, msg);
      this.fifo.sender.enqueueMessage(msg, this.currentTick);
      this.windowwise.sender.enqueueMessage(msg, this.currentTick);
    }
  }

  public openManualWindow(): void {
    if (this.manualActiveWindow) return;
    this.manualActiveWindow = {
      id: `MAN-${this.manualWindows.length + 1}`,
      startTick: this.currentTick,
      endTick: this.config.durationTicks + 1000,
    };
  }

  public closeManualWindow(): void {
    if (this.manualActiveWindow) {
      this.manualWindows.push({
        ...this.manualActiveWindow,
        endTick: Math.max(this.manualActiveWindow.startTick + 1, this.currentTick),
      });
      this.manualActiveWindow = null;
    }
  }

  public issueReceiverCommand(type: ReceiverCommandType, parameter: string): void {
    this.fifo.receiver.queueCommand(type, parameter, this.currentTick);
    this.windowwise.receiver.queueCommand(type, parameter, this.currentTick);
  }

  public step(ticks = 1): void {
    for (let i = 0; i < ticks; i++) {
      if (this.currentTick >= this.config.durationTicks) break;

      const tick = this.currentTick;
      const openNow = this.isWindowOpenAt(tick);
      if (openNow !== this.lastWindowOpenState) {
        this.envEvents.push({
          id: `ENV-${++this.eventSeq}`,
          tick,
          policy: 'ENV',
          type: openNow ? 'WINDOW_OPEN' : 'WINDOW_CLOSE',
          detail: openNow
            ? `Connectivity window OPENED at t=${(tick * 0.1).toFixed(1)}s`
            : `Connectivity window CLOSED at t=${(tick * 0.1).toFixed(1)}s`,
        });
        this.lastWindowOpenState = openNow;
      }

      if (tick > 0) {
        this.enqueueMessagesForTick(tick);
      }

      const reading = this.environment.readings.find((r) => r.tick <= tick)
        ? [...this.environment.readings].reverse().find((r) => r.tick <= tick)
        : undefined;
      const batteryPct = reading?.batteryPct ?? this.config.initialBatteryPct;

      // Advance both channels and senders identically
      this.fifo.transport.stepChannel(tick);
      this.windowwise.transport.stepChannel(tick);

      this.fifo.sender.stepTick({
        nowTick: tick,
        tickMs: this.config.tickMs,
        linkBitrateBps: this.config.linkBitrateBps,
        retryProfile: this.config.retryProfile,
        customAckTimeoutMs: this.config.customAckTimeoutMs,
        batteryPct,
        weights: this.config.weights,
      });

      this.windowwise.sender.stepTick({
        nowTick: tick,
        tickMs: this.config.tickMs,
        linkBitrateBps: this.config.linkBitrateBps,
        retryProfile: this.config.retryProfile,
        customAckTimeoutMs: this.config.customAckTimeoutMs,
        batteryPct,
        weights: this.config.weights,
      });

      this.currentTick++;
    }
  }

  public runToCompletion(): void {
    const remaining = this.config.durationTicks - this.currentTick;
    if (remaining > 0) {
      this.step(remaining);
    }
  }

  public computeMetrics(side: PolicySimulationSide): ExperimentMetrics {
    const queue = side.sender.queue;
    const tickMs = this.config.tickMs;

    const l0Messages = queue.filter((m) => m.blueprint.layer === MessageLayer.L0);
    const deliveredL0 = l0Messages.filter((m) => m.state === DeliveryState.DELIVERED);

    let timeToFirstCriticalMs: number | null = null;
    if (deliveredL0.length > 0) {
      const delays = deliveredL0.map(
        (m) => ((m.deliveredAtTick ?? 0) - m.blueprint.createdAtTick) * tickMs
      );
      timeToFirstCriticalMs = Math.min(...delays);
    }

    const criticalDeliveredBeforeDeadline = deliveredL0.filter(
      (m) => (m.deliveredAtTick ?? Infinity) <= m.blueprint.deadlineTick
    ).length;

    // SOS full delivery requires BOTH initial SOS alert AND its GPS continuation (when GPS available)
    const sosAlerts = queue.filter(
      (m) =>
        m.blueprint.category === PacketCategory.HUMAN_SOS &&
        !m.blueprint.sos?.isLocationContinuation
    );
    const sosFullyDelivered = sosAlerts.filter((alert) => {
      if (alert.state !== DeliveryState.DELIVERED) return false;
      if (!alert.blueprint.sos?.hasGps) return true;
      const cont = queue.find(
        (m) =>
          m.blueprint.sos?.isLocationContinuation &&
          m.blueprint.sos?.incidentId === alert.blueprint.sos?.incidentId
      );
      return cont?.state === DeliveryState.DELIVERED;
    }).length;

    let usefulBytesDelivered = 0;
    for (const rec of side.receiver.acceptedMessages.values()) {
      const bp = this.blueprintById.get(rec.messageId);
      if (!bp) continue;
      if (rec.isComplete) {
        usefulBytesDelivered += bp.payloadBytes.length;
      } else {
        // Count acknowledged unique chunks
        const chunkBytes = bp.layer === MessageLayer.L2 ? 64 : bp.payloadBytes.length;
        usefulBytesDelivered += rec.receivedChunks.length * chunkBytes;
      }
    }

    const deliveredMsgs = queue.filter((m) => m.state === DeliveryState.DELIVERED);
    let averageAgeOfInformationMs: number | null = null;
    if (deliveredMsgs.length > 0) {
      const totalAoi = deliveredMsgs.reduce(
        (acc, m) => acc + ((m.deliveredAtTick ?? 0) - m.blueprint.createdAtTick) * tickMs,
        0
      );
      averageAgeOfInformationMs = Math.round(totalAoi / deliveredMsgs.length);
    }

    const undeliveredMessages = queue.filter(
      (m) => m.state !== DeliveryState.DELIVERED
    ).length;

    const txSeconds = (side.sender.activeTxTicks * tickMs) / 1000;
    const rxWaitSeconds = (side.sender.activeRxWaitTicks * tickMs) / 1000;
    const idleSeconds = (side.sender.idleTicks * tickMs) / 1000;

    const estimatedEnergyMj = Number(
      (
        txSeconds * DEFAULT_ENERGY_ASSUMPTIONS.txPowerMw +
        rxWaitSeconds * DEFAULT_ENERGY_ASSUMPTIONS.rxWaitPowerMw +
        idleSeconds * DEFAULT_ENERGY_ASSUMPTIONS.idlePowerMw
      ).toFixed(2)
    );

    return {
      policy: side.policy,
      timeToFirstCriticalMs,
      criticalDeliveredBeforeDeadline,
      criticalTotal: l0Messages.length,
      sosFullyDelivered,
      sosTotal: sosAlerts.length,
      usefulBytesDelivered,
      totalBytesTransmitted: side.sender.totalBytesTransmitted,
      averageAgeOfInformationMs,
      undeliveredMessages,
      totalMessages: queue.length,
      retries: side.sender.retries,
      duplicateTransmissions: side.receiver.duplicateEvents.length,
      estimatedEnergyMj,
      energyAssumptions: DEFAULT_ENERGY_ASSUMPTIONS,
    };
  }

  public getCombinedTimeline(): TimelineEvent[] {
    return [
      ...this.envEvents,
      ...this.fifo.events,
      ...this.windowwise.events,
    ].sort((a, b) => a.tick - b.tick);
  }

  public exportResultsToCsv(): string {
    const fifoM = this.computeMetrics(this.fifo);
    const wwM = this.computeMetrics(this.windowwise);
    const lines: string[] = [
      'Section,Metric,FIFO,WindowWise,Unit/Notes',
      `Config,Scenario,${this.config.scenario},${this.config.scenario},SIMULATED`,
      `Config,Seed,${this.config.seed},${this.config.seed},Deterministic PRNG`,
      `Config,PacketLossRate,${this.config.packetLossRate},${this.config.packetLossRate},0..1`,
      `Config,AckLossRate,${this.config.ackLossRate},${this.config.ackLossRate},0..1`,
      `Config,RetryProfile,${this.config.retryProfile},${this.config.retryProfile},Stop-and-wait`,
      `Metrics,TimeToFirstCritical,${fifoM.timeToFirstCriticalMs ?? 'NEVER'},${wwM.timeToFirstCriticalMs ?? 'NEVER'},ms`,
      `Metrics,CriticalBeforeDeadline,${fifoM.criticalDeliveredBeforeDeadline}/${fifoM.criticalTotal},${wwM.criticalDeliveredBeforeDeadline}/${wwM.criticalTotal},count`,
      `Metrics,UsefulBytesDelivered,${fifoM.usefulBytesDelivered},${wwM.usefulBytesDelivered},bytes`,
      `Metrics,TotalBytesTransmitted,${fifoM.totalBytesTransmitted},${wwM.totalBytesTransmitted},bytes`,
      `Metrics,AverageAoI,${fifoM.averageAgeOfInformationMs ?? 'N/A'},${wwM.averageAgeOfInformationMs ?? 'N/A'},ms`,
      `Metrics,UndeliveredMessages,${fifoM.undeliveredMessages},${wwM.undeliveredMessages},count`,
      `Metrics,Retries,${fifoM.retries},${wwM.retries},count`,
      `Metrics,DuplicateTransmissions,${fifoM.duplicateTransmissions},${wwM.duplicateTransmissions},count`,
      `Metrics,EstimatedEnergy,${fifoM.estimatedEnergyMj},${wwM.estimatedEnergyMj},mJ (analytical model)`,
    ];
    return lines.join('\n');
  }
}
