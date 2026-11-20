import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

const AuthContext = createContext(null);

const API = '/api/auth';

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  // On mount, validate stored token
  useEffect(() => {
    const token = localStorage.getItem('wr_token');
    if (!token) { setLoading(false); return; }

    fetch(`${API}/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.user) {
          // Normalize: ensure both `id` and `sub` are present so hooks that
          // use either field (useCollabDoc uses user.sub) work correctly.
          const u = data.user;
          setUser({ ...u, sub: u.sub ?? u.id, token });
        } else {
          localStorage.removeItem('wr_token');
        }
      })
      .catch(() => localStorage.removeItem('wr_token'))
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback(async (email, password) => {
    const res = await fetch(`${API}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Login failed');
    localStorage.setItem('wr_token', data.token);
    const u = data.user;
    setUser({ ...u, sub: u.sub ?? u.id, token: data.token });
  }, []);

  const register = useCallback(async (email, password, displayName) => {
    const res = await fetch(`${API}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, displayName }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Registration failed');
    localStorage.setItem('wr_token', data.token);
    const u = data.user;
    setUser({ ...u, sub: u.sub ?? u.id, token: data.token });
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
