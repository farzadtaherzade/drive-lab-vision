"use strict";
const $ = (id) => document.getElementById(id);
const { sin, cos, hypot, PI, abs, min, max, atan2 } = Math,
  TAU = 2 * PI;
const clamp = (v, a, b) => max(a, min(v, b));
const rgb = $("camera").getContext("2d", { willReadFrequently: true });
const native = location.port === "8765" && location.hostname === "127.0.0.1";
let course, painted, noiseRandom;
let car,
  R,
  line,
  boxes,
  roads,
  settings,
  points = [],
  trail = [],
  elapsed,
  hold,
  ignore;
let orbit = -0.23,
  pitch = 0.43,
  distance = 11,
  mode = "Points",
  auto = true,
  paused = false;
let quiet = true;
let insight, impact, clearTicks, blocked;
let frame, packet, scanPose, diagnostics, prior, misses, raw, stable, streak;

const historyScans = [];
const tuning = { cruise: 62.4, waitTime: 2, memory: 3, dot: 1 };
let scanLayers;
let action = "",
  gap = 0,
  keys = new Set(),
  busy = false,
  epoch = 0;
function reset() {
  epoch++;
  prior = misses = streak = 0;
  raw = stable = "LOST";
  diagnostics = insight = frame = packet = null;
  impact = blocked = false;
  clearTicks = 0;
  car = { x: 0, z: 0, a: 0, v: 0, turn: 0, acc: 0 };
  elapsed = hold = ignore = 0;
  trail = [];
  points = [];
  historyScans.length = 0;
  scanPose = { ...car };
  R = settings.radius;
  line = settings.line;
  boxes = [];
  roads = [];
  course = makeCourse(settings.seed);
  noiseRandom = seededRandom((settings.seed || 0) ^ 0x879a3f51);
  buildTrack();
  for (const road of roads) {
    road.radius = max(
      ...road.path.map(([x, z]) => hypot(x - road.x, z - road.z)),
    );
  }
  for (const b of boxes)
    b.radius = b.type === "rail" ? hypot(b.ex, b.ez) : hypot(b.w, b.d) / 2;
  painted = settings.seed ? paintIndex(roads.filter((r) => r.paint)) : null;
}
function configure() {
  settings = {};
  for (const e of $("settings").querySelectorAll("input,select"))
    settings[e.id] =
      e.type === "checkbox" ? e.checked : Number(e.value || e.min);
  $("route").textContent = settings.seed
    ? (courseUrban() ? "Urban " : "Seed ") + settings.seed
    : "Practice";
  document.title = "Drive Lab — " + $("route").textContent;
  $("light").title =
    "Daylight changes the camera image. LiDAR ranges stay independent of lighting.";
  updateSpec();
  reset();
}
function updateSpec() {
  $("liveLayers").value = settings.layers;
  $("spec").textContent =
    settings.layers + " layers · " + settings.range * modelCm + " cm";
}
function local(p, x, z, y = 0) {
  return [
    p.x + x * cos(p.a) + z * sin(p.a),
    p.z + z * cos(p.a) - x * sin(p.a),
    y,
  ];
}
// Stadium centreline. Positive offsets lie to the driver's right.
function stadium(s, d, R = settings.radius) {
  const r = R + d,
    arc = PI * R;
  if (s < 64) return [-2 + d, s - 32, 0];
  s -= 64;
  if (s < arc) return [-2 - R + r * cos(s / R), 32 + r * sin(s / R), 0];
  s -= arc;
  if (s < 64) return [-2 - 2 * R - d, 32 - s, 0];
  s -= 64;
  return [-2 - R - r * cos(s / R), -32 - r * sin(s / R), 0];
}
// The course belongs to the simulator. No map data travels to the estimator.
function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let v = Math.imul(state ^ (state >>> 15), 1 | state);
    v ^= v + Math.imul(v ^ (v >>> 7), 61 | v);
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
}
// Orthogonal courses use tangent quarter circles. In plan coordinates the
// first component runs along the start straight, the second across the track.
function districtCourse(seed, rand, urban) {
  const harbour = seed % 3 === 0;
  const r = 19 + rand() * 3,
    west = -32 - r;
  const width = urban
    ? 211 + rand() * 26
    : harbour
      ? 143 + rand() * 34
      : 175 + rand() * 15;
  const east = west + width,
    depth = harbour ? 116 + rand() * 20 : 102 + rand() * 13;
  const shelf = depth * (0.45 + rand() * 0.1);
  const notch = west + width * (0.43 + rand() * 0.12);
  const path = harbour
    ? [
        [west, 0],
        [east, 0],
        [east, shelf],
        [notch, shelf],
        [notch, depth],
        [west, depth],
      ]
    : [
        [west, 0],
        [east, 0],
        [east, depth],
        [east - width * 0.34, depth],
        [east - width * 0.34, shelf],
        [west + width * 0.34, shelf],
        [west + width * 0.34, depth],
        [west, depth],
      ];
  let length = 0;
  const parts = [];
  function add(size, point) {
    parts.push({ start: length, end: length + size, point });
    length += size;
  }
  for (let i = 0; i < path.length; i++) {
    const [u, v] = path[i],
      [p, q] = path[(i + 1) % path.length],
      [m, n] = path[(i + 2) % path.length];
    const dx = Math.sign(p - u),
      dy = Math.sign(q - v),
      ex = Math.sign(m - p),
      ey = Math.sign(n - q);
    const sign = dx * ey - dy * ex;
    add(hypot(p - u, q - v) - 2 * r, (s, d) => [
      -2 - v - (s + r) * dy + d * dx,
      u + (s + r) * dx + d * dy,
      0,
    ]);
    const cx = p - r * dx + r * ex,
      cy = q - r * dy + r * ey;
    add((r * PI) / 2, (s, d) => {
      const t = s / r,
        rad = r + sign * d;
      return [
        -2 - cy + rad * (ey * cos(t) - dy * sin(t)),
        cx + rad * (dx * sin(t) - ex * cos(t)),
        0,
      ];
    });
  }
  function point(s, d) {
    const part = parts.find((p) => s <= p.end) || parts.at(-1);
    return part.point(s - part.start, d);
  }
  return {
    length,
    point,
    west,
    east,
    depth,
    front: east - r,
    name: harbour ? "Foundry" : "Switchback",
  };
}

function courseUrban() {
  return !!(settings.urban && settings.seed);
}
function makeCourse(seed, R = settings.radius, urban = courseUrban()) {
  if (!seed)
    return {
      length: 128 + TAU * R,
      point: (s, d) => stadium(s, d, R),
      front: 32,
      depth: 2 * R,
      west: -32 - R,
      east: 32 + R,
    };
  const rand = seededRandom(seed);
  if (seed % 3 !== 2) return districtCourse(seed, rand, urban);
  const a = 20 + rand() * 14,
    b = 20 + rand() * 14;
  const depth = 2 * max(a, b) + 12 + rand() * 30;
  const span = (urban ? 162 : 90) + rand() * 54,
    front = span - 32;
  // Two cosine lobes with zero slope at each join. Bound their curvature
  // by 1/22 per metre and keep the return well clear of the starting road.
  const fraction = 0.43 + rand() * 0.14,
    split = span * fraction;
  const direction = rand() < 0.5 ? 1 : -1;
  const bump = (length) =>
    min(16, (length * length) / (44 * PI * PI)) * (0.55 + 0.45 * rand());
  const first = direction * bump(split),
    second = -direction * bump(span - split);
  const paths = [];
  let length = 0;
  function add(size, point) {
    paths.push({ start: length, end: length + size, point });
    length += size;
  }
  function corner(x, z, r, start) {
    add((PI * r) / 2, (s, d) => [
      x + (r + d) * cos(start + s / r),
      z + (r + d) * sin(start + s / r),
      0,
    ]);
  }
  add(span, (s, d) => [-2 + d, s - 32, 0]);
  corner(-2 - a, front, a, 0);
  add(depth - 2 * a, (s, d) => [-2 - a - s, front + a + d, 0]);
  corner(-2 - depth + a, front, a, PI / 2);
  function lobe(z, len, height) {
    add(len, (s, d) => {
      const t = (TAU * s) / len,
        slope = (height * PI * sin(t)) / len;
      const offset = d / hypot(1, slope);
      return [
        -2 - depth + (height * (1 - cos(t))) / 2 - offset,
        z - s - slope * offset,
        0,
      ];
    });
  }
  lobe(front, split, first);
  lobe(front - split, span - split, second);
  corner(-2 - depth + b, -32, b, PI);
  add(depth - 2 * b, (s, d) => [-2 - depth + b + s, -32 - b - d, 0]);
  corner(-2 - b, -32, b, 1.5 * PI);
  function point(s, d) {
    const part = paths.find((p) => s <= p.end) || paths.at(-1);
    return part.point(s - part.start, d);
  }
  return {
    length,
    point,
    front,
    depth: depth - min(first, second),
    west: -32 - b,
    east: front + a,
  };
}
function track(s, d) {
  return course.point(s, d);
}
// Bucket the same paint polygons used by the camera. Testing the whole
// circuit for every ground return would dominate the scan.
function paintIndex(strips) {
  const bins = new Map();
  const floor = Math.floor;
  const cell = (v) => floor(v / 4);
  for (const { path } of strips) {
    const xs = path.map((p) => cell(p[0])),
      zs = path.map((p) => cell(p[1]));
    for (let i = min(...xs); i <= max(...xs); i++)
      for (let j = min(...zs); j <= max(...zs); j++) {
        const key = i * 1024 + j;
        if (!bins.has(key)) bins.set(key, []);
        bins.get(key).push(path);
      }
  }
  return (x, z) => {
    const bucket = bins.get(cell(x) * 1024 + cell(z));
    if (!bucket) return false;
    for (const p of bucket) {
      let sign = 0,
        inside = true;
      for (let i = 0; i < 4; i++) {
        const a = p[i],
          b = p[(i + 1) % 4];
        const cross = (b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]);
        if (sign * cross < 0) {
          inside = false;
          break;
        }
        if (cross) sign = cross;
      }
      if (inside) return true;
    }
    return false;
  };
}

function buildTrack() {
  const length = course.length;
  const urban = courseUrban();
  let seed = R;
  const rand = settings.seed
    ? seededRandom(settings.seed ^ 0x56f8b)
    : function () {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
      };
  function box(x, z, w, d, h, color, y = 0, type = "") {
    boxes.push({ x, z, w, d, h, y, color, type });
  }
  if (urban) buildUrban(box, rand);
  const features = roads.splice(0);
  // Draw each continuous band in order from shoulder to lane paint.
  for (const [a, b, color, night] of [
    [
      -(urban ? 7 : 5.2),
      urban ? 7 : 5.2,
      urban ? "#929997" : "#a3a392",
      "#172125",
    ],
    [-4.6, 4.6, "#676b6c", "#192529"],
    [-4.3, 4.3, urban ? "#3e4449" : "#53575b", "#131e23"],
    [-4, -3.84, "#f6f5eb", "#abbcbe"],
    [3.84, 4, "#f6f5eb", "#abbcbe"],
    [-0.08, 0.08, urban ? "#f6f7f3" : "#ffcf6a", urban ? "#e6e9eb" : "#d9c696"],
  ]) {
    for (let s = 0; s < length; s += 2) {
      if (urban && a === -0.08 && s % 4) continue;
      if (urban && b - a < 0.3 && s - 32 > 0 && s - 32 < course.front) {
        const z = s - 31;
        if (
          (a > 3 && abs(z - line - 7) < 5) ||
          (abs(a) > 3 && abs(z - course.crossings[1]) < 5)
        )
          continue;
      }
      const end = min(s + 2.035, length);
      const path = [track(s, a), track(s, b), track(end, b), track(end, a)];
      const [x, z] = path[0];
      roads.push({ path, color, night, x, z, paint: b - a < 0.3 });
    }
  }
  roads.push(...features);
  for (const side of [-1, 1]) {
    for (let s = 0; s < length; s += 4) {
      if (
        side === 1 &&
        s < course.front + 32 &&
        s - 32 + 4 > line + 3 &&
        s - 32 < line + 9
      )
        continue;
      if (
        urban &&
        s < course.front + 32 &&
        s - 32 > -29 &&
        (abs(s - 30 - course.crossings[1]) < 6 ||
          (side === 1 && abs(s - 30 - line - 7) < 6) ||
          (side === -1 &&
            (abs(s - 32) < 10 || abs(s - 32 - course.tunnel + 21) < 9)) ||
          (side === 1 && abs(s - 32 - line - 16) < 9))
      )
        continue;
      const curb = urban ? 4.32 : 5.25;
      const [x, z] = track(s, side * curb);
      const [x2, z2] = track(min(s + 4, length), side * curb);
      boxes.push({ type: "rail", x, z, ex: x2 - x, ez: z2 - z, curb: urban });
      if (urban) continue;
      box(x, z, 0.11, 0.11, 0.77, "#828786", 0, "post");
    }
    for (let s = 2; s < length; s += 4.5 + rand() * 4) {
      if (urban && s < course.front + 32) continue;
      if (side === 1 && Math.abs(s - 32 - line - 6) < 8) continue;
      const [x, z] = track(s, side * (7.75 + rand() * 4.6));
      const height = 4.4 + rand() * 4.2,
        width = 3 + rand() * 2.2;
      box(x, z, 0.24, 0.24, height * 0.61, "#58574b", 0, "trunk");
      const variant = Math.floor(rand() * 8);
      boxes.push({
        type: "tree",
        x,
        z,
        w: width,
        d: width,
        h: height * 0.7,
        y: height * 0.3,
        variant,
      });
      boxes.push({
        type: "tree",
        x: x + 0.28 * side * width,
        z: z + width * 0.29,
        w: width * 0.56,
        d: width * 0.56,
        h: height * 0.48,
        y: height * 0.31,
        variant: (variant + 3) % 8,
      });
    }
  }
  if (settings.seed) buildDistrict(box);
  if (settings.sign) {
    box(2.85, line + 1, 0.085, 0.085, 2.45, "#818989", 0, "pole");
    box(2.85, line + 1, 1.05, 0.1, 1.05, "#c32225", 1.8, "stop");
  }
  if (settings.obstacle)
    box(0, urban ? line + 13 : 29, 1.85, 4, 1.5, "#5a6e7c", 0, "vehicle");
}
// Keep each lot clear of the driving surface, junction and guardrails.
function buildDistrict(box) {
  const random = seededRandom(settings.seed ^ 0x572a1);
  const centre = [];
  for (let i = 0; i < course.length; i += 2) centre.push(track(i, 0));
  const style = settings.seed % 3;
  for (let x = -course.depth - 13; x < 13; x += 18) {
    for (let z = course.west + 6; z < course.east + 14; z += 22) {
      if (courseUrban() && x > -28 && z < course.front + 5) continue;
      if (x > -12 && abs(z - line - 6) < 16) continue;
      if (centre.some(([a, b]) => (a - x) ** 2 + (b - z) ** 2 < 18 ** 2))
        continue;
      const pick = random();
      if (pick < (style === 2 ? 0.22 : style === 1 ? 0.7 : 0.45)) {
        box(
          x,
          z,
          9 + random() * 5,
          12 + random() * 6,
          4 + Math.floor(random() * 4) * 3,
          "#445264",
          0,
          "building",
        );
      } else if (pick < 0.8 && style !== 2) {
        box(x, z, 13, 18, 0.01, "#29343b", 0, "lot");
      } else {
        for (let j = 0; j < 5; j++) {
          const a = x + random() * 12 - 6,
            b = z + random() * 16 - 8;
          box(a, b, 0.35, 0.35, 3.8, "#514839", 0, "trunk");
          box(a, b, 5, 5, 4 + random() * 3, "", 1.9, "tree");
          boxes.at(-1).variant = Math.floor(random() * 8);
        }
      }
    }
  }
  for (let s = 6; s < course.length; s += 19) {
    if (courseUrban() && s < course.front + 32) continue;
    const side = s % 2 === 0 ? 1 : -1;
    if (side === 1 && abs(s - 32 - line - 6) < 6) continue;
    const [x, z] = track(s, side * 5.65);
    box(x, z, 0.15, 0.15, 5.4, "#677578", 0, "lamp");
  }
}
function markings() {
  if (courseUrban()) return [];
  let paths = [
    [
      [2.3, line + 3],
      [18, line + 3],
      [18, line + 9],
      [2.3, line + 9],
    ],
  ];
  if (settings.sign)
    paths.push([
      [-2, line],
      [2, line],
      [2, line + 0.35],
      [-2, line + 0.35],
    ]);
  for (let x = -5.85; x < 2; x += 0.92)
    paths.push([
      [x, line + 1],
      [x + 0.48, line + 1],
      [x + 0.48, line + 2.7],
      [x, line + 2.7],
    ]);
  return paths;
}
function roadPaint(x, z) {
  if (courseUrban()) return painted(x, z);
  const lateral = painted ? 0 : hypot(x + R + 2, max(0, abs(z) - 32)) - R;
  if (x > 2.3 && z > line + 3 && z < line + 9) return false;
  return (
    (painted
      ? painted(x, z)
      : abs(lateral) < 0.09 || abs(abs(lateral) - 3.92) < 0.1) ||
    (x >= -5.85 &&
      x < 2 &&
      z >= line + 1 &&
      z < line + 2.7 &&
      (x + 5.85) % 0.92 < 0.48) ||
    (settings.sign && abs(x) < 2 && z >= line && z < line + 0.35)
  );
}
// Group nearby objects by bearing. A circumscribed circle and a one-ray
// margin conservatively cover every possible hit on each footprint.
const sectors = Array.from({ length: 72 }, () => []);
const beams = Array.from({ length: 720 }, (_, j) => {
  const angle = (j * TAU) / 720;
  return { angle, x: sin(angle), z: cos(angle) };
});
function scan() {
  const { x, z, a } = car,
    { layers, range, noise } = settings;
  for (const sector of sectors) sector.length = 0;
  for (const b of boxes) {
    const dx = b.x - x,
      dz = b.z - z,
      r = hypot(dx, dz);
    if (b.type === "lot" || r >= range + 6) continue;
    const bearing = ((atan2(dx, dz) - a) * 72) / TAU;
    const arc = r <= b.radius ? 36 : (Math.asin(b.radius / r) * 72) / TAU + 0.1;
    const first = Math.floor(bearing - arc);
    const last = min(first + 71, Math.floor(bearing + arc));
    for (let i = first; i <= last; i++) sectors[((i % 72) + 72) % 72].push(b);
  }
  const slopes = Array.from({ length: layers }, (_, i) => {
    const u = i / (layers - 1);
    return u < 0.42 ? -0.83 + u * 1.5 : -0.2 + (u - 0.42) * 1.01;
  });
  const lengths = slopes.map((slope) => hypot(1, slope));
  const hits = new Float32Array(layers);
  points = [];
  for (let j = 0; j < 720; j++) {
    const { angle, x: rx, z: rz } = beams[j],
      dx = sin(a + angle) || 1e-9,
      dz = cos(a + angle) || 1e-9;
    hits.fill(range);
    for (const b of sectors[Math.floor(j / 10)]) {
      const bx = b.x - x,
        bz = b.z - z;
      if (b.type === "rail") {
        // Horizontal ray vs. a finite line segment, clipped to rail height.
        const det = dx * b.ez - dz * b.ex;
        if (!det) continue;
        const t = (bx * b.ez - bz * b.ex) / det,
          along = (bx * dz - bz * dx) / det;
        if (t <= 0 || t >= range || along < 0 || along > 1) continue;
        for (let k = 0; k < layers; k++) {
          const h = 1.95 + t * slopes[k];
          if (
            (b.curb ? h >= 0 && h <= 0.17 : h >= 0.34 && h <= 0.74) &&
            t < hits[k]
          )
            hits[k] = t;
        }
        continue;
      }
      if (b.type === "tree") {
        // Intersect a canopy ellipsoid. Model partial beam penetration into
        // foliage by sampling a short way inside the entry and exit points.
        const along = bx * dx + bz * dz,
          across = bx * dz - bz * dx;
        if (along < 0 || abs(across) > b.w / 2) continue;
        const ratio = b.w / b.h,
          high = (b.y + b.h * 0.5 - 1.95) * ratio;
        const c =
          along * along + across * across + high * high - b.w * b.w * 0.25;
        for (let k = 0; k < layers; k++) {
          const vy = slopes[k] * ratio,
            proj = along + high * vy,
            norm = 1 + vy * vy;
          const disc = proj * proj - norm * c;
          if (disc <= 0) continue;
          const root = Math.sqrt(disc);
          const hash = Math.imul((j + 97) * (k + 3), 2654435761) >>> 0;
          const fraction = (hash ^ (hash >>> 16)) >>> 0;
          if ((fraction & 7) === 0) continue;
          const t =
            (proj - root + min(root * 2, 1.32) * (fraction / 4294967296)) /
            norm;
          if (t > 0.15 && t < hits[k]) hits[k] = t;
        }
        continue;
      }
      const u = bx / dx,
        v = bz / dz,
        w = abs(b.w / dx) * 0.5,
        d = abs(b.d / dz) * 0.5;
      const start = max(0.15, u - w, v - d),
        end = min(range, u + w, v + d);
      if (start > end) continue;
      for (let k = 0; k < layers; k++) {
        const lo = (b.y - 1.95) / slopes[k],
          hi = (b.y + b.h - 1.95) / slopes[k];
        const hit = max(start, min(lo, hi));
        if (hit <= min(end, max(lo, hi)) && hit < hits[k]) hits[k] = hit;
      }
    }
    for (let k = 0; k < layers; k++) {
      const slope = slopes[k],
        ground = slope < 0 ? -1.95 / slope : Infinity;
      let r = min(hits[k], ground);
      if (r >= range || r * lengths[k] > range) continue;
      const paint = r === ground && roadPaint(x + dx * r, z + dz * r);
      if (noise) r += ((noiseRandom() * 2 - 1) * noise) / 100;
      points.push([rx * r, rz * r, 1.95 + slope * r, paint ? 1 : 0, angle]);
    }
  }
}
// Eight repeatable foliage silhouettes for the colour camera. LiDAR uses
// the enclosing ellipsoid, never the projected silhouette.
const crowns = [];
function crown(index) {
  if (crowns[index]) return crowns[index];
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 192;
  const c = canvas.getContext("2d");
  let seed = index + 51;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const patches = [];
  for (let i = 0; i < 115; i++) {
    const a = TAU * random(),
      r = Math.sqrt(random());
    patches.push({
      x: 96 + sin(a) * r * 71,
      y: 96 + cos(a) * r * 71,
      s: 10 + random() * 15,
    });
  }
  patches.sort((a, b) => b.y - a.y);
  for (const { x, y, s } of patches) {
    const light = clamp(
      1.09 - y * 0.0047 + (x - 80) * 0.002 + random() * 0.15,
      0.38,
      1.21,
    );
    c.fillStyle =
      "#" +
      [119 - index * 5, 141 - index * 3, 87 + index * 2]
        .map((channel) =>
          Math.round(channel * light)
            .toString(16)
            .padStart(2, "0"),
        )
        .join("");
    c.beginPath();
    for (let i = 0; i < 32; i++) {
      const radius = s * (0.75 + random() * 0.36);
      c.lineTo(
        x + radius * sin((i * TAU) / 32),
        y + radius * cos((i * TAU) / 32),
      );
    }
    c.fill();
    c.fillStyle = "#e1ecbb44";
    for (let i = 0; i < 15; i++)
      c.fillRect(x + s * (random() * 1.5 - 0.6), y - s * random(), 2.3, 1.8);
  }
  crowns[index] = canvas;
  return canvas;
}

function resize(id) {
  const c = $(id),
    ratio = min(quiet ? 1 : 2, window.devicePixelRatio || 1),
    w = Math.round(c.clientWidth * ratio),
    h = Math.round(c.clientHeight * ratio);
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  return c.getContext("2d");
}
function view(ctx, cx, cz, cy, yaw, tilt, f) {
  const W = ctx.canvas.width,
    H = ctx.canvas.height;
  const C = cos(yaw),
    S = sin(yaw),
    T = sin(tilt),
    U = cos(tilt);
  function project([x, z, y = 0]) {
    x -= cx;
    z -= cz;
    y -= cy;
    const forward = x * S + z * C;
    return [x * C - z * S, y * U + forward * T, forward * U - y * T];
  }
  function pixel([x, y, d]) {
    return [W / 2 + (x * f) / d, H / 2 - (y * f) / d];
  }
  function poly(path, color) {
    const p = path.map(project);
    ctx.beginPath();
    for (let i = 0; i < p.length; i++) {
      let a = p[i],
        b = p[(i + 1) % p.length];
      if (a[2] > 0.18) ctx.lineTo(...pixel(a));
      if (a[2] > 0.18 !== b[2] > 0.18) {
        const t = (0.18 - a[2]) / (b[2] - a[2]);
        ctx.lineTo(
          ...pixel([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), 0.18]),
        );
      }
    }
    ctx.fillStyle = color;
    ctx.fill();
  }
  function solid(b, night) {
    const { x, z, w, d, h, y, color, type } = b;
    if (type === "rail") {
      const edge = (bottom, top, paint) =>
        poly(
          [
            [x, z, bottom],
            [x + b.ex, z + b.ez, bottom],
            [x + b.ex, z + b.ez, top],
            [x, z, top],
          ],
          paint,
        );
      if (b.curb) {
        edge(0, 0.17, "#9ba3a5");
        edge(0.15, 0.17, "#d4d7d4");
        return;
      }
      if (!night) {
        edge(0.34, 0.74, "#858e92");
        edge(0.38, 0.48, "#626d71");
        edge(0.58, 0.68, "#aeb4b6");
        edge(0.72, 0.74, "#d1d8da");
      }
      return;
    }
    if (
      courseUrban() &&
      type === "roof" &&
      ctx !== rgb &&
      cy > 5 &&
      abs(scanPose.x + 2) < 5 &&
      abs(scanPose.z - course.tunnel - 8) < 16
    )
      return;
    if ((courseUrban() || type === "vehicle") && drawProp(b, poly, cx, cz, cy))
      return;
    const p = project([x, z, y + h / 2]);
    if (p[2] < 0.2 || abs(p[0]) * f > W * p[2] * 0.5 + w * f) return;
    if (type === "lot") {
      poly(
        [
          [x - w / 2, z - d / 2],
          [x + w / 2, z - d / 2],
          [x + w / 2, z + d / 2],
          [x - w / 2, z + d / 2],
        ],
        "#424c55",
      );
      return;
    }
    if (type === "building") {
      const corners = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([i, j]) => [x + (i * w) / 2, z + (j * d) / 2]);
      for (let i = 0; i < 4; i++) {
        if (
          ![cz < z - d / 2, cx > x + w / 2, cz > z + d / 2, cx < x - w / 2][i]
        )
          continue;
        const a = corners[i],
          b = corners[(i + 1) % 4];
        const at = (t, h) => [
          a[0] + t * (b[0] - a[0]),
          a[1] + t * (b[1] - a[1]),
          h,
        ];
        poly(
          [at(0, 0), at(1, 0), at(1, h), at(0, h)],
          night ? "#17232d" : i % 2 ? "#66727e" : "#91979a",
        );
        if (courseUrban()) {
          for (let l = 0.3; l < h; l += 3)
            poly(
              [at(0, l), at(1, l), at(1, l + 0.13), at(0, l + 0.13)],
              "#55646b",
            );
          poly(
            [at(0.38, 0), at(0.59, 0), at(0.59, 2.58), at(0.38, 2.58)],
            "#263c49",
          );
        }
        for (let l = 1.5; l < h - 1; l += 3)
          for (let j = 0; j < 5; j++) {
            const t = 0.04 + j * 0.19;
            poly(
              [
                at(t, l),
                at(t + 0.135, l),
                at(t + 0.135, l + 1.3),
                at(t, l + 1.3),
              ],
              settings.light !== 1 && sin(x + l + j) > 0.1
                ? "#d6b376"
                : "#304658",
            );
          }
      }
      if (cy > h)
        poly(
          corners.map((p) => [...p, h]),
          night ? "#374657" : "#b3b5b2",
        );
      return;
    }
    if (type === "stop") {
      const octagon = (r, paint) =>
        poly(
          Array.from({ length: 8 }, (_, i) => {
            const t = ((i + 0.5) * PI) / 4;
            return [x + r * cos(t), z, y + 0.525 + r * sin(t)];
          }),
          paint,
        );
      octagon(0.573, night ? "#d5e0dc" : "#faf7ed");
      const front = cz < z;
      octagon(0.531, front ? "#c32225" : "#7c8586");
      if (front) {
        ctx.fillStyle = "white";
        ctx.textAlign = "center";
        ctx.font = "bold " + (0.298 * f) / p[2] + "px sans-serif";
        ctx.fillText("STOP", ...pixel([p[0], p[1] - 0.1, p[2]]));
      }
      return;
    }
    if (night && type !== "lamp" && type !== "pole" && type !== "vehicle")
      return;
    if (type === "tree") {
      if (p[2] < 2) return;
      const [u, v] = pixel(p),
        sw = (w * f) / p[2],
        sh = (h * f) / p[2];
      ctx.globalAlpha =
        clamp(1.13 - p[2] * 0.009, 0.24, 1) * (settings.light === 2 ? 0.35 : 1);
      ctx.drawImage(crown(b.variant), u - sw * 0.5, v - sh * 0.5, sw, sh);
      ctx.globalAlpha = 1;
      return;
    }
    const X = x - (C * w) / 2,
      Z = z + (S * w) / 2;
    if (type === "trunk")
      ctx.globalAlpha =
        clamp(1.13 - p[2] * 0.009, 0.24, 1) * (settings.light === 2 ? 0.35 : 1);
    poly(
      [
        [X, Z, y],
        [2 * x - X, 2 * z - Z, y],
        [2 * x - X, 2 * z - Z, y + h],
        [X, Z, y + h],
      ],
      color,
    );
    ctx.globalAlpha = 1;
    if (type === "lamp" && settings.light !== 1) {
      const top = project([x, z, h]);
      if (top[2] > 0.5) {
        const [u, v] = pixel(top);
        glow(ctx, u, v, clamp((f / top[2]) * 1.6, 3, 68), "#ffc472");
        ctx.fillStyle = "#fff6cd";
        ctx.fillRect(u - 2, v - 1, 4, 2);
      }
    }
    if (type === "post") {
      poly(
        [
          [X, Z, 0.55],
          [2 * x - X, 2 * z - Z, 0.55],
          [2 * x - X, 2 * z - Z, 0.74],
          [X, Z, 0.74],
        ],
        "#f9e6a1",
      );
    }
  }
  function landscape(night = false) {
    const dark = settings.light === 2,
      day = settings.light === 1;
    const horizon = H / 2 - (f * T) / U;
    const sky = ctx.createLinearGradient(0, 0, 0, max(1, horizon));
    sky.addColorStop(
      0,
      night || dark ? "#0c1628" : day ? "#839bb1" : "#475d84",
    );
    sky.addColorStop(
      1,
      night ? "#0e161b" : dark ? "#424960" : day ? "#edf0e9" : "#ffc49a",
    );
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    const grass = ctx.createLinearGradient(0, horizon, 0, H);
    grass.addColorStop(0, "#a4a791");
    grass.addColorStop(0.18, "#727f70");
    grass.addColorStop(1, "#525e55");
    ctx.fillStyle = night ? "#0e161b" : dark ? "#202f31" : grass;
    ctx.fillRect(0, horizon, W, H - horizon);
    if (!night && horizon > 0) {
      for (const [band, shade] of [
        [0, "#c0cdd0"],
        [1, "#9eaeb1"],
        [2, "#899b90"],
      ]) {
        ctx.beginPath();
        ctx.lineTo(0, horizon + 1);
        for (let i = 0; i <= W + 4; i += 4) {
          const a = yaw + atan2(i - W * 0.5, f) + band * 3;
          const ridge =
            0.13 -
            0.038 * band +
            0.033 * sin(a * 7) +
            0.014 * cos(a * 14) +
            0.008 * sin(41 * a);
          ctx.lineTo(i, horizon - ridge * f);
        }
        ctx.lineTo(W + 4, horizon + 1);
        ctx.fillStyle = dark
          ? ["#313d54", "#263448", "#172938"][band]
          : day
            ? shade
            : ["#af8482", "#796f7c", "#535e6c"][band];
        ctx.fill();
      }
    }
    const halfWidth = W / (2 * f),
      margin = hypot(1, halfWidth);
    for (const r of roads) {
      const dx = r.x - cx,
        dz = r.z - cz;
      const depth = (dx * S + dz * C) * U + cy * T;
      if (
        depth + r.radius < 0.18 ||
        abs(dx * C - dz * S) > halfWidth * depth + margin * r.radius
      )
        continue;
      poly(r.path, night ? r.night : r.color);
    }
    markings().forEach((path, i) =>
      poly(
        path,
        i ? (night ? "#95adb2" : "white") : night ? "#131e23" : "#53575b",
      ),
    );
    const dist = (b) => hypot(b.x - cx, b.z - cz);
    const visible = boxes.filter(
      (b) => dist(b) < 86 && (b.x - cx) * S + (b.z - cz) * C > -6,
    );
    if (!night) {
      for (const b of visible) {
        if (
          courseUrban() &&
          ["building", "person", "pole", "lamp"].includes(b.type)
        ) {
          const { x, z, w, d, h } = b;
          poly(
            [
              [x - w / 2, z - d / 2],
              [x + w / 2, z - d / 2],
              [x + w / 2, z + d / 2],
              [x - w / 2, z + d / 2],
              [x - w / 2 - h * 0.49, z + d / 2 - h * 0.25],
              [x - w / 2 - h * 0.49, z - d / 2 - h * 0.25],
            ],
            "#0f253432",
          );
        }
        if (b.type === "trunk") {
          poly(
            [
              [b.x - 0.12, b.z - 0.12],
              [b.x + 0.12, b.z + 0.12],
              [b.x - b.h * 0.87, b.z + 0.12],
              [b.x - b.h * 0.87, b.z - 0.12],
            ],
            "#1c30332c",
          );
        }
        if (b.type !== "tree") continue;
        const shade = Array.from({ length: 14 }, (_, i) => [
          b.x - b.h * 0.64 + b.w * 0.69 * cos((i * TAU) / 14),
          b.z + b.d * 0.54 * sin((i * TAU) / 14),
        ]);
        poly(shade, "#1c30332c");
      }
    }
    if (courseUrban()) {
      const z = course.tunnel;
      // Ambient shade inside the tunnel. Reflective paint stays bright.
      poly(
        [
          [-6.45, z],
          [2.45, z],
          [2.45, z + 16],
          [-6.45, z + 16],
        ],
        "#06132245",
      );
      if (cz > z && cz < z + 16 && abs(cx + 2) < 4.5 && cy < 5) {
        ctx.fillStyle = "#03081933";
        ctx.fillRect(0, 0, W, H);
      }
    }
    if (!day) {
      ctx.fillStyle = dark ? "#020b2277" : "#34192d29";
      ctx.fillRect(0, 0, W, H);
      // Reflective paint stays visible to the camera in low light.
      if (dark && !night) {
        for (const strip of roads)
          if (strip.paint) poly(strip.path, strip.color);
        markings()
          .slice(1)
          .forEach((path) => poly(path, "#efeee0"));
      }
      for (const b of visible) {
        if (b.type !== "lamp") continue;
        const p = project([b.x, b.z, 0]);
        if (p[2] < 3) continue;
        const [u, v] = pixel(p);
        ctx.globalAlpha = 0.35;
        glow(ctx, u, v, min(W * 0.3, (6 * f) / p[2]), "#ffb25d");
        ctx.globalAlpha = 1;
      }
    }
    visible.sort((a, b) => dist(b) - dist(a)).forEach((b) => solid(b, night));
  }
  return { project, pixel, poly, landscape };
}
// Each point is a measured return. Use the same height scale in both views.
function returnColour(height, paint) {
  if (paint) return 0xffffff;
  if (height < 0.22) return 0x145bff;
  if (height < 2) return 0x22dcff;
  return height < 4 ? 0x97da2b : 0xff622a;
}

// Project directly in the sensor frame. The camera follows the car, so a
// world transform and its inverse would cancel. No scene objects are drawn.
function drawScan(ctx, ratio, focal) {
  const { width: w, height: h } = ctx.canvas;
  const layer = pointLayer(ctx, w, h);
  const buffer = layer.bytes;
  const { floor, round } = Math;

  const tilt = pitch * 0.68,
    t = sin(tilt),
    u = cos(tilt);
  const back = distance * cos(pitch),
    up = distance * sin(pitch) + 0.85;
  const small = max(1, round(ratio * tuning.dot));
  // Align past ground samples with the live scan. Moving objects only appear
  // in the newest exposure, and the car's blind spot stays empty.
  for (let age = historyScans.length; age >= 0; age--) {
    const old = historyScans[age - 1];
    const pose = old?.pose || scanPose;
    const dx = pose.x - scanPose.x,
      dz = pose.z - scanPose.z;
    const yaw = scanPose.a + orbit;
    const right = dx * cos(yaw) - dz * sin(yaw),
      ahead = dx * sin(yaw) + dz * cos(yaw);
    const angle = yaw - pose.a,
      c = cos(angle),
      s = sin(angle);
    const list = old ? old.points : points;
    const stride = old ? (quiet ? 5 : 3) : 1;
    for (let i = age % stride; i < list.length; i += stride) {
      const p = list[i],
        x = p[0],
        z = p[1],
        y = p[2];
      const lateral = x * c - z * s + right,
        along = x * s + z * c + ahead;
      const radius = lateral * lateral + along * along;
      if (old && radius < 5.52) continue;
      const forward = along + back,
        vertical = y - up;
      const depth = forward * u - vertical * t;
      if (depth < 0.3) continue;
      const scale = focal / depth;
      const px = floor(w * 0.5 + lateral * scale);
      const py = floor(h * 0.5 - (vertical * u + forward * t) * scale);
      const size = y < 0.22 && !p[3] ? small : small + 1;
      if (px < 0 || py < 0 || px + size > w || py + size > h) continue;
      const colour = returnColour(y, p[3]);
      for (let j = 0; j < size; j++)
        for (let k = 0; k < size; k++) {
          const n = 4 * ((py + j) * w + px + k);
          buffer[n] = colour >> 16;
          buffer[n + 1] = (colour >> 8) & 255;
          buffer[n + 2] = colour & 255;
          buffer[n + 3] =
            p[3] || y >= 0.22
              ? 255
              : round((255 - age * 23) * min(1, radius / 30));
        }
    }
  }
  ctx.putImageData(layer.image, 0, 0);
}

function drawCloud(ctx, v, pose, ratio) {
  const c = cos(pose.a),
    s = sin(pose.a);
  for (const [x, z, y, mark] of points) {
    if ((y < 0.075 && !mark) || y > 2.65 || x * x + z * z > 961) continue;
    const p = v.project([pose.x + x * c + z * s, pose.z + z * c - x * s, y]);
    if (p[2] < 0.3) continue;
    const [u, t] = v.pixel(p);
    if (u < 0 || t < 0 || u >= ctx.canvas.width || t >= ctx.canvas.height)
      continue;
    const hazard = y > 0.3 && y < 1.9 && abs(x) < 1.5 && z > 0 && z < 14;
    const size = ratio * tuning.dot * (hazard ? 2.7 : 1.75);
    ctx.fillStyle = mark ? "#ffffff" : hazard ? "#ff4924" : "#22dcff";
    ctx.fillRect(u, t, size, size);
  }
}
// Observer only. These world coordinates never enter lane() or perceive().
function glow(ctx, x, y, r, colour) {
  const light = ctx.createRadialGradient(x, y, 0, x, y, r);
  light.addColorStop(0, colour + "90");
  light.addColorStop(0.33, colour + "40");
  light.addColorStop(1, colour + "00");
  ctx.fillStyle = light;
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
}
function planScenery(ctx, xy, scale) {
  const day = settings.light === 1,
    dark = settings.light === 2;
  // Access lanes connect neighbouring lots, beneath roofs and vegetation.
  const lots = boxes.filter((b) => b.type === "building" || b.type === "lot");
  for (const lot of lots) {
    const [u, v] = xy(lot.x, lot.z);
    for (const other of lots) {
      if (!(
        (other.x === lot.x && other.z - lot.z === 22) ||
        (other.z === lot.z && other.x - lot.x === 18)
      ))
        continue;
      const [a, b] = xy(other.x, other.z);
      ctx.lineWidth = scale * 3.4;
      ctx.strokeStyle = day ? "#737979" : "#2b363f";
      ctx.beginPath();
      ctx.moveTo(u, v);
      ctx.lineTo(a, b);
      ctx.stroke();
    }
  }
  for (const b of boxes) {
    const [u, v] = xy(b.x, b.z);
    if (b.type === "tree") {
      const radius = (b.w * scale) / 2;
      ctx.beginPath();
      ctx.arc(u + radius * 0.52, v + radius * 0.48, radius, 0, TAU);
      ctx.fillStyle = "#04091159";
      ctx.fill();
      const g = ctx.createRadialGradient(
        u - radius * 0.36,
        v - radius * 0.36,
        0,
        u,
        v,
        radius,
      );
      g.addColorStop(
        0,
        day
          ? "#98af68"
          : dark
            ? "#305451"
            : ["#50785a", "#44796f", "#688053"][b.variant % 3],
      );
      g.addColorStop(1, day ? "#345747" : dark ? "#132b32" : "#1c413e");
      ctx.beginPath();
      ctx.arc(u, v, radius, 0, TAU);
      ctx.fillStyle = g;
      ctx.fill();
    } else if (b.type === "lot" || b.type === "building") {
      const random = seededRandom((b.z * 1731 + b.x * 391) | 0);
      const x = u - (b.d * scale) / 2,
        y = v - (b.w * scale) / 2;
      function rect(a, c, w, h, col) {
        ctx.fillStyle = col;
        ctx.fillRect(x + a * scale, y + c * scale, w * scale, h * scale);
      }
      rect(-0.8, -0.8, b.d + 1.6, b.w + 1.6, day ? "#84908c" : "#39434a");
      if (b.type === "lot") {
        rect(0, 0, b.d, b.w, day ? "#4a5559" : "#222831");
        for (let i = 0; i < 7; i++)
          for (const row of [0, 8.5]) {
            rect(1 + i * 2.65, row, 0.12, 4.5, "#afafa4");
            if (i < 6 && random() > 0.5) {
              const a = 1.5 + i * 2.65;
              rect(
                a,
                row + 0.3,
                1.7,
                3.8,
                ["#c07a50", "#6798ae", "#c0c6c7", "#913f41", "#4b5563"][
                  Math.floor(random() * 5)
                ],
              );
              rect(a + 0.1, row + 1, 1.5, 2, "#273a4a");
            }
          }
      } else {
        rect(0.35 * b.h, 0.28 * b.h, b.d, b.w, "#00061266");
        rect(0, 0, b.d, b.w, day ? "#bbc0b3" : dark ? "#384353" : "#677484");
        rect(
          0.5,
          0.5,
          b.d - 1,
          b.w - 1,
          day ? "#969b94" : dark ? "#252d38" : "#465360",
        );
        for (let i = 1; i < b.d - 1; i += 2.5)
          rect(i, 0.6, 0.12, b.w - 1.2, "#c0d0e01c");
        const variant = random();
        if (variant < 0.39) {
          for (let u = 1.5; u < b.d - 3; u += 3.1)
            for (let v = 1.5; v < b.w - 2.8; v += 2.2) {
              rect(u, v, 2.88, 2, day ? "#547898" : "#244460");
              rect(u, v, 2.88, 0.21, "#a4cee87a");
            }
        } else if (variant < 0.62) {
          rect(1.4, 1.4, b.d - 2.8, b.w - 2.8, day ? "#667d55" : "#304d44");
          for (let k = 0; k < 8; k++)
            rect(
              1.6 + random() * (b.d - 4.8),
              1.6 + random() * (b.w - 4.8),
              1.6,
              1.6,
              "#8cb66e55",
            );
        } else
          for (const a of [1.5, 4.6]) {
            rect(a + 0.55, 2.1, 2.6, 2.8, "#00081960");
            rect(a, 1.5, 2.6, 2.8, day ? "#dce1dc" : "#76818b");
            rect(a + 0.4, 1.9, 1.8, 1.9, "#34404a");
          }
        if (!day)
          for (let i = 1; i < b.d - 2; i += 2)
            if (sin(i + b.x) > 0.05) rect(i, b.w - 0.3, 1.2, 0.36, "#fbd08a");
      }
    }
  }
}

function pointLayer(ctx, w, h) {
  let layer = ctx.scanLayer;
  if (!layer || layer.w !== w || layer.h !== h) {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const context = canvas.getContext("2d"),
      image = context.createImageData(w, h);
    layer = ctx.scanLayer = { w, h, context, image, bytes: image.data };
  } else layer.bytes.fill(0);
  return layer;
}
function overview(ctx, ratio) {
  const { width: w, height: h } = ctx.canvas;
  const inset =
    ctx.canvas === $("radar") &&
    $("expand").getAttribute("aria-pressed") !== "true";
  const scale = inset
    ? min(w / 80, h / 54)
    : min(w / (course.east - course.west + 32), h / (course.depth + 36));
  const pose = scanPose;
  function xy(x, z) {
    if (inset)
      return [w / 2 + (z - pose.z) * scale, h / 2 + (x - pose.x) * scale];
    return [
      w / 2 + (z - (course.west + course.east) / 2) * scale,
      h / 2 + (x + course.depth / 2 + 2) * scale,
    ];
  }
  const day = settings.light === 1;
  ctx.fillStyle = "#0d131b";
  ctx.fillRect(0, 0, w, h);
  function onMap(road) {
    return (
      !inset ||
      (abs(road.x - pose.x) <= h / (2 * scale) + road.radius &&
        abs(road.z - pose.z) <= w / (2 * scale) + road.radius)
    );
  }
  function loopLine(d, width, color, dashes = []) {
    ctx.beginPath();
    ctx.setLineDash(dashes);
    for (let i = 0; i < course.length; i += 0.55)
      ctx.lineTo(...xy(...track(i, d)));
    ctx.closePath();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (!courseUrban()) planScenery(ctx, xy, scale);
  if (courseUrban()) {
    for (const road of roads) {
      if (road.paint || !onMap(road)) continue;
      ctx.beginPath();
      for (const p of road.path) ctx.lineTo(...xy(...p));
      ctx.fillStyle = road.color === "#929997" ? "#313d48" : "#1c252e";
      ctx.fill();
    }
  } else {
    loopLine(0, 10.4 * scale, "#536169");
    loopLine(0, 8.5 * scale, "#171f28");
  }
  for (const [i, path] of markings().entries()) {
    ctx.beginPath();
    for (const p of path) ctx.lineTo(...xy(...p));
    ctx.fillStyle = i ? "#e6ecff" : "#06090e";
    ctx.fill();
  }
  for (const b of boxes) {
    const [u, v] = xy(b.x, b.z);
    if (courseUrban()) {
      if (b.type === "tree") {
        ctx.fillStyle = ["#204836", "#173d30", "#25453a"][b.variant % 3];
        ctx.beginPath();
        ctx.arc(u, v, (b.w * scale) / 2, 0, TAU);
        ctx.fill();
      } else if (b.type === "building") {
        const w = b.d * scale,
          h = b.w * scale;
        ctx.fillStyle = "#202b36";
        ctx.fillRect(u - w / 2, v - h / 2, w, h);
        ctx.fillStyle = "#344250";
        ctx.fillRect(u - w * 0.36, v - h * 0.32, w * 0.45, h * 0.4);
      } else if (
        [
          "parked",
          "traffic",
          "gate",
          "person",
          "wall",
          "stop",
          "parking",
          "crosswalk",
          "tunnel",
          "vehicle",
          "cone",
          "roadwork",
        ].includes(b.type)
      ) {
        ctx.fillStyle =
          b.type === "roadwork" || b.type === "cone"
            ? "#f38738"
            : b.type === "wall"
              ? "#5d6972"
              : b.type === "parked"
                ? "#7095a6"
                : b.type === "stop"
                  ? "#f55446"
                  : b.type === "traffic" ||
                      b.type === "person" ||
                      b.type === "gate"
                    ? "#ffab46"
                    : "#598afd";
        const dx = max(2 * ratio, b.d * scale),
          dy = max(2 * ratio, b.w * scale);
        ctx.fillRect(u - dx / 2, v - dy / 2, dx, dy);
      }
    } else if (b.type === "lamp") {
      if (!day) glow(ctx, u, v, scale * (dark ? 14 : 11), "#ffb554");
      ctx.fillStyle = day ? "#192d36" : "#fff7cb";
      ctx.fillRect(u - 1.5 * ratio, v - 1.5 * ratio, 3 * ratio, 3 * ratio);
    } else if (b.type === "stop") {
      ctx.fillStyle = "#fc503b";
      ctx.fillRect(u - 3 * ratio, v - 3 * ratio, 6 * ratio, 6 * ratio);
    } else if (b.type === "vehicle") {
      ctx.fillStyle = "#e4a344";
      ctx.fillRect(u - 2 * scale, v - scale, 4 * scale, 2 * scale);
    }
  }
  const [u, v] = xy(pose.x, pose.z);
  if (!day && !courseUrban()) {
    ctx.save();
    ctx.translate(u, v);
    ctx.rotate(pose.a);
    for (const side of [-1, 1]) {
      const ray = ctx.createLinearGradient(2 * scale, 0, 20 * scale, 0);
      ray.addColorStop(0, "#ecfbffab");
      ray.addColorStop(0.4, "#bfebff44");
      ray.addColorStop(1, "#b5e3ff00");
      ctx.fillStyle = ray;
      ctx.beginPath();
      ctx.moveTo(2 * scale, side * 0.8 * scale);
      ctx.lineTo(20 * scale, scale * (side * 2 - 4));
      ctx.lineTo(20 * scale, scale * (side * 2 + 4));
      ctx.fill();
    }
    ctx.restore();
  }
  const reach = scale * settings.range;
  for (let i = -16; i <= 16; i++) {
    const a = pose.a + (i * PI) / 64;
    ctx.beginPath();
    ctx.moveTo(u, v);
    ctx.lineTo(u + reach * cos(a), v + reach * sin(a));
    ctx.strokeStyle = "#2aceff48";
    ctx.lineWidth = 0.75 * ratio;
    ctx.stroke();
  }
  // One transparent raster per map, instead of a Canvas draw call per return.
  const layer = pointLayer(ctx, w, h);
  const buffer = layer.bytes;
  function cloud(p, list, alpha, step) {
    const ca = cos(p.a) * scale,
      sa = sin(p.a) * scale;
    const [u, v] = xy(p.x, p.z);
    const size = max(1, Math.round(ratio * tuning.dot));
    for (let i = 0; i < list.length; i += step) {
      const point = list[i],
        x = point[0],
        z = point[1],
        y = point[2];
      const px = Math.floor(u + ca * z - sa * x),
        py = Math.floor(v + ca * x + sa * z);
      if (px < 0 || py < 0 || px + size >= w || py + size >= h) continue;
      const color = returnColour(y, point[3]);
      const side = y < 0.22 ? size : size + 1;
      for (let a = 0; a < side; a++)
        for (let b = 0; b < side; b++) {
          const index = 4 * ((py + a) * w + px + b);
          buffer[index] = color >> 16;
          buffer[index + 1] = (color >> 8) & 255;
          buffer[index + 2] = color & 255;
          buffer[index + 3] = alpha;
        }
    }
  }
  for (let i = historyScans.length - 1; i >= 0; i--) {
    const old = historyScans[i];
    cloud(old.pose, old.points, 145 - 14 * i, quiet ? 3 : 1);
  }
  cloud(pose, points, 230, 1);
  layer.context.putImageData(layer.image, 0, 0);
  ctx.drawImage(layer.context.canvas, 0, 0, w, h);
  if (!courseUrban())
    loopLine(0, 1.45 * ratio, "#eef5ff", [2 * scale, 2 * scale]);
  if (!courseUrban())
    for (const d of [-3.92, 3.92]) loopLine(d, 2 * ratio, "#f1f5ff");
  else
    for (const road of roads) {
      if (!road.paint || !onMap(road)) continue;
      ctx.beginPath();
      for (const p of road.path) ctx.lineTo(...xy(...p));
      ctx.closePath();
      ctx.fillStyle = "#f1f5ff";
      ctx.fill();
      ctx.strokeStyle = "#f1f5ff";
      ctx.lineWidth = ratio * 0.8;
      ctx.stroke();
    }
  ctx.save();
  ctx.translate(u, v);
  ctx.rotate(pose.a);
  ctx.fillStyle = "#ffbe39";
  ctx.fillRect(-scale, -scale, 2 * scale, 2 * scale);
  ctx.fillStyle = "#182434";
  ctx.fillRect(-0.6 * scale, -0.6 * scale, 1.2 * scale, 1.2 * scale);
  ctx.fillStyle = "white";
  ctx.fillRect(0.7 * scale, -0.7 * scale, 0.3 * scale, 1.4 * scale);
  ctx.restore();
}
function snapshot() {
  return {
    frame,
    diagnostics,
    raw,
    streak,
    action,
    points,
    elapsed,
    projected,
  };
}
function updateInspector(
  { frame, diagnostics, raw, streak, action, points, elapsed, projected },
  insight,
) {
  if (!diagnostics || !frame) return;
  const [
    turn,
    near,
    stop,
    n,
    ,
    ,
    ,
    ,
    confidence,
    offset,
    l,
    r,
    lb,
    rb,
    nl,
    nr,
    skip,
  ] = diagnostics;
  const deg = (v) => ((v * 180) / PI).toFixed(2) + "°";
  const angle = (slope, count) => (count ? deg(-Math.atan(slope)) : "—");
  if (!$("inspect").hidden) {
    const values = [
      angle(lb, nl) + " / " + angle(rb, nr),
      n ? deg(-atan2(offset, aim)) : "—",
      n ? (offset * modelCm).toFixed(1) + " cm" : "—",
      nl + " / " + nr,
      skip,
      raw,
      streak + " / 5",
      deg(turn),
      action,
      near < 100 ? (near * modelCm).toFixed(1) + " cm" : "—",
      confidence
        ? "STOP " + confidence.toFixed(3)
        : insight?.boxes?.length
          ? insight.boxes.reduce((a, b) => (a[5] > b[5] ? a : b))[0] +
            " " +
            max(...insight.boxes.map((b) => b[5])).toFixed(2)
          : "—",
      points.length.toLocaleString(),
      native ? "C++" : "JavaScript",
      Math.round(elapsed * 10),
    ];
    for (const [i, dd] of [...$("metrics").querySelectorAll("dd")].entries())
      dd.textContent = values[i];
  }
  const display = $("detector").value,
    compare = ["yolo", "both"].includes(display);
  $("camera").hidden = display !== "raw";
  $("scope").hidden = display === "raw" || display === "yolo";
  $("masks").hidden = !compare;
  $("backend").textContent =
    display === "raw"
      ? "Raw camera · 640 × 360"
      : insight?.error ||
        (insight?.cv
          ? "OpenCV" +
            (insight.yolo ? " + YOLO" : "") +
            " · " +
            insight.ms +
            " ms"
          : native
            ? "Image threshold · local"
            : "Browser CV · start server for YOLO");
  if (display === "raw") return;
  function box(ctx, [name, x, y, w, h, score], colour) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = 3;
    ctx.strokeRect(x, y, w, h);
    ctx.font = "bold 17px monospace";
    ctx.textAlign = "left";
    const text = name + (score != null ? " " + score.toFixed(2) : "");
    const tx = clamp(x, 0, 640 - 11 * text.length - 6),
      ty = y < 22 ? y + 21 : y;
    ctx.fillStyle = colour;
    ctx.fillRect(tx, ty - 21, 11 * text.length + 6, 21);
    ctx.fillStyle = "#031013";
    ctx.fillText(text, tx + 3, ty - 5);
  }
  function labels(ctx) {
    if ($("truth").checked) for (const b of projected) box(ctx, b, "#ffe138");
  }
  if (compare) {
    const m = $("masks").getContext("2d");
    m.fillStyle = "#090f17";
    m.fillRect(0, 0, 640, 360);
    if (insight?.yolo) {
      m.drawImage(insight.yolo, 0, 0);
      for (const b of insight.boxes)
        if (b[0] === "obstacle") box(m, b, "#66ff54");
      labels(m);
      m.fillStyle = "#ffffff";
      m.font = "bold 17px monospace";
      m.fillText(
        "YOLO  " +
          insight.boxes
            .map((b) => b[0] + " " + b[5].toFixed(2))
            .slice(0, 4)
            .join("  "),
        14,
        26,
      );
    } else {
      m.font = "18px monospace";
      m.fillStyle = "#f2bc64";
      m.fillText(
        native
          ? "Waiting for YOLO · check LANE_ONNX"
          : "YOLO requires the local server",
        26,
        181,
      );
    }
  }
  if (display === "yolo") return;
  const ctx = $("scope").getContext("2d");
  if (insight?.cv) ctx.drawImage(insight.cv, 0, 0);
  else {
    // Show a thresholded preview without writing into the sensor buffer.
    const data = ctx.createImageData(640, 360);
    let x0 = 640,
      x1 = 0,
      y0 = 360,
      y1 = 0;
    for (let i = 0; i < data.data.length; i += 4) {
      const r = frame.data[i],
        g = frame.data[i + 1],
        b = frame.data[i + 2];
      const white = i >= 180 * 640 * 4 && 299 * r + 587 * g + 114 * b > 160000;
      const red = r > 155 && g < 70 && b < 80;
      if (red) {
        const x = (i / 4) % 640,
          y = Math.floor(i / 2560);
        x0 = min(x0, x);
        y0 = min(y0, y);
        x1 = max(x1, x);
        y1 = max(y1, y);
      }
      data.data[i] = white || red ? 255 : 0;
      data.data[i + 1] = white ? 255 : 0;
      data.data[i + 2] = white ? 255 : 0;
      data.data[i + 3] = 255;
    }
    ctx.putImageData(data, 0, 0);
    if (!confidence && x1 - x0 > 6 && y1 - y0 > 6)
      box(ctx, ["Red mask", x0, y0, x1 - x0, y1 - y0], "#55ff49");
  }
  labels(ctx);
  for (const b of insight?.signs || []) box(ctx, b, "#55ff49");
  if (confidence) box(ctx, ["STOP", ...diagnostics.slice(4, 9)], "#55ff49");
  // Project only the measured cluster which limited the speed.
  if (near < 12) {
    let x0 = 640,
      x1 = 0,
      y0 = 360,
      y1 = 0;
    ctx.fillStyle = "#ff8040";
    for (const [x, z, y] of points) {
      if (
        z <= 0 ||
        abs(x) >= 1 ||
        y <= 0.3 ||
        y >= 1.8 ||
        Math.floor(z * 2) !== Math.floor(near * 2)
      )
        continue;
      const u = 320 + (340 * x) / z,
        v = 180 + (340 * (1.45 - y)) / z;
      x0 = min(x0, u);
      x1 = max(x1, u);
      y0 = min(y0, v);
      y1 = max(y1, v);
      ctx.fillRect(u - 1, v - 1, 3, 3);
    }
    if (x1 >= x0)
      box(
        ctx,
        [
          "LiDAR " + (near * modelCm).toFixed(1) + " cm",
          x0 - 4,
          y0 - 4,
          x1 - x0 + 8,
          y1 - y0 + 8,
        ],
        "#ff9142",
      );
  }
  function fit(a, b, color) {
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = 6;
    for (const f of [3.2, 7.9])
      ctx.lineTo(320 + (340 * (a + b * (f - aim))) / f, 180 + 493 / f);
    ctx.stroke();
  }
  if (nl) fit(l, lb, "#00dcff");
  if (nr) fit(r, rb, "#ff964a");
  if (n) fit(offset, (lb + rb) / ((nl ? 1 : 0) + (nr ? 1 : 0)), "#00ff53");
  if (n) {
    ctx.fillStyle = "#ffda38";
    ctx.beginPath();
    ctx.arc(320 + (340 * offset) / aim, 180 + 493 / aim, 7, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = "#57ff64";
  ctx.font = "bold 21px monospace";
  ctx.fillText(raw, 15, 32);
  ctx.fillStyle = "#b4bbc6";
  ctx.font = "15px monospace";
  ctx.fillText("L " + angle(lb, nl) + "   R " + angle(rb, nr), 15, 56);
}

function draw(orbitOnly = false) {
  const ctx = resize("world");
  const W = ctx.canvas.width,
    H = ctx.canvas.height;
  if (!W || !H) return;
  const ratio = min(quiet ? 1 : 2, window.devicePixelRatio || 1);
  if ($("expand").getAttribute("aria-pressed") === "true") {
    overview(resize("radar"), ratio);
  } else if ($("enlarge").getAttribute("aria-pressed") === "true") {
    // The full camera inspector covers both world canvases.
  } else if (mode === "Map") {
    overview(ctx, ratio);
  } else {
    // Align the view with the pose at exposure, before the next physics step.
    const pose = scanPose;
    const yaw = pose.a + orbit,
      d = distance * cos(pitch);
    const v = view(
      ctx,
      pose.x - d * sin(yaw),
      pose.z - d * cos(yaw),
      distance * sin(pitch) + 0.85,
      yaw,
      pitch * 0.68,
      min(W * 0.91, H * 1.18),
    );
    if (mode === "Points") {
      drawScan(ctx, ratio, min(W * 0.91, H * 1.18));
    } else {
      v.landscape();
      if (mode === "Hybrid") drawCloud(ctx, v, pose, ratio);
    }
    if (mode !== "Points")
      v.poly(
        [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].map(([x, z]) => local(pose, x, z)),
        "#00000065",
      );
    drawRover(v, pose);
    if (orbitOnly !== true && !$("plan").hidden)
      overview(resize("radar"), ratio);
  }
  updateDrivingData();
  if (orbitOnly === true) return;
  if (!native || $("detector").value === "raw" || !insight)
    updateInspector(snapshot(), null);
  else if (paused || orbitOnly !== false)
    updateInspector(insight.sample, insight.result);
  const chart = resize("historyPlot"),
    cw = chart.canvas.width,
    ch = chart.canvas.height;
  chart.clearRect(0, 0, cw, ch);
  chart.strokeStyle = "#344148";
  chart.beginPath();
  chart.moveTo(0, ch * 0.5);
  chart.lineTo(cw, ch * 0.5);
  chart.stroke();
  chart.beginPath();
  trail.forEach((s, i) =>
    chart.lineTo(cw * (1 + (i - trail.length) / 120), ch * (0.5 - s)),
  );
  chart.lineWidth = 1.5 * ratio;
  chart.strokeStyle = "#65d5c1";
  chart.stroke();
}
function updateDrivingData() {
  $("command").textContent = stable;
  $("command").dataset.state = stable;
  $("offset").textContent = diagnostics?.[3]
    ? (diagnostics[9] * modelCm).toFixed(1) + " cm"
    : "—";
  $("gap").classList.toggle("blocked", gap < 12 || blocked);
  $("time").textContent =
    String(Math.floor(elapsed / 60)).padStart(2, "0") +
    ":" +
    (elapsed % 60).toFixed(1).padStart(4, "0");
  $("speed").textContent = (car.v * modelCm).toFixed(1);
  $("steer").textContent = ((car.turn * 180) / PI).toFixed(1) + "°";
  $("gap").textContent =
    gap < 100 ? (gap * modelCm).toFixed(1) + " cm" : "Clear";
  $("action").textContent = auto ? action : "Manual";
  $("count").textContent = points.length.toLocaleString() + " pts";
}
// Portable baseline for file://. Uses only image samples and vehicle-relative returns.
function observe(data, cloud) {
  let red = 0,
    stop = 100,
    near = 100;
  for (let y = 0; y < 360; y += 2)
    for (let x = 0; x < 640; x += 2) {
      const i = (640 * y + x) * 4;
      if (data[i] > 155 && data[i + 1] < 70 && data[i + 2] < 80) red++;
    }
  // Group returns in half-metre depth slices within the driving corridor.
  const count = new Uint16Array(130),
    ranges = new Float64Array(130).fill(100);
  for (const [x, z, y, m] of cloud) {
    if (z > 0 && z < 65 && abs(x) < 1 && y > 0.3 && y < 1.8) {
      const i = Math.floor(z * 2);
      ranges[i] = min(ranges[i], z);
      if (++count[i] >= 3) near = min(near, ranges[i]);
    }
    if (red > 50 && m && abs(x) < 0.6 && z > 0) stop = min(stop, z);
  }
  const [turn, n, ...detail] = lane(data, prior);
  return [turn, near, stop, n, 0, 0, 0, 0, 0, ...detail];
}
let projected = [];
// Evaluator-only ideal bounds, independent of detections. No occlusion correction.
function referenceBoxes(camera) {
  const labels = [];
  for (const b of boxes) {
    if (
      ![
        "stop",
        "parking",
        "tunnel",
        "crosswalk",
        "person",
        "vehicle",
        "traffic",
        "parked",
        "gate",
      ].includes(b.type)
    )
      continue;
    const pts = [];
    for (const dx of [-1, 1])
      for (const dz of [-1, 1])
        for (const dy of [0, 1]) {
          const p = camera.project([
            b.x + (dx * b.w) / 2,
            b.z + (dz * b.d) / 2,
            b.y + dy * b.h,
          ]);
          if (p[2] > 0.2) pts.push(camera.pixel(p));
        }
    if (pts.length !== 8) continue;
    const X = pts.map((p) => clamp(p[0], 0, 640)),
      Y = pts.map((p) => clamp(p[1], 0, 360));
    const x = min(...X),
      y = min(...Y),
      w = max(...X) - x,
      h = max(...Y) - y;
    if (w > 6 && h > 6) labels.push([b.type, x, y, w, h]);
  }
  return labels;
}
let inspecting = false;
async function inspectFrame() {
  if (!native || !frame || !diagnostics || inspecting) return;
  const sample = snapshot(),
    image = sample.frame,
    id = epoch;
  const detector = $("detector").value;
  if (detector === "raw") return;
  inspecting = true;
  let result;
  try {
    const response = await fetch("/inspect", {
      method: "POST",
      headers: { "X-Compare": ["both", "yolo"].includes(detector) ? "1" : "0" },
      body: image.data,
    });
    if (!response.ok) throw Error();
    result = await response.json();
    for (const key of ["cv", "yolo"])
      if (result[key]) {
        const img = new Image();
        img.src = result[key];
        await img.decode();
        result[key] = img;
      }
  } catch {
    result = { error: "Inspector unavailable · local threshold" };
  }
  inspecting = false;
  if (
    id !== epoch ||
    detector !== $("detector").value ||
    (paused && image !== frame)
  ) {
    if (!busy) inspectFrame();
    return;
  }
  insight = { sample, result };
  updateInspector(sample, result);
}
// Blob copies the view, so future scans can reuse this storage.
let packed = new Float32Array(0),
  packedCloud;
function packScan(cloud) {
  const length = cloud.length * 5;
  if (packedCloud !== cloud) {
    if (packed.length < length)
      packed = new Float32Array(max(length, 720 * settings.layers * 5));
    let k = 0;
    for (const point of cloud) {
      for (let j = 0; j < 5; j++) packed[k++] = point[j];
    }
    packedCloud = cloud;
  }
  return packed.subarray(0, length);
}
function tick(render = true) {
  const moved = courseUrban() && moveActors();
  const camera = view(rgb, car.x, car.z, 1.45, car.a, 0, 340);
  camera.landscape();
  if (
    tuning.memory &&
    points.length &&
    abs(car.x - scanPose.x) + abs(car.z - scanPose.z) > 0.03
  ) {
    historyScans.unshift({
      pose: scanPose,
      points: points.filter((p) => p[2] <= 0.07),
    });
    historyScans.length = min(tuning.memory, historyScans.length);
  }
  // A noiseless scan is identical until a ray origin, actor or layer changes.
  if (
    moved ||
    settings.noise ||
    !points.length ||
    scanLayers !== settings.layers ||
    scanPose.x !== car.x ||
    scanPose.z !== car.z ||
    scanPose.a !== car.a
  ) {
    scanPose = { ...car };
    scanLayers = settings.layers;
    scan();
  }
  frame = rgb.getImageData(0, 0, 640, 360);
  projected = referenceBoxes(camera);
  const pixels = frame.data;
  packet = () => new Blob([imu, pixels, packScan(cloud)]);
  const cloud = points,
    imu = new Float32Array([
      car.v,
      car.acc,
      (car.v * Math.tan(car.turn)) / wheelbase,
    ]);
  if (!native) {
    advance(observe(pixels, points), render);
    return;
  }
  const id = epoch;
  busy = true;
  fetch("/observe", {
    method: "POST",
    headers: { "X-Lane-Centre": String(prior) },
    body: packet(),
  })
    .then((res) => {
      if (!res.ok) throw Error("Perception error");
      return res.json();
    })
    .then((result) => {
      if (id === epoch) advance(result, render);
    })
    .catch(() => {
      if (id !== epoch) return;
      pause(true);
      $("engine").textContent = "Controller unavailable";
    })
    .finally(() => (busy = false));
}
// Export is separate from inference. This palette contains one red STOP sign.
$("export").onclick = () => {
  if (!frame) return;
  pause(true);
  const name = "loop-" + settings.seed + "-" + Date.now();
  const sample = $("sample");
  sample.getContext("2d").putImageData(frame, 0, 0);
  let left = 640,
    right = -1,
    top = 360,
    bottom = -1;
  for (let y = 0; y < 360; y++)
    for (let x = 0; x < 640; x++) {
      const i = (y * 640 + x) * 4;
      if (
        frame.data[i] > 155 &&
        frame.data[i + 1] < 70 &&
        frame.data[i + 2] < 80
      ) {
        left = min(left, x);
        right = max(right, x);
        top = min(top, y);
        bottom = max(bottom, y);
      }
    }
  const label =
    right < 0
      ? ""
      : [
          0,
          (left + right + 1) / 1280,
          (top + bottom + 1) / 720,
          (right - left + 1) / 640,
          (bottom - top + 1) / 360,
        ].join(" ");
  $("annotation").textContent = label
    ? "Class 0 · STOP · Check the red mask before training."
    : "No visible STOP · Negative sample";
  $("imageFile").href = sample.toDataURL();
  $("imageFile").download = name + ".png";
  $("labels").href = URL.createObjectURL(new Blob([label]));
  $("labels").download = name + ".txt";
  $("packet").href = URL.createObjectURL(packet());
  $("packet").download = name + ".bin";
  $("capture").showModal();
};
$("capture").onclose = () => {
  for (const id of ["labels", "packet"]) URL.revokeObjectURL($(id).href);
};
function advance(result, render = true) {
  let [turn, near, stop, n, x, y, w, h, confidence, offset] = result;
  diagnostics = result;
  if (n) {
    prior = clamp(offset, -2, 2);
    misses = 0;
  } else if (++misses >= 15) prior = 0;
  const dev = (-atan2(offset, aim) * 180) / PI;
  const next = !n
    ? "LOST"
    : Math.abs(dev) <= 6
      ? "STRAIGHT"
      : dev > 0
        ? "LEFT"
        : "RIGHT";
  streak = next === raw ? streak + 1 : 1;
  raw = next;
  if (streak >= 5) stable = raw;

  gap = near;
  let target = tuning.cruise / modelCm;
  ignore = max(0, ignore - 0.1);
  if (!n) {
    target = 0;
    action = "Lane lost";
  } else action = "Lane tracking";
  if (stop < 18 && !ignore && hold <= 0) {
    target = min(target, Math.sqrt(max(0, 3 * (stop - 3.1))));
    action = "Stop approach";
    if (stop <= 3.1 && car.v <= 0.4) hold = tuning.waitTime;
  }
  if (hold > 0) {
    target = 0;
    action = "Holding";
    hold = Math.round((hold - 0.1) * 10) / 10;
    if (hold <= 0) ignore = 7;
  }
  if (near < 4.25) {
    blocked = true;
    clearTicks = 0;
  }
  if (blocked && near >= 4.25 && ++clearTicks >= 4) blocked = false;
  if (near < 12 || blocked) {
    target = blocked ? 0 : min(target, max(0, (near - 4) * 0.75));
    action = "Obstacle";
  }
  if (!auto) {
    turn = 0.42 * (keys.has("ArrowRight") - keys.has("ArrowLeft"));
    target = keys.has("ArrowDown") ? 0 : keys.has("ArrowUp") ? 6 : car.v;
  }
  car.acc = clamp((target - car.v) * 10, -4, 2);
  car.v = max(0, car.v + 0.1 * car.acc);
  car.turn = clamp(turn, -0.45, 0.45);
  car.a += (car.v * Math.tan(car.turn) * 0.1) / wheelbase;
  car.x += car.v * sin(car.a) * 0.1;
  car.z += car.v * cos(car.a) * 0.1;
  if (courseUrban() && boxes.some((b) => contact(car, b))) {
    impact = true;
    car.v = 0;
    action = "Contact";
    pause(true);
  }
  elapsed += 0.1;
  trail.push(car.turn);
  if (trail.length > 120) trail.shift();
  if (render || impact || paused) {
    draw();
    if (native) inspectFrame();
  } else if (
    mode === "Points" &&
    $("expand").getAttribute("aria-pressed") !== "true" &&
    $("enlarge").getAttribute("aria-pressed") !== "true"
  ) {
    draw(true);
  }
}
function pause(value) {
  paused = value;
  if (value && !busy && frame && !impact) {
    if (native && insight?.sample.frame !== frame) inspectFrame();
    draw();
  }
  document.body.classList.toggle("paused", paused);
  $("play").title = paused ? "Play (space)" : "Pause (space)";
  $("play").setAttribute("aria-label", paused ? "Play" : "Pause");
  $("status").textContent = paused ? "Paused" : "Live";
}
// Browser controls
let panel = "plan";
function showPanel() {
  const selected = mode === "Map" && panel === "plan" ? "inspect" : panel;
  for (const button of $("panels").children) {
    const id = button.getAttribute("aria-controls");
    button.setAttribute("aria-pressed", id === selected);
    $(id).hidden = id !== selected;
  }
}
for (const button of $("panels").children)
  button.onclick = () => {
    panel = button.getAttribute("aria-controls");
    showPanel();
    draw("panel");
  };
const sliders = $("tune").querySelectorAll("input");
function setSlider(field) {
  tuning[field.id] = Number(field.value);
  field.previousElementSibling.textContent =
    field.value + " " + field.dataset.unit;
  historyScans.length = min(tuning.memory, historyScans.length);
}
for (const field of sliders) {
  setSlider(field);
  field.oninput = () => {
    setSlider(field);
    if (paused) draw();
  };
}
$("liveLayers").onchange = () => {
  $("layers").value = $("liveLayers").value;
  settings.layers = Number($("layers").value);
  historyScans.length = 0;
  updateSpec();
};
$("defaults").onclick = () => {
  for (const field of sliders) {
    field.value = field.defaultValue;
    setSlider(field);
  }
  $("liveLayers").value = "48";
  $("liveLayers").onchange();
  if (paused) draw();
};
$("truth").onchange = draw;
function zoomInspector(enabled) {
  const active = document
    .querySelector("main")
    .classList.toggle("zoom", enabled);
  $("enlarge").setAttribute("aria-pressed", active);
}
$("enlarge").onclick = () => {
  zoomInspector($("enlarge").getAttribute("aria-pressed") !== "true");
  draw();
};
$("quiet").onchange = () => {
  quiet = $("quiet").checked;
  draw();
};
$("detector").onchange = () => {
  insight = null;
  zoomInspector($("detector").value === "both");
  draw();
  if (!busy) inspectFrame();
};
const fields = [...$("settings").querySelectorAll("input,select")];
function loadMap() {
  const params = new URLSearchParams(location.hash.slice(1));
  // Existing shared seeds keep their original layout.
  $("urban").checked = !params.has("seed");
  $("light").value = params.has("seed") && !params.has("urban") ? "0" : "1";
  for (const field of fields) {
    const value = params.get(field.id);
    if (value === null) continue;
    if (field.type === "checkbox") field.checked = value === "1";
    else {
      const old = field.value;
      field.value = value;
      if (!field.value || !field.checkValidity()) field.value = old;
    }
  }
  configure();
}
function applyMap() {
  configure();
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(settings))
    params.set(key, Number(value));
  history.replaceState(null, "", "#" + params);
  pause(false);
}
function randomSeed() {
  const current = Number($("seed").value);
  let seed;
  do seed = 1 + Math.floor(Math.random() * 999999);
  while (seed % 3 === current % 3);
  $("seed").value = seed;
}
function previewMap() {
  const seed = Number($("seed").value);
  $("radius").disabled = !!seed;
  $("urban").disabled = !seed;
  $("traffic").disabled = !seed || !$("urban").checked;
  const c = makeCourse(
    seed,
    clamp(Number($("radius").value), 20, 60),
    $("urban").checked,
  );
  $("layoutName").textContent =
    (seed && $("urban").checked ? "Urban · " : "") +
    (c.name || (seed ? "Woodland" : "Practice oval"));
  const ctx = $("mini").getContext("2d");
  const scale = min(610 / (c.east - c.west + 12), 205 / (c.depth + 12));
  ctx.fillStyle = "#091117";
  ctx.fillRect(0, 0, 640, 226);
  for (const [d, color] of [
    [-4, "#9caebe"],
    [4, "#9caebe"],
    [2, "#5de3cc"],
  ]) {
    ctx.beginPath();
    for (let i = 0; i < c.length; i++) {
      const [x, z] = c.point(i, d);
      ctx.lineTo(
        320 + (z - (c.east + c.west) / 2) * scale,
        113 + (x + 2 + c.depth / 2) * scale,
      );
    }
    ctx.closePath();
    ctx.lineWidth = 2;
    ctx.strokeStyle = color;
    ctx.stroke();
  }
}
$("randomize").onclick = () => {
  randomSeed();
  previewMap();
};
$("practice").onclick = () => {
  $("seed").value = "0";
  previewMap();
};
$("radius").oninput = $("urban").onchange = $("seed").oninput = previewMap;
$("shuffle").onclick = () => {
  randomSeed();
  applyMap();
};
$("route").onclick = () => $("edit").click();
window.onhashchange = loadMap;
$("play").onclick = () => pause(!paused);
$("expand").onclick = () => {
  const large = document.querySelector("main").classList.toggle("expanded");
  $("expand").setAttribute("aria-pressed", large);
  $("expand").title = large ? "Restore split view" : "Expand LiDAR view";
  $("expand").setAttribute("aria-label", $("expand").title);
  draw();
};
$("step").onclick = () => {
  pause(true);
  if (!busy) tick();
};
$("reset").onclick = () => {
  reset();
  if (!busy) tick();
};
$("drive").onclick = () => {
  auto = !auto;
  $("drive").setAttribute("aria-checked", auto);
  $("action").textContent = auto ? action : "Manual";
};
let wasPaused;
$("edit").onclick = () => {
  wasPaused = paused;
  pause(true);
  $("settings").returnValue = "cancel";
  previewMap();
  $("settings").showModal();
};
$("settings").onclose = () => {
  if ($("settings").returnValue === "apply") {
    applyMap();
  } else {
    for (const f of fields) {
      if (f.type === "checkbox") f.checked = settings[f.id];
      else f.value = settings[f.id];
    }
    pause(wasPaused);
  }
};
$("home").onclick = () => {
  orbit = -0.23;
  pitch = 0.43;
  distance = 11;
  draw();
};
for (const b of $("modes").children)
  b.onclick = () => {
    for (const tab of $("modes").children) {
      tab.classList.toggle("on", tab === b);
      tab.setAttribute("aria-pressed", tab === b);
    }
    mode = b.dataset.mode;
    showPanel();
    zoomInspector(false);
    document.querySelector("main").classList.toggle("map", mode === "Map");
    $("scene").classList.toggle("solid", mode === "Solid");
    if ($("expand").getAttribute("aria-pressed") === "true")
      $("expand").click();
    draw();
  };
const world = $("world");
let orbitDirty = false,
  lastOrbit = -Infinity;
world.onpointerdown = (e) => world.setPointerCapture(e.pointerId);
world.onpointermove = (e) => {
  if (mode !== "Map" && world.hasPointerCapture(e.pointerId)) {
    orbit -= e.movementX * 0.008;
    pitch = clamp(pitch + e.movementY * 0.006, 0.13, 1.35);
    orbitDirty = true;
  }
};
world.onwheel = (e) => {
  if (mode === "Map") return;
  e.preventDefault();
  distance = clamp(distance + e.deltaY * 0.012, 6, 36);
  orbitDirty = true;
};
window.onkeydown = (e) => {
  if ($("settings").open || $("capture").open) return;
  if (
    e.code === "Escape" &&
    $("expand").getAttribute("aria-pressed") === "true"
  )
    $("expand").click();
  if (e.code === "Escape") {
    zoomInspector(false);
    draw();
  }
  if (["SELECT", "INPUT"].includes(e.target.tagName)) return;
  if (e.code === "Space") {
    e.preventDefault();
    if (!e.repeat) pause(!paused);
  }
  if (e.key.startsWith("Arrow")) {
    e.preventDefault();
    keys.add(e.key);
    if (auto) $("drive").click();
  }
};
window.onkeyup = (e) => keys.delete(e.key);
window.onblur = () => keys.clear();
window.onresize = draw;
if (!native) $("detector").options[0].textContent = "Lane mask";
$("engine").textContent = native ? "C++ · 10 Hz" : "Browser · 10 Hz";
loadMap();
let last = -Infinity,
  lastPaint = -Infinity;
document.onvisibilitychange = () => {
  if (document.hidden) lastPaint = -Infinity;
};

function loop(t) {
  if (orbitDirty && !document.hidden && t - lastOrbit >= (quiet ? 50 : 16)) {
    lastOrbit = t;
    orbitDirty = false;
    draw(true);
  }
  if (
    !document.hidden &&
    !paused &&
    !busy &&
    t - last >= 99 / parseFloat($("rate").value)
  ) {
    last = t;
    const neural = ["yolo", "both"].includes($("detector").value);
    const render = !quiet || !frame || t - lastPaint >= (neural ? 399 : 199);
    if (render) lastPaint = t;
    tick(render);
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
