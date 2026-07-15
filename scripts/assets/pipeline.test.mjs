import assert from "node:assert/strict";
import test from "node:test";
import { normalizeCatalog, toGeneratedCard } from "./normalize.mjs";
import { selectPackArtwork } from "./providers/bulbagarden.mjs";
import { parseCardPage, parseSetCardLinks, parseSetsPage } from "./providers/limitless.mjs";
import { validateCatalog } from "./validate.mjs";

const SETS_HTML = `
<table class="sets-table"><tr>
  <td><a href="/cards/B3b"><img class="set" alt="B3b" src="https://cdn/B3b.webp">Everyday Wonders <span class="code">B3b</span></a></td>
  <td>30 Jun 26</td><td>1</td>
</tr></table>`;

const CARD_HTML = `
<div class="card-image"><img class="card" src="https://cdn/small.webp" data-src="https://cdn/B3b_001_EN.png"></div>
<div class="card-text">
  <div class="card-text-section">
    <p class="card-text-title"><span class="card-text-name">Caterpie</span> - Grass - 50 HP</p>
    <p class="card-text-type">Pokémon - Basic</p>
  </div>
  <div class="card-text-section">
    <div class="card-text-ability"><p class="card-text-ability-info">Ability: Adaptive Evolution</p><p class="card-text-ability-effect">This Pokémon can evolve immediately.</p></div>
    <div class="card-text-attack"><p class="card-text-attack-info"><span class="ptcg-symbol">GC</span> Bug Bite 30</p><p class="card-text-attack-effect"></p></div>
  </div>
  <p class="card-text-wrr">Weakness: Fire <br>Retreat: 1</p>
  <div class="card-text-section card-text-artist"><a>MAHOU</a></div>
  <div class="card-text-section card-text-flavor">A flavor line.</div>
</div>
<div class="card-prints-current"><div class="prints-current-details"><span>Everyday Wonders (B3b)</span><span>#1 · ◊ · Everyday Wonders pack</span></div></div>
<table class="card-prints-versions"><tr class="current"><td><a>#1</a></td><td>◊</td></tr><tr><td><a href="/cards/A1/5">#5</a></td><td>◊</td></tr></table>`;

const TRAINER_HTML = `
<div class="card-image"><img class="card" data-src="https://cdn/trainer.png"></div>
<div class="card-text">
  <div class="card-text-section"><p class="card-text-title"><span class="card-text-name">Helpful Person</span></p><p class="card-text-type">Trainer - Supporter</p></div>
  <div class="card-text-section">Draw 2 cards.</div>
  <div class="card-text-section card-text-artist"><a>Artist</a></div>
</div>
<div class="card-prints-current"><div class="prints-current-details"><span>Test</span><span>#2 · ◊◊</span></div></div>
<table class="card-prints-versions"><tr class="current"><td><a>#2</a></td><td>◊◊</td></tr></table>`;

test("Limitless set and link parsers preserve Pocket set identity", () => {
  assert.deepEqual(parseSetsPage(SETS_HTML), [
    {
      id: "B3b",
      limitlessId: "B3b",
      name: "Everyday Wonders",
      releaseDate: "2026-06-30",
      totalCards: 1,
      logoUrl: "https://cdn/B3b.webp",
      pageUrl: "https://pocket.limitlesstcg.com/cards/B3b",
    },
  ]);
  const links = parseSetCardLinks(
    '<div class="card-search-grid"><a href="/cards/B3b/2"></a><a href="/cards/B3b/1"></a></div>',
    "B3b",
  );
  assert.deepEqual(links, [
    "https://pocket.limitlesstcg.com/cards/B3b/1",
    "https://pocket.limitlesstcg.com/cards/B3b/2",
  ]);
});

test("Limitless Pokémon parser covers gameplay fields and relationships", () => {
  const card = parseCardPage(CARD_HTML, { setId: "B3b", number: 1 });
  assert.equal(card.id, "B3b-001");
  assert.equal(card.name, "Caterpie");
  assert.equal(card.energyType, "Grass");
  assert.equal(card.stage, "Basic");
  assert.deepEqual(card.attacks[0], {
    name: "Bug Bite",
    cost: [
      { type: "Grass", count: 1 },
      { type: "Colorless", count: 1 },
    ],
    damage: 30,
  });
  assert.deepEqual(card.abilities[0], {
    name: "Adaptive Evolution",
    text: "This Pokémon can evolve immediately.",
  });
  assert.deepEqual(card.weakness, { type: "Fire", value: 20 });
  assert.equal(card.illustrator, "MAHOU");
  assert.equal(card.imageUrl, "https://cdn/B3b_001_EN.png");
  assert.equal(card.imageFallbackUrl, "https://cdn/small.webp");
  assert.deepEqual(card.relatedPrintings, ["B3b-001", "A1-005"]);
});

test("Limitless Trainer parser retains rules text", () => {
  const card = parseCardPage(TRAINER_HTML, { setId: "B3b", number: 2 });
  assert.equal(card.type, "supporter");
  assert.equal(card.description, "Draw 2 cards.");
  assert.deepEqual(card.attacks, []);
});

test("normalization takes rarity and exact-art identity only from flibustier", () => {
  const limitlessCard = parseCardPage(CARD_HTML, { setId: "B3b", number: 1 });
  const duplicate = { ...limitlessCard, id: "B4-001", set: "B4", number: 1, cardNumber: 1 };
  const catalog = normalizeCatalog({
    limitless: {
      sets: [
        { id: "B3b", name: "Everyday Wonders", releaseDate: "2026-06-30", totalCards: 1, logoUrl: "logo1", pageUrl: "set1" },
        { id: "B4", name: "Future Set", releaseDate: "2026-07-30", totalCards: 1, logoUrl: "logo2", pageUrl: "set2" },
      ],
      cards: [limitlessCard, duplicate],
    },
    flibustier: {
      cards: [
        { set: "B3b", number: 1, rarity: "S", image: "same.webp", packs: ["Everyday Wonders"] },
        { set: "B4", number: 1, rarity: "S", image: "same.webp", packs: ["Future Set"] },
      ],
      sets: [
        { code: "B3b", name: { en: "Everyday Wonders" }, count: 1, packs: ["Everyday Wonders"] },
        { code: "B4", name: { en: "Future Set" }, count: 1, packs: ["Future Set"] },
      ],
      rarities: { S: { points: 1000 } },
    },
  });
  assert.equal(catalog.cards[0].raritySymbol, "shiny1");
  assert.equal(catalog.cards[0].rarityLabel, "Shiny Rare");
  assert.equal(catalog.cards[0].costToCraft, 1000);
  assert.equal(catalog.cards[1].artGroupId, "B3b-001");
  assert.equal(catalog.cards[1].artSourceSet, "B3b");
  assert.equal(catalog.cards[1].isCanonicalArt, false);
  assert.equal("sourceImageUrl" in toGeneratedCard(catalog.cards[0]), false);
  assert.deepEqual(validateCatalog(catalog).errors, []);
});

test("Bulbagarden pack matcher excludes back images and selects variants", () => {
  const files = [
    { title: "A1 Booster Mewtwo EN back.png", url: "back" },
    { title: "A1 Booster Mewtwo EN.png", url: "mewtwo" },
    { title: "A1 Booster Pikachu EN.png", url: "pikachu" },
    { title: "Promo Pack A Series Vol. 2.png", url: "promo" },
    { title: "TCGP Icon Promo Pack A Green.png", url: "promo-a-green" },
    { title: "TCGP Icon Promo Pack A Ultra Beast.png", url: "promo-a-special" },
    { title: "TCGP Icon Promo Pack B Green.png", url: "promo-b-green" },
    { title: "TCGP Icon Promo Pack B Blue.png", url: "promo-b-blue" },
  ];
  assert.equal(selectPackArtwork(files, "A1", "Mewtwo", 2)?.url, "mewtwo");
  assert.equal(selectPackArtwork(files, "PROMO-A", "Vol. 2", 10)?.url, "promo");
  assert.equal(selectPackArtwork(files, "PROMO-A", "Vol. 9", 13)?.url, "promo-a-special");
  assert.equal(selectPackArtwork(files, "PROMO-B", "B Series Vol. 2", 7)?.url, "promo-b-green");
  assert.equal(selectPackArtwork(files, "PROMO-B", "B Series Vol. 3", 7)?.url, "promo-b-blue");
  assert.equal(selectPackArtwork(files, "PROMO-B", "B Series Vol. 6", 7)?.url, "promo-b-blue");
});
