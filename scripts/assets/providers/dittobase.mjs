import assert from "node:assert/strict";
import { load } from "cheerio";
import { slugify } from "../config.mjs";

const root = "https://www.dittobase.com";
const kinds = new Map([
  ["Regular pack", "normal"],
  ["Rare pack", "rare"],
  ["Pack with a bonus card", "plus1"],
  ["Themed rare pack", "themed"],
]);

export function parseRates(html, print, title) {
  const $ = load(html);
  assert(
    $("title")
      .text()
      .includes(print + " "),
    "Unexpected card page for " + print,
  );
  const tables = $("table").filter((_, t) =>
    $(t)
      .parent()
      .parent()
      .find('a[href^="/tcg-pocket/packs/"]')
      .toArray()
      .some((a) => slugify($(a).text()) === slugify(title)),
  );
  assert.equal(
    tables.length,
    1,
    "Missing pack table for " + print + " " + title,
  );
  const slots = new Map();
  let kind;
  for (const row of tables.find("tbody tr").toArray()) {
    const [label, slot, value] = $(row)
      .children()
      .toArray()
      .map((c) => $(c).text().trim());
    if (label === "Overall") continue;
    if (label) kind = kinds.get(label.replace(/[\d.]+% of packs$/, "").trim());
    const match = slot?.match(/^Cards? (\d)(?:[–-](\d))?$/);
    assert(
      kind && match && /^\d+(?:\.\d{1,3})?%$/.test(value),
      "Unknown rate format for " + print + " " + label + " " + slot,
    );
    for (let i = +match[1]; i <= +(match[2] || match[1]); i++) {
      const key = kind + "/" + i;
      assert(!slots.has(key), "Duplicate slot " + print);
      slots.set(key, Math.round(parseFloat(value) * 1000));
    }
  }
  assert(slots.size, "No slot rates for " + print);
  return slots;
}

export function dittobase(get) {
  const pages = new Map(),
    sets = new Map();
  return async ({ name, set, title, num }) => {
    const slug = slugify(name.replace(/['’]/g, ""));
    if (!sets.has(set)) {
      const $ = load(await get(root + "/tcg-pocket/sets/" + slug));
      const links = new Map();
      $('a[href^="/tcg-pocket/cards/' + slug + '/"]').each((_, a) => {
        const path = $(a).attr("href");
        const n = path
          .split("/")
          .at(-1)
          .match(/^(\d+)-/)?.[1];
        if (n) links.set(+n, path);
      });
      sets.set(set, links);
    }
    const path = sets.get(set).get(+num);
    const print = set + "-" + num;
    assert(path, "Missing Dittobase link " + print);
    if (!pages.has(path)) pages.set(path, (await get(root + path)).toString());
    return parseRates(pages.get(path), print, title);
  };
}

// Keep the exact slot total. Dittobase displays truncated thousandths of
// a percent. Split only if the aggregate and those intervals agree.
// Some upstream fractions are approximations, up to 1e-9 below a
// display boundary. Compare at display precision without shifting the odds.
function displayed(n, d) {
  return Math.floor((n / d) * 100000 + 0.0001);
}
function fraction(n, d) {
  if (!n) return null;
  assert(Number.isSafeInteger(n) && Number.isSafeInteger(d));
  let a = n,
    b = d;
  while (b) [a, b] = [b, a % b];
  return { numerator: n / a, denominator: d / a };
}
export function split(rate, display) {
  const total = rate.numerator * display.length,
    den = rate.denominator;
  const matches = (n, d, v) => (v === 0 ? n === 0 : displayed(n, d) === v);
  if (display.every((v) => matches(rate.numerator, den, v)))
    return display.map(() => rate);
  // Find the simplest whole-number shares consistent with every published rate.
  for (let parts = 1; parts <= 10000; parts++) {
    const shares = display.map((v) =>
      Math.ceil((v * den * parts) / (100000 * total)),
    );
    if (shares.reduce((a, b) => a + b, 0) !== parts) continue;
    if (shares.every((n, i) => matches(n * total, parts * den, display[i]))) {
      return shares.map((n) => fraction(n * total, parts * den));
    }
  }
  throw Error("Published per-card rates disagree with the slot total");
}

// A shared rate can hide different subgroups when some printings are
// eligible for other slots or variants and others are not.
export async function verifyGroups(source, pack, lookup) {
  const variants = Object.values(source.variants);
  const signature = (num) =>
    variants
      .flatMap((v) =>
        Array.from({ length: v.slot_count }, (_, i) =>
          Number(!!v.card_rates[num]?.[i]?.numerator),
        ),
      )
      .join("");
  const checked = new Map();
  const allNumbers = new Set(
    variants.flatMap((v) => Object.keys(v.card_rates)),
  );
  const profiles = new Map([...allNumbers].map((num) => [num, signature(num)]));
  for (const [kind, v] of Object.entries(source.variants)) {
    for (let i = 0; i < v.slot_count; i++) {
      const groups = Object.groupBy(
        Object.keys(v.card_rates).filter((n) => v.card_rates[n][i]?.numerator),
        (n) => JSON.stringify(v.card_rates[n][i]),
      );
      for (const nums of Object.values(groups)) {
        if (new Set(nums.map((num) => profiles.get(num))).size < 2) continue;
        for (const num of nums)
          if (!checked.has(num))
            checked.set(num, await lookup({ ...pack, num }));
        const display = nums.map(
          (n) => checked.get(n).get(kind + "/" + (i + 1)) ?? 0,
        );
        let rates;
        try {
          rates = split(v.card_rates[nums[0]][i], display);
        } catch (error) {
          throw new Error(
            pack.set +
              " " +
              pack.title +
              " " +
              kind +
              " slot " +
              (i + 1) +
              ": " +
              error.message,
            { cause: error },
          );
        }
        nums.forEach((n, j) => {
          v.card_rates[n][i] = rates[j];
        });
      }
    }
  }
  for (const [num, slots] of checked) {
    const calculated = new Map();
    for (const [kind, v] of Object.entries(source.variants)) {
      v.card_rates[num]?.forEach((r, i) => {
        if (r?.numerator)
          calculated.set(
            kind + "/" + (i + 1),
            displayed(r.numerator, r.denominator),
          );
      });
    }
    assert.deepEqual(
      calculated,
      slots,
      "Review " +
        pack.set +
        "-" +
        num +
        " in " +
        pack.title +
        " against Dittobase",
    );
  }
  return [...checked.keys()].map(Number);
}
