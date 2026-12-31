import type { VercelRequest, VercelResponse } from "@vercel/node";
import { normalizeNeonAuthUrl } from "../_utils/neon-auth-url.js";

const HOP_BY_HOP_HEADERS = new Set([
	"connection",
	"content-length",
	"host",
	"keep-alive",
	"proxy-authenticate",
	"proxy-authorization",
	"te",
	"trailer",
	"transfer-encoding",
	"upgrade",
]);

/** Same-origin Neon Auth proxy; the deployment endpoint comes from NEON_AUTH_URL. */
export async function proxyNeonAuthRequest(
	req: VercelRequest,
	res: VercelResponse,
	path: string,
): Promise<void> {
	const configuredUrl = process.env.NEON_AUTH_URL;
	if (!configuredUrl) {
		res.status(503).json({ error: "Authentication is not configured" });
		return;
	}

	// Normalize the same way the server auth client does (*.apirest.* hosts
	// and /neondb/rest/v1 paths) — otherwise browser sign-in is proxied to a
	// different endpoint than the one server-side auth uses.
	const target = new URL(normalizeNeonAuthUrl(configuredUrl));
	// Reject path traversal segments before constructing the upstream URL.
	const rawSegments = path.replace(/\\/g, "/").split("/").filter(Boolean);
	for (const seg of rawSegments) {
		let decoded = seg;
		try {
			decoded = decodeURIComponent(seg);
		} catch {
			res.status(400).json({ error: "Invalid auth proxy path" });
			return;
		}
		if (
			seg === "." ||
			seg === ".." ||
			decoded === "." ||
			decoded === ".." ||
			decoded.includes("/") ||
			decoded.includes("\\")
		) {
			res.status(400).json({ error: "Invalid auth proxy path" });
			return;
		}
	}

	const encodedPath = rawSegments.map((part) => encodeURIComponent(part)).join("/");
	if (encodedPath) target.pathname = `${target.pathname.replace(/\/$/, "")}/${encodedPath}`;

	const forwardedQuery = new URLSearchParams();
	for (const [name, value] of Object.entries(req.query)) {
		if (name === "path" || value === undefined) continue;
		for (const part of Array.isArray(value) ? value : [value]) {
			forwardedQuery.append(name, part);
		}
	}
	target.search = forwardedQuery.toString();

	const headers = new Headers();
	for (const [name, value] of Object.entries(req.headers)) {
		if (HOP_BY_HOP_HEADERS.has(name.toLowerCase()) || value === undefined) continue;
		headers.set(name, Array.isArray(value) ? value.join(", ") : value);
	}

	const contentTypeHeader = req.headers["content-type"];
	const contentType = Array.isArray(contentTypeHeader)
		? contentTypeHeader.join(", ")
		: contentTypeHeader;
	const isFormEncoded =
		typeof contentType === "string" &&
		contentType.includes("application/x-www-form-urlencoded");

	let body: BodyInit | undefined;
	if (req.method !== "GET" && req.method !== "HEAD") {
		if (typeof req.body === "string") {
			body = req.body;
		} else if (req.body instanceof Uint8Array) {
			body = Buffer.from(req.body).toString("utf8");
		} else if (req.body !== undefined) {
			if (isFormEncoded && typeof req.body === "object") {
				// Vercel already parsed the form body into an object; re-encode
				// it as form data and fix Content-Type, otherwise Neon receives
				// JSON labelled as urlencoded.
				const params = new URLSearchParams();
				for (const [name, value] of Object.entries(req.body)) {
					for (const part of Array.isArray(value) ? value : [value]) {
						if (part !== undefined && part !== null) {
							params.append(name, String(part));
						}
					}
				}
				body = params.toString();
				headers.set("content-type", "application/x-www-form-urlencoded");
			} else {
				body = JSON.stringify(req.body);
			}
		}
	}

	try {
		const upstream = await fetch(target, {
			method: req.method,
			headers,
			body,
			redirect: "manual",
			signal: AbortSignal.timeout(25_000),
		});

		upstream.headers.forEach((value, name) => {
			const lowerName = name.toLowerCase();
			if (
				lowerName === "set-cookie" ||
				lowerName === "content-encoding" ||
				HOP_BY_HOP_HEADERS.has(lowerName)
			) return;
			res.setHeader(name, value);
		});
		const cookies = upstream.headers.getSetCookie?.() ?? [];
		if (cookies.length > 0) res.setHeader("Set-Cookie", cookies);
		res.status(upstream.status).send(Buffer.from(await upstream.arrayBuffer()));
	} catch (error) {
		console.error("Neon Auth proxy request failed:", error);
		res.status(502).json({ error: "Authentication service is unavailable" });
	}
}
