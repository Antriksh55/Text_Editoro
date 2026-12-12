import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { apiFetch, API_BASE } from '../lib/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser]       = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('wr_token');
    if (!token) { setLoading(false); return; }

    apiFetch('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.user) setUser({ ...data.user, token });
        else localStorage.removeItem('wr_token');
      })
      .catch(() => localStorage.removeItem('wr_token'))
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback(async (email, password) => {
    const res = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Login failed');
    localStorage.setItem('wr_token', data.token);
    setUser({ ...data.user, token: data.token });
  }, []);

  const register = useCallback(async (email, password, displayName) => {
    const res = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: { email, password, displayName },
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Registration failed');
    localStorage.setItem('wr_token', data.token);
    setUser({ ...data.user, token: data.token });
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem('wr_token');
    setUser(null);
    window.location.hash = '/';
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
