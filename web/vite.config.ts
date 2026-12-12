import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  plugins: [react()],
  // Node 24.9 on Windows can crash while Vite clears a non-ASCII output path.
  build: {
    emptyOutDir: !(process.platform === 'win32' && /[^\x00-\x7F]/.test(import.meta.dirname)),
  },
  server: {
    strictPort: true,
    host: '127.0.0.1',
    proxy: {
      '/api/v1': 'http://127.0.0.1:8080',
      '/actuator/health': 'http://127.0.0.1:8080',
    },
  },
})
