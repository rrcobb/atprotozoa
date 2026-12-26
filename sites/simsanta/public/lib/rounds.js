// Likes on the signup post, as records, filtered to those made before the lock.
import { backlinkRecords, SOURCES } from "./microcosm.js";
import { tidToMs } from "./draw.js";

// lockMs = 0 means "no lock yet": everything counts. A like's time comes from
// its TID rkey, which is the record's creation clock.
export async function likerRecords(postUri, lockMs) {
  const recs = await backlinkRecords(postUri, SOURCES.likers);
  if (!lockMs) return recs;
  return recs.filter((r) => {
    const ms = tidToMs(r.rkey);
    return ms !== null && ms <= lockMs;
  });
}
