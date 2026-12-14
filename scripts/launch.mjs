import { existsSync } from "node:fs";
import { execSync, execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
if (
  !existsSync("node_modules/vite") ||
  !existsSync("node_modules/papaparse") ||
  !existsSync("node_modules/@fontsource-variable/nunito-sans")
)
  execSync("npm ci --no-audit --no-fund", { stdio: "inherit" });
await import("./packs.mjs");
const { createServer, loadEnv } = await import("vite");
// New worktrees don't inherit the main checkout's ignored development settings.
if (!existsSync(".env.local") && existsSync(".git")) {
  const root = dirname(
    resolve(
      execFileSync("git", ["rev-parse", "--git-common-dir"], {
        encoding: "utf8",
      }).trim(),
    ),
  );
  const env = loadEnv("development", root);
  for (const key of ["VITE_CLERK_PUBLISHABLE_KEY", "VITE_SUPABASE_URL"])
    process.env[key] ??= env[key] || "";
}
const server = await createServer({ server: { open: true } });
await server.listen();
server.printUrls();
