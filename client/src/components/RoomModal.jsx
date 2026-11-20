import React, { useState } from 'react';

/**
 * RoomModal — two tabs:
 *   "Create Room" — creates a document + generates a join code
 *   "Join Room"   — enter a code to request access
 */
export default function RoomModal({ token, onClose, onDocCreated, onKnockSent }) {
  const [tab, setTab] = useState('create'); // 'create' | 'join'

  // Create tab state
  const [title, setTitle] = useState('');
  const [creating, setCreating] = useState(false);
  const [createdCode, setCreatedCode] = useState(null);
  const [createdDocId, setCreatedDocId] = useState(null);
  const [codeCopied, setCodeCopied] = useState(false);

  // Join tab state
  const [code, setCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinStatus, setJoinStatus] = useState(null); // null | 'pending' | 'member' | 'error'
  const [joinError, setJoinError] = useState('');
  const [joinDoc, setJoinDoc] = useState(null);

  async function handleCreate(e) {
    e.preventDefault();
    setCreating(true);
    try {
      // 1. Create document
      const docRes = await fetch('/api/documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ title: title.trim() || 'Untitled Room' }),
      });
      const docData = await docRes.json();
      if (!docRes.ok) throw new Error(docData.error || 'Failed to create document');
      const docId = docData.document.id;

      // 2. Generate join code
      const codeRes = await fetch('/api/rooms/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ docId }),
      });
      const codeData = await codeRes.json();
      if (!codeRes.ok) throw new Error(codeData.error || 'Failed to generate code');

      setCreatedCode(codeData.code);
      setCreatedDocId(docId);
      onDocCreated?.(docData.document);
    } catch (err) {
      alert(err.message);
    } finally {
      setCreating(false);
    }
  }

  function copyCode() {
    navigator.clipboard.writeText(createdCode);
    setCodeCopied(true);
    setTimeout(() => setCodeCopied(false), 2000);
  }

  async function handleJoin(e) {
    e.preventDefault();
    setJoining(true);
    setJoinError('');
    setJoinStatus(null);
    try {
      const res = await fetch('/api/rooms/knock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ code: code.trim().toUpperCase() }),
      });
      const data = await res.json();
      if (!res.ok) { setJoinError(data.error || 'Error'); return; }

      if (data.alreadyMember) {
        setJoinStatus('member');
        setJoinDoc({ id: data.docId });
        onKnockSent?.({ docId: data.docId, alreadyMember: true });
      } else {
        setJoinStatus('pending');
        setJoinDoc({ id: data.docId });
        onKnockSent?.({ docId: data.docId, alreadyMember: false });
      }
    } catch {
      setJoinError('Something went wrong. Try again.');
    } finally {
      setJoining(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" style={{ maxWidth: 440 }}>
        {/* Header */}
        <div className="modal-header">
          <h3>Rooms</h3>
          <button className="btn" style={{ padding: '2px 8px', color: 'var(--ink-muted)' }} onClick={onClose}>✕</button>
        </div>

        {/* Tabs */}
        <div style={{ display: 'flex', borderBottom: '1px solid var(--border)' }}>
          {['create', 'join'].map(t => (
            <button
              key={t}
              onClick={() => setTab(t)}
              style={{
                flex: 1, padding: '10px 0', fontSize: '0.875rem', fontWeight: 500,
                background: 'none', border: 'none', cursor: 'pointer',
                borderBottom: tab === t ? '2px solid var(--accent)' : '2px solid transparent',
                color: tab === t ? 'var(--accent)' : 'var(--ink-muted)',
                transition: 'color 0.15s',
              }}
            >
              {t === 'create' ? '🏠 Create Room' : '🔑 Join Room'}
            </button>
          ))}
        </div>

        {/* Create Room tab */}
        {tab === 'create' && (
          <div className="modal-section">
            {!createdCode ? (
              <>
                <p style={{ fontSize: '0.8125rem', color: 'var(--ink-muted)', marginBottom: 12 }}>
                  Create a new document and get a shareable room code. Anyone who enters the code can request to join.
                </p>
                <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label style={{ fontSize: '0.8125rem', fontWeight: 500, color: 'var(--ink-muted)' }}>
                      Room name
                    </label>
                    <input
                      type="text"
                      placeholder="My Room"
                      value={title}
                      onChange={e => setTitle(e.target.value)}
                      maxLength={120}
                      autoFocus
                    />
                  </div>
                  <button className="btn btn-primary" type="submit" disabled={creating} style={{ width: '100%' }}>
                    {creating ? 'Creating…' : 'Create Room'}
                  </button>
                </form>
              </>
            ) : (
              <div style={{ textAlign: 'center', padding: '8px 0 16px' }}>
                <p style={{ fontSize: '0.8125rem', color: 'var(--ink-muted)', marginBottom: 16 }}>
                  Room created! Share this code with people you want to invite.
                </p>
                <div className="room-code-display">
                  {createdCode}
                </div>
                <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 16 }}>
                  <button className="btn btn-ghost" onClick={copyCode} style={{ padding: '8px 20px' }}>
                    {codeCopied ? '✓ Copied!' : '📋 Copy code'}
                  </button>
                  <button
                    className="btn btn-primary"
                    style={{ padding: '8px 20px', background: 'var(--accent)', width: 'auto' }}
                    onClick={() => { onClose(); window.location.hash = `/doc/${createdDocId}`; }}
                  >
                    Open room →
                  </button>
                </div>
                <p style={{ fontSize: '0.75rem', color: 'var(--ink-faint)', marginTop: 12 }}>
                  When someone enters this code, you'll get a notification to approve or reject their request.
                </p>
              </div>
            )}
          </div>
        )}

        {/* Join Room tab */}
        {tab === 'join' && (
          <div className="modal-section">
            {joinStatus === null && (
              <>
                <p style={{ fontSize: '0.8125rem', color: 'var(--ink-muted)', marginBottom: 12 }}>
                  Enter a room code to send a join request to the owner.
                </p>
                {joinError && <div className="error-msg" style={{ marginBottom: 10 }}>{joinError}</div>}
                <form onSubmit={handleJoin} style={{ display: 'flex', gap: 8 }}>
                  <input
                    type="text"
                    placeholder="e.g. AB3FX9C2"
                    value={code}
                    onChange={e => setCode(e.target.value.toUpperCase())}
                    maxLength={8}
                    style={{ flex: 1, textTransform: 'uppercase', letterSpacing: '0.15em', fontWeight: 600 }}
                    autoFocus
                  />
                  <button
                    className="btn btn-primary"
                    type="submit"
                    disabled={joining || code.trim().length < 6}
                    style={{ width: 'auto', padding: '8px 20px' }}
                  >
                    {joining ? '…' : 'Knock 🚪'}
                  </button>
                </form>
              </>
            )}

            {joinStatus === 'pending' && (
              <div style={{ textAlign: 'center', padding: '12px 0' }}>
                <div style={{ fontSize: '2.5rem', marginBottom: 12 }}>🚪</div>
                <p style={{ fontWeight: 600, marginBottom: 6 }}>Request sent!</p>
                <p style={{ fontSize: '0.8125rem', color: 'var(--ink-muted)' }}>
                  The room owner will get a real-time notification. You'll be notified when they accept or reject your request.
                </p>
                <button className="btn btn-ghost" style={{ marginTop: 16 }} onClick={onClose}>
                  Close
                </button>
              </div>
            )}

            {joinStatus === 'member' && (
              <div style={{ textAlign: 'center', padding: '12px 0' }}>
                <div style={{ fontSize: '2.5rem', marginBottom: 12 }}>✅</div>
                <p style={{ fontWeight: 600, marginBottom: 6 }}>You already have access!</p>
                <button
                  className="btn btn-primary"
                  style={{ marginTop: 12, background: 'var(--accent)', width: 'auto', padding: '8px 20px' }}
                  onClick={() => { onClose(); window.location.hash = `/doc/${joinDoc.id}`; }}
                >
                  Open document →
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
