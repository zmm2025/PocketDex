import fs from "node:fs";
import path from "node:path";
import { CACHE_ROOT, USER_AGENT } from "./config.mjs";

const ensureDir = (dir) => fs.mkdirSync(dir, { recursive: true });

const cachePathFor = (provider, key) =>
  path.join(CACHE_ROOT, provider, key.replace(/[^a-z0-9._-]+/gi, "_"));

export const createHttpClient = ({ keepCache = false } = {}) => {
  const request = async (url, { provider = "http", cacheKey, responseType = "text" } = {}) => {
    const cachePath = cacheKey ? cachePathFor(provider, cacheKey) : null;
    if (keepCache && cachePath && fs.existsSync(cachePath)) {
      const body = fs.readFileSync(cachePath);
      return responseType === "buffer"
        ? body
        : responseType === "json"
          ? JSON.parse(body.toString("utf8"))
          : body.toString("utf8");
    }

    const response = await fetch(url, {
      headers: {
        Accept: responseType === "json" ? "application/json" : "*/*",
        "User-Agent": USER_AGENT,
      },
      redirect: "follow",
    });
    if (!response.ok) {
      throw new Error(`Request failed (${response.status}) for ${url}`);
    }
    const body = Buffer.from(await response.arrayBuffer());
    if (cachePath) {
      ensureDir(path.dirname(cachePath));
      fs.writeFileSync(cachePath, body);
    }
    return responseType === "buffer"
      ? body
      : responseType === "json"
        ? JSON.parse(body.toString("utf8"))
        : body.toString("utf8");
  };

  return {
    text: (url, options) => request(url, { ...options, responseType: "text" }),
    json: (url, options) => request(url, { ...options, responseType: "json" }),
    buffer: (url, options) => request(url, { ...options, responseType: "buffer" }),
  };
};

export const clearHttpCache = () => {
  if (fs.existsSync(CACHE_ROOT)) fs.rmSync(CACHE_ROOT, { recursive: true, force: true });
};
