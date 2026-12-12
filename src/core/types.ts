export enum MessageLayer {
  L0 = 'L0',
  L1 = 'L1',
  L2 = 'L2',
}

export enum ScenarioType {
  FLOOD = 'FLOOD',
  HUMAN_SOS = 'HUMAN_SOS',
}

export type DatasetPresetId =
  | 'STANDARD_STORM'
  | 'GRADUAL_RISE'
  | 'MULTI_SPIKE'
  | 'HEAVY_BACKLOG'
  | 'MICRO_WINDOWS';

export enum RetryProfile {
  EMERGENCY = 'EMERGENCY',   // ~500 ms
  NORMAL = 'NORMAL',         // ~900 ms
  LOW_BATTERY = 'LOW_BATTERY', // ~2000 ms
  ADAPTIVE = 'ADAPTIVE',     // Switches based on L0 presence & battery
}

export enum SchedulerPolicy {
  FIFO = 'FIFO',
  WINDOWWISE = 'WINDOWWISE',
}

export enum PacketCategory {
  FLOOD_ALERT = 0,
  HUMAN_SOS = 1,
  SOS_LOCATION = 2,
  SENSOR_TREND = 3,
  SENSOR_FAULT = 4,
  HISTORICAL_LOG = 5,
  DEVICE_METADATA = 6,
}

export enum SensorClassification {
  NORMAL_VARIATION = 'NORMAL_VARIATION',
  GRADUAL_DETERIORATION = 'GRADUAL_DETERIORATION',
  RAPID_DETERIORATION = 'RAPID_DETERIORATION',
  CONFIRMED_THRESHOLD_CROSSING = 'CONFIRMED_THRESHOLD_CROSSING',
  IMPOSSIBLE_SENSOR_SPIKE = 'IMPOSSIBLE_SENSOR_SPIKE',
  HUMAN_SOS_DIRECT = 'HUMAN_SOS_DIRECT',
}

export enum DeliveryState {
  QUEUED = 'QUEUED',
  IN_FLIGHT = 'IN_FLIGHT',
  PARTIAL = 'PARTIAL',
  DELIVERED = 'DELIVERED',
  EXPIRED = 'EXPIRED',
  SUPERSEDED = 'SUPERSEDED',
}

export enum ReceiverCommandType {
  SEND_HISTORICAL = 'SEND_HISTORICAL',
  CHANGE_THRESHOLD = 'CHANGE_THRESHOLD',
  REQUEST_RECORD = 'REQUEST_RECORD',
}

export interface ReceiverCommand {
  commandId: string;
  type: ReceiverCommandType;
  parameter: string;
  issuedAtTick: number;
  acknowledgedAtTick?: number;
}

export interface ScoringWeights {
  severity: number;    // default 0.40
  urgency: number;     // default 0.25
  freshness: number;   // default 0.20
  waitingTime: number; // default 0.15
}

export interface PrototypeThresholds {
  watchWaterLevelM: number;     // e.g. 2.2 m (prototype value, not official standard)
  dangerWaterLevelM: number;    // e.g. 3.5 m (prototype value, not official standard)
  gradualRiseRateMPerMin: number; // e.g. 0.08 m/min
  rapidRiseRateMPerMin: number;   // e.g. 0.35 m/min
  impossibleSpikeDeltaM: number;  // e.g. 2.5 m single-reading jump
}

export interface NetworkWindow {
  id: string;
  startTick: number;
  endTick: number; // exclusive
}

export interface SimulationConfig {
  scenario: ScenarioType;
  seed: number;
  durationTicks: number;          // e.g. 600 ticks = 60 seconds (at 100 ms/tick)
  tickMs: number;                 // 100 ms fixed
  packetLossRate: number;         // 0.0 - 0.5
  ackLossRate: number;            // 0.0 - 0.5
  linkBitrateBps: number;         // e.g. 2400 bps (realistic constrained link)
  retryProfile: RetryProfile;
  customAckTimeoutMs?: number;    // overrides if set explicitly
  windowMode: 'AUTO_SEEDED' | 'MANUAL';
  minWindowSec: number;           // 1 to 10 s
  maxWindowSec: number;           // 1 to 10 s
  initialBatteryPct: number;      // e.g. 85%
  datasetPreset?: DatasetPresetId;
  weights: ScoringWeights;
  thresholds: PrototypeThresholds;
}

export interface SosMetadata {
  incidentId: string;
  incidentNum: number;
  sosSubtype: 'MEDICAL' | 'TRAPPED' | 'LOST' | 'DANGER';
  hasGps: boolean;
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  locationTimestampMs?: number;
  zoneId: number;
  isLocationContinuation?: boolean;
  parentMessageId?: number;
}

export interface SensorReading {
  tick: number;
  timestampMs: number;
  deviceId: number;
  waterLevelM?: number;
  riseRateMPerMin?: number;
  rainfallMmHr?: number;
  batteryPct: number;
  faultInjected?: boolean;
  classification?: SensorClassification;
  layerTriggered?: MessageLayer;
  baselineM?: number;
}

export interface GeneratedMessageBlueprint {
  messageId: number;
  deviceId: number;
  layer: MessageLayer;
  category: PacketCategory;
  signalType: string; // e.g., 'water_level', 'sos_alert', 'sos_location', 'history_batch'
  createdAtTick: number;
  deadlineTick: number;
  lifetimeTicks: number;
  severityNorm: number; // 0..1
  urgencyNorm: number;  // 0..1
  sensorValue: number;
  rateOfChange: number;
  summary: string;
  classification: SensorClassification;
  classificationReason: string;
  payloadBytes: Uint8Array;
  sos?: SosMetadata;
  metadata?: {
    ipAddress?: string;
    macAddressAvailable?: boolean;
    macAddress?: string;
    note?: string;
  };
}

export interface GeneratedEnvironment {
  config: SimulationConfig;
  windows: NetworkWindow[];
  readings: SensorReading[];
  messages: GeneratedMessageBlueprint[];
  // Pre-rolled loss sequence keyed by global attempt index per policy simulation
  // Both policies receive identical roll arrays for identical attempt indices & ticks
  packetLossRolls: number[];
  ackLossRolls: number[];
}

export interface QueuedMessageState {
  blueprint: GeneratedMessageBlueprint;
  state: DeliveryState;
  totalChunks: number;
  ackedChunks: number[];         // sorted unique chunk indices acknowledged
  nextChunkIndex: number;        // next unacknowledged chunk index to transmit
  attempts: number;
  lastScore: number;
  scoreBreakdown: {
    severity: number;
    urgency: number;
    freshness: number;
    waitingTime: number;
    hardOverride: boolean;
  };
  selectionReason: string;
  deliveredAtTick?: number;
  supersededByMessageId?: number;
  expiredAtTick?: number;
}

export interface PacketSizeBreakdown {
  applicationPayloadBytes: number;
  protocolHeaderBytes: number;
  authOverheadBytes: number;
  transportOverheadBytes: number;
  totalTransmittedBytes: number;
}

export interface WirePacket {
  version: number;
  deviceId: number;
  messageId: number;
  layer: MessageLayer;
  category: PacketCategory;
  chunkIndex: number;
  totalChunks: number;
  txCounter: number;
  sentAtTick: number;
  arrivalTick: number;
  overflowFlag: boolean;
  isSosLocationContinuation: boolean;
  applicationPayload: Uint8Array;
  rawFrame: Uint8Array;
  sizeBreakdown: PacketSizeBreakdown;
  summary: string;
  selectionScore: number;
  selectionReason: string;
}

export interface AckPacket {
  deviceId: number;
  messageId: number;
  layer: MessageLayer;
  chunkIndex: number;
  txCounter: number;
  receivedAtTick: number;
  piggybackedCommand?: ReceiverCommand;
}

export interface SupersededAuditEntry {
  supersededMessageId: number;
  supersededByMessageId: number;
  deviceId: number;
  signalType: string;
  tick: number;
  reason: string;
}

export interface AcceptedMessageRecord {
  deviceId: number;
  messageId: number;
  layer: MessageLayer;
  category: PacketCategory;
  totalChunks: number;
  receivedChunks: number[];
  missingChunks: number[];
  isComplete: boolean;
  firstReceivedAtTick: number;
  completedAtTick?: number;
  summary: string;
  sos?: SosMetadata;
  decodedPayloadPreview: string;
  sosLocationDelivered?: boolean;
}

export interface DuplicatePacketEvent {
  tick: number;
  deviceId: number;
  messageId: number;
  layer: MessageLayer;
  chunkIndex: number;
  txCounter: number;
  reason: string;
}

export interface RejectedPacketEvent {
  tick: number;
  deviceId: number;
  messageId: number;
  chunkIndex: number;
  txCounter: number;
  reason: string;
}

export interface AckHistoryEntry {
  tick: number;
  deviceId: number;
  messageId: number;
  layer: MessageLayer;
  chunkIndex: number;
  txCounter: number;
  wasDuplicate: boolean;
  deliveredToSender: boolean;
  piggybackedCommand?: ReceiverCommand;
}

export type TimelineEventType =
  | 'WINDOW_OPEN'
  | 'WINDOW_CLOSE'
  | 'MESSAGE_CREATED'
  | 'PACKET_SENT'
  | 'PACKET_LOST'
  | 'PACKET_DELIVERED_RX'
  | 'DUPLICATE_DETECTED'
  | 'ACK_SENT'
  | 'ACK_LOST'
  | 'ACK_RECEIVED'
  | 'RETRY_TIMEOUT'
  | 'L0_PREEMPTION'
  | 'L2_RESUMPTION'
  | 'L1_SUPERSEDED'
  | 'L1_EXPIRED'
  | 'COMMAND_ACKED';

export interface TimelineEvent {
  id: string;
  tick: number;
  policy: SchedulerPolicy | 'ENV';
  type: TimelineEventType;
  messageId?: number;
  layer?: MessageLayer;
  chunkIndex?: number;
  txCounter?: number;
  detail: string;
}

export interface EnergyModelAssumptions {
  txPowerMw: number;    // e.g. 120 mW active radio TX
  rxWaitPowerMw: number; // e.g. 45 mW listening for ACK
  idlePowerMw: number;  // e.g. 2 mW MCU sleep/idle
  note: string;
}

export interface ExperimentMetrics {
  policy: SchedulerPolicy;
  timeToFirstCriticalMs: number | null; // null => display NEVER
  criticalDeliveredBeforeDeadline: number;
  criticalTotal: number;
  sosFullyDelivered: number;
  sosTotal: number;
  usefulBytesDelivered: number;
  totalBytesTransmitted: number;
  averageAgeOfInformationMs: number | null;
  undeliveredMessages: number;
  totalMessages: number;
  retries: number;
  duplicateTransmissions: number;
  estimatedEnergyMj: number;
  energyAssumptions: EnergyModelAssumptions;
}
