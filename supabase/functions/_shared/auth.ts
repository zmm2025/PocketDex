import * as jose from "jsr:@panva/jose@6";
const CLERK_ALLOWED_ISSUERS = Deno.env.get("CLERK_ALLOWED_ISSUERS");
export function getAuthToken(req: Request): string {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader) throw new Error("Missing Authorization header");
  const [scheme, token] = authHeader.split(/\s+/);
  if (scheme !== "Bearer" || !token) throw new Error("Expected Bearer token");
  return token.trim();
}

function getAllowedIssuers(): Set<string> {
  if (!CLERK_ALLOWED_ISSUERS || !CLERK_ALLOWED_ISSUERS.trim()) return new Set();
  return new Set(
    CLERK_ALLOWED_ISSUERS.split(",").map((u) => u.trim().replace(/\/$/, "")),
  );
}

export async function verifyClerkJwt(token: string): Promise<string> {
  const allowedIssuers = getAllowedIssuers();

  if (allowedIssuers.size === 0) {
    throw new Error("CLERK_ALLOWED_ISSUERS is not set");
  }

  const payload = jose.decodeJwt(token);
  const iss = payload.iss;
  if (typeof iss !== "string" || !iss) throw new Error("JWT missing iss");
  const issuer = iss.replace(/\/$/, "");
  if (!allowedIssuers.has(issuer)) {
    throw new Error("Issuer not allowed");
  }
  const jwksUrl = `${issuer}/.well-known/jwks.json`;
  const jwks = jose.createRemoteJWKSet(new URL(jwksUrl));
  const { payload: verified } = await jose.jwtVerify(token, jwks, {
    issuer: iss,
  });
  const sub = verified.sub;
  if (typeof sub !== "string" || !sub) throw new Error("JWT missing sub");
  return sub;
}
