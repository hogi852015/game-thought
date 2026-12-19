import { withStructures } from '../raid/structures.js';
// 매판 배치 굴리기: 적 분대는 구역별 후보 자리 중 일부에, 상자는 묶음별로 일부만, 희귀 상자는 확률로 나온다.
// 맵 JSON(enemyGroups, containers[].chance/group, lootGroups)만 읽는 순수 함수라 Unity로 옮겨도 그대로 쓴다.

function shuffled(list, rng) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const intIn = ([a, b], rng) => a + Math.floor(rng() * (b - a + 1));

/** 이번 판 적 배치: [{faction, squad, pos:[x,z], patrolRadius, route}]. route = 분대가 순서대로 도는 경로 지점 [[x,z],...] (PMC 순찰 분대), leash = 처음 자리에서 이 거리 밖으로는 쫓아가지 않음(경비 분대) */
export function rollEnemies(map, rng = Math.random) {
  const out = [];
  for (const g of map.enemyGroups || []) {
    if (g.chance != null && rng() >= g.chance) continue;
    const spots = g.sites ? g.sites[Math.floor(rng() * g.sites.length)] : g.spots;
    const n = Math.min(spots.length, intIn(g.count, rng));
    for (const pos of shuffled(spots, rng).slice(0, n)) out.push({ faction: g.faction, squad: g.squad, pos: [...pos], patrolRadius: g.patrolRadius, ...(g.route ? { route: g.route } : {}), ...(g.leash != null ? { leash: g.leash } : {}) });
  }
  return out;
}

/** 이번 판 상자: 맵 containers 중 나온 것만 */
export function rollContainers(map, rng = Math.random) {
  const groups = {};
  map.containers.forEach((c, i) => { if (c.group) (groups[c.group] ||= []).push(i); });
  const keep = new Set();
  for (const [g, idx] of Object.entries(groups)) {
    const pick = map.lootGroups?.[g]?.pick || [idx.length, idx.length];
    for (const i of shuffled(idx, rng).slice(0, intIn(pick, rng))) keep.add(i);
  }
  return map.containers.filter((c, i) => {
    if (c.group && !keep.has(i)) return false;
    if (c.chance != null && rng() >= c.chance) return false;
    return true;
  });
}

/** 맵에 이번 판 배치를 입힌 사본. 여러 층 건물(structures)도 여기서 펼친다(열린 호실이 판마다 다름) */
export function rollLayout(map, rng = Math.random) {
  const m = withStructures(map, rng);
  return { ...m, enemies: rollEnemies(m, rng), containers: rollContainers(m, rng) };
}

/** 모든 후보 자리(맵 검사용) */
export function allEnemySpots(map) {
  const out = [];
  for (const g of map.enemyGroups || []) for (const s of g.sites ? g.sites.flat() : g.spots) out.push({ faction: g.faction, squad: g.squad, pos: s });
  return out;
}
