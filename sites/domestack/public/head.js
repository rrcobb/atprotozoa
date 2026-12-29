// domestack's head: the silhouette the rocks physically land on (headPoly) and the
// painted portrait (drawHead). Kept apart from game.js so tools/render-head.mjs can
// draw it against an SVG-emitting fake canvas and we can look at it without a browser.
// Silhouette: a tall egg-cone, broad at the temples, tapering in near-straight sides
// to a softly rounded crown, like the reference portrait (alt text: "unusually tall
// and elongated... sides of his skull tapering inward toward a prominent, softly
// rounded apex", small ears, broad lower face, bearded jaw, side-glancing eyes).
(function () {
  const HEAD_CX = 400;
  const HEAD_BASE = 500;   // y of the widest line (temples/ears); the dome rises from here
  const HEAD_RX = 205;     // half-width at HEAD_BASE
  const HEAD_RY = 330;     // height of the dome above HEAD_BASE
  const SIDE_K = 2.1, SIDE_M = 1.6; // half-width profile f(u) = (1 - u^K)^(1/M), u = 0 at the temples, 1 at the crown

  const halfW = u => HEAD_RX * Math.pow(Math.max(0, 1 - Math.pow(u, SIDE_K)), 1 / SIDE_M);

  function headPoly() {
    const pts = [];
    const N = 120;
    // left side from temple to crown, then right side back down; sampled in s so points bunch near the crown
    for (let i = 0; i <= N; i++) {
      const s = (i / N) * Math.PI / 2, u = Math.sin(s);
      pts.push({ x: HEAD_CX - halfW(u), y: HEAD_BASE - HEAD_RY * u });
    }
    for (let i = N - 1; i >= 0; i--) {
      const s = (i / N) * Math.PI / 2, u = Math.sin(s);
      pts.push({ x: HEAD_CX + halfW(u), y: HEAD_BASE - HEAD_RY * u });
    }
    return pts; // open arc, left temple over the crown to the right temple
  }

  function drawHead(ctx) {
    const cx = HEAD_CX, base = HEAD_BASE, top = HEAD_BASE - HEAD_RY;
    const poly = headPoly();
    const trace = pts => { ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); };
    ctx.save();

    // ears: small, set low, tucked behind the skull edge
    for (const sx of [-1, 1]) {
      const ex = cx + sx * (HEAD_RX - 4), ey = base + 62;
      ctx.fillStyle = "#cf8f6a";
      ctx.beginPath(); ctx.ellipse(ex + sx * 4, ey, 15, 32, sx * 0.12, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#b87654";
      ctx.beginPath(); ctx.ellipse(ex + sx * 6, ey + 2, 7, 18, sx * 0.12, 0, Math.PI * 2); ctx.fill();
    }

    // skull and lower face as one body: dome, then down the cheeks to a broad jaw
    const body = poly.concat([
      { x: cx + HEAD_RX - 6, y: base + 70 }, { x: cx + HEAD_RX - 22, y: base + 230 },
      { x: cx - HEAD_RX + 22, y: base + 230 }, { x: cx - HEAD_RX + 6, y: base + 70 },
    ]);
    const skin = ctx.createRadialGradient(cx - 85, top + 120, 10, cx + 20, base - 40, 330);
    skin.addColorStop(0, "#fbd9bd"); skin.addColorStop(0.45, "#e9ad86"); skin.addColorStop(1, "#b9714f");
    ctx.fillStyle = skin; trace(body); ctx.fill();

    // rim shadow down the right side (the light comes from the upper left)
    const rim = ctx.createLinearGradient(cx - 40, 0, cx + HEAD_RX, 0);
    rim.addColorStop(0, "rgba(90,40,20,0)"); rim.addColorStop(1, "rgba(90,40,20,.42)");
    ctx.fillStyle = rim; trace(body); ctx.fill();

    // a thin contour so the dome reads against sky and sea
    ctx.strokeStyle = "rgba(95,45,25,.45)"; ctx.lineWidth = 2.5;
    trace(poly); ctx.stroke();

    // long soft gleam up the left slope, and a hot spot near the crown
    ctx.fillStyle = "rgba(255,255,255,.28)";
    ctx.beginPath(); ctx.ellipse(cx - 62, top + 150, 20, 92, 0.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.55)";
    ctx.beginPath(); ctx.ellipse(cx - 22, top + 46, 15, 28, 0.35, 0, Math.PI * 2); ctx.fill();

    // forehead creases, shallow arcs under the brow
    ctx.strokeStyle = "rgba(140,70,45,.32)"; ctx.lineWidth = 3; ctx.lineCap = "round";
    for (const [y, w] of [[base + 8, 104], [base + 30, 116], [base + 52, 108]]) {
      ctx.beginPath(); ctx.moveTo(cx - w, y); ctx.quadraticCurveTo(cx, y - 10, cx + w, y); ctx.stroke();
    }

    // soft shadow under the brow ridge
    const ridge = ctx.createRadialGradient(cx, base + 104, 0, cx, base + 104, 150);
    ridge.addColorStop(0, "rgba(110,50,30,.26)"); ridge.addColorStop(1, "rgba(110,50,30,0)");
    ctx.fillStyle = ridge; ctx.beginPath(); ctx.ellipse(cx, base + 104, 150, 150, 0, 0, Math.PI * 2); ctx.fill();

    // eyebrows: raised, thick, arched, reddish brown
    ctx.strokeStyle = "#6b3a22"; ctx.lineWidth = 10;
    for (const sx of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(cx + sx * 28, base + 80);
      ctx.quadraticCurveTo(cx + sx * 76, base + 50, cx + sx * 128, base + 76); ctx.stroke();
    }

    // eyes: heavy lids, irises shoved to the left (a sideways glance)
    for (const sx of [-1, 1]) {
      const ex = cx + sx * 74, ey = base + 112;
      ctx.fillStyle = "#f3ece4";
      ctx.beginPath(); ctx.ellipse(ex, ey, 29, 14, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#5b7d8f";
      ctx.beginPath(); ctx.arc(ex - 17, ey + 1, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#16100c";
      ctx.beginPath(); ctx.arc(ex - 19, ey + 1, 5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "rgba(90,45,28,.8)"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(ex - 30, ey - 3); ctx.quadraticCurveTo(ex, ey - 22, ex + 30, ey - 3); ctx.stroke();
      ctx.strokeStyle = "rgba(120,60,40,.35)"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(ex - 26, ey + 17); ctx.quadraticCurveTo(ex, ey + 25, ex + 26, ey + 17); ctx.stroke();
    }

    // nose: bridge shading and the tip
    ctx.fillStyle = "rgba(120,60,40,.22)";
    ctx.beginPath(); ctx.moveTo(cx + 6, base + 100); ctx.lineTo(cx + 20, base + 168); ctx.lineTo(cx - 20, base + 174); ctx.lineTo(cx - 6, base + 100); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "rgba(255,235,215,.35)";
    ctx.beginPath(); ctx.ellipse(cx - 4, base + 160, 13, 9, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(90,40,25,.55)";
    for (const sx of [-1, 1]) { ctx.beginPath(); ctx.ellipse(cx + sx * 12, base + 176, 6.5, 4, 0, 0, Math.PI * 2); ctx.fill(); }

    // beard: trimmed, auburn, climbing from the ears along the cheek line, with a moustache over pressed lips
    const beard = [
      { x: cx - HEAD_RX + 8, y: base + 96 }, { x: cx - 160, y: base + 150 }, { x: cx - 108, y: base + 196 },
      { x: cx - 56, y: base + 200 }, { x: cx + 56, y: base + 200 },
      { x: cx + 108, y: base + 196 }, { x: cx + 160, y: base + 150 }, { x: cx + HEAD_RX - 8, y: base + 96 },
      { x: cx + HEAD_RX - 22, y: base + 230 }, { x: cx - HEAD_RX + 22, y: base + 230 },
    ];
    const bg = ctx.createLinearGradient(0, base + 96, 0, base + 230);
    bg.addColorStop(0, "#935030"); bg.addColorStop(1, "#5a2c19");
    ctx.fillStyle = bg; trace(beard); ctx.fill();
    // the beard line is a soft edge: stubble fades up the cheeks from the solid beard
    const fade = ctx.createLinearGradient(0, base + 112, 0, base + 170);
    fade.addColorStop(0, "rgba(147,80,48,0)"); fade.addColorStop(1, "rgba(147,80,48,.55)");
    ctx.fillStyle = fade;
    trace([{ x: cx - HEAD_RX + 10, y: base + 100 }, { x: cx - 140, y: base + 112 }, { x: cx - 70, y: base + 120 }, { x: cx + 70, y: base + 120 }, { x: cx + 140, y: base + 112 }, { x: cx + HEAD_RX - 10, y: base + 100 }, { x: cx + 160, y: base + 200 }, { x: cx - 160, y: base + 200 }]); ctx.fill();
    // moustache
    ctx.fillStyle = "#7d4026";
    ctx.beginPath(); ctx.moveTo(cx - 70, base + 200); ctx.quadraticCurveTo(cx - 36, base + 178, cx, base + 188);
    ctx.quadraticCurveTo(cx + 36, base + 178, cx + 70, base + 200); ctx.quadraticCurveTo(cx, base + 212, cx - 70, base + 200); ctx.fill();
    // lips, pressed together in a flat, measured line
    ctx.fillStyle = "#b4614f";
    ctx.beginPath(); ctx.ellipse(cx, base + 214, 30, 7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#3a1a10"; ctx.lineWidth = 3; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(cx - 28, base + 214); ctx.quadraticCurveTo(cx, base + 217, cx + 28, base + 213); ctx.stroke();
    // silver flecks, laid out by a fixed sequence so the portrait never shimmers
    let k = 7;
    const rnd = () => (k = (k * 16807) % 2147483647) / 2147483647;
    ctx.fillStyle = "rgba(228,225,218,.85)";
    for (let i = 0; i < 130; i++) {
      const x = cx - HEAD_RX + 34 + rnd() * (2 * HEAD_RX - 68), y = base + 140 + rnd() * 90;
      if (Math.abs(x - cx) < 34 && y > base + 205 && y < base + 222) continue; // keep the lips clear
      ctx.beginPath(); ctx.ellipse(x, y, 1.8, 0.9, rnd() * 3, 0, Math.PI * 2); ctx.fill();
    }

    ctx.restore();
  }

  const api = { HEAD_CX, HEAD_BASE, HEAD_RX, HEAD_RY, headPoly, drawHead };
  (typeof globalThis !== "undefined" ? globalThis : window).DomeHead = api;
})();
