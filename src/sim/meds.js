// 구급상자 내구도(치료 포인트). 한 번 쓰면 사라지지 않고, 치료한 만큼 포인트가 깎인다.
// 체력 1 = 1포인트, 출혈 = bleedCost, 골절 = fractureCost(군용 응급 키트만). 0이 되면 사라진다.
// 한 번 쓰면 출혈부터 막고(골절 고칠 수 있으면 그다음), 가장 많이 다친 부위부터 체력을 채운다.
import { ITEMS } from '../core/data.js';
import { PART_IDS } from './body.js';

export const medLeft = (inst) => inst.medHp ?? ITEMS[inst.id].medHp;

/** 이 구급상자로 지금 고칠 게 있나 */
export function medNeeds(body, inst) {
  const d = ITEMS[inst.id];
  if (body.bleeding().length) return true;
  if (d.fractureCost && body.fractured().length) return true;
  return !!worstPart(body);
}
/** 체력이 가장 많이 빠진 부위(비율 기준). 파괴된 부위는 수술 키트 전에는 못 채운다 */
export function worstPart(body) {
  let best = null, bf = 1;
  for (const p of PART_IDS) {
    if (body.hp[p] <= 0 || body.hp[p] >= body.max[p] - 0.01) continue;
    const f = body.hp[p] / body.max[p];
    if (f < bf) { bf = f; best = p; }
  }
  return best;
}
function spend(inst, n) {
  const left = medLeft(inst);
  const used = Math.min(left, n);
  inst.medHp = left - used;
  return used;
}

/**
 * 치료 한 단계(dt초). st = 치료 진행 상태(처음엔 {}). 반환 { done, empty, note }
 * done: 더 고칠 게 없거나 포인트가 다 떨어짐. empty: 포인트가 0이 되어 사라져야 함
 */
export function medStep(body, inst, st, dt) {
  const d = ITEMS[inst.id];
  let note = null;
  if (medLeft(inst) <= 0) return { done: true, empty: true };
  // 하고 있던 일(출혈·골절)이 있으면 시간을 채운다
  if (!st.task) {
    const bl = body.bleeding();
    if (bl.length) st.task = { kind: 'bleed', part: bl[0], t: 0, dur: d.bleedSeconds || 2.5 };
    else if (d.fractureCost && body.fractured().length) st.task = { kind: 'fracture', part: body.fractured()[0], t: 0, dur: d.fractureSeconds || 4 };
  }
  if (st.task) {
    const k = st.task;
    k.t += dt;
    if (k.t >= k.dur) {
      if (k.kind === 'bleed') { spend(inst, d.bleedCost); delete body.bleed[k.part]; note = '출혈을 막았다'; }
      else { spend(inst, d.fractureCost); delete body.fracture[k.part]; note = '골절을 고정했다'; }
      st.task = null;
    }
    return { done: medLeft(inst) <= 0 || !medNeeds(body, inst), empty: medLeft(inst) <= 0, note };
  }
  // 체력 채우기: 가장 다친 부위부터
  const p = worstPart(body);
  if (!p) return { done: true, empty: medLeft(inst) <= 0 };
  const want = Math.min((d.healPerSecond || 20) * dt, body.max[p] - body.hp[p]);
  body.hp[p] += spend(inst, want);
  return { done: medLeft(inst) <= 0 || !medNeeds(body, inst), empty: medLeft(inst) <= 0 };
}
