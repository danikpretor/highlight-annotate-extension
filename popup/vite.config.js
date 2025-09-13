// popup/vite.config.js
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: '../popup-dist', // 👉 билд в корень расширения
    emptyOutDir: true
  }
});
