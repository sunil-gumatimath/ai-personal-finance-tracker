import { getAuthedUserId } from "../_services/auth.service.js"
import { queryOne } from "../_repositories/db.js"
import { buildUpdateQuery } from "../_repositories/_query-builder.js"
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

      // Validate currency if provided
      if (currency !== undefined) {
        const validCurrencies = ['USD', 'EUR', 'GBP', 'INR', 'JPY']
        if (!validCurrencies.includes(currency)) {
          res.status(400).json({ error: 'Invalid currency code' })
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
        profileUpdate.avatar_url = avatar_url
      }

      const existing = await queryOne<{ preferences: Record<string, unknown> | null }>(
        'SELECT preferences FROM profiles WHERE user_id = $1',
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
            mergedPlaintext[key] = value.trim()
          }
        }
      }

      const encryptedMerged = encryptPreferences(mergedPlaintext)

      await queryOne(
        'UPDATE profiles SET preferences = $1, currency = COALESCE($2, currency), updated_at = NOW() WHERE user_id = $3 RETURNING user_id',
        [JSON.stringify(encryptedMerged), currency || null, userId],
      )

      if (Object.keys(profileUpdate).length > 0) {
        // Use safe query builder to prevent SQL injection
        const usersQuery = buildUpdateQuery('users', profileUpdate, 'id = $1', [userId])
        const profilesQuery = buildUpdateQuery('profiles', profileUpdate, 'user_id = $1', [userId])

        if (usersQuery) await queryOne(usersQuery.text, usersQuery.values)
        if (profilesQuery) await queryOne(profilesQuery.text, profilesQuery.values)
      }

      res.status(200).json({
        ok: true,
        preferences: sanitizePreferencesForClient(mergedPlaintext),
        currency: currency || null,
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
