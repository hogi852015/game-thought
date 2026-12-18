// 총기 개조: 칸(slot)마다 부품 하나. 부품 인스턴스도 mods 를 가질 수 있어 나중에 '부품 위 부품'으로 늘릴 수 있다.
// 부품은 고정 수치만 바꾼다(반동 패턴 크기·정조준 시간·배율·소리 반경). 무작위 퍼짐은 어디에도 없다.
import { WEAPONS, MODS, ITEMS, BAL } from '../core/data.js';

export const SLOT_ORDER = ['scope', 'muzzle', 'stock', 'grip', 'magazine'];

/** 총(또는 부품)에 달린 부품들을 깊이 순서대로 모두 */
export function allMods(inst, out = []) {
  for (const m of Object.values(inst?.mods || {})) if (m) { out.push(m); allMods(m, out); }
  return out;
}
/** 이 총의 이 칸에 이 부품이 맞나 */
export function modFits(weaponId, slot, modId) {
  const w = WEAPONS[weaponId];
  return !!(w?.slots?.[slot]?.includes(modId) && MODS[modId]?.slot === slot);
}
/** 총에 있는 칸 이름들(탄창 칸은 탄창을 쓰는 총에만) */
export function weaponSlots(weaponId) {
  const w = WEAPONS[weaponId];
  const s = SLOT_ORDER.filter((k) => k !== 'magazine' && w.slots?.[k]?.length);
  if (w.magItem) s.push('magazine');
  return s;
}
export function canSwapInRaid(slot) { return BAL.mods.raidSlots.includes(slot); }

/**
 * 부품과 탄창을 반영한 총 수치. 모든 값은 고정이다.
 * { recoilMul:[위,옆], adsTime, zoom, reticle, soundRadius, suppressed, hideFlash, velMul, zeroable, zero, ironZero }
 */
export function weaponStats(inst) {
  const d = WEAPONS[inst.id];
  const st = { recoilMul: [1, 1], adsTime: d.adsTime, zoom: 1, reticle: null, soundMul: 1, suppressed: false, hideFlash: false, velMul: d.velocityMul ?? 1 };
  for (const m of allMods(inst)) {
    const md = MODS[m.id]; if (!md) continue;
    if (md.recoilMul) { st.recoilMul[0] *= md.recoilMul[0]; st.recoilMul[1] *= md.recoilMul[1]; }
    st.adsTime += md.adsTimeAdd || 0;
    if (md.zoom && md.zoom > st.zoom) { st.zoom = md.zoom; st.reticle = md.reticle; }
    if (md.soundMul) { st.soundMul *= md.soundMul; if (md.soundMul < 1) st.suppressed = true; }
    if (md.hideFlash) st.hideFlash = true;
    if (md.velocityMul) st.velMul *= md.velocityMul;
  }
  if (inst.mag) st.adsTime += ITEMS[inst.mag.id].adsTimeAdd || 0;
  st.adsTime = Math.max(0.08, st.adsTime);
  st.soundRadius = d.soundRadius * st.soundMul;
  st.zeroable = !!st.reticle; // 조준경이 있으면 영점을 바꿀 수 있다. 아이언사이트는 고정
  st.ironZero = d.zero;
  st.zero = st.zeroable ? (BAL.mods.zeroOptions.includes(inst.zero) ? inst.zero : BAL.mods.zeroDefault) : d.zero;
  return st;
}
/** 다음 영점 거리 (조준경이 있을 때만) */
export function nextZero(inst) {
  const z = BAL.mods.zeroOptions;
  const cur = z.indexOf(inst.zero ?? BAL.mods.zeroDefault);
  inst.zero = z[(cur + 1) % z.length];
  return inst.zero;
}
/** 칸에 부품을 단다. 원래 있던 부품을 돌려준다(없으면 null) */
export function installMod(weapon, slot, modInst) {
  weapon.mods = weapon.mods || {};
  const old = weapon.mods[slot] || null;
  weapon.mods[slot] = modInst;
  return old;
}
export function removeMod(weapon, slot) { return installMod(weapon, slot, null); }
