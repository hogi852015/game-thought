// 상인에게 팔 때 값: 상인마다 종류별로 쳐 주는 비율이 다르다(전문 분야는 비싸게, 나머지는 헐값).
// 비율은 traders.json buyRates 에서 아이템 id → 종류(type) → default 순으로 찾고, 신뢰 레벨이 오르면 조금 더 쳐 준다.
import { ITEMS, TRADERS } from '../core/data.js';
import { itemValue } from './inventory.js';
import { traderLevel } from '../core/profile.js';

/** 이 상인이 이 아이템을 기준가의 몇 배에 사나(레벨 보너스 포함) */
export function buyRate(profile, traderId, inst) {
  const t = TRADERS.traders[traderId], d = ITEMS[inst.id];
  const r = t.buyRates[d.id] ?? t.buyRates[d.type] ?? t.buyRates.default ?? 0;
  const lv = profile ? traderLevel(profile, traderId, TRADERS.levels) : 1;
  return r + (lv - 1) * (TRADERS.levelBonus || 0);
}
export function sellPrice(profile, traderId, inst) {
  return Math.round(itemValue(inst) * buyRate(profile, traderId, inst));
}
/** 가장 비싸게 사는 상인 { traderId, name, price } */
export function bestSale(profile, inst) {
  let best = null;
  for (const id of Object.keys(TRADERS.traders)) {
    const price = sellPrice(profile, id, inst);
    if (!best || price > best.price) best = { traderId: id, name: TRADERS.traders[id].name, price };
  }
  return best;
}
