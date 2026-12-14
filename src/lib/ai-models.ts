/**
 * Client-side mirror of the free-model allowlist enforced by the server
 * (api/_services/_ai_kilocode.ts — the source of truth). The server rejects
 * any model outside this list, so keeping the two in sync is what makes the
 * "free models only" guarantee hold.
 *
 * The best $0-priced models from Kilo Gateway's catalog, picked by
 * benchmarking finance arithmetic, JSON extraction, and streamed chat on this
 * app's prompts. The catalog changes occasionally; the server list can also be
 * overridden with the KILOCODE_FREE_MODELS env var.
 */

export interface FreeAiModel {
	id: string;
	label: string;
	context: string;
	description: string;
}

export const DEFAULT_AI_MODEL = "reflection/beam-contributor";

export const FREE_AI_MODELS: FreeAiModel[] = [
	{
		id: "reflection/beam-contributor",
		label: "Beam 1.0 (Recommended Default)",
		context: "1M",
		description:
			"Reflection's reasoning model — the most accurate finance math and JSON extraction in benchmarks.",
	},
	{
		id: "nvidia/nemotron-3-ultra-550b-a55b:free",
		label: "Nemotron 3 Ultra (Free)",
		context: "1M",
		description:
			"NVIDIA 550B flagship MoE — consistent, precise analysis; slower structured output.",
	},
	{
		id: "meta/muse-ember-1.1:free",
		label: "Muse Ember 1.1 (Free)",
		context: "1M",
		description:
			"Meta's lightweight execution model — fast, accurate JSON extraction in benchmarks.",
	},
	{
		id: "nvidia/nemotron-3.5-super-vl:free",
		label: "Nemotron 3.5 Super VL (Free)",
		context: "1M",
		description:
			"Fast multimodal NVIDIA MoE — text, images, documents, and video in, 1M context.",
	},
	{
		id: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
		label: "Nemotron 3 Nano Omni (Free)",
		context: "256K",
		description:
			"Fast NVIDIA compact multimodal model — low latency for instant chat.",
	},
	{
		id: "upstage/solar-mini-4-5-free",
		label: "Solar Mini 4.5 (Free)",
		context: "524K",
		description:
			"Upstage compact MoE (3B active) — fastest option for simple queries.",
	},
];

/**
 * Model ids that previously shipped as the app default. Saved preferences
 * holding one resolve to the current default (mirrors resolveKiloModel on the
 * server), so existing installs pick up the new model without touching the
 * database.
 */
export const LEGACY_DEFAULT_AI_MODELS = [
	// Default before Beam 1.0 — demoted for incorrect finance arithmetic.
	"nvidia/nemotron-3.5-lightning:free",
	// Default before Nemotron 3.5 Lightning — left the free catalog (now paid).
	"inclusionai/ling-3.1-flash",
	// Default before Ling 3.1 Flash — retired from the free catalog.
	"inclusionai/ling-3.0-flash-fin:free",
	// Default before Ling 3.0 Flash Fin.
	"inclusionai/ling-3.0-flash:free",
];

/** Resolve a saved model to a currently-allowed one, else the default. */
export function resolveAllowedModel(saved?: string): string {
	if (
		saved &&
		LEGACY_DEFAULT_AI_MODELS.some((m) => m.toLowerCase() === saved.trim().toLowerCase())
	) {
		return DEFAULT_AI_MODEL;
	}
	return saved && FREE_AI_MODELS.some((m) => m.id === saved)
		? saved
		: DEFAULT_AI_MODEL;
}
