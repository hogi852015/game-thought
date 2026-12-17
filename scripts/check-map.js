// 맵 갇힘 검사: 모든 스폰에서 조건 없는 탈출구까지 갈 수 있는지, 스폰 80m 안에 적이 없는지,
// 다리를 내리면 강 건너로 갈 수 있는지 확인한다.  npm run check-map
import map from '../src/data/map_riverside.json' with { type: 'json' };
import { allBoxes } from '../src/raid/mapgeom.js';
import { NavGrid } from '../src/raid/navgrid.js';

let fail = 0;
const ok = (c, msg) => { console.log(`${c ? '통과' : '실패'}  ${msg}`); if (!c) fail++; };
const boxes = allBoxes(map);
const nav = new NavGrid(map.bounds, 1);
const t0 = Date.now();
nav.build(boxes);
console.log(`내비 격자 ${nav.n}×${nav.n}, 만드는 데 ${Date.now() - t0}ms`);

const free = map.extracts.filter((e) => !e.requires);
for (const s of map.playerSpawns) {
  const reach = free.filter((e) => nav.sameRegion(s.pos[0], s.pos[1], e.pos[0], e.pos[1])).map((e) => e.name);
  ok(reach.length > 0, `스폰 (${s.pos}) → 조건 없는 탈출구: ${reach.join(', ') || '없음'}`);
  const near = map.enemies.filter((e) => Math.hypot(e.pos[0] - s.pos[0], e.pos[1] - s.pos[1]) < 80);
  ok(near.length === 0, `스폰 (${s.pos}) 80m 안 적 ${near.length}명`);
}
for (const e of map.extracts) {
  const reach = map.playerSpawns.some((s) => nav.sameRegion(s.pos[0], s.pos[1], e.pos[0], e.pos[1]));
  ok(reach || e.id === 'boat', `탈출구 ${e.name}: 스폰에서 닿음=${reach} (다리 올라간 상태)`);
}
for (const c of map.containers) {
  const r = map.playerSpawns.some((s) => nav.sameRegion(s.pos[0], s.pos[1], c.pos[0], c.pos[2]));
  if (!r) ok(false, `상자 ${c.type} (${c.pos}) 에 갈 수 없음`);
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
