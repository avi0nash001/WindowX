import { useEffect, useState } from 'react';
import { getActiveSessionId } from './core/apiClient';
import { Phase1Workspace } from './components/Phase1Workspace';
import { Phase2AppShell, Phase2ViewRoute } from './components/Phase2AppShell';

type AppRoute = 'phase1' | 'phase2' | 'submit' | 'dashboard';

function parseRouteFromLocation(): AppRoute {
  if (typeof window === 'undefined') return 'phase1';
  const pathname = window.location.pathname.toLowerCase();
  if (pathname.startsWith('/submit')) return 'submit';
  if (pathname.startsWith('/dashboard')) return 'dashboard';
  if (pathname.startsWith('/phase2')) return 'phase2';
  return 'phase1';
}

export function App() {
  const [route, setRoute] = useState<AppRoute>(parseRouteFromLocation);

  useEffect(() => {
    const onPopState = () => setRoute(parseRouteFromLocation());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateTo = (next: AppRoute) => {
    setRoute(next);
    if (typeof window === 'undefined') return;
    if (next === 'phase1') {
      window.history.pushState({}, '', '/');
      return;
    }
    const basePath =
      next === 'submit'
        ? '/submit'
        : next === 'dashboard'
        ? '/dashboard'
        : '/phase2';
    const sid = getActiveSessionId();
    const targetUrl = sid ? `${basePath}?session=${encodeURIComponent(sid)}` : basePath;
    window.history.pushState({}, '', targetUrl);
  };

  if (route === 'phase1') {
    return <Phase1Workspace onOpenPhase2={() => navigateTo('phase2')} />;
  }

  const p2Route: Phase2ViewRoute =
    route === 'submit' ? 'submit' : route === 'dashboard' ? 'dashboard' : 'hub';

  return (
    <Phase2AppShell
      route={p2Route}
      onNavigateRoute={(sub) => {
        if (sub === 'submit') navigateTo('submit');
        else if (sub === 'dashboard') navigateTo('dashboard');
        else navigateTo('phase2');
      }}
      onBackToPhase1={() => navigateTo('phase1')}
    />
  );
}

export default App;
