// 루트 테이블 굴리기
import { LOOT, ITEMS, WEAPONS } from '../core/data.js';
import { randInt, pickWeighted, rand } from '../core/rng.js';
import { makeGrid, newItem, autoInsert } from './inventory.js';

/** bonus = 더 굴리는 횟수(높은 층 상자) */
export function rollLoot(tableId, bonus = 0) {
  const t = LOOT[tableId];
  const grid = makeGrid(t.size[0], t.size[1]);
  const n = randInt(t.rolls[0], t.rolls[1]) + bonus;
  const entries = t.entries.map(([id, weight, min, max]) => ({ id, weight, min, max }));
  for (let i = 0; i < n; i++) {
    const e = pickWeighted(entries);
    const def = ITEMS[e.id];
    const inst = newItem(e.id, { count: randInt(e.min, e.max) });
    if (def.type === 'mag') fillRandom(inst);
    if (def.type === 'weapon' && Math.random() < 0.5) loadWeaponRandom(inst);
    autoInsert([grid], inst);
  }
  return grid;
}

function fillRandom(mag) {
  const cal = ITEMS[mag.id].caliber;
  const ammo = Object.values(ITEMS).filter((d) => d.type === 'ammo' && d.caliber === cal);
  const n = Math.floor(ITEMS[mag.id].capacity * rand(0, 0.7));
  const a = ammo[Math.floor(Math.random() * ammo.length)].id;
  for (let i = 0; i < n; i++) mag.rounds.push(a);
}

function loadWeaponRandom(w) {
  const wd = WEAPONS[w.id];
  const a = wd.ammo[0];
  if (wd.magItem) {
    w.mag = newItem(wd.magItem);
    fillRandom(w.mag);
  } else {
    const n = randInt(0, wd.mag);
    for (let i = 0; i < n; i++) w.tube.push(a);
  }
}
