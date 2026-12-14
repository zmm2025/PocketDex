import {
  gameStatus,
  signInDotGG,
  syncGame,
  verifyGameAccess,
} from "./gameSync.ts";

// Never forward an arbitrary URL or cookies. An export ticket alone can only read CSV.
export const exportEndpoint = "https://api.dotgg.gg/cgfw/exportcollection";
const tokenPattern = /^[a-f0-9]{48}$/i;
export function exportToken(input: string) {
  const invalid = new Error(
    "Paste your permanent Pokémon TCG Pocket export link from DotGG settings.",
  );
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw invalid;
  }
  const params = url.searchParams;
  const token = params.get("token") ?? "";
  if (
    url.origin + url.pathname !== exportEndpoint ||
    url.username ||
    url.password ||
    url.hash ||
    params.get("game") !== "pokepocket" ||
    !tokenPattern.test(token) ||
    [...params].length !== 2
  )
    throw invalid;
  return token;
}

const encode = new TextEncoder();
type ExportRequest = {
  token?: string;
  ticket?: string;
  action?: "connectGame" | "gameStatus" | "syncGame" | "refresh";
  email?: string;
  password?: string;
  apiAuth?: string;
  gameTicket?: string;
};

export async function readExport(
  body: ExportRequest,
  owner: string,
  secret: string,
  request: typeof fetch = fetch,
) {
  if (!owner || secret.length < 32)
    throw Error("The export connection is not configured.");
  const key = await crypto.subtle.importKey(
    "raw",
    await crypto.subtle.digest("SHA-256", encode.encode("dotgg:v1:" + secret)),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
  const params = (iv: Uint8Array<ArrayBuffer>, scope: string) => ({
    name: "AES-GCM",
    iv,
    additionalData: encode.encode(scope),
  });
  async function open(ticket: string, scope: string) {
    try {
      const bytes = Uint8Array.from(atob(ticket), (c) => c.charCodeAt(0));
      return new TextDecoder().decode(
        await crypto.subtle.decrypt(
          params(bytes.slice(0, 12), scope),
          key,
          bytes.slice(12),
        ),
      );
    } catch {
      throw Error("This connection has expired. Reconnect DotGG.");
    }
  }
  async function seal(value: string, scope: string) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const sealed = await crypto.subtle.encrypt(
      params(iv, scope),
      key,
      encode.encode(value),
    );
    return btoa(String.fromCharCode(...iv, ...new Uint8Array(sealed)));
  }
  // Existing export links stay account-bound. New connections use the
  // authenticated CSV endpoint without creating a permanent export link.
  const token = body.ticket ? await open(body.ticket, owner) : body.token;
  if (
    token !== undefined &&
    (typeof token !== "string" || !tokenPattern.test(token))
  )
    throw Error("Invalid export link.");
  const ticket = body.ticket || (token ? await seal(token, owner) : undefined);
  let csvAuth: string | undefined;
  let game: Awaited<ReturnType<typeof syncGame>> | undefined;
  if (body.action) {
    if (body.token !== undefined) throw Error("Invalid sync action.");
    const scope = JSON.stringify(["game", owner, ticket]);
    if (body.action === "connectGame") {
      const auth =
        token && typeof body.apiAuth === "string"
          ? body.apiAuth
          : await signInDotGG(body.email, body.password, request);
      if (token) await verifyGameAccess(auth, token, request);
      return { gameTicket: await seal(auth, scope) };
    }
    if (!body.gameTicket) throw Error("Connect DotGG before syncing the game.");
    const auth = await open(body.gameTicket, scope);
    if (body.action === "gameStatus") return gameStatus(auth, token, request);
    if (body.action === "syncGame") game = await syncGame(auth, token, request);
    else if (body.action !== "refresh") throw Error("Invalid sync action.");
    if (!token) csvAuth = auth;
  }
  if (!token && !csvAuth) throw Error("Invalid export link.");
  const exportStarted = Date.now();
  const url = new URL(exportEndpoint);
  url.searchParams.set("game", "pokepocket");
  if (token) url.searchParams.set("token", token);
  let result: Response;
  try {
    result = await request(url, {
      headers: csvAuth ? { Dotgguserauth: csvAuth } : undefined,
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw Error("DotGG didn’t respond. Try again shortly.");
  }
  if (result.status === 403 || result.status === 401)
    throw Error("DotGG rejected this connection. Reconnect DotGG.");
  if (result.status === 429)
    throw Error("DotGG is rate limiting requests. Try again in a few minutes.");
  if (result.status !== 200)
    throw Error("DotGG couldn’t export your collection. Try again later.");
  const csv = await result.text().catch(() => "");
  if (
    !csv.trim() ||
    csv.length > 2000000 ||
    /^[<{\[]/.test(csv.trim()) ||
    (token && csv.includes(token)) ||
    (csvAuth && csv.includes(csvAuth.slice(csvAuth.indexOf(":") + 1)))
  )
    throw Error(
      "DotGG didn’t return a collection. Check your game connection on DotGG.",
    );
  // The CSV download can take several seconds. Return only the time still left.
  const cooldown = game?.cooldown;
  return {
    csv,
    ticket,
    unmapped: game?.unmapped ?? 0,
    gameSync: game?.gameSync ?? false,
    cooldown:
      cooldown == null
        ? null
        : Math.max(
            0,
            cooldown - Math.floor((Date.now() - exportStarted) / 1000),
          ),
  };
}
