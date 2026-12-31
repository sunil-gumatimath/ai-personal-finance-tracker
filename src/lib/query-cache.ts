/**
 * Lightweight in-memory GET response cache with TTL and automatic invalidation.
 *
 * Keeps navigating between Dashboard, Transactions, Reports, Budgets, and
 * Accounts snappy without adding an external state-management dependency.
 * Any mutation through `apiFetch` invalidates the related path prefixes so
 * users never see stale balances or lists after creating, editing, or deleting.
 */

export const DEFAULT_CACHE_TTL_MS = 30_000;

interface CacheEntry<T = unknown> {
	value: T;
	expiresAt: number;
}

class QueryCache {
	private store = new Map<string, CacheEntry>();
	private _version = 0;

	get version(): number {
		return this._version;
	}

	get<T>(key: string, now = Date.now()): T | undefined {
		const entry = this.store.get(key);
		if (!entry) return undefined;
		if (entry.expiresAt <= now) {
			this.store.delete(key);
			return undefined;
		}
		return entry.value as T;
	}

	set<T>(
		key: string,
		value: T,
		ttlMs = DEFAULT_CACHE_TTL_MS,
		now = Date.now(),
		expectedVersion?: number,
	): void {
		if (ttlMs <= 0) return;
		// Drop writes from requests started before a mutation/clear so stale
		// responses cannot poison the cache after an invalidation.
		if (expectedVersion !== undefined && expectedVersion !== this._version) {
			return;
		}
		this.store.set(key, { value, expiresAt: now + ttlMs });
	}

	invalidate(prefix: string): void {
		this._version++;
		for (const key of this.store.keys()) {
			if (key.startsWith(prefix)) {
				this.store.delete(key);
			}
		}
	}

	invalidateMany(prefixes: readonly string[]): void {
		this._version++;
		for (const prefix of prefixes) {
			for (const key of this.store.keys()) {
				if (key.startsWith(prefix)) {
					this.store.delete(key);
				}
			}
		}
	}

	clear(): void {
		this._version++;
		this.store.clear();
	}

	get size(): number {
		return this.store.size;
	}
}

export const queryCache = new QueryCache();

/** Paths that should be cached on GET. Auth/health/logs stay uncached. */
const CACHEABLE_GET_PREFIXES = [
	"/api/accounts",
	"/api/categories",
	"/api/transactions",
	"/api/budgets",
	"/api/goals",
	"/api/debts",
	"/api/profile",
	"/api/ai/insights",
	"/api/ai/digest",
] as const;

export function isCacheableGetPath(path: string): boolean {
	return CACHEABLE_GET_PREFIXES.some((prefix) => path.startsWith(prefix));
}

/**
 * Returns the cache key prefixes that must be invalidated after a successful
 * mutation on `path`. Returning `null` clears the entire cache (used for
 * auth transitions like login/logout/delete-account).
 */
export function prefixesInvalidatedByMutation(path: string): string[] | null {
	if (path.startsWith("/api/auth")) return null;
	if (path.startsWith("/api/transactions")) {
		return ["/api/transactions", "/api/accounts", "/api/budgets", "/api/ai/"];
	}
	if (path.startsWith("/api/accounts")) {
		return ["/api/accounts", "/api/transactions", "/api/budgets", "/api/ai/"];
	}
	if (path.startsWith("/api/categories")) {
		return ["/api/categories", "/api/transactions", "/api/budgets"];
	}
	if (path.startsWith("/api/budgets")) {
		return ["/api/budgets", "/api/ai/"];
	}
	if (path.startsWith("/api/goals")) {
		return ["/api/goals"];
	}
	if (path.startsWith("/api/debts")) {
		return ["/api/debts"];
	}
	if (path.startsWith("/api/profile")) {
		return ["/api/profile"];
	}
	if (path.startsWith("/api/ai/insights")) {
		return ["/api/ai/insights"];
	}
	if (path.startsWith("/api/ai/digest")) {
		return ["/api/ai/digest"];
	}
	return [];
}
