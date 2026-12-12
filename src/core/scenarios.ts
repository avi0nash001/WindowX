import {
  encodeCompactL0Payload,
  encodeSosLocationPayload,
  encodeTextPayload,
} from './packet';
import { SeededRandom } from './prng';
import { DEFAULT_SCORING_WEIGHTS } from './schedulers';
import {
  DEFAULT_PROTOTYPE_THRESHOLDS,
  SensorIntelligenceTracker,
} from './sensorIntelligence';
import {
  GeneratedEnvironment,
  GeneratedMessageBlueprint,
  MessageLayer,
  NetworkWindow,
  PacketCategory,
  RetryProfile,
  ScenarioType,
  SensorClassification,
  SensorReading,
  SimulationConfig,
  SosMetadata,
} from './types';

export function createDefaultConfig(scenario: ScenarioType = ScenarioType.FLOOD): SimulationConfig {
  return {
    scenario,
    seed: 202604,
    durationTicks: 600, // 60.0 seconds at 100ms ticks
    tickMs: 100,
    packetLossRate: 0.08,
    ackLossRate: 0.08,
    linkBitrateBps: 1200,
    retryProfile: RetryProfile.ADAPTIVE,
    windowMode: 'AUTO_SEEDED',
    minWindowSec: 2,
    maxWindowSec: 5,
    initialBatteryPct: 82,
    weights: { ...DEFAULT_SCORING_WEIGHTS },
    thresholds: { ...DEFAULT_PROTOTYPE_THRESHOLDS },
  };
}

export function buildHistoricalBatchMessage(params: {
  messageId: number;
  deviceId: number;
  createdAtTick: number;
  recordCount: number;
  scenario: ScenarioType;
}): GeneratedMessageBlueprint {
  const records: string[] = [];
  for (let i = 0; i < params.recordCount; i++) {
    const val = params.scenario === ScenarioType.FLOOD
      ? (1.42 + (i % 5) * 0.03).toFixed(2)
      : (36.6 + (i % 4) * 0.1).toFixed(1);
    records.push(`t-${i * 60}s=${val}`);
  }
  const metaJson = JSON.stringify({
    type: 'L2_HIST',
    dev: params.deviceId,
    ip: '10.42.0.18',
    macAvailable: true,
    mac: '02:1A:79:WW:04:12',
    geoNote: 'IP/MAC do not identify exact geographical coordinates',
    samples: records,
  });

  return {
    messageId: params.messageId,
    deviceId: params.deviceId,
    layer: MessageLayer.L2,
    category: PacketCategory.HISTORICAL_LOG,
    signalType: 'historical_archive',
    createdAtTick: params.createdAtTick,
    deadlineTick: params.createdAtTick + 1200,
    lifetimeTicks: 1800,
    severityNorm: 0.15,
    urgencyNorm: 0.1,
    sensorValue: 1.45,
    rateOfChange: 0.01,
    summary: `Historical sensor archive + device metadata (${records.length} samples)`,
    classification: SensorClassification.NORMAL_VARIATION,
    classificationReason: 'Historical log batch & network metadata queued in background L2 layer (64-byte chunks).',
    payloadBytes: encodeTextPayload(metaJson),
    metadata: {
      ipAddress: '10.42.0.18',
      macAddressAvailable: true,
      macAddress: '02:1A:79:WW:04:12',
      note: 'IP/MAC addresses are local network metadata only and do not give exact geographical coordinates.',
    },
  };
}

export function buildFloodEmergencyMessage(params: {
  messageId: number;
  deviceId: number;
  createdAtTick: number;
  waterLevelM: number;
  riseRateMPerMin: number;
  reason?: string;
}): GeneratedMessageBlueprint {
  const { bytes } = encodeCompactL0Payload({
    layer: MessageLayer.L0,
    category: PacketCategory.FLOOD_ALERT,
    severity: 7,
    deviceId: params.deviceId,
    messageId: params.messageId,
    sensorValue: params.waterLevelM,
    rateOfChange: params.riseRateMPerMin,
    eventTimeOffsetTicks: params.createdAtTick,
  });

  return {
    messageId: params.messageId,
    deviceId: params.deviceId,
    layer: MessageLayer.L0,
    category: PacketCategory.FLOOD_ALERT,
    signalType: 'water_level',
    createdAtTick: params.createdAtTick,
    deadlineTick: params.createdAtTick + 120, // 12s deadline
    lifetimeTicks: 3600,
    severityNorm: 1.0,
    urgencyNorm: 1.0,
    sensorValue: params.waterLevelM,
    rateOfChange: params.riseRateMPerMin,
    summary: `CRITICAL FLOOD ALERT: ${params.waterLevelM.toFixed(2)} m (+${params.riseRateMPerMin.toFixed(2)} m/min)`,
    classification: SensorClassification.CONFIRMED_THRESHOLD_CROSSING,
    classificationReason:
      params.reason ??
      `Water level ${params.waterLevelM.toFixed(2)} m crossed danger threshold; L0 hard priority assigned.`,
    payloadBytes: bytes,
  };
}

export function buildHumanSosMessages(params: {
  alertMessageId: number;
  locationMessageId: number;
  deviceId: number;
  createdAtTick: number;
  incidentNum: number;
  sosSubtype: 'MEDICAL' | 'TRAPPED' | 'LOST' | 'DANGER';
  hasGps: boolean;
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
}): GeneratedMessageBlueprint[] {
  const incidentId = `INC-${String(params.incidentNum).padStart(4, '0')}`;
  const zoneId = 104;
  const subtypeCode = { MEDICAL: 1, TRAPPED: 2, LOST: 3, DANGER: 4 }[params.sosSubtype];

  const { bytes: alertBytes } = encodeCompactL0Payload({
    layer: MessageLayer.L0,
    category: PacketCategory.HUMAN_SOS,
    severity: 7,
    deviceId: params.deviceId,
    messageId: params.alertMessageId,
    sensorValue: params.incidentNum,
    rateOfChange: zoneId + subtypeCode / 100,
    eventTimeOffsetTicks: params.createdAtTick,
  });

  const sosBase: SosMetadata = {
    incidentId,
    incidentNum: params.incidentNum,
    sosSubtype: params.sosSubtype,
    hasGps: params.hasGps,
    latitude: params.latitude,
    longitude: params.longitude,
    accuracyMeters: params.accuracyMeters ?? 6.5,
    locationTimestampMs: params.createdAtTick * 100,
    zoneId,
    isLocationContinuation: false,
  };

  const alertMsg: GeneratedMessageBlueprint = {
    messageId: params.alertMessageId,
    deviceId: params.deviceId,
    layer: MessageLayer.L0,
    category: PacketCategory.HUMAN_SOS,
    signalType: 'sos_alert',
    createdAtTick: params.createdAtTick,
    deadlineTick: params.createdAtTick + 100, // 10s deadline
    lifetimeTicks: 3600,
    severityNorm: 1.0,
    urgencyNorm: 1.0,
    sensorValue: params.incidentNum,
    rateOfChange: zoneId,
    summary: `HUMAN SOS (${params.sosSubtype}) ${incidentId} · Zone ${zoneId}`,
    classification: SensorClassification.HUMAN_SOS_DIRECT,
    classificationReason: `Human SOS (${params.sosSubtype}) bypasses sensor anomaly filtering and receives immediate L0 priority.`,
    payloadBytes: alertBytes,
    sos: sosBase,
  };

  if (!params.hasGps || params.latitude === undefined || params.longitude === undefined) {
    return [alertMsg];
  }

  const contSos: SosMetadata = {
    ...sosBase,
    isLocationContinuation: true,
    parentMessageId: params.alertMessageId,
  };

  const locMsg: GeneratedMessageBlueprint = {
    messageId: params.locationMessageId,
    deviceId: params.deviceId,
    layer: MessageLayer.L0,
    category: PacketCategory.SOS_LOCATION,
    signalType: 'sos_location',
    createdAtTick: params.createdAtTick,
    deadlineTick: params.createdAtTick + 120,
    lifetimeTicks: 3600,
    severityNorm: 0.99,
    urgencyNorm: 0.99,
    sensorValue: params.latitude,
    rateOfChange: params.longitude,
    summary: `SOS GPS Continuation ${incidentId} (${params.latitude.toFixed(4)}, ${params.longitude.toFixed(4)})`,
    classification: SensorClassification.HUMAN_SOS_DIRECT,
    classificationReason: `Associated L0 GPS location continuation for ${incidentId}; required for full SOS delivery.`,
    payloadBytes: encodeSosLocationPayload(contSos),
    sos: contSos,
  };

  return [alertMsg, locMsg];
}

function generateConnectivityWindows(config: SimulationConfig, rng: SeededRandom): NetworkWindow[] {
  if (config.windowMode === 'MANUAL') {
    return [];
  }
  const windows: NetworkWindow[] = [];
  const effectiveMin = config.datasetPreset === 'MICRO_WINDOWS' ? 1 : config.minWindowSec;
  const effectiveMax = config.datasetPreset === 'MICRO_WINDOWS' ? 2 : config.maxWindowSec;
  const minTicks = Math.max(10, Math.min(100, Math.round(effectiveMin * 10)));
  const maxTicks = Math.max(minTicks, Math.min(100, Math.round(effectiveMax * 10)));

  let cursor = rng.nextInt(15, 35); // first window opens around 1.5s–3.5s
  let idx = 1;
  while (cursor < config.durationTicks - 10) {
    const dur = rng.nextInt(minTicks, maxTicks);
    const endTick = Math.min(config.durationTicks, cursor + dur);
    windows.push({
      id: `WIN-${idx++}`,
      startTick: cursor,
      endTick,
    });
    const gap = rng.nextInt(55, 110); // 5.5s–11s offline blackout
    cursor = endTick + gap;
  }
  return windows;
}

/**
 * Evaluates a sequence of flood sensor readings using SensorIntelligenceTracker
 * to produce enriched readings (with baseline, rise rate, layer triggered) and
 * classified L0/L1/L2 messages.
 */
export function evaluateFloodReadingsDataset(params: {
  rawReadings: SensorReading[];
  config: SimulationConfig;
  deviceId?: number;
  startMessageId?: number;
}): { readings: SensorReading[]; messages: GeneratedMessageBlueprint[] } {
  const deviceId = params.deviceId ?? 12;
  const tracker = new SensorIntelligenceTracker(params.config.thresholds);
  let nextMessageId = params.startMessageId ?? 1003;
  let l0EmittedForContinuousSurge = false;

  const sorted = [...params.rawReadings].sort((a, b) => a.tick - b.tick);
  const readings: SensorReading[] = [];
  const messages: GeneratedMessageBlueprint[] = [];

  for (const r of sorted) {
    const observedLevel = r.waterLevelM ?? 1.35;
    const evalResult = tracker.evaluateReading(observedLevel, r.tick, params.config.tickMs);
    const isFault = evalResult.classification === SensorClassification.IMPOSSIBLE_SENSOR_SPIKE;

    if (observedLevel < params.config.thresholds.watchWaterLevelM) {
      l0EmittedForContinuousSurge = false;
    }

    let layerTriggered: MessageLayer | undefined = undefined;

    if (isFault) {
      layerTriggered = MessageLayer.L1;
      messages.push({
        messageId: nextMessageId++,
        deviceId,
        layer: MessageLayer.L1,
        category: PacketCategory.SENSOR_FAULT,
        signalType: 'sensor_fault',
        createdAtTick: r.tick,
        deadlineTick: r.tick + 200,
        lifetimeTicks: 240,
        severityNorm: evalResult.severityNorm,
        urgencyNorm: evalResult.urgencyNorm,
        sensorValue: observedLevel,
        rateOfChange: 0,
        summary: `Sensor Fault Isolated: Spike ${observedLevel.toFixed(2)} m rejected from L0`,
        classification: evalResult.classification,
        classificationReason: evalResult.reason,
        payloadBytes: encodeTextPayload(
          JSON.stringify({
            type: 'FAULT',
            val: Number(observedLevel.toFixed(2)),
            baseline: Number(evalResult.rollingMean.toFixed(2)),
          })
        ),
      });
    } else if (evalResult.layer === MessageLayer.L0) {
      layerTriggered = MessageLayer.L0;
      if (!l0EmittedForContinuousSurge) {
        l0EmittedForContinuousSurge = true;
        messages.push(
          buildFloodEmergencyMessage({
            messageId: nextMessageId++,
            deviceId,
            createdAtTick: r.tick,
            waterLevelM: observedLevel,
            riseRateMPerMin: evalResult.rateOfChangeMPerMin,
            reason: evalResult.reason,
          })
        );
      }
    } else if (evalResult.layer === MessageLayer.L1) {
      layerTriggered = MessageLayer.L1;
      messages.push({
        messageId: nextMessageId++,
        deviceId,
        layer: MessageLayer.L1,
        category: PacketCategory.SENSOR_TREND,
        signalType: 'water_level_trend',
        createdAtTick: r.tick,
        deadlineTick: r.tick + 140,
        lifetimeTicks: 140, // 14s freshness lifetime
        severityNorm: evalResult.severityNorm,
        urgencyNorm: evalResult.urgencyNorm,
        sensorValue: observedLevel,
        rateOfChange: evalResult.rateOfChangeMPerMin,
        summary: `L1 Water Trend: ${observedLevel.toFixed(2)} m (+${evalResult.rateOfChangeMPerMin.toFixed(2)} m/min)`,
        classification: evalResult.classification,
        classificationReason: evalResult.reason,
        payloadBytes: encodeTextPayload(
          JSON.stringify({
            type: 'TREND',
            lvl: Number(observedLevel.toFixed(2)),
            roc: Number(evalResult.rateOfChangeMPerMin.toFixed(2)),
            mean: Number(evalResult.rollingMean.toFixed(2)),
            frozen: evalResult.baselineFrozen,
          })
        ),
      });
    } else if (r.tick > 0 && r.tick % 120 === 0) {
      layerTriggered = MessageLayer.L2;
      messages.push(
        buildHistoricalBatchMessage({
          messageId: nextMessageId++,
          deviceId,
          createdAtTick: r.tick,
          recordCount: 10,
          scenario: params.config.scenario,
        })
      );
    }

    readings.push({
      ...r,
      waterLevelM: Number(observedLevel.toFixed(2)),
      riseRateMPerMin: Number(evalResult.rateOfChangeMPerMin.toFixed(2)),
      faultInjected: r.faultInjected || isFault,
      classification: evalResult.classification,
      layerTriggered,
      baselineM: Number(evalResult.rollingMean.toFixed(2)),
    });
  }

  return { readings, messages };
}

/**
 * Generates an identical, reproducible environment for both FIFO and WindowWise.
 */
export function generateEnvironment(config: SimulationConfig): GeneratedEnvironment {
  const rng = new SeededRandom(config.seed);
  const windows = generateConnectivityWindows(config, rng);
  const readings: SensorReading[] = [];
  const messages: GeneratedMessageBlueprint[] = [];

  let nextMessageId = 1001;
  const deviceId = 12;
  const preset = config.datasetPreset ?? 'STANDARD_STORM';

  // Pre-seed initial L2 historical archives (realistic device backlog before outage)
  messages.push(
    buildHistoricalBatchMessage({
      messageId: nextMessageId++,
      deviceId,
      createdAtTick: 0,
      recordCount: preset === 'HEAVY_BACKLOG' ? 36 : 28,
      scenario: config.scenario,
    })
  );
  messages.push(
    buildHistoricalBatchMessage({
      messageId: nextMessageId++,
      deviceId,
      createdAtTick: 18,
      recordCount: preset === 'HEAVY_BACKLOG' ? 32 : 20,
      scenario: config.scenario,
    })
  );
  if (preset === 'HEAVY_BACKLOG') {
    messages.push(
      buildHistoricalBatchMessage({
        messageId: nextMessageId++,
        deviceId,
        createdAtTick: 36,
        recordCount: 28,
        scenario: config.scenario,
      })
    );
    messages.push(
      buildHistoricalBatchMessage({
        messageId: nextMessageId++,
        deviceId,
        createdAtTick: 54,
        recordCount: 24,
        scenario: config.scenario,
      })
    );
  }

  if (config.scenario === ScenarioType.FLOOD) {
    let waterLevel = 1.35;
    let rainfall = 12;
    let battery = config.initialBatteryPct;
    const rawReadings: SensorReading[] = [];

    for (let tick = 0; tick < config.durationTicks; tick += 20) {
      let isFault = false;

      if (preset === 'GRADUAL_RISE') {
        // Steady gradual climb (~0.28 m/min, below rapid-rise L0) crossing Watch 2.2m for L1 trends
        if (tick === 0) waterLevel = 2.02;
        if (tick >= 40) {
          waterLevel += 0.008 + rng.nextRange(0.001, 0.002);
          rainfall = 28 + rng.nextRange(0, 6);
        } else {
          waterLevel += rng.nextRange(0.0, 0.005);
        }
      } else if (preset === 'MULTI_SPIKE') {
        // Multiple sensor glitch spikes that should all be isolated from L0
        if (tick === 100 || tick === 220 || tick === 340) {
          isFault = true;
        } else if (tick >= 260 && tick < 400) {
          waterLevel += 0.30 + rng.nextRange(0.04, 0.1);
          rainfall = 68 + rng.nextRange(0, 12);
        } else {
          waterLevel += rng.nextRange(-0.02, 0.04);
        }
      } else {
        // STANDARD_STORM, HEAVY_BACKLOG, MICRO_WINDOWS share exact storm telemetry curve
        if (tick === 120) {
          isFault = true;
        } else if (tick >= 160 && tick < 240) {
          waterLevel += 0.24 + rng.nextRange(0.02, 0.09);
          rainfall = 42 + rng.nextRange(0, 10);
        } else if (tick >= 240 && tick < 360) {
          waterLevel += 0.34 + rng.nextRange(0.05, 0.14);
          rainfall = 78 + rng.nextRange(0, 15);
        } else if (tick >= 360) {
          waterLevel += rng.nextRange(-0.04, 0.06);
        } else {
          waterLevel += rng.nextRange(-0.02, 0.05);
        }
      }

      battery = Math.max(12, battery - 0.15);
      const observedLevel = isFault ? waterLevel + 4.8 : waterLevel;

      rawReadings.push({
        tick,
        timestampMs: tick * config.tickMs,
        deviceId,
        waterLevelM: Number(observedLevel.toFixed(2)),
        rainfallMmHr: Number(rainfall.toFixed(1)),
        batteryPct: Number(battery.toFixed(1)),
        faultInjected: isFault,
      });
    }

    const evaluated = evaluateFloodReadingsDataset({
      rawReadings,
      config,
      deviceId,
      startMessageId: nextMessageId,
    });
    readings.push(...evaluated.readings);
    messages.push(...evaluated.messages);
  } else {
    // HUMAN SOS Scenario: background telemetry + L1 situational context + urgent SOS with GPS continuation
    let battery = config.initialBatteryPct;
    for (let tick = 0; tick < config.durationTicks; tick += 40) {
      battery = Math.max(15, battery - 0.25);
      readings.push({
        tick,
        timestampMs: tick * config.tickMs,
        deviceId,
        batteryPct: Number(battery.toFixed(1)),
      });

      if (tick === 80) {
        messages.push({
          messageId: nextMessageId++,
          deviceId,
          layer: MessageLayer.L1,
          category: PacketCategory.SENSOR_TREND,
          signalType: 'node_vitals',
          createdAtTick: tick,
          deadlineTick: tick + 150,
          lifetimeTicks: 150,
          severityNorm: 0.45,
          urgencyNorm: 0.4,
          sensorValue: battery,
          rateOfChange: -0.2,
          summary: `L1 Responder Node Vitals (Battery ${battery.toFixed(0)}%)`,
          classification: SensorClassification.GRADUAL_DETERIORATION,
          classificationReason: 'Field responder battery & link trend queued in L1.',
          payloadBytes: encodeTextPayload(JSON.stringify({ bat: battery.toFixed(1), rssi: -94 })),
        });
      }

      if (tick === 160) {
        const sosMsgs = buildHumanSosMessages({
          alertMessageId: nextMessageId++,
          locationMessageId: nextMessageId++,
          deviceId,
          createdAtTick: tick,
          incidentNum: 407,
          sosSubtype: 'TRAPPED',
          hasGps: true,
          latitude: 12.9716 + rng.nextRange(-0.01, 0.01),
          longitude: 77.5946 + rng.nextRange(-0.01, 0.01),
          accuracyMeters: 5.4,
        });
        messages.push(...sosMsgs);
      }

      if (tick === 360) {
        const medMsgs = buildHumanSosMessages({
          alertMessageId: nextMessageId++,
          locationMessageId: nextMessageId++,
          deviceId,
          createdAtTick: tick,
          incidentNum: 408,
          sosSubtype: 'MEDICAL',
          hasGps: true,
          latitude: 12.9742 + rng.nextRange(-0.01, 0.01),
          longitude: 77.5991 + rng.nextRange(-0.01, 0.01),
          accuracyMeters: 4.2,
        });
        messages.push(...medMsgs);
      }
    }
  }

  // Pre-roll identical loss streams (enough for thousands of transmission attempts)
  const packetLossRolls: number[] = [];
  const ackLossRolls: number[] = [];
  for (let i = 0; i < 4000; i++) {
    packetLossRolls.push(rng.next());
    ackLossRolls.push(rng.next());
  }

  return {
    config,
    windows,
    readings,
    messages,
    packetLossRolls,
    ackLossRolls,
  };
}
