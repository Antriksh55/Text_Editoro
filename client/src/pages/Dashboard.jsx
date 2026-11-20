import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { useRoute } from '../hooks/useRoute.js';
import { useNotifications } from '../hooks/useNotifications.js';
import NotificationBell from '../components/NotificationBell.jsx';
import RoomModal from '../components/RoomModal.jsx';

function formatDate(dateStr) {
  const d   = new Date(dateStr);
  const now = new Date();
  const diff = (now - d) / 1000;
  if (diff < 60)    return 'just now';
  if (diff < 3600)  return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export default function Dashboard({ theme, setTheme }) {
  const { user, logout } = useAuth();
  const { navigate }     = useRoute();
  const [docs,       setDocs]       = useState([]);
  const [loading,    setLoading]    = useState(true);
  const [creating,   setCreating]   = useState(false);
  const [showRoom,   setShowRoom]   = useState(false);

  // Navigates to doc when a join request is accepted
  const handleJoinAccepted = useCallback((docId) => {
    navigate(`/doc/${docId}`);
  }, [navigate]);

  const notifs = useNotifications(user, handleJoinAccepted);

  const fetchDocs = useCallback(async () => {
    try {
      const res = await fetch('/api/documents', {
        headers: { Authorization: `Bearer ${user.token}` },
      });
      if (res.ok) setDocs((await res.json()).documents ?? []);
    } finally { setLoading(false); }
  }, [user.token]);

  useEffect(() => { fetchDocs(); }, [fetchDocs]);

  async function createDocument() {
    setCreating(true);
    try {
      const res = await fetch('/api/documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` },
        body: JSON.stringify({ title: 'Untitled' }),
      });
      if (res.ok) navigate(`/doc/${(await res.json()).document.id}`);
    } finally { setCreating(false); }
  }

  async function deleteDoc(e, id) {
    e.stopPropagation(); e.preventDefault();
    if (!window.confirm('Delete this document?')) return;
    await fetch(`/api/documents/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${user.token}` },
    });
    setDocs(p => p.filter(d => d.id !== id));
  }

  // Accept a DOC_INVITE notification → grant access + navigate
  async function handleAcceptInvite(notif) {
    const { docId } = notif.payload;
    // Access is auto-granted on first open — just navigate
    navigate(`/doc/${docId}`);
  }

  // Accept a JOIN_REQUEST notification → call accept endpoint
  async function handleAcceptJoinRequest(requestId) {
    await fetch(`/api/rooms/knock/${requestId}/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${user.token}` },
    });
  }

  // Reject a JOIN_REQUEST
  async function handleRejectJoinRequest(requestId) {
    await fetch(`/api/rooms/knock/${requestId}/reject`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${user.token}` },
    });
  }

  const isDark = theme === 'dark';

  return (
    <div className="page-shell">
      <header className="dashboard-header">
        <span className="logo">Writeroom</span>
        <div className="header-actions">
          {/* Dark / Light toggle */}
          <button
            className="btn btn-ghost theme-toggle-btn"
            onClick={() => setTheme(isDark ? 'light' : 'dark')}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {isDark ? '☀' : '☾'}
          </button>

          {/* Notification bell */}
          <NotificationBell
            notifications={notifs.notifications}
            unread={notifs.unread}
            markAllRead={notifs.markAllRead}
            markOneRead={notifs.markOneRead}
            deleteOne={notifs.deleteOne}
            onAcceptInvite={handleAcceptInvite}
            onIgnoreInvite={(notif) => notifs.deleteOne(notif.id)}
            onAcceptJoinRequest={handleAcceptJoinRequest}
            onRejectJoinRequest={handleRejectJoinRequest}
            onNavigateToDoc={(docId) => navigate(`/doc/${docId}`)}
          />

          <div className="user-chip">
            <span className="user-dot" style={{ background: user.color ?? '#4A90D9' }} />
            {user.displayName}
          </div>
          <button className="btn btn-ghost" onClick={logout}>Sign out</button>
        </div>
      </header>

      <main className="dashboard-body">
        <div className="dashboard-top">
          <h2>Documents</h2>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="btn btn-ghost"
              style={{ width: 'auto', padding: '8px 16px' }}
              onClick={() => setShowRoom(true)}
            >
              🏠 Rooms
            </button>
            <button
              className="btn btn-primary"
              style={{ width: 'auto', padding: '8px 18px' }}
              onClick={createDocument}
              disabled={creating}
            >
              {creating ? 'Creating…' : '+ New document'}
            </button>
          </div>
        </div>

        {loading ? (
          <div className="empty-state"><p>Loading…</p></div>
        ) : docs.length === 0 ? (
          <div className="empty-state">
            <p>No documents yet. Create your first one.</p>
          </div>
        ) : (
          <div className="doc-list">
            {docs.map(doc => (
              <a
                key={doc.id}
                className="doc-item"
                href={`#/doc/${doc.id}`}
                onClick={e => { e.preventDefault(); navigate(`/doc/${doc.id}`); }}
              >
                <div className="doc-item-main">
                  <div className="doc-title">{doc.title || 'Untitled'}</div>
                  <div className="doc-meta">
                    {doc.role === 'owner' ? 'Owned by you' : doc.role} · {formatDate(doc.updated_at)}
                  </div>
                </div>
                <div className="doc-item-actions">
                  {doc.role === 'owner' && (
                    <button
                      className="btn btn-danger"
                      style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                      onClick={e => deleteDoc(e, doc.id)}
                    >
                      Delete
                    </button>
                  )}
                </div>
              </a>
            ))}
          </div>
        )}
      </main>

      {showRoom && (
        <RoomModal
          token={user.token}
          onClose={() => setShowRoom(false)}
          onDocCreated={(doc) => {
            setDocs(prev => [{ ...doc, role: 'owner' }, ...prev]);
          }}
          onKnockSent={({ docId, alreadyMember }) => {
            if (alreadyMember) navigate(`/doc/${docId}`);
          }}
        />
      )}
    </div>
  );
}
