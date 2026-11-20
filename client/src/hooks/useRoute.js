import { useState, useEffect } from 'react';

/** Minimal hash-based router. Returns current path (after #). */
export function useRoute() {
  const getPath = () => {
    const hash = window.location.hash.slice(1); // remove #
    return hash || '/';
  };

  const [path, setPath] = useState(getPath);

  useEffect(() => {
    const handler = () => setPath(getPath());
    window.addEventListener('hashchange', handler);
    return () => window.removeEventListener('hashchange', handler);
  }, []);

  const navigate = (to) => {
    window.location.hash = to;
  };

  return { path, navigate };
}
