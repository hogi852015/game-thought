// 맵 갇힘 검사: 모든 스폰에서 조건 없는 탈출구까지 갈 수 있는지, 스폰 80m 안에 적이 없는지,
// 다리를 내리면 강 건너로 갈 수 있는지, 언덕·엄폐물이 건물·도로·상자를 덮지 않는지 확인한다.  npm run check-map
import map from '../src/data/map_riverside.json' with { type: 'json' };
import { allBoxes, coverBoxes, CONTAINER_SIZES } from '../src/raid/mapgeom.js';
import { NavGrid } from '../src/raid/navgrid.js';
import { Terrain } from '../src/raid/terrain.js';
import { CollisionWorld } from '../src/raid/collision.js';
import { allEnemySpots } from '../src/sim/layout.js';
import { lockIds, lockedRoomAt } from '../src/sim/locks.js';
import items from '../src/data/items.json' with { type: 'json' };
import loot from '../src/data/loot_tables.json' with { type: 'json' };
import traders from '../src/data/traders.json' with { type: 'json' };
import quests from '../src/data/quests.json' with { type: 'json' };
import balance from '../src/data/balance.json' with { type: 'json' };

const enemySpots = allEnemySpots(map);

let fail = 0;
const ok = (c, msg) => { console.log(`${c ? '통과' : '실패'}  ${msg}`); if (!c) fail++; };
const terrain = new Terrain(map);
const boxes = allBoxes(map, terrain);
const nav = new NavGrid(map.bounds, 1, terrain);

// ---- 지형: 평평해야 하는 곳 ----
const flatErr = [];
const flat = (what, x0, z0, x1, z1) => { const [, hi] = terrain.rangeIn(x0, z0, x1, z1); if (hi > 0.05) flatErr.push(`${what} (${x0.toFixed(0)},${z0.toFixed(0)}) 땅 높이 ${hi.toFixed(2)}m`); };
const flatC = (what, x, z, r) => flat(what, x - r, z - r, x + r, z + r);
for (const b of map.buildings) flat(`건물 ${b.name}`, b.x0 - 1.5, b.z0 - 1.5, b.x1 + 1.5, b.z1 + 1.5);
for (const [x0, z0, x1, z1] of map.roads) flat('도로', x0, z0, x1, z1);
for (const b of map.boxes) flat(`상자 ${b.name || b.mat}`, b.min[0] - 0.5, b.min[2] - 0.5, b.max[0] + 0.5, b.max[2] + 0.5);
for (const c of map.containers) flatC(`파밍 ${c.type}`, c.pos[0], c.pos[2], 1.2);
for (const it of map.interactables) flatC(it.name, it.pos[0], it.pos[2], 3);
for (const e of map.extracts) flatC(`탈출구 ${e.name}`, e.pos[0], e.pos[1], e.radius);
for (const s of map.playerSpawns) flatC('스폰', s.pos[0], s.pos[1], 3);
for (const e of enemySpots) flatC(`적 ${e.faction}`, e.pos[0], e.pos[1], 1);
for (const p of [map.monster.home, ...map.monster.roamingSpawns]) flatC('변이체', p[0], p[1], 2);
for (const [x, z] of map.corpses || []) flatC('시체', x, z, 1.5);
for (const t of map.landmarks) flatC(t.name, t.pos[0], t.pos[1], t.radius + 2);
for (const d of map.darkZones) flat(d.name, d.min[0], d.min[1], d.max[0], d.max[1]);
const r = map.river;
flat('강', r.x0 - 1, map.bounds[0], r.x1 + 1, map.bounds[1]);
for (const c of r.crossings) flat(c.name, r.x0 - 6, c.z0 - 2, r.x1 + 6, c.z1 + 2);
ok(flatErr.length === 0, `언덕이 건물·도로·상자·스폰을 덮지 않음${flatErr.length ? '\n      ' + flatErr.join('\n      ') : ''}`);
let maxSlope = 0;
for (let z = map.bounds[0]; z < map.bounds[1]; z += 1) for (let x = map.bounds[0]; x < map.bounds[1]; x += 1) maxSlope = Math.max(maxSlope, terrain.slope(x, z));
ok(maxSlope < 0.9, `가장 가파른 비탈 ${(Math.atan(maxSlope) * 180 / Math.PI).toFixed(0)}° (걸어 오를 수 있게 42° 미만)`);

// ---- 엄폐물: 길·문·상자를 막지 않음 ----
const overlap = (a0, a1, b0, b1, m = 0) => a0[0] < b1[0] + m && a1[0] > b0[0] - m && a0[2] < b1[2] + m && a1[2] > b0[2] - m;
const coverErr = [];
for (const cb of coverBoxes(map, terrain)) {
  const at = `엄폐물 ${cb.mat} (${cb.min[0].toFixed(0)},${cb.min[2].toFixed(0)})`;
  for (const [x0, z0, x1, z1] of map.roads) if (cb.mat !== 'barrier' && overlap(cb.min, cb.max, [x0, 0, z0], [x1, 0, z1])) coverErr.push(`${at} 이(가) 도로 위`);
  for (const b of map.buildings) if (overlap(cb.min, cb.max, [b.x0, 0, b.z0], [b.x1, 0, b.z1], 1.5)) coverErr.push(`${at} 이(가) ${b.name}에 붙음`);
  for (const c of map.containers) { const [w, , d] = CONTAINER_SIZES[c.type] || [1, 1, 1]; if (overlap(cb.min, cb.max, [c.pos[0] - w / 2, 0, c.pos[2] - d / 2], [c.pos[0] + w / 2, 0, c.pos[2] + d / 2], 1)) coverErr.push(`${at} 이(가) 파밍 상자 ${c.type} 막음`); }
  for (const b of map.boxes) if (overlap(cb.min, cb.max, b.min, b.max, 0.8)) coverErr.push(`${at} 이(가) ${b.name || b.mat}와 겹침`);
  for (const e of map.extracts) if (overlap(cb.min, cb.max, [e.pos[0] - e.radius, 0, e.pos[1] - e.radius], [e.pos[0] + e.radius, 0, e.pos[1] + e.radius])) coverErr.push(`${at} 이(가) 탈출구 ${e.name} 안`);
  for (const s of map.playerSpawns) if (overlap(cb.min, cb.max, [s.pos[0] - 4, 0, s.pos[1] - 4], [s.pos[0] + 4, 0, s.pos[1] + 4])) coverErr.push(`${at} 이(가) 스폰 옆`);
}
ok(coverErr.length === 0, `엄폐물이 길·건물·상자·탈출구를 막지 않음${coverErr.length ? '\n      ' + coverErr.join('\n      ') : ''}`);

// ---- 시야: 아무 데서나 선 채로 사방을 봤을 때 트인 거리 ----
{
  const col = new CollisionWorld(allBoxes(map, terrain), map.bounds, terrain);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const open = [];
  for (let n = 0; n < 300; n++) {
    const x = -240 + rnd() * 480, z = -240 + rnd() * 480;
    if (x > r.x0 - 2 && x < r.x1 + 2) continue;
    if (map.buildings.some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1)) continue;
    const eye = [x, terrain.height(x, z) + 1.6, z];
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2, d = [Math.cos(a), 0, Math.sin(a)];
      const hit = col.raycast(eye, d, 250, null);
      open.push(hit ? hit.t : 250);
    }
  }
  open.sort((a, b) => a - b);
  const med = open[open.length >> 1], far = open.filter((t) => t >= 150).length / open.length;
  console.log(`정보  눈높이 시야: 중간값 ${med.toFixed(0)}m, 150m 넘게 트인 방향 ${(far * 100).toFixed(0)}%`);
}
const t0 = Date.now();
nav.build(boxes);
console.log(`내비 격자 ${nav.n}×${nav.n}, 만드는 데 ${Date.now() - t0}ms`);

const free = map.extracts.filter((e) => !e.requires);
for (const s of map.playerSpawns) {
  const reach = free.filter((e) => nav.sameRegion(s.pos[0], s.pos[1], e.pos[0], e.pos[1])).map((e) => e.name);
  ok(reach.length > 0, `스폰 (${s.pos}) → 조건 없는 탈출구: ${reach.join(', ') || '없음'}`);
  const near = enemySpots.filter((e) => Math.hypot(e.pos[0] - s.pos[0], e.pos[1] - s.pos[1]) < 80);
  ok(near.length === 0, `스폰 (${s.pos}) 80m 안 적 ${near.length}명`);
}
for (const e of map.extracts) {
  const reach = map.playerSpawns.some((s) => nav.sameRegion(s.pos[0], s.pos[1], e.pos[0], e.pos[1]));
  ok(reach || e.id === 'boat', `탈출구 ${e.name}: 스폰에서 닿음=${reach} (다리 올라간 상태)`);
}
for (const c of map.containers) {
  if (lockedRoomAt(map, c.pos[0], c.pos[2])) continue; // 잠긴 방 안 상자는 아래에서 문을 열고 본다
  const r = map.playerSpawns.some((s) => nav.sameRegion(s.pos[0], s.pos[1], c.pos[0], c.pos[2]));
  if (!r) ok(false, `상자 ${c.type} (${c.pos}) 에 갈 수 없음`);
}

// ---- 잠긴 문·금고 ----
{
  const ITEM = Object.fromEntries(items.items.map((i) => [i.id, i]));
  const ids = lockIds(map);
  const used = new Set([...boxes.filter((b) => b.tag === 'door').map((b) => b.lock), ...map.containers.filter((c) => c.lock).map((c) => c.lock)]);
  const err = [];
  for (const id of used) if (!map.locks?.[id]) err.push(`없는 잠금 ${id}`);
  for (const id of ids) {
    const L = map.locks[id];
    if (!used.has(id)) err.push(`${id}: 거는 문·금고가 없음`);
    if (!balance.doors.kinds[L.kind]) err.push(`${id}: 문 종류 ${L.kind} 없음`);
    if (ITEM[L.key]?.type !== 'key' || !(ITEM[L.key].uses > 0)) err.push(`${id}: 열쇠 ${L.key} 가 없거나 사용 횟수가 없음`);
    if (L.kind !== 'safe' && !L.room) err.push(`${id}: 문인데 room 이 없음`);
  }
  ok(err.length === 0, `잠금 데이터 ${ids.length}곳 (문 ${boxes.filter((b) => b.tag === 'door').length}짝)${err.length ? '\n      ' + err.join('\n      ') : ''}`);
  ok(ids.length >= 6 && ids.length <= 8, `잠긴 곳 ${ids.length}곳 (6~8곳)`);
  // 잠긴 방 안에 적·스폰·변이체·퀘스트 장소가 있으면 안 된다
  const inside = [];
  const chk = (what, x, z) => { const id = lockedRoomAt(map, x, z); if (id) inside.push(`${what} (${x},${z}) 이(가) ${map.locks[id].name} 안`); };
  for (const e of enemySpots) chk(`적 ${e.faction}`, e.pos[0], e.pos[1]);
  for (const sp of map.playerSpawns) chk('스폰', sp.pos[0], sp.pos[1]);
  for (const p of [map.monster.home, ...map.monster.roamingSpawns]) chk('변이체', p[0], p[1]);
  for (const q of map.questSpots) chk(`퀘스트 장소 ${q.name}`, q.pos[0], q.pos[1]);
  for (const e of map.extracts) chk(`탈출구 ${e.name}`, e.pos[0], e.pos[1]);
  for (const it of map.interactables) chk(it.name, it.pos[0], it.pos[2]);
  ok(inside.length === 0, `잠긴 방 안에 적·스폰·탈출구·퀘스트 장소 없음${inside.length ? '\n      ' + inside.join('\n      ') : ''}`);
  // 문을 닫아 두면 방 안에 못 들어간다(문이 정말 막는다)
  const sealErr = [];
  for (const id of ids) {
    const r = map.locks[id].room; if (!r) continue;
    const cx = (r[0] + r[2]) / 2, cz = (r[1] + r[3]) / 2;
    if (map.playerSpawns.some((sp) => nav.sameRegion(sp.pos[0], sp.pos[1], cx, cz))) sealErr.push(`${map.locks[id].name}: 닫혀 있는데 방 가운데에 갈 수 있음`);
  }
  ok(sealErr.length === 0, `닫힌 문은 방을 막는다${sealErr.length ? '\n      ' + sealErr.join('\n      ') : ''}`);
  // 열쇠를 구할 길: 그 방 밖의 상자·적 시체·상인·퀘스트 보상 중 하나 (자기 방 안에만 있으면 영영 못 연다)
  const keySrc = [];
  for (const id of ids) {
    const key = map.locks[id].key, src = [];
    for (const [t, tb] of Object.entries(loot.containers)) {
      if (!tb.entries.some((e) => e[0] === key)) continue;
      if (t.startsWith('body_')) src.push(tb.name);
      else if (map.containers.some((c) => c.type === t && lockedRoomAt(map, c.pos[0], c.pos[2]) !== id && c.lock !== id)) src.push(tb.name);
    }
    for (const [tid, T] of Object.entries(traders.traders)) if (T.sells.some((x) => x[0] === key)) src.push(T.name);
    for (const q of quests.quests) if (q.rewards.items?.some((x) => x[0] === key)) src.push(`퀘스트 ${q.name}`);
    if (!src.length) keySrc.push(`${map.locks[id].name}: ${key} 를 구할 곳이 없음`);
    else console.log(`정보  ${map.locks[id].name} (${balance.doors.kinds[map.locks[id].kind].name}, ${ITEM[key].uses}회): ${src.join(', ')}`);
  }
  ok(keySrc.length === 0, `모든 열쇠를 방 밖에서 구할 수 있음${keySrc.length ? '\n      ' + keySrc.join('\n      ') : ''}`);
  // 퀘스트 물건: 퀘스트가 그 물건을 넘기라고 하고, 잠긴 방 안에 있다
  const qErr = [];
  for (const qi of map.questItems || []) {
    const q = quests.quests.find((x) => x.id === qi.quest);
    if (!q) { qErr.push(`없는 퀘스트 ${qi.quest}`); continue; }
    if (!ITEM[qi.item]) qErr.push(`없는 아이템 ${qi.item}`);
    if (!q.objectives.some((o) => o.type === 'handover' && o.item === qi.item)) qErr.push(`${q.name}: ${qi.item} 넘기기 목표가 없음`);
    if (!lockedRoomAt(map, qi.pos[0], qi.pos[2])) qErr.push(`${qi.name}: 잠긴 방 밖에 있음`);
  }
  ok(qErr.length === 0, `퀘스트 물건 ${(map.questItems || []).length}개${qErr.length ? '\n      ' + qErr.join('\n      ') : ''}`);
  // 문을 다 열면 방 안 상자·퀘스트 물건에 갈 수 있다
  for (const b of boxes) if (b.tag === 'door') b.disabled = true;
  nav.build(boxes);
  const openErr = [];
  for (const c of map.containers) if (!map.playerSpawns.some((sp) => nav.sameRegion(sp.pos[0], sp.pos[1], c.pos[0], c.pos[2]))) openErr.push(`${c.type} (${c.pos})`);
  for (const qi of map.questItems || []) if (!map.playerSpawns.some((sp) => nav.sameRegion(sp.pos[0], sp.pos[1], qi.pos[0], qi.pos[2]))) openErr.push(qi.name);
  ok(openErr.length === 0, `문을 열면 방 안 상자·퀘스트 물건에 갈 수 있음${openErr.length ? '\n      ' + openErr.join('\n      ') : ''}`);
  for (const b of boxes) if (b.tag === 'door') b.disabled = false;
  nav.build(boxes);
}
for (const e of enemySpots) {
  const [cx, cz] = nav.toCell(e.pos[0], e.pos[1]);
  const r = nav.walkable(cx, cz) && map.playerSpawns.some((s) => nav.sameRegion(s.pos[0], s.pos[1], e.pos[0], e.pos[1]));
  if (!r) ok(false, `적 후보 자리 ${e.faction} (${e.pos}) 에 설 수 없거나 갈 수 없음`);
}
// 분대 순찰 경로(PMC): 지점마다 설 수 있고, 다음 지점까지 길이 있어야 한다
for (const g of map.enemyGroups.filter((g) => g.route)) {
  const err = [];
  g.route.forEach(([x, z], i) => {
    const [cx, cz] = nav.toCell(x, z);
    if (!nav.walkable(cx, cz)) err.push(`지점 ${i} (${x},${z}) 에 설 수 없음`);
    const n = g.route[i + 1];
    if (n && !nav.findPath(x, z, n[0], n[1], { maxExpand: 250000 })) err.push(`지점 ${i} → ${i + 1} 길 없음`);
  });
  ok(!err.length, `${g.name}: 경로 ${g.route.length}지점${err.length ? '\n      ' + err.join('\n      ') : ''}`);
}
const s0 = map.playerSpawns[0].pos;
ok(nav.sameRegion(s0[0], s0[1], 200, -80), '다리 올라간 상태에서도 여울·배수로로 강 건너기 가능');
const t1 = Date.now();
const p = nav.findPath(s0[0], s0[1], 200, -80, { maxExpand: 250000 });
ok(!!p, `스폰 → 연구 시설 경로 ${p ? p.length + '개 지점' : '없음'} (${Date.now() - t1}ms)`);
// 다리 내림
for (const b of boxes) if (b.tag === 'bridge_gate') b.disabled = true;
nav.build(boxes);
const pb = nav.findPath(100, 0, 175, 0);
ok(!!pb && pb.length <= 4, `다리를 내리면 다리 위로 바로 건넘 (${pb ? pb.length : 0}개 지점)`);
const ce = map.interactables.find((i) => i.id === 'generator');
ok(nav.sameRegion(s0[0], s0[1], ce.pos[0], ce.pos[2] + 2.5), '발전기에 갈 수 있음');
console.log(fail ? `\n${fail}개 실패` : '\n모두 통과');
process.exit(fail ? 1 : 0);
