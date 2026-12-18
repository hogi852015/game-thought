// 축 정렬 상자(AABB) 충돌 세계: 캐릭터 이동(계단 오르기, 중력), 총알 레이캐스트, 시야 검사.
// terrain(높낮이 지형)이 있으면 바닥 높이와 시야·총알 가림에도 쓴다.
import { TERRAIN_BOX } from './terrain.js';

const CELL = 8;

export class CollisionWorld {
  constructor(boxes, bounds, terrain = null) {
    this.boxes = boxes;
    this.terrain = terrain;
    this.lo = bounds[0] - 4;
    this.n = Math.ceil((bounds[1] - bounds[0] + 8) / CELL);
    this.cells = Array.from({ length: this.n * this.n }, () => []);
    this.stamp = new Uint32Array(boxes.length + 64);
    this.gen = 0;
    boxes.forEach((b, i) => this._insert(b, i));
  }
  _cellRange(min, max) {
    const c = (v) => Math.max(0, Math.min(this.n - 1, Math.floor((v - this.lo) / CELL)));
    return [c(min[0]), c(min[2]), c(max[0]), c(max[2])];
  }
  _insert(b, i) {
    b._i = i;
    const [x0, z0, x1, z1] = this._cellRange(b.min, b.max);
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.cells[z * this.n + x].push(b);
  }
  addBox(b) {
    this.boxes.push(b);
    if (this.stamp.length < this.boxes.length) { const s = new Uint32Array(this.boxes.length * 2); s.set(this.stamp); this.stamp = s; }
    this._insert(b, this.boxes.length - 1);
  }
  /** 사각 영역 근처 상자들 */
  query(minX, minZ, maxX, maxZ, out = []) {
    out.length = 0;
    const gen = ++this.gen;
    const [x0, z0, x1, z1] = this._cellRange([minX, 0, minZ], [maxX, 0, maxZ]);
    for (let z = z0; z <= z1; z++)
      for (let x = x0; x <= x1; x++)
        for (const b of this.cells[z * this.n + x]) {
          if (b.disabled || this.stamp[b._i] === gen) continue;
          this.stamp[b._i] = gen;
          out.push(b);
        }
    return out;
  }

  /**
   * 캐릭터(원기둥) 이동. pos = 발 위치(x,y,z) 배열, 제자리에서 고친다.
   * 반환: { onGround, groundY, fell }  (fell = 떨어진 높이, 착지한 프레임에만)
   */
  moveCharacter(pos, vel, dt, radius, height, stepHeight, state) {
    const near = this.query(pos[0] - radius - 2, pos[2] - radius - 2, pos[0] + radius + 2, pos[2] + radius + 2, this._tmp || (this._tmp = []));
    // 수평 이동을 작은 단계로 나눠 벽을 뚫지 않게 한다
    const dx = vel[0] * dt, dz = vel[2] * dt;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (radius * 0.5)));
    for (let s = 0; s < steps; s++) {
      pos[0] += dx / steps; pos[2] += dz / steps;
      for (let iter = 0; iter < 3; iter++) {
        let moved = false;
        for (const b of near) {
          if (!b.move) continue;
          if (b.max[1] <= pos[1] + stepHeight || b.min[1] >= pos[1] + height) continue;
          const cx = Math.max(b.min[0], Math.min(pos[0], b.max[0]));
          const cz = Math.max(b.min[2], Math.min(pos[2], b.max[2]));
          let ox = pos[0] - cx, oz = pos[2] - cz;
          const d2 = ox * ox + oz * oz;
          if (d2 >= radius * radius) continue;
          if (d2 < 1e-8) {
            // 중심이 상자 안: 가장 가까운 면으로 밀어냄
            const pen = [pos[0] - b.min[0], b.max[0] - pos[0], pos[2] - b.min[2], b.max[2] - pos[2]];
            const m = pen.indexOf(Math.min(...pen));
            if (m === 0) pos[0] = b.min[0] - radius; else if (m === 1) pos[0] = b.max[0] + radius;
            else if (m === 2) pos[2] = b.min[2] - radius; else pos[2] = b.max[2] + radius;
          } else {
            const d = Math.sqrt(d2), push = radius - d;
            ox /= d; oz /= d;
            pos[0] += ox * push; pos[2] += oz * push;
            // 미끄러짐: 벽 쪽 속도 성분 제거
            const vn = vel[0] * ox + vel[2] * oz;
            if (vn < 0) { vel[0] -= vn * ox; vel[2] -= vn * oz; }
          }
          moved = true;
        }
        if (!moved) break;
      }
    }
    // 수직: 발밑 가장 높은 바닥
    let ground = state.groundBase ?? (this.terrain ? -1e3 : 0);
    if (this.terrain) ground = Math.max(ground, this.terrain.height(pos[0], pos[2]));
    for (const b of near) {
      if (!b.move) continue;
      if (b.max[1] > pos[1] + stepHeight + 0.01) continue;
      if (pos[0] + radius * 0.7 < b.min[0] || pos[0] - radius * 0.7 > b.max[0] || pos[2] + radius * 0.7 < b.min[2] || pos[2] - radius * 0.7 > b.max[2]) continue;
      if (b.max[1] > ground) ground = b.max[1];
    }
    // 천장
    if (vel[1] > 0) for (const b of near) {
      if (!b.move || b.min[1] < pos[1] + height - 0.05) continue;
      if (pos[0] < b.min[0] || pos[0] > b.max[0] || pos[2] < b.min[2] || pos[2] > b.max[2]) continue;
      if (pos[1] + height + vel[1] * dt > b.min[1]) vel[1] = 0;
    }
    let fell = 0;
    const wasGround = state.onGround;
    pos[1] += vel[1] * dt;
    if (pos[1] <= ground) {
      if (!wasGround) fell = (state.peakY ?? pos[1]) - ground;
      pos[1] = ground; vel[1] = 0; state.onGround = true; state.peakY = ground;
    } else if (pos[1] - ground < 0.08 + Math.hypot(dx, dz) * 1.2 && vel[1] <= 0 && wasGround) {
      pos[1] = ground; vel[1] = 0; state.onGround = true; // 내리막에서 붙어 있기
    } else {
      state.onGround = false;
      state.peakY = Math.max(state.peakY ?? pos[1], pos[1]);
    }
    return { onGround: state.onGround, groundY: ground, fell };
  }

  /** 땅 높이 (지형 없으면 0) */
  groundAt(x, z) { return this.terrain ? this.terrain.height(x, z) : 0; }

  /** 레이캐스트(총알 막는 상자만). 가장 가까운 맞은 상자 { t, box, normal } 또는 null */
  raycast(o, d, maxDist, filter = 'shot') {
    // 2D DDA로 칸을 따라가며 검사
    let best = null, bestT = maxDist;
    const gen = ++this.gen;
    let cx = Math.floor((o[0] - this.lo) / CELL), cz = Math.floor((o[2] - this.lo) / CELL);
    const stepX = d[0] > 0 ? 1 : -1, stepZ = d[2] > 0 ? 1 : -1;
    const tDX = Math.abs(CELL / (d[0] || 1e-9)), tDZ = Math.abs(CELL / (d[2] || 1e-9));
    const nextX = this.lo + (cx + (stepX > 0 ? 1 : 0)) * CELL, nextZ = this.lo + (cz + (stepZ > 0 ? 1 : 0)) * CELL;
    let tMX = d[0] ? (nextX - o[0]) / d[0] : Infinity, tMZ = d[2] ? (nextZ - o[2]) / d[2] : Infinity;
    let tCell = 0;
    while (tCell <= bestT) {
      if (cx >= 0 && cz >= 0 && cx < this.n && cz < this.n) {
        for (const b of this.cells[cz * this.n + cx]) {
          if (b.disabled || this.stamp[b._i] === gen) continue;
          this.stamp[b._i] = gen;
          if (filter && !(typeof filter === 'function' ? filter(b) : b[filter])) continue;
          const hit = rayBox(o, d, b.min, b.max, bestT);
          if (hit && hit.t < bestT) { bestT = hit.t; best = { t: hit.t, box: b, normal: hit.normal }; }
        }
      } else if ((cx < 0 && stepX < 0) || (cz < 0 && stepZ < 0) || (cx >= this.n && stepX > 0) || (cz >= this.n && stepZ > 0)) break;
      if (tMX < tMZ) { tCell = tMX; tMX += tDX; cx += stepX; } else { tCell = tMZ; tMZ += tDZ; cz += stepZ; }
    }
    if (this.terrain) {
      const th = this.terrain.raycast(o, d, bestT);
      if (th && th.t < bestT) best = { t: th.t, box: TERRAIN_BOX, normal: th.normal };
    }
    return best;
  }

  /** 두 점 사이가 뚫려 있는가 (시야) */
  lineClear(a, b) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const len = Math.hypot(d[0], d[1], d[2]);
    if (len < 1e-6) return true;
    d[0] /= len; d[1] /= len; d[2] /= len;
    return !this.raycast(a, d, len - 0.05);
  }
}

export function rayBox(o, d, min, max, maxT) {
  let tmin = 0, tmax = maxT, axis = -1, sign = 0;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-12) {
      if (o[i] < min[i] || o[i] > max[i]) return null;
      continue;
    }
    const inv = 1 / d[i];
    let t1 = (min[i] - o[i]) * inv, t2 = (max[i] - o[i]) * inv;
    let s = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
    if (t1 > tmin) { tmin = t1; axis = i; sign = s; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  if (axis < 0) return { t: 0, normal: [0, 1, 0] }; // 시작점이 상자 안
  const normal = [0, 0, 0];
  normal[axis] = sign;
  return { t: tmin, normal };
}
