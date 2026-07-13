import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { useRoute } from '../hooks/useRoute.js';
import { useCollabDoc } from '../hooks/useCollabDoc.js';
import Editor from '../editor/Editor.jsx';
import Toolbar from '../components/Toolbar.jsx';
import ConnectionStatus from '../components/ConnectionStatus.jsx';
import PresenceBar from '../components/PresenceBar.jsx';
import HistoryPanel from '../components/HistoryPanel.jsx';

function useDebouncedCallback(fn, delay) {
  const timer = useRef(null);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  return useCallback((...args) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => fnRef.current(...args), delay);
  }, [delay]);
}

export default function EditorPage({ docId }) {
  const { user } = useAuth();
  const { navigate } = useRoute();
  const editorRef = useRef(null);

  const [title, setTitle]             = useState('Untitled');
  const [showHistory, setShowHistory] = useState(false);

  const { yXmlFragment, awareness, status, peers } = useCollabDoc(docId, user);

  // Load document title
  useEffect(() => {
    if (!docId || !user) return;
    fetch(`/api/documents/${docId}`, {
      headers: { Authorization: `Bearer ${user.token}` },
    })
      .then((r) => r.ok ? r.json() : null)
      .then((d) => { if (d?.document?.title) setTitle(d.document.title); })
      .catch(() => {});
  }, [docId, user]);

  const saveTitle = useDebouncedCallback((newTitle) => {
    if (!newTitle.trim()) return;
    fetch(`/api/documents/${docId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${user.token}`,
      },
      body: JSON.stringify({ title: newTitle }),
    }).catch(() => {});
  }, 800);

  function handleTitleChange(e) {
    setTitle(e.target.value);
    saveTitle(e.target.value);
  }

  // All toolbar commands go through the editor's imperative handle
  function handleToolbarCommand(cmd) {
    editorRef.current?.execCommand(cmd);
  }

  return (
    <div className="editor-shell">

      {/* Topbar */}
      <div className="editor-topbar">
        <button className="back-btn" onClick={() => navigate('/')}>
          ← Docs
        </button>

        <input
          className="doc-title-input"
          value={title}
          onChange={handleTitleChange}
          placeholder="Untitled"
          maxLength={120}
          aria-label="Document title"
        />

        <div className="topbar-right">
          {awareness && (
            <PresenceBar peers={peers} currentUser={user} />
          )}
          <button
            className="btn btn-ghost"
            style={{ padding: '4px 10px', fontSize: '0.75rem' }}
            onClick={() => setShowHistory((v) => !v)}
          >
            History
          </button>
          <ConnectionStatus status={status} />
        </div>
      </div>

      {/* Formatting toolbar */}
      <Toolbar onCommand={handleToolbarCommand} />

      {/* Editor + history panel */}
      <div className="editor-main">
        <div className="editor-scroll">
          <div className="editor-canvas">
            {yXmlFragment && awareness ? (
              <Editor
                ref={editorRef}
                yXmlFragment={yXmlFragment}
                awareness={awareness}
                readOnly={false}
              />
            ) : (
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '48px 0',
                color: 'var(--ink-faint)',
                fontSize: '0.875rem',
                fontFamily: 'var(--font-mono)',
              }}>
                <span className="conn-dot reconnecting" />
                Connecting to document…
              </div>
            )}
          </div>
        </div>

        {showHistory && (
          <HistoryPanel
            docId={docId}
            token={user.token}
            onClose={() => setShowHistory(false)}
          />
        )}
      </div>
    </div>
  );
}
