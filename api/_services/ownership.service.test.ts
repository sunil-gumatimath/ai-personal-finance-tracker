import { describe, expect, test } from "bun:test";
import { ValidationError } from "../_errors/AppError.js";
import { assertAccountUsable } from "./ownership.service.js";

describe("assertAccountUsable", () => {
	test("rejects an archived account", () => {
		expect(() => assertAccountUsable({ id: "a", is_active: false })).toThrow(
			ValidationError,
		);
	});

	test("passes through an active account", () => {
		expect(assertAccountUsable({ id: "a", is_active: true })).toEqual({
			id: "a",
			is_active: true,
		});
	});
});
