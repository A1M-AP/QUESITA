import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

// Percorsi predefiniti di electron-vite: src/main, src/preload, src/renderer.
export default defineConfig({
  main: {
    // zod viene incluso nel bundle, così l'app portable non dipende da node_modules.
    plugins: [externalizeDepsPlugin({ exclude: ['zod'] })]
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: { rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } }
  },
  renderer: {
    plugins: [react()]
  }
})
