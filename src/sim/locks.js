// 열쇠와 잠긴 문·금고. 맵 JSON 의 locks 와 balance.doors 만 읽는 순수 로직이라 다른 맵·Unity 에서도 그대로 쓴다.
//  map.locks[id] = { name, kind, key, room? }  kind → BAL.doors.kinds[kind] = { name, kicks }
//  열쇠 아이템(type 'key')은 uses(최대 사용 횟수)를 갖고, 인스턴스는 남은 횟수 inst.uses 를 갖는다.
import { BAL, ITEMS } from '../core/data.js';
import { findItems, removeFrom } from './inventory.js';

export function lockInfo(map, id) {
  const l = map.locks?.[id];
  if (!l || typeof l !== 'object') throw new Error(`맵 ${map.id}: 알 수 없는 잠금 ${id}`);
  const kind = BAL.doors.kinds[l.kind];
  if (!kind) throw new Error(`잠금 ${id}: 알 수 없는 문 종류 ${l.kind}`);
  return { id, ...l, kindDef: kind, kicks: kind.kicks || 0 };
}

/** 맵의 모든 잠금 id (_doc 같은 설명 칸은 뺀다) */
export function lockIds(map) {
  return Object.keys(map.locks || {}).filter((k) => !k.startsWith('_'));
}

/** 남은 횟수 (예전 저장본처럼 uses 가 없으면 새것으로 본다) */
export function usesLeft(inst) {
  return inst.uses ?? ITEMS[inst.id].uses ?? 0;
}

/** 들고 있는 열쇠 중 이 열쇠: 많이 닳은 것부터 쓴다 */
export function findKey(grids, keyId) {
  let best = null;
  for (const { grid, inst } of findItems(grids, (o) => o.id === keyId && usesLeft(o) > 0)) {
    if (!best || usesLeft(inst) < usesLeft(best.inst)) best = { grid, inst };
  }
  return best;
}

/** 열쇠를 한 번 쓴다. 0회가 되면 부러져 없어진다. 반환: null(열쇠 없음) 또는 { left, broke, name } */
export function useKey(grids, keyId) {
  const f = findKey(grids, keyId);
  if (!f) return null;
  f.inst.uses = usesLeft(f.inst) - 1;
  const broke = f.inst.uses <= 0;
  if (broke) removeFrom(f.grid, f.inst);
  return { left: Math.max(0, f.inst.uses), broke, name: ITEMS[keyId].name };
}

/** 문 한 번 차기. state = { kicks } 를 고친다. 낡은 문은 정해진 횟수(확률 아님)를 채우면 열린다. 철문·금고는 안 열린다 */
export function kickDoor(state, lock) {
  const need = lock.kicks || 0;
  if (!need) return { kickable: false, opened: false };
  state.kicks = (state.kicks || 0) + 1;
  return { kickable: true, opened: state.kicks >= need, left: Math.max(0, need - state.kicks) };
}

/** 점 (x, z) 가 잠긴 방 안인가. open = 이미 연 잠금 id 모음 */
export function lockedRoomAt(map, x, z, open = null) {
  for (const id of lockIds(map)) {
    const r = map.locks[id].room;
    if (!r || open?.has(id)) continue;
    if (x > r[0] && x < r[2] && z > r[1] && z < r[3]) return id;
  }
  return null;
}
