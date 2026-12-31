import { createRemoteJWKSet, errors, jwtVerify } from "jose";

export const GATEWAY_HEADER = "X-Dashboard-Assertion";
export const GATEWAY_CONNECTION_NAME = "MCP Gateway";
export const GATEWAY_PROBE_SUBJECT = "dashboard-mcp-probe";

const MAX_LIFETIME_SECONDS = 60;
const CLOCK_SKEW_SECONDS = 10;
const ISSUER_CACHE_MS = 5 * 60_000;
const REQUEST_TIMEOUT_MS = 5_000;

export type GatewayIdentity = {
  subject: string;
  mode: "read" | "write";
  tool: unknown;
};

export class GatewayAssertionError extends Error {
  readonly status = 401;

  constructor(message = "Invalid or expired MCP Gateway assertion.") {
    super(message);
  }
}

class GatewayUnavailableError extends Error {
  readonly status = 503;

  constructor(stage: "discovery" | "JWKS") {
    super("MCP Gateway verification is temporarily unavailable.");
    console.warn(`[MCP Gateway] Could not load ${stage} from the configured OIDC endpoint.`);
  }
}

export function createGatewayVerifier(options: { issuerUrl: string; serverName: string }) {
  const base = options.issuerUrl.replace(/\/+$/, "");
  const audience = options.serverName.endsWith("-trst") ? options.serverName : `${options.serverName}-trst`;
  // The discovery document can advertise a JWKS address on an internal network.
  const jwks = createRemoteJWKSet(new URL(`${base}/v1/auth/jwks`), {
    cacheMaxAge: 3_600_000,
    cooldownDuration: 30_000,
    timeoutDuration: REQUEST_TIMEOUT_MS
  });
  let issuerCache: { value: string; expiresAt: number } | undefined;
  let discoveryRequest: Promise<string> | undefined;

  async function fetchSigningIssuer(): Promise<string> {
    try {
      const response = await fetch(`${base}/v1/auth/.well-known/openid-configuration`, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        redirect: "error"
      });
      if (!response.ok) throw new Error("Discovery request failed.");
      const { issuer } = await response.json();
      if (typeof issuer !== "string" || !issuer.trim()) throw new Error("Missing issuer.");
      issuerCache = { value: issuer, expiresAt: Date.now() + ISSUER_CACHE_MS };
      return issuer;
    } catch {
      throw new GatewayUnavailableError("discovery");
    }
  }

  async function signingIssuer(): Promise<string> {
    if (issuerCache && issuerCache.expiresAt > Date.now()) return issuerCache.value;
    discoveryRequest ??= fetchSigningIssuer().finally(() => {
      discoveryRequest = undefined;
    });
    return discoveryRequest;
  }

  return async function verify(assertion: string): Promise<GatewayIdentity> {
    if (!assertion.trim()) throw new GatewayAssertionError();
    const issuer = await signingIssuer();
    try {
      const { payload } = await jwtVerify(
        assertion,
        async (header, token) => {
          try {
            return await jwks(header, token);
          } catch (error) {
            if (error instanceof errors.JWKSNoMatchingKey || error instanceof errors.JWKSMultipleMatchingKeys) {
              throw error;
            }
            throw new GatewayUnavailableError("JWKS");
          }
        },
        {
          algorithms: ["RS256"],
          issuer,
          audience,
          clockTolerance: CLOCK_SKEW_SECONDS,
          maxTokenAge: MAX_LIFETIME_SECONDS,
          requiredClaims: ["exp", "iat", "sub", "jti"]
        }
      );
      const { sub, jti, exp, iat, access_level: accessLevel, tool } = payload;
      if (
        typeof sub !== "string" || !sub.trim() ||
        typeof jti !== "string" || !jti.trim() ||
        typeof exp !== "number" || !Number.isFinite(exp) ||
        typeof iat !== "number" || !Number.isFinite(iat) ||
        exp <= iat || exp - iat > MAX_LIFETIME_SECONDS
      ) {
        throw new GatewayAssertionError();
      }
      return {
        subject: sub,
        mode: accessLevel === "write" || accessLevel === "admin" ? "write" : "read",
        tool
      };
    } catch (error) {
      if (error instanceof GatewayUnavailableError) throw error;
      throw new GatewayAssertionError();
    }
  };
}
