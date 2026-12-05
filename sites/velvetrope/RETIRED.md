# velvetrope is RETIRED — do not revive it

Retired 2026-12-05 at the request of @heika.dog, who had iterated on it and
asked the bot to retire it (they said they'd asked for permission).

## What it was

schizanon.bsky.social asked for a site to sign in with Bluesky, list your
moderation lists publicly, and let other users request to be added to or
removed from one, with an approve/deny queue for the owner. Requests and
decisions were `net.bisks.velvetrope.*` records in each user's own PDS.

## Why it was retired

It doesn't work as a concept with PDSes: a request lives in the requester's
repo, and the list owner has no index to find it. Cross-account queues can't be
assembled without a global indexer. The only person who would have used it
was its owner.

## What retiring it did

- Worker code, `wrangler.toml`, OAuth client metadata and fonts removed; the
  site is now a hosted static stub.
- Published lexicons at `apex/public/lexicons/net.bisks.velvetrope.*` are left
  in place so existing records still resolve to a schema.

Still to do (needs the Cloudflare account): delete the old Worker
`atprotozoa-velvetrope` and its `velvetrope.bisks.net/*` route so the hosted
stub is what answers the hostname.
