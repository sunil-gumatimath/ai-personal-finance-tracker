import { getAuthedUserId } from "../_services/auth.service.js"
import { queryOne } from "../_repositories/db.js"
import {
  decryptPreferences,
  encryptPreferences,
  sanitizePreferencesForClient,
} from "../_utils/crypto.js"
import type { ApiRequest, ApiResponse } from "../_utils/types.js"
import { sendApiError } from "../_utils/respond.js"

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const userId = await getAuthedUserId(req)
  if (!userId) {
    res.status(401).json({ error: 'Unauthorized' })
    return
  }

  if (req.method === 'GET') {
    try {
      const row = await queryOne<{ preferences: Record<string, unknown> | null; currency: string | null }>(
        'SELECT preferences, currency FROM profiles WHERE user_id = $1',
        [userId],
      )
      const decryptedPrefs = decryptPreferences(row?.preferences || {})
      res.status(200).json({
        preferences: sanitizePreferencesForClient(decryptedPrefs),
        currency: row?.currency || null,
      })
    } catch (error) {
      console.error('Profile GET error:', error)
      res.status(500).json({ error: 'Server error' })
    }
    return
  }

  if (req.method === 'PATCH') {
    try {
      const body = req.body || {}
      const preferences = body.preferences as Record<string, unknown> | undefined
      const apiKeys = body.apiKeys as Record<string, unknown> | undefined
      const currency = typeof body.currency === 'string' ? body.currency : undefined
      const full_name = body.full_name
      const avatar_url = body.avatar_url

      const VALID_CURRENCIES = ['USD', 'EUR', 'GBP', 'INR', 'JPY'] as const
const VALID_ACCENTS = new Set(['default', 'emerald', 'navy', 'violet', 'cyan', 'rose', 'amber'])
      // Validate currency if provided
      if (currency !== undefined) {
        if (!VALID_CURRENCIES.includes(currency as (typeof VALID_CURRENCIES)[number])) {
          res.status(400).json({ error: 'Invalid currency code' })
          return
        }
      }

      if (preferences !== undefined) {
        if (typeof preferences !== 'object' || preferences === null || Array.isArray(preferences)) {
          res.status(400).json({ error: 'Preferences must be an object' })
          return
        }
        if (
          Object.hasOwn(preferences, 'accent') &&
          preferences.accent !== undefined &&
          (typeof preferences.accent !== 'string' || !VALID_ACCENTS.has(preferences.accent))
        ) {
          res.status(400).json({ error: 'Invalid accent preference' })
          return
        }
      }

      // Validate EVERY field before writing anything. The preferences/currency
      // UPDATE used to commit before the full_name/avatar_url type checks ran,
      // so a request with valid preferences but a non-string full_name persisted
      // the preferences and *then* returned 400 — a partial mutation the client
      // believes failed. Collect type errors first, then write once.
      const profileUpdate: Record<string, unknown> = {}
      if (full_name !== undefined) {
        if (typeof full_name !== 'string') {
          res.status(400).json({ error: 'Full name must be a string' })
          return
        }
        profileUpdate.full_name = full_name
      }
      if (avatar_url !== undefined) {
        if (avatar_url !== null && typeof avatar_url !== 'string') {
          res.status(400).json({ error: 'Avatar URL must be a string or null' })
          return
        }
        if (typeof avatar_url === 'string' && avatar_url.trim().length > 0) {
          const trimmedAvatar = avatar_url.trim()
          const isSafeRelative = trimmedAvatar.startsWith('/') && !trimmedAvatar.startsWith('//')
          if (!isSafeRelative) {
            try {
              const parsedUrl = new URL(trimmedAvatar)
              if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
                res.status(400).json({ error: 'Avatar URL must use http or https' })
                return
              }
            } catch {
              res.status(400).json({ error: 'Avatar URL must be a valid http(s) URL' })
              return
            }
          }
          profileUpdate.avatar_url = trimmedAvatar
        } else {
          profileUpdate.avatar_url = null
        }
      }

      const existing = await queryOne<{ preferences: Record<string, unknown> | null; currency: string | null }>(
        'SELECT preferences, currency FROM profiles WHERE user_id = $1',
        [userId],
      )

      const decryptedExisting = decryptPreferences(existing?.preferences || {})
      const decryptedIncoming = { ...(preferences || {}) }
      delete decryptedIncoming.kilocodeApiKey
      delete decryptedIncoming.kilocodeApiKeyConfigured

      const mergedPlaintext = {
        ...decryptedExisting,
        ...decryptedIncoming,
      }

      if (apiKeys && typeof apiKeys === 'object' && !Array.isArray(apiKeys)) {
        for (const key of ['kilocodeApiKey'] as const) {
          const value = apiKeys[key]
          if (value === null) {
            delete mergedPlaintext[key]
          } else if (typeof value === 'string' && value.trim()) {
            const trimmedKey = value.trim()
            if (trimmedKey.startsWith('enc:aes256gcm:')) {
              res.status(400).json({ error: 'Invalid API key format' })
              return
            }
            mergedPlaintext[key] = trimmedKey
          }
        }
      }

      const encryptedMerged = encryptPreferences(mergedPlaintext)

		const hasFullName = typeof profileUpdate.full_name === 'string'
		const hasAvatarUrl = Object.hasOwn(profileUpdate, 'avatar_url')
		await queryOne(
			`WITH updated_user AS (
				UPDATE users SET
					full_name = CASE WHEN $3::boolean THEN $4::text ELSE full_name END,
					avatar_url = CASE WHEN $5::boolean THEN $6::text ELSE avatar_url END
				WHERE id = $7
				RETURNING id
			)
			UPDATE profiles SET
				preferences = $1,
				currency = COALESCE($2, currency),
				full_name = CASE WHEN $3::boolean THEN $4::text ELSE full_name END,
				avatar_url = CASE WHEN $5::boolean THEN $6::text ELSE avatar_url END,
				updated_at = NOW()
			WHERE user_id = $7
			RETURNING user_id`,
			[
				JSON.stringify(encryptedMerged),
				currency || null,
				hasFullName,
				profileUpdate.full_name ?? null,
				hasAvatarUrl,
				profileUpdate.avatar_url ?? null,
				userId,
			],
		)

      res.status(200).json({
        ok: true,
        preferences: sanitizePreferencesForClient(mergedPlaintext),
        currency: currency || existing?.currency || null,
      })
    } catch (error) {
      console.error('Profile PATCH error:', error)
      // Branch on the ERROR TYPE, not on a substring of its message.
      //
      // The old check (`message.includes('Invalid')`) mislabelled any *server*
      // error whose text happened to contain "Invalid" as a client error, and
      // `sendApiError` already does this correctly and fail-safely by mapping
      // `AppError` subclasses to their own status.
      sendApiError(res, error)
    }
    return
  }

  res.status(405).json({ error: 'Method not allowed' })
}
