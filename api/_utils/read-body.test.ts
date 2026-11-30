import { describe, expect, test } from "bun:test";
import { BodyTooLargeError, readBoundedJson } from "./read-body.js";

describe("readBoundedJson", () => {
	test("parses a normal JSON request", async () => {
		const req = new Request("http://localhost/api", {
			method: "POST",
			body: JSON.stringify({ amount: 12.5, name: "x" }),
		});
		expect(await readBoundedJson(req, 1024)).toEqual({
			amount: 12.5,
			name: "x",
		});
	});

	test("rejects a body larger than the cap even with no Content-Length hint", async () => {
		const req = new Request("http://localhost/api", {
			method: "POST",
			body: JSON.stringify({ blob: "x".repeat(500) }),
		});
		// A lying/absent Content-Length used to let req.json() buffer the
		// whole body before any handler or auth check ran.
		expect(readBoundedJson(req, 64)).rejects.toThrow(BodyTooLargeError);
	});

	test("treats an empty body as no body", async () => {
		const req = new Request("http://localhost/api", {
			method: "POST",
			body: "",
		});
		expect(await readBoundedJson(req, 1024)).toEqual({});
	});
});
