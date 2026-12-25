import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: process.env.VITE_BASE_PATH ?? '/VelibPulse/',
  plugins: [react()],
  build: {
    sourcemap: false,
    rolldownOptions: { input: ['index.html'] },
  },
  test: { environment: 'jsdom', globals: true, include: ['test/*.test.{ts,tsx}'] },
});
