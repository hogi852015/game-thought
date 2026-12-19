// 은신처 시설 규칙(화면과 무관): 레벨·짓기 비용, 발전기 연료(실제 시간), 의무실 회복, 창고 크기, 제작, 방어구 수리.
// 저장: profile.hideout = { levels: {시설: 레벨}, fuel: 남은 가동 초, lastTick: ms, away: 레이드 중인지 }
import { HIDEOUT, ITEMS, BAL } from '../core/data.js';
import { newItem, autoInsert, countItem, consumeItem, cloneDeep } from './inventory.js';
import { PART_IDS } from './body.js';

export const FACILITIES = HIDEOUT.facilities;
export const BUILDABLE = Object.keys(FACILITIES).filter((id) => !FACILITIES[id].planned);

export function hideoutState(p) {
  if (!p.hideout) p.hideout = { levels: {}, fuel: 0, lastTick: Date.now(), away: false };
  const h = p.hideout;
  for (const id of Object.keys(FACILITIES)) if (h.levels[id] == null) h.levels[id] = 0;
  return h;
}

/** 이전 저장(은신처 시설 전)을 이어받는다: 원래 은신처에서 바로 하던 총 개조는 계속 되게 작업대 1레벨을 준다 */
export function migrateHideout(p) {
  if (p.hideout) return false;
  const old = (p.stats?.raids || 0) > 0 || p.seenIntro;
  hideoutState(p);
  if (old) p.hideout.levels.workbench = 1;
  return old;
}

export const level = (p, id) => hideoutState(p).levels[id] || 0;
export const maxLevel = (id) => FACILITIES[id].levels.length;
/** 지금 레벨의 수치(0레벨이면 null) */
export function levelDef(p, id) { const lv = level(p, id); return lv ? FACILITIES[id].levels[lv - 1] : null; }
export function nextDef(p, id) { return FACILITIES[id].levels[level(p, id)] || null; }

/** 다음 레벨을 지을 수 있나. 아이템은 창고에 있는 것만 센다 */
export function buildCheck(p, id) {
  const f = FACILITIES[id];
  if (f.planned) return { ok: false, missing: ['다음 단계에 짓는다'] };
  const nd = nextDef(p, id);
  if (!nd) return { ok: false, missing: ['최고 레벨'], max: true };
  const missing = [];
  if (p.money < nd.cost.money) missing.push(`₽${(nd.cost.money - p.money).toLocaleString()} 부족`);
  for (const [it, n] of nd.cost.items) { const have = countItem([p.stash], it); if (have < n) missing.push(`${ITEMS[it].name} ${have}/${n}`); }
  for (const [fid, lv] of nd.requires) if (level(p, fid) < lv) missing.push(`${FACILITIES[fid].name} ${lv}레벨 필요`);
  return { ok: missing.length === 0, missing };
}
export function build(p, id) {
  const c = buildCheck(p, id);
  if (!c.ok) return c;
  const nd = nextDef(p, id);
  p.money -= nd.cost.money;
  for (const [it, n] of nd.cost.items) consumeItem([p.stash], it, n);
  hideoutState(p).levels[id]++;
  if (id === 'stash') applyStashSize(p);
  return { ok: true, level: level(p, id) };
}

// ---------- 발전기 ----------
export const hasGenerator = (p) => level(p, 'generator') > 0;
export const powered = (p) => hasGenerator(p) && hideoutState(p).fuel > 0;
export const secondsPerCan = (p) => (levelDef(p, 'generator')?.fuelHoursPerCan || 0) * 3600;
export const fuelCapacity = (p) => (levelDef(p, 'generator')?.tankCans || 0) * secondsPerCan(p);
export function canAddFuel(p) {
  if (!hasGenerator(p)) return { ok: false, why: '발전기가 없다' };
  if (countItem([p.stash], HIDEOUT.fuelItem) < 1) return { ok: false, why: '창고에 연료통이 없다' };
  if (hideoutState(p).fuel > fuelCapacity(p) - secondsPerCan(p) + 1) return { ok: false, why: '연료 탱크가 가득 찼다' };
  return { ok: true };
}
export function addFuel(p) {
  const c = canAddFuel(p);
  if (!c.ok) return c;
  consumeItem([p.stash], HIDEOUT.fuelItem, 1);
  const h = hideoutState(p);
  h.fuel = Math.min(fuelCapacity(p), h.fuel + secondsPerCan(p));
  return { ok: true };
}
/** 이 시설이 지금 제 기능을 하나(전기가 필요한 레벨이면 전기가 있어야) */
export function working(p, id) {
  const d = levelDef(p, id);
  if (!d) return false;
  return !d.needsPower || powered(p);
}

// ---------- 시간 흐름 ----------
/**
 * 실제 시간이 흐른 만큼 연료를 태우고, 의무실이 있으면 몸을 회복한다.
 * 레이드에 나가 있는 동안(away)에도 연료는 닳지만 몸은 은신처에 없으니 회복하지 않는다.
 * 반환: { burned, healed, dose } (초, 체력, 피폭 감소량)
 */
export function tick(p, now = Date.now()) {
  const h = hideoutState(p);
  const dt = Math.max(0, (now - (h.lastTick || now)) / 1000);
  h.lastTick = now;
  if (!dt) return { burned: 0, healed: 0, dose: 0 };
  let poweredSecs = 0;
  if (hasGenerator(p) && h.fuel > 0) { poweredSecs = Math.min(dt, h.fuel); h.fuel = Math.max(0, h.fuel - dt); }
  const out = { burned: poweredSecs, healed: 0, dose: 0 };
  const md = levelDef(p, 'medbay');
  if (h.away || !md || poweredSecs <= 0) return out;
  out.healed = healBody(p, md.healPerMinute * poweredSecs / 60);
  if (md.dosePerHour && p.dose > 0) { const d = Math.min(p.dose, md.dosePerHour * poweredSecs / 3600); p.dose -= d; out.dose = d; }
  return out;
}
/** amount 만큼 다친 부위에 나눠 채운다(가장 많이 다친 곳부터). 파괴(0 이하) 부위는 못 살린다 */
export function healBody(p, amount) {
  if (!p.health || amount <= 0) return 0;
  const { hp, max } = p.health;
  let left = amount, healed = 0;
  for (let guard = 0; guard < 20 && left > 1e-6; guard++) {
    const hurt = PART_IDS.filter((k) => hp[k] > 0 && hp[k] < max[k]);
    if (!hurt.length) break;
    const share = left / hurt.length;
    for (const k of hurt) { const add = Math.min(share, max[k] - hp[k]); hp[k] += add; left -= add; healed += add; }
  }
  if (PART_IDS.every((k) => hp[k] >= max[k] - 1e-6) && PART_IDS.every((k) => max[k] >= BAL.body.parts[k].hp)) p.health = null;
  return healed;
}
/** 레이드에 나갈 때·돌아올 때. 나가 있는 동안 회복은 없다 */
export function setAway(p, away, now = Date.now()) { tick(p, now); hideoutState(p).away = away; }

// ---------- 창고 ----------
export function stashRows(p) { return levelDef(p, 'stash')?.stashRows || BAL.player.stash.h; }
/** 창고 격자를 시설 레벨에 맞춘다(줄이지는 않는다). 트랜짓 전송칸 등 다른 곳은 그대로 profile.stash 에 넣으면 된다 */
export function applyStashSize(p) {
  const rows = stashRows(p);
  if (p.stash.h < rows) p.stash.h = rows;
  return p.stash;
}

// ---------- 제작 ----------
export function recipesFor(id) { return HIDEOUT.recipes.filter((r) => r.facility === id); }
export function craftCheck(p, r) {
  const missing = [];
  if (level(p, r.facility) < r.level) missing.push(`${FACILITIES[r.facility].name} ${r.level}레벨`);
  else if (!working(p, r.facility)) missing.push('전기 필요');
  if (p.money < r.money) missing.push('돈 부족');
  for (const [it, n] of r.items) { const have = countItem([p.stash], it); if (have < n) missing.push(`${ITEMS[it].name} ${have}/${n}`); }
  return { ok: !missing.length, missing };
}
export function craft(p, r) {
  const c = craftCheck(p, r);
  if (!c.ok) return c;
  const [id, n] = r.out;
  const outs = ITEMS[id].stack ? [newItem(id, { count: n })] : Array.from({ length: n }, () => newItem(id));
  // 자리가 있는지 먼저 본다(재료를 쓰기 전에)
  const test = cloneDeep(p.stash);
  for (const o of outs) if (!autoInsert([test], cloneDeep(o))) return { ok: false, missing: ['창고에 자리가 없다'] };
  p.money -= r.money;
  for (const [it, k] of r.items) consumeItem([p.stash], it, k);
  for (const o of outs) autoInsert([p.stash], o);
  return { ok: true };
}

// ---------- 방어구 수리 ----------
/** 최대 내구도(수리할 때마다 줄어든다) */
export const maxDur = (inst) => inst.maxDur ?? ITEMS[inst.id].durability;
export function repairQuote(p, inst) {
  const d = ITEMS[inst.id];
  if (!d.durability || inst.dur == null) return null;
  const wb = levelDef(p, 'workbench');
  const loss = wb?.repairLoss;
  const missing = maxDur(inst) - inst.dur;
  if (missing < 0.5) return { ok: false, why: '고칠 데가 없다', missing };
  if (loss == null) return { ok: false, why: '작업대 2레벨이 필요하다', missing };
  if (!working(p, 'workbench')) return { ok: false, why: '전기가 없다', missing };
  // 재질마다 수리로 상하는 정도가 다르다(세라믹은 많이, 강철·아라미드는 적게)
  const matLoss = BAL.armor.materials[d.material || 'composite']?.repairLossMul ?? 1;
  const newMax = Math.max(1, maxDur(inst) - missing * loss * matLoss);
  const price = Math.round(missing * HIDEOUT.repairMoneyPerPoint * (d.class || 3) / 3);
  return { ok: p.money >= price, why: p.money >= price ? null : '돈 부족', missing, newMax, price, loss };
}
export function repair(p, inst) {
  const q = repairQuote(p, inst);
  if (!q?.ok) return q;
  p.money -= q.price;
  inst.maxDur = Math.round(q.newMax * 10) / 10;
  inst.dur = inst.maxDur;
  return q;
}

/** 은신처에서 총 개조를 할 수 있나 */
export const canModInHideout = (p) => level(p, 'workbench') >= 1;
/** 사격장 표적 거리 목록(지은 레벨 기준) */
export const rangeTargets = (p) => levelDef(p, 'range')?.targets || [];
/** 이 방이 열렸나(2D 배치도·3D 공통) */
export function roomOpen(p, room) {
  if (room.start || !room.opens) return true;
  return level(p, room.opens) >= (room.lv || 1);
}
