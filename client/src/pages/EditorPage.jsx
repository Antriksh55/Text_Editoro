import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { useRoute } from '../hooks/useRoute.js';
import { useCollabDoc } from '../hooks/useCollabDoc.js';
import { useNotifications } from '../hooks/useNotifications.js';
import Editor from '../editor/Editor.jsx';
import Toolbar from '../components/Toolbar.jsx';
import ConnectionStatus from '../components/ConnectionStatus.jsx';
import PresenceBar from '../components/PresenceBar.jsx';
import HistoryPanel from '../components/HistoryPanel.jsx';
import ShareModal from '../components/ShareModal.jsx';
import NotificationBell from '../components/NotificationBell.jsx';

function useDebounce(fn, delay) {
  const timer = useRef(null);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  return useCallback((...args) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => fnRef.current(...args), delay);
  }, [delay]);
}

export default function EditorPage({ docId, theme, setTheme }) {
  const { user }     = useAuth();
  const { navigate } = useRoute();
  const editorRef    = useRef(null);

  const [title,         setTitle]         = useState('Untitled');
  const [docRole,       setDocRole]       = useState('editor');
  const [showHistory,   setShowHistory]   = useState(false);
  const [showShare,     setShowShare]     = useState(false);
  const [activeFormats, setActiveFormats] = useState(new Set());

  const { ydoc, yXmlFragment, awareness, status, peers } = useCollabDoc(docId, user);

  const handleJoinAccepted = useCallback((acceptedDocId) => {
    navigate(`/doc/${acceptedDocId}`);
  }, [navigate]);

  const notifs = useNotifications(user, handleJoinAccepted);

  async function handleAcceptJoinRequest(requestId) {
    await fetch(`/api/rooms/knock/${requestId}/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${user.token}` },
    });
  }

  async function handleRejectJoinRequest(requestId) {
    await fetch(`/api/rooms/knock/${requestId}/reject`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${user.token}` },
    });
  }

  useEffect(() => {
    if (!docId || !user?.token) return;
    fetch(`/api/documents/${docId}`, { headers: { Authorization: `Bearer ${user.token}` } })
      .then(r => r.ok ? r.json() : null)
      .then(d => {
        if (d?.document?.title) setTitle(d.document.title);
        if (d?.document?.role)  setDocRole(d.document.role);
      })
      .catch(() => {});
  }, [docId, user?.token]);

  const saveTitle = useDebounce(async newTitle => {
    if (!newTitle.trim() || !user?.token) return;
    await fetch(`/api/documents/${docId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` },
      body: JSON.stringify({ title: newTitle }),
    }).catch(() => {});
  }, 800);

  const isViewer = docRole === 'viewer';
  const isDark   = theme === 'dark';

  return (
    <div className="editor-shell">

      {/* Topbar */}
      <div className="editor-topbar">
        <button className="back-btn" onClick={() => navigate('/')}>← Docs</button>

        <input
          className="doc-title-input"
          value={title}
          onChange={e => { setTitle(e.target.value); saveTitle(e.target.value); }}
          placeholder="Untitled"
          maxLength={120}
          disabled={isViewer}
        />

        <div className="topbar-right">
          {awareness && <PresenceBar peers={peers} currentUser={user} />}

          {/* Dark / Light toggle */}
          <button
            className="btn btn-ghost theme-toggle-btn"
            onClick={() => setTheme(isDark ? 'light' : 'dark')}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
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
            onAcceptInvite={(notif) => navigate(`/doc/${notif.payload.docId}`)}
            onIgnoreInvite={(notif) => notifs.deleteOne(notif.id)}
            onAcceptJoinRequest={handleAcceptJoinRequest}
            onRejectJoinRequest={handleRejectJoinRequest}
            onNavigateToDoc={(id) => navigate(`/doc/${id}`)}
          />

          <button
            className="btn btn-ghost"
            style={{ padding: '4px 10px', fontSize: '0.75rem' }}
            onClick={() => setShowShare(true)}
          >
            Share
          </button>

          <button
            className="btn btn-ghost"
            style={{ padding: '4px 10px', fontSize: '0.75rem' }}
            onClick={() => setShowHistory(v => !v)}
          >
            History
          </button>

          <ConnectionStatus status={status} />
        </div>
      </div>

      {/* Toolbar */}
      {!isViewer && (
        <Toolbar
          onCommand={cmd => editorRef.current?.execCommand(cmd)}
          activeFormats={activeFormats}
        />
      )}
      {isViewer && (
        <div style={{
          padding: '6px 24px', background: 'var(--surface-2)',
          borderBottom: '1px solid var(--border)',
          fontSize: '0.75rem', color: 'var(--ink-muted)', textAlign: 'center',
        }}>
          View-only access
        </div>
      )}

      {/* Editor */}
      <div className="editor-main">
        <div className="editor-scroll">
          <div className="editor-canvas">
            {yXmlFragment && awareness ? (
              <Editor
                ref={editorRef}
                yXmlFragment={yXmlFragment}
                awareness={awareness}
                readOnly={isViewer}
                userColor={user?.color}
                onActiveMarks={setActiveFormats}
              />
            ) : (
              <div style={{
                padding: '48px 0', color: 'var(--ink-faint)',
                fontSize: '0.875rem', display: 'flex', alignItems: 'center', gap: 8,
              }}>
                <span className="conn-dot reconnecting" />
                {status === 'connecting' ? 'Connecting to document…' : `Status: ${status}`}
              </div>
            )}
          </div>
        </div>

        {showHistory && (
          <HistoryPanel
            docId={docId}
            token={user.token}
            ydoc={ydoc}
            onClose={() => setShowHistory(false)}
          />
        )}
      </div>

      {showShare && (
        <ShareModal
          docId={docId}
          token={user.token}
          docRole={docRole}
          onClose={() => setShowShare(false)}
        />
      )}
    </div>
  );
}
