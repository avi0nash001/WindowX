import { chunkPayloadBytes } from './packet';
import { DualExperimentEngine, PolicySimulationSide } from './simulationEngine';
import {
  AcceptedMessageRecord,
  AckEvent,
  EnvironmentEvent,
  GeneratedMessageBlueprint,
  PacketFrame,
  QueuedMessage,
  SensorReading,
  SideEvent,
  SimulationConfig,
  WindowSlot,
} from './types';

function bytesToBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

function base64ToBytes(b64: string): Uint8Array {
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

interface SerializedBlueprint extends Omit<GeneratedMessageBlueprint, 'payloadBytes'> {
  payloadBase64: string;
}

interface SerializedPacketFrame extends Omit<PacketFrame, 'payloadChunk'> {
  payloadChunkBase64: string;
}

interface SerializedSide {
  policy: PolicySimulationSide['policy'];
  queue: Array<
    Omit<QueuedMessage, 'blueprint'> & {
      blueprint: SerializedBlueprint;
    }
  >;
  inFlight: { packet: SerializedPacketFrame; sentAtTick: number } | null;
  retries: number;
  totalBytesTransmitted: number;
  acceptedMessages: Array<[number, AcceptedMessageRecord]>;
  duplicateEvents: PolicySimulationSide['receiver']['duplicateEvents'];
  ackHistory: AckEvent[];
  events: SideEvent[];
  lastPacket: SerializedPacketFrame | null;
  txCounterSeq: number;
  busyUntilTick: number;
}

export interface PersistedExperimentSnapshot {
  config: SimulationConfig;
  currentTick: number;
  manualActiveWindow: WindowSlot | null;
  seededWindows: WindowSlot[];
  manualWindowsHistory: WindowSlot[];
  injectedMessages: SerializedBlueprint[];
  envEvents: EnvironmentEvent[];
  environmentMessages: SerializedBlueprint[];
  environmentReadings: SensorReading[];
  fifo: SerializedSide;
  windowwise: SerializedSide;
}

function serializeBlueprint(bp: GeneratedMessageBlueprint): SerializedBlueprint {
  const { payloadBytes, ...rest } = bp;
  return {
    ...rest,
    payloadBase64: bytesToBase64(payloadBytes),
  };
}

function restoreBlueprint(s: SerializedBlueprint): GeneratedMessageBlueprint {
  const { payloadBase64, ...rest } = s;
  return {
    ...rest,
    payloadBytes: base64ToBytes(payloadBase64),
  };
}

function serializePacket(p: PacketFrame): SerializedPacketFrame {
  const { payloadChunk, ...rest } = p;
  return {
    ...rest,
    payloadChunkBase64: bytesToBase64(payloadChunk),
  };
}

function restorePacket(s: SerializedPacketFrame): PacketFrame {
  const { payloadChunkBase64, ...rest } = s;
  return {
    ...rest,
    payloadChunk: base64ToBytes(payloadChunkBase64),
  };
}

function serializeSide(side: PolicySimulationSide): SerializedSide {
  return {
    policy: side.policy,
    queue: side.sender.queue.map((q) => ({
      ...q,
      ackedChunks: [...q.ackedChunks],
      sentChunksPendingAck: [...q.sentChunksPendingAck],
      scoreBreakdown: q.scoreBreakdown ? { ...q.scoreBreakdown } : null,
      blueprint: serializeBlueprint(q.blueprint),
    })),
    inFlight: side.sender.inFlight
      ? {
          packet: serializePacket(side.sender.inFlight.packet),
          sentAtTick: side.sender.inFlight.sentAtTick,
        }
      : null,
    retries: side.sender.retries,
    totalBytesTransmitted: side.sender.totalBytesTransmitted,
    acceptedMessages: Array.from(side.receiver.acceptedMessages.entries()).map(([id, rec]) => [
      id,
      { ...rec, receivedChunks: [...rec.receivedChunks] },
    ]),
    duplicateEvents: side.receiver.duplicateEvents.map((d) => ({ ...d })),
    ackHistory: side.receiver.ackHistory.map((a) => ({ ...a })),
    events: side.events.map((e) => ({ ...e })),
    lastPacket: side.lastPacket ? serializePacket(side.lastPacket) : null,
    txCounterSeq: side.txCounterSeq,
    busyUntilTick: side.busyUntilTick,
  };
}

function restoreSide(s: SerializedSide, target: PolicySimulationSide): void {
  target.policy = s.policy;
  target.sender.queue = s.queue.map((q) => ({
    ...q,
    ackedChunks: [...q.ackedChunks],
    sentChunksPendingAck: [...q.sentChunksPendingAck],
    scoreBreakdown: q.scoreBreakdown ? { ...q.scoreBreakdown } : null,
    blueprint: restoreBlueprint(q.blueprint),
  }));
  target.sender.inFlight = s.inFlight
    ? {
        packet: restorePacket(s.inFlight.packet),
        sentAtTick: s.inFlight.sentAtTick,
      }
    : null;
  target.sender.retries = s.retries;
  target.sender.totalBytesTransmitted = s.totalBytesTransmitted;
  target.receiver.acceptedMessages = new Map(
    s.acceptedMessages.map(([id, rec]) => [
      id,
      { ...rec, receivedChunks: [...rec.receivedChunks] },
    ])
  );
  target.receiver.duplicateEvents = s.duplicateEvents.map((d) => ({ ...d }));
  target.receiver.ackHistory = s.ackHistory.map((a) => ({ ...a }));
  target.events = s.events.map((e) => ({ ...e }));
  target.lastPacket = s.lastPacket ? restorePacket(s.lastPacket) : null;
  target.txCounterSeq = s.txCounterSeq;
  target.busyUntilTick = s.busyUntilTick;
  target.rawChunksByMessageId.clear();
  for (const q of target.sender.queue) {
    target.rawChunksByMessageId.set(
      q.blueprint.messageId,
      chunkPayloadBytes(q.blueprint.payloadBytes)
    );
  }
}

export function serializeEngineSnapshot(
  engine: DualExperimentEngine
): PersistedExperimentSnapshot {
  return {
    config: engine.config,
    currentTick: engine.currentTick,
    manualActiveWindow: engine.manualActiveWindow,
    seededWindows: engine.seededWindows,
    manualWindowsHistory: engine.manualWindowsHistory,
    injectedMessages: engine.injectedMessages.map(serializeBlueprint),
    envEvents: engine.envEvents,
    environmentMessages: engine.environment.messages.map(serializeBlueprint),
    environmentReadings: engine.environment.readings,
    fifo: serializeSide(engine.fifo),
    windowwise: serializeSide(engine.windowwise),
  };
}

export function restoreEngineFromSnapshot(
  snapshot: PersistedExperimentSnapshot
): DualExperimentEngine {
  const engine = new DualExperimentEngine(snapshot.config);
  engine.currentTick = snapshot.currentTick;
  engine.manualActiveWindow = snapshot.manualActiveWindow;
  engine.seededWindows = snapshot.seededWindows;
  engine.manualWindowsHistory = snapshot.manualWindowsHistory;
  engine.injectedMessages = snapshot.injectedMessages.map(restoreBlueprint);
  engine.envEvents = snapshot.envEvents;
  engine.environment = {
    messages: snapshot.environmentMessages.map(restoreBlueprint),
    readings: snapshot.environmentReadings,
  };
  restoreSide(snapshot.fifo, engine.fifo);
  restoreSide(snapshot.windowwise, engine.windowwise);
  return engine;
}
