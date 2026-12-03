/**
 * NEON_AUTH_URL accepts several shapes: a bare auth host, an *.apirest.*
 * REST endpoint, or a URL carrying the /neondb/rest/v1[/auth] path prefix.
 * The auth client and the same-origin proxy must normalize identically or
 * browser sign-in hits a different endpoint than server-side auth.
 */
export function normalizeNeonAuthUrl(url: string): string {
	return url
		.replace(".apirest.", ".neonauth.")
		.replace("/neondb/rest/v1/auth", "/neondb/auth")
		.replace("/neondb/rest/v1", "/neondb/auth");
}
