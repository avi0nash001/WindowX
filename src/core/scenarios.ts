import { encodeTextPayload } from './packet';
import {
  EnvironmentEvent,
  FloodThresholdsConfig,
  GeneratedMessageBlueprint,
  MessageLayer,
  PacketCategory,
  RetryProfile,
  ScenarioType,
  SensorClassification,
  SensorReading,
  SimulationConfig,
} from './types';

export const DEFAULT_FLOOD_THRESHOLDS: FloodThresholdsConfig = {
  dangerLevelM: 3.0,
  warningLevelM: 2.3,
  criticalRiseRateMPerMin: 0.35,
  warningRiseRateMPerMin: 0.16,
  spikeJumpDeltaM: 1.4,
  faultOutlierM: 9.0,
  expiryMinutes: 15,
};

export type Phase1PresetId =
  | 'STANDARD_STORM'
  | 'FLASH_FLOOD'
  | 'CRITICAL_SOS'
  | 'SEVERE_BLACKOUT';

export interface Phase1PresetSpec {
  id: Phase1PresetId;
  label: string;
  description: string;
  scenario: ScenarioType;
  patch: Partial<SimulationConfig>;
}

export const PHASE1_PRESETS: Phase1PresetSpec[] = [
  {
    id: 'STANDARD_STORM',
    label: 'Monsoon Flood Surge',
    description: 'Heavy L2 historical backlog followed by sudden river level rise during brief 2-4s windows.',
    scenario: ScenarioType.FLOOD,
    patch: {
      scenario: ScenarioType.FLOOD,
      packetLossRate: 0.1,
      ackLossRate: 0.08,
      minWindowSec: 2,
      maxWindowSec: 4,
      linkBitrateBps: 4800,
      seed: 1042,
      retryProfile: RetryProfile.ADAPTIVE,
    },
  },
  {
    id: 'FLASH_FLOOD',
    label: 'Flash Flood & Sensor Fault',
    description: 'Rapid channel spike with an injected ultrasonic fault outlier and constrained bandwidth.',
    scenario: ScenarioType.FLOOD,
    patch: {
      scenario: ScenarioType.FLOOD,
      packetLossRate: 0.18,
      ackLossRate: 0.12,
      minWindowSec: 1,
      maxWindowSec: 3,
      linkBitrateBps: 2400,
      seed: 2088,
      retryProfile: RetryProfile.EMERGENCY,
    },
  },
  {
    id: 'CRITICAL_SOS',
    label: 'Backcountry Human SOS',
    description: 'Manual SOS distress beacon trapped behind archived telemetry logs during intermittent satellite passes.',
    scenario: ScenarioType.HUMAN_SOS,
    patch: {
      scenario: ScenarioType.HUMAN_SOS,
      packetLossRate: 0.12,
      ackLossRate: 0.1,
      minWindowSec: 2,
      maxWindowSec: 4,
      linkBitrateBps: 3600,
      seed: 3115,
      retryProfile: RetryProfile.ADAPTIVE,
    },
  },
  {
    id: 'SEVERE_BLACKOUT',
    label: 'Severe Link Blackout',
    description: 'High packet drop (25%) and short 1-2s connectivity windows stressing L0 emergency deadlines.',
    scenario: ScenarioType.HUMAN_SOS,
    patch: {
      scenario: ScenarioType.HUMAN_SOS,
      packetLossRate: 0.25,
      ackLossRate: 0.2,
      minWindowSec: 1,
      maxWindowSec: 2,
      linkBitrateBps: 2400,
      seed: 4099,
      retryProfile: RetryProfile.EMERGENCY,
    },
  },
];

export function createDefaultConfig(scenario: ScenarioType): SimulationConfig {
  return {
    scenario,
    durationTicks: 320,
    tickMs: 100,
    packetLossRate: 0.1,
    ackLossRate: 0.08,
    windowMode: 'AUTO_SEEDED',
    minWindowSec: 2,
    maxWindowSec: 4,
    retryProfile: RetryProfile.ADAPTIVE,
    linkBitrateBps: 4800,
    seed: 1042,
    batteryPct: 86,
    thresholds: { ...DEFAULT_FLOOD_THRESHOLDS },
  };
}

export function buildFloodEmergencyMessage(params: {
  messageId: number;
  deviceId: number;
  createdAtTick: number;
  waterLevelM: number;
  riseRateMPerMin: number;
  reason: string;
}): GeneratedMessageBlueprint {
  const payloadBytes = new Uint8Array(10);
  const view = new DataView(payloadBytes.buffer);
  payloadBytes[0] = 0xa0;
  payloadBytes[1] = 1;
  view.setUint16(2, Math.max(0, Math.round(params.waterLevelM * 100)), false);
  view.setInt16(
    4,
    Math.max(-32000, Math.min(32000, Math.round(params.riseRateMPerMin * 100))),
    false
  );
  view.setUint32(6, params.deviceId, false);

  return {
    messageId: params.messageId,
    deviceId: params.deviceId,
    layer: MessageLayer.L0,
    category: PacketCategory.FLOOD_ALERT,
    signalType: `flood_critical_dev_${params.deviceId}`,
    createdAtTick: params.createdAtTick,
    deadlineTick: params.createdAtTick + 85,
    lifetimeTicks: 150,
    severityNorm: 1.0,
    urgencyNorm: 1.0,
    sensorValue: params.waterLevelM,
    rateOfChange: params.riseRateMPerMin,
    summary: `L0 Critical Flood Alert · ${params.waterLevelM.toFixed(2)}m (+${params.riseRateMPerMin.toFixed(2)}m/min)`,
    classification: SensorClassification.CRITICAL_SPIKE,
    classificationReason: params.reason,
    payloadBytes,
  };
}

export function buildHumanSosMessage(params: {
  messageId: number;
  deviceId: number;
  createdAtTick: number;
  heartRateBpm: number;
  batteryPct: number;
  reason: string;
}): GeneratedMessageBlueprint {
  const payloadBytes = new Uint8Array(10);
  const view = new DataView(payloadBytes.buffer);
  payloadBytes[0] = 0xa0;
  payloadBytes[1] = 4;
  view.setUint16(2, Math.max(0, Math.round(params.heartRateBpm)), false);
  view.setUint16(4, Math.max(0, Math.round(params.batteryPct)), false);
  view.setUint32(6, params.deviceId, false);

  return {
    messageId: params.messageId,
    deviceId: params.deviceId,
    layer: MessageLayer.L0,
    category: PacketCategory.SOS_ALERT,
    signalType: `human_sos_dev_${params.deviceId}`,
    createdAtTick: params.createdAtTick,
    deadlineTick: params.createdAtTick + 80,
    lifetimeTicks: 150,
    severityNorm: 1.0,
    urgencyNorm: 1.0,
    sensorValue: params.heartRateBpm,
    rateOfChange: 0,
    summary: `L0 Human SOS Beacon · HR ${Math.round(params.heartRateBpm)} bpm · Bat ${Math.round(params.batteryPct)}%`,
    classification: SensorClassification.SOS_EVENT,
    classificationReason: params.reason,
    payloadBytes,
  };
}

export function buildHistoricalBatchMessage(params: {
  messageId: number;
  deviceId: number;
  createdAtTick: number;
  recordCount: number;
  scenario: ScenarioType;
}): GeneratedMessageBlueprint {
  const records = Array.from({ length: Math.max(4, params.recordCount) }, (_, idx) => ({
    s: idx + 1,
    v: Number((1.12 + ((idx * 7) % 13) * 0.03).toFixed(2)),
    b: 88 - (idx % 4),
  }));
  const payloadBytes = encodeTextPayload(
    JSON.stringify({
      kind: 'HIST_BATCH',
      scenario: params.scenario,
      dev: params.deviceId,
      n: records.length,
      samples: records,
    })
  );

  return {
    messageId: params.messageId,
    deviceId: params.deviceId,
    layer: MessageLayer.L2,
    category: PacketCategory.HISTORICAL_BATCH,
    signalType: `hist_batch_dev_${params.deviceId}`,
    createdAtTick: params.createdAtTick,
    deadlineTick: params.createdAtTick + 450,
    lifetimeTicks: 500,
    severityNorm: 0.15,
    urgencyNorm: 0.1,
    sensorValue: records[records.length - 1].v,
    rateOfChange: 0,
    summary: `L2 Historical Archive (${records.length} buffered records, ${payloadBytes.length}B)`,
    classification: SensorClassification.NORMAL,
    classificationReason: 'Background archival batch eligible for chunked transfer when L0/L1 clear.',
    payloadBytes,
  };
}

export function buildScenarioTimeline(
  config: SimulationConfig,
  presetId?: Phase1PresetId
): {
  messages: GeneratedMessageBlueprint[];
  readings: SensorReading[];
  events: EnvironmentEvent[];
} {
  const messages: GeneratedMessageBlueprint[] = [];
  const readings: SensorReading[] = [];
  const events: EnvironmentEvent[] = [];

  let nextId = 1001;
  const deviceId = 104;

  // Initial L2 archival backlog queued at t=0 so FIFO gets congested behind historical logs
  for (let i = 0; i < 4; i++) {
    messages.push(
      buildHistoricalBatchMessage({
        messageId: nextId++,
        deviceId,
        createdAtTick: i * 2,
        recordCount: 24 + i * 4,
        scenario: config.scenario,
      })
    );
  }

  // Periodic L1 trend updates + fault / L0 emergency triggers
  const isFlash = presetId === 'FLASH_FLOOD' || presetId === 'SEVERE_BLACKOUT';
  const totalSamples = Math.min(28, Math.max(12, Math.floor(config.durationTicks / 12)));

  for (let i = 0; i < totalSamples; i++) {
    const tick = i * 10 + 4;
    const batteryPct = Math.max(22, Number(((config.batteryPct ?? 86) - i * 1.1).toFixed(1)));

    if (config.scenario === ScenarioType.FLOOD) {
      let waterLevelM = 1.45 + Math.sin(i * 0.4) * 0.08;
      let riseRateMPerMin = 0.04;
      let faultInjected = false;
      let classification = SensorClassification.NORMAL;
      let layer = MessageLayer.L2;

      if (i === 5) {
        // Rising trend anomaly (L1)
        waterLevelM = 2.48;
        riseRateMPerMin = 0.21;
        classification = SensorClassification.TREND_ANOMALY;
        layer = MessageLayer.L1;
      } else if (i === 8 && isFlash) {
        // Sensor fault outlier isolated to L1 fault instead of triggering false L0 alarm
        waterLevelM = 12.6;
        riseRateMPerMin = 4.2;
        faultInjected = true;
        classification = SensorClassification.SENSOR_FAULT;
        layer = MessageLayer.L1;
      } else if (i === 10 || (isFlash && i === 16)) {
        // Sustained flood emergency spike -> L0
        waterLevelM = i === 16 ? 3.92 : 3.45;
        riseRateMPerMin = i === 16 ? 0.56 : 0.44;
        classification = SensorClassification.CRITICAL_SPIKE;
        layer = MessageLayer.L0;
      } else if (i > 10 && i < 15) {
        waterLevelM = 2.75 - (i - 10) * 0.14;
        riseRateMPerMin = -0.08;
        classification = SensorClassification.TREND_ANOMALY;
        layer = MessageLayer.L1;
      }

      readings.push({
        tick,
        timestampMs: tick * config.tickMs,
        deviceId,
        waterLevelM: Number(waterLevelM.toFixed(2)),
        riseRateMPerMin: Number(riseRateMPerMin.toFixed(2)),
        rainfallMmHr: Number((18 + (i >= 5 ? 42 : 6)).toFixed(1)),
        batteryPct,
        faultInjected,
        classification,
        layerTriggered: layer,
        baselineM: 1.48,
      });

      if (layer === MessageLayer.L0) {
        const msg = buildFloodEmergencyMessage({
          messageId: nextId++,
          deviceId,
          createdAtTick: tick,
          waterLevelM,
          riseRateMPerMin,
          reason: `Water level ${waterLevelM.toFixed(2)}m exceeded danger threshold (${config.thresholds.dangerLevelM}m).`,
        });
        messages.push(msg);
        events.push({
          id: `env-alert-${tick}`,
          tick,
          type: 'ALERT',
          layer: MessageLayer.L0,
          detail: msg.summary,
        });
      } else if (faultInjected) {
        messages.push({
          messageId: nextId++,
          deviceId,
          layer: MessageLayer.L1,
          category: PacketCategory.SENSOR_FAULT,
          signalType: `flood_fault_dev_${deviceId}`,
          createdAtTick: tick,
          deadlineTick: tick + 180,
          lifetimeTicks: 220,
          severityNorm: 0.55,
          urgencyNorm: 0.5,
          sensorValue: waterLevelM,
          rateOfChange: riseRateMPerMin,
          summary: `L1 Sensor Fault Isolated (${waterLevelM.toFixed(1)}m physical outlier)`,
          classification: SensorClassification.SENSOR_FAULT,
          classificationReason: 'Single-sample physical outlier isolated; rolling baseline protected.',
          payloadBytes: encodeTextPayload(
            JSON.stringify({ fault: true, outlierM: waterLevelM, baselineM: 1.48 })
          ),
        });
        events.push({
          id: `env-fault-${tick}`,
          tick,
          type: 'FAULT',
          layer: MessageLayer.L1,
          detail: `Sensor outlier (${waterLevelM.toFixed(1)}m) isolated without false L0 trigger`,
        });
      } else if (layer === MessageLayer.L1) {
        messages.push({
          messageId: nextId++,
          deviceId,
          layer: MessageLayer.L1,
          category: PacketCategory.SENSOR_TREND,
          signalType: `flood_trend_dev_${deviceId}`,
          createdAtTick: tick,
          deadlineTick: tick + 140,
          lifetimeTicks: 160,
          severityNorm: 0.62,
          urgencyNorm: 0.65,
          sensorValue: waterLevelM,
          rateOfChange: riseRateMPerMin,
          summary: `L1 Flood Trend Warning · ${waterLevelM.toFixed(2)}m (${riseRateMPerMin >= 0 ? '+' : ''}${riseRateMPerMin.toFixed(2)}m/min)`,
          classification: SensorClassification.TREND_ANOMALY,
          classificationReason: 'Water level exceeded warning threshold; prioritized ahead of L2 backlog.',
          payloadBytes: encodeTextPayload(
            JSON.stringify({ trend: true, waterM: waterLevelM, rise: riseRateMPerMin })
          ),
        });
      } else if (i % 4 === 3) {
        messages.push(
          buildHistoricalBatchMessage({
            messageId: nextId++,
            deviceId,
            createdAtTick: tick,
            recordCount: 16,
            scenario: config.scenario,
          })
        );
      }
    } else {
      // HUMAN_SOS scenario
      let heartRateBpm = 76 + Math.round(Math.sin(i * 0.5) * 4);
      let classification = SensorClassification.NORMAL;
      let layer = MessageLayer.L2;

      if (i === 5 || i === 13) {
        heartRateBpm = 128 + i;
        classification = SensorClassification.TREND_ANOMALY;
        layer = MessageLayer.L1;
      } else if (i === 9 || (isFlash && i === 16)) {
        heartRateBpm = 162;
        classification = SensorClassification.SOS_EVENT;
        layer = MessageLayer.L0;
      }

      readings.push({
        tick,
        timestampMs: tick * config.tickMs,
        deviceId,
        heartRateBpm,
        batteryPct,
        faultInjected: false,
        classification,
        layerTriggered: layer,
        baselineM: 76,
      });

      if (layer === MessageLayer.L0) {
        const msg = buildHumanSosMessage({
          messageId: nextId++,
          deviceId,
          createdAtTick: tick,
          heartRateBpm,
          batteryPct,
          reason: 'Manual distress beacon / vital distress SOS triggered.',
        });
        messages.push(msg);
        events.push({
          id: `env-sos-${tick}`,
          tick,
          type: 'ALERT',
          layer: MessageLayer.L0,
          detail: msg.summary,
        });
      } else if (layer === MessageLayer.L1) {
        messages.push({
          messageId: nextId++,
          deviceId,
          layer: MessageLayer.L1,
          category: PacketCategory.DEVICE_HEALTH,
          signalType: `sos_vitals_dev_${deviceId}`,
          createdAtTick: tick,
          deadlineTick: tick + 150,
          lifetimeTicks: 170,
          severityNorm: 0.65,
          urgencyNorm: 0.6,
          sensorValue: heartRateBpm,
          rateOfChange: 0,
          summary: `L1 Responder Vitals Warning · HR ${heartRateBpm} bpm`,
          classification: SensorClassification.TREND_ANOMALY,
          classificationReason: 'Elevated heart rate telemetry elevated to L1.',
          payloadBytes: encodeTextPayload(
            JSON.stringify({ vitals: true, hr: heartRateBpm, bat: batteryPct })
          ),
        });
      } else if (i % 4 === 3) {
        messages.push(
          buildHistoricalBatchMessage({
            messageId: nextId++,
            deviceId,
            createdAtTick: tick,
            recordCount: 18,
            scenario: config.scenario,
          })
        );
      }
    }
  }

  return { messages, readings, events };
}
