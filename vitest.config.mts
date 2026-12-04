import { defineConfig } from 'vitest/config'
import fs from 'node:fs'
import path from 'node:path'

/**
 * Load `.env.local` for tests.
 *
 * Next.js loads `.env.local` for the app, but vitest is a separate process and
 * does not. Without this, `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` are
 * invisible to the test run and the Supabase contract suite silently skips —
 * which looks exactly like "everything is fine".
 *
 * Real environment variables win, so CI can override the local file.
 */
function readEnvLocal(): Record<string, string> {
  const file = path.resolve(import.meta.dirname, '.env.local')
  if (!fs.existsSync(file)) return {}

  const out: Record<string, string> = {}
  for (const rawLine of fs.readFileSync(file, 'utf8').split('\n')) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue

    const eq = line.indexOf('=')
    if (eq <= 0) continue

    const key = line.slice(0, eq).trim()
    let value = line.slice(eq + 1).trim()

    // Tolerate quoted values, which people paste out of dashboards.
    const quoted =
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    if (quoted && value.length >= 2) value = value.slice(1, -1)

    if (value.length === 0) continue
    if (process.env[key] === undefined) out[key] = value
  }
  return out
}

const envLocal = readEnvLocal()

// Config-time: so anything evaluated here can see them too.
Object.assign(process.env, envLocal)

export default defineConfig({
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, './src') },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Worker-time: tests run in separate processes, so pass them explicitly.
    env: envLocal,
    coverage: {
      provider: 'v8',
      include: ['src/game/**/*.ts', 'src/server/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/**/*.contract.ts'],
    },
  },
})
