// Pancake art templates, drawn on a 100 x 100 board in the orientation the
// finished pancake is SERVED in. The guide mirrors them while the first side
// is still down, because a flip reverses everything.
//
// A stage is one pass with the bottle. Stage 1 goes on the pan first and cooks
// longest, so it ends up darkest; each later stage is lighter; the plain base
// layer is poured last. `target` is the cook value the stage should reach.

export const BASE_TARGET = 0.4; // golden
export const DISC = { x: 50, y: 50, r: 27 }; // where the base layer should land

const arc = (cx, cy, r, a0, a1, n = 24) => {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
};
const heart = (s, cx, cy, n = 48) => {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * Math.PI * 2;
    pts.push([
      cx + s * 16 * Math.pow(Math.sin(t), 3),
      cy - s * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)),
    ]);
  }
  return pts;
};

// shapes: {k:'dot',x,y,r} | {k:'line',pts,w} | {k:'fill',pts}
export const TEMPLATES = {
  smiley: {
    name: "smiley",
    blurb: "two dark dots and a smile. one stage plus the base — start here.",
    stages: [
      {
        name: "dark",
        target: 0.95,
        shapes: [
          { k: "dot", x: 40, y: 42, r: 3.2 },
          { k: "dot", x: 60, y: 42, r: 3.2 },
          { k: "line", pts: arc(50, 48, 13, 30, 150), w: 2.6 },
        ],
      },
    ],
  },
  heart: {
    name: "heart",
    blurb: "dark outline, then a medium fill. two stages: your first lesson in timing.",
    stages: [
      { name: "dark", target: 0.95, shapes: [{ k: "line", pts: heart(1.05, 50, 52), w: 2.4 }] },
      { name: "medium", target: 0.68, shapes: [{ k: "fill", pts: heart(1.0, 50, 52) }] },
    ],
  },
  cat: {
    name: "cat",
    blurb: "dark face details, medium ears. whiskers punish a heavy hand.",
    stages: [
      {
        name: "dark",
        target: 0.95,
        shapes: [
          { k: "dot", x: 40, y: 47, r: 2.6 },
          { k: "dot", x: 60, y: 47, r: 2.6 },
          { k: "dot", x: 50, y: 53, r: 1.8 },
          { k: "line", pts: [[50, 55], [50, 58]], w: 1.6 },
          { k: "line", pts: [...arc(45.5, 58, 4.5, 0, 180, 8)], w: 1.6 },
          { k: "line", pts: [...arc(54.5, 58, 4.5, 0, 180, 8)], w: 1.6 },
          { k: "line", pts: [[30, 55], [41, 56]], w: 1.4 },
          { k: "line", pts: [[30, 62], [41, 59]], w: 1.4 },
          { k: "line", pts: [[70, 55], [59, 56]], w: 1.4 },
          { k: "line", pts: [[70, 62], [59, 59]], w: 1.4 },
        ],
      },
      {
        name: "medium",
        target: 0.68,
        shapes: [
          { k: "fill", pts: [[31, 41], [34, 30], [44, 36]] },
          { k: "fill", pts: [[69, 41], [66, 30], [56, 36]] },
        ],
      },
    ],
  },
  sunflower: {
    name: "sunflower",
    blurb: "dark seed centre, medium petals, a light ring of freckles. three stages.",
    stages: [
      { name: "dark", target: 0.95, shapes: [{ k: "dot", x: 50, y: 50, r: 7 }] },
      {
        name: "medium",
        target: 0.7,
        shapes: Array.from({ length: 8 }, (_, i) => {
          const a = (i * Math.PI) / 4;
          return { k: "line", pts: [[50 + 11 * Math.cos(a), 50 + 11 * Math.sin(a)], [50 + 22 * Math.cos(a), 50 + 22 * Math.sin(a)]], w: 5 };
        }),
      },
      {
        name: "light",
        target: 0.56,
        shapes: Array.from({ length: 8 }, (_, i) => {
          const a = (i * Math.PI) / 4 + Math.PI / 8;
          return { k: "dot", x: 50 + 17 * Math.cos(a), y: 50 + 17 * Math.sin(a), r: 2 };
        }),
      },
    ],
  },
};

// Draw a template's shapes for one stage onto a 2D context whose coordinate
// system is the 0..100 board. Fills with the current fillStyle/strokeStyle.
export function paintStage(ctx, stage, { outline = false } = {}) {
  for (const s of stage.shapes) {
    ctx.beginPath();
    if (s.k === "dot") ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    else {
      s.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (s.k === "fill") ctx.closePath();
    }
    if (s.k === "line") {
      if (outline) ctx.stroke();
      else { ctx.lineWidth = s.w; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.stroke(); }
    } else if (outline) ctx.stroke();
    else ctx.fill();
  }
}

// When to draw each stage so it lands on its target colour. `temp` in C,
// `rate` is cookRate(temp), `factor` the thickness factor of a typical line.
// Returns {flipAt, steps:[{label, at}]} in seconds after the first stage.
export function plan(tpl, rate, factor = 1) {
  const per = rate * factor;
  const flipAt = tpl.stages[0].target / per;
  const steps = tpl.stages.map((s) => ({ label: s.name, at: flipAt - s.target / per }));
  steps.push({ label: "base", at: flipAt - BASE_TARGET / (rate * 0.85) });
  return { flipAt, steps };
}

// Rasterise a template onto an n x n grid (cell centres mapped to the 0..100
// board). Returns the maps judge() wants. Earlier stages win overlaps.
export function rasterize(tpl, n) {
  const art = new Uint8Array(n * n), disc = new Uint8Array(n * n);
  const segDist = (px, py, ax, ay, bx, by) => {
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  };
  const inPoly = (px, py, pts) => {
    let c = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const px = ((x + 0.5) / n) * 100, py = ((y + 0.5) / n) * 100;
      const i = y * n + x;
      if (Math.hypot(px - DISC.x, py - DISC.y) <= DISC.r) disc[i] = 1;
      outer: for (let k = 0; k < tpl.stages.length; k++) {
        for (const s of tpl.stages[k].shapes) {
          let hit = false;
          if (s.k === "dot") hit = Math.hypot(px - s.x, py - s.y) <= s.r;
          else if (s.k === "fill") hit = inPoly(px, py, s.pts);
          else for (let q = 1; q < s.pts.length && !hit; q++) hit = segDist(px, py, s.pts[q - 1][0], s.pts[q - 1][1], s.pts[q][0], s.pts[q][1]) <= s.w / 2;
          if (hit) { art[i] = k + 1; break outer; }
        }
      }
    }
  }
  return { art, disc, values: tpl.stages.map((s) => s.target), base: BASE_TARGET };
}
