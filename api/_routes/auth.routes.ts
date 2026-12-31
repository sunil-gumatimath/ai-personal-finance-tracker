import {
	authClient,
	getAuthOrigin,
	getAuthedUserId,
	getRequestToken,
	buildSessionCookie,
	buildClearedSessionCookie,
} from "../_services/auth.service.js";
import { query, queryOne } from "../_repositories/db.js";
import { ensureDefaultCategories } from "../_utils/default-categories.js";
import {
	checkRateLimit,
	recordFailedAttempt,
} from "../_middleware/rate-limit.js";
import type { ApiRequest, ApiResponse } from "../_utils/types.js";
import { logEvent } from "../_services/audit-log.service.js";
import { migrateLegacyUser } from "../_services/legacy-user-migration.service.js";
import { getClientId } from "../_config/server-config.js";

type ErrorWithDetails = {
	code?: unknown;
	message?: unknown;
	status?: unknown;
	cause?: unknown;
	stack?: unknown;
};

function asErrorDetails(error: unknown): ErrorWithDetails {
	return typeof error === "object" && error !== null ? error : {};
}

function getErrorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

async function tryEnsureDefaultCategories(userId: string): Promise<void> {
	try {
		await ensureDefaultCategories(userId);
	} catch (dbError: unknown) {
		console.error("Database sync error (default categories):", dbError);
	}
}

/**
 * An external Neon Auth project keeps users and sessions in its own database,
 * so mirror both locally; `getAuthedUserId` resolves tokens from `neon_auth.session`.
 * shortcut: assumes the provider's 7-day session lifetime.
 */
async function mirrorNeonAuthSession(
	userId: string,
	name: string,
	email: string,
	token: string,
): Promise<void> {
	await queryOne(
		`INSERT INTO neon_auth."user" (id, name, email, "emailVerified")
		 VALUES ($1, $2, $3, false) ON CONFLICT (id) DO NOTHING`,
		[userId, name, email],
	);
	await queryOne(
		`INSERT INTO neon_auth.session (token, "userId", "expiresAt", "updatedAt")
		 VALUES ($1, $2, NOW() + INTERVAL '7 days', NOW())
		 ON CONFLICT (token) DO NOTHING`,
		[token, userId],
	);
}

/**
 * Adopt a legacy user row when the fresh Neon Auth id collides with an
 * existing email. The migration itself is a single atomic statement in
 * legacy-user-migration.service.ts.
 */
async function tryMigrateLegacyUser(
	context: "signup" | "login",
	neonAuthUserId: string,
	email: string,
	fullName: string,
	dbError: unknown,
): Promise<void> {
	const details = asErrorDetails(dbError);
	const message = typeof details.message === "string" ? details.message : "";
	if (details.code !== "23505" || !message.includes("email")) {
		console.error(
			`Database sync error during ${context} (users table):`,
			dbError,
		);
		return;
	}

	console.warn(
		`Migrating legacy user during ${context} for Neon Auth ID:`,
		neonAuthUserId,
	);
	try {
		const { migrated } = await migrateLegacyUser({
			newUserId: neonAuthUserId,
			email,
			fullName,
		});
		if (migrated) {
			console.log(`Legacy user migration during ${context} complete.`);
		} else {
			console.warn(`No legacy user found to migrate during ${context}.`);
		}
	} catch (migrationError) {
		console.error(
			`Legacy user migration during ${context} failed:`,
			migrationError,
		);
	}
}

async function handleMe(req: ApiRequest, res: ApiResponse) {
	if (req.method !== "GET") {
		res.status(405).json({ error: "Method not allowed" });
		return;
	}

	try {
		const userId = await getAuthedUserId(req);
		if (!userId) {
			res.status(401).json({ error: "Unauthorized" });
			return;
		}

		const dbUser = await queryOne<{
			id: string;
			email: string;
			full_name: string;
			avatar_url: string | null;
			created_at: string;
		}>(
			"SELECT id, email, full_name, avatar_url, created_at FROM users WHERE id = $1",
			[userId],
		);
		if (!dbUser) {
			res.status(401).json({ error: "User not found" });
			return;
		}

		res.status(200).json({
			user: {
				id: dbUser.id,
				email: dbUser.email,
				user_metadata: {
					full_name: dbUser.full_name,
					avatar_url: dbUser.avatar_url,
				},
				app_metadata: {},
				aud: "authenticated",
				created_at: dbUser.created_at,
			},
		});
	} catch (error) {
		console.error("Auth me error:", error);
		res.status(500).json({ error: "Server error" });
	}
	return;
}

async function handleLogout(req: ApiRequest, res: ApiResponse) {
	if (req.method !== "POST") {
		res.status(405).json({ error: "Method not allowed" });
		return;
	}

	// Auth routes limit themselves (they are excluded from the global limiter),
	// and logout performs a session DELETE plus an audit write, so it needs the
	// same guard as login/signup to prevent unbounded DB writes.
	const clientId = getClientId(req.headers);
	const rateCheck = await checkRateLimit(clientId, "logout", true);
	if (!rateCheck.allowed) {
		res.status(429).json({ error: "Too many requests. Please try again later." });
		return;
	}

	const token = getRequestToken(req);
	if (token) {
		await query("DELETE FROM neon_auth.session WHERE token = $1", [token]);
	}

	res.setHeader("Set-Cookie", buildClearedSessionCookie(req));

	res.status(200).json({ ok: true });
	return;
}

async function handleDeleteAccount(req: ApiRequest, res: ApiResponse) {
	if (req.method !== "DELETE") {
		res.status(405).json({ error: "Method not allowed" });
		return;
	}

	try {
		const userId = await getAuthedUserId(req);
		if (!userId) {
			res.status(401).json({ error: "Unauthorized" });
			return;
		}

		const userToDelete = await queryOne<{ email: string }>(
			"SELECT email FROM users WHERE id = $1",
			[userId],
		);
		const userEmail = userToDelete?.email || "unknown";

		console.log(`🗑️ Initiating permanent deletion for user: ${userId}`);

		// All three deletes run in ONE statement via data-modifying CTEs so
		// they commit or roll back together — the neon HTTP driver can't hold
		// an interactive transaction across separate queries. Deleting
		// public.users first cascades to all app data; the neon_auth deletes
		// revoke sessions and wipe the login identity. None of these tables
		// reference each other, so CTE evaluation order is irrelevant.
		await query(
			`WITH deleted_sessions AS (
				DELETE FROM neon_auth.session WHERE "userId" = $1 RETURNING token
			), deleted_identity AS (
				DELETE FROM neon_auth.user WHERE id = $1 RETURNING id
			), deleted_user AS (
				DELETE FROM public.users WHERE id = $1 RETURNING id
			)
			SELECT
				(SELECT count(*) FROM deleted_sessions) AS sessions,
				(SELECT count(*) FROM deleted_identity) AS identities,
				(SELECT count(*) FROM deleted_user) AS users`,
			[userId],
		);
		res.setHeader("Set-Cookie", buildClearedSessionCookie(req));

		console.log(`✅ Successfully wiped user: ${userId}`);

		await logEvent(null, {
			action: "USER_DELETED",
			resource: "auth/delete-account",
			oldValue: `Wiped all user data and identity for ${userEmail}`,
			userId,
			userEmail,
			severity: "critical",
			status: "success",
		});

		res.status(200).json({ ok: true, message: "Account deleted completely" });
	} catch (error) {
		console.error("Delete account error:", error);
		res.status(500).json({ error: "Failed to delete account" });
	}
	return;
}

async function handleSync(req: ApiRequest, res: ApiResponse) {
	if (req.method !== "POST") {
		res.status(405).json({ error: "Method not allowed" });
		return;
	}

	try {
		const userId = await getAuthedUserId(req);
		if (!userId) {
			res.status(401).json({ error: "Unauthorized" });
			return;
		}

		// Look up the user from our database
		const dbUser = await queryOne<{
			id: string;
			email: string;
			full_name: string;
		}>("SELECT id, email, full_name FROM users WHERE id = $1", [userId]);

		if (!dbUser) {
			res.status(401).json({ error: "User not found" });
			return;
		}

		const body = req.body || {};
		const fullName =
			typeof body.fullName === "string"
				? body.fullName
				: dbUser.full_name || "Unknown";

		// Update user's full_name if provided
		try {
			await queryOne(`UPDATE users SET full_name = $1 WHERE id = $2`, [
				fullName,
				userId,
			]);
		} catch (dbError: unknown) {
			console.error("Database sync error (users table):", dbError);
		}

		// Ensure profile exists in our database
		try {
			await queryOne(
				"INSERT INTO profiles (user_id, full_name, currency) VALUES ($1, $2, $3) ON CONFLICT (user_id) DO NOTHING",
				[userId, fullName, "INR"],
			);
		} catch (dbError: unknown) {
			console.error("Database sync error (profiles table):", dbError);
		}

		await tryEnsureDefaultCategories(userId);

		res.status(200).json({ ok: true });
	} catch (error) {
		console.error("Sync error:", error);
		res.status(500).json({ error: "Server error" });
	}
	return;
}

async function handleSignup(req: ApiRequest, res: ApiResponse) {
	if (req.method !== "POST") {
		res.status(405).json({ error: "Method not allowed" });
		return;
	}

	const clientId = getClientId(req.headers);
	const rateCheck = await checkRateLimit(clientId, "signup", true);
	if (!rateCheck.allowed) {
		await logEvent(null, {
			action: "USER_SIGNUP",
			resource: "auth/signup",
			newValue: "Rate limit hit for signup",
			userEmail:
				typeof req.body?.email === "string" ? req.body.email : "unknown",
			severity: "warning",
			status: "failure",
			metadata: { clientId },
		});
		res
			.status(429)
			.json({ error: "Too many signup attempts. Please try again later." });
		return;
	}

	try {
		const body = req.body || {};
		const email = typeof body.email === "string" ? body.email : "";
		const password = typeof body.password === "string" ? body.password : "";
		const fullName = typeof body.fullName === "string" ? body.fullName : "";

		if (!email || !password || !fullName) {
			await logEvent(null, {
				action: "USER_SIGNUP",
				resource: "auth/signup",
				newValue: "Validation error: Missing fields",
				userEmail: email || "unknown",
				severity: "warning",
				status: "failure",
			});
			res
				.status(400)
				.json({ error: "Email, password, and full name are required" });
			return;
		}

		// Neon Auth requires Origin header even for server-side calls
		const { data, error } = await authClient.signUp.email({
			email,
			password,
			name: fullName,
			fetchOptions: {
				headers: {
					Origin: getAuthOrigin(req),
				},
			},
		});

		if (error) {
			console.warn("Neon Auth signup rejected the request");
			await logEvent(null, {
				action: "USER_SIGNUP",
				resource: "auth/signup",
				newValue: error.message || "Signup failed",
				userEmail: email,
				severity: "warning",
				status: "failure",
				metadata: {
					// The full provider error object can carry a `body` that
					// echoes request content. Persist only its message/status so a
					// credential cannot end up in `system_logs.metadata`.
					errorMessage: getErrorMessage(error),
					status: Number(asErrorDetails(error).status) || undefined,
				},
			});
			// Constant body for the same enumeration reason as the 409 branch
			// below — a distinct message here is just as revealing.
			res.status(400).json({ error: "Unable to create that account" });
			return;
		}

		if (data?.user) {
			const token = data.token;
			if (!token) {
				res
					.status(502)
					.json({ error: "Authentication session was not created" });
				return;
			}

			await logEvent(null, {
				action: "USER_SIGNUP",
				resource: "auth/signup",
				newValue: "User signed up successfully",
				userId: data.user.id,
				userEmail: email,
				severity: "info",
				status: "success",
				metadata: { fullName },
			});

			// Ensure user exists in our users table (required for foreign key in profiles)
			// Handle email conflict from legacy users
			try {
				await queryOne(
					`INSERT INTO users (id, email, full_name) VALUES ($1, $2, $3)
                         ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, email = EXCLUDED.email`,
					[data.user.id, email, fullName],
				);
			} catch (dbError: unknown) {
				await tryMigrateLegacyUser(
					"signup",
					data.user.id,
					email,
					fullName,
					dbError,
				);
			}

			// Ensure profile exists in our database
			try {
				await queryOne(
					"INSERT INTO profiles (user_id, full_name, currency) VALUES ($1, $2, $3) ON CONFLICT (user_id) DO NOTHING RETURNING user_id",
					[data.user.id, fullName, "INR"],
				);
			} catch (dbError: unknown) {
				console.error(
					"Database sync error during signup (profiles table):",
					dbError,
				);
			}

			await tryEnsureDefaultCategories(data.user.id);

			await mirrorNeonAuthSession(
				data.user.id,
				data.user.name || fullName || "Unknown",
				data.user.email,
				token,
			);

			res.setHeader("Set-Cookie", buildSessionCookie(token, req));
			res.status(201).json({
				user: {
					id: data.user.id,
					email: data.user.email,
					user_metadata: {
						full_name: data.user.name,
						avatar_url: data.user.image,
					},
					app_metadata: {},
					aud: "authenticated",
					created_at: data.user.createdAt,
				},
			});
		} else {
			res.status(500).json({ error: "Failed to create user" });
		}
	} catch (error: unknown) {
		const details = asErrorDetails(error);
		const message = getErrorMessage(error);
		console.error("Signup error:", error);
		const status = Number(details.status || (details as Record<string, unknown>).statusCode) || 0;
		const body = (details as Record<string, unknown>).body;
		const bodyMsg = (typeof body === "object" && body !== null && "message" in body ? String((body as Record<string, unknown>).message) : "") || message;

		if (
			status === 400 ||
			status === 409 ||
			bodyMsg.includes("already exists") ||
			bodyMsg.toLowerCase().includes("user already exists")
		) {
			// Log the upstream detail; return a CONSTANT body.
			//
			// Echoing `bodyMsg` verbatim leaked whatever the auth provider said,
			// which may include DB/infra wording. It was also an account
			// enumeration oracle: a distinct message for an already-registered
			// address lets anyone test whether an email has an account, with no
			// need to attempt a login. `handleLogin` already clamps its response
			// for exactly this reason; signup did not.
			//
			// The correct fix for "is this email taken?" is a product decision
			// (usually a post-signup "check your inbox" flow), not a leaked
			// provider error string.
			res.status(400).json({ error: "Unable to create that account" });
			return;
		}
		res.status(500).json({ error: "Server error" });
	}
	return;
}

async function handleLogin(req: ApiRequest, res: ApiResponse) {
	if (req.method !== "POST") {
		res.status(405).json({ error: "Method not allowed" });
		return;
	}

	const clientId = getClientId(req.headers);
	const rateCheck = await checkRateLimit(clientId, "login", true);
	if (!rateCheck.allowed) {
		await logEvent(null, {
			action: "USER_LOGIN",
			resource: "auth/login",
			newValue: "Rate limit hit for login",
			userEmail:
				typeof req.body?.email === "string" ? req.body.email : "unknown",
			severity: "warning",
			status: "failure",
			metadata: { clientId },
		});
		res
			.status(429)
			.json({ error: "Too many login attempts. Please try again later." });
		return;
	}

	try {
		const body = req.body || {};
		const email = typeof body.email === "string" ? body.email : "";
		const password = typeof body.password === "string" ? body.password : "";

		if (!email || !password) {
			await logEvent(null, {
				action: "USER_LOGIN",
				resource: "auth/login",
				newValue: "Validation error: Missing email or password",
				userEmail: email || "unknown",
				severity: "warning",
				status: "failure",
			});
			res.status(400).json({ error: "Email and password are required" });
			return;
		}

		// Neon Auth requires Origin header even for server-side calls
		const { data, error } = await authClient.signIn.email({
			email,
			password,
			fetchOptions: {
				headers: {
					Origin: getAuthOrigin(req),
				},
			},
		});

		if (error) {
			await recordFailedAttempt(clientId, "login");
			console.warn("Neon Auth rejected a login attempt");

			await logEvent(null, {
				action: "USER_LOGIN",
				resource: "auth/login",
				newValue: error.message || "Login failed",
				userEmail: email,
				severity: "warning",
				status: "failure",
				metadata: {
					clientId,
					// Message/status only — the full provider error object can echo
					// request content, and `system_logs` is readable per user.
					errorMessage: error.message || "Login failed",
				},
			});

			const message = error.message?.includes(
				"missing authentication credentials",
			)
				? error.message
				: "Invalid email or password";
			res.status(401).json({ error: message });
			return;
		}

		if (data?.user) {
			try {
				await queryOne(
					`INSERT INTO users (id, email, full_name) VALUES ($1, $2, $3)
                         ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, email = EXCLUDED.email`,
					[data.user.id, data.user.email, data.user.name || "Unknown"],
				);
			} catch (dbError: unknown) {
				await tryMigrateLegacyUser(
					"login",
					data.user.id,
					data.user.email,
					data.user.name || "Unknown",
					dbError,
				);
			}

			// Ensure profile exists in our database
			try {
				await queryOne(
					"INSERT INTO profiles (user_id, full_name, currency) VALUES ($1, $2, $3) ON CONFLICT (user_id) DO NOTHING",
					[data.user.id, data.user.name || "Unknown", "INR"],
				);
			} catch (dbError: unknown) {
				console.error(
					"Database sync error during login (profiles table):",
					dbError,
				);
			}

			await tryEnsureDefaultCategories(data.user.id);

			if (!data.token) {
				res
					.status(502)
					.json({ error: "Authentication session was not created" });
				return;
			}

			await mirrorNeonAuthSession(
				data.user.id,
				data.user.name || "Unknown",
				data.user.email,
				data.token,
			);

			await logEvent(null, {
				action: "USER_LOGIN",
				resource: "auth/login",
				newValue: "User logged in successfully",
				userId: data.user.id,
				userEmail: data.user.email,
				severity: "info",
				status: "success",
				metadata: { clientId },
			});

			res.setHeader("Set-Cookie", buildSessionCookie(data.token, req));
			res.status(200).json({
				user: {
					id: data.user.id,
					email: data.user.email,
					user_metadata: {
						full_name: data.user.name,
						avatar_url: data.user.image,
					},
					app_metadata: {},
					aud: "authenticated",
					created_at: data.user.createdAt,
				},
			});
		} else {
			res.status(401).json({ error: "Invalid email or password" });
		}
	} catch (error: unknown) {
		const details = asErrorDetails(error);
		const message = getErrorMessage(error);
		console.error("Login failed:", error);

		// Every failed login must look identical. A distinct 403 for an
		// unverified address is an account-existence oracle: it tells the
		// caller the email is registered but has not verified.
		const status = Number(details.status || (details as Record<string, unknown>).statusCode || (details as Record<string, unknown>).statusText) || 0;
		const body = (details as Record<string, unknown>).body;
		const bodyMsg = (typeof body === "object" && body !== null && "message" in body ? String((body as Record<string, unknown>).message) : "") || message;

		if (
			status === 401 ||
			status === 400 ||
			status === 403 ||
			message === "Invalid email or password" ||
			bodyMsg.toLowerCase().includes("invalid") ||
			bodyMsg.toLowerCase().includes("credential") ||
			bodyMsg.toLowerCase().includes("password") ||
			bodyMsg.toLowerCase().includes("user not found") ||
			bodyMsg.toLowerCase().includes("email")
		) {
			const responseMessage = bodyMsg.includes("missing authentication credentials")
				? bodyMsg
				: "Invalid email or password";
			res.status(401).json({ error: responseMessage });
			return;
		}

		res.status(500).json({ error: "Server error" });
	}
	return;
}

const ACTION_HANDLERS: Record<
	string,
	(req: ApiRequest, res: ApiResponse) => Promise<void>
> = {
	me: handleMe,
	logout: handleLogout,
	"delete-account": handleDeleteAccount,
	sync: handleSync,
	signup: handleSignup,
	login: handleLogin,
};

export default async function handler(req: ApiRequest, res: ApiResponse) {
	const action = req.query?.action;
	const handleAction = action ? ACTION_HANDLERS[action] : undefined;
	if (!handleAction) {
		res.status(405).json({ error: "Method not allowed" });
		return;
	}
	await handleAction(req, res);
}
