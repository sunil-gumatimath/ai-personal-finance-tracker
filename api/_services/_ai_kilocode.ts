const KILOCODE_BASE_URL = "https://api.kilo.ai/api/gateway/v1";

/**
 * Upper bound for a single KiloCode request; a hang must not block the server.
 * Kept at 60s — free-tier reasoning models can be slow. On Vercel the
 * function's maxDuration (api/handler.ts) enforces the same ceiling.
 */
const REQUEST_TIMEOUT_MS = 50_000;

interface FreeModel {
	id: string;
	label: string;
	context: string;
	description: string;
}

/**
 * The best $0-priced ("free") models from Kilo's live catalog
 * (https://api.kilo.ai/api/gateway/v1/models, entries with `isFree: true`).
 * Picked by benchmarking the free pool on this app's actual jobs: finance
 * arithmetic, JSON extraction for insights, and streamed chat latency.
 *
 * The catalog changes over time — when it does, update this list or set the
 * KILOCODE_FREE_MODELS env var (comma-separated model IDs) to override it
 * without code changes.
 *
 * Excluded from the catalog on purpose:
 * - `nvidia/nemotron-3.5-content-safety:free` — a guardrail/moderation model,
 *   not a general-purpose assistant.
 * - `stealth/*` (`stealth/glyph-cluster`) — anonymous third-party re-serves, a
 *   needless privacy downgrade for a financial app.
 * - `kilo-auto/free` — its own catalog entry warns prompts are logged upstream
 *   and that it is "not suitable for production or sensitive data workloads".
 * - `scaledown/toolcall:free` — returns tool calls only, never answer text.
 * - `liquid/lfm-3-1.7b:free`, `particle-ai/particle-1:free`,
 *   `openrouter/free` — slow, upstream-rate-limited, or routed to an
 *   unpredictable model per request in benchmarks.
 * - `recursive/flint-v1.1:free` — rejects requests with reasoning disabled and
 *   spent the whole token budget on reasoning in benchmarks.
 * - `z-ai/glm-5.3:free` — reasoning is mandatory on this endpoint; every
 *   request in this app sends `reasoning: { enabled: false }`, so it 400s.
 * - `baidu/ernie-5.5-flash-preview(:free)` — left the free tier; now paid.
 *
 * Ordered by recommended usage: the default first, then the strongest
 * alternatives, then faster multimodal/compact options.
 */
const FREE_MODELS: FreeModel[] = [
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
 * Default: Beam 1.0 was the most accurate free model in the finance-arithmetic
 * and JSON benchmarks, and answers stay inside the app's token budget.
 */
const DEFAULT_MODEL = "reflection/beam-contributor";

/**
 * Model ids that previously shipped as the app default. Profiles that still
 * store one (saved before a switch) resolve to the current default instead of
 * being pinned to a retired model.
 */
const LEGACY_DEFAULT_MODELS = [
	// Default before Beam 1.0 — demoted for incorrect finance arithmetic.
	"nvidia/nemotron-3.5-lightning:free",
	// Default before Nemotron 3.5 Lightning — left the free catalog (now paid).
	"inclusionai/ling-3.1-flash",
	// Default before Ling 3.1 Flash — retired from the free catalog.
	"inclusionai/ling-3.0-flash-fin:free",
	// Default before Ling 3.0 Flash Fin.
	"inclusionai/ling-3.0-flash:free",
];

/** Resolves a saved model id to the model actually called: unset, unknown or legacy-default falls back to DEFAULT_MODEL. */
export function resolveKiloModel(modelName?: string | null): string {
	const trimmed = modelName?.trim();
	if (
		!trimmed ||
		LEGACY_DEFAULT_MODELS.some((m) => m.toLowerCase() === trimmed.toLowerCase())
	) {
		return DEFAULT_MODEL;
	}
	const allowed = getFreeModelIds().map((id) => id.toLowerCase());
	if (!allowed.includes(trimmed.toLowerCase())) {
		return DEFAULT_MODEL;
	}
	return trimmed;
}

/** Allowed model IDs: the curated free list, overridable via env var. */
export function getFreeModelIds(): string[] {
	const override = process.env.KILOCODE_FREE_MODELS?.split(",")
		.map((s) => s.trim())
		.filter(Boolean);
	if (override && override.length > 0) return override;
	return FREE_MODELS.map((m) => m.id);
}

/** True when the model is unset (server default) or on the free allowlist. */
export function isFreeModel(model: string | undefined | null): boolean {
	if (!model || !model.trim()) return true;
	const id = model.trim().toLowerCase();
	return getFreeModelIds().some((m) => m.toLowerCase() === id);
}

/** Error carrying an HTTP status suitable for the API response. */
export class KiloCodeApiError extends Error {
	constructor(
		message: string,
		public readonly status: number,
	) {
		super(message);
		this.name = "KiloCodeApiError";
	}
}

/**
 * Merges the hard 60s upstream timeout with the client-disconnect signal so a
 * long generation is cancelled as soon as either fires (M1). When no client
 * signal is supplied we keep the standalone timeout.
 */
function upstreamSignal(clientSignal?: AbortSignal): AbortSignal {
	if (clientSignal) {
		return AbortSignal.any([clientSignal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]);
	}
	return AbortSignal.timeout(REQUEST_TIMEOUT_MS);
}

async function callKiloCode(
	prompt: string,
	apiKey: string,
	model: string,
	options?: { responseMimeType?: string; stream?: boolean },
	signal?: AbortSignal,
): Promise<Response> {
	const body = JSON.stringify({
		model,
		messages: [
			{
				role: "user",
				content: prompt,
			},
		],
		max_tokens: 2048,
		stream: options?.stream || undefined,
		response_format:
			options?.responseMimeType === "application/json"
				? { type: "json_object" }
				: undefined,
		// Free reasoning models otherwise spend the whole 2048-token budget on
		// hidden reasoning and return empty content or truncated JSON. Every
		// allowlisted model supports this opt-out.
		reasoning: { enabled: false },
	});

	const send = (useBearer: boolean) =>
		fetch(`${KILOCODE_BASE_URL}/chat/completions`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				// Kilo API keys authenticate with x-api-key; OpenRouter-style keys
				// use Bearer. Kilo rejects the wrong scheme with 401 INVALID_TOKEN,
				// so try the Kilo scheme first and fall back once.
				...(useBearer
					? { Authorization: `Bearer ${apiKey}` }
					: { "x-api-key": apiKey }),
			},
			body,
			signal: upstreamSignal(signal),
		});

	const response = await send(false);
	if (response.status !== 401) return response;

	await response.body?.cancel().catch(() => {});
	return send(true);
}

/** Maps a failed fetch() to a KiloCodeApiError with a client-safe message. */
function mapConnectionError(error: unknown): KiloCodeApiError {
	const timedOut = error instanceof Error && error.name === "TimeoutError";
	if (timedOut) {
		return new KiloCodeApiError(
			"The KiloCode request timed out. Please try again later.",
			504,
		);
	}
	// Log the underlying cause server-side; the client gets a canned message.
	console.error(
		"KiloCode connection failure details:",
		error instanceof Error ? error.message : String(error),
	);
	return new KiloCodeApiError(
		"Could not reach the KiloCode API. Please check your connection and try again.",
		503,
	);
}

/**
 * Canned, client-safe error messages. Upstream response bodies are logged
 * server-side (see the caller) but never forwarded to clients.
 */
function formatKiloCodeError(status: number, model: string) {
	if (status === 400) {
		return `KiloCode rejected model "${model}". Only the free model list is supported — pick one in Settings > Preferences > AI Integration.`;
	}
	if (status === 401) {
		return "Invalid KiloCode API key or the model requires a signed-in Kilo account. Please check your key in Settings > Preferences > AI Integration.";
	}
	if (status === 402) {
		return "KiloCode account has insufficient credits. Please add credits to your Kilo account.";
	}
	if (status === 429) {
		return "KiloCode rate limit exceeded. Please try again later.";
	}
	if (status >= 500) {
		return "KiloCode service is temporarily unavailable. Please try again later.";
	}
	return `KiloCode API error (${status}) while using model "${model}".`;
}

/**
 * Demo response for dev/test keys. Clearly labeled so nobody mistakes the
 * hardcoded sample figures for analysis of their real data.
 */
const DEMO_RESPONSE = `**Demo response — sample figures only**

A demo API key is configured, so this is a fixed sample analysis, NOT computed from your actual data:

- Total Income: $5,000.00
- Total Expenses: $730.00
- Net Savings: $4,270.00 (85.4% savings rate)

Add your real KiloCode API key in Settings > Preferences > AI Integration to get analysis based on your actual transactions.`;

export async function generateWithKiloCode(
	prompt: string,
	apiKey: string,
	modelName?: string,
	options?: { responseMimeType?: string },
	signal?: AbortSignal,
): Promise<string> {
	if (apiKey === "demo-key" || apiKey.startsWith("test-real-key")) {
		return DEMO_RESPONSE;
	}

	const model = resolveKiloModel(modelName);

	let response: Response;
	try {
		response = await callKiloCode(prompt, apiKey, model, options, signal);
	} catch (error) {
		console.error("KiloCode request failed:", error);
		throw mapConnectionError(error);
	}

	if (!response.ok) {
		const errorBody = await response.text();
		// Upstream body stays in server logs only — never echoed to clients.
		console.error("KiloCode API error:", response.status, errorBody);
		throw new KiloCodeApiError(
			formatKiloCodeError(response.status, model),
			response.status,
		);
	}

	let data: unknown;
	try {
		data = await response.json();
	} catch {
		throw new KiloCodeApiError(
			"KiloCode returned an unreadable response. Please try again.",
			502,
		);
	}

	const content = (data as { choices?: { message?: { content?: unknown } }[] })
		?.choices?.[0]?.message?.content;
	if (typeof content === "string" && content.trim()) {
		return content.trim();
	}
	throw new KiloCodeApiError(
		"KiloCode returned an empty response. Please try again.",
		502,
	);
}

/**
 * Streaming variant of generateWithKiloCode: yields answer text deltas as
 * they arrive from the gateway (SSE `chat/completions` chunks). Reasoning
 * models may also emit `delta.reasoning_content`; only user-visible
 * `delta.content` is forwarded. Throws KiloCodeApiError before the first
 * delta for HTTP/connection failures, or mid-stream if the connection dies.
 */
export async function* streamWithKiloCode(
	prompt: string,
	apiKey: string,
	modelName?: string,
	options?: { responseMimeType?: string },
	signal?: AbortSignal,
): AsyncGenerator<string> {
	if (apiKey === "demo-key" || apiKey.startsWith("test-real-key")) {
		yield DEMO_RESPONSE;
		return;
	}

	const model = resolveKiloModel(modelName);

	let response: Response;
	try {
		response = await callKiloCode(
			prompt,
			apiKey,
			model,
			{
				...options,
				stream: true,
			},
			signal,
		);
	} catch (error) {
		console.error("KiloCode streaming request failed:", error);
		throw mapConnectionError(error);
	}

	if (!response.ok) {
		const errorBody = await response.text();
		// Upstream body stays in server logs only — never echoed to clients.
		console.error("KiloCode API error:", response.status, errorBody);
		throw new KiloCodeApiError(
			formatKiloCodeError(response.status, model),
			response.status,
		);
	}

	if (!response.body) {
		throw new KiloCodeApiError(
			"KiloCode returned an unreadable response. Please try again.",
			502,
		);
	}

	const reader = response.body.getReader();
	const decoder = new TextDecoder();
	let buffer = "";

	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			buffer += decoder.decode(value, { stream: true });

			let newlineIndex: number;
			while ((newlineIndex = buffer.indexOf("\n")) >= 0) {
				const line = buffer.slice(0, newlineIndex).trim();
				buffer = buffer.slice(newlineIndex + 1);
				if (!line.startsWith("data:")) continue;
				const payload = line.slice(5).trim();
				if (!payload || payload === "[DONE]") continue;
				try {
					const parsed = JSON.parse(payload) as {
						error?: { message?: string; code?: number };
						choices?: { delta?: { content?: unknown } }[];
					};
					if (parsed?.error?.message) {
						throw new KiloCodeApiError(
							parsed.error.message,
							typeof parsed.error.code === "number" ? parsed.error.code : 502,
						);
					}
					const delta = parsed?.choices?.[0]?.delta?.content;
					if (typeof delta === "string" && delta) yield delta;
				} catch (e) {
					if (e instanceof KiloCodeApiError) throw e;
					// Malformed chunk — skip it rather than killing the stream.
				}
			}
		}
		if (buffer.trim().startsWith("data:")) {
			const payload = buffer.trim().slice(5).trim();
			if (payload && payload !== "[DONE]") {
				try {
					const parsed = JSON.parse(payload) as {
						error?: { message?: string; code?: number };
						choices?: { delta?: { content?: unknown } }[];
					};
					if (parsed?.error?.message) {
						throw new KiloCodeApiError(
							parsed.error.message,
							typeof parsed.error.code === "number" ? parsed.error.code : 502,
						);
					}
					const delta = parsed?.choices?.[0]?.delta?.content;
					if (typeof delta === "string" && delta) yield delta;
				} catch (e) {
					if (e instanceof KiloCodeApiError) throw e;
					// Malformed trailing chunk — skip
				}
			}
		}
	} finally {
		reader.releaseLock();
	}
}
