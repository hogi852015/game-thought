// 은신처 2D 배치도(기본 화면). 폐쇄된 지하철역을 위에서 본 평면도. 방을 누르면 오른쪽에 시설 창.
// 3D 걷기(src/hideout/walk.js)와 같은 layout(hideout.json)을 쓴다.
import { HIDEOUT, ITEMS } from '../core/data.js';
import { countItem, findItems, carryGrids, EQUIP_SLOTS } from '../sim/inventory.js';
import {
  FACILITIES, level, levelDef, nextDef, buildCheck, build, powered, hasGenerator, fuelCapacity, secondsPerCan,
  canAddFuel, addFuel, hideoutState, working, recipesFor, craftCheck, craft, repairQuote, repair, maxDur, roomOpen, rangeTargets, tick, stashRows,
} from '../sim/hideout.js';
import { PART_IDS } from '../sim/body.js';
import { LAMPS } from '../hideout/geometry.js';
import { BAL } from '../core/data.js';
import { playUI } from '../core/audio.js';

const L = HIDEOUT.layout;
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const won = (n) => `₽${Math.round(n).toLocaleString()}`;
const TUNNEL_DRAW = 80; // 2D 에서는 터널을 이만큼(x)까지만 그리고 끊는다
const hm = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h}시간 ${m}분` : `${m}분 ${s % 60}초`; };

/** 방 → 그 방을 누르면 보여 줄 시설 */
const ROOM_FAC = {
  substation: 'generator', platform_west: 'workbench', train: 'medbay', ticket: 'stash', shop1: 'stash', shop2: 'stash', shop3: 'stash',
  tunnel: 'range', platform_east: 'range', track_s: 'range', vent: 'decon', office: 'radio', turnstiles: 'gearrack', stairs: 'exit', concourse: null, passage: null, track_n: 'medbay',
};

export function renderBase(h, body) {
  const p = h.p;
  tick(p);
  const wrap = el('div', 'base'); body.appendChild(wrap);
  const left = el('div', 'base-left'); wrap.appendChild(left);
  const pw = powered(p);
  const st = hideoutState(p);
  const head = el('div', 'base-head');
  head.innerHTML = `<b>폐쇄된 지하철역</b> <span class="${pw ? 'ok' : 'bad'}">${hasGenerator(p) ? (pw ? `전기 있음 · 연료 ${hm(st.fuel)}` : '전기 없음 · 연료가 떨어졌다') : '전기 없음 · 발전기를 지어야 한다'}</span>`;
  const walk = el('button', 'walk-btn', '3D로 걷기');
  walk.onclick = () => h.app.startWalk();
  head.appendChild(walk);
  left.appendChild(head);
  left.appendChild(planSvg(p, h.baseSel, (fid) => { h.baseSel = fid; playUI('click'); h.render(); }, h.lightAnim));
  h.lightAnim = false;
  left.appendChild(el('p', 'muted', '방을 누르면 시설을 볼 수 있다. 처음엔 지상 계단·대합실·개찰구·매표소 창고·승강장 서쪽만 쓸 수 있고, 나머지는 시설을 지으면 열린다. 짓는 데 드는 아이템은 창고에 있는 것만 센다.'));
  const right = el('div', 'base-right'); wrap.appendChild(right);
  facilityPanel(h, right, h.baseSel || 'generator');
  // 1초마다 연료·회복 표시만 고친다
  h.timer = setInterval(() => {
    tick(p);
    const f = document.getElementById('fuel-left'); if (f) f.textContent = hm(hideoutState(p).fuel);
    const hp = document.getElementById('hp-now'); if (hp) hp.textContent = hpText(p);
  }, 1000);
}

function planSvg(p, sel, onPick, animate) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  const x0 = -48, z0 = -20, w = TUNNEL_DRAW + 4 - x0, hgt = 38;
  svg.setAttribute('viewBox', `${x0} ${z0} ${w} ${hgt}`);
  svg.setAttribute('class', 'plan');
  const add = (tag, attrs, parent = svg) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); parent.appendChild(e); return e; };
  const defs = add('defs', {});
  const pat = add('pattern', { id: 'hatch', width: 1.2, height: 1.2, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
  add('rect', { width: 1.2, height: 1.2, fill: '#191a16' }, pat);
  add('line', { x1: 0, y1: 0, x2: 0, y2: 1.2, stroke: '#34352c', 'stroke-width': 0.5 }, pat);
  const pw = powered(p);
  // 방
  for (const r of L.rooms) {
    const open = roomOpen(p, r);
    const fid = ROOM_FAC[r.id];
    const x1 = Math.min(r.x1, TUNNEL_DRAW);
    const g = add('g', { class: `room ${open ? 'open' : 'shut'} ${fid ? 'pick' : ''} ${fid && fid === sel ? 'sel' : ''} ${r.floor === 0 ? 'track' : ''}` });
    const fill = !open ? 'url(#hatch)' : r.floor === 0 ? (pw ? '#2c2b24' : '#1f1f1a') : pw ? '#4a4636' : '#2e2e27';
    add('rect', { x: r.x0, y: r.z0, width: x1 - r.x0, height: r.z1 - r.z0, fill, stroke: '#77745f', 'stroke-width': 0.18 }, g);
    if (r.id === 'tunnel') {
      // 터널이 길어서 끊어 그린다
      add('path', { d: `M${x1 - 1.5} ${r.z0 - 0.6} l1 2.6 -1 2.6 1 2.6`, stroke: '#c9b458', fill: 'none', 'stroke-width': 0.25 }, g);
      const t = add('text', { x: x1 - 3, y: r.z1 + 1.8, class: 'plan-sub', 'text-anchor': 'end' }, g); t.textContent = '→ 300m 까지';
    }
    // 시설 아이콘이 있는 작은 방은 이름을 아이콘 밑 글씨로 대신한다
    const hasIcon = Object.values(L.anchors).some((a) => Array.isArray(a) && a[0] > r.x0 && a[0] < x1 && a[1] > r.z0 && a[1] < r.z1);
    const big = ['stairs', 'concourse', 'platform_west', 'track_s', 'tunnel', 'platform_east'].includes(r.id);
    if (r.name && (!hasIcon || big)) {
      const cx = (r.x0 + x1) / 2, cz = (r.z0 + r.z1) / 2;
      const t = add('text', { x: cx, y: ({ platform_west: -1.6, track_s: 6.9, track_n: -6.1 })[r.id] ?? cz + 0.5, class: 'plan-label', 'text-anchor': 'middle' }, g);
      t.textContent = r.name;
      if (!open) { const s = add('text', { x: cx, y: cz + 2.1, class: 'plan-sub', 'text-anchor': 'middle' }, g); s.textContent = r.opens && FACILITIES[r.opens].planned ? '닫힘 · 다음 단계' : '닫힘 · 지으면 열림'; }
    }
    if (fid) g.addEventListener('click', () => onPick(fid));
  }
  // 선로 레일
  for (const zc of [-6.5, 6.5]) for (const dz of [-0.75, 0.75]) add('line', { x1: 0, y1: zc + dz, x2: TUNNEL_DRAW, y2: zc + dz, stroke: '#55544a', 'stroke-width': 0.12 });
  // 개찰구
  for (let z = -3.5; z <= 3.5; z += 1.75) add('rect', { x: -4.4, y: z - 0.25, width: 0.8, height: 0.5, fill: '#8a8670' });
  // 시설 아이콘 + 레벨
  for (const [fid, f] of Object.entries(FACILITIES)) {
    const a = L.anchors[fid]; if (!a) continue;
    const lv = level(p, fid);
    const g = add('g', { class: `fac ${fid === sel ? 'sel' : ''}` });
    const on = lv > 0 && working(p, fid);
    add('circle', { cx: a[0], cy: a[1], r: 1.5, fill: f.planned ? '#3a3a33' : lv ? (on ? '#7f9a4a' : '#8a6a2a') : '#3d3b33', stroke: '#c9b458', 'stroke-width': fid === sel ? 0.35 : 0.12 }, g);
    const t = add('text', { x: a[0], y: a[1] + 0.55, class: 'fac-lv', 'text-anchor': 'middle' }, g);
    t.textContent = f.planned ? '…' : String(lv);
    const n = add('text', { x: a[0], y: a[1] + 2.6, class: 'plan-name', 'text-anchor': 'middle' }, g); n.textContent = f.name;
    if (!f.planned && !lv) { const c = add('text', { x: a[0], y: a[1] + 3.7, class: 'plan-sub', 'text-anchor': 'middle' }, g); c.textContent = '안 지음'; }
    if (f.planned) { const c = add('text', { x: a[0], y: a[1] + 3.7, class: 'plan-sub', 'text-anchor': 'middle' }, g); c.textContent = '다음 단계'; }
    g.addEventListener('click', () => onPick(fid));
  }
  // 출구
  const ex = L.anchors.exit;
  const eg = add('g', { class: 'fac' });
  add('rect', { x: ex[0] - 0.8, y: ex[1] - 2.5, width: 1.6, height: 5, fill: '#5a2a22', stroke: '#c9b458', 'stroke-width': 0.12 }, eg);
  eg.addEventListener('click', () => onPick('exit'));
  // 천장 등(전기 들어오면 차례로 켜진다)
  LAMPS.forEach(([x, z], i) => {
    if (x > TUNNEL_DRAW - 2) return;
    const room = L.rooms.find((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);
    const lit = pw && (!room || roomOpen(p, room));
    const c = add('circle', { cx: x, cy: z, r: 0.45, class: `lamp ${lit ? 'lit' : ''} ${lit && animate ? 'anim' : ''}` });
    if (lit && animate) c.style.animationDelay = `${i * 0.18}s`;
  });
  return svg;
}

function costLine(p, nd) {
  const parts = [`<span class="${p.money >= nd.cost.money ? 'ok' : 'bad'}">${won(nd.cost.money)}</span>`];
  for (const [it, n] of nd.cost.items) { const have = countItem([p.stash], it); parts.push(`<span class="${have >= n ? 'ok' : 'bad'}">${ITEMS[it].name} ${have}/${n}</span>`); }
  for (const [fid, lv] of nd.requires) parts.push(`<span class="${level(p, fid) >= lv ? 'ok' : 'bad'}">${FACILITIES[fid].name} ${lv}레벨</span>`);
  return parts.join(' · ');
}
function hpText(p) {
  if (!p.health) return '다친 곳 없음';
  let cur = 0, max = 0;
  for (const k of PART_IDS) { cur += Math.max(0, p.health.hp[k]); max += p.health.max[k]; }
  return `체력 ${Math.round(cur)} / ${Math.round(max)}`;
}

function facilityPanel(h, box, fid) {
  const p = h.p;
  if (fid === 'exit') {
    box.appendChild(el('h2', null, '지상 계단'));
    box.appendChild(el('p', null, '지상으로 나가는 유일한 출입구. 셔터를 내려 두었다. 출격은 개찰구에서 한다.'));
    const b = el('button', 'go', '출격 화면'); b.onclick = () => { h.tab = 'raid'; h.render(); }; box.appendChild(b);
    return;
  }
  const f = FACILITIES[fid];
  const lv = level(p, fid);
  box.appendChild(el('h2', null, `${f.name} <small>${f.place}${f.planned ? '' : ` · ${lv}/${f.levels.length}레벨`}</small>`));
  box.appendChild(el('p', 'muted', f.desc));
  if (f.planned) {
    box.appendChild(el('p', 'warns', '아직 지을 수 없다. 다음 단계에 들어간다.'));
    if (fid === 'gearrack') { const b = el('button', 'go', '출격 화면'); b.onclick = () => { h.tab = 'raid'; h.render(); }; box.appendChild(b); }
    return;
  }
  const cur = levelDef(p, fid);
  if (cur) box.appendChild(el('p', null, `<b>지금</b>: ${cur.text}${cur.needsPower && !powered(p) ? ' <span class="bad">— 전기가 없어 멈춤</span>' : ''}`));
  const nd = nextDef(p, fid);
  if (nd) {
    const c = buildCheck(p, fid);
    const card = el('div', 'build-card');
    card.innerHTML = `<b>${lv ? `${lv + 1}레벨로 올리기` : '짓기'}</b>: ${nd.text}<br><small>${costLine(p, nd)}</small>`;
    const b = el('button', null, lv ? '올리기' : '짓기');
    b.disabled = !c.ok;
    b.onclick = () => {
      const wasPowered = powered(p);
      const r = build(p, fid);
      if (!r.ok) { h.app.toast(r.missing.join(', ')); return; }
      playUI('clank');
      h.app.toast(`${f.name} ${r.level}레벨 완성`);
      if (!wasPowered && powered(p)) h.lightAnim = true;
      h.render();
    };
    card.appendChild(b);
    box.appendChild(card);
  } else box.appendChild(el('p', 'ok', '최고 레벨'));

  const sec = (t) => box.appendChild(el('h3', null, t));
  if (fid === 'generator' && lv) {
    sec('연료');
    const st = hideoutState(p);
    const cap = fuelCapacity(p);
    box.appendChild(el('div', 'fuel-bar', `<i style="width:${Math.min(100, (st.fuel / cap) * 100)}%"></i>`));
    box.appendChild(el('p', null, `남은 가동 시간 <b id="fuel-left">${hm(st.fuel)}</b> / 최대 ${hm(cap)} · 연료통 1개 = ${hm(secondsPerCan(p))} · 창고에 연료통 ${countItem([p.stash], HIDEOUT.fuelItem)}개`));
    const c = canAddFuel(p);
    const b = el('button', null, c.ok ? '연료통 넣기' : c.why);
    b.disabled = !c.ok;
    b.onclick = () => { const was = powered(p); const r = addFuel(p); if (r.ok) { playUI('zip'); if (!was) h.lightAnim = true; h.app.toast('연료통을 넣었다'); } h.render(); };
    box.appendChild(b);
    box.appendChild(el('p', 'muted', '연료통은 레이드에서 줍거나 기술자에게 산다.'));
  }
  if (fid === 'medbay') {
    sec('몸 상태');
    box.appendChild(el('p', null, `<b id="hp-now">${hpText(p)}</b> · 피폭 ${Math.round(p.dose)}`));
    if (cur) box.appendChild(el('p', 'muted', working(p, 'medbay') ? `전기가 들어오는 동안 분당 ${cur.healPerMinute}씩 회복${cur.dosePerHour ? `, 시간당 피폭 ${cur.dosePerHour} 감소` : ''}. 골절·파괴 부위는 의사(치료 탭)나 의약품으로.` : '전기가 없어 회복이 멈췄다.'));
    recipes(h, box, fid);
  }
  if (fid === 'workbench') {
    box.appendChild(el('p', lv ? 'ok' : 'warns', lv ? '창고·장비 탭에서 총 우클릭 → 개조로 부품을 단다.' : '작업대가 없으면 은신처에서 총을 개조할 수 없다.'));
    if (lv >= 2) repairs(h, box);
    recipes(h, box, fid);
  }
  if (fid === 'stash') {
    box.appendChild(el('p', null, `창고 크기 10×${p.stash.h} (지금 레벨 기준 ${stashRows(p)}줄)`));
    const b = el('button', null, '창고 열기'); b.onclick = () => { h.tab = 'stash'; h.render(); }; box.appendChild(b);
  }
  if (fid === 'range') {
    const t = rangeTargets(p);
    box.appendChild(el('p', null, t.length ? `표적 ${t.map((x) => `${x}m`).join(' · ')}${powered(p) ? '' : ' <span class="bad">— 전기가 없어 터널이 깜깜하다</span>'}` : '잔해에 막혀 있다.'));
    if (t.length) { const b = el('button', null, '3D로 걸어가서 쏘기'); b.onclick = () => h.app.startWalk('range'); box.appendChild(b); }
    box.appendChild(el('p', 'muted', '맞힌 자리는 표적에 남고, 몇 cm 위·아래·옆에 맞았는지 화면에 뜬다. 쏜 탄은 실제로 줄어든다.'));
  }
}

function recipes(h, box, fid) {
  const p = h.p;
  const list = recipesFor(fid);
  if (!list.length) return;
  box.appendChild(el('h3', null, '만들기'));
  for (const r of list) {
    const c = craftCheck(p, r);
    const row = el('div', 'good' + (level(p, fid) < r.level ? ' locked' : ''));
    const [oid, n] = r.out;
    row.appendChild(el('span', 'g-name', `${ITEMS[oid].name}${n > 1 ? ` ×${n}` : ''}`));
    row.appendChild(el('span', 'g-meta', `${won(r.money)}${r.items.map(([it, k]) => ` + ${ITEMS[it].name} ${k}`).join('')}`));
    const b = el('button', null, c.ok ? '만들기' : c.missing[0]);
    b.disabled = !c.ok;
    b.onclick = () => { const res = craft(p, r); if (res.ok) { playUI('zip'); h.app.toast(`${ITEMS[oid].name} 만듦`); } else h.app.toast(res.missing.join(', ')); h.render(); };
    row.appendChild(b); box.appendChild(row);
  }
}

function repairs(h, box) {
  const p = h.p;
  box.appendChild(el('h3', null, '방어구 수리'));
  const list = [];
  for (const s of EQUIP_SLOTS) { const it = p.loadout.equip[s]; if (it && ITEMS[it.id].durability) list.push(it); }
  for (const { inst } of findItems([p.stash, ...carryGrids(p.loadout)], (o) => ITEMS[o.id].durability)) list.push(inst);
  const hurt = list.filter((it) => maxDur(it) - it.dur >= 0.5);
  if (!hurt.length) { box.appendChild(el('p', 'muted', '고칠 방어구가 없다.')); return; }
  for (const it of hurt) {
    const q = repairQuote(p, it);
    const row = el('div', 'good');
    row.appendChild(el('span', 'g-name', ITEMS[it.id].name));
    row.appendChild(el('span', 'g-meta', `${Math.round(it.dur)}/${Math.round(maxDur(it))} → 최대 ${Math.round(q.newMax ?? maxDur(it))}`));
    const b = el('button', null, q.ok ? won(q.price) : q.why);
    b.disabled = !q.ok;
    b.onclick = () => { if (repair(p, it)?.ok) { playUI('zip'); h.app.toast(`${ITEMS[it.id].name} 수리`); } h.render(); };
    row.appendChild(b); box.appendChild(row);
  }
}
