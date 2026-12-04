import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { execSync } from 'node:child_process'

// Data di compilazione e commit, mostrati in Impostazioni › Informazioni su QUESITA.
let commit = ''
try {
  commit = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
} catch {
  commit = ''
}
const build = { __BUILD_DATE__: JSON.stringify(new Date().toISOString()), __BUILD_COMMIT__: JSON.stringify(commit) }

// Percorsi predefiniti di electron-vite: src/main, src/preload, src/renderer.
export default defineConfig({
  main: {
    // zod viene incluso nel bundle, così l'app portable non dipende da node_modules.
    plugins: [externalizeDepsPlugin({ exclude: ['zod'] })],
    define: build
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: { rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } }
  },
  renderer: {
    plugins: [react()]
  }
})
