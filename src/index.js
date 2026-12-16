import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import AuthGate from './AuthGate';
import UpdateBanner from './components/UpdateBanner';

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <AuthGate />
    <UpdateBanner />
  </React.StrictMode>
);

// Offline start: keep a copy of the app on the phone so it opens with no
// signal (see public/sw.js). Production only - the dev server never uses it.
if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* not supported here - the app still works online */ });
  });
}
