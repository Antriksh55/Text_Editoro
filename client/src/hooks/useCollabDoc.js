import { useEffect, useRef, useCallback, useReducer } from 'react';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import { IndexeddbPersistence } from 'y-indexeddb';

const WS_SERVER_URL =
  (window.location.protocol === 'https:' ? 'wss://' : 'ws://') +
  window.location.host + '/ws/doc';

export function useCollabDoc(docId, user) {
  const [, forceUpdate] = useReducer(x => x + 1, 0);

  const ydocRef      = useRef(null);
  const xmlRef       = useRef(null);
  const awarenessRef = useRef(null);
  const undoRef      = useRef(null);
  const providerRef  = useRef(null);
  const idbRef       = useRef(null);
  const statusRef    = useRef('connecting');
  const peersRef     = useRef([]);

  const token       = user?.token;
  const userId      = user?.sub || null;
  const displayName = user?.displayName || 'Anonymous';
  const color       = user?.color || '#4A90D9';

  useEffect(() => {
    if (!docId || !userId || !token) return;

    // ── Tear down any existing session cleanly before creating a new one ──
    // This is the key fix: always destroy the previous provider synchronously
    // so the server sees the disconnect BEFORE the new connection arrives.
    if (providerRef.current) {
      // Remove own awareness so the cursor disappears immediately on other clients
      try {
        providerRef.current.awareness.setLocalState(null);
      } catch (_) {}
      providerRef.current.destroy();
      providerRef.current = null;
    }
    if (idbRef.current) {
      idbRef.current.destroy();
      idbRef.current = null;
    }
    if (ydocRef.current) {
      ydocRef.current.destroy();
      ydocRef.current = null;
    }

    // Reset state
    ydocRef.current      = null;
    xmlRef.current       = null;
    awarenessRef.current = null;
    statusRef.current    = 'connecting';
    peersRef.current     = [];

    const doc      = new Y.Doc();
    const xml      = doc.getXmlFragment('prosemirror');
    const idb      = new IndexeddbPersistence(`wr-${docId}`, doc);
    const provider = new WebsocketProvider(WS_SERVER_URL, docId, doc, {
      params: { token },
      connect: true,
      // Disable automatic reconnect — we handle reconnect via React effect
      // so we don't get zombie connections on refresh
      resyncInterval: -1,
    });

    // Set own presence
    provider.awareness.setLocalStateField('user', { id: userId, displayName, color });

    // Track peers
    const onAwarenessChange = () => {
      const states = provider.awareness.getStates();
      peersRef.current = [];
      for (const [cid, st] of states) {
        if (cid !== provider.awareness.clientID && st?.user) {
          peersRef.current.push({ clientId: cid, ...st.user });
        }
      }
      forceUpdate();
    };
    provider.awareness.on('change', onAwarenessChange);

    provider.on('status', ({ status: s }) => {
      statusRef.current = s === 'connected' ? 'connected' : 'reconnecting';
      forceUpdate();
    });
    provider.on('sync', ok => {
      if (ok) { statusRef.current = 'connected'; forceUpdate(); }
    });

    const offlineTimer = setTimeout(() => {
      if (!provider.wsconnected) { statusRef.current = 'offline'; forceUpdate(); }
    }, 8000);

    providerRef.current  = provider;
    idbRef.current       = idb;
    ydocRef.current      = doc;
    xmlRef.current       = xml;
    awarenessRef.current = provider.awareness;
    undoRef.current      = new Y.UndoManager(xml, { captureTimeout: 500 });

    forceUpdate();

    return () => {
      clearTimeout(offlineTimer);
      provider.awareness.off('change', onAwarenessChange);
      // Null out awareness state so server removes this user's cursor immediately
      try { provider.awareness.setLocalState(null); } catch (_) {}
      provider.destroy();
      idb.destroy();
      doc.destroy();
      providerRef.current  = null;
      idbRef.current       = null;
      ydocRef.current      = null;
      xmlRef.current       = null;
      awarenessRef.current = null;
      undoRef.current      = null;
      statusRef.current    = 'connecting';
      peersRef.current     = [];
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId, userId]);

  return {
    ydoc:         ydocRef.current,
    yXmlFragment: xmlRef.current,
    awareness:    awarenessRef.current,
    status:       statusRef.current,
    peers:        peersRef.current,
    undo:         useCallback(() => undoRef.current?.undo(), []),
    redo:         useCallback(() => undoRef.current?.redo(), []),
  };
}
