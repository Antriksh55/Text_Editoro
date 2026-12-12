import React, { useState, useEffect } from 'react';
import { apiFetch } from '../lib/api.js';

export default function ShareModal({ docId, token, docRole, onClose }) {
  const [members, setMembers]   = useState([]);
  const [email, setEmail]       = useState('');
  const [role, setRole]         = useState('editor');
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState('');
  const [copied, setCopied]     = useState(false);

  const isOwner = docRole === 'owner';

  // Load current members
  useEffect(() => {
    apiFetch(`/api/documents/${docId}/members`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(r => r.ok ? r.json() : { members: [] })
      .then(d => setMembers(d.members ?? []))
      .catch(() => {});
  }, [docId, token]);

  async function handleInvite(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      // Find user by email first
      const lookup = await apiFetch(`/api/auth/lookup?email=${encodeURIComponent(email)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!lookup.ok) { setError('User not found with that email.'); return; }
      const { user } = await lookup.json();

      const res = await apiFetch(`/api/documents/${docId}/share`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ userId: user.id, role }),
      });
      if (!res.ok) { const d = await res.json(); setError(d.error); return; }
      setMembers(prev => {
        const filtered = prev.filter(m => m.id !== user.id);
        return [...filtered, { id: user.id, email: user.email, displayName: user.displayName, color: user.color, role }];
      });
      setEmail('');
    } catch { setError('Something went wrong.'); }
    finally { setLoading(false); }
  }

  async function handleRoleChange(userId, newRole) {
    if (newRole === 'remove') {
      await apiFetch(`/api/documents/${docId}/share/${userId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      setMembers(prev => prev.filter(m => m.id !== userId));
    } else {
      await apiFetch(`/api/documents/${docId}/share`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ userId, role: newRole }),
      });
      setMembers(prev => prev.map(m => m.id === userId ? { ...m, role: newRole } : m));
    }
  }

  function copyLink() {
    navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Share document">
        <div className="modal-header">
          <h3>Share document</h3>
          <button className="btn" style={{ padding: '2px 8px', color: 'var(--ink-muted)' }} onClick={onClose}>✕</button>
        </div>

        {/* Copy link */}
        <div className="modal-section">
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <input
              readOnly
              value={window.location.href}
              style={{ flex: 1, fontSize: '0.8125rem', color: 'var(--ink-muted)', cursor: 'text' }}
            />
            <button className="btn btn-ghost" style={{ flexShrink: 0, padding: '6px 12px' }} onClick={copyLink}>
              {copied ? '✓ Copied' : 'Copy link'}
            </button>
          </div>
          <p style={{ fontSize: '0.75rem', color: 'var(--ink-faint)', marginTop: '6px' }}>
            Anyone with a valid account who opens this link gets editor access by default.
          </p>
        </div>

        {/* Invite by email (owner only) */}
        {isOwner && (
          <div className="modal-section">
            <p style={{ fontSize: '0.8125rem', fontWeight: 500, marginBottom: '8px' }}>Invite by email</p>
            {error && <div className="error-msg" style={{ marginBottom: '8px' }}>{error}</div>}
            <form onSubmit={handleInvite} style={{ display: 'flex', gap: '8px' }}>
              <input
                type="email"
                placeholder="colleague@example.com"
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
                style={{ flex: 1 }}
              />
              <select
                value={role}
                onChange={e => setRole(e.target.value)}
                className="role-select"
              >
                <option value="editor">Editor</option>
                <option value="viewer">Viewer</option>
              </select>
              <button className="btn btn-primary" style={{ width: 'auto', padding: '6px 14px' }} disabled={loading}>
                {loading ? '…' : 'Invite'}
              </button>
            </form>
          </div>
        )}

        {/* Members list */}
        {members.length > 0 && (
          <div className="modal-section">
            <p style={{ fontSize: '0.8125rem', fontWeight: 500, marginBottom: '8px' }}>People with access</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {members.map(m => (
                <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{
                    width: 28, height: 28, borderRadius: '50%',
                    background: m.color ?? '#777',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: '0.7rem', fontWeight: 600, color: '#fff', flexShrink: 0,
                  }}>
                    {(m.displayName ?? m.email ?? '?')[0].toUpperCase()}
                  </span>
                  <span style={{ flex: 1, fontSize: '0.8125rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {m.displayName ?? m.email}
                    <span style={{ color: 'var(--ink-faint)', marginLeft: 6, fontSize: '0.75rem' }}>{m.email}</span>
                  </span>
                  {isOwner ? (
                    <select
                      value={m.role}
                      onChange={e => handleRoleChange(m.id, e.target.value)}
                      className="role-select"
                    >
                      <option value="editor">Editor</option>
                      <option value="viewer">Viewer</option>
                      <option value="remove">Remove</option>
                    </select>
                  ) : (
                    <span style={{ fontSize: '0.75rem', color: 'var(--ink-muted)', textTransform: 'capitalize' }}>{m.role}</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
