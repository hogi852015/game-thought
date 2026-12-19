// 격자(테트리스) 인벤토리 모델. 화면과 분리된 순수 로직이라 테스트와 이식이 쉽다.
import { ITEMS, WEAPONS, BAL, item as itemDef } from '../core/data.js';

let uidCounter = 0;
export const newUid = () => `i${Date.now().toString(36)}${(uidCounter++).toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;

export function makeGrid(w, h) {
  return { w, h, items: [] };
}

/** 아이템 인스턴스를 만든다. 컨테이너(조끼·가방)는 안쪽 격자를, 총은 탄창·약실 상태를 갖는다. */
export function newItem(id, opts = {}) {
  const def = itemDef(id);
  const inst = { uid: newUid(), id, x: 0, y: 0, rot: false };
  if (def.stack) inst.count = Math.min(opts.count ?? def.stack, def.stack);
  if (def.grids) inst.grids = def.grids.map(([w, h]) => makeGrid(w, h));
  if (def.type === 'mag') inst.rounds = opts.rounds ? [...opts.rounds] : [];
  if (def.type === 'weapon') {
    const w = WEAPONS[id];
    inst.chamber = opts.chamber ?? null;
    if (w.magItem) inst.mag = opts.mag ?? null;
    else inst.tube = opts.tube ? [...opts.tube] : [];
    inst.mods = opts.mods ?? {}; // 개조 칸 → 부품 인스턴스(부품도 mods 를 가질 수 있다)
  }
  if (def.durability) inst.dur = opts.dur ?? def.durability;
  if (def.type === 'mask') inst.filter = opts.filter ?? 0;
  if (def.type === 'mod') inst.mods = {};
  if (def.uses) inst.uses = opts.uses ?? def.uses; // 열쇠: 남은 사용 횟수
  return inst;
}

export function sizeOf(inst, rot = inst.rot) {
  const d = ITEMS[inst.id];
  return rot ? [d.h, d.w] : [d.w, d.h];
}

export function canPlace(grid, inst, x, y, rot = inst.rot, ignore = inst) {
  const [w, h] = sizeOf(inst, rot);
  if (x < 0 || y < 0 || x + w > grid.w || y + h > grid.h) return false;
  for (const o of grid.items) {
    if (o === ignore) continue;
    const [ow, oh] = sizeOf(o);
    if (x < o.x + ow && x + w > o.x && y < o.y + oh && y + h > o.y) return false;
  }
  return true;
}

export function itemAt(grid, x, y) {
  for (const o of grid.items) {
    const [ow, oh] = sizeOf(o);
    if (x >= o.x && x < o.x + ow && y >= o.y && y < o.y + oh) return o;
  }
  return null;
}

export function place(grid, inst, x, y, rot = inst.rot) {
  inst.x = x; inst.y = y; inst.rot = rot;
  if (!grid.items.includes(inst)) grid.items.push(inst);
}

export function removeFrom(grid, inst) {
  const i = grid.items.indexOf(inst);
  if (i >= 0) grid.items.splice(i, 1);
  return i >= 0;
}

export function findSpot(grid, inst) {
  for (const rot of [inst.rot, !inst.rot]) {
    const [w, h] = sizeOf(inst, rot);
    for (let y = 0; y <= grid.h - h; y++)
      for (let x = 0; x <= grid.w - w; x++)
        if (canPlace(grid, inst, x, y, rot, null)) return { x, y, rot };
  }
  return null;
}

/** 같은 탄약끼리 먼저 합치고, 남으면 빈 자리에 넣는다. 다 넣으면 true. */
export function autoInsert(grids, inst) {
  const def = ITEMS[inst.id];
  if (def.stack) {
    for (const g of grids)
      for (const o of g.items)
        if (o.id === inst.id && o !== inst && o.count < def.stack) {
          const n = Math.min(def.stack - o.count, inst.count);
          o.count += n; inst.count -= n;
          if (inst.count <= 0) return true;
        }
  }
  for (const g of grids) {
    const s = findSpot(g, inst);
    if (s) { place(g, inst, s.x, s.y, s.rot); return true; }
  }
  return false;
}

/** 아이템 하나의 무게(안에 든 것 포함). */
export function weightOf(inst) {
  const d = ITEMS[inst.id];
  let w = d.weight * (d.stack ? inst.count : 1);
  if (inst.grids) for (const g of inst.grids) for (const o of g.items) w += weightOf(o);
  if (inst.rounds) w += inst.rounds.length * 0.012;
  if (inst.mag) w += weightOf(inst.mag);
  if (inst.mods) for (const m of Object.values(inst.mods)) if (m) w += weightOf(m);
  return w;
}

export const EQUIP_SLOTS = ['primary', 'secondary', 'helmet', 'armor', 'rig', 'backpack', 'mask', 'suit', 'nvg'];
export const SLOT_NAMES = { primary: '주무기', secondary: '보조무기', helmet: '헬멧', armor: '방탄복', rig: '조끼', backpack: '배낭', mask: '방독면', suit: '방호복', nvg: '야간투시경' };

export function newLoadout(secureTier = 'alpha') {
  const [sw, sh] = BAL.player.secureSizes[secureTier];
  return {
    equip: Object.fromEntries(EQUIP_SLOTS.map((s) => [s, null])),
    pockets: BAL.player.pockets.map(([w, h]) => makeGrid(w, h)),
    secure: makeGrid(sw, sh),
  };
}

/** 몸에 걸친 모든 격자(주머니 → 조끼 → 배낭 순서). 재장전은 앞의 둘에서만 탄창을 찾는다. */
export function carryGrids(lo, { includeBackpack = true, includeSecure = false } = {}) {
  const g = [...lo.pockets];
  if (lo.equip.rig) g.push(...lo.equip.rig.grids);
  if (includeBackpack && lo.equip.backpack) g.push(...lo.equip.backpack.grids);
  if (includeSecure) g.push(lo.secure);
  return g;
}

export function loadoutWeight(lo) {
  let w = 0;
  for (const s of EQUIP_SLOTS) if (lo.equip[s]) w += weightOf(lo.equip[s]);
  for (const g of [...lo.pockets, lo.secure]) for (const o of g.items) w += weightOf(o);
  return w;
}

/** 격자들에서 조건에 맞는 아이템을 찾는다. [{grid, inst}] */
export function findItems(grids, pred) {
  const out = [];
  for (const g of grids) for (const o of g.items) if (pred(o)) out.push({ grid: g, inst: o });
  return out;
}

export function countItem(grids, id) {
  let n = 0;
  for (const { inst } of findItems(grids, (o) => o.id === id)) n += inst.count ?? 1;
  return n;
}

/** n개를 꺼내 없앤다(스택은 수량만 줄임). 성공하면 true. */
export function consumeItem(grids, id, n = 1) {
  if (countItem(grids, id) < n) return false;
  for (const { grid, inst } of findItems(grids, (o) => o.id === id)) {
    if (n <= 0) break;
    if (inst.count != null) {
      const take = Math.min(inst.count, n);
      inst.count -= take; n -= take;
      if (inst.count <= 0) removeFrom(grid, inst);
    } else { removeFrom(grid, inst); n -= 1; }
  }
  return true;
}

export function slotAccepts(slot, inst) {
  const d = ITEMS[inst.id];
  if (slot === 'primary') return d.type === 'weapon';
  if (slot === 'secondary') return d.type === 'weapon' && d.slot === 'secondary';
  return d.slot === slot;
}

/** 보안 컨테이너에 넣을 수 있는가: 총기와 방어구, 큰 장비는 안 된다. */
export function secureAccepts(inst) {
  const def = ITEMS[inst.id], t = def.type;
  if (def.noSecure) return false; // 발전소 대형 퓨즈 같은 맵 진행 물건
  return !['weapon', 'armor', 'helmet', 'rig', 'backpack', 'suit'].includes(t);
}

/** 가방·조끼는 비어 있을 때만 다른 가방 안에 넣을 수 있다. 자기 안에는 못 넣는다. */
export function gridAccepts(grid, inst, ownerIsItem) {
  if (inst.grids && inst.grids.includes(grid)) return false;
  if (ownerIsItem && inst.grids && inst.grids.some((g) => g.items.length)) return false;
  return true;
}

// ---------- 탄창 ----------
export function magCapacity(mag) {
  return ITEMS[mag.id].capacity;
}
/** 탄창에 맞는 탄인가 */
export function ammoFitsMag(ammoId, mag) {
  return ITEMS[ammoId].caliber === ITEMS[mag.id].caliber;
}
/** 이 총에 끼울 수 있는 탄창인가 (기본 탄창 + 장탄창 등) */
export function magFitsWeapon(magId, weaponId) {
  const w = WEAPONS[weaponId];
  return !!w.magItem && (w.mags || [w.magItem]).includes(magId);
}
export function ammoFitsWeapon(ammoId, weaponId) {
  return WEAPONS[weaponId].ammo.includes(ammoId);
}
/** 탄창 잔량을 대략적인 말로 바꾼다 (탄창 확인 키) */
export function magLevelText(n, cap) {
  const f = cap ? n / cap : 0;
  for (const [min, text] of BAL.magazines.levels) if (f >= min && (min > 0 || n === 0)) return text;
  return '얼마 안 남음';
}

export function cloneDeep(o) {
  return JSON.parse(JSON.stringify(o));
}

export function itemValue(inst) {
  const d = ITEMS[inst.id];
  let v = d.price * (d.stack ? inst.count : 1);
  if (inst.dur != null && d.durability) v *= 0.4 + 0.6 * (inst.dur / d.durability);
  if (d.uses) v *= 0.3 + 0.7 * ((inst.uses ?? d.uses) / d.uses); // 닳은 열쇠는 싸다
  if (d.medHp) v *= 0.2 + 0.8 * ((inst.medHp ?? d.medHp) / d.medHp); // 많이 쓴 구급상자는 싸다
  if (inst.grids) for (const g of inst.grids) for (const o of g.items) v += itemValue(o);
  if (inst.mag) v += itemValue(inst.mag);
  if (inst.mods) for (const m of Object.values(inst.mods)) if (m) v += itemValue(m);
  if (inst.rounds) for (const r of inst.rounds) v += ITEMS[r].price;
  if (inst.tube) for (const r of inst.tube) v += ITEMS[r].price;
  if (inst.chamber) v += ITEMS[inst.chamber].price;
  return Math.round(v);
}
