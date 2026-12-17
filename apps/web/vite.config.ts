import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';

const API_TARGET = process.env.VITE_API_PROXY_TARGET ?? 'http://localhost:4000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    // The browser calls same-origin /api; Vite forwards to the Express API.
    proxy: { '/api': API_TARGET },
  },
  preview: {
    port: 4173,
    proxy: { '/api': API_TARGET },
  },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
});
