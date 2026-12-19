#!/usr/bin/env bun
/**
 * Report-only check: verify `src/lib/ai-models.ts` and
 * `api/_services/_ai_kilocode.ts` stay in sync, and flag when
 * `DEFAULT_AI_MODEL` or any `FREE_AI_MODELS` entry is revoked, missing,
 * failing live probes, or outperformed according to `free-llm-radar`.
 *
 * Usage:
 *   bun run models:check
 *   bun run scripts/check-models.ts -- --profile-url=https://sunil-gumatimath.github.io/free-llm-radar/v1/profiles/finance-json.json
 *   bun run scripts/check-models.ts -- --profile-url=../free-llm-radar/public/v1/profiles/finance-json.json --radar-url=../free-llm-radar/public/v1/kilo.json
 *
 * Exit: 0 when synced and no drift detected (or unreachable with --allow-unreachable),
 *       1 when sync mismatch or drift is detected.
 */

import { getFreeModelIds, resolveKiloModel } from "../api/_services/_ai_kilocode.ts";
import { DEFAULT_AI_MODEL, FREE_AI_MODELS } from "../src/lib/ai-models.ts";

export interface RadarProbeOutcome {
	ok?: boolean;
	skipped?: boolean;
}

export interface RadarModelEntry {
	id: string;
	status?: string;
	free?: boolean;
	privacyTier?: string;
	probes?: {
		chatText?: RadarProbeOutcome;
		reasoningDisableable?: RadarProbeOutcome;
		jsonExtraction?: RadarProbeOutcome;
		financeMath?: RadarProbeOutcome;
	} | null;
	health?: {
		successRate7d?: number | null;
		latencyP50Ms?: number | null;
		consecutiveFailures?: number;
	};
}

export interface RadarProfileFeed {
	schemaVersion: 1;
	provider: string;
	profile: string;
	generatedAt: string;
	models: string[];
	entries: RadarModelEntry[];
}

export interface RadarCatalogFeed {
	schemaVersion: 1;
	provider: string;
	generatedAt: string;
	models: RadarModelEntry[];
	revoked: Array<{
		id: string;
		reason: string;
		detectedAt?: string;
		looksFreeBySuffix?: boolean;
	}>;
}

export interface ModelCheckResult {
	syncMismatches: string[];
	revokedOrMissing: string[];
	failingProbes: string[];
	outperformed: string[];
	notes: string[];
}

function arg(name: string, argv: readonly string[] = Bun.argv.slice(2)): string | undefined {
	const prefix = `--${name}=`;
	for (const a of argv) {
		if (a.startsWith(prefix)) return a.slice(prefix.length);
	}
	return undefined;
}

function hasFlag(name: string, argv: readonly string[] = Bun.argv.slice(2)): boolean {
	const flag = `--${name}`;
	return [...argv, ...process.argv.slice(2)].includes(flag);
}

async function readJsonSource(source: string, fetchFn: typeof fetch = fetch): Promise<unknown> {
	if (source.startsWith("http://") || source.startsWith("https://")) {
		const res = await fetchFn(source, { signal: AbortSignal.timeout(15_000) });
		if (!res.ok) {
			throw new Error(`HTTP ${res.status} from ${source}`);
		}
		return res.json();
	}
	const local = source.startsWith("file://") ? new URL(source) : source;
	return JSON.parse(await Bun.file(local).text());
}

function isProfileFeed(json: unknown): json is RadarProfileFeed {
	if (!json || typeof json !== "object") return false;
	const obj = json as Partial<RadarProfileFeed>;
	return (
		obj.schemaVersion === 1 &&
		typeof obj.profile === "string" &&
		Array.isArray(obj.models) &&
		Array.isArray(obj.entries)
	);
}

function isCatalogFeed(json: unknown): json is RadarCatalogFeed {
	if (!json || typeof json !== "object") return false;
	const obj = json as Partial<RadarCatalogFeed>;
	return (
		obj.schemaVersion === 1 &&
		typeof obj.provider === "string" &&
		Array.isArray(obj.models) &&
		Array.isArray(obj.revoked)
	);
}

export function deriveCatalogUrlFromProfile(profileUrl: string): string | undefined {
	if (profileUrl.includes("/v1/profiles/")) {
		return profileUrl.replace(/\/v1\/profiles\/[^/]+$/, "/v1/kilo.json");
	}
	if (profileUrl.includes("\\v1\\profiles\\")) {
		return profileUrl.replace(/\\v1\\profiles\\[^\\]+$/, "\\v1\\kilo.json");
	}
	return undefined;
}

export function checkClientServerSync(
	clientDefault: string = DEFAULT_AI_MODEL,
	clientModels: readonly string[] = FREE_AI_MODELS.map((m) => m.id),
	serverDefault: string = resolveKiloModel(undefined),
	serverModels: readonly string[] = getFreeModelIds(),
): string[] {
	const mismatches: string[] = [];
	if (clientDefault !== serverDefault) {
		mismatches.push(
			`Default mismatch: client=${clientDefault} vs server=${serverDefault}`,
		);
	}
	const clientSet = new Set(clientModels);
	const serverSet = new Set(serverModels);
	for (const id of serverModels) {
		if (!clientSet.has(id)) {
			mismatches.push(`Missing in src/lib/ai-models.ts: ${id}`);
		}
	}
	for (const id of clientModels) {
		if (!serverSet.has(id)) {
			mismatches.push(`Missing in api/_services/_ai_kilocode.ts: ${id}`);
		}
	}
	if (
		clientModels.length === serverModels.length &&
		clientModels.some((id, idx) => id !== serverModels[idx])
	) {
		mismatches.push("Model ordering differs between client and server allowlists.");
	}
	return mismatches;
}

export function evaluateModelsAgainstRadar(options: {
	defaultModel: string;
	freeModels: readonly string[];
	profile: RadarProfileFeed;
	catalog?: RadarCatalogFeed | null;
	syncMismatches?: string[];
}): ModelCheckResult {
	const {
		defaultModel,
		freeModels,
		profile,
		catalog = null,
		syncMismatches = [],
	} = options;
	const revokedOrMissing: string[] = [];
	const failingProbes: string[] = [];
	const outperformed: string[] = [];
	const notes: string[] = [];

	const activeById = new Map<string, RadarModelEntry>();
	for (const entry of catalog?.models ?? []) {
		if (entry.free !== false && entry.status !== "revoked") {
			activeById.set(entry.id, entry);
		}
	}
	const revokedById = new Map<string, RadarCatalogFeed["revoked"][number]>();
	for (const entry of catalog?.revoked ?? []) {
		revokedById.set(entry.id, entry);
	}
	const profileById = new Map<string, RadarModelEntry>();
	for (const entry of profile.entries) {
		profileById.set(entry.id, entry);
	}

	const checkIds = [...new Set([defaultModel, ...freeModels])];
	for (const id of checkIds) {
		const isDefault = id === defaultModel;
		const tag = isDefault ? `${id} (DEFAULT)` : id;

		const revoked = revokedById.get(id);
		if (revoked) {
			revokedOrMissing.push(
				`${tag}: revoked (${revoked.reason} on ${revoked.detectedAt?.slice(0, 10) ?? "unknown"})`,
			);
			continue;
		}

		if (catalog && !activeById.has(id)) {
			revokedOrMissing.push(`${tag}: missing from radar active free catalog`);
			continue;
		}

		const details = activeById.get(id) ?? profileById.get(id);
		if (details?.privacyTier && details.privacyTier !== "standard") {
			failingProbes.push(`${tag}: non-standard privacyTier (${details.privacyTier})`);
		}

		const probes = details?.probes;
		if (probes) {
			const failed: string[] = [];
			if (probes.chatText?.ok === false && !probes.chatText.skipped) failed.push("chatText");
			if (
				probes.reasoningDisableable?.ok === false &&
				!probes.reasoningDisableable.skipped
			) {
				failed.push("reasoningDisableable");
			}
			if (probes.jsonExtraction?.ok === false && !probes.jsonExtraction.skipped) {
				failed.push("jsonExtraction");
			}
			if (probes.financeMath?.ok === false && !probes.financeMath.skipped) {
				failed.push("financeMath");
			}
			if (failed.length > 0) {
				failingProbes.push(`${tag}: failed probes [${failed.join(", ")}]`);
			}
		}

		if ((details?.health?.consecutiveFailures ?? 0) > 0) {
			notes.push(
				`${tag}: consecutiveFailures=${details?.health?.consecutiveFailures}`,
			);
		}
	}

	if (profile.models.length === 0) {
		notes.push(
			"finance-json profile is empty (no live probes published yet — discovery-only checks ran).",
		);
	} else {
		const topId = profile.models[0];
		if (!profile.models.includes(defaultModel)) {
			if (!revokedOrMissing.some((m) => m.startsWith(`${defaultModel} `))) {
				outperformed.push(
					`DEFAULT_AI_MODEL (${defaultModel}) is not in finance-json profile; top ranked is ${topId}.`,
				);
			}
		} else if (topId !== defaultModel) {
			const top = profileById.get(topId);
			const current = profileById.get(defaultModel);
			const topRate = top?.health?.successRate7d;
			const curRate = current?.health?.successRate7d;
			const topLat = top?.health?.latencyP50Ms;
			const curLat = current?.health?.latencyP50Ms;
			const metricParts: string[] = [];
			if (typeof topRate === "number" && typeof curRate === "number") {
				metricParts.push(`7d=${Math.round(topRate * 100)}% vs ${Math.round(curRate * 100)}%`);
			}
			if (typeof topLat === "number" && typeof curLat === "number") {
				metricParts.push(`p50=${topLat}ms vs ${curLat}ms`);
			}
			outperformed.push(
				`DEFAULT_AI_MODEL (${defaultModel}) is outranked by ${topId} in finance-json${metricParts.length > 0 ? ` (${metricParts.join(", ")})` : ""}.`,
			);
		}
	}

	return {
		syncMismatches,
		revokedOrMissing,
		failingProbes,
		outperformed,
		notes,
	};
}

function formatReport(
	profile: RadarProfileFeed,
	result: ModelCheckResult,
): { drift: boolean; text: string } {
	const lines: string[] = [
		`Radar profile: ${profile.profile} @ ${profile.generatedAt} (ranked=${profile.models.length})`,
		"",
	];

	let drift = false;
	const sections: Array<[string, string[]]> = [
		["Client/server sync mismatches (fix immediately):", result.syncMismatches],
		["Revoked or missing models:", result.revokedOrMissing],
		["Models failing finance-json probes or privacy policy:", result.failingProbes],
		["Default model outperformed:", result.outperformed],
	];
	for (const [heading, items] of sections) {
		if (items.length === 0) continue;
		drift = true;
		lines.push(heading);
		for (const item of items) lines.push(`  - ${item}`);
		lines.push("");
	}

	if (result.notes.length > 0) {
		lines.push("Notes:");
		for (const note of result.notes) lines.push(`  - ${note}`);
		lines.push("");
	}

	lines.push(
		drift
			? "Drift detected (report-only). Review src/lib/ai-models.ts and api/_services/_ai_kilocode.ts."
			: "No drift or sync mismatch detected.",
	);

	return { drift, text: lines.join("\n") };
}

async function main(): Promise<void> {
	const syncMismatches = checkClientServerSync();
	const profileSource =
		arg("profile-url") ||
		arg("profile-file") ||
		process.env.RADAR_PROFILE_URL ||
		"https://sunil-gumatimath.github.io/free-llm-radar/v1/profiles/finance-json.json";
	const radarSource =
		arg("radar-url") ||
		process.env.RADAR_URL ||
		deriveCatalogUrlFromProfile(profileSource);

	console.log(`Reading finance-json profile: ${profileSource}`);
	let profileJson: unknown;
	try {
		profileJson = await readJsonSource(profileSource);
	} catch (err) {
		console.error(
			`Failed to read radar profile: ${err instanceof Error ? err.message : String(err)}`,
		);
		if (syncMismatches.length > 0) {
			console.error("Client/server sync mismatches:");
			for (const m of syncMismatches) console.error(`  - ${m}`);
			process.exit(1);
		}
		process.exit(hasFlag("allow-unreachable") ? 0 : 1);
	}
	if (!isProfileFeed(profileJson)) {
		console.error(
			`Invalid radar profile schema from ${profileSource} (expected schemaVersion: 1).`,
		);
		process.exit(hasFlag("allow-unreachable") ? 0 : 1);
	}

	let catalog: RadarCatalogFeed | null = null;
	if (radarSource) {
		try {
			const catalogJson = await readJsonSource(radarSource);
			if (isCatalogFeed(catalogJson)) {
				catalog = catalogJson;
			}
		} catch (err) {
			console.warn(
				`Optional radar catalog feed unavailable (${err instanceof Error ? err.message : String(err)}); checking profile only.`,
			);
		}
	}

	const result = evaluateModelsAgainstRadar({
		defaultModel: DEFAULT_AI_MODEL,
		freeModels: FREE_AI_MODELS.map((m) => m.id),
		profile: profileJson,
		catalog,
		syncMismatches,
	});
	const report = formatReport(profileJson, result);
	console.log("");
	console.log(report.text);
	process.exit(report.drift ? 1 : 0);
}

if (import.meta.main) {
	await main();
}
