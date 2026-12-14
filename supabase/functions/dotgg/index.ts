import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { getAuthToken, verifyClerkJwt } from "../_shared/auth.ts";
import { readExport } from "../_shared/dotgg.ts";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const reply = (data: unknown, status = 200) =>
  Response.json(data, { headers, status });
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return reply({ error: "POST required." }, 405);
  let owner: string;
  try {
    owner = await verifyClerkJwt(getAuthToken(req));
  } catch {
    return reply({ error: "Sign in to PocketDex to sync." }, 401);
  }
  const raw = await req.text();
  if (raw.length > 2048) return reply({ error: "Invalid request." }, 400);
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return reply({ error: "Invalid request." }, 400);
  }
  try {
    return reply(
      await readExport(body, owner, Deno.env.get("DOTGG_EXPORT_KEY") ?? ""),
    );
  } catch (e) {
    return reply(
      { error: e instanceof Error ? e.message : "Sync failed." },
      400,
    );
  }
});
