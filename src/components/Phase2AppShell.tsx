import React, { useEffect, useRef, useState } from 'react';
import { getWsUrl, phase2Api, setActiveSessionId } from '../core/apiClient';
import { BackendStateSnapshot, Phase2ScenarioType } from '../core/phase2Types';
import { ReceiverWorkspace } from './ReceiverWorkspace';
import { RoleSelectorPage } from './RoleSelectorPage';
import { SenderWorkspace } from './SenderWorkspace';

export type Phase2ViewRoute = 'hub' | 'submit' | 'dashboard';

export const Phase2AppShell: React.FC<{
  route: Phase2ViewRoute;
  onNavigateRoute: (route: Phase2ViewRoute) => void;
  onBackToPhase1: () => void;
}> = ({ route, onNavigateRoute, onBackToPhase1 }) => {
  const [state, setState] = useState<BackendStateSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let active = true;
    phase2Api
      .getState()
      .then((snap) => {
        if (!active) return;
        setState(snap);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to reach WindowWise backend.');
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const sid = state?.sessionId;
    if (!sid) return;

    const ws = new WebSocket(getWsUrl(sid));
    wsRef.current = ws;

    ws.onopen = () => {
      setWsConnected(true);
      ws.send(JSON.stringify({ type: 'session:join', sessionId: sid }));
    };
    ws.onclose = () => setWsConnected(false);
    ws.onerror = () => setWsConnected(false);
    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg?.type === 'state:update' && msg.data) {
          setState(msg.data as BackendStateSnapshot);
        }
      } catch {
        // ignore non-json message
      }
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [state?.sessionId]);

  const handleCreateSession = async (
    label: string,
    scenario: Phase2ScenarioType
  ) => {
    const res = await phase2Api.createSession({ label, scenario });
    setState(res.state);
    setError(null);
  };

  const handleJoinSession = async (code: string) => {
    try {
      const res = await phase2Api.joinSession(code);
      setActiveSessionId(res.sessionId);
      setState(res.state);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Session code not found.');
    }
  };

  const handleStartGuidedDemo = async (scenario: Phase2ScenarioType) => {
    const next = await phase2Api.startGuidedDemo(scenario);
    setState(next);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Three-Zone Phase 2 Navigation */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6 md:gap-8 md:py-3.5">
          <button
            type="button"
            onClick={() => onNavigateRoute('hub')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            WindowWise
          </button>

          <nav className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex">
            <button
              type="button"
              onClick={() => onNavigateRoute('hub')}
              className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                route === 'hub'
                  ? 'border-teal-600 text-slate-900'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Session Hub
            </button>
            <button
              type="button"
              onClick={() => onNavigateRoute('submit')}
              className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                route === 'submit'
                  ? 'border-teal-600 text-slate-900'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Laptop B Sender
            </button>
            <button
              type="button"
              onClick={() => onNavigateRoute('dashboard')}
              className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                route === 'dashboard'
                  ? 'border-teal-600 text-slate-900'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Laptop A Receiver
            </button>
            <button
              type="button"
              onClick={onBackToPhase1}
              className="border-b-2 border-transparent py-1 text-slate-500 transition-colors hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              Phase 1 Simulator
            </button>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() =>
                onNavigateRoute(route === 'dashboard' ? 'submit' : 'dashboard')
              }
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {route === 'dashboard' ? 'Open Sender' : 'Open Receiver'}
            </button>
          </div>
        </div>
        <nav className="flex items-center gap-4 overflow-x-auto border-t border-slate-100 px-4 py-2 text-xs font-medium text-slate-600 md:hidden">
          <button
            type="button"
            onClick={() => onNavigateRoute('hub')}
            className={`whitespace-nowrap shrink-0 ${route === 'hub' ? 'font-semibold text-teal-700' : ''}`}
          >
            Session Hub
          </button>
          <button
            type="button"
            onClick={() => onNavigateRoute('submit')}
            className={`whitespace-nowrap shrink-0 ${route === 'submit' ? 'font-semibold text-teal-700' : ''}`}
          >
            Laptop B Sender
          </button>
          <button
            type="button"
            onClick={() => onNavigateRoute('dashboard')}
            className={`whitespace-nowrap shrink-0 ${route === 'dashboard' ? 'font-semibold text-teal-700' : ''}`}
          >
            Laptop A Receiver
          </button>
          <button
            type="button"
            onClick={onBackToPhase1}
            className="whitespace-nowrap shrink-0 text-slate-500"
          >
            Phase 1
          </button>
        </nav>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        {error && (
          <div className="mb-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
            {error}
          </div>
        )}

        {!state ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
            Connecting to WindowWise live session server...
          </div>
        ) : route === 'hub' ? (
          <RoleSelectorPage
            state={state}
            wsConnected={wsConnected}
            onCreateSession={handleCreateSession}
            onJoinSession={handleJoinSession}
            onEnterSender={() => onNavigateRoute('submit')}
            onEnterReceiver={() => onNavigateRoute('dashboard')}
            onStartGuidedDemo={handleStartGuidedDemo}
            onBackToPhase1={onBackToPhase1}
          />
        ) : route === 'submit' ? (
          <SenderWorkspace
            state={state}
            wsConnected={wsConnected}
            onStateSync={setState}
            onJoinSession={handleJoinSession}
            onOpenReceiver={() => onNavigateRoute('dashboard')}
          />
        ) : (
          <ReceiverWorkspace
            state={state}
            wsConnected={wsConnected}
            onStateSync={setState}
            onJoinSession={handleJoinSession}
          />
        )}
      </main>
    </div>
  );
};
