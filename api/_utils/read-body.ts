/** Raised when a request body exceeds the configured cap while streaming. */
export class BodyTooLargeError extends Error {
	constructor(maxBytes: number) {
		super(`Request body exceeds ${maxBytes} bytes`);
		this.name = "BodyTooLargeError";
	}
}

/**
 * Parse a JSON request body while counting the bytes actually read.
 *
 * Checking `Content-Length` alone is not a cap: a chunked or lying body can
 * declare nothing and still be buffered in full by `req.json()` before any
 * handler or auth check runs. Reading through the stream lets us stop early.
 */
export async function readBoundedJson(
	req: Request,
	maxBytes: number,
): Promise<Record<string, unknown>> {
	if (!req.body) return {};

	const reader = req.body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			total += value.byteLength;
			if (total > maxBytes) {
				await reader.cancel().catch(() => {});
				throw new BodyTooLargeError(maxBytes);
			}
			chunks.push(value);
		}
	} finally {
		reader.releaseLock();
	}

	if (total === 0) return {};
	const bytes = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	const text = new TextDecoder().decode(bytes);
	if (!text.trim()) return {};

	const parsed: unknown = JSON.parse(text);
	return parsed && typeof parsed === "object" && !Array.isArray(parsed)
		? (parsed as Record<string, unknown>)
		: {};
}
