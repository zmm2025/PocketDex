import fs from "node:fs";
import path from "node:path";
import {
  CARD_ASSET_ROOT,
  DATA_ROOT,
  SET_ASSET_ROOT,
  padCardNumber,
} from "./config.mjs";

export const validateCatalog = ({ sets, cards }, { limited = false } = {}) => {
  const errors = [];
  const warnings = [];
  const setIds = new Set();
  const cardIds = new Set();
  const cardsBySet = new Map();
  for (const card of cards) {
    const group = cardsBySet.get(card.set) ?? [];
    group.push(card);
    cardsBySet.set(card.set, group);
  }

  for (const set of sets) {
    if (!set.id || !set.name) errors.push(`Set is missing identity: ${JSON.stringify(set)}`);
    if (setIds.has(set.id)) errors.push(`Duplicate set id: ${set.id}`);
    setIds.add(set.id);
    const actual = cardsBySet.get(set.id)?.length ?? 0;
    if (!limited && actual !== set.sourceTotalCards) {
      errors.push(`${set.id} has ${actual} parsed cards; Limitless advertises ${set.sourceTotalCards}`);
    }
    if (!set.logoUrl) errors.push(`${set.id} is missing a Limitless set-logo URL`);
    if (!set.supplementalSourceFound) {
      errors.push(`${set.id} is missing from pokemon-tcg-pocket-database`);
    }
    if (!limited && set.supplementalTotalCards !== set.sourceTotalCards) {
      warnings.push(
        `${set.id} count disagrees across providers: Limitless ${set.sourceTotalCards}, pokemon-tcg-pocket-database ${set.supplementalTotalCards}`,
      );
    }
  }

  for (const card of cards) {
    if (cardIds.has(card.id)) errors.push(`Duplicate card id: ${card.id}`);
    cardIds.add(card.id);
    if (!setIds.has(card.set)) errors.push(`${card.id} references unknown set ${card.set}`);
    if (!card.name) errors.push(`${card.id} is missing a name`);
    if (!card.rarityLabel) errors.push(`${card.id} is missing an authoritative rarity`);
    if (!card.supplementalSourceFound) {
      errors.push(`${card.id} is missing from pokemon-tcg-pocket-database`);
    }
    if (!card.sourceImageId) {
      errors.push(`${card.id} is missing pokemon-tcg-pocket-database art identity`);
    }
    if (!card.sourceImageUrl) errors.push(`${card.id} is missing a card image URL`);
    if (!card.artGroupId || !card.artSourceSet || !card.artSourceNumber) {
      errors.push(`${card.id} is missing canonical-art metadata`);
    }
    if (card.type === "pokemon") {
      if (!card.hp) errors.push(`${card.id} is a Pokémon without HP`);
      if (!card.stage) errors.push(`${card.id} is a Pokémon without a stage`);
      if (!card.energyType) warnings.push(`${card.id} is a Pokémon without an energy type`);
    } else if (!card.description) {
      errors.push(`${card.id} is a Trainer card without rules text`);
    }
  }
  return { errors, warnings };
};

export const validateExistingOutputs = () => {
  const errors = [];
  const warnings = [];
  const indexPath = path.join(DATA_ROOT, "index.json");
  if (!fs.existsSync(indexPath)) return { errors: [`Missing ${indexPath}`], warnings };
  const index = JSON.parse(fs.readFileSync(indexPath, "utf8"));
  for (const set of index.sets ?? []) {
    const setDataPath = path.join(DATA_ROOT, "sets", `${set.id}.json`);
    if (!fs.existsSync(setDataPath)) {
      errors.push(`Missing set data: ${setDataPath}`);
      continue;
    }
    const payload = JSON.parse(fs.readFileSync(setDataPath, "utf8"));
    for (const card of payload.cards ?? []) {
      const sourceSet = card.artSourceSet ?? card.set;
      const sourceNumber = card.artSourceNumber ?? card.number;
      const imagePath = path.join(CARD_ASSET_ROOT, sourceSet, `${padCardNumber(sourceNumber)}.jpg`);
      if (!fs.existsSync(imagePath)) errors.push(`Missing card image for ${card.set}-${card.number}: ${imagePath}`);
    }
    const logoPath = path.join(SET_ASSET_ROOT, set.id, "logo.png");
    if (!fs.existsSync(logoPath)) errors.push(`Missing set logo: ${logoPath}`);
    for (const pack of set.packs ?? []) {
      const packPath = path.join(SET_ASSET_ROOT, set.id, `pack_${pack.id}.png`);
      if (!fs.existsSync(packPath)) warnings.push(`Missing pack art: ${packPath}`);
    }
  }
  return { errors, warnings };
};

export const assertValidation = (result, label) => {
  for (const warning of result.warnings) console.warn(`Warning: ${warning}`);
  if (result.errors.length) {
    throw new Error(`${label} failed:\n- ${result.errors.join("\n- ")}`);
  }
};
