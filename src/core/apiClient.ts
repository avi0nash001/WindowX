import {
  BackendStateSnapshot,
  DatasetFormat,
  NetworkConfigPatch,
  NotificationChannel,
  NotificationChannelConfig,
  NotificationDeliveryEntry,
  ParsedDatasetResult,
  Phase2ScenarioType,
  Phase2ThresholdsConfig,
  SessionSummaryInfo,
} from './phase2Types';

const API_BASE = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL || '').replace(
  /\/$/,
  ''
);
const EXPLICIT_WS_BASE = (
  (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_WS_URL || ''
).replace(/\/$/, '');

let activeSessionId: string | null = null;

export function getInitialSessionFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('session');
  return raw ? raw.trim().toUpperCase() : null;
}

export function getActiveSessionId(): string | null {
  if (!activeSessionId) {
    activeSessionId = getInitialSessionFromUrl();
  }
  return activeSessionId;
}

export function setActiveSessionId(sessionId: string | null): void {
  activeSessionId = sessionId ? sessionId.trim().toUpperCase() : null;
  if (typeof window !== 'undefined' && activeSessionId) {
    const url = new URL(window.location.href);
    url.searchParams.set('session', activeSessionId);
    window.history.replaceState({}, '', url.toString());
  }
}

function buildApiUrl(path: string): string {
  const base = `${API_BASE}${path}`;
  const sid = getActiveSessionId();
  if (!sid || path.includes('sessionId=')) return base;
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}sessionId=${encodeURIComponent(sid)}`;
}

async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const sid = getActiveSessionId();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (sid) {
    headers['X-WindowWise-Session'] = sid;
  }

  const res = await fetch(buildApiUrl(path), {
    ...init,
    headers,
  });

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const errBody = await res.json();
      if (errBody?.error) message = String(errBody.error);
    } catch {
      // ignore non-json error response
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export function getWsUrl(sessionId?: string | null): string {
  const sid = sessionId ?? getActiveSessionId();
  let base: string;
  if (EXPLICIT_WS_BASE) {
    base = EXPLICIT_WS_BASE;
  } else if (API_BASE) {
    const u = new URL(API_BASE);
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    u.pathname = '/ws';
    base = u.toString().replace(/\/$/, '');
  } else {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    base = `${proto}//${window.location.host}/ws`;
  }
  return sid ? `${base}?sessionId=${encodeURIComponent(sid)}` : base;
}

export function getTemplateDownloadUrl(
  scenario: Phase2ScenarioType,
  format: DatasetFormat
): string {
  return `${API_BASE}/api/templates/${encodeURIComponent(scenario)}/${encodeURIComponent(format)}`;
}

export function getHistoryExportUrl(filters?: {
  stationId?: string;
  scenario?: string;
}): string {
  const params = new URLSearchParams();
  const sid = getActiveSessionId();
  if (sid) params.set('sessionId', sid);
  if (filters?.stationId && filters.stationId !== 'ALL') {
    params.set('stationId', filters.stationId);
  }
  if (filters?.scenario && filters.scenario !== 'ALL') {
    params.set('scenario', filters.scenario);
  }
  return `${API_BASE}/api/history/export?${params.toString()}`;
}

export const phase2Api = {
  getState: async (): Promise<BackendStateSnapshot> => {
    const state = await apiJson<BackendStateSnapshot>('/api/state');
    if (state.sessionId) setActiveSessionId(state.sessionId);
    return state;
  },

  listSessions: (): Promise<{
    defaultSessionId: string;
    sessions: SessionSummaryInfo[];
  }> => apiJson('/api/sessions'),

  createSession: async (params: {
    label: string;
    scenario: Phase2ScenarioType;
  }): Promise<{ sessionId: string; state: BackendStateSnapshot }> => {
    const res = await apiJson<{ sessionId: string; state: BackendStateSnapshot }>(
      '/api/sessions',
      {
        method: 'POST',
        body: JSON.stringify(params),
      }
    );
    setActiveSessionId(res.sessionId);
    return res;
  },

  joinSession: async (
    code: string
  ): Promise<{ sessionId: string; state: BackendStateSnapshot }> => {
    const clean = code.trim().toUpperCase();
    const res = await apiJson<{ sessionId: string; state: BackendStateSnapshot }>(
      `/api/sessions/${encodeURIComponent(clean)}/join`,
      {
        method: 'POST',
      }
    );
    setActiveSessionId(res.sessionId);
    return res;
  },

  loadSample: (
    sampleId: string
  ): Promise<{
    id: string;
    label: string;
    filename: string;
    format: DatasetFormat;
    scenario: Phase2ScenarioType;
    stationId: string;
    description: string;
    rawContent: string;
  }> => apiJson(`/api/samples/${encodeURIComponent(sampleId)}`),

  validateDataset: (params: {
    filename: string;
    rawContent: string;
    format?: DatasetFormat;
    scenario: Phase2ScenarioType;
    defaultStationId?: string;
  }): Promise<ParsedDatasetResult> =>
    apiJson('/api/datasets/validate', {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  uploadDataset: (params: {
    filename: string;
    rawContent: string;
    format?: DatasetFormat;
    scenario: Phase2ScenarioType;
    defaultStationId?: string;
    senderId?: string;
  }): Promise<{ validation: ParsedDatasetResult; state: BackendStateSnapshot }> =>
    apiJson('/api/datasets/upload', {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  submitOnce: (): Promise<{ submitted: unknown; state: BackendStateSnapshot }> =>
    apiJson('/api/datasets/submit-once', { method: 'POST' }),

  startReplay: (): Promise<BackendStateSnapshot> =>
    apiJson('/api/replay/start', { method: 'POST' }),

  pauseReplay: (): Promise<BackendStateSnapshot> =>
    apiJson('/api/replay/pause', { method: 'POST' }),

  resumeReplay: (): Promise<BackendStateSnapshot> =>
    apiJson('/api/replay/resume', { method: 'POST' }),

  stopReplay: (): Promise<BackendStateSnapshot> =>
    apiJson('/api/replay/stop', { method: 'POST' }),

  setReplaySpeed: (speed: number): Promise<BackendStateSnapshot> =>
    apiJson('/api/replay/speed', {
      method: 'POST',
      body: JSON.stringify({ speed }),
    }),

  updateThresholds: (
    thresholds: Partial<Phase2ThresholdsConfig>
  ): Promise<BackendStateSnapshot> =>
    apiJson('/api/thresholds', {
      method: 'POST',
      body: JSON.stringify({ thresholds }),
    }),

  updateNotificationConfig: (
    patch: Partial<NotificationChannelConfig>
  ): Promise<BackendStateSnapshot> =>
    apiJson('/api/notifications/config', {
      method: 'POST',
      body: JSON.stringify(patch),
    }),

  testNotification: (
    channel?: NotificationChannel
  ): Promise<{ deliveries: NotificationDeliveryEntry[]; state: BackendStateSnapshot }> =>
    apiJson('/api/notifications/test', {
      method: 'POST',
      body: JSON.stringify({ channel }),
    }),

  acknowledgeAlert: (
    alertId: string,
    operatorName?: string
  ): Promise<{ alert: unknown; state: BackendStateSnapshot }> =>
    apiJson(`/api/alerts/${encodeURIComponent(alertId)}/ack`, {
      method: 'POST',
      body: JSON.stringify({ operatorName }),
    }),

  updateNetworkConfig: (patch: NetworkConfigPatch): Promise<BackendStateSnapshot> =>
    apiJson('/api/network/config', {
      method: 'POST',
      body: JSON.stringify(patch),
    }),

  toggleManualWindow: (): Promise<BackendStateSnapshot> =>
    apiJson('/api/network/window/toggle', { method: 'POST' }),

  stepSimulation: (ticks = 10): Promise<BackendStateSnapshot> =>
    apiJson('/api/sim/step', {
      method: 'POST',
      body: JSON.stringify({ ticks }),
    }),

  runToEnd: (): Promise<BackendStateSnapshot> =>
    apiJson('/api/sim/run-to-end', { method: 'POST' }),

  resetSession: (): Promise<BackendStateSnapshot> =>
    apiJson('/api/sim/reset', { method: 'POST' }),

  startGuidedDemo: (scenario?: Phase2ScenarioType): Promise<BackendStateSnapshot> =>
    apiJson('/api/demo/guided', {
      method: 'POST',
      body: JSON.stringify({ scenario }),
    }),
};
