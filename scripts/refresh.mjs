import { dittobase } from "./assets/providers/dittobase.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mkdir,
  writeFile,
  rename,
  readFile,
  mkdtemp,
  rm,
  appendFile,
} from "node:fs/promises";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import sharp from "sharp";
import { buildCatalog } from "./catalog.mjs";
import { offerings } from "./odds.mjs";
import {
  fetchBulbagardenPackFiles,
  selectPackArtwork,
} from "./assets/providers/bulbagarden.mjs";
import { USER_AGENT, slugify, toLimitlessSetId } from "./assets/config.mjs";

function rateLimitDetails(headers) {
  const fields = [
    "x-ratelimit-limit",
    "x-ratelimit-remaining",
    "x-ratelimit-reset",
    "x-ratelimit-resource",
    "retry-after",
  ]
    .filter((name) => headers.has(name))
    .map((name) => name + ": " + headers.get(name));
  return fields.length ? " (" + fields.join(", ") + ")" : "";
}

export async function get(url, optional = false) {
  const github = new URL(url).origin === "https://api.github.com";
  const headers = { "User-Agent": USER_AGENT };
  if (github && process.env.GITHUB_TOKEN)
    headers.Authorization = "Bearer " + process.env.GITHUB_TOKEN;

  for (let attempt = 0; ; attempt++) {
    let response;
    try {
      response = await fetch(url, {
        signal: AbortSignal.timeout(30000),
        headers,
      });
      if (optional && response.status === 404) return null;
      if (!response.ok) {
        const details = github ? rateLimitDetails(response.headers) : "";
        throw Error(url + " returned " + response.status + details);
      }
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      // Short retries cannot resolve a GitHub permission or rate limit error.
      if (attempt >= 2 || (github && [403, 429].includes(response?.status)))
        throw error;
      await delay(1000 * 2 ** attempt);
    }
  }
}
const json = async (url) => JSON.parse(await get(url));
async function revision(repo, branch) {
  const { sha } = await json(
    "https://api.github.com/repos/" + repo + "/commits/" + branch,
  );
  assert(/^[0-9a-f]{40}$/.test(sha));
  return "https://raw.githubusercontent.com/" + repo + "/" + sha + "/";
}

const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
export function inventory(data, rates) {
  const sets = {};
  for (const { set, rows, packs } of data.catalog) {
    for (const [key] of packs)
      assert(
        rates.tables[set + "/" + key],
        "Missing rates for " + set + "/" + key,
      );
    sets[set] = {
      count: rows.length,
      identity: digest(rows.map(([n, , , mask, id]) => [n, mask, id])),
      packs: packs.map(([key]) => key),
    };
  }
  const packHashes = Object.fromEntries(
    Object.entries(rates.tables).map(([id, table]) => [id, digest(table)]),
  );
  return {
    sets,
    packHashes,
    aliases: data.exportAliases,
    hash: digest([data.catalog, data.exportAliases, rates.tables]),
  };
}
export function checkPrevious(previous, data, rates, protectRates = false) {
  assert(previous?.sets?.A1 && previous.aliases, "Invalid previous catalog");
  for (const [id, { count, identity, packs }] of Object.entries(
    previous.sets,
  )) {
    const set = data.catalog.find((x) => x.set === id);
    assert(set && set.rows.length >= count, "Missing or smaller set " + id);
    assert.equal(
      digest(
        set.rows
          .slice(0, count)
          .map(([n, , , mask, alias]) => [n, mask, alias]),
      ),
      identity,
      "Printing or membership changed in " + id,
    );
    for (const key of packs)
      assert(
        set.packs.some(([k]) => k === key) && rates.tables[id + "/" + key],
        "Removed pack " + id + "/" + key,
      );
  }
  if (protectRates) {
    assert(previous.packHashes, "Missing deployed odds checksums");
    for (const [id, hash] of Object.entries(previous.packHashes))
      assert.equal(
        digest(rates.tables[id]),
        hash,
        "Existing odds changed for " +
          id +
          ". Review before a manual deployment.",
      );
  }
  for (const [id, print] of Object.entries(previous.aliases))
    assert.equal(data.exportAliases[id], print, "Changed import alias " + id);
}

export function wrapper(files, set, title, count) {
  const exact = selectPackArtwork(files, set, title, count);
  if (exact && count === 1) return exact;
  // Some recent sets use "Booster Pikachu.png" without an EN suffix.
  const label = slugify(title);
  const candidates = files.filter((f) => {
    if (!f.title.startsWith(set + " Booster") || /\bback\b/i.test(f.title))
      return false;
    const part = slugify(
      f.title
        .slice((set + " Booster").length)
        .replace(/\.[^.]+$/, "")
        .replace(/\bEN\b/i, ""),
    );
    return part === label || (count === 1 && !part);
  });
  return (
    candidates.find((f) => /\bEN\b/i.test(f.title)) ??
    (candidates.length === 1 ? candidates[0] : undefined)
  );
}
export async function stageArt(stage, wrappers, data, base) {
  let files;
  const used = new Set();
  for (const { path, set, name, pack, count } of wrappers) {
    const title = pack.startsWith(name + " ")
      ? pack.slice(name.length + 1)
      : pack;
    const segment = (s) =>
      s
        .toLowerCase()
        .replaceAll("’", "'")
        .replace(/[^a-z0-9']/g, "");
    const pathName =
      segment(name) + "/" + (count === 1 ? "booster" : segment(title)) + ".jpg";
    let url = "https://www.serebii.net/tcgpocket/" + pathName;
    let bytes;
    try {
      bytes = await get(url, true);
    } catch (error) {
      console.warn(error.message);
    }
    if (!bytes) {
      files ??= await fetchBulbagardenPackFiles({ json });
      const match = wrapper(files, set, title, count);
      assert(match, "Missing or ambiguous wrapper for " + set + " " + pack);
      url = match.url;
      const parsed = new URL(url);
      assert(
        parsed.protocol === "https:" &&
          parsed.hostname.endsWith(".bulbagarden.net"),
      );
      bytes = await get(url);
    }
    assert(!used.has(url), "Duplicate wrapper " + url);
    used.add(url);
    const art = await sharp(bytes)
      .png({ palette: true })
      .toBuffer({ resolveWithObject: true });
    assert(
      art.info.width >= 100 && art.info.height > art.info.width,
      "Invalid wrapper " + pack,
    );
    await stage(path, art.data);
  }
  for (const { set, rows, packs } of data.catalog) {
    if (!packs.length || base.sets[set]) continue;
    const code = toLimitlessSetId(set);
    const pending = rows.filter((row) => !row[4]);
    async function worker() {
      while (pending.length) {
        const [num] = pending.pop();
        const n = String(num).padStart(3, "0");
        const bytes = await get(
          "https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/pocket/" +
            code +
            "/" +
            code +
            "_" +
            n +
            "_EN_SM.webp",
        );
        const { data: jpg, info } = await sharp(bytes)
          .jpeg({ quality: 90 })
          .toBuffer({ resolveWithObject: true });
        assert(
          info.width >= 120 && info.height > info.width,
          "Invalid card image " + set + "-" + n,
        );
        await stage("assets/cards/" + set + "/" + n + ".jpg", jpg);
      }
    }
    const workers = await Promise.allSettled(Array.from({ length: 4 }, worker));
    for (const w of workers) if (w.status === "rejected") throw w.reason;
    data.local[set] = Math.max(...rows.map((r) => r[0]));
  }
}

export async function refresh() {
  const read = async (path) =>
    JSON.parse(await readFile("src/" + path + ".json", "utf8"));
  const base = inventory(await read("catalog"), await read("offerings"));
  const [cardsRoot, rateRoot] = await Promise.all([
    revision("flibustier/pokemon-tcg-pocket-database", "main"),
    revision("Vociferix/ptcgp-data", "master"),
  ]);
  const [cards, groups, provider] = await Promise.all([
    json(cardsRoot + "dist/cards.json"),
    json(cardsRoot + "dist/sets.json"),
    json("https://api.dotgg.gg/cgfw/getcards?game=pokepocket"),
  ]);
  const { data, wrappers } = buildCatalog(
    cards,
    groups,
    provider,
    new Date().toISOString().slice(0, 10),
  );
  const rates = await offerings(
    data,
    rateRoot.split("/").at(-2),
    async (path) => (await get(rateRoot + path)).toString(),
    dittobase(get),
  );
  console.log(
    "Compared",
    Object.values(rates.verified).flat().length,
    "card/pack combinations against Dittobase across",
    Object.keys(rates.verified).length,
    "packs.",
  );
  checkPrevious(base, data, rates);
  const state = inventory(data, rates);
  let previous;
  if (process.env.PAGES_URL) {
    const url = process.env.PAGES_URL.replace(/\/$/, "");
    const raw = await get(url + "/catalog-state.json", true);
    if (raw) {
      previous = JSON.parse(raw);
      checkPrevious(
        previous,
        data,
        rates,
        process.env.GITHUB_EVENT_NAME === "schedule",
      );
    } else if (process.env.GITHUB_EVENT_NAME === "schedule")
      throw Error(
        "Missing deployed catalog. Run a manual Pages build to initialize it.",
      );
  }
  console.log(
    data.catalog.length,
    "sets,",
    Object.keys(rates.tables).length,
    "packs validated",
  );
  if (
    previous?.hash === state.hash &&
    process.env.GITHUB_EVENT_NAME === "schedule"
  ) {
    console.log("No changes since the last deployment.");
    return;
  }
  await mkdir(".cache", { recursive: true });
  const dir = await mkdtemp(".cache/refresh-");
  const outputs = [];
  const stage = async (path, bytes) => {
    await mkdir(dirname(dir + "/" + path), { recursive: true });
    await writeFile(dir + "/" + path, bytes);
    outputs.push(path);
  };
  try {
    await stageArt(stage, wrappers, data, base);
    await stage("src/offerings.json", JSON.stringify(rates) + "\n");
    await stage("src/catalog.json", JSON.stringify(data));
    if (process.env.PAGES_URL)
      await stage("public/catalog-state.json", JSON.stringify(state));
    if (process.argv.includes("--check")) return;
    // Only add assets. Rates precede the catalog so existing packs always have coverage.
    for (const path of outputs) {
      await mkdir(dirname(path), { recursive: true });
      await rename(dir + "/" + path, path);
    }
    if (process.env.GITHUB_OUTPUT)
      await appendFile(process.env.GITHUB_OUTPUT, "deploy=true\n");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await refresh().catch(async (error) => {
    if (process.env.GITHUB_STEP_SUMMARY) {
      const reason = error.message
        .split("\n")[0]
        .replace(/[^a-zA-Z0-9 .,:/_()-]/g, " ")
        .slice(0, 300);
      await appendFile(
        process.env.GITHUB_STEP_SUMMARY,
        "### Catalog refresh blocked\n\n" +
          reason +
          "\n\nThe live catalog was left unchanged. Check the refresh logs before running a manual deployment.\n",
      );
    }
    throw error;
  });
