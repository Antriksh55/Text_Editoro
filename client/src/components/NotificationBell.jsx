import React, { useState, useRef, useEffect, useCallback } from 'react';

function timeAgo(dateStr) {
  const diff = (Date.now() - new Date(dateStr)) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return new Date(dateStr).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function NotifIcon({ type }) {
  if (type === 'DOC_INVITE')   return <span style={{ fontSize: '1rem' }}>📄</span>;
  if (type === 'JOIN_REQUEST') return <span style={{ fontSize: '1rem' }}>🚪</span>;
  if (type === 'JOIN_ACCEPTED') return <span style={{ fontSize: '1rem' }}>✅</span>;
  if (type === 'JOIN_REJECTED') return <span style={{ fontSize: '1rem' }}>❌</span>;
  return <span style={{ fontSize: '1rem' }}>🔔</span>;
}

function NotifTitle({ notif }) {
  const p = notif.payload;
  if (notif.type === 'DOC_INVITE')
    return <><strong>{p.inviterName}</strong> invited you to <em>{p.docTitle}</em></>;
  if (notif.type === 'JOIN_REQUEST')
    return <><strong>{p.requesterName}</strong> wants to join <em>{p.docTitle}</em></>;
  if (notif.type === 'JOIN_ACCEPTED')
    return <>Your request to join <em>{p.docTitle}</em> was <strong>accepted</strong></>;
  if (notif.type === 'JOIN_REJECTED')
    return <>Your request to join <em>{p.docTitle}</em> was <strong>declined</strong></>;
  return <span>New notification</span>;
}

export default function NotificationBell({
  notifications, unread, markAllRead, markOneRead, deleteOne,
  onAcceptInvite, onIgnoreInvite,
  onAcceptJoinRequest, onRejectJoinRequest,
  onNavigateToDoc,
}) {
  const [open, setOpen] = useState(false);
  const panelRef = useRef(null);
  const btnRef = useRef(null);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    function handler(e) {
      if (!panelRef.current?.contains(e.target) && !btnRef.current?.contains(e.target)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  function toggle() {
    setOpen(v => !v);
    if (!open && unread > 0) markAllRead();
  }

  async function handleAcceptInvite(notif) {
    await onAcceptInvite?.(notif);
    deleteOne(notif.id);
  }

  async function handleIgnoreInvite(notif) {
    await onIgnoreInvite?.(notif);
    deleteOne(notif.id);
  }

  async function handleAcceptJoin(notif) {
    await onAcceptJoinRequest?.(notif.payload.requestId);
    deleteOne(notif.id);
  }

  async function handleRejectJoin(notif) {
    await onRejectJoinRequest?.(notif.payload.requestId);
    deleteOne(notif.id);
  }

  return (
    <div style={{ position: 'relative' }}>
      {/* Bell button */}
      <button
        ref={btnRef}
        className="btn btn-ghost notif-bell-btn"
        onClick={toggle}
        aria-label={`Notifications${unread > 0 ? ` (${unread} unread)` : ''}`}
        title="Notifications"
        style={{ padding: '4px 10px', fontSize: '1.1rem', position: 'relative' }}
      >
        🔔
        {unread > 0 && (
          <span className="notif-badge">{unread > 9 ? '9+' : unread}</span>
        )}
      </button>

      {/* Dropdown panel */}
      {open && (
        <div ref={panelRef} className="notif-panel" role="dialog" aria-label="Notifications">
          <div className="notif-panel-header">
            <span style={{ fontWeight: 600, fontSize: '0.875rem' }}>Notifications</span>
            {notifications.some(n => !n.read) && (
              <button
                className="btn"
                style={{ fontSize: '0.75rem', color: 'var(--accent)', padding: '2px 6px' }}
                onClick={markAllRead}
              >
                Mark all read
              </button>
            )}
          </div>

          <div className="notif-list">
            {notifications.length === 0 && (
              <div className="notif-empty">No notifications yet</div>
            )}

            {notifications.map(notif => (
              <div
                key={notif.id}
                className={`notif-item${notif.read ? '' : ' notif-item--unread'}`}
              >
                <div className="notif-item-top">
                  <NotifIcon type={notif.type} />
                  <div className="notif-item-body">
                    <p className="notif-item-text"><NotifTitle notif={notif} /></p>
                    <span className="notif-item-time">{timeAgo(notif.created_at)}</span>
                  </div>
                  <button
                    className="notif-dismiss"
                    onClick={() => deleteOne(notif.id)}
                    aria-label="Dismiss"
                    title="Dismiss"
                  >✕</button>
                </div>

                {/* Action buttons per notification type */}
                {notif.type === 'DOC_INVITE' && (
                  <div className="notif-actions">
                    <button className="btn btn-primary notif-action-btn"
                      style={{ background: 'var(--accent)' }}
                      onClick={() => handleAcceptInvite(notif)}>
                      Accept
                    </button>
                    <button className="btn btn-ghost notif-action-btn"
                      onClick={() => handleIgnoreInvite(notif)}>
                      Ignore
                    </button>
                  </div>
                )}

                {notif.type === 'JOIN_REQUEST' && (
                  <div className="notif-actions">
                    <button className="btn btn-primary notif-action-btn"
                      style={{ background: 'var(--status-connected)' }}
                      onClick={() => handleAcceptJoin(notif)}>
                      Accept
                    </button>
                    <button className="btn btn-ghost notif-action-btn"
                      onClick={() => handleRejectJoin(notif)}>
                      Reject
                    </button>
                  </div>
                )}

                {notif.type === 'JOIN_ACCEPTED' && (
                  <div className="notif-actions">
                    <button className="btn btn-primary notif-action-btn"
                      style={{ background: 'var(--accent)' }}
                      onClick={() => {
                        onNavigateToDoc?.(notif.payload.docId);
                        setOpen(false);
                        deleteOne(notif.id);
                      }}>
                      Open document
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
