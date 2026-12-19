// 낮밤(F): 보이는 거리, 적 시야, 밤 배치, 야간투시경
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BAL, ITEMS, TRADERS, MAPS } from '../src/core/data.js';
import { fogDensityFor, nightVisibility, enemySightRange, detectTimeMul, litAt, applyNight } from '../src/sim/night.js';
import { rollLayout } from '../src/sim/layout.js';
import { newItem, slotAccepts, newLoadout } from '../src/sim/inventory.js';

const N = BAL.night;

test('밤 달빛 시야는 25~30m, 적도 30m 안에서만 알아본다', () => {
  assert.ok(N.visibility >= 25 && N.visibility <= 30);
  assert.equal(nightVisibility({}), N.visibility);
  assert.equal(enemySightRange({ night: true }), 30);
  // 낮은 그대로
  assert.equal(enemySightRange({ night: false }), BAL.ai.sightRange);
  assert.equal(enemySightRange({ night: false, dark: true }), BAL.ai.sightRangeDark);
  assert.equal(enemySightRange({ night: false, combat: true }), BAL.ai.sightRange * 1.6);
});

test('손전등을 켜면 80m에서 보이고, 조명 아래 서 있으면 낮처럼 들킨다', () => {
  assert.equal(enemySightRange({ night: true, flashlight: true }), 80);
  assert.equal(enemySightRange({ night: true, lit: true }), BAL.ai.sightRange);
  assert.ok(nightVisibility({ flashlight: true }) > nightVisibility({}));
  assert.ok(nightVisibility({ lit: true }) > nightVisibility({ flashlight: true }));
  // 밤 어둠 속에선 알아채는 것도 느리다. 조명 아래면 낮과 같다
  assert.ok(detectTimeMul({ night: true }) > 1);
  assert.equal(detectTimeMul({ night: true, lit: true }), 1);
  assert.equal(detectTimeMul({ night: false }), 1);
});

test('야간투시경을 쓰면 훨씬 멀리 보인다', () => {
  assert.ok(nightVisibility({ nvg: true }) >= 90);
  assert.ok(nightVisibility({ nvg: true, dark: true }) > nightVisibility({ dark: true, flashlight: true }));
});

test('안개 밀도: 정한 거리에서 95% 가려진다', () => {
  const k = fogDensityFor(28);
  assert.ok(Math.abs(1 - Math.exp(-((28 * k) ** 2)) - 0.95) < 1e-9);
});

test('조명은 전기가 들어와야 켜지고 반경 안만 밝다', () => {
  const lights = [{ pos: [0, 8, 0], range: 24 }];
  assert.equal(litAt(lights, false, 0, 1, 0), false);
  assert.equal(litAt(lights, true, 5, 1, 5), true);
  assert.equal(litAt(lights, true, 40, 1, 0), false);
});

test('밤에는 적이 30% 적고 상자에 더 들어 있다 (두 맵 다)', () => {
  for (const id of Object.keys(MAPS)) {
    let day = 0, night = 0, bonusDay = 0, bonusNight = 0;
    for (let i = 0; i < 40; i++) {
      const L = rollLayout(MAPS[id]);
      const n = applyNight(L);
      day += L.enemies.length; night += n.enemies.length;
      bonusDay += L.containers.reduce((s, c) => s + (c.bonusRolls || 0), 0);
      bonusNight += n.containers.reduce((s, c) => s + (c.bonusRolls || 0), 0);
      assert.equal(n.containers.length, L.containers.length);
      // 분대가 통째로 사라지지 않는다
      const sq = (x) => new Set(x.enemies.map((e) => e.squad ?? e.faction));
      assert.equal(sq(n).size, sq(L).size);
    }
    const r = night / day;
    assert.ok(r > 0.62 && r < 0.8, `${id} 적 비율 ${r}`);
    assert.ok(bonusNight - bonusDay > 40 * 10, `${id} 상자 추가 굴림 ${bonusNight - bonusDay}`);
  }
});

test('야간투시경: 기술자가 신뢰 3에서 판다, 전용 장비 칸에 들어간다', () => {
  assert.equal(ITEMS.nvg.slot, 'nvg');
  const s = TRADERS.traders.technician.sells.find(([id]) => id === 'nvg');
  assert.ok(s && s[1] === 3);
  assert.ok(slotAccepts('nvg', newItem('nvg')));
  assert.ok(!slotAccepts('helmet', newItem('nvg')));
  assert.ok('nvg' in newLoadout().equip);
});
