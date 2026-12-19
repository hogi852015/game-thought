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

/** 방어구 재질 정보(없으면 무난한 복합재로 친다) */
export function materialOf(armorInst) {
  const m = ITEMS[armorInst.id].material || 'composite';
  return { id: m, ...A.materials[m] };
}
/**
 * 도탄 각도: 면의 수직에서 잰 입사각이 이 값(도)보다 크면 튕긴다. 확률이 아니라 각도로만 정한다.
 * 관통력이 방호값보다 셀수록 더 비스듬해야 튕긴다. 튕기지 않는 재질이면 null.
 */
export function ricochetAngle(armorInst, pen) {
  const mat = materialOf(armorInst);
  if (mat.ricochetDeg == null) return null;
  return Math.min(A.ricochetMaxDeg, mat.ricochetDeg + Math.max(0, pen - protectionOf(armorInst)) * A.ricochetPenDeg);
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
export function resolveHit({ ammoId, part, armorInst, dist = 0, falloff = null, speedK = 1, incidence = null, rng = Math.random }) {
  const a = AMMO[ammoId];
  let dmg = a.damage * falloffMul(falloff, dist) * speedK;
  const pen = a.penetration * speedK;
  let penetrated = true, blocked = false;
  if (armorInst && armorInst.dur > 0) {
    const mat = materialOf(armorInst);
    // 도탄: 비스듬히 맞으면 관통 판정 없이 튕겨 나간다(내구도는 조금만, 몸엔 거의 안 들어간다)
    const ric = incidence == null ? null : ricochetAngle(armorInst, pen);
    if (ric != null && incidence > ric) {
      armorInst.dur = Math.max(0, armorInst.dur - a.damage * speedK * a.armorDamage * A.ricochetDurLoss * mat.durLossMul);
      return { damage: dmg * A.ricochetDamage, penetrated: false, blocked: true, ricochet: true, bleed: false, fracture: false, armored: true };
    }
    const prot = protectionOf(armorInst);
    penetrated = rng() < penetrationChance(pen, prot);
    blocked = !penetrated;
    const loss = a.damage * speedK * a.armorDamage * (penetrated ? A.durLossPenetrated : A.durLossBlocked) * mat.durLossMul;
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
