import { Routes, Route } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';

/** Placeholder shell. Stage 3 replaces this with the rail + screens from screenshots/. */
export function App() {
  const me = useQuery({ queryKey: ['me'], queryFn: () => api<{ firstName: string; lastName: string }>('/app/me') });
  return (
    <Routes>
      <Route
        path="*"
        element={
          <div style={{ padding: 24 }}>
            <h1 style={{ fontSize: 20, fontWeight: 400, color: 'var(--text-title)' }}>Rocketlane mock</h1>
            <p>{me.data ? `Signed in as ${me.data.firstName} ${me.data.lastName}` : me.error ? String(me.error) : 'Loading…'}</p>
          </div>
        }
      />
    </Routes>
  );
}
