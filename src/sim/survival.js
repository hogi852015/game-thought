// 에너지(음식)·수분 게이지. 레이드 중에만 줄고, 은신처에서는 실시간으로 천천히 다시 찬다.
import { BAL } from '../core/data.js';

const S = BAL.survival;

/** 은신처에 있는 동안 회복된 값까지 반영한 지금의 { energy, hydration } */
export function survivalNow(p, now = Date.now()) {
  const s = p.survival || { energy: S.max, hydration: S.max, at: now };
  const gain = (Math.max(0, now - (s.at ?? now)) / 1000 / S.regenFullSeconds) * S.max;
  return { energy: Math.min(S.max, s.energy + gain), hydration: Math.min(S.max, s.hydration + gain) };
}
/** 레이드가 끝났을 때 값을 저장(이 시각부터 은신처 회복이 시작된다) */
export function setSurvival(p, energy, hydration, now = Date.now()) {
  p.survival = { energy: Math.max(0, Math.min(S.max, energy)), hydration: Math.max(0, Math.min(S.max, hydration)), at: now };
}
/**
 * 레이드 중 한 단계. st = { energy, hydration }(바뀐다). ctx = { sprinting, heavy, contaminated }
 * 반환: 0인 게이지 때문에 이번 단계에 깎일 체력
 */
export function drainSurvival(st, dt, ctx = {}) {
  let m = 1;
  if (ctx.sprinting) m *= S.sprintMul;
  if (ctx.heavy) m *= S.heavyMul;
  st.energy = Math.max(0, st.energy - S.energyPerSecond * m * dt);
  st.hydration = Math.max(0, st.hydration - S.hydrationPerSecond * m * (ctx.contaminated ? S.radHydrationMul : 1) * dt);
  const zeros = (st.energy <= 0 ? 1 : 0) + (st.hydration <= 0 ? 1 : 0);
  return zeros * S.zeroDamage * dt;
}
/** 스태미나 최대치 배율(게이지가 lowAt 아래면 줄어든다) */
export function survivalStaminaMul(st) {
  return st.energy < S.lowAt || st.hydration < S.lowAt ? S.lowStaminaMul : 1;
}
