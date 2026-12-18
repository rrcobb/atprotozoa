// simpack Worker — simpack.bisks.net
//
// /api/labels?cursor=N relays ONE page of com.atproto.label.queryLabels from
// the mods.ver.ooo labeler (it sends no CORS headers) and keeps only the
// simcluster label values, so the page stays small. The browser walks the
// cursor until it comes back empty; paging stays in the browser so no single
// Worker request needs more than one subrequest. Everything else is static.

export interface Env {
  ASSETS: { fetch: (req: Request) => Promise<Response> };
}

const LABELER = "https://mods.ver.ooo";
const LABELER_DID = "did:plc:oz2totnf4oo4sj3n7yxvot57";
const WANTED = new Set(["simcluster", "simcluster-friends"]);
// The labeler's own page-size ceiling for queryLabels.
const PAGE = 250;

const CORS = { "access-control-allow-origin": "*" };

async function labels(url: URL): Promise<Response> {
  const cursor = (url.searchParams.get("cursor") || "0").replace(/[^0-9]/g, "") || "0";
  const upstream =
    `${LABELER}/xrpc/com.atproto.label.queryLabels?uriPatterns=*&sources=${LABELER_DID}` +
    `&limit=${PAGE}&cursor=${cursor}`;
  const r = await fetch(upstream, { cf: { cacheTtl: 60, cacheEverything: true } as unknown as Record<string, unknown> });
  if (!r.ok) return new Response(JSON.stringify({ error: `labeler ${r.status}` }), { status: 502, headers: { ...CORS, "content-type": "application/json" } });
  const j = (await r.json()) as { cursor?: string; labels?: Array<{ uri: string; val: string; cts: string; neg?: boolean; exp?: string }> };
  const keep = (j.labels || [])
    .filter((l) => WANTED.has(l.val) && l.uri.startsWith("did:"))
    .map((l) => ({ uri: l.uri, val: l.val, cts: l.cts, neg: !!l.neg, exp: l.exp }));
  return new Response(JSON.stringify({ cursor: j.cursor || "", labels: keep }), {
    headers: { ...CORS, "content-type": "application/json", "cache-control": "public, max-age=60" },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/labels") {
      try { return await labels(url); } catch (e) {
        return new Response(JSON.stringify({ error: String(e) }), { status: 502, headers: { ...CORS, "content-type": "application/json" } });
      }
    }
    return env.ASSETS.fetch(request);
  },
};
