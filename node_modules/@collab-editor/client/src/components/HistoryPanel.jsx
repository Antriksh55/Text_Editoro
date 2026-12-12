import React, { useEffect, useState } from 'react';
import * as Y from 'yjs';
import { apiFetch } from '../lib/api.js';

function formatDate(str) {
  const d = new Date(str);
  return d.toLocaleString('en-US', {
    month: 'short', day: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

export default function HistoryPanel({ docId, token, ydoc, onClose }) {
  const [snapshots, setSnapshots] = useState([]);
  const [loading,   setLoading]   = useState(true);
  const [restoring, setRestoring] = useState(null);

  useEffect(() => {
    if (!docId || !token) return;
    apiFetch(`/api/documents/${docId}/history`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(r => r.json())
      .then(d => setSnapshots(d.snapshots ?? []))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [docId, token]);

  async function handleRestore(snapshotId) {
    if (!ydoc) { alert('Document not ready.'); return; }
    if (!window.confirm('Restore this version? Current content will be replaced.')) return;

    setRestoring(snapshotId);
    try {
      const res = await apiFetch(`/api/documents/${docId}/history/${snapshotId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`Server returned ${res.status}`);

      const buf      = await res.arrayBuffer();
      const snapBytes = new Uint8Array(buf);

      // Strategy: load the snapshot into a temporary doc, read its XML
      // fragment children, then replace the current doc's fragment content.
      // This works correctly with CRDT because we insert new items rather
      // than trying to "undo" — the result is deterministic.
      const tmpDoc = new Y.Doc();
      Y.applyUpdate(tmpDoc, snapBytes);
      const tmpXml  = tmpDoc.getXmlFragment('prosemirror');
      const liveXml = ydoc.getXmlFragment('prosemirror');

      // Clone the children from the snapshot doc
      const clonedChildren = [];
      tmpXml.forEach(child => {
        clonedChildren.push(child.clone());
      });

      // Replace live doc content in a single transaction
      ydoc.transact(() => {
        // Remove all current content
        liveXml.delete(0, liveXml.length);
        // Insert snapshot content
        if (clonedChildren.length > 0) {
          liveXml.insert(0, clonedChildren);
        }
      });

      tmpDoc.destroy();
      alert('Version restored successfully.');
    } catch (err) {
      console.error('Restore failed:', err);
      alert('Restore failed: ' + err.message);
    } finally {
      setRestoring(null);
    }
  }

  return (
    <aside className="history-panel" aria-label="Version history">
      <div className="history-panel-header">
        <span>Version history</span>
        <button
          className="btn"
          style={{ padding: '2px 6px', fontSize: '0.75rem', color: 'var(--ink-muted)' }}
          onClick={onClose}
          aria-label="Close history panel"
        >
          ✕
        </button>
      </div>

      <div className="history-list">
        {loading && (
          <div style={{ padding: '16px', fontSize: '0.8125rem', color: 'var(--ink-faint)' }}>
            Loading…
          </div>
        )}
        {!loading && snapshots.length === 0 && (
          <div style={{ padding: '16px', fontSize: '0.8125rem', color: 'var(--ink-faint)' }}>
            No saved versions yet. Auto-saves appear here every 60 s.
          </div>
        )}
        {snapshots.map(snap => (
          <div key={snap.id} className="history-item">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div>
                <span style={{ fontSize: '0.8125rem' }}>Auto-save</span>
                <time
                  dateTime={snap.created_at}
                  style={{ display: 'block', color: 'var(--ink-faint)', fontSize: '0.75rem', marginTop: 2 }}
                >
                  {formatDate(snap.created_at)}
                </time>
              </div>
              <button
                className="btn btn-ghost"
                style={{ padding: '2px 8px', fontSize: '0.7rem', flexShrink: 0 }}
                onClick={() => handleRestore(snap.id)}
                disabled={restoring === snap.id}
                title="Restore this version"
              >
                {restoring === snap.id ? '…' : 'Restore'}
              </button>
            </div>
          </div>
        ))}
      </div>
    </aside>
  );
}
