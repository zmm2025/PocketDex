// DotGG's authenticated API is separate from the read-only export link.
// Only these two reads and the explicitly requested game sync are allowed.
type Request = typeof fetch;
type Endpoint = "exporttoken" | "pocketstatus" | "pocketsync";

async function call(endpoint: Endpoint, auth: string, request: Request) {
  if (!/^\d{1,20}:[\x21-\x7e]{8,512}$/.test(auth))
    throw Error("Use a DotGG API user ID and token in the format ID:token.");
  const sync = endpoint === "pocketsync";
  const result = await request(
    "https://api.dotgg.gg/cgfw/" + endpoint + "?game=pokepocket",
    {
      method: sync ? "POST" : "GET",
      headers: { Dotgguserauth: auth },
      signal: AbortSignal.timeout(sync ? 30_000 : 10_000),
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
    },
  ).catch(() => null);
  const data = result?.ok ? await result.json().catch(() => null) : null;
  if (!data)
    throw Error(
      sync
        ? "DotGG didn’t confirm the sync. Check its status on DotGG before trying again."
        : "Couldn’t verify your DotGG API connection.",
    );
  if (data.error) {
    const reason = data.error_text;
    if (
      typeof reason === "string" &&
      reason &&
      !reason.includes(auth.split(":")[1])
    )
      throw Error(reason.slice(0, 350));
    throw Error("DotGG rejected the request. Check your connection on DotGG.");
  }
  return data;
}

export async function verifyGameAccess(
  auth: string,
  exportToken: string,
  request: Request,
) {
  const { token } = await call("exporttoken", auth, request);
  if (token !== exportToken)
    throw Error(
      "Use the current main export link for the same DotGG account as the API token.",
    );
}

export async function syncGame(
  auth: string,
  exportToken: string,
  request: Request,
) {
  // Recheck the binding before contacting the game, including after link rotation.
  const [, { status }] = await Promise.all([
    verifyGameAccess(auth, exportToken, request),
    call("pocketstatus", auth, request),
  ]);
  if (status?.connected !== true || status.needs_reconnect)
    throw Error("Link your Nintendo account on DotGG before syncing.");
  if (status.syncing !== false)
    throw Error("DotGG already has a sync in progress. Wait for it to finish.");
  if (!Number.isFinite(status.cooldown) || status.cooldown < 0)
    throw Error("Couldn’t verify the game sync cooldown.");
  if (status.cooldown > 0)
    throw Error(
      "Next game sync in " +
        Math.ceil(status.cooldown / 60) +
        " min. You can still refresh saved cards.",
    );
  if (status.fail_count > 0)
    throw Error(
      "DotGG reported a Nintendo link failure. Check your connection and sync on DotGG first to avoid losing the link.",
    );
  const result = await call("pocketsync", auth, request);
  if (
    result.error !== false ||
    !Number.isSafeInteger(result.synced) ||
    result.synced <= 0
  )
    throw Error(
      "DotGG didn’t confirm a collection update. Check the sync on DotGG.",
    );
  return { unmapped: Number(result.unmapped) || 0 };
}
