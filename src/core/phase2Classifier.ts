import {
  AirQualityThresholdsConfig,
  Phase2ScenarioType,
  Phase2ThresholdsConfig,
  SmartWasteThresholdsConfig,
} from './phase2Types';
import { DEFAULT_FLOOD_THRESHOLDS } from './scenarios';
import {
  FloodThresholdsConfig,
  MessageLayer,
  SensorClassification,
} from './types';

export const DEFAULT_PHASE2_THRESHOLDS: Phase2ThresholdsConfig = {
  flood: { ...DEFAULT_FLOOD_THRESHOLDS },
  airQuality: {
    criticalPm25: 150,
    warningPm25: 55,
    criticalAqi: 200,
    warningAqi: 120,
    criticalCoPpm: 25,
    spikeJumpPm25: 180,
    expiryMinutes: 20,
  },
  smartWaste: {
    criticalFillPct: 90,
    warningFillPct: 75,
    criticalMethanePpm: 900,
    warningMethanePpm: 450,
    criticalTempC: 55,
    spikeJumpFillPct: 55,
    expiryMinutes: 30,
  },
};

export function cloneDefaultThresholds(): Phase2ThresholdsConfig {
  return {
    flood: { ...DEFAULT_PHASE2_THRESHOLDS.flood },
    airQuality: { ...DEFAULT_PHASE2_THRESHOLDS.airQuality },
    smartWaste: { ...DEFAULT_PHASE2_THRESHOLDS.smartWaste },
  };
}

function finiteOr(val: unknown, fallback: number, min = 0.01, max = 100000): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

export function mergeThresholds(
  base: Phase2ThresholdsConfig,
  patch: Partial<Phase2ThresholdsConfig>
): Phase2ThresholdsConfig {
  const f: Partial<FloodThresholdsConfig> = patch.flood ?? {};
  const a: Partial<AirQualityThresholdsConfig> = patch.airQuality ?? {};
  const w: Partial<SmartWasteThresholdsConfig> = patch.smartWaste ?? {};

  return {
    flood: {
      dangerLevelM: finiteOr(f.dangerLevelM, base.flood.dangerLevelM, 0.2, 50),
      warningLevelM: finiteOr(f.warningLevelM, base.flood.warningLevelM, 0.1, 50),
      criticalRiseRateMPerMin: finiteOr(
        f.criticalRiseRateMPerMin,
        base.flood.criticalRiseRateMPerMin,
        0.02,
        10
      ),
      warningRiseRateMPerMin: finiteOr(
        f.warningRiseRateMPerMin,
        base.flood.warningRiseRateMPerMin,
        0.01,
        10
      ),
      spikeJumpDeltaM: finiteOr(f.spikeJumpDeltaM, base.flood.spikeJumpDeltaM, 0.1, 20),
      faultOutlierM: finiteOr(f.faultOutlierM, base.flood.faultOutlierM, 1, 100),
      expiryMinutes: Math.round(finiteOr(f.expiryMinutes, base.flood.expiryMinutes, 1, 1440)),
    },
    airQuality: {
      criticalPm25: finiteOr(a.criticalPm25, base.airQuality.criticalPm25, 10, 2000),
      warningPm25: finiteOr(a.warningPm25, base.airQuality.warningPm25, 5, 2000),
      criticalAqi: finiteOr(a.criticalAqi, base.airQuality.criticalAqi, 20, 500),
      warningAqi: finiteOr(a.warningAqi, base.airQuality.warningAqi, 10, 500),
      criticalCoPpm: finiteOr(a.criticalCoPpm, base.airQuality.criticalCoPpm, 1, 500),
      spikeJumpPm25: finiteOr(a.spikeJumpPm25, base.airQuality.spikeJumpPm25, 10, 1000),
      expiryMinutes: Math.round(
        finiteOr(a.expiryMinutes, base.airQuality.expiryMinutes, 1, 1440)
      ),
    },
    smartWaste: {
      criticalFillPct: finiteOr(w.criticalFillPct, base.smartWaste.criticalFillPct, 20, 100),
      warningFillPct: finiteOr(w.warningFillPct, base.smartWaste.warningFillPct, 10, 100),
      criticalMethanePpm: finiteOr(
        w.criticalMethanePpm,
        base.smartWaste.criticalMethanePpm,
        50,
        10000
      ),
      warningMethanePpm: finiteOr(
        w.warningMethanePpm,
        base.smartWaste.warningMethanePpm,
        20,
        10000
      ),
      criticalTempC: finiteOr(w.criticalTempC, base.smartWaste.criticalTempC, 20, 150),
      spikeJumpFillPct: finiteOr(
        w.spikeJumpFillPct,
        base.smartWaste.spikeJumpFillPct,
        5,
        100
      ),
      expiryMinutes: Math.round(
        finiteOr(w.expiryMinutes, base.smartWaste.expiryMinutes, 1, 1440)
      ),
    },
  };
}

export function getPhase2ScenarioLabel(scenario: Phase2ScenarioType): string {
  if (scenario === 'AIR_QUALITY') return 'Air Quality Monitoring';
  if (scenario === 'SMART_WASTE') return 'Smart Waste Monitoring';
  return 'Flood Monitoring';
}

export interface StationEvaluationResult {
  layer: MessageLayer;
  classification: SensorClassification;
  reason: string;
  summary: string;
  baselineValue: number;
  rateOfChange: number;
  severityNorm: number;
  urgencyNorm: number;
  faultInjected: boolean;
  expiryMinutes: number;
}

export interface SerializedTrackerState {
  windowValues: number[];
  lastPrimaryValue: number | null;
  lastTick: number | null;
  baselineFrozen: boolean;
}

export class Phase2StationTracker {
  private windowValues: number[] = [];
  private lastPrimaryValue: number | null = null;
  private lastTick: number | null = null;
  private baselineFrozen = false;

  public serialize(): SerializedTrackerState {
    return {
      windowValues: [...this.windowValues],
      lastPrimaryValue: this.lastPrimaryValue,
      lastTick: this.lastTick,
      baselineFrozen: this.baselineFrozen,
    };
  }

  public static restore(state: SerializedTrackerState): Phase2StationTracker {
    const t = new Phase2StationTracker();
    t.windowValues = Array.isArray(state.windowValues) ? [...state.windowValues] : [];
    t.lastPrimaryValue = state.lastPrimaryValue ?? null;
    t.lastTick = state.lastTick ?? null;
    t.baselineFrozen = Boolean(state.baselineFrozen);
    return t;
  }

  private getRollingMean(fallback: number): number {
    if (this.windowValues.length === 0) return Number(fallback.toFixed(2));
    const sum = this.windowValues.reduce((a, b) => a + b, 0);
    return Number((sum / this.windowValues.length).toFixed(2));
  }

  private pushBaselineSample(val: number): void {
    if (this.baselineFrozen) return;
    this.windowValues.push(val);
    if (this.windowValues.length > 6) {
      this.windowValues.shift();
    }
  }

  public evaluateFlood(params: {
    stationId: string;
    waterLevelM: number;
    explicitRiseRateMPerMin?: number;
    tick: number;
    tickMs: number;
    thresholds: FloodThresholdsConfig;
  }): StationEvaluationResult {
    const { stationId, waterLevelM, explicitRiseRateMPerMin, tick, tickMs, thresholds } = params;
    const baseline = this.getRollingMean(waterLevelM);
    const dtMin =
      this.lastTick !== null
        ? Math.max(0.25, ((tick - this.lastTick) * tickMs) / 60000)
        : 1;
    const computedRate =
      this.lastPrimaryValue !== null
        ? Number(((waterLevelM - this.lastPrimaryValue) / dtMin).toFixed(2))
        : 0;
    const rate = explicitRiseRateMPerMin ?? computedRate;
    const delta = this.lastPrimaryValue !== null ? Math.abs(waterLevelM - this.lastPrimaryValue) : 0;

    // Physical outlier / sensor fault isolation
    if (waterLevelM >= thresholds.faultOutlierM || waterLevelM < 0) {
      this.baselineFrozen = true;
      this.lastTick = tick;
      return {
        layer: MessageLayer.L1,
        classification: SensorClassification.SENSOR_FAULT,
        reason: `${stationId} reading (${waterLevelM.toFixed(2)}m) exceeded physical outlier bound (${thresholds.faultOutlierM}m); baseline frozen.`,
        summary: `L1 Fault Isolated · ${stationId} ${waterLevelM.toFixed(2)}m outlier`,
        baselineValue: baseline,
        rateOfChange: rate,
        severityNorm: 0.55,
        urgencyNorm: 0.5,
        faultInjected: true,
        expiryMinutes: thresholds.expiryMinutes,
      };
    }

    const isCritical =
      waterLevelM >= thresholds.dangerLevelM ||
      rate >= thresholds.criticalRiseRateMPerMin;

    const isWarning =
      !isCritical &&
      (waterLevelM >= thresholds.warningLevelM ||
        rate >= thresholds.warningRiseRateMPerMin ||
        delta >= thresholds.spikeJumpDeltaM);

    if (isCritical) {
      this.baselineFrozen = true;
      this.lastPrimaryValue = waterLevelM;
      this.lastTick = tick;
      return {
        layer: MessageLayer.L0,
        classification: SensorClassification.CRITICAL_SPIKE,
        reason: `${stationId} flood danger: level ${waterLevelM.toFixed(2)}m (limit ${thresholds.dangerLevelM}m), rise ${rate.toFixed(2)}m/min.`,
        summary: `L0 Critical Flood · ${stationId} ${waterLevelM.toFixed(2)}m`,
        baselineValue: baseline,
        rateOfChange: rate,
        severityNorm: 1.0,
        urgencyNorm: 1.0,
        faultInjected: false,
        expiryMinutes: thresholds.expiryMinutes,
      };
    }

    this.baselineFrozen = false;
    this.lastPrimaryValue = waterLevelM;
    this.lastTick = tick;

    if (isWarning) {
      return {
        layer: MessageLayer.L1,
        classification: SensorClassification.TREND_ANOMALY,
        reason: `${stationId} flood warning trend: level ${waterLevelM.toFixed(2)}m vs baseline ${baseline.toFixed(2)}m.`,
        summary: `L1 Flood Warning · ${stationId} ${waterLevelM.toFixed(2)}m`,
        baselineValue: baseline,
        rateOfChange: rate,
        severityNorm: 0.65,
        urgencyNorm: 0.62,
        faultInjected: false,
        expiryMinutes: thresholds.expiryMinutes,
      };
    }

    this.pushBaselineSample(waterLevelM);
    return {
      layer: MessageLayer.L2,
      classification: SensorClassification.NORMAL,
      reason: `${stationId} within normal river bounds (${waterLevelM.toFixed(2)}m).`,
      summary: `L2 Flood Log · ${stationId} ${waterLevelM.toFixed(2)}m`,
      baselineValue: this.getRollingMean(waterLevelM),
      rateOfChange: rate,
      severityNorm: 0.15,
      urgencyNorm: 0.12,
      faultInjected: false,
      expiryMinutes: thresholds.expiryMinutes,
    };
  }

  public evaluateAirQuality(params: {
    stationId: string;
    pm25Ugm3: number;
    aqi: number;
    coPpm: number;
    tick: number;
    thresholds: AirQualityThresholdsConfig;
  }): StationEvaluationResult {
    const { stationId, pm25Ugm3, aqi, coPpm, tick, thresholds } = params;
    const baseline = this.getRollingMean(pm25Ugm3);
    const delta = this.lastPrimaryValue !== null ? pm25Ugm3 - this.lastPrimaryValue : 0;

    if (pm25Ugm3 > 1200 || aqi > 500 || pm25Ugm3 < 0) {
      this.baselineFrozen = true;
      this.lastTick = tick;
      return {
        layer: MessageLayer.L1,
        classification: SensorClassification.SENSOR_FAULT,
        reason: `${stationId} particulate reading (${pm25Ugm3.toFixed(1)} µg/m³) flagged as sensor fault; baseline frozen.`,
        summary: `L1 Air Sensor Fault · ${stationId} ${pm25Ugm3.toFixed(1)} µg/m³`,
        baselineValue: baseline,
        rateOfChange: Number(delta.toFixed(1)),
        severityNorm: 0.52,
        urgencyNorm: 0.48,
        faultInjected: true,
        expiryMinutes: thresholds.expiryMinutes,
      };
    }

    const isCritical =
      pm25Ugm3 >= thresholds.criticalPm25 ||
      aqi >= thresholds.criticalAqi ||
      coPpm >= thresholds.criticalCoPpm;

    const isWarning =
      !isCritical &&
      (pm25Ugm3 >= thresholds.warningPm25 ||
        aqi >= thresholds.warningAqi ||
        Math.abs(delta) >= thresholds.spikeJumpPm25);

    this.lastPrimaryValue = pm25Ugm3;
    this.lastTick = tick;

    if (isCritical) {
      this.baselineFrozen = true;
      return {
        layer: MessageLayer.L0,
        classification: SensorClassification.CRITICAL_SPIKE,
        reason: `${stationId} hazardous air quality: PM2.5 ${pm25Ugm3.toFixed(1)} µg/m³, AQI ${Math.round(aqi)}, CO ${coPpm.toFixed(1)} ppm.`,
        summary: `L0 Critical Air Alert · ${stationId} AQI ${Math.round(aqi)}`,
        baselineValue: baseline,
        rateOfChange: Number(delta.toFixed(1)),
        severityNorm: 1.0,
        urgencyNorm: 1.0,
        faultInjected: false,
        expiryMinutes: thresholds.expiryMinutes,
      };
    }

    this.baselineFrozen = false;
    if (isWarning) {
      return {
        layer: MessageLayer.L1,
        classification: SensorClassification.TREND_ANOMALY,
        reason: `${stationId} elevated air pollution trend: PM2.5 ${pm25Ugm3.toFixed(1)} µg/m³ (AQI ${Math.round(aqi)}).`,
        summary: `L1 Air Warning · ${stationId} PM2.5 ${pm25Ugm3.toFixed(1)}`,
        baselineValue: baseline,
        rateOfChange: Number(delta.toFixed(1)),
        severityNorm: 0.64,
        urgencyNorm: 0.6,
        faultInjected: false,
        expiryMinutes: thresholds.expiryMinutes,
      };
    }

    this.pushBaselineSample(pm25Ugm3);
    return {
      layer: MessageLayer.L2,
      classification: SensorClassification.NORMAL,
      reason: `${stationId} ambient air within normal bounds (PM2.5 ${pm25Ugm3.toFixed(1)} µg/m³).`,
      summary: `L2 Air Log · ${stationId} AQI ${Math.round(aqi)}`,
      baselineValue: this.getRollingMean(pm25Ugm3),
      rateOfChange: Number(delta.toFixed(1)),
      severityNorm: 0.15,
      urgencyNorm: 0.12,
      faultInjected: false,
      expiryMinutes: thresholds.expiryMinutes,
    };
  }

  public evaluateSmartWaste(params: {
    stationId: string;
    fillLevelPct: number;
    methanePpm: number;
    temperatureC: number;
    tick: number;
    thresholds: SmartWasteThresholdsConfig;
  }): StationEvaluationResult {
    const { stationId, fillLevelPct, methanePpm, temperatureC, tick, thresholds } = params;
    const baseline = this.getRollingMean(fillLevelPct);
    const delta = this.lastPrimaryValue !== null ? fillLevelPct - this.lastPrimaryValue : 0;

    if (fillLevelPct > 105 || fillLevelPct < 0 || methanePpm > 15000) {
      this.baselineFrozen = true;
      this.lastTick = tick;
      return {
        layer: MessageLayer.L1,
        classification: SensorClassification.SENSOR_FAULT,
        reason: `${stationId} ultrasonic fill reading (${fillLevelPct.toFixed(1)}%) out of physical range; baseline frozen.`,
        summary: `L1 Bin Sensor Fault · ${stationId} ${fillLevelPct.toFixed(1)}%`,
        baselineValue: baseline,
        rateOfChange: Number(delta.toFixed(1)),
        severityNorm: 0.5,
        urgencyNorm: 0.45,
        faultInjected: true,
        expiryMinutes: thresholds.expiryMinutes,
      };
    }

    const isCritical =
      fillLevelPct >= thresholds.criticalFillPct ||
      methanePpm >= thresholds.criticalMethanePpm ||
      temperatureC >= thresholds.criticalTempC;

    const isWarning =
      !isCritical &&
      (fillLevelPct >= thresholds.warningFillPct ||
        methanePpm >= thresholds.warningMethanePpm ||
        Math.abs(delta) >= thresholds.spikeJumpFillPct);

    this.lastPrimaryValue = fillLevelPct;
    this.lastTick = tick;

    if (isCritical) {
      this.baselineFrozen = true;
      return {
        layer: MessageLayer.L0,
        classification: SensorClassification.CRITICAL_SPIKE,
        reason: `${stationId} urgent dispatch: fill ${fillLevelPct.toFixed(1)}%, CH4 ${Math.round(methanePpm)} ppm, temp ${temperatureC.toFixed(1)}°C.`,
        summary: `L0 Critical Waste Alert · ${stationId} ${fillLevelPct.toFixed(0)}% full`,
        baselineValue: baseline,
        rateOfChange: Number(delta.toFixed(1)),
        severityNorm: 1.0,
        urgencyNorm: 1.0,
        faultInjected: false,
        expiryMinutes: thresholds.expiryMinutes,
      };
    }

    this.baselineFrozen = false;
    if (isWarning) {
      return {
        layer: MessageLayer.L1,
        classification: SensorClassification.TREND_ANOMALY,
        reason: `${stationId} high bin fill / gas trend: fill ${fillLevelPct.toFixed(1)}%, CH4 ${Math.round(methanePpm)} ppm.`,
        summary: `L1 Waste Warning · ${stationId} ${fillLevelPct.toFixed(0)}% full`,
        baselineValue: baseline,
        rateOfChange: Number(delta.toFixed(1)),
        severityNorm: 0.62,
        urgencyNorm: 0.58,
        faultInjected: false,
        expiryMinutes: thresholds.expiryMinutes,
      };
    }

    this.pushBaselineSample(fillLevelPct);
    return {
      layer: MessageLayer.L2,
      classification: SensorClassification.NORMAL,
      reason: `${stationId} waste container normal (fill ${fillLevelPct.toFixed(1)}%).`,
      summary: `L2 Waste Log · ${stationId} ${fillLevelPct.toFixed(0)}%`,
      baselineValue: this.getRollingMean(fillLevelPct),
      rateOfChange: Number(delta.toFixed(1)),
      severityNorm: 0.15,
      urgencyNorm: 0.12,
      faultInjected: false,
      expiryMinutes: thresholds.expiryMinutes,
    };
  }
}
