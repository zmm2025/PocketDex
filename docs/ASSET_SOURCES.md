# Data and asset sources

PocketDex downloads data and images during development and saves them under `assets/`. The website reads only these saved files.

## Data source map

### Sets

| Data | Main source | Backup or processing |
|---|---|---|
| Set ID | [Limitless set list](https://pocket.limitlesstcg.com/cards) | `P-A` and `P-B` become `PROMO-A` and `PROMO-B` |
| English set name | Limitless set list | flibustier `sets.json` if missing |
| Release date | Limitless set list | flibustier `sets.json` if missing |
| Card count | Number of parsed Limitless cards | Checked against the Limitless listed count; flibustier set counts are not used |
| Set order | Limitless set IDs | Sorted naturally; promo sets are placed last |
| Set slug | Set name | Lowercase URL-safe value generated locally |
| Pack names | flibustier `sets.json` | Duplicates removed and names converted to URL-safe IDs |

### Cards

| Data | Main source | Backup or processing |
|---|---|---|
| Set, number, and name | [Limitless card page](https://pocket.limitlesstcg.com/cards) | Set IDs and card numbers are normalized locally |
| Card kind | Limitless card type | Converted to Pokémon, Item, Supporter, or Pokémon Tool |
| Pokémon stage, HP, and energy type | Limitless title and type sections | Type aliases such as Electric/Lightning and Dark/Darkness are normalized |
| Attacks, energy costs, damage, and effects | Limitless attack sections | Energy symbols are converted to named energy types |
| Abilities | Limitless ability sections | Empty abilities are removed |
| Weakness and retreat cost | Limitless weakness/retreat section | Retreat values become Colorless energy costs |
| Trainer rules or Pokémon flavor text | Limitless card text | Trainer rules are used when no flavor text applies |
| Illustrator | Limitless artist section | None |
| `ex` status | Limitless card name | Derived as non-ex, ex, or mega-ex |
| Rarity code | flibustier `cards.json` | Limitless symbol can be parsed as a fallback, but a missing flibustier card fails validation |
| Rarity name and icon ID | flibustier rarity code | Converted through the local rarity map |
| Crafting cost | flibustier `rarities.json` | Looked up by rarity code |
| Pack membership | flibustier `cards.json` | Limitless card-page pack name if flibustier has no pack list |
| Exact duplicate artwork | flibustier source image filename | Cards with the same filename share one local image; a missing filename fails validation |
| Related printings | Limitless printing links | Used while importing; not written to the app JSON |

### Images and update records

| Asset or record | Main source | Backup or processing |
|---|---|---|
| Card image | Original image URL on each Limitless card page | Falls back to the smaller Limitless image when the original is unavailable; saved as JPEG |
| Set logo | Image URL in the Limitless set list | Saved as PNG |
| Regular pack image | [Bulbagarden Archives pack category](https://archives.bulbagarden.net/wiki/Category:Pok%C3%A9mon_TCG_Pocket_packs) | Must match the set and English pack name; no match fails validation |
| Promo pack image | Bulbagarden Archives volume-specific image | Falls back to Bulbagarden's generic icon using the verified volume map below |
| Update time and source list | Generated locally | Written to `source-manifest.json` |
| flibustier revision | [GitHub commits API](https://github.com/flibustier/pokemon-tcg-pocket-database/commits/main) | Current commit SHA written to `source-manifest.json` |

Only flibustier's `cards.json`, `sets.json`, and `rarities.json` files are used. `cards.extra.json` is not used.

### Promo pack fallback designs

Exact volume-specific Bulbagarden images are always preferred. This map is used only when an exact image is unavailable.

| Series | Volumes |
|---|---|
| PROMO-A | 1 Pink, 2 Green, 3 Blue, 4 Pink, 5 Green, 6 Blue, 7 Pink, 8 Green, 9 special red/Ultra Beast, 10 Blue, 11 Pink, 12 Green, 13 Blue |
| PROMO-B | 1 Pink, 2 Green, 3 Blue, 4 Pink, 5 Green, 6 Blue, 7 Pink |

## Pipeline

1. **Choose scope.** The command selects a full update, data only, images only, a dry run, or selected sets.

2. **Download source pages.** Limitless HTML and flibustier JSON are downloaded together. Responses may be cached for the current run.

3. **Parse Limitless.** The set list, set card links, and every selected card page are read with Cheerio.

4. **Read flibustier.** `cards.json`, `sets.json`, `rarities.json`, and the current Git commit are loaded.

5. **Match records.** Limitless and flibustier cards are joined by normalized set ID and card number. Sets are joined by normalized set ID.

6. **Normalize fields.** Names, IDs, types, energy, rarity, pack IDs, crafting costs, and slugs are converted to the app's formats.

7. **Group duplicate art.** flibustier image filenames identify exact duplicates. The earliest non-promo printing becomes the saved image.

8. **Check card data.** IDs, Limitless card counts, source matches, rarity, rules, image URLs, and duplicate-art links are checked. Missing or mismatched card data stops the update.

9. **Match pack images.** Bulbagarden's file list is matched to every pack. Exact images are preferred; otherwise the verified PROMO-A/PROMO-B design map selects a generic icon.

10. **Stop for dry run.** `assets-dry` reports counts and warnings here without changing saved files.

11. **Write JSON.** Full updates replace generated data. Selected-set updates merge those sets into the existing index and pack data.

12. **Write images.** Sharp converts images to JPEG or PNG. Each image is written to a temporary file before replacing the old file.

13. **Remove old files.** Full updates remove deleted set folders, deleted set JSON, and unused canonical card images. Selected-set updates do not remove unrelated files.

14. **Clear cache.** Temporary downloaded responses are removed unless cache retention was requested.

## Generated files

| File | Contents | Used by |
|---|---|---|
| `assets/data/index.json` | Set list and pack names | `services/db.ts` |
| `assets/data/sets/{SET_ID}.json` | Card details | `services/db.ts` |
| `assets/data/booster-packs.json` | Set and card pack membership | `src/App.tsx` |
| `assets/data/source-manifest.json` | Sources, update time, and flibustier revision | Maintenance |
| `assets/cards/{SET_ID}/{NNN}.jpg` | Card images | `services/db.ts` |
| `assets/sets/{SET_ID}/logo.png` | Set logos | `services/db.ts` |
| `assets/sets/{SET_ID}/pack_{PACK_ID}.png` | Pack images | `services/db.ts` |

Duplicate printings point to their shared image through `artGroupId`, `artSourceSet`, and `artSourceNumber`.

## Files not downloaded by the pipeline

| Files | Maintenance |
|---|---|
| `assets/ui/icons/type/*` | Updated manually |
| `assets/ui/icons/rarity/*` | Updated manually |
| `favicon.png` | Updated manually |
| `assets/preview.png` | Updated manually |

## Commands

```sh
npm run assets         # Update everything
npm run assets-dry     # Download and check without saving
npm run assets-data    # Update JSON only
npm run assets-images  # Update images only
npm run assets-check   # Check saved files without using the network
npm run assets-test    # Run parser and data tests
```

Use `node scripts/download-assets.mjs --help` for selected sets and other less-common options.

Pokémon images belong to their respective copyright holders.
