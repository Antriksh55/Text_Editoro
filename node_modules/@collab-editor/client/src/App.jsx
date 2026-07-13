import React from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import AuthPage from './pages/AuthPage.jsx';
import Dashboard from './pages/Dashboard.jsx';
import EditorPage from './pages/EditorPage.jsx';
import { useRoute } from './hooks/useRoute.js';

function Router() {
  const { user, loading } = useAuth();
  const { path } = useRoute();

  if (loading) {
    return (
      <div className="auth-shell">
        <div className="conn-status">
          <span className="conn-dot reconnecting" />
          Loading…
        </div>
      </div>
    );
  }

  if (!user) return <AuthPage />;

  // Simple hash-based routing: #/doc/:id  →  editor, everything else → dashboard
  const docMatch = path.match(/^\/doc\/([^/]+)/);
  if (docMatch) return <EditorPage docId={docMatch[1]} />;

  return <Dashboard />;
}

export default function App() {
  return (
    <AuthProvider>
      <Router />
    </AuthProvider>
  );
}
