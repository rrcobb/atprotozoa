// parse.js — pure helpers: is this chat message a moderation outcome saying a
// reported account was taken down, and which account(s) does it name?
// No DOM, no network: tested by tests/parse.test.mjs.

const TAKEDOWN = /(taken down|take[sn]? down|took down|takedown|suspend(ed|ing)?|banned|terminated|removed (the |this )?(account|from bluesky)|permanently (removed|disabled|deactivated)|account (was |has been |is )?(removed|disabled|deactivated))/i;
// Outcomes where the report was looked at but the account stayed up.
const NO_ACTION = /(no (violation|action)|not (a )?violat|did not (find|violate)|didn['’]?t (find|violate)|unable to (find|take)|not taking action|decided not to|no further action|not been taken down|wasn['’]?t taken down|was not taken down)/i;

const HANDLE_RE = /@([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+)/gi;
const PROFILE_RE = /bsky\.app\/profile\/([^\s/?#)]+)/gi;
const DID_RE = /\bdid:(?:plc:[a-z2-7]{24}|web:[a-z0-9.\-%:]+)/gi;

export function isTakedown(text) {
  if (!text) return false;
  return TAKEDOWN.test(text) && !NO_ACTION.test(text);
}

// Every account a message names: mention facets (DIDs), @handles, profile
// URLs, bare DIDs. Returns [{ did?, handle? }], deduped, ignoring `ignore`
// (the viewer and the moderation account itself).
export function extractTargets(msg, ignore = []) {
  const skip = new Set(ignore.map((s) => String(s).toLowerCase()));
  const out = new Map();
  const add = (kind, v) => {
    v = String(v).replace(/[.,;:!?]+$/, "");
    if (!v || skip.has(v.toLowerCase())) return;
    const key = v.toLowerCase();
    if (!out.has(key)) out.set(key, kind === "did" ? { did: v } : { handle: v.toLowerCase() });
  };
  for (const f of msg.facets || []) {
    for (const feat of f.features || []) {
      if (feat.$type === "app.bsky.richtext.facet#mention" && feat.did) add("did", feat.did);
    }
  }
  const text = msg.text || "";
  for (const m of text.matchAll(HANDLE_RE)) add("handle", m[1]);
  for (const m of text.matchAll(PROFILE_RE)) add(m[1].startsWith("did:") ? "did" : "handle", m[1]);
  for (const m of text.matchAll(DID_RE)) add("did", m[0]);
  return [...out.values()];
}

// Walk messages (any order) into { trophies, skipped }. A trophy is one
// account, keyed by did when known else handle, with the message that
// announced it.
export function collectTrophies(messages, ignore = []) {
  const trophies = new Map();
  const skipped = [];
  for (const msg of messages) {
    if (!msg || !msg.text) continue;
    if (!isTakedown(msg.text)) { skipped.push(msg); continue; }
    const targets = extractTargets(msg, ignore);
    if (!targets.length) { skipped.push(msg); continue; }
    for (const t of targets) {
      const key = (t.did || t.handle).toLowerCase();
      const prev = trophies.get(key);
      if (!prev || (msg.sentAt && msg.sentAt < prev.sentAt)) {
        trophies.set(key, { ...t, sentAt: msg.sentAt || "", text: msg.text, id: msg.id });
      }
    }
  }
  return { trophies: [...trophies.values()], skipped };
}

export function tier(n) {
  if (n >= 100) return "bot-slayer legend";
  if (n >= 50) return "spam exterminator";
  if (n >= 25) return "bot hunter";
  if (n >= 10) return "pest control";
  if (n >= 3) return "neighborhood watch";
  if (n >= 1) return "first blood";
  return "unblooded";
}
