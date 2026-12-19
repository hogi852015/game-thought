// PMC 분대(G): 팩션 관계, 역할 나누기, 우회 지점, 연막 후퇴 조건, 장비·배치 데이터
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { npcHostile, fightsNpcs, assignRoles, flankPoint, compassWord, roundDist, shouldSquadRetreat, fillBark } from '../src/sim/factions.js';
import { ENEMIES, ITEMS, WEAPONS, MAPS, LOOT, BAL } from '../src/core/data.js';
import { rollEnemies } from '../src/sim/layout.js';
import { applyNight } from '../src/sim/night.js';

const npc = (factionId, pos, home = [pos[0], pos[2]]) => ({ factionId, pos, home });

test('PMC ↔ 밴딧·광신도는 서로 쏘고, 같은 팩션끼리는 안 쏜다', () => {
  const p = npc('pmc', [0, 0, 0]), b = npc('bandit', [10, 0, 0]), c = npc('cultist', [10, 0, 0]);
  assert.equal(npcHostile(p, b), true);
  assert.equal(npcHostile(b, p), true);
  assert.equal(npcHostile(p, c), true);
  assert.equal(npcHostile(c, p), true);
  assert.equal(npcHostile(p, npc('pmc', [5, 0, 0])), false);
  assert.equal(npcHostile(npc('pmc', [0, 0, 0]), npc('pmc', [5, 0, 0]), true), false, '같은 팩션은 맞아도 반격 안 함');
  // 밴딧과 광신도는 원래처럼 서로 신경 안 씀
  assert.equal(npcHostile(b, c), false);
});

test('청소부는 자기 구역(leash) 안에 들어온 누구든 쏘고, 밖이면 안 쏜다', () => {
  const leash = ENEMIES.factions.cleaner.leash;
  const cl = npc('cleaner', [200, 0, 0], [200, 0]);
  assert.equal(npcHostile(cl, npc('pmc', [200 - leash + 5, 0, 0])), true);
  assert.equal(npcHostile(cl, npc('bandit', [200 - leash + 5, 0, 0])), true);
  assert.equal(npcHostile(cl, npc('pmc', [200 - leash - 20, 0, 0])), false);
  // 침입자는 먼저 맞으면 반격한다
  assert.equal(npcHostile(npc('bandit', [150, 0, 0]), cl), false);
  assert.equal(npcHostile(npc('bandit', [150, 0, 0]), cl, true), true);
});

test('NPC 끼리 싸울 일이 있는 팩션만 서로 살핀다', () => {
  for (const f of ['pmc', 'bandit', 'cultist', 'cleaner']) assert.equal(fightsNpcs(f), true, f);
});

test('역할 나누기: 제압·우회·엄호, 지정사수는 늘 엄호, 1명이면 엄호', () => {
  const r = assignRoles([
    { id: 'a', dist: 30, sees: true, pref: 'cover' },
    { id: 'b', dist: 35, sees: false, pref: 'flank' },
    { id: 'c', dist: 40, sees: true, pref: 'dmr' },
    { id: 'd', dist: 25, sees: true, pref: 'suppress' },
  ]);
  assert.equal(r.d, 'suppress');
  assert.equal(r.b, 'flank');
  assert.equal(r.c, 'cover');
  assert.equal(r.a, 'cover');
  assert.deepEqual(assignRoles([{ id: 'x', dist: 10, sees: true, pref: 'flank' }]), { x: 'cover' });
  const two = assignRoles([{ id: 'x', dist: 10, sees: true, pref: 'cover' }, { id: 'y', dist: 12, sees: false, pref: 'cover' }]);
  assert.deepEqual(two, { x: 'suppress', y: 'flank' });
  // 지정사수와 둘만 남으면 지정사수는 엄호, 다른 한 명이 제압
  assert.deepEqual(assignRoles([{ id: 'x', dist: 10, sees: true, pref: 'dmr' }, { id: 'y', dist: 12, sees: false, pref: 'cover' }]), { x: 'cover', y: 'suppress' });
});

test('우회 지점은 제압조→표적 선의 옆쪽, 표적에서 정해진 거리쯤', () => {
  const s = [0, 0, 0], t = [0, 0, -40]; // 표적은 북쪽 40m
  const right = flankPoint(s, t, 1, 16), left = flankPoint(s, t, -1, 16);
  assert.ok(Math.abs(right[0]) > 12 && Math.abs(left[0]) > 12, '옆으로 벌어짐');
  assert.ok(Math.sign(right[0]) !== Math.sign(left[0]), '양쪽이 반대편');
  const d = Math.hypot(right[0] - t[0], right[1] - t[2]);
  assert.ok(d > 14 && d < 20, `표적과 거리 ${d}`);
});

test('외침: 8방위와 거리, 자리 채우기', () => {
  assert.equal(compassWord([0, 0, 0], [0, 0, -10]), '북쪽');
  assert.equal(compassWord([0, 0, 0], [10, 0, 0]), '동쪽');
  assert.equal(compassWord([0, 0, 0], [-10, 0, 10]), '남서쪽');
  assert.equal(roundDist(43), 40);
  assert.equal(roundDist(3), 10);
  assert.equal(fillBark('접촉! {dir}!', { dir: '북동쪽' }), '접촉! 북동쪽!');
});

test('2명 쓰러지면 연막 후퇴(남은 사람이 있을 때만)', () => {
  const n = BAL.ai.squad.retreatAfterDown;
  assert.equal(n, 2);
  assert.equal(shouldSquadRetreat(1, 3, n), false);
  assert.equal(shouldSquadRetreat(2, 2, n), true);
  assert.equal(shouldSquadRetreat(2, 0, n), false);
});

test('PMC 장비: 3~4등급, AK·SMG·지정사수, 반응 0.45초, 연막 1개, 데이터가 다 있음', () => {
  const f = ENEMIES.factions.pmc;
  assert.equal(f.reaction, 0.45);
  assert.ok(f.smokes >= 1 && f.radio && f.squadTactics);
  const guns = new Set();
  for (const lo of f.loadouts) {
    guns.add(lo.weapon);
    assert.ok(WEAPONS[lo.weapon] && ITEMS[lo.weapon], lo.weapon);
    assert.ok(WEAPONS[lo.weapon].ammo.includes(lo.ammo), `${lo.weapon} ${lo.ammo}`);
    const cls = [ITEMS[lo.armor].class, ITEMS[lo.helmet].class];
    for (const c of cls) assert.ok(c >= 3 && c <= 4, `${lo.armor}/${lo.helmet} 등급 ${c}`);
    for (const m of lo.mods || []) assert.ok(Object.values(WEAPONS[lo.weapon].slots).some((l) => l.includes(m)), `${lo.weapon} 에 ${m}`);
  }
  assert.deepEqual([...guns].sort(), ['rifle_ak762', 'rifle_svk', 'smg_ks9']);
  assert.equal(WEAPONS.rifle_svk.mode, 'semi');
  assert.ok(LOOT[f.lootTable], '시체 루트 테이블');
});

test('강변: PMC 순찰 분대(경로)와 철도 야적장 경비 분대가 매판 나온다, 밤에도 분대가 남는다', () => {
  const m = MAPS.riverside;
  const g = m.enemyGroups.filter((g) => g.faction === 'pmc');
  assert.equal(g.length, 2);
  assert.ok(g.some((x) => x.route?.length >= 4) && g.some((x) => !x.route));
  let rng = 1; const r = () => ((rng = (rng * 16807) % 2147483647) / 2147483647);
  const es = rollEnemies(m, r).filter((e) => e.faction === 'pmc');
  assert.ok(es.length >= 6 && es.length <= 8, `PMC ${es.length}명`);
  assert.ok(es.filter((e) => e.route).length >= 3, '순찰 분대원은 경로를 받는다');
  const night = applyNight({ enemies: rollEnemies(m, r), containers: [] }, r);
  for (const sq of [20, 21]) assert.ok(night.enemies.some((e) => e.faction === 'pmc' && e.squad === sq), `밤에도 분대 ${sq}`);
});
