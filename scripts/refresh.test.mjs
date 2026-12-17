import test from "node:test";
import assert from "node:assert/strict";
import { buildCatalog } from "./catalog.mjs";
import {
  get as fetchBytes,
  inventory,
  checkPrevious,
  wrapper,
  stageArt,
} from "./refresh.mjs";
import { offerings } from "./odds.mjs";
import { hasOdds } from "../src/odds.ts";
import snapshot from "../src/catalog.json" with { type: "json" };
import rates from "../src/offerings.json" with { type: "json" };

const apiUrl = "https://api.github.com/repos/owner/repo/commits/main";

test("refresh sends the token only to the GitHub API and works without it", async (t) => {
  t.mock.property(process, "env", { ...process.env, GITHUB_TOKEN: "test-token" });
  const auth = [];
  t.mock.method(globalThis, "fetch", async (_, { headers }) => {
    auth.push(new Headers(headers).get("authorization"));
    return new Response("ok");
  });

  await fetchBytes(apiUrl);
  await fetchBytes("https://raw.githubusercontent.com/owner/repo/main/data");
  await fetchBytes("https://api.github.com.example.org/");
  await fetchBytes("http://api.github.com/");
  delete process.env.GITHUB_TOKEN;
  await fetchBytes(apiUrl);
  assert.deepEqual(auth, ["Bearer test-token", null, null, null, null]);
});

test("GitHub failures show rate limits without leaking credentials or retrying immediately", async (t) => {
  t.mock.property(process, "env", { ...process.env, GITHUB_TOKEN: "test-token" });
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    new Response("private body", {
      status: 403,
      headers: {
        "x-ratelimit-limit": "1000",
        "x-ratelimit-remaining": "0",
        "x-ratelimit-reset": "1800000000",
        "retry-after": "60",
        "set-cookie": "private cookie",
      },
    }),
  );
  await assert.rejects(fetchBytes(apiUrl), {
    message: apiUrl + " returned 403 (x-ratelimit-limit: 1000, x-ratelimit-remaining: 0, x-ratelimit-reset: 1800000000, retry-after: 60)",
  });
  assert.equal(fetch.mock.callCount(), 1);
});

const release = {
  code: "D1",
  name: { en: "New Horizons" },
  packs: ["New Horizons Pikachu"],
  releaseDate: "2026-01-01",
  count: 1,
};
const card = {
  set: "D1",
  name: "Pikachu",
  rarity: "C",
  packs: release.packs,
  number: 1,
  image: "unique",
};
const dataFor = (set = release) =>
  buildCatalog([card], { new: [set] }, [{ id: "D1-001" }], "2026-01-02");
const one = { numerator: 1, denominator: 1 };
const normal = {
  rate: one,
  slot_count: 5,
  card_rates: { "001": Array(5).fill(one) },
};
const get = async (path) => {
  if (path === "LICENSE") return rates.license;
  assert.equal(path, "data/pull_rates/D1/new_horizons.json");
  return JSON.stringify({ set: "D1", variants: { normal } });
};
test("new releases are discovered from the provider and wait for their release date", async () => {
  const { data, wrappers } = dataFor();
  assert.equal(
    wrappers[0].path,
    "assets/sets/D1/pack_new-horizons-pikachu.png",
  );
  const next = await offerings(data, "revision", get);
  assert(next.tables["D1/new-horizons-pikachu"]);
  assert.equal(
    dataFor({ ...release, releaseDate: "2030-01-01" }).data.catalog.length,
    0,
  );
  assert.throws(() => dataFor({ ...release, count: 2 }), /Incomplete/);
  assert.throws(() => dataFor({ ...release, code: "../D1" }), /Invalid/);
});
test("missing odds never enter a release, incomplete slots and incorrect card pools fail validation", async () => {
  const { data } = dataFor();
  assert.equal(hasOdds("D1/new-horizons-pikachu"), false);
  assert.throws(() => inventory(data, rates), /Missing rates/);
  await assert.rejects(
    offerings(data, "rev", async () => {
      throw Error("404");
    }),
    /404/,
  );
  for (const card_rates of [
    { "001": [one] },
    { "002": Array(5).fill(one) },
    { "001": Array(5).fill({ ...one, denominator: 2 }) },
  ]) {
    await assert.rejects(
      offerings(data, "rev", async () =>
        JSON.stringify({
          set: "D1",
          variants: { normal: { ...normal, card_rates } },
        }),
      ),
    );
  }
});
test("a card without odds leaves the pack only when the listed odds are complete", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const build = () =>
    buildCatalog(
      [card, { ...card, name: "Mew", number: 2, image: "other" }],
      { new: [{ ...release, count: 2 }] },
      [{ id: "D1-001" }],
      "2026-01-02",
    ).data;
  const source = (card_rates) => async (path) =>
    path === "LICENSE"
      ? rates.license
      : JSON.stringify({
          set: "D1",
          variants: { normal: { ...normal, card_rates } },
        });
  const data = build();
  const next = await offerings(data, "rev", source(normal.card_rates));
  assert.deepEqual(
    data.catalog[0].rows.map((r) => r[3]),
    [1, 0],
  );
  assert.deepEqual(next.tables["D1/new-horizons-pikachu"].slots, [
    [[1, 1, [1]]],
  ]);
  assert.match(warn.mock.calls[0].arguments[0], /No odds for D1-002 in /);
  const half = Array(5).fill({ ...one, denominator: 2 });
  await assert.rejects(offerings(build(), "rev", source({ "001": half })));
  await assert.rejects(
    offerings(build(), "rev", source({ "001": half, "003": half })),
    /Odds include cards outside/,
  );
});
test("deployed catalog cannot lose a set, card, pack, alias or existing print identity", () => {
  const old = inventory(snapshot, rates);
  checkPrevious(old, snapshot, rates, true);
  const altered = structuredClone(rates);
  altered.tables["A1/mewtwo"].variants[0][1]--;
  assert.throws(
    () => checkPrevious(old, snapshot, altered, true),
    /Existing odds changed/,
  );
  for (const mutate of [
    (d) => d.catalog.pop(),
    (d) => d.catalog[0].rows.pop(),
    (d) => d.catalog[0].packs.pop(),
    (d) => (d.catalog[0].rows[0][4] = "A1-003"),
    (d) => (d.exportAliases = {}),
  ]) {
    const d = structuredClone(snapshot);
    mutate(d);
    assert.throws(() => checkPrevious(old, d, rates));
  }
});
test("artwork matching accepts recent wrapper names and rejects another pack", async () => {
  const files = [{ title: "C1 Booster Pikachu.png" }];
  assert.equal(wrapper(files, "C1", "Pikachu", 2), files[0]);
  assert.equal(wrapper(files, "C1", "Mega Mewtwo X", 2), undefined);
  let staged = false;
  await stageArt(
    () => {
      staged = true;
    },
    [],
    snapshot,
    inventory(snapshot, rates),
  );
  assert(!staged);
});
test("Deluxe Mega independently matches the in-game checks", () => {
  const deluxe = rates.tables["B4b/deluxe-pack-mega"];
  for (const [kind, , , indices] of deluxe.variants) {
    const rate = (num, i) => {
      const [n, d] = deluxe.slots[indices[i]].find((g) => g[2].includes(num));
      return n / d;
    };
    if (kind === "rare") {
      for (let i = 0; i < 3; i++) assert.equal(rate(421, i), 0.04);
    } else {
      assert.equal(rate(421, 2), 1 / 640);
      assert.equal(rate(409, 2), 1 / 800);
    }
  }
});
import {
  parseRates,
  split,
  verifyGroups,
} from "./assets/providers/dittobase.mjs";
test("read only the matching wrapper, including continuation rows and ranges", () => {
  const html =
    '<title>Test D1-007 (Rare)</title><section><a href="/tcg-pocket/packs/test">Test</a><div><table><tbody><tr><td>Regular pack99.95% of packs</td><td>Card 4</td><td>0.156%</td></tr><tr><td></td><td>Card 5</td><td>0.2%</td></tr><tr><td>Rare pack0.05% of packs</td><td>Cards 1–3</td><td>4%</td></tr></tbody></table></div></section>';
  const result = parseRates(html, "D1-007", "Test");
  assert.deepEqual([...result.values()], [156, 200, 4000, 4000, 4000]);
  assert.throws(() => parseRates(html, "D1-008", "Test"), /Unexpected card/);
  assert.throws(() => parseRates(html, "D1-007", "Other"), /Missing pack/);
});
test("mixed eligibility uses independent card tables without changing the slot total", async () => {
  const half = { numerator: 1, denominator: 2 };
  const sample = () => ({
    variants: {
      normal: {
        slot_count: 2,
        card_rates: { "007": [half, one], "010": [half, null] },
      },
    },
  });
  const source = sample();
  const lookup = async ({ num }) =>
    num === "007"
      ? new Map([
          ["normal/1", 75000],
          ["normal/2", 100000],
        ])
      : new Map([["normal/1", 25000]]);
  await verifyGroups(source, { title: "Test", set: "D1" }, lookup);
  assert.deepEqual(source.variants.normal.card_rates["007"][0], {
    numerator: 3,
    denominator: 4,
  });
  assert.deepEqual(source.variants.normal.card_rates["010"][0], {
    numerator: 1,
    denominator: 4,
  });
  await assert.rejects(
    verifyGroups(sample(), {}, async () => new Map()),
    /disagree/,
  );
  await assert.rejects(
    verifyGroups(sample(), {}, async () => new Map([["normal/1", 50000]])),
    /Review/,
  );
  assert.deepEqual(split({ numerator: 1, denominator: 36 }, [5555, 0]), [
    { numerator: 1, denominator: 18 },
    null,
  ]);
});
