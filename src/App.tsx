import { percent, points } from "./odds";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { useUser } from "@clerk/clerk-react";
import {
  Layers,
  BarChart3,
  GalleryVerticalEnd,
  SlidersHorizontal,
  ChevronRight,
  ChevronDown,
  Sparkles,
  Trophy,
} from "lucide-react";
import { loadCollection, saveCollection } from "./services/collectionApi";
import {
  rank,
  normalize,
  defaults,
  type Preset,
  type Result,
  type Card,
} from "./rank";
import { aliases, packs, sample, pendingPacks } from "./data";
import { Collection, Statistics, Detail, Breakdown, Edit } from "./Views";
import { Dialog } from "./Dialog";
import { Sync } from "./Sync";
import { base, type Token, type Snapshot } from "./ImportCards";
import { getGuestCollection, setGuestCollection } from "../services/storage";

export type Props = {
  owner: string;
  token?: Token;
  account?: ReactNode;
  user?: ReturnType<typeof useUser>["user"];
};
type Settings = { list: Preset[]; index: number };
function cached<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
}
const pages = ["Packs", "Collection", "Statistics"];
const route = () =>
  pages.find((x) => location.hash === "#/" + x.toLowerCase()) || pages[0];
export default function App({ owner, token, user, account }: Props) {
  const key = "pocket.v2." + owner;
  useEffect(() => {
    try {
      localStorage.removeItem("pocket.ticket." + owner);
    } catch {
      /* Browser storage disabled. */
    }
  }, [owner]);
  const [snap, setSnap] = useState<Snapshot | undefined>(() => {
    const stored = cached<Snapshot | undefined>(key, undefined);
    if (stored || owner !== "guest") return stored;
    const counts = normalize(getGuestCollection(), aliases).counts;
    if (Object.keys(counts).length) return { counts, time: 0 };
  });
  const [settings, setSettings] = useState<Settings>(() =>
    cached(key + ".settings", { list: defaults, index: 0 }),
  );
  const [message, report] = useState("");
  const [page, go] = useState(route),
    [set, choose] = useState("");
  const [modal, show] = useState<string>(""),
    [card, open] = useState<Card>();
  const generation = useRef(0);
  const changed = useRef(false);
  const writes = useRef(Promise.resolve());
  useEffect(() => {
    const navigate = () => {
      go(route());
      show("");
      open(undefined);
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", navigate);
    return () => window.removeEventListener("hashchange", navigate);
  }, []);
  useEffect(() => {
    const saved = user?.unsafeMetadata.pocketSettings as Settings | undefined;
    if (
      !changed.current &&
      saved?.list?.[saved.index] &&
      saved.list.every(
        (p) =>
          p.weights?.length === 10 &&
          Array.isArray(p.hidden) &&
          Array.isArray(p.favorites),
      )
    )
      setSettings(saved);
  }, [user]);
  useEffect(() => {
    if (!token || !import.meta.env.VITE_SUPABASE_URL) return;
    let active = true;
    const version = generation.current;
    void token()
      .then((t) => loadCollection(t!, base))
      .then((raw) => {
        if (!active || generation.current !== version) return;
        const counts = normalize(raw || {}, aliases).counts;
        if (Object.keys(counts).length) {
          const old = cached<Snapshot | undefined>(key, undefined);
          const next =
            old &&
            Object.keys(old.counts).length === Object.keys(counts).length &&
            Object.entries(counts).every(([id, n]) => old.counts[id] === n)
              ? old
              : { counts, time: 0 };
          setSnap(next);
          localStorage.setItem(key, JSON.stringify(next));
        }
      })
      .catch(() => {
        if (active)
          report(
            "Couldn’t refresh the saved collection. Showing the last available view.",
          );
      });
    return () => {
      active = false;
    };
  }, [owner, token, key]);
  async function save(next: Snapshot) {
    generation.current++;
    setSnap(next);
    show("");
    report("");
    try {
      localStorage.setItem(key, JSON.stringify(next));
      if (!token) setGuestCollection(next.counts);
    } catch {
      report("This browser couldn’t save the updated cards locally.");
    }
    if (token) {
      try {
        const jwt = await token();
        if (!jwt) throw Error("Sign in again.");
        await saveCollection(jwt, owner, next.counts, base);
      } catch {
        report(
          "Couldn’t save to your account. Your updated collection is visible on this device.",
        );
      }
    }
  }
  function update(list: Preset[], index: number) {
    const next = { list, index };
    changed.current = true;
    setSettings(next);
    try {
      localStorage.setItem(key + ".settings", JSON.stringify(next));
    } catch {
      report("Could not save preferences on this device.");
    }
    if (user)
      void saveMetadata({ pocketSettings: next }).catch(() =>
        report("Preferences saved locally only."),
      );
  }
  function saveMetadata(changes: Record<string, unknown>) {
    const write = writes.current.then(async () => {
      if (!user) throw Error("Sign in to PocketDex first.");
      await user.update({
        unsafeMetadata: { ...user.unsafeMetadata, ...changes },
      });
    });
    writes.current = write.catch(() => {});
    return write;
  }
  const { list, index } = settings,
    p = list[index];
  const counts = snap?.counts || sample;
  const results = useMemo(() => rank(packs, counts, p), [counts, p]);
  const selected = results.find((x) => x.id === modal);
  const browse = { counts, p, open };
  const close = () => show("");
  const replace = (preset: Preset) =>
    update(
      list.map((item, i) => (i === index ? preset : item)),
      index,
    );
  return (
    <>
      <header>
        <div className="wrap">
          <a className="brand" href="#/packs">
            <img src="/mark.svg" alt="" />
            PocketDex
          </a>
          <nav>
            {pages.map((name, i) => {
              const Icon = [GalleryVerticalEnd, Layers, BarChart3][i];
              return (
                <a
                  aria-current={page === name ? "page" : undefined}
                  href={"#/" + name.toLowerCase()}
                  key={name}
                  onClick={() => choose("")}
                >
                  <Icon />
                  {name}
                </a>
              );
            })}
          </nav>
          <div className="tools">
            <Sync
              owner={owner}
              user={user}
              token={token}
              save={save}
              storeTicket={(dotggExport) => saveMetadata({ dotggExport })}
            />
            {account}
          </div>
        </div>
      </header>
      <main className="wrap">
        <div className="toolbar">
          <div className="status" role="status">
            {!snap ? (
              <>
                <span>Preview</span> Sample collection
              </>
            ) : snap.time ? (
              (snap.gameSync
                ? "Game synced · "
                : snap.dotgg
                  ? "From DotGG · "
                  : snap.imported
                    ? "Imported "
                    : "Saved ") +
              new Date(snap.time).toLocaleString(undefined, {
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
              })
            ) : (
              "Saved collection"
            )}
          </div>
          <div className="picker">
            <label>
              <SlidersHorizontal />
              <select
                aria-label="Preset"
                value={index}
                onChange={(e) => update(list, +e.target.value)}
              >
                {list.map((item, i) => (
                  <option key={i} value={i}>
                    {item.name}
                  </option>
                ))}
              </select>
              <ChevronDown />
            </label>
            <button onClick={() => show("edit")}>Edit</button>
          </div>
        </div>
        {message && <p role="alert">{message}</p>}
        {!!snap?.unmapped && (
          <p role="alert">
            DotGG couldn’t match {snap.unmapped} cards during the last game
            sync.
          </p>
        )}
        {page === "Packs" ? (
          <>
            <Ranking results={results} show={show} />
            {pendingPacks.length > 0 && (
              <p className="fine">
                Waiting for verified odds for {pendingPacks.join(", ")}. These
                packs are excluded from rankings.
              </p>
            )}
          </>
        ) : page === "Collection" ? (
          <Collection {...browse} initial={set} />
        ) : (
          <Statistics
            counts={counts}
            view={(id) => {
              choose(id);
              location.hash = "/collection";
            }}
          />
        )}
        <footer>
          <a href="https://dotgg.gg/">DotGG</a> ·{" "}
          <a href="https://github.com/flibustier/pokemon-tcg-pocket-database">
            Card data
          </a>{" "}
          · <a href="https://pocket.limitlesstcg.com/">Limitless</a> ·{" "}
          <a href="https://www.serebii.net/tcgpocket/">Serebii</a>
        </footer>
      </main>
      {modal === "edit" && (
        <Dialog title="Pack priorities" close={close}>
          <Edit
            initial={p}
            remove={
              list.length > 1
                ? () => {
                    update(
                      list.filter((_, i) => i !== index),
                      0,
                    );
                    close();
                  }
                : undefined
            }
            apply={(next, copy) => {
              const name = next.name.trim();
              const preset = {
                ...next,
                name:
                  copy && list.some((x) => x.name === name)
                    ? name + " copy"
                    : name,
              };
              if (copy) update([...list, preset], list.length);
              else replace(preset);
              close();
            }}
          />
        </Dialog>
      )}
      {selected && (
        <Dialog title={selected.title} close={close}>
          <Breakdown pack={selected} {...browse} />
        </Dialog>
      )}
      {card && (
        <Dialog title={card.name} close={() => open(undefined)}>
          <Detail
            {...browse}
            card={card}
            favorite={() =>
              replace({
                ...p,
                favorites: p.favorites.includes(card.id)
                  ? p.favorites.filter((id) => id !== card.id)
                  : [...p.favorites, card.id],
              })
            }
          />
        </Dialog>
      )}
    </>
  );
}
function Ranking({
  results,
  show,
}: {
  results: Result[];
  show: (s: string) => void;
}) {
  const [best, ...rest] = results;
  if (!best?.score)
    return (
      <section className="empty">
        <h1>No matching cards</h1>
        <p>
          Include more expansions, raise a rarity weight or increase your copy
          goal.
        </p>
        <button onClick={() => show("edit")}>Edit priorities</button>
      </section>
    );
  return (
    <>
      <section className="hero">
        <div className="stage">
          <div className="orbit" />
          <Sparkles />
          <img src={best.image} alt={best.title + " booster"} />
        </div>
        <div className="pick">
          <div className="badge">
            <Trophy />
            Top pick
          </div>
          <h1>{best.title}</h1>
          <div className="subtitle">{best.subtitle}</div>
          <button className="targets" onClick={() => show(best.id)}>
            <span className="fan">
              {best.targets.slice(0, 3).map((c) => (
                <img key={c.id} loading="lazy" src={c.image} alt={c.name} />
              ))}
            </span>
            <span>
              <strong>
                {best.targets.length} target{" "}
                {best.targets.length === 1 ? "card" : "cards"}
              </strong>
              <small>
                {percent(best.chance)} hit · {points(best.score)} value
              </small>
            </span>
            <ChevronRight />
          </button>
        </div>
      </section>
      {rest.length > 0 && (
        <>
          <div className="heading">
            <h2>Pack rankings</h2>
            <span>{results.length} packs</span>
          </div>
          <section className="ranking">
            <div className="row legend">
              <span>#</span>
              <span>Booster pack</span>
              <span>Hit rate</span>
              <span>Value</span>
            </div>
            {rest.map((pack, i) => (
              <button
                className="row"
                key={pack.id}
                onClick={() => show(pack.id)}
              >
                <span>{i + 2}</span>
                <span className="pack">
                  <img
                    src={pack.image.replace(".webp", "-sm.webp")}
                    loading="lazy"
                    alt=""
                  />
                  <span>
                    <strong>{pack.title}</strong>
                    <small>{pack.subtitle}</small>
                  </span>
                </span>
                <span>{percent(pack.chance)}</span>
                <span className="score">
                  <i
                    style={{
                      width:
                        "calc((100% - 76px) * " + pack.score / best.score + ")",
                    }}
                  />
                  <b>{points(pack.score)}</b>
                </span>
                <ChevronRight />
              </button>
            ))}
          </section>
        </>
      )}
    </>
  );
}
