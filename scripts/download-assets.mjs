#!/usr/bin/env node
/**
 * PocketDex data and asset synchronization entry point.
 *
 * Provider ownership:
 * - Limitless: card rules, relationships, card images, set catalog/logos.
 * - pokemon-tcg-pocket-database: rarity, crafting cost, packs, art identity.
 * - Bulbagarden Archives: booster and promo pack artwork.
 *
 * See docs/ASSET_SOURCES.md for source and output details.
 */
import { clearHttpCache } from "./assets/http.mjs";
import { runPipeline } from "./assets/pipeline.mjs";
import { assertValidation, validateExistingOutputs } from "./assets/validate.mjs";

const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const valueAfter = (flag) => {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
};

if (has("--help")) {
  console.log(`Common commands:
  npm run assets
  npm run assets-dry
  npm run assets-data
  npm run assets-images
  npm run assets-check
  npm run assets-test

Advanced usage: node scripts/download-assets.mjs [options]

Options:
  --data-only                  Refresh JSON but do not download images
  --assets-only                Refresh images but do not write JSON
  --set A1,A1a                 Restrict the refresh to selected sets
  --limit-cards-per-set N      Process first N cards (requires --dry-run)
  --force-cards                Re-download card images that already exist
  --keep-cache                 Reuse and retain provider response cache
  --dry-run                    Fetch, normalize, and validate without writing outputs
  --validate-existing          Validate current generated files without network access
  --help                       Show this help
`);
  process.exit(0);
}

if (has("--data-only") && has("--assets-only")) {
  throw new Error("--data-only and --assets-only cannot be combined");
}

if (has("--validate-existing")) {
  const result = validateExistingOutputs();
  assertValidation(result, "Existing output validation");
  console.log(`Existing outputs are structurally valid (${result.warnings.length} warning(s)).`);
  process.exit(0);
}

const limitValue = valueAfter("--limit-cards-per-set");
const limitCardsPerSet = limitValue ? Number.parseInt(limitValue, 10) : 0;
if (limitValue && (!Number.isFinite(limitCardsPerSet) || limitCardsPerSet <= 0)) {
  throw new Error("--limit-cards-per-set requires a positive integer");
}
if (limitCardsPerSet && !has("--dry-run")) {
  throw new Error("--limit-cards-per-set requires --dry-run so partial card data cannot be written");
}

const setValue = valueAfter("--set");
const options = {
  dataOnly: has("--data-only"),
  assetsOnly: has("--assets-only"),
  forceCards: has("--force-cards"),
  keepCache: has("--keep-cache"),
  dryRun: has("--dry-run"),
  limitCardsPerSet,
  setIds: setValue ? setValue.split(",").map((value) => value.trim()).filter(Boolean) : undefined,
};

try {
  const result = await runPipeline(options);
  console.log(
    `${result.dryRun ? "Dry run" : "Refresh"} complete: ${result.sets} sets, ${result.cards} cards, ${result.canonicalImages} canonical card images.`,
  );
} finally {
  if (!options.keepCache) clearHttpCache();
}
