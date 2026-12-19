// 은신처 시설 규칙과 지하철역 3D 배치 시험
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newItem, autoInsert, makeGrid, countItem } from '../src/sim/inventory.js';
import { BAL, HIDEOUT, ITEMS } from '../src/core/data.js';
import * as H from '../src/sim/hideout.js';
import { stationGeometry, floorAt, F } from '../src/hideout/geometry.js';
import { CollisionWorld } from '../src/raid/collision.js';

function profile(money = 1e7) {
  const p = { money, stash: makeGrid(10, 40), loadout: { equip: {}, pockets: [], secure: makeGrid(2, 2) }, dose: 0, health: null, stats: { raids: 0 } };
  H.hideoutState(p);
  return p;
}
const give = (p, id, n) => { if (ITEMS[id].stack) autoInsert([p.stash], newItem(id, { count: n })); else for (let i = 0; i < n; i++) autoInsert([p.stash], newItem(id)); };
function maxOut(p, id) {
  for (const lv of HIDEOUT.facilities[id].levels) { for (const [it, n] of lv.cost.items) give(p, it, n); for (const [f, l] of lv.requires) while (H.level(p, f) < l) maxOut1(p, f); assert.ok(H.build(p, id).ok, `${id} 짓기`); }
}
function maxOut1(p, id) { const nd = H.nextDef(p, id); for (const [it, n] of nd.cost.items) give(p, it, n); for (const [f, l] of nd.requires) while (H.level(p, f) < l) maxOut1(p, f); assert.ok(H.build(p, id).ok); }

test('은신처: 돈·아이템(창고)·선행 시설이 있어야 짓고, 지으면 쓴 만큼 빠진다', () => {
  const p = profile(10000);
  assert.equal(H.buildCheck(p, 'workbench').ok, false);
  p.money = 15000; give(p, 'bolts', 3);
  assert.ok(H.build(p, 'workbench').ok);
  assert.equal(p.money, 0); assert.equal(countItem([p.stash], 'bolts'), 0);
  assert.equal(H.canModInHideout(p), true);
  // 의무실은 발전기 1레벨이 먼저
  p.money = 1e6; give(p, 'bolts', 2); give(p, 'water', 2);
  assert.ok(H.buildCheck(p, 'medbay').missing.some((m) => m.includes('발전기')));
  assert.equal(H.buildCheck(p, 'decon').ok, false, '다음 단계 시설은 못 짓는다');
});

test('발전기: 연료통 1개 = 레벨별 시간, 실제 시간으로 닳고 다 닳으면 전기가 끊긴다', () => {
  const p = profile();
  maxOut1(p, 'generator');
  give(p, 'fuel_can', 2);
  assert.ok(H.addFuel(p).ok);
  assert.equal(H.addFuel(p).ok, false, '1레벨 탱크는 연료통 1개');
  assert.equal(H.powered(p), true);
  const t0 = Date.now(); p.hideout.lastTick = t0;
  H.tick(p, t0 + 5 * 3600e3);
  assert.equal(H.powered(p), true);
  H.tick(p, t0 + 6.1 * 3600e3);
  assert.equal(H.powered(p), false);
});

test('의무실: 전기가 있는 동안만, 은신처에 있을 때만 회복한다', () => {
  const p = profile();
  maxOut1(p, 'generator'); maxOut1(p, 'medbay');
  give(p, 'fuel_can', 1); H.addFuel(p);
  p.health = { hp: { head: 35, thorax: 40, armL: 60, armR: 60, legL: 65, legR: 65 }, max: Object.fromEntries(Object.entries(BAL.body.parts).map(([k, v]) => [k, v.hp])) };
  const t0 = Date.now(); p.hideout.lastTick = t0;
  H.setAway(p, true, t0);
  H.tick(p, t0 + 10 * 60e3);
  assert.equal(p.health.hp.thorax, 40, '레이드 중엔 회복 없음');
  H.setAway(p, false, t0 + 10 * 60e3);
  H.tick(p, t0 + 15 * 60e3); // 5분 × 분당 4
  assert.ok(Math.abs(p.health.hp.thorax - 60) < 1e-6, `${p.health.hp.thorax}`);
  H.tick(p, t0 + 60 * 60e3);
  assert.equal(p.health, null, '다 나으면 health 가 비워진다');
});

test('창고 확장: 셔터마다 10줄, 기존 물건은 그대로', () => {
  const p = profile();
  give(p, 'bolts', 1);
  maxOut(p, 'stash');
  assert.equal(p.stash.h, 70); assert.equal(p.stash.w, 10);
});

test('방어구 수리: 최대 내구도가 고친 양만큼 줄어든다(작업대 2레벨, 전기 필요)', () => {
  const p = profile();
  const vest = newItem('vest_c4'); vest.dur = 20; p.loadout.equip.armor = vest;
  maxOut1(p, 'workbench');
  assert.equal(H.repairQuote(p, vest).ok, false);
  maxOut1(p, 'generator'); maxOut1(p, 'workbench');
  assert.equal(H.repairQuote(p, vest).why, '전기가 없다');
  give(p, 'fuel_can', 1); H.addFuel(p);
  const q = H.repair(p, vest);
  assert.ok(q.ok);
  assert.equal(vest.dur, 42); assert.equal(H.maxDur(vest), 42); // 60 - 40×0.25×1.8(세라믹은 수리로 많이 상한다)
});

test('제작: 재료를 쓰고 결과물을 창고에 넣는다', () => {
  const p = profile();
  maxOut1(p, 'generator'); maxOut1(p, 'medbay'); maxOut1(p, 'medbay');
  give(p, 'fuel_can', 1); H.addFuel(p);
  give(p, 'water', 1);
  const r = HIDEOUT.recipes.find((x) => x.id === 'r_bandage');
  assert.ok(H.craft(p, r).ok);
  assert.equal(countItem([p.stash], 'bandage'), 2); assert.equal(countItem([p.stash], 'water'), 0);
});

test('지하철역 3D: 처음엔 동쪽 잔해가 막고, 사격장을 지으면 사대에서 모든 표적까지 탄도가 뚫려 있다', () => {
  const p = profile();
  let g = stationGeometry(p);
  assert.ok(g.boxes.some((b) => b.tag === 'rubble'));
  assert.equal(g.targets.length, 0);
  maxOut(p, 'range');
  g = stationGeometry(p);
  assert.ok(!g.boxes.some((b) => b.tag === 'rubble'));
  assert.deepEqual(g.targets.map((t) => t.dist), [25, 50, 100, 200, 300]);
  const col = new CollisionWorld(g.boxes, HIDEOUT.layout.bounds, null);
  const eye = [HIDEOUT.layout.range.shooterX, 1.65, 6.5];
  for (const t of g.targets) {
    const d = [t.center[0] - eye[0], t.center[1] - eye[1], t.center[2] - eye[2]];
    const len = Math.hypot(...d); d.forEach((v, i) => (d[i] = v / len));
    const hit = col.raycast(eye, d, len + 1);
    assert.equal(hit?.box, t.box, `${t.dist}m 표적이 가려짐 (${hit?.box?.mat})`);
  }
  assert.equal(floorAt(g.boxes, -30, 0), F);
});

test('은신처 3D 걷기는 플레이어·총·HUD·인벤토리가 부르는 레이드 함수를 모두 갖고 있다', async () => {
  const fs = await import('node:fs');
  const { HideoutWalk } = await import('../src/hideout/walk.js');
  const files = ['src/raid/player.js', 'src/raid/weapons.js', 'src/raid/effects.js', 'src/ui/hud.js', 'src/ui/inventoryUI.js', 'src/ui/modUI.js'];
  const need = new Set();
  for (const f of files) for (const m of fs.readFileSync(f, 'utf8').matchAll(/raid\??\.([a-zA-Z_]+)\(/g)) need.add(m[1]);
  const missing = [...need].filter((n) => typeof HideoutWalk.prototype[n] !== 'function');
  assert.deepEqual(missing, [], `HideoutWalk 에 없는 함수: ${missing.join(', ')}`);
});
