// Simulator geometry only. All distances are metres. Positive z faces the start.
function buildUrban(box, rand) {
  const tee = line + 7,
    cross = Math.max(tee + 24, 44 + Math.floor(rand() * 7)),
    gate = cross + 20 + Math.floor(rand() * 6);
  const tunnel = gate + 14;
  course.tunnel = tunnel;
  course.crossings = [tee, cross];
  const slab = (x, z, w, d, color, paint = false) => {
    roads.push({
      x,
      z,
      path: [
        [x - w / 2, z - d / 2],
        [x + w / 2, z - d / 2],
        [x + w / 2, z + d / 2],
        [x - w / 2, z + d / 2],
      ],
      color,
      night: color,
      paint,
    });
  };
  const stripe = (x, z, w, d) => slab(x, z, w, d, "#f6f7f3", true);
  // Keep through-lane paint visible across the junction. The camera and
  // reflectivity index both use these polygons, including the guide dashes.
  for (const [j, x, w] of [
    [tee, 11, 18],
    [cross, 10.25, 16.5],
    [cross, -14.25, 16.5],
  ]) {
    slab(x, j, w, 8, "#3e4449");
    for (let i = 0; i < w - 1; i += 3)
      stripe(x - w / 2 + i + 0.9, j, 1.7, 0.14);
    for (const side of [-1, 1]) stripe(x, j + side * 3.92, w, 0.16);
    const edge = x > 0 ? 1.92 : -5.92;
    for (let k = -2; k <= 2; k++) stripe(edge, j + k * 2, 0.15, 1.1);
    for (let k = 0; k < 9; k++)
      stripe(x > 0 ? 3.55 : -7.55, j - 3.5 + k * 0.87, 1.9, 0.45);
  }
  for (const z of [line + 1.9, cross - 6]) {
    for (let k = 0; k < 10; k++) stripe(-5.6 + 0.8 * k, z, 0.4, 1.8);
  }
  if (settings.sign) stripe(0, line, 3.98, 0.36);
  function card(x, z, type) {
    box(x, z, 0.085, 0.085, 2.4, "#535e64", 0, "pole");
    box(x, z, 1.05, 0.08, 1.05, "#1555a5", 1.65, type);
  }
  card(-6.95, line + 1.3, "crosswalk");
  card(2.94, cross - 7, "crosswalk");
  card(3, tunnel - 3, "tunnel");
  card(-9.46, 5, "parking");
  // Parking pockets with explicit spaces and vehicles on both approaches.
  for (const [x, z] of [
    [-7.7, 2],
    [3.65, tee + 10.5],
    [-7.7, gate - 7],
  ]) {
    slab(x, z, 2.9, 12, "#4f5659");
    for (let i = -1; i <= 1; i++) stripe(x, z + i * 5.9, 2.8, 0.12);
    for (let i of [-1, 1]) {
      box(
        x,
        z + i * 2.9,
        1.9,
        4.35,
        1.5,
        rand() < 0.5 ? "#516a7c" : "#796851",
        0,
        "parked",
      );
    }
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++)
      box(
        side * 1.68,
        gate - 6 + i * 1.32,
        0.42,
        0.42,
        0.76,
        "#ef7227",
        0,
        "cone",
      );
    box(side * 1.92, gate, 0.26, 0.45, 1.35, "#434e56", 0, "pillar");
    // Split the underpass into short spans for near-plane clipping.
    for (let i = 0; i < 8; i++) {
      const z = tunnel + 1 + 2 * i;
      box(
        -2 + side * 4.68,
        z,
        0.45,
        2,
        5.6,
        i % 2 ? "#4d555e" : "#5e646b",
        0,
        "wall",
      );
      if (side === 1) box(-2, z, 9.82, 2, 0.63, "#444e58", 5, "roof");
    }
  }
  // Return leg. Generate paint in the road frame even on curved sections.
  const start = 32 + course.front + 36;
  const n = Math.floor((course.length - start - 40) / 110);
  for (let i = 0; i < n; i++) {
    const s = start + i * 110 + rand() * 22;
    for (let k = 0; k < 10; k++) {
      const left = -3.8 + 0.8 * k;
      const path = [
        track(s, left),
        track(s, left + 0.4),
        track(s + 1.6, left + 0.4),
        track(s + 1.6, left),
      ];
      roads.push({
        path,
        x: path[0][0],
        z: path[0][1],
        paint: true,
        color: "#f6f7f3",
        night: "#e2eaef",
      });
    }
    for (let k = 0; k < 6; k++) {
      const [x, z] = track(s + 12 + k * 2, -3.3 + k * 0.22);
      box(x, z, 0.42, 0.42, 0.76, "#ef7227", 0, "cone");
    }
    const [x, z] = track(s + 30, -2);
    box(x, z, 1.3, 1.3, 0.96, "#e57c31", 0, "roadwork");
  }
  // The moving props are part of the very same list used by scanning and drawing.
  if (settings.traffic) {
    box(2.62, line + 1.9, 0.58, 0.52, 1.79, "#eab550", 0, "person");
    box(10, cross, 4.3, 1.9, 1.52, "#476f88", 0, "traffic");
    box(0, gate, 3.64, 0.25, 0.58, "#f28530", 0.62, "gate");
  }
  course.actors = boxes.filter((b) =>
    ["person", "traffic", "gate"].includes(b.type),
  );
  // Clear the street openings before planting, and keep the shopfronts set back.
  for (const side of [-1, 1]) {
    for (let z = -24; z < course.front - 6; z += 13 + rand() * 5) {
      if (abs(z - cross) < 11 || (side === 1 && abs(z - tee) < 11)) continue;
      const x = -2 + side * (15 + rand() * 2);
      box(
        x,
        z,
        8,
        10,
        5 + Math.floor(rand() * 4) * 3,
        "#6b757d",
        0,
        "building",
      );
      box(-2 + side * 8.15, z, 0.17, 0.17, 5.7, "#52606a", 0, "lamp");
      box(-2 + side * 8.15, z + 3, 0.32, 0.32, 3.6, "#655343", 0, "trunk");
      boxes.push({
        x: -2 + side * 8.15,
        z: z + 3,
        w: 3.7,
        d: 3.7,
        h: 4.7,
        y: 2.4,
        type: "tree",
        variant: Math.floor(rand() * 8),
      });
    }
  }
}

// Trigger only the world animation here. The controller sees returns, never timers.
function moveActors() {
  let moved = false;
  for (const b of course.actors) {
    const x = b.x,
      y = b.y;
    if (car.z < -10 && abs(car.x) < 2) delete b.start;
    const pedestrian = b.type === "person",
      barrier = b.type === "gate";
    if (
      b.start === undefined &&
      abs(car.x) < 2 &&
      b.z - car.z > 0 &&
      b.z - car.z < (pedestrian ? 10 : barrier ? 4.7 : 19)
    )
      b.start = elapsed;
    const t = b.start === undefined ? 0 : elapsed - b.start;
    if (barrier) b.y = 0.62 + clamp(t - 2, 0, 1) * 3.9;
    else if (pedestrian)
      b.x = max(-7.3, 2.62 - (t - clamp(t - 3.6, 0, 2)) * 0.81);
    else b.x = max(-18, 10 - (t - clamp(t - 3.22, 0, 3.8)) * 3.1);
    if (x !== b.x || y !== b.y) moved = true;
  }
  return moved;
}

// Oriented rover footprint against horizontal obstacle footprints.
function contact(p, b) {
  if (b.type === "rail") {
    if (b.curb) return false;
    const t = clamp(
      ((p.x - b.x) * b.ex + (p.z - b.z) * b.ez) / (b.ex * b.ex + b.ez * b.ez),
      0,
      1,
    );
    return contact(p, {
      x: b.x + t * b.ex,
      z: b.z + t * b.ez,
      w: 0.05,
      d: 0.05,
      y: 0.34,
      h: 0.4,
    });
  }
  if (b.y > 1.95 || b.h + b.y < 0.2 || b.type === "tree" || b.type === "lot")
    return false;
  const dx = b.x - p.x,
    dz = b.z - p.z,
    c = cos(p.a),
    s = sin(p.a);
  const reach = halfBody * (abs(c) + abs(s));
  return (
    abs(dx) < b.w / 2 + reach &&
    abs(dz) < b.d / 2 + reach &&
    abs(dx * c - dz * s) < halfBody + (b.w * abs(c) + b.d * abs(s)) / 2 &&
    abs(dx * s + dz * c) < halfBody + (b.w * abs(s) + b.d * abs(c)) / 2
  );
}

// Paint the visible faces of a prop in the same coordinates as its scan bounds.
function drawProp(b, poly, cx, cz, cy) {
  const { x, z, w, d, y, h, type, color } = b;
  function block(x, z, w, d, y, h, front, side, top) {
    const l = x - w / 2,
      r = x + w / 2,
      a = z - d / 2,
      c = z + d / 2,
      t = y + h;
    const Z = cz < z ? a : c,
      X = cx < x ? l : r;
    if (abs(cz - z) > d / 2)
      poly(
        [
          [l, Z, y],
          [r, Z, y],
          [r, Z, t],
          [l, Z, t],
        ],
        front,
      );
    if (abs(cx - x) > w / 2)
      poly(
        [
          [X, a, y],
          [X, c, y],
          [X, c, t],
          [X, a, t],
        ],
        side,
      );
    const Y = cy > t ? t : y;
    if (cy > t || cy < y)
      poly(
        [
          [l, a, Y],
          [r, a, Y],
          [r, c, Y],
          [l, c, Y],
        ],
        cy > t ? top : "#303843",
      );
  }
  function face(points, paint, depth = z) {
    poly(
      points.map(([u, v]) => [x + u, depth, y + v]),
      paint,
    );
  }
  function rect(u, v, width, height, paint) {
    face(
      [
        [u, v],
        [u + width, v],
        [u + width, v + height],
        [u, v + height],
      ],
      paint,
    );
  }
  if (["crosswalk", "parking", "tunnel"].includes(type)) {
    rect(-0.525, 0, 1.05, 1.05, "#e8ebee");
    if (cz > z) {
      rect(-0.5, 0.025, 1, 1, "#656e76");
      return true;
    }
    rect(-0.48, 0.045, 0.96, 0.96, color);
    if (type === "crosswalk") {
      face(
        [
          [-0.44, 0.15],
          [0.44, 0.15],
          [0, 0.94],
        ],
        "#ffffff",
      );
      rect(-0.057, 0.51, 0.114, 0.12, "#17252a");
      face(
        [
          [-0.05, 0.5],
          [0.04, 0.5],
          [0.15, 0.34],
          [0.11, 0.32],
          [0.04, 0.39],
          [0.04, 0.35],
          [0.16, 0.21],
          [0.07, 0.21],
          [0, 0.31],
          [-0.12, 0.21],
          [-0.2, 0.21],
          [-0.05, 0.38],
          [-0.05, 0.43],
          [-0.13, 0.34],
          [-0.18, 0.37],
        ],
        "#17252a",
      );
    } else if (type === "tunnel") {
      rect(-0.36, 0.18, 0.72, 0.69, "#ffffff");
      face(
        [
          [-0.25, 0.18],
          [-0.25, 0.56],
          [-0.16, 0.69],
          [0, 0.74],
          [0.16, 0.69],
          [0.25, 0.56],
          [0.25, 0.18],
        ],
        "#14202a",
      );
    } else {
      rect(-0.22, 0.19, 0.14, 0.67, "#ffffff");
      rect(-0.12, 0.45, 0.34, 0.41, "#ffffff");
      rect(-0.08, 0.57, 0.18, 0.17, color);
    }
  } else if (type === "wall" || type === "roof" || type === "pillar") {
    block(x, z, w, d, y, h, color, color, "#757e83");
    if (type === "wall") {
      block(x, z, w + 0.02, d, 1, 0.28, "#af8352", "#af8352", "#af8352");
      block(x, z, w + 0.04, 1.2, 4.35, 0.15, "#dadede", "#fff2c4", "#dadede");
    }
  } else if (type === "cone") {
    block(x, z, w, d, 0, 0.1, "#2b363c", "#263439", "#303537");
    face(
      [
        [-0.18, 0.09],
        [0.18, 0.09],
        [0.04, h],
        [-0.04, h],
      ],
      color,
    );
    face(
      [
        [-0.114, 0.39],
        [0.114, 0.39],
        [0.081, 0.54],
        [-0.081, 0.54],
      ],
      "#e6e5d7",
    );
  } else if (type === "roadwork") {
    block(x, z, w, d, 0, h, color, "#b75126", "#e99752");
    block(
      x,
      z,
      w + 0.02,
      d + 0.02,
      0.47,
      0.21,
      "#ababab",
      "#ababab",
      "#ababab",
    );
  } else if (type === "gate") {
    block(x, z, w, d, y, h, color, "#bc6227", "#ffb976");
    for (let i = -1.75; i < 1.6; i += 0.6)
      rect(i, 0.035, 0.28, 0.51, "#98999b");
  } else if (type === "person") {
    const stride = b.start == null ? 0 : 0.15 * sin((elapsed - b.start) * 7);
    for (let i of [-1, 1])
      face(
        [
          [i * 0.06, 0.84],
          [i * 0.19, 0.84],
          [i * stride + 0.08, 0],
          [i * stride - 0.08, 0],
        ],
        "#263647",
      );
    block(x, z, 0.49, 0.42, 0.76, 0.72, color, "#b17028", "#f3c062");
    block(x, z, 0.26, 0.26, 1.48, 0.3, "#a16c57", "#915340", "#352b28");
    rect(-0.245, 0.97, 0.49, 0.075, "#fff4c2");
    rect(-0.15, 1.69, 0.3, 0.1, "#262b30");
  } else if (type === "traffic" || type === "parked" || type === "vehicle") {
    // Three rings form the sill, shoulder and glass roof of a compact car.
    const side = type === "traffic";
    const pt = (u, v, h) => (side ? [x - v, z + u, h] : [x + u, z + v, h]);
    const ring = (w, rear, nose, y) =>
      [
        [-w + 0.23, rear],
        [w - 0.23, rear],
        [w, rear + 0.23],
        [w, nose - 0.3],
        [w - 0.28, nose],
        [-w + 0.28, nose],
        [-w, nose - 0.3],
        [-w, rear + 0.23],
      ].map(([u, v]) => pt(u, v, y));
    let low = ring(0.91, -2.14, 2.1, 0.19);
    poly(
      low.map(([u, v]) => [u - 0.14, v - 0.1, 0]),
      "#0a121b88",
    );
    const faces = [];
    for (const [top, paint] of [
      [ring(0.95, -2.16, 2.15, 0.59), "#303e4a"],
      [ring(0.92, -2.1, 2.02, 0.87), color],
      [ring(0.87, -1.82, 1.27, 0.95), "#809198"],
      [ring(0.71, -1.04, 0.59, 1.44), "#182a39"],
    ]) {
      for (let j = 0; j < 8; j++) {
        const k = (j + 1) % 8;
        const path = [low[j], low[k], top[k], top[j]];
        const dist = path.reduce(
          (d, [u, v]) => d + (u - cx) ** 2 + (v - cz) ** 2,
          0,
        );
        faces.push({ path, dist, paint });
      }
      low = top;
    }
    faces.sort((a, b) => b.dist - a.dist).forEach((f) => poly(f.path, f.paint));
    if (cy > 1.44) poly(low, "#738590");
    if (side ? cx > x : cz < z)
      for (let i of [-1, 1]) {
        const u = i * 0.52;
        poly(
          [
            pt(u - 0.18, -2.17, 0.62),
            pt(u + 0.18, -2.17, 0.62),
            pt(u + 0.18, -2.14, 0.77),
            pt(u - 0.18, -2.14, 0.77),
          ],
          "#ea904b",
        );
      }
    const sign = (side ? cz - z : cx - x) > 0 ? 1 : -1;
    if (abs(side ? cz - z : cx - x) > 1)
      for (const v of [-1.34, 1.36]) {
        for (const r of [0.328, 0.195]) {
          poly(
            Array.from({ length: 14 }, (_, j) =>
              pt(
                0.96 * sign,
                v + r * cos((j * TAU) / 14),
                0.33 + r * sin((j * TAU) / 14),
              ),
            ),
            r > 0.2 ? "#1b2028" : "#6c757d",
          );
        }
      }
  } else return false;
  return true;
}
