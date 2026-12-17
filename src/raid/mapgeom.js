// 맵 JSON → 충돌 상자 목록. three.js 없이 돌아가서 검사 스크립트(scripts/check-map.js)도 같이 쓴다.
// 상자: { min:[x,y,z], max:[x,y,z], move(이동 막음), shot(총알 막음), mat, color, name, tag, visible }

export const CONTAINER_SIZES = {
  jacket: [0.6, 1.0, 0.3, 1.0], // [w, h, d, y(바닥에서 높이)]
  drawer: [1.0, 0.9, 0.5, 0],
  toolbox: [0.9, 0.45, 0.45, 0],
  crate: [1.4, 0.9, 0.9, 0],
  weapon_box: [1.8, 0.6, 0.7, 0],
  med_bag: [0.7, 0.45, 0.4, 0],
  infirmary: [1.2, 1.9, 0.5, 0],
  fuel_spot: [1.4, 1.2, 1.0, 0],
  electronics: [1.4, 1.8, 0.5, 0],
  rad_cache: [1.6, 1.0, 1.0, 0],
  lab_crate: [1.8, 1.0, 1.0, 0],
  cleaner_cache: [2.0, 1.2, 1.0, 0],
};

const T = 0.4; // 벽 두께

function wallSegment(out, ax, az, bx, bz, h, doors, mat, tag) {
  // 축에 평행한 벽 선분. doors: [{at: 시작점에서 문 중심까지 거리, w, h}]
  const horizontal = Math.abs(bz - az) < 1e-6;
  const len = horizontal ? Math.abs(bx - ax) : Math.abs(bz - az);
  const s0 = horizontal ? Math.min(ax, bx) : Math.min(az, bz);
  const fixed = horizontal ? az : ax;
  const gaps = (doors || []).map((d) => [d.at - d.w / 2, d.at + d.w / 2, d.h ?? 2.7]).sort((a, b) => a[0] - b[0]);
  let cur = 0;
  const push = (u0, u1, y0, y1) => {
    if (u1 - u0 < 0.01 || y1 - y0 < 0.01) return;
    if (horizontal) out.push({ min: [s0 + u0, y0, fixed - T / 2], max: [s0 + u1, y1, fixed + T / 2], mat, tag });
    else out.push({ min: [fixed - T / 2, y0, s0 + u0], max: [fixed + T / 2, y1, s0 + u1], mat, tag });
  };
  for (const [g0, g1, gh] of gaps) {
    push(cur, g0, 0, h);
    push(g0, g1, gh, h); // 문 위 인방
    cur = g1;
  }
  push(cur, len, 0, h);
}

export function buildingBoxes(b) {
  const out = [];
  const sides = {
    n: [b.x0, b.z0, b.x1, b.z0], s: [b.x0, b.z1, b.x1, b.z1],
    w: [b.x0, b.z0, b.x0, b.z1], e: [b.x1, b.z0, b.x1, b.z1],
  };
  for (const [side, seg] of Object.entries(sides)) {
    const doors = b.doors.filter((d) => d.side === side);
    wallSegment(out, ...seg, b.h, doors, b.mat, b.id);
  }
  for (const w of b.walls || []) wallSegment(out, w.x0, w.z0, w.x1, w.z1, w.h ?? Math.min(b.h, 3.6), w.doors, 'plaster', b.id);
  out.push({ min: [b.x0 - 0.3, b.h, b.z0 - 0.3], max: [b.x1 + 0.3, b.h + 0.35, b.z1 + 0.3], mat: b.mat, tag: b.id, roof: true });
  return out;
}

export function towerBoxes(t) {
  const out = [];
  const N = 40;
  const gapA = (t.gapAngle * Math.PI) / 180;
  const halfGap = t.gapWidth / 2 / t.radius;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    let da = Math.abs(((a - gapA + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    if (da < halfGap) continue;
    const x = t.pos[0] + Math.cos(a) * t.radius, z = t.pos[1] + Math.sin(a) * t.radius;
    const s = (Math.PI * 2 * t.radius) / N / 2 + 0.3;
    out.push({ min: [x - s, 0, z - s], max: [x + s, 22, z + s], mat: 'concrete', tag: t.id, visible: false });
  }
  return out;
}

export function riverBoxes(map) {
  const r = map.river, [lo, hi] = map.bounds;
  const out = [];
  const cuts = [...r.crossings].sort((a, b) => a.z0 - b.z0);
  let z = lo;
  for (const c of cuts) {
    out.push({ min: [r.x0, -3, z], max: [r.x1, 3, c.z0], move: true, shot: false, visible: false, tag: 'river' });
    if (c.kind === 'bridge') out.push({ min: [r.x0, -3, c.z0], max: [r.x1, 3, c.z1], move: true, shot: false, visible: false, tag: 'bridge_gate' });
    z = c.z1;
  }
  out.push({ min: [r.x0, -3, z], max: [r.x1, 3, hi], move: true, shot: false, visible: false, tag: 'river' });
  return out;
}

export function allBoxes(map) {
  const [lo, hi] = map.bounds;
  const boxes = [];
  for (const b of map.buildings) boxes.push(...buildingBoxes(b));
  for (const b of map.boxes) boxes.push({ ...b });
  for (const t of map.landmarks) if (t.kind === 'cooling_tower') boxes.push(...towerBoxes(t));
  boxes.push(...riverBoxes(map));
  // 외곽 담장
  boxes.push({ min: [lo - 2, 0, lo - 2], max: [hi + 2, 5, lo], mat: 'concrete', tag: 'edge' });
  boxes.push({ min: [lo - 2, 0, hi], max: [hi + 2, 5, hi + 2], mat: 'concrete', tag: 'edge' });
  boxes.push({ min: [lo - 2, 0, lo], max: [lo, 5, hi], mat: 'concrete', tag: 'edge' });
  boxes.push({ min: [hi, 0, lo], max: [hi + 2, 5, hi], mat: 'concrete', tag: 'edge' });
  for (const [x, z, s] of map.trees) boxes.push({ min: [x - 0.3 * s, 0, z - 0.3 * s], max: [x + 0.3 * s, 7 * s, z + 0.3 * s], mat: 'tree', visible: false, tag: 'tree' });
  map.containers.forEach((c, i) => {
    const [w, h, d, y] = CONTAINER_SIZES[c.type] || [1, 1, 1, 0];
    if (c.type === 'jacket') return;
    boxes.push({ min: [c.pos[0] - w / 2, y, c.pos[2] - d / 2], max: [c.pos[0] + w / 2, y + h, c.pos[2] + d / 2], mat: 'container_' + c.type, tag: 'loot', visible: false, lootIndex: i });
  });
  for (const it of map.interactables) {
    const [w, h, d] = it.size;
    boxes.push({ min: [it.pos[0] - w / 2, it.pos[1], it.pos[2] - d / 2], max: [it.pos[0] + w / 2, it.pos[1] + h, it.pos[2] + d / 2], tag: 'interact', visible: false });
  }
  for (const b of boxes) { if (b.move === undefined) b.move = true; if (b.shot === undefined) b.shot = true; }
  return boxes;
}

export function inBox2(p, min, max) {
  return p[0] >= min[0] && p[0] <= max[0] && p[1] >= min[1] && p[1] <= max[1];
}
