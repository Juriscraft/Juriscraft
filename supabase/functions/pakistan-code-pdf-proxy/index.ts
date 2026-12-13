import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// Strict relay for official Pakistan Code PDF files.
// TLS certificate validation remains enabled by default.

const ALLOWED_HOSTS = new Set(["pakistancode.gov.pk", "www.pakistancode.gov.pk"]);
const MAX_REDIRECTS = 2;
const MAX_PDF_BYTES = 40 * 1024 * 1024;
const ALLOWED_ORIGIN = "https://juriscraftpakistan.com";

function corsHeaders(origin: string | null): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin === "null" ? "null" : ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Range, apikey, Authorization",
    "Access-Control-Expose-Headers": "Accept-Ranges, Content-Length, Content-Range, Content-Type, Content-Disposition, X-Source-Attribution",
    "Vary": "Origin",
  };
}

function jsonError(status: number, message: string, origin: string | null): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function validOfficialUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.port || url.username || url.password) return null;
    if (!ALLOWED_HOSTS.has(url.hostname.toLowerCase())) return null;
    if (!/^\/pdffiles\/[^/]+\.pdf$/i.test(url.pathname)) return null;
    return url;
  } catch {
    return null;
  }
}

async function fetchOfficialPdf(url: URL, request: Request, redirects = 0): Promise<Response> {
  const upstream = await fetch(url, {
    method: "GET",
    headers: {
      "User-Agent": "JurisCraft-Official-Source-Relay/3.0",
      "Accept": "application/pdf",
      ...(request.headers.get("Range") ? { "Range": request.headers.get("Range")! } : {}),
    },
    redirect: "manual",
  });

  if (upstream.status >= 300 && upstream.status < 400) {
    if (redirects >= MAX_REDIRECTS) throw new Error("Too many upstream redirects");
    const location = upstream.headers.get("Location");
    const nextUrl = location ? validOfficialUrl(new URL(location, url).toString()) : null;
    if (!nextUrl) throw new Error("Untrusted upstream redirect");
    return fetchOfficialPdf(nextUrl, request, redirects + 1);
  }

  if (!upstream.ok) return new Response(null, { status: upstream.status, headers: upstream.headers });

  const mediaType = (upstream.headers.get("content-type") || "").split(";", 1)[0].trim().toLowerCase();
  if (mediaType !== "application/pdf") return jsonError(415, "Official source did not return application/pdf", request.headers.get("Origin"));

  const contentLength = Number(upstream.headers.get("content-length") || "0");
  if (contentLength > MAX_PDF_BYTES) return jsonError(413, "Official PDF exceeds the size limit", request.headers.get("Origin"));

  const headers = new Headers(corsHeaders(request.headers.get("Origin")));
  headers.set("Content-Type", "application/pdf");
  headers.set("Content-Disposition", "inline; filename=official-pakistan-code.pdf");
  headers.set("Content-Location", url.toString());
  headers.set("Cache-Control", "public, max-age=3600, stale-while-revalidate=86400");
  headers.set("Accept-Ranges", "bytes");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Source-Attribution", "Government of Pakistan - pakistancode.gov.pk (Ministry of Law and Justice)");
  for (const name of ["content-length", "content-range", "etag", "last-modified"]) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(origin) });
  if (req.method !== "GET") return jsonError(405, "Only GET is supported", origin);
  const target = new URL(req.url).searchParams.get("url");
  if (!target) return jsonError(400, "Missing url query parameter", origin);
  const targetUrl = validOfficialUrl(target);
  if (!targetUrl) return jsonError(403, "Only HTTPS Pakistan Code PDF URLs are allowed", origin);
  try {
    return await fetchOfficialPdf(targetUrl, req);
  } catch (error) {
    console.error("Official PDF relay failed", error);
    return jsonError(502, "Official PDF could not be fetched securely", origin);
  }
});
