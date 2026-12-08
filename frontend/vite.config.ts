import react from '@vitejs/plugin-react';
import {defineConfig} from 'vitest/config';

// `npm run dev` serves the app on Vite and forwards API calls to the Java server.
// Set PORTOPTIM_API (for example https://portoptim.nmfin.tech) to use another backend.
const api = process.env.PORTOPTIM_API ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [react()],
  server: {proxy: {'/api': {target: api, changeOrigin: true}}},
  test: {environment: 'jsdom', setupFiles: ['./src/test/setup.ts']}
});
