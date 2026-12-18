// 피해 계산: 방어구 관통, 남은 탄속, 부위별 체력. 기획서 '전투' 섹션의 공식을 그대로 옮겼다.
// 거리 감쇠 표 대신 탄도(sim/ballistics.js)가 준 speedK(남은 속도 ÷ 기준 초속)를 피해·관통력에 곱한다.
import { BAL, AMMO, ITEMS } from '../core/data.js';
import { clamp } from '../core/rng.js';

const A = BAL.armor;

/** 방어구의 현재 방호값. 내구도가 깎이면 같이 떨어진다. */
export function protectionOf(armorInst) {
  if (!armorInst) return 0;
  const d = ITEMS[armorInst.id];
  const base = d.class * A.protectionPerClass;
  const f = d.durability ? armorInst.dur / d.durability : 1;
  return base * (A.minProtectionAtZeroDurability + (1 - A.minProtectionAtZeroDurability) * f);
}

/** 관통 확률 = 0.5 + (관통력 − 방호값) ÷ 20, 5%~95% */
export function penetrationChance(pen, protection) {
  return clamp(A.penBase + (pen - protection) / A.penDivisor, A.penMin, A.penMax);
}

export function falloffMul(falloff, dist) {
  if (!falloff || !falloff.length) return 1;
  let prevD = 0, prevM = 1;
  for (const [d, m] of falloff) {
    if (dist <= d) return prevM + (m - prevM) * ((dist - prevD) / Math.max(1e-6, d - prevD));
    prevD = d; prevM = m;
  }
  return falloff[falloff.length - 1][1];
}

/**
 * 탄 한 알이 부위에 맞았을 때. armorInst 는 그 부위를 덮는 방어구(조끼=몸통, 헬멧=머리) 또는 null.
 * 반환값의 damage 를 Body.applyDamage 에 넘긴다. armorInst.dur 는 여기서 깎는다.
 */
export function resolveHit({ ammoId, part, armorInst, dist = 0, falloff = null, speedK = 1, rng = Math.random }) {
  const a = AMMO[ammoId];
  let dmg = a.damage * falloffMul(falloff, dist) * speedK;
  const pen = a.penetration * speedK;
  let penetrated = true, blocked = false;
  if (armorInst && armorInst.dur > 0) {
    const prot = protectionOf(armorInst);
    penetrated = rng() < penetrationChance(pen, prot);
    blocked = !penetrated;
    const loss = a.damage * speedK * a.armorDamage * (penetrated ? A.durLossPenetrated : A.durLossBlocked);
    armorInst.dur = Math.max(0, armorInst.dur - loss);
    dmg *= penetrated ? A.penetratedDamage : A.blockedDamage;
  }
  const bleed = !blocked && rng() < a.bleed;
  const limb = part.startsWith('arm') || part.startsWith('leg');
  const fracture = !blocked && limb && rng() < BAL.body.fractureChance;
  return { damage: dmg, penetrated, blocked, bleed, fracture, armored: !!armorInst };
}

/** 어떤 부위를 어떤 방어구가 막는가 */
export function armorForPart(equip, part) {
  if (part === 'thorax') return equip.armor || null;
  if (part === 'head') return equip.helmet || null;
  return null;
}
