import { syncGame, verifyGameAccess } from "./gameSync.ts";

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
  action?: "connectGame" | "syncGame";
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
      throw Error(
        "This connection has expired. Reconnect with your export link.",
      );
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
  const token = body.ticket ? await open(body.ticket, owner) : body.token;
  if (typeof token !== "string" || !tokenPattern.test(token))
    throw Error("Invalid export link.");
  const ticket = body.ticket || (await seal(token, owner));
  let unmapped = 0;
  if (body.action) {
    if (!body.ticket) throw Error("Connect your export link first.");
    const scope = JSON.stringify(["game", owner, ticket]);
    if (body.action === "connectGame" && typeof body.apiAuth === "string") {
      await verifyGameAccess(body.apiAuth, token, request);
      return { gameTicket: await seal(body.apiAuth, scope) };
    }
    if (body.action !== "syncGame" || !body.gameTicket)
      throw Error("Connect the DotGG API before syncing the game.");
    const auth = await open(body.gameTicket, scope);
    ({ unmapped } = await syncGame(auth, token, request));
  }
  const url = new URL(exportEndpoint);
  url.searchParams.set("game", "pokepocket");
  url.searchParams.set("token", token);
  let result: Response;
  try {
    result = await request(url, {
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw Error("DotGG didn’t respond. Try again shortly.");
  }
  if (result.status === 403 || result.status === 401)
    throw Error(
      "DotGG rejected this link. Check or regenerate it in DotGG settings.",
    );
  if (result.status === 429)
    throw Error("DotGG is rate limiting requests. Try again in a few minutes.");
  if (result.status !== 200)
    throw Error("DotGG couldn’t export your collection. Try again later.");
  const csv = await result.text().catch(() => "");
  if (
    !csv.trim() ||
    csv.length > 2000000 ||
    /^[<{\[]/.test(csv.trim()) ||
    csv.includes(token)
  )
    throw Error(
      "DotGG didn’t return a collection. Check your export link and sync your game on DotGG first.",
    );
  return { csv, ticket, unmapped };
}
