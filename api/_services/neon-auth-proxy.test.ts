import { describe, expect, test } from "bun:test";
import { proxyNeonAuthRequest } from "./neon-auth-proxy";
import type { VercelRequest, VercelResponse } from "@vercel/node";

function createMockRes() {
	let statusCode = 200;
	let body: unknown = null;
	const res = {
		status(code: number) {
			statusCode = code;
			return res;
		},
		json(payload: unknown) {
			body = payload;
			return res;
		},
		setHeader() {
			return res;
		},
		end() {
			return res;
		},
	} as unknown as VercelResponse;
	return { res, getStatus: () => statusCode, getBody: () => body };
}

describe("proxyNeonAuthRequest path validation", () => {
	test("rejects traversal segments before proxying upstream", async () => {
		const prev = process.env.NEON_AUTH_URL;
		process.env.NEON_AUTH_URL = "https://example.neonauth.test/neondb/auth";
		try {
			for (const badPath of ["../secret", "a/%2e%2e/b", "a\\..\\b"]) {
				const { res, getStatus } = createMockRes();
				await proxyNeonAuthRequest(
					{ method: "GET", headers: {}, query: {} } as unknown as VercelRequest,
					res,
					badPath,
				);
				expect(getStatus()).toBe(400);
			}
		} finally {
			if (prev === undefined) delete process.env.NEON_AUTH_URL;
			else process.env.NEON_AUTH_URL = prev;
		}
	});
});
