// 두 번째 캐릭터: 실제 시간 쿨타임, 매번 무작위로 받는 허름한 장비, 사망·귀환 체력 규칙.
// 화면·레이드와 분리된 순수 로직이라 테스트할 수 있다.
import { BAL, WEAPONS, ITEMS } from '../core/data.js';
import { newItem, newLoadout, makeGrid, autoInsert, carryGrids, EQUIP_SLOTS } from './inventory.js';
import { pickWeighted, randInt, chance } from '../core/rng.js';
import { PART_IDS } from './body.js';

const S = BAL.scav;

export function scavState(profile) {
  if (!profile.scav) profile.scav = { readyAt: 0, kit: null, runs: 0 };
  return profile.scav;
}

/** 남은 쿨타임(밀리초). 0이면 나갈 수 있다 */
export function scavCooldownLeft(profile, now = Date.now()) {
  return Math.max(0, scavState(profile).readyAt - now);
}

export function startScavCooldown(profile, now = Date.now()) {
  scavState(profile).readyAt = now + S.cooldownMinutes * 60 * 1000;
}

/** 허름한 장비 한 벌: 권총(탄창 1~2개) 또는 펌프 샷건, 방어구 없음, 소형 배낭, 보안 컨테이너 없음 */
export function rollScavKit() {
  const lo = newLoadout('alpha');
  lo.secure = makeGrid(0, 0);
  lo.noSecure = true;
  const k = pickWeighted(S.kits);
  const w = WEAPONS[k.weapon];
  const gun = newItem(k.weapon);
  if (w.magItem) {
    const mags = randInt(k.mags[0], k.mags[1]);
    const fill = () => newItem(w.magItem, { rounds: Array(randInt(Math.ceil(w.mag * 0.5), w.mag)).fill(k.ammo) });
    gun.mag = fill();
    gun.chamber = gun.mag.rounds.pop();
    for (let i = 1; i < mags; i++) autoInsert(lo.pockets, fill());
  } else {
    const shells = randInt(k.shells[0], k.shells[1]);
    const inTube = Math.min(w.mag, Math.max(1, shells - 4));
    gun.tube = Array(inTube - 1).fill(k.ammo);
    gun.chamber = k.ammo;
    if (shells - inTube > 0) autoInsert(lo.pockets, newItem(k.ammo, { count: shells - inTube }));
  }
  lo.equip[ITEMS[k.weapon].slot === 'secondary' ? 'secondary' : 'primary'] = gun;
  lo.equip.backpack = newItem(S.backpack);
  for (const [id, p] of S.extras) if (chance(p)) autoInsert([...lo.pockets, ...lo.equip.backpack.grids], newItem(id));
  return lo;
}

/** 은신처에 보여 줄, 다음 출격에 받을 장비. 한 번 굴리면 출격할 때까지 그대로 */
export function scavKit(profile) {
  const s = scavState(profile);
  if (!s.kit) s.kit = rollScavKit();
  return s.kit;
}

/** 살아서 나오면 몸에 지닌 것을 모두 창고로. 자리가 없어 못 넣은 개수를 돌려준다 */
export function moveLoadoutToStash(lo, stash) {
  let lost = 0;
  const put = (inst) => { if (!autoInsert([stash], inst)) lost++; };
  for (const g of carryGrids(lo)) for (const o of [...g.items]) put(o);
  for (const s of EQUIP_SLOTS) {
    const inst = lo.equip[s];
    if (!inst) continue;
    // 배낭·조끼는 안을 비운 뒤 통째로
    if (inst.grids) for (const g of inst.grids) g.items.length = 0;
    put(inst);
  }
  return lost;
}

/** 본 캐릭터가 죽거나 실종됐을 때 돌아오는 몸: 모든 부위 최대치의 30%, 파괴된 팔·다리는 1 */
export function healthAfterDeath(body) {
  const hp = {}, max = { ...body.max };
  for (const p of PART_IDS) {
    const vital = BAL.body.parts[p].vital;
    hp[p] = !vital && body.hp[p] <= 0 ? 1 : Math.max(1, Math.round(max[p] * BAL.death.hpFrac));
  }
  return { hp, max };
}
