import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildWireFrame,
  decodeCompactL0Payload,
  decodeSosLocationPayload,
  encodeCompactL0Payload,
  encodeSosLocationPayload,
  encodeTextPayload,
  L0_APPLICATION_PAYLOAD_BYTES,
  L2_CHUNK_BYTES,
  PROTOCOL_HEADER_BYTES,
  TRANSPORT_OVERHEAD_BYTES,
  verifyWireFrame,
} from './packet';
import {
  loadExperimentFromStorage,
  saveExperimentToStorage,
  StorageAdapter,
} from './persistence';
import { ReceiverEngine, SenderEngine } from './protocol';
import {
  buildFloodEmergencyMessage,
  buildHistoricalBatchMessage,
  buildHumanSosMessages,
  createDefaultConfig,
  generateEnvironment,
} from './scenarios';
import {
  DEFAULT_SCORING_WEIGHTS,
  selectNextFifo,
  selectNextWindowWise,
} from './schedulers';
import {
  DEFAULT_PROTOTYPE_THRESHOLDS,
  SensorIntelligenceTracker,
} from './sensorIntelligence';
import { DualExperimentEngine } from './simulationEngine';
import { SenderTransport, SimulatedTransport } from './transport';
import {
  DeliveryState,
  MessageLayer,
  PacketCategory,
  QueuedMessageState,
  ReceiverCommandType,
  RetryProfile,
  ScenarioType,
  SchedulerPolicy,
  SensorClassification,
} from './types';

function makeQueued(params: {
  id: number;
  layer: MessageLayer;
  createdAtTick: number;
  severityNorm?: number;
  urgencyNorm?: number;
  lifetimeTicks?: number;
  totalChunks?: number;
  nextChunkIndex?: number;
  signalType?: string;
}): QueuedMessageState {
  const payload =
    params.layer === MessageLayer.L2
      ? new Uint8Array((params.totalChunks ?? 3) * L2_CHUNK_BYTES)
      : new Uint8Array(10);

  return {
    blueprint: {
      messageId: params.id,
      deviceId: 12,
      layer: params.layer,
      category:
        params.layer === MessageLayer.L0
          ? PacketCategory.FLOOD_ALERT
          : params.layer === MessageLayer.L1
          ? PacketCategory.SENSOR_TREND
          : PacketCategory.HISTORICAL_LOG,
      signalType: params.signalType ?? 'sig',
      createdAtTick: params.createdAtTick,
      deadlineTick: params.createdAtTick + 100,
      lifetimeTicks: params.lifetimeTicks ?? 200,
      severityNorm: params.severityNorm ?? 0.5,
      urgencyNorm: params.urgencyNorm ?? 0.5,
      sensorValue: 2.0,
      rateOfChange: 0.1,
      summary: `Msg ${params.id}`,
      classification: SensorClassification.NORMAL_VARIATION,
      classificationReason: 'test',
      payloadBytes: payload,
    },
    state: (params.nextChunkIndex ?? 0) > 0 ? DeliveryState.PARTIAL : DeliveryState.QUEUED,
    totalChunks: params.totalChunks ?? 1,
    ackedChunks: Array.from({ length: params.nextChunkIndex ?? 0 }, (_, i) => i),
    nextChunkIndex: params.nextChunkIndex ?? 0,
    attempts: 0,
    lastScore: 0,
    scoreBreakdown: {
      severity: 0,
      urgency: 0,
      freshness: 1,
      waitingTime: 0,
      hardOverride: params.layer === MessageLayer.L0,
    },
    selectionReason: '',
  };
}

// 1. FIFO creation-order scheduling
test('1. FIFO schedules strictly by creation order', () => {
  const l2Old = makeQueued({ id: 1, layer: MessageLayer.L2, createdAtTick: 5 });
  const l0New = makeQueued({ id: 2, layer: MessageLayer.L0, createdAtTick: 20, severityNorm: 1, urgencyNorm: 1 });
  const decision = selectNextFifo([l0New, l2Old], 30);
  assert.ok(decision);
  assert.equal(decision.selected.blueprint.messageId, 1);
});

// 2. WindowWise priority scheduling (L1 beats L2 by weighted score)
test('2. WindowWise prioritizes higher-scoring L1 over L2', () => {
  const l2 = makeQueued({ id: 1, layer: MessageLayer.L2, createdAtTick: 0, severityNorm: 0.1, urgencyNorm: 0.1 });
  const l1 = makeQueued({ id: 2, layer: MessageLayer.L1, createdAtTick: 10, severityNorm: 0.8, urgencyNorm: 0.7 });
  const decision = selectNextWindowWise([l2, l1], 15, DEFAULT_SCORING_WEIGHTS);
  assert.ok(decision);
  assert.equal(decision.selected.blueprint.messageId, 2);
});

// 3. L0 always taking priority (hard override even over aged L2)
test('3. L0 always takes priority regardless of waiting L2 age', () => {
  const l2VeryOld = makeQueued({
    id: 1,
    layer: MessageLayer.L2,
    createdAtTick: 0,
    severityNorm: 0.9,
    urgencyNorm: 0.9,
  });
  const l0Fresh = makeQueued({
    id: 2,
    layer: MessageLayer.L0,
    createdAtTick: 500,
    severityNorm: 0.5,
    urgencyNorm: 0.5,
  });
  const decision = selectNextWindowWise([l2VeryOld, l0Fresh], 501, DEFAULT_SCORING_WEIGHTS);
  assert.ok(decision);
  assert.equal(decision.selected.blueprint.messageId, 2);
  assert.equal(decision.scoreBreakdown.hardOverride, true);
});

// 4 & 5. L0 preemption between L2 chunks & L2 resuming from last acknowledged chunk
test('4 & 5. L0 preempts L2 between chunks and L2 resumes from last ACKed chunk', () => {
  const config = createDefaultConfig(ScenarioType.FLOOD);
  config.windowMode = 'MANUAL';
  config.packetLossRate = 0;
  config.ackLossRate = 0;
  config.linkBitrateBps = 9600;
  const engine = new DualExperimentEngine(config);

  // Clear auto messages for a clean isolated preemption test
  engine.reset(config);
  engine.openManualWindow();

  // Step until first L2 chunk is ACKed
  for (let i = 0; i < 6; i++) {
    engine.step(1);
  }
  const wwL2Before = engine.windowwise.sender.queue.find(
    (m) => m.blueprint.layer === MessageLayer.L2
  );
  assert.ok(wwL2Before);
  assert.ok(wwL2Before.ackedChunks.length >= 1, 'Expected at least 1 L2 chunk ACKed before emergency');
  const ackedBeforeEmergency = wwL2Before.ackedChunks.length;

  // Inject L0 emergency while L2 still has remaining chunks
  engine.injectFloodEmergency();
  engine.step(6);

  const wwL0 = engine.windowwise.sender.queue.find(
    (m) => m.blueprint.layer === MessageLayer.L0
  );
  assert.equal(wwL0?.state, DeliveryState.DELIVERED, 'WindowWise must deliver L0 immediately between L2 chunks');

  // Step further to let L2 finish resuming from ackedBeforeEmergency
  engine.step(40);
  assert.equal(wwL2Before.state, DeliveryState.DELIVERED);
  assert.ok(
    engine.windowwise.events.some((e) => e.type === 'L2_RESUMPTION'),
    'Expected L2_RESUMPTION event after L0 interruption'
  );
  assert.ok(ackedBeforeEmergency < wwL2Before.totalChunks);
});

// 6. Lost packet triggers retry with new txCounter and eventually succeeds
test('6. Lost packet triggers retry with incremented txCounter', () => {
  const config = createDefaultConfig(ScenarioType.FLOOD);
  config.packetLossRate = 0.4;
  config.ackLossRate = 0;
  config.windowMode = 'MANUAL';
  const engine = new DualExperimentEngine(config);
  engine.openManualWindow();
  engine.step(80);
  assert.ok(engine.windowwise.sender.retries > 0);
  assert.ok(
    engine.windowwise.events.some((e) => e.type === 'PACKET_LOST'),
    'Expected PACKET_LOST event'
  );
});

// 7, 8, 9, 19. Lost ACK, Duplicate packet, Duplicate ACK, No duplicate receiver storage
test('7, 8, 9, 19. Lost ACK causes retry, receiver detects duplicate without double-storage, and re-sends ACK', () => {
  const receiver = new ReceiverEngine();
  let ackCount = 0;
  const oracle = {
    isWindowOpen: () => true,
    nextPacketLossRoll: () => 0.99, // never lose forward packet
    nextAckLossRoll: (idx: number) => (idx === 0 ? 0.0 : 0.99), // lose ONLY the first ACK!
    packetLossRate: 0.0,
    ackLossRate: 0.5,
  };
  const bp = buildFloodEmergencyMessage({
    messageId: 777,
    deviceId: 12,
    createdAtTick: 0,
    waterLevelM: 4.1,
    riseRateMPerMin: 0.7,
  });

  const transport = new SimulatedTransport({
    oracle,
    onPacketDeliveredToReceiver: (pkt, tick) => {
      ackCount++;
      return receiver.receivePacket(pkt, tick, () => bp);
    },
  });

  const sender = new SenderEngine({
    policy: SchedulerPolicy.WINDOWWISE,
    transport,
    onEvent: () => {},
    onCommandAcked: () => {},
  });

  sender.enqueueMessage(bp, 0);

  for (let tick = 0; tick < 30; tick++) {
    transport.stepChannel(tick);
    sender.stepTick({
      nowTick: tick,
      tickMs: 100,
      linkBitrateBps: 9600,
      retryProfile: RetryProfile.EMERGENCY,
      batteryPct: 80,
      weights: DEFAULT_SCORING_WEIGHTS,
    });
  }

  assert.equal(sender.queue[0].state, DeliveryState.DELIVERED);
  assert.equal(ackCount, 2, 'Receiver must send two ACKs (initial + duplicate re-ACK)');
  assert.equal(receiver.duplicateEvents.length, 1, 'Receiver must record duplicate packet event');
  assert.equal(receiver.acceptedMessages.size, 1, 'Receiver must store message only once');
  assert.equal(receiver.acceptedMessages.get(777)?.receivedChunks.length, 1);
  assert.equal(sender.retries, 1);
});

// 10. Expired L1 is not transmitted
test('10. Expired L1 is marked EXPIRED and not transmitted', () => {
  const receiver = new ReceiverEngine();
  const oracle = {
    isWindowOpen: () => false, // Closed while L1 ages out
    nextPacketLossRoll: () => 0.99,
    nextAckLossRoll: () => 0.99,
    packetLossRate: 0,
    ackLossRate: 0,
  };
  const transport = new SimulatedTransport({
    oracle,
    onPacketDeliveredToReceiver: (pkt, tick) => receiver.receivePacket(pkt, tick, () => undefined),
  });
  const sender = new SenderEngine({
    policy: SchedulerPolicy.WINDOWWISE,
    transport,
    onEvent: () => {},
    onCommandAcked: () => {},
  });

  sender.queue.push(makeQueued({ id: 55, layer: MessageLayer.L1, createdAtTick: 0, lifetimeTicks: 10 }));

  for (let tick = 0; tick <= 15; tick++) {
    transport.stepChannel(tick);
    sender.stepTick({
      nowTick: tick,
      tickMs: 100,
      linkBitrateBps: 2400,
      retryProfile: RetryProfile.NORMAL,
      batteryPct: 80,
      weights: DEFAULT_SCORING_WEIGHTS,
    });
  }

  assert.equal(sender.queue[0].state, DeliveryState.EXPIRED);
});

// 11. L1 supersession keeps audit record
test('11. Newer L1 supersedes older unsent L1 for same device and signal with audit log', () => {
  const transport: SenderTransport = {
    transmit: () => {},
    receiveAck: () => null,
    reset: () => {},
  };
  const sender = new SenderEngine({
    policy: SchedulerPolicy.WINDOWWISE,
    transport,
    onEvent: () => {},
    onCommandAcked: () => {},
  });

  const older = makeQueued({ id: 101, layer: MessageLayer.L1, createdAtTick: 0, signalType: 'water_level_trend' }).blueprint;
  const newer = makeQueued({ id: 102, layer: MessageLayer.L1, createdAtTick: 5, signalType: 'water_level_trend' }).blueprint;

  sender.enqueueMessage(older, 0);
  sender.enqueueMessage(newer, 5);

  assert.equal(sender.queue[0].state, DeliveryState.SUPERSEDED);
  assert.equal(sender.queue[0].supersededByMessageId, 102);
  assert.equal(sender.supersededAudit.length, 1);
  assert.equal(sender.queue[1].state, DeliveryState.QUEUED);
});

// 12. SOS location continuation
test('12. SOS with GPS creates compact alert + L0 GPS continuation and tracks full delivery', () => {
  const config = createDefaultConfig(ScenarioType.HUMAN_SOS);
  config.windowMode = 'MANUAL';
  config.packetLossRate = 0;
  config.ackLossRate = 0;
  const engine = new DualExperimentEngine(config);

  engine.injectHumanSos('TRAPPED', true);
  engine.openManualWindow();

  // Deliver only the first L0 SOS packet (alert), not yet the continuation
  engine.step(4);
  const sosMsgs = engine.windowwise.sender.queue.filter(
    (m) => m.blueprint.sos?.incidentId === 'INC-0900'
  );
  assert.equal(sosMsgs.length, 2);
  assert.equal(sosMsgs[0].state, DeliveryState.DELIVERED);
  assert.notEqual(sosMsgs[1].state, DeliveryState.DELIVERED);

  let metricsMid = engine.computeMetrics(engine.windowwise);
  assert.equal(metricsMid.sosFullyDelivered, 0, 'SOS must NOT count as fully delivered until GPS continuation is ACKed');

  // Step more to deliver the L0 GPS continuation
  engine.step(8);
  assert.equal(sosMsgs[1].state, DeliveryState.DELIVERED);
  const metricsEnd = engine.computeMetrics(engine.windowwise);
  assert.equal(metricsEnd.sosFullyDelivered, 1);
});

// 13 & 14. Packet encoding/decoding and exact payload sizes
test('13 & 14. Compact 10-byte L0 payload and wire frame sizes encode and decode accurately', () => {
  const { bytes, overflowed } = encodeCompactL0Payload({
    layer: MessageLayer.L0,
    category: PacketCategory.FLOOD_ALERT,
    severity: 7,
    deviceId: 42,
    messageId: 1234,
    sensorValue: 3.87,
    rateOfChange: 0.45,
    eventTimeOffsetTicks: 260,
  });

  assert.equal(bytes.length, L0_APPLICATION_PAYLOAD_BYTES);
  assert.equal(bytes.length, 10);
  assert.equal(overflowed, false);

  const decoded = decodeCompactL0Payload(bytes);
  assert.equal(decoded.layer, MessageLayer.L0);
  assert.equal(decoded.category, PacketCategory.FLOOD_ALERT);
  assert.equal(decoded.severity, 7);
  assert.equal(decoded.deviceId, 42);
  assert.equal(decoded.messageId, 1234);
  assert.ok(Math.abs(decoded.sensorValue - 3.87) < 0.001);
  assert.ok(Math.abs(decoded.rateOfChange - 0.45) < 0.001);
  assert.equal(decoded.eventTimeOffsetTicks, 260);

  const { rawFrame, sizeBreakdown } = buildWireFrame({
    applicationPayload: bytes,
    chunkIndex: 0,
    totalChunks: 1,
    txCounter: 3,
  });

  assert.equal(sizeBreakdown.applicationPayloadBytes, 10);
  assert.equal(sizeBreakdown.protocolHeaderBytes, PROTOCOL_HEADER_BYTES);
  assert.equal(sizeBreakdown.transportOverheadBytes, TRANSPORT_OVERHEAD_BYTES);
  assert.equal(sizeBreakdown.totalTransmittedBytes, 10 + PROTOCOL_HEADER_BYTES + TRANSPORT_OVERHEAD_BYTES);
  assert.equal(rawFrame.length, sizeBreakdown.totalTransmittedBytes);

  const verified = verifyWireFrame(rawFrame);
  assert.equal(verified.valid, true);
  assert.equal(verified.header?.txCounter, 3);

  // Tamper check
  const tampered = new Uint8Array(rawFrame);
  tampered[12] ^= 0xff;
  assert.equal(verifyWireFrame(tampered).valid, false);

  // SOS location codec round-trip
  const locBytes = encodeSosLocationPayload({
    incidentId: 'INC-0407',
    incidentNum: 407,
    sosSubtype: 'TRAPPED',
    hasGps: true,
    latitude: 12.971612,
    longitude: 77.594562,
    accuracyMeters: 5.4,
    locationTimestampMs: 16000,
    zoneId: 104,
  });
  const decLoc = decodeSosLocationPayload(locBytes);
  assert.equal(decLoc.incidentNum, 407);
  assert.ok(Math.abs(decLoc.latitude - 12.971612) < 0.0001);
  assert.ok(Math.abs(decLoc.longitude - 77.594562) < 0.0001);
});

// 15 & 16. Identical experimental conditions & Seed reproducibility
test('15 & 16. Identical experimental conditions and deterministic seed reproducibility', () => {
  const cfg = createDefaultConfig(ScenarioType.FLOOD);
  cfg.seed = 98765;

  const envA = generateEnvironment(cfg);
  const envB = generateEnvironment(cfg);

  assert.deepEqual(envA.windows, envB.windows);
  assert.deepEqual(envA.packetLossRolls, envB.packetLossRolls);
  assert.deepEqual(envA.ackLossRolls, envB.ackLossRolls);
  assert.equal(envA.messages.length, envB.messages.length);

  const run1 = new DualExperimentEngine(cfg);
  const run2 = new DualExperimentEngine(cfg);

  run1.runToCompletion();
  run2.runToCompletion();

  // Both FIFO & WindowWise got identical message blueprints
  assert.equal(run1.fifo.sender.queue.length, run1.windowwise.sender.queue.length);
  assert.deepEqual(
    run1.fifo.sender.queue.map((m) => m.blueprint.messageId),
    run1.windowwise.sender.queue.map((m) => m.blueprint.messageId)
  );

  // Reproducibility across independent runs with same seed
  assert.deepEqual(
    run1.computeMetrics(run1.windowwise),
    run2.computeMetrics(run2.windowwise)
  );
  assert.deepEqual(
    run1.computeMetrics(run1.fifo),
    run2.computeMetrics(run2.fifo)
  );
});

// 17. Unknown-window isolation
test('17. Sender and scheduler cannot observe hidden window state and behave identically until ACK arrives', () => {
  const bp = buildHistoricalBatchMessage({
    messageId: 300,
    deviceId: 12,
    createdAtTick: 0,
    recordCount: 10,
    scenario: ScenarioType.FLOOD,
  });

  // Two transports with completely different hidden future windows, both closed during ticks 0..10
  const makeEngineWithWindow = (futureOpenTick: number) => {
    const rx = new ReceiverEngine();
    const tr = new SimulatedTransport({
      oracle: {
        isWindowOpen: (t) => t >= futureOpenTick,
        nextPacketLossRoll: () => 0.99,
        nextAckLossRoll: () => 0.99,
        packetLossRate: 0,
        ackLossRate: 0,
      },
      onPacketDeliveredToReceiver: (pkt, t) => rx.receivePacket(pkt, t, () => bp),
    });
    const txLog: number[] = [];
    const sender = new SenderEngine({
      policy: SchedulerPolicy.WINDOWWISE,
      transport: tr,
      onEvent: (ev) => {
        if (ev.type === 'PACKET_SENT') txLog.push(ev.tick);
      },
      onCommandAcked: () => {},
    });
    sender.enqueueMessage(bp, 0);
    for (let t = 0; t <= 12; t++) {
      tr.stepChannel(t);
      sender.stepTick({
        nowTick: t,
        tickMs: 100,
        linkBitrateBps: 2400,
        retryProfile: RetryProfile.NORMAL,
        batteryPct: 80,
        weights: DEFAULT_SCORING_WEIGHTS,
      });
    }
    return txLog;
  };

  const logA = makeEngineWithWindow(20);
  const logB = makeEngineWithWindow(999);
  assert.deepEqual(logA, logB, 'Sender schedule must be identical regardless of hidden future windows');
});

// 18. Persistence after refresh
test('18. Persistence saves and restores pending messages, ACKed IDs, and prevents duplicate storage', () => {
  const mem = new Map<string, string>();
  const storage: StorageAdapter = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => mem.set(k, v),
    removeItem: (k) => mem.delete(k),
  };

  const cfg = createDefaultConfig(ScenarioType.FLOOD);
  cfg.windowMode = 'MANUAL';
  cfg.packetLossRate = 0;
  cfg.ackLossRate = 0;

  const engine = new DualExperimentEngine(cfg);
  engine.openManualWindow();
  engine.step(20);

  const savedOk = saveExperimentToStorage(engine, storage);
  assert.equal(savedOk, true);

  const restored = loadExperimentFromStorage(storage);
  assert.ok(restored);
  assert.equal(restored.currentTick, engine.currentTick);
  assert.equal(
    restored.windowwise.sender.queue.length,
    engine.windowwise.sender.queue.length
  );
  assert.deepEqual(
    restored.windowwise.receiver.getAcceptedUniqueKeys(),
    engine.windowwise.receiver.getAcceptedUniqueKeys()
  );

  // Re-sending an already accepted packet to restored receiver must be flagged duplicate
  const alreadyAccepted = Array.from(restored.windowwise.receiver.acceptedMessages.values())[0];
  assert.ok(alreadyAccepted);
  const msgBp = restored.windowwise.sender.queue.find(
    (q) => q.blueprint.messageId === alreadyAccepted.messageId
  )?.blueprint;
  assert.ok(msgBp);

  const { rawFrame, sizeBreakdown } = buildWireFrame({
    applicationPayload: msgBp.payloadBytes.slice(0, msgBp.layer === MessageLayer.L2 ? 64 : msgBp.payloadBytes.length),
    chunkIndex: 0,
    totalChunks: restored.windowwise.sender.queue.find((q) => q.blueprint.messageId === alreadyAccepted.messageId)!.totalChunks,
    txCounter: 999,
  });

  restored.windowwise.receiver.receivePacket(
    {
      version: 1,
      deviceId: msgBp.deviceId,
      messageId: msgBp.messageId,
      layer: msgBp.layer,
      category: msgBp.category,
      chunkIndex: 0,
      totalChunks: 1,
      txCounter: 999,
      sentAtTick: restored.currentTick,
      arrivalTick: restored.currentTick,
      overflowFlag: false,
      isSosLocationContinuation: false,
      applicationPayload: encodeTextPayload('dup'),
      rawFrame,
      sizeBreakdown,
      summary: msgBp.summary,
      selectionScore: 1,
      selectionReason: 'dup test',
    },
    restored.currentTick,
    () => msgBp
  );

  assert.ok(restored.windowwise.receiver.duplicateEvents.length >= 1);
});

// 20. Correct delivery metrics & NEVER when no L0 delivered
test('20. Metrics accurately compute NEVER when no L0 delivered and real values when delivered', () => {
  const cfg = createDefaultConfig(ScenarioType.FLOOD);
  cfg.windowMode = 'MANUAL'; // Never open any window
  const engine = new DualExperimentEngine(cfg);
  engine.runToCompletion();

  const metricsNever = engine.computeMetrics(engine.windowwise);
  assert.equal(metricsNever.timeToFirstCriticalMs, null);
  assert.equal(metricsNever.criticalDeliveredBeforeDeadline, 0);
  assert.equal(metricsNever.usefulBytesDelivered, 0);

  // Now run with default seeded windows
  const cfg2 = createDefaultConfig(ScenarioType.FLOOD);
  const engine2 = new DualExperimentEngine(cfg2);
  engine2.runToCompletion();
  const wwMetrics = engine2.computeMetrics(engine2.windowwise);
  assert.ok(wwMetrics.timeToFirstCriticalMs !== null);
  assert.ok(wwMetrics.usefulBytesDelivered > 0);
  assert.ok(wwMetrics.totalBytesTransmitted >= wwMetrics.usefulBytesDelivered);
  assert.ok(wwMetrics.estimatedEnergyMj > 0);
});

// Bonus: Sensor intelligence frozen baseline & impossible spike fault isolation + piggybacked commands
test('Sensor intelligence freezes baseline at Watch and isolates impossible spikes; piggybacked commands execute', () => {
  const tracker = new SensorIntelligenceTracker(DEFAULT_PROTOTYPE_THRESHOLDS);
  tracker.evaluateReading(1.4, 0, 100);
  tracker.evaluateReading(1.5, 20, 100);
  // Impossible spike
  const spike = tracker.evaluateReading(6.5, 40, 100);
  assert.equal(spike.classification, SensorClassification.IMPOSSIBLE_SENSOR_SPIKE);
  assert.notEqual(spike.layer, MessageLayer.L0);

  // Cross Watch level gradually over 300s (3000 ticks -> +0.16 m/min) -> freezes baseline
  const watch = tracker.evaluateReading(2.3, 3020, 100);
  assert.equal(watch.baselineFrozen, true);
  assert.equal(watch.classification, SensorClassification.GRADUAL_DETERIORATION);

  // Piggybacked command delivery
  const cfg = createDefaultConfig(ScenarioType.FLOOD);
  cfg.windowMode = 'MANUAL';
  cfg.packetLossRate = 0;
  cfg.ackLossRate = 0;
  const eng = new DualExperimentEngine(cfg);
  eng.issueReceiverCommand(ReceiverCommandType.CHANGE_THRESHOLD, '3.2');
  eng.openManualWindow();
  eng.step(20);
  assert.equal(eng.windowwise.sender.activeThresholdOverride, 3.2);
  assert.ok(eng.windowwise.receiver.issuedCommands[0].acknowledgedAtTick !== undefined);
});

// Dataset presets, live sample injection, and graph point/window manipulation
test('Dataset presets, live sample injection, graph point manipulation, and custom windows operate deterministically', () => {
  const gradCfg = createDefaultConfig(ScenarioType.FLOOD);
  gradCfg.datasetPreset = 'GRADUAL_RISE';
  const gradEngine = new DualExperimentEngine(gradCfg);
  const seriesInitial = gradEngine.getDatasetMonitorSeries();
  assert.ok(seriesInitial.length >= 25);
  assert.equal(seriesInitial[0].observed, true);
  assert.equal(seriesInitial[seriesInitial.length - 1].observed, false);

  // Manipulate a future dataset point at tick 180 to cross Danger threshold (3.7m)
  gradEngine.manipulateDatasetPoint(180, 3.7, false);
  const editedReading = gradEngine.environment.readings.find((r) => r.tick === 180);
  assert.equal(editedReading?.waterLevelM, 3.7);
  assert.equal(editedReading?.layerTriggered, MessageLayer.L0);

  // Advance and inject a live impossible spike at current tick (should isolate to L1, NOT L0)
  gradEngine.step(50);
  const countBeforeSpike = gradEngine.windowwise.sender.queue.length;
  gradEngine.applyLiveSensorSample(9.8, true);
  assert.equal(gradEngine.windowwise.sender.queue.length, countBeforeSpike + 1);
  const lastAdded = gradEngine.windowwise.sender.queue[gradEngine.windowwise.sender.queue.length - 1];
  assert.equal(lastAdded.blueprint.classification, SensorClassification.IMPOSSIBLE_SENSOR_SPIKE);
  assert.notEqual(lastAdded.blueprint.layer, MessageLayer.L0);

  // Custom window add/remove preserves currentTick
  const prevTick = gradEngine.currentTick;
  const winCountBefore = gradEngine.environment.windows.length;
  gradEngine.addCustomWindow(15, 3);
  assert.equal(gradEngine.environment.windows.length, winCountBefore + 1);
  assert.equal(gradEngine.currentTick, prevTick);
  const addedWin = gradEngine.environment.windows.find((w) => w.id.startsWith('USR-'));
  assert.ok(addedWin);
  gradEngine.removeWindow(addedWin!.id);
  assert.equal(gradEngine.environment.windows.length, winCountBefore);
});

