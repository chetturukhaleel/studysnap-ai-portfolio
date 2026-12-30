import process from 'node:process'
import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'

const backendProxyTarget = process.env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:3001'

export default defineConfig({
  define: {
    'import.meta.env.VERCEL': JSON.stringify(process.env.VERCEL === '1'),
  },
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api': backendProxyTarget,
      '/uploads': backendProxyTarget,
      '/slides': backendProxyTarget,
      '/health': backendProxyTarget,
    },
  },
})
