type Request = typeof fetch;
type Endpoint = "exporttoken" | "pocketstatus" | "pocketsync";
const authPattern = /^\d{1,20}:[\x21-\x7e]{8,512}$/;

export async function signInDotGG(
  email: unknown,
  password: unknown,
  request: Request,
) {
  if (
    typeof email !== "string" ||
    !/^[^\s@]+@[^\s@]+$/.test(email.trim()) ||
    typeof password !== "string" ||
    !password
  )
    throw Error("Enter your DotGG email and password.");

  const response = await request("https://api.dotgg.gg/email-auth-mobile.php", {
    method: "POST",
    body: new URLSearchParams({ email: email.trim(), password }),
    redirect: "error",
    credentials: "omit",
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  // Never forward sign-in responses or request errors to the client.
  const data = response?.ok ? await response.json().catch(() => null) : null;
  if (response?.status === 429)
    throw Error("Too many sign-in attempts. Try again later.");
  if (response?.status === 401 || data?.error)
    throw Error("Check your DotGG email and password.");
  const id = data?.DotGGUser;
  const token = data?.DotGGUserToken;
  if (
    !(typeof id === "string" ? /^\d+$/.test(id) : Number.isSafeInteger(id)) ||
    typeof token !== "string" ||
    !authPattern.test(id + ":" + token)
  )
    throw Error("Couldn’t sign in to DotGG. Try again later.");
  return id + ":" + token;
}

async function call(endpoint: Endpoint, auth: string, request: Request) {
  if (!authPattern.test(auth)) throw Error("Reconnect your DotGG account.");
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
  return data;
}

function checkError(
  data: { error?: boolean; error_text?: unknown },
  auth: string,
) {
  if (data.error) {
    const reason = data.error_text;
    if (
      typeof reason === "string" &&
      reason &&
      !reason.includes(auth.slice(auth.indexOf(":") + 1))
    )
      throw Error(reason.slice(0, 350));
    throw Error("DotGG rejected the request. Check your connection on DotGG.");
  }
}

export async function verifyGameAccess(
  auth: string,
  exportToken: string,
  request: Request,
) {
  const result = await call("exporttoken", auth, request);
  checkError(result, auth);
  if (result.token !== exportToken)
    throw Error(
      "Use the same DotGG account as your export link, or reconnect DotGG.",
    );
}

function readCooldown(status: { cooldown?: number } | undefined) {
  const seconds = status?.cooldown;
  return typeof seconds === "number" &&
    Number.isSafeInteger(seconds) &&
    seconds >= 0
    ? seconds
    : null;
}

export async function gameStatus(
  auth: string,
  exportToken: string | undefined,
  request: Request,
) {
  // Recheck the binding before contacting the game, including after link rotation.
  const [, result] = await Promise.all([
    exportToken && verifyGameAccess(auth, exportToken, request),
    call("pocketstatus", auth, request),
  ]);
  checkError(result, auth);
  const { status } = result;
  if (status?.connected !== true || status.needs_reconnect)
    throw Error("Link your Nintendo account on DotGG before syncing.");
  if (status.syncing !== false)
    throw Error("DotGG already has a sync in progress. Wait for it to finish.");
  if (status.fail_count > 0)
    throw Error(
      "DotGG reported a Nintendo link failure. Check your connection and sync on DotGG first to avoid losing the link.",
    );
  const cooldown = readCooldown(status);
  if (cooldown === null) throw Error("Couldn’t verify the game sync cooldown.");
  return { cooldown };
}

export async function syncGame(
  auth: string,
  exportToken: string | undefined,
  request: Request,
) {
  const { cooldown } = await gameStatus(auth, exportToken, request);
  // Another device or DotGG's daily sync may have started a cooldown.
  if (cooldown > 0) return { gameSync: false, cooldown, unmapped: 0 };
  const result = await call("pocketsync", auth, request);
  const remaining = readCooldown(result.status);
  // A second sync can win the race between pocketstatus and pocketsync.
  // A failed attempt also has a cooldown, so require a healthy linked status.
  if (
    result.error === true &&
    remaining &&
    result.status.connected === true &&
    result.status.status === "linked" &&
    !result.status.needs_reconnect &&
    !result.status.syncing &&
    result.status.fail_count === 0
  )
    return { gameSync: false, cooldown: remaining, unmapped: 0 };
  checkError(result, auth);
  if (
    result.error !== false ||
    !Number.isSafeInteger(result.synced) ||
    result.synced <= 0
  )
    throw Error(
      "DotGG didn’t confirm a collection update. Check the sync on DotGG.",
    );
  return {
    gameSync: true,
    cooldown: remaining,
    unmapped: Number(result.unmapped) || 0,
  };
}
