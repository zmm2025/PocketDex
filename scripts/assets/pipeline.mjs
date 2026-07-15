import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import {
  CARD_ASSET_ROOT,
  DATA_ROOT,
  SET_ASSET_ROOT,
  SET_DATA_ROOT,
  SOURCES,
  compareSetIds,
  padCardNumber,
} from "./config.mjs";
import { createHttpClient } from "./http.mjs";
import { normalizeCatalog, toGeneratedCard } from "./normalize.mjs";
import { fetchBulbagardenPackFiles, selectPackArtwork } from "./providers/bulbagarden.mjs";
import { fetchFlibustierCatalog } from "./providers/flibustier.mjs";
import { fetchLimitlessCatalog } from "./providers/limitless.mjs";
import { assertValidation, validateCatalog } from "./validate.mjs";

const ensureDir = (dir) => fs.mkdirSync(dir, { recursive: true });
const writeJson = (file, value) => {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
};
const readJson = (file, fallback) =>
  fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : fallback;

const removeStaleSetOutputs = (validSetIds, { dataOnly, assetsOnly }) => {
  if (!assetsOnly && fs.existsSync(SET_DATA_ROOT)) {
    for (const file of fs.readdirSync(SET_DATA_ROOT)) {
      if (!file.endsWith(".json")) continue;
      if (!validSetIds.has(path.basename(file, ".json"))) {
        fs.rmSync(path.join(SET_DATA_ROOT, file), { force: true });
      }
    }
  }
  if (!dataOnly && fs.existsSync(SET_ASSET_ROOT)) {
    for (const entry of fs.readdirSync(SET_ASSET_ROOT, { withFileTypes: true })) {
      if (entry.isDirectory() && !validSetIds.has(entry.name)) {
        fs.rmSync(path.join(SET_ASSET_ROOT, entry.name), { recursive: true, force: true });
      }
    }
  }
  if (!dataOnly && fs.existsSync(CARD_ASSET_ROOT)) {
    for (const entry of fs.readdirSync(CARD_ASSET_ROOT, { withFileTypes: true })) {
      if (entry.isDirectory() && !validSetIds.has(entry.name)) {
        fs.rmSync(path.join(CARD_ASSET_ROOT, entry.name), { recursive: true, force: true });
      }
    }
  }
};

const buildBoosterPayload = (catalog) => {
  const setPacks = Object.fromEntries(catalog.sets.map((set) => [set.id, set.packs]));
  const cardPacks = {};
  for (const card of catalog.cards) {
    if (card.boosterPacks?.length) cardPacks[card.id] = card.boosterPacks;
  }
  return { setPacks, cardPacks };
};

const downloadImage = async (http, sourceUrl, destination, format, fallbackUrl) => {
  let buffer;
  try {
    buffer = await http.buffer(sourceUrl, {
      provider: "binary",
      cacheKey: new URL(sourceUrl).pathname,
    });
  } catch (error) {
    if (!fallbackUrl || fallbackUrl === sourceUrl) throw error;
    console.warn(`Warning: using fallback image for ${path.basename(destination)} (${sourceUrl})`);
    buffer = await http.buffer(fallbackUrl, {
      provider: "binary",
      cacheKey: new URL(fallbackUrl).pathname,
    });
  }
  ensureDir(path.dirname(destination));
  const temporary = `${destination}.partial`;
  fs.rmSync(temporary, { force: true });
  const image = sharp(buffer, { failOn: "error" });
  if (format === "jpg") await image.jpeg({ quality: 88, mozjpeg: true }).toFile(temporary);
  else await image.png({ compressionLevel: 9 }).toFile(temporary);
  fs.rmSync(destination, { force: true });
  fs.renameSync(temporary, destination);
};

const writeDataOutputs = (catalog, sourceManifest, { partial = false } = {}) => {
  const generatedAt = sourceManifest.generatedAt;
  for (const set of catalog.sets) {
    writeJson(path.join(SET_DATA_ROOT, `${set.id}.json`), {
      set: set.id,
      cards: catalog.cards.filter((card) => card.set === set.id).map(toGeneratedCard),
    });
  }
  const indexPath = path.join(DATA_ROOT, "index.json");
  const existingIndex = partial ? readJson(indexPath, { sets: [] }) : { sets: [] };
  const refreshedSetIds = new Set(catalog.sets.map((set) => set.id));
  const normalizedSets = catalog.sets.map(({
    logoUrl: _logoUrl,
    pageUrl: _pageUrl,
    sourceTotalCards: _sourceTotalCards,
    supplementalSourceFound: _supplementalSourceFound,
    ...set
  }) => set);
  const mergedSets = [
    ...(existingIndex.sets ?? []).filter((set) => !refreshedSetIds.has(set.id)),
    ...normalizedSets,
  ].sort((a, b) => compareSetIds(a.id, b.id));
  writeJson(indexPath, {
    generatedAt,
    source: sourceManifest.providers,
    sets: mergedSets,
  });
  const boosterPath = path.join(DATA_ROOT, "booster-packs.json");
  const refreshedBooster = buildBoosterPayload(catalog);
  const existingBooster = partial
    ? readJson(boosterPath, { setPacks: {}, cardPacks: {} })
    : { setPacks: {}, cardPacks: {} };
  const retainedCardPacks = Object.fromEntries(
    Object.entries(existingBooster.cardPacks ?? {}).filter(
      ([cardId]) => ![...refreshedSetIds].some((setId) => cardId.startsWith(`${setId}-`)),
    ),
  );
  writeJson(boosterPath, {
    setPacks: { ...(existingBooster.setPacks ?? {}), ...refreshedBooster.setPacks },
    cardPacks: { ...retainedCardPacks, ...refreshedBooster.cardPacks },
    generatedAt,
    source: {
      cardPacks: SOURCES.flibustier.repository,
      setPacks: SOURCES.flibustier.repository,
    },
  });
  writeJson(path.join(DATA_ROOT, "source-manifest.json"), sourceManifest);
};

const resolvePackSources = (catalog, bulbagardenFiles) => {
  const sources = new Map();
  const errors = [];
  const warnings = [];
  for (const set of catalog.sets) {
    for (const pack of set.packs) {
      const key = `${set.id}/${pack.id}`;
      const source = selectPackArtwork(bulbagardenFiles, set.id, pack.name, set.packs.length);
      if (!source) errors.push(`No Bulbagarden pack artwork matched ${set.id} / ${pack.name}`);
      else {
        sources.set(key, source);
        if (source.match !== "exact") {
          warnings.push(`${set.id} / ${pack.name} uses Bulbagarden's generic ${source.title}`);
        }
      }
    }
  }
  return { sources, errors, warnings };
};

const pruneStaleCardImages = (expected) => {
  if (!fs.existsSync(CARD_ASSET_ROOT)) return;
  for (const setEntry of fs.readdirSync(CARD_ASSET_ROOT, { withFileTypes: true })) {
    if (!setEntry.isDirectory()) continue;
    const setDir = path.join(CARD_ASSET_ROOT, setEntry.name);
    for (const file of fs.readdirSync(setDir)) {
      const absolute = path.join(setDir, file);
      if (file.endsWith(".jpg") && !expected.has(absolute)) fs.rmSync(absolute, { force: true });
    }
  }
};

const writeAssetOutputs = async (http, catalog, packSources, { forceCards = false, prune = false } = {}) => {
  const canonicalCards = catalog.cards.filter((card) => card.isCanonicalArt);
  const expectedCardImages = new Set();
  let done = 0;
  for (const card of canonicalCards) {
    const destination = path.join(CARD_ASSET_ROOT, card.artSourceSet, `${padCardNumber(card.artSourceNumber)}.jpg`);
    expectedCardImages.add(destination);
    if (forceCards || !fs.existsSync(destination)) {
      await downloadImage(
        http,
        card.sourceImageUrl,
        destination,
        "jpg",
        card.sourceImageFallbackUrl,
      );
    }
    done += 1;
    process.stdout.write(`\rCard images: ${done}/${canonicalCards.length}`);
  }
  if (canonicalCards.length) process.stdout.write("\n");
  if (prune) pruneStaleCardImages(expectedCardImages);

  for (const set of catalog.sets) {
    const setDir = path.join(SET_ASSET_ROOT, set.id);
    await downloadImage(http, set.logoUrl, path.join(setDir, "logo.png"), "png");
    for (const pack of set.packs) {
      const source = packSources.get(`${set.id}/${pack.id}`);
      await downloadImage(http, source.url, path.join(setDir, `pack_${pack.id}.png`), "png");
    }
  }
};

export const runPipeline = async (options = {}) => {
  const http = createHttpClient({ keepCache: options.keepCache });
  const selectedSetIds = options.setIds?.length ? new Set(options.setIds) : undefined;
  const [limitless, flibustier] = await Promise.all([
    fetchLimitlessCatalog(http, {
      selectedSetIds,
      limitCardsPerSet: options.limitCardsPerSet,
    }),
    fetchFlibustierCatalog(http),
  ]);
  const catalog = normalizeCatalog({ limitless, flibustier });
  assertValidation(
    validateCatalog(catalog, { limited: Boolean(options.limitCardsPerSet) }),
    "Source catalog validation",
  );

  const bulbagardenFiles = options.dataOnly ? [] : await fetchBulbagardenPackFiles(http);
  const packResolution = options.dataOnly
    ? { sources: new Map(), errors: [], warnings: [] }
    : resolvePackSources(catalog, bulbagardenFiles);
  assertValidation(packResolution, "Pack artwork validation");
  const generatedAt = new Date().toISOString();
  const sourceManifest = {
    generatedAt,
    providers: {
      cards: { name: SOURCES.limitless.name, url: SOURCES.limitless.setsUrl, fetchedAt: generatedAt },
      supplementalData: {
        name: SOURCES.flibustier.name,
        url: SOURCES.flibustier.repository,
        revision: flibustier.revision,
      },
      packArtwork: { name: SOURCES.bulbagarden.name, category: SOURCES.bulbagarden.category },
    },
    assetGroups: {
      cardImages: "Limitless card detail pages (original data-src with displayed src fallback)",
      setLogos: "Limitless set catalog images",
      packArtwork: "Bulbagarden Archives Pocket pack category",
      rarityAndTypeIcons: "Repository-maintained UI assets; not refreshed by this pipeline",
    },
    scope: selectedSetIds ? { type: "partial", sets: [...selectedSetIds] } : { type: "full" },
  };

  if (options.dryRun) {
    return {
      dryRun: true,
      sets: catalog.sets.length,
      cards: catalog.cards.length,
      canonicalImages: catalog.cards.filter((card) => card.isCanonicalArt).length,
      bulbagardenFiles: bulbagardenFiles.length,
      genericPackImages: packResolution.warnings.length,
    };
  }

  const fullRefresh = !selectedSetIds && !options.limitCardsPerSet;
  if (fullRefresh) {
    removeStaleSetOutputs(new Set(catalog.sets.map((set) => set.id)), options);
  }
  if (!options.assetsOnly) writeDataOutputs(catalog, sourceManifest, { partial: Boolean(selectedSetIds) });
  if (!options.dataOnly) {
    await writeAssetOutputs(http, catalog, packResolution.sources, {
      ...options,
      prune: fullRefresh,
    });
  }
  return {
    dryRun: false,
    sets: catalog.sets.length,
    cards: catalog.cards.length,
    canonicalImages: catalog.cards.filter((card) => card.isCanonicalArt).length,
  };
};
