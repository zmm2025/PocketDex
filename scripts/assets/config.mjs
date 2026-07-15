import path from "node:path";

export const ROOT = process.cwd();
export const ASSETS_ROOT = path.join(ROOT, "assets");
export const DATA_ROOT = path.join(ASSETS_ROOT, "data");
export const SET_DATA_ROOT = path.join(DATA_ROOT, "sets");
export const CARD_ASSET_ROOT = path.join(ASSETS_ROOT, "cards");
export const SET_ASSET_ROOT = path.join(ASSETS_ROOT, "sets");
export const CACHE_ROOT = path.join(ROOT, ".cache", "pocketdex-assets");

export const SOURCES = Object.freeze({
  limitless: {
    id: "limitless",
    name: "Limitless TCG Pocket Database",
    baseUrl: "https://pocket.limitlesstcg.com",
    setsUrl: "https://pocket.limitlesstcg.com/cards",
    role: "Card rules, set catalog, printing relationships, card images, and set logos",
  },
  flibustier: {
    id: "flibustier",
    name: "pokemon-tcg-pocket-database",
    repository: "https://github.com/flibustier/pokemon-tcg-pocket-database",
    rawBase:
      "https://raw.githubusercontent.com/flibustier/pokemon-tcg-pocket-database/main/dist",
    role: "Rarity, crafting cost, pack membership, source image identity, and catalog cross-checks",
  },
  bulbagarden: {
    id: "bulbagarden",
    name: "Bulbagarden Archives",
    apiUrl: "https://archives.bulbagarden.net/w/api.php",
    category: "Category:Pokémon TCG Pocket packs",
    role: "Booster-pack and promo-pack artwork",
  },
});

export const USER_AGENT =
  "PocketDex asset pipeline/2.0 (+https://github.com/zmm2025/pocketdex)";

export const CARD_EXTENSION = "jpg";
export const SET_ASSET_EXTENSION = "png";

export const normalizeSetId = (value) => {
  if (value === "P-A") return "PROMO-A";
  if (value === "P-B") return "PROMO-B";
  return value;
};

export const toLimitlessSetId = (value) => {
  if (value === "PROMO-A") return "P-A";
  if (value === "PROMO-B") return "P-B";
  return value;
};

export const padCardNumber = (value) => String(value).padStart(3, "0");

export const slugify = (value) =>
  String(value)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export const compareSetIds = (a, b) => {
  const promoA = a.startsWith("PROMO");
  const promoB = b.startsWith("PROMO");
  if (promoA !== promoB) return promoA ? 1 : -1;
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
};
