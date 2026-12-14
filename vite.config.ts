import { defineConfig } from "vite";
import { dotggDev } from "./scripts/dotggDev.ts";
import react from "@vitejs/plugin-react";
import { copyFileSync, cpSync } from "node:fs";
export default defineConfig({
  plugins: [
    react(),
    {
      name: "dotgg-export",
      configureServer: dotggDev,
      configurePreviewServer: dotggDev,
    },
    {
      name: "card-images",
      writeBundle() {
        for (const dir of ["cards", "ui"])
          cpSync("assets/" + dir, "dist/assets/" + dir, { recursive: true });
        copyFileSync(".nojekyll", "dist/.nojekyll");
      },
    },
  ],
  server: {
    port: 3000,
    fs: {
      deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/.cache/**"],
    },
  },
  preview: { port: 3000 },
});
