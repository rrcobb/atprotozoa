import test from "node:test";
import assert from "node:assert/strict";
import { starsText, isFilmDescription, yearFromDescription, summarize, buildRecord, normHandle, qidFromUri, filmUri, sortLogs, diaryStats } from "../public/lib/logic.js";

test("starsText", () => {
  assert.equal(starsText(10), "★★★★★");
  assert.equal(starsText(7), "★★★½");
  assert.equal(starsText(1), "½");
  assert.equal(starsText(undefined), "");
});

test("film descriptions", () => {
  assert.ok(isFilmDescription("1999 American film by David Fincher"));
  assert.ok(!isFilmDescription("1996 novel by Chuck Palahniuk"));
  assert.ok(!isFilmDescription("Topics referred to by the same term"));
  assert.ok(!isFilmDescription("Comic book by Chuck Palahniuk"));
  assert.equal(yearFromDescription("2006 Indian film by Vikram Chopra"), 2006);
});

test("uris round trip", () => assert.equal(qidFromUri(filmUri("Q190050")), "Q190050"));
test("handles", () => assert.equal(normHandle("  @Aly.Codes "), "aly.codes"));

test("summarize counts one vote per person, newest log wins", () => {
  const logs = [
    { did: "a", rating: 2, createdAt: "2026-01-01T00:00:00Z" },
    { did: "a", rating: 10, createdAt: "2026-02-01T00:00:00Z", liked: true },
    { did: "b", rating: 7, createdAt: "2026-01-05T00:00:00Z" },
    { did: "c", createdAt: "2026-01-06T00:00:00Z" },
  ];
  const s = summarize(logs);
  assert.equal(s.people, 3);
  assert.equal(s.rated, 2);
  assert.equal(s.hearts, 1);
  assert.equal(s.avg, (10 + 7) / 2 / 2);
  assert.equal(s.hist[9], 1);
});

test("sortLogs newest watch date first", () => {
  const out = sortLogs([{ watchedOn: "2026-01-01", createdAt: "x" }, { watchedOn: "2026-03-01", createdAt: "y" }]);
  assert.equal(out[0].watchedOn, "2026-03-01");
});

test("buildRecord omits empties", () => {
  const r = buildRecord({ film: { uri: "u", title: "T" }, rating: 0, review: "  ", spoilers: true, watchedOn: "bad" });
  assert.deepEqual(Object.keys(r).sort(), ["$type", "createdAt", "film"]);
  const r2 = buildRecord({ film: { uri: "u", title: "T", year: 1999 }, rating: 8, review: "good", spoilers: true, liked: true, watchedOn: "2026-05-01" });
  assert.equal(r2.rating, 8); assert.equal(r2.spoilers, true); assert.equal(r2.film.year, 1999);
});

test("diaryStats", () => {
  const s = diaryStats([{ film: { uri: "a" }, rating: 8 }, { film: { uri: "a" }, rating: 6, liked: true }, { film: { uri: "b" } }]);
  assert.equal(s.films, 2); assert.equal(s.entries, 3); assert.equal(s.avg, 3.5); assert.equal(s.hearts, 1);
});
