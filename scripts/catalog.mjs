import { existsSync } from "node:fs";
import assert from "node:assert/strict";
import { slugify } from "./assets/config.mjs";

export function buildCatalog(cards, groups, providerCards, today) {
  const rarities = [
    "C",
    "U",
    "R",
    "RR",
    "AR",
    "SR",
    "IM",
    "S",
    "SSR",
    "UR",
    "AN",
  ];
  const wrappers = [];
  const seen = new Map(),
    ids = new Set();
  const catalog = [];
  const sets = new Set();
  for (const { code: set, name, packs, count, releaseDate } of Object.values(
    groups,
  ).flat()) {
    assert(
      /^(?:[A-Z]+[0-9]+[a-z]?|PROMO-[A-Z]+)$/.test(set) &&
        !sets.has(set) &&
        name.en,
      "Invalid or duplicate expansion " + set,
    );
    sets.add(set);
    if (releaseDate && releaseDate > today) continue;
    assert(typeof name.en === "string");
    const available = !/^(PROMO|SP)/.test(set);
    const variants = available ? packs : [];
    assert(
      !available ||
        (variants.length > 0 &&
          variants.length <= 30 &&
          new Set(variants.map(slugify)).size === variants.length),
      "Invalid packs for " + set,
    );
    const rows = cards
      .filter((c) => c.set === set)
      .map((c) => {
        const n = c.number < 0 ? 31 + c.number : c.number;
        const id = set + "-" + String(n).padStart(3, "0");
        const rarity = rarities.indexOf(c.rarity === "SAR" ? "SR" : c.rarity);
        if (
          !Number.isInteger(n) ||
          n < 1 ||
          n > 999 ||
          ids.has(id) ||
          rarity < 0 ||
          !c.name ||
          !c.image
        )
          throw Error("Invalid card " + id);
        ids.add(id);
        const canonical = seen.get(c.image);
        seen.set(c.image, canonical || id);
        const mask = available
          ? (c.packs || []).reduce((m, p) => {
              const i = variants.indexOf(p);
              if (i < 0) throw Error("Unknown pack " + p);
              return m | (1 << i);
            }, 0)
          : 0;
        return [n, c.name, rarity, mask, ...(canonical ? [canonical] : [])];
      });
    if (available) {
      assert.equal(rows.length, count, "Incomplete card list " + set);
      assert(
        rows.every(([num]) => num <= count),
        "Invalid card numbering " + set,
      );
    }
    if (!rows.length) throw Error("Empty set " + set);
    for (const [i, p] of variants.entries()) {
      const dir = "assets/sets/" + set,
        path = dir + "/pack_" + slugify(p) + ".png";
      if (!rows.some((row) => row[3] & (1 << i)))
        throw Error("Empty pack " + p);
      assert(slugify(p));
      if (!existsSync(path))
        wrappers.push({
          path,
          set,
          name: name.en,
          pack: p,
          index: i,
          count: variants.length,
        });
    }
    catalog.push({
      set,
      name: name.en,
      packs: variants.map((p) => [
        slugify(p),
        variants.length > 1 && p.startsWith(name.en + " ")
          ? p.slice(name.en.length + 1)
          : p,
      ]),
      rows,
    });
  }
  assert(
    cards.every((c) => sets.has(c.set)),
    "Unknown expansion",
  );
  // Some reprints use a provider-specific ID with the original set and a later number.
  assert(
    Array.isArray(providerCards) && providerCards.length > 0,
    "Empty provider catalog",
  );
  const exportAliases = {};
  for (const { id, props } of providerCards) {
    if (ids.has(id) || /^PROMO-\d+$/.test(id)) continue;
    const printed = props
      ?.find((p) => p.name === "Card Number")
      ?.value?.split("\n")
      .find((n) => ids.has(n));
    if (printed) exportAliases[id] = printed;
  }
  const local = {};
  for (const id of seen.values()) {
    const set = id.slice(0, -4),
      num = id.slice(-3);
    if (existsSync("assets/cards/" + set + "/" + num + ".jpg"))
      local[set] = Math.max(local[set] || 0, Number(num));
  }
  for (const id of seen.values()) {
    const set = id.slice(0, -4),
      num = id.slice(-3);
    if (
      +num <= local[set] &&
      !existsSync("assets/cards/" + set + "/" + num + ".jpg")
    )
      throw Error("Missing local art for " + id);
  }
  return { data: { catalog, local, exportAliases }, wrappers };
}
