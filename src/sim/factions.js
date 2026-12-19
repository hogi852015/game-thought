// 팩션 관계와 분대 전술의 순수 규칙: 누가 누구를 쏘나, 교전 역할 나누기, 외침에 쓰는 방향 말.
// three.js·화면과 상관없어서 Unity로 옮겨도 그대로 쓴다. 수치는 enemies.json(팩션)·balance.json(ai.squad).
import { ENEMIES } from '../core/data.js';

const F = (id) => ENEMIES.factions[id] || {};

/**
 * NPC a 가 NPC b 를 보면 쏘나.
 * a, b = { factionId, home:[x,z], pos:[x,y,z] }. grudge = a 가 b 에게 먼저 맞았다(반격).
 * - 같은 팩션끼리는 절대 안 쏜다
 * - hostileTo 에 있는 팩션은 보이면 쏜다 (PMC ↔ 밴딧·광신도)
 * - zoneHostile(청소부)은 자기 구역(home 에서 leash 안)에 들어온 누구든 쏜다
 */
export function npcHostile(a, b, grudge = false) {
  if (a.factionId === b.factionId) return false;
  if (grudge) return true;
  const fa = F(a.factionId);
  if (fa.hostileTo?.includes(b.factionId)) return true;
  if (fa.zoneHostile && a.home && b.pos && Math.hypot(b.pos[0] - a.home[0], b.pos[2] - a.home[1]) <= fa.leash) return true;
  return false;
}

/** 이 팩션이 다른 팩션과 싸울 일이 있나(없으면 NPC 끼리 시야 검사를 건너뛴다) */
export function fightsNpcs(factionId) {
  const f = F(factionId);
  if (f.hostileTo?.length || f.zoneHostile) return true;
  return Object.values(ENEMIES.factions).some((o) => o.hostileTo?.includes(factionId));
}

const DIRS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
/** from 에서 to 로 가는 방향을 8방위 말로. 좌표는 x=동, z=남 */
export function compassWord(from, to) {
  const dx = to[0] - from[0], dz = to[2] - from[2];
  const a = Math.atan2(dx, -dz); // 북 = 0, 동 = +90°
  const i = ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8;
  return `${DIRS[i]}쪽`;
}

/** 거리를 외침용으로 둥글게(10m 단위, 최소 10) */
export function roundDist(d) { return Math.max(10, Math.round(d / 10) * 10); }

/**
 * 교전 역할 나누기. members = [{ id, dist(표적까지 m), sees(표적이 보이나), pref(장비 역할: cover/suppress/flank/dmr) }]
 * 돌려주는 값: { [id]: 'suppress' | 'flank' | 'cover' }
 * - 1명: 엄호(기본 전투)
 * - 제압: 표적이 보이는 분대원 중 장비가 제압형인 사람, 없으면 가장 가까이서 보는 사람
 * - 우회: 남은 사람 중 SMG(flank) 든 사람, 없으면 지정사수가 아닌 사람 중 가장 가까운 사람
 * - 나머지: 엄호. 지정사수(dmr)는 늘 엄호
 */
export function assignRoles(members) {
  const out = {};
  const live = [...members];
  if (!live.length) return out;
  if (live.length === 1) { out[live[0].id] = 'cover'; return out; }
  const byDist = (a, b) => a.dist - b.dist;
  const seers = live.filter((m) => m.sees).sort(byDist);
  let sup = seers.find((m) => m.pref === 'suppress') || seers.find((m) => m.pref !== 'dmr') || live.filter((m) => m.pref !== 'dmr').sort(byDist)[0] || live.sort(byDist)[0];
  out[sup.id] = 'suppress';
  const rest = live.filter((m) => m !== sup);
  const flank = rest.find((m) => m.pref === 'flank') || rest.filter((m) => m.pref !== 'dmr').sort(byDist)[0];
  if (flank) out[flank.id] = 'flank';
  for (const m of rest) if (!out[m.id]) out[m.id] = 'cover';
  return out;
}

/**
 * 우회 지점: 표적 t 를 기준으로, 제압조(s)→표적 선에 직각인 쪽으로 돌아 들어가는 자리.
 * side = +1 또는 -1, dist = 표적에서 떨어질 거리(m). 돌려주는 값은 [x, z]
 */
export function flankPoint(s, t, side, dist) {
  const dx = t[0] - s[0], dz = t[2] - s[2], l = Math.hypot(dx, dz) || 1;
  const ux = dx / l, uz = dz / l;
  // 직각 방향으로 dist, 그리고 표적 쪽으로 약간 더 들어간 자리(옆구리)
  const px = -uz * side, pz = ux * side;
  return [t[0] + px * dist - ux * dist * 0.25, t[2] + pz * dist - uz * dist * 0.25];
}

/** 2명 이상 쓰러지면 연막 후퇴 (balance ai.squad.retreatAfterDown) */
export function shouldSquadRetreat(downCount, aliveCount, after = 2) {
  return downCount >= after && aliveCount > 0;
}

/** 외침 문장 채우기: "{dir}" 같은 자리를 vars 로 바꾼다 */
export function fillBark(text, vars = {}) {
  return text ? text.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? '')).replace(/\s+!/g, '!').trim() : text;
}
