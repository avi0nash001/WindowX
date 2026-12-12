import {
  AcceptedMessageRecord,
  DeliveryState,
  EnvironmentEvent,
  FloodThresholdsConfig,
  MessageLayer,
  RetryProfile,
  SchedulingPolicy,
  ScoreBreakdown,
  SensorClassification,
  SideEvent,
  SimulationConfig,
  SimulationMetrics,
  WindowSlot,
} from './types';

export type Phase2ScenarioType = 'FLOOD' | 'AIR_QUALITY' | 'SMART_WASTE';
export type DatasetFormat = 'CSV' | 'JSON';
export type ReplayStatus = 'IDLE' | 'RUNNING' | 'PAUSED' | 'STOPPED' | 'COMPLETED';
export type NotificationChannel = 'EMAIL' | 'SMS' | 'WHATSAPP';

export interface DatasetRowInput {
  rowIndex: number;
  recordId: string;
  stationId: string;
  scenario: Phase2ScenarioType;
  timestamp: string;
  batteryPct: number;
  waterLevelM?: number;
  riseRateMPerMin?: number;
  rainfallMmHr?: number;
  pm25Ugm3?: number;
  aqi?: number;
  coPpm?: number;
  fillLevelPct?: number;
  methanePpm?: number;
  temperatureC?: number;
  valid: boolean;
  isDuplicate?: boolean;
  errors: string[];
}

export interface ParsedDatasetResult {
  filename: string;
  format: DatasetFormat;
  scenario: Phase2ScenarioType;
  defaultStationId: string;
  validationStatus: 'VALID' | 'PARTIAL' | 'INVALID';
  totalRows: number;
  validRows: number;
  invalidRows: number;
  duplicateCount: number;
  errors: string[];
  rows: DatasetRowInput[];
}

export interface DatasetTemplateSpec {
  scenario: Phase2ScenarioType;
  format: DatasetFormat;
  filename: string;
  mimeType: string;
  content: string;
}

export interface SampleDatasetItem {
  id: string;
  label: string;
  filename: string;
  format: DatasetFormat;
  scenario: Phase2ScenarioType;
  stationId: string;
  description: string;
  rawContent: string;
}

export interface AirQualityThresholdsConfig {
  criticalPm25: number;
  warningPm25: number;
  criticalAqi: number;
  warningAqi: number;
  criticalCoPpm: number;
  spikeJumpPm25: number;
  expiryMinutes: number;
}

export interface SmartWasteThresholdsConfig {
  criticalFillPct: number;
  warningFillPct: number;
  criticalMethanePpm: number;
  warningMethanePpm: number;
  criticalTempC: number;
  spikeJumpFillPct: number;
  expiryMinutes: number;
}

export interface Phase2ThresholdsConfig {
  flood: FloodThresholdsConfig;
  airQuality: AirQualityThresholdsConfig;
  smartWaste: SmartWasteThresholdsConfig;
}

export interface NotificationChannelConfig {
  enabledChannels: NotificationChannel[];
  recipientEmail: string;
  recipientSms: string;
  recipientWhatsApp: string;
  autoDispatchOnL0: boolean;
}

export interface NotificationEnvAvailability {
  EMAIL: boolean;
  SMS: boolean;
  WHATSAPP: boolean;
}

export interface NotificationDeliveryEntry {
  notificationId: string;
  alertId: string;
  channel: NotificationChannel;
  recipient: string;
  status: 'SENT' | 'FAILED' | 'NOT_CONFIGURED' | 'SKIPPED';
  message: string;
  timestampIso: string;
}

export interface AlertEvent {
  alertId: string;
  scenario: Phase2ScenarioType;
  layer: MessageLayer;
  severityLabel: 'CRITICAL' | 'WARNING' | 'INFORMATION';
  stationId: string;
  timestamp: string;
  createdAtIso: string;
  expiresAtIso: string;
  expiryStatus: 'ACTIVE' | 'EXPIRED';
  reason: string;
  evidence: string;
  relatedEventId: number;
  notificationStatus: 'UNACKNOWLEDGED' | 'ACKNOWLEDGED';
  acknowledgedAtIso?: string;
  acknowledgedBy?: string;
  emergencyResolved: boolean;
}

export interface IngestedSensorRecord {
  sequenceId: number;
  recordId: string;
  datasetName: string;
  stationId: string;
  deviceId: number;
  scenario: Phase2ScenarioType;
  timestamp: string;
  ingestedAtIso: string;
  expiresAtIso: string;
  tick: number;
  waterLevelM?: number;
  riseRateMPerMin?: number;
  rainfallMmHr?: number;
  pm25Ugm3?: number;
  aqi?: number;
  coPpm?: number;
  fillLevelPct?: number;
  methanePpm?: number;
  temperatureC?: number;
  batteryPct: number;
  classification: SensorClassification;
  layerTriggered: MessageLayer;
  baselineValue: number;
  faultInjected: boolean;
  reason: string;
  relatedEventId: number;
}

export interface SubmissionHistoryEntry {
  submissionId: string;
  datasetName: string;
  scenario: Phase2ScenarioType;
  format: DatasetFormat;
  stationId: string;
  submittedAtIso: string;
  recordCount: number;
  validRecordCount: number;
  mode: 'SUBMIT_ONCE' | 'REPLAY' | 'GUIDED_DEMO';
  processingStatus: 'PROCESSED' | 'REPLAYING' | 'PAUSED' | 'STOPPED';
}

export interface SessionSummaryInfo {
  sessionId: string;
  label: string;
  scenario: Phase2ScenarioType;
  createdAtIso: string;
  updatedAtIso: string;
  recordCount: number;
  alertCount: number;
}

export interface NetworkConfigPatch {
  packetLossRate?: number;
  ackLossRate?: number;
  windowMode?: 'AUTO_SEEDED' | 'MANUAL';
  minWindowSec?: number;
  maxWindowSec?: number;
  retryProfile?: RetryProfile;
  linkBitrateBps?: number;
  seed?: number;
}

export interface QueuedMessageSnapshot {
  messageId: number;
  deviceId: number;
  layer: MessageLayer;
  signalType: string;
  summary: string;
  state: DeliveryState;
  createdAtTick: number;
  deadlineTick: number;
  totalChunks: number;
  ackedChunksCount: number;
  attempts: number;
  lastScore: number;
  scoreBreakdown: ScoreBreakdown | null;
  selectionReason: string;
  payloadBytesCount: number;
  deliveredAtTick: number | null;
}

export interface PacketSummarySnapshot {
  messageId: number;
  layer: MessageLayer;
  chunkIndex: number;
  totalChunks: number;
  txCounter: number;
  totalBytes: number;
  summary: string;
  sentAtTick: number;
  applicationPayloadBytes?: number;
  protocolHeaderBytes?: number;
  transportOverheadBytes?: number;
}

export interface SideMonitorSnapshot {
  policy: SchedulingPolicy;
  queueSize: number;
  pendingCount: number;
  deliveredCount: number;
  expiredCount: number;
  supersededCount: number;
  l0Count: number;
  l1Count: number;
  l2Count: number;
  l2AckedChunks: number;
  l2TotalChunks: number;
  retries: number;
  duplicates: number;
  totalBytesTransmitted: number;
  acksReceived: number;
  inFlightPacket: PacketSummarySnapshot | null;
  lastPacket: PacketSummarySnapshot | null;
  lastAckStatus: string;
  queue: QueuedMessageSnapshot[];
  acceptedMessages: AcceptedMessageRecord[];
  events: SideEvent[];
}

export interface BackendStateSnapshot {
  senderId: string;
  sessionId: string;
  sessionLabel: string;
  createdAtIso: string;
  selectedScenario: Phase2ScenarioType;
  lastSubmissionIso: string | null;
  datasetStatus: 'NONE' | 'VALID' | 'PARTIAL' | 'INVALID';
  activeDataset: ParsedDatasetResult | null;
  replay: {
    status: ReplayStatus;
    speed: number;
    datasetName: string | null;
    scenario: Phase2ScenarioType;
    totalRecords: number;
    submittedRecords: number;
    remainingRecords: number;
    currentRecord: DatasetRowInput | null;
    lastSuccessfulSubmissionIso: string | null;
  };
  submissionHistory: SubmissionHistoryEntry[];
  stations: string[];
  ingestedRecords: IngestedSensorRecord[];
  alerts: AlertEvent[];
  thresholds: Phase2ThresholdsConfig;
  notifications: {
    config: NotificationChannelConfig;
    envAvailability: NotificationEnvAvailability;
    logs: NotificationDeliveryEntry[];
  };
  simulation: {
    currentTick: number;
    durationTicks: number;
    tickMs: number;
    windowOpenNow: boolean;
    manualWindowOpen: boolean;
    config: SimulationConfig;
    windows: WindowSlot[];
    envEvents: EnvironmentEvent[];
    fifo: SideMonitorSnapshot;
    windowwise: SideMonitorSnapshot;
    metrics: {
      fifo: SimulationMetrics;
      windowwise: SimulationMetrics;
    };
  };
  sampleDatasets: Array<{
    id: string;
    label: string;
    filename: string;
    format: DatasetFormat;
    scenario: Phase2ScenarioType;
    description: string;
  }>;
  availableSessions?: SessionSummaryInfo[];
}
