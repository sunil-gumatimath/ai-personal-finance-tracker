import { createAuthClient } from "@neondatabase/auth"
import { BetterAuthReactAdapter } from "@neondatabase/auth/react/adapters"

/**
 * Neon Auth client for the frontend.
 * Auth requests use the same-origin proxy so cookies remain on the app domain.
 * Production's proxy reads NEON_AUTH_URL server-side; local development can
 * override its base path with VITE_NEON_AUTH_URL.
 */
const isProduction = typeof window !== 'undefined' && !window.location.hostname.includes('localhost') && window.location.hostname !== '127.0.0.1'

const rewriteAuthUrl =
  `${typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173'}/neon-auth/auth`

// Production auth always uses the same-origin proxy, which reads NEON_AUTH_URL
// server-side. Local development may override the base path for a standalone
// auth endpoint when needed.
const envAuthUrl = import.meta.env.VITE_NEON_AUTH_URL as string | undefined
const authUrl = isProduction
  ? rewriteAuthUrl
  : (envAuthUrl || rewriteAuthUrl)

// If neither is available (extremely unlikely), log a loud error.
if (!authUrl) console.error('❌ Neon Auth URL is missing. Signup/Login will fail.')

export const authClient = createAuthClient(
  authUrl,
  { adapter: BetterAuthReactAdapter() }
)
