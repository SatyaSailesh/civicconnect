import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import process from 'node:process'

const vercel = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8'))
const productionHeaders = Object.fromEntries(vercel.headers[0].headers.map(({ key, value }) => [key, value]))
const csp = productionHeaders['Content-Security-Policy']
const connectSources = csp.split(';')
  .map(directive => directive.trim().split(/\s+/))
  .find(([name]) => name === 'connect-src').slice(1)

// Vite injects a small inline React Refresh preamble only in dev mode.
const developmentHeaders = {
  ...productionHeaders,
  'Content-Security-Policy': csp
    .replace("script-src 'self';", "script-src 'self' 'unsafe-inline';")
    .replace("connect-src 'self'", "connect-src 'self' http://localhost:* ws://localhost:*"),
}

function productionApiUrl(value) {
  if (!value) {
    throw new Error('Missing VITE_API_URL. Set it to the deployed HTTPS API URL ending in /api before building CivicConnect.')
  }

  const url = URL.canParse(value) ? new URL(value) : null
  if (!/^https:\/\//i.test(value) || !url || url.username || url.password || url.search || url.hash ||
      !['/api', '/api/'].includes(url.pathname)) {
    throw new Error('Invalid VITE_API_URL. Use an absolute HTTPS URL ending in /api, without credentials, a query, or a fragment.')
  }

  const allowed = connectSources.some(source => source === url.origin ||
    (source.startsWith('https://*.') && !url.port && url.hostname.endsWith(source.slice('https://*'.length))))
  if (!allowed) {
    throw new Error('VITE_API_URL origin is blocked by the Content-Security-Policy. Add the API origin to connect-src in frontend/vercel.json.')
  }
  return url.origin + '/api'
}

export default defineConfig(({ command, mode }) => {
  const configured = loadEnv(mode, process.cwd(), 'VITE_').VITE_API_URL?.trim()
  const demo = mode === 'demo'
  const baseURL = command === 'build' ? productionApiUrl(configured) : demo ? '/api' : configured || '/api'

  return {
    plugins: [react()],
    define: { 'import.meta.env.VITE_API_URL': JSON.stringify(baseURL) },
    server: {
      headers: developmentHeaders,
      port: 5173,
      proxy: { '/api': demo ? 'http://127.0.0.1:5001' : 'http://127.0.0.1:5000' },
    },
    preview: { headers: productionHeaders, proxy: {} },
  }
})
