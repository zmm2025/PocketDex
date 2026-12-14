import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ExternalLink, RefreshCw, Check } from "lucide-react";
import { exportToken } from "../supabase/functions/_shared/dotgg";
import { aliases } from "./data";
import { base, ImportCards, type Snapshot } from "./ImportCards";
import type { Props } from "./App";
import { Dialog } from "./Dialog";
import type { Counts } from "./rank";

const gameSettings = "https://ptcgpocket.gg/u/me/settings/#pocket-sync";
const settings = "https://ptcgpocket.gg/u/me/settings/";
const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
type Preview = { counts: Counts; ticket: string };
type Action =
  | "preview"
  | "accept"
  | "refresh"
  | "disconnect"
  | "connectGame"
  | "syncGame";
type SyncProps = Props & {
  save: (s: Snapshot) => Promise<void>;
  storeTicket: (ticket: string | null) => Promise<void>;
};
function savedTicket(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

async function requestDotGG(
  owner: string,
  token: Props["token"],
  credentials: { action?: string; [key: string]: unknown },
) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (!local) {
    if (!window.isSecureContext || !base.startsWith("https://"))
      throw Error("A secure sync connection is required.");
    const jwt = await token?.();
    if (!jwt) throw Error("Sign in to PocketDex to sync.");
    headers.Authorization = "Bearer " + jwt;
  }
  const response = await fetch(local ? "/api/dotgg" : base + "/dotgg", {
    method: "POST",
    redirect: "error",
    credentials: "omit",
    headers,
    body: JSON.stringify({ ...credentials, owner }),
    cache: "no-store",
    signal: AbortSignal.timeout?.(
      credentials.action === "syncGame" ? 60000 : 22000,
    ),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result)
    throw Error(result?.error || "Couldn’t reach DotGG. Try again later.");
  return result;
}

function deadline(seconds: unknown) {
  return typeof seconds === "number" &&
    Number.isSafeInteger(seconds) &&
    seconds > 0
    ? Date.now() + seconds * 1000
    : 0;
}

function useCountdown(until: number) {
  const [, setNow] = useState(Date.now);
  useEffect(() => {
    if (!until) return;
    let timer: ReturnType<typeof setTimeout>;
    function tick() {
      const time = Date.now();
      setNow(time);
      clearTimeout(timer);
      if (until > time) timer = setTimeout(tick, (until - time) % 1000 || 1000);
    }
    tick();
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [until]);
  const remaining = Math.ceil((until - Date.now()) / 1000);
  if (remaining <= 0) return "";
  const seconds = String(remaining % 60).padStart(2, "0");
  return Math.floor(remaining / 60) + ":" + seconds;
}

export function Sync({ owner, token, user, save, storeTicket }: SyncProps) {
  const key = "pocket.export." + owner;
  const [localTicket, setLocalTicket] = useState(() =>
    local ? savedTicket(key) : null,
  );
  const cloudTicket = user?.unsafeMetadata.dotggExport;
  const [override, setOverride] = useState<string | null>();
  const ticket = local
    ? localTicket
    : override !== undefined
      ? override
      : typeof cloudTicket === "string"
        ? cloudTicket
        : null;
  const [open, setOpen] = useState(false);
  // Keep the encrypted game credential on this browser, out of account metadata.
  const gameKey = "pocket.game." + owner;
  const [gameAccess, setGameAccess] = useState(() => savedTicket(gameKey));
  const gamePrefix = (ticket ?? "") + ".";
  const gameTicket = gameAccess?.startsWith(gamePrefix)
    ? gameAccess.slice(gamePrefix.length)
    : null;
  const email = useRef<HTMLInputElement>(null);
  const password = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<Preview>();
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const inFlight = useRef(false);
  const pendingReturn = useRef(false);
  const live = useRef(true);
  const statusVersion = useRef(0);
  const [until, setUntil] = useState(0);
  const countdown = useCountdown(gameTicket ? until : 0);
  const canConnect = local || !!(token && user);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    if (!success) return;
    const timer = setTimeout(() => setSuccess(false), 2300);
    return () => clearTimeout(timer);
  }, [success]);
  const checkStatus = useCallback(async () => {
    if (!gameTicket || document.hidden) return;
    const version = ++statusVersion.current;
    try {
      const result = await requestDotGG(owner, token, {
        ticket,
        gameTicket,
        action: "gameStatus",
      });
      if (version === statusVersion.current)
        setUntil(deadline(result.cooldown));
    } catch {
      // A failed background check cannot establish or extend a cooldown.
      // The next explicit sync checks again and reports any error.
    }
  }, [owner, token, ticket, gameTicket]);
  useEffect(() => {
    function check() {
      if (!inFlight.current) void checkStatus();
    }
    check();
    document.addEventListener("visibilitychange", check);
    return () => {
      statusVersion.current++;
      document.removeEventListener("visibilitychange", check);
    };
  }, [checkStatus]);
  useEffect(() => {
    function back() {
      if (!pendingReturn.current || document.hidden) return;
      pendingReturn.current = false;
      if (ticket && !gameTicket) void run("refresh");
    }
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
    return () => {
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", back);
    };
  });
  function close() {
    if (inFlight.current) return;
    pendingReturn.current = false;
    setOpen(false);
    setPreview(undefined);
    setError("");
  }
  async function connect(value: string | null) {
    if (!local) {
      await storeTicket(value);
      setOverride(value);
      return;
    }
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
    setLocalTicket(value);
  }
  function forgetGame() {
    localStorage.removeItem(gameKey);
    setUntil(0);
    setGameAccess(null);
    setError("");
  }
  async function run(action: Action) {
    if (inFlight.current) return;
    pendingReturn.current = false;
    inFlight.current = true;
    statusVersion.current++;
    setSuccess(false);
    setBusy(true);
    setError("");
    try {
      if (action === "disconnect") {
        forgetGame();
        if (ticket) await connect(null);
        setPreview(undefined);
        return;
      }
      if (action === "connectGame") {
        const signIn = requestDotGG(owner, token, {
          action,
          ticket,
          email: email.current?.value.trim(),
          password: password.current?.value,
        });
        if (password.current) password.current.value = "";
        const result = await signIn;
        if (!live.current) return;
        if (!result.gameTicket) throw Error("Couldn’t connect DotGG.");
        const access = gamePrefix + result.gameTicket;
        localStorage.setItem(gameKey, access);
        setGameAccess(access);
        setOpen(false);
        return;
      }
      let data = preview;
      let unmapped = 0;
      let gameSync = false;
      if (action !== "accept") {
        const credentials =
          action === "preview"
            ? { token: exportToken(input.current?.value ?? "") }
            : action === "refresh" && ticket
              ? { ticket }
              : { ticket, action, gameTicket };
        const [{ readCards }, result] = await Promise.all([
          import("./parseCollection"),
          requestDotGG(owner, token, credentials),
        ]);
        if (!live.current) return;
        if (!result.csv || (action === "preview" && !result.ticket))
          throw Error("DotGG didn’t return a collection. Try again later.");
        if (action === "syncGame") {
          gameSync = result.gameSync === true;
          setUntil(deadline(result.cooldown));
          if (result.cooldown == null) void checkStatus();
        }
        unmapped = result.unmapped || 0;
        data = {
          counts: readCards(result.csv, aliases),
          ticket: result.ticket,
        };
        if (!live.current) return;
        if (action === "preview") {
          setPreview(data);
          return;
        }
      }
      if (!data) return;
      if (action === "accept") await connect(data.ticket);
      if (!live.current) return;
      setPreview(undefined);
      setOpen(false);
      await save({
        counts: data.counts,
        time: Date.now(),
        dotgg: true,
        gameSync,
        unmapped,
      });
      setSuccess(true);
    } catch (e) {
      if (!live.current) return;
      if (action === "syncGame") void checkStatus();
      setError(
        e instanceof Error ? e.message : "Couldn’t update your collection.",
      );
      setOpen(true);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  function sync() {
    if (!gameTicket) setOpen(true);
    else void run(until > Date.now() ? "refresh" : "syncGame");
  }
  const label = !gameTicket ? "Sync" : countdown ? "Sync DotGG" : "Sync game";
  const hint = !gameTicket
    ? "Set up game sync"
    : countdown
      ? "Refresh saved DotGG cards. Game sync available in " + countdown
      : "Sync from Pokémon TCG Pocket. Finish your battle first.";
  return (
    <>
      <div className="sync-buttons">
        <button
          className={countdown ? "primary cooldown" : "primary"}
          disabled={busy}
          aria-label={gameTicket ? undefined : "Set up game sync"}
          title={hint}
          onClick={sync}
        >
          {success ? <Check /> : <RefreshCw className={busy ? "spin" : ""} />}
          <span className={gameTicket ? "game-label" : undefined}>
            {label}
            {countdown && (
              <span className="sync-timer">Game in {countdown}</span>
            )}
          </span>
        </button>
        {(ticket || gameTicket) && (
          <button
            disabled={busy}
            className="sync-menu"
            aria-label="Sync options"
            onClick={() => setOpen(true)}
          >
            <ChevronDown />
          </button>
        )}
      </div>
      {open && (
        <Dialog title="Sync collection" close={close} locked={busy}>
          <div className="sync-panel" aria-busy={busy}>
            {gameTicket ? (
              <>
                <h3>
                  <Check /> Game sync connected
                </h3>
                <p>
                  Finish your battle before syncing. During the cooldown, Sync
                  DotGG refreshes saved cards.
                </p>
              </>
            ) : preview ? (
              <>
                <h3>Ready to connect</h3>
                <p>
                  <strong>
                    {Object.keys(preview.counts).length.toLocaleString()} unique
                    cards ·{" "}
                    {Object.values(preview.counts)
                      .reduce((a, b) => a + b, 0)
                      .toLocaleString()}{" "}
                    copies
                  </strong>
                </p>
                <p>
                  Connecting replaces{" "}
                  {token
                    ? "your saved PocketDex collection across devices"
                    : "your local collection"}{" "}
                  with these counts. Each sync will replace them with the latest
                  DotGG export.
                </p>
                <button
                  disabled={busy}
                  className="primary"
                  onClick={() => run("accept")}
                >
                  {busy ? "Connecting…" : "Connect and replace collection"}
                </button>
                <button
                  disabled={busy}
                  onClick={() => {
                    setError("");
                    setPreview(undefined);
                  }}
                >
                  Back
                </button>
              </>
            ) : canConnect ? (
              <>
                <p>
                  <a href={gameSettings} target="_blank" rel="noreferrer">
                    Link Nintendo on DotGG <ExternalLink />
                  </a>{" "}
                  first. Sync replaces card counts and can interrupt play.
                </p>
                <form
                  method="post"
                  autoComplete="off"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run("connectGame");
                  }}
                >
                  <label>
                    DotGG email
                    <input
                      ref={email}
                      type="email"
                      required
                      autoCapitalize="off"
                      spellCheck={false}
                      disabled={busy}
                    />
                  </label>
                  <label>
                    DotGG password
                    <input
                      ref={password}
                      type="password"
                      required
                      disabled={busy}
                    />
                  </label>
                  <p className="fine">
                    Used Google, Discord or another provider? Set your email and
                    password in{" "}
                    <a
                      href="https://dotgg.gg/settings/"
                      target="_blank"
                      rel="noreferrer"
                    >
                      DotGG settings
                    </a>{" "}
                    first. Use only your DotGG password.
                  </p>
                  <button className="primary" disabled={busy}>
                    {busy ? "Connecting…" : "Connect game sync"}
                  </button>
                  <p className="fine">
                    Our server uses your password once. This browser saves an
                    encrypted, non-expiring token with broad account access.
                  </p>
                </form>
                {ticket ? (
                  <details>
                    <summary>Sync on DotGG instead</summary>
                    <p className="fine">
                      Choose Sync now on DotGG, then return to import your
                      cards.
                    </p>
                    <a
                      className="game-link"
                      href={gameSettings}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => {
                        pendingReturn.current = true;
                      }}
                    >
                      Sync game on DotGG <ExternalLink />
                    </a>
                  </details>
                ) : (
                  <details>
                    <summary>Use a read-only export link</summary>
                    <p className="fine">
                      Copy your permanent export link from{" "}
                      <a href={settings} target="_blank" rel="noreferrer">
                        DotGG settings → Collection
                      </a>
                      .
                    </p>
                    <form
                      autoComplete="off"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void run("preview");
                      }}
                    >
                      <label>
                        DotGG export link
                        <input
                          ref={input}
                          required
                          type="url"
                          autoComplete="off"
                          autoCapitalize="off"
                          spellCheck={false}
                          placeholder="https://api.dotgg.gg/…"
                          disabled={busy}
                        />
                      </label>
                      <p className="fine">
                        This private link allows read-only access to your DotGG
                        collections. PocketDex reads only TCG Pocket and saves
                        the link encrypted{" "}
                        {local
                          ? "in this browser"
                          : "in your PocketDex account"}{" "}
                        after confirmation.
                      </p>
                      <button disabled={busy} className="primary">
                        {busy ? "Reading cards…" : "Preview collection"}
                      </button>
                    </form>
                  </details>
                )}
              </>
            ) : (
              <p>
                Sign in to PocketDex to link a DotGG collection, or import a
                file below.
              </p>
            )}
            {(ticket || gameTicket) && (
              <details>
                <summary>Manage connection</summary>
                <p className="fine">
                  Disconnecting keeps your cards.{" "}
                  {ticket && (
                    <a target="_blank" rel="noreferrer" href={settings}>
                      Manage export link on DotGG
                    </a>
                  )}
                </p>
                {ticket && gameTicket && (
                  <button disabled={busy} onClick={forgetGame}>
                    Remove game access on this browser
                  </button>
                )}
                <button disabled={busy} onClick={() => run("disconnect")}>
                  Disconnect DotGG
                </button>
              </details>
            )}
            {error && (
              <p role="alert">
                {error}{" "}
                {gameTicket && (
                  <a href={gameSettings} target="_blank" rel="noreferrer">
                    Check game connection <ExternalLink />
                  </a>
                )}
              </p>
            )}
            {!preview && !busy && (
              <details>
                <summary>Import a CSV or JSON file</summary>
                <ImportCards
                  token={token}
                  save={async (s) => {
                    setOpen(false);
                    await save(s);
                  }}
                />
                {(ticket || gameTicket) && (
                  <p className="fine">
                    Your next DotGG sync will replace this import.
                  </p>
                )}
              </details>
            )}
          </div>
        </Dialog>
      )}
    </>
  );
}
