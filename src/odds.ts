import snapshot from "./offerings.json" with { type: "json" };
import type { Card } from "./rank.ts";

type Table = {
  variants: [string, number, number, number[]][];
  slots: [number, number, number[]][][];
};
export const checkedPrints: Record<string, number[]> = snapshot.verified;
export const rateSource = snapshot.source;
export const rateLicense = snapshot.license;
const tables = snapshot.tables as unknown as Record<string, Table>;

export function hasOdds(id: string) {
  return Object.prototype.hasOwnProperty.call(tables, id);
}
export function compileOdds(id: string, cards: Card[], table = tables[id]) {
  if (!table) throw Error("Missing offering rates for " + id);
  const slots = table.slots.map((groups) => {
    const total = groups.reduce(
      (sum, [n, d, ids]) => sum + (n / d) * ids.length,
      0,
    );
    // Remove only the rounding drift validated by the importer.
    const rates = new Map<number, number>();
    for (const [n, d, ids] of groups)
      for (const num of ids) rates.set(num, n / d / total);
    return rates;
  });
  const variants = table.variants.map(([kind, n, d, indices]) => ({
    kind,
    probability: n / d,
    indices,
  }));
  const byCard = new Map<string, { rates: number[]; tails: number[] }>();
  for (const c of cards) {
    const num = Number(c.print.slice(-3));
    const rates = slots.map((slot) => slot.get(num) ?? 0);
    // tails[k] = P(at least k+1 copies). Condition on pack type before combining slots.
    const tails = Array<number>(6).fill(0);
    for (const { probability, indices } of variants) {
      const conditional = Array<number>(indices.length + 1).fill(0);
      conditional[0] = 1;
      for (const index of indices) {
        const p = rates[index];
        for (let k = indices.length; k > 0; k--)
          conditional[k] += p * (conditional[k - 1] - conditional[k]);
      }
      for (let k = 1; k < conditional.length; k++)
        tails[k - 1] += probability * conditional[k];
    }
    byCard.set(c.id, { rates, tails });
  }
  return { variants, byCard, slotCount: slots.length };
}
export type Odds = ReturnType<typeof compileOdds>;

export function targetChance(odds: Odds, hits: number[]) {
  let chance = 0;
  for (const { probability, indices } of odds.variants) {
    let miss = 1;
    for (const index of indices) miss *= 1 - Math.min(1, hits[index]);
    chance += probability * (1 - miss);
  }
  return Math.min(1, chance);
}

export function percent(p: number) {
  if (!p) return "0%";
  if (p >= 1 - 1e-14) return "100%";
  if (p >= 0.99995) return ">99.99%";
  if (p < 0.00001) return "<0.001%";
  return (100 * p).toFixed(p < 0.01 ? 3 : 2) + "%";
}
export function points(score: number) {
  return score === 0 ? "0" : score < 0.001 ? "<0.001" : score.toFixed(3);
}
