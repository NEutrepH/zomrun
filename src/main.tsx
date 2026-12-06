import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@fontsource/big-shoulders-stencil/800.css';
import '@fontsource/big-shoulders-stencil/900.css';
import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/barlow-condensed/800.css';
import './styles/app.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Hors-ligne une fois installée. Pas en local (pour ne jamais servir de vieux fichiers pendant le dev),
// sauf avec ?sw dans l'adresse pour le tester.
const local = ['localhost', '127.0.0.1'].includes(location.hostname) || location.hostname.endsWith('.local');
if ('serviceWorker' in navigator && (!local || new URLSearchParams(location.search).has('sw'))) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {});
  });
}
