import { getAuthedUserId } from "../_services/auth.service.js";
import { query } from "../_repositories/db.js";
import {
	KiloCodeApiError,
	MissingApiKeyError,
} from "../_services/_ai_ai-provider.js";
import { generateWeeklyDigestContent } from "../_services/digest.service.js";
import type { ApiRequest, ApiResponse } from "../_utils/types.js";
import { sendApiError } from "../_utils/respond.js";

interface DigestRow {
	id: string;
	user_id: string;
	week_start: string;
	content: string;
	created_at: string;
}

/** Monday of the current week (week starts on Monday). */
function getWeekStart(date = new Date()): string {
	const d = new Date(date);
	const day = d.getDay(); // 0 = Sunday
	const diff = day === 0 ? -6 : 1 - day;
	d.setDate(d.getDate() + diff);
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, "0");
	const dd = String(d.getDate()).padStart(2, "0");
	return `${y}-${m}-${dd}`;
}

/** First day of the current calendar month. */
function getMonthStart(date = new Date()): string {
	const d = new Date(date.getFullYear(), date.getMonth(), 1);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

/** First day of the current calendar year. */
function getYearStart(date = new Date()): string {
	return `${date.getFullYear()}-01-01`;
}

/**
 * Stable archive key for a digest period.
 *
 * `week_start` is the `UNIQUE(user_id, week_start)` upsert key, so it has to
 * identify the *period*, not the rolling `today - N days` window. Previously
 * `custom` without an explicit `startDate` fell back to `result.startDate`
 * (which rolls daily), so regenerating the same custom digest on a later day
 * inserted duplicate archive rows instead of replacing the existing one.
 *
 * An explicit `startDate` (custom period) is honoured verbatim, since that one
 * really is chosen by the user. Otherwise, `custom` keys on the Monday of the
 * target week (`endDate` if provided, else `now`), matching `week`.
 */
function parseLocalDate(value: string): Date | null {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
	if (!match) return null;
	return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

export function getPeriodStartDate(
	period: "week" | "month" | "year" | "custom" | undefined,
	requestedStart?: string,
	requestedEnd?: string,
	now = new Date(),
): string {
	if (period === "custom" && requestedStart && parseLocalDate(requestedStart)) {
		return requestedStart;
	}
	switch (period) {
		case "month":
			return getMonthStart(now);
		case "year":
			return getYearStart(now);
		case "custom": {
			const anchor = requestedEnd ? (parseLocalDate(requestedEnd) ?? now) : now;
			return getWeekStart(anchor);
		}
		case "week":
		default:
			return getWeekStart(now);
	}
}

/**
 * AI weekly digest: `GET /api/ai/digest` returns the latest stored digest;
 * `POST /api/ai/digest` generates (or regenerates) one for the current week
 * from the last 7 days of data and persists it.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
	const userId = await getAuthedUserId(req);
	if (!userId) {
		res.status(401).json({ error: "Unauthorized" });
		return;
	}

	if (req.method === "GET") {
		try {
			const { rows } = await query<DigestRow>(
				`SELECT * FROM ai_digests WHERE user_id = $1 ORDER BY week_start DESC LIMIT 20`,
				[userId],
			);
			res.status(200).json({
				digest: rows[0] || null,
				history: rows,
			});
		} catch (error) {
			console.error("AI digest GET error:", error);
			sendApiError(res, error);
		}
		return;
	}

	if (req.method === "POST") {
		try {
			const body = (req.body && typeof req.body === "object" ? req.body : {}) as {
				period?: "week" | "month" | "year" | "custom";
				days?: number;
				startDate?: string;
				endDate?: string;
			};

			const result = await generateWeeklyDigestContent(userId, body, req.signal);
			// Stable per-period key — see `getPeriodStartDate`. Using the rolling
			// window start here made "regenerate" append duplicate archive rows.
			const weekStart = getPeriodStartDate(
				body.period,
				body.startDate,
				body.endDate,
			);

			// Upsert the digest for this timeframe.
			const { rows } = await query<DigestRow>(
				`INSERT INTO ai_digests (user_id, week_start, content)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id, week_start)
         DO UPDATE SET content = EXCLUDED.content, created_at = NOW()
         RETURNING *`,
				[userId, weekStart, result.content],
			);

			res.status(200).json({ digest: rows[0] || null });
		} catch (error) {
			console.error("AI digest POST error:", error);

			if (error instanceof MissingApiKeyError) {
				res.status(400).json({ error: error.message });
			} else if (error instanceof KiloCodeApiError) {
				const status =
					Number.isInteger(error.status) &&
					error.status >= 400 &&
					error.status <= 599
						? error.status
						: 502;
				res.status(status).json({ error: error.message });
			} else {
				sendApiError(res, error);
			}
		}
		return;
	}

	res.status(405).json({ error: "Method not allowed" });
}
