import data from "./catalog.json" with { type: "json" };
import { compileOdds, hasOdds } from "./odds.ts";
import type { Card, Pack, Counts } from "./rank";
export const symbols = [
  "diamond1",
  "diamond2",
  "diamond3",
  "diamond4",
  "star1",
  "star2",
  "star3",
  "shiny1",
  "shiny2",
  "crown",
];
export const labels = [
  "Common",
  "Uncommon",
  "Rare",
  "Double rare",
  "Art rare",
  "Special art",
  "Immersive",
  "Shiny",
  "Double shiny",
  "Crown",
  "Anniversary",
];
export const sets = data.catalog.slice().reverse();
export const aliases = new Map<string, string>();
export const packs: Pack[] = [];
export const pendingPacks: string[] = [];
export const cards: Card[] = [];
for (const { set, name, packs: variants, rows } of sets) {
  const list = rows.map((row) => {
    const [num, title, rarity, mask, canonical] = row as [
      number,
      string,
      number,
      number,
      string?,
    ];
    const n = String(num).padStart(3, "0"),
      print = set + "-" + n,
      id = canonical || print;
    aliases.set(print, id);
    const source = id.slice(0, -4),
      number = id.slice(-3);
    const code = source.replace("PROMO-", "P-");
    const local = +number <= (data.local as Record<string, number>)[source];
    const image =
      source === "SP1"
        ? "https://www.serebii.net/tcgpocket/firstpartners/" + num + ".jpg"
        : local
          ? "/assets/cards/" + source + "/" + number + ".jpg"
          : "https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/pocket/" +
            code +
            "/" +
            code +
            "_" +
            number +
            "_EN_SM.webp";
    return { id, print, name: title, set, rarity, mask, image };
  });
  cards.push(...list);
  variants.forEach(([key, title], i) => {
    if (!hasOdds(set + "/" + key)) {
      pendingPacks.push(variants.length === 1 ? name : title);
      return;
    }
    const pool = list.filter((c) => c.mask & (1 << i));
    packs.push({
      id: set + "/" + key,
      set,
      title: variants.length === 1 ? name : title,
      subtitle: variants.length === 1 ? set : name + " · " + set,
      image: "/packs/" + set + "-" + key + ".webp",
      cards: pool,
      odds: compileOdds(set + "/" + key, pool),
    });
  });
}
for (const [alias, print] of Object.entries(data.exportAliases)) {
  const canonical = aliases.get(print);
  if (canonical) aliases.set(alias, canonical);
}
export const unique = cards.filter((c) => c.print === c.id);
export const sample: Counts = Object.fromEntries(
  unique.map((c, i) => [
    c.id,
    (i * 73) % 101 < (c.set === "A1" ? 39 : 63 + c.rarity * -3)
      ? 1 + (i % 3)
      : 0,
  ]),
);
