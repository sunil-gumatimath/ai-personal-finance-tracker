import type {
	AuthResponse,
	LogoutResponse,
	ProfileResponse,
	ProfileUpdateResponse,
	ProfileUpdatePayload,
	AccountsListResponse,
	AccountResponse,
	AccountCreatePayload,
	AccountUpdatePayload,
	LinkedCountResponse,
	CategoriesListResponse,
	CategoryResponse,
	CategoryPayload,
	TransactionsListResponse,
	TransactionResponse,
	TransactionCreatePayload,
	TransactionUpdatePayload,
	BudgetsListResponse,
	BudgetResponse,
	BudgetPayload,
	GoalsListResponse,
	GoalResponse,
	GoalPayload,
	DebtsListResponse,
	DebtResponse,
	DebtPayload,
	DebtPaymentsListResponse,
	DebtPaymentResponse,
	DebtPaymentPayload,
	AiInsightsResponse,
	AiParseResponse,
	AiDigestResponse,
	ProcessRecurringResponse,
	OkResponse,
	SystemLogsResponse,
} from "@/types";
import { ApiError } from "@/lib/errors";

/** Default ceiling for a single request. */
const API_DEFAULT_TIMEOUT_MS = 1000 * 60;

export class RequestAbortedError extends Error {
	constructor() {
		super("Request aborted");
		this.name = "RequestAbortedError";
	}
}

async function apiFetch<T>(
	path: string,
	options?: RequestInit & { timeoutMs?: number },
): Promise<T> {
	const headers = new Headers(options?.headers);
	if (!headers.has("Content-Type")) {
		headers.set("Content-Type", "application/json");
	}

	// A hung request used to leave the UI waiting forever. The bootstrap
	// `/api/auth?action=me` call had no timeout at all, so a server that
	// accepted the connection and never answered parked the app on
	// "Checking your session…" indefinitely.
	const timeoutMs = options?.timeoutMs ?? API_DEFAULT_TIMEOUT_MS;
	const timeoutSignal = AbortSignal.timeout(timeoutMs);
	const callerSignal = options?.signal ?? null;
	const signal = callerSignal
		? AbortSignal.any([callerSignal, timeoutSignal])
		: timeoutSignal;

	let res: Response;
	try {
		res = await fetch(path, {
			...options,
			headers,
			credentials: "include",
			signal,
		});
	} catch (_err) {
		// A caller-driven abort (component unmounted, request superseded) is a
		// normal control-flow signal, not an error to surface. Callers that
		// clean up in an effect need to be able to ignore it.
		if (callerSignal?.aborted) {
			throw new RequestAbortedError();
		}
		if (timeoutSignal.aborted) {
			throw new ApiError("The request timed out. Please try again.", {
				status: 0,
				code: "TIMEOUT_ERROR",
			});
		}
		// fetch() rejects on network failures (offline, server down, DNS
		// issues) with a raw TypeError. Convert it to a typed ApiError so
		// callers get a friendly message and a status they can branch on.
		throw new ApiError("Network error — please check your connection and try again.", {
			status: 0,
			code: "NETWORK_ERROR",
		});
	}

	if (!res.ok) {
		const error = await ApiError.fromResponse(res);
		// Global 401/403 handling: let AuthContext sign the user out and
		// redirect, unless the failure happened on an auth page itself.
		if (
			error.isAuthError &&
			!isPublicAuthRoute(window.location.pathname)
		) {
			window.dispatchEvent(new CustomEvent("app:session-expired"));
		}
		throw error;
	}

	return (await parseJsonBody<T>(res));
}

/**
 * Parse a JSON response body, tolerating the empty bodies that 204/205 and
 * some HEAD-ish responses return.
 *
 * A bare `res.json()` throws a raw `SyntaxError` ("Unexpected end of JSON
 * input") on an empty body, escaping as a non-`ApiError` that no caller
 * recognises — so a legitimate 204 looked like a crash.
 */
async function parseJsonBody<T>(res: Response): Promise<T> {
	if (res.status === 204 || res.status === 205) {
		return undefined as T;
	}
	const text = await res.text();
	if (text === "") return undefined as T;
	try {
		return JSON.parse(text) as T;
	} catch {
		throw new ApiError("The server returned an unreadable response.", {
			status: res.status,
			code: "INVALID_RESPONSE",
		});
	}
}

/**
 * Routes where an auth error is expected and must not force a redirect loop.
 *
 * Single source of truth: `AuthContext` imports this rather than keeping its
 * own copy. Two divergent copies of a security-relevant list is exactly how
 * "/login redirects to /login" bugs appear.
 *
 * Trailing slashes are tolerated because React Router matches them, so an
 * exact-match check let `/login/` fall through and fire a session-expired
 * redirect on the login page itself.
 */
export function isPublicAuthRoute(pathname: string): boolean {
	return ["/login", "/signup", "/forgot-password"].some(
		(route) => pathname === route || pathname === `${route}/`,
	);
}

export const api = {
	auth: {
		me: () => apiFetch<AuthResponse>("/api/auth?action=me"),
		login: (email: string, password: string) =>
			apiFetch<AuthResponse>("/api/auth?action=login", {
				method: "POST",
				body: JSON.stringify({ email, password }),
			}),
		signup: (email: string, password: string, fullName: string) =>
			apiFetch<AuthResponse>("/api/auth?action=signup", {
				method: "POST",
				body: JSON.stringify({ email, password, fullName }),
			}),
		logout: () =>
			apiFetch<LogoutResponse>("/api/auth?action=logout", { method: "POST" }),
		deleteAccount: () =>
			apiFetch<OkResponse>("/api/auth?action=delete-account", {
				method: "DELETE",
			}),
	},
	profile: {
		get: () => apiFetch<ProfileResponse>("/api/profile"),
		update: (payload: ProfileUpdatePayload) =>
			apiFetch<ProfileUpdateResponse>("/api/profile", {
				method: "PATCH",
				body: JSON.stringify(payload),
			}),
	},
	accounts: {
		list: (signal?: AbortSignal) =>
			apiFetch<AccountsListResponse>("/api/accounts", { signal }),
		create: (data: AccountCreatePayload) =>
			apiFetch<AccountResponse>("/api/accounts", {
				method: "POST",
				body: JSON.stringify(data),
			}),
		update: (id: string, data: AccountUpdatePayload) =>
			apiFetch<AccountResponse>(`/api/accounts?id=${encodeURIComponent(id)}`, {
				method: "PUT",
				body: JSON.stringify(data),
			}),
		delete: (id: string, cascade: boolean) =>
			apiFetch<OkResponse>(
				`/api/accounts?id=${encodeURIComponent(id)}&cascade=${cascade ? "1" : "0"}`,
				{
					method: "DELETE",
				},
			),
		linkedCount: (id: string) =>
			apiFetch<LinkedCountResponse>(
				`/api/accounts?action=linked-count&accountId=${encodeURIComponent(id)}`,
			),
	},
	categories: {
		list: (type?: string, signal?: AbortSignal) =>
			apiFetch<CategoriesListResponse>(
				`/api/categories${type ? `?type=${encodeURIComponent(type)}` : ""}`,
				{ signal },
			),
		create: (data: CategoryPayload) =>
			apiFetch<CategoryResponse>("/api/categories", {
				method: "POST",
				body: JSON.stringify(data),
			}),
		update: (id: string, data: Partial<CategoryPayload>) =>
			apiFetch<CategoryResponse>(
				`/api/categories?id=${encodeURIComponent(id)}`,
				{
					method: "PUT",
					body: JSON.stringify(data),
				},
			),
		delete: (id: string) =>
			apiFetch<OkResponse>(`/api/categories?id=${encodeURIComponent(id)}`, {
				method: "DELETE",
			}),
	},
	transactions: {
		list: (params?: { limit?: number; since?: string; until?: string }, signal?: AbortSignal) => {
			const qs = new URLSearchParams();
			if (params?.limit) qs.set("limit", String(params.limit));
			if (params?.since) qs.set("since", params.since);
			if (params?.until) qs.set("until", params.until);
			const suffix = qs.toString() ? `?${qs.toString()}` : "";
			return apiFetch<TransactionsListResponse>(`/api/transactions${suffix}`, {
				signal,
			});
		},
		create: (data: TransactionCreatePayload) =>
			apiFetch<TransactionResponse>("/api/transactions", {
				method: "POST",
				body: JSON.stringify(data),
			}),
		update: (id: string, data: TransactionUpdatePayload) =>
			apiFetch<TransactionResponse>(
				`/api/transactions?id=${encodeURIComponent(id)}`,
				{
					method: "PUT",
					body: JSON.stringify(data),
				},
			),
		delete: (id: string) =>
			apiFetch<OkResponse>(`/api/transactions?id=${encodeURIComponent(id)}`, {
				method: "DELETE",
			}),
		/** Materialize due recurring occurrences for the current user. */
		processRecurring: () =>
			apiFetch<ProcessRecurringResponse>(
				"/api/transactions?action=process-recurring",
				{ method: "POST" },
			),
	},
	budgets: {
		list: (signal?: AbortSignal) =>
			apiFetch<BudgetsListResponse>("/api/budgets", { signal }),
		create: (data: BudgetPayload) =>
			apiFetch<BudgetResponse>("/api/budgets", {
				method: "POST",
				body: JSON.stringify(data),
			}),
		update: (id: string, data: Partial<BudgetPayload>) =>
			apiFetch<BudgetResponse>(`/api/budgets?id=${encodeURIComponent(id)}`, {
				method: "PUT",
				body: JSON.stringify(data),
			}),
		delete: (id: string) =>
			apiFetch<OkResponse>(`/api/budgets?id=${encodeURIComponent(id)}`, {
				method: "DELETE",
			}),
	},
	goals: {
		list: () => apiFetch<GoalsListResponse>("/api/goals"),
		create: (data: GoalPayload) =>
			apiFetch<GoalResponse>("/api/goals", {
				method: "POST",
				body: JSON.stringify(data),
			}),
		update: (id: string, data: Partial<GoalPayload>) =>
			apiFetch<GoalResponse>(`/api/goals?id=${encodeURIComponent(id)}`, {
				method: "PUT",
				body: JSON.stringify(data),
			}),
		delete: (id: string) =>
			apiFetch<OkResponse>(`/api/goals?id=${encodeURIComponent(id)}`, {
				method: "DELETE",
			}),
	},
	debts: {
		list: () => apiFetch<DebtsListResponse>("/api/debts"),
		create: (data: DebtPayload) =>
			apiFetch<DebtResponse>("/api/debts", {
				method: "POST",
				body: JSON.stringify(data),
			}),
		update: (id: string, data: Partial<DebtPayload>) =>
			apiFetch<DebtResponse>(`/api/debts?id=${encodeURIComponent(id)}`, {
				method: "PUT",
				body: JSON.stringify(data),
			}),
		delete: (id: string) =>
			apiFetch<OkResponse>(`/api/debts?id=${encodeURIComponent(id)}`, {
				method: "DELETE",
			}),
		payments: {
			list: (debtId: string) =>
				apiFetch<DebtPaymentsListResponse>(
					`/api/debts?action=payments&debtId=${encodeURIComponent(debtId)}`,
				),
			create: (debtId: string, data: DebtPaymentPayload) =>
				apiFetch<DebtPaymentResponse>(
					`/api/debts?action=payments&debtId=${encodeURIComponent(debtId)}`,
					{
						method: "POST",
						body: JSON.stringify(data),
					},
				),
		},
	},
	ai: {
		insights: {
			list: () => apiFetch<AiInsightsResponse>("/api/ai/insights"),
			generate: (forceRefresh: boolean) =>
				apiFetch<AiInsightsResponse>("/api/ai/insights", {
					method: "POST",
					body: JSON.stringify({ forceRefresh }),
				}),
			dismiss: (id: string) =>
				apiFetch<OkResponse>(`/api/ai/insights?id=${encodeURIComponent(id)}`, {
					method: "PATCH",
				}),
		},
		/**
		 * Streaming chat: the reply arrives as newline-delimited JSON events
		 * over a chunked response, so onDelta fires as tokens are generated
		 * instead of after the full wait. Resolves with the complete reply
		 * text; throws ApiError on any failure (including error events sent
		 * mid-stream). Pass an AbortSignal to cancel.
		 */
		chatStream: async (
			message: string,
			aiPreferences?: {
				aiProvider?: string;
				kilocodeModel?: string;
			},
			history?: Array<{ role: "user" | "assistant"; content: string }>,
			onDelta?: (text: string) => void,
			signal?: AbortSignal,
		): Promise<string> => {
			// Default 60s timeout so a hung upstream (or the server's own
			// 60s maxDuration) doesn't spin forever on the client (M6). Composed
			// with any caller-supplied signal so the Stop button still works.
			const timeoutSignal = AbortSignal.timeout(API_DEFAULT_TIMEOUT_MS);
			const effectiveSignal = signal
				? (AbortSignal.any([signal, timeoutSignal]) as AbortSignal)
				: timeoutSignal;

			let res: Response;
			try {
				res = await fetch("/api/ai/chat", {
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						Accept: "text/event-stream",
					},
					body: JSON.stringify({ message, aiPreferences, history }),
					credentials: "include",
					signal: effectiveSignal,
				});
			} catch (error) {
				if (signal?.aborted) {
					throw error;
				}
				if (timeoutSignal.aborted) {
					throw new ApiError(
						"The AI request timed out. Please try again.",
						{ status: 0, code: "TIMEOUT_ERROR" },
					);
				}
				throw new ApiError(
					"Network error — please check your connection and try again.",
					{ status: 0, code: "NETWORK_ERROR" },
				);
			}

			if (!res.ok || !res.body) {
				let message_ = `Request failed (${res.status})`;
				try {
					const data = (await res.json()) as { error?: string };
					if (data?.error) message_ = data.error;
				} catch {
					// no JSON body; keep fallback
				}
				throw new ApiError(message_, { status: res.status });
			}

			const reader = res.body.getReader();
			const decoder = new TextDecoder();
			let buffer = "";
			let full = "";

			const handleLine = (rawLine: string) => {
				const line = rawLine.trim();
				if (!line) return;
				let evt: { type?: string; text?: unknown; message?: unknown };
				try {
					evt = JSON.parse(line);
				} catch {
					return; // ignore malformed lines
				}
				if (evt.type === "delta" && typeof evt.text === "string") {
					full += evt.text;
					onDelta?.(evt.text);
				} else if (evt.type === "error") {
					throw new ApiError(
						typeof evt.message === "string"
							? evt.message
							: "The AI service is temporarily unavailable. Please try again.",
						{ status: 502 },
					);
				}
			};

			try {
				for (;;) {
					const { done, value } = await reader.read();
					if (done) break;
					buffer += decoder.decode(value, { stream: true });
					let newlineIndex: number;
					while ((newlineIndex = buffer.indexOf("\n")) >= 0) {
						const line = buffer.slice(0, newlineIndex);
						buffer = buffer.slice(newlineIndex + 1);
						handleLine(line);
					}
				}
				handleLine(buffer); // flush any trailing line without newline
			} catch (error) {
				// Release the connection when bailing out mid-stream (error event,
				// abort); the server notices the closed socket and stops generating.
				await reader.cancel().catch(() => {});
				if (signal?.aborted) {
					throw error;
				}
				if (timeoutSignal.aborted) {
					throw new ApiError(
						"The AI request timed out. Please try again.",
						{ status: 0, code: "TIMEOUT_ERROR" },
					);
				}
				throw error;
			} finally {
				reader.releaseLock();
			}

			return full;
		},
		parseTransaction: (
			message: string,
			aiPreferences?: {
				aiProvider?: string;
				kilocodeModel?: string;
			},
		) =>
			apiFetch<AiParseResponse>("/api/ai/parse-transaction", {
				method: "POST",
				body: JSON.stringify({ message, aiPreferences }),
			}),
		digest: {
			get: () => apiFetch<AiDigestResponse>("/api/ai/digest"),
			generate: (options?: {
				period?: "week" | "month" | "year" | "custom";
				days?: number;
				startDate?: string;
				endDate?: string;
			}) =>
				apiFetch<AiDigestResponse>("/api/ai/digest", {
					method: "POST",
					body: options ? JSON.stringify(options) : undefined,
				}),
		},
	},
	systemLogs: {
		list: () => apiFetch<SystemLogsResponse>("/api/system-logs"),
	},
};
