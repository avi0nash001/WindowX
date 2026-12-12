export enum MessageLayer {
  L0 = 'L0',
  L1 = 'L1',
  L2 = 'L2',
}

export enum ScenarioType {
  FLOOD = 'FLOOD',
  HUMAN_SOS = 'HUMAN_SOS',
}

export enum RetryProfile {
  ADAPTIVE = 'ADAPTIVE',
  EMERGENCY = 'EMERGENCY',
  NORMAL = 'NORMAL',
  LOW_BATTERY = 'LOW_BATTERY',
}

export enum DeliveryState {
  QUEUED = 'QUEUED',
  IN_FLIGHT = 'IN_FLIGHT',
  PARTIAL = 'PARTIAL',
  DELIVERED = 'DELIVERED',
  EXPIRED = 'EXPIRED',
  SUPERSEDED = 'SUPERSEDED',
}

export enum PacketCategory {
  FLOOD_ALERT = 'FLOOD_ALERT',
  SOS_ALERT = 'SOS_ALERT',
  SENSOR_TREND = 'SENSOR_TREND',
  SENSOR_FAULT = 'SENSOR_FAULT',
  HISTORICAL_BATCH = 'HISTORICAL_BATCH',
  DEVICE_HEALTH = 'DEVICE_HEALTH',
}

export enum SensorClassification {
  NORMAL = 'NORMAL',
  TREND_ANOMALY = 'TREND_ANOMALY',
  CRITICAL_SPIKE = 'CRITICAL_SPIKE',
  SENSOR_FAULT = 'SENSOR_FAULT',
  SOS_EVENT = 'SOS_EVENT',
}

export type SchedulingPolicy = 'FIFO' | 'WINDOWWISE';

export interface FloodThresholdsConfig {
  dangerLevelM: number;
  warningLevelM: number;
  criticalRiseRateMPerMin: number;
  warningRiseRateMPerMin: number;
  spikeJumpDeltaM: number;
  faultOutlierM: number;
  expiryMinutes: number;
}

export interface WindowSlot {
  id: number;
  startTick: number;
  endTick: number;
  source: 'SEEDED' | 'MANUAL';
}

export interface ScoreBreakdown {
  layerBase: number;
  severityWeight: number;
  urgencyWeight: number;
  retryBoost: number;
  ageBoost: number;
  sizePenalty: number;
  batteryPenalty: number;
  totalScore: number;
}

export interface PacketSizeBreakdown {
  applicationPayloadBytes: number;
  protocolHeaderBytes: number;
  transportOverheadBytes: number;
  totalTransmittedBytes: number;
}

export interface PacketFrame {
  messageId: number;
  deviceId: number;
  layer: MessageLayer;
  category: PacketCategory;
  chunkIndex: number;
  totalChunks: number;
  txCounter: number;
  sentAtTick: number;
  summary: string;
  payloadChunk: Uint8Array;
  sizeBreakdown: PacketSizeBreakdown;
}

export interface AckEvent {
  messageId: number;
  chunkIndex: number;
  tick: number;
  deliveredToSender: boolean;
  policy: SchedulingPolicy;
}

export interface GeneratedMessageBlueprint {
  messageId: number;
  deviceId: number;
  layer: MessageLayer;
  category: PacketCategory;
  signalType: string;
  createdAtTick: number;
  deadlineTick: number;
  lifetimeTicks: number;
  severityNorm: number;
  urgencyNorm: number;
  sensorValue: number;
  rateOfChange: number;
  summary: string;
  classification: SensorClassification;
  classificationReason: string;
  payloadBytes: Uint8Array;
}

export interface QueuedMessage {
  blueprint: GeneratedMessageBlueprint;
  state: DeliveryState;
  totalChunks: number;
  ackedChunks: number[];
  sentChunksPendingAck: number[];
  nextChunkIndex: number;
  attempts: number;
  lastAttemptTick: number | null;
  nextRetryTick: number;
  lastScore: number;
  scoreBreakdown: ScoreBreakdown | null;
  selectionReason: string;
  deliveredAtTick: number | null;
  supersededByMessageId?: number;
}

export interface AcceptedMessageRecord {
  messageId: number;
  layer: MessageLayer;
  totalChunks: number;
  receivedChunks: number[];
  isComplete: boolean;
  firstReceivedAtTick: number;
  completedAtTick: number | null;
  summary: string;
  decodedPayloadPreview: string;
}

export interface SideEvent {
  id: string;
  tick: number;
  type: 'TX' | 'ACK' | 'DROP_PKT' | 'DROP_ACK' | 'DUPLICATE' | 'EXPIRE' | 'SUPERSEDE' | 'RETRY';
  messageId?: number;
  layer?: MessageLayer;
  detail: string;
}

export interface EnvironmentEvent {
  id: string;
  tick: number;
  type: 'WINDOW_OPEN' | 'WINDOW_CLOSE' | 'ALERT' | 'SENSOR' | 'FAULT';
  detail: string;
  layer?: MessageLayer;
}

export interface SensorReading {
  tick: number;
  timestampMs: number;
  deviceId: number;
  waterLevelM?: number;
  riseRateMPerMin?: number;
  rainfallMmHr?: number;
  heartRateBpm?: number;
  batteryPct: number;
  faultInjected: boolean;
  classification: SensorClassification;
  layerTriggered: MessageLayer;
  baselineM: number;
}

export interface SimulationMetrics {
  totalMessages: number;
  deliveredMessages: number;
  l0Total: number;
  l0Delivered: number;
  l0DeliveryRatePct: number;
  l0MeanLatencyTicks: number | null;
  l1Total: number;
  l1Delivered: number;
  l2Total: number;
  l2Delivered: number;
  expiredCount: number;
  l0ExpiredCount: number;
  retries: number;
  duplicates: number;
  totalBytesTransmitted: number;
  criticalBytesSharePct: number;
  acksReceived: number;
}

export interface SimulationConfig {
  scenario: ScenarioType;
  durationTicks: number;
  tickMs: number;
  packetLossRate: number;
  ackLossRate: number;
  windowMode: 'AUTO_SEEDED' | 'MANUAL';
  minWindowSec: number;
  maxWindowSec: number;
  retryProfile: RetryProfile;
  linkBitrateBps: number;
  seed: number;
  batteryPct?: number;
  thresholds: FloodThresholdsConfig;
}
