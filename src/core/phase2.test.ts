import test from 'node:test';
import assert from 'node:assert/strict';
import { BackendSessionManager } from './backendSession';
import {
  getDatasetTemplate,
  parseAndValidateDataset,
  SAMPLE_DATASETS,
} from './datasetIngestion';
import { Phase2DatabaseStore } from './phase2Store';
import { MessageLayer } from './types';

test('Dataset parsing validates FLOOD, AIR_QUALITY, and SMART_WASTE and flags duplicates', () => {
  for (const sample of SAMPLE_DATASETS) {
    const parsed = parseAndValidateDataset({
      filename: sample.filename,
      rawContent: sample.rawContent,
      format: sample.format,
      scenario: sample.scenario,
      defaultStationId: sample.stationId,
    });
    assert.equal(parsed.validationStatus, 'VALID');
    assert.equal(parsed.duplicateCount, 0);
    assert.ok(parsed.validRows > 0);
  }

  // Duplicate record_id and (station_id, timestamp) check
  const csvWithDuplicates = [
    'record_id,station_id,timestamp,pm25_ugm3,aqi,co_ppm,temperature_c,battery_pct',
    'AQ-1,AQ-01,2026-04-12T10:00:00Z,25.0,60,1.2,26.0,90',
    'AQ-1,AQ-01,2026-04-12T10:05:00Z,45.0,95,2.0,26.5,89',
    'AQ-2,AQ-01,2026-04-12T10:00:00Z,88.0,150,4.5,27.0,88',
    'AQ-3,AQ-01,2026-04-12T10:15:00Z,,120,2.2,27.0,87',
  ].join('\n');

  const res = parseAndValidateDataset({
    filename: 'dup-check.csv',
    rawContent: csvWithDuplicates,
    scenario: 'AIR_QUALITY',
    defaultStationId: 'AQ-01',
  });
  assert.equal(res.validationStatus, 'PARTIAL');
  assert.equal(res.validRows, 1);
  assert.equal(res.duplicateCount, 2);
  assert.equal(res.invalidRows, 3);
  assert.equal(res.rows[1].isDuplicate, true);
  assert.equal(res.rows[2].isDuplicate, true);
  assert.equal(res.rows[3].isDuplicate, false);
});

test('Downloadable CSV and JSON templates generate valid parseable schemas per scenario', () => {
  for (const scenario of ['FLOOD', 'AIR_QUALITY', 'SMART_WASTE'] as const) {
    for (const format of ['CSV', 'JSON'] as const) {
      const tpl = getDatasetTemplate(scenario, format);
      const parsed = parseAndValidateDataset({
        filename: tpl.filename,
        rawContent: tpl.content,
        format: tpl.format,
        scenario,
      });
      assert.equal(parsed.validationStatus, 'VALID');
      assert.equal(parsed.validRows, 2);
    }
  }
});

test('BackendSessionManager handles Flood threshold tuning, fault isolation, and alert expiry', () => {
  const session = new BackendSessionManager('WW-TEST01', {
    label: 'Flood Test',
    scenario: 'FLOOD',
  });
  session.updateThresholds({
    flood: {
      dangerLevelM: 2.5,
      warningLevelM: 1.9,
      criticalRiseRateMPerMin: 0.3,
      warningRiseRateMPerMin: 0.15,
      spikeJumpDeltaM: 1.0,
      faultOutlierM: 8.5,
      expiryMinutes: 12,
    },
  });

  const csv = [
    'record_id,station_id,timestamp,water_level_m,rise_rate_m_per_min,rainfall_mm_hr,battery_pct',
    'R1,STN-F1,2026-04-12T08:00:00Z,1.30,0.02,10,92',
    'R2,STN-F1,2026-04-12T08:05:00Z,9.80,3.20,12,91',
    'R3,STN-F1,2026-04-12T08:10:00Z,2.65,0.34,70,90',
  ].join('\n');

  session.uploadDataset({
    filename: 'flood-test.csv',
    rawContent: csv,
    scenario: 'FLOOD',
  });

  const first = session.submitOnce();
  assert.equal(first?.record.layerTriggered, MessageLayer.L2);

  const fault = session.submitOnce();
  assert.equal(fault?.record.faultInjected, true);
  assert.equal(fault?.record.layerTriggered, MessageLayer.L1);

  const crit = session.submitOnce();
  assert.equal(crit?.record.layerTriggered, MessageLayer.L0);
  assert.ok(crit?.emittedAlert);
  assert.equal(crit?.emittedAlert?.expiryStatus, 'ACTIVE');
  assert.ok(Date.parse(crit!.emittedAlert!.expiresAtIso) > Date.now());

  const acked = session.acknowledgeAlert(crit!.emittedAlert!.alertId, 'Operator A');
  assert.equal(acked?.notificationStatus, 'ACKNOWLEDGED');
  assert.equal(acked?.emergencyResolved, false);

  // Verify EXPIRED status calculation in future snapshot
  const futureSnap = session.getSnapshot(Date.now() + 20 * 60000);
  assert.equal(futureSnap.alerts[0].expiryStatus, 'EXPIRED');
});

test('BackendSessionManager supports Air Quality, Smart Waste, and Replay pause/resume/stop', () => {
  const session = new BackendSessionManager('WW-TEST02', {
    label: 'Air & Waste Test',
    scenario: 'AIR_QUALITY',
  });
  const aqSample = SAMPLE_DATASETS.find((s) => s.scenario === 'AIR_QUALITY')!;
  session.uploadDataset({
    filename: aqSample.filename,
    rawContent: aqSample.rawContent,
    format: aqSample.format,
    scenario: 'AIR_QUALITY',
  });

  assert.equal(session.startReplay('REPLAY'), true);
  session.stepReplayTick();
  session.pauseReplay();
  assert.equal(session.replayStatus, 'PAUSED');
  assert.equal(session.resumeReplay(), true);
  assert.equal(session.replayStatus, 'RUNNING');
  while (session.replayStatus === 'RUNNING') {
    session.stepReplayTick();
  }
  assert.equal(session.replayStatus, 'COMPLETED');
  assert.ok(session.alerts.some((a) => a.layer === MessageLayer.L0 && a.scenario === 'AIR_QUALITY'));

  const wasteSample = SAMPLE_DATASETS.find((s) => s.scenario === 'SMART_WASTE')!;
  session.uploadDataset({
    filename: wasteSample.filename,
    rawContent: wasteSample.rawContent,
    format: wasteSample.format,
    scenario: 'SMART_WASTE',
  });
  session.startReplay('REPLAY');
  while (session.replayStatus === 'RUNNING') {
    session.stepReplayTick();
  }
  assert.ok(session.alerts.some((a) => a.layer === MessageLayer.L0 && a.scenario === 'SMART_WASTE'));
});

test('SQLite Phase2DatabaseStore persists and restores full session state losslessly', () => {
  const store = new Phase2DatabaseStore(':memory:');
  const original = new BackendSessionManager('WW-SQL99', {
    label: 'SQLite Field Test',
    scenario: 'SMART_WASTE',
  });
  const wasteSample = SAMPLE_DATASETS.find((s) => s.scenario === 'SMART_WASTE')!;
  original.uploadDataset({
    filename: wasteSample.filename,
    rawContent: wasteSample.rawContent,
    format: wasteSample.format,
    scenario: 'SMART_WASTE',
  });
  original.submitOnce();
  original.submitOnce();
  original.submitOnce();

  store.saveSession({
    sessionId: original.sessionId,
    label: original.sessionLabel,
    scenario: original.selectedScenario,
    createdAtIso: original.createdAtIso,
    updatedAtIso: new Date().toISOString(),
    recordCount: original.ingestedRecords.length,
    alertCount: original.alerts.length,
    payloadJson: original.serialize(),
  });

  const rows = store.loadAllSessions();
  assert.equal(rows.length, 1);
  const restored = BackendSessionManager.fromSerialized(rows[0].payloadJson);
  assert.equal(restored.sessionId, 'WW-SQL99');
  assert.equal(restored.ingestedRecords.length, 3);
  assert.equal(restored.alerts.length, original.alerts.length);
  assert.deepEqual(restored.thresholds, original.thresholds);
  store.close();
});

test('Notification dispatch returns honest unconfigured message when provider secrets are unset', async () => {
  const prevResend = process.env.RESEND_API_KEY;
  const prevTwilio = process.env.TWILIO_ACCOUNT_SID;
  delete process.env.RESEND_API_KEY;
  delete process.env.TWILIO_ACCOUNT_SID;

  try {
    const session = new BackendSessionManager('WW-NTF01', {
      label: 'Notification Test',
      scenario: 'FLOOD',
    });
    session.updateNotificationConfig({
      enabledChannels: ['EMAIL', 'SMS', 'WHATSAPP'],
      recipientEmail: 'ops@example.com',
      recipientSms: '+15550101',
      recipientWhatsApp: '+15550101',
    });
    const logs = await session.dispatchTestNotification();
    assert.equal(logs.length, 3);
    for (const entry of logs) {
      assert.equal(entry.status, 'NOT_CONFIGURED');
      assert.equal(entry.message, 'Notification integration not configured.');
    }
  } finally {
    if (prevResend !== undefined) process.env.RESEND_API_KEY = prevResend;
    if (prevTwilio !== undefined) process.env.TWILIO_ACCOUNT_SID = prevTwilio;
  }
});
