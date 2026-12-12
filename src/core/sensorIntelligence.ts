import {
  MessageLayer,
  PrototypeThresholds,
  SensorClassification,
} from './types';

export const DEFAULT_PROTOTYPE_THRESHOLDS: PrototypeThresholds = {
  watchWaterLevelM: 2.2,
  dangerWaterLevelM: 3.5,
  gradualRiseRateMPerMin: 0.08,
  rapidRiseRateMPerMin: 0.35,
  impossibleSpikeDeltaM: 2.5,
};

export interface SensorEvaluationResult {
  classification: SensorClassification;
  layer: MessageLayer;
  severityNorm: number;
  urgencyNorm: number;
  rollingMean: number;
  baselineFrozen: boolean;
  rateOfChangeMPerMin: number;
  reason: string;
}

/**
 * Stateful sensor intelligence evaluator for a single sensor stream.
 * - Maintains rolling mean of normal readings.
 * - Freezes rolling baseline once Watch threshold is crossed so slowly rising danger
 *   never normalizes itself.
 * - Detects impossible sensor spikes as faults rather than false emergency alerts.
 */
export class SensorIntelligenceTracker {
  private windowSize: number;
  private recentValues: number[] = [];
  private frozenBaseline: number | null = null;
  private lastValidValue: number | null = null;
  private lastValidTick: number | null = null;
  private thresholds: PrototypeThresholds;

  constructor(thresholds: PrototypeThresholds, windowSize = 5) {
    this.thresholds = thresholds;
    this.windowSize = windowSize;
  }

  public isBaselineFrozen(): boolean {
    return this.frozenBaseline !== null;
  }

  public getBaseline(): number | null {
    return this.frozenBaseline ?? this.computeMean(this.recentValues);
  }

  private computeMean(values: number[]): number | null {
    if (values.length === 0) return null;
    return values.reduce((a, b) => a + b, 0) / values.length;
  }

  public evaluateReading(
    waterLevelM: number,
    tick: number,
    tickMs = 100
  ): SensorEvaluationResult {
    // 1. Check for physically impossible single-step jump (Sensor Fault)
    if (this.lastValidValue !== null) {
      const jump = Math.abs(waterLevelM - this.lastValidValue);
      if (jump >= this.thresholds.impossibleSpikeDeltaM) {
        const baseline = this.getBaseline() ?? this.lastValidValue;
        return {
          classification: SensorClassification.IMPOSSIBLE_SENSOR_SPIKE,
          layer: MessageLayer.L1,
          severityNorm: 0.55,
          urgencyNorm: 0.5,
          rollingMean: baseline,
          baselineFrozen: this.frozenBaseline !== null,
          rateOfChangeMPerMin: 0,
          reason: `Sensor fault detected: implausible ${jump.toFixed(2)} m reading jump (exceeds ${this.thresholds.impossibleSpikeDeltaM.toFixed(2)} m prototype fault limit); isolated from L0 emergency.`,
        };
      }
    }

    // 2. Compute rate of change (m/min)
    let rateOfChangeMPerMin = 0;
    if (this.lastValidValue !== null && this.lastValidTick !== null && tick > this.lastValidTick) {
      const dtMinutes = ((tick - this.lastValidTick) * tickMs) / 60000;
      if (dtMinutes > 0) {
        rateOfChangeMPerMin = (waterLevelM - this.lastValidValue) / dtMinutes;
      }
    }

    // 3. Freeze baseline if Watch level is reached
    if (waterLevelM >= this.thresholds.watchWaterLevelM && this.frozenBaseline === null) {
      this.frozenBaseline = this.computeMean(this.recentValues) ?? waterLevelM;
    }

    if (this.frozenBaseline === null) {
      this.recentValues.push(waterLevelM);
      if (this.recentValues.length > this.windowSize) {
        this.recentValues.shift();
      }
    }

    const baseline = this.frozenBaseline ?? this.computeMean(this.recentValues) ?? waterLevelM;
    this.lastValidValue = waterLevelM;
    this.lastValidTick = tick;

    // 4. Confirmed threshold crossing -> L0
    if (waterLevelM >= this.thresholds.dangerWaterLevelM) {
      return {
        classification: SensorClassification.CONFIRMED_THRESHOLD_CROSSING,
        layer: MessageLayer.L0,
        severityNorm: 1.0,
        urgencyNorm: 1.0,
        rollingMean: baseline,
        baselineFrozen: this.frozenBaseline !== null,
        rateOfChangeMPerMin,
        reason: `Confirmed danger threshold crossed (${waterLevelM.toFixed(2)} m >= ${this.thresholds.dangerWaterLevelM.toFixed(2)} m prototype setting; baseline frozen at ${baseline.toFixed(2)} m). Classified L0.`,
      };
    }

    // 5. Rapid deterioration -> L0
    if (
      rateOfChangeMPerMin >= this.thresholds.rapidRiseRateMPerMin &&
      waterLevelM >= this.thresholds.watchWaterLevelM * 0.85
    ) {
      return {
        classification: SensorClassification.RAPID_DETERIORATION,
        layer: MessageLayer.L0,
        severityNorm: 0.92,
        urgencyNorm: 0.95,
        rollingMean: baseline,
        baselineFrozen: this.frozenBaseline !== null,
        rateOfChangeMPerMin,
        reason: `Rapid deterioration detected (+${rateOfChangeMPerMin.toFixed(2)} m/min >= ${this.thresholds.rapidRiseRateMPerMin.toFixed(2)} m/min prototype limit). Classified L0.`,
      };
    }

    // 6. Gradual deterioration (above frozen baseline or Watch level) -> L1
    if (
      waterLevelM >= this.thresholds.watchWaterLevelM ||
      rateOfChangeMPerMin >= this.thresholds.gradualRiseRateMPerMin ||
      (this.frozenBaseline !== null && waterLevelM - this.frozenBaseline >= 0.25)
    ) {
      const severityNorm = Math.min(
        0.85,
        0.45 + Math.max(0, waterLevelM - baseline) / 3.0
      );
      return {
        classification: SensorClassification.GRADUAL_DETERIORATION,
        layer: MessageLayer.L1,
        severityNorm,
        urgencyNorm: 0.65,
        rollingMean: baseline,
        baselineFrozen: this.frozenBaseline !== null,
        rateOfChangeMPerMin,
        reason: `Gradual deterioration above ${this.frozenBaseline !== null ? 'frozen ' : ''}baseline (${baseline.toFixed(2)} m → ${waterLevelM.toFixed(2)} m, +${rateOfChangeMPerMin.toFixed(2)} m/min). Classified L1 trend.`,
      };
    }

    // 7. Normal variation -> L2 background log
    return {
      classification: SensorClassification.NORMAL_VARIATION,
      layer: MessageLayer.L2,
      severityNorm: 0.15,
      urgencyNorm: 0.1,
      rollingMean: baseline,
      baselineFrozen: false,
      rateOfChangeMPerMin,
      reason: `Normal sensor variation (${waterLevelM.toFixed(2)} m within baseline ${baseline.toFixed(2)} m). Logged as L2 background telemetry.`,
    };
  }
}
