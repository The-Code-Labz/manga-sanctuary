/**
 * Queue-only MangaFire import. Admin-gated. Inserts an `import_jobs` row; the
 * mesh-side `import-poller` claims it, pulls chapters via mangafire-puller and
 * re-hosts pages into `chapter-images`. Nothing is translated here.
 *
 *   POST /  { manga_id, source_url, lang?, chapter_from?, chapter_to? }
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsResponse, jsonResponse } from "../_shared/manga-sanctuary/utils.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const SCHEMA = "manga_sanctuary";

class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function pg(path: string, opts: { method?: string; query?: string; body?: unknown; prefer?: string } = {}): Promise<unknown> {
  if (!SUPABASE_URL || !SERVICE_KEY) throw new ApiError("Server misconfigured", 500);
  const headers: Record<string, string> = {
    apikey: SERVICE_KEY,
    Authorization: `Bearer ${SERVICE_KEY}`,
    "Content-Profile": SCHEMA,
    "Accept-Profile": SCHEMA,
  };
  if (opts.prefer) headers["Prefer"] = opts.prefer;
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}${opts.query ? `?${opts.query}` : ""}`, {
    method: opts.method ?? "GET",
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new ApiError(`Database error (${res.status}): ${(await res.text().catch(() => "")).slice(0, 500)}`, 502);
  if (res.status === 204) return null;
  return await res.json().catch(() => null);
}

async function requireAdmin(req: Request): Promise<{ id: string }> {
  const jwt = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!jwt) throw new ApiError("Missing Supabase session token", 401);
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${jwt}`, apikey: SERVICE_KEY },
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  const user = res && res.ok ? await res.json().catch(() => null) : null;
  if (!user?.id) throw new ApiError("Invalid or expired session", 401);
  const roles = await pg("user_roles", { query: `user_id=eq.${encodeURIComponent(user.id)}&role=eq.admin&select=id&limit=1` }) as unknown[] | null;
  if (!roles?.length) throw new ApiError("Admin only", 403);
  return { id: user.id };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function num(v: unknown): number | null | undefined {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

async function queueImport(req: Request): Promise<Response> {
  const user = await requireAdmin(req);
  const body = await req.json().catch(() => ({}));
  const mangaId = typeof body.manga_id === "string" ? body.manga_id.trim() : "";
  const sourceUrl = typeof body.source_url === "string" ? body.source_url.trim() : "";
  const lang = typeof body.lang === "string" && body.lang.trim() ? body.lang.trim().toLowerCase() : "en";
  const from = num(body.chapter_from);
  const to = num(body.chapter_to);

  if (!UUID.test(mangaId)) return jsonResponse({ success: false, reason: "invalid_manga_id" }, 400);
  let host = "";
  let path = "";
  try {
    const u = new URL(sourceUrl);
    host = u.hostname;
    path = u.pathname;
    if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error();
  } catch {
    return jsonResponse({ success: false, reason: "invalid_source_url" }, 400);
  }
  if (!(host === "mangafire.to" || host.endsWith(".mangafire.to")) || !path.startsWith("/title/")) {
    return jsonResponse({ success: false, reason: "source_url_must_be_mangafire_title" }, 400);
  }
  if (from === undefined || to === undefined) return jsonResponse({ success: false, reason: "invalid_chapter_range" }, 400);
  if (from !== null && to !== null && from > to) return jsonResponse({ success: false, reason: "invalid_chapter_range" }, 400);

  const mangaRows = await pg("manga", { query: `id=eq.${mangaId}&select=id&limit=1` }) as unknown[] | null;
  if (!mangaRows?.length) return jsonResponse({ success: false, reason: "manga_not_found" }, 404);

  const active = await pg("import_jobs", {
    query: `manga_id=eq.${mangaId}&status=in.(queued,running)&select=id,status&limit=1`,
  }) as { id: string; status: string }[] | null;
  if (active?.length) return jsonResponse({ success: true, reused: true, job: active[0] });

  const rows = await pg("import_jobs", {
    method: "POST",
    prefer: "return=representation",
    body: { manga_id: mangaId, source: "mangafire", source_url: sourceUrl, lang, chapter_from: from, chapter_to: to, status: "queued", requested_by: user.id },
  }) as { id: string }[] | null;
  if (!rows?.[0]) return jsonResponse({ success: false, reason: "job_create_failed" }, 500);
  return jsonResponse({ success: true, job: rows[0] });
}

serve(async (req) => {
  if (req.method === "OPTIONS") return corsResponse();
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);
  try {
    return await queueImport(req);
  } catch (err) {
    if (err instanceof ApiError) return jsonResponse({ error: err.message }, err.status);
    console.error("manga-import-mangafire error:", err);
    return jsonResponse({ error: "Internal error", detail: err instanceof Error ? err.message : String(err) }, 500);
  }
});
