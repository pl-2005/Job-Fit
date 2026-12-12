import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

const env = loadEnv('development', import.meta.dirname + '/..', ['BACKEND_HOST', 'BACKEND_PORT', 'WEB_PORT'])
const backend = `http://${env.BACKEND_HOST || '127.0.0.1'}:${env.BACKEND_PORT || '8080'}`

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
    port: Number(env.WEB_PORT || 5173),
    proxy: {
      '/api/v1': backend,
      '/actuator/health': backend,
    },
  },
})
