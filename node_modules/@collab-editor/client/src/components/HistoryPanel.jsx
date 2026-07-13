import React, { useEffect, useState } from 'react';

function formatDate(str) {
  const d = new Date(str);
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function HistoryPanel({ docId, token, onClose }) {
  const [snapshots, setSnapshots] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!docId || !token) return;
    fetch(`/api/documents/${docId}/history`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => r.json())
      .then((d) => setSnapshots(d.snapshots ?? []))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [docId, token]);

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
            No saved versions yet.
          </div>
        )}
        {snapshots.map((snap) => (
          <div key={snap.id} className="history-item">
            <span>Auto-save</span>
            <time dateTime={snap.created_at}>{formatDate(snap.created_at)}</time>
          </div>
        ))}
      </div>
    </aside>
  );
}
