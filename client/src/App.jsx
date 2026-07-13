import React, { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import AuthPage from './pages/AuthPage.jsx';
import Dashboard from './pages/Dashboard.jsx';
import EditorPage from './pages/EditorPage.jsx';
import { useRoute } from './hooks/useRoute.js';

// Apply theme to <html> immediately — called once on load and on every change
function applyTheme(t) {
  document.documentElement.setAttribute('data-theme', t);
  localStorage.setItem('wr_theme', t);
}

// Read stored theme once (synchronous, no effect needed)
function getTheme() {
  return localStorage.getItem('wr_theme') || 'light';
}

// Apply stored theme before first render
applyTheme(getTheme());

export function useTheme() {
  const [theme, setThemeState] = useState(getTheme);
  const setTheme = (t) => { applyTheme(t); setThemeState(t); };
  return [theme, setTheme];
}

function Router({ theme, setTheme }) {
  const { user, loading } = useAuth();
  const { path } = useRoute();

  if (loading) {
    return (
      <div className="auth-shell">
        <div style={{ color: 'var(--ink-faint)', fontFamily: 'monospace', fontSize: '0.875rem' }}>
          Loading…
        </div>
      </div>
    );
  }

  if (!user) return <AuthPage />;

  const docMatch = path.match(/^\/doc\/([^/]+)/);
  if (docMatch) return <EditorPage docId={docMatch[1]} theme={theme} setTheme={setTheme} />;

  return <Dashboard theme={theme} setTheme={setTheme} />;
}

export default function App() {
  const [theme, setTheme] = useTheme();
  return (
    <AuthProvider>
      <Router theme={theme} setTheme={setTheme} />
    </AuthProvider>
  );
}
