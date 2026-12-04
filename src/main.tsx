import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { ViewErrorBoundary } from './components/ViewErrorBoundary.tsx';
import React from 'react';
function Root() {
  const [route, setRoute] = React.useState(location.hash);
  React.useEffect(() => { const update = () => setRoute(location.hash); window.addEventListener('hashchange', update); return () => window.removeEventListener('hashchange', update); }, []);
  return <ViewErrorBoundary resetKey={route}><App /></ViewErrorBoundary>;
}

// Google Maps Platform Demo Key Quota Defense (Tier 1)
(window as unknown as Record<string, unknown>).gm_authFailure = () => {
  window.dispatchEvent(new CustomEvent('gmp-auth-failed'));
};

const origConsoleError = console.error;
console.error = (...args: unknown[]) => {
  origConsoleError.apply(console, args);
  const msg = args.map((a) => String(a)).join(' ');
  if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
};

createRoot(document.getElementById('root')!).render(<Root />);
