/**
 * XHTTPRelay >> Deno Deploy
 * Port of XHTTPRelayFastly by B3hnamR
 * https://github.com/B3hnamR/XHTTPRelayFastly
 *
 * Runtime : Deno Deploy (V8 isolates)
 * Reads config from environment variables:
 *   TARGET_BASE     — full URL of XHTTP inbound, e.g. https://example.com:443
 *   TARGET_HOSTNAME — SNI / Host header override, e.g. example.com
 *   RELAY_PATH      — path prefix for relay, e.g. /api
 *
 * Set env vars in Deno Deploy dashboard:
 *   console.deno.com → Project → Settings → Environment Variables
 */

// ── Runtime constants ─────────────────────────────────────────────────────────
const TARGET_BASE: string     = "https://conf.weareglad.xyz:5555"//Deno.env.get("TARGET_BASE")     ?? "";
const TARGET_HOSTNAME: string = "conf.weareglad.xyz"//Deno.env.get("TARGET_HOSTNAME") ?? "";
const RELAY_PATH: string      = "/api"//Deno.env.get("RELAY_PATH")      ?? "/api";

// Hop-by-hop and platform-specific headers that must not be forwarded
const BLOCKED_HEADERS = new Set([
  "host",
  "connection",
  "keep-alive",
  "transfer-encoding",
  "te",
  "trailer",
  "upgrade",
  "proxy-authenticate",
  "proxy-authorization",
  "cdn-loop",
  "x-real-ip",
]);

// ── Build headers for upstream request ───────────────────────────────────────
function buildUpstreamHeaders(incoming: Headers): Headers {
  const out = new Headers();
  incoming.forEach((value, key) => {
    if (!BLOCKED_HEADERS.has(key.toLowerCase())) {
      out.set(key, value);
    }
  });
  if (TARGET_HOSTNAME) {
    out.set("host", TARGET_HOSTNAME);
  }
  return out;
}

// ── Build headers for client response ────────────────────────────────────────
function buildResponseHeaders(upstream: Headers): Headers {
  const out = new Headers();
  upstream.forEach((value, key) => {
    if (!BLOCKED_HEADERS.has(key.toLowerCase())) {
      out.set(key, value);
    }
  });
  out.set("cache-control", "no-store");
  return out;
}

// ── Main request handler ──────────────────────────────────────────────────────
async function handleRequest(request: Request): Promise<Response> {
  if (!TARGET_BASE) {
    return new Response(
      "Relay misconfigured: TARGET_BASE is not set.\n" +
      "Set it in Deno Deploy dashboard → Project → Settings → Environment Variables.",
      { status: 503 }
    );
  }

  const incomingUrl  = new URL(request.url);
  const incomingPath = incomingUrl.pathname;

  if (RELAY_PATH && !incomingPath.startsWith(RELAY_PATH)) {
    return new Response("Not found.", { status: 404 });
  }

  const upstreamUrl =
    TARGET_BASE.replace(/\/+$/, "") +
    incomingPath +
    (incomingUrl.search ?? "");

  const upstreamReq = new Request(upstreamUrl, {
    method:  request.method,
    headers: buildUpstreamHeaders(request.headers),
    body:    ["GET", "HEAD"].includes(request.method) ? null : request.body,
    redirect: "manual",
  });

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(upstreamReq);
  } catch (err) {
    console.error("[XHTTPRelay] upstream fetch error:", err);
    return new Response(`Relay upstream error: ${(err as Error).message}`, {
      status: 502,
    });
  }

  return new Response(upstreamRes.body, {
    status:  upstreamRes.status,
    headers: buildResponseHeaders(upstreamRes.headers),
  });
}

// ── Boot ──────────────────────────────────────────────────────────────────────
Deno.serve(handleRequest);
