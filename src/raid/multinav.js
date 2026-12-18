// 여러 층 길찾기: 땅 격자 1장 + 건물 층마다 작은 격자 + 계단(층과 층을 잇는 길목).
// 같은 층이면 그 층 격자에서 A*, 다른 층이면 계단을 차례로 거쳐 간다. 경로는 [x, z, y] 점 목록.
// three.js 없이 돌아가서 맵 검사 스크립트도 같이 쓴다.
import { NavGrid } from './navgrid.js';
import { buildingDoorRects } from './mapgeom.js';

export class MultiNav {
  /**
   * map.navLayers: [{ id, rect:[x0,z0,x1,z1], y, holes:[[x0,z0,x1,z1]] }]
   * map.navLinks:  [{ a, b, pa:[x,z], pb:[x,z], via:[[x,z],...] }]  (a, b = 층 id, 'ground' = 땅)
   */
  constructor(map, terrain = null) {
    this.ground = new NavGrid(map.bounds, 1, terrain);
    this.ground.y = null;
    this.ground.doors = [...(map.navDoors || []), ...buildingDoorRects(map)];
    this.layers = [this.ground];
    this.byId = { ground: this.ground };
    for (const L of map.navLayers || []) {
      const g = new NavGrid(L.rect, L.cell ?? 0.5, null, { y: L.y, id: L.id });
      g.margin = 0.22;
      g.holes = L.holes || [];
      g.doors = map.navDoors || [];
      g.building = L.building;
      this.layers.push(g); this.byId[L.id] = g;
    }
    this.links = (map.navLinks || []).map((l) => ({ ...l, A: this.byId[l.a], B: this.byId[l.b] })).filter((l) => l.A && l.B);
  }
  build(boxes) { for (const L of this.layers) L.build(boxes); }
  addCostCircle(...a) { this.ground.addCostCircle(...a); }
  get cost() { return this.ground.cost; }

  // 예전 2D 호출(땅 격자)과 맞춘다
  get n() { return this.ground.n; }
  toCell(x, z) { return this.ground.toCell(x, z); }
  walkable(cx, cz) { return this.ground.walkable(cx, cz); }
  sameRegion(...a) { return this.ground.sameRegion(...a); }
  lineWalkable(...a) { return this.ground.lineWalkable(...a); }
  findPath(ax, az, bx, bz, opts) { return this.ground.findPath(ax, az, bx, bz, opts); }

  /** 이 점(발 높이 y)이 속한 층 격자 */
  layerAt(x, y, z) {
    // 땅(높이 0)도 후보. 지하층은 땅보다 확실히 낮을 때만
    let best = this.ground, bestY = y >= -0.7 ? 0 : -Infinity;
    for (let i = 1; i < this.layers.length; i++) {
      const L = this.layers[i];
      if (!L.contains(x, z)) continue;
      if (y >= L.y - 0.7 && L.y >= bestY) { best = L; bestY = L.y; }
    }
    if (bestY === -Infinity) { // 땅 밑인데 맞는 층이 없으면 가장 가까운 지하층
      let bd = Infinity;
      for (let i = 1; i < this.layers.length; i++) { const L = this.layers[i]; if (L.y < 0 && L.contains(x, z) && Math.abs(L.y - y) < bd) { bd = Math.abs(L.y - y); best = L; } }
    }
    // 땅보다 위로 올라왔는데 어떤 층에도 안 맞으면(계단 중간) 가장 가까운 아래층
    return best;
  }
  layerY(L, x, z) { return L.y ?? 0; }
  walkableAt(x, y, z) {
    const L = this.layerAt(x, y, z);
    const [cx, cz] = L.toCell(x, z);
    return L.walkable(cx, cz);
  }

  /** 층과 층 사이 경로 [[x,z,y],...] 또는 null */
  findPath3(from, to, opts = {}) {
    const A = this.layerAt(from[0], from[1], from[2]), B = this.layerAt(to[0], to[1], to[2]);
    const tag = (pts, L) => pts && pts.map((p) => [p[0], p[1], L.y ?? 0]);
    if (A === B) return tag(A.findPath(from[0], from[2], to[0], to[2], opts), A);
    const hops = this.route(A, B);
    if (!hops) return null;
    const out = [];
    let cur = [from[0], from[2]], L = A;
    for (const { link, forward } of hops) {
      const enter = forward ? link.pa : link.pb, exit = forward ? link.pb : link.pa;
      const seg = L.findPath(cur[0], cur[1], enter[0], enter[1], opts);
      if (!seg) return null;
      out.push(...tag(seg, L));
      const via = forward ? link.via : [...link.via].reverse();
      const yA = L.y ?? 0, next = forward ? link.B : link.A, yB = next.y ?? 0;
      via.forEach((p, i) => out.push([p[0], p[1], yA + ((yB - yA) * (i + 1)) / (via.length + 1)]));
      out.push([exit[0], exit[1], yB]);
      cur = exit; L = next;
    }
    const last = L.findPath(cur[0], cur[1], to[0], to[2], opts);
    if (!last) return null;
    out.push(...tag(last, L));
    // 같은 점이 이어지면 하나만
    return out.filter((p, i) => i === 0 || Math.hypot(p[0] - out[i - 1][0], p[1] - out[i - 1][1]) > 0.05 || Math.abs(p[2] - out[i - 1][2]) > 0.5);
  }
  /** 층 그래프에서 A → B 로 가는 계단 순서(가장 적게 갈아타는 길) */
  route(A, B) {
    const prev = new Map([[A, null]]);
    const q = [A];
    while (q.length) {
      const L = q.shift();
      if (L === B) break;
      for (const link of this.links) {
        const fwd = link.A === L, back = link.B === L;
        if (!fwd && !back) continue;
        const N = fwd ? link.B : link.A;
        if (prev.has(N)) continue;
        prev.set(N, { from: L, link, forward: fwd });
        q.push(N);
      }
    }
    if (!prev.has(B)) return null;
    const hops = [];
    for (let L = B; prev.get(L); L = prev.get(L).from) hops.push(prev.get(L));
    return hops.reverse();
  }
  /** 두 점이 (층을 건너서라도) 이어져 있는가 */
  connected(from, to) {
    const A = this.layerAt(from[0], from[1], from[2]), B = this.layerAt(to[0], to[1], to[2]);
    if (A === B) return A.sameRegion(from[0], from[2], to[0], to[2]);
    // 층 사이: 출발 칸과 도착 칸이 각각 어느 계단 입구와 같은 구역인지로 판정(넓이 우선 탐색)
    const key = (L, x, z) => { const c = L.nearestWalkable(...L.toCell(x, z)); return c ? `${L.id}:${L.region[L.idx(...c)]}` : null; };
    const start = key(A, from[0], from[2]), goal = key(B, to[0], to[2]);
    if (!start || !goal) return false;
    const seen = new Set([start]), q = [start];
    while (q.length) {
      const k = q.shift();
      if (k === goal) return true;
      for (const l of this.links) {
        for (const [L, p, M, r] of [[l.A, l.pa, l.B, l.pb], [l.B, l.pb, l.A, l.pa]]) {
          if (key(L, p[0], p[1]) !== k) continue;
          const nk = key(M, r[0], r[1]);
          if (nk && !seen.has(nk)) { seen.add(nk); q.push(nk); }
        }
      }
    }
    return false;
  }
}
