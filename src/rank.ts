import type { Odds } from "./odds.ts";
import { targetChance } from "./odds.ts";
export type Counts = Record<string, number>;
export type Card = {
  id: string;
  print: string;
  name: string;
  set: string;
  rarity: number;
  mask: number;
  image: string;
};
export type Pack = {
  id: string;
  set: string;
  title: string;
  subtitle: string;
  image: string;
  cards: Card[];
  odds: Odds;
};
export type Preset = {
  name: string;
  copies: number;
  weights: number[];
  hidden: string[];
  boost: number;
  favorites: string[];
};
export const defaults: Preset[] = [
  {
    name: "Collector",
    copies: 1,
    weights: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    hidden: ["A4b", "B4b"],
    boost: 3,
    favorites: [],
  },
  {
    name: "Playsets",
    copies: 2,
    weights: [1, 1, 2, 3, 0, 0, 0, 0, 0, 0],
    hidden: ["A4b", "B4b"],
    boost: 3,
    favorites: [],
  },
  {
    name: "Rare finds",
    copies: 1,
    weights: [0, 0, 0, 3, 1, 2, 1, 1, 2, 3],
    hidden: ["A4b", "B4b"],
    boost: 3,
    favorites: [],
  },
];
export function rank(packs: Pack[], counts: Counts, p: Preset) {
  const favorites = new Set(p.favorites);
  const value = (c: Card) =>
    p.weights[c.rarity] * (favorites.has(c.id) ? p.boost : 1);
  return packs
    .filter((pack) => !p.hidden.includes(pack.set))
    .map((pack) => {
      const hits = Array<number>(pack.odds.slotCount).fill(0);
      const targets = [];
      let score = 0,
        expected = 0;
      for (const c of pack.cards) {
        const needed = p.copies - (counts[c.id] || 0),
          weight = value(c);
        if (needed <= 0 || !weight) continue;
        const { rates, tails } = pack.odds.byCard.get(c.id)!;
        for (let i = 0; i < rates.length; i++) hits[i] += rates[i];
        // Sum the tail probabilities up to the remaining copy goal.
        let useful = 0;
        for (let i = 0; i < Math.min(needed, tails.length); i++)
          useful += tails[i];
        const contribution = useful * weight;
        expected += useful;
        score += contribution;
        targets.push({ ...c, contribution, chance: tails[0] });
      }
      targets.sort(
        (a, b) => b.contribution - a.contribution || b.rarity - a.rarity,
      );
      return {
        ...pack,
        targets,
        score,
        expected,
        chance: targetChance(pack.odds, hits),
      };
    })
    .sort((a, b) =>
      Math.abs(b.score - a.score) > 1e-12
        ? b.score - a.score
        : b.chance - a.chance || b.targets.length - a.targets.length,
    );
}
export type Result = ReturnType<typeof rank>[number];

export function normalize(input: Counts, aliases: Map<string, string>) {
  const counts: Counts = {};
  let unknown = 0;
  for (const [key, count] of Object.entries(input)) {
    if (!Number.isSafeInteger(count) || count < 0)
      throw Error("Invalid card quantity.");
    if (!count) continue;
    const id = aliases.get(key.replace(/^PROMO-(?=\d)/, "PROMO-A-"));
    if (!id) {
      unknown++;
      continue;
    }
    counts[id] = (counts[id] || 0) + count;
  }
  return { counts, unknown };
}
