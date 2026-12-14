import Papa from "papaparse";
import { normalize, type Counts } from "./rank.ts";

function quantity(value: unknown) {
  if (
    (typeof value !== "string" && typeof value !== "number") ||
    !/^\d+$/.test(String(value)) ||
    !Number.isSafeInteger(Number(value))
  )
    throw Error("Expected whole-number card counts.");
  return Number(value);
}

export function readCards(text: string, aliases: Map<string, string>) {
  const raw: Counts = Object.create(null);
  const add = (id: unknown, n: unknown) => {
    if (typeof id !== "string" || !/^([a-zA-Z0-9-]+)-(\d{1,3})$/.test(id))
      throw Error("Expected card IDs like A1-001.");
    const key = id
      .replace(/^P-([A-Z])-/, "PROMO-$1-")
      .replace(/\d+$/, (x) => x.padStart(3, "0"));
    raw[key] = (raw[key] || 0) + quantity(n);
  };
  const source = text.trim();
  if (source.startsWith("{") || source.startsWith("[")) {
    const json = JSON.parse(source);
    const rows = json.collection ?? json;
    if (Array.isArray(rows)) {
      for (const row of rows)
        add(row.card ?? row.id, row.total ?? row.count ?? row.quantity);
    } else for (const [id, n] of Object.entries(rows)) add(id, n);
  } else {
    const result = Papa.parse<string[]>(source, {
      skipEmptyLines: "greedy",
      delimitersToGuess: [",", ";", "\t"],
    });
    if (result.errors.length || !result.data.length)
      throw Error("Couldn’t read CSV. Check the file format.");
    const [header, ...lines] = result.data;
    const columns = header.map((x) => x.toLowerCase().replace(/[ _-]/g, ""));
    // DotGG’s Pocket export identifies cards by set and number. Its generic
    // export uses CardId, and some other trackers use Card for the name.
    const set = columns.indexOf("set");
    const number = columns.indexOf("number");
    const cardId = columns.indexOf("cardid");
    const splitId = cardId < 0 && set >= 0 && number >= 0;
    const id =
      cardId >= 0
        ? cardId
        : columns.findIndex((s) => s === "id" || s === "card");
    const total = columns.findIndex((s) =>
      ["total", "count", "quantity", "owned", "amount"].includes(s),
    );
    const normal = columns.findIndex((s) => ["normal", "standard"].includes(s));
    const foil = columns.indexOf("foil");
    if ((!splitId && id < 0) || (total < 0 && normal < 0))
      throw Error("Expected card and count columns or a DotGG collection CSV.");
    for (const row of lines) {
      if (row.length !== columns.length)
        throw Error("Incomplete CSV row. Your collection is unchanged.");
      const count =
        total >= 0
          ? quantity(row[total].trim())
          : quantity(row[normal].trim()) +
            (foil < 0 ? 0 : quantity(row[foil].trim() || "0"));
      const card = splitId
        ? row[set].trim() + "-" + row[number].trim()
        : row[id].trim();
      add(card, count);
    }
  }
  const { counts, unknown } = normalize(raw, aliases);
  if (unknown)
    throw Error(
      unknown + " unrecognized card IDs. Your collection is unchanged.",
    );
  if (!Object.keys(counts).length)
    throw Error(
      "No owned cards found. Sync your game on DotGG first if your collection is empty.",
    );
  return counts;
}
