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

// ---------- 연결 퀘스트 · 사망 체력 · 두 번째 캐릭터 ----------
import { QUESTS, TRADERS, ITEMS, BAL } from '../src/core/data.js';
import { notifyQuests, acceptQuest, questState, activeVisitSpots } from '../src/sim/quests.js';
import { traderLevel } from '../src/core/profile.js';
import { rollScavKit, healthAfterDeath, moveLoadoutToStash, scavCooldownLeft, startScavCooldown } from '../src/sim/scav.js';

test('상인마다 퀘스트 5~6개가 한 줄로 이어지고, 다 끝내야 신뢰 레벨 3', () => {
  for (const tid of Object.keys(TRADERS.traders)) {
    const chain = QUESTS.filter((q) => q.trader === tid);
    assert.ok(chain.length >= 5 && chain.length <= 6, tid);
    chain.forEach((q, i) => assert.deepEqual(q.requires, i ? [chain[i - 1].id] : [], q.id));
    const profile = { rep: {}, quests: {} };
    chain.forEach((q, i) => {
      profile.rep[tid] = (profile.rep[tid] || 0) + q.rewards.rep;
      const lv = traderLevel(profile, tid, TRADERS.levels);
      assert.equal(lv, i === chain.length - 1 ? 3 : 2, `${q.id} 뒤 레벨 ${lv}`);
    });
  }
});

test('퀘스트 데이터: 아이템·장소·팩션이 실제로 있다', () => {
  const spots = new Set(MAPS.riverside.questSpots.map((s) => s.id));
  for (const q of QUESTS) for (const o of q.objectives) {
    if (o.type === 'handover') assert.ok(ITEMS[o.item], `${q.id} ${o.item}`);
    if (o.type === 'visit') assert.ok(spots.has(o.spot), `${q.id} ${o.spot}`);
    if (o.type === 'kill') assert.ok(['bandit', 'cleaner', 'monster', 'any'].includes(o.faction), q.id);
    if (o.weapon) assert.ok(WEAPONS[o.weapon], `${q.id} ${o.weapon}`);
  }
});

test('처치·장소 목표는 맞는 팩션·장소에서만 오른다', () => {
  const p = { quests: { q_first_raid: { status: 'done' } } };
  acceptQuest(p, 'q_n_bandits');
  notifyQuests(p, 'kill', 'cleaner');
  assert.equal(p.quests.q_n_bandits.progress[0], 0);
  notifyQuests(p, 'kill', 'bandit');
  assert.equal(p.quests.q_n_bandits.progress[0], 1);
  p.quests.q_doctor_meds = { status: 'done' };
  p.quests.q_d_records = { status: 'done' };
  assert.equal(questState(p, QUESTS.find((q) => q.id === 'q_d_ford')), 'available');
  acceptQuest(p, 'q_d_ford');
  assert.ok(activeVisitSpots(p).has('ford_geiger'));
  notifyQuests(p, 'visit', 'lab');
  assert.equal(p.quests.q_d_ford.progress[0], 0);
  notifyQuests(p, 'visit', 'ford_geiger');
  assert.equal(p.quests.q_d_ford.progress[0], 1);
  assert.ok(!activeVisitSpots(p).has('ford_geiger'));
});

test('죽으면 모든 부위 30%, 파괴된 팔다리는 1', () => {
  const b = new Body();
  b.applyDamage('armL', 999); b.applyDamage('thorax', 999);
  const h = healthAfterDeath(b);
  assert.equal(h.hp.armL, 1);
  assert.equal(h.hp.thorax, Math.round(85 * BAL.death.hpFrac));
  assert.equal(h.hp.head, Math.round(35 * BAL.death.hpFrac));
});

test('두 번째 캐릭터 장비: 권총 또는 샷건, 방어구 없음, 소형 배낭, 보안 컨테이너 없음', () => {
  for (let i = 0; i < 200; i++) {
    const lo = rollScavKit();
    const gun = lo.equip.primary || lo.equip.secondary;
    assert.ok(['pistol_pm9', 'shotgun_p12'].includes(gun.id));
    assert.ok(!lo.equip.armor && !lo.equip.helmet && !lo.equip.rig);
    assert.equal(lo.equip.backpack.id, 'bp_small');
    assert.ok(lo.noSecure && lo.secure.w === 0);
    if (gun.id === 'pistol_pm9') {
      const spare = lo.pockets.flatMap((g) => g.items).filter((o) => o.id === 'mag_pm9').length;
      assert.ok(gun.mag && spare <= 1, '탄창 1~2개');
    } else assert.ok(gun.chamber);
  }
});

test('두 번째 캐릭터 쿨타임 15분, 살아 나오면 가진 것 전부 창고로', () => {
  const p = {};
  assert.equal(scavCooldownLeft(p, 1000), 0);
  startScavCooldown(p, 1000);
  assert.equal(scavCooldownLeft(p, 1000), 15 * 60 * 1000);
  assert.equal(scavCooldownLeft(p, 1000 + 15 * 60 * 1000), 0);
  const lo = rollScavKit();
  autoInsert(lo.equip.backpack.grids, newItem('gpu'));
  const stash = makeGrid(10, 40);
  assert.equal(moveLoadoutToStash(lo, stash), 0);
  const ids = stash.items.map((o) => o.id);
  assert.ok(ids.includes('gpu') && ids.includes('bp_small'));
});

// ---------- B 묶음: 배치 변동, 조준 흔들림, 숨참기 ----------
import { rollEnemies, rollContainers, allEnemySpots } from '../src/sim/layout.js';
import { swayAmplitude, Breath } from '../src/sim/aim.js';
import { BAL as BAL_B } from '../src/core/data.js';

test('배치 변동: 분대는 후보 자리 중 count 범위만큼, 매판 다른 자리', () => {
  const map = MAPS.riverside;
  const seen = new Set();
  let total = 0;
  for (let i = 0; i < 300; i++) {
    const es = rollEnemies(map);
    total += es.length;
    for (const g of map.enemyGroups) {
      const n = es.filter((e) => e.squad === g.squad).length;
      if (g.chance == null) assert.ok(n >= g.count[0] && n <= g.count[1], `분대 ${g.squad}: ${n}명`);
      else assert.ok(n === 0 || (n >= g.count[0] && n <= g.count[1]));
    }
    for (const e of es) seen.add(e.pos.join(','));
  }
  const avg = total / 300;
  // 밴딧·청소부 평균 약 17명 + PMC 두 분대(3~4명씩) 약 7명
  assert.ok(avg > 20 && avg < 28, `평균 ${avg.toFixed(1)}명`);
  assert.equal(seen.size, allEnemySpots(map).length, '모든 후보 자리가 언젠가는 쓰인다');
});

test('배치 변동: 묶음 상자는 pick 범위만큼, 희귀 상자는 확률로', () => {
  const map = MAPS.riverside;
  let weapon = 0, fuelMin = 99;
  for (let i = 0; i < 400; i++) {
    const cs = rollContainers(map);
    for (const [g, { pick }] of Object.entries(map.lootGroups).filter(([k]) => k !== '_doc')) {
      const n = cs.filter((c) => c.group === g).length;
      assert.ok(n >= pick[0] && n <= pick[1], `${g}: ${n}개`);
    }
    fuelMin = Math.min(fuelMin, cs.filter((c) => c.type === 'fuel_spot').length);
    weapon += cs.filter((c) => c.type === 'weapon_box').length;
  }
  assert.ok(fuelMin >= 2, '연료 보관함은 매판 최소 2곳');
  const rate = weapon / (400 * map.containers.filter((c) => c.type === 'weapon_box').length);
  assert.ok(Math.abs(rate - 0.6) < 0.08, `무기 상자 출현율 ${rate.toFixed(2)}`);
});

test('조준 흔들림: 평소엔 아주 작고, 달린 직후·제압·숨 가쁨이면 커지고, 숨참기면 거의 멈춘다', () => {
  const rest = { adsT: 1, exert: 0, suppression: 0, armFractured: false, outOfBreath: 0, staminaFrac: 1, crouch: 0 };
  const a0 = swayAmplitude(rest);
  assert.ok(a0 > 0 && a0 < 0.2, `평소 ${a0}°`);
  assert.ok(swayAmplitude({ ...rest, exert: 1 }) > a0 * 4, '달린 직후');
  assert.ok(swayAmplitude({ ...rest, suppression: 1 }) > a0 * 4, '제압');
  assert.ok(swayAmplitude({ ...rest, armFractured: true }) > a0 * 3, '팔 골절');
  assert.ok(swayAmplitude({ ...rest, outOfBreath: 1 }) > a0 * 4, '숨 가쁨');
  assert.ok(swayAmplitude({ ...rest, exert: 1, holdMul: BAL_B.player.breath.holdSwayMul }) < a0 * 1.5, '숨참기면 달린 직후도 거의 멈춤');
});

test('숨참기: 4초 참으면 숨이 터지고(스태미나 소모), Shift 를 떼고 숨이 돌아와야 다시 참는다', () => {
  const B = BAL_B.player.breath, b = new Breath(), dt = 1 / 60;
  let stam = 100, events = [];
  const step = (want, secs) => { for (let i = 0; i < secs * 60; i++) { const r = b.update(dt, want, stam); stam -= r.staminaCost; if (r.event) events.push(r.event); } };
  step(true, 1);
  assert.ok(b.holding && b.swayMul() < 0.2, '참는 중엔 흔들림이 줄어든다');
  step(true, B.holdSeconds - 1 + 0.05);
  assert.deepEqual(events, ['hold', 'gasp']);
  assert.ok(b.outOfBreath > 0.95, '숨이 가쁘다');
  assert.ok(stam < 100 - B.exhaustStaminaCost - B.drainPerSecond * 3, `스태미나 ${stam.toFixed(0)}`);
  step(true, 1);
  assert.ok(!b.holding, 'Shift 를 계속 누르고 있어도 다시 안 참는다');
  step(false, 0.1); step(true, 0.1);
  assert.ok(!b.holding, '숨이 덜 돌아왔으면 못 참는다');
  step(false, 2); step(true, 0.1);
  assert.ok(b.holding, '숨이 돌아오면 다시 참는다');
  step(false, 0.1);
  assert.equal(events.at(-1), 'release');
});

// ---------- C 묶음: 탄도·영점·개조·총포공 ----------
import { dropAt, flightTime, velocityAt, pointOfImpact, zeroAngle, speedFactor, flatTable } from '../src/sim/ballistics.js';
import { weaponStats, modFits, weaponSlots, installMod, nextZero } from '../src/sim/mods.js';
import { matches } from '../src/sim/quests.js';
import { AMMO, MODS } from '../src/core/data.js';

test('낙차는 탄약 데이터(초속·무게·탄도계수)로만 정해진다: 실제 탄도표와 비슷한 범위', () => {
  // 수평 사격 100m 낙차: 9mm 권총탄 약 40~50cm, 7.62×39 약 10~13cm, 7.62×54R 약 7~10cm
  const d9 = dropAt('ammo_9_fmj', 100), dps = dropAt('ammo_762_ps', 100), d54 = dropAt('ammo_54r_lps', 100);
  assert.ok(d9 > 0.38 && d9 < 0.52, `9mm ${d9}`);
  assert.ok(dps > 0.09 && dps < 0.14, `PS ${dps}`);
  assert.ok(d54 > 0.06 && d54 < 0.11, `54R ${d54}`);
  // 7.62×54R 100m 영점이면 300m에서 약 45~65cm 아래
  const poi = pointOfImpact('ammo_54r_lps', 100, 300);
  assert.ok(poi < -0.45 && poi > -0.65, `54R 300m ${poi}`);
  // 영점 거리에서는 조준점에 맞는다
  for (const z of [100, 200, 300]) assert.ok(Math.abs(pointOfImpact('ammo_54r_lps', z, z)) < 0.01, `zero ${z}`);
});

test('같은 9mm라도 총열이 긴 SMG가 덜 떨어지고, 9mm 철갑탄은 가벼워 일반탄과 다르게 날아간다', () => {
  const pistol = WEAPONS.pistol_pm9.velocityMul, smg = WEAPONS.smg_ks9.velocityMul;
  assert.ok(dropAt('ammo_9_fmj', 100, smg) < dropAt('ammo_9_fmj', 100, pistol));
  assert.notEqual(dropAt('ammo_9_ap', 150).toFixed(3), dropAt('ammo_9_fmj', 150).toFixed(3));
  // 총 종류로 정한 낙차 값은 데이터 어디에도 없다
  for (const w of Object.values(WEAPONS)) assert.equal(w.drop, undefined);
  for (const a of Object.values(AMMO)) for (const k of ['velocity', 'mass', 'bc']) assert.ok(a[k] > 0, k);
});

test('탄은 날아가며 느려지고, 느려진 만큼 피해·관통력이 줄어든다', () => {
  assert.ok(velocityAt('ammo_762_ps', 300) < velocityAt('ammo_762_ps', 50));
  assert.ok(flightTime('ammo_54r_lps', 300) > 0.35 && flightTime('ammo_54r_lps', 300) < 0.5);
  const k = speedFactor('ammo_762_ps', velocityAt('ammo_762_ps', 300));
  const near = resolveHit({ ammoId: 'ammo_762_ps', part: 'thorax', armorInst: null, speedK: 1, rng: () => 0.99 });
  const far = resolveHit({ ammoId: 'ammo_762_ps', part: 'thorax', armorInst: null, speedK: k, rng: () => 0.99 });
  assert.ok(far.damage < near.damage && far.damage > near.damage * 0.5);
  // 벅샷 알갱이는 공기저항이 커서 50m에서 이미 크게 느려진다
  assert.ok(velocityAt('ammo_12_buck', 50) < AMMO.ammo_12_buck.velocity * 0.8);
});

test('부품은 고정 수치만 바꾼다: 개머리판·손잡이는 반동 패턴을 줄이고, 소음기는 소리 반경을 줄인다', () => {
  const ak = newItem('rifle_ak762');
  const base = weaponStats(ak);
  assert.deepEqual(base.recoilMul, [1, 1]);
  installMod(ak, 'stock', newItem('stock_ak_heavy'));
  installMod(ak, 'grip', newItem('grip_vert'));
  const st = weaponStats(ak);
  assert.ok(st.recoilMul[0] < 0.75 && st.recoilMul[1] < 0.8);
  assert.deepEqual(weaponStats(ak), st, '같은 부품이면 늘 같은 값(무작위 없음)');
  installMod(ak, 'muzzle', newItem('muzzle_sup762'));
  assert.ok(weaponStats(ak).soundRadius < base.soundRadius * 0.5);
  assert.equal(weaponStats(ak).suppressed, true);
  // 퍼짐 값은 부품이 건드리지 않는다
  for (const m of Object.values(MODS)) assert.equal(m.spread, undefined);
});

test('조준경이 있어야 영점을 바꾼다(100→200→300m), 아이언사이트는 고정', () => {
  const ak = newItem('rifle_ak762');
  assert.equal(weaponStats(ak).zeroable, false);
  assert.equal(weaponStats(ak).zero, WEAPONS.rifle_ak762.zero);
  installMod(ak, 'scope', newItem('scope_4x'));
  const st = weaponStats(ak);
  assert.equal(st.zeroable, true); assert.equal(st.zoom, 4); assert.equal(st.zero, 100);
  assert.equal(nextZero(ak), 200); assert.equal(nextZero(ak), 300); assert.equal(nextZero(ak), 100);
  assert.ok(zeroAngle('ammo_762_ps', 300) > zeroAngle('ammo_762_ps', 100));
});

test('개조 데이터: 칸에 든 부품·탄창이 모두 있고, 레이드 중엔 조준경·총구만', () => {
  for (const [wid, w] of Object.entries(WEAPONS)) {
    for (const [slot, list] of Object.entries(w.slots || {})) for (const m of list) {
      assert.ok(MODS[m] && ITEMS[m]?.type === 'mod', `${wid} ${m}`);
      assert.equal(MODS[m].slot, slot, `${m} 칸`);
      assert.ok(modFits(wid, slot, m));
    }
    for (const m of w.mags || []) assert.equal(ITEMS[m].caliber, w.caliber, `${wid} ${m}`);
    for (const a of w.ammo) assert.equal(ITEMS[a].caliber, w.caliber, `${wid} ${a}`);
  }
  assert.ok(!modFits('pistol_pm9', 'scope', 'scope_4x'));
  assert.deepEqual(BAL.mods.raidSlots, ['scope', 'muzzle']);
  assert.ok(weaponSlots('rifle_ak762').includes('magazine'));
  assert.ok(!weaponSlots('rifle_m91').includes('magazine'), '볼트액션은 내장 탄창');
});

test('새 총: 볼트액션은 5발 내장·노리쇠 약 1초, SMG는 분당 800·30발이고 권총탄을 같이 쓴다', () => {
  const m = WEAPONS.rifle_m91, s = WEAPONS.smg_ks9;
  assert.equal(m.mode, 'bolt'); assert.equal(m.mag, 5); assert.equal(m.magItem, null);
  assert.ok(Math.abs(60 / m.rpm - 1) < 0.15);
  assert.equal(s.rpm, 800); assert.equal(ITEMS[s.magItem].capacity, 30);
  assert.deepEqual(s.ammo, WEAPONS.pistol_pm9.ammo);
});

test('처치 조건: 거리·총·소음기 조건은 플레이어 탄 정보가 맞을 때만 오른다', () => {
  const far = { type: 'kill', faction: 'any', minDist: 100, count: 1 };
  assert.equal(matches(far, 'kill', 'bandit', { dist: 150 }), true);
  assert.equal(matches(far, 'kill', 'cleaner', { dist: 60 }), false);
  assert.equal(matches(far, 'kill', 'bandit', null), false);
  const bolt = { type: 'kill', faction: 'cleaner', weapon: 'rifle_m91', count: 1 };
  assert.equal(matches(bolt, 'kill', 'cleaner', { dist: 30, weaponId: 'rifle_m91' }), true);
  assert.equal(matches(bolt, 'kill', 'cleaner', { dist: 30, weaponId: 'rifle_ak762' }), false);
  const quiet = { type: 'kill', faction: 'bandit', suppressed: true, count: 1 };
  assert.equal(matches(quiet, 'kill', 'bandit', { suppressed: false }), false);
  assert.equal(matches(quiet, 'kill', 'bandit', { suppressed: true }), true);
});

test('총포공: 퀘스트 5개, 다 끝내면 신뢰 레벨 3, 파는 물건이 모두 있다', () => {
  const chain = QUESTS.filter((q) => q.trader === 'gunsmith');
  assert.equal(chain.length, 5);
  const rep = chain.reduce((s, q) => s + q.rewards.rep, 0);
  assert.equal(traderLevel({ rep: { gunsmith: rep } }, 'gunsmith', TRADERS.levels), 3);
  for (const [id] of TRADERS.traders.gunsmith.sells) assert.ok(ITEMS[id], id);
});

test('낙차 표는 한 번만 만든다(같은 탄·총열이면 캐시)', () => {
  assert.equal(flatTable('ammo_9_fmj', 1), flatTable('ammo_9_fmj', 1));
});

// ---------- 두 번째 맵(원전 위성도시) · 여러 층 건물 · 트랜짓 ----------
import { rollLayout } from '../src/sim/layout.js';
import { MultiNav } from '../src/raid/multinav.js';
import { Terrain } from '../src/raid/terrain.js';
import { ITEMS as ITEMS2 } from '../src/core/data.js';

test('위성도시: 건물은 판마다 펼쳐지고, 타워 위층은 계단으로 못 가며 B2 는 철문 안쪽에서만 열린다', () => {
  let s = 42; const rng = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const map = rollLayout(MAPS.satellite, rng);
  const terrain = new Terrain(map);
  const boxes = allBoxes(map, terrain);
  const nav = new MultiNav(map, terrain); nav.build(boxes);
  const spawn = [map.playerSpawns[0].pos[0], 0, map.playerSpawns[0].pos[1]];
  const lift6 = map.interactables.find((i) => i.kind === 'lift' && i.level === 6);
  assert.ok(lift6, '타워 7층 엘리베이터 정류장');
  assert.ok(!nav.connected(spawn, [lift6.stand[0], lift6.pos[1], lift6.stand[1]]), '7층은 계단으로 못 감');
  const roof = map.roofs[0];
  assert.ok(nav.connected([lift6.stand[0], lift6.pos[1], lift6.stand[1]], [roof.pos[0], roof.y, roof.pos[1]]), '7층 → 옥상 계단');
  const a = map.transitArrivals.b2_drain, b2 = [a.pos[0], a.y, a.pos[1]];
  assert.ok(!nav.connected(spawn, b2), '철문 닫힘: B2 와 이어지지 않음');
  for (const b of boxes) if (b.gate) b.disabled = true;
  nav.build(boxes);
  assert.ok(nav.connected(spawn, b2), '철문 열림: B2 → 밖');
  assert.ok(map.enemies.some((e) => e.faction === 'cultist'), '광신도가 나온다');
});

test('트랜짓: 발전소 대형 퓨즈는 보안 컨테이너에 못 넣고, 전송칸은 3×3, 수문은 22분에 닫힌다', () => {
  assert.equal(secureAccepts(newItem('plant_fuse')), false);
  assert.deepEqual(BAL.transit.sendBox, [3, 3]);
  assert.equal(BAL.transit.closeAt, 22 * 60);
  assert.equal(BAL.transit.maxMoves, 2);
  assert.ok(ITEMS2.plant_fuse);
  const riv = MAPS.riverside;
  assert.ok(riv.containers.some((c) => c.type === 'fuse_box'), '강변 발전기실 퓨즈함');
  const t = riv.interactables.find((i) => i.kind === 'transit');
  assert.equal(t.to, 'satellite');
  assert.ok(MAPS.satellite.transitArrivals[t.arrive], '도착 자리');
  const back = MAPS.satellite.interactables.find((i) => i.kind === 'transit');
  assert.ok(riv.transitArrivals[back.arrive], '돌아오는 도착 자리');
});

// ---------- D 묶음: 열쇠·잠긴 문 ----------
import { lockInfo, lockIds, findKey, useKey, kickDoor, usesLeft, lockedRoomAt } from '../src/sim/locks.js';
import { itemValue } from '../src/sim/inventory.js';

test('열쇠: 1×1, 사용 횟수가 있고(좋은 방일수록 적음), 쓸 때마다 1씩 줄고 0이면 부러진다', () => {
  const map = MAPS.riverside;
  for (const id of lockIds(map)) {
    const k = ITEMS[map.locks[id].key];
    assert.ok(k.type === 'key' && k.w === 1 && k.h === 1, id);
    assert.ok(k.uses >= 5 && k.uses <= 40, `${id} ${k.uses}회`);
  }
  assert.ok(ITEMS.key_lab_safe.uses < ITEMS.key_plant_office.uses && ITEMS.key_plant_office.uses < ITEMS.key_house3.uses);
  const g = makeGrid(4, 4);
  const worn = newItem('key_armory', { uses: 2 }), fresh = newItem('key_armory');
  assert.equal(fresh.uses, 5);
  autoInsert([g], fresh); autoInsert([g], worn);
  assert.equal(findKey([g], 'key_armory').inst, worn, '닳은 것부터 쓴다');
  assert.deepEqual(useKey([g], 'key_armory'), { left: 1, broke: false, name: ITEMS.key_armory.name });
  assert.equal(useKey([g], 'key_armory').broke, true);
  assert.ok(!g.items.includes(worn), '부러진 열쇠는 사라진다');
  assert.equal(usesLeft(fresh), 5);
  assert.equal(useKey([g], 'key_house3'), null, '없는 열쇠');
  assert.ok(itemValue(newItem('key_armory', { uses: 1 })) < itemValue(fresh), '닳은 열쇠는 싸다');
});

test('발로 차기: 나무 2번·녹슨 철판 3번이면 반드시 열리고(확률 아님), 철문·금고는 안 열린다', () => {
  const map = MAPS.riverside;
  for (const id of lockIds(map)) {
    const L = lockInfo(map, id), st = { kicks: 0 };
    const need = { wood: 2, rusty: 3, steel: 0, safe: 0 }[L.kind];
    assert.equal(L.kicks, need, id);
    for (let i = 1; i <= 5; i++) {
      const r = kickDoor(st, L);
      assert.equal(r.kickable, need > 0);
      assert.equal(r.opened, need > 0 && i >= need, `${id} ${i}번째`);
    }
  }
  assert.ok(lockIds(map).filter((id) => lockInfo(map, id).kicks > 0).length >= 2, '차서 열리는 문이 몇 개 있다');
  assert.ok(BAL.sounds.doorKick >= 100, '차는 소리는 멀리 들린다');
});

test('잠긴 문은 닫혀 있으면 이동·총알·길찾기를 막고, 열면(disabled) 지나간다', async () => {
  const { Terrain } = await import('../src/raid/terrain.js');
  const { NavGrid } = await import('../src/raid/navgrid.js');
  const map = MAPS.riverside, t = new Terrain(map);
  const boxes = allBoxes(map, t);
  const nav = new NavGrid(map.bounds, 1, t); nav.build(boxes);
  const col = new CollisionWorld(boxes, map.bounds, t);
  const inRoom = [-100, 32], out = [-104, 20]; // 본관 사무실 안·밖 (문은 x=-104, z=25)
  assert.equal(lockedRoomAt(map, ...inRoom), 'plant_office');
  assert.equal(nav.sameRegion(...inRoom, ...out), false, '닫힌 문');
  assert.equal(col.lineClear([-104, 1.2, 23], [-104, 1.2, 27]), false, '닫힌 문은 총알·시야를 막는다');
  for (const b of boxes) if (b.tag === 'door' && b.lock === 'plant_office') b.disabled = true;
  nav.build(boxes);
  assert.equal(nav.sameRegion(...inRoom, ...out), true, '연 문');
  assert.equal(col.lineClear([-104, 1.2, 23], [-104, 1.2, 27]), true);
  // 정수 좌표 벽도 길찾기에서 막힌다(예전엔 칸 경계에 걸쳐 새어 나갔다)
  const [cx, cz] = nav.toCell(-98, 25.5);
  assert.equal(nav.walkable(cx, cz), false);
});

test('방 Y에서 X 가져오기: 퀘스트 물건은 잠긴 방 안에 있고, 그 퀘스트가 넘기라고 한다', () => {
  const map = MAPS.riverside;
  assert.ok(map.questItems.length >= 3);
  for (const qi of map.questItems) {
    const q = QUESTS.find((x) => x.id === qi.quest);
    assert.ok(q.objectives.some((o) => o.type === 'handover' && o.item === qi.item), qi.quest);
    assert.ok(lockedRoomAt(map, qi.pos[0], qi.pos[2]), `${qi.name} 은 잠긴 방 안`);
    assert.equal(ITEMS[qi.item].w * ITEMS[qi.item].h, 1);
  }
});
