// 모든 게임 데이터(JSON)를 한 곳에서 읽는다. 나중에 Unity로 옮길 때도 같은 JSON을 쓴다.
import itemsJson from '../data/items.json' with { type: 'json' };
import weaponsJson from '../data/weapons.json' with { type: 'json' };
import ammoJson from '../data/ammo.json' with { type: 'json' };
import modsJson from '../data/mods.json' with { type: 'json' };
import balanceJson from '../data/balance.json' with { type: 'json' };
import enemiesJson from '../data/enemies.json' with { type: 'json' };
import lootJson from '../data/loot_tables.json' with { type: 'json' };
import tradersJson from '../data/traders.json' with { type: 'json' };
import questsJson from '../data/quests.json' with { type: 'json' };
import hideoutJson from '../data/hideout.json' with { type: 'json' };
import mapRiverside from '../data/map_riverside.json' with { type: 'json' };
import mapSatellite from '../data/map_satellite.json' with { type: 'json' };

export const ITEMS = Object.fromEntries(itemsJson.items.map((i) => [i.id, i]));
export const WEAPONS = weaponsJson.weapons;
export const AMMO = ammoJson.ammo;
export const MODS = modsJson.mods;
export const BAL = balanceJson;
export const ENEMIES = enemiesJson;
export const LOOT = lootJson.containers;
export const TRADERS = tradersJson;
export const QUESTS = questsJson.quests;
export const HIDEOUT = hideoutJson;
export const MAPS = { riverside: mapRiverside, satellite: mapSatellite };

export function item(id) {
  const it = ITEMS[id];
  if (!it) throw new Error(`알 수 없는 아이템: ${id}`);
  return it;
}
