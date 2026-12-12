import {
  MessageLayer,
  PacketCategory,
  PacketSizeBreakdown,
  SosMetadata,
} from './types';

export const PROTOCOL_VERSION = 1;
export const L0_APPLICATION_PAYLOAD_BYTES = 10;
export const L2_CHUNK_BYTES = 64;
export const PROTOCOL_HEADER_BYTES = 8;
export const PHASE1_AUTH_OVERHEAD_BYTES = 0; // Phase 3 adds 16B AES-GCM tag
export const TRANSPORT_OVERHEAD_BYTES = 2; // 1B frame sync + 1B checksum/len

export interface CompactL0PayloadInput {
  layer: MessageLayer;
  category: PacketCategory;
  severity: number; // 0..7
  deviceId: number; // 0..255
  messageId: number; // 0..65535
  sensorValue: number; // scaled x100 -> int16 (-327.68 .. +327.67)
  rateOfChange: number; // scaled x100 -> int16 (-327.68 .. +327.67)
  eventTimeOffsetTicks: number; // uint16 (0..65535)
}

export interface DecodedCompactL0Payload extends CompactL0PayloadInput {
  overflowed: boolean;
}

const LAYER_TO_CODE: Record<MessageLayer, number> = {
  [MessageLayer.L0]: 0,
  [MessageLayer.L1]: 1,
  [MessageLayer.L2]: 2,
};

const CODE_TO_LAYER: Record<number, MessageLayer> = {
  0: MessageLayer.L0,
  1: MessageLayer.L1,
  2: MessageLayer.L2,
};

function clampInt16(scaled: number): { value: number; overflowed: boolean } {
  const rounded = Math.round(scaled);
  if (rounded > 32767) return { value: 32767, overflowed: true };
  if (rounded < -32768) return { value: -32768, overflowed: true };
  return { value: rounded, overflowed: false };
}

function clampUint16(val: number): { value: number; overflowed: boolean } {
  const rounded = Math.round(val);
  if (rounded > 65535) return { value: 65535, overflowed: true };
  if (rounded < 0) return { value: 0, overflowed: true };
  return { value: rounded, overflowed: false };
}

/**
 * Encodes the 10-byte compact L0 application payload (big-endian / network byte order):
 * Byte 0:   [layer: 2 bits][category: 3 bits][severity: 3 bits]
 * Byte 1:   deviceId (uint8)
 * Byte 2-3: messageId (uint16 BE)
 * Byte 4-5: sensorValue * 100 (int16 BE, range -327.68 .. +327.67)
 * Byte 6-7: rateOfChange * 100 (int16 BE, range -327.68 .. +327.67)
 * Byte 8-9: eventTimeOffsetTicks (uint16 BE, 100ms units, 0 .. 6553.5s)
 */
export function encodeCompactL0Payload(input: CompactL0PayloadInput): {
  bytes: Uint8Array;
  overflowed: boolean;
} {
  const buf = new ArrayBuffer(L0_APPLICATION_PAYLOAD_BYTES);
  const view = new DataView(buf);

  const layerBits = (LAYER_TO_CODE[input.layer] ?? 0) & 0x03;
  const catBits = input.category & 0x07;
  const sevBits = Math.max(0, Math.min(7, Math.round(input.severity))) & 0x07;
  const byte0 = (layerBits << 6) | (catBits << 3) | sevBits;

  const devId = Math.max(0, Math.min(255, Math.round(input.deviceId)));
  const msgId = clampUint16(input.messageId);
  const sensor = clampInt16(input.sensorValue * 100);
  const roc = clampInt16(input.rateOfChange * 100);
  const timeOffset = clampUint16(input.eventTimeOffsetTicks);

  view.setUint8(0, byte0);
  view.setUint8(1, devId);
  view.setUint16(2, msgId.value, false); // big-endian
  view.setInt16(4, sensor.value, false);
  view.setInt16(6, roc.value, false);
  view.setUint16(8, timeOffset.value, false);

  return {
    bytes: new Uint8Array(buf),
    overflowed: msgId.overflowed || sensor.overflowed || roc.overflowed || timeOffset.overflowed,
  };
}

export function decodeCompactL0Payload(bytes: Uint8Array): DecodedCompactL0Payload {
  if (bytes.length !== L0_APPLICATION_PAYLOAD_BYTES) {
    throw new Error(`Expected ${L0_APPLICATION_PAYLOAD_BYTES}-byte L0 payload, got ${bytes.length}`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const byte0 = view.getUint8(0);
  const layerCode = (byte0 >> 6) & 0x03;
  const category = ((byte0 >> 3) & 0x07) as PacketCategory;
  const severity = byte0 & 0x07;

  return {
    layer: CODE_TO_LAYER[layerCode] ?? MessageLayer.L0,
    category,
    severity,
    deviceId: view.getUint8(1),
    messageId: view.getUint16(2, false),
    sensorValue: view.getInt16(4, false) / 100,
    rateOfChange: view.getInt16(6, false) / 100,
    eventTimeOffsetTicks: view.getUint16(8, false),
    overflowed: false,
  };
}

/**
 * Encodes an L0 SOS GPS location continuation payload (20 bytes binary):
 * Byte 0-1:  incidentNum (uint16 BE)
 * Byte 2-5:  latitude * 1e6 (int32 BE)
 * Byte 6-9:  longitude * 1e6 (int32 BE)
 * Byte 10-11: accuracyMeters * 10 (uint16 BE)
 * Byte 12-15: locationTimestampSec (uint32 BE)
 * Byte 16-17: zoneId (uint16 BE)
 * Byte 18-19: flags/reserved (uint16 BE)
 */
export function encodeSosLocationPayload(sos: SosMetadata): Uint8Array {
  const buf = new ArrayBuffer(20);
  const view = new DataView(buf);
  view.setUint16(0, sos.incidentNum & 0xffff, false);
  view.setInt32(2, Math.round((sos.latitude ?? 0) * 1e6), false);
  view.setInt32(6, Math.round((sos.longitude ?? 0) * 1e6), false);
  view.setUint16(10, Math.min(65535, Math.round((sos.accuracyMeters ?? 10) * 10)), false);
  view.setUint32(12, Math.floor((sos.locationTimestampMs ?? 0) / 1000) >>> 0, false);
  view.setUint16(16, sos.zoneId & 0xffff, false);
  view.setUint16(18, 0x0001, false); // GPS present flag
  return new Uint8Array(buf);
}

export function decodeSosLocationPayload(bytes: Uint8Array): {
  incidentNum: number;
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  locationTimestampSec: number;
  zoneId: number;
} {
  if (bytes.length < 20) {
    throw new Error(`Expected >= 20 bytes for SOS location continuation, got ${bytes.length}`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    incidentNum: view.getUint16(0, false),
    latitude: view.getInt32(2, false) / 1e6,
    longitude: view.getInt32(6, false) / 1e6,
    accuracyMeters: view.getUint16(10, false) / 10,
    locationTimestampSec: view.getUint32(12, false),
    zoneId: view.getUint16(16, false),
  };
}

export function encodeTextPayload(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

export function splitPayloadIntoChunks(payload: Uint8Array, chunkSize = L2_CHUNK_BYTES): Uint8Array[] {
  if (payload.length === 0) return [new Uint8Array(0)];
  const chunks: Uint8Array[] = [];
  for (let offset = 0; offset < payload.length; offset += chunkSize) {
    chunks.push(payload.slice(offset, offset + chunkSize));
  }
  return chunks;
}

export interface WireFrameHeader {
  version: number;
  flags: number;
  chunkIndex: number;
  totalChunks: number;
  txCounter: number;
  overflowFlag: boolean;
  isChunked: boolean;
  isSosLocationContinuation: boolean;
}

/**
 * Wraps an application payload slice into a complete framed wire packet:
 * [0]      0x57 ('W' sync byte - Transport Byte 1)
 * [1]      [version: 4 bits][flags: 4 bits] (Header Byte 1)
 * [2..3]   ChunkIndex (uint16 BE - Header Bytes 2-3)
 * [4..5]   TotalChunks (uint16 BE - Header Bytes 4-5)
 * [6..7]   TxCounter (uint16 BE - Header Bytes 6-7)
 * [8]      PayloadLength (uint8 - Header Byte 8)
 * [9..N-2] Application Payload
 * [N-1]    XOR checksum across bytes [1..N-2] (Transport Byte 2)
 */
export function buildWireFrame(params: {
  applicationPayload: Uint8Array;
  chunkIndex: number;
  totalChunks: number;
  txCounter: number;
  overflowFlag?: boolean;
  isSosLocationContinuation?: boolean;
}): { rawFrame: Uint8Array; sizeBreakdown: PacketSizeBreakdown } {
  const payloadLen = params.applicationPayload.length;
  const totalLen =
    TRANSPORT_OVERHEAD_BYTES +
    PROTOCOL_HEADER_BYTES +
    PHASE1_AUTH_OVERHEAD_BYTES +
    payloadLen;

  const frame = new Uint8Array(totalLen);
  const view = new DataView(frame.buffer);

  let flags = 0;
  if (params.overflowFlag) flags |= 0x01;
  if (params.totalChunks > 1) flags |= 0x02;
  if (params.isSosLocationContinuation) flags |= 0x04;

  frame[0] = 0x57; // 'W' WindowWise transport sync byte
  frame[1] = ((PROTOCOL_VERSION & 0x0f) << 4) | (flags & 0x0f);
  view.setUint16(2, params.chunkIndex & 0xffff, false);
  view.setUint16(4, params.totalChunks & 0xffff, false);
  view.setUint16(6, params.txCounter & 0xffff, false);
  frame[8] = payloadLen & 0xff;

  frame.set(params.applicationPayload, 9);

  let xor = 0;
  for (let i = 1; i < totalLen - 1; i++) {
    xor ^= frame[i];
  }
  frame[totalLen - 1] = xor;

  return {
    rawFrame: frame,
    sizeBreakdown: {
      applicationPayloadBytes: payloadLen,
      protocolHeaderBytes: PROTOCOL_HEADER_BYTES,
      authOverheadBytes: PHASE1_AUTH_OVERHEAD_BYTES,
      transportOverheadBytes: TRANSPORT_OVERHEAD_BYTES,
      totalTransmittedBytes: totalLen,
    },
  };
}

export function verifyWireFrame(rawFrame: Uint8Array): {
  valid: boolean;
  reason?: string;
  header?: WireFrameHeader;
  applicationPayload?: Uint8Array;
} {
  if (rawFrame.length < TRANSPORT_OVERHEAD_BYTES + PROTOCOL_HEADER_BYTES) {
    return { valid: false, reason: 'Frame shorter than minimum header size' };
  }
  if (rawFrame[0] !== 0x57) {
    return { valid: false, reason: 'Invalid sync byte' };
  }
  let xor = 0;
  for (let i = 1; i < rawFrame.length - 1; i++) {
    xor ^= rawFrame[i];
  }
  if (xor !== rawFrame[rawFrame.length - 1]) {
    return { valid: false, reason: 'Transport checksum mismatch' };
  }
  const view = new DataView(rawFrame.buffer, rawFrame.byteOffset, rawFrame.byteLength);
  const version = (rawFrame[1] >> 4) & 0x0f;
  const flags = rawFrame[1] & 0x0f;
  const chunkIndex = view.getUint16(2, false);
  const totalChunks = view.getUint16(4, false);
  const txCounter = view.getUint16(6, false);
  const payloadLen = rawFrame[8];
  const applicationPayload = rawFrame.slice(9, rawFrame.length - 1);
  if (applicationPayload.length !== payloadLen) {
    return { valid: false, reason: 'Declared payload length mismatch' };
  }

  return {
    valid: true,
    header: {
      version,
      flags,
      chunkIndex,
      totalChunks,
      txCounter,
      overflowFlag: (flags & 0x01) !== 0,
      isChunked: (flags & 0x02) !== 0,
      isSosLocationContinuation: (flags & 0x04) !== 0,
    },
    applicationPayload,
  };
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(' ');
}

export function bytesToBinary(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(2).padStart(8, '0'))
    .join(' ');
}
