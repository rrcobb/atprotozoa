// Grades a flipped pancake against a template. Pure: takes a Griddle and the
// rasterised target, returns a score with the reasons.
//
// target = { art: Uint8Array (0 = none, k = stage k), disc: Uint8Array (1 inside
// the pancake circle), values: [stage target cook values], base: BASE_TARGET }

const clamp01 = (v) => Math.max(0, Math.min(1, v));

export function judge(g, target) {
  const n = g.n, size = n * n;
  const o = g.over, th = g.thick;
  let pan = 0, panDisc = 0, discArea = 0;
  let artArea = 0, artHit = 0, predArt = 0, predOnly = 0;
  let baseSum = 0, baseCnt = 0, burnt = 0, pale = 0;
  const stageSum = [], stageCnt = [];
  const mid = (target.values[target.values.length - 1] + target.base) / 2;
  for (let i = 0; i < size; i++) {
    const present = th[i] > 0.03;
    if (target.disc[i]) discArea++;
    if (!present) continue;
    pan++;
    if (target.disc[i]) panDisc++;
    if (o[i] > 1.5) burnt++;
    const s = target.art[i];
    if (s) {
      artArea++;
      stageSum[s] = (stageSum[s] || 0) + o[i];
      stageCnt[s] = (stageCnt[s] || 0) + 1;
    } else {
      baseSum += o[i]; baseCnt++;
      if (o[i] < 0.12) pale++;
    }
    const dark = o[i] > mid;
    if (dark) predArt++;
    if (dark && s) artHit++;
    if (dark && !s) predOnly++;
  }
  let totalArt = 0;
  for (let i = 0; i < size; i++) if (target.art[i]) totalArt++;
  totalArt = totalArt || 1;

  const union = totalArt + predOnly;
  const shape = artHit / union; // IoU of dark pixels vs target art
  const stageMeans = target.values.map((v, k) => (stageCnt[k + 1] ? stageSum[k + 1] / stageCnt[k + 1] : null));
  let shadeErr = 0, shadeN = 0;
  stageMeans.forEach((m, k) => { if (m !== null) { shadeErr += Math.abs(m - target.values[k]); shadeN++; } });
  const shade = shadeN ? clamp01(1 - shadeErr / shadeN / 0.45) : 0;
  const baseMean = baseCnt ? baseSum / baseCnt : 0;
  const base = clamp01(1 - Math.abs(baseMean - target.base) / 0.35);
  const inter = panDisc;
  const roundness = (inter + 0.0) / (pan + discArea - inter || 1); // IoU of pancake vs ideal circle
  const burntFrac = pan ? burnt / pan : 0;
  const messy = g.messy;

  let score = 100 * (0.4 * clamp01(shape * 1.4) + 0.2 * shade + 0.15 * base + 0.25 * clamp01(roundness * 1.3));
  score -= Math.min(15, burntFrac * 60);
  score -= Math.min(10, messy * 30);
  if (g.flips !== 1) score -= 8;
  score = Math.round(Math.max(0, Math.min(100, score)));

  const tips = [];
  const names = ["darkest", "medium", "lightest"];
  stageMeans.forEach((m, k) => {
    if (m === null) return;
    const want = target.values[k], d = m - want;
    if (d < -0.22) tips.push(`the ${names[k] || "art"} stage came out too pale — it needs to hit the pan earlier, or a hotter pan.`);
    else if (d > 0.3) tips.push(`the ${names[k] || "art"} stage over-browned — draw it later, or turn the heat down.`);
  });
  if (baseCnt && baseMean < target.base - 0.2) tips.push("the base layer is raw-ish: pour it earlier or flip later.");
  if (baseCnt && baseMean > target.base + 0.3) tips.push("the base layer went dark and swallowed the contrast: pour it later.");
  const lineRatio = predArt / totalArt;
  if (lineRatio > 1.7) tips.push("lines came out fat — move the bottle faster or use a finer tip so batter doesn't puddle.");
  else if (lineRatio < 0.45) tips.push("the art mostly vanished — drawing too fast leaves thin lines that are the same colour as the base. slow down or go wider.");
  if (messy > 0.05) tips.push("it was still runny when flipped, so the art smeared. wait for the batter to set.");
  if (burntFrac > 0.03) tips.push("burnt patches: the pan is too hot or it sat too long.");
  if (g.flips !== 1) tips.push(g.flips === 0 ? "you haven't flipped it yet." : "flipping more than once mirrors it back — flip exactly once.");
  if (roundness < 0.55) tips.push("the pancake missed the circle on the guide: aim the ladle at the centre.");
  if (!tips.length) tips.push("clean work. the art is crisp, the shades match and the base is even.");

  const grade = score >= 90 ? "diner legend" : score >= 75 ? "short-order star" : score >= 55 ? "decent stack" : score >= 35 ? "rustic" : "pan-ic";
  return { score, grade, parts: { shape, shade, base, roundness, burntFrac }, tips };
}
