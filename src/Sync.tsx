import { useEffect, useRef, useState } from "react";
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
  // Direct sync is a separate opt-in on each device. Never put a game
  // credential in the account metadata used for read-only export refreshes.
  const gameKey = "pocket.game." + owner;
  const [gameAccess, setGameAccess] = useState(() => savedTicket(gameKey));
  const gameTicket =
    ticket && gameAccess?.startsWith(ticket + ".")
      ? gameAccess.slice(ticket.length + 1)
      : null;
  const apiInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<Preview>();
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const inFlight = useRef(false);
  const pendingReturn = useRef(false);
  const live = useRef(true);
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
  useEffect(() => {
    function back() {
      if (!pendingReturn.current || document.hidden) return;
      pendingReturn.current = false;
      if (ticket) void run("refresh");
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
    setGameAccess(null);
    setError("");
  }
  async function run(action: Action) {
    if (inFlight.current) return;
    pendingReturn.current = false;
    inFlight.current = true;
    setSuccess(false);
    setBusy(true);
    setError("");
    try {
      if (action === "disconnect") {
        forgetGame();
        await connect(null);
        setPreview(undefined);
        return;
      }
      let data = preview;
      let unmapped = 0;
      if (action !== "accept") {
        const credentials =
          action === "preview"
            ? { token: exportToken(input.current?.value ?? "") }
            : action === "connectGame"
              ? { ticket, action, apiAuth: apiInput.current?.value.trim() }
              : action === "syncGame"
                ? { ticket, action, gameTicket }
                : { ticket };
        if (apiInput.current) apiInput.current.value = "";
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        if (!local) {
          const jwt = await token?.();
          if (!jwt) throw Error("Sign in to PocketDex to sync.");
          headers.Authorization = "Bearer " + jwt;
        }
        const [{ readCards }, response] = await Promise.all([
          import("./parseCollection"),
          fetch(local ? "/api/dotgg" : base + "/dotgg", {
            method: "POST",
            headers,
            body: JSON.stringify({ ...credentials, owner }),
            cache: "no-store",
            signal: AbortSignal.timeout?.(
              action === "syncGame" ? 60000 : 22000,
            ),
          }),
        ]);
        const result = await response.json().catch(() => null);
        if (!live.current) return;
        if (action === "connectGame" && response.ok && result?.gameTicket) {
          const access = ticket + "." + result.gameTicket;
          localStorage.setItem(gameKey, access);
          setGameAccess(access);
          return;
        }
        if (!response.ok || !result?.csv || !result.ticket)
          throw Error(
            result?.error ||
              "Couldn’t reach the DotGG connection. Try again later.",
          );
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
        gameSync: action === "syncGame",
        unmapped,
      });
      setSuccess(true);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Couldn’t update your collection.",
      );
      setOpen(true);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <div className="sync-buttons">
        <button
          className="primary"
          disabled={busy}
          aria-label={ticket ? "Sync saved DotGG cards" : "Set up sync"}
          onClick={() => (ticket ? void run("refresh") : setOpen(true))}
        >
          {success ? <Check /> : <RefreshCw className={busy ? "spin" : ""} />}
          <span aria-live="polite">{success ? "Synced" : "Sync"}</span>
        </button>
        {ticket && (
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
            {ticket ? (
              <>
                <h3>
                  <Check /> DotGG connected
                </h3>
                <p>
                  Refresh saved cards anytime without interrupting play. DotGG’s
                  optional daily game sync runs separately.
                </p>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => run("refresh")}
                >
                  <RefreshCw /> {busy ? "Updating…" : "Sync saved cards"}
                </button>
                {gameTicket && (
                  <>
                    <p className="fine">
                      Finish your battle first. Game sync can interrupt play. It
                      updates your collection and private decks on DotGG and has
                      a 30-minute cooldown.
                    </p>
                    <button disabled={busy} onClick={() => run("syncGame")}>
                      <RefreshCw />
                      Sync game now
                    </button>
                  </>
                )}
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
                <p className="fine">
                  {gameTicket
                    ? "Or choose"
                    : "Finish your battle first. Choose"}{" "}
                  <strong>Sync now</strong> on DotGG and wait for it to finish.
                  PocketDex refreshes when you return.
                </p>
                {!gameTicket && (
                  <details key="direct-sync">
                    <summary>Direct game sync with a DotGG API token</summary>
                    <p className="fine">
                      Optional. This requires a separate{" "}
                      <a
                        href="https://dotgg.gg/api/"
                        target="_blank"
                        rel="noreferrer"
                      >
                        DotGG API credential
                      </a>
                      . If you only have Google sign-in, use Sync game on DotGG
                      above.
                    </p>
                    <p className="fine">
                      This credential gives broad account access and doesn’t
                      expire. PocketDex sends it to its sync server, verifies
                      the account and stores an encrypted connection on this
                      browser. Never enter a password.
                    </p>
                    <form
                      autoComplete="off"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void run("connectGame");
                      }}
                    >
                      <label>
                        DotGG API user ID and token
                        <input
                          ref={apiInput}
                          required
                          type="password"
                          autoComplete="off"
                          placeholder="ID:token"
                          pattern="[0-9]+:.{8,512}"
                          disabled={busy}
                        />
                      </label>
                      <button disabled={busy}>
                        Enable direct sync on this browser
                      </button>
                    </form>
                  </details>
                )}
                <details>
                  <summary>Manage connection</summary>
                  <p className="fine">
                    Disconnecting keeps your cards. To revoke the export link
                    itself, use{" "}
                    <a target="_blank" rel="noreferrer" href={settings}>
                      DotGG settings
                    </a>
                    .
                  </p>
                  {gameTicket && (
                    <button disabled={busy} onClick={forgetGame}>
                      Remove direct sync on this browser
                    </button>
                  )}
                  <button disabled={busy} onClick={() => run("disconnect")}>
                    Disconnect DotGG
                  </button>
                </details>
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
                <ol>
                  <li>
                    <a href={gameSettings} target="_blank" rel="noreferrer">
                      Open DotGG <ExternalLink />
                    </a>{" "}
                    and sign in with Google or email. Link Nintendo and sync
                    after your battle.
                  </li>
                  <li>
                    In{" "}
                    <a href={settings} target="_blank" rel="noreferrer">
                      Settings → Collection
                    </a>
                    , copy your <strong>Permanent export link</strong>.
                  </li>
                </ol>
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
                    collections. PocketDex reads only TCG Pocket and saves the
                    link encrypted{" "}
                    {local ? "in this browser" : "in your PocketDex account"}{" "}
                    after confirmation.
                  </p>
                  <button disabled={busy} className="primary">
                    {busy ? "Reading cards…" : "Preview collection"}
                  </button>
                </form>
                <details>
                  <summary>Game sync settings</summary>
                  <p className="fine">
                    On DotGG, turn off Automatic sync to avoid unexpected
                    interruptions. Turn on Mirror the game to remove traded
                    cards from future exports.
                  </p>
                </details>
              </>
            ) : (
              <p>
                Sign in to PocketDex to link a DotGG collection, or import a
                file below.
              </p>
            )}
            {error && <p role="alert">{error}</p>}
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
                {ticket && (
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
