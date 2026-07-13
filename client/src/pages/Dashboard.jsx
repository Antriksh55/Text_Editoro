import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { useRoute } from '../hooks/useRoute.js';

function formatDate(dateStr) {
  const d = new Date(dateStr);
  const now = new Date();
  const diff = (now - d) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export default function Dashboard() {
  const { user, logout } = useAuth();
  const { navigate } = useRoute();
  const [docs, setDocs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  const fetchDocs = useCallback(async () => {
    try {
      const res = await fetch('/api/documents', {
        headers: { Authorization: `Bearer ${user.token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setDocs(data.documents ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [user.token]);

  useEffect(() => { fetchDocs(); }, [fetchDocs]);

  async function createDocument() {
    setCreating(true);
    try {
      const res = await fetch('/api/documents', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${user.token}`,
        },
        body: JSON.stringify({ title: 'Untitled' }),
      });
      if (res.ok) {
        const data = await res.json();
        navigate(`/doc/${data.document.id}`);
      }
    } finally {
      setCreating(false);
    }
  }

  async function deleteDocument(e, docId) {
    e.stopPropagation();
    e.preventDefault();
    if (!window.confirm('Delete this document? This cannot be undone.')) return;
    await fetch(`/api/documents/${docId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${user.token}` },
    });
    setDocs((prev) => prev.filter((d) => d.id !== docId));
  }

  return (
    <div className="page-shell">
      <header className="dashboard-header">
        <span className="logo">Writeroom</span>
        <div className="header-actions">
          <div className="user-chip">
            <span
              className="user-dot"
              style={{ background: user.color ?? '#4A90D9' }}
            />
            {user.displayName}
          </div>
          <button className="btn btn-ghost" onClick={logout}>
            Sign out
          </button>
        </div>
      </header>

      <main className="dashboard-body">
        <div className="dashboard-top">
          <h2>Documents</h2>
          <button
            className="btn btn-primary"
            style={{ width: 'auto', padding: '8px 18px' }}
            onClick={createDocument}
            disabled={creating}
          >
            {creating ? 'Creating…' : '+ New document'}
          </button>
        </div>

        {loading ? (
          <div className="empty-state">
            <p>Loading your documents…</p>
          </div>
        ) : docs.length === 0 ? (
          <div className="empty-state">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
            </svg>
            <p>No documents yet. Create your first one.</p>
          </div>
        ) : (
          <div className="doc-list">
            {docs.map((doc) => (
              <a
                key={doc.id}
                className="doc-item"
                href={`#/doc/${doc.id}`}
                onClick={(e) => { e.preventDefault(); navigate(`/doc/${doc.id}`); }}
              >
                <div className="doc-item-main">
                  <div className="doc-title">{doc.title || 'Untitled'}</div>
                  <div className="doc-meta">
                    {doc.role === 'owner' ? 'Owned by you' : doc.role} ·{' '}
                    {formatDate(doc.updated_at)}
                  </div>
                </div>
                <div className="doc-item-actions">
                  <button
                    className="btn btn-danger"
                    style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                    onClick={(e) => deleteDocument(e, doc.id)}
                    title="Delete"
                  >
                    Delete
                  </button>
                </div>
              </a>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
