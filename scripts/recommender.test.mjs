import { compileOdds } from "../src/odds.ts";
import { packs as realPacks } from "../src/data.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalize, rank, defaults } from "../src/rank.ts";
import { readCards } from "../src/parseCollection.ts";

test("weights, copy goals, exclusions and wishlist boosts", () => {
  const packs = [
    {
      set: "A",
      cards: [
        { id: "ex", rarity: 3 },
        { id: "low", rarity: 0 },
      ],
    },
    { set: "B", cards: [{ id: "art", rarity: 6 }] },
  ].map((pack) => {
    const cards = pack.cards.map((c, i) => ({ ...c, print: "A-00" + (i + 1) }));
    const odds = compileOdds(pack.set, cards, {
      variants: [["normal", 1, 1, cards.map((_, i) => i)]],
      slots: cards.map((_, i) => [[1, 1, [i + 1]]]),
    });
    return { ...pack, cards, odds };
  });
  const preset = { ...defaults[2], copies: 2 };
  assert.deepEqual(
    rank(packs, { ex: 1 }, preset).map((r) => r.score),
    [3, 1],
  );
  assert.equal(rank(packs, { ex: 2 }, preset)[0].set, "B");
  assert.equal(
    rank(packs, {}, { ...preset, favorites: ["art"], boost: 5 })[0].score,
    5,
  );
  assert.equal(rank(packs, {}, { ...preset, hidden: ["A"] }).length, 1);
  assert.equal(
    rank(packs, {}, { ...preset, weights: Array(10).fill(0) })[0].targets
      .length,
    0,
  );
});
test("catalog has valid reprint links and promo mappings", () => {
  const { catalog } = JSON.parse(readFileSync("src/catalog.json"));
  const map = new Map();
  for (const { set, rows } of catalog)
    for (const [n, , , , alias] of rows) {
      const id = set + "-" + String(n).padStart(3, "0");
      map.set(id, alias || id);
    }
  for (const id of map.values()) assert.equal(map.get(id), id);
  assert.deepEqual(
    normalize({ "A1-001": 1, "A4b-001": 1, "PROMO-001": 3, unknown: 10 }, map),
    { counts: { "A1-001": 2, "PROMO-A-001": 3 }, unknown: 1 },
  );
  assert.throws(() => normalize({ "A1-001": -1 }, map));
});
test("file imports preserve quantities and merge shared printings", () => {
  const aliases = new Map([
    ["A1-001", "A1-001"],
    ["A4b-001", "A1-001"],
  ]);
  assert.deepEqual(readCards("card,count\nA1-1,2\nA4b-001,1", aliases), {
    "A1-001": 3,
  });
  assert.deepEqual(readCards('{"A1-001":2}', aliases), { "A1-001": 2 });
  assert.deepEqual(
    readCards('{"collection":[{"card":"A1-001","total":"3"}]}', aliases),
    { "A1-001": 3 },
  );
  for (const text of [
    "{}",
    '{"A1-001":-1}',
    "card,count\nA1-001,2\nZZ-001,1",
    '{"A1-001":true}',
  ])
    assert.throws(() => readCards(text, aliases));
});
import {
  exportToken,
  exportEndpoint,
  readExport,
} from "../supabase/functions/_shared/dotgg.ts";
test("DotGG exports support quoted names, reprints, and normal plus foil copies", () => {
  const { catalog, exportAliases } = JSON.parse(
    readFileSync("src/catalog.json"),
  );
  const aliases = new Map();
  for (const { set, rows } of catalog)
    for (const [n, , , , id] of rows) {
      const key = set + "-" + String(n).padStart(3, "0");
      aliases.set(key, id || key);
    }
  for (const [alias, id] of Object.entries(exportAliases)) {
    assert(aliases.has(id));
    aliases.set(alias, aliases.get(id));
  }
  const csv =
    '\ufeffCardId,Normal,Foil,Name,Set\r\nA1-001,1,2,"Test, ""card""",A1\r\nA4b-001,1,0,Test,A4b\r\nA1-334,1,0,Giovanni,A1\r\nPROMO-001,2,0,Test,P-A';
  assert.deepEqual(readCards(csv, aliases), {
    "A1-001": 4,
    "A1-223": 1,
    "PROMO-A-001": 2,
  });
  const pocket = [
    "Normal,Foil,Name,Set,Number",
    '2,0,"Example, with comma",A1,1',
    "1,0,Reprint,A4b,001",
    "3,1,Example,A1a,12",
    "1,0,Promo,P-A,1",
    "2,0,Promo,P-B,2",
    "4,0,Promo,PROMO-C,3",
  ].join("\r\n");
  assert.deepEqual(readCards(pocket, aliases), {
    "A1-001": 3,
    "A1a-012": 4,
    "PROMO-A-001": 1,
    "PROMO-B-002": 2,
    "PROMO-C-003": 4,
  });
  for (const row of [
    "1,0,Example,,1",
    "1,0,Example,A1,",
    "1,0,Example,A1,999",
  ]) {
    assert.throws(() => readCards(pocket + "\r\n" + row, aliases));
  }
  assert.deepEqual(
    readCards("Card ID;Standard;Foil;Total\nA1-001;1;2;3", aliases),
    { "A1-001": 3 },
  );
  for (const source of [
    "CardId,Normal,Foil\nA1-001,1,2\nA1-002,1",
    "CardId,Normal,Foil\nA1-001,-1,3",
    "CardId,Normal,Foil\nA1-001,0,0",
  ])
    assert.throws(() => readCards(source, aliases));
});

const token = "ab".repeat(24);
const link = exportEndpoint + "?game=pokepocket&token=" + token;
test("only accept the main Pocket collection export", () => {
  assert.equal(exportToken(link), token);
  for (const value of [
    link + "&binder_id=1",
    link.replace("pokepocket", "other"),
    link.replace("https", "http"),
    link.replace("api.dotgg.gg", "example.org"),
    link.replace("exportcollection", "pocketsync"),
    link.slice(0, -1),
    "not a link",
  ])
    assert.throws(() => exportToken(value));
});

test("export connection is read-only, encrypted, account-bound and fails safely", async () => {
  const key = "secret".repeat(8);
  let calls = 0;
  const csv = "CardId,Normal,Foil\nA1-001,1,0";
  const mock = async (url, options) => {
    calls++;
    assert.equal(String(url), link);
    assert.equal(options.method ?? "GET", "GET");
    assert.equal(options.redirect, "error");
    assert.equal(options.credentials, "omit");
    return new Response(csv);
  };
  const { ticket } = await readExport({ token }, "player", key, mock);
  assert(!ticket.includes(token));
  assert.equal((await readExport({ ticket }, "player", key, mock)).csv, csv);
  await assert.rejects(
    readExport({ ticket }, "different", key, mock),
    /expired/,
  );
  await assert.rejects(
    readExport({ token: "bad" }, "player", key, mock),
    /Invalid/,
  );
  assert.equal(calls, 2);
  await assert.rejects(
    readExport(
      { ticket },
      "player",
      key,
      async () => new Response(token, { status: 403 }),
    ),
    /rejected/,
  );
  await assert.rejects(
    readExport({ ticket }, "player", key, async () => {
      throw Error(link);
    }),
    (error) => !error.message.includes(token),
  );
  await assert.rejects(
    readExport(
      { ticket },
      "player",
      key,
      async () => new Response("<html>error</html>"),
    ),
    /didn’t return/,
  );
});

test("one DotGG sign-in supports game sync and cooldown refresh without an export link", async () => {
  const email = "player+cards@example.com";
  const password = " example & + ü % ";
  const secret = "example-token-123";
  const calls = [];
  const mock = async (url, init) => {
    calls.push(new URL(url).pathname);
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "omit");
    assert.equal(init.cache, "no-store");
    if (url === "https://api.dotgg.gg/email-auth-mobile.php") {
      assert.equal(init.method, "POST");
      assert.deepEqual(Object.fromEntries(init.body), { email, password });
      return Response.json({ DotGGUser: 123, DotGGUserToken: secret });
    }
    assert.equal(init.headers.Dotgguserauth, "123:" + secret);
    assert.equal(init.body, undefined);
    switch (String(url)) {
      case "https://api.dotgg.gg/cgfw/pocketstatus?game=pokepocket":
        return Response.json({
          status: { connected: true, syncing: false, cooldown: 0 },
        });
      case "https://api.dotgg.gg/cgfw/pocketsync?game=pokepocket":
        return Response.json({
          error: false,
          synced: 1,
          status: { cooldown: 1798 },
        });
      case exportEndpoint + "?game=pokepocket":
        return new Response("CardId,Normal,Foil\nA1-001,1,0");
      default:
        throw Error("Unexpected endpoint");
    }
  };
  const call = (body, owner = "player") =>
    readExport(body, owner, "key".repeat(16), mock);
  const result = await call({ action: "connectGame", email, password });
  assert.deepEqual(Object.keys(result), ["gameTicket"]);
  for (const value of [email, password, secret])
    assert(!JSON.stringify(result).includes(value));
  assert.deepEqual(calls.splice(0), ["/email-auth-mobile.php"]);
  const { gameTicket } = result;
  const full = await call({ action: "syncGame", gameTicket });
  assert.equal(full.gameSync, true);
  assert.match(full.csv, /A1-001/);
  assert.deepEqual(calls.splice(0), [
    "/cgfw/pocketstatus",
    "/cgfw/pocketsync",
    "/cgfw/exportcollection",
  ]);
  const refresh = { action: "refresh", gameTicket };
  assert.equal((await call(refresh)).gameSync, false);
  assert.deepEqual(calls.splice(0), ["/cgfw/exportcollection"]);
  await assert.rejects(call(refresh, "other"), /expired/);
  await assert.rejects(call({ ticket: gameTicket }), /expired/);
  await assert.rejects(call({ action: "refresh" }), /Connect/);
  assert.equal(calls.length, 0);
});

test("failed DotGG sign-ins never echo credentials or authentication responses", async () => {
  const login = {
    action: "connectGame",
    email: "example@example.com",
    password: "private-password",
  };
  for (const mock of [
    async () => {
      throw Error(login.password);
    },
    async () => Response.json({ error: login.password }),
    async () => Response.json({ DotGGUserToken: login.password }),
    async () => new Response(login.email, { status: 429 }),
    async () => new Response("bad response"),
  ]) {
    await assert.rejects(
      readExport(login, "player", "key".repeat(16), mock),
      (error) =>
        !error.message.includes(login.password) &&
        !error.message.includes(login.email),
    );
  }
});

test("Pocket game sync requires a separately authorized, matching account and an explicit request", async () => {
  const owner = "player";
  const key = "key".repeat(16);
  const apiAuth = "123:example-api-token";
  let currentToken = token;
  let status = { connected: true, syncing: false, cooldown: 0, fail_count: 0 };
  let syncResult = {
    error: false,
    synced: 1,
    unmapped: 2,
    status: { cooldown: 1797 },
  };
  const calls = [];
  const mock = async (url, init) => {
    const endpoint = new URL(url).pathname.split("/").pop();
    calls.push(endpoint);
    assert.equal(
      init.method ?? "GET",
      endpoint === "pocketsync" ? "POST" : "GET",
    );
    if (endpoint === "exportcollection") {
      assert.equal(init.headers, undefined);
      return new Response("Normal,Foil,Name,Set,Number\n2,0,Bulbasaur,A1,1");
    }
    assert.equal(init.headers.Dotgguserauth, apiAuth);
    assert.equal(init.redirect, "error");
    if (endpoint === "exporttoken")
      return Response.json({ token: currentToken });
    if (endpoint === "pocketstatus") return Response.json({ status });
    if (endpoint === "pocketsync") return Response.json(syncResult);
    throw Error("Unexpected endpoint");
  };
  const call = (input) => readExport(input, owner, key, mock);
  const { ticket } = await call({ token });
  await assert.rejects(call({ ticket, action: "syncGame" }), /Connect/);
  await assert.rejects(
    call({ ticket, action: "syncGame", gameTicket: ticket }),
    /expired/,
  );
  assert.deepEqual(calls.splice(0), ["exportcollection"]);
  const linked = await call({ ticket, action: "connectGame", apiAuth });
  assert.deepEqual(Object.keys(linked), ["gameTicket"]);
  assert(!linked.gameTicket.includes(apiAuth));
  assert.deepEqual(calls.splice(0), ["exporttoken"]);
  await call({ ticket, gameTicket: linked.gameTicket });
  assert.deepEqual(calls.splice(0), ["exportcollection"]);
  const sync = () =>
    call({ ticket, action: "syncGame", gameTicket: linked.gameTicket });
  const check = () =>
    call({ ticket, action: "gameStatus", gameTicket: linked.gameTicket });
  await assert.rejects(call({ ticket, action: "gameStatus" }), /Connect/);
  assert.deepEqual(await check(), { cooldown: 0 });
  assert.deepEqual(calls.splice(0), ["exporttoken", "pocketstatus"]);
  const result = await sync();
  assert.equal(result.unmapped, 2);
  assert.equal(result.cooldown, 1797);
  assert.equal(result.gameSync, true);
  assert.deepEqual(calls.splice(0), [
    "exporttoken",
    "pocketstatus",
    "pocketsync",
    "exportcollection",
  ]);
  status.cooldown = 62;
  assert.deepEqual(await check(), { cooldown: 62 });
  assert.deepEqual(calls.splice(0), ["exporttoken", "pocketstatus"]);
  const fallback = await sync();
  assert.equal(fallback.gameSync, false);
  assert.equal(fallback.cooldown, 62);
  assert.match(fallback.csv, /Bulbasaur/);
  assert.deepEqual(calls.splice(0), [
    "exporttoken",
    "pocketstatus",
    "exportcollection",
  ]);
  status.cooldown = 0;
  assert.equal((await sync()).gameSync, true);
  assert.deepEqual(calls.splice(0), [
    "exporttoken",
    "pocketstatus",
    "pocketsync",
    "exportcollection",
  ]);
  for (const change of [
    { cooldown: undefined },
    { cooldown: -1 },
    { cooldown: "60" },
    { cooldown: 60, fail_count: 1 },
    { cooldown: 60, connected: false },
    { connected: false },
    { syncing: true },
    { fail_count: 1 },
    { needs_reconnect: true },
  ]) {
    const initial = status;
    status = { ...initial, ...change };
    await assert.rejects(sync());
    assert.deepEqual(calls.splice(0), ["exporttoken", "pocketstatus"]);
    status = initial;
  }
  currentToken = "00".repeat(24);
  await assert.rejects(sync(), /same DotGG account/);
  await assert.rejects(
    call({ ticket, action: "connectGame", apiAuth }),
    /same DotGG account/,
  );
  assert(!calls.includes("pocketsync"));
  currentToken = token;
  syncResult = {
    error: true,
    error_text: "Your collection was synced recently",
    status: { ...status, status: "linked", cooldown: 1799 },
  };
  const raced = await sync();
  assert.equal(raced.gameSync, false);
  assert.equal(raced.cooldown, 1799);
  assert.match(raced.csv, /Bulbasaur/);
  calls.length = 0;
  syncResult = {
    error: true,
    error_text: "Maintenance",
    status: { ...status, status: "error", cooldown: 300 },
  };
  await assert.rejects(sync(), /Maintenance/);
  assert.equal(calls.filter((c) => c === "pocketsync").length, 1);
  assert(!calls.includes("exportcollection"));
});
const close = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 1e-11, actual + " vs " + expected);
const collector = { ...defaults[0], hidden: [] };
function only(id, prints, copies = 1) {
  const pack = realPacks.find((x) => x.id === id);
  const counts = Object.fromEntries(
    pack.cards
      .filter((c) => !prints.includes(c.print))
      .map((c) => [c.id, copies]),
  );
  return rank([pack], counts, { ...collector, copies })[0];
}
test("every booster has a complete distribution and full ownership zeros its value", () => {
  const { catalog } = JSON.parse(readFileSync("src/catalog.json"));
  assert(realPacks.length >= 31);
  assert.equal(
    realPacks.length,
    catalog.reduce((n, s) => n + s.packs.length, 0),
  );
  for (const pack of realPacks) {
    const { variants, byCard, slotCount } = pack.odds;
    assert.equal(byCard.size, pack.cards.length);
    close(
      variants.reduce((n, v) => n + v.probability, 0),
      1,
    );
    for (let i = 0; i < slotCount; i++)
      close(
        [...byCard.values()].reduce((n, x) => n + x.rates[i], 0),
        1,
      );
    for (const { tails } of byCard.values()) {
      assert(tails[0] > 0 && tails[0] <= 1);
      assert(tails.every((v, i) => v >= 0 && (!i || v <= tails[i - 1])));
    }
    const r = rank([pack], {}, collector)[0];
    close(r.chance, 1);
    assert.equal(r.targets.length, pack.cards.length);
    const full = only(pack.id, []);
    assert.equal(full.score, 0);
    assert.equal(full.chance, 0);
  }
});
test("three common slots can yield duplicates but only needed copies score", () => {
  const one = only("A1/mewtwo", ["A1-001"]);
  close(one.score, 0.9995 * (1 - 0.98 ** 3));
  close(one.chance, one.score);
  const two = only("A1/mewtwo", ["A1-001"], 2);
  close(two.score, 0.9995 * (3 * 0.02 - 0.02 ** 3));
  close(two.chance, one.chance);
});
test("rare slots share a pack type, and the wrapper determines the eligible crown", () => {
  const immersive = only("A1/mewtwo", ["A1-282"]);
  close(
    immersive.chance,
    0.9995 * (1 - (1 - 0.00222) * (1 - 0.00888)) +
      0.0005 * (1 - (18 / 19) ** 5),
  );
  const normal = 0.9995 * (1 - (1 - 1 / 7500) * (1 - 1 / 1875));
  close(only("A1/mewtwo", ["A1-284"]).chance, normal);
  close(
    only("A1/mewtwo", ["A1-286"]).chance,
    normal + 0.0005 * (1 - (18 / 19) ** 5),
  );
  close(
    only("A1/mewtwo", ["A1-282", "A1-286"]).chance,
    0.9995 * (1 - (1 - 0.00222 - 1 / 7500) * (1 - 0.00888 - 1 / 1875)) +
      0.0005 * (1 - (17 / 19) ** 5),
  );
});
test("Mega Shine has a fixed themed pack and a separate bonus slot", () => {
  const shinies = only(
    "B2b/mega-shine",
    [111, 112, 113, 114, 115].map((n) => "B2b-" + n),
  );
  close(shinies.chance, 0.052381 * 5 * 0.05084 + 0.00005);
  close(shinies.score, 0.052381 * 5 * 0.05084 + 5 * 0.00005);
  close(only("B2b/mega-shine", ["B2b-086"]).chance, 0.052381 * 0.064);
  close(
    only("B2b/mega-shine", ["B2b-085"]).chance,
    0.99945 * (1 - (1 - 0.00222) * (1 - 0.00889)) +
      0.0005 * (1 - (17 / 18) ** 5),
  );
});
test("Deluxe Mega uses distinct rare slots and reprints share ownership", () => {
  close(
    only("B4b/deluxe-pack-mega", ["B4b-421"]).chance,
    0.9995 / 640 + 0.0005 * (1 - 0.96 ** 3),
  );
  const pack = realPacks.find((x) => x.set === "A4b");
  const card = pack.cards.find((c) => c.print !== c.id);
  assert(only(pack.id, [card.print]).chance > 0);
  assert(
    !rank([pack], { [card.id]: 1 }, collector)[0].targets.some(
      (c) => c.id === card.id,
    ),
  );
});
test("a likely common beats several missing crowns at equal weight", () => {
  const packs = realPacks.filter((x) =>
    ["A1/mewtwo", "B2b/mega-shine"].includes(x.id),
  );
  const counts = Object.fromEntries(
    packs.flatMap((x) =>
      x.cards
        .filter((c) => !["A1-001", "B2b-116", "B2b-117"].includes(c.print))
        .map((c) => [c.id, 1]),
    ),
  );
  const results = rank(packs, counts, collector);
  assert.deepEqual(
    results.map((r) => r.targets.length),
    [1, 2],
  );
  const boosted = rank(packs, counts, {
    ...collector,
    favorites: ["A1-001"],
  })[0];
  close(boosted.score, results[0].score * 3);
  close(boosted.chance, results[0].chance);
});
