import assert from "node:assert/strict";

import { verifyGroups } from "./assets/providers/dittobase.mjs";
export async function offerings(data, revision, get, lookup) {
  const verified = {};
  const tables = {};
  for (const { set, name, packs, rows } of data.catalog) {
    for (const [index, [key, title]] of packs.entries()) {
      const slug = (packs.length > 1 ? title : name)
        .toLowerCase()
        .replace(/[:’']/g, "")
        .replaceAll(" ", "_");
      assert(/^[a-z0-9_-]+$/.test(slug), "Unexpected pack name " + slug);
      const source = JSON.parse(
        await get("data/pull_rates/" + set + "/" + slug + ".json"),
      );
      assert.equal(source.set, set);
      if (packs.length > 1) assert.equal(source.subtitle, title);
      assert(source.variants.normal, "Missing regular pack for " + set);
      for (const variant of Object.values(source.variants)) {
        assert(
          Number.isSafeInteger(variant.slot_count) &&
            variant.slot_count >= 4 &&
            variant.slot_count <= 6,
        );
      }
      const checked = await verifyGroups(
        source,
        { set, name, title: packs.length === 1 ? name : title },
        lookup,
      );
      if (checked.length) verified[set + "/" + key] = checked;
      const slots = [],
        seen = new Set(),
        variants = [];
      let total = 0;
      for (const [kind, { rate, slot_count, card_rates }] of Object.entries(
        source.variants,
      )) {
        assert(
          new Set(Object.keys(card_rates).map(Number)).size ===
            Object.keys(card_rates).length,
          "Duplicate card numbers",
        );
        assert(
          Number.isSafeInteger(rate.numerator) &&
            Number.isSafeInteger(rate.denominator),
        );
        const ids = [];
        total += rate.numerator / rate.denominator;
        assert(rate.numerator > 0 && rate.denominator > 0 && slot_count > 0);
        for (let i = 0; i < slot_count; i++) {
          const groups = new Map();
          let sum = 0;
          for (const [num, row] of Object.entries(card_rates)) {
            assert.equal(row.length, slot_count);
            const r = row[i];
            if (!r || r.numerator === 0) continue;
            const { numerator: n, denominator: d } = r;
            assert(
              Number.isSafeInteger(n) &&
                Number.isSafeInteger(d) &&
                n > 0 &&
                d >= n,
            );
            sum += n / d;
            seen.add(+num);
            const k = n + "/" + d;
            if (!groups.has(k)) groups.set(k, [n, d, []]);
            groups.get(k)[2].push(+num);
          }
          // Known source rounding in Everyday Wonders slot 4 (+1.343e-9)
          // and Deluxe Mega slot 3 (-7.17e-10) in the non-rare variants.
          assert(
            Math.abs(sum - 1) <
              (set === "B3b" && kind === "normal" && i === 3
                ? 2e-9
                : set === "B4b" && kind !== "rare" && i === 2
                  ? 1e-9
                  : 1e-12),
            set + " " + kind + " slot " + (i + 1),
          );
          const slot = JSON.stringify([...groups.values()]);
          if (!slots.includes(slot)) slots.push(slot);
          ids.push(slots.indexOf(slot));
        }
        variants.push([kind, rate.numerator, rate.denominator, ids]);
      }

      assert(Math.abs(total - 1) < 1e-12);
      const bit = 1 << index;
      const listed = rows.filter((r) => r[3] & bit);
      assert.deepEqual(
        [...seen].filter((n) => !listed.some((r) => r[0] === n)),
        [],
        "Odds include cards outside " + set + "/" + key,
      );
      // Every slot above adds up to 100%, so a card without odds cannot be
      // pulled here. The card list sometimes places cards that are earned
      // another way in a pack.
      const cards = listed.filter((r) => seen.has(r[0]));
      const unlisted = listed.filter((r) => !seen.has(r[0]));
      for (const row of unlisted) row[3] &= ~bit;
      if (unlisted.length)
        console.warn(
          (process.env.GITHUB_ACTIONS ? "::warning::" : "") +
            "No odds for " +
            unlisted
              .map((r) => set + "-" + String(r[0]).padStart(3, "0"))
              .join(", ") +
            " in " +
            title +
            ". Treating as not pullable from that pack.",
        );
      assert.equal(new Set(cards.map((r) => r[4] || r[0])).size, cards.length);
      tables[set + "/" + key] = {
        variants,
        slots: slots.map((s) => JSON.parse(s)),
      };
    }
  }
  const license = await get("LICENSE");
  assert(license.includes("Permission is hereby granted"));
  return {
    source:
      "https://github.com/Vociferix/ptcgp-data/tree/" +
      revision +
      "/data/pull_rates",
    license,
    verified,
    tables,
  };
}
