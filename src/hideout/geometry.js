// 은신처(폐쇄된 지하철역) 3D 충돌·그림 상자. three.js 없이 돌아가 시험에서도 쓴다.
// 2D 배치도와 같은 hideout.json layout 의 방·자리 좌표로 바닥·벽·천장·시설을 세운다.
// 상자: { min, max, move, shot, mat, tag, visible } (raid/mapgeom.js 와 같은 형식)
import { HIDEOUT } from '../core/data.js';
import { level, roomOpen, rangeTargets } from '../sim/hideout.js';

const L = HIDEOUT.layout;
export const F = L.F;          // 승강장·대합실 바닥 높이(선로 바닥 0)
export const C = L.ceiling;    // 천장
const T = 0.3;                 // 벽 두께
const TUNNEL_C = 5.0;
export const room = (id) => L.rooms.find((r) => r.id === id);

/** 전기가 들어오면 켜지는 천장 등 [x, z]. 2D 배치도 점과 같은 자리. 순서대로 하나씩 켜진다 */
export const LAMPS = [
  [-40, 0], [-30, -5], [-30, 5], [-22, 0], [-14, -5], [-14, 5], [-6, 0], [-25, -14], [-11, -14],
  [4, 0], [12, 0], [20, 0], [28, 0], [36, 0], [44, 0], [52, 0], [17, -6.2], [64, 6.5], [76, 6.5], [88, 6.5],
];
/** 비상등(처음부터 켜져 있는 흐린 등): 쓸 수 있는 곳만 */
export const EMERGENCY = [[-40, 0], [-18, 0], [-5, 0], [10, 0], [30, 0]];

/** 이 점의 방(바닥 높이·열렸는지 판단용) */
export function roomAt(x, z) {
  let best = null;
  for (const r of L.rooms) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) { if (!best || (r.x1 - r.x0) * (r.z1 - r.z0) < (best.x1 - best.x0) * (best.z1 - best.z0)) best = r; }
  return best;
}

/** 축에 평행한 벽 선분(문 틈 포함). gaps: [[u0, u1]] 세계 좌표 */
function wall(out, axis, fixed, a, b, y0, y1, gaps = [], mat = 'tile') {
  const gs = gaps.map(([u0, u1]) => [Math.max(a, u0), Math.min(b, u1)]).filter(([u0, u1]) => u1 > u0).sort((p, q) => p[0] - q[0]);
  let cur = a;
  const push = (u0, u1) => {
    if (u1 - u0 < 0.01) return;
    if (axis === 'x') out.push({ min: [u0, y0, fixed - T / 2], max: [u1, y1, fixed + T / 2], mat }); // x 방향으로 뻗은 벽(z 고정)
    else out.push({ min: [fixed - T / 2, y0, u0], max: [fixed + T / 2, y1, u1], mat });
  };
  for (const [u0, u1] of gs) { push(cur, u0); cur = Math.max(cur, u1); }
  push(cur, b);
}
const box = (out, x0, y0, z0, x1, y1, z1, mat, extra = {}) => { out.push({ min: [x0, y0, z0], max: [x1, y1, z1], mat, ...extra }); return out[out.length - 1]; };

/** 방 하나의 네 벽(문 하나). door = [변 n/s/e/w, 변 위 좌표, 폭] */
function roomWalls(out, r, h = C) {
  const d = r.door;
  const gap = (side) => (d && d[0] === side ? [[d[1] - d[2] / 2, d[1] + d[2] / 2]] : []);
  wall(out, 'x', r.z0, r.x0, r.x1, 0, h, gap('n'));
  wall(out, 'x', r.z1, r.x0, r.x1, 0, h, gap('s'));
  wall(out, 'z', r.x0, r.z0, r.z1, 0, h, gap('w'));
  wall(out, 'z', r.x1, r.z0, r.z1, 0, h, gap('e'));
}
/** 닫힌 문·셔터 상자(방이 안 열렸으면) */
function doorLeaf(out, r, mat, tag) {
  const [side, at, w] = r.door;
  const y1 = mat === 'shutter' ? C : F + 2.2;
  if (side === 'n' || side === 's') { const z = side === 'n' ? r.z0 : r.z1; return box(out, at - w / 2, 0, z - 0.08, at + w / 2, y1, z + 0.08, mat, { tag, room: r.id }); }
  const x = side === 'w' ? r.x0 : r.x1; return box(out, x - 0.08, 0, at - w / 2, x + 0.08, y1, at + w / 2, mat, { tag, room: r.id });
}

/**
 * 프로필(시설 레벨)에 맞춘 역 전체 상자 + 사격장 표적 + 상호작용 자리.
 * 반환 { boxes, targets: [{dist, center:[x,y,z], box}], spots: [{id, pos:[x,y,z], label}], emergency, lamps }
 */
export function stationGeometry(p) {
  const out = [];
  const open = (id) => roomOpen(p, room(id));
  // ---------- 바닥 ----------
  const cc = room('concourse');
  box(out, cc.x0, 0, cc.z0, 0, F, cc.z1, 'floor'); // 대합실 + 개찰구 + 통로
  for (const id of ['vent', 'substation', 'office', 'ticket', 'shop1', 'shop2', 'shop3']) { const r = room(id); box(out, r.x0, 0, r.z0, r.x1, F, r.z1, 'floor'); }
  box(out, 0, 0, -4, 60, F, 4, 'platform'); // 섬식 승강장
  // 지상 계단: 서쪽으로 올라가는 계단, 꼭대기는 내린 셔터
  const st = room('stairs');
  const steps = 12, run = (st.x1 - st.x0 - 1) / steps;
  for (let i = 0; i < steps; i++) box(out, st.x1 - (i + 1) * run, 0, st.z0, st.x1 - i * run, F + 0.3 * (i + 1), st.z1, 'floor');
  box(out, st.x0, 0, st.z0, st.x1 - steps * run, F + 0.3 * steps, st.z1, 'floor');
  box(out, st.x0 - 0.3, 0, st.z0, st.x0, F + 0.3 * steps + 3, st.z1, 'shutter', { tag: 'exit' });
  box(out, st.x0, F + 0.3 * steps + 2.8, st.z0, st.x1, F + 0.3 * steps + 3.2, st.z1, 'ceiling', { move: false });
  // ---------- 벽 ----------
  // 대합실: 방 문마다 틈
  const doorsOn = (side) => L.rooms.filter((r) => r.door && r.door[0] === ({ n: 's', s: 'n', e: 'w', w: 'e' })[side] && (side === 'n' ? r.z1 === cc.z0 : side === 's' ? r.z0 === cc.z1 : side === 'w' ? r.x1 === cc.x0 : r.x0 === cc.x1))
    .map((r) => [r.door[1] - r.door[2] / 2, r.door[1] + r.door[2] / 2]);
  wall(out, 'x', cc.z0, cc.x0, cc.x1, 0, C, doorsOn('n'));
  wall(out, 'x', cc.z1, cc.x0, cc.x1, 0, C, doorsOn('s'));
  wall(out, 'z', cc.x0, cc.z0, cc.z1, 0, C, [...doorsOn('w'), [st.z0, st.z1]]);
  wall(out, 'z', cc.x1, cc.z0, cc.z1, 0, C, [[-4, 4]]);
  for (const id of ['vent', 'substation', 'office', 'ticket', 'shop1', 'shop2', 'shop3']) roomWalls(out, room(id));
  wall(out, 'x', st.z0, st.x0, st.x1, 0, C + 3, []); wall(out, 'x', st.z1, st.x0, st.x1, 0, C + 3, []);
  wall(out, 'x', -4, -2, 0, 0, C); wall(out, 'x', 4, -2, 0, 0, C); // 통로
  // 승강장·선로 외벽
  wall(out, 'x', -9, 0, 60, 0, C); wall(out, 'x', 9, 0, 60, 0, C);
  wall(out, 'z', 0, -9, 9, 0, C, [[-4, 4]]);
  wall(out, 'z', 60, -9, 4, 0, C, [], 'concrete'); // 북쪽 선로 터널은 무너져 막혔다
  // 사격장 터널(남쪽 선로가 이어짐)
  const tn = room('tunnel');
  wall(out, 'x', tn.z0, 60, tn.x1, 0, TUNNEL_C, [], 'concrete'); wall(out, 'x', tn.z1, 60, tn.x1, 0, TUNNEL_C, [], 'concrete');
  wall(out, 'z', tn.x1, tn.z0, tn.z1, 0, TUNNEL_C, [], 'sand');
  // ---------- 천장 ----------
  box(out, -34, C, -18, 60, C + 0.3, 16, 'ceiling', { move: false });
  box(out, -46, C, -10, -34, C + 0.3, -4, 'ceiling', { move: false }); // 환기실
  box(out, -34 - T / 2, C, st.z0, -34 + T / 2, F + 0.3 * steps + 3, st.z1, 'tile'); // 계단 위 벽
  box(out, 60, TUNNEL_C, tn.z0, tn.x1, TUNNEL_C + 0.3, tn.z1, 'ceiling', { move: false });
  // ---------- 스크린도어 ----------
  const sd = (z, gaps) => wall(out, 'x', z, 0, 60, F, F + 2.1, gaps, 'glass');
  sd(-4, [[18.35, 19.65], [28.35, 29.65]]);
  sd(4, [[52, 56]]);
  // 선로 레일(보기만)
  for (const zc of [-6.5, 6.5]) for (const dz of [-0.75, 0.75]) box(out, 0, 0, zc + dz - 0.04, zc > 0 ? tn.x1 - 1 : 60, 0.16, zc + dz + 0.04, 'rail', { move: false, shot: false });
  // ---------- 개찰구 ----------
  for (const z of [-3.6, -1.8, 0, 1.8, 3.6]) box(out, -4.6, F, z - 0.18, -3.4, F + 1.0, z + 0.18, 'metal', { tag: 'turnstile' });
  // ---------- 매표소(기본 창고): 선반 ----------
  const tk = room('ticket');
  box(out, tk.x0 + 0.3, F, tk.z1 - 1.0, tk.x1 - 0.3, F + 2.0, tk.z1 - 0.3, 'shelf');
  box(out, tk.x0 + 0.3, F, tk.z0 + 0.6, tk.x0 + 2.2, F + 1.0, tk.z0 + 1.5, 'wood'); // 매표 창구
  // ---------- 상가 셔터(창고 확장) ----------
  for (const id of ['shop1', 'shop2', 'shop3']) {
    const r = room(id);
    if (!open(id)) doorLeaf(out, r, 'shutter', 'shutter');
    else box(out, r.x0 + 0.3, F, r.z1 - 1.0, r.x1 - 0.3, F + 2.0, r.z1 - 0.3, 'shelf');
  }
  // ---------- 변전실(발전기) ----------
  const ss = room('substation');
  if (!open('substation')) doorLeaf(out, ss, 'rust', 'door');
  box(out, ss.x0 + 0.5, F, ss.z0 + 0.5, ss.x0 + 3, F + 2.6, ss.z0 + 2.5, 'metal'); // 죽은 변압기
  box(out, ss.x1 - 3, F, ss.z0 + 0.5, ss.x1 - 0.5, F + 2.6, ss.z0 + 2.5, 'metal');
  const ga = L.anchors.generator;
  if (level(p, 'generator') > 0) {
    box(out, ga[0] - 1.3, F, ga[1] - 0.7, ga[0] + 1.3, F + 1.5, ga[1] + 0.7, 'generator', { tag: 'generator' });
    box(out, ga[0] - 1.0, F + 1.5, ga[1] - 0.15, ga[0] - 0.7, C, ga[1] + 0.15, 'metal', { move: false }); // 배기관
    box(out, ga[0] + 1.3, F, ga[1] - 0.6, ga[0] + 1.6, F + 1.8, ga[1] + 0.6, 'metal'); // 제어반
    for (let i = 0; i < Math.min(3, level(p, 'generator')); i++) box(out, ss.x0 + 0.6 + i * 0.6, F, ss.z1 - 1.0, ss.x0 + 1.05 + i * 0.6, F + 0.6, ss.z1 - 0.7, 'rust'); // 연료통
  }
  // ---------- 역무실·환기실(다음 단계): 닫힌 문 ----------
  for (const id of ['office', 'vent']) if (!open(id)) doorLeaf(out, room(id), 'rust', 'door');
  // ---------- 작업대 ----------
  const wa = L.anchors.workbench;
  if (level(p, 'workbench') > 0) {
    box(out, wa[0] - 1.6, F, wa[1] - 0.5, wa[0] + 1.6, F + 0.9, wa[1] + 0.5, 'wood', { tag: 'workbench' });
    box(out, wa[0] - 1.6, F + 0.9, wa[1] + 0.35, wa[0] + 1.6, F + 2.0, wa[1] + 0.5, 'board', { move: false });
  } else box(out, wa[0] - 1.2, F, wa[1] - 0.6, wa[0] + 1.0, F + 0.6, wa[1] + 0.4, 'rubble'); // 부서진 벤치 더미
  // ---------- 멈춘 객차(의무실) ----------
  const tr = room('train');
  box(out, tr.x0, 0, tr.z0, tr.x1, F, tr.z1, 'train');
  const trTop = F + 2.4;
  wall(out, 'x', tr.z0, tr.x0, tr.x1, F, trTop, [], 'train');
  wall(out, 'x', tr.z1, tr.x0, tr.x1, F, trTop, [[18.35, 19.65], [28.35, 29.65]], 'train');
  wall(out, 'z', tr.x0, tr.z0, tr.z1, F, trTop, [], 'train'); wall(out, 'z', tr.x1, tr.z0, tr.z1, F, trTop, [], 'train');
  box(out, tr.x0, trTop, tr.z0, tr.x1, trTop + 0.4, tr.z1, 'train');
  if (!open('train')) for (const x of [19, 29]) box(out, x - 0.65, F, tr.z1 - 0.08, x + 0.65, F + 2.2, tr.z1 + 0.08, 'train', { tag: 'door' });
  else {
    for (const x of [15, 23, 31]) box(out, x - 1, F, tr.z0 + 0.35, x + 1, F + 0.55, tr.z0 + 1.25, 'bed'); // 침상
    box(out, 25.5, F, tr.z0 + 0.3, 26.5, F + 1.8, tr.z0 + 0.8, 'medcab');
  }
  // ---------- 동쪽 잔해(사격장을 지으면 치운다) ----------
  const rangeOpen = open('tunnel');
  if (!rangeOpen) {
    box(out, 40, 0, -9, 41.5, C, 9, 'rubble', { tag: 'rubble' });
    box(out, 60.2, 0, tn.z0, 61.5, TUNNEL_C, tn.z1, 'rubble');
  }
  // 승강장 → 남쪽 선로 계단(점검용)
  for (let i = 0; i < 3; i++) box(out, 52, 0, 4 + i, 56, F - 0.275 * (i + 1), 5 + i, 'floor');
  // ---------- 사격장 ----------
  const R = L.range, targets = [];
  if (rangeOpen) {
    box(out, R.shooterX + 1.0, 0, 5.0, R.shooterX + 1.6, 0.95, 8.0, 'wood', { tag: 'bench' }); // 사대
    for (const d of rangeTargets(p)) {
      const x = R.shooterX + d, z = R.targetZ[String(d)], y = R.targetY + 0.15;
      const w = d >= 200 ? 0.9 : 0.6, h = d >= 200 ? 1.2 : 0.9;
      const b = box(out, x, y - h / 2, z - w / 2, x + 0.06, y + h / 2, z + w / 2, 'target', { tag: 'target', dist: d });
      box(out, x + 0.08, 0, z - 0.05, x + 0.18, y - h / 2, z + 0.05, 'metal', { shot: false, move: true }); // 받침대(총알은 지나감)
      targets.push({ dist: d, center: [x, y, z], w, h, box: b });
    }
  }
  for (const b of out) { if (b.move === undefined) b.move = true; if (b.shot === undefined) b.shot = true; }
  // ---------- 상호작용 자리 ----------
  const A = L.anchors, fy = F + 1;
  const spots = [
    { id: 'stash', pos: [A.stash[0], fy, A.stash[1]], label: '매표소 창고 열기', r: 3 },
    { id: 'gearrack', pos: [-4, fy, 0], label: '개찰구: 출격 화면으로', r: 2.5 },
    { id: 'exit', pos: [st.x0 + 1, F + 0.3 * steps + 1, 0], label: '지상 셔터: 출격 화면으로', r: 3 },
    { id: 'workbench', pos: [wa[0], fy, wa[1]], label: level(p, 'workbench') ? '작업대' : '작업대 자리(짓기)', r: 2.6 },
    { id: 'generator', pos: open('substation') ? [ga[0], fy, ga[1]] : [ss.door[1], fy, ss.z1], label: level(p, 'generator') ? '발전기' : '변전실 문(발전기 짓기)', r: 2.6 },
    { id: 'medbay', pos: open('train') ? [23, fy, -6.3] : [19, fy, -4.0], label: level(p, 'medbay') ? '의무실' : '객차 문(의무실 짓기)', r: 2.6 },
    { id: 'range', pos: rangeOpen ? [R.shooterX + 0.5, 1.2, 6.5] : [39.5, fy, 0], label: rangeOpen ? '사대: 표적 자국 지우기' : '잔해 더미(사격장 짓기)', r: 2.6 },
  ];
  for (const id of ['shop1', 'shop2', 'shop3']) { const r = room(id); spots.push({ id: 'stash', pos: [r.door[1], fy, r.z0], label: open(id) ? '창고 열기' : '셔터(창고 확장)', r: 2.4 }); }
  spots.push({ id: 'radio', pos: [room('office').door[1], fy, room('office').z1], label: '역무실(무전실, 다음 단계)', r: 2.2 });
  spots.push({ id: 'decon', pos: [room('vent').x1, fy, room('vent').door[1]], label: '환기실(제염실, 다음 단계)', r: 2.2 });
  return { boxes: out, targets, spots, lamps: LAMPS, emergency: EMERGENCY };
}

/** 이 점 바닥 높이(스폰용) */
export function floorAt(boxes, x, z) {
  let g = 0;
  for (const b of boxes) if (b.move && x >= b.min[0] && x <= b.max[0] && z >= b.min[2] && z <= b.max[2] && b.max[1] <= F + 0.01 && b.max[1] > g) g = b.max[1];
  return g;
}
