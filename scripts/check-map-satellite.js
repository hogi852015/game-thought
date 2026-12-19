// 위성도시 맵 검사: 여러 층 건물을 판마다 다르게 펼쳐 보고(시드 여러 개)
//  - 스폰에서 조건 없는 탈출구·상자·적 자리까지 (층을 건너서라도) 갈 수 있는지
//  - 타워 위층·옥상 헬기장은 엘리베이터(7층) 쪽에서만, B2 는 철문을 열어야만 이어지는지
//  - 땅 더미가 건물·도로·스폰을 덮지 않는지
//  - 실제로 걸어서(충돌 처리 그대로) 계단을 오르내릴 수 있는지
// npm run check-map
import base from '../src/data/map_satellite.json' with { type: 'json' };
import { allBoxes, coverBoxes, CONTAINER_SIZES } from '../src/raid/mapgeom.js';
import { Terrain } from '../src/raid/terrain.js';
import { CollisionWorld } from '../src/raid/collision.js';
import { MultiNav } from '../src/raid/multinav.js';
import { rollLayout, allEnemySpots } from '../src/sim/layout.js';

let fail = 0;
const ok = (c, msg) => { console.log(`${c ? '통과' : '실패'}  ${msg}`); if (!c) fail++; return c; };
const SEEDS = (process.argv[2] || '1,2,3').split(',').map(Number);

// ---- 땅: 더미가 평평해야 하는 곳을 덮지 않음(구덩이는 B2 라 빼고 본다) ----
{
  const terrain = new Terrain({ ...base, terrain: { ...base.terrain, pits: [] } });
  const err = [];
  const flat = (what, x0, z0, x1, z1) => { const [, hi] = terrain.rangeIn(x0, z0, x1, z1); if (hi > 0.05) err.push(`${what} (${x0.toFixed(0)},${z0.toFixed(0)}) ${hi.toFixed(2)}m`); };
  for (const b of base.buildings) flat(`건물 ${b.name}`, b.x0 - 1.5, b.z0 - 1.5, b.x1 + 1.5, b.z1 + 1.5);
  for (const s of base.structures) flat(`건물 ${s.name}`, s.x0 - 2, s.z0 - 2, s.x1 + 2, s.z1 + 2);
  for (const [x0, z0, x1, z1] of base.roads) flat('도로', x0, z0, x1, z1);
  for (const b of base.boxes) flat(`상자 ${b.name || b.mat}`, b.min[0] - 0.5, b.min[2] - 0.5, b.max[0] + 0.5, b.max[2] + 0.5);
  for (const c of base.containers) flat(`파밍 ${c.type}`, c.pos[0] - 1.2, c.pos[2] - 1.2, c.pos[0] + 1.2, c.pos[2] + 1.2);
  for (const e of base.extracts) if (e.y == null) flat(`탈출구 ${e.name}`, e.pos[0] - e.radius, e.pos[1] - e.radius, e.pos[0] + e.radius, e.pos[1] + e.radius);
  for (const s of base.playerSpawns) flat('스폰', s.pos[0] - 3, s.pos[1] - 3, s.pos[0] + 3, s.pos[1] + 3);
  ok(!err.length, `더미가 건물·도로·상자·스폰을 덮지 않음${err.length ? '\n      ' + err.join('\n      ') : ''}`);
  // 엄폐물(울타리·담·제단)이 길·건물을 막지 않음
  const cerr = [];
  const ov = (a0, a1, b0, b1, m = 0) => a0[0] < b1[0] + m && a1[0] > b0[0] - m && a0[2] < b1[2] + m && a1[2] > b0[2] - m;
  for (const cb of coverBoxes(base, terrain)) {
    const at = `엄폐물 ${cb.mat} (${cb.min[0].toFixed(0)},${cb.min[2].toFixed(0)})`;
    for (const [x0, z0, x1, z1] of base.roads) if (ov(cb.min, cb.max, [x0, 0, z0], [x1, 0, z1])) cerr.push(`${at} 도로 위`);
    for (const s of base.structures) if (ov(cb.min, cb.max, [s.x0, 0, s.z0], [s.x1, 0, s.z1], 1)) cerr.push(`${at} ${s.name}에 붙음`);
    for (const s of base.playerSpawns) if (ov(cb.min, cb.max, [s.pos[0] - 4, 0, s.pos[1] - 4], [s.pos[0] + 4, 0, s.pos[1] + 4])) cerr.push(`${at} 스폰 옆`);
  }
  ok(!cerr.length, `엄폐물이 길·건물·스폰을 막지 않음${cerr.length ? '\n      ' + cerr.join('\n      ') : ''}`);
}

function setup(seed) {
  let s = seed * 7919 + 13;
  const rng = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const map = rollLayout(base, rng);
  const terrain = new Terrain(map);
  const boxes = allBoxes(map, terrain);
  for (const b of boxes) if (b.move === undefined) b.move = true;
  const col = new CollisionWorld(boxes, map.bounds, terrain);
  const nav = new MultiNav(map, terrain);
  nav.build(boxes);
  return { map, terrain, boxes, col, nav };
}

for (const seed of SEEDS) {
  const t0 = Date.now();
  const { map, boxes, col, nav } = setup(seed);
  console.log(`\n--- 시드 ${seed}: 상자 ${boxes.length}개, 층 격자 ${nav.layers.length - 1}개, 계단·문 연결 ${nav.links.length}개 (${Date.now() - t0}ms)`);
  const P = (x, z, y = 0) => [x, y, z];
  const spawns = map.playerSpawns.map((s) => P(s.pos[0], s.pos[1]));
  const fromSpawn = (p) => spawns.some((s) => nav.connected(s, p));
  const lift6 = map.interactables.find((i) => i.kind === 'lift' && i.level === 6);
  const upper = lift6 && P(lift6.stand[0], lift6.stand[1], lift6.pos[1]);
  const lift0 = map.interactables.find((i) => i.kind === 'lift' && i.level === 0);
  ok(lift0 && fromSpawn(P(lift0.stand[0], lift0.stand[1], 0)), '타워 1층 엘리베이터 앞에 갈 수 있음');
  ok(upper && !fromSpawn(upper), '타워 7층은 계단으로 못 감(6층 바리케이드)');
  const roof = map.roofs[0];
  ok(nav.connected(upper, P(roof.pos[0], roof.pos[1], roof.y)), '7층 엘리베이터 앞 → 옥상 헬기장 계단으로 감');
  const sub = map.interactables.find((i) => i.kind === 'substation');
  ok(fromSpawn(P(sub.pos[0], sub.pos[2] + 1.3, 0.05)), '광장 지하 변전소 배전반에 갈 수 있음');

  for (const e of map.extracts) {
    if (e.y != null) continue;
    ok(spawns.some((s) => nav.connected(s, P(e.pos[0], e.pos[1]))), `탈출구 ${e.name}: 스폰에서 닿음`);
  }
  // B2: 철문 닫힘 → 못 나감, 철문 열면 이어짐
  const arr = map.transitArrivals.b2_drain, a3 = P(arr.pos[0], arr.pos[1], arr.y);
  ok(!fromSpawn(a3), 'B2(트랜짓 전용)는 직접 출격으로 못 들어감');
  const tr = map.interactables.find((i) => i.kind === 'transit');
  ok(nav.connected(a3, P(tr.pos[0], tr.pos[2] - 2.4, tr.pos[1])), 'B2 도착 자리 → 배수 터널 입구');

  let badC = 0;
  for (const c of map.containers) {
    const p = P(c.pos[0], c.pos[2], c.pos[1] || 0);
    const r = fromSpawn(p) || (c.building === 'tower' && c.level >= 6 && nav.connected(upper, p));
    if (!r) { badC++; if (badC < 6) console.log(`      상자 ${c.type} ${c.building || ''} L${c.level ?? 0} (${c.pos.map((v) => +v.toFixed(1))}) 에 갈 수 없음`); }
  }
  ok(!badC, `파밍 상자 ${map.containers.length}개 모두 갈 수 있음${badC ? ` (${badC}개 실패)` : ''}`);
  let badE = 0;
  for (const e of allEnemySpots(map)) {
    const p = P(e.pos[0], e.pos[1], e.pos[2] ?? 0);
    const r = nav.walkableAt(...p) && (fromSpawn(p) || (upper && nav.connected(upper, p)));
    if (!r) { badE++; if (badE < 6) console.log(`      적 자리 ${e.faction} (${e.pos}) 에 설 수 없거나 갈 수 없음`); }
    if (!e.pos[2]) for (const s of map.playerSpawns) if (Math.hypot(e.pos[0] - s.pos[0], e.pos[1] - s.pos[1]) < 70) { badE++; console.log(`      적 자리 (${e.pos}) 가 스폰 70m 안`); }
  }
  ok(!badE, `적 후보 자리 모두 설 수 있고 갈 수 있음${badE ? ` (${badE}개 실패)` : ''}`);
  // 분대 순찰 경로(PMC): 지점마다 땅에 설 수 있고 스폰에서 닿아야 한다
  for (const g of (map.enemyGroups || []).filter((g) => g.route)) {
    const bad = g.route.filter(([x, z]) => { const p = P(x, z, 0); return !(nav.walkableAt(...p) && fromSpawn(p)); });
    ok(!bad.length, `${g.name}: 경로 ${g.route.length}지점 모두 걸어갈 수 있음${bad.length ? ' — 실패: ' + bad.map((b) => `(${b})`).join(' ') : ''}`);
  }

  // 철문 열기
  for (const b of boxes) if (b.gate) b.disabled = true;
  nav.build(boxes);
  ok(spawns.some((s) => nav.connected(a3, s)), '철문을 열면 B2 → B1 → 밖으로 이어짐');

  // 실제로 걷기: 층마다 계단 입구까지 (충돌 처리 그대로)
  if (seed === SEEDS[0]) {
    const walk = (from, to) => {
      const path = nav.findPath3(from, to, { maxExpand: 300000 });
      if (!path) return 'no-path';
      const pos = [...from], vel = [0, 0, 0], st = { onGround: true };
      let i = 1, t = 0;
      while (i < path.length && t < 400) {
        const wp = path[i], dx = wp[0] - pos[0], dz = wp[1] - pos[2], d = Math.hypot(dx, dz);
        if (d < 0.5) { i++; continue; }
        vel[0] = (dx / d) * 3; vel[2] = (dz / d) * 3; vel[1] -= 18 * 0.05;
        col.moveCharacter(pos, vel, 0.05, 0.35, 1.75, 0.45, st); t += 0.05;
      }
      return i >= path.length && Math.abs(pos[1] - to[1]) < 0.6 ? 'ok' : `stuck at ${pos.map((v) => v.toFixed(1))} (${i}/${path.length})`;
    };
    const bad = [];
    let n = 0;
    for (const L of map.navLayers) {
      const lk = map.navLinks.find((k) => k.b === L.id);
      if (!lk || L.id.endsWith('_b2')) continue;
      const tgt = P(lk.pb[0], lk.pb[1], L.y);
      const start = L.building === 'tower' && L.level >= 6 ? upper : nearestSpawn(spawns, tgt);
      if (!nav.connected(start, tgt)) continue;
      n++;
      const r = walk(start, tgt);
      if (r !== 'ok') bad.push(`${L.id}: ${r}`);
    }
    ok(!bad.length, `걸어서 층 ${n}개 모두 올라감${bad.length ? '\n      ' + bad.join('\n      ') : ''}`);
    const r = walk(a3, nearestSpawn(spawns, a3));
    ok(r === 'ok', `B2 에서 걸어서 밖으로 나감 (${r})`);
  }
}
function nearestSpawn(spawns, p) { return [...spawns].sort((a, b) => Math.hypot(a[0] - p[0], a[2] - p[2]) - Math.hypot(b[0] - p[0], b[2] - p[2]))[0]; }
void CONTAINER_SIZES;
console.log(fail ? `\n${fail}개 실패` : '\n모두 통과');
process.exit(fail ? 1 : 0);
