import {
  percent,
  points,
  rateSource,
  rateLicense,
  checkedPrints,
} from "./odds";
import { useState } from "react";
import { Check, Plus, Star, Trash2 } from "lucide-react";
import { cards, labels, sets, symbols, unique, packs } from "./data";
import type { Card, Counts, Preset, Result } from "./rank";
export function Rarity({ i }: { i: number }) {
  return symbols[i] ? (
    <img
      className="rarity"
      src={"/assets/ui/icons/rarity/" + symbols[i] + ".png"}
      alt={labels[i]}
    />
  ) : (
    <>Anniversary</>
  );
}
export function Edit({
  initial,
  apply,
  remove,
}: {
  initial: Preset;
  apply: (p: Preset, copy: boolean) => void;
  remove?: () => void;
}) {
  const [p, set] = useState(initial);
  const update = (changes: Partial<Preset>) => set({ ...p, ...changes });
  const toggle = (id: string) =>
    update({
      hidden: p.hidden.includes(id)
        ? p.hidden.filter((x) => x !== id)
        : [...p.hidden, id],
    });
  const [confirm, ask] = useState(false);
  return (
    <>
      <label>
        Preset name
        <input
          value={p.name}
          maxLength={28}
          onChange={(e) => update({ name: e.target.value })}
        />
      </label>
      <div className="line">
        Copies of each card
        <div className="group">
          {[1, 2, 3, 4].map((n) => (
            <button
              key={n}
              aria-pressed={p.copies === n}
              onClick={() => update({ copies: n })}
            >
              {n}
            </button>
          ))}
        </div>
      </div>
      <h3>Rarity weights</h3>
      <p className="fine">
        Weight sets the value of each copy you still need. A weight of 3 triples
        its value without changing its odds. Set 0 to skip a rarity.
      </p>
      {p.weights.map((w, i) => (
        <label className="weight" key={i}>
          <Rarity i={i} />
          <span>{labels[i]}</span>
          <input
            type="range"
            min="0"
            max="10"
            value={w}
            onChange={(e) =>
              update({
                weights: p.weights.map((v, j) =>
                  i === j ? Number(e.target.value) : v,
                ),
              })
            }
          />
          <b>{w || "Off"}</b>
        </label>
      ))}
      <label className="line">
        Wishlist multiplier
        <select
          value={p.boost}
          onChange={(e) => update({ boost: +e.target.value })}
        >
          {[1, 2, 3, 5, 10].map((n) => (
            <option key={n} value={n}>
              {n}×
            </option>
          ))}
        </select>
      </label>
      <p className="fine">
        Star cards in Collection for this preset. Excluded rarities stay off.
      </p>
      <details>
        <summary>Included expansions</summary>
        <div className="line">
          <button onClick={() => update({ hidden: [] })}>All</button>
          <button onClick={() => update({ hidden: sets.map((s) => s.set) })}>
            None
          </button>
        </div>
        {sets
          .filter((s) => s.packs.length)
          .map((s) => (
            <label className="check" key={s.set}>
              <input
                type="checkbox"
                checked={!p.hidden.includes(s.set)}
                onChange={() => toggle(s.set)}
              />
              {s.name}
            </label>
          ))}
      </details>
      <div className="actions">
        {remove && (
          <button
            aria-label="Delete preset"
            onClick={() => (confirm ? remove() : ask(true))}
          >
            {confirm ? "Confirm" : <Trash2 />}
          </button>
        )}
        <button disabled={!p.name.trim()} onClick={() => apply(p, true)}>
          <Plus />
          Save as new
        </button>
        <button
          className="primary"
          disabled={!p.name.trim()}
          onClick={() => apply(p, false)}
        >
          <Check />
          Apply
        </button>
      </div>
    </>
  );
}
type Browse = { counts: Counts; p: Preset; open: (c: Card) => void };
export function Grid({
  list,
  counts,
  p,
  open,
}: Browse & { list: (Card & { chance?: number })[] }) {
  const [limit, more] = useState(48);
  return (
    <>
      <div className="grid">
        {list.slice(0, limit).map((c) => (
          <button
            key={c.print}
            className="card"
            onClick={() => open(c)}
            aria-label={c.name + " " + c.print}
          >
            <img loading="lazy" src={c.image} alt={c.name} />
            {p.favorites.includes(c.id) && <Star fill="gold" />}
            <span>
              {c.print}{" "}
              <b>
                {c.chance === undefined
                  ? "×" + (counts[c.id] || 0)
                  : percent(c.chance)}
              </b>
            </span>
          </button>
        ))}
      </div>
      {limit < list.length && (
        <button className="more" onClick={() => more(limit + 48)}>
          Show more cards
        </button>
      )}
    </>
  );
}
export function Collection({
  initial,
  ...props
}: Browse & { initial: string }) {
  const [set, choose] = useState(initial),
    [q, search] = useState(""),
    [r, rarity] = useState(""),
    [filter, status] = useState("");
  const list = (set ? cards : unique).filter(
    (c) =>
      (!set || c.set === set) &&
      (!r || c.rarity === +r) &&
      (c.name + " " + c.print).toLowerCase().includes(q.trim().toLowerCase()) &&
      (!filter ||
        (filter === "star"
          ? props.p.favorites.includes(c.id)
          : filter === "need"
            ? (props.counts[c.id] || 0) < props.p.copies
            : filter === "owned"
              ? props.counts[c.id]
              : !props.counts[c.id])),
  );
  return (
    <>
      <h1>Collection</h1>
      <div className="filters">
        <input
          type="search"
          aria-label="Find cards"
          placeholder="Name or card number"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
        <select
          aria-label="Expansion"
          value={set}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">All expansions</option>
          {sets.map((s) => (
            <option key={s.set} value={s.set}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Rarity"
          value={r}
          onChange={(e) => rarity(e.target.value)}
        >
          <option value="">All rarities</option>
          {labels.map((name, i) => (
            <option key={i} value={i}>
              {name}
            </option>
          ))}
        </select>
        <select
          aria-label="Ownership"
          value={filter}
          onChange={(e) => status(e.target.value)}
        >
          <option value="">All cards</option>
          <option value="owned">Owned</option>
          <option value="missing">Missing</option>
          <option value="need">Below goal</option>
          <option value="star">Wishlist</option>
        </select>
      </div>
      <p>
        {list.length.toLocaleString()} cards · Star a card to boost it in{" "}
        {props.p.name}.
      </p>
      <Grid key={JSON.stringify([set, r, q, filter])} list={list} {...props} />
    </>
  );
}
export function Detail({
  card: c,
  counts,
  p,
  favorite,
}: {
  card: Card;
  counts: Counts;
  p: Preset;
  favorite: () => void;
}) {
  const liked = p.favorites.includes(c.id);
  const sources = packs.filter((pack) => pack.cards.some((x) => x.id === c.id));
  return (
    <div className="detail">
      <img src={c.image} alt={c.name} />
      <p>
        {c.print} · {labels[c.rarity]} · {counts[c.id] || 0} owned
      </p>
      <button onClick={favorite}>
        <Star fill={liked ? "gold" : "none"} />
        {liked ? "Remove from" : "Add to"} {p.name} wishlist
      </button>
      {sources.length ? (
        <>
          <h3>Chance per pack</h3>
          {sources.map((s) => (
            <details key={s.id}>
              <summary>
                {s.title} ({s.set}) ·{" "}
                {percent(s.odds.byCard.get(c.id)!.tails[0])}
              </summary>
              {s.odds.variants.map(({ kind, probability, indices }) => {
                const entries = indices
                  .map((index, i) => ({
                    slot: i + 1,
                    rate: s.odds.byCard.get(c.id)!.rates[index],
                  }))
                  .filter((x) => x.rate);
                return (
                  <p className="fine" key={kind}>
                    {kind === "plus1" ? "Bonus" : kind} (
                    {Number((probability * 100).toFixed(5))}%)
                    <br />
                    {entries
                      .map(
                        (x) =>
                          "Slot " +
                          x.slot +
                          " · " +
                          Number((x.rate * 100).toFixed(6)) +
                          "%",
                      )
                      .join(" / ") || "Unavailable"}
                  </p>
                );
              })}
            </details>
          ))}
        </>
      ) : (
        <p>Outside regular booster packs</p>
      )}
    </div>
  );
}
export function Breakdown({ pack, ...props }: Browse & { pack: Result }) {
  return (
    <>
      <p>
        {pack.subtitle} · {points(pack.score)} value
      </p>
      {pack.targets.length ? (
        <>
          <p>
            <strong>{percent(pack.chance)}</strong> chance of at least one
            target. On average, {points(pack.expected)} useful copies per pack
            toward your {props.p.copies}-copy goal.
          </p>
          <p className="fine">
            Value is the average points per pack after rarity weights and
            wishlist bonuses. Extra copies beyond your goal earn zero.
          </p>
          <details className="fine">
            <summary>How odds work</summary>
            <p>
              We combine{" "}
              <a href={rateSource} target="_blank" rel="noreferrer">
                published slot rates
              </a>{" "}
              for each pack type, assuming independent draws within that type.
              These estimates include rare and bonus packs where available.
              {!!checkedPrints[pack.id]?.length && (
                <>
                  {" "}
                  We also compare {checkedPrints[pack.id].length} printings with{" "}
                  <a
                    href="https://www.dittobase.com/tcg-pocket/packs"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Dittobase
                  </a>{" "}
                  where cards share a rate but appear in different slots.
                </>
              )}
            </p>
            <details>
              <summary>Rate data license</summary>
              {rateLicense}
            </details>
          </details>
          <div className="breakdown">
            {props.p.weights.map((weight, i) => {
              const matches = pack.targets.filter((c) => c.rarity === i);
              if (!matches.length) return null;
              const score = matches.reduce((n, c) => n + c.contribution, 0);
              return (
                <div key={i}>
                  <Rarity i={i} />
                  <span>
                    {matches.length} {matches.length === 1 ? "card" : "cards"} ·
                    ×{weight}
                  </span>
                  <b>{points(score)} pts</b>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <p>No targets in this pack with your current priorities.</p>
      )}
      {!!pack.targets.length && <h3>Chance per card</h3>}
      <Grid list={pack.targets} {...props} />
    </>
  );
}
export function Statistics({
  counts,
  view,
}: {
  counts: Counts;
  view: (id: string) => void;
}) {
  const owned = (list: Card[], n = 1) =>
    list.filter((c) => counts[c.id] >= n).length;
  const row = (name: string, list: Card[], id?: string) => {
    const n = owned(list),
      pct = (100 * n) / list.length;
    const data = (
      <>
        <strong>
          {name}
          <small>
            {list
              .reduce((total, c) => total + (counts[c.id] || 0), 0)
              .toLocaleString()}{" "}
            copies
          </small>
        </strong>
        <span>
          {n} / {list.length}
        </span>
        <meter min="0" max={list.length} value={n} />
        <b>{pct.toFixed(2)}%</b>
      </>
    );
    return id ? (
      <button className="stat" key={id} onClick={() => view(id)}>
        {data}
      </button>
    ) : (
      <div className="stat" key={name}>
        {data}
      </div>
    );
  };
  return (
    <>
      <h1>Statistics</h1>
      <div className="totals">
        {[
          [owned(unique), "Unique cards"],
          [Object.values(counts).reduce((a, b) => a + b, 0), "Total copies"],
          [owned(unique, 2), "Playsets"],
          [
            ((100 * owned(unique)) / unique.length).toFixed(2) + "%",
            "Complete",
          ],
        ].map(([n, title]) => (
          <div key={title}>
            <b>{n.toLocaleString()}</b>
            {title}
          </div>
        ))}
      </div>
      <h2>By expansion</h2>
      <p>Shared art counts in each expansion and once in your overall total.</p>
      {sets.map((s) =>
        row(
          s.name,
          cards.filter((c) => c.set === s.set),
          s.set,
        ),
      )}
      <h2>By rarity</h2>
      {labels.map((label, i) =>
        row(
          label,
          unique.filter((c) => c.rarity === i),
        ),
      )}
    </>
  );
}
