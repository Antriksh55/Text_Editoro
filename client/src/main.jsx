import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles/global.css';

// StrictMode removed — it double-invokes effects in dev which creates
// duplicate WebSocket connections and inflates the presence count.
createRoot(document.getElementById('root')).render(<App />);
