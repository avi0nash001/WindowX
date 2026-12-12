import {
  DatasetFormat,
  DatasetRowInput,
  DatasetTemplateSpec,
  ParsedDatasetResult,
  Phase2ScenarioType,
  SampleDatasetItem,
} from './phase2Types';

export function sanitizeStationId(raw: unknown, fallback = 'STN-01'): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
  return cleaned.length > 0 ? cleaned : fallback;
}

export function deriveNumericDeviceId(stationId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < stationId.length; i++) {
    hash ^= stationId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return 100 + ((hash >>> 0) % 900);
}

export const SAMPLE_DATASETS: SampleDatasetItem[] = [
  {
    id: 'flood-flash-surge-csv',
    label: 'Flash Flood Surge (CSV)',
    filename: 'flash-flood-surge.csv',
    format: 'CSV',
    scenario: 'FLOOD',
    stationId: 'RIVER-NORTH-01',
    description: 'Normal river baseline escalating into warning rise rates and a critical 3.85m crest.',
    rawContent: [
      'record_id,station_id,timestamp,water_level_m,rise_rate_m_per_min,rainfall_mm_hr,temperature_c,battery_pct',
      'FL-101,RIVER-NORTH-01,2026-04-12T08:00:00Z,1.42,0.03,14.2,24.1,91',
      'FL-102,RIVER-NORTH-01,2026-04-12T08:05:00Z,1.51,0.04,19.5,24.0,90',
      'FL-103,RIVER-NORTH-01,2026-04-12T08:10:00Z,2.44,0.22,52.0,23.6,89',
      'FL-104,RIVER-NORTH-01,2026-04-12T08:15:00Z,2.78,0.29,68.4,23.4,88',
      'FL-105,RIVER-NORTH-01,2026-04-12T08:20:00Z,3.85,0.54,94.0,23.0,87',
      'FL-106,RIVER-NORTH-01,2026-04-12T08:25:00Z,3.41,0.18,61.0,23.1,86',
      'FL-107,RIVER-NORTH-01,2026-04-12T08:30:00Z,2.60,-0.12,28.0,23.3,85',
    ].join('\n'),
  },
  {
    id: 'flood-multi-basin-json',
    label: 'Multi-Station Flood Basin (JSON)',
    filename: 'multi-station-flood-basin.json',
    format: 'JSON',
    scenario: 'FLOOD',
    stationId: 'BASIN-EAST-04',
    description: 'JSON telemetry stream across two river gauges with an isolated physical outlier fault.',
    rawContent: JSON.stringify(
      [
        {
          record_id: 'MB-201',
          station_id: 'BASIN-EAST-04',
          timestamp: '2026-04-12T09:00:00Z',
          water_level_m: 1.65,
          rise_rate_m_per_min: 0.05,
          rainfall_mm_hr: 21.0,
          battery_pct: 84,
        },
        {
          record_id: 'MB-202',
          station_id: 'BASIN-WEST-02',
          timestamp: '2026-04-12T09:02:00Z',
          water_level_m: 2.52,
          rise_rate_m_per_min: 0.24,
          rainfall_mm_hr: 58.0,
          battery_pct: 79,
        },
        {
          record_id: 'MB-203',
          station_id: 'BASIN-EAST-04',
          timestamp: '2026-04-12T09:04:00Z',
          water_level_m: 11.8,
          rise_rate_m_per_min: 3.1,
          rainfall_mm_hr: 24.0,
          battery_pct: 83,
        },
        {
          record_id: 'MB-204',
          station_id: 'BASIN-WEST-02',
          timestamp: '2026-04-12T09:06:00Z',
          water_level_m: 3.64,
          rise_rate_m_per_min: 0.49,
          rainfall_mm_hr: 88.0,
          battery_pct: 77,
        },
        {
          record_id: 'MB-205',
          station_id: 'BASIN-EAST-04',
          timestamp: '2026-04-12T09:08:00Z',
          water_level_m: 3.22,
          rise_rate_m_per_min: 0.39,
          rainfall_mm_hr: 76.5,
          battery_pct: 82,
        },
      ],
      null,
      2
    ),
  },
  {
    id: 'air-quality-smoke-csv',
    label: 'Industrial Smoke & Air Quality (CSV)',
    filename: 'industrial-air-quality.csv',
    format: 'CSV',
    scenario: 'AIR_QUALITY',
    stationId: 'AQ-SECTOR-07',
    description: 'PM2.5, AQI, and CO readings moving from clean air into a hazardous industrial smoke plume.',
    rawContent: [
      'record_id,station_id,timestamp,pm25_ugm3,aqi,co_ppm,temperature_c,battery_pct',
      'AQ-301,AQ-SECTOR-07,2026-04-12T10:00:00Z,18.4,46,0.9,26.4,93',
      'AQ-302,AQ-SECTOR-07,2026-04-12T10:05:00Z,24.1,62,1.4,26.8,92',
      'AQ-303,AQ-SECTOR-07,2026-04-12T10:10:00Z,74.5,142,6.2,27.3,91',
      'AQ-304,AQ-SECTOR-07,2026-04-12T10:15:00Z,188.0,244,18.4,28.1,90',
      'AQ-305,AQ-SECTOR-07,2026-04-12T10:20:00Z,232.6,296,29.5,28.9,89',
      'AQ-306,AQ-SECTOR-07,2026-04-12T10:25:00Z,92.0,158,7.1,27.5,88',
    ].join('\n'),
  },
  {
    id: 'smart-waste-bins-json',
    label: 'Municipal Smart Waste Bins (JSON)',
    filename: 'municipal-smart-waste.json',
    format: 'JSON',
    scenario: 'SMART_WASTE',
    stationId: 'BIN-MARKET-12',
    description: 'Container fill level, methane (CH4 ppm), and internal temperature across downtown bins.',
    rawContent: JSON.stringify(
      [
        {
          record_id: 'SW-401',
          station_id: 'BIN-MARKET-12',
          timestamp: '2026-04-12T11:00:00Z',
          fill_level_pct: 42.0,
          methane_ppm: 140,
          temperature_c: 26.5,
          battery_pct: 89,
        },
        {
          record_id: 'SW-402',
          station_id: 'BIN-HARBOR-03',
          timestamp: '2026-04-12T11:05:00Z',
          fill_level_pct: 79.5,
          methane_ppm: 510,
          temperature_c: 34.2,
          battery_pct: 84,
        },
        {
          record_id: 'SW-403',
          station_id: 'BIN-MARKET-12',
          timestamp: '2026-04-12T11:10:00Z',
          fill_level_pct: 94.0,
          methane_ppm: 980,
          temperature_c: 57.4,
          battery_pct: 87,
        },
        {
          record_id: 'SW-404',
          station_id: 'BIN-HARBOR-03',
          timestamp: '2026-04-12T11:15:00Z',
          fill_level_pct: 91.2,
          methane_ppm: 640,
          temperature_c: 39.0,
          battery_pct: 82,
        },
      ],
      null,
      2
    ),
  },
];

export function getDatasetTemplate(
  scenario: Phase2ScenarioType,
  format: DatasetFormat
): DatasetTemplateSpec {
  const slug = scenario.toLowerCase().replace(/_/g, '-');
  if (format === 'JSON') {
    const sample =
      scenario === 'FLOOD'
        ? [
            {
              record_id: 'FL-001',
              station_id: 'RIVER-NORTH-01',
              timestamp: '2026-04-12T08:00:00Z',
              water_level_m: 1.45,
              rise_rate_m_per_min: 0.04,
              rainfall_mm_hr: 16.0,
              temperature_c: 24.0,
              battery_pct: 92,
            },
            {
              record_id: 'FL-002',
              station_id: 'RIVER-NORTH-01',
              timestamp: '2026-04-12T08:05:00Z',
              water_level_m: 3.45,
              rise_rate_m_per_min: 0.48,
              rainfall_mm_hr: 84.0,
              temperature_c: 23.2,
              battery_pct: 90,
            },
          ]
        : scenario === 'AIR_QUALITY'
        ? [
            {
              record_id: 'AQ-001',
              station_id: 'AQ-SECTOR-07',
              timestamp: '2026-04-12T08:00:00Z',
              pm25_ugm3: 22.5,
              aqi: 58,
              co_ppm: 1.2,
              temperature_c: 26.0,
              battery_pct: 91,
            },
            {
              record_id: 'AQ-002',
              station_id: 'AQ-SECTOR-07',
              timestamp: '2026-04-12T08:05:00Z',
              pm25_ugm3: 176.0,
              aqi: 230,
              co_ppm: 26.4,
              temperature_c: 28.4,
              battery_pct: 89,
            },
          ]
        : [
            {
              record_id: 'SW-001',
              station_id: 'BIN-MARKET-12',
              timestamp: '2026-04-12T08:00:00Z',
              fill_level_pct: 44.0,
              methane_ppm: 160,
              temperature_c: 27.0,
              battery_pct: 90,
            },
            {
              record_id: 'SW-002',
              station_id: 'BIN-MARKET-12',
              timestamp: '2026-04-12T08:05:00Z',
              fill_level_pct: 93.5,
              methane_ppm: 940,
              temperature_c: 56.5,
              battery_pct: 88,
            },
          ];

    return {
      scenario,
      format: 'JSON',
      filename: `windowwise-${slug}-template.json`,
      mimeType: 'application/json; charset=utf-8',
      content: JSON.stringify(sample, null, 2),
    };
  }

  const csvRows =
    scenario === 'FLOOD'
      ? [
          'record_id,station_id,timestamp,water_level_m,rise_rate_m_per_min,rainfall_mm_hr,temperature_c,battery_pct',
          'FL-001,RIVER-NORTH-01,2026-04-12T08:00:00Z,1.45,0.04,16.0,24.0,92',
          'FL-002,RIVER-NORTH-01,2026-04-12T08:05:00Z,3.45,0.48,84.0,23.2,90',
        ]
      : scenario === 'AIR_QUALITY'
      ? [
          'record_id,station_id,timestamp,pm25_ugm3,aqi,co_ppm,temperature_c,battery_pct',
          'AQ-001,AQ-SECTOR-07,2026-04-12T08:00:00Z,22.5,58,1.2,26.0,91',
          'AQ-002,AQ-SECTOR-07,2026-04-12T08:05:00Z,176.0,230,26.4,28.4,89',
        ]
      : [
          'record_id,station_id,timestamp,fill_level_pct,methane_ppm,temperature_c,battery_pct',
          'SW-001,BIN-MARKET-12,2026-04-12T08:00:00Z,44.0,160,27.0,90',
          'SW-002,BIN-MARKET-12,2026-04-12T08:05:00Z,93.5,940,56.5,88',
        ];

  return {
    scenario,
    format: 'CSV',
    filename: `windowwise-${slug}-template.csv`,
    mimeType: 'text/csv; charset=utf-8',
    content: csvRows.join('\n'),
  };
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function toOptionalNum(val: unknown): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const n = Number(val);
  return Number.isFinite(n) ? n : undefined;
}

export function parseAndValidateDataset(params: {
  filename: string;
  rawContent: string;
  format?: DatasetFormat;
  scenario: Phase2ScenarioType;
  defaultStationId?: string;
}): ParsedDatasetResult {
  const defaultStationId = sanitizeStationId(params.defaultStationId, 'STN-01');
  const trimmed = (params.rawContent || '').trim();
  const detectedFormat: DatasetFormat =
    params.format ??
    (params.filename.toLowerCase().endsWith('.json') ||
    trimmed.startsWith('[') ||
    trimmed.startsWith('{')
      ? 'JSON'
      : 'CSV');

  const topErrors: string[] = [];
  let rawObjects: Array<Record<string, unknown>> = [];

  if (!trimmed) {
    return {
      filename: params.filename,
      format: detectedFormat,
      scenario: params.scenario,
      defaultStationId,
      validationStatus: 'INVALID',
      totalRows: 0,
      validRows: 0,
      invalidRows: 0,
      duplicateCount: 0,
      errors: ['Dataset content is empty.'],
      rows: [],
    };
  }

  if (detectedFormat === 'JSON') {
    try {
      const parsed = JSON.parse(trimmed);
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.records)
        ? parsed.records
        : Array.isArray(parsed?.rows)
        ? parsed.rows
        : null;
      if (!list) {
        topErrors.push('JSON dataset must be an array of objects (or { "records": [...] }).');
      } else {
        rawObjects = list.filter(
          (item: unknown): item is Record<string, unknown> =>
            Boolean(item) && typeof item === 'object' && !Array.isArray(item)
        );
        if (rawObjects.length === 0) {
          topErrors.push('JSON array contains no telemetry record objects.');
        }
      }
    } catch (err) {
      topErrors.push(
        `Invalid JSON syntax: ${err instanceof Error ? err.message : 'parse error'}`
      );
    }
  } else {
    const lines = trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length < 2) {
      topErrors.push('CSV dataset must include a header row and at least one data row.');
    } else {
      const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
      for (let i = 1; i < lines.length; i++) {
        const cols = splitCsvLine(lines[i]);
        const obj: Record<string, unknown> = {};
        headers.forEach((h, idx) => {
          obj[h] = cols[idx] ?? '';
        });
        rawObjects.push(obj);
      }
    }
  }

  if (topErrors.length > 0) {
    return {
      filename: params.filename,
      format: detectedFormat,
      scenario: params.scenario,
      defaultStationId,
      validationStatus: 'INVALID',
      totalRows: 0,
      validRows: 0,
      invalidRows: 0,
      duplicateCount: 0,
      errors: topErrors,
      rows: [],
    };
  }

  const seenRecordIds = new Set<string>();
  const seenStationTimestamp = new Set<string>();
  const rows: DatasetRowInput[] = [];
  let duplicateCount = 0;

  rawObjects.forEach((obj, idx) => {
    const rowErrors: string[] = [];
    const rawRecId =
      typeof obj.record_id === 'string' && obj.record_id.trim()
        ? obj.record_id.trim()
        : typeof obj.recordId === 'string' && obj.recordId.trim()
        ? obj.recordId.trim()
        : `ROW-${idx + 1}`;

    const stationId = sanitizeStationId(
      obj.station_id ?? obj.stationId ?? defaultStationId,
      defaultStationId
    );
    const timestamp =
      typeof obj.timestamp === 'string' && obj.timestamp.trim()
        ? obj.timestamp.trim()
        : '';

    if (!timestamp) {
      rowErrors.push('Missing timestamp.');
    }

    const batteryRaw = toOptionalNum(obj.battery_pct ?? obj.batteryPct);
    const batteryPct = batteryRaw ?? 85;
    if (batteryRaw === undefined) {
      rowErrors.push('Missing numeric battery_pct.');
    } else if (batteryRaw < 0 || batteryRaw > 100) {
      rowErrors.push('battery_pct must be between 0 and 100.');
    }

    const temperatureC = toOptionalNum(obj.temperature_c ?? obj.temperatureC);
    const waterLevelM = toOptionalNum(obj.water_level_m ?? obj.waterLevelM);
    const riseRateMPerMin = toOptionalNum(
      obj.rise_rate_m_per_min ?? obj.riseRateMPerMin
    );
    const rainfallMmHr = toOptionalNum(obj.rainfall_mm_hr ?? obj.rainfallMmHr);
    const pm25Ugm3 = toOptionalNum(obj.pm25_ugm3 ?? obj.pm25Ugm3 ?? obj.pm25);
    const aqi = toOptionalNum(obj.aqi);
    const coPpm = toOptionalNum(obj.co_ppm ?? obj.coPpm ?? obj.co);
    const fillLevelPct = toOptionalNum(obj.fill_level_pct ?? obj.fillLevelPct);
    const methanePpm = toOptionalNum(obj.methane_ppm ?? obj.methanePpm);

    if (params.scenario === 'FLOOD') {
      if (waterLevelM === undefined) {
        rowErrors.push('Flood dataset requires numeric water_level_m.');
      }
    } else if (params.scenario === 'AIR_QUALITY') {
      if (pm25Ugm3 === undefined) {
        rowErrors.push('Air Quality dataset requires numeric pm25_ugm3.');
      }
      if (aqi === undefined) {
        rowErrors.push('Air Quality dataset requires numeric aqi.');
      }
    } else {
      if (fillLevelPct === undefined) {
        rowErrors.push('Smart Waste dataset requires numeric fill_level_pct.');
      }
      if (methanePpm === undefined) {
        rowErrors.push('Smart Waste dataset requires numeric methane_ppm.');
      }
    }

    // Duplicate detection on record_id and (station_id, timestamp)
    let isDuplicate = false;
    const explicitIdProvided =
      (typeof obj.record_id === 'string' && obj.record_id.trim().length > 0) ||
      (typeof obj.recordId === 'string' && obj.recordId.trim().length > 0);

    if (explicitIdProvided && seenRecordIds.has(rawRecId.toUpperCase())) {
      isDuplicate = true;
      rowErrors.push(`Duplicate record_id "${rawRecId}".`);
    }
    const stationTsKey = timestamp ? `${stationId}::${timestamp}` : '';
    if (!isDuplicate && stationTsKey && seenStationTimestamp.has(stationTsKey)) {
      isDuplicate = true;
      rowErrors.push(`Duplicate reading for ${stationId} at ${timestamp}.`);
    }

    if (explicitIdProvided) seenRecordIds.add(rawRecId.toUpperCase());
    if (stationTsKey) seenStationTimestamp.add(stationTsKey);
    if (isDuplicate) duplicateCount += 1;

    rows.push({
      rowIndex: idx + 1,
      recordId: rawRecId,
      stationId,
      scenario: params.scenario,
      timestamp: timestamp || `Row ${idx + 1}`,
      batteryPct,
      waterLevelM,
      riseRateMPerMin,
      rainfallMmHr,
      pm25Ugm3,
      aqi,
      coPpm,
      fillLevelPct,
      methanePpm,
      temperatureC,
      valid: rowErrors.length === 0,
      isDuplicate,
      errors: rowErrors,
    });
  });

  const validRows = rows.filter((r) => r.valid).length;
  const invalidRows = rows.length - validRows;
  const validationStatus: ParsedDatasetResult['validationStatus'] =
    validRows === 0 ? 'INVALID' : invalidRows > 0 ? 'PARTIAL' : 'VALID';

  return {
    filename: params.filename,
    format: detectedFormat,
    scenario: params.scenario,
    defaultStationId,
    validationStatus,
    totalRows: rows.length,
    validRows,
    invalidRows,
    duplicateCount,
    errors: topErrors,
    rows,
  };
}
