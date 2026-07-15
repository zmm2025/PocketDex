import { SOURCES, slugify } from "../config.mjs";

export const fetchBulbagardenPackFiles = async (http) => {
  const files = [];
  let continuation;
  do {
    const params = new URLSearchParams({
      action: "query",
      generator: "categorymembers",
      gcmtitle: SOURCES.bulbagarden.category,
      gcmtype: "file",
      gcmlimit: "max",
      prop: "imageinfo",
      iiprop: "url|mime|timestamp",
      format: "json",
      origin: "*",
    });
    if (continuation) params.set("gcmcontinue", continuation);
    const payload = await http.json(`${SOURCES.bulbagarden.apiUrl}?${params}`, {
      provider: "bulbagarden",
      cacheKey: `packs-${continuation || "first"}.json`,
    });
    for (const page of Object.values(payload.query?.pages ?? {})) {
      const image = page.imageinfo?.[0];
      if (!image?.url) continue;
      files.push({
        title: page.title.replace(/^File:/, ""),
        url: image.url,
        mime: image.mime,
        timestamp: image.timestamp,
      });
    }
    continuation = payload.continue?.gcmcontinue;
  } while (continuation);
  return files;
};

const words = (value) => slugify(value).split("-").filter(Boolean);

const PROMO_PACK_DESIGNS = {
  A: {
    1: "Pink",
    2: "Green",
    3: "Blue",
    4: "Pink",
    5: "Green",
    6: "Blue",
    7: "Pink",
    8: "Green",
    9: "Ultra Beast",
    10: "Blue",
    11: "Pink",
    12: "Green",
    13: "Blue",
  },
  B: {
    1: "Pink",
    2: "Green",
    3: "Blue",
    4: "Pink",
    5: "Green",
    6: "Blue",
    7: "Pink",
  },
};

export const selectPackArtwork = (files, setId, packName, packCount) => {
  const promoMatch = setId.match(/^PROMO-([AB])$/);
  if (promoMatch) {
    const volume = packName.match(/(?:Series\s+)?Vol\.\s*(\d+)/i)?.[1];
    if (!volume) return undefined;
    const exact = files.find((file) =>
      new RegExp(`^Promo Pack ${promoMatch[1]} Series Vol\\. ${volume}\\.`, "i").test(file.title),
    );
    if (exact) return { ...exact, match: "exact" };

    // Use the verified design for volumes that do not yet have a
    // volume-specific wrapper in Archives.
    const design = PROMO_PACK_DESIGNS[promoMatch[1]]?.[Number(volume)];
    if (design) {
      const generic = files.find((file) =>
        new RegExp(`^TCGP Icon Promo Pack ${promoMatch[1]} ${design}\\.`, "i").test(file.title),
      );
      if (generic) {
        return { ...generic, match: "verified-design", volume: Number(volume), design };
      }
    }
    return undefined;
  }

  const candidates = files.filter(
    (file) =>
      new RegExp(`^${setId.replace("-", "\\-")} Booster(?: |\\.)`, "i").test(file.title) &&
      /\bEN\b/i.test(file.title) &&
      !/\bback\b/i.test(file.title),
  );
  if (candidates.length === 1 || packCount === 1) {
    return candidates[0] ? { ...candidates[0], match: "exact" } : undefined;
  }
  const packWords = words(packName).filter((word) => !["pack", "booster", "mega"].includes(word));
  const selected = (
    candidates.find((file) => packWords.every((word) => words(file.title).includes(word))) ??
    candidates.find((file) => packWords.some((word) => words(file.title).includes(word)))
  );
  return selected ? { ...selected, match: "exact" } : undefined;
};
