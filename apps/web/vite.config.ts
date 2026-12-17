import path from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

// The repository .env is shared by the API, the tests and this dev server.
// Variables already set in the shell take precedence over the file.
const ROOT = path.resolve(import.meta.dirname, '../..');

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, ROOT, ''), ...process.env };
  // The browser calls same-origin /api; Vite forwards it to the Express API, which
  // listens on API_PORT (4000 by default). VITE_API_PROXY_TARGET overrides that.
  const apiTarget = env.VITE_API_PROXY_TARGET || `http://localhost:${env.API_PORT || 4000}`;

  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
      strictPort: true,
      proxy: { '/api': apiTarget },
    },
    preview: {
      port: 4173,
      proxy: { '/api': apiTarget },
    },
    test: {
      include: ['test/**/*.test.ts'],
      environment: 'node',
    },
  };
});
