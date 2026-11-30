import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import './i18n';
import './index.css';
import { openExternal } from './lib/native';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);

// Desktop app: links to phone numbers, e-mail and other sites go to the
// system (dialer / mail program / browser) instead of replacing the app's page.
if (window.__TAURI__) {
  document.addEventListener(
    'click',
    (e) => {
      const a = e.target.closest?.('a[href]');
      if (!a) return;
      const url = new URL(a.href, location.href);
      if (url.protocol === 'tel:' || url.protocol === 'mailto:' || (url.protocol.startsWith('http') && url.origin !== location.origin)) {
        e.preventDefault();
        openExternal(a.href);
      }
    },
    true
  );
}

// The service worker makes the web app open offline and receives Web Push.
// Not in the Android app (it bundles its files and has native notifications).
const native = !!window.Capacitor?.isNativePlatform?.();
if ('serviceWorker' in navigator && !native && location.hostname !== 'localhost') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
