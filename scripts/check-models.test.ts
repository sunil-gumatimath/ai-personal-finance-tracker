import { describe, expect, it } from "bun:test";
import {
	checkClientServerSync,
	deriveCatalogUrlFromProfile,
	evaluateModelsAgainstRadar,
	type RadarCatalogFeed,
	type RadarProfileFeed,
} from "./check-models.ts";

describe("check-models", () => {
	it("confirms client ai-models.ts and server _ai_kilocode.ts are currently synced", () => {
		expect(checkClientServerSync()).toEqual([]);
	});

	it("detects client/server default and allowlist drift", () => {
		const mismatches = checkClientServerSync(
			"a/default",
			["a/default", "b/only-client"],
			"c/other-default",
			["c/other-default", "d/only-server"],
		);
		expect(mismatches.some((m) => m.includes("Default mismatch"))).toBe(true);
		expect(mismatches.some((m) => m.includes("Missing in src/lib/ai-models.ts"))).toBe(
			true,
		);
		expect(
			mismatches.some((m) => m.includes("Missing in api/_services/_ai_kilocode.ts")),
		).toBe(true);
	});

	it("derives catalog URL from profile URL", () => {
		expect(
			deriveCatalogUrlFromProfile(
				"https://example.github.io/free-llm-radar/v1/profiles/finance-json.json",
			),
		).toBe("https://example.github.io/free-llm-radar/v1/kilo.json");
	});

	it("flags revoked/missing models, failing probes, and outperformed default", () => {
		const catalog: RadarCatalogFeed = {
			schemaVersion: 1,
			provider: "kilo",
			generatedAt: "2026-12-19T00:00:00.000Z",
			models: [
				{
					id: "vendor/current",
					status: "active",
					free: true,
					privacyTier: "standard",
					probes: {
						chatText: { ok: true },
						reasoningDisableable: { ok: true },
						jsonExtraction: { ok: true },
						financeMath: { ok: true },
					},
					health: { successRate7d: 0.9, latencyP50Ms: 900 },
				},
				{
					id: "vendor/better",
					status: "active",
					free: true,
					privacyTier: "standard",
					probes: {
						chatText: { ok: true },
						reasoningDisableable: { ok: true },
						jsonExtraction: { ok: true },
						financeMath: { ok: true },
					},
					health: { successRate7d: 1, latencyP50Ms: 400 },
				},
				{
					id: "vendor/bad-math",
					status: "active",
					free: true,
					privacyTier: "standard",
					probes: {
						chatText: { ok: true },
						reasoningDisableable: { ok: false },
						jsonExtraction: { ok: true },
						financeMath: { ok: false },
					},
				},
			],
			revoked: [
				{
					id: "vendor/revoked:free",
					reason: "flipped_paid",
					detectedAt: "2026-12-15T00:00:00.000Z",
				},
			],
		};

		const profile: RadarProfileFeed = {
			schemaVersion: 1,
			provider: "kilo",
			profile: "finance-json",
			generatedAt: "2026-12-19T00:00:00.000Z",
			models: ["vendor/better", "vendor/current"],
			entries: catalog.models.slice(0, 2),
		};

		const result = evaluateModelsAgainstRadar({
			defaultModel: "vendor/current",
			freeModels: [
				"vendor/current",
				"vendor/revoked:free",
				"vendor/missing",
				"vendor/bad-math",
			],
			profile,
			catalog,
		});

		expect(result.revokedOrMissing.length).toBe(2);
		expect(result.failingProbes).toEqual([
			"vendor/bad-math: failed probes [reasoningDisableable, financeMath]",
		]);
		expect(result.outperformed[0]).toContain("outranked by vendor/better");
	});

	it("does not emit false probe failures when finance-json profile is discovery-only", () => {
		const profile: RadarProfileFeed = {
			schemaVersion: 1,
			provider: "kilo",
			profile: "finance-json",
			generatedAt: "2026-12-19T00:00:00.000Z",
			models: [],
			entries: [],
		};
		const catalog: RadarCatalogFeed = {
			schemaVersion: 1,
			provider: "kilo",
			generatedAt: "2026-12-19T00:00:00.000Z",
			models: [{ id: "vendor/current", status: "active", free: true }],
			revoked: [],
		};

		const result = evaluateModelsAgainstRadar({
			defaultModel: "vendor/current",
			freeModels: ["vendor/current"],
			profile,
			catalog,
		});
		expect(result.revokedOrMissing).toEqual([]);
		expect(result.failingProbes).toEqual([]);
		expect(result.outperformed).toEqual([]);
		expect(result.notes[0]).toContain("discovery-only");
	});
});
