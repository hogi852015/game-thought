// 플레이테스트 개선(2026-12-19): 상인별 값, 방어구 재질·도탄, 음식·물 게이지, 구급상자 포인트
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveHit, ricochetAngle } from '../src/sim/combat.js';
import { hitNormal } from '../src/raid/enemy.js';
import { Body } from '../src/sim/body.js';
import { newItem, itemValue } from '../src/sim/inventory.js';
import { buyRate, sellPrice, bestSale } from '../src/sim/trade.js';
import { medStep, medLeft, medNeeds } from '../src/sim/meds.js';
import { survivalNow, setSurvival, drainSurvival, survivalStaminaMul } from '../src/sim/survival.js';
import { BAL, ITEMS, TRADERS } from '../src/core/data.js';

const prof = (rep = {}) => ({ rep: { neutral: 0, doctor: 0, technician: 0, gunsmith: 0, ...rep } });

test('상인마다 같은 아이템도 값을 다르게 쳐 준다: 전문 분야는 비싸게, 신뢰 레벨이 오르면 더', () => {
  const med = newItem('surgery_kit'), gun = newItem('rifle_ak762');
  assert.ok(sellPrice(prof(), 'doctor', med) > sellPrice(prof(), 'gunsmith', med));
  assert.ok(sellPrice(prof(), 'gunsmith', gun) > sellPrice(prof(), 'doctor', gun));
  assert.equal(bestSale(prof(), med).traderId, 'doctor');
  assert.equal(bestSale(prof(), gun).traderId, 'gunsmith');
  assert.equal(bestSale(prof(), newItem('gpu')).traderId, 'technician');
  // 아이템 id 지정 > 종류 > default
  assert.equal(buyRate(prof(), 'technician', newItem('gpu')), 0.78);
  assert.equal(buyRate(prof(), 'technician', newItem('gold_chain')), 0.5);
  assert.equal(buyRate(prof(), 'technician', newItem('bandage')), 0.3);
  // 레벨 3이면 +6%
  const lv3 = prof({ doctor: TRADERS.levels[2] });
  assert.ok(Math.abs(buyRate(lv3, 'doctor', med) - 0.81) < 1e-9);
  // 모든 상인이 모든 아이템을 산다(값만 다르다)
  for (const id of Object.keys(ITEMS)) for (const t of Object.keys(TRADERS.traders)) assert.ok(buyRate(prof(), t, { id }) > 0, `${t} ${id}`);
});

test('방어구 재질: 세라믹은 빨리 깨지고 강철은 덜 닳는다, 아라미드는 튕기지 않는다', () => {
  const hit = (id) => { const a = newItem(id); a.dur = 40; resolveHit({ ammoId: 'ammo_9_fmj', part: 'thorax', armorInst: a, rng: () => 0.99 }); return 40 - a.dur; };
  assert.ok(hit('vest_c4') > hit('vest_c4_pe'));
  assert.ok(hit('vest_c3_steel') < hit('vest_c4_pe'));
  assert.equal(ricochetAngle(newItem('vest_c2'), 50), null);
  assert.equal(ricochetAngle(newItem('helmet_c2_steel'), 0), BAL.armor.materials.steel.ricochetDeg);
});

test('도탄은 각도로만 정한다: 정면은 안 튕기고 비스듬하면 튕긴다, 센 탄일수록 더 비스듬해야 한다', () => {
  const h = () => newItem('helmet_c2_steel');
  // rng가 무엇이든 같은 각도면 결과가 같다
  for (const rng of [() => 0, () => 0.5, () => 0.999]) {
    assert.equal(resolveHit({ ammoId: 'ammo_9_fmj', part: 'head', armorInst: h(), incidence: 10, rng }).ricochet, undefined);
    assert.equal(resolveHit({ ammoId: 'ammo_9_fmj', part: 'head', armorInst: h(), incidence: 70, rng }).ricochet, true);
  }
  const fmj = ricochetAngle(h(), 15), bp = ricochetAngle(h(), 50);
  assert.ok(bp > fmj);
  assert.equal(resolveHit({ ammoId: 'ammo_762_bp', part: 'head', armorInst: h(), incidence: (fmj + bp) / 2, rng: () => 0.99 }).ricochet, undefined);
  // 튕기면 피해는 아주 조금, 출혈·골절 없음
  const r = resolveHit({ ammoId: 'ammo_762_ps', part: 'head', armorInst: h(), incidence: 85 });
  assert.ok(r.damage < 5 && !r.bleed && !r.fracture);
});

test('맞은 면 방향: 머리는 둥글게(가장자리일수록 비스듬), 몸통은 평평한 판', () => {
  const inc = (n, d) => Math.acos(Math.abs(n[0] * d[0] + n[1] * d[1] + n[2] * d[2])) * 180 / Math.PI;
  const dir = [0, 0, -1];
  // 정면에서 머리 한가운데: 0°, 옆으로 11cm 비껴 맞으면 크게 비스듬
  const center = hitNormal('head', [0, 1.63, 10], dir, 10 - 0.125, 0);
  assert.ok(inc(center, dir) < 1);
  const edge = hitNormal('head', [0.11, 1.63, 10], dir, 10 - 0.125, 0);
  assert.ok(inc(edge, dir) > 55, `${inc(edge, dir)}`);
  const mid = hitNormal('head', [0.05, 1.63, 10], dir, 10 - 0.125, 0);
  assert.ok(inc(mid, dir) < 30);
  const chest = hitNormal('thorax', [0.1, 1.3, 10], dir, 10 - 0.135, 0);
  assert.deepEqual(chest.map((v) => Math.round(v * 1000) / 1000), [0, 0, 1]);
});

test('구급상자: 출혈부터 막고 가장 다친 부위부터 채우며, 쓴 만큼만 포인트가 줄고 0이면 끝', () => {
  const b = new Body();
  b.hp.legL = 20; b.hp.armR = 50; b.addBleed('thorax');
  const kit = newItem('medkit');
  assert.ok(medNeeds(b, kit));
  const st = {};
  let t = 0, r;
  do { r = medStep(b, kit, st, 0.1); t += 0.1; } while (!r.done && t < 60);
  assert.equal(b.bleeding().length, 0);
  assert.equal(b.hp.legL, b.max.legL);
  assert.equal(b.hp.armR, b.max.armR);
  const used = 50 + (65 - 20) + (60 - 50);
  assert.ok(Math.abs(medLeft(kit) - (400 - used)) < 1e-6, `${medLeft(kit)}`);
  // 중간에 멈추면 그만큼만 깎인다
  const b2 = new Body(); b2.hp.legR = 5;
  const k2 = newItem('car_medkit'); const s2 = {};
  for (let i = 0; i < 10; i++) medStep(b2, k2, s2, 0.1); // 1초
  assert.ok(Math.abs(medLeft(k2) - (220 - ITEMS.car_medkit.healPerSecond)) < 1e-6);
  // 차량용은 골절을 못 고치고, 군용 응급 키트는 고친다
  const b3 = new Body(); b3.addFracture('legL');
  assert.equal(medNeeds(b3, newItem('car_medkit')), false);
  const afak = newItem('afak'); const s3 = {};
  for (let i = 0; i < 60 && b3.fractured().length; i++) medStep(b3, afak, s3, 0.1);
  assert.equal(b3.fractured().length, 0);
  assert.equal(medLeft(afak), 700 - 150);
  // 포인트가 바닥나면 empty
  const k4 = newItem('car_medkit'); k4.medHp = 10; const b4 = new Body(); b4.hp.legL = 1;
  let r4; for (let i = 0; i < 20; i++) { r4 = medStep(b4, k4, {}, 0.5); if (r4.done) break; }
  assert.equal(r4.empty, true);
  // 많이 쓴 구급상자는 싸다
  assert.ok(itemValue(k4) < itemValue(newItem('car_medkit')));
});

test('음식·물: 레이드 30분에 수분 약 45, 에너지 약 30 줄고, 0이면 체력이 깎이며, 은신처 10분이면 가득', () => {
  const st = { energy: 100, hydration: 100 };
  let dmg = 0;
  for (let i = 0; i < 1800; i++) dmg += drainSurvival(st, 1, {});
  assert.ok(Math.abs(100 - st.hydration - 45) < 1, `수분 ${st.hydration}`);
  assert.ok(Math.abs(100 - st.energy - 30) < 1, `에너지 ${st.energy}`);
  assert.equal(dmg, 0);
  assert.equal(survivalStaminaMul(st), 1);
  st.hydration = 10; assert.equal(survivalStaminaMul(st), BAL.survival.lowStaminaMul);
  // 달리면 더 빨리 준다
  const a = { energy: 50, hydration: 50 }, b = { energy: 50, hydration: 50 };
  drainSurvival(a, 10, {}); drainSurvival(b, 10, { sprinting: true });
  assert.ok(b.hydration < a.hydration);
  // 0이면 체력 감소
  assert.ok(drainSurvival({ energy: 0, hydration: 50 }, 1, {}) > 0);
  // 은신처 회복
  const p = {}; setSurvival(p, 10, 0, 0);
  const r5 = survivalNow(p, 300 * 1000);
  assert.ok(Math.abs(r5.energy - 60) < 1e-6 && Math.abs(r5.hydration - 50) < 1e-6, JSON.stringify(r5));
  assert.deepEqual(survivalNow(p, 600 * 1000), { energy: 100, hydration: 100 });
  assert.deepEqual(survivalNow({}), { energy: 100, hydration: 100 });
});
