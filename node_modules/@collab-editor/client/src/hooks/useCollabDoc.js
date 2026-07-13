import { useEffect, useRef, useState, useCallback } from 'react';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import { IndexeddbPersistence } from 'y-indexeddb';

// y-websocket builds: serverUrl + '/' + roomname
// So serverUrl = ws://localhost:5173/ws/doc, roomname = docId
// Final URL: ws://localhost:5173/ws/doc/<docId>  ← matches server regex
const WS_SERVER_URL =
  (window.location.protocol === 'https:' ? 'wss://' : 'ws://') +
  window.location.host +
  '/ws/doc';

export function useCollabDoc(docId, user) {
  const [ydoc, setYdoc]               = useState(null);
  const [yXmlFragment, setYXmlFragment] = useState(null);
  const [awareness, setAwareness]     = useState(null);
  const [status, setStatus]           = useState('connecting');
  const [peers, setPeers]             = useState([]);
  const [synced, setSynced]           = useState(false);

  const undoMgrRef = useRef(null);
  const providerRef = useRef(null);

  useEffect(() => {
    if (!docId || !user) return;

    const doc = new Y.Doc();

    // y-prosemirror 1.2+ needs Y.XmlFragment, not Y.Text
    const xmlFragment = doc.getXmlFragment('prosemirror');

    // IndexedDB offline persistence
    const idb = new IndexeddbPersistence(`wr-doc-${docId}`, doc);

    // WebSocket provider
    const provider = new WebsocketProvider(WS_SERVER_URL, docId, doc, {
      params: { token: user.token },
      connect: true,
    });
    providerRef.current = provider;

    // Awareness — own user state
    provider.awareness.setLocalStateField('user', {
      id: user.sub ?? user.id,
      displayName: user.displayName,
      color: user.color,
    });

    // Peer tracking
    const updatePeers = () => {
      const states = provider.awareness.getStates();
      const list = [];
      for (const [clientId, state] of states) {
        if (clientId !== provider.awareness.clientID && state?.user) {
          list.push({ clientId, ...state.user });
        }
      }
      setPeers(list);
    };
    provider.awareness.on('change', updatePeers);

    // Connection status
    provider.on('status', ({ status: s }) => {
      if (s === 'connected')    setStatus('connected');
      if (s === 'disconnected') setStatus('reconnecting');
    });
    provider.on('sync', (ok) => {
      if (ok) { setStatus('connected'); setSynced(true); }
    });

    // Offline fallback
    const offlineTimer = setTimeout(() => {
      if (!provider.wsconnected) setStatus('offline');
    }, 8_000);

    // UndoManager — scoped to own changes only
    const undoMgr = new Y.UndoManager(xmlFragment, { captureTimeout: 500 });
    undoMgrRef.current = undoMgr;

    // Expose to React state (triggers re-render when ready)
    setYdoc(doc);
    setYXmlFragment(xmlFragment);
    setAwareness(provider.awareness);

    return () => {
      clearTimeout(offlineTimer);
      provider.awareness.off('change', updatePeers);
      provider.destroy();
      idb.destroy();
      doc.destroy();
      providerRef.current = null;
      undoMgrRef.current  = null;
      setYdoc(null);
      setYXmlFragment(null);
      setAwareness(null);
      setStatus('connecting');
      setSynced(false);
      setPeers([]);
    };
  }, [docId, user?.sub]); // eslint-disable-line

  const undo = useCallback(() => undoMgrRef.current?.undo(), []);
  const redo = useCallback(() => undoMgrRef.current?.redo(), []);

  return { ydoc, yXmlFragment, awareness, status, synced, peers, undo, redo };
}
