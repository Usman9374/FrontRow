import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  // With the mocks off and VITE_API_URL=/api, the dev server forwards /api to the real
  // backend, so the browser sees one origin and no CORS setup is needed while developing.
  const proxyTarget = env.VITE_API_PROXY || 'http://localhost:4000'
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server:
      env.VITE_USE_MOCKS === 'false'
        ? {
            proxy: {
              // http://localhost:5173/api/events → http://localhost:4000/api/events
              '/api': { target: proxyTarget, changeOrigin: true },
            },
          }
        : undefined,
  }
})
