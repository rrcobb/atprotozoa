import test from "node:test";
import assert from "node:assert/strict";
import { plan, itemStatus, program, toICS, dayNum, weekday, dateStr } from "../public/lib/logic.js";

const mk = (id, slot, extra = {}) => ({ id, name: id, slot, ...extra });
const items = [
  mk("tee1", "top"), mk("tee2", "top"), mk("tee3", "top", { style: "french tuck" }),
  ...[4, 5, 6, 7, 8].map((n) => mk("tee" + n, "top")),
  mk("jeans", "bottom"), mk("chinos", "bottom"), mk("cords", "bottom"), mk("boots", "shoes"), mk("loafers", "shoes"),
];
const cfg = { mode: "indefinite", start: "2026-12-07", horizon: 14, slots: ["top", "bottom", "shoes"], laundryDays: [0] };
const status = (w = [], x = []) => itemStatus(items, w, x);

test("weekday math", () => {
  assert.equal(weekday(dayNum("2026-12-07")), 1); // monday
  assert.equal(dateStr(dayNum("2026-12-07") + 7), "2026-12-14");
});

test("a fortnight plans completely, one top per day, never over the wash cap", () => {
  const r = plan({ items, rules: [], status: status(), config: cfg });
  assert.equal(r.complete, true);
  assert.equal(r.days.length, 14);
  let since = {};
  for (const d of r.days) {
    assert.equal(d.items.length, 3);
    for (const id of d.items) since[id] = (since[id] || 0) + 1;
    if (d.laundry) since = {};
    assert.ok((since.tee1 || 0) <= 1 && (since.tee2 || 0) <= 1 && (since.tee3 || 0) <= 1 || d.laundry);
  }
});

test("avoid / requires / notOn / style rules hold", () => {
  const rules = [
    { kind: "avoid", a: "tee1", b: "jeans" },
    { kind: "requires", a: "tee2", b: "loafers" },
    { kind: "notOn", a: "chinos", days: [1, 2, 3, 4, 5] },
    { kind: "style", a: "tee3", style: "untucked", b: "jeans" },
  ];
  const r = plan({ items, rules, status: status(), config: cfg });
  assert.equal(r.complete, true);
  for (const d of r.days) {
    if (d.items.includes("tee1")) assert.ok(!d.items.includes("jeans"));
    if (d.items.includes("tee2")) assert.ok(d.items.includes("loafers"));
    const wd = weekday(dayNum(d.date));
    if (wd >= 1 && wd <= 5) assert.ok(!d.items.includes("chinos"));
    if (d.items.includes("tee3")) assert.equal(d.styles.tee3, d.items.includes("jeans") ? "untucked" : "french tuck");
  }
});

test("history counts: a dirty top is not worn again before laundry", () => {
  const r = plan({ items, rules: [], status: status([{ item: "tee1", date: "2026-12-06" }]), config: { ...cfg, horizon: 1 } });
  assert.ok(!r.days[0].items.includes("tee1"));
});

test("an impossible rule set reports the day instead of throwing", () => {
  const one = [mk("tee", "top"), mk("jeans", "bottom")];
  const r = plan({ items: one, rules: [{ kind: "avoid", a: "tee", b: "jeans" }], status: itemStatus(one, [], []), config: { ...cfg, slots: ["top", "bottom"], horizon: 3 } });
  assert.equal(r.complete, false);
  assert.ok(r.days.every((d) => d.items.length === 0 && d.problem));
});

test("rotation mode cycles and puts laundry on the last day", () => {
  const r = plan({ items, rules: [], status: status(), config: { ...cfg, mode: "rotation", rotationDays: 3 } });
  assert.equal(r.complete, true);
  assert.equal(r.days.length, 3);
  assert.equal(r.days[2].laundry, true);
  const ics = toICS(r, items, { repeats: 5 });
  assert.match(ics, /RRULE:FREQ=DAILY;INTERVAL=3;COUNT=5/);
});

test("ics is well-formed and the program prints", () => {
  const r = plan({ items, rules: [{ kind: "rest", a: "boots", n: 1 }], status: status(), config: cfg });
  const ics = toICS(r, items);
  assert.ok(ics.startsWith("BEGIN:VCALENDAR") && ics.trim().endsWith("END:VCALENDAR"));
  assert.ok(ics.split("\r\n").every((l) => l.length <= 80));
  assert.match(program(items, [{ kind: "rest", a: "boots", n: 1 }], cfg), /rest\(boots, 1\)\./);
});

test("category rules: a garment always has a slot, a category never has one", () => {
  const all = [...items, mk("parka", "outer"), mk("blazer", "outer")];
  const rules = [
    { kind: "requiresSlot", a: "tee1", slot: "outer" },
    { kind: "avoidSlot", a: "slot:bottom", slot: "shoes" },
    { kind: "avoidSlot", a: "tee2", slot: "outer" },
  ];
  const r = plan({ items: all, rules, status: itemStatus(all, [], []), config: { ...cfg, horizon: 21 } });
  assert.equal(r.complete, true);
  const slotOf = (id) => all.find((i) => i.id === id).slot;
  for (const d of r.days) {
    assert.ok(!d.items.some((id) => slotOf(id) === "shoes"), "every day has a bottom, so no shoes");
    if (d.items.includes("tee1")) assert.ok(d.items.some((id) => slotOf(id) === "outer"));
    if (d.items.includes("tee2")) assert.ok(!d.items.some((id) => slotOf(id) === "outer"));
  }
  assert.ok(r.days.some((d) => d.items.includes("tee1")), "tee1 still gets worn");
  assert.match(program(all, rules, cfg), /requires_kind\(tee1, outer\)\.\navoid_kind\(kind\(bottom\), shoes\)\./);
});

test("a requiresSlot with no garment in that slot rules the garment out", () => {
  const rules = [{ kind: "requiresSlot", a: "tee1", slot: "outer" }];
  const r = plan({ items, rules, status: status(), config: cfg });
  assert.ok(r.days.every((d) => !d.items.includes("tee1")));
});
