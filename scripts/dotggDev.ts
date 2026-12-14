import type { Connect } from "vite";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { readExport } from "../supabase/functions/_shared/dotgg.ts";

export function dotggDev(server: { middlewares: Connect.Server }) {
  mkdirSync(".cache", { recursive: true });
  const file = ".cache/dotgg-key";
  if (!existsSync(file))
    writeFileSync(file, randomBytes(32).toString("hex"), {
      mode: 0o600,
      flag: "wx",
    });
  const key = readFileSync(file, "utf8");
  server.middlewares.use("/api/dotgg", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    const host = req.headers.host || "";
    if (
      req.method !== "POST" ||
      !/^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(host) ||
      req.headers.origin !== "http://" + host ||
      req.headers["content-type"] !== "application/json"
    ) {
      res.statusCode = 403;
      res.end("{}");
      return;
    }
    try {
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 2048) throw Error("Invalid request.");
      }
      const body = JSON.parse(raw);
      res.end(JSON.stringify(await readExport(body, body.owner, key)));
    } catch (e) {
      res.statusCode = 400;
      res.end(
        JSON.stringify({
          error:
            e instanceof Error && !(e instanceof SyntaxError)
              ? e.message
              : "Invalid request.",
        }),
      );
    }
  });
}
