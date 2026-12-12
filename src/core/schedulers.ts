import {
  DeliveryState,
  MessageLayer,
  QueuedMessageState,
  SchedulerPolicy,
  ScoringWeights,
} from './types';

export interface SchedulingDecision {
  selected: QueuedMessageState;
  score: number;
  scoreBreakdown: {
    severity: number;
    urgency: number;
    freshness: number;
    waitingTime: number;
    hardOverride: boolean;
  };
  reason: string;
}

export const DEFAULT_SCORING_WEIGHTS: ScoringWeights = {
  severity: 0.4,
  urgency: 0.25,
  freshness: 0.2,
  waitingTime: 0.15,
};

export function isMessageEligible(msg: QueuedMessageState, nowTick: number): boolean {
  if (
    msg.state === DeliveryState.DELIVERED ||
    msg.state === DeliveryState.EXPIRED ||
    msg.state === DeliveryState.SUPERSEDED
  ) {
    return false;
  }
  if (msg.nextChunkIndex >= msg.totalChunks) {
    return false;
  }
  // L0 is NEVER silently dropped or expired; L1 expires if past lifetime
  if (
    msg.blueprint.layer === MessageLayer.L1 &&
    nowTick >= msg.blueprint.createdAtTick + msg.blueprint.lifetimeTicks
  ) {
    return false;
  }
  return true;
}

/**
 * Strict FIFO scheduler:
 * - Orders strictly by message creation tick (then messageId ascending).
 * - For multi-chunk messages, finishes all chunks of the oldest message in ascending chunkIndex
 *   before moving to newer messages.
 * - Never reorders based on priority or preempts for L0.
 */
export function selectNextFifo(
  queue: QueuedMessageState[],
  nowTick: number
): SchedulingDecision | null {
  const eligible = queue.filter((m) => isMessageEligible(m, nowTick));
  if (eligible.length === 0) return null;

  eligible.sort((a, b) => {
    if (a.blueprint.createdAtTick !== b.blueprint.createdAtTick) {
      return a.blueprint.createdAtTick - b.blueprint.createdAtTick;
    }
    return a.blueprint.messageId - b.blueprint.messageId;
  });

  const selected = eligible[0];
  const ageTicks = Math.max(0, nowTick - selected.blueprint.createdAtTick);
  return {
    selected,
    score: 0,
    scoreBreakdown: {
      severity: 0,
      urgency: 0,
      freshness: 0,
      waitingTime: 0,
      hardOverride: false,
    },
    reason: `FIFO: Oldest queued message (created at t=${(selected.blueprint.createdAtTick * 0.1).toFixed(1)}s, age ${(ageTicks * 0.1).toFixed(1)}s), chunk ${selected.nextChunkIndex + 1}/${selected.totalChunks}.`,
  };
}

/**
 * Computes normalized WindowWise priority score for L1/L2 messages.
 * Score = wSev * Severity + wUrg * Urgency + wFresh * Freshness + wWait * WaitingTime
 * WaitingTime contribution is capped at 1.0 (reached after 30s) and scaled by weight so
 * historical L2 traffic can never outrank L0 (which has hard-priority override).
 */
export function computeWindowWiseScore(
  msg: QueuedMessageState,
  nowTick: number,
  weights: ScoringWeights
): {
  score: number;
  breakdown: {
    severity: number;
    urgency: number;
    freshness: number;
    waitingTime: number;
    hardOverride: boolean;
  };
} {
  const bp = msg.blueprint;
  const ageTicks = Math.max(0, nowTick - bp.createdAtTick);
  const freshness = Math.max(0, 1 - ageTicks / Math.max(1, bp.lifetimeTicks));
  // Cap waiting-time normalized input at 1.0 (e.g. 300 ticks = 30s) and cap L2 waiting boost at 0.65
  const rawWaitNorm = Math.min(1, ageTicks / 300);
  const waitingNorm = bp.layer === MessageLayer.L2 ? Math.min(0.65, rawWaitNorm) : rawWaitNorm;

  const severity = Math.max(0, Math.min(1, bp.severityNorm));
  const urgency = Math.max(0, Math.min(1, bp.urgencyNorm));

  // Essential SOS context or location gets a boost if in L1, though SOS GPS continuation is L0
  const score =
    weights.severity * severity +
    weights.urgency * urgency +
    weights.freshness * freshness +
    weights.waitingTime * waitingNorm;

  return {
    score: Number(score.toFixed(4)),
    breakdown: {
      severity,
      urgency,
      freshness: Number(freshness.toFixed(4)),
      waitingTime: Number(waitingNorm.toFixed(4)),
      hardOverride: bp.layer === MessageLayer.L0,
    },
  };
}

/**
 * WindowWise intelligent scheduler:
 * - L0 is a HARD-PRIORITY OVERRIDE: any eligible L0 always beats L1 and L2.
 * - Among multiple L0s: initial compact SOS / highest urgency comes first, then earliest deadline / creation.
 * - Among L1 and L2: ranked by configurable multi-factor score.
 * - L2 resumes strictly from `nextChunkIndex` (last acknowledged chunk + 1).
 */
export function selectNextWindowWise(
  queue: QueuedMessageState[],
  nowTick: number,
  weights: ScoringWeights
): SchedulingDecision | null {
  const eligible = queue.filter((m) => isMessageEligible(m, nowTick));
  if (eligible.length === 0) return null;

  // Update score metadata for all eligible items so Queue & Packets UI stays accurate
  for (const item of eligible) {
    const computed = computeWindowWiseScore(item, nowTick, weights);
    item.lastScore = item.blueprint.layer === MessageLayer.L0 ? 1.0 + computed.score : computed.score;
    item.scoreBreakdown = computed.breakdown;
  }

  const l0Candidates = eligible.filter((m) => m.blueprint.layer === MessageLayer.L0);
  if (l0Candidates.length > 0) {
    l0Candidates.sort((a, b) => {
      // Initial SOS alert before its location continuation of the same incident, otherwise highest urgency then earliest creation
      const aCont = a.blueprint.sos?.isLocationContinuation ? 1 : 0;
      const bCont = b.blueprint.sos?.isLocationContinuation ? 1 : 0;
      if (
        a.blueprint.sos?.incidentId &&
        a.blueprint.sos?.incidentId === b.blueprint.sos?.incidentId &&
        aCont !== bCont
      ) {
        return aCont - bCont;
      }
      if (b.blueprint.urgencyNorm !== a.blueprint.urgencyNorm) {
        return b.blueprint.urgencyNorm - a.blueprint.urgencyNorm;
      }
      if (a.blueprint.deadlineTick !== b.blueprint.deadlineTick) {
        return a.blueprint.deadlineTick - b.blueprint.deadlineTick;
      }
      return a.blueprint.createdAtTick - b.blueprint.createdAtTick;
    });

    const selected = l0Candidates[0];
    const computed = computeWindowWiseScore(selected, nowTick, weights);
    const sosNote = selected.blueprint.sos?.isLocationContinuation
      ? ' (SOS GPS location continuation retains L0 override)'
      : '';
    return {
      selected,
      score: Number((1.0 + computed.score).toFixed(4)),
      scoreBreakdown: { ...computed.breakdown, hardOverride: true },
      reason: `WindowWise L0 Hard Override: ${selected.blueprint.classificationReason}${sosNote}`,
    };
  }

  // L1 & L2 compete via weighted score
  const nonL0 = eligible.map((item) => ({
    item,
    computed: computeWindowWiseScore(item, nowTick, weights),
  }));

  nonL0.sort((a, b) => {
    if (b.computed.score !== a.computed.score) {
      return b.computed.score - a.computed.score;
    }
    if (a.item.blueprint.layer !== b.item.blueprint.layer) {
      return a.item.blueprint.layer === MessageLayer.L1 ? -1 : 1;
    }
    return a.item.blueprint.createdAtTick - b.item.blueprint.createdAtTick;
  });

  const best = nonL0[0];
  const resumeNote =
    best.item.blueprint.layer === MessageLayer.L2 && best.item.nextChunkIndex > 0
      ? ` Resuming from chunk ${best.item.nextChunkIndex + 1}/${best.item.totalChunks}.`
      : '';

  return {
    selected: best.item,
    score: best.computed.score,
    scoreBreakdown: best.computed.breakdown,
    reason: `WindowWise Score ${best.computed.score.toFixed(3)} (Sev=${best.computed.breakdown.severity.toFixed(2)}, Urg=${best.computed.breakdown.urgency.toFixed(2)}, Fresh=${best.computed.breakdown.freshness.toFixed(2)}, Wait=${best.computed.breakdown.waitingTime.toFixed(2)}).${resumeNote}`,
  };
}

export function selectNextMessage(
  policy: SchedulerPolicy,
  queue: QueuedMessageState[],
  nowTick: number,
  weights: ScoringWeights
): SchedulingDecision | null {
  if (policy === SchedulerPolicy.FIFO) {
    return selectNextFifo(queue, nowTick);
  }
  return selectNextWindowWise(queue, nowTick, weights);
}
