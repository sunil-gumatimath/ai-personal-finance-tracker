import dns from "dns";

/**
 * Optional DNS override for LOCAL development only.
 *
 * SECURITY: this module NEVER disables TLS certificate validation
 * (the previous implementation set `rejectUnauthorized: false`, which allowed
 * machine-in-the-middle attacks on every fetch). Only hostname → IP rewriting
 * remains, and it is OFF by default.
 *
 * Opt in with NEON_DNS_OVERRIDE=1 (never enable it in production — the
 * override is additionally hard-gated to non-production environments).
 *
 * Why this exists: some local networks fail to resolve Neon endpoints via the
 * system resolver. When enabled, requests to the configured hosts are rewritten
 * to IPs resolved via public DNS (8.8.8.8 / 1.1.1.1), while keeping SNI and
 * certificate verification intact (`servername` is set so TLS still validates
 * against the real hostname).
 */

type BunRequestInit = RequestInit & {
  tls?: {
    servername: string;
  };
};

function hostnameFromUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).hostname;
  } catch {
    return null;
  }
}

/**
 * NEON_AUTH_URL may point at the *.apirest.* endpoint while auth traffic is
 * normalized to the matching *.neonauth.* host — both need DNS overrides.
 */
function authHostnames(value: string | undefined): string[] {
  const host = hostnameFromUrl(value);
  if (!host) return [];
  const hosts = [host];
  if (host.includes(".apirest.")) {
    hosts.push(host.replace(".apirest.", ".neonauth."));
  }
  return hosts;
}

const configuredDomains = new Set(
  [
    ...authHostnames(process.env.NEON_AUTH_URL),
    hostnameFromUrl(process.env.NEON_DATABASE_URL),
    "api.ap-southeast-1.aws.neon.tech",
  ].filter((domain): domain is string => Boolean(domain)),
);
const OVERRIDES = [...configuredDomains].map((domain) => ({ domain, ips: [] as string[] }));

function isEnabled(): boolean {
  return (
    process.env.NEON_DNS_OVERRIDE === "1" &&
    process.env.NODE_ENV !== "production"
  );
}

async function resolveIps(domain: string): Promise<string[]> {
  const resolver = new dns.Resolver();
  // Public resolvers that support IPv4 lookups of the Neon endpoints.
  resolver.setServers(["8.8.8.8", "1.1.1.1", "8.8.4.4"]);
  return new Promise((resolve) => {
    resolver.resolve4(domain, (err, addresses) => {
      if (!err && addresses && addresses.length > 0) resolve(addresses);
			else resolve([]);
    });
  });
}

let initialized = false;

export async function initDnsOverride(): Promise<void> {
  if (initialized || !isEnabled()) return;
  initialized = true;

  const originalFetch = globalThis.fetch;
  const roundRobinIndex = new Map<string, number>();

  await Promise.all(
    OVERRIDES.map(async (entry) => {
      entry.ips = await resolveIps(entry.domain);
    }),
  );

  globalThis.fetch = (async function (
    input: RequestInfo | URL,
    init?: BunRequestInit,
  ) {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : (input as Request).url;

    for (const entry of OVERRIDES) {
      if (entry.ips.length === 0) continue;
      // Match on the parsed HOSTNAME, not a substring of the whole URL.
      //
      // `url.includes(entry.domain)` also matched a crafted URL such as
      // `https://evil.example/?x=ep-....neon.tech`, whose host would then be
      // rewritten to a Neon IP. Not exploitable here — the connection is a POST
      // carrying a DB bearer token, TLS still validates against `evil.example`
      // because SNI is pinned, and the feature is non-production-gated — but
      // hostname equality is the correct predicate and costs nothing.
      let hostname: string;
      try {
        hostname = new URL(url).hostname;
      } catch {
        continue;
      }
      if (hostname !== entry.domain) continue;

      const index = roundRobinIndex.get(entry.domain) ?? 0;
      const targetIp = entry.ips[index % entry.ips.length];
      roundRobinIndex.set(entry.domain, index + 1);

      const requestInit = { ...(init || {}) } as BunRequestInit;
      requestInit.headers = new Headers(requestInit.headers || {});
      (requestInit.headers as Headers).set("Host", entry.domain);
      // Keep certificate validation ON: pin SNI to the real hostname so the
      // cert presented over the IP connection still validates normally.
      requestInit.tls = { servername: entry.domain };

      console.log(`🛸 DNS override: ${entry.domain} -> ${targetIp}`);
      // Swap the host, preserving the rest of the URL verbatim (path, query).
      return originalFetch(
        url.replace(`//${entry.domain}`, `//${targetIp}`),
        requestInit,
      );
    }

    return originalFetch(input, init);
  }) as typeof fetch;
}

// Fire-and-forget initialization; harmless no-op when disabled.
void initDnsOverride();
