// AI 길찾기용 1m 격자. 벽·상자는 막고, 다리(bridge_gate)는 맵 상태에 따라 열고 닫는다.
// A*(8방향, 대각선은 양옆이 열려 있을 때만) + 직선 줄이기(string pulling).

export class NavGrid {
  /**
   * bounds: [lo, hi] (정사각형 맵 전체) 또는 [x0, z0, x1, z1] (건물 한 층 같은 직사각형).
   * opts.y: 이 격자가 덮는 바닥 높이(층). 층 격자는 그 높이에서 사람 키에 걸리는 상자만 막는다.
   */
  constructor(bounds, cell = 1, terrain = null, opts = {}) {
    const [x0, z0, x1, z1] = bounds.length === 4 ? bounds : [bounds[0], bounds[0], bounds[1], bounds[1]];
    this.lo = x0; this.loz = z0; this.cell = cell; this.terrain = terrain;
    this.nx = Math.max(1, Math.round((x1 - x0) / cell)); this.nz = Math.max(1, Math.round((z1 - z0) / cell));
    this.n = this.nx; // 정사각형 맵에서 쓰던 이름(한 변 칸 수)
    this.y = opts.y ?? null; this.id = opts.id ?? 'ground';
    this.rect = [x0, z0, x1, z1];
    this.blocked = new Uint8Array(this.nx * this.nz);
    this.cost = new Float32Array(this.nx * this.nz).fill(1);
    this.region = new Int32Array(this.nx * this.nz);
    this.holes = []; // 바닥이 없는 곳(계단 구멍): 막는다
  }
  idx(cx, cz) { return cz * this.nx + cx; }
  toCell(x, z) { return [Math.floor((x - this.lo) / this.cell), Math.floor((z - this.loz) / this.cell)]; }
  center(cx, cz) { return [this.lo + (cx + 0.5) * this.cell, this.loz + (cz + 0.5) * this.cell]; }
  inside(cx, cz) { return cx >= 0 && cz >= 0 && cx < this.nx && cz < this.nz; }
  contains(x, z) { return x >= this.rect[0] && x < this.rect[2] && z >= this.rect[1] && z < this.rect[3]; }
  walkable(cx, cz) { return this.inside(cx, cz) && !this.blocked[this.idx(cx, cz)]; }

  /** 상자가 덮는 칸을 막거나(1) 연다(0). 사람 높이에 걸리는 상자만 본다. */
  stampBox(b, value, margin = this.margin ?? 0.3) {
    if (!b.move) return;
    if (b.navMargin != null) margin = b.navMargin; // 얇은 문짝은 칸 가운데를 덮도록 더 넓게
    // 층 격자: 그 층 바닥 높이 기준. 땅 격자: 언덕 위에 놓인 상자는 그 땅 높이 기준, 위층 상자는 보지 않는다
    if (this.y == null && (b.level || 0) > 0) return;
    const base = this.y ?? b.base ?? 0;
    if (b.max[1] <= base + 0.45 || b.min[1] >= base + 1.7) return;
    // 칸보다 얇은 벽·울타리가 칸 중심 사이로 빠지지 않게: 얇은 쪽은 적어도 칸 중심 하나에 닿도록 넓힌다
    const c = this.cell;
    const mx = Math.max(margin, (c - (b.max[0] - b.min[0])) / 2 + 0.01), mz = Math.max(margin, (c - (b.max[2] - b.min[2])) / 2 + 0.01);
    const [c0x, c0z] = this.toCell(b.min[0] - mx, b.min[2] - mz);
    const [c1x, c1z] = this.toCell(b.max[0] + mx, b.max[2] + mz);
    for (let cz = Math.max(0, c0z); cz <= Math.min(this.nz - 1, c1z); cz++)
      for (let cx = Math.max(0, c0x); cx <= Math.min(this.nx - 1, c1x); cx++) {
        const [x, z] = this.center(cx, cz);
        if (x >= b.min[0] - mx && x <= b.max[0] + mx && z >= b.min[2] - mz && z <= b.max[2] + mz) // 경계 포함(정수 좌표 벽도 막힘)
          this.blocked[this.idx(cx, cz)] = value;
      }
  }
  build(boxes) {
    this.blocked.fill(0);
    for (const b of boxes) if (!b.disabled) this.stampBox(b, 1);
    for (const [x0, z0, x1, z1] of this.holes) this.stampRect(x0, z0, x1, z1, 1);
    // 좁은 문(1m 안팎)은 칸 중심이 벽 여유에 걸려 막히기 쉬워서 문 자리를 뚫는다
    const fy = this.y ?? 0;
    this.doorCells = new Set();
    for (const d of this.doors || []) if (Math.abs(d.y - fy) < 0.6 && this.overlaps(d.rect)) this.stampRect(...d.rect, 0, this.doorCells);
    // 닫힌 철문은 문 자리를 뚫은 뒤에 다시 막는다
    for (const g of boxes) if ((g.gate || g.tag === 'door') && !g.disabled) this.stampBox(g, 1);
    // 너무 가파른 비탈(약 42° 넘음)은 AI가 가지 않는다
    if (this.y == null && this.terrain && (this.terrain.maxH > 0 || this.terrain.pits.length)) {
      if (!this.steep) {
        this.steep = new Uint8Array(this.nx * this.nz);
        for (let cz = 0; cz < this.nz; cz++)
          for (let cx = 0; cx < this.nx; cx++) {
            const [x, z] = this.center(cx, cz);
            if (this.terrain.pits.some((p) => x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1)) continue; // 지하 자리: 위를 바닥판이 덮는다
            if (this.terrain.slope(x, z) > 0.9) this.steep[this.idx(cx, cz)] = 1;
          }
      }
      for (let i = 0; i < this.steep.length; i++) if (this.steep[i]) this.blocked[i] = 1;
    }
    this.labelRegions();
  }
  /** 사각 영역을 막거나 연다 */
  overlaps([x0, z0, x1, z1]) { const r = this.rect; return x1 > r[0] && x0 < r[2] && z1 > r[1] && z0 < r[3]; }
  stampRect(x0, z0, x1, z1, value, mark = null) {
    const [c0x, c0z] = this.toCell(x0, z0), [c1x, c1z] = this.toCell(x1 - 1e-6, z1 - 1e-6);
    for (let cz = Math.max(0, c0z); cz <= Math.min(this.nz - 1, c1z); cz++)
      for (let cx = Math.max(0, c0x); cx <= Math.min(this.nx - 1, c1x); cx++) {
        const [x, z] = this.center(cx, cz);
        if (x > x0 && x < x1 && z > z0 && z < z1) { this.blocked[this.idx(cx, cz)] = value; mark?.add(this.idx(cx, cz)); }
      }
  }
  /** 방사능 구역처럼 지나갈 수는 있지만 피하고 싶은 곳 */
  addCostCircle(x, z, r, extra) {
    const [c0x, c0z] = this.toCell(x - r, z - r), [c1x, c1z] = this.toCell(x + r, z + r);
    for (let cz = Math.max(0, c0z); cz <= Math.min(this.nz - 1, c1z); cz++)
      for (let cx = Math.max(0, c0x); cx <= Math.min(this.nx - 1, c1x); cx++) {
        const [px, pz] = this.center(cx, cz);
        const d = Math.hypot(px - x, pz - z);
        if (d < r) this.cost[this.idx(cx, cz)] += extra * (1 - d / r);
      }
  }
  labelRegions() {
    const { nx: n, nz, blocked, region } = this;
    region.fill(-1);
    let label = 0;
    const N = n * nz;
    const stack = new Int32Array(N);
    for (let s = 0; s < N; s++) {
      if (blocked[s] || region[s] >= 0) continue;
      let sp = 0; stack[sp++] = s; region[s] = label;
      while (sp) {
        const i = stack[--sp], cx = i % n, cz = (i / n) | 0;
        const nb = [cx > 0 ? i - 1 : -1, cx < n - 1 ? i + 1 : -1, cz > 0 ? i - n : -1, cz < nz - 1 ? i + n : -1];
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
    const n = this.nx, N = this.nx * this.nz;
    const si = this.idx(...a), gi = this.idx(...b);
    if (this.region[si] !== this.region[gi]) return null;
    if (!this._g) { this._g = new Float32Array(N); this._came = new Int32Array(N); this._stamp = new Uint32Array(N); this._gen = 0; this._closed = new Uint32Array(N); }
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
    // 문 칸과 그 앞뒤 칸은 직선 줄이기에서 지우지 않는다(문틀 모서리에 걸리지 않게)
    let keep = null;
    if (this.doorCells?.size) {
      keep = new Set();
      cells.forEach((c, k) => { if (this.doorCells.has(c)) { keep.add(k); if (k > 0) keep.add(k - 1); if (k + 1 < cells.length) keep.add(k + 1); } });
    }
    return this.smooth(cells.map((i) => this.center(i % n, (i / n) | 0)), keep);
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
  smooth(pts, keep = null) {
    if (pts.length < 3) return pts;
    const out = [pts[0]];
    let anchor = 0;
    for (let i = 2; i < pts.length; i++) {
      if (keep?.has(i - 1) || !this.lineWalkable(...pts[anchor], ...pts[i])) { out.push(pts[i - 1]); anchor = i - 1; }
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
