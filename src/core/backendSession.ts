import crypto from 'crypto';
import {
  deriveNumericDeviceId,
  parseAndValidateDataset,
  SAMPLE_DATASETS,
  sanitizeStationId,
} from './datasetIngestion';
import { encodeTextPayload } from './packet';
import {
  PersistedExperimentSnapshot,
  restoreEngineFromSnapshot,
  serializeEngineSnapshot,
} from './persistence';
import {
  cloneDefaultThresholds,
  mergeThresholds,
  Phase2StationTracker,
  StationEvaluationResult,
} from './phase2Classifier';
import {
  AlertEvent,
  BackendStateSnapshot,
  DatasetFormat,
  DatasetRowInput,
  IngestedSensorRecord,
  NetworkConfigPatch,
  NotificationChannel,
  NotificationChannelConfig,
  NotificationDeliveryEntry,
  ParsedDatasetResult,
  Phase2ScenarioType,
  Phase2ThresholdsConfig,
  QueuedMessageSnapshot,
  ReplayStatus,
  SideMonitorSnapshot,
  SubmissionHistoryEntry,
} from './phase2Types';
import {
  buildFloodEmergencyMessage,
  buildHistoricalBatchMessage,
  createDefaultConfig,
} from './scenarios';
import { DualExperimentEngine, PolicySimulationSide } from './simulationEngine';
import {
  DeliveryState,
  GeneratedMessageBlueprint,
  MessageLayer,
  PacketCategory,
  ScenarioType,
  SensorClassification,
  SimulationConfig,
} from './types';
import {
  dispatchChannelNotification,
  getNotificationEnvAvailability,
} from './notificationService';

function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const isFormulaRisk =
    typeof value === 'string' &&
    raw.length > 0 &&
    /^[=+\-@\t\r]/.test(raw) &&
    !/^-\d+(\.\d+)?$/.test(raw);
  const safe = isFormulaRisk ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function generateShareableSessionCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let code = 'WW-';
  for (let i = 0; i < 6; i++) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return code;
}

export function sanitizeSessionId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
  return cleaned.length >= 3 ? cleaned : null;
}

function summarizeSide(side: PolicySimulationSide): SideMonitorSnapshot {
  const queue: QueuedMessageSnapshot[] = side.sender.queue.map((q) => ({
    messageId: q.blueprint.messageId,
    deviceId: q.blueprint.deviceId,
    layer: q.blueprint.layer,
    signalType: q.blueprint.signalType,
    summary: q.blueprint.summary,
    state: q.state,
    createdAtTick: q.blueprint.createdAtTick,
    deadlineTick: q.blueprint.deadlineTick,
    totalChunks: q.totalChunks,
    ackedChunksCount: q.ackedChunks.length,
    attempts: q.attempts,
    lastScore: q.lastScore,
    scoreBreakdown: q.scoreBreakdown,
    selectionReason: q.selectionReason,
    payloadBytesCount: q.blueprint.payloadBytes.length,
    deliveredAtTick: q.deliveredAtTick,
  }));

  const l2Items = side.sender.queue.filter((q) => q.blueprint.layer === MessageLayer.L2);
  const l2AckedChunks = l2Items.reduce((acc, q) => acc + q.ackedChunks.length, 0);
  const l2TotalChunks = l2Items.reduce((acc, q) => acc + q.totalChunks, 0);

  const deliveredAckEvents = side.receiver.ackHistory.filter((a) => a.deliveredToSender);
  const lastAck =
    side.receiver.ackHistory.length > 0
      ? side.receiver.ackHistory[side.receiver.ackHistory.length - 1]
      : null;

  let lastAckStatus = 'Awaiting transmission';
  if (side.sender.inFlight) {
    lastAckStatus = `Waiting ACK for #${side.sender.inFlight.packet.messageId} (tx#${side.sender.inFlight.packet.txCounter})`;
  } else if (lastAck) {
    lastAckStatus = lastAck.deliveredToSender
      ? `ACK received for #${lastAck.messageId} chunk ${lastAck.chunkIndex + 1} at t=${(lastAck.tick * 0.1).toFixed(1)}s`
      : `ACK sent by receiver for #${lastAck.messageId} (return path pending/lost)`;
  }

  return {
    policy: side.policy,
    queueSize: queue.length,
    pendingCount: queue.filter(
      (q) =>
        q.state === DeliveryState.QUEUED ||
        q.state === DeliveryState.IN_FLIGHT ||
        q.state === DeliveryState.PARTIAL
    ).length,
    deliveredCount: queue.filter((q) => q.state === DeliveryState.DELIVERED).length,
    expiredCount: queue.filter((q) => q.state === DeliveryState.EXPIRED).length,
    supersededCount: queue.filter((q) => q.state === DeliveryState.SUPERSEDED).length,
    l0Count: queue.filter((q) => q.layer === MessageLayer.L0).length,
    l1Count: queue.filter((q) => q.layer === MessageLayer.L1).length,
    l2Count: l2Items.length,
    l2AckedChunks,
    l2TotalChunks,
    retries: side.sender.retries,
    duplicates: side.receiver.duplicateEvents.length,
    totalBytesTransmitted: side.sender.totalBytesTransmitted,
    acksReceived: deliveredAckEvents.length,
    inFlightPacket: side.sender.inFlight
      ? {
          messageId: side.sender.inFlight.packet.messageId,
          layer: side.sender.inFlight.packet.layer,
          chunkIndex: side.sender.inFlight.packet.chunkIndex,
          totalChunks: side.sender.inFlight.packet.totalChunks,
          txCounter: side.sender.inFlight.packet.txCounter,
          totalBytes: side.sender.inFlight.packet.sizeBreakdown.totalTransmittedBytes,
          summary: side.sender.inFlight.packet.summary,
          sentAtTick: side.sender.inFlight.sentAtTick,
        }
      : null,
    lastPacket: side.lastPacket
      ? {
          messageId: side.lastPacket.messageId,
          layer: side.lastPacket.layer,
          chunkIndex: side.lastPacket.chunkIndex,
          totalChunks: side.lastPacket.totalChunks,
          txCounter: side.lastPacket.txCounter,
          totalBytes: side.lastPacket.sizeBreakdown.totalTransmittedBytes,
          summary: side.lastPacket.summary,
          sentAtTick: side.lastPacket.sentAtTick,
          applicationPayloadBytes: side.lastPacket.sizeBreakdown.applicationPayloadBytes,
          protocolHeaderBytes: side.lastPacket.sizeBreakdown.protocolHeaderBytes,
          transportOverheadBytes: side.lastPacket.sizeBreakdown.transportOverheadBytes,
        }
      : null,
    lastAckStatus,
    queue,
    acceptedMessages: Array.from(side.receiver.acceptedMessages.values())
      .map((rec) => ({
        messageId: rec.messageId,
        layer: rec.layer,
        totalChunks: rec.totalChunks,
        receivedChunks: [...rec.receivedChunks],
        isComplete: rec.isComplete,
        firstReceivedAtTick: rec.firstReceivedAtTick,
        completedAtTick: rec.completedAtTick,
        summary: rec.summary,
        decodedPayloadPreview: rec.decodedPayloadPreview,
      }))
      .sort((a, b) => b.firstReceivedAtTick - a.firstReceivedAtTick),
    events: side.events.slice(-120),
  };
}

interface SerializedSessionPayload {
  version: 2;
  senderId: string;
  sessionId: string;
  sessionLabel: string;
  createdAtIso: string;
  selectedScenario: Phase2ScenarioType;
  lastSubmissionIso: string | null;
  activeDataset: ParsedDatasetResult | null;
  replayStatus: ReplayStatus;
  replaySpeed: number;
  replayCursor: number;
  validReplayQueue: DatasetRowInput[];
  lastSuccessfulSubmissionIso: string | null;
  activeSubmissionHistoryId: string | null;
  submissionHistory: SubmissionHistoryEntry[];
  ingestedRecords: IngestedSensorRecord[];
  alerts: AlertEvent[];
  thresholds: Phase2ThresholdsConfig;
  notificationConfig: NotificationChannelConfig;
  notificationLogs: NotificationDeliveryEntry[];
  stationTrackers: Array<[string, ReturnType<Phase2StationTracker['serialize']>]>;
  nextMessageId: number;
  nextRecordSeq: number;
  nextAlertSeq: number;
  nextNotificationSeq: number;
  seededBacklogForUpload: boolean;
  engineSnapshot: PersistedExperimentSnapshot;
}

export class BackendSessionManager {
  public senderId = 'LAPTOP-B-FIELD-01';
  public sessionId: string;
  public sessionLabel: string;
  public createdAtIso: string;
  public selectedScenario: Phase2ScenarioType = 'FLOOD';
  public lastSubmissionIso: string | null = null;
  public activeDataset: ParsedDatasetResult | null = null;

  public replayStatus: ReplayStatus = 'IDLE';
  public replaySpeed = 1;
  public replayCursor = 0;
  public validReplayQueue: DatasetRowInput[] = [];
  public lastSuccessfulSubmissionIso: string | null = null;
  private activeSubmissionHistoryId: string | null = null;

  public submissionHistory: SubmissionHistoryEntry[] = [];
  public ingestedRecords: IngestedSensorRecord[] = [];
  public alerts: AlertEvent[] = [];

  public thresholds: Phase2ThresholdsConfig = cloneDefaultThresholds();
  public notificationConfig: NotificationChannelConfig = {
    enabledChannels: ['EMAIL'],
    recipientEmail: '',
    recipientSms: '',
    recipientWhatsApp: '',
    autoDispatchOnL0: true,
  };
  public notificationLogs: NotificationDeliveryEntry[] = [];

  public engine: DualExperimentEngine;

  private stationTrackers = new Map<string, Phase2StationTracker>();
  private nextMessageId = 7000;
  private nextRecordSeq = 1;
  private nextAlertSeq = 1;
  private nextNotificationSeq = 1;
  private seededBacklogForUpload = false;

  constructor(
    sessionId?: string,
    options?: { label?: string; scenario?: Phase2ScenarioType }
  ) {
    this.sessionId = sanitizeSessionId(sessionId) ?? generateShareableSessionCode();
    this.sessionLabel = (options?.label?.trim() || 'Primary Field Session').slice(0, 60);
    this.selectedScenario = options?.scenario ?? 'FLOOD';
    this.createdAtIso = new Date().toISOString();

    const cfg = createDefaultConfig(ScenarioType.FLOOD);
    cfg.durationTicks = 600;
    this.engine = new DualExperimentEngine(cfg);
    // Start simulation queues empty until Laptop B submits data or Guided Demo runs
    this.clearSimulationQueuesOnly();
  }

  public serialize(): string {
    const payload: SerializedSessionPayload = {
      version: 2,
      senderId: this.senderId,
      sessionId: this.sessionId,
      sessionLabel: this.sessionLabel,
      createdAtIso: this.createdAtIso,
      selectedScenario: this.selectedScenario,
      lastSubmissionIso: this.lastSubmissionIso,
      activeDataset: this.activeDataset,
      replayStatus: this.replayStatus === 'RUNNING' ? 'PAUSED' : this.replayStatus,
      replaySpeed: this.replaySpeed,
      replayCursor: this.replayCursor,
      validReplayQueue: this.validReplayQueue,
      lastSuccessfulSubmissionIso: this.lastSuccessfulSubmissionIso,
      activeSubmissionHistoryId: this.activeSubmissionHistoryId,
      submissionHistory: this.submissionHistory,
      ingestedRecords: this.ingestedRecords,
      alerts: this.alerts,
      thresholds: this.thresholds,
      notificationConfig: this.notificationConfig,
      notificationLogs: this.notificationLogs,
      stationTrackers: Array.from(this.stationTrackers.entries()).map(([k, t]) => [
        k,
        t.serialize(),
      ]),
      nextMessageId: this.nextMessageId,
      nextRecordSeq: this.nextRecordSeq,
      nextAlertSeq: this.nextAlertSeq,
      nextNotificationSeq: this.nextNotificationSeq,
      seededBacklogForUpload: this.seededBacklogForUpload,
      engineSnapshot: serializeEngineSnapshot(this.engine),
    };
    return JSON.stringify(payload);
  }

  public static fromSerialized(rawJson: string): BackendSessionManager {
    const parsed = JSON.parse(rawJson) as SerializedSessionPayload;
    const manager = new BackendSessionManager(parsed.sessionId, {
      label: parsed.sessionLabel,
      scenario: parsed.selectedScenario,
    });
    manager.senderId = parsed.senderId ?? 'LAPTOP-B-FIELD-01';
    manager.createdAtIso = parsed.createdAtIso ?? manager.createdAtIso;
    manager.lastSubmissionIso = parsed.lastSubmissionIso ?? null;
    manager.activeDataset = parsed.activeDataset ?? null;
    manager.replayStatus = parsed.replayStatus === 'RUNNING' ? 'PAUSED' : (parsed.replayStatus ?? 'IDLE');
    manager.replaySpeed = parsed.replaySpeed ?? 1;
    manager.replayCursor = parsed.replayCursor ?? 0;
    manager.validReplayQueue = parsed.validReplayQueue ?? [];
    manager.lastSuccessfulSubmissionIso = parsed.lastSuccessfulSubmissionIso ?? null;
    manager.activeSubmissionHistoryId = parsed.activeSubmissionHistoryId ?? null;
    manager.submissionHistory = parsed.submissionHistory ?? [];
    manager.ingestedRecords = parsed.ingestedRecords ?? [];
    manager.alerts = parsed.alerts ?? [];
    manager.thresholds = parsed.thresholds
      ? mergeThresholds(cloneDefaultThresholds(), parsed.thresholds)
      : cloneDefaultThresholds();
    if (parsed.notificationConfig) {
      manager.notificationConfig = parsed.notificationConfig;
    }
    manager.notificationLogs = parsed.notificationLogs ?? [];
    manager.nextMessageId = parsed.nextMessageId ?? 7000;
    manager.nextRecordSeq = parsed.nextRecordSeq ?? 1;
    manager.nextAlertSeq = parsed.nextAlertSeq ?? 1;
    manager.nextNotificationSeq = parsed.nextNotificationSeq ?? 1;
    manager.seededBacklogForUpload = Boolean(parsed.seededBacklogForUpload);
    manager.stationTrackers.clear();
    for (const [k, state] of parsed.stationTrackers ?? []) {
      manager.stationTrackers.set(k, Phase2StationTracker.restore(state));
    }
    if (parsed.engineSnapshot) {
      manager.engine = restoreEngineFromSnapshot(parsed.engineSnapshot);
    }
    return manager;
  }

  private clearSimulationQueuesOnly(): void {
    this.engine.environment.messages = [];
    this.engine.environment.readings = [];
    this.engine.injectedMessages = [];
    this.engine.envEvents = [];
    this.engine.currentTick = 0;
    this.engine.fifo.sender.queue = [];
    this.engine.fifo.sender.inFlight = null;
    this.engine.fifo.sender.retries = 0;
    this.engine.fifo.sender.totalBytesTransmitted = 0;
    this.engine.fifo.events = [];
    this.engine.fifo.lastPacket = null;
    this.engine.fifo.receiver.acceptedMessages.clear();
    this.engine.fifo.receiver.duplicateEvents = [];
    this.engine.fifo.receiver.ackHistory = [];

    this.engine.windowwise.sender.queue = [];
    this.engine.windowwise.sender.inFlight = null;
    this.engine.windowwise.sender.retries = 0;
    this.engine.windowwise.sender.totalBytesTransmitted = 0;
    this.engine.windowwise.events = [];
    this.engine.windowwise.lastPacket = null;
    this.engine.windowwise.receiver.acceptedMessages.clear();
    this.engine.windowwise.receiver.duplicateEvents = [];
    this.engine.windowwise.receiver.ackHistory = [];
  }

  public validateDataset(params: {
    filename: string;
    rawContent: string;
    format?: DatasetFormat;
    scenario?: Phase2ScenarioType;
    defaultStationId?: string;
  }): ParsedDatasetResult {
    const scenario = params.scenario ?? this.selectedScenario;
    return parseAndValidateDataset({
      filename: params.filename,
      rawContent: params.rawContent,
      format: params.format,
      scenario,
      defaultStationId: params.defaultStationId,
    });
  }

  public uploadDataset(params: {
    filename: string;
    rawContent: string;
    format?: DatasetFormat;
    scenario: Phase2ScenarioType;
    defaultStationId?: string;
    senderId?: string;
  }): ParsedDatasetResult {
    if (params.senderId) {
      this.senderId = sanitizeStationId(params.senderId, this.senderId);
    }
    this.selectedScenario = params.scenario;

    const parsed = parseAndValidateDataset({
      filename: params.filename,
      rawContent: params.rawContent,
      format: params.format,
      scenario: params.scenario,
      defaultStationId: params.defaultStationId,
    });

    this.activeDataset = parsed;
    this.validReplayQueue = parsed.rows.filter((r) => r.valid);
    this.replayCursor = 0;
    this.replayStatus = 'IDLE';
    this.seededBacklogForUpload = false;
    return parsed;
  }

  public updateThresholds(patch: Partial<Phase2ThresholdsConfig>): Phase2ThresholdsConfig {
    this.thresholds = mergeThresholds(this.thresholds, patch);
    this.engine.config = {
      ...this.engine.config,
      thresholds: { ...this.thresholds.flood },
    };
    return this.thresholds;
  }

  public updateNotificationConfig(
    patch: Partial<NotificationChannelConfig>
  ): NotificationChannelConfig {
    const validChannels: NotificationChannel[] = ['EMAIL', 'SMS', 'WHATSAPP'];
    this.notificationConfig = {
      enabledChannels: Array.isArray(patch.enabledChannels)
        ? patch.enabledChannels.filter((c): c is NotificationChannel =>
            validChannels.includes(c)
          )
        : this.notificationConfig.enabledChannels,
      recipientEmail:
        typeof patch.recipientEmail === 'string'
          ? patch.recipientEmail.trim().slice(0, 120)
          : this.notificationConfig.recipientEmail,
      recipientSms:
        typeof patch.recipientSms === 'string'
          ? patch.recipientSms.trim().slice(0, 40)
          : this.notificationConfig.recipientSms,
      recipientWhatsApp:
        typeof patch.recipientWhatsApp === 'string'
          ? patch.recipientWhatsApp.trim().slice(0, 40)
          : this.notificationConfig.recipientWhatsApp,
      autoDispatchOnL0:
        typeof patch.autoDispatchOnL0 === 'boolean'
          ? patch.autoDispatchOnL0
          : this.notificationConfig.autoDispatchOnL0,
    };
    return this.notificationConfig;
  }

  public async dispatchNotificationsForAlert(
    alert: AlertEvent,
    explicitChannels?: NotificationChannel[]
  ): Promise<NotificationDeliveryEntry[]> {
    const channels =
      explicitChannels && explicitChannels.length > 0
        ? explicitChannels
        : this.notificationConfig.enabledChannels;

    const results: NotificationDeliveryEntry[] = [];
    for (const channel of channels) {
      const entry = await dispatchChannelNotification({
        notificationId: `NTF-${String(this.nextNotificationSeq++).padStart(4, '0')}`,
        alert,
        channel,
        config: this.notificationConfig,
      });
      this.notificationLogs.unshift(entry);
      results.push(entry);
    }
    this.notificationLogs = this.notificationLogs.slice(0, 100);
    return results;
  }

  public async dispatchTestNotification(
    channel?: NotificationChannel
  ): Promise<NotificationDeliveryEntry[]> {
    const nowIso = new Date().toISOString();
    const syntheticAlert: AlertEvent =
      this.alerts[0] ?? {
        alertId: `TEST-${String(this.nextAlertSeq++).padStart(4, '0')}`,
        scenario: this.selectedScenario,
        layer: MessageLayer.L0,
        severityLabel: 'CRITICAL',
        stationId: 'TEST-STATION',
        timestamp: nowIso,
        createdAtIso: nowIso,
        expiresAtIso: new Date(Date.now() + 15 * 60000).toISOString(),
        expiryStatus: 'ACTIVE',
        reason: 'Operator test dispatch from WindowWise Alerts Centre.',
        evidence: 'Manual notification check',
        relatedEventId: 0,
        notificationStatus: 'UNACKNOWLEDGED',
        emergencyResolved: false,
      };
    return this.dispatchNotificationsForAlert(
      syntheticAlert,
      channel ? [channel] : undefined
    );
  }

  private ensureInitialL2Backlog(): void {
    if (this.seededBacklogForUpload) return;
    this.seededBacklogForUpload = true;
    const tick = this.engine.currentTick;
    // Queue realistic L2 backlog chunks so FIFO vs WindowWise priority behavior is genuinely exercised
    const batch1 = buildHistoricalBatchMessage({
      messageId: this.nextMessageId++,
      deviceId: 12,
      createdAtTick: tick,
      recordCount: 28,
      scenario: ScenarioType.FLOOD,
    });
    const batch2 = buildHistoricalBatchMessage({
      messageId: this.nextMessageId++,
      deviceId: 12,
      createdAtTick: tick,
      recordCount: 22,
      scenario: ScenarioType.FLOOD,
    });
    this.engine.enqueueCustomMessage(batch1, tick);
    this.engine.enqueueCustomMessage(batch2, tick);
  }

  public ingestDatasetRow(
    row: DatasetRowInput,
    datasetName: string
  ): { record: IngestedSensorRecord; emittedAlert: AlertEvent | null } {
    this.ensureInitialL2Backlog();
    this.engine.ensureDurationHeadroom(this.engine.currentTick + 200);

    const tick = this.engine.currentTick;
    const deviceId = deriveNumericDeviceId(row.stationId);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const trackerKey = `${row.scenario}::${row.stationId}`;

    let tracker = this.stationTrackers.get(trackerKey);
    if (!tracker) {
      tracker = new Phase2StationTracker();
      this.stationTrackers.set(trackerKey, tracker);
    }

    let evalResult: StationEvaluationResult;
    let riseRateMPerMin = row.riseRateMPerMin;

    if (row.scenario === 'FLOOD') {
      const level = row.waterLevelM ?? 1.4;
      evalResult = tracker.evaluateFlood({
        stationId: row.stationId,
        waterLevelM: level,
        explicitRiseRateMPerMin: row.riseRateMPerMin,
        tick,
        tickMs: this.engine.config.tickMs,
        thresholds: this.thresholds.flood,
      });
      riseRateMPerMin = evalResult.rateOfChange;
    } else if (row.scenario === 'AIR_QUALITY') {
      evalResult = tracker.evaluateAirQuality({
        stationId: row.stationId,
        pm25Ugm3: row.pm25Ugm3 ?? 25,
        aqi: row.aqi ?? 60,
        coPpm: row.coPpm ?? 1.5,
        tick,
        thresholds: this.thresholds.airQuality,
      });
    } else {
      evalResult = tracker.evaluateSmartWaste({
        stationId: row.stationId,
        fillLevelPct: row.fillLevelPct ?? 40,
        methanePpm: row.methanePpm ?? 150,
        temperatureC: row.temperatureC ?? 27,
        tick,
        thresholds: this.thresholds.smartWaste,
      });
    }

    const generatedBlueprints: GeneratedMessageBlueprint[] = [];
    const expiresAtIso = new Date(nowMs + evalResult.expiryMinutes * 60000).toISOString();

    if (evalResult.faultInjected) {
      generatedBlueprints.push({
        messageId: this.nextMessageId++,
        deviceId,
        layer: MessageLayer.L1,
        category: PacketCategory.SENSOR_FAULT,
        signalType: `sensor_fault_${row.scenario}_${row.stationId}`,
        createdAtTick: tick,
        deadlineTick: tick + 200,
        lifetimeTicks: 240,
        severityNorm: evalResult.severityNorm,
        urgencyNorm: evalResult.urgencyNorm,
        sensorValue:
          row.waterLevelM ?? row.pm25Ugm3 ?? row.fillLevelPct ?? 0,
        rateOfChange: 0,
        summary: evalResult.summary,
        classification: evalResult.classification,
        classificationReason: evalResult.reason,
        payloadBytes: encodeTextPayload(
          JSON.stringify({
            station: row.stationId,
            scenario: row.scenario,
            type: 'FAULT',
            baseline: evalResult.baselineValue,
          })
        ),
      });
    } else if (evalResult.layer === MessageLayer.L0) {
      if (row.scenario === 'FLOOD') {
        generatedBlueprints.push(
          buildFloodEmergencyMessage({
            messageId: this.nextMessageId++,
            deviceId,
            createdAtTick: tick,
            waterLevelM: row.waterLevelM ?? 3.5,
            riseRateMPerMin: Math.max(0, riseRateMPerMin ?? 0.4),
            reason: evalResult.reason,
          })
        );
      } else {
        // Compact 10-byte L0 alert for Air Quality or Smart Waste
        const compactPayload = new Uint8Array(10);
        const view = new DataView(compactPayload.buffer);
        compactPayload[0] = 0xa0;
        compactPayload[1] = row.scenario === 'AIR_QUALITY' ? 2 : 3;
        view.setUint16(2, Math.round((row.pm25Ugm3 ?? row.fillLevelPct ?? 0) * 10), false);
        view.setUint16(4, Math.round(row.aqi ?? row.methanePpm ?? 0), false);
        view.setUint16(6, Math.round((row.temperatureC ?? 25) * 10), false);
        view.setUint16(8, Math.round(row.batteryPct * 10), false);

        generatedBlueprints.push({
          messageId: this.nextMessageId++,
          deviceId,
          layer: MessageLayer.L0,
          category: PacketCategory.FLOOD_ALERT,
          signalType: `${row.scenario.toLowerCase()}_critical_${row.stationId}`,
          createdAtTick: tick,
          deadlineTick: tick + 80,
          lifetimeTicks: 160,
          severityNorm: 1.0,
          urgencyNorm: 1.0,
          sensorValue: row.pm25Ugm3 ?? row.fillLevelPct ?? 0,
          rateOfChange: 0,
          summary: evalResult.summary,
          classification: evalResult.classification,
          classificationReason: evalResult.reason,
          payloadBytes: compactPayload,
        });
      }
    } else if (evalResult.layer === MessageLayer.L1) {
      generatedBlueprints.push({
        messageId: this.nextMessageId++,
        deviceId,
        layer: MessageLayer.L1,
        category: PacketCategory.SENSOR_TREND,
        signalType: `trend_${row.scenario}_${row.stationId}`,
        createdAtTick: tick,
        deadlineTick: tick + 140,
        lifetimeTicks: 140,
        severityNorm: evalResult.severityNorm,
        urgencyNorm: evalResult.urgencyNorm,
        sensorValue:
          row.waterLevelM ?? row.pm25Ugm3 ?? row.fillLevelPct ?? 0,
        rateOfChange: evalResult.rateOfChange,
        summary: evalResult.summary,
        classification: evalResult.classification,
        classificationReason: evalResult.reason,
        payloadBytes: encodeTextPayload(
          JSON.stringify({
            station: row.stationId,
            scenario: row.scenario,
            val: row.waterLevelM ?? row.pm25Ugm3 ?? row.fillLevelPct,
            aqi: row.aqi,
            ch4: row.methanePpm,
            mean: evalResult.baselineValue,
          })
        ),
      });
    } else {
      generatedBlueprints.push(
        buildHistoricalBatchMessage({
          messageId: this.nextMessageId++,
          deviceId,
          createdAtTick: tick,
          recordCount: 10,
          scenario: ScenarioType.FLOOD,
        })
      );
    }

    for (const bp of generatedBlueprints) {
      this.engine.enqueueCustomMessage(bp, tick);
    }

    const primaryEventId = generatedBlueprints[0]?.messageId ?? this.nextMessageId++;

    const ingested: IngestedSensorRecord = {
      sequenceId: this.nextRecordSeq++,
      recordId: row.recordId,
      datasetName,
      stationId: row.stationId,
      deviceId,
      scenario: row.scenario,
      timestamp: row.timestamp,
      ingestedAtIso: nowIso,
      expiresAtIso,
      tick,
      waterLevelM: row.waterLevelM,
      riseRateMPerMin: row.scenario === 'FLOOD' ? riseRateMPerMin : undefined,
      rainfallMmHr: row.rainfallMmHr,
      pm25Ugm3: row.pm25Ugm3,
      aqi: row.aqi,
      coPpm: row.coPpm,
      fillLevelPct: row.fillLevelPct,
      methanePpm: row.methanePpm,
      temperatureC: row.temperatureC,
      batteryPct: row.batteryPct,
      classification: evalResult.classification,
      layerTriggered: evalResult.layer,
      baselineValue: evalResult.baselineValue,
      faultInjected: evalResult.faultInjected,
      reason: evalResult.reason,
      relatedEventId: primaryEventId,
    };

    this.ingestedRecords.push(ingested);
    this.engine.environment.readings.push({
      tick,
      timestampMs: tick * this.engine.config.tickMs,
      deviceId,
      waterLevelM: row.waterLevelM,
      riseRateMPerMin: row.scenario === 'FLOOD' ? riseRateMPerMin : undefined,
      rainfallMmHr: row.rainfallMmHr,
      batteryPct: row.batteryPct,
      faultInjected: evalResult.faultInjected,
      classification: evalResult.classification,
      layerTriggered: evalResult.layer,
      baselineM: evalResult.baselineValue,
    });

    let emittedAlert: AlertEvent | null = null;
    const shouldEmitAlert =
      evalResult.layer === MessageLayer.L0 ||
      evalResult.layer === MessageLayer.L1 ||
      this.alerts.length === 0 ||
      this.ingestedRecords.length % 5 === 1;

    if (shouldEmitAlert) {
      const severityLabel =
        evalResult.layer === MessageLayer.L0
          ? 'CRITICAL'
          : evalResult.layer === MessageLayer.L1
          ? 'WARNING'
          : 'INFORMATION';

      const evidenceParts: string[] = [];
      if (row.scenario === 'FLOOD') {
        if (row.waterLevelM !== undefined) evidenceParts.push(`Water ${row.waterLevelM.toFixed(2)} m`);
        if (riseRateMPerMin !== undefined) {
          evidenceParts.push(`Rise ${riseRateMPerMin >= 0 ? '+' : ''}${riseRateMPerMin.toFixed(2)} m/min`);
        }
        if (row.rainfallMmHr !== undefined) evidenceParts.push(`Rain ${row.rainfallMmHr.toFixed(1)} mm/hr`);
      } else if (row.scenario === 'AIR_QUALITY') {
        if (row.pm25Ugm3 !== undefined) evidenceParts.push(`PM2.5 ${row.pm25Ugm3.toFixed(1)} µg/m³`);
        if (row.aqi !== undefined) evidenceParts.push(`AQI ${Math.round(row.aqi)}`);
        if (row.coPpm !== undefined) evidenceParts.push(`CO ${row.coPpm.toFixed(1)} ppm`);
      } else {
        if (row.fillLevelPct !== undefined) evidenceParts.push(`Fill ${row.fillLevelPct.toFixed(1)}%`);
        if (row.methanePpm !== undefined) evidenceParts.push(`CH₄ ${Math.round(row.methanePpm)} ppm`);
        if (row.temperatureC !== undefined) evidenceParts.push(`Temp ${row.temperatureC.toFixed(1)} °C`);
      }
      evidenceParts.push(`Baseline ${evalResult.baselineValue}`);
      evidenceParts.push(`Battery ${row.batteryPct.toFixed(1)}%`);

      emittedAlert = {
        alertId: `ALT-${String(this.nextAlertSeq++).padStart(4, '0')}`,
        scenario: row.scenario,
        layer: evalResult.layer,
        severityLabel,
        stationId: row.stationId,
        timestamp: row.timestamp,
        createdAtIso: nowIso,
        expiresAtIso,
        expiryStatus: 'ACTIVE',
        reason: evalResult.reason,
        evidence: evidenceParts.join(' · '),
        relatedEventId: primaryEventId,
        notificationStatus: 'UNACKNOWLEDGED',
        emergencyResolved: false,
      };
      this.alerts.unshift(emittedAlert);
    }

    this.engine.step(20);
    this.lastSubmissionIso = nowIso;
    this.lastSuccessfulSubmissionIso = nowIso;

    return { record: ingested, emittedAlert };
  }

  public submitOnce(): { record: IngestedSensorRecord; emittedAlert: AlertEvent | null } | null {
    if (!this.activeDataset || this.validReplayQueue.length === 0) {
      return null;
    }
    const idx = this.replayCursor < this.validReplayQueue.length ? this.replayCursor : 0;
    const row = this.validReplayQueue[idx];
    const { record, emittedAlert } = this.ingestDatasetRow(row, this.activeDataset.filename);
    this.replayCursor = Math.min(this.validReplayQueue.length, idx + 1);
    if (this.replayCursor >= this.validReplayQueue.length) {
      this.replayStatus = 'COMPLETED';
    }

    this.submissionHistory.unshift({
      submissionId: `SUB-${Date.now().toString(36)}-${this.submissionHistory.length + 1}`,
      datasetName: this.activeDataset.filename,
      scenario: this.activeDataset.scenario,
      format: this.activeDataset.format,
      stationId: row.stationId,
      submittedAtIso: record.ingestedAtIso,
      recordCount: 1,
      validRecordCount: 1,
      mode: 'SUBMIT_ONCE',
      processingStatus: 'PROCESSED',
    });
    return { record, emittedAlert };
  }

  public startReplay(mode: 'REPLAY' | 'GUIDED_DEMO' = 'REPLAY'): boolean {
    if (!this.activeDataset || this.validReplayQueue.length === 0) {
      return false;
    }
    if (this.replayCursor >= this.validReplayQueue.length) {
      this.replayCursor = 0;
    }
    this.replayStatus = 'RUNNING';
    const subId = `SUB-${Date.now().toString(36)}-${this.submissionHistory.length + 1}`;
    this.activeSubmissionHistoryId = subId;
    this.submissionHistory.unshift({
      submissionId: subId,
      datasetName: this.activeDataset.filename,
      scenario: this.activeDataset.scenario,
      format: this.activeDataset.format,
      stationId: this.activeDataset.defaultStationId,
      submittedAtIso: new Date().toISOString(),
      recordCount: this.validReplayQueue.length,
      validRecordCount: this.validReplayQueue.length,
      mode,
      processingStatus: 'REPLAYING',
    });
    return true;
  }

  public stepReplayTick(): {
    emitted: IngestedSensorRecord | null;
    emittedAlert: AlertEvent | null;
    completed: boolean;
  } {
    if (this.replayStatus !== 'RUNNING' || !this.activeDataset) {
      return { emitted: null, emittedAlert: null, completed: false };
    }
    if (this.replayCursor >= this.validReplayQueue.length) {
      this.replayStatus = 'COMPLETED';
      this.updateActiveHistoryStatus('PROCESSED');
      return { emitted: null, emittedAlert: null, completed: true };
    }
    const row = this.validReplayQueue[this.replayCursor];
    const { record, emittedAlert } = this.ingestDatasetRow(row, this.activeDataset.filename);
    this.replayCursor += 1;

    if (this.replayCursor >= this.validReplayQueue.length) {
      this.replayStatus = 'COMPLETED';
      this.updateActiveHistoryStatus('PROCESSED');
      return { emitted: record, emittedAlert, completed: true };
    }
    return { emitted: record, emittedAlert, completed: false };
  }

  public pauseReplay(): void {
    if (this.replayStatus === 'RUNNING') {
      this.replayStatus = 'PAUSED';
      this.updateActiveHistoryStatus('PAUSED');
    }
  }

  public resumeReplay(): boolean {
    if (this.replayStatus === 'PAUSED' && this.activeDataset) {
      this.replayStatus = 'RUNNING';
      this.updateActiveHistoryStatus('REPLAYING');
      return true;
    }
    return false;
  }

  public stopReplay(): void {
    if (this.replayStatus === 'RUNNING' || this.replayStatus === 'PAUSED') {
      this.replayStatus = 'STOPPED';
      this.updateActiveHistoryStatus('STOPPED');
    }
  }

  public setReplaySpeed(speed: number): void {
    const clamped = Math.max(0.5, Math.min(10, Number(speed) || 1));
    this.replaySpeed = Number(clamped.toFixed(1));
  }

  private updateActiveHistoryStatus(
    status: SubmissionHistoryEntry['processingStatus']
  ): void {
    if (!this.activeSubmissionHistoryId) return;
    const entry = this.submissionHistory.find(
      (s) => s.submissionId === this.activeSubmissionHistoryId
    );
    if (entry) {
      entry.processingStatus = status;
    }
  }

  public acknowledgeAlert(
    alertId: string,
    operatorName = 'Receiver Operator (Laptop A)'
  ): AlertEvent | null {
    const alert = this.alerts.find((a) => a.alertId === alertId);
    if (!alert) return null;
    alert.notificationStatus = 'ACKNOWLEDGED';
    alert.acknowledgedAtIso = new Date().toISOString();
    alert.acknowledgedBy = operatorName;
    alert.emergencyResolved = false;
    return alert;
  }

  public updateNetworkConfig(patch: NetworkConfigPatch): SimulationConfig {
    const prev = this.engine.config;
    const nextConfig: SimulationConfig = {
      ...prev,
      packetLossRate:
        patch.packetLossRate !== undefined
          ? Math.max(0, Math.min(0.5, Number(patch.packetLossRate)))
          : prev.packetLossRate,
      ackLossRate:
        patch.ackLossRate !== undefined
          ? Math.max(0, Math.min(0.5, Number(patch.ackLossRate)))
          : prev.ackLossRate,
      windowMode: patch.windowMode ?? prev.windowMode,
      minWindowSec:
        patch.minWindowSec !== undefined
          ? Math.max(1, Math.min(10, Math.round(Number(patch.minWindowSec))))
          : prev.minWindowSec,
      maxWindowSec:
        patch.maxWindowSec !== undefined
          ? Math.max(1, Math.min(10, Math.round(Number(patch.maxWindowSec))))
          : prev.maxWindowSec,
      retryProfile: patch.retryProfile ?? prev.retryProfile,
      linkBitrateBps:
        patch.linkBitrateBps !== undefined
          ? Math.max(300, Math.min(38400, Math.round(Number(patch.linkBitrateBps))))
          : prev.linkBitrateBps,
      seed: patch.seed !== undefined ? Math.round(Number(patch.seed)) : prev.seed,
    };
    if (nextConfig.maxWindowSec < nextConfig.minWindowSec) {
      nextConfig.maxWindowSec = nextConfig.minWindowSec;
    }

    const requiresWindowRebuild =
      patch.seed !== undefined ||
      patch.minWindowSec !== undefined ||
      patch.maxWindowSec !== undefined ||
      (patch.windowMode !== undefined && patch.windowMode !== prev.windowMode);

    this.engine.config = nextConfig;
    if (requiresWindowRebuild && this.ingestedRecords.length === 0) {
      this.engine.reset(nextConfig);
      this.clearSimulationQueuesOnly();
    }
    return this.engine.config;
  }

  public toggleManualWindow(): boolean {
    if (this.engine.manualActiveWindow) {
      this.engine.closeManualWindow();
      return false;
    }
    this.engine.openManualWindow();
    return true;
  }

  public stepSimulation(ticks = 10): void {
    const safeTicks = Math.max(1, Math.min(200, Math.round(ticks)));
    this.engine.ensureDurationHeadroom(this.engine.currentTick + safeTicks + 20);
    this.engine.step(safeTicks);
  }

  public runSimulationToEnd(): void {
    this.engine.runToCompletion();
  }

  public resetSession(): void {
    this.replayStatus = 'IDLE';
    this.replayCursor = 0;
    this.activeDataset = null;
    this.validReplayQueue = [];
    this.ingestedRecords = [];
    this.alerts = [];
    this.submissionHistory = [];
    this.notificationLogs = [];
    this.stationTrackers.clear();
    this.seededBacklogForUpload = false;
    this.activeSubmissionHistoryId = null;
    this.lastSubmissionIso = null;
    this.lastSuccessfulSubmissionIso = null;
    this.engine.reset({
      ...this.engine.config,
      scenario: ScenarioType.FLOOD,
      durationTicks: 600,
    });
    this.clearSimulationQueuesOnly();
  }

  public startGuidedDemo(scenario: Phase2ScenarioType = this.selectedScenario): boolean {
    const sample =
      SAMPLE_DATASETS.find((s) => s.scenario === scenario) ?? SAMPLE_DATASETS[0];
    this.resetSession();
    this.uploadDataset({
      filename: sample.filename,
      rawContent: sample.rawContent,
      format: sample.format,
      scenario: sample.scenario,
      defaultStationId: sample.stationId,
    });
    this.setReplaySpeed(2);
    return this.startReplay('GUIDED_DEMO');
  }

  public exportHistoryCsv(filters?: { stationId?: string; scenario?: string }): string {
    const rows = this.ingestedRecords.filter((r) => {
      if (filters?.stationId && filters.stationId !== 'ALL' && r.stationId !== filters.stationId) {
        return false;
      }
      if (filters?.scenario && filters.scenario !== 'ALL' && r.scenario !== filters.scenario) {
        return false;
      }
      return true;
    });

    const header = [
      'sequence_id',
      'record_id',
      'dataset_name',
      'station_id',
      'scenario',
      'timestamp',
      'expires_at_iso',
      'layer_triggered',
      'classification',
      'water_level_m',
      'rise_rate_m_per_min',
      'rainfall_mm_hr',
      'pm25_ugm3',
      'aqi',
      'co_ppm',
      'fill_level_pct',
      'methane_ppm',
      'temperature_c',
      'battery_pct',
      'related_event_id',
      'reason',
    ].join(',');

    const lines = rows.map((r) =>
      [
        r.sequenceId,
        escapeCsvCell(r.recordId),
        escapeCsvCell(r.datasetName),
        escapeCsvCell(r.stationId),
        escapeCsvCell(r.scenario),
        escapeCsvCell(r.timestamp),
        escapeCsvCell(r.expiresAtIso),
        escapeCsvCell(r.layerTriggered),
        escapeCsvCell(r.classification),
        r.waterLevelM ?? '',
        r.riseRateMPerMin ?? '',
        r.rainfallMmHr ?? '',
        r.pm25Ugm3 ?? '',
        r.aqi ?? '',
        r.coPpm ?? '',
        r.fillLevelPct ?? '',
        r.methanePpm ?? '',
        r.temperatureC ?? '',
        r.batteryPct,
        r.relatedEventId,
        escapeCsvCell(r.reason),
      ].join(',')
    );

    return [header, ...lines].join('\n');
  }

  public getSnapshot(nowMs = Date.now()): BackendStateSnapshot {
    const stationsSet = new Set<string>();
    for (const r of this.ingestedRecords) {
      stationsSet.add(r.stationId);
    }
    if (this.activeDataset) {
      for (const row of this.activeDataset.rows) {
        if (row.valid) stationsSet.add(row.stationId);
      }
    }

    const total = this.validReplayQueue.length;
    const submitted = Math.min(this.replayCursor, total);
    const remaining = Math.max(0, total - submitted);
    const currentRecord =
      submitted < total
        ? this.validReplayQueue[submitted]
        : total > 0
        ? this.validReplayQueue[total - 1]
        : null;

    const refreshedAlerts: AlertEvent[] = this.alerts.slice(0, 200).map((a) => ({
      ...a,
      expiryStatus: Date.parse(a.expiresAtIso) <= nowMs ? 'EXPIRED' : 'ACTIVE',
    }));

    return {
      senderId: this.senderId,
      sessionId: this.sessionId,
      sessionLabel: this.sessionLabel,
      createdAtIso: this.createdAtIso,
      selectedScenario: this.selectedScenario,
      lastSubmissionIso: this.lastSubmissionIso,
      datasetStatus: this.activeDataset?.validationStatus ?? 'NONE',
      activeDataset: this.activeDataset,
      replay: {
        status: this.replayStatus,
        speed: this.replaySpeed,
        datasetName: this.activeDataset?.filename ?? null,
        scenario: this.selectedScenario,
        totalRecords: total,
        submittedRecords: submitted,
        remainingRecords: remaining,
        currentRecord,
        lastSuccessfulSubmissionIso: this.lastSuccessfulSubmissionIso,
      },
      submissionHistory: this.submissionHistory.slice(0, 40),
      stations: Array.from(stationsSet).sort(),
      ingestedRecords: this.ingestedRecords.slice(-500),
      alerts: refreshedAlerts,
      thresholds: this.thresholds,
      notifications: {
        config: this.notificationConfig,
        envAvailability: getNotificationEnvAvailability(),
        logs: this.notificationLogs.slice(0, 50),
      },
      simulation: {
        currentTick: this.engine.currentTick,
        durationTicks: this.engine.config.durationTicks,
        tickMs: this.engine.config.tickMs,
        windowOpenNow: this.engine.isWindowOpenAt(this.engine.currentTick),
        manualWindowOpen: Boolean(this.engine.manualActiveWindow),
        config: this.engine.config,
        windows: this.engine.getActiveWindows(),
        envEvents: this.engine.envEvents.slice(-80),
        fifo: summarizeSide(this.engine.fifo),
        windowwise: summarizeSide(this.engine.windowwise),
        metrics: {
          fifo: this.engine.computeMetrics(this.engine.fifo),
          windowwise: this.engine.computeMetrics(this.engine.windowwise),
        },
      },
      sampleDatasets: SAMPLE_DATASETS.map((s) => ({
        id: s.id,
        label: s.label,
        filename: s.filename,
        format: s.format,
        scenario: s.scenario,
        description: s.description,
      })),
    };
  }
}
