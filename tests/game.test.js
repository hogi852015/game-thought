// npm test — 기획서의 '검증' 항목을 자동으로 확인한다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulateAutoFire } from '../src/raid/weapons.js';
import { penetrationChance, resolveHit, falloffMul } from '../src/sim/combat.js';
import { Body } from '../src/sim/body.js';
import { makeGrid, newItem, canPlace, place, findSpot, autoInsert, magLevelText, secureAccepts, weightOf } from '../src/sim/inventory.js';
import { NavGrid } from '../src/raid/navgrid.js';
import { CollisionWorld } from '../src/raid/collision.js';
import { allBoxes } from '../src/raid/mapgeom.js';
import { WEAPONS, MAPS } from '../src/core/data.js';
import { shotsToKill } from '../scripts/ttk-table.js';

test('연사 속도는 프레임과 무관하다 (30·60·144fps, 10초)', () => {
  for (const [id, w] of Object.entries(WEAPONS)) {
    const want = (w.rpm / 60) * 10;
    for (const fps of [30, 60, 144]) {
      const n = simulateAutoFire(w.rpm, fps, 10);
      assert.ok(Math.abs(n - want) <= 1, `${id} ${fps}fps: ${n}발, 기대 ${want}`);
    }
  }
});

test('관통 확률 공식: AK PS(35) vs 4등급(40) = 25%, BP(50) = 95% 상한', () => {
  assert.equal(penetrationChance(35, 40), 0.25);
  assert.equal(penetrationChance(50, 40), 0.95);
  assert.equal(penetrationChance(5, 60), 0.05);
});

test('맨몸 몸통은 소총 2발, 머리는 1발', () => {
  assert.equal(shotsToKill('ammo_762_ps', null, 'thorax'), 2);
  assert.equal(shotsToKill('ammo_762_ps', null, 'head'), 1);
});

test('4등급 조끼: 철갑탄이 일반탄보다 빨리 끝낸다', () => {
  const ps = shotsToKill('ammo_762_ps', 'vest_c4', 'thorax');
  const bp = shotsToKill('ammo_762_bp', 'vest_c4', 'thorax');
  assert.ok(ps > 3 && ps < 5, `PS ${ps}`);
  assert.ok(bp < 2.3, `BP ${bp}`);
});

test('막힌 탄은 25%만 들어가고 방어구 내구도를 더 깎는다', () => {
  const armor = newItem('vest_c5');
  const r = resolveHit({ ammoId: 'ammo_9_fmj', part: 'thorax', armorInst: armor, rng: () => 0.99 });
  assert.equal(r.blocked, true);
  assert.equal(r.damage, 50 * 0.25);
  assert.ok(armor.dur < 70);
});

test('거리 감쇠 보간', () => {
  assert.equal(falloffMul([[10, 1], [20, 0.5]], 5), 1);
  assert.equal(falloffMul([[10, 1], [20, 0.5]], 15), 0.75);
  assert.equal(falloffMul([[10, 1], [20, 0.5]], 99), 0.5);
});

test('파괴된 팔에 들어온 피해는 0.7배로 다른 부위에 나뉜다', () => {
  const b = new Body();
  b.applyDamage('armL', 60);
  assert.equal(b.hp.armL, 0);
  const before = b.total();
  b.applyDamage('armL', 50);
  assert.ok(Math.abs(before - b.total() - 35) < 1e-6);
  assert.equal(b.dead, false);
  b.applyDamage('head', 40);
  assert.equal(b.dead, true);
});

test('출혈은 초당 0.8씩 깎는다', () => {
  const b = new Body(); b.addBleed('legL'); b.update(10);
  assert.ok(Math.abs(b.hp.legL - (65 - 8)) < 1e-6);
});

test('격자: 겹침 금지, 회전해서 자리 찾기', () => {
  const g = makeGrid(4, 2);
  const ak = newItem('rifle_ak762'); // 4×2
  assert.ok(canPlace(g, ak, 0, 0));
  place(g, ak, 0, 0);
  assert.equal(canPlace(g, newItem('bandage'), 1, 1), false);
  const g2 = makeGrid(2, 4);
  const s = findSpot(g2, newItem('rifle_ak762'));
  assert.deepEqual([s.x, s.y, s.rot], [0, 0, true]);
});

test('탄은 같은 종류끼리 먼저 합친다', () => {
  const g = makeGrid(2, 1);
  autoInsert([g], newItem('ammo_9_fmj', { count: 30 }));
  autoInsert([g], newItem('ammo_9_fmj', { count: 30 }));
  assert.equal(g.items.length, 2);
  assert.equal(g.items[0].count, 50);
  assert.equal(g.items[1].count, 10);
});

test('탄창 대략 표시와 무게', () => {
  assert.equal(magLevelText(30, 30), '가득');
  assert.equal(magLevelText(25, 30), '거의 가득');
  assert.equal(magLevelText(15, 30), '절반 정도');
  assert.equal(magLevelText(3, 30), '얼마 안 남음');
  assert.equal(magLevelText(0, 30), '비었음');
  const m = newItem('mag_ak30', { rounds: Array(30).fill('ammo_762_ps') });
  assert.ok(weightOf(m) > weightOf(newItem('mag_ak30')));
});

test('보안 컨테이너에는 총·방어구를 넣을 수 없다', () => {
  assert.equal(secureAccepts(newItem('rifle_ak762')), false);
  assert.equal(secureAccepts(newItem('vest_c4')), false);
  assert.equal(secureAccepts(newItem('gpu')), true);
});

test('A*: 무작위 격자 50개에서 A* 비용이 다익스트라(h=0)와 같다', () => {
  let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 50; k++) {
    const nav = new NavGrid([0, 30], 1);
    for (let i = 0; i < nav.blocked.length; i++) nav.blocked[i] = rnd() < 0.25 ? 1 : 0;
    nav.blocked[0] = 0; nav.blocked[nav.blocked.length - 1] = 0;
    nav.labelRegions();
    const a = costOf(nav, nav.findPath(0.5, 0.5, 29.5, 29.5, { useCost: false }));
    const d = dijkstra(nav);
    if (a == null) { assert.equal(d, Infinity); continue; }
    assert.ok(Math.abs(a - d) < 1e-3 || a <= d + 1e-3, `A* ${a} vs 다익스트라 ${d}`);
  }
});

test('맵: 사람이 서 있는 높이에서 벽은 총알을 막고, 강 경계는 막지 않는다', () => {
  const map = MAPS.riverside;
  const col = new CollisionWorld(allBoxes(map), map.bounds);
  // 발전소 본관 서쪽 벽을 관통하지 않는다
  assert.ok(col.raycast([-200, 1.5, 10], [1, 0, 0], 40));
  // 강 위로 쏘면 강 경계(이동만 막음)는 통과
  const hit = col.raycast([110, 1.5, -60], [1, 0, 0], 60);
  assert.ok(!hit || hit.t > 50);
  // 벽 1m 앞에서 쏜 총알은 벽에 맞는다(자기 몸 안에서 시작해도)
  const h2 = col.raycast([-181, 1.5, 10], [1, 0, 0], 5);
  assert.ok(h2 && h2.t < 1.2);
});

// 경로 비용(대각선 √2)과 기준 다익스트라
function costOf(nav, path) {
  if (!path) return null;
  // 매끈하게 줄인 경로는 직선 길이 합이 칸 경로 비용 이하
  let c = 0; for (let i = 1; i < path.length; i++) c += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
  return c;
}
function dijkstra(nav) {
  const n = nav.n, dist = new Float64Array(n * n).fill(Infinity);
  dist[0] = 0; const done = new Uint8Array(n * n);
  for (;;) {
    let u = -1, best = Infinity;
    for (let i = 0; i < n * n; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
    if (u < 0) break; done[u] = 1;
    const cx = u % n, cz = (u / n) | 0;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dz) continue;
      const x = cx + dx, z = cz + dz;
      if (!nav.walkable(x, z) || (dx && dz && (!nav.walkable(cx + dx, cz) || !nav.walkable(cx, cz + dz)))) continue;
      const v = z * n + x, w = dist[u] + (dx && dz ? Math.SQRT2 : 1);
      if (w < dist[v]) dist[v] = w;
    }
  }
  return dist[n * n - 1];
}

test('지형: 능선 너머는 안 보이고, 능선 위에 올라서면 보인다', async () => {
  const { Terrain } = await import('../src/raid/terrain.js');
  const map = { bounds: [-50, 50], terrain: { hills: [{ a: [0, -40], b: [0, 40], h: 5, r: 15, top: 2 }] } };
  const t = new Terrain(map);
  const col = new CollisionWorld([], map.bounds, t);
  assert.equal(t.height(30, 0), 0);
  assert.ok(Math.abs(t.height(0, 0) - 5) < 0.7);
  // 양쪽 평지에 선 두 사람(눈높이 1.6)은 서로 못 본다
  assert.equal(col.lineClear([-25, 1.6, 0], [25, 1.6, 0]), false);
  // 능선 꼭대기에서는 내려다보인다
  assert.equal(col.lineClear([0, t.height(0, 0) + 1.6, 0], [25, 1.6, 0]), true);
  // 총알도 언덕에 맞는다
  const hit = col.raycast([-25, 1.6, 0], [1, 0, 0], 60);
  assert.ok(hit && hit.box.terrain && hit.t < 25);
});

test('지형: 걸어서 언덕을 오르내린다', async () => {
  const { Terrain } = await import('../src/raid/terrain.js');
  const map = { bounds: [-50, 50], terrain: { hills: [{ a: [0, -40], b: [0, 40], h: 5, r: 15, top: 2 }] } };
  const t = new Terrain(map);
  const col = new CollisionWorld([], map.bounds, t);
  const pos = [-25, 0, 0], vel = [0, 0, 0], st = { onGround: true };
  let maxY = 0;
  for (let i = 0; i < 60 * 12; i++) {
    vel[0] = 4; vel[1] -= 9.8 / 60;
    col.moveCharacter(pos, vel, 1 / 60, 0.35, 1.75, 0.45, st);
    maxY = Math.max(maxY, pos[1]);
    assert.ok(pos[1] >= t.height(pos[0], pos[2]) - 0.01, '땅속으로 빠지지 않음');
  }
  assert.ok(pos[0] > 20, `반대편까지 감 (x=${pos[0].toFixed(1)})`);
  assert.ok(maxY > 4.3, `꼭대기를 넘음 (최고 ${maxY.toFixed(2)})`);
  assert.ok(Math.abs(pos[1]) < 0.05, '내려온 뒤 평지');
});

test('맵: 언덕·엄폐물이 길을 막지 않고 시야를 줄인다', async () => {
  const { Terrain } = await import('../src/raid/terrain.js');
  const map = MAPS.riverside;
  const t = new Terrain(map);
  assert.ok(t.maxH > 4 && t.maxH < 10);
  for (const b of map.buildings) assert.ok(t.rangeIn(b.x0, b.z0, b.x1, b.z1)[1] < 0.05, `${b.name} 위에 언덕`);
  // 마을에서 냉각탑 입구 쪽은 능선에 가린다
  const col = new CollisionWorld(allBoxes(map, t), map.bounds, t);
  assert.equal(col.lineClear([-110, 1.6, -150], [0, 1.6, -100]), false);
});
