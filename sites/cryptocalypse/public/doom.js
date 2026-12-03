// Scoring for the cryptocalypse clock. Pure functions, no DOM, so tests can run it.

// Each rule: a category label, a weight (how doomy one matching post is), a regex.
// "crypto" alone is deliberately absent: on bluesky it mostly means coins.
export const RULES = [
  { cat: "quantum", w: 3, re: /\b(q-?day|shor'?s algorithm|cryptographically[- ]relevant|harvest[- ]now,? decrypt[- ]later|store[- ]now,? decrypt[- ]later|post[- ]quantum|pqc|quantum[- ](safe|resistant|proof))\b/i },
  { cat: "quantum", w: 2, re: /\bquantum\b.{0,60}\b(break|breaks|broke|crack|cracks|cracked|threat|rsa|ecc|encryption|cryptograph\w*|qubits?)\b/i },
  { cat: "quantum", w: 2, re: /\b(break|crack|factor|factoring|factored)\b.{0,40}\b(rsa|elliptic curve|ecdsa|2048)\b/i },
  { cat: "broken", w: 3, re: /\b(sha-?1|md5|rc4|des|rsa|ecdsa|aes|tls|ssl)\b.{0,40}\b(broken|collision|vulnerab\w*|downgrade|deprecat\w*|exploit\w*)\b/i },
  { cat: "broken", w: 3, re: /\b(cryptograph\w*|crypto ?library|openssl|libssl|gnutls|boringssl|libgcrypt)\b.{0,50}\b(vulnerab\w*|flaw|bug|cve|broken|exploit\w*|zero-?day|backdoor\w*)\b/i },
  { cat: "broken", w: 2, re: /\b(side[- ]channel|padding oracle|timing attack|heartbleed|weak (keys?|rng|randomness)|nonce reuse|key recovery)\b/i },
  { cat: "leak", w: 3, re: /\b(private|signing|root|master|secret) keys?\b.{0,40}\b(leak\w*|stolen|steal|compromis\w*|exposed|published)\b/i },
  { cat: "leak", w: 2, re: /\b(certificate authority|root ca|ca)\b.{0,40}\b(compromis\w*|breach\w*|mis-?issu\w*|distrust\w*)\b/i },
  { cat: "leak", w: 2, re: /\b(password )?(database|db|hashes|hashed passwords?)\b.{0,30}\b(leak\w*|dump\w*|cracked)\b/i },
  { cat: "politics", w: 2, re: /\b(chat ?control|encryption ban|ban (on )?(end-to-end )?encryption|backdoor\w*.{0,30}encrypt\w*|encrypt\w*.{0,30}backdoor\w*|lawful access|going dark|client[- ]side scanning|crypto wars)\b/i },
  { cat: "politics", w: 1, re: /\bend-to-end encrypt\w*\b.{0,60}\b(ban\w*|outlaw\w*|undermin\w*|weaken\w*|mandat\w*)\b/i },
  { cat: "doom", w: 1, re: /\b(cryptocalypse|crypto-?apocalypse|encryption (is )?(dead|doomed|broken)|cryptography (is )?(dead|doomed|broken))\b/i },
];

export function classify(text) {
  const hits = [];
  const seen = new Set();
  for (const r of RULES) {
    if (r.re.test(text) && !seen.has(r.cat)) {
      seen.add(r.cat);
      hits.push({ cat: r.cat, w: r.w });
    }
  }
  return hits;
}

// Total doom weight of one post: the strongest category counts in full, extra
// categories add half each, so a post can't pile on by repeating itself.
export function postWeight(hits) {
  if (!hits.length) return 0;
  const ws = hits.map((h) => h.w).sort((a, b) => b - a);
  return ws[0] + ws.slice(1).reduce((s, w) => s + w / 2, 0);
}

// Doom index = weighted hits per 10,000 posts scanned. Normalising by posts
// seen means the clock tracks how much of the stream is about this, not how
// busy the firehose is.
export function doomIndex(weightSum, postsScanned) {
  if (postsScanned < 500) return 0;
  return (weightSum / postsScanned) * 10000;
}

export const BASE_SECONDS = 600; // quiet stream: ten minutes to midnight
export const FLOOR_SECONDS = 5;  // never quite midnight; the clock keeps ticking
export const SCALE = 25;         // index at which the clock has lost ~63% of its margin (a guess, tuned by eye)

export function secondsToMidnight(index) {
  const s = BASE_SECONDS * Math.exp(-index / SCALE);
  return Math.max(FLOOR_SECONDS, Math.round(s));
}

export function label(seconds) {
  const m = Math.floor(seconds / 60), s = seconds % 60;
  return m > 0 ? `${m} min ${String(s).padStart(2, "0")} s` : `${s} s`;
}

export function mood(seconds) {
  if (seconds > 480) return "calm. the ciphers hold.";
  if (seconds > 300) return "uneasy. people are muttering about qubits.";
  if (seconds > 150) return "tense. somebody leaked a key.";
  if (seconds > 60) return "grim. the timeline smells like burning RSA.";
  return "midnight adjacent. rotate everything.";
}
