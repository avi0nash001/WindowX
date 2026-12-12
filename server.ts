import express, { Request, Response } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import { createServer as createViteServer } from 'vite';
import { BackendSessionManager, sanitizeSessionId } from './src/core/backendSession';
import {
  getDatasetTemplate,
  SAMPLE_DATASETS,
} from './src/core/datasetIngestion';
import {
  DatasetFormat,
  NetworkConfigPatch,
  NotificationChannel,
  Phase2ScenarioType,
  Phase2ThresholdsConfig,
} from './src/core/phase2Types';
import { Phase2DatabaseStore } from './src/core/phase2Store';
import { RetryProfile, MessageLayer } from './src/core/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const store = new Phase2DatabaseStore();
const sessions = new Map<string, BackendSessionManager>();
const replayTimers = new Map<string, NodeJS.Timeout>();

// Hydrate persisted sessions on server boot
for (const row of store.loadAllSessions()) {
  try {
    const restored = BackendSessionManager.fromSerialized(row.payloadJson);
    sessions.set(restored.sessionId, restored);
  } catch (err) {
    console.warn(`Skipped corrupted persisted session ${row.sessionId}:`, err);
  }
}

let defaultSessionId =
  sessions.size > 0
    ? Array.from(sessions.keys())[0]
    : 'WW-PRIMARY1';

if (!sessions.has(defaultSessionId)) {
  const initial = new BackendSessionManager(defaultSessionId, {
    label: 'Primary Field Session',
    scenario: 'FLOOD',
  });
  sessions.set(initial.sessionId, initial);
  persistSession(initial);
}

function persistSession(session: BackendSessionManager): void {
  store.saveSession({
    sessionId: session.sessionId,
    label: session.sessionLabel,
    scenario: session.selectedScenario,
    createdAtIso: session.createdAtIso,
    updatedAtIso: new Date().toISOString(),
    recordCount: session.ingestedRecords.length,
    alertCount: session.alerts.length,
    payloadJson: session.serialize(),
  });
}

function parsePhase2Scenario(raw: unknown, fallback: Phase2ScenarioType = 'FLOOD'): Phase2ScenarioType {
  if (raw === 'AIR_QUALITY' || raw === 'SMART_WASTE' || raw === 'FLOOD') {
    return raw;
  }
  return fallback;
}

function resolveSessionFromRequest(req: Request): BackendSessionManager | null {
  const rawCode =
    (typeof req.query.sessionId === 'string' && req.query.sessionId) ||
    (typeof req.headers['x-windowwise-session'] === 'string' && req.headers['x-windowwise-session']) ||
    (typeof req.body?.sessionId === 'string' && req.body.sessionId) ||
    defaultSessionId;

  const clean = sanitizeSessionId(rawCode);
  if (!clean) return sessions.get(defaultSessionId) ?? null;
  return sessions.get(clean) ?? null;
}

interface TaggedWebSocket extends WebSocket {
  sessionId?: string;
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  // Optional split-deployment exact-origin CORS
  const allowedOrigin = process.env.ALLOWED_ORIGIN?.trim();
  if (allowedOrigin) {
    app.use((req, res, next) => {
      const reqOrigin = req.headers.origin;
      if (reqOrigin && reqOrigin === allowedOrigin) {
        res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-WindowWise-Session');
      }
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  function snapshotForClient(session: BackendSessionManager) {
    const snap = session.getSnapshot();
    snap.availableSessions = store.listSessionSummaries();
    return snap;
  }

  function broadcastSessionState(session: BackendSessionManager): void {
    persistSession(session);
    const payload = JSON.stringify({
      type: 'state:update',
      sessionId: session.sessionId,
      timestamp: new Date().toISOString(),
      data: snapshotForClient(session),
    });
    for (const rawClient of wss.clients) {
      const client = rawClient as TaggedWebSocket;
      if (client.readyState === WebSocket.OPEN && client.sessionId === session.sessionId) {
        client.send(payload);
      }
    }
  }

  function clearReplayTimer(sessionId: string): void {
    const t = replayTimers.get(sessionId);
    if (t) {
      clearTimeout(t);
      replayTimers.delete(sessionId);
    }
  }

  function scheduleNextReplayTick(session: BackendSessionManager): void {
    clearReplayTimer(session.sessionId);
    if (session.replayStatus !== 'RUNNING') return;
    const delayMs = Math.max(150, Math.round(900 / session.replaySpeed));
    const timer = setTimeout(() => {
      if (session.replayStatus !== 'RUNNING') return;
      const { emittedAlert } = session.stepReplayTick();
      if (emittedAlert && emittedAlert.layer === MessageLayer.L0 && session.notificationConfig.autoDispatchOnL0) {
        void session.dispatchNotificationsForAlert(emittedAlert).then(() => {
          broadcastSessionState(session);
        });
      }
      broadcastSessionState(session);
      if (session.replayStatus === 'RUNNING') {
        scheduleNextReplayTick(session);
      }
    }, delayMs);
    replayTimers.set(session.sessionId, timer);
  }

  wss.on('connection', (rawWs, req) => {
    const ws = rawWs as TaggedWebSocket;
    let requestedSessionId: string | null = null;
    try {
      const reqUrl = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
      requestedSessionId = sanitizeSessionId(reqUrl.searchParams.get('sessionId'));
    } catch {
      requestedSessionId = null;
    }

    const initialSession =
      (requestedSessionId && sessions.get(requestedSessionId)) ||
      sessions.get(defaultSessionId) ||
      Array.from(sessions.values())[0];

    if (initialSession) {
      ws.sessionId = initialSession.sessionId;
      ws.send(
        JSON.stringify({
          type: 'state:update',
          sessionId: initialSession.sessionId,
          timestamp: new Date().toISOString(),
          data: snapshotForClient(initialSession),
        })
      );
    }

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; sessionId?: string };
        if (msg?.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', timestamp: new Date().toISOString() }));
        } else if (msg?.type === 'session:join' || msg?.type === 'request:state') {
          const targetCode = sanitizeSessionId(msg.sessionId) ?? ws.sessionId ?? defaultSessionId;
          const targetSession = sessions.get(targetCode);
          if (targetSession) {
            ws.sessionId = targetSession.sessionId;
            ws.send(
              JSON.stringify({
                type: 'state:update',
                sessionId: targetSession.sessionId,
                timestamp: new Date().toISOString(),
                data: snapshotForClient(targetSession),
              })
            );
          } else {
            ws.send(
              JSON.stringify({
                type: 'session:error',
                error: `Session code "${targetCode}" not found.`,
              })
            );
          }
        }
      } catch {
        // Ignore malformed WS payloads
      }
    });
  });

  // Health & session endpoints
  app.get('/api/health', (_req: Request, res: Response) => {
    const active = sessions.get(defaultSessionId);
    res.json({
      ok: true,
      sessionId: active?.sessionId ?? defaultSessionId,
      sessionCount: sessions.size,
      wsClients: wss.clients.size,
    });
  });

  app.get('/api/sessions', (_req: Request, res: Response) => {
    res.json({
      defaultSessionId,
      sessions: store.listSessionSummaries(),
    });
  });

  app.post('/api/sessions', (req: Request, res: Response) => {
    const body = req.body ?? {};
    const label =
      typeof body.label === 'string' && body.label.trim().length > 0
        ? body.label.trim().slice(0, 60)
        : `Field Session ${sessions.size + 1}`;
    const scenario = parsePhase2Scenario(body.scenario, 'FLOOD');
    const created = new BackendSessionManager(undefined, { label, scenario });
    sessions.set(created.sessionId, created);
    defaultSessionId = created.sessionId;
    persistSession(created);
    res.status(201).json({
      sessionId: created.sessionId,
      state: snapshotForClient(created),
    });
  });

  app.post('/api/sessions/:code/join', (req: Request, res: Response) => {
    const code = sanitizeSessionId(req.params.code);
    if (!code) {
      res.status(400).json({ error: 'Enter a valid Session Code (at least 3 alphanumeric characters).' });
      return;
    }
    const target = sessions.get(code);
    if (!target) {
      res.status(404).json({ error: `Session "${code}" not found. Create a session on Laptop A or verify the code.` });
      return;
    }
    res.json({
      sessionId: target.sessionId,
      state: snapshotForClient(target),
    });
  });

  app.get('/api/state', (req: Request, res: Response) => {
    const session = resolveSessionFromRequest(req);
    if (!session) {
      res.status(404).json({ error: 'Session code not found.' });
      return;
    }
    res.json(snapshotForClient(session));
  });

  // Samples & downloadable templates
  app.get('/api/samples/:id', (req: Request, res: Response) => {
    const sample = SAMPLE_DATASETS.find((s) => s.id === req.params.id);
    if (!sample) {
      res.status(404).json({ error: 'Sample dataset not found.' });
      return;
    }
    res.json(sample);
  });

  app.get('/api/templates/:scenario/:format', (req: Request, res: Response) => {
    const rawScenario = String(req.params.scenario || '').toUpperCase();
    const rawFormat = String(req.params.format || '').toUpperCase();
    const scenario = parsePhase2Scenario(rawScenario, 'FLOOD');
    const format: DatasetFormat = rawFormat === 'JSON' ? 'JSON' : 'CSV';
    const tpl = getDatasetTemplate(scenario, format);
    res.setHeader('Content-Type', tpl.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${tpl.filename}"`);
    res.send(tpl.content);
  });

  // Dataset validation & upload (Laptop B)
  app.post('/api/datasets/validate', (req: Request, res: Response) => {
    const session = resolveSessionFromRequest(req);
    if (!session) {
      res.status(404).json({ error: 'Session code not found.' });
      return;
    }
    const body = req.body ?? {};
    const filename = typeof body.filename === 'string' ? body.filename : 'dataset.csv';
    const rawContent = typeof body.rawContent === 'string' ? body.rawContent : '';
    const format: DatasetFormat | undefined =
      body.format === 'CSV' || body.format === 'JSON' ? body.format : undefined;
    const scenario = parsePhase2Scenario(body.scenario, session.selectedScenario);
    const defaultStationId =
      typeof body.defaultStationId === 'string' ? body.defaultStationId : 'STN-01';

    const result = session.validateDataset({
      filename,
      rawContent,
      format,
      scenario,
      defaultStationId,
    });
    res.json(result);
  });

  app.post('/api/datasets/upload', (req: Request, res: Response) => {
    const session = resolveSessionFromRequest(req);
    if (!session) {
      res.status(404).json({ error: 'Session code not found.' });
      return;
    }
    const body = req.body ?? {};
    if (typeof body.rawContent !== 'string' || body.rawContent.trim().length === 0) {
      res.status(400).json({ error: 'Dataset content is required.' });
      return;
    }
    clearReplayTimer(session.sessionId);
    const filename = typeof body.filename === 'string' ? body.filename : 'dataset.csv';
    const format: DatasetFormat | undefined =
      body.format === 'CSV' || body.format === 'JSON' ? body.format : undefined;
    const scenario = parsePhase2Scenario(body.scenario, session.selectedScenario);
    const defaultStationId =
      typeof body.defaultStationId === 'string' ? body.defaultStationId : 'STN-01';
    const senderId = typeof body.senderId === 'string' ? body.senderId : undefined;

    const parsed = session.uploadDataset({
      filename,
      rawContent: body.rawContent,
      format,
      scenario,
      defaultStationId,
      senderId,
    });

    broadcastSessionState(session);
    res.json({
      validation: parsed,
      state: snapshotForClient(session),
    });
  });

  app.post('/api/datasets/submit-once', async (req: Request, res: Response) => {
    const session = resolveSessionFromRequest(req);
    if (!session) {
      res.status(404).json({ error: 'Session code not found.' });
      return;
    }
    clearReplayTimer(session.sessionId);
    const result = session.submitOnce();
    if (!result) {
      res.status(400).json({ error: 'No valid dataset loaded to submit.' });
      return;
    }
    if (
      result.emittedAlert &&
      result.emittedAlert.layer === MessageLayer.L0 &&
      session.notificationConfig.autoDispatchOnL0
    ) {
      await session.dispatchNotificationsForAlert(result.emittedAlert);
    }
    broadcastSessionState(session);
    res.json({
      submitted: result.record,
      state: snapshotForClient(session),
    });
  });

  // Replay Controls (Laptop B)
  app.post('/api/replay/start', (req: Request, res: Response) => {
    const session = resolveSessionFromRequest(req);
    if (!session) {
      res.status(404).json({ error: 'Session code not found.' });
      return;
    }
    const ok = session.startReplay('REPLAY');
    if (!ok) {
      res.status(400).json({ error: 'Upload a dataset with valid rows before starting replay.' });
      return;
    }
    broadcastSessionState(session);
    scheduleNextReplayTick(session);
    res.json(snapshotForClient(session));
  });

  app.post('/api/replay/pause', (req: Request, res: Response) => {
    const session = resolveSessionFromRequest(req);
    if (!session) {
      res.status(404).json({ error: 'Session code not found.' });
      return;
    }
    clearReplayTimer(session.sessionId);
    session.pauseReplay();
    broadcastSessionState(session);
    res.json(snapshotForClient(session));
  });

  app.post('/api/replay/resume', (req: Request, res: Response) => {
    const session = resolveSessionFromRequest(req);
    if (!session) {
      res.status(404).json({ error: 'Session code not found.' });
      return;
    }
    const ok = session.resumeReplay();
    if (!ok) {
      res.status(400).json({ error: 'Replay is not paused.' });
      return;
    }
    broadcastSessionState(session);
    scheduleNextReplayTick(session);
    res.json(snapshotForClient(session));
  });

  app.post('/api/replay/stop', (req: Request, res: Response) => {
    const session = resolveSessionFromRequest(req);
    if (!session) {
      res.status(404).json({ error: 'Session code not found.' });
      return;
    }
    clearReplayTimer(session.sessionId);
    session.stopReplay();
    broadcastSessionState(session);
    res.json(snapshotForClient(session));
  });

  app.post('/api/replay/speed', (req: Request, res: Response) => {
    const session = resolveSessionFromRequest(req);
    if (!session) {
      res.status(404).json({ error: 'Session code not found.' });
      return;
    }
    const speed = Number(req.body?.speed ?? 1);
    if (!Number.isFinite(speed) || speed <= 0) {
      res.status(400).json({ error: 'Invalid replay speed.' });
      return;
    }
    session.setReplaySpeed(speed);
    if (session.replayStatus === 'RUNNING') {
      scheduleNextReplayTick(session);
    }
    broadcastSessionState(session);
    res.json(snapshotForClient(session));
  });

  // Thresholds & Notifications (Laptop A)
  app.post('/api/thresholds', (req: Request, res: Response) => {
    const session = resolveSessionFromRequest(req);
    if (!session) {
      res.status(404).json({ error: 'Session code not found.' });
      return;
    }
    const patch = (req.body?.thresholds ?? req.body ?? {}) as Partial<Phase2ThresholdsConfig>;
    session.updateThresholds(patch);
    broadcastSessionState(session);
    res.json(snapshotForClient(session));
  });

  app.post('/api/notifications/config', (req: Request, res: Response) => {
    const session = resolveSessionFromRequest(req);
    if (!session) {
      res.status(404).json({ error: 'Session code not found.' });
      return;
    }
    session.updateNotificationConfig(req.body ?? {});
    broadcastSessionState(session);
    res.json(snapshotForClient(session));
  });

  app.post('/api/notifications/test', async (req: Request, res: Response) => {
    const session = resolveSessionFromRequest(req);
    if (!session) {
      res.status(404).json({ error: 'Session code not found.' });
      return;
    }
    const ch =
      req.body?.channel === 'EMAIL' || req.body?.channel === 'SMS' || req.body?.channel === 'WHATSAPP'
        ? (req.body.channel as NotificationChannel)
        : undefined;
    const deliveries = await session.dispatchTestNotification(ch);
    broadcastSessionState(session);
    res.json({
      deliveries,
      state: snapshotForClient(session),
    });
  });

  // Alerts Centre (Laptop A)
  app.post('/api/alerts/:id/ack', (req: Request, res: Response) => {
    const session = resolveSessionFromRequest(req);
    if (!session) {
      res.status(404).json({ error: 'Session code not found.' });
      return;
    }
    const alertId = String(req.params.id || '').trim();
    const operatorName =
      typeof req.body?.operatorName === 'string' && req.body.operatorName.trim().length > 0
        ? req.body.operatorName.trim().slice(0, 60)
        : 'Receiver Operator (Laptop A)';
    const updated = session.acknowledgeAlert(alertId, operatorName);
    if (!updated) {
      res.status(404).json({ error: 'Alert not found.' });
      return;
    }
    broadcastSessionState(session);
    res.json({
      alert: updated,
      state: snapshotForClient(session),
    });
  });

  // Network Simulator & Dual Scheduler Controls (Laptop A)
  app.post('/api/network/config', (req: Request, res: Response) => {
    const session = resolveSessionFromRequest(req);
    if (!session) {
      res.status(404).json({ error: 'Session code not found.' });
      return;
    }
    const body = req.body ?? {};
    const patch: NetworkConfigPatch = {};
    if (body.packetLossRate !== undefined && Number.isFinite(Number(body.packetLossRate))) {
      patch.packetLossRate = Number(body.packetLossRate);
    }
    if (body.ackLossRate !== undefined && Number.isFinite(Number(body.ackLossRate))) {
      patch.ackLossRate = Number(body.ackLossRate);
    }
    if (body.windowMode === 'AUTO_SEEDED' || body.windowMode === 'MANUAL') {
      patch.windowMode = body.windowMode;
    }
    if (body.minWindowSec !== undefined && Number.isFinite(Number(body.minWindowSec))) {
      patch.minWindowSec = Number(body.minWindowSec);
    }
    if (body.maxWindowSec !== undefined && Number.isFinite(Number(body.maxWindowSec))) {
      patch.maxWindowSec = Number(body.maxWindowSec);
    }
    if (
      body.retryProfile === RetryProfile.ADAPTIVE ||
      body.retryProfile === RetryProfile.EMERGENCY ||
      body.retryProfile === RetryProfile.NORMAL ||
      body.retryProfile === RetryProfile.LOW_BATTERY
    ) {
      patch.retryProfile = body.retryProfile;
    }
    if (body.linkBitrateBps !== undefined && Number.isFinite(Number(body.linkBitrateBps))) {
      patch.linkBitrateBps = Number(body.linkBitrateBps);
    }
    if (body.seed !== undefined && Number.isFinite(Number(body.seed))) {
      patch.seed = Number(body.seed);
    }

    session.updateNetworkConfig(patch);
    broadcastSessionState(session);
    res.json(snapshotForClient(session));
  });

  app.post('/api/network/window/toggle', (req: Request, res: Response) => {
    const session = resolveSessionFromRequest(req);
    if (!session) {
      res.status(404).json({ error: 'Session code not found.' });
      return;
    }
    session.toggleManualWindow();
    broadcastSessionState(session);
    res.json(snapshotForClient(session));
  });

  app.post('/api/sim/step', (req: Request, res: Response) => {
    const session = resolveSessionFromRequest(req);
    if (!session) {
      res.status(404).json({ error: 'Session code not found.' });
      return;
    }
    const ticks = Number(req.body?.ticks ?? 10);
    session.stepSimulation(Number.isFinite(ticks) ? ticks : 10);
    broadcastSessionState(session);
    res.json(snapshotForClient(session));
  });

  app.post('/api/sim/run-to-end', (req: Request, res: Response) => {
    const session = resolveSessionFromRequest(req);
    if (!session) {
      res.status(404).json({ error: 'Session code not found.' });
      return;
    }
    session.runSimulationToEnd();
    broadcastSessionState(session);
    res.json(snapshotForClient(session));
  });

  app.post('/api/sim/reset', (req: Request, res: Response) => {
    const session = resolveSessionFromRequest(req);
    if (!session) {
      res.status(404).json({ error: 'Session code not found.' });
      return;
    }
    clearReplayTimer(session.sessionId);
    session.resetSession();
    broadcastSessionState(session);
    res.json(snapshotForClient(session));
  });

  app.post('/api/demo/guided', (req: Request, res: Response) => {
    const session = resolveSessionFromRequest(req);
    if (!session) {
      res.status(404).json({ error: 'Session code not found.' });
      return;
    }
    clearReplayTimer(session.sessionId);
    const scenario = parsePhase2Scenario(req.body?.scenario, session.selectedScenario);
    session.startGuidedDemo(scenario);
    broadcastSessionState(session);
    scheduleNextReplayTick(session);
    res.json(snapshotForClient(session));
  });

  // CSV History Export
  app.get('/api/history/export', (req: Request, res: Response) => {
    const session = resolveSessionFromRequest(req);
    if (!session) {
      res.status(404).json({ error: 'Session code not found.' });
      return;
    }
    const stationId = typeof req.query.stationId === 'string' ? req.query.stationId : undefined;
    const scenario = typeof req.query.scenario === 'string' ? req.query.scenario : undefined;
    const csv = session.exportHistoryCsv({ stationId, scenario });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="windowwise-${session.sessionId.toLowerCase()}-history.csv"`
    );
    res.send(csv);
  });

  // Frontend middleware / static serving
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`WindowWise server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start WindowWise server:', err);
  process.exit(1);
});
