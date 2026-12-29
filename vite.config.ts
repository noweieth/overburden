import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Relative, so the built page works from any folder, GitHub Pages included.
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  build: { target: 'es2023', outDir: 'dist/web' },
  test: { include: ['tests/unit/**/*.test.ts'] },
})
