import React from 'react';

const LABELS = {
  connecting:   'Connecting…',
  connected:    'Saved',
  reconnecting: 'Reconnecting…',
  offline:      'Offline — edits saved locally',
};

export default function ConnectionStatus({ status }) {
  return (
    <div className="conn-status" aria-live="polite" aria-label={`Connection: ${LABELS[status] ?? status}`}>
      <span className={`conn-dot ${status}`} />
      {LABELS[status] ?? status}
    </div>
  );
}
