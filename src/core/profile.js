// 저장 데이터(브라우저 localStorage). 은신처 창고, 장비, 돈, 상인 신뢰도, 퀘스트, 피폭, 체력.
import { BAL, ITEMS } from './data.js';
import { makeGrid, newItem, newLoadout, autoInsert, place } from '../sim/inventory.js';
import { hideoutState, migrateHideout, applyStashSize } from '../sim/hideout.js';

const KEY = 'game-thought.profile.v1';

export function newProfile() {
  const p = {
    version: 1,
    money: 60000,
    stash: makeGrid(BAL.player.stash.w, BAL.player.stash.h),
    loadout: newLoadout('alpha'),
    secureTier: 'alpha',
    rep: { neutral: 0, doctor: 0, technician: 0, gunsmith: 0 },
    quests: {},
    dose: 0,
    health: null,
    stats: { raids: 0, extracted: 0, died: 0, kills: 0 },
    seenIntro: false,
  };
  hideoutState(p); // 은신처 시설(처음엔 계단·개찰구·매표소 창고·승강장 일부만)
  // 시작 장비: 권총(탄창 장전) + 샷건 + 조끼 + 소형 배낭 + 기본 의약품
  const lo = p.loadout;
  const pistol = newItem('pistol_pm9');
  pistol.mag = newItem('mag_pm9', { rounds: Array(15).fill('ammo_9_fmj') });
  pistol.chamber = pistol.mag.rounds.pop();
  lo.equip.secondary = pistol;
  const sg = newItem('shotgun_p12', { tube: Array(5).fill('ammo_12_buck'), chamber: 'ammo_12_buck' });
  lo.equip.primary = sg;
  lo.equip.rig = newItem('rig_basic');
  lo.equip.backpack = newItem('bp_small');
  autoInsert(lo.equip.rig.grids, newItem('mag_pm9', { rounds: Array(15).fill('ammo_9_fmj') }));
  autoInsert(lo.equip.rig.grids, newItem('ammo_12_buck', { count: 14 }));
  autoInsert(lo.pockets, newItem('bandage'));
  autoInsert(lo.pockets, newItem('bandage'));
  autoInsert(lo.pockets, newItem('splint'));
  const stashItems = [['ammo_9_fmj', 50], ['ammo_12_buck', 20], ['mag_pm9', 1], ['iodine', 1], ['painkiller', 1], ['canned_food', 1], ['bolts', 3], ['wires', 2]];
  for (const [id, count] of stashItems) {
    if (ITEMS[id].stack) autoInsert([p.stash], newItem(id, { count }));
    else for (let i = 0; i < count; i++) autoInsert([p.stash], newItem(id));
  }
  return p;
}

export function loadProfile() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw);
      migrateHideout(p);
      if (p.loadout?.equip && !('nvg' in p.loadout.equip)) p.loadout.equip.nvg = null; // 야간투시경 칸(F)
      applyStashSize(p);
      return p;
    }
  } catch (e) { console.warn('저장 데이터를 읽지 못함', e); }
  return newProfile();
}

export function saveProfile(p) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) { console.warn('저장 실패', e); }
}

export function resetProfile() {
  localStorage.removeItem(KEY);
  return newProfile();
}

export function traderLevel(profile, traderId, levels) {
  const r = profile.rep[traderId] || 0;
  let lv = 1;
  levels.forEach((min, i) => { if (r >= min) lv = i + 1; });
  return lv;
}
export { place };
