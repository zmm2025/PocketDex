import * as cheerio from "cheerio";
import {
  SOURCES,
  normalizeSetId,
  padCardNumber,
  slugify,
  toLimitlessSetId,
} from "../config.mjs";

const clean = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

const ENERGY_SYMBOLS = {
  G: "Grass",
  R: "Fire",
  W: "Water",
  L: "Lightning",
  P: "Psychic",
  F: "Fighting",
  D: "Darkness",
  M: "Metal",
  Y: "Colorless",
  C: "Colorless",
};

const ENERGY_NAMES = new Map(
  Object.values(ENERGY_SYMBOLS).map((name) => [name.toLowerCase(), name]),
);
ENERGY_NAMES.set("electric", "Lightning");
ENERGY_NAMES.set("dark", "Darkness");
ENERGY_NAMES.set("dragon", "Dragon");

const parseLimitlessDate = (value) => {
  const parsed = new Date(`${clean(value)} UTC`);
  return Number.isNaN(parsed.valueOf()) ? undefined : parsed.toISOString().slice(0, 10);
};

export const parseSetsPage = (html) => {
  const $ = cheerio.load(html);
  const sets = [];
  $("table.sets-table tr").each((_index, row) => {
    const cells = $(row).find("td");
    const limitlessId = clean($(row).find("img.set").attr("alt"));
    if (!limitlessId || cells.length < 3) return;
    const id = normalizeSetId(limitlessId);
    const codeText = clean($(cells[0]).find(".code").text());
    const name = clean($(cells[0]).text()).replace(new RegExp(`${codeText}$`), "").trim();
    sets.push({
      id,
      limitlessId,
      name,
      releaseDate: parseLimitlessDate($(cells[1]).text()),
      totalCards: Number.parseInt(clean($(cells[2]).text()), 10),
      logoUrl: $(row).find("img.set").attr("src"),
      pageUrl: `${SOURCES.limitless.baseUrl}/cards/${limitlessId}`,
    });
  });
  return sets;
};

export const parseSetCardLinks = (html, setId) => {
  const $ = cheerio.load(html);
  const limitlessId = toLimitlessSetId(setId);
  const links = new Set();
  $(".card-search-grid a[href]").each((_index, anchor) => {
    const href = $(anchor).attr("href");
    const match = href?.match(new RegExp(`^/cards/${limitlessId.replace("-", "\\-")}/(\\d+)$`, "i"));
    if (match) links.add(`${SOURCES.limitless.baseUrl}${href}`);
  });
  return [...links].sort((a, b) => Number(a.split("/").at(-1)) - Number(b.split("/").at(-1)));
};

const parseRaritySymbol = (symbol) => {
  const compact = clean(symbol).replace(/\s/g, "");
  if (compact === "◊") return "diamond1";
  if (compact === "◊◊") return "diamond2";
  if (compact === "◊◊◊") return "diamond3";
  if (compact === "◊◊◊◊") return "diamond4";
  if (compact === "☆") return "star1";
  if (compact === "☆☆") return "star2";
  if (compact === "☆☆☆") return "star3";
  if (compact.includes("♛")) return "crown";
  return undefined;
};

const parseType = (typeText) => {
  const [category, subtypeRaw] = clean(typeText).split("-").map(clean);
  const subtype = subtypeRaw?.replace(/Evolves from.*$/i, "").trim();
  if (/trainer/i.test(category)) {
    if (/supporter/i.test(subtype)) return { type: "supporter" };
    if (/tool/i.test(subtype)) return { type: "pokemontool" };
    return { type: "item" };
  }
  const stage = /stage\s*2/i.test(subtype)
    ? "Stage 2"
    : /stage\s*1/i.test(subtype)
      ? "Stage 1"
      : "Basic";
  return { type: "pokemon", stage };
};

const parseUnicodeRaritySymbol = (symbol) => {
  const compact = clean(symbol).replace(/\s/g, "");
  const diamondCount = [...compact].filter((value) => value === "\u25c7").length;
  const starCount = [...compact].filter((value) => value === "\u2606").length;
  if (diamondCount >= 1 && diamondCount <= 4) return `diamond${diamondCount}`;
  if (starCount >= 1 && starCount <= 3) return `star${starCount}`;
  if (compact.includes("\u265b")) return "crown";
  return parseRaritySymbol(symbol);
};

const parseAttack = ($, element) => {
  const info = $(element).find(".card-text-attack-info");
  const symbols = clean(info.find(".ptcg-symbol").text());
  const cost = [];
  for (const symbol of symbols) {
    if (symbol === "0") continue;
    const type = ENERGY_SYMBOLS[symbol];
    if (!type) throw new Error(`Unknown Limitless energy symbol: ${symbol}`);
    const existing = cost.find((entry) => entry.type === type);
    if (existing) existing.count += 1;
    else cost.push({ type, count: 1 });
  }
  info.find(".ptcg-symbol").remove();
  const attackLine = clean(info.text());
  const damageMatch = attackLine.match(/(?:^|\s)([0-9]+(?:[+×x])?|×)(?:\s*)$/i);
  const damageToken = damageMatch?.[1];
  const name = damageMatch ? clean(attackLine.slice(0, damageMatch.index)) : attackLine;
  const numericDamage = damageToken && /^\d+$/.test(damageToken) ? Number(damageToken) : undefined;
  return {
    name,
    cost,
    ...(damageToken ? { damage: numericDamage ?? damageToken } : {}),
    ...(clean($(element).find(".card-text-attack-effect").text())
      ? { text: clean($(element).find(".card-text-attack-effect").text()) }
      : {}),
  };
};

const parseTrainerDescription = ($) => {
  const sections = $(".card-text > .card-text-section").toArray();
  for (const section of sections.slice(1)) {
    if ($(section).hasClass("card-text-artist") || $(section).hasClass("card-text-flavor")) continue;
    const clone = $(section).clone();
    clone.find(".copy-only").remove();
    const text = clean(clone.text());
    if (text) return text;
  }
  return undefined;
};

const parsePrintingIds = ($, currentId) => {
  const ids = new Set([currentId]);
  $(".card-prints-versions a[href]").each((_index, anchor) => {
    const match = $(anchor).attr("href")?.match(/^\/cards\/([^/]+)\/(\d+)$/);
    if (match) ids.add(`${normalizeSetId(match[1])}-${padCardNumber(Number(match[2]))}`);
  });
  return [...ids];
};

export const parseCardPage = (html, { setId, number }) => {
  const $ = cheerio.load(html);
  const safeNumber = Number(number);
  const id = `${setId}-${padCardNumber(safeNumber)}`;
  const name = clean($(".card-text-name").first().text());
  if (!name) throw new Error(`Limitless card page ${id} has no name`);

  const titleText = clean($(".card-text-title").first().text());
  const hpMatch = titleText.match(/(\d+)\s*HP/i);
  const energyMatch = titleText.match(/-\s*([A-Za-z]+)\s*-\s*\d+\s*HP/i);
  const energyType = energyMatch ? ENERGY_NAMES.get(energyMatch[1].toLowerCase()) : undefined;
  const classification = parseType($(".card-text-type").first().text());
  const attacks = $(".card-text-attack")
    .toArray()
    .map((element) => parseAttack($, element))
    .filter((attack) => attack.name);
  const abilities = $(".card-text-ability")
    .toArray()
    .map((element) => ({
      name: clean($(element).find(".card-text-ability-info").text()).replace(/^Ability:\s*/i, ""),
      text: clean($(element).find(".card-text-ability-effect").text()) || undefined,
    }))
    .filter((ability) => ability.name);
  const wrr = clean($(".card-text-wrr").first().text());
  const weaknessName = wrr.match(/Weakness:\s*([A-Za-z]+)/i)?.[1];
  const retreat = Number.parseInt(wrr.match(/Retreat:\s*(\d+)/i)?.[1] ?? "", 10);
  const currentDetails = clean($(".card-prints-current .prints-current-details span").last().text());
  const limitlessRarity = currentDetails.match(/#\d+\s*·\s*([^·]+)/)?.[1];
  const packName = currentDetails.match(/·\s*([^·]+?)\s+pack$/i)?.[1];
  const image = $(".card-image img.card").first();
  const imageUrl = image.attr("data-src") || image.attr("src");
  const imageFallbackUrl = image.attr("src");

  return {
    id,
    set: setId,
    number: safeNumber,
    cardNumber: safeNumber,
    name,
    ...classification,
    ...(hpMatch ? { hp: Number(hpMatch[1]), health: Number(hpMatch[1]) } : {}),
    ...(energyType ? { energyType, pokemonType: energyType } : {}),
    ...(classification.stage ? { stage: classification.stage, pokemonStage: classification.stage } : {}),
    attacks,
    moves: attacks,
    abilities,
    ...(weaknessName && !/^none$/i.test(weaknessName)
      ? { weakness: { type: ENERGY_NAMES.get(weaknessName.toLowerCase()) ?? weaknessName, value: 20 } }
      : {}),
    ...(Number.isFinite(retreat)
      ? { retreatCost: retreat > 0 ? [{ type: "Colorless", count: retreat }] : [] }
      : {}),
    illustrator: clean($(".card-text-artist a").first().text()) || undefined,
    description:
      clean($(".card-text-flavor").first().text()) ||
      (classification.type !== "pokemon" ? parseTrainerDescription($) : undefined),
    exStatus: /\bmega\b.*\bex\b/i.test(name) ? "mega-ex" : /\bex\b/i.test(name) ? "ex" : "non-ex",
    boosterPacks: packName ? [slugify(packName)] : [],
    limitlessRaritySymbol: parseUnicodeRaritySymbol(limitlessRarity),
    relatedPrintings: parsePrintingIds($, id),
    imageUrl,
    ...(imageFallbackUrl && imageFallbackUrl !== imageUrl ? { imageFallbackUrl } : {}),
  };
};

const mapWithConcurrency = async (items, limit, worker) => {
  const results = new Array(items.length);
  let nextIndex = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
};

export const fetchLimitlessCatalog = async (http, { selectedSetIds, limitCardsPerSet = 0 } = {}) => {
  const setsHtml = await http.text(SOURCES.limitless.setsUrl, {
    provider: "limitless",
    cacheKey: "sets.html",
  });
  let sets = parseSetsPage(setsHtml);
  if (selectedSetIds?.size) sets = sets.filter((set) => selectedSetIds.has(set.id));
  sets.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));

  const cards = [];
  for (const set of sets) {
    const setHtml = await http.text(set.pageUrl, {
      provider: "limitless",
      cacheKey: `sets/${set.limitlessId}.html`,
    });
    let links = parseSetCardLinks(setHtml, set.id);
    if (limitCardsPerSet > 0) links = links.slice(0, limitCardsPerSet);
    let processed = 0;
    const setCards = await mapWithConcurrency(links, 12, async (link) => {
      const number = Number(link.split("/").at(-1));
      const html = await http.text(link, {
        provider: "limitless",
        cacheKey: `cards/${set.limitlessId}/${number}.html`,
      });
      processed += 1;
      process.stdout.write(`\rLimitless ${set.id}: ${processed}/${links.length}`);
      return parseCardPage(html, { setId: set.id, number });
    });
    cards.push(...setCards);
    if (links.length) process.stdout.write("\n");
  }
  return { sets, cards };
};
