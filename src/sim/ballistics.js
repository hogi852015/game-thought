// 탄도: 모든 탄은 투사체다. 탄약 데이터(초속·탄 무게·탄도계수)만으로 중력과 공기저항을 매 단계 적분한다.
// "권총이라 많이 떨어진다" 같은 규칙은 없다. 느리고 가볍고 뭉툭한 탄이면 저절로 많이 떨어지고 빨리 느려진다.
// 공기저항: G1 표준 탄의 항력계수 표(마하수별) ÷ 탄도계수(BC, lb/in²).
//   감속도 a = ρ·v²·π·Cd_G1(M) / (8 · BC · 703.07)   (703.07 = lb/in² → kg/m²)
import { AMMO, BAL } from '../core/data.js';

const B = BAL.ballistics;
export const GRAVITY = B.gravity;      // m/s²
const RHO = B.airDensity;              // kg/m³
const SOUND = B.speedOfSound;          // m/s
const LB_IN2 = 703.07;

// G1 항력계수 [마하수, Cd]
const G1 = [
  [0.0, 0.2629], [0.5, 0.2032], [0.7, 0.2165], [0.8, 0.2550], [0.9, 0.3415], [0.95, 0.4084],
  [1.0, 0.4805], [1.05, 0.5427], [1.1, 0.5883], [1.2, 0.6393], [1.3, 0.6589], [1.5, 0.6573],
  [1.75, 0.6265], [2.0, 0.5934], [2.5, 0.5397], [3.0, 0.5133], [4.0, 0.4800],
];
export function g1Cd(mach) {
  if (mach <= 0) return G1[0][1];
  for (let i = 1; i < G1.length; i++) {
    if (mach <= G1[i][0]) {
      const [m0, c0] = G1[i - 1], [m1, c1] = G1[i];
      return c0 + (c1 - c0) * ((mach - m0) / (m1 - m0));
    }
  }
  return G1[G1.length - 1][1];
}
/** 속도 v(m/s)에서 이 탄의 공기저항 감속도(m/s²) */
export function dragDecel(ammoId, v) {
  const a = AMMO[ammoId];
  return (RHO * v * v * Math.PI * g1Cd(v / SOUND)) / (8 * a.bc * LB_IN2);
}
/** 총구 속도: 탄약 초속 × 총열 배율(같은 9mm라도 긴 총열인 SMG가 더 빠르다) */
export function muzzleVelocity(ammoId, velMul = 1) { return AMMO[ammoId].velocity * velMul; }

/**
 * 투사체 한 단계. b = { pos:[x,y,z], vel:[x,y,z], ammoId }. 위치·속도를 바꾸고 이번 단계 이동 거리를 돌려준다.
 * 반-암시적 오일러: 속도를 먼저 갱신하고 그 속도로 움직인다(작은 dt에서 충분히 정확).
 */
export function stepBullet(b, dt) {
  const v = Math.hypot(b.vel[0], b.vel[1], b.vel[2]);
  const k = v > 0 ? dragDecel(b.ammoId, v) / v : 0;
  b.vel[0] -= b.vel[0] * k * dt;
  b.vel[1] -= (b.vel[1] * k + GRAVITY) * dt;
  b.vel[2] -= b.vel[2] * k * dt;
  b.pos[0] += b.vel[0] * dt; b.pos[1] += b.vel[1] * dt; b.pos[2] += b.vel[2] * dt;
  return Math.hypot(b.vel[0], b.vel[1], b.vel[2]) * dt;
}
export const STEP = B.step; // 적분 간격(초)

// ---------- 수평으로 쐈을 때의 표: 거리별 낙차·비행시간·남은 속도 ----------
const tables = new Map();
/** 수평 사격 표. rows[i] = 거리 i*dx m 에서 { y(낙차, 음수), t, v } */
export function flatTable(ammoId, velMul = 1) {
  const key = `${ammoId}|${velMul.toFixed(3)}`;
  if (tables.has(key)) return tables.get(key);
  const dx = B.tableStep, maxX = B.tableRange;
  const b = { ammoId, pos: [0, 0, 0], vel: [muzzleVelocity(ammoId, velMul), 0, 0] };
  const rows = [{ y: 0, t: 0, v: b.vel[0] }];
  let t = 0, prev = { x: 0, y: 0, t: 0, v: b.vel[0] };
  while (rows.length * dx <= maxX && t < 6) {
    stepBullet(b, STEP / 2); t += STEP / 2;
    const v = Math.hypot(b.vel[0], b.vel[1]);
    while (b.pos[0] >= rows.length * dx && rows.length * dx <= maxX) {
      const w = rows.length * dx;
      const f = (w - prev.x) / Math.max(1e-6, b.pos[0] - prev.x);
      rows.push({ y: prev.y + (b.pos[1] - prev.y) * f, t: prev.t + (t - prev.t) * f, v: prev.v + (v - prev.v) * f });
    }
    prev = { x: b.pos[0], y: b.pos[1], t, v };
    if (v < 40) break; // 거의 멈춘 탄
  }
  const out = { dx, rows };
  tables.set(key, out);
  return out;
}
function lookup(tab, dist) {
  const { dx, rows } = tab;
  const i = Math.min(rows.length - 2, Math.max(0, Math.floor(dist / dx)));
  const f = Math.min(1, (dist - i * dx) / dx);
  const a = rows[i], b = rows[i + 1];
  return { y: a.y + (b.y - a.y) * f, t: a.t + (b.t - a.t) * f, v: a.v + (b.v - a.v) * f };
}
/** 수평으로 쐈을 때 dist m 에서 얼마나 떨어졌나(m, 양수) */
export function dropAt(ammoId, dist, velMul = 1) { return -lookup(flatTable(ammoId, velMul), dist).y; }
export function flightTime(ammoId, dist, velMul = 1) { return lookup(flatTable(ammoId, velMul), dist).t; }
export function velocityAt(ammoId, dist, velMul = 1) { return lookup(flatTable(ammoId, velMul), dist).v; }

/**
 * 영점: 조준선(눈에서 똑바로)과 탄이 zero m 에서 다시 만나도록 총열을 얼마나 위로 드는가(라디안).
 * 작은 각이라 '수평 낙차 ÷ 거리'로 충분하고, 한 번 더 시뮬레이션해서 다듬는다.
 */
const zeroCache = new Map();
export function zeroAngle(ammoId, zero, velMul = 1) {
  if (!zero) return 0;
  const key = `${ammoId}|${velMul.toFixed(3)}|${zero}`;
  if (zeroCache.has(key)) return zeroCache.get(key);
  let ang = Math.atan2(dropAt(ammoId, zero, velMul), zero);
  for (let it = 0; it < 3; it++) {
    const y = heightAt(ammoId, ang, zero, velMul);
    ang -= Math.atan2(y, zero);
  }
  zeroCache.set(key, ang);
  return ang;
}
/** 위로 ang 라디안 들어 쐈을 때 수평 거리 x 에서의 높이(m) */
export function heightAt(ammoId, ang, x, velMul = 1) {
  const v0 = muzzleVelocity(ammoId, velMul);
  const b = { ammoId, pos: [0, 0, 0], vel: [v0 * Math.cos(ang), v0 * Math.sin(ang), 0] };
  let prev = [0, 0];
  for (let i = 0; i < 20000 && b.pos[0] < x; i++) { prev = [b.pos[0], b.pos[1]]; stepBullet(b, STEP / 2); }
  const f = (x - prev[0]) / Math.max(1e-6, b.pos[0] - prev[0]);
  return prev[1] + (b.pos[1] - prev[1]) * f;
}
/** 영점 zero 로 맞춘 총을 조준선 그대로 쐈을 때 dist m 에서 조준점보다 얼마나 위(+)/아래(-)에 맞나(m) */
export function pointOfImpact(ammoId, zero, dist, velMul = 1) {
  return heightAt(ammoId, zeroAngle(ammoId, zero, velMul), dist, velMul);
}

/** 맞은 순간의 위력: 남은 속도 ÷ 탄약 기준 초속. 피해와 관통력에 곱한다 */
export function speedFactor(ammoId, speed) {
  const a = AMMO[ammoId];
  return Math.max(B.minSpeedFactor, Math.min(B.maxSpeedFactor, speed / a.velocity));
}
