import { SOURCES, normalizeSetId } from "../config.mjs";

const endpoint = (file) => `${SOURCES.flibustier.rawBase}/${file}`;

export const fetchFlibustierCatalog = async (http) => {
  const [cards, groupedSets, rarities, repository] = await Promise.all([
    http.json(endpoint("cards.json"), { provider: "flibustier", cacheKey: "cards.json" }),
    http.json(endpoint("sets.json"), { provider: "flibustier", cacheKey: "sets.json" }),
    http.json(endpoint("rarities.json"), { provider: "flibustier", cacheKey: "rarities.json" }),
    http.json("https://api.github.com/repos/flibustier/pokemon-tcg-pocket-database/commits/main", {
      provider: "flibustier",
      cacheKey: "revision.json",
    }),
  ]);
  return {
    cards: cards.map((card) => ({ ...card, set: normalizeSetId(card.set) })),
    sets: Object.values(groupedSets)
      .flat()
      .map((set) => ({ ...set, code: normalizeSetId(set.code) })),
    rarities,
    revision: repository.sha,
  };
};
