import { compareSetIds, padCardNumber, slugify } from "./config.mjs";

const RARITY_MAP = {
  C: { raritySymbol: "diamond1", rarityLabel: "Common" },
  U: { raritySymbol: "diamond2", rarityLabel: "Uncommon" },
  R: { raritySymbol: "diamond3", rarityLabel: "Rare" },
  RR: { raritySymbol: "diamond4", rarityLabel: "Double Rare" },
  AR: { raritySymbol: "star1", rarityLabel: "Art Rare" },
  SR: { raritySymbol: "star2", rarityLabel: "Super Rare" },
  SAR: { raritySymbol: "star2", rarityLabel: "Special Art Rare" },
  IM: { raritySymbol: "star3", rarityLabel: "Immersive Rare" },
  UR: { raritySymbol: "crown", rarityLabel: "Crown Rare" },
  S: { raritySymbol: "shiny1", rarityLabel: "Shiny Rare" },
  SSR: { raritySymbol: "shiny2", rarityLabel: "Double Shiny Rare" },
  P: { rarityLabel: "Promo" },
};

const fallbackLabelBySymbol = {
  diamond1: "Common",
  diamond2: "Uncommon",
  diamond3: "Rare",
  diamond4: "Double Rare",
  star1: "Art Rare",
  star2: "Super Rare",
  star3: "Immersive Rare",
  shiny1: "Shiny Rare",
  shiny2: "Double Shiny Rare",
  crown: "Crown Rare",
};

const keyFor = (set, number) => `${set}-${Number(number)}`;

export const normalizeCatalog = ({ limitless, flibustier }) => {
  const flibCardById = new Map(
    flibustier.cards.map((card) => [keyFor(card.set, card.number), card]),
  );
  const flibSetById = new Map(flibustier.sets.map((set) => [set.code, set]));
  const canonicalSetOrder = [...limitless.sets].sort((a, b) => {
    const promoA = a.id.startsWith("PROMO");
    const promoB = b.id.startsWith("PROMO");
    if (promoA !== promoB) return promoA ? 1 : -1;
    return (a.releaseDate ?? "").localeCompare(b.releaseDate ?? "") || compareSetIds(a.id, b.id);
  });
  const orderBySet = new Map(canonicalSetOrder.map((set, index) => [set.id, index]));

  const preliminary = limitless.cards.map((card) => {
    const supplemental = flibCardById.get(keyFor(card.set, card.number));
    const rarityCode = supplemental?.rarity ?? (card.set.startsWith("PROMO") ? "P" : undefined);
    const rarity = RARITY_MAP[rarityCode] ?? {
      raritySymbol: card.limitlessRaritySymbol,
      rarityLabel: fallbackLabelBySymbol[card.limitlessRaritySymbol],
    };
    const packNames = supplemental?.packs?.length
      ? supplemental.packs
      : card.boosterPacks?.map((pack) => pack);
    return {
      ...card,
      ...rarity,
      supplementalSourceFound: Boolean(supplemental),
      rarityCode,
      costToCraft: rarityCode ? flibustier.rarities[rarityCode]?.points : undefined,
      boosterPacks: (packNames ?? []).map(slugify),
      sourceImageId: supplemental?.image,
      sourceImageUrl: card.imageUrl,
      sourceImageFallbackUrl: card.imageFallbackUrl,
    };
  });

  const cardsByArt = new Map();
  for (const card of preliminary) {
    const artKey = card.sourceImageId || `limitless:${card.id}`;
    const group = cardsByArt.get(artKey) ?? [];
    group.push(card);
    cardsByArt.set(artKey, group);
  }

  const canonicalByArt = new Map();
  for (const [artKey, group] of cardsByArt) {
    group.sort((a, b) => {
      const setDiff = (orderBySet.get(a.set) ?? 9999) - (orderBySet.get(b.set) ?? 9999);
      return setDiff || a.number - b.number;
    });
    canonicalByArt.set(artKey, group[0]);
  }

  const cards = preliminary.map((card) => {
    const artKey = card.sourceImageId || `limitless:${card.id}`;
    const canonical = canonicalByArt.get(artKey);
    const artGroupId = `${canonical.set}-${padCardNumber(canonical.number)}`;
    return {
      ...card,
      artGroupId,
      artSourceSet: canonical.set,
      artSourceNumber: canonical.number,
      isCanonicalArt: canonical.id === card.id,
    };
  });

  const cardsBySet = new Map();
  for (const card of cards) {
    const group = cardsBySet.get(card.set) ?? [];
    group.push(card);
    cardsBySet.set(card.set, group);
  }
  const sets = limitless.sets.map((set) => {
    const supplemental = flibSetById.get(set.id);
    const packs = (supplemental?.packs ?? [])
      .map((name) => ({ id: slugify(name), name }))
      .filter((pack, index, array) => array.findIndex((other) => other.id === pack.id) === index);
    return {
      id: set.id,
      name: set.name || supplemental?.name?.en,
      releaseDate: set.releaseDate || supplemental?.releaseDate,
      totalCards: cardsBySet.get(set.id)?.length ?? set.totalCards,
      sourceTotalCards: set.totalCards,
      supplementalSourceFound: Boolean(supplemental),
      logoUrl: set.logoUrl,
      pageUrl: set.pageUrl,
      packs,
      slug: slugify(set.name || supplemental?.name?.en),
    };
  });

  sets.sort((a, b) => compareSetIds(a.id, b.id));
  return { sets, cards };
};

export const toGeneratedCard = (card) => {
  const {
    id: _id,
    imageUrl: _imageUrl,
    sourceImageUrl: _sourceImageUrl,
    sourceImageFallbackUrl: _sourceImageFallbackUrl,
    imageFallbackUrl: _imageFallbackUrl,
    sourceImageId: _sourceImageId,
    limitlessRaritySymbol: _limitlessRaritySymbol,
    relatedPrintings: _relatedPrintings,
    rarityCode: _rarityCode,
    supplementalSourceFound: _supplementalSourceFound,
    ...generated
  } = card;
  return generated;
};
