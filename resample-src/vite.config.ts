import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Built output goes to ../resample so GitHub Pages serves it at /resample/.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { outDir: '../resample', emptyOutDir: true, assetsDir: 'assets' },
});
