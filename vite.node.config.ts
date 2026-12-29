import { defineConfig } from 'vite'

/** Builds the local server and its worker, so that `npx` can run them without the sources. */
export default defineConfig({
  publicDir: false,
  build: {
    ssr: true,
    target: 'node22',
    outDir: 'dist/node',
    rollupOptions: {
      input: { main: 'src/node/main.ts', worker: 'src/node/worker.ts' },
      output: { entryFileNames: '[name].js', chunkFileNames: '[name].js' },
    },
  },
})
