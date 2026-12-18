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
  fuse_box: [0.7, 0.8, 0.3, 0.9],
  desk: [1.6, 0.8, 0.8, 0],
  safe: [0.9, 1.1, 0.8, 0],
};

/** 잠긴 문 한 짝의 두께 */
export const DOOR_T = 0.1;

const T = 0.4; // 벽 두께

function wallSegment(out, ax, az, bx, bz, h, doors, mat, tag, color) {
  // 축에 평행한 벽 선분. doors: [{at: 시작점에서 문 중심까지 거리, w, h, lock?}]
  // lock 이 있으면 문 틈에 닫힌 문짝 상자(tag 'door')를 하나 더 넣는다. 열면 그 상자를 끈다(disabled)
  const horizontal = Math.abs(bz - az) < 1e-6;
  const len = horizontal ? Math.abs(bx - ax) : Math.abs(bz - az);
  const s0 = horizontal ? Math.min(ax, bx) : Math.min(az, bz);
  const fixed = horizontal ? az : ax;
  const gaps = (doors || []).map((d) => [d.at - d.w / 2, d.at + d.w / 2, d.h ?? 2.7, d.lock]).sort((a, b) => a[0] - b[0]);
  let cur = 0;
  const push = (u0, u1, y0, y1) => {
    if (u1 - u0 < 0.01 || y1 - y0 < 0.01) return;
    if (horizontal) out.push({ min: [s0 + u0, y0, fixed - T / 2], max: [s0 + u1, y1, fixed + T / 2], mat, tag, ...(color ? { color } : {}) });
    else out.push({ min: [fixed - T / 2, y0, s0 + u0], max: [fixed + T / 2, y1, s0 + u1], mat, tag, ...(color ? { color } : {}) });
  };
  for (const [g0, g1, gh, lock] of gaps) {
    push(cur, g0, 0, h);
    push(g0, g1, gh, h); // 문 위 인방
    if (lock) {
      const a = s0 + g0, b = s0 + g1, t = DOOR_T / 2;
      const door = { horizontal, a, b, fixed, h: gh - 0.02 };
      if (horizontal) out.push({ min: [a, 0, fixed - t], max: [b, gh - 0.02, fixed + t], mat: 'door', tag: 'door', lock, door, visible: false, navMargin: 0.55 });
      else out.push({ min: [fixed - t, 0, a], max: [fixed + t, gh - 0.02, b], mat: 'door', tag: 'door', lock, door, visible: false, navMargin: 0.55 });
    }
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
    wallSegment(out, ...seg, b.h, doors, b.mat, b.id, b.color);
  }
  for (const w of b.walls || []) wallSegment(out, w.x0, w.z0, w.x1, w.z1, w.h ?? Math.min(b.h, 3.6), w.doors, 'plaster', b.id);
  out.push({ min: [b.x0 - 0.3, b.h, b.z0 - 0.3], max: [b.x1 + 0.3, b.h + 0.35, b.z1 + 0.3], mat: b.mat, tag: b.id, roof: true, ...(b.color ? { color: b.roofColor || '#6f6c64' } : {}) });
  return out;
}

/** 1층 건물 문 자리(길찾기 격자가 좁은 문에서 막히지 않게 뚫는 사각형). [{ y:0, rect:[x0,z0,x1,z1] }] */
export function buildingDoorRects(map) {
  const out = [];
  const seg = (ax, az, bx, bz, doors) => {
    const horizontal = Math.abs(bz - az) < 1e-6;
    const s0 = horizontal ? Math.min(ax, bx) : Math.min(az, bz), fixed = horizontal ? az : ax;
    for (const d of doors || []) {
      if ((d.h ?? 2.7) < 1.9) continue;
      const c = s0 + d.at;
      out.push({ y: 0, rect: horizontal ? [c - 0.55, fixed - 0.7, c + 0.55, fixed + 0.7] : [fixed - 0.7, c - 0.55, fixed + 0.7, c + 0.55] });
    }
  };
  for (const b of map.buildings || []) {
    const sides = { n: [b.x0, b.z0, b.x1, b.z0], s: [b.x0, b.z1, b.x1, b.z1], w: [b.x0, b.z0, b.x0, b.z1], e: [b.x1, b.z0, b.x1, b.z1] };
    for (const [side, sg] of Object.entries(sides)) seg(...sg, b.doors.filter((d) => d.side === side));
    for (const w of b.walls || []) seg(w.x0, w.z0, w.x1, w.z1, w.doors);
  }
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
  if (!r) return out;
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

/** 땅 위에 놓는 상자: 바닥을 지형 높이에 맞추고, 경사면이면 조금 묻는다 */
function grounded(terrain, x0, z0, x1, z1, h) {
  if (!terrain) return { y0: 0, y1: h, base: 0 };
  const [lo, hi] = terrain.rangeIn(x0, z0, x1, z1);
  if (hi - lo < 0.05) return { y0: lo, y1: lo + h, base: lo };
  return { y0: lo - 0.3, y1: (lo + hi) / 2 + h, base: lo };
}

/**
 * 엄폐물(map.cover): 벽·방벽·모래주머니·컨테이너 같은 것들.
 *  { type:'line', pts:[[x,z],...], h, t(두께), mat, color?, piece(조각 길이, 기본 4), gap(조각 사이 틈, 기본 0) }
 *    선을 조각으로 잘라 상자로 만든다. 조각마다 땅 높이를 따라가서 언덕 위에도 놓을 수 있다.
 *  { type:'box', pos:[x,z], size:[w,h,d], stack(쌓은 개수, 기본 1), mat, color? }
 */
export function coverBoxes(map, terrain) {
  const out = [];
  for (const c of map.cover || []) {
    const mat = c.mat || 'concrete';
    if (c.type === 'box') {
      const [w, h, d] = c.size, [x, z] = c.pos;
      const g = grounded(terrain, x - w / 2, z - d / 2, x + w / 2, z + d / 2, h);
      for (let k = 0; k < (c.stack || 1); k++) {
        const y0 = k === 0 ? g.y0 : g.y1 + (k - 1) * h, y1 = g.y1 + k * h;
        out.push({ min: [x - w / 2, y0, z - d / 2], max: [x + w / 2, y1, z + d / 2], mat, color: c.colors?.[k] ?? c.color, tag: 'cover', base: g.base });
      }
      continue;
    }
    const t = c.t ?? 0.4, piece = c.piece ?? 4, gap = c.gap ?? 0;
    for (let i = 0; i + 1 < c.pts.length; i++) {
      const [ax, az] = c.pts[i], [bx, bz] = c.pts[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.round(len / piece));
      for (let k = 0; k < n; k++) {
        const u0 = k / n, u1 = (k + 1) / n;
        const shrink = gap / 2 / len;
        const p0 = [ax + (bx - ax) * (u0 + (k ? shrink : 0)), az + (bz - az) * (u0 + (k ? shrink : 0))];
        const p1 = [ax + (bx - ax) * (u1 - (k < n - 1 ? shrink : 0)), az + (bz - az) * (u1 - (k < n - 1 ? shrink : 0))];
        const x0 = Math.min(p0[0], p1[0]) - t / 2, x1 = Math.max(p0[0], p1[0]) + t / 2;
        const z0 = Math.min(p0[1], p1[1]) - t / 2, z1 = Math.max(p0[1], p1[1]) + t / 2;
        const h = Array.isArray(c.h) ? c.h[(i * 7 + k * 3) % c.h.length] : c.h; // 무너진 담: 높이 여러 개를 돌려 쓴다
        if (!h) continue;
        const g = grounded(terrain, x0, z0, x1, z1, h);
        out.push({ min: [x0, g.y0, z0], max: [x1, g.y1, z1], mat, color: c.color, tag: 'cover', base: g.base });
      }
    }
  }
  return out;
}

/** 외곽 담장. 탈출구 marker.opening 자리는 보이지 않는 벽만 남겨 바깥(길·터널)이 보이게 한다 */
export function edgeBoxes(map) {
  const [lo, hi] = map.bounds;
  const sides = {
    n: (a, b) => ({ min: [a, 0, lo - 2], max: [b, 5, lo] }),
    s: (a, b) => ({ min: [a, 0, hi], max: [b, 5, hi + 2] }),
    w: (a, b) => ({ min: [lo - 2, 0, a], max: [lo, 5, b] }),
    e: (a, b) => ({ min: [hi, 0, a], max: [hi + 2, 5, b] }),
  };
  const out = [];
  for (const [side, mk] of Object.entries(sides)) {
    const [a0, b0] = side === 'n' || side === 's' ? [lo - 2, hi + 2] : [lo, hi];
    const gaps = map.extracts.map((e) => e.marker?.opening).filter((o) => o && o[0] === side).map((o) => [o[1], o[2]]).sort((x, y) => x[0] - y[0]);
    let cur = a0;
    for (const [g0, g1] of gaps) {
      if (g0 > cur) out.push({ ...mk(cur, g0), mat: 'concrete', tag: 'edge' });
      out.push({ ...mk(g0, g1), mat: 'concrete', tag: 'edge', visible: false, shot: false });
      cur = g1;
    }
    out.push({ ...mk(cur, b0), mat: 'concrete', tag: 'edge' });
  }
  return out;
}

/** 군용 트럭 크기(앞에서 뒤까지). world 의 트럭 그림도 이 값을 쓴다 */
export const TRUCK = { length: 8, width: 2.5, height: 2.9 };

/** 트럭 앞 끝·방향 → 바닥 직사각형 [x0, z0, x1, z1] */
export function truckRect(m) {
  const [fx, fz] = m.front, [dx, dz] = m.dir;
  const bx = fx + dx * TRUCK.length, bz = fz + dz * TRUCK.length;
  const hw = TRUCK.width / 2;
  return [Math.min(fx, bx) - Math.abs(dz) * hw, Math.min(fz, bz) - Math.abs(dx) * hw, Math.max(fx, bx) + Math.abs(dz) * hw, Math.max(fz, bz) + Math.abs(dx) * hw];
}

/** 터널 입구 문틀(남쪽 또는 북쪽(side 'n') 담장에 붙은 콘크리트 포털). [x0, x1, z0, z1, y0, y1] 목록 */
export function tunnelPortal(m) {
  const [x, z] = m.mouth, hw = m.width / 2, H = m.height + 2, d = 2.4, side = 6;
  const [z0, z1] = m.side === 'n' ? [z, z + d] : [z - d, z];
  return [
    [x - hw - side, x - hw, z0, z1, 0, H],
    [x + hw, x + hw + side, z0, z1, 0, H],
    [x - hw, x + hw, z0, z1, m.height, H],
  ];
}

/** 탈출구 표시 사물의 충돌 상자 (그림은 world 에서 따로 그린다) */
export function extractBoxes(map) {
  const out = [];
  for (const e of map.extracts) {
    const m = e.marker;
    if (m?.kind === 'truck') {
      const [x0, z0, x1, z1] = truckRect(m);
      out.push({ min: [x0, 0, z0], max: [x1, TRUCK.height, z1], mat: 'metal', tag: 'extract', visible: false, name: '군용 트럭' });
    } else if (m?.kind === 'tunnel') {
      for (const [x0, x1, z0, z1, y0, y1] of tunnelPortal(m)) out.push({ min: [x0, y0, z0], max: [x1, y1, z1], mat: 'concrete', tag: 'extract', name: '터널 입구' });
    }
  }
  return out;
}

export function allBoxes(map, terrain = null) {
  const [lo, hi] = map.bounds;
  const boxes = [];
  for (const b of map.buildings || []) boxes.push(...buildingBoxes(b));
  for (const b of map.boxes || []) boxes.push({ ...b });
  boxes.push(...coverBoxes(map, terrain));
  for (const t of map.landmarks || []) if (t.kind === 'cooling_tower') boxes.push(...towerBoxes(t));
  boxes.push(...riverBoxes(map));
  boxes.push(...edgeBoxes(map));
  boxes.push(...extractBoxes(map));
  for (const [x, z, s] of map.trees || []) {
    const y = terrain ? terrain.height(x, z) - 0.2 : 0;
    boxes.push({ min: [x - 0.3 * s, y, z - 0.3 * s], max: [x + 0.3 * s, y + 7 * s, z + 0.3 * s], mat: 'tree', visible: false, tag: 'tree', base: Math.max(0, y + 0.2) });
  }
  map.containers.forEach((c, i) => {
    const [w, h, d, y] = CONTAINER_SIZES[c.type] || [1, 1, 1, 0];
    if (c.type === 'jacket') return;
    const y0 = (c.pos[1] || 0) + y;
    boxes.push({ min: [c.pos[0] - w / 2, y0, c.pos[2] - d / 2], max: [c.pos[0] + w / 2, y0 + h, c.pos[2] + d / 2], mat: 'container_' + c.type, tag: 'loot', visible: false, lootIndex: i, level: c.level || 0 });
  });
  for (const it of map.interactables || []) {
    if (it.noBox) continue;
    const [w, h, d] = it.size;
    boxes.push({ min: [it.pos[0] - w / 2, it.pos[1], it.pos[2] - d / 2], max: [it.pos[0] + w / 2, it.pos[1] + h, it.pos[2] + d / 2], tag: 'interact', visible: false, level: it.level || 0 });
  }
  for (const b of boxes) { if (b.move === undefined) b.move = true; if (b.shot === undefined) b.shot = true; }
  // 잠긴 문짝: 맞으면 나무/쇠 소리가 나게 문 종류로 재질을 정한다
  for (const b of boxes) if (b.tag === 'door') b.mat = map.locks?.[b.lock]?.kind === 'wood' ? 'wood' : 'metal';
  return boxes;
}

export function inBox2(p, min, max) {
  return p[0] >= min[0] && p[0] <= max[0] && p[1] >= min[1] && p[1] <= max[1];
}
