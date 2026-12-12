import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Pause,
  Play,
  Send,
  Square,
  Upload,
} from 'lucide-react';
import { getTemplateDownloadUrl, phase2Api } from '../core/apiClient';
import { getPhase2ScenarioLabel } from '../core/phase2Classifier';
import {
  BackendStateSnapshot,
  DatasetFormat,
  Phase2ScenarioType,
} from '../core/phase2Types';
import { LocalhostWarningBanner, SessionPairingBar } from './Phase2Common';

const DUPLICATE_ERROR_EXAMPLE_CSV = [
  'record_id,station_id,timestamp,pm25_ugm3,aqi,co_ppm,temperature_c,battery_pct',
  'DUP-01,AQ-CHECK-01,2026-04-12T12:00:00Z,28.4,68,1.5,26.1,92',
  'DUP-01,AQ-CHECK-01,2026-04-12T12:05:00Z,52.0,104,3.1,26.4,91',
  'DUP-02,AQ-CHECK-01,2026-04-12T12:00:00Z,84.0,154,5.4,26.9,90',
  'BAD-03,AQ-CHECK-01,2026-04-12T12:10:00Z,,180,9.0,27.0,115',
  'OK-04,AQ-CHECK-01,2026-04-12T12:15:00Z,172.0,232,27.2,28.4,88',
].join('\n');

export const SenderWorkspace: React.FC<{
  state: BackendStateSnapshot;
  wsConnected: boolean;
  onStateSync: (next: BackendStateSnapshot) => void;
  onJoinSession: (code: string) => Promise<void>;
  onOpenReceiver: () => void;
}> = ({ state, wsConnected, onStateSync, onJoinSession, onOpenReceiver }) => {
  const [scenario, setScenario] = useState<Phase2ScenarioType>(state.selectedScenario);
  const [stationId, setStationId] = useState('STN-01');
  const [filename, setFilename] = useState('telemetry.csv');
  const [format, setFormat] = useState<DatasetFormat>('CSV');
  const [rawContent, setRawContent] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setScenario(state.selectedScenario);
  }, [state.selectedScenario]);

  const handleFilePick = (file: File | undefined) => {
    if (!file) return;
    setFilename(file.name);
    const detected: DatasetFormat = file.name.toLowerCase().endsWith('.json') ? 'JSON' : 'CSV';
    setFormat(detected);
    const reader = new FileReader();
    reader.onload = () => {
      setRawContent(typeof reader.result === 'string' ? reader.result : '');
      setNotice({ kind: 'ok', text: `Loaded local file "${file.name}". Click Validate & Load.` });
    };
    reader.readAsText(file);
  };

  const handleLoadSample = async (sampleId: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const sample = await phase2Api.loadSample(sampleId);
      setScenario(sample.scenario);
      setStationId(sample.stationId);
      setFilename(sample.filename);
      setFormat(sample.format);
      setRawContent(sample.rawContent);

      const res = await phase2Api.uploadDataset({
        filename: sample.filename,
        rawContent: sample.rawContent,
        format: sample.format,
        scenario: sample.scenario,
        defaultStationId: sample.stationId,
      });
      onStateSync(res.state);
      setNotice({
        kind: 'ok',
        text: `Loaded sample "${sample.label}" (${res.validation.validRows} valid rows ready).`,
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to load sample dataset.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleLoadDuplicateExample = async () => {
    setBusy(true);
    setNotice(null);
    try {
      setScenario('AIR_QUALITY');
      setStationId('AQ-CHECK-01');
      setFilename('duplicate-validation-test.csv');
      setFormat('CSV');
      setRawContent(DUPLICATE_ERROR_EXAMPLE_CSV);

      const res = await phase2Api.uploadDataset({
        filename: 'duplicate-validation-test.csv',
        rawContent: DUPLICATE_ERROR_EXAMPLE_CSV,
        format: 'CSV',
        scenario: 'AIR_QUALITY',
        defaultStationId: 'AQ-CHECK-01',
      });
      onStateSync(res.state);
      setNotice({
        kind: 'ok',
        text: `Loaded validation showcase: ${res.validation.validRows} valid, ${res.validation.duplicateCount} duplicates, ${res.validation.invalidRows} total flagged.`,
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Validation showcase failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleValidateAndUpload = async () => {
    if (!rawContent.trim()) {
      setNotice({ kind: 'err', text: 'Paste CSV/JSON telemetry or pick a sample dataset first.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const res = await phase2Api.uploadDataset({
        filename,
        rawContent,
        format,
        scenario,
        defaultStationId: stationId,
      });
      onStateSync(res.state);
      setNotice({
        kind: res.validation.validRows > 0 ? 'ok' : 'err',
        text: `Dataset ${res.validation.validationStatus}: ${res.validation.validRows} valid, ${res.validation.duplicateCount} duplicate, ${res.validation.invalidRows} rejected.`,
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Upload failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitOnce = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await phase2Api.submitOnce();
      onStateSync(res.state);
      setNotice({ kind: 'ok', text: 'Submitted next valid telemetry row to Laptop A.' });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Submit failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleReplayAction = async (
    action: 'start' | 'pause' | 'resume' | 'stop'
  ) => {
    setBusy(true);
    setNotice(null);
    try {
      const next =
        action === 'start'
          ? await phase2Api.startReplay()
          : action === 'pause'
          ? await phase2Api.pauseReplay()
          : action === 'resume'
          ? await phase2Api.resumeReplay()
          : await phase2Api.stopReplay();
      onStateSync(next);
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Replay action failed.' });
    } finally {
      setBusy(false);
    }
  };

  const activeDataset = state.activeDataset;
  const replay = state.replay;
  const progressPct =
    replay.totalRecords > 0
      ? Math.round((replay.submittedRecords / replay.totalRecords) * 100)
      : 0;

  return (
    <div className="space-y-6">
      <LocalhostWarningBanner sessionId={state.sessionId} />

      <SessionPairingBar
        sessionId={state.sessionId}
        sessionLabel={state.sessionLabel}
        scenario={state.selectedScenario}
        wsConnected={wsConnected}
        onJoinSession={onJoinSession}
      />

      {/* Scenario, Templates, and Sample Loader */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <div className="text-xs font-semibold text-blue-700">Laptop B · Remote Sender</div>
            <h1 className="mt-1 text-xl font-bold text-slate-900">
              Dataset Upload, Validation & Live Replay
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              Choose a monitoring scenario, download clean templates, validate against duplicate or
              missing fields, and stream into Laptop A.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenReceiver}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap"
          >
            View Laptop A Receiver
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-4">
          <div>
            <label htmlFor="sender-scenario" className="block text-xs font-medium text-slate-600">
              Monitoring Scenario
            </label>
            <select
              id="sender-scenario"
              value={scenario}
              onChange={(e) => setScenario(e.target.value as Phase2ScenarioType)}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="FLOOD">Flood Monitoring</option>
              <option value="AIR_QUALITY">Air Quality Monitoring</option>
              <option value="SMART_WASTE">Smart Waste Monitoring</option>
            </select>
          </div>

          <div>
            <label htmlFor="sender-station" className="block text-xs font-medium text-slate-600">
              Default Station ID
            </label>
            <input
              id="sender-station"
              type="text"
              value={stationId}
              onChange={(e) => setStationId(e.target.value.toUpperCase())}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900"
            />
          </div>

          <div>
            <label htmlFor="sender-file" className="block text-xs font-medium text-slate-600">
              Upload CSV / JSON File
            </label>
            <input
              id="sender-file"
              type="file"
              accept=".csv,.json,text/csv,application/json"
              onChange={(e) => handleFilePick(e.target.files?.[0])}
              className="mt-1 block w-full text-xs text-slate-600 file:mr-2 file:rounded-lg file:border file:border-slate-200 file:bg-slate-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-100"
            />
          </div>

          <div>
            <div className="text-xs font-medium text-slate-600">Downloadable Templates</div>
            <div className="mt-1 flex items-center gap-2">
              <a
                href={getTemplateDownloadUrl(scenario, 'CSV')}
                download
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                CSV Template
              </a>
              <a
                href={getTemplateDownloadUrl(scenario, 'JSON')}
                download
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                JSON Template
              </a>
            </div>
          </div>
        </div>

        {/* Built-in Sample Datasets */}
        <div className="mt-5 border-t border-slate-200 pt-4">
          <div className="text-xs font-medium text-slate-500">Load Sample Telemetry Stream</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {state.sampleDatasets.map((s) => (
              <button
                key={s.id}
                type="button"
                disabled={busy}
                onClick={() => handleLoadSample(s.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-teal-600" />
                {s.label}
              </button>
            ))}
            <button
              type="button"
              disabled={busy}
              onClick={handleLoadDuplicateExample}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-100 disabled:opacity-50"
            >
              <AlertCircle className="h-3.5 w-3.5 text-amber-700" />
              Load Duplicate & Error Example
            </button>
          </div>
        </div>

        {/* Raw Content & Submit */}
        <div className="mt-5 grid gap-5 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <div className="flex items-center justify-between">
              <label htmlFor="dataset-raw" className="text-xs font-medium text-slate-600">
                Dataset Payload ({filename} · {format})
              </label>
              <div className="flex gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => setFormat('CSV')}
                  className={`rounded px-2 py-0.5 font-medium ${
                    format === 'CSV' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  CSV
                </button>
                <button
                  type="button"
                  onClick={() => setFormat('JSON')}
                  className={`rounded px-2 py-0.5 font-medium ${
                    format === 'JSON' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  JSON
                </button>
              </div>
            </div>
            <textarea
              id="dataset-raw"
              rows={7}
              value={rawContent}
              onChange={(e) => setRawContent(e.target.value)}
              placeholder="Paste CSV or JSON telemetry rows, upload a file, or load a sample dataset above..."
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800 focus:border-teal-600 focus:bg-white focus:outline-none"
            />
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={handleValidateAndUpload}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                Validate & Load Dataset
              </button>
              {notice && (
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                    notice.kind === 'ok' ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {notice.kind === 'ok' ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  )}
                  {notice.text}
                </span>
              )}
            </div>
          </div>

          {/* Replay & Live Stream Controls */}
          <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50 p-5 lg:col-span-5">
            <div>
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">Streaming & Replay Controls</h2>
                <span className="font-mono text-xs font-semibold text-teal-700">
                  {replay.status}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Active stream: {replay.datasetName ?? 'None'} · {getPhase2ScenarioLabel(replay.scenario)}
              </p>

              <div className="mt-4">
                <div className="flex justify-between text-xs text-slate-600">
                  <span>Progress</span>
                  <span className="font-mono tabular-nums">
                    {replay.submittedRecords} / {replay.totalRecords} ({progressPct}%)
                  </span>
                </div>
                <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full bg-teal-600 transition-all"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy || replay.totalRecords === 0}
                  onClick={handleSubmitOnce}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  Submit Once
                </button>
                <button
                  type="button"
                  disabled={busy || replay.totalRecords === 0 || replay.status === 'RUNNING'}
                  onClick={() => handleReplayAction('start')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  Start Replay
                </button>
                {replay.status === 'RUNNING' ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleReplayAction('pause')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <Pause className="h-3.5 w-3.5" />
                    Pause
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy || replay.status !== 'PAUSED'}
                    onClick={() => handleReplayAction('resume')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Resume
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy || (replay.status !== 'RUNNING' && replay.status !== 'PAUSED')}
                  onClick={() => handleReplayAction('stop')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  <Square className="h-3.5 w-3.5" />
                  Stop
                </button>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-slate-200 pt-3">
              <span className="text-xs text-slate-500">Replay Speed</span>
              <div className="flex gap-1">
                {[0.5, 1, 2, 4].map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={async () => {
                      const next = await phase2Api.setReplaySpeed(spd);
                      onStateSync(next);
                    }}
                    className={`rounded px-2 py-1 font-mono text-xs ${
                      replay.speed === spd
                        ? 'bg-slate-900 font-semibold text-white'
                        : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Validation & Duplicate Preview Table */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Validation & Duplicate Check Preview
            </h2>
            <p className="text-xs text-slate-500">
              Duplicate record IDs or station+timestamp pairs and invalid sensor fields are flagged
              before submission.
            </p>
          </div>
          {activeDataset && (
            <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
              <span className="text-slate-600">Total: {activeDataset.totalRows}</span>
              <span className="font-semibold text-emerald-700">
                Valid: {activeDataset.validRows}
              </span>
              <span className="font-semibold text-amber-700">
                Duplicates: {activeDataset.duplicateCount}
              </span>
              <span className="font-semibold text-red-700">
                Rejected: {activeDataset.invalidRows}
              </span>
            </div>
          )}
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-3 py-2 font-medium">#</th>
                <th className="px-3 py-2 font-medium">Record ID</th>
                <th className="px-3 py-2 font-medium">Station</th>
                <th className="px-3 py-2 font-medium">Timestamp</th>
                <th className="px-3 py-2 font-medium">Primary Telemetry</th>
                <th className="px-3 py-2 text-right font-medium">Battery</th>
                <th className="px-3 py-2 font-medium">Validation Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!activeDataset || activeDataset.rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-slate-400">
                    Load a sample or validate a CSV/JSON dataset to inspect rows.
                  </td>
                </tr>
              ) : (
                activeDataset.rows.slice(0, 40).map((r) => {
                  const telemetry =
                    r.scenario === 'FLOOD'
                      ? `Water ${r.waterLevelM ?? '—'}m · Rise ${r.riseRateMPerMin ?? '—'}m/m · Rain ${r.rainfallMmHr ?? '—'}`
                      : r.scenario === 'AIR_QUALITY'
                      ? `PM2.5 ${r.pm25Ugm3 ?? '—'}µg/m³ · AQI ${r.aqi ?? '—'} · CO ${r.coPpm ?? '—'}ppm`
                      : `Fill ${r.fillLevelPct ?? '—'}% · CH4 ${r.methanePpm ?? '—'}ppm · Temp ${r.temperatureC ?? '—'}°C`;
                  return (
                    <tr key={r.rowIndex} className={r.valid ? '' : 'bg-red-50/40'}>
                      <td className="px-3 py-2 font-mono text-slate-500 tabular-nums">
                        {r.rowIndex}
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-900">{r.recordId}</td>
                      <td className="px-3 py-2 font-mono text-slate-700">{r.stationId}</td>
                      <td className="px-3 py-2 font-mono text-slate-600">{r.timestamp}</td>
                      <td className="px-3 py-2 font-mono text-slate-700 tabular-nums">
                        {telemetry}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {r.batteryPct}%
                      </td>
                      <td className="px-3 py-2">
                        {r.valid ? (
                          <span className="font-medium text-emerald-700">Valid</span>
                        ) : (
                          <span className="font-medium text-red-700">
                            {r.isDuplicate ? 'Duplicate: ' : 'Error: '}
                            {r.errors.join(' ')}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Recent Submission History */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="text-base font-bold text-slate-900">Submission History</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-3 py-2 font-medium">Dataset</th>
                <th className="px-3 py-2 font-medium">Scenario</th>
                <th className="px-3 py-2 font-medium">Mode</th>
                <th className="px-3 py-2 text-right font-medium">Records</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Submitted At</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {state.submissionHistory.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-5 text-center text-slate-400">
                    No submissions dispatched in this session yet.
                  </td>
                </tr>
              ) : (
                state.submissionHistory.slice(0, 12).map((sub) => (
                  <tr key={sub.submissionId}>
                    <td className="px-3 py-2 font-medium text-slate-800">{sub.datasetName}</td>
                    <td className="px-3 py-2 text-slate-600">
                      {getPhase2ScenarioLabel(sub.scenario)}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-600">{sub.mode}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {sub.validRecordCount}
                    </td>
                    <td className="px-3 py-2 font-medium text-teal-700">{sub.processingStatus}</td>
                    <td className="px-3 py-2 font-mono text-slate-500">
                      {new Date(sub.submittedAtIso).toLocaleTimeString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
