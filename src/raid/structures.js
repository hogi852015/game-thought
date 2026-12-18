// 여러 층 건물: 맵 JSON 의 structures(높은 수준 설명)를 충돌 상자·층 격자·계단·파밍 상자·적 자리로 펼친다.
// 건물 안을 전부 만들지 않는다(남주 결정): 계단실·복도와 일부 호실만 열고, 계단은 중간에서 막힌다.
// three.js 없이 돌아가서 맵 검사 스크립트·시험도 같이 쓴다. rng 를 받아 매판 열린 호실이 조금씩 달라진다.
//
// 공통: { id, name, kind, x0, z0, x1, z1, floors, entry:'n'|'s'|'e'|'w'(현관이 있는 쪽), color }
//  kind 'apartment' 패널 아파트(계단식). 16m 칸(현관 하나)이 여러 개. 그중 하나만 현관이 열려 있다
//        open: 열릴 수 있는 칸 번호 후보, reach: 계단으로 갈 수 있는 맨 위 층(0=1층), 그 위 계단은 잔해로 막힘
//  kind 'tower'     중앙 타워. 계단은 reach 층에서 바리케이드로 막히고, 그 위(upper[0]~맨 위)와 옥상은
//        전기가 들어온 엘리베이터로만 간다. lift: [아래 정류 층, 위 정류 층]
//  kind 'corridor'  학교·병원·호텔. 가운데 복도 + 양쪽 방. 층은 다 열려 있고 방은 일부만 열린다
//  kind 'podium'    광장 단(위는 광장, 안은 지하 주차장·변전소 B1, 그 아래 B2)
//  loot: { types: [[상자 종류, 무게], ...], high: [...](높은 층), highFrom: 층 }
//  guards: [{ faction, squad, count:[a,b], levels:[...] , chance }] → 계단참·복도에 적 자리

export const FH = 3; // 층 높이
const SL = 0.25; // 바닥판 두께
const T = 0.3; // 안쪽 벽 두께
const TO = 0.4; // 바깥 벽 두께
const SW = 3.2, SD = 8; // 계단실 폭·깊이 (두 줄: A 올라감, B 반대로 올라감)

/** 건물 지역 좌표(u: 길이 방향, v: 현관에서 안쪽) → 세계 좌표 */
function frame(s) {
  const { x0, z0, x1, z1 } = s;
  switch (s.entry || 'n') {
    case 'n': return { O: [x0, z0], U: [1, 0], V: [0, 1], L: x1 - x0, D: z1 - z0 };
    case 's': return { O: [x1, z1], U: [-1, 0], V: [0, -1], L: x1 - x0, D: z1 - z0 };
    case 'w': return { O: [x0, z1], U: [0, -1], V: [1, 0], L: z1 - z0, D: x1 - x0 };
    case 'e': return { O: [x1, z0], U: [0, 1], V: [-1, 0], L: z1 - z0, D: x1 - x0 };
  }
  throw new Error(`entry ${s.entry}`);
}
const W = (F, u, v) => [F.O[0] + F.U[0] * u + F.V[0] * v, F.O[1] + F.U[1] * u + F.V[1] * v];
function rectW(F, u0, v0, u1, v1) {
  const a = W(F, u0, v0), b = W(F, u1, v1);
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
}

class Builder {
  constructor(s, out, rng) {
    this.s = s; this.F = frame(s); this.out = out; this.rng = rng;
    this.color = s.color; this.mat = s.mat || 'panel';
  }
  box(u0, v0, u1, v1, y0, y1, props = {}) {
    if (u1 - u0 < 0.01 || v1 - v0 < 0.01 || y1 - y0 < 0.01) return;
    const [x0, z0, x1, z1] = rectW(this.F, u0, v0, u1, v1);
    this.out.boxes.push({ min: [x0, y0, z0], max: [x1, y1, z1], mat: props.mat || this.mat, color: props.color ?? this.color, tag: this.s.id, ...props });
  }
  /** u 방향 벽(v = c 에 놓임). openings: [{at(u 중심), w, y0(아래, 층 바닥 기준), y1}] */
  wallU(c, a, b, Y, H, openings = [], t = T, props = {}) { this.wall('u', c, a, b, Y, H, openings, t, props); }
  wallV(c, a, b, Y, H, openings = [], t = T, props = {}) { this.wall('v', c, a, b, Y, H, openings, t, props); }
  wall(axis, c, a, b, Y, H, openings, t, props) {
    const piece = (s0, s1, y0, y1) => {
      if (axis === 'u') this.box(s0, c - t / 2, s1, c + t / 2, Y + y0, Y + y1, props);
      else this.box(c - t / 2, s0, c + t / 2, s1, Y + y0, Y + y1, props);
    };
    const gaps = openings.map((o) => [o.at - o.w / 2, o.at + o.w / 2, o.y0 ?? 0, o.y1 ?? 2.2]).filter((g) => g[1] > a && g[0] < b).sort((p, q) => p[0] - q[0]);
    let cur = a;
    for (const [g0, g1, y0, y1] of gaps) {
      // 바닥에 닿는 문: 길찾기 격자(1m 칸)에서 막히지 않게 길을 뚫어 둔다
      if (y0 <= 0.01 && y1 >= 1.9) {
        const m = (g0 + g1) / 2, hw = 0.3;
        const r = axis === 'u' ? this.rect(m - hw, c - 0.6, m + hw, c + 0.6) : this.rect(c - 0.6, m - hw, c + 0.6, m + hw);
        this.out.navDoors.push({ y: Y, rect: r });
        // 바깥 문: 땅 격자와 건물 1층 격자를 잇는다
        if (props.outer && Math.abs(Y) < 0.2) {
          const { L, D } = this.F;
          const n = axis === 'u' ? [0, c < D / 2 ? -1 : 1] : [c < L / 2 ? -1 : 1, 0];
          const at = axis === 'u' ? [m, c] : [c, m];
          const P = (k) => this.wp(at[0] + n[0] * k, at[1] + n[1] * k);
          this.out.navLinks.push({ a: 'ground', b: props.inLayer || `${this.s.id}_0`, pa: P(1.4), pb: P(-1.2), via: [P(0.5), P(-0.4)], door: true });
        }
      }
      piece(cur, g0, 0, H);
      if (y0 > 0) piece(g0, g1, 0, y0);
      piece(g0, g1, y1, H);
      cur = g1;
    }
    piece(cur, b, 0, H);
    // 바깥 벽의 막힌 곳에는 그림만 있는 창(닫힌 집). 충돌 없음
    if (props.outer && !props.noWin) {
      const { L, D } = this.F;
      const out = axis === 'u' ? (c < D / 2 ? -1 : 1) : (c < L / 2 ? -1 : 1);
      const off = out * (t / 2 + 0.03);
      for (let f = 0; f * FH < H - 1; f++) {
        for (let s0 = a + 1.4; s0 + 1.2 <= b - 0.6; s0 += 3.2) {
          const s1 = s0 + 1.2;
          if (gaps.some(([g0, g1, y0, y1]) => g1 > s0 - 0.7 && g0 < s1 + 0.7 && y1 > f * FH && y0 < f * FH + FH)) continue;
          const y0 = Y + f * FH + 0.9, y1 = Y + f * FH + 2.2;
          if (y1 > Y + H) continue;
          const [x0, z0, x1, z1] = axis === 'u' ? rectW(this.F, s0, c + off - 0.02, s1, c + off + 0.02) : rectW(this.F, c + off - 0.02, s0, c + off + 0.02, s1);
          this.out.decor.push({ min: [x0, y0, z0], max: [x1, y1, z1], color: (f + Math.floor(s0)) % 5 === 0 ? '#5a5f5c' : '#2c3236' });
        }
      }
    }
  }
  /** 바닥판(구멍 하나 뚫을 수 있음): 윗면 높이 Y */
  slab(u0, v0, u1, v1, Y, hole = null, props = {}) {
    const y0 = Y - SL, y1 = Y;
    if (!hole) return this.box(u0, v0, u1, v1, y0, y1, { mat: 'concrete', color: '#8a877e', ...props });
    const [hu0, hv0, hu1, hv1] = hole, P = { mat: 'concrete', color: '#8a877e', ...props };
    this.box(u0, v0, u1, hv0, y0, y1, P);
    this.box(u0, hv1, u1, v1, y0, y1, P);
    this.box(u0, hv0, hu0, hv1, y0, y1, P);
    this.box(hu1, hv0, u1, hv1, y0, y1, P);
  }
  wp(u, v) { return W(this.F, u, v); }
  rect(u0, v0, u1, v1) { return rectW(this.F, u0, v0, u1, v1); }

  /**
   * 계단실 한 층 몫(층 k → k+1). su, sv: 계단실 모서리(지역). Y: 아래층 바닥.
   * 계단참(sv~sv+1.5)은 층 바닥판에 속하고, A줄(su~su+1.6)로 올라가 중간참(sv+6.5~8)에서 돌아 B줄로 올라간다.
   */
  stairFlight(su, sv, Y, level, { blocked = false, nextLayer, thisLayer } = {}) {
    const P = { mat: 'concrete', color: '#7d7a72', level, stair: true };
    const aU0 = su, aU1 = su + SW / 2, bU0 = su + SW / 2, bU1 = su + SW;
    if (blocked) {
      // 잔해·가구 바리케이드: A줄을 거의 천장까지 막는다
      const R = { mat: 'rubble', color: this.s.barricadeColor || '#7b7468', level };
      this.box(aU0 + 0.05, sv + 1.6, aU1 - 0.05, sv + 4.2, Y, Y + 2.2, R);
      this.box(aU0 + 0.05, sv + 3.0, aU1 - 0.05, sv + 6.4, Y + 0.6, Y + 2.7, R);
      this.box(aU0 + 0.2, sv + 1.5, aU1 - 0.1, sv + 2.4, Y + 2.2, Y + 2.75, { ...R, color: '#5b4632', mat: 'wood' });
      return;
    }
    for (let i = 1; i <= 5; i++) {
      const top = Y + 0.3 * i;
      this.box(aU0, sv + 1.5 + (i - 1), aU1, sv + 1.5 + i, top - 0.3, top, P);
    }
    this.box(su, sv + 6.5, su + SW, sv + SD, Y + 1.2, Y + 1.5, P);
    for (let i = 1; i <= 5; i++) {
      const top = Y + 1.5 + 0.3 * i;
      this.box(bU0, sv + 6.5 - i, bU1, sv + 7.5 - i, top - 0.3, top, P);
    }
    // 두 줄 사이 칸막이(난간벽)
    this.box(su + SW / 2 - 0.06, sv + 2.5, su + SW / 2 + 0.06, sv + 6.5, Y + 0.3, Y + FH - 0.2, { ...P, color: '#8f8b80' });
    if (thisLayer && nextLayer) {
      const L = this.out.navLinks;
      L.push({
        a: thisLayer, b: nextLayer,
        pa: this.wp(su + 0.8, sv + 1.1), pb: this.wp(su + 2.4, sv + 1.1),
        via: [this.wp(su + 0.8, sv + 2.2), this.wp(su + 0.8, sv + 7.25), this.wp(su + 2.4, sv + 7.25), this.wp(su + 2.4, sv + 2.2)],
      });
    }
  }
  /** 층 격자 하나 등록 (holes: 지역 사각형 목록) */
  layer(id, k, Y, rect, holes = []) {
    this.out.navLayers.push({ id, building: this.s.id, level: k, y: Y, rect, holes: holes.map((h) => this.rect(...h)) });
  }
  /** 이 층(높이 Y)의 열린 방에 파밍 상자 1~2개 */
  loot(k, spots, Y) {
    const L = this.s.loot; if (!L) return;
    const high = L.high && k >= (L.highFrom ?? 99);
    const types = high ? L.high : L.types;
    const n = Math.min(spots.length, 1 + (this.rng() < (high ? 0.7 : 0.35) ? 1 : 0));
    const pick = shuffle(spots, this.rng).slice(0, n);
    for (const [u, v] of pick) {
      const [x, z] = this.wp(u, v);
      this.out.containers.push({ type: weighted(types, this.rng), pos: [x, Y, z], rot: 0, building: this.s.id, level: k, ...(high ? { bonusRolls: L.bonusRolls || 1 } : {}) });
    }
  }
  guardSpot(level, u, v, Y) { const [x, z] = this.wp(u, v); return [x, z, Y]; }
}

function shuffle(a, rng) { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function weighted(list, rng) { let s = 0; for (const [, w] of list) s += w; let r = rng() * s; for (const [t, w] of list) { r -= w; if (r <= 0) return t; } return list[0][0]; }

/** 바깥 껍데기(열린 칸 밖): 통째 벽 + 지붕 */
function shell(B, H, skip = null, { roof = true, ends = true } = {}) {
  const { L, D } = B.F;
  const P = { level: 0, outer: true };
  // 현관 쪽·뒤쪽 벽: 열린 칸(skip=[u0,u1]) 구간은 층마다 따로 만든다
  for (const c of [TO / 2, D - TO / 2]) {
    if (skip) { B.wallU(c, 0, skip[0], 0, H, [], TO, P); B.wallU(c, skip[1], L, 0, H, [], TO, P); }
    else B.wallU(c, 0, L, 0, H, [], TO, P);
  }
  if (ends) { B.wallV(TO / 2, 0, D, 0, H, [], TO, P); B.wallV(L - TO / 2, 0, D, 0, H, [], TO, P); }
  if (roof) B.box(-0.2, -0.2, L + 0.2, D + 0.2, H - SL, H + 0.35, { mat: 'concrete', color: '#77746c', roof: true, level: 99 });
  // 옥상 난간
  const py = roof ? H + 0.35 : H - SL;
  for (const [u0, v0, u1, v1] of [[-0.2, -0.2, L + 0.2, 0.1], [-0.2, D - 0.1, L + 0.2, D + 0.2], [-0.2, -0.2, 0.1, D + 0.2], [L - 0.1, -0.2, L + 0.2, D + 0.2]]) B.box(u0, v0, u1, v1, py, H + 1.3, { mat: 'concrete', color: '#77746c', level: 99 });
}

// ---------------------------------------------------------------- 패널 아파트
function apartment(B) {
  const s = B.s, { L, D } = B.F, rng = B.rng;
  const H = s.floors * FH;
  const nSec = Math.max(1, Math.floor(L / 16));
  const cand = s.open ?? [...Array(nSec).keys()];
  const sec = cand[Math.floor(rng() * cand.length)];
  const a = sec * 16, b = a + 16;
  shell(B, H, [a, b]);
  // 다른 칸의 현관문(닫힘, 그림만)
  for (let i = 0; i < nSec; i++) if (i !== sec) B.box(i * 16 + 7.3, -0.12, i * 16 + 8.7, 0.05, 0, 2.2, { mat: 'door', color: '#3b3a36', level: 0, door: 'closed' });
  const reach = Math.min(s.reach ?? 2, s.floors - 1);
  const su = a + 6.4, sv = TO;
  for (let k = 0; k <= reach; k++) {
    const Y = k * FH, h = FH;
    const lid = `${s.id}_${k}`;
    // 칸 양옆 벽(이웃 칸과 경계)
    B.wallV(a + T / 2, TO, D - TO, Y, h, [], T, { level: k });
    B.wallV(b - T / 2, TO, D - TO, Y, h, [], T, { level: k });
    // 이 층 호실: 왼쪽·오른쪽 중 하나만 열리는 경우가 많고, 가끔 둘 다 또는 하나도 없음
    const r = rng();
    const openL = r < 0.45 || r > 0.9, openR = (r >= 0.45 && r <= 0.9) || r > 0.95;
    const flats = [{ u0: a + T, u1: su, open: openL, door: su }, { u0: su + SW, u1: b - T, open: openR, door: su + SW }];
    // 현관 쪽 벽: 1층은 현관문, 위층은 계단참 창 + 열린 집 창
    const front = [], back = [];
    if (k === 0) front.push({ at: su + 1.6, w: 1.4, y0: 0, y1: 2.3 });
    else front.push({ at: su + 1.6, w: 1.2, y0: 1.0, y1: 2.2 });
    for (const f of flats) if (f.open) { const c = (f.u0 + f.u1) / 2; front.push({ at: c, w: 1.4, y0: 0.9, y1: 2.3 }); back.push({ at: c, w: 1.4, y0: 0.9, y1: 2.3 }); }
    B.wallU(TO / 2, a, b, Y, h, front, TO, { level: k, outer: true });
    B.wallU(D - TO / 2, a, b, Y, h, back, TO, { level: k, outer: true });
    // 계단실 양옆 벽(호실 문) + 뒤 벽
    for (const f of flats) {
      const ops = f.open ? [{ at: sv + 0.75, w: 1.0, y0: 0, y1: 2.1 }] : [];
      B.wallV(f.door, TO, D - TO, Y, h, ops, T, { level: k });
      if (!f.open) B.box(f.door + (f.door === su ? -0.18 : 0.13), sv + 0.25, f.door + (f.door === su ? -0.13 : 0.18), sv + 1.25, Y, Y + 2.1, { mat: 'door', color: '#5a3a24', level: k, door: 'closed' });
    }
    B.wallU(sv + SD, su, su + SW, Y, h, [], T, { level: k });
    // 열린 집: 방 둘(칸막이에 문), 상자
    const spots = [];
    for (const f of flats) {
      if (!f.open) continue;
      const c = (f.u0 + f.u1) / 2;
      B.wallU(D / 2, f.u0, f.u1, Y, h, [{ at: c, w: 0.9, y0: 0, y1: 2.1 }], T, { level: k });
      spots.push([f.u0 + 0.8, D / 2 - 1.0], [f.u1 - 0.8, D - 1.2], [f.u0 + 0.9, D - 1.2]);
    }
    B.loot(k, spots, Y);
    // 계단(막힌 층은 잔해)
    const nextId = `${s.id}_${k + 1}`;
    if (k < s.floors - 1) B.stairFlight(su, sv, Y, k, { blocked: k === reach, thisLayer: lid, nextLayer: k < reach ? nextId : null });
    // 위층 바닥판(계단이 이어지면 구멍)
    if (k + 1 <= reach + 1 && k + 1 < s.floors) B.slab(a, 0, b, D, (k + 1) * FH, k + 1 <= reach ? [su, sv + 1.5, su + SW, sv + SD] : null, { level: k + 1 });
    B.layer(lid, k, Y, B.rect(a, 0, b, D), k >= 1 ? [[su + SW / 2, sv + 2.4, su + SW, sv + SD]] : []);
    // 경비 자리: 계단참
    B.out._landing = B.out._landing || {};
    (B.out._landing[s.id] ||= []).push(B.guardSpot(k, su + 1.6, sv + 0.75, Y));
  }
  addGuards(B);
}

// ---------------------------------------------------------------- 중앙 타워
function tower(B) {
  const s = B.s, { L, D } = B.F, rng = B.rng;
  const H = s.floors * FH;
  shell(B, H, [0, L], { roof: false });
  const su = 6.4, sv = TO, reach = s.reach ?? 5, upper = s.lift?.[1] ?? reach + 1;
  const lobby = [su + SW, su + SW + 4]; // 엘리베이터 앞(u)
  const roofK = s.floors;
  for (let k = 0; k < s.floors; k++) {
    const Y = k * FH, h = FH;
    const inStairs = k <= reach || k >= upper;
    const lid = `${s.id}_${k}`;
    const high = k >= upper;
    const r = rng();
    const openL = high ? r < 0.85 : r < 0.5, openR = high ? r > 0.15 : r >= 0.5;
    const flats = [{ u0: TO, u1: su, open: openL, door: su, side: -1 }, { u0: lobby[1], u1: L - TO, open: openR, door: lobby[1], side: 1 }];
    if (!inStairs) {
      // 계단으로 못 가는 가운데 층(엘리베이터로도 안 섬): 바깥 벽과 바닥판만
      B.wallU(TO / 2, 0, L, Y, h, [], TO, { level: k, outer: true });
      B.wallU(D - TO / 2, 0, L, Y, h, [], TO, { level: k, outer: true });
      B.slab(0, 0, L, D, (k + 1) * FH, null, { level: k + 1 });
      continue;
    }
    const front = [], back = [];
    if (k === 0) front.push({ at: su + 1.6, w: 1.4, y0: 0, y1: 2.3 });
    else front.push({ at: su + 1.6, w: 1.2, y0: 1.0, y1: 2.2 });
    front.push({ at: (lobby[0] + lobby[1]) / 2, w: 1.4, y0: 0.9, y1: 2.3 });
    for (const f of flats) if (f.open) { const c = (f.u0 + f.u1) / 2; front.push({ at: c, w: 1.6, y0: 0.9, y1: 2.3 }); back.push({ at: c, w: 1.6, y0: 0.9, y1: 2.3 }); }
    B.wallU(TO / 2, 0, L, Y, h, front, TO, { level: k, outer: true });
    B.wallU(D - TO / 2, 0, L, Y, h, back, TO, { level: k, outer: true });
    // 왼쪽 집 벽(계단참 쪽 문), 계단실 오른쪽 벽(참 높이는 로비로 트임), 계단 뒤 벽
    B.wallV(su, TO, D - TO, Y, h, flats[0].open ? [{ at: sv + 0.75, w: 1.0, y0: 0, y1: 2.1 }] : [], T, { level: k });
    if (!flats[0].open) B.box(su - 0.18, sv + 0.25, su - 0.13, sv + 1.25, Y, Y + 2.1, { mat: 'door', color: '#5a3a24', level: k });
    B.wallV(su + SW, sv + 1.5, D - TO, Y, h, [], T, { level: k });
    B.wallU(sv + SD, su, su + SW, Y, h, [], T, { level: k });
    // 엘리베이터 승강로(v 3~6) 앞벽에 문, 로비 오른쪽 벽(오른쪽 집 문)
    const stop = (s.lift || []).includes(k);
    B.wallU(3, lobby[0], lobby[1], Y, h, stop ? [{ at: (lobby[0] + lobby[1]) / 2, w: 1.8, y0: 0, y1: 2.3 }] : [], T, { level: k });
    if (stop) {
      // 열린 엘리베이터 문 뒤 칸 바닥과 벽(실제로 타지는 않고, 상호작용으로 오르내린다)
      B.box(lobby[0], 3.1, lobby[1], 6, Y, Y + 0.05, { mat: 'metal', color: '#4a4d4c', level: k });
      const [ex, ez] = B.wp((lobby[0] + lobby[1]) / 2, 2.6);
      const stand = B.wp((lobby[0] + lobby[1]) / 2, 1.4);
      B.out.interactables.push({ id: `${s.id}_lift_${k}`, kind: 'lift', name: '엘리베이터', pos: [ex, Y, ez], size: [1.8, 2.3, 0.4], level: k, building: s.id, requires: 'power', holdSeconds: 2, noBox: true, stand });
    }
    B.wallU(6, lobby[0], lobby[1], Y, h, [], T, { level: k });
    B.wallV(lobby[1], TO, D - TO, Y, h, flats[1].open ? [{ at: sv + 0.75, w: 1.0, y0: 0, y1: 2.1 }] : [], T, { level: k });
    if (!flats[1].open) B.box(lobby[1] + 0.13, sv + 0.25, lobby[1] + 0.18, sv + 1.25, Y, Y + 2.1, { mat: 'door', color: '#5a3a24', level: k });
    B.wallV(lobby[0], 6, D - TO, Y, h, [], T, { level: k });
    const spots = [];
    for (const f of flats) {
      if (!f.open) continue;
      const c = (f.u0 + f.u1) / 2;
      B.wallU(D / 2, f.u0, f.u1, Y, h, [{ at: c, w: 0.9, y0: 0, y1: 2.1 }], T, { level: k });
      spots.push([f.u0 + 0.8, D / 2 - 1.0], [f.u1 - 0.8, D - 1.2], [f.u0 + 0.9, D - 1.2], [f.door === f.u0 ? f.u1 - 0.9 : f.u0 + 0.9, 1.4]); // 문 앞은 비워 둔다
    }
    B.loot(k, spots, Y);
    // 계단: reach 층은 바리케이드, 위층 구간(upper~맨 위)은 옥상까지 이어짐
    const nextId = k + 1 === roofK ? `${s.id}_roof` : `${s.id}_${k + 1}`;
    const goesUp = k < reach || (k >= upper && k < s.floors);
    B.stairFlight(su, sv, Y, k, { blocked: k === reach, thisLayer: lid, nextLayer: goesUp ? nextId : null });
    const nextOpen = k + 1 <= reach || k + 1 >= upper;
    B.slab(0, 0, L, D, (k + 1) * FH, goesUp ? [su, sv + 1.5, su + SW, sv + SD] : null, { level: k + 1, ...(k + 1 === roofK ? { roof: true } : {}) });
    B.layer(lid, k, Y, B.rect(0, 0, L, D), k >= 1 ? [[su + SW / 2, sv + 2.4, su + SW, sv + SD]] : []);
    if (!nextOpen && k + 1 < s.floors) { /* 가운데 층은 위에서 바닥판만 */ }
    (B.out._landing[s.id] ||= []).push(B.guardSpot(k, su + 1.6, sv + 0.75, Y));
    if (high) (B.out._landing[s.id + '_high'] ||= []).push(B.guardSpot(k, (lobby[0] + lobby[1]) / 2, 1.5, Y), B.guardSpot(k, su + 1.6, sv + 0.75, Y));
  }
  // 옥상: 계단 머리(펜트하우스) + 헬기장
  const Y = roofK * FH;
  const P = { level: roofK };
  B.wallV(su - 0.15, TO, sv + SD + 0.15, Y, 3, [{ at: sv + 0.75, w: 1.0, y0: 0, y1: 2.2 }], T, P);
  B.wallV(su + SW + 0.15, TO, sv + SD + 0.15, Y, 3, [], T, P);
  B.wallU(sv + SD + 0.15, su - 0.15, su + SW + 0.15, Y, 3, [], T, P);
  B.box(su - 0.3, 0, su + SW + 0.3, sv + SD + 0.3, Y + 3, Y + 3.3, { mat: 'concrete', color: '#77746c', level: roofK });
  B.layer(`${s.id}_roof`, roofK, Y, B.rect(0, 0, L, D), [[su, sv + 1.5, su + SW, sv + SD]]);
  const [hx, hz] = B.wp(L * 0.62, D * 0.62);
  B.out.roofs.push({ building: s.id, y: Y, pos: [hx, hz] });
  addGuards(B);
}

// ---------------------------------------------------------------- 복도식(학교·병원·호텔)
function corridor(B) {
  const s = B.s, { L, D } = B.F, rng = B.rng;
  const H = s.floors * FH;
  shell(B, H, [0, L], { ends: false });
  const cw = 2.6, c0 = D / 2 - cw / 2, c1 = D / 2 + cw / 2;
  const su = TO + 0.1, sv = c0;
  const RW = s.roomW || 6;
  const frontRooms = [], backRooms = [];
  for (let u = 0; u + RW <= L + 0.01; u += RW) frontRooms.push([u, Math.min(L, u + RW)]);
  if (frontRooms.length && L - frontRooms[frontRooms.length - 1][1] > 0.5) frontRooms[frontRooms.length - 1][1] = L;
  const bStart = su + SW + T / 2;
  for (let u = bStart; u + RW <= L + 0.01; u += RW) backRooms.push([u, Math.min(L, u + RW)]);
  if (backRooms.length && L - backRooms[backRooms.length - 1][1] > 0.5) backRooms[backRooms.length - 1][1] = L;
  const lobbyI = Math.floor(frontRooms.length / 2);
  for (let k = 0; k < s.floors; k++) {
    const Y = k * FH, h = FH;
    const lid = `${s.id}_${k}`;
    const fOpen = frontRooms.map((_, i) => (k === 0 && i === lobbyI) || rng() < (s.openFrac ?? 0.3));
    const bOpen = backRooms.map(() => rng() < (s.openFrac ?? 0.3));
    if (!fOpen.some(Boolean)) fOpen[Math.floor(rng() * fOpen.length)] = true;
    if (!bOpen.some(Boolean) && bOpen.length) bOpen[Math.floor(rng() * bOpen.length)] = true;
    const front = [], back = [];
    frontRooms.forEach(([u0, u1], i) => { if (fOpen[i]) { const c = (u0 + u1) / 2; front.push(k === 0 && i === lobbyI ? { at: c, w: 2.0, y0: 0, y1: 2.4 } : { at: c, w: 1.6, y0: 0.9, y1: 2.3 }); } });
    backRooms.forEach(([u0, u1], i) => { if (bOpen[i]) back.push({ at: (u0 + u1) / 2, w: 1.6, y0: 0.9, y1: 2.3 }); });
    B.wallU(TO / 2, 0, L, Y, h, front, TO, { level: k, outer: true });
    B.wallU(D - TO / 2, 0, L, Y, h, back, TO, { level: k, outer: true });
    B.wallV(TO / 2, 0, D, Y, h, [], TO, { level: k, outer: true });
    B.wallV(L - TO / 2, 0, D, Y, h, [k === 0 ? { at: D / 2, w: 1.8, y0: 0, y1: 2.4 } : { at: D / 2, w: 1.4, y0: 1.0, y1: 2.2 }], TO, { level: k, outer: true });
    // 복도 벽: 열린 방에 문
    B.wallU(c0, 0, L, Y, h, frontRooms.map(([u0, u1], i) => (fOpen[i] ? { at: (u0 + u1) / 2, w: 1.0, y0: 0, y1: 2.1 } : null)).filter(Boolean), T, { level: k });
    B.wallU(c1, su + SW, L, Y, h, backRooms.map(([u0, u1], i) => (bOpen[i] ? { at: (u0 + u1) / 2, w: 1.0, y0: 0, y1: 2.1 } : null)).filter(Boolean), T, { level: k });
    frontRooms.forEach(([u0, u1], i) => { if (i) B.wallV(u0, TO, c0, Y, h, [], T, { level: k }); if (!fOpen[i]) B.box((u0 + u1) / 2 - 0.5, c0 - 0.2, (u0 + u1) / 2 + 0.5, c0 - 0.15, Y, Y + 2.1, { mat: 'door', color: '#5a3a24', level: k }); });
    backRooms.forEach(([u0, u1], i) => { if (i) B.wallV(u0, c1, D - TO, Y, h, [], T, { level: k }); if (!bOpen[i]) B.box((u0 + u1) / 2 - 0.5, c1 + 0.15, (u0 + u1) / 2 + 0.5, c1 + 0.2, Y, Y + 2.1, { mat: 'door', color: '#5a3a24', level: k }); });
    // 계단실 벽: 오른쪽(u=su+SW)은 복도 쪽 참 높이 트임, 뒤 벽
    B.wallV(su + SW + T / 2, c1, sv + SD, Y, h, [], T, { level: k });
    B.wallU(sv + SD + T / 2, su, su + SW + T, Y, h, [], T, { level: k });
    const spots = [];
    frontRooms.forEach(([u0, u1], i) => { if (fOpen[i] && !(k === 0 && i === lobbyI)) spots.push([u0 + 1.0, 1.2], [u1 - 1.0, c0 - 1.0]); });
    backRooms.forEach(([u0, u1], i) => { if (bOpen[i]) spots.push([u0 + 1.0, D - 1.2], [u1 - 1.0, c1 + 1.0]); });
    B.loot(k, spots, Y);
    if (k < s.floors - 1) B.stairFlight(su, sv, Y, k, { thisLayer: lid, nextLayer: `${s.id}_${k + 1}` });
    if (k + 1 < s.floors) B.slab(0, 0, L, D, (k + 1) * FH, k + 1 < s.floors ? [su, sv + 1.5, su + SW, sv + SD] : null, { level: k + 1 });
    B.layer(lid, k, Y, B.rect(0, 0, L, D), k >= 1 ? [[su + SW / 2, sv + 2.4, su + SW, sv + SD]] : []);
    (B.out._landing[s.id] ||= []).push(B.guardSpot(k, L * 0.5, D / 2, Y), B.guardSpot(k, L * 0.8, D / 2, Y));
  }
  addGuards(B);
}

// ---------------------------------------------------------------- 광장 단 + 지하
function podium(B) {
  const s = B.s, { L, D } = B.F;
  const H = s.height ?? 4;
  const P0 = { level: 0, outer: true, noWin: true };
  // 바깥 벽: 차량 출입구(왼쪽 끝 벽), 사람 문(오른쪽 끝 벽)
  const ops = (side) => (s.doors || []).filter((d) => d.side === side).map((d) => ({ at: d.at, w: d.w, y0: 0, y1: d.h ?? 2.4 }));
  B.wallU(TO / 2, 0, L, 0, H, ops('front'), TO, { ...P0, mat: 'concrete', color: '#8c8478' });
  B.wallU(D - TO / 2, 0, L, 0, H, ops('back'), TO, { ...P0, mat: 'concrete', color: '#8c8478' });
  B.wallV(TO / 2, 0, D, 0, H, ops('start'), TO, { ...P0, mat: 'concrete', color: '#8c8478' });
  B.wallV(L - TO / 2, 0, D, 0, H, ops('end'), TO, { ...P0, mat: 'concrete', color: '#8c8478' });
  // 지붕 = 광장(걸을 수 있음). 광장 포장 색
  B.box(-0.2, -0.2, L + 0.2, D + 0.2, H - 0.35, H, { mat: 'paving', color: '#b3ad9f', level: 1, plaza: true });
  // 기둥
  for (let u = 8; u < L - 4; u += 9) for (let v = 8; v < D - 4; v += 9) B.box(u - 0.35, v - 0.35, u + 0.35, v + 0.35, 0, H - 0.35, { mat: 'concrete', color: '#7a776f', level: 0 });
  // B1 바닥(구덩이 위를 덮는다). 땅보다 살짝 높게
  const st = s.stairsDown; // 지역 [su, sv] (B2 → B1 계단실 모서리)
  B.slab(TO, TO, L - TO, D - TO, 0.05, st ? [st[0], st[1] + 1.5, st[0] + SW, st[1] + SD] : null, { level: 0, color: '#5e5c57' });
  // 광장 위 격자 + 땅과 잇는 계단
  B.layer(`${s.id}_top`, 1, H, B.rect(0, 0, L, D), []);
  B.layer(`${s.id}_0`, 0, 0.05, B.rect(0, 0, L, D), []);
  for (const g of s.steps || []) podiumSteps(B, g, H);
  // 광장 가장자리 난간(계단 머리는 트임)
  const R = { mat: 'metal', color: '#5c6266', level: 1 };
  const gaps = (side) => (s.steps || []).filter((g) => g.side === side).map((g) => [g.at - g.w / 2, g.at + g.w / 2]).sort((a, b) => a[0] - b[0]);
  const rail = (side, len, mk) => { let cur = 0; for (const [a, b] of [...gaps(side), [len, len]]) { if (a > cur) mk(cur, a); cur = b; } };
  rail('front', L, (a, b) => B.box(a, -0.2, b, 0.05, H, H + 1.0, R));
  rail('back', L, (a, b) => B.box(a, D - 0.05, b, D + 0.2, H, H + 1.0, R));
  rail('start', D, (a, b) => B.box(-0.2, a, 0.05, b, H, H + 1.0, R));
  rail('end', D, (a, b) => B.box(L - 0.05, a, L + 0.2, b, H, H + 1.0, R));
  // 변전소 방(B1)
  for (const w of s.walls || []) {
    if (w.u != null) B.wallV(w.u, w.a, w.b, 0.05, H - 0.4, (w.doors || []).map((d) => ({ at: d.at, w: d.w, y0: 0, y1: d.h ?? 2.2 })), T, { level: 0, mat: 'concrete', color: w.color || '#7f7b72' });
    else B.wallU(w.v, w.a, w.b, 0.05, H - 0.4, (w.doors || []).map((d) => ({ at: d.at, w: d.w, y0: 0, y1: d.h ?? 2.2 })), T, { level: 0, mat: 'concrete', color: w.color || '#7f7b72' });
  }
  // B2: 트랜짓 전용 구역(직접 출격으로는 못 들어감)
  if (s.b2) {
    const [u0, v0, u1, v1] = s.b2, Y = -2.95, P = { level: -1, mat: 'concrete', color: '#57554f' };
    B.box(u0 - 0.5, v0 - 0.5, u1 + 0.5, v1 + 3.2, Y - 0.35, Y, P);
    B.wallU(v0, u0, u1, Y, 2.65, [], TO, P); B.wallU(v1, u0, u1, Y, 2.65, s.b2Tunnel ? [{ at: s.b2Tunnel, w: 3.2, y0: 0, y1: 2.6 }] : [], TO, P);
    if (s.b2Tunnel) {
      // 배수 터널 입구: 2.4m 들어간 굴 + 깜깜한 끝
      const t = s.b2Tunnel, dk = { ...P, color: '#262622', mat: 'concrete' };
      B.wallV(t - 1.75, v1, v1 + 2.6, Y, 2.65, [], TO, dk); B.wallV(t + 1.75, v1, v1 + 2.6, Y, 2.65, [], TO, dk);
      B.wallU(v1 + 2.6, t - 1.9, t + 1.9, Y, 2.65, [], TO, { ...dk, color: '#0c0c0b' });
      const [mx, mz] = B.wp(t, v1 + 1.2);
      B.out.tunnelMouths.push({ id: s.id + '_drain', pos: [mx, Y, mz] });
    }
    B.wallV(u0, v0, v1, Y, 2.65, [], TO, P); B.wallV(u1, v0, v1, Y, 2.65, [], TO, P);
    if (st) {
      // B2 → B1 계단(계단실 벽으로 둘러싸고, B1 쪽 문은 안쪽에서만 열리는 철문)
      B.stairFlight(st[0], st[1], Y, -1, { thisLayer: `${s.id}_b2`, nextLayer: `${s.id}_0` });
      B.wallV(st[0] - T / 2, st[1], st[1] + SD, 0.05, H - 0.4, [], T, { level: 0, mat: 'concrete', color: '#6f6b63' });
      B.wallV(st[0] + SW + T / 2, st[1], st[1] + SD, 0.05, H - 0.4, [], T, { level: 0, mat: 'concrete', color: '#6f6b63' });
      B.wallU(st[1] + SD + T / 2, st[0], st[0] + SW, 0.05, H - 0.4, [], T, { level: 0, mat: 'concrete', color: '#6f6b63' });
      B.wallU(st[1] - T / 2, st[0] - T, st[0] + SW + T, 0.05, H - 0.4, [{ at: st[0] + SW / 2, w: 1.4, y0: 0, y1: 2.2 }], T, { level: 0, mat: 'concrete', color: '#6f6b63' });
      // 철문(상호작용으로 열면 사라짐)
      const [gx0, gz0, gx1, gz1] = B.rect(st[0] + SW / 2 - 0.72, st[1] - 0.22, st[0] + SW / 2 + 0.72, st[1] - 0.08);
      B.out.boxes.push({ min: [gx0, 0.05, gz0], max: [gx1, 2.25, gz1], mat: 'metal', color: '#4b4e4c', tag: 'gate', gate: s.id + '_gate', level: 0, visible: false });
      const [cx, cz] = B.wp(st[0] + SW / 2, st[1] - 0.15);
      const [ix, iz] = B.wp(st[0] + SW / 2, st[1] + 0.6); // 안쪽(계단참)
      B.out.interactables.push({ id: s.id + '_gate', kind: 'gate', name: '철문', pos: [cx, 0.05, cz], size: [1.4, 2.2, 0.14], inside: [ix, iz], insideR: 1.4, noBox: true, level: 0 });
      // B2 바닥은 땅보다 낮다: 구덩이
      const M = 5; // 땅 높이 격자(2m)가 구덩이 가장자리에서 기울어지므로 걸어 다니는 곳보다 넉넉히
      const pr = B.rect(Math.min(u0, st[0]) - M, Math.min(v0, st[1]) - M, Math.max(u1, st[0] + SW) + M, Math.max(v1 + (s.b2Tunnel ? 2.6 : 0), st[1] + SD) + M);
      B.out.pits.push({ x0: pr[0], z0: pr[1], x1: pr[2], z1: pr[3], depth: 3.3 });
      B.layer(`${s.id}_b2`, -1, Y, B.rect(u0, v0, u1, v1), [[st[0] + SW / 2, st[1] + 2.4, st[0] + SW, st[1] + SD]]);
      // B2 안의 계단 아래 공간도 격자에 들어가도록 계단실 쪽 사각형도 포함
      const lay = B.out.navLayers[B.out.navLayers.length - 1];
      const sr = B.rect(st[0], st[1], st[0] + SW, st[1] + SD);
      lay.rect = [Math.min(lay.rect[0], sr[0]), Math.min(lay.rect[1], sr[1]), Math.max(lay.rect[2], sr[2]), Math.max(lay.rect[3], sr[3])];
    }
  }
  B.out.darkZones.push({ name: `${s.name} 안`, min: [B.rect(0, 0, L, D)[0], B.rect(0, 0, L, D)[1]], max: [B.rect(0, 0, L, D)[2], B.rect(0, 0, L, D)[3]], maxY: H - 0.6 });
}
/** 광장 단 바깥 계단: { side:'front'|'back'|'start'|'end', at(중심), w } — 0.25m씩 */
function podiumSteps(B, g, H) {
  const { L, D } = B.F, n = Math.round(H / 0.25), tread = 0.45;
  const P = { mat: 'paving', color: '#a39d90', level: 0, stair: true };
  const run = n * tread;
  let bottom, top;
  for (let i = 1; i <= n; i++) {
    const y = i * 0.25;
    const d0 = run - i * tread, d1 = run - (i - 1) * tread; // 건물에서 떨어진 거리
    if (g.side === 'front') B.box(g.at - g.w / 2, -d1, g.at + g.w / 2, -d0, 0, y, P);
    if (g.side === 'back') B.box(g.at - g.w / 2, D + d0, g.at + g.w / 2, D + d1, 0, y, P);
    if (g.side === 'start') B.box(-d1, g.at - g.w / 2, -d0, g.at + g.w / 2, 0, y, P);
    if (g.side === 'end') B.box(L + d0, g.at - g.w / 2, L + d1, g.at + g.w / 2, 0, y, P);
  }
  const o = run + 0.8;
  if (g.side === 'front') { bottom = [g.at, -o]; top = [g.at, 1.2]; }
  if (g.side === 'back') { bottom = [g.at, D + o]; top = [g.at, D - 1.2]; }
  if (g.side === 'start') { bottom = [-o, g.at]; top = [1.2, g.at]; }
  if (g.side === 'end') { bottom = [L + o, g.at]; top = [L - 1.2, g.at]; }
  const mid = [(bottom[0] + top[0]) / 2, (bottom[1] + top[1]) / 2];
  B.out.navLinks.push({ a: 'ground', b: `${B.s.id}_top`, pa: B.wp(...bottom), pb: B.wp(...top), via: [B.wp(...mid)] });
  B.out.stairRects.push(B.rect(...(g.side === 'front' ? [g.at - g.w / 2, -run, g.at + g.w / 2, 0] : g.side === 'back' ? [g.at - g.w / 2, D, g.at + g.w / 2, D + run] : g.side === 'start' ? [-run, g.at - g.w / 2, 0, g.at + g.w / 2] : [L, g.at - g.w / 2, L + run, g.at + g.w / 2])));
}

function addGuards(B) {
  for (const g of B.s.guards || []) {
    const spots = B.out._landing[g.high ? B.s.id + '_high' : B.s.id] || [];
    const lv = g.levels;
    const pick = spots.filter((p) => !lv || lv.includes(Math.round(p[2] / FH)));
    if (!pick.length) continue;
    B.out.enemyGroups.push({ squad: g.squad, faction: g.faction, count: g.count, chance: g.chance, patrolRadius: g.patrolRadius ?? 5, spots: pick, name: B.s.name });
  }
}

const KINDS = { apartment, tower, corridor, podium };

/**
 * 맵의 structures 를 펼친다. 돌려주는 값은 맵에 합칠 조각들.
 * { boxes, containers, interactables, navLayers, navLinks, enemyGroups, pits, darkZones, footprints, roofs, stairRects }
 */
export function expandStructures(map, rng = Math.random) {
  const out = { boxes: [], containers: [], interactables: [], navLayers: [], navLinks: [], enemyGroups: [], pits: [], darkZones: [], footprints: [], roofs: [], stairRects: [], tunnelMouths: [], navDoors: [], decor: [], _landing: {} };
  for (const s of map.structures || []) {
    const fn = KINDS[s.kind];
    if (!fn) throw new Error(`structure kind ${s.kind}`);
    const B = new Builder(s, out, rng);
    fn(B);
    out.footprints.push({ id: s.id, name: s.name, x0: s.x0, z0: s.z0, x1: s.x1, z1: s.z1, h: s.kind === 'podium' ? (s.height ?? 4) : s.floors * FH, kind: s.kind });
  }
  delete out._landing;
  return out;
}

/** 맵 + 펼친 구조물 → 한 판에 쓸 맵(원본은 그대로) */
export function withStructures(map, rng = Math.random) {
  if (!map.structures?.length) return { ...map, footprints: [], roofs: [], navLayers: [], navLinks: [], navDoors: [], stairRects: [], tunnelMouths: [], decor: [] };
  const x = expandStructures(map, rng);
  const terrain = { ...(map.terrain || {}), pits: [...(map.terrain?.pits || []), ...x.pits] };
  return {
    ...map,
    terrain,
    boxes: [...(map.boxes || []), ...x.boxes],
    containers: [...map.containers, ...x.containers],
    interactables: [...(map.interactables || []), ...x.interactables],
    enemyGroups: [...(map.enemyGroups || []), ...x.enemyGroups],
    darkZones: [...(map.darkZones || []), ...x.darkZones],
    navLayers: x.navLayers, navLinks: x.navLinks, navDoors: x.navDoors, footprints: x.footprints, roofs: x.roofs, stairRects: x.stairRects, tunnelMouths: x.tunnelMouths, decor: x.decor,
  };
}
