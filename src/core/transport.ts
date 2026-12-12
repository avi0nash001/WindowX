import { AckPacket, WirePacket } from './types';

/**
 * Architectural boundary for Section 8 (Unknown Connectivity Window).
 * The sender and scheduler ONLY receive this SenderTransport interface.
 * It intentionally omits any window schedule, open/closed status,
 * remaining connectivity time, or hidden simulator state.
 */
export interface SenderTransport {
  transmit(packet: WirePacket, nowTick: number): void;
  receiveAck(nowTick: number): AckPacket | null;
  reset(): void;
}

export interface ChannelTransmissionOutcome {
  packetReachedReceiver: boolean;
  packetLostByNoise: boolean;
  blockedByClosedWindow: boolean;
}

export interface ChannelAckOutcome {
  ackReachedSender: boolean;
  ackLostByNoise: boolean;
  blockedByClosedWindow: boolean;
}

export interface SimulatedNetworkOracle {
  isWindowOpen(tick: number): boolean;
  nextPacketLossRoll(attemptIndex: number): number;
  nextAckLossRoll(attemptIndex: number): number;
  packetLossRate: number;
  ackLossRate: number;
}

/**
 * Receiver-side / Simulator-side network gate used by SimulatedTransport.
 * Never exposed to SenderEngine or Schedulers.
 */
export class SimulatedTransport implements SenderTransport {
  private oracle: SimulatedNetworkOracle;
  private onPacketDeliveredToReceiver: (
    packet: WirePacket,
    arrivalTick: number
  ) => AckPacket | null;
  private onOutcomeObserved?: (event: {
    tick: number;
    kind: 'PACKET_BLOCKED' | 'PACKET_LOST' | 'PACKET_DELIVERED' | 'ACK_BLOCKED' | 'ACK_LOST' | 'ACK_DELIVERED';
    packet: WirePacket;
    ack?: AckPacket;
  }) => void;

  private pendingReceiverDeliveries: Array<{
    packet: WirePacket;
    deliverAtTick: number;
  }> = [];

  private pendingSenderAcks: Array<{
    ack: AckPacket;
    deliverAtTick: number;
  }> = [];

  private packetAttemptIdx = 0;
  private ackAttemptIdx = 0;

  constructor(params: {
    oracle: SimulatedNetworkOracle;
    onPacketDeliveredToReceiver: (packet: WirePacket, arrivalTick: number) => AckPacket | null;
    onOutcomeObserved?: (event: {
      tick: number;
      kind: 'PACKET_BLOCKED' | 'PACKET_LOST' | 'PACKET_DELIVERED' | 'ACK_BLOCKED' | 'ACK_LOST' | 'ACK_DELIVERED';
      packet: WirePacket;
      ack?: AckPacket;
    }) => void;
  }) {
    this.oracle = params.oracle;
    this.onPacketDeliveredToReceiver = params.onPacketDeliveredToReceiver;
    this.onOutcomeObserved = params.onOutcomeObserved;
  }

  public reset(): void {
    this.pendingReceiverDeliveries = [];
    this.pendingSenderAcks = [];
    this.packetAttemptIdx = 0;
    this.ackAttemptIdx = 0;
  }

  public transmit(packet: WirePacket, nowTick: number): void {
    // Queue packet for delivery at arrivalTick (nowTick + txDurationTicks)
    this.pendingReceiverDeliveries.push({
      packet,
      deliverAtTick: packet.arrivalTick,
    });
  }

  /**
   * Advances physical channel delivery for the current tick.
   * Called by the SimulatorRunner, NOT by the Sender.
   */
  public stepChannel(nowTick: number): void {
    // Process packets arriving at receiver at nowTick
    const duePackets = this.pendingReceiverDeliveries.filter(
      (item) => item.deliverAtTick <= nowTick
    );
    this.pendingReceiverDeliveries = this.pendingReceiverDeliveries.filter(
      (item) => item.deliverAtTick > nowTick
    );

    for (const item of duePackets) {
      const { packet } = item;
      const attemptIdx = this.packetAttemptIdx++;
      const lossRoll = this.oracle.nextPacketLossRoll(attemptIdx);

      // Must be open during transmission & arrival
      const windowOpenAtSend = this.oracle.isWindowOpen(packet.sentAtTick);
      const windowOpenAtArrival = this.oracle.isWindowOpen(nowTick);

      if (!windowOpenAtSend || !windowOpenAtArrival) {
        this.onOutcomeObserved?.({
          tick: nowTick,
          kind: 'PACKET_BLOCKED',
          packet,
        });
        continue;
      }

      if (lossRoll < this.oracle.packetLossRate) {
        this.onOutcomeObserved?.({
          tick: nowTick,
          kind: 'PACKET_LOST',
          packet,
        });
        continue;
      }

      this.onOutcomeObserved?.({
        tick: nowTick,
        kind: 'PACKET_DELIVERED',
        packet,
      });

      const ack = this.onPacketDeliveredToReceiver(packet, nowTick);
      if (ack) {
        const ackIdx = this.ackAttemptIdx++;
        const ackRoll = this.oracle.nextAckLossRoll(ackIdx);
        const ackArrivalTick = nowTick + 1; // 100ms return propagation

        if (!this.oracle.isWindowOpen(ackArrivalTick)) {
          this.onOutcomeObserved?.({
            tick: ackArrivalTick,
            kind: 'ACK_BLOCKED',
            packet,
            ack,
          });
          continue;
        }

        if (ackRoll < this.oracle.ackLossRate) {
          this.onOutcomeObserved?.({
            tick: ackArrivalTick,
            kind: 'ACK_LOST',
            packet,
            ack,
          });
          continue;
        }

        this.pendingSenderAcks.push({
          ack: { ...ack, receivedAtTick: ackArrivalTick },
          deliverAtTick: ackArrivalTick,
        });
      }
    }
  }

  public receiveAck(nowTick: number): AckPacket | null {
    const idx = this.pendingSenderAcks.findIndex((a) => a.deliverAtTick <= nowTick);
    if (idx === -1) return null;
    const [entry] = this.pendingSenderAcks.splice(idx, 1);
    return entry.ack;
  }
}
