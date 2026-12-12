import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculatePacketSizeBreakdown,
  chunkPayloadBytes,
  decodeTextPayload,
  encodeTextPayload,
} from './packet';
import {
  restoreEngineFromSnapshot,
  serializeEngineSnapshot,
} from './persistence';
import {
  buildFloodEmergencyMessage,
  buildHistoricalBatchMessage,
  buildHumanSosMessage,
  createDefaultConfig,
  PHASE1_PRESETS,
} from './scenarios';
import { DualExperimentEngine } from './simulationEngine';
import {
  DeliveryState,
  MessageLayer,
  RetryProfile,
  ScenarioType,
} from './types';

test('packet encoding, chunking, and byte accounting work accurately', () => {
  const payload = encodeTextPayload('A'.repeat(210));
  const chunks = chunkPayloadBytes(payload, 96);
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].length, 96);
  assert.equal(chunks[2].length, 18);

  const breakdown = calculatePacketSizeBreakdown(chunks[0].length);
  assert.equal(breakdown.applicationPayloadBytes, 96);
  assert.equal(breakdown.protocolHeaderBytes, 12);
  assert.equal(breakdown.transportOverheadBytes, 8);
  assert.equal(breakdown.totalTransmittedBytes, 116);

  assert.equal(decodeTextPayload(encodeTextPayload('Flood sensor OK')), 'Flood sensor OK');
});

test('compact binary L0 flood and SOS payloads decode cleanly', () => {
  const floodMsg = buildFloodEmergencyMessage({
    messageId: 1,
    deviceId: 104,
    createdAtTick: 10,
    waterLevelM: 3.72,
    riseRateMPerMin: 0.45,
    reason: 'Danger',
  });
  assert.equal(floodMsg.payloadBytes.length, 10);
  assert.match(decodeTextPayload(floodMsg.payloadBytes), /3\.72m/);

  const sosMsg = buildHumanSosMessage({
    messageId: 2,
    deviceId: 104,
    createdAtTick: 12,
    heartRateBpm: 164,
    batteryPct: 48,
    reason: 'SOS',
  });
  assert.equal(sosMsg.payloadBytes.length, 10);
  assert.match(decodeTextPayload(sosMsg.payloadBytes), /164bpm/);
});

test('Phase 1 WindowWise outperforms FIFO for L0 emergency delivery under backlog', () => {
  const cfg = createDefaultConfig(ScenarioType.FLOOD);
  cfg.packetLossRate = 0.08;
  cfg.ackLossRate = 0.05;
  cfg.linkBitrateBps = 2400;
  cfg.minWindowSec = 1;
  cfg.maxWindowSec = 2;
  cfg.durationTicks = 320;

  const engine = new DualExperimentEngine(cfg, 'FLASH_FLOOD');
  engine.runToCompletion();

  const fifoMetrics = engine.computeMetrics(engine.fifo);
  const wwMetrics = engine.computeMetrics(engine.windowwise);

  assert.ok(wwMetrics.l0Total >= 1);
  assert.equal(wwMetrics.l0Delivered, wwMetrics.l0Total);
  assert.ok(
    wwMetrics.l0MeanLatencyTicks !== null &&
      (fifoMetrics.l0MeanLatencyTicks === null ||
        wwMetrics.l0MeanLatencyTicks <= fifoMetrics.l0MeanLatencyTicks)
  );
  assert.ok(wwMetrics.l0DeliveryRatePct >= fifoMetrics.l0DeliveryRatePct);
});

test('Phase 1 Human SOS preset preserves fairness and identical inputs', () => {
  const preset = PHASE1_PRESETS.find((p) => p.id === 'CRITICAL_SOS');
  assert.ok(preset);
  const cfg = {
    ...createDefaultConfig(ScenarioType.HUMAN_SOS),
    ...preset.patch,
  };
  const engine = new DualExperimentEngine(cfg, 'CRITICAL_SOS');
  engine.runToCompletion();

  assert.equal(engine.fifo.sender.queue.length, engine.windowwise.sender.queue.length);
  const wwMetrics = engine.computeMetrics(engine.windowwise);
  const fifoMetrics = engine.computeMetrics(engine.fifo);
  assert.ok(wwMetrics.l0DeliveryRatePct >= fifoMetrics.l0DeliveryRatePct);
});

test('WindowWise supersedes older unstarted L2/L1 updates with the same signalType', () => {
  const cfg = createDefaultConfig(ScenarioType.FLOOD);
  cfg.windowMode = 'MANUAL';
  const engine = new DualExperimentEngine(cfg);
  engine.fifo.sender.queue = [];
  engine.windowwise.sender.queue = [];

  const first = buildHistoricalBatchMessage({
    messageId: 501,
    deviceId: 12,
    createdAtTick: 1,
    recordCount: 12,
    scenario: ScenarioType.FLOOD,
  });
  const second = buildHistoricalBatchMessage({
    messageId: 502,
    deviceId: 12,
    createdAtTick: 2,
    recordCount: 14,
    scenario: ScenarioType.FLOOD,
  });

  engine.enqueueCustomMessage(first, 1);
  engine.enqueueCustomMessage(second, 2);

  const wwFirst = engine.windowwise.sender.queue.find((q) => q.blueprint.messageId === 501);
  const fifoFirst = engine.fifo.sender.queue.find((q) => q.blueprint.messageId === 501);
  assert.equal(wwFirst?.state, DeliveryState.SUPERSEDED);
  assert.equal(fifoFirst?.state, DeliveryState.QUEUED);
});

test('Manual connectivity window opens and closes cleanly', () => {
  const cfg = createDefaultConfig(ScenarioType.FLOOD);
  cfg.windowMode = 'MANUAL';
  cfg.retryProfile = RetryProfile.EMERGENCY;
  const engine = new DualExperimentEngine(cfg);

  assert.equal(engine.isWindowOpenAt(0), false);
  engine.openManualWindow();
  assert.equal(engine.isWindowOpenAt(0), true);
  engine.step(8);
  engine.closeManualWindow();
  assert.equal(engine.isWindowOpenAt(8), false);
});

test('Engine deterministic replay and snapshot serialization match identically', () => {
  const cfg = createDefaultConfig(ScenarioType.FLOOD);
  const a = new DualExperimentEngine(cfg);
  a.step(90);
  const snapshot = serializeEngineSnapshot(a);
  const restored = restoreEngineFromSnapshot(snapshot);

  a.step(60);
  restored.step(60);

  assert.deepEqual(a.computeMetrics(a.windowwise), restored.computeMetrics(restored.windowwise));
  assert.deepEqual(a.computeMetrics(a.fifo), restored.computeMetrics(restored.fifo));
});
