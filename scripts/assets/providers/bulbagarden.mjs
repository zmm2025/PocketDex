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

export const selectPackArtwork = (files, setId, packName, packCount) => {
  const promoMatch = setId.match(/^PROMO-([AB])$/);
  if (promoMatch) {
    const volume = packName.match(/(?:Series\s+)?Vol\.\s*(\d+)/i)?.[1];
    if (!volume) return undefined;
    const exact = files.find((file) =>
      new RegExp(`^Promo Pack ${promoMatch[1]} Series Vol\\. ${volume}\\.`, "i").test(file.title),
    );
    if (exact) return { ...exact, match: "exact" };

    // Archives has generic color icons for some Series B volumes before a
    // volume-specific wrapper is uploaded. The wrapper colors repeat in order.
    if (promoMatch[1] === "B") {
      const colors = ["Pink", "Blue", "Green"];
      const color = colors[(Number(volume) - 1) % colors.length];
      const generic = files.find((file) =>
        new RegExp(`^TCGP Icon Promo Pack B ${color}\\.`, "i").test(file.title),
      );
      if (generic) return { ...generic, match: "generic-color", volume: Number(volume) };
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
