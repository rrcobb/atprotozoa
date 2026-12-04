// oauth.js — browser-side atproto OAuth (public client), for phantomzone.bisks.net.
//
// Forked from sites/mutechella/public/lib/oauth.js (same repo), trimmed to
// read-only rpc grants. Public client:
//   - token_endpoint_auth_method: none  -> no client_assertion anywhere
//   - PKCE + DPoP only (see oauth-jwt.js)
//   - transient auth state -> sessionStorage; the logged-in session -> IndexedDB
//
// Dedicated subdomain, served at the root, so MOUNT is always "".
//
// phantomzone never writes anything. Three read-only rpc grants:
//   - app.bsky.actor.getPreferences (muted words) goes straight to the user's
//     own PDS with no atproto-proxy header, but the PDS still checks the grant
//     against an aud, and a grant with no aud made it answer 403. `?aud=*`
//     matches whichever aud the PDS checks.
//   - app.bsky.graph.getMutes and app.bsky.feed.searchPosts are proxied to the
//     AppView (atproto-proxy: did:web:api.bsky.app#bsky_appview), so their
//     grants name that aud (`#` percent-encoded as %23).
// Blocks are public records read without auth. No repo: or blob: grants.
//
// If narrow rpc: scope ever gets rejected by a user's PDS as invalid_scope,
// the safe fallback is reverting this SCOPE and client-metadata.json's scope
// back to `atproto transition:generic` for this one site — see
// notes/50-oauth-scopes.md.

import {
  generateDPoPKeyPair,
  serializeDPoPKeyPair,
  deserializeDPoPKeyPair,
  createDPoPProof,
  generateCodeVerifier,
  computeCodeChallenge,
  generateState,
  jwtExp,
} from "./oauth-jwt.js";

const ORIGIN = location.origin; // https://phantomzone.bisks.net (or localhost in dev)
const MOUNT = ""; // canonical host is phantomzone.bisks.net, served at the root
// The client id URL was bumped from /client-metadata.json to /oauth-client-metadata.json:
// auth servers cache client metadata by URL, and one kept serving the earlier scope
// (no aud) after it changed, rejecting the new scope as "not declared".
export const CLIENT_ID = `${ORIGIN}${MOUNT}/oauth-client-metadata.json`;
export const REDIRECT_URI = `${ORIGIN}${MOUNT}/`; // must be listed in oauth-client-metadata.json
const SCOPE =
  "atproto rpc:app.bsky.actor.getPreferences?aud=* rpc:app.bsky.graph.getMutes?aud=did:web:api.bsky.app%23bsky_appview rpc:app.bsky.feed.searchPosts?aud=did:web:api.bsky.app%23bsky_appview rpc:app.bsky.graph.getListMutes?aud=did:web:api.bsky.app%23bsky_appview rpc:app.bsky.graph.getListBlocks?aud=did:web:api.bsky.app%23bsky_appview";

const BSKY_PUBLIC_API = "https://api.bsky.app";
const PLC_DIR = "https://plc.directory";

// --- identity resolution (handle -> DID -> PDS -> auth server) ---------------

export async function resolveHandle(handle) {
  const r = await fetch(
    `${BSKY_PUBLIC_API}/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(handle)}`,
  );
  if (!r.ok) return null;
  return (await r.json()).did || null;
}

// DID -> handle, via the DID doc's alsoKnownAs (`at://<handle>`). Reliable across
// did:plc and did:web; falls back to the DID string if nothing's found.
async function resolveHandleForDid(did) {
  try {
    let doc = null;
    if (did.startsWith("did:plc:")) {
      const r = await fetch(`${PLC_DIR}/${did}`);
      if (r.ok) doc = await r.json();
    } else if (did.startsWith("did:web:")) {
      const domain = did.replace("did:web:", "").replace(/:/g, "/");
      const r = await fetch(`https://${domain}/.well-known/did.json`);
      if (r.ok) doc = await r.json();
    }
    const aka = (doc?.alsoKnownAs || []).find((a) => a.startsWith("at://"));
    if (aka) return aka.slice("at://".length);
  } catch {}
  return did;
}

export async function resolvePds(did) {
  try {
    if (did.startsWith("did:plc:")) {
      const r = await fetch(`${PLC_DIR}/${did}`);
      if (r.ok) {
        const doc = await r.json();
        const pds = (doc.service || []).find(
          (s) => s.id === "#atproto_pds" || s.type === "AtprotoPersonalDataServer",
        );
        if (pds?.serviceEndpoint) return pds.serviceEndpoint;
      }
    } else if (did.startsWith("did:web:")) {
      const domain = did.replace("did:web:", "").replace(/:/g, "/");
      const r = await fetch(`https://${domain}/.well-known/did.json`);
      if (r.ok) {
        const doc = await r.json();
        const pds = (doc.service || []).find(
          (s) => s.id === "#atproto_pds" || s.type === "AtprotoPersonalDataServer",
        );
        if (pds?.serviceEndpoint) return pds.serviceEndpoint;
      }
    }
  } catch {}
  return null;
}

async function fetchJson(url) {
  const r = await fetch(url, { headers: { Accept: "application/json" } });
  if (!r.ok) throw new Error(`fetch ${url} failed (${r.status})`);
  return r.json();
}

async function discoverAuthServer(pdsUrl) {
  const resource = await fetchJson(
    `${pdsUrl.replace(/\/$/, "")}/.well-known/oauth-protected-resource`,
  );
  const authServerUrl = (resource.authorization_servers || [])[0];
  if (!authServerUrl) throw new Error("PDS advertises no authorization server");
  const metadata = await fetchJson(
    `${authServerUrl.replace(/\/$/, "")}/.well-known/oauth-authorization-server`,
  );
  return { authServerUrl, metadata };
}

// --- session storage (IndexedDB) ---------------------------------------------

const DB_NAME = "mutechella-oauth";
const STORE = "session";

function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbGet(key) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
    tx.onsuccess = () => resolve(tx.result ?? null);
    tx.onerror = () => reject(tx.error);
  });
}
async function idbSet(key, value) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite").objectStore(STORE).put(value, key);
    tx.onsuccess = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
async function idbDel(key) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite").objectStore(STORE).delete(key);
    tx.onsuccess = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getSession() {
  return idbGet("current");
}
export async function clearSession() {
  return idbDel("current");
}

// --- login: start the flow ---------------------------------------------------

export async function login(handleOrDid) {
  const did = handleOrDid.startsWith("did:")
    ? handleOrDid
    : await resolveHandle(handleOrDid);
  if (!did) throw new Error("could not resolve handle");
  const pdsUrl = await resolvePds(did);
  if (!pdsUrl) throw new Error("could not resolve PDS");

  const { authServerUrl, metadata } = await discoverAuthServer(pdsUrl);

  const codeVerifier = generateCodeVerifier();
  const codeChallenge = await computeCodeChallenge(codeVerifier);
  const state = generateState();
  const dpop = await generateDPoPKeyPair();
  const dpopSerialized = await serializeDPoPKeyPair(dpop);

  // Pushed Authorization Request. Public client: no client_assertion.
  const parEndpoint = metadata.pushed_authorization_request_endpoint;
  const parBody = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    response_type: "code",
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    state,
    scope: SCOPE,
    login_hint: handleOrDid,
  });

  let dpopProof = await createDPoPProof(dpop, "POST", parEndpoint);
  let parRes = await fetch(parEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", DPoP: dpopProof },
    body: parBody.toString(),
  });
  // The auth server usually rejects the first DPoP proof with a nonce to use.
  if (parRes.status === 400 || parRes.status === 401) {
    const nonce = parRes.headers.get("DPoP-Nonce");
    if (nonce) {
      dpopProof = await createDPoPProof(dpop, "POST", parEndpoint, nonce);
      parRes = await fetch(parEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", DPoP: dpopProof },
        body: parBody.toString(),
      });
    }
  }
  if (!parRes.ok) {
    const err = await parRes.text().catch(() => "");
    throw new Error(`PAR failed (${parRes.status}): ${err.slice(0, 300)}`);
  }
  const parData = await parRes.json();
  const dpopNonce = parRes.headers.get("DPoP-Nonce");

  // Stash what the callback needs. sessionStorage is fine — it's short-lived and
  // same-origin; the redirect returns to this same tab.
  sessionStorage.setItem(
    `oauth:${state}`,
    JSON.stringify({
      codeVerifier,
      dpop: dpopSerialized,
      did,
      pdsUrl,
      tokenEndpoint: metadata.token_endpoint,
      issuer: metadata.issuer,
      dpopNonce: dpopNonce || null,
      returnTo: location.pathname + location.search,
    }),
  );

  const authUrl =
    `${metadata.authorization_endpoint}?` +
    new URLSearchParams({ request_uri: parData.request_uri, client_id: CLIENT_ID });
  location.href = authUrl.toString();
}

// --- callback: exchange code for tokens --------------------------------------

// Call on page load at the redirect URI. Returns the session if this was an
// OAuth callback, or null if there's no ?code in the URL.
export async function completeLoginIfCallback() {
  const params = new URLSearchParams(location.search);
  const code = params.get("code");
  const state = params.get("state");
  const oauthErr = params.get("error");
  if (oauthErr) {
    cleanUrl();
    throw new Error(`authorization failed: ${oauthErr}`);
  }
  if (!code || !state) return null;

  const stashed = sessionStorage.getItem(`oauth:${state}`);
  if (!stashed) {
    cleanUrl();
    throw new Error("oauth state not found (already used or wrong tab)");
  }
  sessionStorage.removeItem(`oauth:${state}`);
  const s = JSON.parse(stashed);
  const dpop = await deserializeDPoPKeyPair(s.dpop);

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: REDIRECT_URI,
    code_verifier: s.codeVerifier,
    client_id: CLIENT_ID,
  });

  let dpopProof = await createDPoPProof(
    dpop,
    "POST",
    s.tokenEndpoint,
    s.dpopNonce || undefined,
  );
  let res = await fetch(s.tokenEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", DPoP: dpopProof },
    body: body.toString(),
  });
  if (res.status === 400 || res.status === 401) {
    const nonce = res.headers.get("DPoP-Nonce");
    if (nonce) {
      dpopProof = await createDPoPProof(dpop, "POST", s.tokenEndpoint, nonce);
      res = await fetch(s.tokenEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", DPoP: dpopProof },
        body: body.toString(),
      });
    }
  }
  if (!res.ok) {
    const err = await res.text().catch(() => "");
    cleanUrl();
    throw new Error(`token exchange failed (${res.status}): ${err.slice(0, 300)}`);
  }
  const tokens = await res.json();
  if (tokens.sub !== s.did) throw new Error("DID mismatch after token exchange");

  const finalNonce = res.headers.get("DPoP-Nonce") || s.dpopNonce || null;

  const handle = await resolveHandleForDid(tokens.sub);

  const session = {
    did: tokens.sub,
    handle,
    pdsUrl: s.pdsUrl,
    tokenEndpoint: s.tokenEndpoint,
    accessJwt: tokens.access_token,
    refreshJwt: tokens.refresh_token,
    accessExpiresAt:
      jwtExp(tokens.access_token) ||
      Math.floor(Date.now() / 1000) + (tokens.expires_in || 3600),
    dpop: s.dpop,
    dpopNonce: finalNonce,
    scope: tokens.scope || SCOPE,
  };
  await idbSet("current", session);
  // Land back on whatever page the user started the login from.
  history.replaceState({}, "", s.returnTo || `${MOUNT}/`);
  return session;
}

function cleanUrl() {
  const url = new URL(location.href);
  url.searchParams.delete("code");
  url.searchParams.delete("state");
  url.searchParams.delete("iss");
  history.replaceState({}, "", url.pathname + url.search);
}

// --- authenticated requests (DPoP-bound, with nonce retry) -------------------

// Refresh an expired access token using the stored refresh token. DPoP-bound,
// with the same nonce-retry dance as the initial token exchange. Mutates and
// persists `session` in place. Throws if the refresh token is itself dead (the
// caller should then send the user back through login).
// Single-flight: refresh tokens rotate, so two concurrent refreshes would burn
// the token and the loser gets a 400.
let refreshing = null;
export function refreshSession(session) {
  if (!refreshing) refreshing = doRefresh(session).finally(() => { refreshing = null; });
  return refreshing;
}

async function doRefresh(session) {
  const dpop = await deserializeDPoPKeyPair(session.dpop);
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: session.refreshJwt,
    client_id: CLIENT_ID,
  });
  const attempt = async (nonce) => {
    const proof = await createDPoPProof(dpop, "POST", session.tokenEndpoint, nonce);
    return fetch(session.tokenEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", DPoP: proof },
      body: body.toString(),
    });
  };
  let res = await attempt(session.dpopNonce || undefined);
  if (res.status === 400 || res.status === 401) {
    const nonce = res.headers.get("DPoP-Nonce");
    if (nonce) res = await attempt(nonce);
  }
  if (!res.ok) {
    const err = new Error(`session refresh failed (${res.status}) — please sign in again`);
    err.refreshFailed = true;
    throw err;
  }
  const tokens = await res.json();
  session.accessJwt = tokens.access_token;
  if (tokens.refresh_token) session.refreshJwt = tokens.refresh_token; // may rotate
  session.accessExpiresAt =
    jwtExp(tokens.access_token) ||
    Math.floor(Date.now() / 1000) + (tokens.expires_in || 3600);
  session.dpopNonce = res.headers.get("DPoP-Nonce") || session.dpopNonce;
  await idbSet("current", session);
  return session;
}

// Make a DPoP-authenticated request to the user's PDS. Refreshes the access token
// when it's expired (or when the server says invalid_token), handles the
// use_dpop_nonce challenge, and persists the rotated nonce.
//
// The DPoP proof's `htu` claim must be the target URI *without* the query
// string (RFC 9449 §4.2) — stripped here so callers can pass query params
// straight through without hand-rolling two URLs.
export async function dpopFetch(session, url, options = {}) {
  const method = options.method || "GET";
  const htu = url.split("#")[0].split("?")[0];

  // Proactive refresh: if the access token is expired (or within 30s), refresh
  // before spending a request on a guaranteed 401.
  const now = Math.floor(Date.now() / 1000);
  if (session.accessExpiresAt && session.accessExpiresAt <= now + 30) {
    // If the refresh fails, still try the current token: the expiry we read may
    // be wrong, and a real 401 below is handled by the invalid_token path.
    await refreshSession(session).catch(() => {});
  }

  const doFetch = async (nonce) => {
    const dpop = await deserializeDPoPKeyPair(session.dpop);
    const proof = await createDPoPProof(dpop, method, htu, nonce, session.accessJwt);
    return fetch(url, {
      ...options,
      headers: {
        ...(options.headers || {}),
        Authorization: `DPoP ${session.accessJwt}`,
        DPoP: proof,
      },
    });
  };

  let res = await doFetch(session.dpopNonce || undefined);

  // 401 handling: could be a DPoP nonce challenge OR an expired/invalid token.
  if (res.status === 401 || res.status === 400) {
    const nonce = res.headers.get("DPoP-Nonce");
    const errBody = await res.clone().text().catch(() => "");
    if (/invalid_token|expired/i.test(errBody)) {
      // token is dead — refresh and retry once.
      try {
        await refreshSession(session);
        res = await doFetch(session.dpopNonce || nonce || undefined);
      } catch {
        return res; // refresh failed; let caller surface the 401
      }
    } else if (nonce) {
      // Retry even when the challenge's nonce equals session.dpopNonce: parallel
      // requests (getPreferences + getMutes) share the session, so a sibling
      // may already have stored the fresh nonce while this request's proof was
      // signed with the stale one.
      session.dpopNonce = nonce;
      await idbSet("current", session);
      res = await doFetch(nonce);
      // The server can rotate again between attempts; one more try with its latest.
      const again = res.status === 401 ? res.headers.get("DPoP-Nonce") : null;
      if (again) {
        session.dpopNonce = again;
        await idbSet("current", session);
        res = await doFetch(again);
      }
    }
  }

  const rotated = res.headers.get("DPoP-Nonce");
  if (rotated && rotated !== session.dpopNonce) {
    session.dpopNonce = rotated;
    await idbSet("current", session);
  }
  return res;
}
