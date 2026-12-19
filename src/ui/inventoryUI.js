// 격자 인벤토리 화면 (레이드와 은신처가 같이 쓴다). 끌어서 놓기, R로 회전, Ctrl+클릭·더블클릭 빠른 이동, Alt+클릭 바로 장착, 우클릭 메뉴.
import { ITEMS, WEAPONS, BAL } from '../core/data.js';
import { repairQuote, repair, maxDur } from '../sim/hideout.js';
import {
  canPlace, place, removeFrom, sizeOf, autoInsert, carryGrids, EQUIP_SLOTS, SLOT_NAMES, slotAccepts, secureAccepts,
  gridAccepts, loadoutWeight, ammoFitsMag, newItem, weightOf, itemValue, magLevelText, magFitsWeapon,
} from '../sim/inventory.js';
import { openModPanel, closeModPanel, statsSummary, modDesc } from './modUI.js';
import { modFits, weaponSlots, canSwapInRaid } from '../sim/mods.js';
import { MODS } from '../core/data.js';
import { PART_IDS } from '../sim/body.js';
import { playUI } from '../core/audio.js';
import { bestSale } from '../sim/trade.js';
import { medLeft } from '../sim/meds.js';
import { survivalNow } from '../sim/survival.js';

const CELL = 46;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const TYPE_COLORS = { food: '#4d5a2a', weapon: '#3b3f36', ammo: '#5b4b2b', mag: '#3a3a3a', armor: '#34402f', helmet: '#34402f', rig: '#3d4a33', backpack: '#3d4a33', med: '#5a2e2e', rad: '#4f5a1f', quest: '#6a4a14', junk: '#45423b', valuable: '#5d4f1e', mask: '#2e3c40', suit: '#5a5a1f', filter: '#2e3c40', mod: '#36403f', key: '#5e5a2a' };

export class InventoryUI {
  constructor(root, app) {
    this.root = root; this.app = app;
    this.inventoryOpen = false;
    this.mode = 'hideout';
    this.loot = null; // { name, grid }
    this.drag = null;
    this.menu = null;
    this.tip = el('div', 'tip'); document.body.appendChild(this.tip);
    addEventListener('mousemove', (e) => this.onMove(e));
    addEventListener('mouseup', (e) => this.onUp(e));
    addEventListener('keydown', (e) => { if (this.drag && e.code === 'KeyR') { this.drag.rot = !this.drag.rot; this.updateGhost(); } });
    addEventListener('mousedown', (e) => { if (this.menu && !this.menu.contains(e.target)) this.closeMenu(); });
    // Alt+클릭 뒤 Alt를 떼도 브라우저 메뉴로 포커스가 가지 않게
    addEventListener('keyup', (e) => { if (e.key === 'Alt') e.preventDefault(); });
  }
  // 레이드 중에는 그 판의 캐릭터(두 번째 캐릭터일 수도 있다)의 장비
  get lo() { return this.app.raid?.loadout || this.app.profile.loadout; }
  get raid() { return this.app.raid; }
  inRaid() { return this.mode === 'raid'; }

  // ---------- 열기/닫기 ----------
  openInventory(loot) {
    this.loot = loot; this.inventoryOpen = true; this.mode = 'raid';
    this.root.classList.add('open'); this.app.input.unlock();
    this.render();
  }
  closeInventory() {
    this.inventoryOpen = false; this.loot = null;
    this.root.classList.remove('open'); this.closeMenu(); closeModPanel(); this.tip.style.display = 'none';
    if (this.drag) this.cancelDrag();
    if (this.mode === 'raid') this.app.input.lock();
  }
  refresh() { if (this.inventoryOpen || this.mode === 'hideout') this.render(); }

  /** 은신처 화면 안에 붙여서 쓴다: right = { title, grid } 또는 { grid, build() } (build는 그릴 때마다 오른쪽 칸을 새로 만든다) */
  mountHideout(container, right) {
    this.mode = 'hideout'; this.root = container; this.loot = right; this.inventoryOpen = false;
    this.render();
  }

  // ---------- 그리기 ----------
  render() {
    const r = this.root;
    // 상인 탭처럼 인벤토리 화면 없이 격자만 빌려 쓰는 경우: 은신처 화면을 통째로 다시 그린다
    if (!r) { if (this.mode === 'hideout') this.app.hideout?.render(); return; }
    r.innerHTML = '';
    const wrap = el('div', 'inv-wrap');
    wrap.append(this.renderEquip(), this.renderBody(), this.renderRight());
    r.appendChild(wrap);
    if (this.mode === 'raid') {
      const help = el('div', 'inv-help', 'Tab 닫기 · 끌어서 옮기기(R 회전) · Ctrl+클릭/더블클릭 빠른 이동 · Alt+클릭 바로 장착 · 우클릭 메뉴(먹기·사용) · 탄을 탄창에 놓으면 삽탄');
      r.appendChild(help);
    }
  }
  renderEquip() {
    const col = el('div', 'inv-col inv-equip');
    col.appendChild(el('h3', null, '장비'));
    for (const s of EQUIP_SLOTS) {
      const box = el('div', 'slot');
      box.dataset.slot = s;
      box.appendChild(el('div', 'slot-name', SLOT_NAMES[s]));
      const inst = this.lo.equip[s];
      if (inst) {
        const it = this.itemEl(inst, { slot: s });
        it.style.position = 'relative'; it.style.width = '100%'; it.style.height = '42px';
        box.appendChild(it);
      }
      col.appendChild(box);
    }
    // 몸 상태
    const body = this.mode === 'raid' ? this.raid?.player.body : null;
    const hp = el('div', 'health');
    hp.appendChild(el('h3', null, '몸 상태'));
    const B = body || this.app.profileBody();
    for (const p of PART_IDS) {
      const row = el('div', 'hp-row');
      const frac = Math.max(0, B.hp[p]) / B.max[p];
      row.appendChild(el('span', 'hp-name', BAL.body.parts[p].name));
      const bar = el('span', 'hp-bar'); const fill = el('i'); fill.style.width = `${frac * 100}%`; fill.style.background = frac <= 0 ? '#222' : frac < 0.35 ? '#b33' : frac < 0.7 ? '#c90' : '#6a4';
      bar.appendChild(fill); row.appendChild(bar);
      row.appendChild(el('span', 'hp-num', `${Math.ceil(Math.max(0, B.hp[p]))}/${Math.round(B.max[p])}`));
      const flags = [];
      if (B.bleed?.[p]) flags.push('출혈'); if (B.fracture?.[p]) flags.push('골절'); if (B.hp[p] <= 0) flags.push('파괴');
      if (flags.length) row.appendChild(el('span', 'hp-flag', flags.join(' ')));
      hp.appendChild(row);
    }
    const w = loadoutWeight(this.lo);
    const W = BAL.player.weight;
    hp.appendChild(el('div', 'weight ' + (w > W.overloaded ? 'bad' : w > W.heavy ? 'warn' : ''), `무게 ${w.toFixed(1)} kg ${w > W.overloaded ? '(과적)' : w > W.heavy ? '(무거움)' : ''}`));
    const dose = this.mode === 'raid' ? this.raid?.player.dose : this.app.profile.dose;
    hp.appendChild(el('div', 'dose', `누적 피폭 ${Math.round(dose || 0)}`));
    // 에너지·수분 게이지
    const sv = this.mode === 'raid' && this.raid?.player?.energy != null ? this.raid.player : survivalNow(this.app.profile);
    const low = BAL.survival.lowAt;
    for (const [k, name, color] of [['energy', '에너지', '#c9a23a'], ['hydration', '수분', '#3a8fc9']]) {
      const v = sv[k], row = el('div', 'hp-row');
      row.appendChild(el('span', 'hp-name', name));
      const bar = el('span', 'hp-bar'); const fill = el('i'); fill.style.width = `${v}%`; fill.style.background = v < low ? '#b33' : color;
      bar.appendChild(fill); row.appendChild(bar);
      row.appendChild(el('span', 'hp-num', `${Math.round(v)}/${BAL.survival.max}`));
      hp.appendChild(row);
    }
    if (this.mode !== 'raid') hp.appendChild(el('div', 'muted', '은신처에서는 10분이면 가득 찬다'));
    col.appendChild(hp);
    return col;
  }
  renderBody() {
    const col = el('div', 'inv-col inv-body');
    col.appendChild(el('h3', null, '주머니'));
    const pk = el('div', 'grid-row');
    this.lo.pockets.forEach((g) => pk.appendChild(this.gridEl(g, { owner: 'pocket' })));
    col.appendChild(pk);
    for (const s of ['rig', 'backpack']) {
      const inst = this.lo.equip[s];
      if (!inst) continue;
      col.appendChild(el('h3', null, ITEMS[inst.id].name));
      const row = el('div', 'grid-row');
      inst.grids.forEach((g) => row.appendChild(this.gridEl(g, { owner: inst })));
      col.appendChild(row);
    }
    if (this.lo.noSecure) col.appendChild(el('h3', 'secure-title', '보안 컨테이너 없음 (두 번째 캐릭터)'));
    else {
      col.appendChild(el('h3', 'secure-title', `보안 컨테이너 (${this.lo.secure.w}×${this.lo.secure.h}) — 죽어도 지켜진다`));
      col.appendChild(this.gridEl(this.lo.secure, { owner: 'secure' }));
    }
    return col;
  }
  renderRight() {
    const col = el('div', 'inv-col inv-loot');
    const L = this.loot;
    // 은신처 창고처럼 오른쪽을 직접 그리는 경우: 매번 새로 만들어야 옮긴 결과가 보인다
    if (L?.build) { col.appendChild(L.build()); return col; }
    if (L?.element) { col.appendChild(L.element); return col; }
    if (L?.grid) {
      col.appendChild(el('h3', null, L.name || L.title));
      const holder = el('div', 'loot-scroll');
      holder.appendChild(this.gridEl(L.grid, { owner: 'loot' }));
      col.appendChild(holder);
    } else if (this.mode === 'raid') {
      col.appendChild(el('h3', null, '주변'));
      col.appendChild(el('p', 'muted', '상자나 시체 앞에서 F로 뒤지면 여기에 내용물이 보인다. 아이템을 창 바깥으로 끌어 놓으면 바닥에 버린다.'));
    }
    return col;
  }
  gridEl(grid, ctx) {
    const g = el('div', 'grid');
    g.style.width = `${grid.w * CELL}px`; g.style.height = `${grid.h * CELL}px`;
    g.style.backgroundSize = `${CELL}px ${CELL}px`;
    g._grid = grid; g._ctx = ctx;
    for (const inst of grid.items) {
      const it = this.itemEl(inst, { grid, owner: ctx.owner });
      const [w, h] = sizeOf(inst);
      it.style.left = `${inst.x * CELL}px`; it.style.top = `${inst.y * CELL}px`;
      it.style.width = `${w * CELL - 2}px`; it.style.height = `${h * CELL - 2}px`;
      g.appendChild(it);
    }
    return g;
  }
  itemEl(inst, src) {
    const d = ITEMS[inst.id];
    const it = el('div', 'item');
    it._inst = { inst, src };
    it.style.background = TYPE_COLORS[d.type] || '#444';
    it.appendChild(el('span', 'item-name', d.short || d.name));
    let badge = '';
    if (d.stack) badge = String(inst.count);
    if (d.type === 'mag' && (!this.inRaid() || inst.known)) badge = `${inst.rounds.length}/${d.capacity}`;
    if (d.type === 'mag' && this.inRaid() && !inst.known) badge = '?';
    if (d.type === 'weapon') {
      const wd = WEAPONS[inst.id];
      if (wd.magItem) badge = inst.mag ? '탄창' : '탄창 없음';
      else badge = this.inRaid() ? '' : `${inst.tube.length + (inst.chamber ? 1 : 0)}발`;
    }
    if (inst.dur != null && d.durability) badge = `${Math.round(inst.dur)}/${Math.round(maxDur(inst))}`;
    if (d.type === 'mask') badge = inst.filter > 0 ? `필터 ${Math.round(inst.filter)}s` : '필터 없음';
    if (d.medHp) badge = `${Math.ceil(medLeft(inst))}/${d.medHp}`;
    if (badge) it.appendChild(el('span', 'item-badge', badge));
    if (this.raid?.weapons?.loading?.mag === inst) it.classList.add('loading');
    it.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      // Ctrl+클릭: 반대편으로 바로 옮기기, Alt+클릭: 바로 장착(장착한 건 벗기)
      if (e.ctrlKey || e.metaKey) { this.tip.style.display = 'none'; this.quickMove(inst, src); return; }
      if (e.altKey) { this.tip.style.display = 'none'; this.quickEquip(inst, src); return; }
      this.startDrag(inst, src, e);
    });
    it.addEventListener('dblclick', (e) => { if (!e.ctrlKey && !e.metaKey && !e.altKey) this.quickMove(inst, src); });
    it.addEventListener('contextmenu', (e) => { e.preventDefault(); this.openMenu(inst, src, e); });
    it.addEventListener('mouseenter', () => this.showTip(inst, it));
    it.addEventListener('mouseleave', () => { this.tip.style.display = 'none'; });
    return it;
  }
  showTip(inst, anchor) {
    if (this.drag) return;
    const d = ITEMS[inst.id];
    const lines = [`<b>${d.name}</b>`, `${d.w}×${d.h} · ${weightOf(inst).toFixed(2)} kg · 기준가 ₽${itemValue(inst).toLocaleString()}`];
    if (d.class) lines.push(`방어 등급 ${d.class} · 내구도 ${Math.round(inst.dur)}/${Math.round(maxDur(inst))}${maxDur(inst) < d.durability ? ` (새것 ${d.durability}, 수리로 줄어듦)` : ''}`);
    if (d.type === 'ammo') { const a = this.app.ammoStats(inst.id); lines.push(`피해 ${a.damage}${a.pellets > 1 ? ' × ' + a.pellets + '알' : ''} · 관통력 ${a.penetration}`); }
    if (d.type === 'mag') lines.push(this.inRaid() && !inst.known ? '남은 탄: 살펴봐야 안다 (우클릭 → 살펴보기)' : `탄 ${inst.rounds.length}/${d.capacity}${inst.rounds.length ? ' · 다음 탄: ' + ITEMS[inst.rounds[inst.rounds.length - 1]].short : ''}`);
    if (d.type === 'weapon') {
      const wd = WEAPONS[inst.id];
      lines.push(`${{ auto: '자동', pump: '펌프', bolt: '볼트액션', semi: '반자동' }[wd.mode]} · ${wd.mode === 'bolt' || wd.mode === 'pump' ? `한 발 장전 ${(60 / wd.rpm).toFixed(1)}초` : `분당 ${wd.rpm}발`} · 탄 ${wd.ammo.map((a) => ITEMS[a].short).join('/')}`);
      const mods = Object.values(inst.mods || {}).filter(Boolean);
      if (mods.length) lines.push(`부품: ${mods.map((m) => ITEMS[m.id].short).join(', ')}`);
      lines.push(...statsSummary(inst).slice(0, 2), statsSummary(inst)[5]);
      if (!this.inRaid()) lines.push(wd.magItem ? `탄창: ${inst.mag ? `${inst.mag.rounds.length}/${ITEMS[inst.mag.id].capacity}` : '없음'} · 약실: ${inst.chamber ? ITEMS[inst.chamber].short : '비었음'}` : `${wd.mode === 'bolt' ? '내장 탄창' : '관형 탄창'} ${inst.tube.length}/${wd.mag} · 약실: ${inst.chamber ? ITEMS[inst.chamber].short : '비었음'}`);
      else lines.push('남은 탄은 V(탄창 확인), B(약실 확인)로 본다');
    }
    if (d.type === 'mod') lines.push(modDesc(inst.id), '총 위에 끌어다 놓거나 총 우클릭 → 개조');
    if (d.material) lines.push(`재질: ${BAL.armor.materials[d.material].name} · ${materialNote(d.material)}`);
    if (d.medHp) lines.push(`남은 치료량 ${Math.ceil(medLeft(inst))}/${d.medHp} · 체력 1당 1 · 출혈 ${d.bleedCost}${d.fractureCost ? ` · 골절 ${d.fractureCost}` : ' · 골절은 못 고친다'}`, '우클릭 → 사용: 출혈부터 막고 가장 다친 부위부터 채운다. 움직이면 멈춘다');
    if (d.type === 'food') lines.push(foodLine(d));
    if (d.useTime) lines.push(`${d.type === 'food' ? '먹는 데' : '사용'} ${d.useTime}초 (우클릭 → ${d.type === 'food' ? '먹기' : '사용'})`);
    if (d.type !== 'quest' && inst.uid != null) {
      const b = bestSale(this.app.profile, inst);
      if (b && b.price > 0) lines.push(`가장 비싸게 사는 상인: ${b.name} ₽${b.price.toLocaleString()}`);
    }
    if (d.type === 'quest') lines.push('퀘스트 아이템');
    if (d.type === 'nvg') lines.push(d.desc);
    if (d.type === 'key') lines.push(`${d.desc}`, `남은 사용 ${inst.uses ?? d.uses}/${d.uses}회 · 0회가 되면 부러진다`);
    this.tip.innerHTML = lines.join('<br>');
    const r = anchor.getBoundingClientRect();
    this.tip.style.display = 'block';
    this.tip.style.left = `${Math.min(innerWidth - 300, r.right + 8)}px`; this.tip.style.top = `${Math.min(innerHeight - 140, r.top)}px`;
  }

  // ---------- 끌어서 놓기 ----------
  startDrag(inst, src, e) {
    this.closeMenu(); this.tip.style.display = 'none';
    this.drag = { inst, src, rot: inst.rot, ghost: el('div', 'item ghost') };
    this.drag.ghost.appendChild(el('span', 'item-name', ITEMS[inst.id].short || ITEMS[inst.id].name));
    document.body.appendChild(this.drag.ghost);
    this.updateGhost(); this.onMove(e);
  }
  updateGhost() {
    const d = this.drag; if (!d) return;
    const tmp = { ...d.inst, rot: d.rot };
    const [w, h] = sizeOf(tmp, d.rot);
    d.ghost.style.width = `${w * CELL - 2}px`; d.ghost.style.height = `${h * CELL - 2}px`;
    d.ghost.style.background = TYPE_COLORS[ITEMS[d.inst.id].type] || '#444';
  }
  onMove(e) {
    if (!this.drag) return;
    this.drag.ghost.style.left = `${e.clientX - CELL / 2}px`; this.drag.ghost.style.top = `${e.clientY - CELL / 2}px`;
    this.drag.mx = e.clientX; this.drag.my = e.clientY;
  }
  cancelDrag() { this.drag?.ghost.remove(); this.drag = null; }
  onUp(e) {
    const d = this.drag; if (!d) return;
    this.drag = null; d.ghost.remove();
    const under = document.elementsFromPoint(e.clientX, e.clientY);
    const gridEl = under.find((x) => x.classList?.contains('grid'));
    const slotEl = under.find((x) => x.classList?.contains('slot'));
    const itemEl = under.find((x) => x.classList?.contains('item') && !x.classList.contains('ghost'));
    const special = under.find((x) => x.dataset?.drop);
    if (special) { this.app.onSpecialDrop?.(special.dataset.drop, d.inst, d.src); return; }
    // 다른 아이템 위에 놓기: 탄 → 탄창(삽탄), 탄창 → 총
    const target = itemEl?._inst;
    if (target && target.inst !== d.inst && this.combine(d.inst, d.src, target)) return;
    if (slotEl) { this.moveToSlot(d.inst, d.src, slotEl.dataset.slot); return; }
    if (gridEl) {
      const rect = gridEl.getBoundingClientRect();
      const tmp = { ...d.inst, rot: d.rot };
      const [w, h] = sizeOf(tmp, d.rot);
      const x = Math.round((e.clientX - rect.left) / CELL - w / 2), y = Math.round((e.clientY - rect.top) / CELL - h / 2);
      this.moveToGrid(d.inst, d.src, gridEl._grid, gridEl._ctx, x, y, d.rot);
      return;
    }
    // 창 바깥: 레이드에서는 바닥에 버린다
    if (this.inRaid() && !e.target.closest?.('.inv-wrap')) { this.detach(d.inst, d.src); this.raid.dropOnGround(d.inst, `${ITEMS[d.inst.id].name}을(를) 버렸다`); this.render(); }
  }
  detach(inst, src) {
    if (src.slot) { this.lo.equip[src.slot] = null; return true; }
    return removeFrom(src.grid, inst);
  }
  restore(inst, src) {
    if (src.slot) { this.lo.equip[src.slot] = inst; return; }
    place(src.grid, inst, inst.x, inst.y, inst.rot);
  }
  moveToGrid(inst, src, grid, ctx, x, y, rot) {
    if (ctx.owner === 'secure' && !secureAccepts(inst)) return this.note('총기·방어구·큰 장비는 보안 컨테이너에 넣을 수 없다');
    if (!gridAccepts(grid, inst, typeof ctx.owner === 'object' || ctx.owner === 'pocket')) return this.note('가방이나 조끼는 비어 있어야 다른 곳에 넣을 수 있다');
    if (src.slot && inst.grids && inst.grids.includes(grid)) return;
    // 같은 탄끼리 합치기
    const d = ITEMS[inst.id];
    if (d.stack) {
      const other = grid.items.find((o) => o !== inst && o.id === inst.id && o.x <= x && x < o.x + sizeOf(o)[0] && o.y <= y && y < o.y + sizeOf(o)[1]);
      if (other && other.count < d.stack) {
        const n = Math.min(d.stack - other.count, inst.count);
        other.count += n; inst.count -= n;
        if (inst.count <= 0) this.detach(inst, src);
        playUI('pickup'); this.render(); return;
      }
    }
    if (!canPlace(grid, inst, x, y, rot, src.grid === grid ? inst : null)) return;
    const doMove = () => {
      this.detach(inst, src);
      place(grid, inst, x, y, rot);
      playUI('pickup');
      this.afterChange(); this.render();
    };
    // 레이드 중 보안 컨테이너에 넣는 데는 시간이 걸린다
    if (ctx.owner === 'secure' && this.inRaid() && src.grid !== grid) {
      const p = this.raid.player;
      if (!p.startAction({ name: '보안 컨테이너에 넣는 중', dur: BAL.player.secureInsertSeconds, moveMul: 0.4, onDone: () => { if (canPlace(grid, inst, x, y, rot, null) && (src.slot ? this.lo.equip[src.slot] === inst : src.grid.items.includes(inst))) doMove(); } })) this.note('다른 행동 중이다');
      return;
    }
    doMove();
  }
  moveToSlot(inst, src, slot) {
    if (!slotAccepts(slot, inst)) return this.note(`${SLOT_NAMES[slot]} 칸에 맞지 않는다`);
    if (src.slot === slot) return;
    const old = this.lo.equip[slot];
    if (this.raid?.weapons?.loading && (slot === 'primary' || slot === 'secondary')) return this.note('삽탄 중에는 총을 바꿀 수 없다');
    this.detach(inst, src);
    this.lo.equip[slot] = inst;
    if (old) {
      if (src.grid && canPlace(src.grid, old, inst.x, inst.y, old.rot, null)) place(src.grid, old, inst.x, inst.y, old.rot);
      else if (!autoInsert(this.allGrids(), old)) {
        if (this.inRaid()) this.raid.dropOnGround(old, `${ITEMS[old.id].name}을(를) 바닥에 내려놓았다`);
        else { this.lo.equip[slot] = old; this.restore(inst, src); return this.note('자리가 없다'); }
      }
    }
    if ((slot === 'primary' || slot === 'secondary') && this.raid) this.raid.weapons.rebuildGun();
    playUI('zip'); this.afterChange(); this.render();
  }
  allGrids() {
    const g = carryGrids(this.lo);
    if (this.mode === 'hideout' && this.loot?.grid) g.push(this.loot.grid);
    return g;
  }
  /**
   * 빠른 이동(Ctrl+클릭·더블클릭): 반대편으로 바로 옮긴다.
   * 상자·시체·창고 ↔ 내 가방. 상인 화면에서는 판다. 레이드에서 상자를 안 열었으면 배낭 ↔ 주머니·조끼.
   */
  quickMove(inst, src) {
    if (this.app.quickMoveHook?.(inst, src)) return;
    let targets;
    const bp = this.lo.equip.backpack;
    if (src.owner === 'loot') targets = carryGrids(this.lo);
    else if (this.loot?.grid) targets = [this.loot.grid];
    else if (bp && src.owner === bp) targets = [...this.lo.pockets, ...(this.lo.equip.rig?.grids || [])];
    else if (bp && !src.slot) targets = bp.grids;
    else return this.note('옮길 곳이 없다');
    targets = targets.filter((g) => !(inst.grids || []).includes(g));
    if (this.inRaid() && targets.includes(this.lo.secure)) targets = targets.filter((g) => g !== this.lo.secure);
    if (src.slot && inst.grids?.some((g) => g.items.length)) return this.note('안에 든 걸 먼저 빼야 한다');
    this.detach(inst, src);
    if (!autoInsert(targets, inst)) { this.restore(inst, src); return this.note('넣을 자리가 없다'); }
    if ((src.slot === 'primary' || src.slot === 'secondary') && this.raid) this.raid.weapons.rebuildGun?.();
    playUI('pickup'); this.afterChange(); this.render();
  }
  /** Alt+클릭: 장비면 맞는 칸에 바로 장착, 이미 장착한 거면 벗어서 가방에 */
  quickEquip(inst, src) {
    const d = ITEMS[inst.id];
    if (src.slot) {
      this.detach(inst, src);
      if (!autoInsert(this.allGrids().filter((g) => !(inst.grids || []).includes(g)), inst)) { this.restore(inst, src); return this.note('자리가 없다'); }
      if ((src.slot === 'primary' || src.slot === 'secondary') && this.raid) this.raid.weapons.rebuildGun?.();
      playUI('zip'); this.afterChange(); this.render(); return;
    }
    if (!d.slot) return this.note('장착하는 물건이 아니다');
    const slot = d.type === 'weapon' ? (d.slot === 'secondary' && !this.lo.equip.secondary ? 'secondary' : 'primary') : d.slot;
    this.moveToSlot(inst, src, slot);
  }
  /** 아이템 위에 다른 아이템을 놓았을 때 */
  combine(inst, src, target) {
    const d = ITEMS[inst.id], td = ITEMS[target.inst.id];
    if (d.type === 'ammo' && td.type === 'mag') {
      if (!ammoFitsMag(inst.id, target.inst)) { this.note('구경이 맞지 않는다'); return true; }
      if (target.inst.rounds.length >= td.capacity) { this.note('탄창이 가득 찼다'); return true; }
      if (this.inRaid()) {
        if (!src.grid) return true;
        this.raid.weapons.startLoading(target.inst, { grid: src.grid, inst });
        this.closeMenu();
        this.render();
      } else {
        const n = Math.min(td.capacity - target.inst.rounds.length, inst.count);
        for (let i = 0; i < n; i++) target.inst.rounds.push(inst.id);
        inst.count -= n; if (inst.count <= 0) this.detach(inst, src);
        playUI('round'); this.render();
      }
      return true;
    }
    if (d.type === 'mod' && td.type === 'weapon') {
      const slot = MODS[inst.id].slot;
      if (!modFits(target.inst.id, slot, inst.id)) { this.note('이 총에 맞지 않는 부품'); return true; }
      if (this.inRaid() && !canSwapInRaid(slot)) { this.note('이 부품은 은신처에서만 바꿀 수 있다'); return true; }
      openModPanel(this, target.inst);
      return true;
    }
    if (d.type === 'mag' && td.type === 'weapon' && magFitsWeapon(inst.id, target.inst.id)) {
      const w = target.inst;
      this.detach(inst, src);
      const old = w.mag; w.mag = inst;
      if (old && !autoInsert(this.allGrids(), old)) { if (this.inRaid()) this.raid.dropOnGround(old); else autoInsert([this.app.profile.stash], old); }
      if (!w.chamber && inst.rounds.length && !this.inRaid()) w.chamber = inst.rounds.pop();
      playUI('magIn'); this.render(); return true;
    }
    if (d.type === 'ammo' && td.type === 'weapon' && !WEAPONS[target.inst.id].magItem && !this.inRaid()) {
      // 펌프 샷건 관형 탄창, 볼트액션 내장 탄창: 한 발씩 들어간다
      const w = target.inst, wd = WEAPONS[w.id];
      if (!wd.ammo.includes(inst.id)) { this.note('맞지 않는 탄'); return true; }
      while (inst.count > 0 && w.tube.length < wd.mag) { w.tube.push(inst.id); inst.count--; }
      if (!w.chamber && inst.count > 0) { w.chamber = inst.id; inst.count--; }
      if (inst.count <= 0) this.detach(inst, src);
      playUI('shell'); this.render(); return true;
    }
    return false;
  }
  afterChange() {
    if (this.raid) this.raid.weapons.rebuildGun?.();
    this.app.onInventoryChanged?.();
  }

  // ---------- 우클릭 메뉴 ----------
  openMenu(inst, src, e) {
    this.closeMenu();
    const d = ITEMS[inst.id];
    const m = el('div', 'ctx');
    const add = (label, fn) => { const b = el('div', 'ctx-item', label); b.onclick = () => { this.closeMenu(); fn(); }; m.appendChild(b); };
    if (this.inRaid() && (d.type === 'med' || d.type === 'rad' || d.type === 'food') && src.grid) add(d.type === 'food' ? (d.energy > (d.hydration || 0) ? '먹기' : '마시기') : '사용', () => this.raid.player.useItem(inst, src.grid));
    if (d.slot && !src.slot) add('장착', () => this.moveToSlot(inst, src, d.type === 'weapon' ? (d.slot === 'secondary' && !this.lo.equip.secondary ? 'secondary' : 'primary') : d.slot));
    if (src.slot) add('벗기 (가방에 넣기)', () => { this.detach(inst, src); if (!autoInsert(this.allGrids().filter((g) => !(inst.grids || []).includes(g)), inst)) { this.restore(inst, src); this.note('자리가 없다'); } this.afterChange(); this.render(); });
    if (d.type === 'mag') {
      add('살펴보기 (정확한 탄 수)', () => {
        if (!this.inRaid()) return this.note(`탄 ${inst.rounds.length}/${d.capacity}`);
        this.raid.player.startAction({ name: '탄창 살펴보기', dur: 1.0, moveMul: 0.5, onDone: () => { inst.known = true; this.note(`${d.name}: 탄 ${inst.rounds.length}/${d.capacity}`); this.render(); } });
      });
      if (inst.rounds.length) add('탄 빼기', () => {
        if (this.inRaid()) this.raid.weapons.startLoading(inst, null, true);
        else { const counts = {}; for (const r of inst.rounds) counts[r] = (counts[r] || 0) + 1; inst.rounds = []; for (const [id, c] of Object.entries(counts)) if (!autoInsert(this.allGrids(), newItem(id, { count: c }))) autoInsert([this.app.profile.stash], newItem(id, { count: c })); this.render(); }
      });
    }
    if (d.type === 'weapon' && weaponSlots(inst.id).length) add('개조', () => openModPanel(this, inst));
    if (!this.inRaid() && d.durability && inst.dur != null) {
      const q = repairQuote(this.app.profile, inst);
      if (q && q.missing >= 0.5) add(q.ok ? `수리 ₽${q.price.toLocaleString()} (최대 ${Math.round(maxDur(inst))}→${Math.round(q.newMax)})` : `수리: ${q.why}`, () => {
        const r = repair(this.app.profile, inst);
        if (r?.ok) { playUI('zip'); this.note(`${d.name} 수리 완료`); this.app.onInventoryChanged?.(); } else this.note(r?.why || '고칠 수 없다');
        this.render();
      });
    }
    if (d.type === 'weapon' && inst.mag) add('탄창 빼기', () => { const m2 = inst.mag; inst.mag = null; if (!autoInsert(this.allGrids(), m2)) { inst.mag = m2; this.note('자리가 없다'); } playUI('magOut'); this.render(); });
    if (d.type === 'weapon' && !this.inRaid() && (inst.chamber || inst.tube?.length)) add('탄 모두 빼기', () => {
      const rs = [...(inst.tube || [])]; if (inst.chamber) rs.push(inst.chamber); inst.chamber = null; if (inst.tube) inst.tube = [];
      for (const r of rs) autoInsert(this.allGrids(), newItem(r, { count: 1 })); this.render();
    });
    if (d.type === 'mask' && src.grid == null && src.slot === 'mask') add('필터 끼우기', () => { const ok = this.consumeFilter(); if (ok) { inst.filter = ITEMS.filter.seconds; this.note('필터를 끼웠다'); this.render(); } else this.note('필터가 없다'); });
    if (d.stack && inst.count > 1 && src.grid) add('반으로 나누기', () => { const n = Math.floor(inst.count / 2); const s = newItem(inst.id, { count: n }); const g = src.grid; const spot = (() => { for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (canPlace(g, s, x, y, false, null)) return [x, y]; return null; })(); if (!spot) return this.note('자리가 없다'); inst.count -= n; place(g, s, spot[0], spot[1], false); this.render(); });
    for (const extra of this.app.extraMenu?.(inst, src) || []) add(extra.label, extra.fn);
    if (this.inRaid()) add('버리기', () => { this.detach(inst, src); this.raid.dropOnGround(inst, `${d.name}을(를) 버렸다`); this.render(); });
    if (!m.children.length) return;
    m.style.left = `${e.clientX}px`; m.style.top = `${e.clientY}px`;
    document.body.appendChild(m); this.menu = m;
  }
  consumeFilter() {
    for (const g of this.allGrids()) { const f = g.items.find((o) => o.id === 'filter'); if (f) { removeFrom(g, f); return true; } }
    return false;
  }
  closeMenu() { this.menu?.remove(); this.menu = null; }
  note(t) { if (this.raid && this.mode === 'raid') this.raid.hud.note(t); else this.app.toast?.(t); }
}


const MAT_NOTES = {
  aramid: '가볍고 수리로 덜 상한다. 대신 빨리 닳고 탄을 튕기지 못한다',
  uhmwpe: '가볍고 무난하다. 아주 비스듬히 맞아야 튕긴다',
  steel: '무겁지만 잘 안 닳고 비스듬한 탄을 잘 튕긴다',
  ceramic: '관통은 잘 막지만 맞을수록 빨리 깨지고 수리하면 많이 상한다',
  titanium: '가볍고 튼튼하며 비스듬한 탄을 잘 튕긴다',
  composite: '무난하다',
};
function materialNote(m) {
  const deg = BAL.armor.materials[m].ricochetDeg;
  return `${MAT_NOTES[m] || ''}${deg != null ? ` (${deg}° 넘게 비스듬하면 도탄)` : ''}`;
}
function foodLine(d) {
  const f = [];
  if (d.energy) f.push(`에너지 ${d.energy > 0 ? '+' : ''}${d.energy}`);
  if (d.hydration) f.push(`수분 ${d.hydration > 0 ? '+' : ''}${d.hydration}`);
  if (d.painkillerSeconds) f.push(`진통 ${d.painkillerSeconds}초`);
  if (d.doseReduce) f.push(`피폭 −${d.doseReduce}`);
  const b = d.buff;
  if (b) {
    const e = [];
    if (b.staminaRegenMul) e.push(`스태미나 회복 ×${b.staminaRegenMul}`);
    if (b.swayMul) e.push(`조준 흔들림 ×${b.swayMul}`);
    if (b.afterHydration) e.push(`끝나면 수분 ${b.afterHydration}`);
    f.push(`${b.seconds}초간 ${e.join(', ')}`);
  }
  return f.join(' · ');
}
