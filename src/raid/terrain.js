// 높낮이 지형. 맵 JSON 의 terrain.hills(완만한 능선·언덕)와 terrain.heaps(석탄·자갈 더미)로 높이 격자를 만든다.
// three.js 없이 돌아가서 검사 스크립트와 시험도 같이 쓴다.
//
// 언덕 하나: { a:[x,z], b:[x,z](없으면 a와 같음, 둥근 언덕), h: 높이, r: 바깥 반지름, top: 꼭대기 평평한 폭(반지름) }
//   휘어진 능선은 a/b 대신 pts:[[x,z],...] (꺾은선)
// 선(a-b 또는 pts) 까지의 거리 d 로 높이를 정한다: d<=top 이면 h, d>=r 이면 0, 그 사이는 부드럽게(smoothstep).
// 경사가 가장 가파른 곳 ≈ 1.5*h/(r-top). 사람이 걸어 오를 수 있게 0.8(약 39°) 아래로 둔다.

const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

function segDist(px, pz, a, b) {
  const bx = b ? b[0] : a[0], bz = b ? b[1] : a[1];
  const dx = bx - a[0], dz = bz - a[1], l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((px - a[0]) * dx + (pz - a[1]) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (a[0] + dx * t), pz - (a[1] + dz * t));
}

export function hillDist(hill, x, z) {
  if (!hill.pts) return segDist(x, z, hill.a, hill.b);
  let d = Infinity;
  for (let i = 0; i + 1 < hill.pts.length; i++) d = Math.min(d, segDist(x, z, hill.pts[i], hill.pts[i + 1]));
  return d;
}

export function hillHeight(hill, x, z) {
  const d = hillDist(hill, x, z);
  const top = hill.top || 0;
  if (d >= hill.r) return 0;
  if (d <= top) return hill.h;
  return hill.h * smooth((hill.r - d) / (hill.r - top));
}

// 결이 있는 작은 기복(언덕 위에서만). 값 노이즈 대신 사인 합이라 결과가 항상 같다.
function ripple(x, z) {
  return Math.sin(x * 0.11 + z * 0.07) * 0.5 + Math.sin(x * 0.05 - z * 0.13 + 1.7) * 0.35 + Math.sin(x * 0.23 + z * 0.19 + 4.1) * 0.15;
}

export class Terrain {
  constructor(map, cell = 2) {
    const t = map.terrain || {};
    this.hills = t.hills || [];
    this.heaps = t.heaps || [];
    // 구덩이: 지하층 자리. 그 안의 땅 높이는 -depth 라서 지하 바닥 상자 위를 걸을 수 있다(위는 바닥판 상자가 덮는다)
    this.pits = t.pits || [];
    this.cell = cell;
    this.lo = map.bounds[0] - 20;
    this.n = Math.round((map.bounds[1] - map.bounds[0] + 40) / cell) + 1; // 꼭짓점 수(한 변)
    this.h = new Float32Array(this.n * this.n);
    this.heapW = new Float32Array(this.n * this.n); // 더미 색을 칠할 비율(0~1)
    this.heapKind = new Uint8Array(this.n * this.n);
    this.maxH = 0;
    for (let j = 0; j < this.n; j++)
      for (let i = 0; i < this.n; i++) {
        const x = this.lo + i * cell, z = this.lo + j * cell, k = j * this.n + i;
        const { h, w, kind } = this.analytic(x, z);
        this.h[k] = h; this.heapW[k] = w; this.heapKind[k] = kind;
        if (h > this.maxH) this.maxH = h;
      }
  }
  /** 격자와 상관없는 정확한 높이(격자를 만들 때만 쓴다) */
  analytic(x, z) {
    let hill = 0;
    for (const hl of this.hills) { const v = hillHeight(hl, x, z); if (v > hill) hill = v; }
    // 언덕 위에만 잔기복: 언덕 높이 1m 이상에서 최대 0.6m
    if (hill > 0) hill += ripple(x, z) * 0.6 * smooth(hill / 1.5);
    let heap = 0, w = 0, kind = 0;
    this.heaps.forEach((hp, idx) => {
      const v = hillHeight(hp, x, z);
      if (v > heap) heap = v;
      const ww = smooth((hp.r * 1.1 - hillDist(hp, x, z)) / (hp.r * 0.35));
      if (ww > w) { w = ww; kind = idx + 1; }
    });
    for (const p of this.pits) if (x > p.x0 + 1e-6 && x < p.x1 - 1e-6 && z > p.z0 + 1e-6 && z < p.z1 - 1e-6) return { h: -p.depth, w: 0, kind: 0 };
    return { h: Math.max(0, hill, heap), w, kind };
  }
  /** 땅 높이 (격자 쌍선형 보간) */
  height(x, z) {
    const fx = (x - this.lo) / this.cell, fz = (z - this.lo) / this.cell;
    if (fx < 0 || fz < 0 || fx >= this.n - 1 || fz >= this.n - 1) return 0;
    for (const p of this.pits) if (x >= p.x0 + this.cell && x <= p.x1 - this.cell && z >= p.z0 + this.cell && z <= p.z1 - this.cell) return -p.depth;
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, n = this.n, H = this.h;
    const k = j * n + i;
    return (H[k] * (1 - u) + H[k + 1] * u) * (1 - v) + (H[k + n] * (1 - u) + H[k + n + 1] * u) * v;
  }
  /** 경사(높이 변화/수평 거리) */
  slope(x, z) {
    const e = this.cell * 0.5;
    const gx = (this.height(x + e, z) - this.height(x - e, z)) / (2 * e);
    const gz = (this.height(x, z + e) - this.height(x, z - e)) / (2 * e);
    return Math.hypot(gx, gz);
  }
  normal(x, z) {
    const e = this.cell * 0.5;
    const gx = (this.height(x + e, z) - this.height(x - e, z)) / (2 * e);
    const gz = (this.height(x, z + e) - this.height(x, z - e)) / (2 * e);
    const l = Math.hypot(gx, 1, gz);
    return [-gx / l, 1 / l, -gz / l];
  }
  /** 사각 영역에서 가장 낮은/높은 땅 */
  rangeIn(x0, z0, x1, z1) {
    let lo = Infinity, hi = -Infinity;
    const step = Math.min(this.cell, Math.max(0.25, Math.min(x1 - x0, z1 - z0) / 2));
    for (let z = z0; z <= z1 + 1e-6; z += step)
      for (let x = x0; x <= x1 + 1e-6; x += step) { const h = this.height(x, z); if (h < lo) lo = h; if (h > hi) hi = h; }
    for (const [x, z] of [[x1, z0], [x0, z1], [x1, z1]]) { const h = this.height(x, z); if (h < lo) lo = h; if (h > hi) hi = h; }
    return [lo, hi];
  }
  /**
   * 땅과 광선이 처음 만나는 곳 { t, normal } 또는 null.
   * 언덕이 없는 곳(높이 0)은 평지 y=0 이 따로 막지 않는다(기존처럼 바닥은 무시) — 언덕만 시야·총알을 가린다.
   */
  raycast(o, d, maxT) {
    if (this.maxH <= 0) return null;
    // 광선이 언덕 최고 높이보다 늘 위에 있으면 검사할 필요 없음
    const yEnd = o[1] + d[1] * maxT;
    if (o[1] > this.maxH + 0.1 && yEnd > this.maxH + 0.1) return null;
    const step = 0.5;
    let prevT = 0, prevDiff = o[1] - this.height(o[0], o[2]);
    if (prevDiff < -0.05) return null; // 땅속에서 시작(계단·지붕 등 예외): 무시
    for (let t = step; ; t += step) {
      const tt = Math.min(t, maxT);
      const y = o[1] + d[1] * tt;
      const x = o[0] + d[0] * tt, z = o[2] + d[2] * tt;
      const g = this.height(x, z);
      const diff = y - g;
      if (diff < 0 && g > 0.02) {
        // 이분 탐색으로 다듬기
        let a = prevT, b = tt;
        for (let k = 0; k < 8; k++) {
          const m = (a + b) / 2;
          const dm = o[1] + d[1] * m - this.height(o[0] + d[0] * m, o[2] + d[2] * m);
          if (dm < 0) b = m; else a = m;
        }
        return { t: b, normal: this.normal(o[0] + d[0] * b, o[2] + d[2] * b) };
      }
      prevT = tt; prevDiff = diff;
      if (tt >= maxT) return null;
      // 언덕 최고점보다 높이 올라가며 멀어지면 끝
      if (y > this.maxH + 0.1 && d[1] >= 0) return null;
    }
  }
}

/** 지형이 덮어야 할 높이를 반영한 충돌 상자용 가짜 상자 (맞으면 흙 튀김) */
export const TERRAIN_BOX = { min: [0, 0, 0], max: [0, 0, 0], mat: 'dirt', tag: 'terrain', move: true, shot: true, terrain: true };
