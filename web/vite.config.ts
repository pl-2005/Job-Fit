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
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'query', test: /node_modules[\\/]@tanstack[\\/]/ },
            { name: 'icons', test: /node_modules[\\/]@ant-design[\\/]icons(-svg)?[\\/]/ },
          ],
        },
      },
    },
  },
  server: {
    strictPort: true,
    host: '127.0.0.1',
    port: Number(env.WEB_PORT || 5173),
    proxy: {
      // Preserve the browser Host so Java can compare it with Origin.
      '/api/v1': { target: backend, changeOrigin: false },
      '/actuator/health': backend,
    },
  },
})
