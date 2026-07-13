import React from 'react';

export default function PresenceBar({ peers, currentUser }) {
  // Show current user + up to 4 peers
  const all = [
    { id: 'me', displayName: currentUser.displayName, color: currentUser.color },
    ...peers.slice(0, 4),
  ];

  return (
    <div className="presence-bar" aria-label={`${peers.length + 1} people in this document`}>
      {all.map((p, i) => (
        <div
          key={p.clientId ?? p.id}
          className="presence-avatar"
          style={{ background: p.color ?? '#777', zIndex: all.length - i }}
          title={p.displayName ?? 'User'}
          aria-label={p.displayName ?? 'User'}
        >
          {(p.displayName ?? '?')[0].toUpperCase()}
        </div>
      ))}
      {peers.length > 4 && (
        <div className="presence-avatar" style={{ background: 'var(--ink-muted)' }}>
          +{peers.length - 4}
        </div>
      )}
    </div>
  );
}
