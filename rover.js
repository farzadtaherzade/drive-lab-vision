"use strict";

// Geometry and saved packets use full-course metres. One unit on the
// tabletop model is 15 cm. The tyres define the square footprint.
const modelCm = 15;
const halfBody = 15 / modelCm;
const wheelbase = 21 / modelCm;

// Build the flat faces once. The observer projects them directly without
// a mesh rasterizer, textures or a per-pixel depth buffer.
function roverFaces() {
  const faces = [];
  function face(points, color) {
    const center = [0, 0, 0];
    for (const p of points)
      for (let i = 0; i < 3; i++) center[i] += p[i] / points.length;
    faces.push({ points, color, center });
  }
  function connect(a, b, colors) {
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length;
      face([a[i], a[j], b[j], b[i]], colors[i % colors.length]);
    }
  }
  function deck(w, d, lo, hi, top, side) {
    const ring = (y) =>
      [
        [-w + 0.12, -d],
        [w - 0.12, -d],
        [w, -d + 0.12],
        [w, d - 0.12],
        [w - 0.12, d],
        [-w + 0.12, d],
        [-w, d - 0.12],
        [-w, -d + 0.12],
      ].map(([x, z]) => [x, z, y]);
    connect(ring(lo), ring(hi), [side]);
    face(ring(hi), top);
  }
  function cylinder(lo, hi, r, side, top, axle) {
    const ring = (a) =>
      Array.from({ length: 12 }, (_, i) => {
        const x = r * cos((i * TAU) / 12),
          z = r * sin((i * TAU) / 12);
        return axle ? [a, axle + x, 0.3 + z] : [x, z, a];
      });
    connect(ring(lo), ring(hi), side);
    face(ring(hi), top);
  }
  deck(0.68, 0.92, 0.21, 0.56, "#384452", "#18232f");
  deck(0.71, 1, 0.57, 0.67, "#ffbe39", "#cc7917");
  deck(0.54, 0.65, 0.68, 0.82, "#455466", "#222f39");
  for (const s of [-1, 1]) {
    for (const z of [-wheelbase / 2, wheelbase / 2]) {
      cylinder(0.7 * s, s, 0.3, ["#1b2431", "#394452"], "#121b27", z);
      cylinder(0.99 * s, s, 0.16, ["#586572"], "#95a4b3", z);
    }
    face(
      [
        [s * 0.21, -1, 0.58],
        [s * 0.53, -1, 0.58],
        [s * 0.53, -1, 0.66],
        [s * 0.21, -1, 0.66],
      ],
      "#ff5746",
    );
    face(
      [
        [s * 0.28, 1, 0.68],
        [s * 0.58, 1, 0.68],
        [s * 0.58, 0.86, 0.68],
        [s * 0.28, 0.86, 0.68],
      ],
      "#fffafa",
    );
  }
  face(
    [
      [-0.21, 0.69, 0.68],
      [0.21, 0.69, 0.68],
      [0, 0.96, 0.68],
    ],
    "#18232f",
  );
  cylinder(0.82, 1.66, 0.135, ["#455766", "#263541"], "#111c26");
  // Forward camera on the scanner mast, optical centre at 1.45.
  for (const s of [-1, 1]) {
    face(
      [
        [s * 0.24, -0.12, 1.32],
        [s * 0.24, 0.18, 1.32],
        [s * 0.24, 0.18, 1.56],
        [s * 0.24, -0.12, 1.56],
      ],
      "#233443",
    );
  }
  face(
    [
      [-0.24, -0.12, 1.32],
      [0.24, -0.12, 1.32],
      [0.24, -0.12, 1.56],
      [-0.24, -0.12, 1.56],
    ],
    "#546572",
  );
  face(
    [
      [-0.24, 0.18, 1.32],
      [0.24, 0.18, 1.32],
      [0.24, 0.18, 1.56],
      [-0.24, 0.18, 1.56],
    ],
    "#101522",
  );
  face(
    [
      [-0.24, -0.12, 1.56],
      [0.24, -0.12, 1.56],
      [0.24, 0.18, 1.56],
      [-0.24, 0.18, 1.56],
    ],
    "#ffbe39",
  );
  face(
    [
      [-0.08, 0.19, 1.37],
      [0.08, 0.19, 1.37],
      [0.08, 0.19, 1.53],
      [-0.08, 0.19, 1.53],
    ],
    "#6be3ff",
  );
  cylinder(1.66, 1.81, 0.32, ["#162431"], "#182635");
  cylinder(1.81, 1.87, 0.31, ["#48e2fa"], "#48e2fa");
  cylinder(1.87, 1.95, 0.32, ["#354457"], "#c6d6dd");
  return faces;
}
let rover;
function drawRover(v, pose) {
  rover ??= roverFaces();
  const x = -distance * cos(pitch) * sin(orbit),
    z = -distance * cos(pitch) * cos(orbit),
    y = distance * sin(pitch) + 0.85;
  for (const f of rover) {
    const [u, w, h] = f.center;
    f.depth = (u - x) ** 2 + (w - z) ** 2 + (h - y) ** 2;
    if (f.color === "#ff5746" && z < -1) f.depth -= 2;
  }
  rover.sort((a, b) => b.depth - a.depth);
  for (const f of rover)
    v.poly(
      f.points.map((p) => local(pose, ...p)),
      f.color,
    );
}
