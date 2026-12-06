import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/** Version affichée en bas de l'accueil : commit + heure de construction. */
function buildId(): string {
  let sha = 'dev';
  try {
    sha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    /* pas encore de commit */
  }
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${sha} · ${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}h${pad(d.getMinutes())}`;
}

// base './' : servie depuis un sous-dossier sur GitHub Pages (neutreph.github.io/zomrun/).
export default defineConfig({
  base: './',
  plugins: [react()],
  define: { __BUILD__: JSON.stringify(buildId()) },
  server: { port: 5290, strictPort: true, host: true },
  preview: { port: 5291, strictPort: true, host: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 1600 },
});
