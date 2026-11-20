import { useEffect, useRef, useReducer, useCallback } from 'react';

const WS_URL =
  (window.location.protocol === 'https:' ? 'wss://' : 'ws://') +
  window.location.host + '/ws/notify';

function reducer(state, action) {
  switch (action.type) {
    case 'INIT':
      return { ...state, notifications: action.notifications, unread: action.unread, ready: true };
    case 'ADD':
      return {
        ...state,
        notifications: [action.notification, ...state.notifications].slice(0, 50),
        unread: state.unread + 1,
      };
    case 'MARK_READ_ALL':
      return {
        ...state,
        notifications: state.notifications.map(n => ({ ...n, read: true })),
        unread: 0,
      };
    case 'MARK_READ_ONE':
      return {
        ...state,
        notifications: state.notifications.map(n =>
          n.id === action.id ? { ...n, read: true } : n,
        ),
        unread: Math.max(0, state.unread - 1),
      };
    case 'DELETE':
      return {
        ...state,
        notifications: state.notifications.filter(n => n.id !== action.id),
      };
    default:
      return state;
  }
}

export function useNotifications(user, onJoinAccepted) {
  const [state, dispatch] = useReducer(reducer, {
    notifications: [],
    unread: 0,
    ready: false,
  });

  const wsRef = useRef(null);
  const token = user?.token;
  const reconnectTimer = useRef(null);

  const connect = useCallback(() => {
    if (!token) return;
    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.close();
    }

    const ws = new WebSocket(`${WS_URL}?token=${encodeURIComponent(token)}`);
    wsRef.current = ws;

    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        // Ensure payload is always a parsed object, never a raw JSON string
        if (msg.notification && typeof msg.notification.payload === 'string') {
          try { msg.notification.payload = JSON.parse(msg.notification.payload); } catch (_) {}
        }
        if (msg.notifications) {
          msg.notifications = msg.notifications.map(n => ({
            ...n,
            payload: typeof n.payload === 'string' ? (() => { try { return JSON.parse(n.payload); } catch(_) { return {}; } })() : n.payload,
          }));
        }
        if (msg.type === 'INIT') {
          dispatch({ type: 'INIT', notifications: msg.notifications, unread: msg.unread });
        } else if (msg.type === 'NEW_NOTIFICATION') {
          dispatch({ type: 'ADD', notification: msg.notification });
        } else if (msg.type === 'JOIN_ACCEPTED') {
          onJoinAccepted?.(msg.docId);
        }
      } catch (_) {}
    };

    ws.onclose = () => {
      // Reconnect after 3s
      reconnectTimer.current = setTimeout(() => connect(), 3000);
    };
    ws.onerror = () => ws.close();
  }, [token]); // eslint-disable-line

  useEffect(() => {
    if (!token) return;
    connect();
    return () => {
      clearTimeout(reconnectTimer.current);
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
      }
    };
  }, [token, connect]);

  const markAllRead = useCallback(async () => {
    dispatch({ type: 'MARK_READ_ALL' });
    await fetch('/api/notifications/read', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {});
  }, [token]);

  const markOneRead = useCallback(async (id) => {
    dispatch({ type: 'MARK_READ_ONE', id });
    await fetch(`/api/notifications/${id}/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {});
  }, [token]);

  const deleteOne = useCallback(async (id) => {
    dispatch({ type: 'DELETE', id });
    await fetch(`/api/notifications/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {});
  }, [token]);

  return { ...state, markAllRead, markOneRead, deleteOne };
}
