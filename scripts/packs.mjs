import { readFileSync, mkdirSync, statSync } from "node:fs";
import sharp from "sharp";
mkdirSync("public/packs", { recursive: true });
for (const { set, packs } of JSON.parse(
  readFileSync("src/catalog.json", "utf8"),
).catalog) {
  for (const [key] of packs) {
    const src = "assets/sets/" + set + "/pack_" + key + ".png";
    for (const height of [512, 136]) {
      const path =
        "public/packs/" +
        set +
        "-" +
        key +
        (height === 136 ? "-sm" : "") +
        ".webp";
      if (
        statSync(path, { throwIfNoEntry: false })?.mtimeMs >=
        statSync(src).mtimeMs
      )
        continue;
      await sharp(src)
        .resize({ height, withoutEnlargement: true })
        .webp({ quality: 84 })
        .toFile(path);
    }
  }
}
