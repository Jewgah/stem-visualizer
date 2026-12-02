import { defineConfig } from 'vite';

export default defineConfig({ base: '/stem-visualizer/', build: { target: 'es2022', chunkSizeWarningLimit: 900 } });
