import { describe, expect, it } from "bun:test";
import { getFreeModelIds, resolveKiloModel } from "./_ai_kilocode.js";

// A model that is neither the current default nor a legacy default.
const OTHER_MODEL = "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free";
// Current default (kept in sync with DEFAULT_MODEL in _ai_kilocode.ts).
const CURRENT_DEFAULT = "reflection/beam-contributor";

describe("resolveKiloModel", () => {
	it("falls back to the default when unset or blank", () => {
		expect(resolveKiloModel(undefined)).toBe(CURRENT_DEFAULT);
		expect(resolveKiloModel(null)).toBe(CURRENT_DEFAULT);
		expect(resolveKiloModel("   ")).toBe(CURRENT_DEFAULT);
	});

	it("maps legacy defaults to the current default", () => {
		expect(resolveKiloModel("nvidia/nemotron-3.5-lightning:free")).toBe(
			CURRENT_DEFAULT,
		);
		expect(resolveKiloModel("inclusionai/ling-3.1-flash")).toBe(
			CURRENT_DEFAULT,
		);
		expect(resolveKiloModel("inclusionai/ling-3.0-flash-fin:free")).toBe(
			CURRENT_DEFAULT,
		);
		expect(resolveKiloModel("inclusionai/ling-3.0-flash:free")).toBe(
			CURRENT_DEFAULT,
		);
		expect(resolveKiloModel("  INCLUSIONAI/LING-3.0-FLASH  ")).toBe(
			CURRENT_DEFAULT,
		);
	});

	it("matches ids case-insensitively but returns the caller's casing", () => {
		expect(
			resolveKiloModel(
				"  NVIDIA/NEMOTRON-3-NANO-OMNI-30B-A3B-REASONING:FREE  ",
			),
		).toBe("NVIDIA/NEMOTRON-3-NANO-OMNI-30B-A3B-REASONING:FREE");
	});

	it("does not rewrite any currently selectable model", () => {
		for (const id of getFreeModelIds()) {
			expect(resolveKiloModel(id)).toBe(id);
		}
	});

	it("falls back to default for models that left the free catalog", () => {
		expect(resolveKiloModel("inclusionai/ling-3.0-flash-sante:free")).toBe(
			CURRENT_DEFAULT,
		);
		expect(resolveKiloModel("qwen/qwen3.8-27b:free")).toBe(CURRENT_DEFAULT);
		expect(resolveKiloModel("stepfun/step-3.7-flash:free")).toBe(CURRENT_DEFAULT);
	});

	it("falls back to default for unknown or deprecated models", () => {
		expect(resolveKiloModel("openai/gpt-4o:non-existent")).toBe(CURRENT_DEFAULT);
		expect(resolveKiloModel("deprecated/model:free")).toBe(CURRENT_DEFAULT);
	});

	it("keeps explicitly chosen models as-is", () => {
		expect(resolveKiloModel(OTHER_MODEL)).toBe(OTHER_MODEL);
	});
});

describe("getFreeModelIds", () => {
	it("returns unique ids and contains the current default", () => {
		const ids = getFreeModelIds();
		expect(new Set(ids).size).toBe(ids.length);
		expect(ids).toContain(CURRENT_DEFAULT);
	});

	it("honours the KILOCODE_FREE_MODELS override", () => {
		const previous = process.env.KILOCODE_FREE_MODELS;
		process.env.KILOCODE_FREE_MODELS = "vendor/model-a:free, vendor/model-b:free";
		try {
			expect(getFreeModelIds()).toEqual([
				"vendor/model-a:free",
				"vendor/model-b:free",
			]);
		} finally {
			if (previous === undefined) delete process.env.KILOCODE_FREE_MODELS;
			else process.env.KILOCODE_FREE_MODELS = previous;
		}
	});
});
