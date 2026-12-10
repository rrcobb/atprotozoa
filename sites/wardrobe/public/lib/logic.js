// logic.js — the wardrobe's rules engine. Pure functions, no DOM, no network,
// so tests/logic.test.mjs can run it under node.
//
// The wardrobe is a small logic program: items are facts, rules are clauses
// (requires / avoid / rest / not_on / style ...), and an outfit for a day is a
// query that has to satisfy every clause. Scheduling N days is the same query
// asked day after day with state (wears since wash, last worn) threaded
// through, solved the way Prolog would: generate a candidate, test it against
// the clauses, recurse into the next day, and on a dead end backtrack and try
// the next candidate. `program()` prints the facts and rules as clauses.

export const SLOTS = ["top", "bottom", "dress", "shoes", "outer", "accessory"];
export const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
export const RULE_KINDS = ["requires", "avoid", "avoidColor", "requiresSlot", "avoidSlot", "rest", "notOn", "style"];

// Category rules name a slot instead of a garment. `a` is one garment's id, or
// "slot:<slot>" for every garment of that kind ("tops always have outerwear");
// `slot` is the category it needs (requiresSlot) or goes without (avoidSlot).
export const SLOT_PREFIX = "slot:";
export const isSlotKind = (k) => k === "requiresSlot" || k === "avoidSlot";

// wears before an item needs washing; 0 = never needs washing (shoes, a coat).
export const DEFAULT_WASH_AFTER = { top: 1, bottom: 4, dress: 1, shoes: 0, outer: 0, accessory: 0 };

// Backtracking gives up and falls back to a greedy pass after this many
// day-expansions beyond one per day. Each expansion enumerates every outfit for
// a day (thousands in a big closet) on the page's main thread, so this is a
// responsiveness limit, not a limit on the data.
const BACKTRACK_BUDGET = 400;

// --- dates as epoch-day numbers (UTC, so DST never shifts a day) -------------

export const dayNum = (iso) => Math.floor(Date.parse(iso + "T00:00:00Z") / 86400000);
export const dateStr = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
export const weekday = (n) => (((n + 4) % 7) + 7) % 7; // epoch day 0 was a thursday
export const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const washAfterOf = (item) =>
  Number.isInteger(item.washAfter) && item.washAfter >= 0 ? item.washAfter : (DEFAULT_WASH_AFTER[item.slot] ?? 1);

// --- state from the logs -----------------------------------------------------

// Per item: total wears, wears since the last wash, last worn day, last wash day.
// A wash on the same day as a wear counts as after it (laundry happens at day's end).
export function itemStatus(items, wears, washes) {
  const out = {};
  for (const it of items) out[it.id] = { total: 0, since: 0, last: null, lastWash: null };
  for (const w of washes) if (out[w.item]) {
    const d = dayNum(w.date);
    if (out[w.item].lastWash === null || d > out[w.item].lastWash) out[w.item].lastWash = d;
  }
  for (const w of wears) if (out[w.item]) {
    const s = out[w.item], d = dayNum(w.date);
    s.total++;
    if (s.last === null || d > s.last) s.last = d;
    if (s.lastWash === null || d > s.lastWash) s.since++;
  }
  return out;
}

export const dirtyItems = (items, status) =>
  items.filter((it) => status[it.id].since > 0 && washAfterOf(it) > 0);

// --- planning ----------------------------------------------------------------

const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

// input: { items, rules, status, config }
// config: { mode: "indefinite"|"rotation", start: "YYYY-MM-DD", horizon: days,
//           rotationDays: N, slots: [...], laundryDays: [weekday numbers] }
// -> { days: [{ day, date, items: [id], styles: {id: style}, laundry, problem }], mode, complete }
export function plan({ items, rules, status, config }) {
  const cyclic = config.mode === "rotation";
  const n = cyclic ? Math.max(1, config.rotationDays | 0) : Math.max(1, config.horizon | 0);
  const start = dayNum(config.start);
  const act = items.filter((i) => i.active !== false);
  const idx = new Map(act.map((it, k) => [it.id, k]));
  const N = act.length;
  const cap = act.map(washAfterOf);
  const slotsWanted = config.slots && config.slots.length ? config.slots : ["top", "bottom"];
  const wantsOutfitBody = slotsWanted.includes("top") && slotsWanted.includes("bottom");
  const bySlot = {};
  for (const s of SLOTS) bySlot[s] = act.map((it, k) => (it.slot === s ? k : -1)).filter((k) => k >= 0);

  const R = rules.filter((r) => idx.has(r.a) || r.kind === "avoidColor" || (isSlotKind(r.kind) && String(r.a).startsWith(SLOT_PREFIX)));
  const requires = R.filter((r) => r.kind === "requires" && idx.has(r.b));
  const avoids = R.filter((r) => r.kind === "avoid" && idx.has(r.b));
  const colorAvoids = R.filter((r) => r.kind === "avoidColor");
  const rests = new Map(), notOn = new Map();
  for (const r of R) {
    if (r.kind === "rest") rests.set(idx.get(r.a), Math.max(rests.get(idx.get(r.a)) || 0, r.n | 0));
    if (r.kind === "notOn" && !cyclic) notOn.set(idx.get(r.a), new Set([...(notOn.get(idx.get(r.a)) || []), ...(r.days || [])]));
  }
  const styleRules = R.filter((r) => r.kind === "style");
  const needSlots = R.filter((r) => r.kind === "requiresSlot" && SLOTS.includes(r.slot));
  const noSlots = R.filter((r) => r.kind === "avoidSlot" && SLOTS.includes(r.slot));
  const matches = (r, i) => r.a === act[i].id || r.a === SLOT_PREFIX + act[i].slot;
  // slots that must stay empty because something in the outfit goes without them
  const bannedSlots = (set) => {
    const out = new Set();
    for (const r of noSlots) if (set.some((x) => matches(r, x) && act[x].slot !== r.slot)) out.add(r.slot);
    return out;
  };

  // mutable search state
  let wearsN = act.map((it) => status[it.id]?.since || 0);
  let last = act.map((it) => (cyclic || status[it.id]?.last == null ? -1e9 : status[it.id].last - start));
  const first = act.map(() => null); // cyclic: first day each item is worn in the cycle
  if (cyclic) wearsN = act.map(() => 0);

  const isLaundry = (d) => (cyclic ? d === n - 1 : (config.laundryDays || []).includes(weekday(start + d)));

  const usable = (i, d) => {
    if (cap[i] > 0 && wearsN[i] >= cap[i]) return false;
    const rest = rests.get(i);
    if (rest && d - last[i] <= rest) return false;
    if (rest && cyclic && first[i] !== null && first[i] + n - d <= rest) return false;
    if (notOn.has(i) && notOn.get(i).has(weekday(start + d))) return false;
    return true;
  };

  const compatible = (picked, i) => {
    for (const j of picked) {
      for (const r of avoids) {
        const a = idx.get(r.a), b = idx.get(r.b);
        if ((a === i && b === j) || (a === j && b === i)) return false;
      }
      for (const r of colorAvoids) {
        const ci = act[i].color, cj = act[j].color;
        if (ci && cj && ((ci === r.colorA && cj === r.colorB) || (ci === r.colorB && cj === r.colorA))) return false;
      }
    }
    return true;
  };

  // all valid outfits for day d, best first (least recently worn items win)
  function candidates(d) {
    const slotChoices = [];
    const addSlot = (s) => { const c = bySlot[s].filter((i) => usable(i, d)); slotChoices.push({ s, c }); };
    for (const s of slotsWanted) if (s !== "dress" && bySlot[s].length) addSlot(s);
    const out = [], seen = new Set();
    const emit = (picked) => {
      for (const f of finish(picked, d)) {
        const key = [...f.picked].sort((a, b) => a - b).join(",");
        if (!seen.has(key)) { seen.add(key); out.push(f); }
      }
    };
    const walk = (k, picked) => {
      if (k === slotChoices.length) { emit(picked); return; }
      for (const i of slotChoices[k].c) if (compatible(picked, i)) walk(k + 1, [...picked, i]);
    };
    walk(0, []);
    // a dress stands in for top + bottom
    if (wantsOutfitBody && bySlot.dress.length) {
      const rest = slotChoices.filter((x) => x.s !== "top" && x.s !== "bottom");
      const walkD = (k, picked) => {
        if (k === rest.length) { emit(picked); return; }
        for (const i of rest[k].c) if (compatible(picked, i)) walkD(k + 1, [...picked, i]);
      };
      for (const dr of bySlot.dress.filter((i) => usable(i, d))) walkD(0, [dr]);
    }
    const score = (o) => {
      let min = 1e9, sum = 0;
      for (const i of o.picked) { const g = last[i] < -1e8 ? 1000 : d - last[i]; min = Math.min(min, g); sum += g; }
      return { min, sum, h: hash(d + ":" + o.picked.join(",")) };
    };
    const keyed = out.map((o) => ({ o, k: score(o) }));
    keyed.sort((a, b) => b.k.min - a.k.min || b.k.sum - a.k.sum || a.k.h - b.k.h);
    return keyed.map((x) => x.o);
  }

  // Turn a raw pick into every valid outfit: drop slots the pick goes without,
  // pull in `requires` partners, then branch over the garments that satisfy each
  // `requiresSlot` ("this shirt always has outerwear").
  function finish(picked, d) {
    const banned = bannedSlots(picked);
    const start = picked.filter((x) => !banned.has(act[x].slot));
    const out = [];
    const close = (set) => {
      set = [...set];
      for (let guard = 0; guard < N + 1; guard++) {
        let grew = false;
        for (const r of requires) {
          const a = idx.get(r.a), b = idx.get(r.b);
          if (!set.includes(a) || set.includes(b)) continue;
          const sameSlot = set.find((x) => act[x].slot === act[b].slot);
          const dressClash = (act[b].slot === "top" || act[b].slot === "bottom") && set.some((x) => act[x].slot === "dress");
          if (sameSlot !== undefined || dressClash) return null;
          if (!usable(b, d) || !compatible(set, b)) return null;
          set.push(b); grew = true;
        }
        if (!grew) break;
      }
      for (const r of requires) if (set.includes(idx.get(r.a)) && !set.includes(idx.get(r.b))) return null;
      const ban = bannedSlots(set);
      if (set.some((x) => ban.has(act[x].slot))) return null;
      return set;
    };
    const expand = (set, depth) => {
      const closed = close(set);
      if (!closed) return;
      const unmet = needSlots.find((r) => closed.some((x) => matches(r, x) && act[x].slot !== r.slot) && !closed.some((x) => act[x].slot === r.slot));
      if (!unmet) { out.push({ picked: closed }); return; }
      if (depth > needSlots.length) return;
      const body = unmet.slot === "top" || unmet.slot === "bottom";
      if (body && closed.some((x) => act[x].slot === "dress")) return;
      if (unmet.slot === "dress" && closed.some((x) => act[x].slot === "top" || act[x].slot === "bottom")) return;
      for (const c of bySlot[unmet.slot]) if (usable(c, d) && compatible(closed, c)) expand([...closed, c], depth + 1);
    };
    expand(start, 0);
    return out;
  }

  function stylesFor(picked) {
    const ids = picked.map((i) => act[i].id), styles = {};
    for (const i of picked) {
      const it = act[i];
      const mine = styleRules.filter((r) => r.a === it.id);
      const hit = mine.find((r) => r.b && ids.includes(r.b)) || mine.find((r) => !r.b);
      const st = hit ? hit.style : it.style;
      if (st) styles[it.id] = st;
    }
    return styles;
  }

  function place(i, d) {
    const prev = { w: wearsN[i], l: last[i], f: first[i] };
    wearsN[i]++; last[i] = d; if (first[i] === null) first[i] = d;
    return prev;
  }
  const unplace = (i, p) => { wearsN[i] = p.w; last[i] = p.l; first[i] = p.f; };

  const result = new Array(n).fill(null);
  let budget = n + BACKTRACK_BUDGET;

  function dfs(d) {
    if (d === n) return true;
    if (--budget < 0) return false;
    for (const o of candidates(d)) {
      const undo = o.picked.map((i) => [i, place(i, d)]);
      const savedW = wearsN.slice(), savedL = last.slice();
      if (isLaundry(d)) for (let i = 0; i < N; i++) if (cap[i] > 0) wearsN[i] = 0;
      result[d] = o;
      if (dfs(d + 1)) return true;
      wearsN = savedW; last = savedL;
      for (const [i, p] of undo.reverse()) unplace(i, p);
      result[d] = null;
      if (budget < 0) return false;
    }
    return false;
  }

  const reset = () => {
    wearsN = act.map((it) => (cyclic ? 0 : status[it.id]?.since || 0));
    last = act.map((it) => (cyclic || status[it.id]?.last == null ? -1e9 : status[it.id].last - start));
    first.fill(null);
    result.fill(null);
  };

  let complete = dfs(0);
  if (!complete) {
    // No full assignment found (or the search ran out of room): fill in what's
    // possible greedily, and report the days that had no valid outfit.
    reset();
    for (let d = 0; d < n; d++) {
      const c = candidates(d)[0];
      if (c) { for (const i of c.picked) place(i, d); result[d] = c; }
      if (isLaundry(d)) for (let i = 0; i < N; i++) if (cap[i] > 0) wearsN[i] = 0;
    }
  }

  const days = result.map((o, d) => {
    const row = { day: d, date: dateStr(start + d), laundry: isLaundry(d), items: [], styles: {}, problem: null };
    if (o) { row.items = o.picked.map((i) => act[i].id); row.styles = stylesFor(o.picked); }
    return row;
  });
  // explain empty days against a fresh replay of the chosen days
  if (!complete) {
    reset();
    for (let d = 0; d < n; d++) {
      if (!result[d]) days[d].problem = whyEmpty(d);
      else for (const i of result[d].picked) place(i, d);
      if (isLaundry(d)) for (let i = 0; i < N; i++) if (cap[i] > 0) wearsN[i] = 0;
    }
  }
  function whyEmpty(d) {
    for (const s of slotsWanted) {
      if (s === "dress") continue;
      const pool = bySlot[s].concat(wantsOutfitBody && (s === "top" || s === "bottom") ? bySlot.dress : []);
      if (!pool.length) { if (s === "top" || s === "bottom") return `no ${s} in the closet`; continue; }
      if (!pool.some((i) => usable(i, d))) return `nothing clean and rested in ${s}`;
    }
    return "the rules rule out every combination";
  }
  return { days, mode: config.mode, complete, cycle: cyclic ? n : null };
}

// --- text of the program -----------------------------------------------------

const atom = (s) => String(s || "x").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "x";

const slotName = (a, name) => (String(a).startsWith(SLOT_PREFIX) ? `kind(${String(a).slice(SLOT_PREFIX.length)})` : name.get(a));

export function program(items, rules, config) {
  const name = new Map(items.map((i) => [i.id, atom(i.name)]));
  const L = ["% facts: what's in the closet"];
  for (const it of items) {
    const n = name.get(it.id);
    L.push(`item(${n}, ${it.slot}).`);
    if (it.color) L.push(`color(${n}, ${atom(it.color)}).`);
    L.push(`wash_after(${n}, ${washAfterOf(it) || "never"}).`);
    if (it.style) L.push(`default_style(${n}, ${atom(it.style)}).`);
  }
  L.push("", "% rules: how you like to dress");
  for (const r of rules) {
    const a = name.get(r.a), b = name.get(r.b);
    if (r.kind === "requires") L.push(`requires(${a}, ${b}).`);
    if (r.kind === "avoid") L.push(`avoid(${a}, ${b}).`);
    if (r.kind === "avoidColor") L.push(`avoid_color(${atom(r.colorA)}, ${atom(r.colorB)}).`);
    if (r.kind === "requiresSlot") L.push(`requires_kind(${slotName(r.a, name)}, ${r.slot}).`);
    if (r.kind === "avoidSlot") L.push(`avoid_kind(${slotName(r.a, name)}, ${r.slot}).`);
    if (r.kind === "rest") L.push(`rest(${a}, ${r.n}).`);
    if (r.kind === "notOn") L.push(`not_on(${a}, [${(r.days || []).map((d) => WEEKDAYS[d]).join(", ")}]).`);
    if (r.kind === "style") L.push(r.b ? `style(${a}, ${atom(r.style)}, with(${b})).` : `style(${a}, ${atom(r.style)}).`);
  }
  L.push("", "% what the solver asks, day after day",
    "outfit(Day, [Top, Bottom | Rest]) :-",
    "    item(Top, top), item(Bottom, bottom),",
    "    clean(Top, Day), clean(Bottom, Day),",
    "    rested(Top, Day), rested(Bottom, Day),",
    "    \\+ avoid(Top, Bottom), \\+ clashing_colors(Top, Bottom),",
    "    allowed_weekday(Top, Day), allowed_weekday(Bottom, Day),",
    "    requirements_met([Top, Bottom | Rest]).",
    "clean(I, Day)  :- wash_after(I, never) ; wears_since_wash(I, Day, W), wash_after(I, M), W < M.",
    "rested(I, Day) :- \\+ rest(I, _) ; last_worn(I, Day, L), rest(I, N), Day - L > N.",
    "",
    config.mode === "rotation"
      ? `% rotation: solve day 1..${config.rotationDays}, wash everything after day ${config.rotationDays}, repeat.`
      : `% calendar: solve each day from the start, wash everything on ${(config.laundryDays || []).map((d) => WEEKDAYS[d]).join(", ") || "no set day"}.`,
    "% a day with no outfit backtracks into earlier days and tries their next-best outfit.");
  return L.join("\n");
}

// --- ICS ---------------------------------------------------------------------

const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
function fold(line) {
  const out = [];
  let cur = "", bytes = 0;
  for (const ch of line) {
    const b = new TextEncoder().encode(ch).length;
    if (bytes + b > 74) { out.push(cur); cur = " " + ch; bytes = 1 + b; } else { cur += ch; bytes += b; }
  }
  out.push(cur);
  return out.join("\r\n");
}
const ymd = (iso) => iso.replace(/-/g, "");
const nextYmd = (iso) => ymd(dateStr(dayNum(iso) + 1));

export function outfitLabel(day, byId) {
  return day.items.map((id) => {
    const it = byId.get(id);
    if (!it) return "?";
    const st = day.styles[id];
    return st ? `${it.name} (${st})` : it.name;
  }).join(" + ");
}

// Rotation plans are written once with a recurrence so calendars repeat them forever
// (until COUNT runs out: `repeats` cycles).
export function toICS(result, items, { repeats = 12, calName = "wardrobe" } = {}) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//bisks.net//wardrobe//EN", "CALSCALE:GREGORIAN", `X-WR-CALNAME:${esc(calName)}`];
  for (const d of result.days) {
    const rrule = result.cycle ? `RRULE:FREQ=DAILY;INTERVAL=${result.cycle};COUNT=${repeats}` : null;
    if (d.items.length) {
      L.push("BEGIN:VEVENT", `UID:wardrobe-${d.date}-outfit@bisks.net`, `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${ymd(d.date)}`, `DTEND;VALUE=DATE:${nextYmd(d.date)}`,
        `SUMMARY:${esc("👕 " + outfitLabel(d, byId))}`, "TRANSP:TRANSPARENT");
      if (rrule) L.push(rrule);
      L.push("END:VEVENT");
    }
    if (d.laundry) {
      L.push("BEGIN:VEVENT", `UID:wardrobe-${d.date}-laundry@bisks.net`, `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${ymd(d.date)}`, `DTEND;VALUE=DATE:${nextYmd(d.date)}`,
        "SUMMARY:🧺 laundry day", "TRANSP:TRANSPARENT");
      if (rrule) L.push(rrule);
      L.push("END:VEVENT");
    }
  }
  L.push("END:VCALENDAR");
  return L.map(fold).join("\r\n") + "\r\n";
}
