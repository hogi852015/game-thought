// 두 번째 맵 「원전 위성도시」 데이터 만들기 → src/data/map_satellite.json
// 배치는 docs/map/satellite-town-layout.png(남주 확정)를 따른다. 여러 층 건물은 structures 로만 적고,
// 실제 벽·계단·층 격자는 게임이 판마다 src/raid/structures.js 로 펼친다(열린 호실이 판마다 다름).
// 실행: node scripts/mapgen/satellite_town.mjs
import { writeFileSync } from 'node:fs';

// 결과가 늘 같도록 시드 난수
let seed = 20261219;
const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const uni = (a, b) => a + rnd() * (b - a);
const r1 = (v) => Math.round(v * 10) / 10;

const ROADS = [[-200, -80, 200, -70], [60, -200, 72, 200], [-200, 68, 200, 78], [-98, -62, -88, 200], [-200, 88, -98, 96], [72, -110, 200, -102]];
const RAIL = [-66, -200, -54, -120];
const SQUARE = [-28, -36, 58, 26];
const FIELD = [88, -40, 150, 30];
const PARK = [-18, -190, 54, -92];
const MARKET = [-74, 108, -8, 144];
const COURTS = [[-184, -174, -104, -104], [102, 110, 158, 176]];
const RAD_X = 172; // 이 동쪽은 낙진 오염 띠

// ---------------------------------------------------------------- 여러 층 건물
const APT_LOOT = { types: [['drawer', 5], ['jacket', 3], ['toolbox', 1], ['med_bag', 1]], high: [['drawer', 3], ['med_bag', 2], ['weapon_box', 1], ['electronics', 1]], highFrom: 2 };
const structures = [
  // 1구역(북서 마이크로라이온): 5층 패널 아파트가 안뜰을 두르고 9층 한 동
  { id: 'a11', name: '1-1동', kind: 'apartment', x0: -188, z0: -188, x1: -104, z1: -176, floors: 5, entry: 's', reach: 2, open: [1, 2, 3], color: '#b7c0c8', loot: APT_LOOT },
  { id: 'a12', name: '1-2동', kind: 'apartment', x0: -188, z0: -102, x1: -120, z1: -90, floors: 5, entry: 'n', reach: 2, color: '#b7c0c8', loot: APT_LOOT },
  { id: 'a13', name: '1-3동', kind: 'apartment', x0: -198, z0: -170, x1: -186, z1: -108, floors: 5, entry: 'e', reach: 2, color: '#bcc3c6', loot: APT_LOOT },
  { id: 'a14', name: '1-4동', kind: 'apartment', x0: -100, z0: -170, x1: -86, z1: -120, floors: 9, entry: 'w', reach: 4, color: '#a3afbd', loot: { ...APT_LOOT, highFrom: 3 },
    guards: [{ faction: 'bandit', squad: 'a14', count: [1, 2], levels: [2, 3, 4], chance: 0.6 }] },
  { id: 'school', name: '학교', kind: 'corridor', x0: -170, z0: -162, x1: -120, z1: -146, floors: 3, entry: 's', openFrac: 0.35, color: '#c9b37a', mat: 'plaster',
    loot: { types: [['drawer', 4], ['jacket', 2], ['electronics', 1], ['med_bag', 1]] },
    guards: [{ faction: 'cultist', squad: 'school', count: [1, 2], levels: [1, 2], chance: 0.55 }] },
  // 중심부: 광장 단(지하 주차장·변전소) + 문화궁전 + 호텔 + 중앙 타워 + 백화점
  { id: 'plaza', name: '중앙 광장', kind: 'podium', x0: -26, z0: -34, x1: 32, z1: 22, entry: 'n', height: 4,
    steps: [{ side: 'front', at: 29, w: 10 }, { side: 'back', at: 29, w: 10 }, { side: 'end', at: 40, w: 8 }],
    doors: [{ side: 'back', at: 10, w: 5, h: 3 }, { side: 'end', at: 18, w: 1.6, h: 2.3 }, { side: 'front', at: 50, w: 1.6, h: 2.3 }],
    walls: [{ u: 28, a: 22, b: 55.6, doors: [{ at: 26, w: 1.6 }] }, { v: 22, a: 28, b: 57.6 }],
    b2: [30, 26, 50, 42], stairsDown: [32, 28], b2Tunnel: 40 },
  { id: 'palace', name: '문화궁전', kind: 'corridor', x0: -28, z0: -66, x1: 40, z1: -50, floors: 2, entry: 's', roomW: 8, openFrac: 0.4, color: '#d5cbb5', mat: 'plaster',
    loot: { types: [['drawer', 3], ['electronics', 2], ['crate', 1], ['jacket', 1]] } },
  { id: 'hotel', name: '호텔', kind: 'corridor', x0: -46, z0: -34, x1: -30, z1: 8, floors: 6, entry: 'e', openFrac: 0.3, color: '#c2b8a6',
    loot: { types: [['drawer', 4], ['jacket', 3], ['med_bag', 1], ['crate', 1]], high: [['drawer', 2], ['weapon_box', 1], ['med_bag', 1], ['electronics', 1]], highFrom: 3 },
    guards: [{ faction: 'bandit', squad: 'hotel', count: [1, 2], levels: [1, 2, 3], chance: 0.5 }] },
  { id: 'tower', name: '중앙 타워', kind: 'tower', x0: 36, z0: -28, x1: 52, z1: -8, floors: 12, entry: 'w', reach: 5, lift: [0, 6], color: '#7f93ad',
    loot: { types: [['drawer', 3], ['jacket', 2], ['med_bag', 1]], high: [['weapon_box', 2], ['electronics', 2], ['lab_crate', 1], ['med_bag', 2], ['crate', 2]], highFrom: 6, bonusRolls: 1 },
    guards: [
      { faction: 'cultist', squad: 'tower_low', count: [2, 3], levels: [0, 1, 2, 3, 4, 5], patrolRadius: 4 },
      { faction: 'cultist', squad: 'tower_high', count: [3, 4], high: true, patrolRadius: 4 },
    ] },
  { id: 'store', name: '백화점', kind: 'corridor', x0: -24, z0: 40, x1: 40, z1: 56, floors: 2, entry: 'n', roomW: 8, openFrac: 0.5, color: '#c98f8a', mat: 'plaster',
    loot: { types: [['crate', 3], ['drawer', 3], ['jacket', 2], ['electronics', 1], ['toolbox', 1]] },
    guards: [{ faction: 'bandit', squad: 'store', count: [2, 3], levels: [0, 1] }] },
  // 북동: 병원 단지
  { id: 'hospital', name: '병원', kind: 'corridor', x0: 100, z0: -180, x1: 150, z1: -162, floors: 5, entry: 's', openFrac: 0.3, color: '#d8d8d0', mat: 'plaster',
    loot: { types: [['infirmary', 4], ['med_bag', 4], ['drawer', 2]], high: [['infirmary', 3], ['med_bag', 3], ['lab_crate', 1]], highFrom: 3 },
    guards: [{ faction: 'cultist', squad: 'hospital', count: [2, 3], levels: [0, 1, 2, 3, 4] }] },
  { id: 'annex', name: '병원 별관', kind: 'corridor', x0: 100, z0: -158, x1: 116, z1: -120, floors: 3, entry: 'e', openFrac: 0.3, color: '#d0d0c8', mat: 'plaster',
    loot: { types: [['med_bag', 3], ['drawer', 2], ['infirmary', 1]] } },
  // 남동 2구역: 9층 슬래브 두 동 + 5층
  { id: 'a21', name: '2-1동', kind: 'apartment', x0: 88, z0: 96, x1: 160, z1: 108, floors: 9, entry: 's', reach: 4, color: '#a3afbd', loot: { ...APT_LOOT, highFrom: 3 },
    guards: [{ faction: 'cultist', squad: 'a21', count: [1, 2], levels: [1, 2, 3, 4], chance: 0.5 }] },
  { id: 'a22', name: '2-2동', kind: 'apartment', x0: 88, z0: 178, x1: 160, z1: 190, floors: 9, entry: 'n', reach: 4, color: '#a8b2bd', loot: { ...APT_LOOT, highFrom: 3 } },
  { id: 'a23', name: '2-3동', kind: 'apartment', x0: 88, z0: 116, x1: 100, z1: 170, floors: 5, entry: 'e', reach: 2, color: '#b7c0c8', loot: APT_LOOT },
];

// ---------------------------------------------------------------- 1층짜리 건물(외벽 + 문)
const buildings = [];
const containers = [];
const boxes = [];
const cover = [];
const bld = (id, name, x0, z0, x1, z1, h, mat, doors, walls = [], color) => buildings.push({ id, name, x0, z0, x1, z1, h, mat, doors, walls, floor: 'concrete', ...(color ? { color } : {}) });
bld('station', '위성도시역', -48, -160, -26, -132, 6, 'brick', [{ side: 'w', at: 8, w: 3, h: 3 }, { side: 'w', at: 20, w: 3, h: 3 }, { side: 'e', at: 14, w: 2.4, h: 2.7 }, { side: 's', at: 11, w: 2.4, h: 2.7 }],
  [{ x0: -48, z0: -146, x1: -36, z1: -146, doors: [{ at: 6, w: 1.4, h: 2.2 }] }, { x0: -36, z0: -160, x1: -36, z1: -146, doors: [{ at: 7, w: 1.2, h: 2.2 }] }]);
bld('gym', '학교 체육관', -170, -144, -156, -128, 7, 'brick', [{ side: 'n', at: 7, w: 2.4, h: 2.7 }, { side: 'e', at: 8, w: 2.4, h: 2.7 }]);
bld('kinder1', '유치원', -150, -124, -128, -110, 3.4, 'plaster', [{ side: 'n', at: 15, w: 1.6, h: 2.3 }, { side: 's', at: 5, w: 1.6, h: 2.3 }],
  [{ x0: -139, z0: -124, x1: -139, z1: -110, doors: [{ at: 7, w: 1.2, h: 2.2 }] }]);
bld('kinder2', '유치원', 118, 128, 142, 150, 3.4, 'plaster', [{ side: 'w', at: 11, w: 1.6, h: 2.3 }, { side: 'e', at: 6, w: 1.6, h: 2.3 }],
  [{ x0: 130, z0: 128, x1: 130, z1: 150, doors: [{ at: 15, w: 1.2, h: 2.2 }] }]);
bld('radiology', '방사선과', 150, -176, 168, -156, 4, 'concrete', [{ side: 's', at: 6, w: 1.8, h: 2.4 }, { side: 'w', at: 17, w: 1.6, h: 2.3 }],
  [{ x0: 159, z0: -176, x1: 159, z1: -156, doors: [{ at: 4, w: 1.2, h: 2.2 }] }]);
bld('gas_shop', '주유소 매점', 4, 156, 16, 166, 3.6, 'plaster', [{ side: 'n', at: 6, w: 1.6, h: 2.3 }]);
bld('substation_kiosk', '광장 변전 함', -40, -48, -34, -44, 3, 'concrete', [{ side: 'e', at: 2, w: 1.2, h: 2.1 }]);

containers.push(
  { type: 'crate', pos: [-30, 0, -150], rot: 0 }, { type: 'drawer', pos: [-44, 0, -156], rot: 0 }, { type: 'jacket', pos: [-46.5, 0, -150], rot: 0 },
  { type: 'toolbox', pos: [-33, 0, -137], rot: 0, chance: 0.7 }, { type: 'weapon_box', pos: [-40, 0, -157], rot: 0, chance: 0.35 },
  { type: 'crate', pos: [-166, 0, -138], rot: 0 }, { type: 'drawer', pos: [-160, 0, -131], rot: 0, chance: 0.6 },
  { type: 'drawer', pos: [-146, 0, -121], rot: 0 }, { type: 'med_bag', pos: [-133, 0, -113], rot: 0 },
  { type: 'drawer', pos: [121, 0, 131], rot: 0 }, { type: 'med_bag', pos: [138, 0, 146], rot: 0, chance: 0.7 },
  { type: 'rad_cache', pos: [164, 0, -172], rot: 0 }, { type: 'lab_crate', pos: [154, 0, -160], rot: 0, chance: 0.75 }, { type: 'electronics', pos: [163.5, 0, -158], rot: 0 },
  { type: 'crate', pos: [7, 0, 163.5], rot: 0 }, { type: 'drawer', pos: [14, 0, 159], rot: 0 },
  { type: 'electronics', pos: [-37.5, 0, -47.3], rot: 0 },
);

// ---------------------------------------------------------------- 차고 단지(남서): 등을 맞댄 차고 열, 대부분 잠겨 있고 몇 칸만 열림
const garageSpots = [];
for (const z of [104, 123, 142, 161, 180]) {
  for (const half of [0, 1]) {
    const za = z + half * 6, zb = za + 6, side = half ? 's' : 'n';
    const n = 20, w = 4.2;
    const open = new Set();
    while (open.size < 3) open.add(Math.floor(rnd() * n));
    let run = null;
    const flush = (end) => { if (run != null) { boxes.push({ min: [r1(-188 + run * w), 0, za], max: [r1(-188 + end * w - 0.1), 2.6, zb], mat: 'concrete', color: '#9a8e80', name: '차고' }); run = null; } };
    for (let i = 0; i < n; i++) {
      if (!open.has(i)) { if (run == null) run = i; continue; }
      flush(i);
      const x0 = r1(-188 + i * w), x1 = r1(x0 + 4.1);
      bld(`gar_${z}_${half}_${i}`, '차고', x0, za, x1, zb, 2.6, 'concrete', [{ side, at: 2.05, w: 3.0, h: 2.2 }], [], '#9a8e80');
      const cz = half ? za + 1.1 : zb - 1.1; // 안쪽 벽 앞
      garageSpots.push([r1((x0 + x1) / 2), cz]);
    }
    flush(n);
    // 닫힌 차고 문(그림): 열마다 몇 개만 그려도 충분히 차고처럼 보인다
    for (let i = 0; i < n; i++) if (!open.has(i)) { const x0 = -188 + i * w; const zz = half ? zb : za - 0.06; boxes.push({ min: [r1(x0 + 0.5), 0, r1(zz)], max: [r1(x0 + 3.6), 2.2, r1(zz + 0.06)], mat: 'metal', color: pick(['#5f6b5a', '#6b5a48', '#56606b', '#7a6b4a']), move: false, shot: false, name: '차고 문' }); }
  }
}
for (const [x, z] of garageSpots) containers.push({ type: pick(['toolbox', 'toolbox', 'crate', 'fuel_spot', 'drawer']), pos: [x, 0, z], rot: 0, group: 'garages' });

// ---------------------------------------------------------------- 개인주택지(서쪽): 울타리 친 텃밭 + 집
const plots = [];
const houseSpots = [];
for (let gz = -34; gz < 60; gz += 26) {
  for (let gx = -192; gx < -100; gx += 23) {
    if (rnd() < 0.12) continue;
    const p = [gx, gz, gx + 20, gz + 22];
    plots.push(p);
    const hx = gx + pick([2, 4, 9]), hz = gz + pick([3, 4]);
    const two = rnd() < 0.35;
    const id = `house_${gx}_${gz}`;
    if (two) {
      // 2층 집은 잠겨 있다(통째)
      boxes.push({ min: [hx, 0, hz], max: [hx + 8, 6, hz + 8], mat: 'wood', color: '#a98a6c', name: '2층 집' });
      boxes.push({ min: [hx - 0.3, 6, hz - 0.3], max: [hx + 8.3, 6.5, hz + 8.3], mat: 'metal', color: '#6b4a3a', name: '지붕' });
    } else {
      bld(id, '집', hx, hz, hx + 8, hz + 8, 3, 'wood', [{ side: 's', at: 2.5, w: 1.2, h: 2.2 }], [{ x0: hx + 4.5, z0: hz, x1: hx + 4.5, z1: hz + 8, doors: [{ at: 5.5, w: 1.0, h: 2.1 }] }], '#a98a6c');
      houseSpots.push([hx + 1.2, hz + 1.5], [hx + 6.8, hz + 6.5]);
    }
    // 울타리(나무 판자, 1.2m): 남쪽 가운데에 쪽문 틈
    const fh = 1.2, F = { type: 'line', h: fh, t: 0.12, mat: 'wood', color: '#6b5236', piece: 3 };
    cover.push({ ...F, pts: [[p[0], p[1]], [p[2], p[1]], [p[2], p[3]]] });
    cover.push({ ...F, pts: [[p[0], p[1]], [p[0], p[3]], [p[0] + 8, p[3]]] });
    cover.push({ ...F, pts: [[p[0] + 10.5, p[3]], [p[2], p[3]]] });
    // 텃밭 이랑·창고 판자 더미
    if (rnd() < 0.6) cover.push({ type: 'box', pos: [r1(p[2] - 3), r1(p[3] - 4)], size: [2.2, 2.2, 2.6], mat: 'wood', color: '#5e4a34' });
  }
}
for (const [x, z] of houseSpots) containers.push({ type: pick(['drawer', 'drawer', 'jacket', 'toolbox', 'med_bag']), pos: [r1(x), 0, r1(z)], rot: 0, group: 'houses' });

// ---------------------------------------------------------------- 블록 사이: 배관·차·매점·정류장·시장·주유소 캐노피·경기장
const inR = (x, z, r, m = 0) => x >= r[0] - m && x <= r[2] + m && z >= r[1] - m && z <= r[3] + m;
const foot = [...structures.map((s) => [s.x0, s.z0, s.x1, s.z1]), ...buildings.map((b) => [b.x0, b.z0, b.x1, b.z1]), ...boxes.filter((b) => b.max[1] > 1).map((b) => [b.min[0], b.min[2], b.max[0], b.max[2]])];
function blocked(x, z, m = 2.5) {
  if (foot.some((f) => inR(x, z, f, m))) return true;
  if (ROADS.some((r) => inR(x, z, r, 1.5))) return true;
  if (inR(x, z, SQUARE) || inR(x, z, FIELD) || inR(x, z, RAIL, 3) || inR(x, z, MARKET, 1) || x > RAD_X) return true;
  if (plots.some((p) => inR(x, z, p, 1))) return true;
  return Math.abs(x) > 196 || Math.abs(z) > 196;
}

// 지상 난방 배관: 허리 높이 엄폐물. 도로 위는 ㄷ자로 높이 넘어간다
const PIPES = [[[-104, -112], [-80, -112], [-80, -40]], [[-80, -40], [-30, -40]], [[54, -88], [80, -88], [80, 60]], [[80, 60], [80, 92]], [[-8, 60], [-8, 100], [58, 100]]];
const PIPE = { mat: 'metal', color: '#c9a27a', name: '난방 배관' };
for (const pl of PIPES) {
  for (let i = 0; i + 1 < pl.length; i++) {
    const [a, b] = [pl[i], pl[i + 1]];
    const horiz = a[1] === b[1];
    const lo = Math.min(horiz ? a[0] : a[1], horiz ? b[0] : b[1]), hi = Math.max(horiz ? a[0] : a[1], horiz ? b[0] : b[1]);
    const c = horiz ? a[1] : a[0];
    // 길과 겹치는 구간 찾기
    const cuts = [];
    for (const r of ROADS) {
      const [r0, r1_, cr0, cr1] = horiz ? [r[0], r[2], r[1], r[3]] : [r[1], r[3], r[0], r[2]];
      if (c > cr0 - 1 && c < cr1 + 1 && r1_ > lo && r0 < hi) cuts.push([Math.max(lo, r0 - 1.5), Math.min(hi, r1_ + 1.5)]);
    }
    // 배관이 지나가면 안 되는 곳(건물·광장)은 건너뛴다
    cuts.sort((p, q) => p[0] - q[0]);
    let cur = lo;
    const seg = (s0, s1, y0, y1) => {
      if (s1 - s0 < 0.2) return;
      const B = horiz ? { min: [s0, y0, c - 0.55], max: [s1, y1, c + 0.55] } : { min: [c - 0.55, y0, s0], max: [c + 0.55, y1, s1] };
      boxes.push({ ...B, ...PIPE });
    };
    for (const [g0, g1] of cuts) {
      seg(cur, g0, 0, 1.0);
      // 올라가는 기둥 + 높은 배관(사람·차가 밑으로 지나감)
      seg(g0, g0 + 1.1, 0, 5.6); seg(g1 - 1.1, g1, 0, 5.6); seg(g0, g1, 4.8, 5.6);
      cur = g1;
    }
    seg(cur, hi, 0, 1.0);
    // 군데군데 보온재가 벗겨진 받침
    for (let s = lo + 6; s < hi - 3; s += 12) if (!cuts.some(([g0, g1]) => s > g0 - 1 && s < g1 + 1)) seg(s, s + 0.6, 0, 1.25);
  }
}
// 버려진 차: 길 가장자리에 세로·가로로
const CAR_COLS = ['#7d5a48', '#5f6f63', '#6b6f80', '#8a7a52', '#9a9488', '#5a4a4a'];
let carN = 0;
for (let i = 0; i < 500 && carN < 38; i++) {
  const r = pick(ROADS), horiz = r[2] - r[0] > r[3] - r[1];
  let x, z, w, d;
  if (horiz) { x = uni(r[0] + 5, r[2] - 5); z = pick([r[1] + 1.6, r[3] - 1.6]); w = 4.4; d = 1.9; } else { z = uni(r[1] + 5, r[3] - 5); x = pick([r[0] + 1.6, r[2] - 1.6]); w = 1.9; d = 4.4; }
  if (ROADS.some((q) => q !== r && inR(x, z, q, 4))) continue;
  if (Math.abs(x) > 192 || Math.abs(z) > 192 || Math.hypot(x - 66, z - 192) < 16) continue;
  if (boxes.some((b) => b.name === '차' && Math.hypot((b.min[0] + b.max[0]) / 2 - x, (b.min[2] + b.max[2]) / 2 - z) < 9)) continue;
  if (boxes.some((b) => b.name === '난방 배관' && x + w / 2 > b.min[0] - 1 && x - w / 2 < b.max[0] + 1 && z + d / 2 > b.min[2] - 1 && z - d / 2 < b.max[2] + 1)) continue;
  const col = pick(CAR_COLS);
  boxes.push({ min: [r1(x - w / 2), 0, r1(z - d / 2)], max: [r1(x + w / 2), 0.95, r1(z + d / 2)], mat: 'metal', color: col, name: '차' });
  const cw = horiz ? 2.2 : w - 0.3, cd = horiz ? d - 0.3 : 2.2;
  boxes.push({ min: [r1(x - cw / 2), 0.95, r1(z - cd / 2)], max: [r1(x + cw / 2), 1.45, r1(z + cd / 2)], mat: 'metal', color: '#2b3033', name: '차 유리' });
  carN++;
}
// 매점·버스 정류장
const kiosk = (x0, z0, x1, z1) => { boxes.push({ min: [x0, 0, z0], max: [x1, 2.5, z1], mat: 'metal', color: '#5b7a8c', name: '매점' }); boxes.push({ min: [x0 - 0.4, 2.5, z0 - 0.4], max: [x1 + 0.4, 2.7, z1 + 0.4], mat: 'metal', color: '#3f5563', name: '매점 지붕' }); };
const shelter = (x0, z0, x1, z1, backZ) => {
  boxes.push({ min: [x0, 0, backZ], max: [x1, 2.3, backZ + 0.12], mat: 'metal', color: '#6b8c5b', name: '정류장', shot: true });
  boxes.push({ min: [x0 - 0.2, 2.3, z0], max: [x1 + 0.2, 2.45, z1], mat: 'metal', color: '#4d6640', name: '정류장 지붕' });
  boxes.push({ min: [x0 + 1, 0, (z0 + z1) / 2 - 0.25], max: [x1 - 1, 0.45, (z0 + z1) / 2 + 0.25], mat: 'wood', color: '#6b5236', name: '의자' });
};
kiosk(-96.6, -86, -92.6, -83); kiosk(74, -66, 78, -63); kiosk(-60, 80, -56, 83); kiosk(52, 82, 56, 85);
shelter(40, 80, 48, 82, 80); shelter(-52, 62, -44, 64, 62); shelter(-120, -68, -112, -66, -68); shelter(100, 64, 108, 66, 64);
containers.push({ type: 'drawer', pos: [-94.6, 0, -84.5], rot: 0, chance: 0.6 }, { type: 'drawer', pos: [76, 0, -64.5], rot: 0, chance: 0.6 });
// 시장 가판대: 탁자 + 지붕 + 기둥(사이로 다닐 수 있다)
const stallSpots = [];
for (let zz = 112; zz < 142; zz += 8) {
  for (let xx = -70; xx < -12; xx += 5) {
    if (rnd() < 0.15) continue;
    boxes.push({ min: [xx, 0, zz], max: [xx + 3.6, 0.9, zz + 1.2], mat: 'wood', color: '#8c6d55', name: '가판대' });
    boxes.push({ min: [xx, 0, zz + 2.4], max: [xx + 0.12, 2.3, zz + 2.52], mat: 'metal', color: '#4d5254' });
    boxes.push({ min: [xx + 3.48, 0, zz + 2.4], max: [xx + 3.6, 2.3, zz + 2.52], mat: 'metal', color: '#4d5254' });
    boxes.push({ min: [xx - 0.1, 2.3, zz - 0.2], max: [xx + 3.7, 2.38, zz + 2.6], mat: 'metal', color: pick(['#7a4f3a', '#3f5a6b', '#6b6b3a', '#7a3a3a']), name: '천막', move: true });
    if (rnd() < 0.35) stallSpots.push([xx + 1.8, zz + 1.9]);
  }
}
for (const [x, z] of stallSpots) containers.push({ type: pick(['jacket', 'drawer', 'crate']), pos: [x, 0, z], rot: 0, group: 'market' });
// 주유소: 캐노피 + 기둥 + 주유기
for (const [x, z] of [[-2, 148], [-2, 140], [10, 148], [10, 140]]) boxes.push({ min: [x - 0.3, 0, z - 0.3], max: [x + 0.3, 4.5, z + 0.3], mat: 'concrete', color: '#b5b5aa' });
boxes.push({ min: [-6, 4.5, 136], max: [14, 4.9, 152], mat: 'metal', color: '#c4c0b0', name: '캐노피' });
for (const [x, z] of [[2, 144], [6, 144]]) boxes.push({ min: [x - 0.5, 0, z - 0.35], max: [x + 0.5, 1.7, z + 0.35], mat: 'metal', color: '#a83a2a', name: '주유기' });
containers.push({ type: 'fuel_spot', pos: [12, 0, 138], rot: 0, chance: 0.6 });
// 경기장: 관중석 계단(남쪽으로 내려옴) + 트인 운동장 + 광신도 낙진 제단
// 계단 한 칸 0.4m(걸어 오를 수 있다), 맨 위 4m
for (let i = 0; i < 10; i++) boxes.push({ min: [88, 0, -52], max: [150, r1(0.4 * (i + 1)), r1(-44 - i * 0.8)], mat: 'concrete', color: i % 2 ? '#bdb3a0' : '#b3a994', name: '관중석' });
boxes.push({ min: [88, 4, -53], max: [150, 6.2, -52], mat: 'concrete', color: '#a89e8b', name: '관중석 뒷벽' });
// 경기장 담: 서쪽·남쪽 가운데에 출입구
const WALL = { type: 'line', name: '경기장 담', h: 2.2, t: 0.3, mat: 'concrete', color: '#9a9488', piece: 4 };
for (const pts of [[[86, -54], [152, -54]], [[152, -54], [152, 32]], [[86, -54], [86, -12]], [[86, -6], [86, 32]], [[86, 32], [116, 32]], [[122, 32], [152, 32]]]) cover.push({ ...WALL, pts });
// 제단: 쓰러진 패널 조각을 둥글게 세우고 가운데 낡은 드럼통
for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; cover.push({ type: 'box', pos: [r1(119 + Math.cos(a) * 9), r1(-5 + Math.sin(a) * 9)], size: [2.6, 2.0 + (i % 3) * 0.5, 0.4], mat: 'concrete', color: '#8f8a7e' }); }
cover.push({ type: 'box', pos: [119, -5], size: [1.4, 1.0, 1.4], mat: 'rust', color: '#5a4030' });
containers.push({ type: 'rad_cache', pos: [121.5, 0, -3], rot: 0, chance: 0.6 }, { type: 'crate', pos: [116.5, 0, -7.5], rot: 0 });
// 역 승강장 + 선로 위 화차(엄폐물)
boxes.push({ min: [-53.5, 0, -170], max: [-48.2, 0.42, -126], mat: 'concrete', color: '#8f8a80', name: '승강장' });
for (const [z0, z1] of [[-178, -164], [-150, -136]]) {
  boxes.push({ min: [-62.4, 0, z0], max: [-57.6, 3.4, z1], mat: 'rust', color: pick(['#6b4530', '#5d4a3a', '#4f5a48']), name: '화차' });
}
containers.push({ type: 'crate', pos: [-55.6, 0, -143], rot: 0, chance: 0.7 }, { type: 'weapon_box', pos: [-55.6, 0, -158], rot: 0, chance: 0.3 });
// 광장 위: 분수 터·화단·동상(엄폐물)
const plazaTop = 4;
const plazaProps = [
  { min: [-1, plazaTop, -10], max: [7, plazaTop + 0.8, -2], mat: 'concrete', color: '#a8a294', name: '분수 터' },
  { min: [2.2, plazaTop, -6.8], max: [3.8, plazaTop + 3.6, -5.2], mat: 'concrete', color: '#7b766c', name: '동상 받침' },
  { min: [-18, plazaTop, -26], max: [-12, plazaTop + 0.7, -22], mat: 'concrete', color: '#6f7a55', name: '화단' },
  { min: [18, plazaTop, -26], max: [24, plazaTop + 0.7, -22], mat: 'concrete', color: '#6f7a55', name: '화단' },
  { min: [-18, plazaTop, 10], max: [-12, plazaTop + 0.7, 14], mat: 'concrete', color: '#6f7a55', name: '화단' },
  { min: [18, plazaTop, 10], max: [24, plazaTop + 0.7, 14], mat: 'concrete', color: '#6f7a55', name: '화단' },
  { min: [-8, plazaTop, 4], max: [-4, plazaTop + 1.2, 5], mat: 'concrete', color: '#8f8a7e', name: '게시판' },
];
for (const b of plazaProps) boxes.push({ ...b, level: 1 });
// 무너진 패널 아파트 잔해(언덕처럼 오를 수 있는 더미) + 흙더미
const terrain = {
  _doc: '도시라 땅은 거의 평평하다. 무너진 패널 아파트 잔해·흙더미만 heaps 로 둔다. 광장 지하 B2 는 structures 가 구덩이(pits)로 판다',
  hills: [],
  heaps: [
    { kind: 'rubble', a: [22, 118], b: [32, 124], h: 3.2, r: 10, top: 1.5, name: '무너진 패널 아파트 잔해' },
    { kind: 'gravel', a: [-62, -104], h: 2.4, r: 7, top: 0.5, name: '흙더미' },
    { kind: 'rubble', a: [176, -60], h: 2.5, r: 6, top: 0.5, name: '잔해' },
  ],
};
// 잔해 위 부서진 판(엄폐물)
cover.push({ type: 'box', pos: [24, 116], size: [6, 1.2, 0.35], mat: 'concrete', color: '#9a9590' }, { type: 'box', pos: [29, 127], size: [0.35, 1.6, 5], mat: 'concrete', color: '#9a9590' });

// ---------------------------------------------------------------- 나무: 가로수 + 자작나무 공원 + 안뜰 + 흩어진 나무
const trees = [];
for (const [x0, z0, x1, z1] of ROADS) {
  const horiz = x1 - x0 > z1 - z0;
  const L = horiz ? x1 - x0 : z1 - z0;
  for (let t = 4; t < L; t += pick([8, 9, 10])) {
    for (const side of [-5, 5]) {
      const x = horiz ? x0 + t : (side < 0 ? x0 : x1) + side, z = horiz ? (side < 0 ? z0 : z1) + side : z0 + t;
      if (!blocked(x, z)) trees.push([r1(x), r1(z), r1(uni(0.8, 1.1)), 'linden']);
    }
  }
}
for (let i = 0; i < 1100; i++) {
  const x = uni(PARK[0], PARK[2]), z = uni(PARK[1], PARK[3]);
  if (i % 3 === 0 && !blocked(x, z, 1.5) && !trees.some((t) => Math.hypot(t[0] - x, t[1] - z) < 3.2)) trees.push([r1(x), r1(z), r1(uni(0.75, 1.15)), 'birch']);
}
for (const c of COURTS) for (let i = 0; i < 45; i++) {
  const x = uni(c[0] + 6, c[2] - 6), z = uni(c[1] + 6, c[3] - 6);
  if (!blocked(x, z, 4) && !trees.some((t) => Math.hypot(t[0] - x, t[1] - z) < 5)) trees.push([r1(x), r1(z), r1(uni(0.8, 1.2)), pick(['linden', 'birch', 'poplar'])]);
}
for (let i = 0; i < 160; i++) {
  const x = uni(-195, 195), z = uni(-195, 195);
  if (!blocked(x, z, 4) && !inR(x, z, PARK) && !trees.some((t) => Math.hypot(t[0] - x, t[1] - z) < 6)) trees.push([r1(x), r1(z), r1(uni(0.8, 1.2)), pick(['linden', 'poplar', 'dead'])]);
}
// 오염 띠 안은 말라 죽은 나무
for (let i = 0; i < 60; i++) { const x = uni(RAD_X + 3, 195), z = uni(-195, 195); if (!foot.some((f) => inR(x, z, f, 3)) && !ROADS.some((r) => inR(x, z, r, 1.5))) trees.push([r1(x), r1(z), r1(uni(0.7, 1.1)), 'dead']); }

// 안뜰 놀이터: 그네 틀·미끄럼틀·모래 상자·벤치
for (const [cx, cz] of [[-140, -136], [130, 150]]) {
  boxes.push({ min: [cx - 2, 0, cz - 0.1], max: [cx - 1.85, 2.4, cz + 0.1], mat: 'metal', color: '#7a4a3a' }, { min: [cx + 1.85, 0, cz - 0.1], max: [cx + 2, 2.4, cz + 0.1], mat: 'metal', color: '#7a4a3a' }, { min: [cx - 2, 2.3, cz - 0.08], max: [cx + 2, 2.45, cz + 0.08], mat: 'metal', color: '#7a4a3a' });
  boxes.push({ min: [cx + 4, 0, cz + 3], max: [cx + 7, 0.35, cz + 6], mat: 'wood', color: '#8a7a55', name: '모래 상자' });
  boxes.push({ min: [cx - 6, 0, cz + 4], max: [cx - 5, 1.8, cz + 8], mat: 'metal', color: '#4a6a8a', name: '미끄럼틀' });
}

// ---------------------------------------------------------------- 적: 1층·땅에 있는 분대(건물 안 계단참 경비는 structures 의 guards)
const enemyGroups = [
  { squad: 'garages', faction: 'bandit', count: [2, 4], patrolRadius: 16, name: '차고 단지', spots: [[-150, 117.5], [-130, 136.5], [-170, 155.5], [-120, 174.5], [-160, 136.5], [-110, 117.5]] },
  { squad: 'houses', faction: 'bandit', count: [2, 3], patrolRadius: 18, name: '개인주택지', spots: [[-150, -10], [-125, 12], [-170.5, 42], [-135, 42], [-110, -20]] },
  { squad: 'station', faction: 'bandit', count: [1, 3], patrolRadius: 12, name: '역', spots: [[-38, -138], [-30, -154], [-51, -150], [-44, -164]] },
  { squad: 'market', faction: 'bandit', count: [1, 2], patrolRadius: 14, name: '시장', chance: 0.7, spots: [[-40, 126], [-20, 116], [-60, 136]] },
  { squad: 'altar', faction: 'cultist', count: [3, 5], patrolRadius: 10, name: '경기장 제단', spots: [[119, -10], [114, -4], [124, -5], [121, -9], [115, 0], [119, 1.5]] },
  { squad: 'hospital_yard', faction: 'cultist', count: [1, 2], patrolRadius: 12, name: '병원 앞', spots: [[125, -150], [140, -140], [108, -112]] },
  { squad: 'plaza', faction: 'cultist', count: [1, 3], patrolRadius: 14, name: '광장', chance: 0.7, spots: [[30, -30], [-20, 28], [56, 0], [44, 18]] },
];
// 광장 위(단 위) 순찰: 높이 4
// PMC 순찰 분대(60%): 동쪽 큰길 → 북쪽 큰길 → 서쪽 길 → 남쪽 큰길을 돌고 끝에서 되돌아온다. 밴딧·광신도와 마주치면 싸운다
enemyGroups.push({ squad: 'pmc_patrol', faction: 'pmc', count: [3, 4], patrolRadius: 6, name: 'PMC 순찰 분대', chance: 0.6,
  spots: [[66, 120], [64, 126], [68, 114], [66, 132]],
  route: [[66, 120], [66, 73], [-40, 73], [-93, 40], [-93, -75], [0, -75], [66, -75]] });
enemyGroups.push({ squad: 'plaza_top', faction: 'cultist', count: [1, 2], patrolRadius: 9, name: '광장 단 위', chance: 0.6, spots: [[0, -18, 4], [-14, 0, 4], [16, 2, 4]] });

// ---------------------------------------------------------------- 탈출구·트랜짓·상호작용
const extracts = [
  { id: 'south_checkpoint', name: '남쪽 검문소', pos: [66, 186.4], radius: 5, requires: null, marker: { kind: 'truck', front: [66, 199.6], dir: [0, -1], opening: ['s', 59, 73] } },
  { id: 'rail_tunnel_n', name: '북쪽 철도 터널', pos: [-60, -195], radius: 5, requires: null, marker: { kind: 'tunnel', side: 'n', mouth: [-60, -200], width: 6, height: 5.5, railFrom: -120, opening: ['n', -63, -57] } },
  { id: 'drain_pipe', name: '하천 배수관', pos: [-196.5, 82], radius: 3, requires: null, marker: { kind: 'culvert', mouth: [-200, 82], opening: ['w', 80, 84] } },
  // 옥상 헬기장: 엘리베이터(전기 필요)로만 올라간다. y 는 옥상 높이(12층 × 3m)
  { id: 'roof_heli', name: '중앙 타워 옥상 헬기장', pos: [45.9, -20.4], y: 36, radius: 4, requires: null, marker: { kind: 'helipad', at: [45.9, -20.4], y: 36 } },
];
const interactables = [
  // 광장 지하 변전소: 강변 발전소의 발전기실 퓨즈를 같은 레이드에 들고 와서 꽂으면 전기가 들어온다(타워 엘리베이터·조명)
  { id: 'substation', kind: 'substation', name: '변전소 배전반', pos: [28, 0.05, 6], size: [2.4, 2.1, 0.8], needs: 'plant_fuse', holdSeconds: 8, level: 0 },
  // 트랜짓: B2 배수 터널 입구 → 강변 발전소. 전송칸은 그 옆
  { id: 'drain_tunnel', kind: 'transit', name: '냉각수 배수 터널', to: 'riverside', arrive: 'drain', pos: [14, -2.95, 9.6], size: [3.2, 2.6, 0.3], noBox: true, level: -1 },
  { id: 'send_box', kind: 'send_box', name: '전송칸', pos: [10.5, -2.95, 6.6], size: [0.9, 0.9, 0.7], level: -1 },
];
const transitArrivals = { b2_drain: { pos: [14, 6.5], y: -2.95, yaw: 0 } };

// 조명(전기 들어오면 켜짐): 지하 주차장·변전소, 타워 로비·위층, 광장
const lights = [
  { pos: [-10, 3.2, -16], group: 'plaza', range: 22 }, { pos: [14, 3.2, -16], group: 'plaza', range: 22 }, { pos: [-10, 3.2, 10], group: 'plaza', range: 22 },
  { pos: [18, 3.2, 14], group: 'substation', range: 18 }, { pos: [14, -0.9, 2], group: 'substation', range: 14 },
  { pos: [37.8, 2.6, -19.6], group: 'tower', range: 14 }, { pos: [37.8, 20.6, -19.6], group: 'tower', range: 14 }, { pos: [37.8, 29.6, -19.6], group: 'tower', range: 14 },
];
const darkZones = [{ name: '역 화물칸', min: [-48, -160], max: [-36, -146] }];
const radZones = [];
for (let z = -180; z <= 180; z += 40) radZones.push({ name: '낙진 오염 띠', pos: [190, z], radius: 26, rate: 3 });
radZones.push({ name: '방사선과', pos: [160, -166], radius: 12, rate: 4 }, { name: '경기장 제단', pos: [119, -5], radius: 9, rate: 2 });

const map = {
  _doc: '원전 위성도시 맵(두 번째 맵). scripts/mapgen/satellite_town.mjs 가 만든다(직접 고치지 말 것). 좌표: x=동쪽, z=남쪽, y=위. structures = 여러 층 건물(src/raid/structures.js 가 판마다 펼침). transitArrivals = 트랜짓으로 들어올 때 도착 자리. interactables.transit = 다른 맵으로 넘어가는 배수 터널',
  id: 'satellite',
  name: '원전 위성도시',
  size: 400,
  bounds: [-200, 200],
  river: null,
  treeStyle: 'leafy',
  playerSpawns: [{ pos: [-197, -75], yaw: -90 }, { pos: [-195, -195], yaw: -90 }, { pos: [10, 197], yaw: 0 }, { pos: [40, -197], yaw: 180 }],
  transitArrivals,
  extracts,
  buildings,
  structures,
  boxes,
  containers,
  lootGroups: { _doc: '상자 묶음: 같은 group 후보 중 pick 만큼만 매판 나온다', garages: { pick: [6, 9] }, houses: { pick: [7, 11] }, market: { pick: [3, 5] } },
  enemyGroups,
  questSpots: [
    { id: 'sat_altar', name: '경기장 제단', pos: [119, -5], radius: 8, seconds: 5, action: '가이거 계수기로 측정하는 중' },
    { id: 'sat_substation', name: '광장 지하 변전소', pos: [18, 14], radius: 8, seconds: 4, action: '배전반을 살펴보는 중' },
  ],
  monster: { home: [-12, 6], roamingSpawns: [[-14, -22], [-20, 16]], darkHomes: [[-12, 6], [-14, -22], [-20, 16]] },
  radZones,
  darkZones,
  lights,
  interactables,
  roads: ROADS,
  rail: RAIL,
  squares: [SQUARE, FIELD, MARKET],
  plots,
  trees: trees.map(([x, z, s]) => [x, z, s]),
  treeKinds: trees.map((t) => t[3]),
  landmarks: [{ id: 'npp', kind: 'npp', name: '원자력발전소', pos: [330, -60] }],
  corpses: [[-6, -20], [20, -24]],
  terrain,
  cover,
};
writeFileSync(new URL('../../src/data/map_satellite.json', import.meta.url), JSON.stringify(map));
console.log(`buildings ${buildings.length}, structures ${structures.length}, boxes ${boxes.length}, containers ${containers.length}, trees ${trees.length}, cover ${cover.length}`);
