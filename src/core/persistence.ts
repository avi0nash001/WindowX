import { DualExperimentEngine, PolicySimulationSide } from './simulationEngine';
import {
  AcceptedMessageRecord,
  AckHistoryEntry,
  DuplicatePacketEvent,
  GeneratedMessageBlueprint,
  NetworkWindow,
  QueuedMessageState,
  ReceiverCommand,
  RejectedPacketEvent,
  SensorReading,
  SimulationConfig,
  SupersededAuditEntry,
  TimelineEvent,
} from './types';

export const STORAGE_KEY = 'windowwise_phase1_snapshot_v2';

interface SerializedBlueprint extends Omit<GeneratedMessageBlueprint, 'payloadBytes'> {
  payloadBytes: number[];
}

interface SerializedQueuedState extends Omit<QueuedMessageState, 'blueprint'> {
  blueprint: SerializedBlueprint;
}

interface SerializedSideSnapshot {
  queue: SerializedQueuedState[];
  supersededAudit: SupersededAuditEntry[];
  txCounterSeq: number;
  totalBytesTransmitted: number;
  retries: number;
  activeTxTicks: number;
  activeRxWaitTicks: number;
  idleTicks: number;
  receivedCommands: ReceiverCommand[];
  lastSelectedMessageId: number | null;
  activeThresholdOverride: number | null;
  events: TimelineEvent[];
  acceptedKeys: string[];
  acceptedMessages: AcceptedMessageRecord[];
  duplicateEvents: DuplicatePacketEvent[];
  rejectedPackets: RejectedPacketEvent[];
  ackHistory: AckHistoryEntry[];
  issuedCommands: ReceiverCommand[];
}

export interface PersistedExperimentSnapshot {
  version: 1;
  savedAtIso: string;
  config: SimulationConfig;
  currentTick: number;
  manualWindows: NetworkWindow[];
  customWindows?: NetworkWindow[];
  customReadings?: SensorReading[];
  injectedMessages: SerializedBlueprint[];
  envEvents: TimelineEvent[];
  fifo: SerializedSideSnapshot;
  windowwise: SerializedSideSnapshot;
}

function serializeBlueprint(bp: GeneratedMessageBlueprint): SerializedBlueprint {
  return {
    ...bp,
    payloadBytes: Array.from(bp.payloadBytes),
  };
}

function deserializeBlueprint(bp: SerializedBlueprint): GeneratedMessageBlueprint {
  return {
    ...bp,
    payloadBytes: new Uint8Array(bp.payloadBytes),
  };
}

function serializeSide(side: PolicySimulationSide): SerializedSideSnapshot {
  return {
    queue: side.sender.queue.map((q) => ({
      ...q,
      blueprint: serializeBlueprint(q.blueprint),
    })),
    supersededAudit: side.sender.supersededAudit,
    txCounterSeq: side.sender.txCounterSeq,
    totalBytesTransmitted: side.sender.totalBytesTransmitted,
    retries: side.sender.retries,
    activeTxTicks: side.sender.activeTxTicks,
    activeRxWaitTicks: side.sender.activeRxWaitTicks,
    idleTicks: side.sender.idleTicks,
    receivedCommands: side.sender.receivedCommands,
    lastSelectedMessageId: side.sender.lastSelectedMessageId,
    activeThresholdOverride: side.sender.activeThresholdOverride,
    events: side.events,
    acceptedKeys: side.receiver.getAcceptedUniqueKeys(),
    acceptedMessages: Array.from(side.receiver.acceptedMessages.values()),
    duplicateEvents: side.receiver.duplicateEvents,
    rejectedPackets: side.receiver.rejectedPackets,
    ackHistory: side.receiver.ackHistory,
    issuedCommands: side.receiver.issuedCommands,
  };
}

function restoreSide(side: PolicySimulationSide, snap: SerializedSideSnapshot): void {
  side.sender.queue = snap.queue.map((q) => ({
    ...q,
    blueprint: deserializeBlueprint(q.blueprint),
  }));
  side.sender.supersededAudit = snap.supersededAudit ?? [];
  side.sender.txCounterSeq = snap.txCounterSeq ?? 0;
  side.sender.totalBytesTransmitted = snap.totalBytesTransmitted ?? 0;
  side.sender.retries = snap.retries ?? 0;
  side.sender.activeTxTicks = snap.activeTxTicks ?? 0;
  side.sender.activeRxWaitTicks = snap.activeRxWaitTicks ?? 0;
  side.sender.idleTicks = snap.idleTicks ?? 0;
  side.sender.receivedCommands = snap.receivedCommands ?? [];
  side.sender.lastSelectedMessageId = snap.lastSelectedMessageId ?? null;
  side.sender.activeThresholdOverride = snap.activeThresholdOverride ?? null;
  side.events.splice(0, side.events.length, ...(snap.events ?? []));

  // Restore receiver accepted identifiers to prevent duplicate storage after refresh
  const keySet = new Set<string>(snap.acceptedKeys ?? []);
  (side.receiver as unknown as { acceptedChunkKeys: Set<string> }).acceptedChunkKeys = keySet;
  side.receiver.acceptedMessages = new Map(
    (snap.acceptedMessages ?? []).map((m) => [m.messageId, m])
  );
  side.receiver.duplicateEvents = snap.duplicateEvents ?? [];
  side.receiver.rejectedPackets = snap.rejectedPackets ?? [];
  side.receiver.ackHistory = snap.ackHistory ?? [];
  side.receiver.issuedCommands = snap.issuedCommands ?? [];
}

export function serializeEngineSnapshot(engine: DualExperimentEngine): PersistedExperimentSnapshot {
  return {
    version: 1,
    savedAtIso: new Date().toISOString(),
    config: engine.config,
    currentTick: engine.currentTick,
    manualWindows: engine.manualWindows,
    customWindows: engine.customWindows ?? undefined,
    customReadings: engine.customReadings ?? undefined,
    injectedMessages: engine.injectedMessages.map(serializeBlueprint),
    envEvents: engine.envEvents,
    fifo: serializeSide(engine.fifo),
    windowwise: serializeSide(engine.windowwise),
  };
}

export function restoreEngineFromSnapshot(snap: PersistedExperimentSnapshot): DualExperimentEngine {
  const engine = new DualExperimentEngine(snap.config);
  if (snap.customWindows) {
    engine.customWindows = snap.customWindows;
    engine.environment.windows = snap.customWindows;
  }
  if (snap.customReadings) {
    engine.customReadings = snap.customReadings;
    engine.environment.readings = snap.customReadings;
  }
  engine.currentTick = snap.currentTick;
  engine.manualWindows = snap.manualWindows ?? [];
  engine.injectedMessages = (snap.injectedMessages ?? []).map(deserializeBlueprint);
  engine.envEvents = snap.envEvents ?? [];

  // Re-index all blueprints
  const map = (engine as unknown as { blueprintById: Map<number, GeneratedMessageBlueprint> }).blueprintById;
  for (const msg of engine.environment.messages) {
    map.set(msg.messageId, msg);
  }
  for (const msg of engine.injectedMessages) {
    map.set(msg.messageId, msg);
  }

  restoreSide(engine.fifo, snap.fifo);
  restoreSide(engine.windowwise, snap.windowwise);
  return engine;
}

export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function saveExperimentToStorage(
  engine: DualExperimentEngine,
  storage: StorageAdapter | undefined = typeof window !== 'undefined' ? window.localStorage : undefined
): boolean {
  if (!storage) return false;
  try {
    const payload = JSON.stringify(serializeEngineSnapshot(engine));
    storage.setItem(STORAGE_KEY, payload);
    return true;
  } catch {
    return false;
  }
}

export function loadExperimentFromStorage(
  storage: StorageAdapter | undefined = typeof window !== 'undefined' ? window.localStorage : undefined
): DualExperimentEngine | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedExperimentSnapshot;
    if (!parsed || parsed.version !== 1 || !parsed.config) return null;
    return restoreEngineFromSnapshot(parsed);
  } catch {
    return null;
  }
}

export function clearExperimentStorage(
  storage: StorageAdapter | undefined = typeof window !== 'undefined' ? window.localStorage : undefined
): void {
  try {
    storage?.removeItem(STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}
