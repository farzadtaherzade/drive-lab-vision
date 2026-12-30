"use strict";

// Vehicle coordinates are [right, forward, up] in metres. The body is a loft
// through rounded horizontal sections. Store it once in the car's own frame.
function buildSedan() {
  const mesh = [];
  const tau = 2 * Math.PI;
  const { sin, cos, abs, sign } = Math;
  const round = (n, k) => sign(n) * Math.pow(abs(n), k);
  // A row gives the paint or glass colour at that height. Varying the colour
  // across a shoulder models the long soft reflections on automotive paint.
  function loft(rows, sample, segments = 72) {
    let last;
    for (const [color, ...params] of rows) {
      const ring = Array.from({ length: segments }, (_, i) => {
        const angle = (i * tau) / segments;
        const [x, z, y, light = 1] = sample(angle, ...params);
        return [
          x,
          z,
          y,
          (color >> 16) * light,
          ((color >> 8) & 255) * light,
          (color & 255) * light,
        ];
      });
      if (last)
        for (let i = 0; i < segments; i++) {
          const j = (i + 1) % segments;
          mesh.push([last[i], last[j], ring[i]], [ring[i], last[j], ring[j]]);
        }
      last = ring;
    }
  }
  // [finish, height, half-width, rear, front, roundness]
  const shell = (a, h, width, rear, front, k = 0.44) => {
    const x = round(sin(a), k);
    const y = h - 0.038 * x * x;
    const sheen =
      1 - 0.12 * x * x + 0.063 * x - 0.045 * cos(a) + 0.045 * sin(5 * a);
    return [
      width * x,
      (front - rear) * 0.5 * round(-cos(a), k) + (front + rear) * 0.5,
      y,
      sheen,
    ];
  };
  loft(
    [
      [0x11151b, 0.145, 0.84, -2.14, 2.1],
      [0x242931, 0.22, 0.932, -2.26, 2.24],
      [0x3c444b, 0.31, 0.957, -2.32, 2.29],
      [0x10151c, 0.34, 0.958, -2.33, 2.3],
      [0x757e8b, 0.355, 0.96, -2.34, 2.31],
      [0xc1ccd6, 0.44, 0.976, -2.38, 2.35],
      [0xf8fafb, 0.56, 0.982, -2.39, 2.35],
      [0x85909b, 0.585, 0.98, -2.375, 2.34],
      [0xadb8c3, 0.61, 0.983, -2.37, 2.33],
      [0xc7d1dc, 0.755, 0.991, -2.36, 2.3],
      [0xf8fafc, 0.86, 0.993, -2.342, 2.205],
      [0xbfcbd8, 0.89, 0.98, -2.336, 2.12],
      [0xf6faff, 0.947, 0.948, -2.321, 1.98],
      [0xffffff, 0.975, 0.925, -2.3, 1.84],
      [0xe8ecf1, 1.01, 0.892, -2.25, 1.48],
      [0xd6dce3, 1.03, 0.86, -2.14, 1.22],
      [0xf4f8fa, 1.045, 0.76, -1.92, 0.98],
      [0xeef1f6, 1.055, 0, -0.4, -0.4],
    ],
    shell,
  );
  loft(
    [
      [0x202730, 1.023, 0.892, -1.97, 1.39],
      [0x090d14, 1.06, 0.88, -1.91, 1.34],
      [0x14202c, 1.105, 0.857, -1.8, 1.23],
      [0x263645, 1.29, 0.772, -1.43, 0.88],
      [0x445667, 1.43, 0.718, -1.05, 0.59],
      [0x293540, 1.477, 0.68, -0.87, 0.45],
      [0x10151b, 1.5, 0.638, -0.76, 0.36],
      [0x38444f, 1.536, 0.52, -0.65, 0.28],
      [0x233440, 1.565, 0.0, -0.2, -0.2],
    ],
    (a, ...args) => {
      const p = shell(a, ...args, 0.56);
      p[3] *= 0.87 + 0.24 * cos(a * 3 + 0.4);
      return p;
    },
  );
  function quad(a, b, c, d, paint) {
    const points = [a, b, c, d].map((p) => [
      ...p,
      paint >> 16,
      (paint >> 8) & 255,
      paint & 255,
    ]);
    mesh.push(
      [points[0], points[1], points[2]],
      [points[0], points[2], points[3]],
    );
  }
  function bar(a, b, r, color) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const horizontal = Math.hypot(d[0], d[1]);
    const length = Math.hypot(...d);
    const u = horizontal
      ? [-d[1] / horizontal, d[0] / horizontal, 0]
      : [1, 0, 0];
    const v = [
      (-d[2] * u[1]) / length,
      (d[2] * u[0]) / length,
      (d[0] * u[1] - d[1] * u[0]) / length,
    ];
    loft(
      [
        [color, 0],
        [color, 1],
      ],
      (t, j) => [
        ...a.map((p, i) => p + j * d[i] + r * (u[i] * sin(t) + v[i] * cos(t))),
        0.86 + 0.19 * cos(t),
      ],
      10,
    );
  }
  for (const s of [-1, 1]) {
    // Roof rails, window pillars, wing mirrors and door details.
    const edge = [
      [0.757, -1.74, 1.025],
      [0.697, -1.35, 1.255],
      [0.625, -1.015, 1.406],
      [0.606, -0.73, 1.476],
      [0.6, 0.36, 1.47],
      [0.64, 0.6, 1.39],
      [0.765, 1.24, 1.02],
    ];
    const side = edge.map(([x, z, y]) => [x * s, z, y]);
    side
      .slice(1)
      .forEach((p, i) => bar(side[i], p, i < 2 ? 0.064 : 0.041, 0xe5edf5));
    bar([s * 0.88, -0.11, 1.02], [s * 0.686, -0.19, 1.431], 0.044, 0x111821);
    bar([s * 0.868, 0.78, 1.01], [s * 1.07, 0.77, 1.08], 0.04, 0x151b21);
    loft(
      [
        [0x101820, 1.035, 0.04],
        [0x1b2532, 1.07, 0.14],
        [0xd8e3ea, 1.12, 0.138],
        [0xfbfdff, 1.159, 0.006],
      ],
      (a, h, w) => [s * (1.042 + w * cos(a)), 0.816 + w * 0.69 * sin(a), h],
      24,
    );
    for (const z of [-1.03, 0.19])
      bar([s * 0.996, z, 0.84], [s * 0.996, z + 0.172, 0.84], 0.012, 0x56606a);
    for (const axle of [-1.43, 1.44]) {
      loft(
        [
          [0x0b1119, 0.84, 0.29],
          [0x0b0f15, 0.945, 0.383],
          [0x151b21, 0.99, 0.381],
          [0x292f36, 1.014, 0.343],
          [0x0c1015, 1.016, 0.296],
          [0x9ca6b1, 1.018, 0.283],
          [0x3f454a, 1.02, 0.261],
          [0x121820, 1.021, 0.239],
          [0x18202b, 1.022, 0],
        ],
        (a, x, r) => [
          s * x,
          axle + r * cos(a),
          0.367 + r * sin(a),
          0.82 + 0.18 * sin(a),
        ],
        40,
      );
      for (let j = 0; j < 10; j++) {
        const point = (r, w) => [
          s * 1.024,
          axle + r * cos((j * tau) / 10 + w),
          0.367 + r * sin((j * tau) / 10 + w),
        ];
        quad(
          point(0.025, 0),
          point(0.255, 0.18),
          point(0.255, 0.31),
          point(0.025, 0.56),
          0xb9c3cf,
        );
      }
    }
  }
  // A continuous rear lamp follows the tail contour. Stop short of the
  // corners so the lights follow the taper of the fenders.
  for (const [h, depth, paint] of [
    [0.779, 0.113, 0x230f18],
    [0.819, 0.035, 0xff2937],
    [0.848, 0.009, 0xff9a81],
    [0.699, 0.014, 0x801228],
  ]) {
    let prev;
    for (let i = -40; i <= 40; i++) {
      const a = (i / 40) * 0.98;
      const p = [
        0.999 * round(sin(a), 0.44),
        -2.37 * Math.pow(cos(a), 0.44),
        h + 0.045 * a * a,
      ];
      const q = [p[0], p[1] - 0.015, p[2] - depth];
      if (prev) quad(...prev, q, p, paint);
      prev = [p, q];
    }
  }
  quad(
    [-0.238, -2.396, 0.45],
    [0.238, -2.396, 0.45],
    [0.238, -2.396, 0.567],
    [-0.238, -2.396, 0.567],
    0x29313a,
  );
  for (const s of [-1, 1]) {
    bar([s * 0.6, -2.31, 0.377], [s * 0.806, -2.199, 0.415], 0.015, 0xcf142e);
    for (let i = 0; i < 20; i++) {
      const lamp = (j, h, offset) => {
        const angle = 0.133 + j * 0.036;
        return [
          s * round(sin(angle), 0.44),
          2.299 * round(cos(angle), 0.44) + offset,
          h + 0.036 * angle,
        ];
      };
      for (const [a, b, z, paint] of [
        [0.686, 0.798, 0, 0x141d2a],
        [0.756, 0.783, 0.01, 0xd3f5ff],
      ]) {
        quad(
          lamp(i, a, z),
          lamp(i + 1, a, z),
          lamp(i + 1, b, z),
          lamp(i, b, z),
          paint,
        );
      }
    }
  }
  quad(
    [-0.59, 2.36, 0.333],
    [0.59, 2.36, 0.333],
    [0.53, 2.388, 0.476],
    [-0.53, 2.388, 0.476],
    0x222934,
  );
  // Only the research vehicle has a scanner on the roof.
  const bodyFaces = mesh.length;
  for (const z of [-0.38, 0.14])
    bar([-0.69, z, 1.525], [0.69, z, 1.525], 0.034, 0x323d46);
  loft(
    [
      [0x151b22, 1.53, 0.29],
      [0x34404b, 1.61, 0.3],
      [0xc1ccd6, 1.65, 0.27],
      [0x151d27, 1.675, 0.215],
      [0x26303d, 1.79, 0.215],
      [0x52e3e3, 1.81, 0.216],
      [0x0d1521, 1.823, 0.216],
      [0x2a3643, 1.925, 0.211],
      [0xd8dfe5, 1.946, 0.208],
      [0xe7ebf0, 1.95, 0],
    ],
    (a, y, r) => [
      r * cos(a),
      r * sin(a),
      y,
      0.75 + 0.23 * sin(a * 2) + 0.09 * cos(a),
    ],
    36,
  );
  return { mesh, bodyFaces };
}

// The orbit camera is rigidly attached to the car. Only rerender its depth
// buffer when the user changes that camera, even while driving.
const sedan = buildSedan();
let carImage;
function drawSedan(ctx, project, key) {
  if (carImage?.key !== key) carImage = renderSedan(project, key);
  const { canvas, x, y, scale } = carImage;
  ctx.drawImage(canvas, x, y, canvas.width / scale, canvas.height / scale);
}
function renderSedan(project, key, parked = false) {
  const faces = parked ? sedan.mesh.slice(0, sedan.bodyFaces) : sedan.mesh;
  const vertices = new Map();
  let x = Infinity,
    y = Infinity,
    xmax = -Infinity,
    ymax = -Infinity;
  for (const face of faces)
    for (const p of face) {
      if (vertices.has(p)) continue;
      const [u, v, d] = project(p);
      x = Math.min(x, u);
      y = Math.min(y, v);
      xmax = Math.max(xmax, u);
      ymax = Math.max(ymax, v);
      // Keep red reserved for sign segmentation in the training camera.
      const rgb = parked
        ? p[3] > 155 && p[4] < 70
          ? [244, 145, 73]
          : [p[3] * 0.44, p[4] * 0.6, p[5] * 0.73]
        : p.slice(3);
      vertices.set(p, [u, v, d, ...rgb]);
    }
  const scale = Math.min(3, 1100 / Math.max(xmax - x, ymax - y));
  const canvas = document.createElement("canvas");
  const w = (canvas.width = Math.ceil((xmax - x) * scale)),
    h = (canvas.height = Math.ceil((ymax - y) * scale));
  const ctx = canvas.getContext("2d"),
    image = ctx.createImageData(w, h);
  const zbuffer = new Float32Array(w * h).fill(Infinity);
  for (const p of vertices.values()) {
    p[0] = (p[0] - x) * scale;
    p[1] = (p[1] - y) * scale;
  }
  for (const face of faces) {
    const [a, b, c] = face.map((p) => vertices.get(p));
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      ex = c[0] - a[0],
      ey = c[1] - a[1];
    const det = dx * ey - dy * ex;
    if (Math.abs(det) < 0.00001) continue;
    const left = Math.floor(Math.min(a[0], b[0], c[0])),
      right = Math.max(a[0], b[0], c[0]);
    const top = Math.floor(Math.min(a[1], b[1], c[1])),
      bottom = Math.max(a[1], b[1], c[1]);
    for (let j = top; j < bottom; j++)
      for (let i = left; i < right; i++) {
        const u = i + 0.5 - a[0],
          v = j + 0.5 - a[1];
        const l = (u * ey - v * ex) / det,
          m = (dx * v - dy * u) / det,
          n = 1 - l - m;
        if (l < 0 || m < 0 || n < 0) continue;
        const k = j * w + i,
          d = n * a[2] + l * b[2] + m * c[2];
        if (d >= zbuffer[k]) continue;
        zbuffer[k] = d;
        for (let t = 0; t < 3; t++)
          image.data[k * 4 + t] = n * a[3 + t] + l * b[3 + t] + m * c[3 + t];
        image.data[k * 4 + 3] = 255;
      }
  }
  ctx.putImageData(image, 0, 0);
  return { canvas, x, y, scale, key };
}
