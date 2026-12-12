import { PacketSizeBreakdown } from './types';

export const PROTOCOL_HEADER_BYTES = 12;
export const TRANSPORT_OVERHEAD_BYTES = 8;
export const MAX_CHUNK_PAYLOAD_BYTES = 96;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function encodeTextPayload(text: string): Uint8Array {
  return encoder.encode(text);
}

export function decodeTextPayload(bytes: Uint8Array): string {
  if (!bytes || bytes.length === 0) return '';
  // Compact binary telemetry packets start with 0xA0 magic marker
  if (bytes[0] === 0xa0 && bytes.length >= 10) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const kind = bytes[1];
    if (kind === 1) {
      const level = (view.getUint16(2, false) / 100).toFixed(2);
      const rate = (view.getInt16(4, false) / 100).toFixed(2);
      return `BINARY L0 FLOOD frame · level=${level}m · rise=${rate}m/min (${bytes.length}B)`;
    }
    if (kind === 2) {
      const pm25 = (view.getUint16(2, false) / 10).toFixed(1);
      const aqi = view.getUint16(4, false);
      return `BINARY L0 AIR_QUALITY frame · PM2.5=${pm25}µg/m³ · AQI=${aqi} (${bytes.length}B)`;
    }
    if (kind === 3) {
      const fill = (view.getUint16(2, false) / 10).toFixed(1);
      const ch4 = view.getUint16(4, false);
      return `BINARY L0 SMART_WASTE frame · fill=${fill}% · CH4=${ch4}ppm (${bytes.length}B)`;
    }
    if (kind === 4) {
      const hr = view.getUint16(2, false);
      const battery = view.getUint16(4, false);
      return `BINARY L0 SOS frame · pulse=${hr}bpm · bat=${battery}% (${bytes.length}B)`;
    }
  }
  try {
    const raw = decoder.decode(bytes);
    return raw.length > 140 ? `${raw.slice(0, 137)}...` : raw;
  } catch {
    return `Binary payload (${bytes.length} bytes)`;
  }
}

export function chunkPayloadBytes(
  payload: Uint8Array,
  maxChunkBytes = MAX_CHUNK_PAYLOAD_BYTES
): Uint8Array[] {
  if (payload.length === 0) {
    return [new Uint8Array(0)];
  }
  const chunks: Uint8Array[] = [];
  for (let offset = 0; offset < payload.length; offset += maxChunkBytes) {
    chunks.push(payload.slice(offset, Math.min(payload.length, offset + maxChunkBytes)));
  }
  return chunks;
}

export function calculatePacketSizeBreakdown(
  chunkLengthBytes: number
): PacketSizeBreakdown {
  const applicationPayloadBytes = Math.max(0, chunkLengthBytes);
  const protocolHeaderBytes = PROTOCOL_HEADER_BYTES;
  const transportOverheadBytes = TRANSPORT_OVERHEAD_BYTES;
  return {
    applicationPayloadBytes,
    protocolHeaderBytes,
    transportOverheadBytes,
    totalTransmittedBytes:
      applicationPayloadBytes + protocolHeaderBytes + transportOverheadBytes,
  };
}
