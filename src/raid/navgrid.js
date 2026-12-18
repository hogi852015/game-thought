// AI 길찾기용 1m 격자. 벽·상자는 막고, 다리(bridge_gate)는 맵 상태에 따라 열고 닫는다.
// A*(8방향, 대각선은 양옆이 열려 있을 때만) + 직선 줄이기(string pulling).

export class NavGrid {
  constructor(bounds, cell = 1, terrain = null) {
    this.lo = bounds[0]; this.cell = cell; this.terrain = terrain;
    this.n = Math.round((bounds[1] - bounds[0]) / cell);
    this.blocked = new Uint8Array(this.n * this.n);
    this.cost = new Float32Array(this.n * this.n).fill(1);
    this.region = new Int32Array(this.n * this.n);
  }
  idx(cx, cz) { return cz * this.n + cx; }
  toCell(x, z) { return [Math.floor((x - this.lo) / this.cell), Math.floor((z - this.lo) / this.cell)]; }
  center(cx, cz) { return [this.lo + (cx + 0.5) * this.cell, this.lo + (cz + 0.5) * this.cell]; }
  inside(cx, cz) { return cx >= 0 && cz >= 0 && cx < this.n && cz < this.n; }
  walkable(cx, cz) { return this.inside(cx, cz) && !this.blocked[this.idx(cx, cz)]; }

  /** 상자가 덮는 칸을 막거나(1) 연다(0). 사람 높이에 걸리는 상자만 본다. */
  stampBox(b, value, margin = 0.3) {
    if (!b.move) return;
    if (b.navMargin != null) margin = b.navMargin; // 얇은 문짝은 칸 가운데를 덮도록 더 넓게
    const base = b.base ?? 0; // 언덕 위에 놓인 상자는 그 땅 높이 기준
    if (b.max[1] <= base + 0.45 || b.min[1] >= base + 1.7) return;
    const [c0x, c0z] = this.toCell(b.min[0] - margin, b.min[2] - margin);
    const [c1x, c1z] = this.toCell(b.max[0] + margin, b.max[2] + margin);
    for (let cz = Math.max(0, c0z); cz <= Math.min(this.n - 1, c1z); cz++)
      for (let cx = Math.max(0, c0x); cx <= Math.min(this.n - 1, c1x); cx++) {
        const [x, z] = this.center(cx, cz);
        if (x >= b.min[0] - margin && x <= b.max[0] + margin && z >= b.min[2] - margin && z <= b.max[2] + margin) // 정수 좌표 벽(가운데가 칸 경계)도 막히게 경계 포함
          this.blocked[this.idx(cx, cz)] = value;
      }
  }
  build(boxes) {
    this.blocked.fill(0);
    for (const b of boxes) if (!b.disabled) this.stampBox(b, 1);
    // 너무 가파른 비탈(약 42° 넘음)은 AI가 가지 않는다
    if (this.terrain && this.terrain.maxH > 0) {
      if (!this.steep) {
        this.steep = new Uint8Array(this.n * this.n);
        for (let cz = 0; cz < this.n; cz++)
          for (let cx = 0; cx < this.n; cx++) {
            const [x, z] = this.center(cx, cz);
            if (this.terrain.slope(x, z) > 0.9) this.steep[this.idx(cx, cz)] = 1;
          }
      }
      for (let i = 0; i < this.steep.length; i++) if (this.steep[i]) this.blocked[i] = 1;
    }
    this.labelRegions();
  }
  /** 방사능 구역처럼 지나갈 수는 있지만 피하고 싶은 곳 */
  addCostCircle(x, z, r, extra) {
    const [c0x, c0z] = this.toCell(x - r, z - r), [c1x, c1z] = this.toCell(x + r, z + r);
    for (let cz = Math.max(0, c0z); cz <= Math.min(this.n - 1, c1z); cz++)
      for (let cx = Math.max(0, c0x); cx <= Math.min(this.n - 1, c1x); cx++) {
        const [px, pz] = this.center(cx, cz);
        const d = Math.hypot(px - x, pz - z);
        if (d < r) this.cost[this.idx(cx, cz)] += extra * (1 - d / r);
      }
  }
  labelRegions() {
    const { n, blocked, region } = this;
    region.fill(-1);
    let label = 0;
    const stack = new Int32Array(n * n);
    for (let s = 0; s < n * n; s++) {
      if (blocked[s] || region[s] >= 0) continue;
      let sp = 0; stack[sp++] = s; region[s] = label;
      while (sp) {
        const i = stack[--sp], cx = i % n, cz = (i / n) | 0;
        const nb = [cx > 0 ? i - 1 : -1, cx < n - 1 ? i + 1 : -1, cz > 0 ? i - n : -1, cz < n - 1 ? i + n : -1];
        for (const j of nb) if (j >= 0 && !blocked[j] && region[j] < 0) { region[j] = label; stack[sp++] = j; }
      }
      label++;
    }
  }
  /** 가장 가까운 걸을 수 있는 칸 */
  nearestWalkable(cx, cz, maxR = 6) {
    if (this.walkable(cx, cz)) return [cx, cz];
    for (let r = 1; r <= maxR; r++)
      for (let dz = -r; dz <= r; dz++)
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          if (this.walkable(cx + dx, cz + dz)) return [cx + dx, cz + dz];
        }
    return null;
  }
  sameRegion(ax, az, bx, bz) {
    const a = this.nearestWalkable(...this.toCell(ax, az)), b = this.nearestWalkable(...this.toCell(bx, bz));
    return !!a && !!b && this.region[this.idx(...a)] === this.region[this.idx(...b)];
  }

  /** 월드 좌표 경로 [[x,z],...] 또는 null. maxExpand 로 탐색량 상한. useCost=false 면 방사능 비용 무시 */
  findPath(ax, az, bx, bz, { maxExpand = 60000, useCost = true } = {}) {
    const a = this.nearestWalkable(...this.toCell(ax, az));
    const b = this.nearestWalkable(...this.toCell(bx, bz));
    if (!a || !b) return null;
    const { n } = this;
    const si = this.idx(...a), gi = this.idx(...b);
    if (this.region[si] !== this.region[gi]) return null;
    if (!this._g) { this._g = new Float32Array(n * n); this._came = new Int32Array(n * n); this._stamp = new Uint32Array(n * n); this._gen = 0; this._closed = new Uint32Array(n * n); }
    const gen = ++this._gen, G = this._g, CAME = this._came, ST = this._stamp, CL = this._closed;
    const gget = (i) => (ST[i] === gen ? G[i] : Infinity);
    const heap = new MinHeap();
    const h = (i) => {
      const dx = Math.abs((i % n) - b[0]), dz = Math.abs(((i / n) | 0) - b[1]);
      return (dx + dz) + (Math.SQRT2 - 2) * Math.min(dx, dz);
    };
    ST[si] = gen; G[si] = 0; CAME[si] = -1; heap.push(si, h(si));
    let expanded = 0, found = si === gi;
    while (heap.size) {
      const i = heap.pop();
      if (i === gi) { found = true; break; }
      if (CL[i] === gen) continue;
      CL[i] = gen;
      if (++expanded > maxExpand) return null;
      const cx = i % n, cz = (i / n) | 0, gi0 = G[i];
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dz) continue;
          const nx = cx + dx, nz = cz + dz;
          if (!this.walkable(nx, nz)) continue;
          if (dx && dz && (!this.walkable(cx + dx, cz) || !this.walkable(cx, cz + dz))) continue;
          const j = this.idx(nx, nz);
          const step = (dx && dz ? Math.SQRT2 : 1) * (useCost ? this.cost[j] : 1);
          const ng = gi0 + step;
          if (ng < gget(j)) { ST[j] = gen; G[j] = ng; CAME[j] = i; heap.push(j, ng + h(j)); }
        }
    }
    if (!found) return null;
    const cells = [];
    for (let i = gi; i >= 0; i = CAME[i]) cells.push(i);
    cells.reverse();
    return this.smooth(cells.map((i) => this.center(i % n, (i / n) | 0)));
  }
  /** 두 점 사이를 직선으로 걸을 수 있는가(격자 위 표본 검사) */
  lineWalkable(ax, az, bx, bz) {
    const d = Math.hypot(bx - ax, bz - az), steps = Math.ceil(d / (this.cell * 0.4));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const [cx, cz] = this.toCell(ax + (bx - ax) * t, az + (bz - az) * t);
      if (!this.walkable(cx, cz)) return false;
    }
    return true;
  }
  smooth(pts) {
    if (pts.length < 3) return pts;
    const out = [pts[0]];
    let anchor = 0;
    for (let i = 2; i < pts.length; i++) {
      if (!this.lineWalkable(...pts[anchor], ...pts[i])) { out.push(pts[i - 1]); anchor = i - 1; }
    }
    out.push(pts[pts.length - 1]);
    return out;
  }
}

class MinHeap {
  constructor() { this.k = []; this.p = []; }
  get size() { return this.k.length; }
  push(key, pri) {
    const k = this.k, p = this.p;
    k.push(key); p.push(pri);
    let i = k.length - 1;
    while (i > 0) {
      const par = (i - 1) >> 1;
      if (p[par] <= p[i]) break;
      [k[par], k[i]] = [k[i], k[par]]; [p[par], p[i]] = [p[i], p[par]];
      i = par;
    }
  }
  pop() {
    const k = this.k, p = this.p, top = k[0];
    const lk = k.pop(), lp = p.pop();
    if (k.length) {
      k[0] = lk; p[0] = lp;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < k.length && p[l] < p[m]) m = l;
        if (r < k.length && p[r] < p[m]) m = r;
        if (m === i) break;
        [k[m], k[i]] = [k[i], k[m]]; [p[m], p[i]] = [p[i], p[m]];
        i = m;
      }
    }
    return top;
  }
}
