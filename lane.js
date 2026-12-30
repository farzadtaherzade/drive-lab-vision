"use strict";
// Vehicle coordinates in metres, positive to the right.
const aim = 6.5;
const ground = Array.from({ length: 48 }, (_, i) => {
  const f = 3.2 + 0.1 * i;
  return Array.from({ length: 80 }, (_, j) => {
    const x = (j - 39.5) * 0.1,
      u = Math.round(320 + (340 * x) / f),
      v = Math.round(180 + 493 / f);
    return u < 0 || u >= 640 ? -1 : 4 * (640 * v + u);
  });
});
function fitEdge(points) {
  let a, b;
  for (let pass = 0; pass < 2; pass++) {
    const n = points.length;
    if (n < 5 || points[n - 1][0] - points[0][0] < 0.79) return null;
    let sx = 0,
      sy = 0,
      xx = 0,
      xy = 0;
    for (const [d, x] of points) {
      sx += d;
      sy += x;
      xx += d * d;
      xy += d * x;
    }
    b = (n * xy - sx * sy) / (n * xx - sx * sx);
    a = (sy - b * sx) / n;
    if (!pass)
      points = points.filter(([d, x]) => Math.abs(x - a - b * d) <= 0.3);
  }
  return { a, b, n: points.length };
}
function lane(data, prior = 0) {
  const sides = [[], []];
  let skipped = 0;
  ground.forEach((row, i) => {
    let start = -1,
      white = 0;
    const runs = [];
    for (let j = 0; j <= 80; j++) {
      const p = row[j];
      if (
        p >= 0 &&
        299 * data[p] + 587 * data[p + 1] + 114 * data[p + 2] > 160000
      ) {
        white++;
        if (start < 0) start = j;
      } else if (start >= 0) {
        runs.push((start + j - 80) * 0.05);
        start = -1;
      }
    }
    if (white > 36 || runs.length > 3) {
      skipped++;
      return;
    }
    if (!runs.length) return;
    const split = runs.findIndex((x) => x >= prior);
    const d = 3.2 + i * 0.1 - aim;
    if (split !== 0)
      sides[0].push([d, runs[split < 0 ? runs.length - 1 : split - 1]]);
    if (split >= 0) sides[1].push([d, runs[split]]);
  });
  let [l, r] = sides.map(fitEdge);
  if (l && r && Math.abs(r.a - l.a - 3.92) > 1) {
    if (Math.abs(l.a + 1.96 - prior) > Math.abs(r.a - 1.96 - prior)) l = null;
    else r = null;
  }
  const offset = l && r ? (l.a + r.a) / 2 : l ? l.a + 1.96 : r ? r.a - 1.96 : 0;
  const turn = Math.atan(
    (2 * wheelbase * Math.sin(Math.atan2(offset, aim))) / aim,
  );
  return [
    turn,
    (l?.n || 0) + (r?.n || 0),
    offset,
    l?.a || 0,
    r?.a || 0,
    l?.b || 0,
    r?.b || 0,
    l?.n || 0,
    r?.n || 0,
    skipped,
  ];
}
